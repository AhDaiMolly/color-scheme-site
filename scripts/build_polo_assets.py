#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从样式图生成 polo 领卫衣的「Canvas 2D 换色」资产。

产物
----
1. `public/polo/<region>.png`：每片一张 RGBA 图
      RGB = 明暗系数（灰度，1.0=受光面）
      A   = 裁片蒙版（相邻裁片边界重叠 1px，避免换深色时出现浅色缝）
2. `src/data/poloRegions.json`：区域清单（画布尺寸、bbox、矢量轮廓、贴图位置、
   默认色、明暗锚点、像素自检取样点）

为什么要这套资产
----------------
前端用 Canvas 2D 合成：fillRect(选色) → 'multiply' 画贴图 → 'destination-in' 画贴图，
得到「选色 × 真实布面明暗 + 精确裁形」。只用 Canvas 2D（iOS Safari 10+ 稳定支持），
不依赖 background-blend-mode / mask-image / clip-path（上一版正是这套组合，用户手机上不可靠）。

分区方式
--------
样式图是近乎纯白的平铺照，接缝色彩极弱，手工描点必然错位。所以改为自动化：
  1. 亮度阈值 → 最大连通域 → 闭运算/填洞 → 成衣剪影（自动排除右上角粉色杂物、
     右下角水印、深灰桌面）
  2. 种子多边形（scripts/seeds_new_polo.json，只需大致落在色块中央）
     + 背景标记 → 在「高通边缘增强图」上跑 watershed，让边界沿真实褶皱/接缝生长
  3. 少量「覆盖补丁」纠正 watershed 在低反差处的误判（门襟、衣身右边缘）
  4. 标签图中值平滑 → 轮廓追踪（approxPolyDP）产出矢量轮廓（点击热区用）

用法：
    python3 scripts/build_polo_assets.py --source ../new_polo.jpg --report ../artifacts/regions
