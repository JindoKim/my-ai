from __future__ import annotations

from .. import db
from .registry import ToolContext, tool


@tool(label="메모리 저장", category="memory", icon="brain")
async def save_memory(content: str, category: str = "general", ctx: ToolContext | None = None) -> str:
    """
    Save an important user preference, personal fact, or standing instruction into long-term memory across all future chats.
    :param content: Concise fact or preference to remember.
    :param category: Short category label such as "preference", "profile", "work", or "general".
    """
    item = db.create_memory(content=content, category=category)
    if ctx:
        await ctx.notify_workspace("memories")
    return f"장기 메모리에 저장했습니다 (ID: {item['id'][:8]}): {item['content']}"


@tool(label="메모리 검색", category="memory", icon="brain")
def search_memories(query: str = "") -> str:
    """
    Search or list saved long-term memories about the user.
    :param query: Optional keyword to filter memories. Leave empty to list all.
    """
    items = db.list_memories(query=query)
    if not items:
        return "저장된 메모리가 없습니다."
    lines = [f"- [{m['category']}] {m['content']} (id={m['id'][:8]})" for m in items[:20]]
    return "\n".join(lines)
