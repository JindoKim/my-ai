from __future__ import annotations

from datetime import date

from .. import db
from .registry import ToolContext, tool


@tool(label="개인 메모 저장", category="personal", icon="sticky-note")
async def save_note(
    title: str,
    content: str,
    tags: str = "",
    note_id: str = "",
    ctx: ToolContext | None = None,
) -> str:
    """
    Create a new personal note or update an existing note (if note_id is provided).
    Use when the user asks to write down, save, or update a personal memo/note.
    :param title: Note title.
    :param content: Note body text (markdown supported).
    :param tags: Optional comma-separated tags, e.g. "아이디어,업무".
    :param note_id: Optional existing note ID to update instead of creating a new note.
    """
    tag_list = [t.strip() for t in tags.split(",") if t.strip()] if tags else []
    if note_id.strip():
        updated = db.update_note(
            note_id.strip(),
            title=title or None,
            content=content,
            tags=tag_list if tags else None,
        )
        if updated:
            if ctx:
                await ctx.notify_workspace("notes")
            return f"메모를 수정했습니다: '{updated['title']}' (ID: {updated['id']})"
        return f"ID '{note_id}' 메모를 찾지 못했습니다."

    note = db.create_note(title=title, content=content, tags=tag_list)
    if ctx:
        await ctx.notify_workspace("notes")
    return f"개인 메모를 저장했습니다: '{note['title']}' (ID: {note['id']})"


@tool(label="개인 메모 검색", category="personal", icon="file-search")
def search_notes(query: str = "") -> str:
    """
    Search or list the user's personal notes.
    :param query: Keyword to search in note titles, contents, or tags. Leave empty to list recent notes.
    """
    notes = db.list_notes(query=query)
    if not notes:
        return "일치하는 개인 메모가 없습니다."
    lines = []
    for n in notes[:15]:
        tag_str = f" [{', '.join(n['tags'])}]" if n["tags"] else ""
        preview = n["content"].replace("\n", " ").strip()[:120]
        lines.append(f"- {n['title']}{tag_str} (id={n['id']}): {preview}")
    return "\n".join(lines)


@tool(label="할 일·일정 캘린더 저장", category="personal", icon="calendar-plus")
async def add_calendar_todo(
    title: str,
    event_date: str = "",
    event_time: str = "",
    description: str = "",
    category: str = "todo",
    priority: str = "normal",
    ctx: ToolContext | None = None,
) -> str:
    """
    Add a to-do item, schedule, reminder, or deal/event to the user's Calendar.
    If the user mentions relative dates like '내일' or '다음 주 월요일', first call get_current_time to resolve the exact YYYY-MM-DD date.
    :param title: Short title of the task or calendar event.
    :param event_date: Date in YYYY-MM-DD format (leave empty for an undated to-do).
    :param event_time: Optional start time in HH:MM format, e.g. "14:00".
    :param description: Optional details or memo for this task/event.
    :param category: One of "todo" (할 일), "schedule" (일정), "deal" (할인/행사), "reminder" (알림).
    :param priority: One of "low", "normal", "high".
    """
    clean_date = event_date.strip()
    if clean_date:
        try:
            date.fromisoformat(clean_date)
        except ValueError:
            return f"날짜 형식 오류: '{clean_date}' — YYYY-MM-DD 형식(예: 2026-11-24)으로 입력해 주세요."

    item = db.create_calendar_event(
        title=title,
        event_date=clean_date,
        event_time=event_time,
        description=description,
        category=category or "todo",
        priority=priority or "normal",
    )
    if ctx:
        await ctx.notify_workspace("calendar")

    when = f"{item['event_date']} {item['event_time']}".strip() or "날짜 미지정"
    return f"캘린더에 저장했습니다: '{item['title']}' ({when}, 분류: {item['category']}, ID: {item['id']})"


@tool(label="캘린더·할 일 조회", category="personal", icon="calendar-check")
def list_calendar_todos(
    start_date: str = "",
    end_date: str = "",
    include_completed: bool = False,
) -> str:
    """
    List the user's tasks and calendar events, optionally filtered by date range.
    :param start_date: Optional start date in YYYY-MM-DD format.
    :param end_date: Optional end date in YYYY-MM-DD format.
    :param include_completed: Whether to include already completed items (default false).
    """
    items = db.list_calendar_events(
        start_date=start_date.strip(),
        end_date=end_date.strip(),
        include_completed=include_completed,
    )
    if not items:
        return "조건에 맞는 할 일·일정이 없습니다."
    lines = []
    for e in items[:30]:
        mark = "[완료]" if e["completed"] else "[진행중]"
        when = f"{e['event_date']} {e['event_time']}".strip() or "날짜 미지정"
        desc = f" — {e['description'][:80]}" if e["description"] else ""
        lines.append(f"- {mark} {when} | {e['title']} ({e['category']}/{e['priority']}, id={e['id']}){desc}")
    return "\n".join(lines)


@tool(label="할 일 완료 처리", category="personal", icon="check-circle")
async def complete_calendar_todo(
    event_id: str,
    completed: bool = True,
    ctx: ToolContext | None = None,
) -> str:
    """
    Mark a calendar to-do item as completed or incomplete by its ID.
    :param event_id: ID of the calendar to-do item (from list_calendar_todos).
    :param completed: true to mark done, false to reopen.
    """
    updated = db.update_calendar_event(event_id.strip(), completed=completed)
    if not updated:
        return f"ID '{event_id}' 항목을 찾지 못했습니다."
    if ctx:
        await ctx.notify_workspace("calendar")
    state = "완료" if updated["completed"] else "미완료"
    return f"'{updated['title']}' 항목을 {state} 상태로 변경했습니다."
