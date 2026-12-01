#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""细网格放大裁图：10px 细线 / 50px 粗线，3 倍放大，用于精确描点。
用法：python3 zoom_fine.py <src> <outdir> [name:x0,y0,x1,y1,...]
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

SRC, OUTDIR = sys.argv[1], sys.argv[2]
os.makedirs(OUTDIR, exist_ok=True)
im = Image.open(SRC).convert("RGB")

DEFAULT = {
    "raglan_left": (170, 170, 430, 530),
    "raglan_right": (590, 170, 830, 530),
    "hem_line": (150, 660, 780, 830),
    "cuff_left": (250, 440, 460, 650),
    "cuff_right": (1030, 500, 1280, 730),
    "collar_full": (330, 70, 700, 350),
}
SPEC = {}
if len(sys.argv) > 3:
    for part in sys.argv[3].split(";"):
        name, box = part.split(":")
        x0, y0, x1, y1 = [int(v) for v in box.split(",")]
        SPEC[name] = (x0, y0, x1, y1)
else:
    SPEC = DEFAULT

try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 14)
except Exception:
    font = ImageFont.load_default()

SCALE = 3
for name, (x0, y0, x1, y1) in SPEC.items():
    crop = im.crop((x0, y0, x1, y1))
    crop = crop.resize((crop.width * SCALE, crop.height * SCALE), Image.LANCZOS)
    d = ImageDraw.Draw(crop)
    for x in range(x0 - x0 % 10, x1 + 1, 10):
        px = (x - x0) * SCALE
        if px < 0 or px >= crop.width:
            continue
        major = x % 50 == 0
        d.line([(px, 0), (px, crop.height)], fill=(255, 40, 40) if major else (0, 160, 255), width=2 if major else 1)
        if major:
            d.text((px + 2, 2), str(x), fill=(255, 255, 0), font=font)
    for y in range(y0 - y0 % 10, y1 + 1, 10):
        py = (y - y0) * SCALE
        if py < 0 or py >= crop.height:
            continue
        major = y % 50 == 0
        d.line([(0, py), (crop.width, py)], fill=(255, 40, 40) if major else (0, 160, 255), width=2 if major else 1)
        if major:
            d.text((2, py + 1), str(y), fill=(255, 255, 0), font=font)
    out = os.path.join(OUTDIR, f"fine_{name}.png")
    crop.save(out)
    print("wrote", out, crop.size)
