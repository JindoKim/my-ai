from __future__ import annotations

import asyncio
import os
import re
import tempfile
import time
from datetime import datetime
from pathlib import Path

from .. import db, ollama_client
from ..config import settings
from .registry import ToolContext, tool

SIZES = {
    "square": (768, 768),
    "landscape": (1024, 576),
    "portrait": (576, 1024),
}


@tool(label="이미지 만들기 (FLUX.2)", category="image", icon="image")
async def generate_image(
    prompt: str,
    aspect: str = "square",
    ctx: ToolContext | None = None,
) -> str:
    """
    Generate an image locally using the pre-installed FLUX.2 Klein 4B (4-bit MLX) model and display it in the chat.
    Use ONLY when the user asks to draw, create, or generate a picture, illustration, photo, or logo.
    :param prompt: Detailed image description IN ENGLISH (subject, style, lighting, composition). Translate Korean requests to English.
    :param aspect: "square" (768x768, default), "landscape" (1024x576), or "portrait" (576x1024).
    """
    exe = settings.mflux_bin
    model_path = settings.flux_model_path
    if not os.path.exists(exe) or not os.path.isdir(model_path):
        return (
            f"로컬 FLUX 이미지 생성기를 찾을 수 없습니다. "
            f".env 의 MFLUX_BIN({exe}) 과 FLUX_MODEL_PATH({model_path}) 를 확인해 주세요."
        )

    app_cfg = db.get_all_settings()
    if app_cfg.get("unload_llm_before_image", True) and ctx and ctx.model:
        await ctx.emit_progress("메모리 확보 중 (LLM 잠시 해제)…", 0.05)
        await ollama_client.unload_model(ctx.model)

    width, height = SIZES.get((aspect or "square").lower(), SIZES["square"])
    tmp_dir = Path(tempfile.mkdtemp(prefix="myai-img-"))
    out = tmp_dir / "image.png"
    steps = max(1, int(settings.flux_steps or 4))

    cmd = [
        exe,
        "--model", model_path,
        "--base-model", "flux2-klein-4b",
        "--prompt", prompt,
        "--steps", str(steps),
        "--width", str(width),
        "--height", str(height),
        "--seed", str(int(time.time()) % 2_147_483_647),
        "--output", str(out),
    ]

    if ctx:
        await ctx.emit_progress("FLUX.2 이미지 모델 불러오는 중…", 0.1)

    started = time.time()
    env = dict(os.environ, HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
        env=env,
    )

    tail = ""
    last_step = None
    cancelled = False

    async def pump():
        nonlocal tail, last_step
        assert proc.stdout is not None
        while True:
            chunk = await proc.stdout.read(512)
            if not chunk:
                break
            tail = (tail + chunk.decode("utf-8", "ignore"))[-4000:]
            found = re.findall(r"(\d+)/(\d+)\s*\[", tail[-300:])
            if found:
                cur, total = found[-1]
                if (cur, total) != last_step:
                    last_step = (cur, total)
                    pct = min(0.95, 0.15 + 0.8 * (int(cur) / max(1, int(total))))
                    if ctx:
                        await ctx.emit_progress(f"이미지 그리는 중… {cur}/{total} 단계", pct)

    async def watch_cancel():
        nonlocal cancelled
        if not ctx or not ctx.cancel_event:
            return
        await ctx.cancel_event.wait()
        if proc.returncode is None:
            cancelled = True
            proc.terminate()
            try:
                await asyncio.wait_for(proc.wait(), timeout=3.0)
            except asyncio.TimeoutError:
                proc.kill()

    cancel_task = asyncio.create_task(watch_cancel())
    try:
        await asyncio.wait_for(asyncio.gather(pump(), proc.wait()), timeout=600)
    except asyncio.TimeoutError:
        proc.kill()
        return "이미지 생성 실패: 시간 초과 (600초)"
    finally:
        cancel_task.cancel()

    if cancelled:
        try:
            out.unlink(missing_ok=True)
            tmp_dir.rmdir()
        except OSError:
            pass
        return "사용자가 이미지 생성을 중지했습니다."

    if proc.returncode != 0 or not out.exists():
        last_lines = [l for l in re.split(r"[\r\n]+", tail) if l.strip()][-3:]
        return "이미지 생성 실패: " + " / ".join(last_lines)[:400]

    data = out.read_bytes()
    try:
        out.unlink(missing_ok=True)
        tmp_dir.rmdir()
    except OSError:
        pass

    slug = re.sub(r"[^A-Za-z0-9]+", "_", prompt)[:40].strip("_") or "image"
    filename = f"{slug}_{datetime.now():%Y%m%d_%H%M%S}.png"
    stored_name = f"{db.new_id()}_{filename}"
    stored_path = settings.files_dir / stored_name
    tmp_path = settings.files_dir / f".tmp_{stored_name}"
    with open(tmp_path, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp_path, stored_path)

    rec = db.save_file_record(
        filename=filename,
        stored_path=str(stored_path),
        mime_type="image/png",
        size=len(data),
        kind="image",
        chat_id=ctx.chat_id if ctx else None,
        message_id=ctx.message_id if ctx else None,
    )
    attachment = {
        "id": rec["id"],
        "filename": filename,
        "mime_type": "image/png",
        "size": len(data),
        "kind": "image",
        "url": f"/api/files/{rec['id']}/content",
        "prompt": prompt,
        "width": width,
        "height": height,
    }
    elapsed = time.time() - started
    if ctx:
        await ctx.add_attachment(attachment)
        await ctx.emit_progress(f"이미지 완성 ({elapsed:.0f}초)", 1.0)

    return (
        f"이미지를 생성해 대화 화면에 이미 표시했습니다 ({width}x{height}, {elapsed:.0f}초 소요). "
        f"마크다운 이미지 문법이나 링크를 따로 적지 말고 어떤 그림인지 한두 문장으로 간단히 설명하세요."
    )
