"""生成粉色 polo 领卫衣图标（apple-touch-icon / PWA icons）。
粉色底 #FF69B4 + 白色极简卫衣轮廓，超采样 4 倍后缩放抗锯齿。
"""
import os
from PIL import Image, ImageDraw

PINK = (255, 105, 180, 255)
WHITE = (255, 255, 255, 255)

# 归一化 polo 领卫衣轮廓（含 V 领缺口）
SHIRT = [
    (0.400, 0.215),  # 领口左
    (0.225, 0.300),  # 左肩
    (0.115, 0.420),  # 左袖外上
    (0.170, 0.560),  # 左袖口
    (0.285, 0.470),  # 左腋下
    (0.300, 0.805),  # 左下摆
    (0.700, 0.805),  # 右下摆
    (0.715, 0.470),  # 右腋下
    (0.830, 0.560),  # 右袖口
    (0.885, 0.420),  # 右袖外上
    (0.775, 0.300),  # 右肩
    (0.600, 0.215),  # 领口右
    (0.500, 0.345),  # V 领底
]

# 领口小三角（挖空效果：用粉色画领口内衬轮廓）
COLLAR_INNER = [
    (0.400, 0.215),
    (0.600, 0.215),
    (0.500, 0.345),
]

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(PROJECT_ROOT, 'public', 'icons')
os.makedirs(OUT_DIR, exist_ok=True)

SS = 4  # 超采样倍数


def render(size: int, inset: float = 0.0) -> Image.Image:
    """inset: 内容相对画布的缩放比例（0 = 满幅）"""
    big = size * SS
    img = Image.new('RGBA', (big, big), PINK)
    draw = ImageDraw.Draw(img)

    def to_px(pt):
        x = pt[0] * big
        y = pt[1] * big
        # 以中心缩放
        cx, cy = big / 2, big / 2
        x = cx + (x - cx) * (1 - inset)
        y = cy + (y - cy) * (1 - inset)
        return (x, y)

    draw.polygon([to_px(p) for p in SHIRT], fill=WHITE)
    # 领口内衬：用粉色切出 V 领
    draw.polygon([to_px(p) for p in COLLAR_INNER], fill=PINK)
    # V 领白边（两片翻领）
    draw.line([to_px(SHIRT[0]), to_px(SHIRT[12])], fill=WHITE, width=int(big * 0.022))
    draw.line([to_px(SHIRT[11]), to_px(SHIRT[12])], fill=WHITE, width=int(big * 0.022))

    return img.resize((size, size), Image.LANCZOS)


for size, inset in ((180, 0.06), (192, 0.06), (512, 0.12)):
    out = render(size, inset)
    path = os.path.join(OUT_DIR, f'icon-{size}x{size}.png')
    out.save(path, 'PNG', optimize=True)
    print(f'wrote {path} ({os.path.getsize(path)} bytes)')
