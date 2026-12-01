#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""诊断：当前自动分割（watershed）的边界与真实缝线差多少。

产出
----
1. `boundary_overlay.png`：分区边界描色叠在原图上
2. `zoom_<name>.png`：关键缝线放大对照（上=原图  下=边界叠加）
3. 量化指标：
   - `seam_offset_px`：边界像素到最近「真实缝线脊线」的像素距离分布
     （脊线 = 衣身内部高通响应的强响应点，即接缝/压线/褶皱暗线）
   - 边界是否落在衣身平坦布面上（缝线距离大 ⇒ 边界凭空画的）
"""
from __future__ import annotations

import json
import os
import sys

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_polo_assets as B  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(os.path.dirname(ROOT), "src_polo.png")
OUT = os.path.join(os.path.dirname(ROOT), "artifacts", "boundary_diag")

PALETTE = {
    "collar": (230, 40, 40), "placket": (255, 140, 0), "body": (40, 200, 70),
    "sleeve_left": (60, 130, 245), "sleeve_right": (150, 60, 230),
    "cuff_left": (240, 60, 170), "cuff_right": (245, 200, 40), "hem": (30, 190, 200),
}


def build_labels():
    photo = Image.open(SRC).convert("RGB")
    rgb = np.asarray(photo).astype(np.float64)
    lum = rgb.mean(axis=2)
    sil = B.garment_mask(lum)
    seeds = json.load(open(B.SEEDS, encoding="utf-8"))["regions"]
    lab = B.watershed_labels(lum, sil, seeds)
    lab = B.apply_overrides(lab, sil)
    lab = B.smooth_labels(lab, sil)
    lab[lab > len(B.NAMES)] = 0
    lab[sil == 0] = 0
    lab = B.fill_gaps(lab, sil)
    return photo, rgb, lum, sil, lab


def highpass(lum: np.ndarray) -> np.ndarray:
    blur = cv2.GaussianBlur(lum, (0, 0), 2.0)
    return np.abs(lum - blur)


def seam_ridge(lum: np.ndarray, sil: np.ndarray) -> np.ndarray:
    """衣身内部的强缝线/压线脊线：高通响应 > 衣内 99.5 分位。"""
    hp = highpass(lum)
    inner = sil > 0
    thr = float(np.percentile(hp[inner], 99.5))
    ridge = ((hp >= thr) & inner).astype(np.uint8)
    ridge = cv2.dilate(ridge, np.ones((3, 3), np.uint8))
    return ridge


def main() -> int:
    os.makedirs(OUT, exist_ok=True)
    photo, rgb, lum, sil, lab = build_labels()
    ridge = seam_ridge(lum, sil)
    dist_to_ridge = cv2.distanceTransform(1 - ridge, cv2.DIST_L2, 5)

    # ---- 1. 边界叠加 ----
    bgr = rgb.astype(np.uint8).copy()
    for nm in B.NAMES:
        m = (lab == B.IDX[nm]).astype(np.uint8)
        edge = cv2.morphologyEx(m, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
        bgr[edge > 0] = PALETTE[nm]
    Image.fromarray(bgr).save(os.path.join(OUT, "boundary_overlay.png"))

    # ---- 2. 量化：内部边界到真实缝线的距离 ----
    report = {"regions": {}}
    for nm in B.NAMES:
        m = (lab == B.IDX[nm]).astype(np.uint8)
        edge = cv2.morphologyEx(m, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0
        # 只统计「内部边界」：外侧仍是衣身（不是剪影外沿）
        outer = cv2.dilate(m, np.ones((3, 3), np.uint8))
        shell = outer & (sil > 0) & (m == 0)      # 该片的「外侧」像素
        internal = edge & (cv2.dilate(sil, np.ones((5, 5), np.uint8)) > 0)
        # 排除紧贴剪影外沿的那一圈（桌面 ⇒ 梯度巨大但不是缝线）
        sil_edge = cv2.morphologyEx(sil, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0
        internal = internal & ~sil_edge
        if internal.sum() == 0:
            continue
        d = dist_to_ridge[internal]
        d = d[np.isfinite(d)]
        report["regions"][nm] = {
            "area_px": int(m.sum()),
            "internal_edge_px": int(internal.sum()),
            "seam_offset_median_px": round(float(np.median(d)), 2),
            "seam_offset_p90_px": round(float(np.percentile(d, 90)), 2),
            "seam_offset_max_px": round(float(d.max()), 2),
            "frac_edge_far_from_seam(>6px)": round(float((d > 6).mean()), 3),
        }
    with open(os.path.join(OUT, "metrics.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(f"{'region':14s} {'edge_px':>8s} {'med':>7s} {'p90':>7s} {'max':>7s} {'>6px%':>7s}")
    for nm, v in report["regions"].items():
        print(f"{nm:14s} {v['internal_edge_px']:8d} {v['seam_offset_median_px']:7.2f} "
              f"{v['seam_offset_p90_px']:7.2f} {v['seam_offset_max_px']:7.2f} "
              f"{v['frac_edge_far_from_seam(>6px)']*100:6.1f}%")

    # ---- 3. 关键缝线放大对照 ----
    zooms = {
        "left_shoulder": (120, 140, 400, 560),
        "right_armhole": (560, 180, 860, 620),
        "collar_placket": (330, 90, 680, 450),
        "left_cuff": (250, 430, 440, 620),
        "hem_band": (140, 640, 760, 900),
        "right_cuff": (1060, 450, 1280, 680),
    }
    for name, (x0, y0, x1, y1) in zooms.items():
        pad = 6
        w2, h2 = (x1 - x0 + 2 * pad) * 2, (y1 - y0 + 2 * pad) * 2
        a = photo.crop((x0 - pad, y0 - pad, x1 + pad, y1 + pad)).resize((w2, h2), Image.LANCZOS)
        b = Image.fromarray(bgr).crop((x0 - pad, y0 - pad, x1 + pad, y1 + pad)).resize((w2, h2), Image.LANCZOS)
        canvas = Image.new("RGB", (w2, h2 * 2 + 8), (255, 255, 255))
        canvas.paste(a, (0, 0))
        canvas.paste(b, (0, h2 + 8))
        canvas.save(os.path.join(OUT, f"zoom_{name}.png"))
    print("→", OUT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
