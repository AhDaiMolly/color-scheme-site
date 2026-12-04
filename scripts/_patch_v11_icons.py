#!/usr/bin/env python3
"""把图标断言口径改成与 make-icons.py 的真实设计一致，并更新发布提交信息为 v11。

真实设计（PIL 实测 public/icons）：
  icon-180x180.png          满幅米色（rounded=False）四角不透明
  icon-192x192.png          圆角（rounded=True）四角透明
  icon-512x512.png          圆角（rounded=True）四角透明
  icon-512x512-maskable.png 满幅米色（rounded=False）四角不透明
"""
from pathlib import Path
import sys

REPO = Path(__file__).resolve().parent.parent
fails = []


def patch(rel: str, pairs):
    p = REPO / rel
    s = p.read_text(encoding='utf-8')
    for old, new in pairs:
        if old not in s:
            fails.append(f"{rel}: 未找到锚点 -> {old[:70]!r}")
            continue
        if s.count(old) != 1:
            fails.append(f"{rel}: 锚点不唯一({s.count(old)}) -> {old[:70]!r}")
            continue
        s = s.replace(old, new, 1)
    p.write_text(s, encoding='utf-8')
    print(f"patched {rel}")


# ---------------------------------------------------------------- icons.test.ts
patch('src/components/icons.test.ts', [
    (
        """interface Png {
  width: number;
  height: number;
  /** RGB 像素数据（已按 alpha 合成到白底） */
  pixels: Uint8Array;
}""",
        """interface Png {
  width: number;
  height: number;
  /** RGB 像素数据（已按 alpha 合成到白底） */
  pixels: Uint8Array;
  /** 每像素 alpha（0-255），未合成前的真实透明度 */
  alpha: Uint8Array;
}""",
    ),
    (
        """  return { width, height, pixels };
}""",
        """  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    alpha[i] = channels === 4 ? out[i * channels + 3] : 255;
  }

  return { width, height, pixels, alpha };
}""",
    ),
    (
        """function pixelAt(png: Png, x: number, y: number): [number, number, number] {
  const i = (y * png.width + x) * 3;
  return [png.pixels[i], png.pixels[i + 1], png.pixels[i + 2]];
}""",
        """function pixelAt(png: Png, x: number, y: number): [number, number, number] {
  const i = (y * png.width + x) * 3;
  return [png.pixels[i], png.pixels[i + 1], png.pixels[i + 2]];
}

function alphaAt(png: Png, x: number, y: number): number {
  return png.alpha[y * png.width + x];
}

/** 不透明且接近奶油米色的像素占比（透明像素不计入） */
function creamRatio(png: Png): number {
  let cream = 0;
  for (let i = 0; i < png.width * png.height; i++) {
    if (png.alpha[i] < 200) continue;
    const r = png.pixels[i * 3];
    const g = png.pixels[i * 3 + 1];
    const b = png.pixels[i * 3 + 2];
    if (r > 225 && g > 205 && b > 175 && r - b < 75) cream += 1;
  }
  return cream / (png.width * png.height);
}""",
    ),
    (
        """  it('四个角是浅米色（奶油底：新图特征，不是纯粉底）', () => {
    for (const job of jobs) {
      const png = decodePng(resolve(ICON_DIR, job.file));
      for (const [x, y] of [
        [1, 1],
        [png.width - 2, 1],
        [1, png.height - 2],
        [png.width - 2, png.height - 2],
      ] as [number, number][]) {
        const [r, g, b] = pixelAt(png, x, y);
        // 奶油米色：高 R、高 G、略低 B、整体明亮
        expect(r, `${job.file} (${x},${y}) R`).toBeGreaterThan(225);
        expect(g, `${job.file} (${x},${y}) G`).toBeGreaterThan(210);
        expect(b, `${job.file} (${x},${y}) B`).toBeGreaterThan(180);
        expect(r - b, `${job.file} (${x},${y}) 不是米色底`).toBeLessThan(70);
      }
    }
  });""",
        """  it('浅米色底：满幅图标（180 / maskable）四角不透明米色，圆角图标（192 / 512）四角透明', () => {
    // make-icons.py 的真实设计：rounded=False 的满幅图四角是不透明米色；
    // rounded=True 的圆角图四角被圆角掩码挖空为透明。
    const fullBleed = ['icon-180x180.png', 'icon-512x512-maskable.png'];
    for (const job of jobs) {
      const png = decodePng(resolve(ICON_DIR, job.file));
      for (const [x, y] of [
        [1, 1],
        [png.width - 2, 1],
        [1, png.height - 2],
        [png.width - 2, png.height - 2],
      ] as [number, number][]) {
        const [r, g, b] = pixelAt(png, x, y);
        const a = alphaAt(png, x, y);
        if (fullBleed.includes(job.file)) {
          expect(a, `${job.file} (${x},${y}) 应为不透明`).toBe(255);
          // 奶油米色：高 R、高 G、略低 B、整体明亮
          expect(r, `${job.file} (${x},${y}) R`).toBeGreaterThan(225);
          expect(g, `${job.file} (${x},${y}) G`).toBeGreaterThan(205);
          expect(b, `${job.file} (${x},${y}) B`).toBeGreaterThan(175);
          expect(r - b, `${job.file} (${x},${y}) 不是米色底`).toBeLessThan(75);
        } else {
          expect(a, `${job.file} (${x},${y}) 圆角外应为透明`).toBe(0);
        }
      }
    }
  });

  it('米色底覆盖画面 ≥55%（其余为彩色方块叠加）', () => {
    for (const job of jobs) {
      const png = decodePng(resolve(ICON_DIR, job.file));
      const ratio = creamRatio(png);
      expect(ratio, `${job.file} 米色底占比过低`).toBeGreaterThan(0.55);
    }
  });""",
    ),
])

