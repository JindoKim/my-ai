from __future__ import annotations

import asyncio
import importlib
import importlib.util
import inspect
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Awaitable, Callable, get_type_hints

ProgressCallback = Callable[[str, float | None], Awaitable[None]]
AttachmentCallback = Callable[[dict[str, Any]], Awaitable[None]]
WorkspaceCallback = Callable[[str], Awaitable[None]]

CATEGORY_LABELS: dict[str, str] = {
    "web": "웹 검색",
    "utility": "유틸리티",
    "info": "정보 조회",
    "document": "문서 만들기",
    "image": "이미지 만들기",
    "memory": "메모리",
    "personal": "메모 · 캘린더",
    "custom": "나만의 커스텀 툴",
}


@dataclass
class ToolContext:
    chat_id: str | None = None
    message_id: str | None = None
    model: str = ""
    cancel_event: asyncio.Event | None = None
    _on_progress: ProgressCallback | None = None
    _on_attachment: AttachmentCallback | None = None
    _on_workspace: WorkspaceCallback | None = None
    attachments: list[dict[str, Any]] = field(default_factory=list)
    workspace_updates: list[str] = field(default_factory=list)

    async def emit_progress(self, description: str, progress: float | None = None) -> None:
        if self._on_progress:
            await self._on_progress(description, progress)

    async def add_attachment(self, attachment: dict[str, Any]) -> None:
        self.attachments.append(attachment)
        if self._on_attachment:
            await self._on_attachment(attachment)

    async def notify_workspace(self, target: str) -> None:
        if target not in self.workspace_updates:
            self.workspace_updates.append(target)
        if self._on_workspace:
            await self._on_workspace(target)


@dataclass
class ToolSpec:
    name: str
    label: str
    description: str
    category: str
    icon: str
    func: Callable[..., Any]
    parameters: dict[str, Any]
    accepts_ctx: bool
    is_custom: bool = False
    source_file: str = ""

    def to_ollama_schema(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.parameters,
            },
        }

    def to_dict(self, disabled_set: set[str] | None = None) -> dict[str, Any]:
        return {
            "name": self.name,
            "label": self.label,
            "description": self.description,
            "category": self.category,
            "category_label": CATEGORY_LABELS.get(self.category, self.category),
            "icon": self.icon,
            "parameters": self.parameters,
            "is_custom": self.is_custom,
            "source_file": self.source_file,
            "enabled": self.name not in (disabled_set or set()),
        }


def _py_type_to_json(ann: Any) -> dict[str, Any]:
    if ann is int:
        return {"type": "integer"}
    if ann is float:
        return {"type": "number"}
    if ann is bool:
        return {"type": "boolean"}
    origin = getattr(ann, "__origin__", None)
    if origin is list:
        args = getattr(ann, "__args__", (str,))
        item_schema = _py_type_to_json(args[0] if args else str)
        return {"type": "array", "items": item_schema}
    return {"type": "string"}


