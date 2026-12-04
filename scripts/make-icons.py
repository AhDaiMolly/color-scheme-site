"""生成「色彩」应用图标（apple-touch-icon / PWA icons）。

原创图形：粉色圆角方形底（延续主题色 #FF69B4）+ 2×2 多彩色块组合，
表达「一组颜色」这件事。**不复制任何第三方 App 的官方图标素材**，
配色与构图均为本项目自行设计，4 倍超采样后缩放抗锯齿。
"""
import os
from PIL import Image, ImageDraw

# 主题粉（上浅下深，保持 pink 主题延续）
PINK_TOP = (255, 143, 193)
PINK_BOTTOM = (255, 20, 147)

# 2×2 色块：明黄 / 薄荷 / 天蓝 / 浅紫（与色彩库色相互补，缩到 60px 也分得清）
CHIPS = [
    (255, 209, 102),   # 明黄
    (6, 214, 160),     # 薄荷
    (77, 150, 255),    # 天蓝
    (199, 125, 255),   # 浅紫
]

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(PROJECT_ROOT, 'public', 'icons')
os.makedirs(OUT_DIR, exist_ok=True)

SS = 4  # 超采样倍数


def _pink_gradient(n: int) -> Image.Image:
    """竖直渐变的粉色底（RGB，不透明）。"""
    img = Image.new('RGB', (n, n))
    draw = ImageDraw.Draw(img)
    for y in range(n):
        t = y / max(1, n - 1)
        r = round(PINK_TOP[0] + (PINK_BOTTOM[0] - PINK_TOP[0]) * t)
        g = round(PINK_TOP[1] + (PINK_BOTTOM[1] - PINK_TOP[1]) * t)
        b = round(PINK_TOP[2] + (PINK_BOTTOM[2] - PINK_TOP[2]) * t)
        draw.line([(0, y), (n, y)], fill=(r, g, b))
    return img


def render(size: int, rounded: bool, content_ratio: float) -> Image.Image:
    """渲染一枚图标。

    rounded=True  → 圆角方形底，四角透明（PWA any 用途）；
    rounded=False → 满幅方底（apple-touch-icon / maskable，避免 iOS 把透明角补成黑色）。
    content_ratio → 2×2 色块组占画布的比例（maskable 要留在安全圆内）。
    """
    n = size * SS
    base = _pink_gradient(n).convert('RGBA')

    if rounded:
        mask = Image.new('L', (n, n), 0)
        ImageDraw.Draw(mask).rounded_rectangle(
            [0, 0, n - 1, n - 1], radius=int(n * 0.225), fill=255
        )
        base.putalpha(mask)

    # 2×2 色块
    gap = content_ratio * n * 0.09
    chip = (content_ratio * n - gap) / 2
    radius = int(chip * 0.22)
    origin = (n - (chip * 2 + gap)) / 2
    ring = max(1, int(n * 0.006))

    draw = ImageDraw.Draw(base)
    for i, color in enumerate(CHIPS):
        cx = origin + (i % 2) * (chip + gap)
        cy = origin + (i // 2) * (chip + gap)
        draw.rounded_rectangle(
            [cx, cy, cx + chip, cy + chip],
            radius=radius,
            fill=color + (255,),
            outline=(255, 255, 255, 150),
            width=ring,
        )

    return base.resize((size, size), Image.LANCZOS)


JOBS = [
    # size, 文件名, 圆角?, 内容占比
    (180, 'icon-180x180.png', False, 0.52),          # iOS 自己会裁圆角，底必须满幅
    (192, 'icon-192x192.png', True, 0.62),
    (512, 'icon-512x512.png', True, 0.62),
    (512, 'icon-512x512-maskable.png', False, 0.48),  # 满幅 + 收进安全圆
]

for size, name, rounded, ratio in JOBS:
    out = render(size, rounded, ratio)
    path = os.path.join(OUT_DIR, name)
    out.save(path, 'PNG', optimize=True)
    print(f'wrote {path} ({os.path.getsize(path)} bytes)')
