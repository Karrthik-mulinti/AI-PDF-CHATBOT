
import os
import uuid
import sqlite3
from pathlib import Path
from datetime import datetime, timedelta, timezone
from typing import List

import jwt
import fitz

from dotenv import load_dotenv
from fastapi import FastAPI, UploadFile, File, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, EmailStr
from pwdlib import PasswordHash
from google import genai


# ---------------- CONFIGURATION ----------------

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
DATABASE = str(BASE_DIR / "study_assistant.db")

JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

if not JWT_SECRET_KEY:
    raise RuntimeError("JWT_SECRET_KEY is missing from environment variables")

if not GEMINI_API_KEY:
    raise RuntimeError("GEMINI_API_KEY is missing from environment variables")

if not FRONTEND_DIR.is_dir():
    raise RuntimeError("Frontend folder not found")

if not (FRONTEND_DIR / "index.html").is_file():
    raise RuntimeError("frontend/index.html not found")

client = genai.Client(api_key=GEMINI_API_KEY)

MODEL_NAME = "gemini-3.5-flash-lite"

app = FastAPI(title="AI PDF Chatbot API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

password_hash = PasswordHash.recommended()
security = HTTPBearer()

# Uploaded documents are stored in memory for now.
user_documents = {}


# ---------------- DATABASE ----------------

DATABASE = "/data/study_assistant.db"

# Make sure the Railway volume folder exists
os.makedirs("/data", exist_ok=True)


def get_connection():
    connection = sqlite3.connect(
        DATABASE,
        timeout=30,
        check_same_thread=False
    )

    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA busy_timeout = 30000")

    return connection


def initialize_database():
    connection = get_connection()

    try:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)

        connection.commit()

    finally:
        connection.close()


initialize_database()


@app.get("/db-check")
def database_check():
    try:
        connection = get_connection()

        users_count = connection.execute(
            "SELECT COUNT(*) FROM users"
        ).fetchone()[0]

        connection.close()

        return {
            "database_status": "working",
            "database_path": DATABASE,
            "users_count": users_count
        }

    except Exception as error:
        return {
            "database_status": "error",
            "error": str(error)
        }

# ---------------- REQUEST MODELS ----------------

class SignupRequest(BaseModel):
    name: str
    email: EmailStr
    password: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class QuestionRequest(BaseModel):
    question: str


# ---------------- AUTHENTICATION ----------------

def create_access_token(user_id: int):
    expiration = datetime.now(timezone.utc) + timedelta(hours=24)

    payload = {
        "sub": str(user_id),
        "exp": expiration
    }

    return jwt.encode(
        payload,
        JWT_SECRET_KEY,
        algorithm="HS256"
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security)
):
    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            JWT_SECRET_KEY,
            algorithms=["HS256"]
        )

        user_id = int(payload["sub"])

    except (jwt.InvalidTokenError, KeyError, ValueError):
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired login. Please log in again."
        )

    connection = get_connection()

    user = connection.execute(
        "SELECT id, name, email FROM users WHERE id = ?",
        (user_id,)
    ).fetchone()

    connection.close()

    if not user:
        raise HTTPException(
            status_code=401,
            detail="User account not found."
        )

    return dict(user)


# ---------------- SIGNUP ----------------