def _parse_param_docs(doc: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in (doc or "").splitlines():
        m = re.match(r"^\s*:param\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$", line)
        if m:
            out[m.group(1)] = m.group(2).strip()
    return out


def _clean_description(doc: str) -> str:
    lines = []
    for line in (doc or "").splitlines():
        s = line.strip()
        if s.startswith(":param") or s.startswith(":return"):
            continue
        if s:
            lines.append(s)
    return " ".join(lines).strip()


def _build_parameters_schema(func: Callable[..., Any]) -> tuple[dict[str, Any], bool]:
    sig = inspect.signature(func)
    try:
        hints = get_type_hints(func)
    except Exception:
        hints = {}
    param_docs = _parse_param_docs(inspect.getdoc(func) or "")

    properties: dict[str, Any] = {}
    required: list[str] = []
    accepts_ctx = False

    for pname, param in sig.parameters.items():
        if pname == "ctx":
            accepts_ctx = True
            continue
        if pname.startswith("_"):
            continue
        ann = hints.get(pname, str)
        prop = _py_type_to_json(ann)
        if pname in param_docs:
            prop["description"] = param_docs[pname]
        if param.default is inspect.Parameter.empty:
            required.append(pname)
        else:
            if param.default is not None and isinstance(param.default, (str, int, float, bool)):
                prop["default"] = param.default
        properties[pname] = prop

    schema: dict[str, Any] = {
        "type": "object",
        "properties": properties,
    }
    if required:
        schema["required"] = required
    return schema, accepts_ctx


class ToolRegistry:
    def __init__(self) -> None:
        self._tools: dict[str, ToolSpec] = {}
        self._loading_custom: bool = False
        self._loading_source: str = ""

    def register(
        self,
        func: Callable[..., Any],
        *,
        name: str | None = None,
        label: str | None = None,
        description: str | None = None,
        category: str = "custom",
        icon: str = "wrench",
    ) -> Callable[..., Any]:
        tool_name = name or func.__name__
        doc = inspect.getdoc(func) or ""
        desc = (description or _clean_description(doc) or tool_name).strip()
        params, accepts_ctx = _build_parameters_schema(func)
        spec = ToolSpec(
            name=tool_name,
            label=label or tool_name,
            description=desc,
            category="custom" if self._loading_custom and category == "custom" else category,
            icon=icon,
            func=func,
            parameters=params,
            accepts_ctx=accepts_ctx,
            is_custom=self._loading_custom,
            source_file=self._loading_source or Path(inspect.getfile(func)).name,
        )
        self._tools[tool_name] = spec
        return func

    def get(self, name: str) -> ToolSpec | None:
        return self._tools.get(name)

    def all(self) -> list[ToolSpec]:
        return list(self._tools.values())

    def get_active_specs(
        self,
        disabled_global: list[str] | set[str],
        chat_enabled_override: list[str] | None = None,
    ) -> list[ToolSpec]:
        disabled = set(disabled_global or [])
        if chat_enabled_override is not None:
            allowed = set(chat_enabled_override)
            return [t for t in self._tools.values() if t.name in allowed]
        return [t for t in self._tools.values() if t.name not in disabled]

    async def execute(self, name: str, arguments: dict[str, Any], ctx: ToolContext | None = None) -> str:
        spec = self._tools.get(name)
        if not spec:
            return f"오류: '{name}' 도구를 찾을 수 없습니다."

        kwargs = dict(arguments or {})
        sig = inspect.signature(spec.func)
        # Filter unknown arguments gracefully so small models don't crash on hallucinated kwargs
        valid_params = set(sig.parameters.keys())
        filtered = {k: v for k, v in kwargs.items() if k in valid_params and k != "ctx"}

        # Coerce basic types if model sends stringified numbers/booleans
        try:
            hints = get_type_hints(spec.func)
        except Exception:
            hints = {}
        for k, v in list(filtered.items()):
            ann = hints.get(k)
            try:
                if ann is int and isinstance(v, str) and v.strip():
                    filtered[k] = int(float(v))
                elif ann is float and isinstance(v, str) and v.strip():
                    filtered[k] = float(v)
                elif ann is bool and isinstance(v, str):
                    filtered[k] = v.strip().lower() in ("true", "1", "yes", "y")
            except Exception:
                pass

        if spec.accepts_ctx:
            filtered["ctx"] = ctx or ToolContext()

        try:
            if inspect.iscoroutinefunction(spec.func):
                res = await spec.func(**filtered)
            else:
                res = await asyncio.to_thread(spec.func, **filtered)
            return str(res)
        except TypeError as e:
            return f"도구 인자 오류 ({name}): {e}"
        except Exception as e:
            return f"도구 실행 오류 ({name}): {e}"

    def load_all(self) -> list[str]:
        """Load built-in tools and all custom Python tools in backend/app/tools/custom/."""
        self._tools.clear()
        builtin_modules = [
            "app.tools.web_tools",
            "app.tools.utility_tools",
            "app.tools.info_tools",
            "app.tools.document_tools",
            "app.tools.image_tools",
            "app.tools.memory_tools",
            "app.tools.personal_tools",
        ]
        self._loading_custom = False
        for mod_name in builtin_modules:
            self._loading_source = mod_name.split(".")[-1] + ".py"
            if mod_name in sys.modules:
                importlib.reload(sys.modules[mod_name])
            else:
                importlib.import_module(mod_name)

        return self.reload_custom()

    def reload_custom(self) -> list[str]:
        """Hot-reload drop-in user custom tools from backend/app/tools/custom/*.py."""
        # Remove previously loaded custom tools
        for k in [name for name, spec in self._tools.items() if spec.is_custom]:
            del self._tools[k]

        custom_dir = Path(__file__).resolve().parent / "custom"
        custom_dir.mkdir(parents=True, exist_ok=True)
        errors: list[str] = []

        self._loading_custom = True
        try:
            for py_file in sorted(custom_dir.glob("*.py")):
                if py_file.name.startswith("_"):
                    continue
                self._loading_source = f"custom/{py_file.name}"
                mod_name = f"my_ai_custom_{py_file.stem}"
                try:
                    spec = importlib.util.spec_from_file_location(mod_name, py_file)
                    if spec and spec.loader:
                        mod = importlib.util.module_from_spec(spec)
                        sys.modules[mod_name] = mod
                        spec.loader.exec_module(mod)
                except Exception as e:
                    errors.append(f"{py_file.name}: {e}")
        finally:
            self._loading_custom = False
            self._loading_source = ""
        return errors


registry = ToolRegistry()


def tool(
    *,
    name: str | None = None,
    label: str | None = None,
    description: str | None = None,
    category: str = "custom",
    icon: str = "wrench",
):
    def decorator(func: Callable[..., Any]) -> Callable[..., Any]:
        return registry.register(
            func,
            name=name,
            label=label,
            description=description,
            category=category,
            icon=icon,
        )

    return decorator
