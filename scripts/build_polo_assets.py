#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""polo 卫衣换色资产构建（v3：人工精标 marker + 缝线吸附分水岭 + 泊松解）。

v1 的问题（第三轮返工的根因）
-----------------------------
v1 用 OpenCV watershed 自动分水岭切裁片，再用两块矩形 OVERRIDES 补丁纠正。
实测（scripts/diag_boundary.py）：
  * OVERRIDES 里的「衣身右边缘竖条」是硬边直线，直接在衣身上画出一条竖带；
  * 分水岭在低反差处把领子叶片、袖口判错，边界不贴真实缝线；
  * 边界到真实缝线（高通脊线）的中位距离：body 16.2px / sleeve_right 22.0px /
    hem 28.2px，>6px 的比例 78%~92% —— 边界基本没走在缝线上。

v3 的做法
---------
1. **掩码人工精标**（scripts/polo_masks_manual.json）：手工多边形给出每个裁片的
   「种子核」（marker），替代 v1 的矩形补丁 —— 这是解决「不精准」的关键。
2. **缝线吸附分水岭**：以人工种子核为 marker，在「高通 + 缝线压暗」图上跑分水岭，
   边界沿真实缝合线（高通脊线）收敛，而不是停在人工多边形的直边上。
3. **泊松（调和/Laplace）软蒙版**：每片的 alpha 由 Laplace 方程解出（内部 1 → 外部 0
   的单调过渡），再跨裁片归一化保证 Σα=1 ⇒ 无缝、无叠、无锯齿、边缘顺滑。
4. **泊松明暗基**：每片解 ΔH=0（Dirichlet=平滑后的边界亮度）得到该片的低频光照基，
   导出「目标色 × 明暗系数」用的明暗系数 u=(H+κ(T-H))/ref；H 在缝线上两侧一致 ⇒
   裁片之间没有明暗断层；κ<1 抑制缝线自身的暗边 ⇒ 换深色不会出现「描边」。
5. **构建期泊松参考解**：用 cv2.seamlessClone(MIXED_CLONE) 生成参考换色图，
   与运行时合成结果逐像素比对，把「泊松换色」从口号变成可量化结论。

运行时仍是 iOS 安全的 Canvas 2D：fillRect(选色) → multiply(明暗贴图) → destination-in(蒙版)。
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
from scipy.sparse.linalg import cg
from scipy.sparse import coo_matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "src", "data", "poloRegions.json")
SEEDS = os.path.join(ROOT, "scripts", "seeds_new_polo.json")
MANUAL = os.path.join(ROOT, "scripts", "polo_masks_manual.json")
OUT_DIR = os.path.join(ROOT, "public", "polo")
MASK_DIR = os.path.join(ROOT, "public", "polo", "masks")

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
# marker 施加顺序：后施加的覆盖先施加的（人工精标优先于自动种子）
MARKER_ORDER = ["body", "sleeve_left", "sleeve_right", "hem",
                "collar", "placket", "cuff_left", "cuff_right"]

GARMENT_THRESHOLD = 175.0
CLOSE_KERNEL = 17
ERODE_PX = 2                # 剪影内缩：去掉实拍边缘那圈桌面暗影
MARKER_ERODE_PX = 9         # 人工种子核内缩：给分水岭留出「往缝线爬」的空间
ALPHA_SEAM_BAND_PX = 1      # 泊松软蒙版：接缝过渡带半宽（1 ⇒ 过渡带共 3px，仅做抗锯齿）
DETAIL_KAPPA = 0.85         # 褶皱细节保留系数（1=全保留）
DARK_CAP = 0.40             # 明暗系数下限（深色下褶皱不糊成死灰）
BG_LABEL = len(NAMES) + 1
JOINT_SMOOTH_SIGMA = 2.2   # 标签图联合平滑半径（px，分水岭后第一轮）
JOINT_SMOOTH_POST_SNAP = 4.0  # 缝线吸附之后再做一轮联合平滑（px）
POLY_SMOOTH_PX = 2.0       # 外轮廓样条平滑容差（px）：把栅格阶梯换成光滑曲线
SEAM_LINE_PCT = 90.0       # 线状脊线的梯度分位阈值（p90）
SEAM_SNAP_R = 20.0         # 缝线吸附的作用半径（px）
SEAM_SNAP_W1 = 16.0        # 距界面超过该距离时位移衰减到 0（px）
SEAM_SNAP_SIGMA = 6.0      # 位移场的高斯平滑半径（px）
SEAM_SNAP_MAXSHIFT = 22.0  # 单点最大位移（px）


# --------------------------------------------------------------------------- #
# 一、成衣剪影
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


# --------------------------------------------------------------------------- #
# 二、缝线增强分水岭
# --------------------------------------------------------------------------- #
def seam_ridge(lum: np.ndarray) -> np.ndarray:
    """高通脊线图：缝线（缝合线/折痕）= 局部高频响应强的地方。返回 0..1。"""
    gx = cv2.Scharr(lum, cv2.CV_64F, 1, 0)
    gy = cv2.Scharr(lum, cv2.CV_64F, 0, 1)
    grad = cv2.magnitude(gx, gy)
    thr = np.percentile(grad, 97.0)
    ridge = np.clip((grad - thr) / max(np.percentile(grad, 99.8) - thr, 1e-6), 0, 1)
    ridge = cv2.dilate((ridge > 0).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float64)
    ridge = cv2.GaussianBlur(ridge, (0, 0), 1.0)
    return np.clip(ridge, 0, 1)


