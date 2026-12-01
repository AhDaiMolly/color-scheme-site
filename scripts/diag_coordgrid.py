#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成「坐标取点图」：裁剪区域 + 25px 细网格 + 四周坐标轴标签。

用法：python3 scripts/diag_coordgrid.py collar 330 80 700 460
输出：artifacts/boundary_diag/pick_<name>.png
"""
from __future__ import annotations

import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(os.path.dirname(ROOT), "src_polo.png")
OUT = os.path.join(os.path.dirname(ROOT), "artifacts", "boundary_diag")
ZOOM = 2


def pick(name: str, x0: int, y0: int, x1: int, y1: int) -> None:
    base = Image.open(SRC).convert("RGB")
    crop = base.crop((x0, y0, x1, y1)).resize(((x1 - x0) * ZOOM, (y1 - y0) * ZOOM), Image.LANCZOS)
    pad_l, pad_t, pad_r, pad_b = 46, 30, 12, 26
    canvas = Image.new("RGB", (crop.width + pad_l + pad_r, crop.height + pad_t + pad_b), (255, 255, 255))
    canvas.paste(crop, (pad_l, pad_t))
    d = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)
    except Exception:
        font = ImageFont.load_default()

    # 25px 细网格（青），100px 主网格（红）
    for ox in range(x0 - x0 % 25, x1 + 1, 25):
        X = pad_l + (ox - x0) * ZOOM
        major = (ox % 100 == 0)
        d.line([(X, pad_t), (X, pad_t + crop.height)], fill=(255, 0, 0) if major else (0, 190, 255), width=1)
        d.text((X - 12, pad_t - 18), str(ox), fill=(200, 0, 0), font=font)
    for oy in range(y0 - y0 % 25, y1 + 1, 25):
        Y = pad_t + (oy - y0) * ZOOM
        major = (oy % 100 == 0)
        d.line([(pad_l, Y), (pad_l + crop.width, Y)], fill=(255, 0, 0) if major else (0, 190, 255), width=1)
        d.text((4, Y - 7), str(oy), fill=(200, 0, 0), font=font)
    path = os.path.join(OUT, f"pick_{name}.png")
    canvas.save(path)
    print(path, canvas.size)


if __name__ == "__main__":
    a = sys.argv
    pick(a[1], int(a[2]), int(a[3]), int(a[4]), int(a[5]))
