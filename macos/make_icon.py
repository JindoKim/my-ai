#!/usr/bin/env python3
"""Generate a clean Apple Silicon macOS AppIcon.icns for My AI using Pillow + iconutil."""
from __future__ import annotations

import math
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw


def draw_icon(size: int = 1024) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = img.load()

    # Rounded macOS squircle-like superellipse mask + blue gradient (#1a73e8 -> #0842a0)
    margin = size * 0.085
    inner = size - 2 * margin
    radius = inner * 0.225

    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle(
        [margin, margin, size - margin, size - margin],
        radius=radius,
        fill=255,
    )

    grad = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gpx = grad.load()
    for y in range(size):
        ty = y / max(1, size - 1)
        for x in range(size):
            tx = x / max(1, size - 1)
            t = 0.55 * ty + 0.45 * tx
            r = int(28 + (8 - 28) * t)
            g = int(116 + (64 - 116) * t)
            b = int(236 + (168 - 236) * t)
            gpx[x, y] = (r, g, b, 255)

    img.paste(grad, (0, 0), mask)

    # Subtle inner top highlight glow
    overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    odraw.ellipse(
        [size * 0.12, -size * 0.12, size * 0.88, size * 0.52],
        fill=(255, 255, 255, 34),
    )
    img.alpha_composite(Image.composite(overlay, Image.new("RGBA", (size, size), (0, 0, 0, 0)), mask))

    # Crisp 4-point sparkle emblem (matching Lucide Sparkles in sidebar)
    draw = ImageDraw.Draw(img)
    cx, cy = size * 0.48, size * 0.51
    outer_r = size * 0.255
    inner_r = size * 0.072

    def star_points(x0: float, y0: float, r_out: float, r_in: float, steps: int = 64):
        pts = []
        for i in range(steps):
            ang = 2 * math.pi * i / steps
            # Concave 4-point star curve
            c = math.cos(ang)
            s = math.sin(ang)
            # Smoothly blend concave arms
            arm = abs(c) ** 2.6 + abs(s) ** 2.6
            rad = r_in + (r_out - r_in) * (arm ** 1.45)
            pts.append((x0 + rad * c, y0 + rad * s))
        return pts

    draw.polygon(star_points(cx, cy, outer_r, inner_r), fill=(255, 255, 255, 250))

    # Secondary smaller sparkle top-right
    draw.polygon(
        star_points(size * 0.71, size * 0.30, size * 0.088, size * 0.025),
        fill=(211, 227, 253, 245),
    )
    # Tiny dot bottom-right
    dr = size * 0.026
    draw.ellipse(
        [size * 0.72 - dr, size * 0.67 - dr, size * 0.72 + dr, size * 0.67 + dr],
        fill=(211, 227, 253, 215),
    )

    return img


def main() -> None:
    out_icns = Path(sys.argv[1]).resolve()
    iconset = out_icns.with_suffix(".iconset")
    if iconset.exists():
        shutil.rmtree(iconset)
    iconset.mkdir(parents=True, exist_ok=True)

    base = draw_icon(1024)
    sizes = [
        (16, "icon_16x16.png"),
        (32, "icon_16x16@2x.png"),
        (32, "icon_32x32.png"),
        (64, "icon_32x32@2x.png"),
        (128, "icon_128x128.png"),
        (256, "icon_128x128@2x.png"),
        (256, "icon_256x256.png"),
        (512, "icon_256x256@2x.png"),
        (512, "icon_512x512.png"),
        (1024, "icon_512x512@2x.png"),
    ]
    for sz, name in sizes:
        resized = base.resize((sz, sz), Image.Resampling.LANCZOS)
        resized.save(iconset / name)

    subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(out_icns)], check=True)
    shutil.rmtree(iconset)
    print(f"Generated {out_icns}")


if __name__ == "__main__":
    main()
