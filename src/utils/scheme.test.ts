import { describe, it, expect } from 'vitest';
import {
  colorNumber,
  displaySchemeName,
  filterSchemesByQuery,
  isSchemeSaveable,
  isValidColorCount,
  normalizeScheme,
  normalizeSchemes,
} from './scheme';
import { MAX_SCHEME_COLORS, MIN_SCHEME_COLORS, SCHEMA_VERSION } from '../types';
import type { ColorItem, ColorScheme } from '../types';
import colorsRaw from '../data/colors.json';

const colors = colorsRaw as ColorItem[];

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
    // v11：空名保持为空串（不塞占位名进数据），界面用 displaySchemeName 兜底
    expect(s.name).toBe('');
    expect(displaySchemeName(s.name)).toBe('未命名方案');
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

describe('v11 方案名兜底显示', () => {
  it('空串 / 纯空格 / undefined → 「未命名方案」', () => {
    expect(displaySchemeName('')).toBe('未命名方案');
    expect(displaySchemeName('   ')).toBe('未命名方案');
    expect(displaySchemeName(undefined)).toBe('未命名方案');
    expect(displaySchemeName(null)).toBe('未命名方案');
  });

  it('有名字就原样（去首尾空格）', () => {
    expect(displaySchemeName('夏日海边')).toBe('夏日海边');
    expect(displaySchemeName('  夏日海边  ')).toBe('夏日海边');
  });
});

describe('v11 搜索过滤（方案名模糊 / 色彩名称模糊 / HEX 精准）', () => {
  const schemes: ColorScheme[] = [
    {
      schemeId: 'a',
      name: '夏日海边',
      colors: ['color_002', 'color_003', 'color_008'],
      instances: [],
      notes: '',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      schemaVersion: 2,
    },
    {
      schemeId: 'b',
      name: '双色方案',
      colors: ['color_085', 'color_109'],
      instances: [],
      notes: '',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      schemaVersion: 2,
    },
    {
      schemeId: 'c',
      name: '',
      colors: ['color_001', 'color_002'],
      instances: [],
      notes: '',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      schemaVersion: 2,
    },
  ];

  const ids = (q: string) => filterSchemesByQuery(schemes, colors, q).map((s) => s.schemeId);

  it('空查询返回全部', () => {
    expect(ids('')).toEqual(['a', 'b', 'c']);
    expect(ids('   ')).toEqual(['a', 'b', 'c']);
  });

  it('方案名模糊（子串）', () => {
    expect(ids('夏日')).toEqual(['a']);
    expect(ids('海边')).toEqual(['a']);
    expect(ids('夏日海边')).toEqual(['a']);
    // 「双色方案」与兜底文案「未命名方案」都含「方案」
    expect(ids('方案')).toEqual(['b', 'c']);
    // 非子串
    expect(ids('边海日')).toEqual([]);
  });

  it('方案名模糊也匹配空名方案的兜底文案「未命名方案」', () => {
    expect(ids('未命名')).toEqual(['c']);
    expect(ids('命名')).toEqual(['c']);
  });

  it('色彩名称模糊（子串）', () => {
    // color_003 = 樱桃红
    expect(ids('樱桃')).toEqual(['a']);
    // color_109 = 奶白
    expect(ids('奶白')).toEqual(['b']);
    // color_001 = 樱花粉
    expect(ids('樱花粉')).toEqual(['c']);
  });

  it('色彩编号 HEX 精准：完全相等才命中', () => {
    expect(ids('#FF69B4').sort()).toEqual(['a', 'c']);
    expect(ids('ff69b4').sort()).toEqual(['a', 'c']);
    expect(ids('FF69B4').sort()).toEqual(['a', 'c']);
    // 部分 HEX 不命中
    expect(ids('#FF69')).toEqual([]);
    expect(ids('FF69B')).toEqual([]);
    expect(ids('#FF69B4B')).toEqual([]);
    expect(ids('FF69B4 ')).toEqual(['a', 'c']); // 首尾空格会 trim
  });

  it('非 HEX 查询不会误触发精准匹配（查「樱」不等于查 HEX）', () => {
    expect(ids('樱').sort()).toEqual(['a', 'c']);
  });

  it('HEX 精准命中时，其它方案不受影响', () => {
    // color_085 = 栗色 #800000
    expect(ids('#800000')).toEqual(['b']);
    // color_008 = 珊瑚 #FF7F50
    expect(ids('#FF7F50')).toEqual(['a']);
  });
});
