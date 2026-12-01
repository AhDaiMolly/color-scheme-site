#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""人工精标多边形的可视化校对工具。

用法:
    python3 anno_check.py <source.png> <polys.json> <out.png> [--view full|collar|cuff|hem]

polys.json 结构（与 scripts/polo_masks_manual.json 的 assign/erase 一致）:
    {"assign": {"<region>": [[[x,y],...], ...]}, "erase": {...}, "neckHole": {...}}

输出：原图上叠加区域填充 + 轮廓线 + 坐标网格，用于核对多边形是否贴着缝线。
"""
import json
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw

PALETTE = {
    "collar": (235, 60, 60), "placket": (255, 150, 0), "body": (40, 200, 80),
    "sleeve_left": (60, 130, 245), "sleeve_right": (150, 60, 230),
    "cuff_left": (240, 60, 170), "cuff_right": (240, 200, 40), "hem": (20, 190, 200),
}
VIEWS = {
    "full": None,
    "collar": (330, 80, 690, 460),
    "cuff": (250, 430, 440, 630),
    "cuffr": (1030, 430, 1280, 690),
    "hem": (140, 630, 740, 900),
    "right": (580, 180, 1280, 700),
}


def draw_grid(img, step=50):
    d = ImageDraw.Draw(img)
    W, H = img.size
    for gx in range(0, W, step):
        col = (255, 40, 40) if gx % 200 == 0 else (110, 175, 245)
        d.line([(gx, 0), (gx, H)], fill=col, width=1)
        if gx % 100 == 0:
            d.text((gx + 2, 2), str(gx), fill=(255, 40, 40))
    for gy in range(0, H, step):
        col = (255, 40, 40) if gy % 200 == 0 else (110, 175, 245)
        d.line([(0, gy), (W, gy)], fill=col, width=1)
        if gy % 100 == 0:
            d.text((2, gy + 2), str(gy), fill=(255, 40, 40))
    return img


def main():
    src, poly_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
    view = "full"
    if "--view" in sys.argv:
        view = sys.argv[sys.argv.index("--view") + 1]
    data = json.load(open(poly_path, encoding="utf-8"))
    base = Image.open(src).convert("RGB")
    arr = np.asarray(base).copy()

    for kind in ("assign", "erase"):
        for name, polys in (data.get(kind) or {}).items():
            col = PALETTE.get(name, (255, 255, 0))
            m = np.zeros(arr.shape[:2], np.uint8)
            for p in polys:
                cv2.fillPoly(m, [np.asarray(p, np.int32)], 1)
            if kind == "assign":
                arr[m > 0] = (0.55 * arr[m > 0] + 0.45 * np.array(col)).astype(np.uint8)
            else:
                arr[m > 0] = (0.55 * arr[m > 0] + 0.45 * np.array((0, 0, 0))).astype(np.uint8)
            for p in polys:
                cv2.polylines(arr, [np.asarray(p, np.int32)], True, col, 2)

    img = Image.fromarray(arr)
    if view != "full":
        x0, y0, x1, y1 = VIEWS[view]
        img = img.crop((x0, y0, x1, y1)).resize(((x1 - x0) * 2, (y1 - y0) * 2), Image.LANCZOS)
    img = draw_grid(img, 25 if view != "full" else 50)
    img.save(out)
    print("->", out, img.size)


if __name__ == "__main__":
    main()
