from __future__ import annotations

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ollama_base_url: str = "http://127.0.0.1:11434"
    default_model: str = "gemma4:e4b-mlx"

    mflux_bin: str = ""
    flux_model_path: str = ""
    flux_steps: int = 4
    unload_llm_before_image: bool = True

    backend_port: int = 8000
    frontend_port: int = 3000
    data_dir: str = "./data"

    # Local small-model safety defaults (matching Apple M4 16GB optimization)
    default_num_ctx: int = 16384
    default_num_predict: int = 8192
    default_keep_alive: str = "30m"
    default_compact_at: int = 12000
    default_web_fetch_max_chars: int = 5000
    default_system_prompt: str = (
        "Do not use emojis in your responses. "
        "Respond naturally in Korean unless the user writes in another language. "
        "When tools are available and relevant to the user's request, call the appropriate tool instead of guessing."
    )

    @property
    def resolved_data_dir(self) -> Path:
        p = Path(self.data_dir)
        if not p.is_absolute():
            p = (PROJECT_ROOT / p).resolve()
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def db_path(self) -> Path:
        return self.resolved_data_dir / "my_ai.db"

    @property
    def files_dir(self) -> Path:
        p = self.resolved_data_dir / "files"
        p.mkdir(parents=True, exist_ok=True)
        return p


settings = Settings()