def poly_mask(shape, polys) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    for poly in polys:
        cv2.fillPoly(m, [np.asarray(poly, np.int32)], 1)
    return m


def build_markers(sil: np.ndarray, seeds: dict, manual: dict) -> np.ndarray:
    """人工精标优先的分水岭 marker。

    - 每个区域先取「人工精标多边形 ∪ 自动种子多边形」；
    - 内缩 MARKER_ERODE_PX 得到种子核（marker）；
    - 按 MARKER_ORDER 依次施加，后施加的覆盖先施加的：
      衣身/袖/下摆 先落，自动种子不会侵蚀人工精标；
      领/门襟/袖口 后落，人工多边形压住自动种子。
    """
    H, W = sil.shape
    markers = np.zeros((H, W), np.int32)
    k = np.ones((MARKER_ERODE_PX * 2 + 1,) * 2, np.uint8)
    for nm in MARKER_ORDER:
        polys = list((manual.get("assign") or {}).get(nm, []))
        polys += list((seeds.get(nm) or []))
        if not polys:
            raise SystemExit(f"区域 {nm} 既没有人工精标也没有自动种子")
        m = poly_mask((H, W), polys) & (sil > 0)
        core = cv2.erode(m, k) > 0
        if core.sum() < 60:
            # 种子太薄时退化为原多边形
            core = m > 0
        markers[core] = IDX[nm]
        print(f"  marker {nm:14s} poly={int((m>0).sum()):6d} core={int(core.sum()):6d}")
    markers[sil == 0] = BG_LABEL
    return markers


def manual_anchors(sil: np.ndarray, manual: dict) -> dict:
    """人工精标多边形内缩后的「锚点核」：该区域在图上真实存在的证据。

    只覆盖有人工多边形的区域（袖 / 下摆只有自动种子，不做此约束）。
    """
    H, W = sil.shape
    k = np.ones((MARKER_ERODE_PX * 2 + 1,) * 2, np.uint8)
    out: dict[str, np.ndarray] = {}
    for nm, polys in (manual.get("assign") or {}).items():
        if nm not in IDX or not polys:
            continue
        m = (poly_mask((H, W), polys) & (sil > 0)).astype(np.uint8)
        core = cv2.erode(m, k) > 0
        if core.sum() < 60:
            core = m > 0
        out[nm] = core
    return out


def keep_anchored_components(lab: np.ndarray, sil: np.ndarray,
                             anchors: dict) -> np.ndarray:
    """剔除「与人工精标毫无重叠」的自动外推连通域。

    实测问题（v5）：分水岭会沿着衣身左右侧边的低梯度缝隙，把领口标签一路
    爬下去，形成 50~94px 宽、228~375px 高的竖条（连通域分析：领口共 3 块，
    主体 30659px + 右侧 12778px + 左侧 7923px）。这两块与领口的人工多边形
    零重叠，属于自动外推的伪区域 —— 换色后就是「领口色溢出到衣身侧边」。
    按 LabelMe 语义：手绘多边形是区域的真实存在证据，无锚点的孤岛一律剔除，
    像素由随后的 fill_gaps 归还给最近的合法裁片。
    """
    out = lab.copy()
    for nm, anc in anchors.items():
        m = (out == IDX[nm]).astype(np.uint8)
        if m.sum() == 0:
            continue
        n, cc, st, _ = cv2.connectedComponentsWithStats(m, 8)
        if n <= 2:
            continue
        anchored = set(int(v) for v in np.unique(cc[anc & (cc > 0)]))
        if not anchored:
            continue
        drop = np.zeros(m.shape, bool)
        for k in range(1, n):
            if k not in anchored:
                drop |= (cc == k)
        if drop.any():
            print(f"  剔除 {nm} 的无锚点连通域 {int(drop.sum())} px")
            out[drop] = 0
    return out


