#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""分析新样式图：前景（衣服）轮廓 + 坐标网格调试图，用于手工描色块多边形。"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SRC = sys.argv[1]
OUT = sys.argv[2]

im = Image.open(SRC).convert("RGB")
W, H = im.size
rgb = np.asarray(im).astype(np.float64)
lum = rgb.mean(axis=2)

# 背景是深灰；衣服是奶白。用亮度阈值分前景
print(f"image {W}x{H}")
print("lum percentiles:", [float(f"{np.percentile(lum, p):.1f}") for p in (1, 5, 25, 50, 75, 95, 99)])
fg = lum > 120.0
print("fg ratio %.3f" % (fg.mean(),))

ys, xs = np.nonzero(fg)
print("fg bbox x:[%d,%d] y:[%d,%d]" % (xs.min(), xs.max(), ys.min(), ys.max()))

# 行/列剖面，帮着定位下摆罗纹、袖口
rows = fg.sum(axis=1)
cols = fg.sum(axis=0)
print("row width every 40px:")
for y in range(0, H, 40):
    print("  y=%4d width=%4d  xrange=%s" % (y, rows[y], (
        (int(np.nonzero(fg[y])[0][0]), int(np.nonzero(fg[y])[0][-1])) if rows[y] else None)))

# 网格调试图
vis = im.copy()
d = ImageDraw.Draw(vis)
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 14)
except Exception:
    font = ImageFont.load_default()
for x in range(0, W, 50):
    color = (255, 0, 0) if x % 100 == 0 else (0, 160, 255)
    d.line([(x, 0), (x, H)], fill=color, width=1)
    if x % 100 == 0:
        d.text((x + 2, 4), str(x), fill=(255, 255, 0), font=font)
        d.text((x + 2, H - 20), str(x), fill=(255, 255, 0), font=font)
for y in range(0, H, 50):
    color = (255, 0, 0) if y % 100 == 0 else (0, 160, 255)
    d.line([(0, y), (W, y)], fill=color, width=1)
    if y % 100 == 0:
        d.text((2, y + 1), str(y), fill=(255, 255, 0), font=font)
        d.text((W - 40, y + 1), str(y), fill=(255, 255, 0), font=font)
vis.save(OUT)
print("wrote", OUT)
