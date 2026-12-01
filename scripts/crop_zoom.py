#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""放大裁剪 + 细网格，用于精确描点。用法：python3 crop_zoom.py <src> <outdir>"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

SRC, OUTDIR = sys.argv[1], sys.argv[2]
os.makedirs(OUTDIR, exist_ok=True)
im = Image.open(SRC).convert("RGB")

REGIONS = {
    "collar": (300, 60, 740, 460, 2),
    "sleeve_left": (30, 140, 430, 640, 2),
    "sleeve_right": (700, 220, 1280, 700, 2),
    "hem": (150, 660, 800, 900, 2),
}

try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 16)
except Exception:
    font = ImageFont.load_default()

for name, (x0, y0, x1, y1, scale) in REGIONS.items():
    crop = im.crop((x0, y0, x1, y1))
    crop = crop.resize((crop.width * scale, crop.height * scale), Image.LANCZOS)
    d = ImageDraw.Draw(crop)
    # 每 20 原图像素一条线
    step = 20
    for x in range(x0 - x0 % step, x1 + 1, step):
        px = (x - x0) * scale
        if px < 0 or px >= crop.width:
            continue
        major = x % 100 == 0
        d.line([(px, 0), (px, crop.height)], fill=(255, 0, 0) if major else (0, 150, 255), width=2 if major else 1)
        if major:
            d.text((px + 2, 2), str(x), fill=(255, 255, 0), font=font)
    for y in range(y0 - y0 % step, y1 + 1, step):
        py = (y - y0) * scale
        if py < 0 or py >= crop.height:
            continue
        major = y % 100 == 0
        d.line([(0, py), (crop.width, py)], fill=(255, 0, 0) if major else (0, 150, 255), width=2 if major else 1)
        if major:
            d.text((2, py + 1), str(y), fill=(255, 255, 0), font=font)
    out = os.path.join(OUTDIR, f"zoom_{name}.png")
    crop.save(out)
    print("wrote", out, crop.size)
