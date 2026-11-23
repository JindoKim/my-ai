from __future__ import annotations

from fastapi import APIRouter, HTTPException

from .. import db
from ..schemas import (
    CalendarEventCreate,
    CalendarEventUpdate,
    MemoryCreate,
    NoteCreate,
    NoteUpdate,
    SettingsUpdate,
)

router = APIRouter(prefix="/api", tags=["workspace"])


# ── Settings ─────────────────────────────────────────────────────────────────

@router.get("/settings")
def get_settings():
    return {"settings": db.get_all_settings()}


@router.patch("/settings")
def patch_settings(body: SettingsUpdate):
    patch = body.model_dump(exclude_unset=True)
    updated = db.update_settings(patch)
    return {"settings": updated}


# ── Memories ─────────────────────────────────────────────────────────────────

@router.get("/memories")
def list_memories(q: str = ""):
    return {"memories": db.list_memories(query=q)}


@router.post("/memories")
def create_memory(body: MemoryCreate):
    if not body.content.strip():
        raise HTTPException(status_code=400, detail="메모리 내용을 입력하세요.")
    return {"memory": db.create_memory(content=body.content, category=body.category)}


@router.delete("/memories/{memory_id}")
def delete_memory(memory_id: str):
    if not db.delete_memory(memory_id):
        raise HTTPException(status_code=404, detail="메모리를 찾을 수 없습니다.")
    return {"deleted": True}


# ── Personal Notes ───────────────────────────────────────────────────────────

@router.get("/notes")
def list_notes(q: str = "", tag: str = ""):
    return {"notes": db.list_notes(query=q, tag=tag)}


@router.post("/notes")
def create_note(body: NoteCreate):
    return {"note": db.create_note(title=body.title, content=body.content, tags=body.tags, pinned=body.pinned)}


@router.patch("/notes/{note_id}")
def update_note(note_id: str, body: NoteUpdate):
    note = db.update_note(note_id, **body.model_dump(exclude_unset=True))
    if not note:
        raise HTTPException(status_code=404, detail="메모를 찾을 수 없습니다.")
    return {"note": note}


@router.delete("/notes/{note_id}")
def delete_note(note_id: str):
    if not db.delete_note(note_id):
        raise HTTPException(status_code=404, detail="메모를 찾을 수 없습니다.")
    return {"deleted": True}


# ── Calendar & Todos ─────────────────────────────────────────────────────────

@router.get("/calendar")
def list_calendar(
    start_date: str = "",
    end_date: str = "",
    include_completed: bool = True,
    category: str = "",
):
    events = db.list_calendar_events(
        start_date=start_date,
        end_date=end_date,
        include_completed=include_completed,
        category=category,
    )
    return {"events": events}


@router.post("/calendar")
def create_calendar_event(body: CalendarEventCreate):
    ev = db.create_calendar_event(
        title=body.title,
        description=body.description,
        event_date=body.event_date,
        event_time=body.event_time,
        end_time=body.end_time,
        category=body.category,
        priority=body.priority,
        completed=body.completed,
    )
    return {"event": ev}


@router.patch("/calendar/{event_id}")
def update_calendar_event(event_id: str, body: CalendarEventUpdate):
    ev = db.update_calendar_event(event_id, **body.model_dump(exclude_unset=True))
    if not ev:
        raise HTTPException(status_code=404, detail="일정/할 일을 찾을 수 없습니다.")
    return {"event": ev}


@router.delete("/calendar/{event_id}")
def delete_calendar_event(event_id: str):
    if not db.delete_calendar_event(event_id):
        raise HTTPException(status_code=404, detail="일정/할 일을 찾을 수 없습니다.")
    return {"deleted": True}
