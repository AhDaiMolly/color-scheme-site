#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成「人工精标参考图」：把需要手标的几个区域裁出来，拼成一张带 25px 坐标网格的大图。

用法: python3 make_annotation_sheet.py <source.png> <out.png>
"""
import sys

from PIL import Image, ImageDraw

CROPS = [
    ("collar+placket", (330, 80, 690, 450)),
    ("cuff_left", (250, 440, 430, 620)),
    ("cuff_right", (1040, 430, 1280, 680)),
    ("hem_bottom", (140, 640, 740, 900)),
]
ZOOM = 2.4


def grid(img, ox, oy, step=25):
    out = img.copy()
    d = ImageDraw.Draw(out)
    W, H = out.size
    for gx in range(ox - ox % step, ox + int(W / ZOOM) + step, step):
        px = int((gx - ox) * ZOOM)
        if 0 <= px < W:
            col = (255, 60, 60) if gx % 100 == 0 else (90, 170, 255)
            d.line([(px, 0), (px, H)], fill=col, width=1)
            if gx % 50 == 0:
                d.text((px + 2, 2), str(gx), fill=(255, 40, 40))
    for gy in range(oy - oy % step, oy + int(H / ZOOM) + step, step):
        py = int((gy - oy) * ZOOM)
        if 0 <= py < H:
            col = (255, 60, 60) if gy % 100 == 0 else (90, 170, 255)
            d.line([(0, py), (W, py)], fill=col, width=1)
            if gy % 50 == 0:
                d.text((2, py + 2), str(gy), fill=(255, 40, 40))
    return out


def main():
    src, out = sys.argv[1], sys.argv[2]
    base = Image.open(src).convert("RGB")
    tiles = []
    for name, (x0, y0, x1, y1) in CROPS:
        c = base.crop((x0, y0, x1, y1)).resize(
            (int((x1 - x0) * ZOOM), int((y1 - y0) * ZOOM)), Image.LANCZOS)
        c = grid(c, x0, y0)
        lab = Image.new("RGB", (c.width, c.height + 18), (20, 20, 20))
        lab.paste(c, (0, 18))
        ImageDraw.Draw(lab).text((4, 3), f"{name}  x{x0}-{x1} y{y0}-{y1}", fill=(255, 255, 120))
        tiles.append(lab)

    TW = max(t.width for t in tiles)
    H = sum(t.height for t in tiles) + 8 * (len(tiles) - 1)
    sheet = Image.new("RGB", (TW, H), (15, 15, 15))
    y = 0
    for t in tiles:
        sheet.paste(t, (0, y))
        y += t.height + 8
    sheet.save(out)
    print("->", out, sheet.size)


if __name__ == "__main__":
    main()
