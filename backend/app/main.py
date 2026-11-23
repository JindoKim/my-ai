from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import db
from .routers import chats, files, models, tools, workspace
from .tools.registry import registry


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    errors = registry.load_all()
    if errors:
        print("[My AI] 커스텀 도구 로드 오류:", errors)
    print(f"[My AI] 백엔드 준비 완료 — 등록된 도구 {len(registry.all())}개")
    yield


app = FastAPI(
    title="My AI Local Assistant",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(models.router)
app.include_router(chats.router)
app.include_router(tools.router)
app.include_router(files.router)
app.include_router(workspace.router)
