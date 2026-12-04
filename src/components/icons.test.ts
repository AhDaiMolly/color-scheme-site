import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';

const ICON_DIR = resolve(process.cwd(), 'public/icons');

interface Png {
  width: number;
  height: number;
  /** RGB 像素数据（已按 alpha 合成到白底） */
  pixels: Uint8Array;
  /** 每像素 alpha（0-255），未合成前的真实透明度 */
  alpha: Uint8Array;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * 最小 PNG 解码器：支持 8bit 的 truecolor(RGB) / truecolor+alpha(RGBA)。
 * 只用于测试里核对图标像素，不引入额外依赖。
 */
function decodePng(file: string): Png {
  const buf = readFileSync(file);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(buf.subarray(0, 8).equals(signature), `${file} 不是合法 PNG`).toBe(true);

  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat: Buffer[] = [];

  while (pos < buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const data = buf.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      expect(data[12], '不支持隔行扫描').toBe(0);
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + length;
  }

  expect(bitDepth, '只支持 8bit PNG').toBe(8);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  expect(channels, `不支持的 colorType=${colorType}`).toBeGreaterThan(0);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(width * height * channels);
  let rp = 0;

  for (let y = 0; y < height; y++) {
    const filter = raw[rp++];
    const line = raw.subarray(rp, rp + stride);
    rp += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= channels ? prev[x - channels] : 0;
      const v = line[x];
      switch (filter) {
        case 0:
          cur[x] = v;
          break;
        case 1:
          cur[x] = (v + a) & 0xff;
          break;
        case 2:
          cur[x] = (v + b) & 0xff;
          break;
        case 3:
          cur[x] = (v + ((a + b) >> 1)) & 0xff;
          break;
        case 4:
          cur[x] = (v + paeth(a, b, c)) & 0xff;
          break;
        default:
          throw new Error(`未知的 PNG filter=${filter}`);
      }
    }
  }

  // alpha 合成到白底，得到可直接判色的 RGB
  const pixels = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const r = out[i * channels];
    const g = out[i * channels + 1];
    const b = out[i * channels + 2];
    const a = channels === 4 ? out[i * channels + 3] / 255 : 1;
    pixels[i * 3] = Math.round(r * a + 255 * (1 - a));
    pixels[i * 3 + 1] = Math.round(g * a + 255 * (1 - a));
    pixels[i * 3 + 2] = Math.round(b * a + 255 * (1 - a));
  }

  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    alpha[i] = channels === 4 ? out[i * channels + 3] : 255;
  }

  return { width, height, pixels, alpha };
}

function pixelAt(png: Png, x: number, y: number): [number, number, number] {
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
}

/** 把像素按色相归到 6 个桶，返回出现过的桶 */
function hueBuckets(png: Png): Set<number> {
  const buckets = new Set<number>();
  for (let i = 0; i < png.width * png.height; i++) {
    const r = png.pixels[i * 3];
    const g = png.pixels[i * 3 + 1];
    const b = png.pixels[i * 3 + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max - min < 45) continue; // 低饱和（米色底 / 灰白）不计入
    let hue = 0;
    if (max === r) hue = ((g - b) / (max - min) + 6) % 6;
    else if (max === g) hue = (b - r) / (max - min) + 2;
    else hue = (r - g) / (max - min) + 4;
    buckets.add(Math.round(hue));
  }
  return buckets;
}

describe('应用图标（v11 重绘：浅米色底 + 不规则彩色方块叠加）', () => {
  const jobs: { file: string; size: number }[] = [
    { file: 'icon-180x180.png', size: 180 },
    { file: 'icon-192x192.png', size: 192 },
    { file: 'icon-512x512.png', size: 512 },
    { file: 'icon-512x512-maskable.png', size: 512 },
  ];

  it('四个尺寸的图标文件都存在，且 PNG 实际像素尺寸正确', () => {
    for (const job of jobs) {
      const path = resolve(ICON_DIR, job.file);
      expect(existsSync(path), `缺少图标文件 ${job.file}`).toBe(true);
      const png = decodePng(path);
      expect(png.width, `${job.file} 宽度不符`).toBe(job.size);
      expect(png.height, `${job.file} 高度不符`).toBe(job.size);
    }
  });

  it('maskable 图标与普通 512 图标内容不同（不是同一张图复制）', () => {
    const normal = readFileSync(resolve(ICON_DIR, 'icon-512x512.png'));
    const maskable = readFileSync(resolve(ICON_DIR, 'icon-512x512-maskable.png'));
    expect(normal.equals(maskable)).toBe(false);
  });

  it('manifest 与 index.html 引用的图标路径都真实存在', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/manifest.json'), 'utf-8'),
    ) as { icons: { src: string; sizes: string }[] };
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
    for (const icon of manifest.icons) {
      const rel = icon.src.replace('/color-scheme-site/', '');
      expect(existsSync(resolve(process.cwd(), 'public', rel)), `manifest 指向的 ${rel} 不存在`).toBe(
        true,
      );
    }
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    expect(html).toContain('/color-scheme-site/icons/icon-180x180.png');
    expect(html).toContain('/color-scheme-site/icons/icon-192x192.png');
  });

  it('浅米色底：满幅图标（180 / maskable）四角不透明米色，圆角图标（192 / 512）四角透明', () => {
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
  });

  it('图里叠了多种不同色相的彩色方块（≥4 个色相桶）', () => {
    for (const job of jobs) {
      const png = decodePng(resolve(ICON_DIR, job.file));
      const buckets = hueBuckets(png);
      expect(buckets.size, `${job.file} 彩色方块色相种类不足`).toBeGreaterThanOrEqual(4);
    }
  });
});
