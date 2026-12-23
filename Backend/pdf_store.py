from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
import uuid

import pymupdf

BASE_DIR = Path(__file__).resolve().parent.parent
UPLOAD_DIR = BASE_DIR / "uploaded_pdfs"
DATA_DIR = BASE_DIR / "data"
DOCUMENTS_FILE = DATA_DIR / "documents.json"
CHAT_HISTORY_FILE = DATA_DIR / "chat_history.json"

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
DATA_DIR.mkdir(parents=True, exist_ok=True)


def _read_json(path: Path, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return default


def _write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def extract_pages_from_pdf(pdf_path: Path) -> list[dict]:
    """Extract text per 1-indexed page from a PDF using PyMuPDF."""
    with pymupdf.open(pdf_path) as doc:
        return [
            {"page": idx + 1, "text": page.get_text("text").strip()}
            for idx, page in enumerate(doc)
        ]


def save_uploaded_pdf(filename: str, file_stream) -> dict:
    """Save a PDF to uploaded_pdfs/, extract per-page text, and store metadata."""
    safe_name = Path(filename).name
    doc_id = uuid.uuid4().hex[:10]
    stored_name = f"{doc_id}_{safe_name}"
    destination = UPLOAD_DIR / stored_name

    with destination.open("wb") as buffer:
        shutil.copyfileobj(file_stream, buffer)

    try:
        pages = extract_pages_from_pdf(destination)
    except Exception:
        destination.unlink(missing_ok=True)
        raise

    record = {
        "id": doc_id,
        "filename": safe_name,
        "stored_filename": stored_name,
        "page_count": len(pages),
        "pages": pages,
        "uploaded_at": datetime.now(timezone.utc).isoformat(),
    }

    docs = _read_json(DOCUMENTS_FILE, [])
    docs.append(record)
    _write_json(DOCUMENTS_FILE, docs)
    return record


def list_documents() -> list[dict]:
    """Return metadata for all uploaded PDFs (without full page text)."""
    docs = _read_json(DOCUMENTS_FILE, [])
    return [
        {
            "id": d["id"],
            "filename": d["filename"],
            "page_count": d["page_count"],
            "uploaded_at": d["uploaded_at"],
        }
        for d in docs
    ]


def get_document(doc_id: str) -> dict | None:
    docs = _read_json(DOCUMENTS_FILE, [])
    return next((d for d in docs if d["id"] == doc_id), None)


def get_documents_by_ids(doc_ids: list[str] | None = None) -> list[dict]:
    docs = _read_json(DOCUMENTS_FILE, [])
    if not doc_ids:
        return docs
    id_set = set(doc_ids)
    return [d for d in docs if d["id"] in id_set]


def delete_document(doc_id: str) -> bool:
    docs = _read_json(DOCUMENTS_FILE, [])
    target = next((d for d in docs if d["id"] == doc_id), None)
    if not target:
        return False

    stored = UPLOAD_DIR / target.get("stored_filename", "")
    stored.unlink(missing_ok=True)

    remaining = [d for d in docs if d["id"] != doc_id]
    _write_json(DOCUMENTS_FILE, remaining)
    return True


def get_chat_history() -> list[dict]:
    return _read_json(CHAT_HISTORY_FILE, [])


def append_chat_message(
    role: str,
    content: str,
    doc_ids: list[str],
    citations: list[dict] | None = None,
    interaction_id: str | None = None,
) -> dict:
    history = get_chat_history()
    entry = {
        "id": uuid.uuid4().hex[:10],
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "role": role,
        "content": content,
        "doc_ids": doc_ids,
        "citations": citations or [],
        "interaction_id": interaction_id,
    }
    history.append(entry)
    _write_json(CHAT_HISTORY_FILE, history)
    return entry


def clear_chat_history() -> None:
    _write_json(CHAT_HISTORY_FILE, [])
