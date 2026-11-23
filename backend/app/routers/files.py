from __future__ import annotations

import mimetypes
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

from .. import db, file_parser
from ..config import settings

router = APIRouter(prefix="/api/files", tags=["files"])


@router.post("/upload")
async def upload_file(file: UploadFile = File(...), chat_id: str | None = None):
    raw = await file.read()
    if len(raw) > 50 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="파일 크기는 최대 50MB까지 지원합니다.")

    orig_name = Path(file.filename or "upload.bin").name
    mime = file.content_type or mimetypes.guess_type(orig_name)[0] or "application/octet-stream"
    kind = file_parser.detect_kind(orig_name, mime)
    extracted = file_parser.extract_text_from_bytes(orig_name, raw, mime)

    stored = settings.files_dir / f"{db.new_id()}_{orig_name}"
    stored.write_bytes(raw)

    rec = db.save_file_record(
        filename=orig_name,
        stored_path=str(stored),
        mime_type=mime,
        size=len(raw),
        kind=kind,
        chat_id=chat_id,
        extracted_text=extracted,
    )
    return {
        "file": {
            "id": rec["id"],
            "filename": rec["filename"],
            "mime_type": rec["mime_type"],
            "size": rec["size"],
            "kind": rec["kind"],
            "url": f"/api/files/{rec['id']}/content",
            "has_text": bool(extracted),
            "text_preview": extracted[:200] if extracted else "",
        }
    }


@router.get("/{file_id}/content")
def get_file_content(file_id: str, download: bool = False):
    rec = db.get_file_record(file_id)
    if not rec:
        raise HTTPException(status_code=404, detail="파일을 찾을 수 없습니다.")
    p = Path(rec["stored_path"])
    if not p.exists():
        raise HTTPException(status_code=404, detail="디스크에서 파일을 찾을 수 없습니다.")

    headers = {}
    if download or rec["kind"] != "image":
        encoded = quote(rec["filename"])
        disp = "attachment" if download else "inline"
        headers["Content-Disposition"] = f"{disp}; filename*=UTF-8''{encoded}"

    return FileResponse(path=str(p), media_type=rec["mime_type"], headers=headers)
