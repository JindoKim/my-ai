from __future__ import annotations

import asyncio
import base64
import json
import time
from datetime import datetime
from pathlib import Path
from typing import Any, AsyncIterator
from zoneinfo import ZoneInfo

from . import db, ollama_client
from .tools.registry import ToolContext, registry

MAX_TOOL_ITERATIONS = 8

# Active cancellation events keyed by chat_id
_active_cancels: dict[str, asyncio.Event] = {}


def cancel_chat_stream(chat_id: str) -> bool:
    ev = _active_cancels.get(chat_id)
    if ev:
        ev.set()
        return True
    return False


def _sse(event: str, data: Any) -> str:
    payload = json.dumps(data, ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"


def _build_system_prompt(chat: dict[str, Any], cfg: dict[str, Any]) -> str:
    parts: list[str] = []
    base = (cfg.get("system_prompt") or "").strip()
    if base:
        parts.append(base)

    now = datetime.now(ZoneInfo("Asia/Seoul"))
    weekdays = ["월", "화", "수", "목", "금", "토", "일"]
    parts.append(
        f"Current local time: {now:%Y-%m-%d %H:%M} ({weekdays[now.weekday()]}요일, Asia/Seoul)."
    )

    if cfg.get("memory_enabled", True):
        memories = db.list_memories()
        if memories:
            mem_lines = [f"- [{m['category']}] {m['content']}" for m in memories[:15]]
            parts.append("Saved user memories:\n" + "\n".join(mem_lines))

    summary = (chat.get("context_summary") or "").strip()
    if summary:
        parts.append(
            "Summary of earlier conversation (compacted context):\n" + summary
        )

    return "\n\n".join(parts)


def _format_user_content_with_files(msg: dict[str, Any], include_images: bool) -> tuple[str, list[str]]:
    text = msg.get("content") or ""
    images_b64: list[str] = []
    attachments = msg.get("attachments") or []
    doc_blocks: list[str] = []

    for att in attachments:
        fid = att.get("id")
        if not fid:
            continue
        rec = db.get_file_record(fid)
        if not rec:
            continue
        if rec["kind"] == "image":
            if include_images:
                p = Path(rec["stored_path"])
                if p.exists():
                    try:
                        images_b64.append(base64.b64encode(p.read_bytes()).decode("ascii"))
                    except Exception:
                        pass
        else:
            extracted = (rec.get("extracted_text") or "").strip()
            if extracted:
                doc_blocks.append(f"[첨부 파일: {rec['filename']}]\n{extracted}")
            else:
                doc_blocks.append(f"[첨부 파일: {rec['filename']} ({rec['mime_type']})]")

    if doc_blocks:
        joined = "\n\n".join(doc_blocks)
        text = f"{joined}\n\n{text}".strip() if text else joined

    return text, images_b64


def _build_ollama_messages(
    chat: dict[str, Any],
    cfg: dict[str, Any],
    exclude_msg_id: str | None = None,
    include_images: bool = False,
) -> list[dict[str, Any]]:
    system_prompt = _build_system_prompt(chat, cfg)
    out: list[dict[str, Any]] = []
    if system_prompt:
        out.append({"role": "system", "content": system_prompt})

    messages = chat.get("messages") or []
    upto_id = (chat.get("summary_upto_msg_id") or "").strip()
    if upto_id:
        idx = next((i for i, m in enumerate(messages) if m["id"] == upto_id), -1)
        if idx >= 0:
            messages = messages[idx + 1 :]

    for m in messages:
        if exclude_msg_id and m["id"] == exclude_msg_id:
            continue
        role = m["role"]
        if role == "user":
            content, imgs = _format_user_content_with_files(m, include_images=include_images)
            entry: dict[str, Any] = {"role": "user", "content": content}
            if imgs:
                entry["images"] = imgs
            out.append(entry)
        elif role == "assistant":
            # Keep compact history (omit giant raw tool outputs from older turns, keep final content)
            content = m.get("content") or ""
            if content:
                out.append({"role": "assistant", "content": content})

    return out


async def _generate_chat_title(model: str, user_text: str, assistant_text: str) -> str:
    fallback = (user_text or "새 대화").strip().splitlines()[0][:28]
    try:
        resp = await ollama_client.complete_chat(
            {
                "model": model,
                "think": False,
                "messages": [
                    {
                        "role": "system",
                        "content": "Create a concise 3-6 word Korean title for this conversation. Output ONLY the title with no quotes, no punctuation, and no emojis.",
                    },
                    {
                        "role": "user",
                        "content": f"User: {user_text[:300]}\nAssistant: {assistant_text[:300]}",
                    },
                ],
                "options": {"num_ctx": 2048, "num_predict": 32, "temperature": 0.3},
            },
            timeout_sec=25.0,
        )
        title = ((resp.get("message") or {}).get("content") or "").strip().strip('"\'.,')
        title = title.splitlines()[0].strip()[:40]
        return title or fallback
    except Exception:
        return fallback


async def compact_chat(chat_id: str, model_override: str | None = None) -> dict[str, Any]:
    chat = db.get_chat(chat_id)
    if not chat:
        return {"compacted": False, "reason": "not_found"}

    messages = chat.get("messages") or []
    upto_id = (chat.get("summary_upto_msg_id") or "").strip()
    if upto_id:
        idx = next((i for i, m in enumerate(messages) if m["id"] == upto_id), -1)
        active_msgs = messages[idx + 1 :] if idx >= 0 else messages
    else:
        active_msgs = messages

    if len(active_msgs) < 4:
        return {"compacted": False, "reason": "too_short"}

    # Keep the most recent ~40% (minimum 2 messages) untouched, summarize the earlier part
    keep_count = max(2, int(len(active_msgs) * 0.4))
    to_summarize = active_msgs[:-keep_count]
    if not to_summarize:
        return {"compacted": False, "reason": "too_short"}

    transcript_lines = []
    if chat.get("context_summary"):
        transcript_lines.append(f"[이전 요약]\n{chat['context_summary']}\n")
    for m in to_summarize:
        role_label = "사용자" if m["role"] == "user" else "어시스턴트"
        transcript_lines.append(f"{role_label}: {(m.get('content') or '')[:1200]}")

    cfg = db.get_all_settings()
    model = model_override or chat.get("model") or cfg["default_model"]

    resp = await ollama_client.complete_chat(
        {
            "model": model,
            "think": False,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "Summarize the conversation concisely in Korean so future turns preserve all key facts, "
                        "decisions, preferences, file names, and open tasks. Use concise bullet points. No emojis."
                    ),
                },
                {"role": "user", "content": "\n\n".join(transcript_lines)},
            ],
            "options": {
                "num_ctx": int(cfg.get("num_ctx") or 16384),
                "num_predict": 1024,
                "temperature": 0.2,
            },
        },
        timeout_sec=120.0,
    )
    summary = ((resp.get("message") or {}).get("content") or "").strip()
    if not summary:
        return {"compacted": False, "reason": "empty_summary"}

    new_upto = to_summarize[-1]["id"]
    db.update_chat(chat_id, context_summary=summary, summary_upto_msg_id=new_upto)
    return {
        "compacted": True,
        "summarized_count": len(to_summarize),
        "kept_count": keep_count,
        "summary": summary,
    }


