import type { ColorItem, HueGroup, LightnessGroup } from '../types';

/** 规范化 HEX：去 #、转大写。输入 "#FFB" / "ffb" / "FFB6C1" 均可用 */
export function normalizeHex(input: string): string {
  return input.trim().replace(/^#/, '').toUpperCase();
}

/** 补全 3 位短 HEX 为 6 位 */
export function expandHex(input: string): string {
  const h = normalizeHex(input);
  if (/^[0-9A-F]{3}$/.test(h)) {
    return h.split('').map((c) => c + c).join('');
  }
  return h;
}

/** HEX → RGB */
export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const h = expandHex(hex);
  if (!/^[0-9A-F]{6}$/.test(h)) return null;
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

/** HEX → HSL */
export function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h, s, l };
}

/** 依据 HSL 自动判定色相分组 */
export function deriveHueGroup(hex: string): HueGroup {
  const hsl = hexToHsl(hex);
  if (!hsl) return 'neutral';
  const { h, s, l } = hsl;
  if (s < 0.12) {
    // 无彩色：接近纯黑 / 纯白归「黑白」，中间调归「灰」
    if (l < 0.2 || l > 0.93) return 'neutral';
    return 'gray';
  }
  if (l < 0.18) return 'neutral';
  if (h < 15 || h >= 345) return 'red';
  if (h < 40) return 'orange';
  if (h < 68) return 'yellow';
  if (h < 160) return 'green';
  if (h < 195) return 'cyan';
  if (h < 255) return 'blue';
  if (h < 290) return 'purple';
  if (h < 345) return 'pink';
  return 'red';
}

/** 依据 HSL 自动判定明度分组 */
export function deriveLightnessGroup(hex: string): LightnessGroup {
  const hsl = hexToHsl(hex);
  if (!hsl) return 'medium';
  const { l } = hsl;
  if (l >= 0.72) return 'light';
  if (l >= 0.38) return 'medium';
  return 'dark';
}

/**
 * 在给定底色上应当使用深色还是浅色文字。
 * 按 WCAG 相对亮度判断：底色亮 → 深字；底色暗 → 浅字。
 */
export function readableTextOn(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#2E2E2E';
  const luminance = relativeLuminance(hex);
  return luminance > 0.45 ? '#2E2E2E' : '#FFFFFF';
}

/** WCAG 相对亮度（0~1） */
export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const toLin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(rgb.r) + 0.7152 * toLin(rgb.g) + 0.0722 * toLin(rgb.b);
}

/** HSL → HEX（h: 0~360，s/l: 0~1） */
export function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.min(1, Math.max(0, s));
  const ll = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let rgb: [number, number, number];
  if (hh < 60) rgb = [c, x, 0];
  else if (hh < 120) rgb = [x, c, 0];
  else if (hh < 180) rgb = [0, c, x];
  else if (hh < 240) rgb = [0, x, c];
  else if (hh < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
}

/**
 * v12：在给定底色上使用「低饱和度」文字色（替代纯黑 / 纯白）。
 * - 保留一点点主色色相（饱和度 10~14%），观感是雾蒙蒙的灰调而不是纯灰；
 * - 底色亮 → 深色档，底色暗 → 浅色档，按 WCAG 相对亮度 0.18 分档；
 * - 说明：纯黑/纯白能到 21:1，低饱和化后在中明度底色上对比度会降到 3.5~4.8:1，
 *   这是「低饱和」这个诉求本身的取舍（详见交付说明）。
 */
export function mutedTextOn(hex: string): string {
  const hsl = hexToHsl(hex);
  const h = hsl ? Math.round(hsl.h) : 0;
  const luminance = relativeLuminance(hex);
  return luminance > 0.18 ? hslToHex(h, 0.14, 0.16) : hslToHex(h, 0.1, 0.9);
}

/** 构造 colorId → '#HEX' 映射 */
export function buildColorMap(colors: ColorItem[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of colors) map.set(c.id, `#${normalizeHex(c.hex)}`);
  return map;
}

/**
 * 按 id 顺序解析出颜色条目。
 * 找不到的 id 会被跳过（色彩库版本变化时不至于整页崩掉）。
 */
export function resolveColorItems(
  colors: ColorItem[],
  ids: string[],
): ColorItem[] {
  const byId = new Map(colors.map((c) => [c.id, c]));
  const out: ColorItem[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (item) out.push(item);
  }
  return out;
}

/** 模糊搜索：名称或 HEX 片段。HEX 统一大写去#；名称做包含匹配（中文子串） */
export function filterColors(
  colors: ColorItem[],
  query: string,
  hue: HueGroup | 'all',
  lightness: LightnessGroup | 'all',
): ColorItem[] {
  const raw = query.trim();
  const q = normalizeHex(raw);
  return colors.filter((c) => {
    if (hue !== 'all' && c.hueGroup !== hue) return false;
    if (lightness !== 'all' && c.lightnessGroup !== lightness) return false;
    if (!raw) return true;
    if (q && normalizeHex(c.hex).includes(q)) return true;
    if (c.name.includes(raw)) return true;
    if (c.name.toLowerCase().includes(raw.toLowerCase())) return true;
    return false;
  });
}
