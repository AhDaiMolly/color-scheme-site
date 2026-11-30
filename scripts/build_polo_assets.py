#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从实拍样例图生成 polo 领卫衣的换色贴图资产。

渲染模型（路线 A：照片分区 + multiply 保留明暗）
------------------------------------------------
每个物理裁片（领 / 门襟 / 衣身 / 左袖 / 右袖 / 左袖口 / 右袖口 / 下摆）产出一张
RGBA PNG：RGB 通道是「明暗系数」灰度图（白 = 该处不下压色），A 通道是裁片轮廓
（含 2px 外扩，用来消除裁片交界的浅色缝）。前端把用户选的颜色放在
`background-color`，把这张图放在 `background-image`，两者用
`background-blend-mode: multiply` 合成 ⇒ 颜色 × 真实布面明暗。

印花（库洛米）与领口粉色波浪缝线单独产出一层 RGBA 覆盖图，
放在最上层、不参与换色，因此无论衣身/领子换成什么颜色，
印花与缝线都保持原样（与用户认可的 AI 效果图一致）。

用法：
    python3 scripts/build_polo_assets.py --source /path/to/polo-sample.jpg

注意：实拍原图不随仓库分发，脚本通过 --source 传入。
"""
from __future__ import annotations

import argparse
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "src", "data", "poloRegions.json")
OUT_DIR = os.path.join(ROOT, "public", "polo")

# 裁片轮廓外扩像素数：用来盖住裁片之间的缝隙（换深色时的「浅色缝」）
DILATE_PX = 2
# 明暗曲线的暗端锚点：lo = min(p_lo, p_hi * DARK_RATIO)
DARK_RATIO = 0.40


# --------------------------------------------------------------------------- #
# 轮廓解析与栅格化
# --------------------------------------------------------------------------- #
def parse_path(d: str):
    """把 'M x y L x y ... Z' 解析成顶点列表。"""
    toks = d.replace(",", " ").split()
    pts, i = [], 0
    while i < len(toks):
        if toks[i] in ("M", "L"):
            pts.append((float(toks[i + 1]), float(toks[i + 2])))
            i += 3
        else:
            i += 1
    return pts


def fill_polygon(pts, width, height):
    """扫描线（even-odd）填充闭合多边形。"""
    p = np.asarray(pts, dtype=np.float64)
    if len(p) < 3:
        return np.zeros((height, width), dtype=bool)
    x0, y0 = p[:, 0], p[:, 1]
    x1, y1 = np.roll(x0, -1), np.roll(y0, -1)
    mask = np.zeros((height, width), dtype=bool)
    for y in range(max(0, int(np.floor(y0.min()))), min(height - 1, int(np.ceil(y0.max()))) + 1):
        yc = y + 0.5
        hit = ((y0 <= yc) & (y1 > yc)) | ((y1 <= yc) & (y0 > yc))
        if not hit.any():
            continue
        idx = np.nonzero(hit)[0]
        xs = np.array([x0[i] + (yc - y0[i]) / (y1[i] - y0[i]) * (x1[i] - x0[i]) for i in idx])
        xs.sort()
        for k in range(0, len(xs) - 1, 2):
            ia, ib = int(np.ceil(xs[k] - 0.5)), int(np.floor(xs[k + 1] - 0.5))
            if ib >= ia:
                mask[y, max(0, ia):min(width, ib + 1)] = True
    return mask


# --------------------------------------------------------------------------- #
# 颜色工具
# --------------------------------------------------------------------------- #
def srgb_to_lab(rgb: np.ndarray) -> np.ndarray:
    """sRGB(0..1) → CIE Lab(D65)。"""
    c = rgb.astype(np.float64) / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m = np.array(
        [
            [0.4124564, 0.3575761, 0.1804375],
            [0.2126729, 0.7151522, 0.0721750],
            [0.0193339, 0.1191920, 0.9503041],
        ]
    )
    xyz = lin @ m.T
    white = np.array([0.95047, 1.0, 1.08883])
    t = xyz / white
    d = 6.0 / 29.0
    f = np.where(t > d ** 3, np.cbrt(t), t / (3 * d * d) + 4.0 / 29.0)
    L = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], axis=-1)


def median_color(rgb: np.ndarray, mask: np.ndarray) -> str:
    """区域内的代表色（RGB 中位数）→ #RRGGBB。"""
    if mask.sum() == 0:
        return "#CCCCCC"
    med = np.median(rgb[mask], axis=0)
    return "#" + "".join(f"{int(round(v)):02X}" for v in np.clip(med, 0, 255))


