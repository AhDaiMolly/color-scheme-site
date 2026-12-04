"""生成「色彩」应用图标（apple-touch-icon / PWA icons）。

原创图形（v11 重绘）：
- **浅米色（奶油色）底**：上浅下深的米白渐变，温和不抢色；
- **多个不规则彩色方块错位叠加**：每个方块尺寸、圆角、旋转角度、位置都不同，
  彼此部分重叠、越靠后的越透，形成错落的「色彩叠片」。

**不复制任何第三方 App 的官方图标素材**：构图、配色、角度均为本项目自行设计。
4 倍超采样后缩放抗锯齿。
"""
import os
from PIL import Image, ImageDraw

# ---- 浅米色底（奶油色系）：上浅下深，略带暖调 ----
CREAM_TOP = (253, 248, 238)
CREAM_BOTTOM = (240, 227, 206)

# ---- 彩色方块：颜色 / 相对尺寸 / 旋转角度(°) / 中心偏移(占画布比例) / 透明度 ----
# 尺寸与角度刻意不等，位置刻意错开，形成"不规则叠加"而不是整齐网格。
CHIPS = [
    # color,               size,  angle, dx,    dy,    alpha
    ((255, 91, 122),       0.46,  -13,  -0.10, -0.09, 255),  # 珊瑚红（左上）
    ((255, 183, 71),       0.34,   19,   0.13, -0.12, 240),  # 琥珀橙（右上）
    ((61, 205, 168),       0.40,    8,  -0.06,  0.12, 235),  # 薄荷绿（左下）
    ((64, 132, 244),       0.32,  -24,   0.15,  0.14, 225),  # 蔚蓝（右下）
    ((150, 106, 255),      0.26,   31,  -0.16,  0.02, 190),  # 紫罗兰（中心偏左）
]

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(PROJECT_ROOT, 'public', 'icons')
os.makedirs(OUT_DIR, exist_ok=True)

SS = 4  # 超采样倍数


def _cream_gradient(n: int) -> Image.Image:
    """竖直渐变的浅米色底（RGB，不透明）。"""
    img = Image.new('RGB', (n, n))
    draw = ImageDraw.Draw(img)
    for y in range(n):
        t = y / max(1, n - 1)
        r = round(CREAM_TOP[0] + (CREAM_BOTTOM[0] - CREAM_TOP[0]) * t)
        g = round(CREAM_TOP[1] + (CREAM_BOTTOM[1] - CREAM_TOP[1]) * t)
        b = round(CREAM_TOP[2] + (CREAM_BOTTOM[2] - CREAM_TOP[2]) * t)
        draw.line([(0, y), (n, y)], fill=(r, g, b))
    return img


def render(size: int, rounded: bool, content_ratio: float) -> Image.Image:
    """渲染一枚图标。

    rounded=True  → 圆角方形底，四角透明（PWA any 用途）；
    rounded=False → 满幅方底（apple-touch-icon / maskable，避免 iOS 把透明角补成黑色）。
    content_ratio → 彩色方块组占画布的比例（maskable 要留在安全圆内）。
    """
    n = size * SS
    base = _cream_gradient(n).convert('RGBA')

    if rounded:
        mask = Image.new('L', (n, n), 0)
        ImageDraw.Draw(mask).rounded_rectangle(
            [0, 0, n - 1, n - 1], radius=int(n * 0.225), fill=255
        )
        base.putalpha(mask)

    canvas = n * content_ratio
    for idx, (color, rel_size, angle, dx, dy, alpha) in enumerate(CHIPS):
        chip_px = int(canvas * rel_size)
        # 圆角半径按序号变化 → 每个方块轮廓都不相同（不规则）
        radius_ratio = (0.10, 0.16, 0.08, 0.19, 0.12)[idx]
        layer = Image.new('RGBA', (chip_px, chip_px), (0, 0, 0, 0))
        ImageDraw.Draw(layer).rounded_rectangle(
            [0, 0, chip_px - 1, chip_px - 1],
            radius=int(chip_px * radius_ratio),
            fill=color + (alpha,),
        )
        layer = layer.rotate(angle, resample=Image.BICUBIC, expand=True)

        # 中心位置 = 画布中心 + 错位偏移
        cx = n / 2 + dx * n
        cy = n / 2 + dy * n
        px = int(cx - layer.width / 2)
        py = int(cy - layer.height / 2)

        # 叠加：alpha_composite 让后画的方块与已有方块真实混色
        tmp = Image.new('RGBA', base.size, (0, 0, 0, 0))
        tmp.paste(layer, (px, py), layer)
        base = Image.alpha_composite(base, tmp)

    return base.resize((size, size), Image.LANCZOS)


JOBS = [
    # size, 文件名, 圆角?, 内容占比
    (180, 'icon-180x180.png', False, 0.62),          # iOS 自己会裁圆角，底必须满幅
    (192, 'icon-192x192.png', True, 0.70),
    (512, 'icon-512x512.png', True, 0.70),
    (512, 'icon-512x512-maskable.png', False, 0.54),  # 满幅 + 收进安全圆
]

for size, name, rounded, ratio in JOBS:
    out = render(size, rounded, ratio)
    path = os.path.join(OUT_DIR, name)
    out.save(path, 'PNG', optimize=True)
    print(f'wrote {path} ({os.path.getsize(path)} bytes)')