async def run_agent_stream(
    chat_id: str,
    user_content: str = "",
    model_override: str | None = None,
    think_override: bool | None = None,
    use_tools: bool = True,
    enabled_tools_override: list[str] | None = None,
    file_ids: list[str] | None = None,
    regenerate_from_message_id: str | None = None,
    edit_message_id: str | None = None,
) -> AsyncIterator[str]:
    chat = db.get_chat(chat_id)
    if not chat:
        yield _sse("error", {"message": "대화를 찾을 수 없습니다."})
        return

    cfg = db.get_all_settings()
    model = model_override or chat.get("model") or cfg["default_model"]
    if model != chat.get("model"):
        db.update_chat(chat_id, model=model)

    think_enabled = cfg.get("think_default", True) if think_override is None else bool(think_override)

    # Cancel any previous in-flight run on this chat
    prev = _active_cancels.get(chat_id)
    if prev:
        prev.set()
    cancel_event = asyncio.Event()
    _active_cancels[chat_id] = cancel_event

    # ── Handle normal send / edit / regenerate ───────────────────────────────
    user_msg: dict[str, Any] | None = None
    if regenerate_from_message_id:
        msgs = chat["messages"]
        target_idx = next((i for i, m in enumerate(msgs) if m["id"] == regenerate_from_message_id), -1)
        if target_idx >= 0:
            target = msgs[target_idx]
            if target["role"] == "assistant":
                db.delete_messages_from(chat_id, target["id"], inclusive=True)
                # Find preceding user message for title/context
                for j in range(target_idx - 1, -1, -1):
                    if msgs[j]["role"] == "user":
                        user_msg = msgs[j]
                        break
            else:
                db.delete_messages_from(chat_id, target["id"], inclusive=False)
                user_msg = target
    elif edit_message_id:
        db.delete_messages_from(chat_id, edit_message_id, inclusive=False)
        user_msg = db.update_message(edit_message_id, content=user_content)
    else:
        attachments_payload: list[dict[str, Any]] = []
        if file_ids:
            for fid in file_ids:
                rec = db.get_file_record(fid)
                if rec:
                    attachments_payload.append(
                        {
                            "id": rec["id"],
                            "filename": rec["filename"],
                            "mime_type": rec["mime_type"],
                            "size": rec["size"],
                            "kind": rec["kind"],
                            "url": f"/api/files/{rec['id']}/content",
                        }
                    )
        user_msg = db.add_message(
            chat_id=chat_id,
            role="user",
            content=user_content,
            attachments=attachments_payload,
        )
        if file_ids:
            db.attach_files_to_message(file_ids, chat_id, user_msg["id"])

    # Create placeholder assistant message
    assistant_msg = db.add_message(
        chat_id=chat_id,
        role="assistant",
        content="",
        thinking="",
        model=model,
        status="streaming",
    )

    yield _sse(
        "start",
        {
            "chat_id": chat_id,
            "user_message": user_msg,
            "assistant_message_id": assistant_msg["id"],
            "model": model,
            "think": think_enabled,
        },
    )

    # Refresh chat with latest messages
    chat = db.get_chat(chat_id) or chat

    # Determine active tools
    chat_override = enabled_tools_override if enabled_tools_override is not None else chat.get("enabled_tools")
    active_specs = (
        registry.get_active_specs(cfg.get("disabled_tools") or [], chat_override)
        if use_tools
        else []
    )
    ollama_tools = [s.to_ollama_schema() for s in active_specs]

    # Check whether model supports vision
    include_images = False
    try:
        installed = await ollama_client.list_installed_models()
        found = next((m for m in installed if m["id"] == model), None)
        if found and "vision" in (found.get("capabilities") or []):
            include_images = True
    except Exception:
        pass

    working_messages = _build_ollama_messages(
        chat,
        cfg,
        exclude_msg_id=assistant_msg["id"],
        include_images=include_images,
    )

    queue: asyncio.Queue[tuple[str, Any] | None] = asyncio.Queue()

    async def worker() -> None:
        started_all = time.time()
        full_content = ""
        full_thinking = ""
        tool_call_records: list[dict[str, Any]] = []
        created_attachments: list[dict[str, Any]] = []
        last_usage: dict[str, Any] = {}
        final_status = "done"

        options = {
            "temperature": float(cfg.get("temperature", 0.7)),
            "top_p": float(cfg.get("top_p", 0.95)),
            "top_k": int(cfg.get("top_k", 64)),
            "num_ctx": int(cfg.get("num_ctx", 16384)),
            "num_predict": int(cfg.get("num_predict", 8192)),
        }
        keep_alive = str(cfg.get("keep_alive") or "30m")

        try:
            for iteration in range(MAX_TOOL_ITERATIONS):
                if cancel_event.is_set():
                    final_status = "aborted"
                    break

                payload: dict[str, Any] = {
                    "model": model,
                    "messages": working_messages,
                    "think": think_enabled,
                    "keep_alive": keep_alive,
                    "options": options,
                }
                if ollama_tools:
                    payload["tools"] = ollama_tools

                step_content = ""
                step_thinking = ""
                step_tool_calls: list[dict[str, Any]] = []

                await queue.put(("status", {"phase": "loading" if iteration == 0 else "thinking"}))

                async for chunk in ollama_client.stream_chat(payload, cancel_event=cancel_event):
                    if cancel_event.is_set():
                        final_status = "aborted"
                        break

                    msg_chunk = chunk.get("message") or {}

                    t_delta = msg_chunk.get("thinking") or ""
                    if t_delta:
                        step_thinking += t_delta
                        full_thinking += t_delta
                        await queue.put(("thinking", {"delta": t_delta}))

                    c_delta = msg_chunk.get("content") or ""
                    if c_delta:
                        step_content += c_delta
                        full_content += c_delta
                        await queue.put(("token", {"delta": c_delta}))

                    tc_chunk = msg_chunk.get("tool_calls")
                    if tc_chunk:
                        step_tool_calls.extend(tc_chunk)

                    if chunk.get("done"):
                        prompt_tokens = int(chunk.get("prompt_eval_count") or 0)
                        completion_tokens = int(chunk.get("eval_count") or 0)
                        eval_ns = int(chunk.get("eval_duration") or 0)
                        total_ns = int(chunk.get("total_duration") or 0)
                        tps = round(completion_tokens / (eval_ns / 1e9), 1) if eval_ns > 0 and completion_tokens > 0 else 0.0
                        last_usage = {
                            "prompt_tokens": prompt_tokens,
                            "completion_tokens": completion_tokens,
                            "total_tokens": prompt_tokens + completion_tokens,
                            "tokens_per_sec": tps,
                            "eval_duration_ms": round(eval_ns / 1e6),
                            "total_duration_ms": round(total_ns / 1e6),
                            "num_ctx": options["num_ctx"],
                        }
                        await queue.put(("usage", last_usage))

                if cancel_event.is_set():
                    final_status = "aborted"
                    break

                if not step_tool_calls:
                    break

                # Record assistant tool_calls turn in working conversation for Ollama
                assistant_turn: dict[str, Any] = {
                    "role": "assistant",
                    "content": step_content,
                    "tool_calls": step_tool_calls,
                }
                if step_thinking:
                    assistant_turn["thinking"] = step_thinking
                working_messages.append(assistant_turn)

                # Separate multiple thinking rounds visually if model thinks again after tool calls
                if full_thinking and not full_thinking.endswith("\n"):
                    full_thinking += "\n"
                    await queue.put(("thinking", {"delta": "\n"}))

                for tc in step_tool_calls:
                    if cancel_event.is_set():
                        final_status = "aborted"
                        break

                    fn = tc.get("function") or {}
                    t_name = str(fn.get("name") or "")
                    raw_args = fn.get("arguments") or {}
                    if isinstance(raw_args, str):
                        try:
                            parsed_args = json.loads(raw_args)
                        except Exception:
                            parsed_args = {"raw": raw_args}
                    elif isinstance(raw_args, dict):
                        parsed_args = raw_args
                    else:
                        parsed_args = {}

                    call_id = tc.get("id") or db.new_id()[:12]
                    spec = registry.get(t_name)
                    rec: dict[str, Any] = {
                        "id": call_id,
                        "name": t_name,
                        "label": spec.label if spec else t_name,
                        "icon": spec.icon if spec else "wrench",
                        "arguments": parsed_args,
                        "status": "running",
                        "progress_text": "",
                        "progress": None,
                        "result": "",
                        "duration": 0.0,
                    }
                    tool_call_records.append(rec)

                    await queue.put(("tool_start", rec))

                    async def on_progress(desc: str, prog: float | None, _cid: str = call_id) -> None:
                        rec["progress_text"] = desc
                        rec["progress"] = prog
                        await queue.put(
                            ("tool_progress", {"id": _cid, "description": desc, "progress": prog})
                        )

                    async def on_attachment(att: dict[str, Any]) -> None:
                        created_attachments.append(att)
                        await queue.put(("attachment", att))

                    async def on_workspace(target: str) -> None:
                        await queue.put(("workspace_updated", {"target": target}))

                    t_ctx = ToolContext(
                        chat_id=chat_id,
                        message_id=assistant_msg["id"],
                        model=model,
                        cancel_event=cancel_event,
                        _on_progress=on_progress,
                        _on_attachment=on_attachment,
                        _on_workspace=on_workspace,
                    )

                    t0 = time.time()
                    result_text = await registry.execute(t_name, parsed_args, ctx=t_ctx)
                    elapsed = round(time.time() - t0, 2)

                    is_err = (
                        any(w in result_text[:120] for w in ("실패", "오류", "찾지 못했습니다", "찾을 수 없습니다"))
                        and "완료" not in result_text[:120]
                    )
                    rec["status"] = "error" if is_err else "done"
                    rec["duration"] = elapsed
                    rec["result"] = result_text[:4000]
                    rec["progress"] = 1.0

                    await queue.put(("tool_result", rec))

                    working_messages.append(
                        {
                            "role": "tool",
                            "tool_name": t_name,
                            "tool_call_id": call_id,
                            "content": result_text,
                        }
                    )

        except Exception as e:
            final_status = "error"
            err_msg = str(e)
            if not full_content:
                full_content = f"응답 생성 중 오류가 발생했습니다: {err_msg}"
            await queue.put(("error", {"message": err_msg}))
        finally:
            total_elapsed = round(time.time() - started_all, 2)
            last_usage["wall_duration_s"] = total_elapsed

            saved = db.update_message(
                assistant_msg["id"],
                content=full_content,
                thinking=full_thinking,
                tool_calls=tool_call_records,
                attachments=created_attachments,
                usage=last_usage,
                model=model,
                status=final_status,
            )

            await queue.put(
                (
                    "done",
                    {
                        "message": saved,
                        "status": final_status,
                        "usage": last_usage,
                    },
                )
            )

            # Auto-title first conversation exchange
            if (
                final_status == "done"
                and (chat.get("title") or "") in ("", "새 대화")
                and user_msg
                and (user_msg.get("content") or "").strip()
                and full_content.strip()
            ):
                new_title = await _generate_chat_title(model, user_msg["content"], full_content)
                db.update_chat(chat_id, title=new_title)
                await queue.put(("title", {"chat_id": chat_id, "title": new_title}))

            # Auto-compact check if enabled and threshold exceeded
            compact_at = int(cfg.get("compact_at") or 12000)
            used_tokens = int(last_usage.get("total_tokens") or 0)
            if (
                final_status == "done"
                and cfg.get("auto_compact", True)
                and compact_at > 0
                and used_tokens >= compact_at
            ):
                try:
                    c_res = await compact_chat(chat_id, model_override=model)
                    if c_res.get("compacted"):
                        await queue.put(("compacted", c_res))
                except Exception:
                    pass

            if _active_cancels.get(chat_id) is cancel_event:
                _active_cancels.pop(chat_id, None)
            await queue.put(None)

    task = asyncio.create_task(worker())
    try:
        while True:
            item = await queue.get()
            if item is None:
                break
            ev_name, ev_data = item
            yield _sse(ev_name, ev_data)
    except asyncio.CancelledError:
        cancel_event.set()
        raise
    finally:
        if not task.done():
            cancel_event.set()
            try:
                await asyncio.wait_for(task, timeout=5.0)
            except Exception:
                task.cancel()