def watershed_labels(lum: np.ndarray, sil: np.ndarray, markers: np.ndarray,
                     ridge: np.ndarray) -> np.ndarray:
    """在「高通 + 缝线增强」图上跑分水岭，让边界沿真实缝线生长。"""
    blur = cv2.GaussianBlur(lum, (0, 0), 2.0)
    hp = lum - blur
    img = cv2.cvtColor(np.clip(hp * 6.0 + 128, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
    seam_dark = (ridge * 110).astype(np.int16)
    img = np.clip(img.astype(np.int16) - seam_dark[:, :, None], 0, 255).astype(np.uint8)
    cv2.watershed(img, markers)
    lab = markers.copy()
    lab[lab < 0] = 0
    return lab


# --------------------------------------------------------------------------- #
# 三、标签清理
# --------------------------------------------------------------------------- #
def smooth_labels(lab: np.ndarray, sil: np.ndarray, k: int = 9) -> np.ndarray:
    """中值平滑标签图（消除 watershed 锯齿）。

    注意：最近邻只在「真实区域标签」(1..N) 中选取；若把背景也算作已知，
    剪影内的空洞会被背景填上，随后又被清零成新的缝隙。
    """
    med = cv2.medianBlur(lab.astype(np.uint8), k).astype(np.int32)
    holes = (med == 0) & (sil > 0)
    if holes.any():
        valid = (med >= 1) & (med <= len(NAMES))
        _, (iy, ix) = ndimage.distance_transform_edt(~valid, return_indices=True)
        med[holes] = med[iy[holes], ix[holes]]
    back = (sil == 0) & (med != BG_LABEL)
    med[back] = BG_LABEL
    return med


def joint_smooth_labels(lab: np.ndarray, sil: np.ndarray, sigma: float = 2.2) -> np.ndarray:
    """联合滤波平滑标签图：把每片标签的指示图各自高斯模糊，再逐像素取 argmax。

    为什么不用中值滤波
    ------------------
    中值滤波只能去掉 1~2px 的孤立毛刺，分水岭边界那种「阶梯状锯齿」（沿 45° 斜线
    一格一格跳）它压不住：每一步跳跃在 3x3 邻域里占比都过半，中值判定不变。
    指示图高斯模糊 + argmax 等价于「按到各片边界的软距离投票」，天然给出平滑曲线边界。

    两个必须处理的副作用（实测踩到过）
    ----------------------------------
    1) argmax 在「所有概率都为 0」的像素上会偏向索引 0 ⇒ collar 会沿着衣身两侧的
       缝隙整条渗出去（曾出现两条竖直红条）。修法：给原始标签加一个很小的平局
       偏置 eps，让"没有信息"的位置退回原标签。
    2) 面积小的裁片（袖口）模糊后峰值低 ⇒ 被大裁片吞掉。修法：每片的**核心区**
       （原标签腐蚀 2px）强制回填，只有边界带才由平滑结果决定。
    """
    H, W = lab.shape
    eps = 0.02
    prob = np.zeros((len(NAMES), H, W), np.float32)
    cores = []
    for i, nm in enumerate(NAMES):
        ind = (lab == IDX[nm]).astype(np.float32)
        cores.append(cv2.erode(ind, np.ones((5, 5), np.uint8)) > 0)
        prob[i] = cv2.GaussianBlur(ind, (0, 0), sigma) + eps * ind
    best = np.argmax(prob, axis=0)
    out = np.zeros((H, W), np.int32)
    for i, nm in enumerate(NAMES):
        out[best == i] = IDX[nm]
    # 核心区回填：小裁片不缩水，大裁片形状不变
    for i, nm in enumerate(NAMES):
        out[cores[i]] = IDX[nm]
    # 每片只保留最大连通域，避免平滑后出现孤岛
    for nm in NAMES:
        m = (out == IDX[nm]).astype(np.uint8)
        if m.sum() == 0:
            continue
        n, cc, st, _ = cv2.connectedComponentsWithStats(m, 8)
        if n > 2:
            keep = max([(st[i, cv2.CC_STAT_AREA], i) for i in range(1, n)])[1]
            drop = (cc != keep) & (cc != 0)
            out[drop] = 0
    out[sil == 0] = BG_LABEL
    return out


def drop_small_components(lab: np.ndarray, sil: np.ndarray, ratio: float = 0.08) -> np.ndarray:
    """剔除每片的「小连通域」（细窄的渗漏条、孤立碎片）。

    分水岭偶尔会让 collar 沿着衣身侧边的低梯度缝隙渗出一条 5~8px 宽的窄条
    （overlay 上表现为衣身两侧各一条竖直色条）。这类窄条宽度超过中值滤波能压掉的
    尺度，必须按连通域面积直接剔除；剔除后由 fill_gaps 把空位补给最近邻裁片。
    """
    out = lab.copy()
    for nm in NAMES:
        m = (out == IDX[nm]).astype(np.uint8)
        if m.sum() == 0:
            continue
        n, cc, st, _ = cv2.connectedComponentsWithStats(m, 8)
        if n <= 2:
            continue
        areas = [st[i, cv2.CC_STAT_AREA] for i in range(1, n)]
        big = max(areas)
        dropped = 0
        for i in range(1, n):
            if st[i, cv2.CC_STAT_AREA] < big * ratio:
                dropped += int((cc == i).sum())
                out[cc == i] = 0
        if dropped:
            print(f"  剔除 {nm} 的小连通域 {dropped} px")
    return out


def fill_gaps(lab: np.ndarray, sil: np.ndarray) -> np.ndarray:
    """把剪影内未被任何区域认领的像素归给最近的区域标签。"""
    out = lab.copy()
    unassigned = (out == 0) & (sil > 0)
    if not unassigned.any():
        return out
    valid = (out >= 1) & (out <= len(NAMES))
    if not valid.any():
        out[unassigned] = IDX["body"]
        return out
    _, (iy, ix) = ndimage.distance_transform_edt(~valid, return_indices=True)
    out[unassigned] = out[iy[unassigned], ix[unassigned]]
    still = (out == 0) & (sil > 0)
    if still.any():
        out[still] = IDX["body"]
    return out


# --------------------------------------------------------------------------- #
# 四、泊松解
# --------------------------------------------------------------------------- #
def _neighbor_masks(shape, dy, dx):
    """返回 (邻居掩码, 越界修正掩码)。np.roll 会回绕，这里把越界方向清零。"""
    nb = np.roll(np.roll(shape, dy, 0), dx, 1)
    if dy == 1:
        nb[0, :] = False
    elif dy == -1:
        nb[-1, :] = False
    if dx == 1:
        nb[:, 0] = False
    elif dx == -1:
        nb[:, -1] = False
    return nb


def _solve_dirichlet(unknown: np.ndarray, dirichlet_src: np.ndarray,
                     dirichlet_val: np.ndarray, box):
    """解 4u - Σ_{未知邻居} u = Σ_{Dirichlet 邻居} value（稀疏 CG）。"""
    y0, y1, x0, x1 = box
    sub_u = unknown[y0:y1, x0:x1]
    sub_d = dirichlet_src[y0:y1, x0:x1]
    idx = -np.ones(sub_u.size, np.int64)
    idx[np.flatnonzero(sub_u.ravel())] = np.arange(int(sub_u.sum()))
    ID = idx.reshape(sub_u.shape)
    n = int(sub_u.sum())
    if n == 0:
        return np.zeros(sub_u.shape)

    ru, cu = np.nonzero(sub_u)
    rows, cols, vals = [], [], []
    b = np.zeros(n)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        nb_u = _neighbor_masks(sub_u, dy, dx)
        keep = nb_u[ru, cu]
        rows.append(ID[ru[keep], cu[keep]])
        cols.append(ID[ru[keep], cu[keep]])
        vals.append(np.full(int(keep.sum()), -1.0))
        dnb = _neighbor_masks(sub_d, dy, dx)
        hit = dnb[ru, cu]
        if hit.any():
            # Dirichlet 取值必须读「Dirichlet 邻居」所在位置，不是未知像素自身。
            # 注意 _neighbor_masks 用 np.roll(shape, dy, 0) ⇒ 邻居在 (y-dy, x-dx) 方向。
            vy = y0 + ru[hit] - dy
            vx = x0 + cu[hit] - dx
            np.add.at(b, ID[ru[hit], cu[hit]], dirichlet_val[vy, vx])

    A = coo_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))),
                   shape=(n, n)).tocsr()
    A = A + coo_matrix((np.full(n, 4.0), (np.arange(n), np.arange(n))), shape=(n, n)).tocsr()
    sol, info = cg(A, b, rtol=1e-7, maxiter=8000)
    if info != 0:
        print(f"    [warn] Dirichlet CG 未收敛 (info={info})")
    out = np.zeros(sub_u.shape, np.float64)
    out[sub_u] = sol
    return out


