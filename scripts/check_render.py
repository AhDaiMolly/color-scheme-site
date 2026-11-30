"""像素级校验换色渲染：接缝与纹理保真度。

用法：python3 scripts/check_render.py <截图目录> <原始实拍图>

校验两件事：
  1) 接缝：衣服轮廓内缩若干像素后，是否还有「底色/白缝」像素（旧纯白底版的问题是
     裁片交界处浮出浅色缝）；用「接近预览底色 #F2F3F5 的像素数」量化。
  2) 纹理保真度：渲染结果亮度与原始实拍图亮度的皮尔逊相关系数 r，
     r 越接近 1 说明褶皱与布料纹理被完整保留（multiply 只改色不改明暗结构）。
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

CANVAS_W, CANVAS_H = 1440, 1080
STAGE_BG = (242, 243, 245)
TOL = 6

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
shot_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, '..', 'artifacts', 'browser')
photo_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(root, '..', 'artifacts_polo-sample.jpg')

manifest = json.load(open(os.path.join(root, 'src', 'data', 'poloRegions.json'), encoding='utf-8'))
photo = np.asarray(Image.open(photo_path).convert('RGB')).astype(np.float64)


def lum(img):
    return 0.299 * img[..., 0] + 0.587 * img[..., 1] + 0.114 * img[..., 2]


photo_l = lum(photo)

# 1) 汇总各裁片 alpha（已含 2px 外扩）→ 衣服轮廓；并单独留出印花/缝线
garment = np.zeros((CANVAS_H, CANVAS_W), dtype=bool)
decor = np.zeros((CANVAS_H, CANVAS_W), dtype=bool)
for r in manifest['regions']:
    b = r['texBox']
    tex = np.asarray(Image.open(os.path.join(root, 'public', r['tex']))).astype(np.float64)
    a = tex[..., 3] > 20
    garment[b['y']:b['y'] + b['h'], b['x']:b['x'] + b['w']] |= a
for key in ('print', 'stitch'):
    b = manifest[key]['bbox']
    im = np.asarray(Image.open(os.path.join(root, 'public', manifest[key]['file']))).astype(np.float64)
    a = im[..., 3] > 20
    decor[b['y']:b['y'] + b['h'], b['x']:b['x'] + b['w']] |= a

print(f'衣服轮廓像素 {garment.sum()}，印花/缝线像素 {decor.sum()}')

results = []
for name in sorted(os.listdir(shot_dir)):
    if not name.startswith('recolor_') or not name.endswith('.png'):
        continue
    path = os.path.join(shot_dir, name)
    raw = Image.open(path).convert('RGB')
    img = np.asarray(raw.resize((CANVAS_W, CANVAS_H), Image.LANCZOS)).astype(np.float64)
    g = garment
    d = decor
    inner = ndimage.binary_erosion(g, np.ones((7, 7), bool))  # 内缩 3 画布像素，避开边界抗锯齿
    near_bg = (np.abs(img - np.array(STAGE_BG)).max(axis=2) <= TOL)
    seam = int((inner & near_bg).sum())
    seam_ratio = seam / max(int(inner.sum()), 1)
    # 纹理保真度：必须「按裁片」算——multiply 只改色不改明暗结构，
    # 同一裁片内 渲染亮度 = 选色亮度 × (原图亮度 / 该裁片参考亮度)  ⇒ 线性相关 r≈1；
    # 不同裁片颜色不同，混在一起比较没有意义。
    rl_all = lum(img)
    per_region = []
    for r in manifest['regions']:
        b = r['texBox']
        tex = np.asarray(Image.open(os.path.join(root, 'public', r['tex']))).astype(np.float64)
        a = tex[..., 3] > 20
        rm = np.zeros((CANVAS_H, CANVAS_W), dtype=bool)
        rm[b['y']:b['y'] + b['h'], b['x']:b['x'] + b['w']] = a
        rm = ndimage.binary_erosion(rm, np.ones((9, 9), bool)) & ~d
        if rm.sum() < 500:
            continue
        rr = float(np.corrcoef(rl_all[rm], photo_l[rm])[0, 1])
        # 资产管线保真度：贴图灰度 vs 原图亮度（贴图 = L/ref，理论上线性 ⇒ r≈1）
        pmask = rm[b['y']:b['y'] + b['h'], b['x']:b['x'] + b['w']]
        tl = lum(tex)[a][pmask[a]]
        tp = photo_l[b['y']:b['y'] + b['h'], b['x']:b['x'] + b['w']][pmask]
        rt = float(np.corrcoef(tl, tp)[0, 1])
        per_region.append((r['id'], rr, float(rl_all[rm].std()), float(photo_l[rm].std()), rt))
    r_min = min(x[1] for x in per_region)
    r_mean = sum(x[1] for x in per_region) / len(per_region)
    r_tone_min = min(x[4] for x in per_region)
    results.append((name, seam, seam_ratio, r_min, r_mean, per_region, r_tone_min))
    print(
        f'{name}: 轮廓内浅色缝像素={seam}（占轮廓 {seam_ratio*100:.4f}%） '
        f'渲染vs原图 r_min={r_min:.4f} r_mean={r_mean:.4f} | 贴图vs原图 r_min={r_tone_min:.4f}'
    )
    for rid, rr, dr, dp, rt in per_region:
        print(
            f'    - {rid:14s} r(渲染,原图)={rr:.4f} r(贴图,原图)={rt:.4f} '
            f'渲染亮度σ={dr:6.2f} 原图亮度σ={dp:6.2f}'
        )

print()
ok = True
for name, seam, ratio, r_min, r_mean, _, r_tone_min in results:
    if seam > 0:
        ok = False
        print(f'FAIL {name}: 轮廓内仍有 {seam} 个浅色缝像素')
    # 硬门槛：资产管线必须原样保住原图的明暗结构（贴图 = L/ref，r 应≈1）
    if not (r_tone_min > 0.98):
        ok = False
        print(f'FAIL {name}: 贴图与原图明暗相关系数最低 {r_tone_min:.4f} < 0.98')
    # 参考项：渲染 vs 原图（截图经 1440→628 缩放 + 深色 8bit 量化，r 会低于贴图）
    if not (r_mean > 0.7):
        ok = False
        print(f'FAIL {name}: 渲染与原图明暗相关系数均值 {r_mean:.4f} < 0.7')
print('接缝与纹理校验：' + ('全部通过' if ok else '存在问题'))
sys.exit(0 if ok else 1)
