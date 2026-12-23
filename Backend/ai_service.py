import json
import os
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = BASE_DIR / ".env"

MODEL_NAME = "gemini-4-hydrogen"


class PageCitation(BaseModel):
    filename: str = Field(description="Exact PDF filename where the information was found.")
    page: int = Field(description="1-based page number in the PDF.")
    excerpt: str = Field(description="Short supporting quote or phrase from that page.")


class AskResponse(BaseModel):
    answer: str = Field(description="Clear, accurate answer grounded in the provided PDFs.")
    citations: list[PageCitation] = Field(
        default_factory=list,
        description="PDF page references supporting the answer.",
    )


class SummaryPoint(BaseModel):
    point: str = Field(description="Key takeaway or section summary.")
    filename: str = Field(description="Source PDF filename.")
    page: int = Field(description="1-based page number.")


class SummaryResponse(BaseModel):
    summary: str = Field(description="Cohesive overall summary of the selected PDF(s).")
    key_points: list[SummaryPoint] = Field(
        default_factory=list,
        description="Key takeaways with page references.",
    )


class MCQItem(BaseModel):
    question: str
    options: list[str] = Field(description="Four answer choices (A, B, C, D).")
    correct_answer: str = Field(description="Exact text of the correct option.")
    explanation: str = Field(description="Brief explanation referencing the PDF.")
    filename: str
    page: int


class InterviewQuestionItem(BaseModel):
    question: str
    sample_answer: str
    difficulty: str = Field(description="Easy, Medium, or Hard.")
    filename: str
    page: int


class StudyQuestionsResponse(BaseModel):
    mcqs: list[MCQItem] = Field(default_factory=list)
    interview_questions: list[InterviewQuestionItem] = Field(default_factory=list)


def get_api_key() -> str | None:
    load_dotenv(ENV_FILE, override=True)
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key or key == "paste_your_actual_api_key_here":
        return None
    return key


def save_api_key(api_key: str) -> None:
    cleaned = api_key.strip()
    lines = []
    if ENV_FILE.exists():
        lines = [
            line
            for line in ENV_FILE.read_text(encoding="utf-8").splitlines()
            if not line.startswith("GEMINI_API_KEY=")
        ]
    lines.append(f"GEMINI_API_KEY={cleaned}")
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.environ["GEMINI_API_KEY"] = cleaned


def _get_client() -> genai.Client:
    api_key = get_api_key()
    if not api_key:
        raise ValueError(
            "GEMINI_API_KEY is not configured. Add it to .env or set it in the AI Settings panel."
        )
    return genai.Client(api_key=api_key)


def format_documents_context(documents: list[dict]) -> str:
    sections = []
    for doc in documents:
        header = f"=== Document: {doc['filename']} (ID: {doc['id']}, Pages: {doc['page_count']}) ==="
        page_blocks = [
            f"[Page {p['page']}]\n{p['text'] or '(No text on this page)'}"
            for p in doc["pages"]
        ]
        sections.append(header + "\n" + "\n\n".join(page_blocks))
    return "\n\n".join(sections)


def _run_structured_interaction(
    system_instruction: str,
    prompt: str,
    schema_model: type[BaseModel],
    previous_interaction_id: str | None = None,
) -> tuple[dict, str | None]:
    client = _get_client()
    kwargs = {
        "model": MODEL_NAME,
        "system_instruction": system_instruction,
        "input": prompt,
        "response_format": schema_model.model_json_schema(),
    }
    if previous_interaction_id:
        kwargs["previous_interaction_id"] = previous_interaction_id

    interaction = client.interactions.create(**kwargs)
    raw = interaction.output_text or "{}"
    parsed = schema_model.model_validate_json(raw)
    return parsed.model_dump(), getattr(interaction, "id", None)


def answer_question(
    documents: list[dict],
    question: str,
    previous_interaction_id: str | None = None,
) -> dict:
    context = format_documents_context(documents)
    system_instruction = (
        "You are an AI PDF assistant. Answer the user's question using ONLY the provided PDF "
        "documents. Always include accurate citations with exact filename and 1-based page number. "
        "If the answer is not in the documents, state that clearly."
    )
    prompt = f"PDF Documents:\n{context}\n\nUser Question: {question}"
    data, interaction_id = _run_structured_interaction(
        system_instruction=system_instruction,
        prompt=prompt,
        schema_model=AskResponse,
        previous_interaction_id=previous_interaction_id,
    )
    data["interaction_id"] = interaction_id
    return data


def summarize_documents(documents: list[dict], style: str = "detailed") -> dict:
    context = format_documents_context(documents)
    system_instruction = (
        "You are an AI PDF assistant. Summarize the provided PDF documents clearly and accurately. "
        "Include key takeaways with exact filename and 1-based page number references."
    )
    prompt = (
        f"Summary style requested: {style}.\n\n"
        f"PDF Documents:\n{context}"
    )
    data, _ = _run_structured_interaction(
        system_instruction=system_instruction,
        prompt=prompt,
        schema_model=SummaryResponse,
    )
    return data


def generate_study_questions(
    documents: list[dict],
    question_type: str = "both",
    count: int = 5,
) -> dict:
    context = format_documents_context(documents)
    system_instruction = (
        "You are an AI tutor. Generate high-quality study questions strictly from the provided PDF "
        "documents, including exact filename and 1-based page references for every item. "
        "For 'mcq', populate mcqs only; for 'interview', populate interview_questions only; "
        "for 'both', populate both lists."
    )
    prompt = (
        f"Generate {count} questions of type '{question_type}' based on these PDFs.\n\n"
        f"PDF Documents:\n{context}"
    )
    data, _ = _run_structured_interaction(
        system_instruction=system_instruction,
        prompt=prompt,
        schema_model=StudyQuestionsResponse,
    )
    return data
