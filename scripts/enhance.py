#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成对比度拉升图 / 高通（局部反差）图，便于看清白衣服上的接缝与褶皱。
用法：python3 enhance.py <src> <outdir>
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

SRC, OUTDIR = sys.argv[1], sys.argv[2]
os.makedirs(OUTDIR, exist_ok=True)
im = Image.open(SRC).convert("RGB")
a = np.asarray(im).astype(np.float32)

# 1) 高通：像素 - 大尺度模糊，再拉伸
blur = np.asarray(im.filter(ImageFilter.GaussianBlur(40))).astype(np.float32)
hp = a - blur
# 把 -40..40 映射到 0..255
hp_v = np.clip(hp * 3.0 + 128, 0, 255).astype(np.uint8)
Image.fromarray(hp_v).save(os.path.join(OUTDIR, "highpass.png"))

# 2) 仅衣身区域做直方图拉伸（白色区域）
lum = a.mean(axis=2)
mask = lum > 150
lo, hi = np.percentile(lum[mask], 2), np.percentile(lum[mask], 98)
st = np.clip((a - lo) / max(hi - lo, 1) * 255, 0, 255).astype(np.uint8)
Image.fromarray(st).save(os.path.join(OUTDIR, "stretch.png"))
print("lo/hi", float(f"{lo:.1f}"), float(f"{hi:.1f}"))

# 3) 高通灰度 + 伪彩，接缝更醒目
g = hp.mean(axis=2)
gv = np.clip(g * 6.0 + 128, 0, 255).astype(np.uint8)
Image.fromarray(gv).convert("L").save(os.path.join(OUTDIR, "highpass_gray.png"))
print("wrote", OUTDIR)
