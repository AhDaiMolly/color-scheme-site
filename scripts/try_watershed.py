#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""试验：种子 + gradient watershed 分区，输出掩膜可视化。"""
import json, os, sys
import cv2, numpy as np
from PIL import Image
from scipy import ndimage

src = sys.argv[1]
seeds = json.load(open('scripts/seeds_new_polo.json', encoding='utf-8'))['regions']
names = ['collar','placket','body','sleeve_left','sleeve_right','cuff_left','cuff_right','hem']
rgb = np.asarray(Image.open(src).convert('RGB')).astype(np.uint8)
lum = rgb.astype(np.float32).mean(axis=2)
H, W = lum.shape

# silhouette
core = (lum > 175).astype(np.uint8)
core = cv2.morphologyEx(core, cv2.MORPH_CLOSE, np.ones((17,17),np.uint8))
n, lab, st, _ = cv2.connectedComponentsWithStats(core, 8)
big = max([(st[i, cv2.CC_STAT_AREA], i) for i in range(1, n)])[1]
sil = ndimage.binary_fill_holes(lab == big)
gr = cv2.distanceTransform(sil.astype(np.uint8), cv2.DIST_L2, 5)

markers = np.zeros((H, W), dtype=np.int32)
for i, nm in enumerate(names, start=1):
    m = np.zeros((H, W), np.uint8)
    for poly in seeds[nm]:
        cv2.fillPoly(m, [np.asarray(poly, np.int32)], 1)
    m = m > 0
    m = cv2.erode(m.astype(np.uint8), np.ones((7,7),np.uint8)) > 0
    markers[(m & sil)] = i
markers[sil == 0] = len(names) + 1

# edge-enhanced image for watershed
blur = cv2.GaussianBlur(lum, (0,0), 2.0)
hp = lum - blur
img3 = cv2.cvtColor(np.clip(hp*6+128,0,255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
cv2.watershed(img3, markers)

palette = {'collar':(230,40,40),'placket':(255,140,0),'body':(40,200,70),'sleeve_left':(60,130,245),
 'sleeve_right':(150,60,230),'cuff_left':(240,60,170),'cuff_right':(245,200,40),'hem':(30,190,200)}
vis = np.zeros((H,W,3), np.uint8)
for i, nm in enumerate(names, start=1):
    vis[markers == i] = palette[nm]
Image.fromarray(vis).save('../artifacts/regions/ws_masks.png')
for i, nm in enumerate(names, start=1):
    a = int((markers==i).sum()); print(f"{nm:14s} {a:6d}")
