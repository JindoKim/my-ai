#!/usr/bin/env python3
"""Generate a multi-resolution Windows app.ico reusing the My AI icon art."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "macos"))
from make_icon import draw_icon  # noqa: E402


def main() -> None:
    out_ico = Path(sys.argv[1]).resolve()
    base = draw_icon(512)
    base.save(
        out_ico,
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print(f"Generated {out_ico}")


if __name__ == "__main__":
    main()
