#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""罗纹袖口 / 下摆罗纹的纹理能量检测。

罗纹布有明显的周期性竖纹 ⇒ 局部高通能量显著高于平滑布面。
用「局部高通标准差」把罗纹带从衣身/袖子里分出来，避免人工框选。
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(os.path.dirname(ROOT), "src_polo.png")


def rib_energy(lum: np.ndarray) -> np.ndarray:
    hp = lum - cv2.GaussianBlur(lum, (0, 0), 2.2)
    e = cv2.blur(hp * hp, (11, 11))
    return np.sqrt(np.clip(e, 0, None))


def report(name: str, rib: np.ndarray, box, thr_pct: float = 88.0):
    x0, y0, x1, y1 = box
    sub = rib[y0:y1, x0:x1]
    thr = np.percentile(sub, thr_pct)
    m = (sub >= thr).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    n, lab, st, cen = cv2.connectedComponentsWithStats(m, 8)
    if n <= 1:
        print(f"[{name}] 未检出罗纹")
        return
    order = np.argsort(-st[1:, cv2.CC_STAT_AREA])[:3] + 1
    for i in order:
        a = st[i, cv2.CC_STAT_AREA]
        bx, by, bw, bh = st[i, :4]
        print(f"[{name}] 连通块 area={a:6d}  bbox=({bx + x0},{by + y0})-({bx + x0 + bw},{by + y0 + bh})  "
              f"centroid=({cen[i][0] + x0:.0f},{cen[i][1] + y0:.0f})")


def main() -> int:
    rgb = np.asarray(Image.open(SRC).convert("RGB")).astype(np.float64)
    lum = cv2.GaussianBlur(rgb.mean(axis=2), (0, 0), 1.0)
    rib = rib_energy(lum)

    report("cuff_left", rib, (230, 420, 420, 620), 90)
    report("cuff_right", rib, (1080, 470, 1280, 680), 90)
    report("hem", rib, (150, 660, 720, 900), 90)
    report("collar", rib, (340, 90, 680, 290), 92)
    report("placket", rib, (460, 230, 540, 430), 92)

    # 全图里最强罗纹区域的分布（帮助确认下摆罗纹实际位置）
    thr = np.percentile(rib[rib > 5], 99.0)
    m = (rib >= thr).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
    n, lab, st, cen = cv2.connectedComponentsWithStats(m, 8)
    print("\n[global] 最强罗纹连通块 top6:")
    order = np.argsort(-st[1:, cv2.CC_STAT_AREA])[:6] + 1
    for i in order:
        bx, by, bw, bh = st[i, :4]
        print(f"   area={st[i, cv2.CC_STAT_AREA]:6d} bbox=({bx},{by})-({bx + bw},{by + bh})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