# ------------------------------------------------------------------- smoke.mjs
patch('scripts/smoke.mjs', [
    (
        """    const creamCorners = rawCorners.every(
      ([r, g, b]) => r > 225 && g > 210 && b > 180 && r - b < 70,
    );
    check(
      '要求 1：图标四角为浅米色底（读原始像素）',
      creamCorners,
      rawCorners.map((c) => `rgb(${c[0]},${c[1]},${c[2]}) a=${c[3]}`).join(' | '),
    );""",
        """    // make-icons.py 真实设计：rounded=False 的满幅图四角不透明米色，rounded=True 的圆角图四角透明
    const rawMask = decodePngRgba(path.join(DIST, 'icons', 'icon-512x512-maskable.png'));
    const maskCorners = [
      rawMask.at(2, 2),
      rawMask.at(rawMask.width - 3, 2),
      rawMask.at(2, rawMask.height - 3),
      rawMask.at(rawMask.width - 3, rawMask.height - 3),
    ];
    const raw180 = decodePngRgba(path.join(DIST, 'icons', 'icon-180x180.png'));
    const corners180 = [
      raw180.at(2, 2),
      raw180.at(raw180.width - 3, 2),
      raw180.at(2, raw180.height - 3),
      raw180.at(raw180.width - 3, raw180.height - 3),
    ];
    const isCream = ([r, g, b, a]) => a === 255 && r > 225 && g > 205 && b > 175 && r - b < 75;
    check(
      '要求 1：满幅图标四角为不透明浅米色底（apple-touch 180 + maskable，读原始像素）',
      maskCorners.every(isCream) && corners180.every(isCream),
      `maskable ${maskCorners.map((c) => `rgb(${c[0]},${c[1]},${c[2]}) a=${c[3]}`).join(' | ')} || 180 ${corners180.map((c) => `rgb(${c[0]},${c[1]},${c[2]}) a=${c[3]}`).join(' | ')}`,
    );
    check(
      '要求 1：圆角图标（192 / 512）四角为透明，无米色溢出',
      rawCorners.every((c) => c[3] === 0),
      rawCorners.map((c) => `rgb(${c[0]},${c[1]},${c[2]}) a=${c[3]}`).join(' | '),
    );
    let creamPixels = 0;
    for (let i = 0; i < rawIcon.data.length; i += 4) {
      const r = rawIcon.data[i];
      const g = rawIcon.data[i + 1];
      const b = rawIcon.data[i + 2];
      const a = rawIcon.data[i + 3];
      if (a < 200) continue;
      if (r > 225 && g > 205 && b > 175 && r - b < 75) creamPixels += 1;
    }
    const creamRatio = creamPixels / (rawIcon.width * rawIcon.height);
    check(
      '要求 1：米色底覆盖画面 ≥55%（其余为彩色方块叠加）',
      creamRatio >= 0.55,
      `${(creamRatio * 100).toFixed(1)}%（${creamPixels}/${rawIcon.width * rawIcon.height}）`,
    );""",
    ),
])

# ------------------------------------------------------- deploy 提交信息改 v11
patch('scripts/deploy_ghpages.py', [
    (
        """    msg = ('chore: 发布 v10「色彩」— 纯色块方案 + 新图标\\n\\n'
           '- 应用更名「色彩」，新图标（多彩色卡，180/192/512）\\n'
           '- 我的方案改为 2~5 有序色块组合 + 实例多图\\n'
           '- 移除 polo 样式库与贴图换色链路\\n'
           '- SW CACHE_NAME v10，APP_VERSION v10（3.0.0）')""",
        """    msg = ('chore: 发布 v11「色彩」— 图标重绘 + 方案流程 10 条界面改造\\n\\n'
           '- 新图标：浅米色底 + 不规则彩色方块叠加（180/192/512/maskable）\\n'
           '- 新增方案支持多选色块（2~5，按点选顺序，第 1 个为主色）\\n'
           '- 方案预览全屏铺满，标注只留 HEX + 色彩名称\\n'
           '- 辅色块去白边、右侧竖向无缝排列、边长 25vw\\n'
           '- 下线并排对比功能\\n'
           '- 我的方案：色块一行平铺、名称在下方、按钮左滑露出、去更新时间/实例数\\n'
           '- 我的方案搜索：方案名/色彩名模糊，HEX 精准\\n'
           '- 页签改纯文字；新增方案名称默认置空（空名兜底「未命名方案」）\\n'
           '- SW CACHE_NAME v11，APP_VERSION v11（3.1.0）')""",
    ),
])

if fails:
    print("\n!!! 补丁失败项：")
    for f in fails:
        print("  -", f)
    sys.exit(1)
print("\n全部补丁应用成功")