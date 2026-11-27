import { describe, it, expect } from 'vitest';
import {
  normalizeHex,
  expandHex,
  hexToHsl,
  deriveHueGroup,
  deriveLightnessGroup,
  filterColors,
  resolveBlockColorId,
  buildColorMap,
} from '../utils/color';
import colorsRaw from '../data/colors.json';
import type { ColorItem, StyleBlock } from '../types';

const colors = colorsRaw as ColorItem[];

describe('色彩库数据完整性（AC-C1）', () => {
  it('预置色卡数量 ≥ 100', () => {
    expect(colors.length).toBeGreaterThanOrEqual(100);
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

describe('色块颜色解析（架构方案 §5.2）', () => {
  const blocks: StyleBlock[] = [
    { blockId: 'collar', blockName: 'polo领子', required: true, svgPathId: 'polo-collar' },
    { blockId: 'body', blockName: '衣身', required: true, svgPathId: 'polo-body' },
    { blockId: 'sleeve', blockName: '袖子', required: true, svgPathId: 'polo-sleeve-left' },
    { blockId: 'hem_rib', blockName: '下摆罗纹', required: false, svgPathId: 'polo-hem-rib' },
    { blockId: 'cuff_rib', blockName: '袖口罗纹', required: false, svgPathId: 'polo-cuff-rib-left' },
  ];

  it('必填色块未指派时返回 null（触发「必选」占位）', () => {
    expect(resolveBlockColorId(blocks[0], {})).toBeNull();
    expect(resolveBlockColorId(blocks[1], {})).toBeNull();
  });

  it('已指派时返回对应 colorId', () => {
    const assignments = { collar: 'color_001', body: 'color_002', sleeve: 'color_002' };
    expect(resolveBlockColorId(blocks[0], assignments)).toBe('color_001');
    expect(resolveBlockColorId(blocks[2], assignments)).toBe('color_002');
  });

  it('可选色块未指派时跟随衣身（hem_rib←body）', () => {
    const assignments = { collar: 'color_001', body: 'color_015', sleeve: 'color_002' };
    expect(resolveBlockColorId(blocks[3], assignments)).toBe('color_015');
  });

  it('可选色块未指派时跟随袖子（cuff_rib←sleeve）', () => {
    const assignments = { collar: 'color_001', body: 'color_015', sleeve: 'color_002' };
    expect(resolveBlockColorId(blocks[4], assignments)).toBe('color_002');
  });

  it('可选色块显式指派时用显式值', () => {
    const assignments = { collar: 'color_001', body: 'color_015', sleeve: 'color_002', hem_rib: 'color_008' };
    expect(resolveBlockColorId(blocks[3], assignments)).toBe('color_008');
  });

  it('colorMap 输出 # 前缀 hex', () => {
    const map = buildColorMap(colors);
    expect(map.get('color_001')).toBe('#FFB6C1');
  });
});
