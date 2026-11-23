from __future__ import annotations

import time
from fastapi import APIRouter, HTTPException

from .. import db
from ..schemas import ToolTestRequest, ToolToggleRequest
from ..tools.registry import ToolContext, registry

router = APIRouter(prefix="/api/tools", tags=["tools"])


@router.get("")
def list_tools():
    cfg = db.get_all_settings()
    disabled = set(cfg.get("disabled_tools") or [])
    tools = [spec.to_dict(disabled) for spec in registry.all()]
    return {"tools": tools}


@router.post("/{tool_name}/toggle")
def toggle_tool(tool_name: str, body: ToolToggleRequest):
    if not registry.get(tool_name):
        raise HTTPException(status_code=404, detail="도구를 찾을 수 없습니다.")
    cfg = db.get_all_settings()
    disabled = set(cfg.get("disabled_tools") or [])
    if body.enabled:
        disabled.discard(tool_name)
    else:
        disabled.add(tool_name)
    db.update_settings({"disabled_tools": sorted(disabled)})
    return {"name": tool_name, "enabled": body.enabled}


@router.post("/{tool_name}/test")
async def test_tool(tool_name: str, body: ToolTestRequest):
    spec = registry.get(tool_name)
    if not spec:
        raise HTTPException(status_code=404, detail="도구를 찾을 수 없습니다.")
    ctx = ToolContext()
    t0 = time.time()
    output = await registry.execute(tool_name, body.arguments, ctx=ctx)
    elapsed = round(time.time() - t0, 3)
    return {
        "name": tool_name,
        "duration": elapsed,
        "output": output,
        "attachments": ctx.attachments,
        "workspace_updates": ctx.workspace_updates,
    }


@router.post("/reload")
def reload_custom_tools():
    errors = registry.reload_custom()
    cfg = db.get_all_settings()
    disabled = set(cfg.get("disabled_tools") or [])
    tools = [spec.to_dict(disabled) for spec in registry.all()]
    return {"tools": tools, "errors": errors}
