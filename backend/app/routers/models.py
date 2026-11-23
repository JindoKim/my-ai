from __future__ import annotations

import os
from fastapi import APIRouter

from .. import db, ollama_client
from ..config import settings

router = APIRouter(prefix="/api", tags=["models"])


@router.get("/health")
async def health():
    ollama = await ollama_client.check_health()
    flux_ready = os.path.exists(settings.mflux_bin) and os.path.isdir(settings.flux_model_path)
    return {
        "status": "ok",
        "ollama": ollama,
        "flux_ready": flux_ready,
    }


@router.get("/models")
async def list_models():
    cfg = db.get_all_settings()
    try:
        models = await ollama_client.list_installed_models()
    except Exception as e:
        return {"models": [], "default_model": cfg["default_model"], "error": str(e)}
    return {
        "models": models,
        "default_model": cfg["default_model"],
    }
