#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""离线复现前端的 Canvas 2D 合成，检查换色后是否还有白缝。

运行时逻辑（见 src/components/PoloSweaterSVG/index.tsx）：
    fillRect(选色) -> globalCompositeOperation='multiply' 画贴图 -> 'destination-in' 再画贴图
本脚本用 numpy 复现同一套合成，并把结果与「无分区（整片原图）」做差异，
差异里出现的白色像素即为裁片之间漏底（白缝）。
"""
from __future__ import annotations

import argparse
import json
import os

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "src", "data", "poloRegions.json")
POLO = os.path.join(ROOT, "public", "polo")

STAGE = (242, 243, 245)


def composite(regions, colors, stage=STAGE):
    W = regions[0]["canvasW"]
    H = regions[0]["canvasH"]
    canvas = np.zeros((H, W, 3), np.float64)
    canvas[:, :] = stage
    for r in regions:
        tex = Image.open(os.path.join(ROOT, "public", r["tex"])).convert("RGBA")
        tex = np.asarray(tex).astype(np.float64)
        tb = r["texBox"]
        h, w = tb["h"], tb["w"]
        rgba = tex[:h, :w]
        a = (rgba[..., 3:4] / 255.0)
        # 全部保持 0..255 标度：tone 是贴图灰度系数(0..255)，color 是选色(0..255)
        tone = rgba[..., :3]
        color = np.array(colors.get(r["blockId"], (237, 233, 226)), np.float64)
        # 运行时语义：先 fillRect(选色)，再以 'multiply' 叠贴图 → 颜色 × 明暗系数
        mult = color * (tone / 255.0)
        base = canvas[tb["y"]:tb["y"] + h, tb["x"]:tb["x"] + w]
        canvas[tb["y"]:tb["y"] + h, tb["x"]:tb["x"] + w] = base * (1 - a) + mult * a
    return canvas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="../artifacts/regions/recolor_preview.png")
    ap.add_argument("--gap-out", default="../artifacts/regions/gap_after.png")
    args = ap.parse_args()

    man = json.load(open(MANIFEST, encoding="utf-8"))
    W, H = man["canvas"]["w"], man["canvas"]["h"]
    regions = []
    for r in man["regions"]:
        r = dict(r)
        r["canvasW"], r["canvasH"] = W, H
        regions.append(r)

    colors = {
        "collar": (0xB2, 0x22, 0x22),   # 砖红
        "body": (0x00, 0x00, 0x80),     # 藏蓝
        "sleeve": (0x00, 0x00, 0x80),
        "hem_rib": (0x00, 0x00, 0x80),
        "cuff_rib": (0x00, 0x00, 0x80),
    }
    out = composite(regions, colors)
    Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(args.out)
    print("→ 换色预览", args.out)

    # 白缝检测：成品像素接近纯白（>245 且低饱和）即为漏底
    mx = out.max(axis=2)
    mn = out.min(axis=2)
    white = (mx > 245) & ((mx - mn) < 10)
    # 只统计剪影内部区域：原图中剪影内像素
    src = np.asarray(Image.open(os.path.join(ROOT, "..", "new_polo.jpg")).convert("RGB")).astype(np.float64)
    lum = src.mean(axis=2)
    inner = lum < 250
    print(f"  换色后近白像素（全体）: {int(white.sum())}")
    print(f"  换色后近白像素（原图衣身范围内）: {int((white & inner).sum())}")

    gap = np.zeros((H, W, 3), np.uint8)
    gap[white] = (255, 0, 0)
    Image.fromarray(gap).save(args.gap_out)
    print("→ 缝隙图", args.gap_out)


if __name__ == "__main__":
    main()