@app.post("/signup")
def signup(request: SignupRequest):

    name = request.name.strip()
    email = str(request.email).lower().strip()

    if not name:
        raise HTTPException(
            status_code=400,
            detail="Name is required."
        )

    if len(request.password) < 8:
        raise HTTPException(
            status_code=400,
            detail="Password must contain at least 8 characters."
        )

    hashed_password = password_hash.hash(request.password)

    connection = get_connection()

    try:
        cursor = connection.execute(
            """
            INSERT INTO users (name, email, password, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (
                name,
                email,
                hashed_password,
                datetime.now(timezone.utc).isoformat()
            )
        )

        connection.commit()
        user_id = cursor.lastrowid

    except sqlite3.IntegrityError:
        connection.close()
        raise HTTPException(
            status_code=409,
            detail="This email is already registered."
        )

    connection.close()

    return {
        "message": "Account created successfully.",
        "user": {
            "id": user_id,
            "name": name,
            "email": email
        }
    }


# ---------------- LOGIN ----------------

@app.post("/login")
def login(request: LoginRequest):

    email = str(request.email).lower().strip()

    connection = get_connection()

    user = connection.execute(
        "SELECT * FROM users WHERE email = ?",
        (email,)
    ).fetchone()

    connection.close()

    if not user or not password_hash.verify(
        request.password,
        user["password"]
    ):
        raise HTTPException(
            status_code=401,
            detail="Incorrect email or password."
        )

    token = create_access_token(user["id"])

    return {
        "message": "Login successful.",
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user["id"],
            "name": user["name"],
            "email": user["email"]
        }
    }


# ---------------- CURRENT USER ----------------

@app.get("/me")
def get_profile(current_user=Depends(get_current_user)):
    return {
        "user": current_user
    }


# ---------------- HOME / FRONTEND ----------------

@app.get("/")
def home():
    return FileResponse(FRONTEND_DIR / "index.html")


# ---------------- PDF UPLOAD ----------------

@app.post("/upload")
async def upload_pdfs(
    files: List[UploadFile] = File(...),
    current_user=Depends(get_current_user)
):

    user_id = current_user["id"]

    if user_id not in user_documents:
        user_documents[user_id] = []

    uploaded_files = []

    for file in files:

        filename = file.filename or "document.pdf"

        if not filename.lower().endswith(".pdf"):
            raise HTTPException(
                status_code=400,
                detail=f"{filename} is not a PDF file."
            )

        content = await file.read()

        if len(content) > 15 * 1024 * 1024:
            raise HTTPException(
                status_code=400,
                detail=f"{filename} exceeds the 15 MB limit."
            )

        try:
            pdf = fitz.open(
                stream=content,
                filetype="pdf"
            )

            pages = []

            for page_number, page in enumerate(pdf, start=1):
                pages.append({
                    "page": page_number,
                    "text": page.get_text()
                })

            total_pages = len(pages)
            pdf.close()

            if not any(page["text"].strip() for page in pages):
                raise HTTPException(
                    status_code=400,
                    detail=f"{filename} contains no readable text."
                )

            if any(
                doc["filename"] == filename
                for doc in user_documents[user_id]
            ):
                raise HTTPException(
                    status_code=409,
                    detail=f"{filename} has already been uploaded."
                )

            document = {
                "id": str(uuid.uuid4()),
                "filename": filename,
                "total_pages": total_pages,
                "pages": pages
            }

            user_documents[user_id].append(document)

            uploaded_files.append({
                "filename": filename,
                "total_pages": total_pages
            })

        except HTTPException:
            raise

        except Exception:
            raise HTTPException(
                status_code=400,
                detail=f"Could not read {filename}. Please check the PDF."
            )

    return {
        "message": "PDF uploaded successfully.",
        "files": uploaded_files
    }


# ---------------- LIST UPLOADED DOCUMENTS ----------------

@app.get("/documents")
def get_documents(current_user=Depends(get_current_user)):

    user_id = current_user["id"]

    documents = user_documents.get(user_id, [])

    return {
        "documents": [
            {
                "id": doc["id"],
                "filename": doc["filename"],
                "total_pages": doc["total_pages"]
            }
            for doc in documents
        ]
    }


# ---------------- AI CHAT ----------------

@app.post("/ask")
def ask_question(
    request: QuestionRequest,
    current_user=Depends(get_current_user)
):

    user_id = current_user["id"]
    documents = user_documents.get(user_id, [])

    if not documents:
        raise HTTPException(
            status_code=400,
            detail="Please upload a PDF first."
        )

    if not request.question.strip():
        raise HTTPException(
            status_code=400,
            detail="Please enter a question."
        )

    pdf_text = ""

    for doc in documents:
        for page in doc["pages"]:
            pdf_text += (
                f"\n[Source: {doc['filename']} | Page: {page['page']}]\n"
                f"{page['text']}\n"
            )

    prompt = f"""
You are an intelligent AI Study Assistant.

Answer the user's question using the uploaded PDF content.

Rules:
1. Explain in simple language.
2. Use headings and bullet points when useful.
3. Give examples where appropriate.
4. Do not invent information that is not in the PDFs.
5. Mention the source filename and page number for relevant facts.
6. If the answer is not available in the PDFs, clearly say so.

UPLOADED PDF CONTENT:
{pdf_text}

USER QUESTION:
{request.question}
"""

    try:
        response = client.models.generate_content(
            model=MODEL_NAME,
            contents=prompt
        )

        return {
            "answer": response.text or "No answer was generated."
        }

    except Exception as error:
        raise HTTPException(
            status_code=503,
            detail=f"AI service error: {str(error)}"
        )


# ---------------- PDF SUMMARY ----------------

@app.post("/summary")
def generate_summary(current_user=Depends(get_current_user)):

    user_id = current_user["id"]
    documents = user_documents.get(user_id, [])

    if not documents:
        raise HTTPException(
            status_code=400,
            detail="Please upload a PDF first."
        )

    pdf_text = ""

    for doc in documents:
        for page in doc["pages"]:
            pdf_text += (
                f"\n[Source: {doc['filename']} | Page: {page['page']}]\n"
                f"{page['text']}\n"
            )

    prompt = f"""
Create a detailed study summary of the uploaded PDF documents.

Include:
1. Main topics
2. Important concepts
3. Key definitions
4. Important points
5. Examples
6. Short revision notes

Use simple language and clear headings.
Include source filenames and page numbers where relevant.

PDF CONTENT:
{pdf_text}
"""

    try:
        response = client.models.generate_content(
            model=MODEL_NAME,
            contents=prompt
        )

        return {
            "summary": response.text or "No summary was generated."
        }

    except Exception as error:
        raise HTTPException(
            status_code=503,
            detail=f"AI service error: {str(error)}"
        )


# ---------------- SERVE FRONTEND CSS AND JAVASCRIPT ----------------
# Keep this mount AFTER all API routes.

app.mount(
    "/",
    StaticFiles(directory=str(FRONTEND_DIR), html=True),
    name="frontend"
)
