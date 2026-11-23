from __future__ import annotations

import asyncio
import json
from typing import Any, AsyncIterator

import httpx

from .config import settings

_model_detail_cache: dict[str, dict[str, Any]] = {}


def _base_url() -> str:
    return settings.ollama_base_url.rstrip("/")


async def check_health() -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(f"{_base_url()}/api/version")
            r.raise_for_status()
            return {"ok": True, "version": r.json().get("version", "")}
    except Exception as e:
        return {"ok": False, "error": str(e)}


async def list_installed_models() -> list[dict[str, Any]]:
    """Return ONLY already-installed Ollama models (never triggers downloads)."""
    async with httpx.AsyncClient(timeout=15.0) as client:
        r = await client.get(f"{_base_url()}/api/tags")
        r.raise_for_status()
        models = r.json().get("models", [])

        results: list[dict[str, Any]] = []
        for m in models:
            name = m.get("name", "")
            detail = _model_detail_cache.get(name)
            if detail is None:
                try:
                    sr = await client.post(f"{_base_url()}/api/show", json={"model": name})
                    if sr.is_success:
                        info = sr.json()
                        model_info = info.get("model_info") or {}
                        ctx_len = None
                        for k, v in model_info.items():
                            if k.endswith(".context_length") and isinstance(v, int):
                                ctx_len = v
                                break
                        detail = {
                            "capabilities": info.get("capabilities") or [],
                            "context_length": ctx_len,
                            "family": (info.get("details") or {}).get("family", ""),
                            "parameter_size": (info.get("details") or {}).get("parameter_size", ""),
                            "quantization_level": (info.get("details") or {}).get("quantization_level", ""),
                        }
                        _model_detail_cache[name] = detail
                    else:
                        detail = {}
                except Exception:
                    detail = {}

            details = m.get("details") or {}
            results.append(
                {
                    "id": name,
                    "name": name,
                    "size": m.get("size", 0),
                    "modified_at": m.get("modified_at", ""),
                    "parameter_size": detail.get("parameter_size") or details.get("parameter_size", ""),
                    "quantization": detail.get("quantization_level") or details.get("quantization_level", ""),
                    "family": detail.get("family") or details.get("family", ""),
                    "capabilities": detail.get("capabilities") or [],
                    "context_length": detail.get("context_length"),
                }
            )
        return results


async def unload_model(model: str) -> None:
    """Release an Ollama model from unified memory (e.g., before running local FLUX image gen on 16GB M4)."""
    if not model:
        return
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            await client.post(
                f"{_base_url()}/api/generate",
                json={"model": model, "keep_alive": 0},
            )
    except Exception:
        pass


async def stream_chat(
    payload: dict[str, Any],
    cancel_event: asyncio.Event | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """Stream NDJSON chunks directly from Ollama /api/chat with immediate cancellation support."""
    body = dict(payload)
    body["stream"] = True

    timeout = httpx.Timeout(connect=15.0, read=None, write=30.0, pool=15.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        async with client.stream("POST", f"{_base_url()}/api/chat", json=body) as resp:
            if resp.status_code >= 400:
                err_text = (await resp.aread()).decode("utf-8", "ignore")
                raise RuntimeError(f"Ollama 오류 ({resp.status_code}): {err_text[:400]}")

            async for line in resp.aiter_lines():
                if cancel_event and cancel_event.is_set():
                    await resp.aclose()
                    return
                if not line:
                    continue
                try:
                    yield json.loads(line)
                except json.JSONDecodeError:
                    continue


async def complete_chat(payload: dict[str, Any], timeout_sec: float = 120.0) -> dict[str, Any]:
    body = dict(payload)
    body["stream"] = False
    async with httpx.AsyncClient(timeout=timeout_sec) as client:
        r = await client.post(f"{_base_url()}/api/chat", json=body)
        if r.status_code >= 400:
            raise RuntimeError(f"Ollama 오류 ({r.status_code}): {r.text[:400]}")
        return r.json()
