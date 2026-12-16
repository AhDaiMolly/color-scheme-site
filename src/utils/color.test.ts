import { describe, it, expect } from 'vitest';
import {
  normalizeHex,
  expandHex,
  hexToHsl,
  deriveHueGroup,
  deriveLightnessGroup,
  filterColors,
  resolveColorItems,
  readableTextOn,
  buildColorMap,
} from '../utils/color';
import colorsRaw from '../data/colors.json';
import type { ColorItem } from '../types';

const colors = colorsRaw as ColorItem[];

describe('色彩库数据完整性（AC-C1）', () => {
  it('预置色卡数量 = 200（v13 扩充后锁定，防增减未同步）', () => {
    expect(colors.length).toBe(200);
  });

  it('所有色卡字段完整、HEX 为 6 位大写且不含 #', () => {
    for (const c of colors) {
      expect(c.id).toMatch(/^color_\d{3}$/);
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.hex).toMatch(/^[0-9A-F]{6}$/);
      expect(c.isCustom).toBe(false);
      expect(['light', 'medium', 'dark']).toContain(c.lightnessGroup);
      expect(
        [
          'red', 'orange', 'yellow', 'green', 'cyan',
          'blue', 'purple', 'pink', 'brown', 'gray', 'neutral',
        ],
      ).toContain(c.hueGroup);
    }
  });

  it('colorId 唯一', () => {
    const ids = new Set(colors.map((c) => c.id));
    expect(ids.size).toBe(colors.length);
  });

  it('HEX 不重复（同一 HEX 不出现在两张色卡上）', () => {
    const hexes = colors.map((c) => c.hex);
    expect(new Set(hexes).size).toBe(hexes.length);
  });

  it('HEX 唯一（防重复事故：新增色必须全库唯一）', () => {
    const seen = new Map<string, string[]>();
    for (const c of colors) {
      const list = seen.get(c.hex) ?? [];
      list.push(`${c.id}/${c.name}`);
      seen.set(c.hex, list);
    }
    const duplicated = [...seen.entries()].filter(([, list]) => list.length > 1);
    expect(duplicated).toEqual([]);
  });

  it('名称不重复（重名会让搜索结果无法区分命中了哪一色）', () => {
    const names = colors.map((c) => c.name);
    const dupes = names.filter((n, i) => names.indexOf(n) !== i);
    expect([...new Set(dupes)]).toEqual([]);
  });

  it('colorId 连续且顺延（color_001 ~ color_200，无跳号无冲突）', () => {
    const expected = Array.from({ length: colors.length }, (_, i) => `color_${String(i + 1).padStart(3, '0')}`);
    expect(colors.map((c) => c.id)).toEqual(expected);
  });

  it('编号与架构方案 §3.2 数据契约一致（color_001=樱花粉、color_002=桃红）', () => {
    const c1 = colors.find((c) => c.id === 'color_001')!;
    const c2 = colors.find((c) => c.id === 'color_002')!;
    expect({ name: c1.name, hex: c1.hex }).toEqual({ name: '樱花粉', hex: 'FFB6C1' });
    expect({ name: c2.name, hex: c2.hex }).toEqual({ name: '桃红', hex: 'FF69B4' });
    // 分组由 color.ts 的算法算出（樱花粉 FFB6C1 的 HSL 色相 ≈ 351° → red）
    expect(c1.hueGroup).toBe(deriveHueGroup(c1.hex));
    expect(c1.lightnessGroup).toBe(deriveLightnessGroup(c1.hex));
    expect(c2.hueGroup).toBe(deriveHueGroup(c2.hex));
    expect(c2.lightnessGroup).toBe(deriveLightnessGroup(c2.hex));
  });

  it('算法可产出的色相分组都有色卡（10 组全覆盖）', () => {
    // deriveHueGroup 不产出 brown（类型里保留 brown 以兼容数据契约，但按算法分组时无棕色卡）
    const groups = new Set(colors.map((c) => c.hueGroup));
    expect(groups.size).toBe(10);
    for (const g of [
      'red', 'orange', 'yellow', 'green', 'cyan',
      'blue', 'purple', 'pink', 'gray', 'neutral',
    ]) {
      expect(colors.filter((c) => c.hueGroup === g).length).toBeGreaterThan(0);
    }
    expect(colors.filter((c) => c.hueGroup === 'brown').length).toBe(0);
  });

  it('#FC3B7F 已收录，分组由算法得出（pink / medium）', () => {
    const target = colors.filter((c) => c.hex === 'FC3B7F');
    expect(target).toHaveLength(1);
    const c = target[0];
    expect(c.id).toBe('color_111');
    expect(c.name).toBe('玫粉');
    expect(c.isCustom).toBe(false);
    expect(c.hueGroup).toBe(deriveHueGroup('FC3B7F'));
    expect(c.lightnessGroup).toBe(deriveLightnessGroup('FC3B7F'));
    expect(c.hueGroup).toBe('pink');
    expect(c.lightnessGroup).toBe('medium');
  });

  it('色相×明度 每个算法可达格子都 ≥ 3 色（v13 补洞验收）', () => {
    // neutral/medium 属算法不可达组合（neutral 只由 l<0.2 或 l>0.93 或 l<0.18 的彩色产生），
    // 因此它不是数据空洞，而是结构上不存在，单独排除。
    const HUES = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink', 'gray', 'neutral'];
    const LIGHTS = ['light', 'medium', 'dark'];
    const sparse: string[] = [];
    for (const h of HUES) {
      for (const l of LIGHTS) {
        if (h === 'neutral' && l === 'medium') continue;
        const n = colors.filter((c) => c.hueGroup === h && c.lightnessGroup === l).length;
        if (n < 3) sparse.push(`${h}/${l}=${n}`);
      }
    }
    expect(sparse).toEqual([]);
  });
});