"""
from __future__ import annotations

import argparse
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "src", "data", "poloRegions.json")
SEEDS = os.path.join(ROOT, "scripts", "seeds_new_polo.json")
OUT_DIR = os.path.join(ROOT, "public", "polo")

REGIONS = [
    ("collar", "collar", "polo-collar"),
    ("placket", "collar", "polo-placket"),
    ("body", "body", "polo-body"),
    ("sleeve_left", "sleeve", "polo-sleeve-left"),
    ("sleeve_right", "sleeve", "polo-sleeve-right"),
    ("cuff_left", "cuff_rib", "polo-cuff-rib-left"),
    ("cuff_right", "cuff_rib", "polo-cuff-rib-right"),
    ("hem", "hem_rib", "polo-hem-rib"),
]
NAMES = [r[0] for r in REGIONS]
IDX = {n: i + 1 for i, n in enumerate(NAMES)}

# 覆盖补丁：watershed 在低反差处会误判，这里显式纠正（坐标基于 1280x960 样式图）
OVERRIDES = [
    # 门襟（纽扣开襟）竖条：watershed 被衣身吞掉，强制归 placket
    ("placket", [[458, 246], [531, 246], [531, 428], [458, 428]]),
    # 衣身右边缘竖条：watershed 误判给右袖
    ("body", [[634, 452], [726, 452], [726, 808], [634, 808]]),
]
OVERRIDE_PRIORITY = {"placket": 100, "body": 90}   # 数值大的后写、覆盖前者

GARMENT_THRESHOLD = 175.0   # 亮度阈值（桌面约 24~140，成衣 175+）
CLOSE_KERNEL = 17
ERODE_PX = 2                # 剪影内缩：实拍边缘有一圈桌面暗影，不内缩会像描边
OVERLAP_PX = 1              # 相邻裁片蒙版重叠，消除浅色缝
DARK_CAP = 0.40             # 明暗系数下限（避免深色下褶皱变死灰块）


# --------------------------------------------------------------------------- #
def garment_mask(lum: np.ndarray) -> np.ndarray:
    core = (lum > GARMENT_THRESHOLD).astype(np.uint8)
    core = cv2.morphologyEx(core, cv2.MORPH_CLOSE, np.ones((CLOSE_KERNEL,) * 2, np.uint8))
    core = cv2.morphologyEx(core, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(core, 8)
    if n <= 1:
        raise SystemExit("未找到成衣连通域：检查阈值")
    best = max([(st[i, cv2.CC_STAT_AREA], i) for i in range(1, n)])[1]
    m = ndimage.binary_fill_holes(lab == best).astype(np.uint8)
    if ERODE_PX:
        m = cv2.erode(m, np.ones((ERODE_PX * 2 + 1,) * 2, np.uint8))
    m = ndimage.binary_fill_holes(m > 0).astype(np.uint8)
    n2, lab2, st2, _ = cv2.connectedComponentsWithStats(m, 8)
    keep = max([(st2[i, cv2.CC_STAT_AREA], i) for i in range(1, n2)])[1]
    return (lab2 == keep).astype(np.uint8)


def watershed_labels(lum: np.ndarray, sil: np.ndarray, seeds: dict) -> np.ndarray:
    H, W = lum.shape
    markers = np.zeros((H, W), dtype=np.int32)
    for nm in NAMES:
        m = np.zeros((H, W), np.uint8)
        for poly in seeds[nm]:
            cv2.fillPoly(m, [np.asarray(poly, np.int32)], 1)
        m = cv2.erode((m > 0).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
        markers[m & (sil > 0)] = IDX[nm]
    markers[sil == 0] = len(NAMES) + 1  # 背景标记（不能用 -1，否则被当成分水岭边界）
    if (markers > 0).sum() == 0:
        raise SystemExit("种子多边形全部落在剪影外：检查坐标")

    blur = cv2.GaussianBlur(lum, (0, 0), 2.0)
    hp = lum - blur
    img = cv2.cvtColor(np.clip(hp * 6.0 + 128, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
    cv2.watershed(img, markers)

    lab = markers.copy()
    lab[lab < 0] = len(NAMES) + 1
    return lab


def apply_overrides(lab: np.ndarray, sil: np.ndarray) -> np.ndarray:
    out = lab.copy()
    for name, poly in sorted(OVERRIDES, key=lambda kv: OVERRIDE_PRIORITY.get(kv[0], 0)):
        m = np.zeros(lab.shape, np.uint8)
        cv2.fillPoly(m, [np.asarray(poly, np.int32)], 1)
        sel = (m > 0) & (sil > 0)
        out[sel] = IDX[name]
    return out


def smooth_labels(lab: np.ndarray, sil: np.ndarray, k: int = 9) -> np.ndarray:
    """中值平滑标签图（消除 watershed 锯齿），并把平滑出的 0 值补回最近标签。"""
    med = cv2.medianBlur(lab.astype(np.uint8), k).astype(np.int32)
    holes = (med == 0) & (sil > 0)
    if holes.any():
        known = (med > 0) | (sil == 0)
        _, (iy, ix) = ndimage.distance_transform_edt(~known, return_indices=True)
        med[holes] = med[iy[holes], ix[holes]]
    back = (sil == 0) & (med != len(NAMES) + 1)
    med[back] = len(NAMES) + 1
    return med


def contour_path(mask: np.ndarray, eps: float = 3.0) -> str:
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cs:
        return ""
    ap = cv2.approxPolyDP(max(cs, key=cv2.contourArea), eps, True).reshape(-1, 2)
    return " ".join([f"M {ap[0][0]} {ap[0][1]}"] + [f"L {x} {y}" for x, y in ap[1:]] + ["Z"])


def median_hex(rgb: np.ndarray, mask: np.ndarray, fallback: str) -> str:
    if mask.sum() == 0:
        return fallback
    med = np.median(rgb[mask], axis=0)
    return "#" + "".join(f"{int(round(v)):02X}" for v in np.clip(med, 0, 255))


# --------------------------------------------------------------------------- #
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True)
    ap.add_argument("--report", default=None)
    args = ap.parse_args()

    photo = Image.open(args.source).convert("RGB")
    W, H = photo.size
    rgb = np.asarray(photo).astype(np.float64)
    lum = rgb.mean(axis=2)

    sil = garment_mask(lum)
    print(f"image {W}x{H}  silhouette {int(sil.sum())} px ({sil.mean()*100:.1f}%)")

    seeds = json.load(open(SEEDS, encoding="utf-8"))["regions"]
    lab = watershed_labels(lum, sil, seeds)
    lab = apply_overrides(lab, sil)
    lab = smooth_labels(lab, sil)
    lab[lab > len(NAMES)] = 0     # 背景
    lab[sil == 0] = 0

    masks = {nm: lab == IDX[nm] for nm in NAMES}
    for nm in NAMES:
        n = int(masks[nm].sum())
        if n < 300:
            raise SystemExit(f"区域 {nm} 面积过小（{n} px）：检查种子/覆盖补丁")
        print(f"  {nm:14s} {n:6d} px")

    # 逻辑色块的明暗归一化基准：同一 blockId 的多个裁片共享，
    # 保证同色相邻裁片之间明暗连续（不出现断层）
    block_px: dict[str, np.ndarray] = {}
    for nm, bid, _ in REGIONS:
        block_px[bid] = np.logical_or(block_px.get(bid, np.zeros((H, W), bool)), masks[nm])
    block_ref = {b: float(np.percentile(lum[m], 97.0)) for b, m in block_px.items()}
    block_lo = {b: float(np.percentile(lum[m], 2.0)) for b, m in block_px.items()}

    os.makedirs(OUT_DIR, exist_ok=True)
    out_regions = []

    for nm, bid, sid in REGIONS:
        base = masks[nm]
        grown = base.astype(np.uint8)
        if OVERLAP_PX:
            grown = cv2.dilate(grown, np.ones((OVERLAP_PX * 2 + 1,) * 2, np.uint8))
        grown = (grown > 0) & (sil > 0)

        ref = block_ref[bid]
        tone = np.clip(lum / max(ref, 1e-6), 0.0, 1.0)
        # 压暗端：低于 DARK_CAP 的部分收缩到 [DARK_CAP, 1]，深色下褶皱不会糊成死灰
        tone = np.where(tone < DARK_CAP, DARK_CAP + (tone - DARK_CAP) * 0.35, tone)
        tone = np.clip(tone, 0.0, 1.0) * 255.0

        ys, xs = np.nonzero(grown)
        tx0, tx1, ty0, ty1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1

        alpha = grown[ty0:ty1, tx0:tx1].astype(np.float64)
        alpha = np.clip(ndimage.gaussian_filter(alpha, 0.6), 0, 1) * 255.0

        rgba = np.zeros((ty1 - ty0, tx1 - tx0, 4), dtype=np.uint8)
        rgba[..., 0] = rgba[..., 1] = rgba[..., 2] = np.clip(tone[ty0:ty1, tx0:tx1], 0, 255).astype(np.uint8)
        rgba[..., 3] = np.nan_to_num(alpha).astype(np.uint8)
        Image.fromarray(rgba, "RGBA").save(os.path.join(OUT_DIR, f"{nm}.png"), optimize=True)

        # 默认色 = 该裁片受光面 RGB 中位数 ⇒ 未指派时渲染 ≈ 原照片
        lit = base & (lum >= np.percentile(lum[base], 90.0)) & (lum <= np.percentile(lum[base], 99.0))
        default_color = median_hex(rgb, lit if lit.sum() > 200 else base, "#EDE9E2")

        # 像素自检取样点：区域内离边界最远处（最不会被相邻裁片干扰）
        dm = cv2.distanceTransform(base.astype(np.uint8), cv2.DIST_L2, 5)
        py, px = np.unravel_index(int(np.argmax(dm)), dm.shape)

        bx, by = np.nonzero(base)[1], np.nonzero(base)[0]
        out_regions.append(
            {
                "id": nm,
                "blockId": bid,
                "svgPathId": sid,
                "bbox": {"x": int(bx.min()), "y": int(by.min()),
                         "w": int(bx.max() - bx.min() + 1), "h": int(by.max() - by.min() + 1)},
                "contour": contour_path(base),
                "tex": f"polo/{nm}.png",
                "texBox": {"x": tx0, "y": ty0, "w": tx1 - tx0, "h": ty1 - ty0},
                "defaultColor": default_color,
                "tone": {"lo": round(block_lo[bid], 1), "ref": round(ref, 1), "model": "ratio"},
                "probe": {"x": int(px), "y": int(py)},
            }
        )

    manifest = {
        "canvas": {"w": W, "h": H},
        "regions": out_regions,
        "source": "样式图（豆包 AI 生成 polo 卫衣平铺图，第二轮用户提供）",
        "render": {
            "mode": "canvas-multiply",
            "engine": "canvas2d",
            "stageBackground": "#F2F3F5",
            "overlapPx": OVERLAP_PX,
            "shrinkPx": ERODE_PX,
            "darkCap": DARK_CAP,
            "note": (
                "Canvas 2D 合成：每片 RGBA（RGB=明暗系数，A=裁片蒙版）；"
                "运行时 fillRect(选色) → globalCompositeOperation='multiply' 画贴图 → "
                "'destination-in' 再画一次以裁形。不依赖 background-blend-mode / mask-image / clip-path。"
                "样式图上不绘制任何描边或轮廓线。"
            ),
        },
    }
    with open(MANIFEST, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write("\n")

    for r in out_regions:
        print(f"  {r['id']:14s} default={r['defaultColor']} probe=({r['probe']['x']},{r['probe']['y']}) "
              f"texBox={r['texBox']['w']}x{r['texBox']['h']} contourPts={r['contour'].count('L')}")

    if args.report:
        os.makedirs(args.report, exist_ok=True)
        palette = {
            "collar": (230, 40, 40), "placket": (255, 140, 0), "body": (40, 200, 70),
            "sleeve_left": (60, 130, 245), "sleeve_right": (150, 60, 230),
            "cuff_left": (240, 60, 170), "cuff_right": (245, 200, 40), "hem": (30, 190, 200),
        }
        mv = np.zeros((H, W, 3), np.uint8)
        blend = rgb.astype(np.uint8).copy()
        for nm in NAMES:
            mv[masks[nm]] = palette[nm]
            blend[masks[nm]] = (0.55 * blend[masks[nm]] + 0.45 * np.array(palette[nm])).astype(np.uint8)
        Image.fromarray(mv).save(os.path.join(args.report, "masks.png"))
        Image.fromarray(blend).save(os.path.join(args.report, "overlay.png"))
        sv = rgb.astype(np.uint8).copy()
        sv[sil > 0] = (0.45 * sv[sil > 0] + 0.55 * np.array([0, 200, 120])).astype(np.uint8)
        Image.fromarray(sv).save(os.path.join(args.report, "silhouette.png"))
        print("→ 诊断图", args.report)
    print("→ 资产", OUT_DIR)
    return 0


if __name__ == "__main__":
    sys.exit(main())
