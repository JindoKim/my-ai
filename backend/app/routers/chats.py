from __future__ import annotations

from fastapi import APIRouter, HTTPException
from fastapi.responses import PlainTextResponse, StreamingResponse

from .. import agent, db
from ..schemas import ChatCreate, ChatUpdate, StreamChatRequest

router = APIRouter(prefix="/api/chats", tags=["chats"])


@router.get("")
def get_chats(q: str = ""):
    return {"chats": db.list_chats(query=q)}


@router.post("")
def create_chat(body: ChatCreate):
    chat = db.create_chat(title=body.title, model=body.model)
    return {"chat": chat}


@router.get("/{chat_id}")
def get_chat(chat_id: str):
    chat = db.get_chat(chat_id)
    if not chat:
        raise HTTPException(status_code=404, detail="대화를 찾을 수 없습니다.")
    return {"chat": chat}


@router.patch("/{chat_id}")
def patch_chat(chat_id: str, body: ChatUpdate):
    fields = body.model_dump(exclude_unset=True)
    chat = db.update_chat(chat_id, **fields)
    if not chat:
        raise HTTPException(status_code=404, detail="대화를 찾을 수 없습니다.")
    return {"chat": chat}


@router.delete("/{chat_id}")
def delete_chat(chat_id: str):
    agent.cancel_chat_stream(chat_id)
    ok = db.delete_chat(chat_id)
    if not ok:
        raise HTTPException(status_code=404, detail="대화를 찾을 수 없습니다.")
    return {"deleted": True}


@router.delete("/{chat_id}/messages/{message_id}")
def delete_message(chat_id: str, message_id: str):
    ok = db.delete_message(message_id)
    if not ok:
        raise HTTPException(status_code=404, detail="메시지를 찾을 수 없습니다.")
    return {"deleted": True}


@router.post("/{chat_id}/stream")
async def stream_chat(chat_id: str, body: StreamChatRequest):
    if not db.get_chat(chat_id):
        raise HTTPException(status_code=404, detail="대화를 찾을 수 없습니다.")

    gen = agent.run_agent_stream(
        chat_id=chat_id,
        user_content=body.content,
        model_override=body.model,
        think_override=body.think,
        use_tools=body.use_tools,
        enabled_tools_override=body.enabled_tools,
        file_ids=body.file_ids,
        regenerate_from_message_id=body.regenerate_from_message_id,
        edit_message_id=body.edit_message_id,
    )
    return StreamingResponse(
        gen,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/{chat_id}/cancel")
def cancel_stream(chat_id: str):
    cancelled = agent.cancel_chat_stream(chat_id)
    return {"cancelled": cancelled}


@router.post("/{chat_id}/compact")
async def compact(chat_id: str):
    res = await agent.compact_chat(chat_id)
    if res.get("reason") == "not_found":
        raise HTTPException(status_code=404, detail="대화를 찾을 수 없습니다.")
    return res


@router.get("/{chat_id}/export")
def export_markdown(chat_id: str):
    chat = db.get_chat(chat_id)
    if not chat:
        raise HTTPException(status_code=404, detail="대화를 찾을 수 없습니다.")
    lines = [f"# {chat['title']}\n", f"- 모델: `{chat['model']}`", f"- 수정일: {chat['updated_at']}\n", "---\n"]
    for m in chat.get("messages") or []:
        who = "## 사용자" if m["role"] == "user" else f"## 어시스턴트 ({m.get('model') or chat['model']})"
        lines.append(who)
        lines.append("")
        lines.append(m.get("content") or "")
        lines.append("\n---\n")
    return PlainTextResponse("\n".join(lines), media_type="text/markdown; charset=utf-8")