# --------------------------------------------------------------------------- #
# 主流程
# --------------------------------------------------------------------------- #
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True, help="实拍样例图路径（1440x1080）")
    ap.add_argument("--report", default=None, help="诊断图输出目录")
    args = ap.parse_args()

    manifest = json.load(open(MANIFEST, encoding="utf-8"))
    W, H = manifest["canvas"]["w"], manifest["canvas"]["h"]
    photo = Image.open(args.source).convert("RGB")
    if photo.size != (W, H):
        raise SystemExit(f"原图尺寸 {photo.size} 与画布 {(W, H)} 不一致")
    rgb = np.asarray(photo).astype(np.float64)
    lab = srgb_to_lab(rgb)
    L = lab[..., 0]

    # ---------- 1. 裁片掩膜 ----------
    masks = {}
    for r in manifest["regions"]:
        m = fill_polygon(parse_path(r["contour"]), W, H)
        masks[r["id"]] = m
    garment = ndimage.binary_fill_holes(np.logical_or.reduce(list(masks.values())))
    garment = ndimage.binary_closing(garment, structure=np.ones((3, 3)))
    garment = ndimage.binary_fill_holes(garment)

    # ---------- 2. 印花 / 粉色缝线 定位 ----------
    def local_highpass(chan: np.ndarray, size: int) -> np.ndarray:
        return ndimage.median_filter(chan, size=size) - chan

    # 2.1 印花：以「明显暗于局部中值」的笔画为种子 → 闭运算 → 填洞，得到印花整体轮廓
    #     （库洛米图案里有白脸/粉蝴蝶结，只取笔画会丢掉白色部分，所以要还原整块轮廓）
    print_box = manifest["print"]["bbox"]
    PAD = 10
    px0 = max(0, print_box["x"] - PAD)
    py0 = max(0, print_box["y"] - PAD)
    px1 = min(W, print_box["x"] + print_box["w"] + PAD)
    py1 = min(H, print_box["y"] + print_box["h"] + PAD)
    hp_crop = local_highpass(L[py0:py1, px0:px1], 15)  # >0 = 比局部中值暗
    strokes = hp_crop > 9.0
    strokes = ndimage.binary_closing(strokes, structure=np.ones((5, 5)))
    blob = ndimage.binary_fill_holes(strokes)
    lab, n = ndimage.label(blob)
    if n:
        sizes = ndimage.sum(blob, lab, range(1, n + 1))
        keep = [i + 1 for i, s in enumerate(sizes) if s >= 200]
        blob = np.isin(lab, keep) if keep else np.zeros_like(blob)
    # 边缘羽化，避免贴上去出现硬边
    blob_a = ndimage.gaussian_filter(blob.astype(np.float64), 0.8)
    print_alpha = np.zeros((H, W), dtype=np.float64)
    print_alpha[py0:py1, px0:px1] = np.clip(blob_a, 0, 1)

    # 2.2 粉色波浪缝线：R-G（粉度）绝对值偏高的地方。
    #     实测：淡紫布面粉度 p99=14、米白衣身 p99=11，而粉色波浪线 p95=38 / max=53，
    #     用绝对阈值比局部高通更稳（波浪线很密，局部中值会被它本身拉高）。
    pinkness = rgb[..., 0] - rgb[..., 1]
    stitch_alpha = np.clip((pinkness - 26.0) / 18.0, 0, 1)
    stitch_alpha *= garment  # 只在衣物上找（照片右上角的粉色布片不是衣服）
    stitch_alpha *= print_alpha < 0.05  # 印花区域交给印花层处理，避免重复覆盖

    # 覆盖层不参与换色的区域 → 从所属裁片的明暗贴图里挖掉
    def owner_map():
        """每个像素属于哪个裁片（外扩后，用于判断覆盖层归属）。"""
        own = np.full((H, W), -1, dtype=np.int16)
        for i, r in enumerate(manifest["regions"]):
            own[masks[r["id"]]] = i
        return own

    own = owner_map()

    # ---------- 3. 逐裁片生成明暗贴图 ----------
    os.makedirs(OUT_DIR, exist_ok=True)
    regions_out = []
    tone_report = {}

    # 3.1 预计算每个裁片的外扩掩膜，以及「到本裁片的距离场」（用于填补缝隙 + 自身明暗延展）
    kernel = np.ones((DILATE_PX * 2 + 1,) * 2)
    grown_masks: dict[str, np.ndarray] = {}
    dists = []
    for r in manifest["regions"]:
        base = masks[r["id"]]
        grown_masks[r["id"]] = ndimage.binary_dilation(base, kernel) & garment
        dists.append(ndimage.distance_transform_edt(~base).astype(np.float32))
    covered = np.logical_or.reduce(list(grown_masks.values()))
    gap = garment & ~covered
    gap_owner = None
    if gap.any():
        # 仍没被任何裁片覆盖的衣物像素 → 归给「基掩膜距离最近」的那一片
        gap_d = np.stack([d[gap] for d in dists])
        gap_owner = np.argmin(gap_d, axis=0)
        for i, r in enumerate(manifest["regions"]):
            sel = np.zeros((H, W), dtype=bool)
            sel[gap] = gap_owner == i
            grown_masks[r["id"]] |= sel

    # 3.2 明暗归一化：以「逻辑色块」为单位（同一色块的多个裁片共用一套归一化，
    #     这样同色的相邻裁片之间明暗连续，不会出现明暗断层）
    block_ref: dict[str, float] = {}
    block_lo: dict[str, float] = {}
    for bid in sorted({r["blockId"] for r in manifest["regions"]}):
        grp = np.logical_or.reduce(
            [masks[r["id"]] for r in manifest["regions"] if r["blockId"] == bid]
        )
        stat = grp & (print_alpha < 0.05) & (stitch_alpha < 0.05)
        vals = L[stat if stat.sum() > 100 else grp]
        # 参考亮度取该色块的「受光面」亮度 ⇒ tone = L / ref ∈ (0,1]
        block_ref[bid] = float(np.percentile(vals, 97.0))
        block_lo[bid] = float(np.percentile(vals, 2.0))

    for r in manifest["regions"]:
        rid = r["id"]
        base_mask = masks[rid]
        if not base_mask.any():
            raise SystemExit(f"区域 {rid} 掩膜为空")

        # 统计明暗锚点时排除覆盖层像素（印花 / 缝线），避免极暗值拉爆曲线
        stat_mask = base_mask & (print_alpha < 0.05) & (stitch_alpha < 0.05)
        vals = L[stat_mask if stat_mask.sum() > 100 else base_mask]
        ref = block_ref[r["blockId"]]
        lo = block_lo[r["blockId"]]
        hi = ref

        # 明暗系数 = 相对亮度（1.0 = 该色块受光面，<1 = 阴影/褶皱）
        tone = np.clip(L / max(ref, 1e-6), 0, 1) * 255.0

        # 覆盖层像素在明暗贴图里挖平（用局部中值），避免叠加上层后仍有一圈暗影
        for cover in (print_alpha, stitch_alpha):
            m = cover > 0.5
            if m.any():
                filled = ndimage.median_filter(tone, size=9)
                tone = np.where(m, filled, tone)

        # 外扩后的最终轮廓（盖住裁片之间的缝隙）
        grown = grown_masks[rid]

        ys, xs = np.nonzero(grown)
        tx0, tx1 = int(xs.min()), int(xs.max()) + 1
        ty0, ty1 = int(ys.min()), int(ys.max()) + 1

        # 外扩环用本裁片自身的明暗（最近邻），保证与相邻裁片交界连续、不浮浅色缝
        tone_region = tone[ty0:ty1, tx0:tx1].copy()
        base_crop = base_mask[ty0:ty1, tx0:tx1]
        outside = grown[ty0:ty1, tx0:tx1] & ~base_crop
        if outside.any():
            _, (iy, ix) = ndimage.distance_transform_edt(~base_crop, return_indices=True)
            tone_region[outside] = tone_region[iy[outside], ix[outside]]

        alpha_region = grown[ty0:ty1, tx0:tx1].astype(np.float64) * 255.0

        rgba = np.zeros((ty1 - ty0, tx1 - tx0, 4), dtype=np.uint8)
        rgba[..., 0] = rgba[..., 1] = rgba[..., 2] = np.clip(tone_region, 0, 255).astype(np.uint8)
        rgba[..., 3] = alpha_region.astype(np.uint8)
        name = f"{rid}.png"
        Image.fromarray(rgba, "RGBA").save(os.path.join(OUT_DIR, name), optimize=True)

        # 裁片自身的代表色（默认色，未指派色块时用它）：
        # 取该裁片「受光面」的 RGB 中位数 —— 与 tone 的归一化基准一致，
        # 这样默认渲染 ≈ 原照片。
        clean = base_mask & (print_alpha < 0.05) & (stitch_alpha < 0.05)
        lit = clean & (L >= np.percentile(L[clean], 90.0)) & (L <= np.percentile(L[clean], 99.5))
        default_color = median_color(rgb, lit if lit.sum() > 200 else clean)

        ys2, xs2 = np.nonzero(base_mask)
        regions_out.append(
            {
                **r,
                "bbox": {
                    "x": int(xs2.min()),
                    "y": int(ys2.min()),
                    "w": int(xs2.max() - xs2.min() + 1),
                    "h": int(ys2.max() - ys2.min() + 1),
                },
                "tex": f"polo/{name}",
                "texBox": {"x": tx0, "y": ty0, "w": tx1 - tx0, "h": ty1 - ty0},
                "defaultColor": default_color,
                "tone": {"lo": round(lo, 1), "ref": round(ref, 1), "model": "ratio"},
            }
        )
        tone_report[rid] = {
            "tone": [round(lo, 1), round(ref, 1)],
            "meanT": round(float(tone_region[outside].mean() / 255.0), 3)
            if outside.any() else 1.0,
            "default": default_color,
            "texBox": [tx0, ty0, tx1 - tx0, ty1 - ty0],
            "growPx": int((outside).sum()),
        }

    # ---------- 4. 印花覆盖层（RGBA，不参与换色） ----------
    def make_overlay(alpha_full: np.ndarray, name: str, box: tuple[int, int, int, int],
                     flat_rgb=None):
        """生成覆盖层 RGBA。

        flat_rgb=None → RGB 取原图像素（印花是多色的，要保留原样）
        flat_rgb=常量 → 整层用同一个颜色（缝线只有一种粉色，用纯色更干净，
                        不会把原衣淡紫的底色带进换色后的衣领上）
        """
        x0, y0, x1, y1 = box
        a = alpha_full[y0:y1, x0:x1]
        patch = rgb[y0:y1, x0:x1]
        out = np.zeros((y1 - y0, x1 - x0, 4), dtype=np.uint8)
        if flat_rgb is None:
            out[..., :3] = patch.astype(np.uint8)
        else:
            out[..., :3] = np.broadcast_to(
                np.asarray(flat_rgb, dtype=np.float64), (y1 - y0, x1 - x0, 3)
            ).astype(np.uint8)
        out[..., 3] = np.clip(a * 255.0, 0, 255).astype(np.uint8)
        Image.fromarray(out, "RGBA").save(os.path.join(OUT_DIR, name), optimize=True)
        return {"file": f"polo/{name}", "bbox": {"x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0}}

    ys, xs = np.nonzero(print_alpha > 0.05)
    pbox = (max(0, int(xs.min()) - 3), max(0, int(ys.min()) - 3),
            min(W, int(xs.max()) + 4), min(H, int(ys.max()) + 4))
    print_overlay = make_overlay(print_alpha, "print.png", pbox)

    ys, xs = np.nonzero(stitch_alpha > 0.05)
    sbox = (max(0, int(xs.min()) - 3), max(0, int(ys.min()) - 3),
            min(W, int(xs.max()) + 4), min(H, int(ys.max()) + 4))
    # 缝线颜色：取高置信度（alpha 大）像素的 RGB 中位数 = 粉线的真实颜色
    core = stitch_alpha > 0.8
    stitch_rgb = np.median(rgb[core], axis=0) if core.sum() > 50 else np.array([232.0, 160.0, 175.0])
    stitch_overlay = make_overlay(stitch_alpha, "stitch.png", sbox, flat_rgb=stitch_rgb)

    # ---------- 5. 写回 manifest ----------
    manifest["regions"] = regions_out
    manifest["print"] = print_overlay
    manifest["stitch"] = stitch_overlay
    manifest["source"] = "实拍样例图（用户提供的 polo 卫衣平铺照片）"
    manifest["render"] = {
        "mode": "photo-texture-multiply",
        "baseFill": "#FFFFFF",
        "note": (
            "实拍分区 + 明暗贴图 multiply：每片一张 RGBA（RGB=明暗系数，A=裁片轮廓含2px外扩），"
            "用户选色作 background-color，明暗贴图作 background-image，background-blend-mode:multiply 合成；"
            "印花与领口粉色波浪缝线单独成最上层覆盖图，不参与换色。"
        ),
        "dilatePx": DILATE_PX,
        "stageBackground": "#F2F3F5",
    }
    with open(MANIFEST, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print(json.dumps(tone_report, ensure_ascii=False, indent=2))
    print(f"print 覆盖层 bbox={pbox}  stitch 覆盖层 bbox={sbox}")
    print(f"→ 资产已写入 {OUT_DIR}")

    if args.report:
        os.makedirs(args.report, exist_ok=True)
        vis = np.asarray(photo).copy().astype(np.uint8)
        colors = {
            "collar": (230, 40, 40), "placket": (255, 140, 0), "body": (40, 210, 60),
            "sleeve_left": (60, 130, 245), "sleeve_right": (170, 60, 230),
            "cuff_left": (240, 60, 170), "cuff_right": (245, 200, 40), "hem": (40, 200, 210),
        }
        for r in manifest["regions"]:
            m = masks[r["id"]]
            vis[m] = (0.5 * vis[m] + 0.5 * np.array(colors.get(r["id"], (255, 255, 255)))).astype(np.uint8)
        Image.fromarray(vis).save(os.path.join(args.report, "regions.png"))
        ov = np.asarray(photo).copy().astype(np.uint8)
        ov[print_alpha > 0.3] = (255, 0, 0)
        ov[stitch_alpha > 0.3] = (0, 255, 0)
        Image.fromarray(ov).save(os.path.join(args.report, "print_stitch.png"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
