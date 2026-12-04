import type { ColorScheme, SchemeInstance } from '../types';
import {
  MAX_SCHEME_COLORS,
  MIN_SCHEME_COLORS,
  SCHEMA_VERSION,
} from '../types';

/**
 * 色彩条目 id（color_002）转成「编号」（002）
 */
export function colorNumber(colorId: string): string {
  const m = /^color_(\d+)$/.exec(colorId);
  return m ? m[1] : colorId;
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
    name: typeof r.name === 'string' && r.name ? r.name : '未命名方案',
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
