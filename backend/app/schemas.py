from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class ChatCreate(BaseModel):
    title: str = "새 대화"
    model: str | None = None


class ChatUpdate(BaseModel):
    title: str | None = None
    model: str | None = None
    pinned: bool | None = None
    enabled_tools: list[str] | None = None


class StreamChatRequest(BaseModel):
    content: str = ""
    model: str | None = None
    think: bool | None = None
    use_tools: bool = True
    enabled_tools: list[str] | None = None
    file_ids: list[str] = Field(default_factory=list)
    regenerate_from_message_id: str | None = None
    edit_message_id: str | None = None


class ToolTestRequest(BaseModel):
    arguments: dict[str, Any] = Field(default_factory=dict)


class ToolToggleRequest(BaseModel):
    enabled: bool


class MemoryCreate(BaseModel):
    content: str
    category: str = "general"


class NoteCreate(BaseModel):
    title: str
    content: str = ""
    tags: list[str] = Field(default_factory=list)
    pinned: bool = False


class NoteUpdate(BaseModel):
    title: str | None = None
    content: str | None = None
    tags: list[str] | None = None
    pinned: bool | None = None


class CalendarEventCreate(BaseModel):
    title: str
    description: str = ""
    event_date: str = ""
    event_time: str = ""
    end_time: str = ""
    category: str = "todo"
    priority: str = "normal"
    completed: bool = False


class CalendarEventUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    event_date: str | None = None
    event_time: str | None = None
    end_time: str | None = None
    category: str | None = None
    priority: str | None = None
    completed: bool | None = None


class SettingsUpdate(BaseModel):
    default_model: str | None = None
    system_prompt: str | None = None
    temperature: float | None = None
    top_p: float | None = None
    top_k: int | None = None
    num_ctx: int | None = None
    num_predict: int | None = None
    keep_alive: str | None = None
    think_default: bool | None = None
    auto_compact: bool | None = None
    compact_at: int | None = None
    web_fetch_max_chars: int | None = None
    unload_llm_before_image: bool | None = None
    memory_enabled: bool | None = None
    disabled_tools: list[str] | None = None
