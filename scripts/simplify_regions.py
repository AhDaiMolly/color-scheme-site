#!/usr/bin/env python3
"""把 poloRegions.json 的区域轮廓化简成「干净线稿」用的多边形。

背景
----
上一轮的实拍贴图版本里，每个区域的轮廓是照片分割mask逐点描出来的折线
（动辄上百个小线段）。纯白底版要拿这些轮廓当「裁片接缝线」画，
直接用会显得毛糙。

做法
----
1. 解析 SVG path（只支持 M/L/Z，足够覆盖当前清单）。
2. Douglas–Peucker 化简，容差 eps（画布像素），
   把密集的锯齿折线压成少量关键拐点。
3. 输出仍是 M/L/Z 折线，配合 stroke-linejoin="round" 画出来就是干净的线稿。

用法：python3 scripts/simplify_regions.py [eps] [in] [out]
"""
import json
import re
import sys

DEFAULT_EPS = 4.0


def parse_path(d):
    """把 'M x y L x y ... Z' 解析成 [(x, y), ...] 顶点列表。"""
    tokens = re.findall(r'[MLZmlz]|-?\d+(?:\.\d+)?', d)
    pts = []
    i = 0
    cmd = None
    while i < len(tokens):
        t = tokens[i]
        if t in 'MLZmlz':
            cmd = t
            i += 1
            if cmd in 'Zz':
                continue
        x = float(tokens[i])
        y = float(tokens[i + 1])
        i += 2
        pts.append((x, y))
    return pts


def perp_dist(p, a, b):
    (px, py), (ax, ay), (bx, by) = p, a, b
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return ((px - ax) ** 2 + (py - ay) ** 2) ** 0.5
    t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    cx, cy = ax + t * dx, ay + t * dy
    return ((px - cx) ** 2 + (py - cy) ** 2) ** 0.5


def douglas_peucker(pts, eps):
    if len(pts) < 3:
        return list(pts)
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        s, e = stack.pop()
        if e <= s + 1:
            continue
        best_i, best_d = -1, -1.0
        for i in range(s + 1, e):
            d = perp_dist(pts[i], pts[s], pts[e])
            if d > best_d:
                best_d, best_i = d, i
        if best_d > eps:
            keep[best_i] = True
            stack.append((s, best_i))
            stack.append((best_i, e))
    return [p for p, k in zip(pts, keep) if k]


def to_path(pts):
    parts = []
    for idx, (x, y) in enumerate(pts):
        cmd = 'M' if idx == 0 else 'L'
        parts.append(f'{cmd} {round(x, 1)} {round(y, 1)}')
    parts.append('Z')
    return ' '.join(parts)


def main():
    eps = float(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_EPS
    src = sys.argv[2] if len(sys.argv) > 2 else 'src/data/poloRegions.json'
    dst = sys.argv[3] if len(sys.argv) > 3 else src

    with open(src, encoding='utf-8') as f:
        data = json.load(f)

    out_regions = []
    for region in data['regions']:
        pts = parse_path(region['contour'])
        simple = douglas_peucker(pts, eps)
        # 闭合多边形：首尾点相同的话去掉重复的尾点
        if len(simple) > 1 and simple[0] == simple[-1]:
            simple = simple[:-1]
        new = {
            'id': region['id'],
            'blockId': region['blockId'],
            'svgPathId': region['svgPathId'],
            'bbox': region['bbox'],
            'contour': to_path(simple),
        }
        out_regions.append(new)
        print(f"{region['id']:14s} 点数 {len(pts):4d} → {len(simple):3d}  (eps={eps})")

    data['regions'] = out_regions
    data['source'] = data.get('source', 'polo-sample.jpg')
    data['render'] = {
        'mode': 'flat-svg-fill',
        'baseFill': '#FFFFFF',
        'seamStroke': '#CCCCCC',
        'note': '纯白底版：各裁片直接用 SVG fill 上色，接缝用浅灰细线描边；不再使用照片贴图与混合模式',
    }
    data.pop('texture', None)

    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(f'已写入 {dst}')


if __name__ == '__main__':
    main()
