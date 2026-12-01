#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数值化接缝检测：把「人工精标」需要的锚点坐标算出来，而不是肉眼估读。

对每个待标定的部位，沿特定方向统计亮度梯度峰值（缝线 = 亮度突变线），
输出候选 x/y 坐标，供 polo_masks_manual.json 使用。

用法：
    python3 scripts/analyze_seams.py
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(os.path.dirname(ROOT), "src_polo.png")


def load():
    im = Image.open(SRC).convert("RGB")
    return np.asarray(im).astype(np.float64), im.size[1], im.size[0]


def peaks(profile: np.ndarray, lo: int, hi: int, top: int = 8, min_gap: int = 6):
    """在 [lo,hi) 内取局部极大值，按强度排序并做最小间隔去重。"""
    seg = profile[lo:hi]
    idx = np.argsort(seg)[::-1]
    picked = []
    for i in idx:
        if len(picked) >= top:
            break
        if all(abs(int(i) + lo - p) >= min_gap for p in picked):
            picked.append(int(i) + lo)
    return [(p, round(float(profile[p]), 2)) for p in sorted(picked)]


def main() -> int:
    rgb, H, W = load()
    lum = rgb.mean(axis=2)
    lum = cv2.GaussianBlur(lum, (0, 0), 1.2)

    dx = np.abs(np.diff(lum, axis=1))
    dy = np.abs(np.diff(lum, axis=0))

    print(f"image {W}x{H}")

    # ---- 门襟：竖直缝线 → 统计列方向梯度（x 方向变化）的行均值 ----
    band = dx[250:400, 420:600].mean(axis=0)
    print("\n[placket] x 方向梯度峰值 (x, |dL/dx|)  y∈[250,400], x∈[420,600]")
    print("  ", peaks(band, 0, band.size, top=10))

    # ---- 门襟上下端：横向缝线 → 统计行方向梯度的列均值 ----
    bandv = dy[200:460, 460:545].mean(axis=1)
    print("\n[placket] y 方向梯度峰值 (y, |dL/dy|)  x∈[460,545], y∈[200,460]")
    print("  ", peaks(bandv, 0, bandv.size, top=10))

    # ---- 左袖口：右下方向带状区域，找缝线 ----
    print("\n[cuff_left] 沿 x 的梯度峰值 y∈[490,570], x∈[240,380]")
    b = dx[490:570, 240:380].mean(axis=0)
    print("  ", peaks(b, 0, b.size, top=8))

    print("\n[cuff_left] 沿 y 的梯度峰值 x∈[270,340], y∈[460,600]")
    b = dy[460:600, 270:340].mean(axis=1)
    print("  ", peaks(b, 0, b.size, top=8))

    # ---- 右袖口 ----
    print("\n[cuff_right] 沿 x 的梯度峰值 y∈[520,600], x∈[1080,1280]")
    b = dx[520:600, 1080:1280].mean(axis=0)
    print("  ", peaks(b, 0, b.size, top=8))

    print("\n[cuff_right] 沿 y 的梯度峰值 x∈[1140,1230], y∈[480,650]")
    b = dy[480:650, 1140:1230].mean(axis=1)
    print("  ", peaks(b, 0, b.size, top=8))

    # ---- 领口开孔：领子内边界是横向亮度低谷 ----
    print("\n[collar] 领口区域亮度行剖面（列均值 x∈[400,620]）")
    prof = lum[90:260, 400:620].mean(axis=1)
    for i, v in enumerate(prof):
        y = 90 + i
        if 120 <= y <= 240 and y % 5 == 0:
            print(f"   y={y:4d}  L={v:6.1f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
