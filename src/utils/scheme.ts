import type { ColorItem, ColorScheme, SchemeInstance } from '../types';
import {
  MAX_SCHEME_COLORS,
  MIN_SCHEME_COLORS,
  SCHEMA_VERSION,
} from '../types';
import { normalizeHex } from './color';

/**
 * 未命名方案的兜底显示文案。
 *
 * v11 起：新增方案时名称默认留空，**存储也存空字符串**，
 * 界面上统一用这个常量兜底显示（不写回数据仓）。
 */
export const UNNAMED_SCHEME_NAME = '未命名方案';

/**
 * 色彩条目 id（color_002）转成「编号」（002）
 *
 * 注意：这是色彩库内部的序号，**不用于方案预览标注**（预览只显示 HEX + 名称），
 * 也不用于方案搜索的「色彩编号」口径（那里指的是 HEX）。
 */
export function colorNumber(colorId: string): string {
  const m = /^color_(\d+)$/.exec(colorId);
  return m ? m[1] : colorId;
}

/** 方案名的兜底显示：空名 → 「未命名方案」 */
export function displaySchemeName(name: string | undefined | null): string {
  const trimmed = (name ?? '').trim();
  return trimmed ? trimmed : UNNAMED_SCHEME_NAME;
}

/** 色块数量是否合法（2~5 个） */
export function isValidColorCount(colors: unknown): colors is string[] {
  return (
    Array.isArray(colors) &&
    colors.length >= MIN_SCHEME_COLORS &&
    colors.length <= MAX_SCHEME_COLORS &&
    colors.every((c) => typeof c === 'string' && c.length > 0)
  );
}

function normalizeInstances(raw: unknown): SchemeInstance[] {
  if (!Array.isArray(raw)) return [];
  const out: SchemeInstance[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.path !== 'string' || !r.path) continue;
    out.push({
      path: r.path,
      uploadedAt: typeof r.uploadedAt === 'string' ? r.uploadedAt : '',
      ...(typeof r.name === 'string' && r.name ? { name: r.name } : {}),
    });
  }
  return out;
}

/**
 * 把远端 / 本地缓存里的原始条目规整成当前模型（v2）。
 *
 * 数据仓里的旧 polo 方案已按需求直接删除（schemes.json 现为空数组），
 * 因此不再保留 v1 assignments 的迁移分支：只有一种结构需要支持。
 *
 * 返回 null 表示该条目根本不是一个方案。
 */
export function normalizeScheme(raw: unknown): ColorScheme | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const schemeId = typeof r.schemeId === 'string' ? r.schemeId : '';
  if (!schemeId) return null;

  const colors = Array.isArray(r.colors)
    ? r.colors.filter((c): c is string => typeof c === 'string' && c.length > 0)
    : [];

  const now = new Date().toISOString();
  return {
    schemeId,
    // v11：空名保持为空（不塞占位名进数据），界面用 displaySchemeName 兜底
    name: typeof r.name === 'string' ? r.name : '',
    colors,
    instances: normalizeInstances(r.instances),
    notes: typeof r.notes === 'string' ? r.notes : '',
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : now,
    schemaVersion: SCHEMA_VERSION,
  };
}

/** 规整整个方案数组（丢弃无法识别的条目） */
export function normalizeSchemes(raw: unknown): ColorScheme[] {
  if (!Array.isArray(raw)) return [];
  const out: ColorScheme[] = [];
  for (const item of raw) {
    const s = normalizeScheme(item);
    if (s) out.push(s);
  }
  return out;
}

/**
 * 方案是否可保存：
 * - 颜色数量 2~5；
 * - 主色固定为 colors[0]（模型本身即保证，此处只做防御性校验）。
 */
export function isSchemeSaveable(scheme: Pick<ColorScheme, 'colors'>): boolean {
  return isValidColorCount(scheme.colors);
}

/**
 * 我的方案页的搜索过滤（v11）。
 *
 * 三个口径：
 *  1. **方案名** → 模糊（子串包含，大小写不敏感）；
 *  2. **方案内的色彩名称** → 模糊（子串包含，大小写不敏感）；
 *  3. **色彩编号 = HEX** → **精准**（完全相等，大小写不敏感）：
 *     `#FF69B4` 命中，`#FF69` / `FF69B` 不命中。
 *
 * 说明：HEX 精准匹配只在查询串是合法 6 位十六进制时才启用，
 * 否则（例如查「樱」）不会误把「樱」当 HEX 去比。
 */
export function filterSchemesByQuery(
  schemes: ColorScheme[],
  colors: ColorItem[],
  query: string,
): ColorScheme[] {
  const raw = query.trim();
  if (!raw) return schemes;

  const lower = raw.toLowerCase();
  const isHexQuery = /^[0-9a-f]{6}$/i.test(raw.replace(/^#/, ''));
  const hex = normalizeHex(raw);

  const byId = new Map(colors.map((c) => [c.id, c]));

  return schemes.filter((scheme) => {
    // 1. 方案名模糊
    if (displaySchemeName(scheme.name).toLowerCase().includes(lower)) return true;
    if ((scheme.name ?? '').toLowerCase().includes(lower)) return true;

    const items = scheme.colors
      .map((id) => byId.get(id))
      .filter((c): c is ColorItem => Boolean(c));

    // 2. 方案内色彩名称模糊
    if (items.some((c) => c.name.toLowerCase().includes(lower))) return true;

    // 3. 色彩编号（HEX）精准
    if (isHexQuery && items.some((c) => normalizeHex(c.hex) === hex)) return true;

    return false;
  });
}
