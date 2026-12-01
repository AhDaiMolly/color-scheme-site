#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把白衣区域 180..250 的亮度拉伸到 0..255，接缝与褶皱变成明显灰阶。
用法：python3 seamview.py <src> <outdir>
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

SRC, OUTDIR = sys.argv[1], sys.argv[2]
os.makedirs(OUTDIR, exist_ok=True)
im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(np.float32)
lum = a.mean(axis=2)
lo, hi = 178.0, 250.0
g = np.clip((lum - lo) / (hi - lo) * 255.0, 0, 255).astype(np.uint8)
Image.fromarray(g, "L").save(os.path.join(OUTDIR, "seam_full.png"))

# 叠加少量原始色（保留衣物与背景边界可辨）
rgb = np.clip((a - lo) / (hi - lo) * 255.0, 0, 255)
rgb[lum <= lo] = np.array([40, 40, 60])
Image.fromarray(rgb.astype(np.uint8)).save(os.path.join(OUTDIR, "seam_rgb.png"))
print("wrote", OUTDIR)
