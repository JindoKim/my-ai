from __future__ import annotations

import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from .config import settings


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def new_id() -> str:
    return uuid.uuid4().hex


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(str(settings.db_path), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


DEFAULT_APP_SETTINGS: dict[str, Any] = {
    "default_model": settings.default_model,
    "system_prompt": settings.default_system_prompt,
    "temperature": 0.7,
    "top_p": 0.95,
    "top_k": 64,
    "num_ctx": settings.default_num_ctx,
    "num_predict": settings.default_num_predict,
    "keep_alive": settings.default_keep_alive,
    "think_default": True,
    "auto_compact": True,
    "compact_at": settings.default_compact_at,
    "web_fetch_max_chars": settings.default_web_fetch_max_chars,
    "unload_llm_before_image": settings.unload_llm_before_image,
    "memory_enabled": True,
    "disabled_tools": [],
}


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS chats (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT '새 대화',
                model TEXT NOT NULL,
                pinned INTEGER NOT NULL DEFAULT 0,
                context_summary TEXT NOT NULL DEFAULT '',
                summary_upto_msg_id TEXT NOT NULL DEFAULT '',
                enabled_tools TEXT DEFAULT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
                role TEXT NOT NULL,
                content TEXT NOT NULL DEFAULT '',
                thinking TEXT NOT NULL DEFAULT '',
                tool_calls TEXT NOT NULL DEFAULT '[]',
                attachments TEXT NOT NULL DEFAULT '[]',
                usage TEXT NOT NULL DEFAULT '{}',
                model TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'done',
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON messages(chat_id, created_at);

            CREATE TABLE IF NOT EXISTS files (
                id TEXT PRIMARY KEY,
                chat_id TEXT DEFAULT NULL,
                message_id TEXT DEFAULT NULL,
                filename TEXT NOT NULL,
                stored_path TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                size INTEGER NOT NULL DEFAULT 0,
                kind TEXT NOT NULL DEFAULT 'file',
                extracted_text TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_files_chat ON files(chat_id);

            CREATE TABLE IF NOT EXISTS memories (
                id TEXT PRIMARY KEY,
                content TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'general',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS notes (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                content TEXT NOT NULL DEFAULT '',
                tags TEXT NOT NULL DEFAULT '[]',
                pinned INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS calendar_events (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                event_date TEXT NOT NULL DEFAULT '',
                event_time TEXT NOT NULL DEFAULT '',
                end_time TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT 'todo',
                priority TEXT NOT NULL DEFAULT 'normal',
                completed INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_calendar_date ON calendar_events(event_date, completed);
            """
        )

        # Seed default settings if missing
        for k, v in DEFAULT_APP_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)",
                (k, json.dumps(v, ensure_ascii=False)),
            )


# ── Settings helpers ─────────────────────────────────────────────────────────

def get_all_settings() -> dict[str, Any]:
    out = dict(DEFAULT_APP_SETTINGS)
    with get_conn() as conn:
        for row in conn.execute("SELECT key, value FROM settings").fetchall():
            try:
                out[row["key"]] = json.loads(row["value"])
            except Exception:
                out[row["key"]] = row["value"]
    return out


def update_settings(patch: dict[str, Any]) -> dict[str, Any]:
    with get_conn() as conn:
        for k, v in patch.items():
            if k in DEFAULT_APP_SETTINGS:
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (k, json.dumps(v, ensure_ascii=False)),
                )
    return get_all_settings()


# ── Chat helpers ─────────────────────────────────────────────────────────────

def _row_to_chat(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    d["pinned"] = bool(d["pinned"])
    d["enabled_tools"] = json.loads(d["enabled_tools"]) if d["enabled_tools"] else None
    return d


def _row_to_message(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    for field, default in (("tool_calls", []), ("attachments", []), ("usage", {})):
        try:
            d[field] = json.loads(d[field]) if d[field] else default
        except Exception:
            d[field] = default
    return d


def list_chats(query: str = "") -> list[dict[str, Any]]:
    with get_conn() as conn:
        if query.strip():
            like = f"%{query.strip()}%"
            rows = conn.execute(
                """
                SELECT DISTINCT c.* FROM chats c
                LEFT JOIN messages m ON m.chat_id = c.id
                WHERE c.title LIKE ? OR m.content LIKE ?
                ORDER BY c.pinned DESC, c.updated_at DESC
                """,
                (like, like),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM chats ORDER BY pinned DESC, updated_at DESC"
            ).fetchall()
    return [_row_to_chat(r) for r in rows]


def create_chat(title: str = "새 대화", model: str | None = None) -> dict[str, Any]:
    cid = new_id()
    ts = now_iso()
    cfg = get_all_settings()
    chosen_model = model or cfg["default_model"]
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO chats(id, title, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (cid, title, chosen_model, ts, ts),
        )
        row = conn.execute("SELECT * FROM chats WHERE id = ?", (cid,)).fetchone()
    return _row_to_chat(row)


def get_chat(chat_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM chats WHERE id = ?", (chat_id,)).fetchone()
        if not row:
            return None
        chat = _row_to_chat(row)
        msgs = conn.execute(
            "SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC, rowid ASC",
            (chat_id,),
        ).fetchall()
        files = conn.execute(
            "SELECT id, chat_id, message_id, filename, mime_type, size, kind, created_at "
            "FROM files WHERE chat_id = ? ORDER BY created_at DESC",
            (chat_id,),
        ).fetchall()
    chat["messages"] = [_row_to_message(m) for m in msgs]
    chat["files"] = [dict(f) for f in files]
    return chat


def update_chat(chat_id: str, **fields: Any) -> dict[str, Any] | None:
    allowed = {"title", "model", "pinned", "context_summary", "summary_upto_msg_id", "enabled_tools"}
    updates = {k: v for k, v in fields.items() if k in allowed}
    if not updates:
        return get_chat(chat_id)
    if "pinned" in updates:
        updates["pinned"] = 1 if updates["pinned"] else 0
    if "enabled_tools" in updates:
        updates["enabled_tools"] = (
            json.dumps(updates["enabled_tools"], ensure_ascii=False)
            if updates["enabled_tools"] is not None
            else None
        )
    updates["updated_at"] = now_iso()
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    vals = list(updates.values()) + [chat_id]
    with get_conn() as conn:
        conn.execute(f"UPDATE chats SET {set_clause} WHERE id = ?", vals)
        row = conn.execute("SELECT * FROM chats WHERE id = ?", (chat_id,)).fetchone()
    return _row_to_chat(row) if row else None


def delete_chat(chat_id: str) -> bool:
    with get_conn() as conn:
        # Also remove disk files belonging solely to this chat
        file_rows = conn.execute("SELECT stored_path FROM files WHERE chat_id = ?", (chat_id,)).fetchall()
        cur = conn.execute("DELETE FROM chats WHERE id = ?", (chat_id,))
        conn.execute("DELETE FROM files WHERE chat_id = ?", (chat_id,))
    from pathlib import Path
    for r in file_rows:
        try:
            Path(r["stored_path"]).unlink(missing_ok=True)
        except OSError:
            pass
    return cur.rowcount > 0


# ── Message helpers ──────────────────────────────────────────────────────────

def add_message(
    chat_id: str,
    role: str,
    content: str = "",
    thinking: str = "",
    tool_calls: list[dict[str, Any]] | None = None,
    attachments: list[dict[str, Any]] | None = None,
    usage: dict[str, Any] | None = None,
    model: str = "",
    status: str = "done",
) -> dict[str, Any]:
    mid = new_id()
    ts = now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO messages(id, chat_id, role, content, thinking, tool_calls, attachments, usage, model, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                mid,
                chat_id,
                role,
                content,
                thinking,
                json.dumps(tool_calls or [], ensure_ascii=False),
                json.dumps(attachments or [], ensure_ascii=False),
                json.dumps(usage or {}, ensure_ascii=False),
                model,
                status,
                ts,
            ),
        )
        conn.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (ts, chat_id))
        row = conn.execute("SELECT * FROM messages WHERE id = ?", (mid,)).fetchone()
    return _row_to_message(row)


def update_message(message_id: str, **fields: Any) -> dict[str, Any] | None:
    allowed = {"content", "thinking", "tool_calls", "attachments", "usage", "model", "status"}
    updates = {}
    for k, v in fields.items():
        if k not in allowed:
            continue
        if k in ("tool_calls", "attachments", "usage"):
            updates[k] = json.dumps(v, ensure_ascii=False)
        else:
            updates[k] = v
    if not updates:
        return None
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    vals = list(updates.values()) + [message_id]
    with get_conn() as conn:
        conn.execute(f"UPDATE messages SET {set_clause} WHERE id = ?", vals)
        row = conn.execute("SELECT * FROM messages WHERE id = ?", (message_id,)).fetchone()
        if row:
            conn.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (now_iso(), row["chat_id"]))
    return _row_to_message(row) if row else None


def delete_message(message_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM messages WHERE id = ?", (message_id,))
    return cur.rowcount > 0


def delete_messages_from(chat_id: str, message_id: str, inclusive: bool = True) -> int:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT rowid FROM messages WHERE id = ? AND chat_id = ?",
            (message_id, chat_id),
        ).fetchone()
        if not row:
            return 0
        op = ">=" if inclusive else ">"
        cur = conn.execute(
            f"DELETE FROM messages WHERE chat_id = ? AND rowid {op} ?",
            (chat_id, row["rowid"]),
        )
        conn.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (now_iso(), chat_id))
    return cur.rowcount


# ── File helpers ─────────────────────────────────────────────────────────────

def save_file_record(
    filename: str,
    stored_path: str,
    mime_type: str,
    size: int,
    kind: str = "file",
    chat_id: str | None = None,
    message_id: str | None = None,
    extracted_text: str = "",
) -> dict[str, Any]:
    fid = new_id()
    ts = now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO files(id, chat_id, message_id, filename, stored_path, mime_type, size, kind, extracted_text, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (fid, chat_id, message_id, filename, stored_path, mime_type, size, kind, extracted_text, ts),
        )
        row = conn.execute("SELECT * FROM files WHERE id = ?", (fid,)).fetchone()
    return dict(row)


def get_file_record(file_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM files WHERE id = ?", (file_id,)).fetchone()
    return dict(row) if row else None


def attach_files_to_message(file_ids: list[str], chat_id: str, message_id: str) -> list[dict[str, Any]]:
    if not file_ids:
        return []
    out = []
    with get_conn() as conn:
        for fid in file_ids:
            conn.execute(
                "UPDATE files SET chat_id = ?, message_id = ? WHERE id = ?",
                (chat_id, message_id, fid),
            )
            row = conn.execute("SELECT * FROM files WHERE id = ?", (fid,)).fetchone()
            if row:
                out.append(dict(row))
    return out


# ── Memory helpers ───────────────────────────────────────────────────────────

def list_memories(query: str = "") -> list[dict[str, Any]]:
    with get_conn() as conn:
        if query.strip():
            like = f"%{query.strip()}%"
            rows = conn.execute(
                "SELECT * FROM memories WHERE content LIKE ? OR category LIKE ? ORDER BY updated_at DESC",
                (like, like),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM memories ORDER BY updated_at DESC").fetchall()
    return [dict(r) for r in rows]


def create_memory(content: str, category: str = "general") -> dict[str, Any]:
    mid = new_id()
    ts = now_iso()
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO memories(id, content, category, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (mid, content.strip(), category.strip() or "general", ts, ts),
        )
        row = conn.execute("SELECT * FROM memories WHERE id = ?", (mid,)).fetchone()
    return dict(row)


def delete_memory(memory_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
    return cur.rowcount > 0


# ── Notes helpers ────────────────────────────────────────────────────────────

def _row_to_note(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    d["pinned"] = bool(d["pinned"])
    try:
        d["tags"] = json.loads(d["tags"]) if d["tags"] else []
    except Exception:
        d["tags"] = []
    return d


def list_notes(query: str = "", tag: str = "") -> list[dict[str, Any]]:
    with get_conn() as conn:
        sql = "SELECT * FROM notes WHERE 1=1"
        params: list[Any] = []
        if query.strip():
            like = f"%{query.strip()}%"
            sql += " AND (title LIKE ? OR content LIKE ? OR tags LIKE ?)"
            params.extend([like, like, like])
        if tag.strip():
            sql += " AND tags LIKE ?"
            params.append(f'%"{tag.strip()}"%')
        sql += " ORDER BY pinned DESC, updated_at DESC"
        rows = conn.execute(sql, params).fetchall()
    return [_row_to_note(r) for r in rows]


def create_note(title: str, content: str = "", tags: list[str] | None = None, pinned: bool = False) -> dict[str, Any]:
    nid = new_id()
    ts = now_iso()
    clean_tags = [t.strip() for t in (tags or []) if t.strip()]
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO notes(id, title, content, tags, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (nid, title.strip() or "제목 없는 메모", content, json.dumps(clean_tags, ensure_ascii=False), 1 if pinned else 0, ts, ts),
        )
        row = conn.execute("SELECT * FROM notes WHERE id = ?", (nid,)).fetchone()
    return _row_to_note(row)


def get_note(note_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
    return _row_to_note(row) if row else None


def update_note(note_id: str, **fields: Any) -> dict[str, Any] | None:
    allowed = {"title", "content", "tags", "pinned"}
    updates: dict[str, Any] = {}
    for k, v in fields.items():
        if k not in allowed or v is None:
            continue
        if k == "tags":
            updates[k] = json.dumps([t.strip() for t in v if t.strip()], ensure_ascii=False)
        elif k == "pinned":
            updates[k] = 1 if v else 0
        else:
            updates[k] = v
    if not updates:
        return get_note(note_id)
    updates["updated_at"] = now_iso()
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    vals = list(updates.values()) + [note_id]
    with get_conn() as conn:
        conn.execute(f"UPDATE notes SET {set_clause} WHERE id = ?", vals)
        row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
    return _row_to_note(row) if row else None


def delete_note(note_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
    return cur.rowcount > 0


# ── Calendar / Todo helpers ──────────────────────────────────────────────────

def _row_to_event(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    d["completed"] = bool(d["completed"])
    return d


def list_calendar_events(
    start_date: str = "",
    end_date: str = "",
    include_completed: bool = True,
    category: str = "",
) -> list[dict[str, Any]]:
    with get_conn() as conn:
        sql = "SELECT * FROM calendar_events WHERE 1=1"
        params: list[Any] = []
        if start_date:
            sql += " AND (event_date >= ? OR event_date = '')"
            params.append(start_date)
        if end_date:
            sql += " AND (event_date <= ? OR event_date = '')"
            params.append(end_date)
        if not include_completed:
            sql += " AND completed = 0"
        if category:
            sql += " AND category = ?"
            params.append(category)
        sql += " ORDER BY completed ASC, CASE WHEN event_date = '' THEN 1 ELSE 0 END, event_date ASC, event_time ASC, created_at DESC"
        rows = conn.execute(sql, params).fetchall()
    return [_row_to_event(r) for r in rows]


def create_calendar_event(
    title: str,
    event_date: str = "",
    event_time: str = "",
    end_time: str = "",
    description: str = "",
    category: str = "todo",
    priority: str = "normal",
    completed: bool = False,
) -> dict[str, Any]:
    eid = new_id()
    ts = now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO calendar_events(id, title, description, event_date, event_time, end_time, category, priority, completed, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                eid,
                title.strip() or "새 할 일",
                description.strip(),
                event_date.strip(),
                event_time.strip(),
                end_time.strip(),
                category.strip() or "todo",
                priority.strip() or "normal",
                1 if completed else 0,
                ts,
                ts,
            ),
        )
        row = conn.execute("SELECT * FROM calendar_events WHERE id = ?", (eid,)).fetchone()
    return _row_to_event(row)


def get_calendar_event(event_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM calendar_events WHERE id = ?", (event_id,)).fetchone()
    return _row_to_event(row) if row else None


def update_calendar_event(event_id: str, **fields: Any) -> dict[str, Any] | None:
    allowed = {"title", "description", "event_date", "event_time", "end_time", "category", "priority", "completed"}
    updates: dict[str, Any] = {}
    for k, v in fields.items():
        if k not in allowed or v is None:
            continue
        updates[k] = (1 if v else 0) if k == "completed" else v
    if not updates:
        return get_calendar_event(event_id)
    updates["updated_at"] = now_iso()
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    vals = list(updates.values()) + [event_id]
    with get_conn() as conn:
        conn.execute(f"UPDATE calendar_events SET {set_clause} WHERE id = ?", vals)
        row = conn.execute("SELECT * FROM calendar_events WHERE id = ?", (event_id,)).fetchone()
    return _row_to_event(row) if row else None


def delete_calendar_event(event_id: str) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM calendar_events WHERE id = ?", (event_id,))
    return cur.rowcount > 0