describe('分组口径与算法一致（P1-1 防回归）', () => {
  it('全部色卡的 hueGroup / lightnessGroup 与 derive* 算法逐条一致', () => {
    const mismatches = colors
      .filter(
        (c) =>
          c.hueGroup !== deriveHueGroup(c.hex) ||
          c.lightnessGroup !== deriveLightnessGroup(c.hex),
      )
      .map((c) => `${c.id}/${c.name}/${c.hex}`);
    expect(mismatches).toEqual([]);
  });
});

describe('HEX 工具', () => {
  it('normalizeHex 去掉 # 并转大写', () => {
    expect(normalizeHex('#ffb6c1')).toBe('FFB6C1');
    expect(normalizeHex(' ffb ')).toBe('FFB');
  });

  it('expandHex 补全 3 位短 HEX', () => {
    expect(expandHex('#fff')).toBe('FFFFFF');
    expect(expandHex('FFB6C1')).toBe('FFB6C1');
  });

  it('hexToHsl 解析基本色', () => {
    const hsl = hexToHsl('FF0000');
    expect(hsl).not.toBeNull();
    expect(Math.round(hsl!.h)).toBe(0);
    expect(Math.round(hsl!.l * 100)).toBe(50);
  });

  it('自动色相/明度分组与手算一致', () => {
    expect(deriveHueGroup('FF0000')).toBe('red');
    expect(deriveHueGroup('0000FF')).toBe('blue');
    expect(deriveHueGroup('00FF00')).toBe('green');
    expect(deriveHueGroup('FFFFFF')).toBe('neutral');
    expect(deriveHueGroup('808080')).toBe('gray');
    expect(deriveLightnessGroup('FFFFFF')).toBe('light');
    expect(deriveLightnessGroup('000000')).toBe('dark');
  });
});

describe('筛选与搜索（AC-C4 / AC-C5 / AC-C6 / AC-C7）', () => {
  it('按色相筛选只返回该分组的色卡', () => {
    const result = filterColors(colors, '', 'pink', 'all');
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((c) => c.hueGroup === 'pink')).toBe(true);
  });

  it('按明度筛选只返回该分组的色卡', () => {
    const result = filterColors(colors, '', 'all', 'light');
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((c) => c.lightnessGroup === 'light')).toBe(true);
  });

  it('HEX 片段搜索命中（输入 FFB）', () => {
    const result = filterColors(colors, 'FFB', 'all', 'all');
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((c) => c.hex.includes('FFB'))).toBe(true);
  });

  it('带 # 前缀的 HEX 搜索同样命中', () => {
    const withHash = filterColors(colors, '#FFB', 'all', 'all');
    const without = filterColors(colors, 'FFB', 'all', 'all');
    expect(withHash.map((c) => c.id)).toEqual(without.map((c) => c.id));
  });

  it('名称片段搜索命中（输入 樱）', () => {
    const result = filterColors(colors, '樱', 'all', 'all');
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((c) => c.name.includes('樱'))).toBe(true);
  });

  it('筛选与搜索可叠加（雾粉 = pink + light）', () => {
    const result = filterColors(colors, '雾粉', 'pink', 'light');
    expect(result.map((c) => c.id)).toEqual(['color_078']);
  });
});

describe('色块解析与新式预览取文（v2 模型）', () => {
  it('resolveColorItems 按 id 顺序解析，找不到的 id 跳过', () => {
    const items = resolveColorItems(colors, ['color_003', 'color_999', 'color_001']);
    expect(items.map((c) => c.id)).toEqual(['color_003', 'color_001']);
  });

  it('resolveColorItems 保持传入顺序（顺序即色块顺序）', () => {
    const ids = ['color_010', 'color_002', 'color_008'];
    expect(resolveColorItems(colors, ids).map((c) => c.id)).toEqual(ids);
  });

  it('深色底用浅色字、浅色底用深色字（主色标注可读性）', () => {
    expect(readableTextOn('000000')).toBe('#FFFFFF');
    expect(readableTextOn('FFFFFF')).toBe('#2E2E2E');
  });

  it('colorMap 输出 # 前缀 hex', () => {
    const map = buildColorMap(colors);
    expect(map.get('color_001')).toBe('#FFB6C1');
  });
});
