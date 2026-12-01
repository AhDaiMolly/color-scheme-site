#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""对增强图做放大裁片（带 10/50px 网格）。用法：python3 zoom_crop.py <src> <outdir> <name:x0,y0,x1,y1;...>
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

SRC, OUTDIR, SPEC_S = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUTDIR, exist_ok=True)
im = Image.open(SRC).convert("RGB")
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 14)
except Exception:
    font = ImageFont.load_default()
SCALE = 2
for part in SPEC_S.split(";"):
    if not part.strip():
        continue
    name, box = part.split(":")
    x0, y0, x1, y1 = [int(v) for v in box.split(",")]
    crop = im.crop((x0, y0, x1, y1))
    crop = crop.resize((crop.width * SCALE, crop.height * SCALE), Image.LANCZOS)
    d = ImageDraw.Draw(crop)
    for x in range(x0 - x0 % 10, x1 + 1, 10):
        px = (x - x0) * SCALE
        if 0 <= px < crop.width:
            major = x % 50 == 0
            d.line([(px, 0), (px, crop.height)], fill=(255, 40, 40) if major else (150, 220, 255), width=2 if major else 1)
            if major:
                d.text((px + 2, 2), str(x), fill=(255, 255, 0), font=font)
    for y in range(y0 - y0 % 10, y1 + 1, 10):
        py = (y - y0) * SCALE
        if 0 <= py < crop.height:
            major = y % 50 == 0
            d.line([(0, py), (crop.width, py)], fill=(255, 40, 40) if major else (150, 220, 255), width=2 if major else 1)
            if major:
                d.text((2, py + 1), str(y), fill=(255, 255, 0), font=font)
    out = os.path.join(OUTDIR, f"{name}.png")
    crop.save(out)
    print("wrote", out, crop.size)
