import { describe, it, expect } from 'vitest';
import {
  colorNumber,
  isSchemeSaveable,
  isValidColorCount,
  normalizeScheme,
  normalizeSchemes,
} from './scheme';
import { MAX_SCHEME_COLORS, MIN_SCHEME_COLORS, SCHEMA_VERSION } from '../types';
import type { ColorScheme } from '../types';

const V2_SCHEME: ColorScheme = {
  schemeId: 'scheme_v2',
  name: '新方案',
  colors: ['color_002', 'color_003', 'color_008'],
  instances: [{ path: 'data/instances/scheme_v2/1.jpg', uploadedAt: '2026-12-04T00:00:00.000Z' }],
  notes: '备注',
  createdAt: '2026-12-04T00:00:00.000Z',
  updatedAt: '2026-12-04T00:00:00.000Z',
  schemaVersion: 2,
};

describe('方案模型规整（v2 唯一结构）', () => {
  it('v2 数据原样采用 colors / instances / notes', () => {
    const normalized = normalizeScheme(V2_SCHEME)!;
    expect(normalized.colors).toEqual(['color_002', 'color_003', 'color_008']);
    expect(normalized.instances).toHaveLength(1);
    expect(normalized.notes).toBe('备注');
    expect(normalized.name).toBe('新方案');
    expect(normalized.createdAt).toBe('2026-12-04T00:00:00.000Z');
    expect(normalized.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('数据仓清空后，客户端能正确处理空数组（无方案）', () => {
    expect(normalizeSchemes([])).toEqual([]);
  });

  it('缺 colors 时归一为空数组，不崩', () => {
    const s = normalizeScheme({ schemeId: 's' })!;
    expect(s.colors).toEqual([]);
    expect(s.name).toBe('未命名方案');
    expect(s.instances).toEqual([]);
  });

  it('过滤掉非法 colors 元素（空串 / 非字符串）', () => {
    const s = normalizeScheme({ schemeId: 's', colors: ['color_001', '', 3, 'color_002'] })!;
    expect(s.colors).toEqual(['color_001', 'color_002']);
  });

  it('过滤掉缺 path 的实例图条目', () => {
    const s = normalizeScheme({
      schemeId: 's',
      instances: [{ path: 'data/instances/s/1.jpg' }, { uploadedAt: 'x' }, null],
    })!;
    expect(s.instances).toHaveLength(1);
    expect(s.instances[0].path).toBe('data/instances/s/1.jpg');
  });

  it('非对象 / 无 schemeId 的条目被丢弃', () => {
    expect(normalizeScheme(null)).toBeNull();
    expect(normalizeScheme('x')).toBeNull();
    expect(normalizeScheme({ name: '没有 id' })).toBeNull();
    expect(normalizeSchemes('not-an-array')).toEqual([]);
  });

  it('旧的 v1 assignments 结构不再被支持（已被需求删除，不做迁移）', () => {
    const s = normalizeScheme({
      schemeId: 'old',
      styleId: 'polo_sweater',
      assignments: { collar: 'color_085', body: 'color_109' },
    })!;
    // 不迁移出颜色：数据仓里已无旧格式数据，客户端只认 v2
    expect(s.colors).toEqual([]);
    expect(isSchemeSaveable(s)).toBe(false);
  });
});

describe('方案模型校验（2~5 个色块，主色=第一个）', () => {
  it('2 与 5 个是合法边界，1 与 6 个不合法', () => {
    expect(MIN_SCHEME_COLORS).toBe(2);
    expect(MAX_SCHEME_COLORS).toBe(5);
    expect(isValidColorCount(['a', 'b'])).toBe(true);
    expect(isValidColorCount(['a', 'b', 'c', 'd', 'e'])).toBe(true);
    expect(isValidColorCount(['a'])).toBe(false);
    expect(isValidColorCount(['a', 'b', 'c', 'd', 'e', 'f'])).toBe(false);
  });

  it('非数组 / 含空元素 / 含非字符串一律不合法', () => {
    expect(isValidColorCount(undefined)).toBe(false);
    expect(isValidColorCount([])).toBe(false);
    expect(isValidColorCount(['a', ''])).toBe(false);
    expect(isValidColorCount(['a', 1])).toBe(false);
  });

  it('主色永远是 colors[0]（模型层不做任何重排）', () => {
    const colors = ['color_009', 'color_002', 'color_003'];
    expect(isValidColorCount(colors)).toBe(true);
    expect(colorNumber(colors[0])).toBe('009');
  });

  it('colorNumber 把 color_002 转成 002，未知格式原样返回', () => {
    expect(colorNumber('color_002')).toBe('002');
    expect(colorNumber('color_110')).toBe('110');
    expect(colorNumber('whatever')).toBe('whatever');
  });
});