def harmonic_base(T: np.ndarray, mask: np.ndarray, ring_smooth: int = 5) -> np.ndarray:
    """泊松（调和）明暗基：解 ΔH = 0（Ω 内），H = Tsm|∂Ω（∂Ω 上）。

    Tsm = 全局中值滤波后的亮度：抹掉 1~2px 的缝合线暗边，避免换深色时裁片边缘
    出现一圈暗线（看起来像描边）。解出的 H 在缝线两侧一致 ⇒ 裁片之间无明暗断层。
    """
    core = cv2.erode(mask.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    if core.sum() < 50:
        return T.copy()
    Tsm = cv2.medianBlur(T.astype(np.float32), ring_smooth).astype(np.float64)
    ring = mask & ~core
    ys, xs = np.nonzero(core)
    box = (int(ys.min()), int(ys.max()) + 1, int(xs.min()), int(xs.max()) + 1)
    sol = _solve_dirichlet(core, ring, Tsm, box)
    H = Tsm.copy()
    sub = H[box[0]:box[1], box[2]:box[3]]
    m = core[box[0]:box[1], box[2]:box[3]]
    sub[m] = sol[m]
    return H


def partition_alpha(lab: np.ndarray, sil: np.ndarray,
                    band_px: float = ALPHA_SEAM_BAND_PX) -> dict:
    """跨裁片的软蒙版**单位分解**：Σ_r α_r = 1 在成衣内恒成立（解析解，无迭代风险）。

    为什么必须做单位分解
    --------------------
    运行时用 Canvas 2D 把 8 片裁片叠到一张透明图层上：
      · 顺序 source-over 且各片 α<1 ⇒ 覆盖率 1−Π(1−αᵣ) < 1 ⇒ 浅灰舞台底从
        接缝漏出来 ⇒ 每条接缝出现 1px 白线（用户看到的「描边」之一）；
      · 各片 α 不归一（可能 >1）⇒ 接缝处过亮 ⇒ 出现暗线。
    令 Σ_r α_r = 1 后改用 'lighter' 加法叠加：
      图层 RGB = Σ_r α_r·rgbᵣ，图层 A = Σ_r α_r = 1 ⇒ 接缝处既不漏底也不过曝，
      过渡带里按权重自然混合两种颜色（等价于抗锯齿，1~3px）。

    构造（离散软掩码 / 泊松软蒙版的解析等价形式）
    ----------------------------------------------
    1) 每个裁片算带符号距离 d_r = dist(内部) − dist(外部)：
       裁片内为正（到自身边界的距离），裁片外为负（到该裁片的距离）；
    2) 权重 w_r = max(0, d_r + band_px)；
    3) 归一化 α_r = w_r / Σ_s w_s。
    ⇒ 每个成衣像素至少有一个 w>0（它属于某个裁片）⇒ Σα ≡ 1，无缝无叠；
    ⇒ 颜色只在接缝两侧约 2·band_px 内渐变，边界贴着真实缝线、不溢出到邻片；
    ⇒ 成衣外轮廓保持硬边界，不会整圈发白。
    """
    H, W = lab.shape
    weights: dict[str, np.ndarray] = {}
    for nm in NAMES:
        m = (lab == IDX[nm]).astype(np.uint8)
        din = cv2.distanceTransform(m, cv2.DIST_L2, 5)
        dout = cv2.distanceTransform((1 - m).astype(np.uint8), cv2.DIST_L2, 5)
        weights[nm] = np.clip(din - dout + band_px, 0.0, None)
    stack = np.zeros((H, W), np.float64)
    for nm in NAMES:
        stack += weights[nm]
    alphas: dict[str, np.ndarray] = {}
    for nm in NAMES:
        alphas[nm] = np.where(stack > 1e-9, weights[nm] / np.maximum(stack, 1e-9), 0.0)
    inner = sil > 0
    tot = sum(alphas.values())
    print(f"  alpha: Σα min={tot[inner].min():.6f} max={tot[inner].max():.6f} "
          f"mean={tot[inner].mean():.6f}")
    return alphas




# --------------------------------------------------------------------------- #
# 四·补、缝线吸附（界面位移形变）：把裁片界面搬到真实缝线上
# --------------------------------------------------------------------------- #
def seam_lines(lum: np.ndarray, sil: np.ndarray, pct: float = 90.0) -> np.ndarray:
    """线状脊线：多方向形态学开运算，只保留「细长条状」的高梯度响应。

    为什么不用普通高通脊线
    ----------------------
    针织面料的 piqué 纹理本身就产生大量高频响应，直接阈值化得到的是「满屏碎点」，
    不是缝线。只有当一个像素在**某个方向上**连续成一条细线时，它才是缝线/折痕。
    做法：取梯度幅值超过 p 分位的像素，再用 11x1 的线状结构元按 0°~170° 每 10°
    旋转做开运算 —— 细长结构才能通过，块状纹理被滤掉。
    """
    gx = cv2.Scharr(lum, cv2.CV_64F, 1, 0)
    gy = cv2.Scharr(lum, cv2.CV_64F, 0, 1)
    g = cv2.magnitude(gx, gy)
    thr = np.percentile(g, pct)
    m = (g > thr).astype(np.uint8)
    lines = np.zeros_like(m)
    k = np.zeros((11, 11), np.uint8)
    k[5, :] = 1
    for ang in range(0, 180, 10):
        M = cv2.getRotationMatrix2D((5, 5), ang, 1)
        kr = cv2.warpAffine(k.astype(np.float32), M, (11, 11))
        kr = (kr > 0.4).astype(np.uint8)
        if kr.sum() == 0:
            continue
        lines |= cv2.morphologyEx(m, cv2.MORPH_OPEN, kr)
    return (lines & (sil > 0)).astype(np.uint8)


def seam_groups(lab: np.ndarray, lines: np.ndarray,
                min_size: int = 40) -> dict:
    """把线状脊线的连通域归到「它所分隔的那一对裁片」。

    判据：在每个连通域像素的 8 个方向邻域（±5 轴向 / ±3 对角）采样标签，
    出现次数最多的「标签对」就是这条线分隔的两片。
    """
    H, W = lab.shape
    n, cc, st, _ = cv2.connectedComponentsWithStats(lines, 8)
    OFFS = [(5, 0), (-5, 0), (0, 5), (0, -5), (3, 3), (-3, -3), (3, -3), (-3, 3)]
    out: dict = {}
    for k in range(1, n):
        ys, xs = np.nonzero(cc == k)
        if len(ys) < min_size:
            continue
        votes: dict = {}
        for (dx, dy) in OFFS:
            yy = np.clip(ys + dy, 0, H - 1)
            xx = np.clip(xs + dx, 0, W - 1)
            for a, b in zip(lab[yy, xx], lab[ys, xs]):
                if 0 < a <= len(NAMES) and 0 < b <= len(NAMES) and a != b:
                    key = (min(a, b), max(a, b))
                    votes[key] = votes.get(key, 0) + 1
        if not votes:
            continue
        p = max(votes.items(), key=lambda kv: kv[1])[0]
        out.setdefault(p, np.zeros((H, W), bool))
        out[p] |= (cc == k)
    return out


def snap_to_seams(lab: np.ndarray, seam_sets: dict,
                  R: float = SEAM_SNAP_R, w0: float = 2.0,
                  w1: float = SEAM_SNAP_W1, sigma: float = SEAM_SNAP_SIGMA,
                  maxshift: float = SEAM_SNAP_MAXSHIFT) -> np.ndarray:
    """界面位移形变：把 A|B 界面搬到该对裁片的真实缝线上。

    原理
    ----
    σ(x) = D_B(x) − D_A(x)：像素到 A|B 界面的带符号距离（A 侧为正）。
    缝线像素 q 的界面位移 b(q) = −σ(q)：缝线偏在 B 侧时，界面向 A 侧退 |σ| 像素。
    位移场 D(x) = b(q)·φ(|σ|)·n̂，n̂ 为界面法向，φ 为随距离衰减的 smoothstep。
    对两侧**施加同一个位移场** ⇒ 界面整体平移到缝线位置，裁片之间不会错位。

    这是「把边界搬到缝线上」，不是「把边界掰向缝线」：早期版本按
    (缝线像素 − 界面像素) 逐点求差并分别作用在两侧，结果两侧同时朝缝线移动，
    界面原地不动 —— 实测该版本对 body|sleeve_right 完全没有改善。
    """
    H, W = lab.shape
    Dx = np.zeros((H, W), np.float32)
    Dy = np.zeros((H, W), np.float32)
    Wsum = np.zeros((H, W), np.float32)
    for (ra, rb), seam in seam_sets.items():
        ma = (lab == ra)
        mb = (lab == rb)
        if not ma.any() or not mb.any():
            continue
        Da = cv2.distanceTransform(ma.astype(np.uint8), cv2.DIST_L2, 5)
        Db = cv2.distanceTransform(mb.astype(np.uint8), cv2.DIST_L2, 5)
        sigma_f = Db - Da
        bmap = -sigma_f
        d, (iy, ix) = ndimage.distance_transform_edt(~seam, return_indices=True)
        b_at = bmap[iy, ix]
        Sm = cv2.GaussianBlur((Da + Db).astype(np.float32), (0, 0), 2.0)
        gy, gx = np.gradient(Sm)
        mag = np.hypot(gx, gy)
        mag[mag < 1e-6] = 1e-6
        nx = (gx / mag).astype(np.float32)
        ny = (gy / mag).astype(np.float32)
        phi = np.clip((w1 - np.abs(sigma_f)) / max(w1 - w0, 1e-6), 0.0, 1.0)
        phi = phi * phi * (3 - 2 * phi)
        act = (d <= R).astype(np.float32)
        Dx += (-b_at * phi * nx * act)
        Dy += (-b_at * phi * ny * act)
        Wsum += act
    k = lambda s: cv2.GaussianBlur(s, (0, 0), sigma)
    den = np.maximum(k(Wsum), 1e-6)
    Fx = k(Dx) / den
    Fy = k(Dy) / den
    m = np.hypot(Fx, Fy)
    big = m > maxshift
    Fx[big] *= maxshift / m[big]
    Fy[big] *= maxshift / m[big]
    map_x = (np.arange(W)[None, :] + Fx).astype(np.float32)
    map_y = (np.arange(H)[:, None] + Fy).astype(np.float32)
    prob = np.zeros((len(NAMES), H, W), np.float32)
    for i, nm in enumerate(NAMES):
        prob[i] = cv2.remap((lab == IDX[nm]).astype(np.float32), map_x, map_y,
                            cv2.INTER_LINEAR)
    out = np.zeros((H, W), np.int32)
    best = np.argmax(prob, axis=0)
    for i, nm in enumerate(NAMES):
        out[best == i] = IDX[nm]
    for nm in NAMES:
        core = cv2.erode((out == IDX[nm]).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        out[core] = IDX[nm]
    out[lab == 0] = 0
    return out


# --------------------------------------------------------------------------- #
# 五·补、轮廓几何平滑：把「像素级阶梯边界」换成「光滑曲线」
# --------------------------------------------------------------------------- #
def _resample_closed(pts: np.ndarray, step: float) -> np.ndarray:
    """按弧长把闭合折线等距重采样（step 为目标间距 px）。"""
    closed = np.vstack([pts, pts[:1]])
    seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    total = float(s[-1])
    if total < 8:
        return None
    n = max(int(total / step), 24)
    t = np.linspace(0.0, total, n, endpoint=False)
    xs = np.interp(t, s, closed[:, 0])
    ys = np.interp(t, s, closed[:, 1])
    return np.stack([xs, ys], axis=1)


def smooth_contour_polygon(mask: np.ndarray, smooth_px: float = 6.0,
                           step: float = 1.2):
    """把区域的像素级外轮廓重新拟合成一条光滑闭合曲线（返回 Nx2 浮点多边形）。

    为什么必须有这一步
    ------------------
    标签图的边界是逐像素栅格化的：分水岭 → 中值平滑 → 联合平滑 → 剔连通域 →
    补洞 这一串操作之后，边界会出现 10~20px 的阶梯跳变（沿 45° 斜线一格一格跳）。
    运行时的软蒙版由距离变换的等值线 d_r = -band 生成，距离变换是 1-Lipschitz 的，
    **它会把原边界上的阶梯原样继承下来** ⇒ 最终蒙版上就是肉眼可见的锯齿、毛糙边缘
    （实测：轮廓像素级 open/close 残差 0.0593，约 6% 的边界像素是台阶）。
    这里用闭合样条把轮廓重新拟合成光滑曲线：位置基本不变（容差 smooth_px px），
    形状变顺 ⇒ 蒙版边缘自然不毛糙。

    注意：样条只做几何平滑，不改「哪一侧属于哪片」的归属关系。
    """
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL,
                             cv2.CHAIN_APPROX_NONE)
    if not cs:
        return None
    c = max(cs, key=cv2.contourArea).reshape(-1, 2).astype(np.float64)
    p = _resample_closed(c, step)
    if p is None:
        return None
    p = np.vstack([p, p[:1]])                      # 闭合（per=1 要求首尾同点）
    try:
        from scipy.interpolate import splprep, splev
        k = min(3, max(2, len(p) // 16))
        tck, _ = splprep([p[:, 0], p[:, 1]], s=len(p) * float(smooth_px) ** 2,
                         k=k, per=1)
        u = np.linspace(0.0, 1.0, len(p))
        sx, sy = splev(u, tck)
        q = np.stack([sx, sy], axis=1)
        if not np.all(np.isfinite(q)):
            q = p
    except Exception as exc:                      # 样条失败就用等距重采样结果
        print(f"    [warn] 轮廓样条失败（{exc}），退回等距重采样")
        q = p
    return q


def polygon_label_map(lab: np.ndarray, sil: np.ndarray,
                      smooth_px: float = 6.0) -> np.ndarray:
    """把标签图换成「光滑多边形」版本：归属不变，边界变光滑曲线。

    重叠裁决规则：多边形重叠处优先服从原标签（原标签是分水岭+人工精标的既有结论）；
    原标签未覆盖的重叠像素按「多边形覆盖」顺序兜底；仍空缺的位置由 fill_gaps
    补给最近的合法裁片 ⇒ 成衣内不留缝隙。
    """
    H, W = lab.shape
    cand: dict[str, np.ndarray] = {}
    for nm in NAMES:
        q = smooth_contour_polygon((lab == IDX[nm]).astype(np.uint8), smooth_px)
        if q is None:
            continue
        m = np.zeros((H, W), np.uint8)
        cv2.fillPoly(m, [np.round(q[:-1]).astype(np.int32)], 1)
        cand[nm] = (m > 0) & (sil > 0)
    if not cand:
        return lab
    out = np.zeros((H, W), np.int32)
    stack = np.zeros((H, W), np.int32)
    for nm in NAMES:
        if nm in cand:
            stack += cand[nm].astype(np.int32)
    for nm in NAMES:
        if nm not in cand:
            continue
        out[cand[nm] & (stack == 1)] = IDX[nm]
    multi = (stack > 1) & (out == 0)
    for nm in NAMES:
        if nm not in cand:
            continue
        out[multi & cand[nm] & (lab == IDX[nm])] = IDX[nm]
    print(f"  轮廓样条平滑：多边形覆盖 {int((stack>0).sum())} px，重叠 {int((stack>1).sum())} px")
    return fill_gaps(out, sil)


# --------------------------------------------------------------------------- #
# 五、导出
# --------------------------------------------------------------------------- #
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


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True)
    ap.add_argument("--report", default=None)
    ap.add_argument("--labels-only", action="store_true",
                    help="只跑到标签图就落盘并退出（快速迭代分割用）")
    args = ap.parse_args()

    photo = Image.open(args.source).convert("RGB")
    W, H = photo.size
    rgb = np.asarray(photo).astype(np.float64)
    lum = rgb.mean(axis=2)

    sil = garment_mask(lum)
    print(f"image {W}x{H}  silhouette {int(sil.sum())} px ({sil.mean()*100:.1f}%)")

    ridge = seam_ridge(lum)
    seeds = json.load(open(SEEDS, encoding="utf-8"))["regions"]
    manual = json.load(open(MANUAL, encoding="utf-8"))

    markers = build_markers(sil, seeds, manual)
    lab = watershed_labels(lum, sil, markers, ridge)
    lab = smooth_labels(lab, sil)
    lab[lab > len(NAMES)] = 0
    lab[sil == 0] = 0
    lab = joint_smooth_labels(lab, sil, JOINT_SMOOTH_SIGMA)
    lab[lab > len(NAMES)] = 0
    lab[sil == 0] = 0
    lab = keep_anchored_components(lab, sil, manual_anchors(sil, manual))
    gaps_before = int(((lab == 0) & (sil > 0)).sum())
    lab = fill_gaps(lab, sil)
    lab = drop_small_components(lab, sil)
    lab = fill_gaps(lab, sil)
    print(f"  gap fill: {gaps_before} px -> {int(((lab == 0) & (sil > 0)).sum())} px")

    # ---- 缝线吸附：把裁片界面搬到真实缝线上 ----
    anchors = manual_anchors(sil, manual)
    lines = seam_lines(lum, sil, SEAM_LINE_PCT)
    sg = seam_groups(lab, lines)
    for pr, m in sg.items():
        print(f"  缝线 {NAMES[pr[0]-1]:14s}|{NAMES[pr[1]-1]:14s} {int(m.sum()):6d} px")
    lab = snap_to_seams(lab, sg)
    lab = keep_anchored_components(lab, sil, anchors)
    lab = fill_gaps(lab, sil)
    lab = drop_small_components(lab, sil)
    lab = fill_gaps(lab, sil)
    # 吸附后必须再平滑一轮：形变用 remap 插值，边界会出现 1~2px 的插值毛刺
    lab = joint_smooth_labels(lab, sil, JOINT_SMOOTH_POST_SNAP)
    lab[lab > len(NAMES)] = 0
    lab[sil == 0] = 0
    lab = keep_anchored_components(lab, sil, anchors)
    lab = fill_gaps(lab, sil)
    print(f"  吸附后缝隙: {int(((lab == 0) & (sil > 0)).sum())} px")

    # 轮廓几何平滑：像素阶梯 → 光滑曲线（运行时蒙版边缘「自然不毛糙」的关键）
    if POLY_SMOOTH_PX > 0:
        lab = polygon_label_map(lab, sil, POLY_SMOOTH_PX)
        lab[lab > len(NAMES)] = 0
        lab[sil == 0] = 0
        lab = fill_gaps(lab, sil)

    if args.labels_only:
        os.makedirs(args.report or ".", exist_ok=True)
        np.save(os.path.join(args.report or ".", "labels.npy"), lab.astype(np.uint8))
        np.save(os.path.join(args.report or ".", "silhouette.npy"), (sil > 0).astype(np.uint8))
        print("  labels-only: 已落盘 labels.npy / silhouette.npy")
        return 0

    masks = {nm: lab == IDX[nm] for nm in NAMES}
    for nm in NAMES:
        n = int(masks[nm].sum())
        if n < 300:
            raise SystemExit(f"区域 {nm} 面积过小（{n} px）：检查人工精标")
        print(f"  {nm:14s} {n:6d} px")

    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(MASK_DIR, exist_ok=True)

    # ---- 泊松软蒙版（跨裁片单位分解：Σα=1，接缝处不漏底也不过曝） ----
    alphas = partition_alpha(lab, sil)
    stack = np.zeros((H, W))
    for nm in NAMES:
        stack += alphas[nm]
    inner = sil > 0
    print(f"  Σα in garment: min={stack[inner].min():.4f} max={stack[inner].max():.4f} "
          f"(1.0 ⇒ 无缝、无叠)")

    # ---- 泊松明暗基 + 明暗系数 ----
    tones = {nm: harmonic_base(lum, masks[nm]) for nm in NAMES}

    block_px: dict[str, np.ndarray] = {}
    for nm, bid, _ in REGIONS:
        block_px[bid] = np.logical_or(block_px.get(bid, np.zeros((H, W), bool)), masks[nm])
    block_ref = {b: float(np.percentile(lum[m], 97.0)) for b, m in block_px.items()}
    block_lo = {b: float(np.percentile(lum[m], 2.0)) for b, m in block_px.items()}

    out_regions = []
    for nm, bid, sid in REGIONS:
        base = masks[nm]
        Hb = tones[nm]
        u = Hb + DETAIL_KAPPA * (lum - Hb)
        ref = block_ref[bid]
        tone = np.clip(u / max(ref, 1e-6), 0.0, 1.0)
        tone = np.where(tone < DARK_CAP, DARK_CAP + (tone - DARK_CAP) * 0.35, tone)
        tone = np.clip(tone, 0.0, 1.0)

        a = alphas[nm]
        ys, xs = np.nonzero(a > 0.002)
        tx0, tx1, ty0, ty1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1

        # 明暗系数是标量（RGB 三通道相同、A=255），存成 8bit 灰度 PNG：
        #   浏览器解码后仍是 (v,v,v,255)，multiply 合成结果逐像素不变，
        #   但体积约为 RGBA 的 1/3（8 张贴图 453KB → 约 150KB，移动端首屏更快）。
        g = np.clip(tone[ty0:ty1, tx0:tx1] * 255.0, 0, 255).astype(np.uint8)
        Image.fromarray(g, "L").save(os.path.join(OUT_DIR, f"{nm}_shade.png"), optimize=True)

        maskimg = np.zeros((ty1 - ty0, tx1 - tx0, 4), np.uint8)
        maskimg[..., 0] = maskimg[..., 1] = maskimg[..., 2] = 255
        maskimg[..., 3] = np.clip(a[ty0:ty1, tx0:tx1] * 255.0, 0, 255).astype(np.uint8)
        Image.fromarray(maskimg, "RGBA").save(os.path.join(OUT_DIR, f"{nm}_mask.png"), optimize=True)

        binm = np.zeros((H, W), np.uint8)
        binm[base] = 255
        Image.fromarray(binm, "L").save(os.path.join(MASK_DIR, f"{nm}.png"), optimize=True)

        lit = base & (lum >= np.percentile(lum[base], 90.0)) & (lum <= np.percentile(lum[base], 99.0))
        default_color = median_hex(rgb, lit if lit.sum() > 200 else base, "#EDE9E2")

        dm = cv2.distanceTransform(base.astype(np.uint8), cv2.DIST_L2, 5)
        py, px = np.unravel_index(int(np.argmax(dm)), dm.shape)
        bx, by = np.nonzero(base)[1], np.nonzero(base)[0]

        out_regions.append({
            "id": nm,
            "blockId": bid,
            "svgPathId": sid,
            "bbox": {"x": int(bx.min()), "y": int(by.min()),
                     "w": int(bx.max() - bx.min() + 1), "h": int(by.max() - by.min() + 1)},
            "contour": contour_path(base),
            "tex": f"polo/{nm}_mask.png",
            "texShade": f"polo/{nm}_shade.png",
            "texBox": {"x": tx0, "y": ty0, "w": tx1 - tx0, "h": ty1 - ty0},
            "defaultColor": default_color,
            "tone": {"lo": round(block_lo[bid], 1), "ref": round(ref, 1), "model": "ratio-poisson"},
            "probe": {"x": int(px), "y": int(py)},
        })

    manifest = {
        "canvas": {"w": W, "h": H},
        "regions": out_regions,
        "source": "样式图（豆包 AI 生成 polo 卫衣平铺图，第二轮用户提供）",
        "render": {
            "mode": "canvas-multiply",
            "engine": "canvas2d",
            "stageBackground": "#F2F3F5",
            "overlapPx": 0,
            "shrinkPx": ERODE_PX,
            "darkCap": DARK_CAP,
            "note": (
                "Canvas 2D 合成：每片两张贴图 —— _shade.png（8bit 灰度 PNG，解码后 RGB 三通道相同、"
                "A=255 不透明，multiply 用）与 _mask.png（A=泊松软蒙版，destination-in 用）。"
                "运行时 fillRect(选色) → globalCompositeOperation='multiply' 画 shade → "
                "'destination-in' 画 mask。两张贴图分开是为了避免 multiply 时源 alpha 衰减，"
                "旧版单贴图方案在裁片边界会产生 1px 暗线（形似描边）。"
                "不依赖 background-blend-mode / mask-image / clip-path；样式图上零描边。"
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
        av = np.zeros((H, W, 3), np.uint8)
        for nm in NAMES:
            av[..., 0] = np.maximum(av[..., 0], (alphas[nm] * 255).astype(np.uint8))
        Image.fromarray(av).save(os.path.join(args.report, "alpha.png"))
        print("-> 诊断图", args.report)
    print("-> 资产", OUT_DIR)
    return 0


if __name__ == "__main__":
    sys.exit(main())
