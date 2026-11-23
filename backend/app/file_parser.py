from __future__ import annotations

import io
from pathlib import Path

TEXT_EXTS = {
    ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".yaml", ".yml",
    ".xml", ".html", ".htm", ".css", ".js", ".ts", ".tsx", ".jsx",
    ".py", ".java", ".go", ".rs", ".c", ".cpp", ".h", ".sh", ".sql", ".log", ".env",
}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
MAX_EXTRACTED_CHARS = 15000


def detect_kind(filename: str, mime_type: str) -> str:
    ext = Path(filename).suffix.lower()
    if mime_type.startswith("image/") or ext in IMAGE_EXTS:
        return "image"
    return "file"


def extract_text_from_bytes(filename: str, data: bytes, mime_type: str = "") -> str:
    """Extract readable text from uploaded documents (PDF, DOCX, XLSX, text/code)."""
    ext = Path(filename).suffix.lower()
    if detect_kind(filename, mime_type) == "image":
        return ""

    text = ""
    try:
        if ext == ".pdf":
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(data))
            parts = []
            for idx, page in enumerate(reader.pages, start=1):
                t = (page.extract_text() or "").strip()
                if t:
                    parts.append(f"[Page {idx}]\n{t}")
            text = "\n\n".join(parts)

        elif ext == ".docx":
            from docx import Document

            doc = Document(io.BytesIO(data))
            parts = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
            for tbl in doc.tables:
                for row in tbl.rows:
                    cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                    if any(cells):
                        parts.append(" | ".join(cells))
            text = "\n".join(parts)

        elif ext in (".xlsx", ".xlsm"):
            from openpyxl import load_workbook

            wb = load_workbook(io.BytesIO(data), data_only=True, read_only=True)
            parts = []
            for sheet_name in wb.sheetnames:
                ws = wb[sheet_name]
                rows_out = [f"## Sheet: {sheet_name}"]
                for row in ws.iter_rows(values_only=True):
                    vals = ["" if v is None else str(v) for v in row]
                    if any(v.strip() for v in vals):
                        rows_out.append(" | ".join(vals))
                if len(rows_out) > 1:
                    parts.append("\n".join(rows_out))
            text = "\n\n".join(parts)

        elif ext == ".pptx":
            from pptx import Presentation

            prs = Presentation(io.BytesIO(data))
            parts = []
            for idx, slide in enumerate(prs.slides, start=1):
                lines = []
                for shape in slide.shapes:
                    if hasattr(shape, "text") and shape.text.strip():
                        lines.append(shape.text.strip())
                if lines:
                    parts.append(f"[Slide {idx}]\n" + "\n".join(lines))
            text = "\n\n".join(parts)

        elif ext in TEXT_EXTS or mime_type.startswith("text/"):
            text = data.decode("utf-8", errors="replace")

    except Exception as e:
        return f"[파일 텍스트 추출 오류: {e}]"

    text = text.strip()
    if len(text) > MAX_EXTRACTED_CHARS:
        text = text[:MAX_EXTRACTED_CHARS] + f"\n\n... (이하 생략, 총 {len(text):,}자 중 {MAX_EXTRACTED_CHARS:,}자 추출)"
    return text
