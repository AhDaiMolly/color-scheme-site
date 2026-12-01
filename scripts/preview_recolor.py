#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""运行时 Canvas 2D 合成的高保真离线复现（用于离线 QA / 截图）。

复刻 site/src/components/PoloSweaterSVG/index.tsx 的像素运算：
  off.fillRect(color)                 -> 纯色底
  off.globalCompositeOperation='multiply'; drawImage(shade)   -> color * tone
  off.globalCompositeOperation='destination-in'; drawImage(mask) -> alpha *= alphaMask
  ctx.drawImage(off)                 -> source-over 叠加到舞台

用法:
    python3 preview_recolor.py --source src_polo.png --manifest site/src/data/poloRegions.json \
        --scheme '{"collar":"#8E1B2E","body":"#1F3A8A","sleeve":"#1F3A8A","hem_rib":"#1F3A8A","cuff_rib":"#1F3A8A"}' \
        --out out.png [--zoom box]
"""
import argparse
import json
import os

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def hex2rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float64)


def compose(photo_rgb, manifest, scheme):
    W, H = manifest["canvas"]["w"], manifest["canvas"]["h"]
    stage = np.ones((H, W, 4), np.float64)
    stage[..., 3] = 0.0
    bg = manifest["render"].get("stageBackground", "#FFFFFF")
    stage[..., :3] = hex2rgb(bg) / 255.0
    stage[..., 3] = 1.0
    acc_rgb = np.zeros((H, W, 3), np.float64)
    acc_a = np.zeros((H, W), np.float64)

    for r in manifest["regions"]:
        color = scheme.get(r["blockId"], r["defaultColor"])
        c = hex2rgb(color)
        tb = r["texBox"]
        shade = Image.open(os.path.join(ROOT, "public", r["texShade"])).convert("RGBA")
        mask = Image.open(os.path.join(ROOT, "public", r["tex"])).convert("RGBA")
        sh = np.zeros((tb["h"], tb["w"], 4), np.float64)
        mk = np.zeros((tb["h"], tb["w"], 4), np.float64)
        sh[...] = np.asarray(shade).astype(np.float64)
        mk[...] = np.asarray(mask).astype(np.float64)
        tone = sh[..., :3].mean(axis=2) / 255.0            # RGB=明暗系数
        alpha = mk[..., 3] / 255.0                          # A=泊松软蒙版
        region = np.zeros((H, W), bool)
        region[tb["y"]:tb["y"] + tb["h"], tb["x"]:tb["x"] + tb["w"]] = True
        # multiply: out_rgb = color * tone ; destination-in: out_a = alpha
        rgb = np.zeros((H, W, 3), np.float64)
        a = np.zeros((H, W), np.float64)
        rgb[tb["y"]:tb["y"] + tb["h"], tb["x"]:tb["x"] + tb["w"]] = (c[None, None, :] / 255.0) * tone[..., None]
        a[tb["y"]:tb["y"] + tb["h"], tb["x"]:tb["x"] + tb["w"]] = alpha
        # 'lighter' 加法叠加（与运行时一致）：Σα=1 ⇒ 接缝处既不漏底也不过曝
        acc_rgb += rgb * a[..., None]
        acc_a += a
    stage_rgb = acc_rgb + stage[..., :3] * (1.0 - np.minimum(acc_a, 1.0))[..., None]
    return (np.clip(stage_rgb, 0, 1) * 255).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True)
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--scheme", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--crop", default=None, help="x0,y0,x1,y1")
    ap.add_argument("--zoom", type=float, default=1.0)
    args = ap.parse_args()

    manifest = json.load(open(args.manifest, encoding="utf-8"))
    scheme = json.loads(args.scheme)
    photo = Image.open(args.source).convert("RGB")
    rgb = np.asarray(photo).astype(np.float64)
    out = compose(rgb, manifest, scheme)
    img = Image.fromarray(out)
    if args.crop:
        x0, y0, x1, y1 = [int(v) for v in args.crop.split(",")]
        img = img.crop((x0, y0, x1, y1))
        if args.zoom != 1.0:
            img = img.resize((int(img.width * args.zoom), int(img.height * args.zoom)), Image.LANCZOS)
    img.save(args.out)
    print("->", args.out, img.size)


if __name__ == "__main__":
    main()
