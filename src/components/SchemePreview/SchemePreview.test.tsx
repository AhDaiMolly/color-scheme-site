/**
 * v16 · 方案预览组件测试
 *
 * 校验用户 2026-12-21 定的三元素结构：
 *  - 主色铺底（容器背景 = 第 1 个色块）
 *  - 第二比例色承载英文（SVG <text>，主词 + 说明行）
 *  - 其余比例色 = 圆圈 / 圆环（SVG <circle>，直径按份额递减）
 * 以及标注（HEX + 名称）保留、无底衬、低饱和文字色。
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import SchemePreview from './index';
import { mutedTextOn } from '../../utils/color';
import { getProportions } from '../../utils/proportion';
import { POSTER_SUBTITLE, POSTER_WORD } from '../../utils/poster';
import colorsRaw from '../../data/colors.json';
import type { ColorItem } from '../../types';

const colors = colorsRaw as ColorItem[];

/** jsdom 里 getBoundingClientRect 全是 0，构图算法拿不到容器尺寸 —— 这里给出固定尺寸 */
const BOX = { w: 390, h: 844 };
const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;

beforeAll(() => {
  Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: BOX.w,
      bottom: BOX.h,
      width: BOX.w,
      height: BOX.h,
      toJSON: () => ({}),
    } as DOMRect;
  };
});

afterAll(() => {
  Element.prototype.getBoundingClientRect = originalGetBoundingClientRect;
});

/** 把 '#RRGGBB' 换成 jsdom 归一化后的 'rgb(r, g, b)'，与 mutedTextOn 同一口径 */
function rgbOf(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

function pick(...ids: string[]): ColorItem[] {
  return ids.map((id) => colors.find((c) => c.id === id)!);
}

function circles(): Element[] {
  return Array.from(
    document.querySelectorAll('[data-decor-kind]'),
  ) as Element[];
}

describe('方案预览（v16：主色铺底 + 英文主视觉 + 圆圈/圆环装饰）', () => {
  it('主色全屏铺底：预览区背景色 = 第 1 个色块的 HEX', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008')} />);
    const preview = screen.getByTestId('scheme-preview');
    expect(preview.getAttribute('data-color-count')).toBe('3');
    expect(preview.getAttribute('data-primary-color')).toBe('color_002');
    const primary = pick('color_002')[0];
    expect(preview.style.backgroundColor).toBe(rgbOf(`#${primary.hex}`));
  });

  it('第二比例色承载英文：主词 + 说明行都是 SVG <text>，取第二色', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008')} />);
    const second = pick('color_002', 'color_003')[1];
    const word = screen.getByTestId('scheme-preview-word');
    const subtitle = screen.getByTestId('scheme-preview-subtitle');
    expect(word.tagName.toLowerCase()).toBe('text');
    expect(subtitle.tagName.toLowerCase()).toBe('text');
    expect(word.textContent).toBe(POSTER_WORD);
    expect(subtitle.textContent).toBe(POSTER_SUBTITLE);
    expect(word.getAttribute('fill')).toBe(`#${second.hex}`);
    expect(subtitle.getAttribute('fill')).toBe(`#${second.hex}`);
    expect(word.getAttribute('data-share')).toBe(String(getProportions(3)[1]));
  });

  it('英文用系统字体栈（不引外部字体文件）', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003')} />);
    const svg = screen.getByTestId('scheme-preview-composition');
    const font = svg.getAttribute('font-family') ?? '';
    expect(font).toContain('-apple-system');
    expect(font).toContain('Arial');
    expect(font).not.toContain('http');
    expect(font).not.toContain('.woff');
  });

  it('3 色：第三色拆成「描边圆环 + 实心圆」两件装饰（v16.1）', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008')} />);
    const cs = circles();
    expect(cs).toHaveLength(2);
    expect(cs.map((c) => c.getAttribute('data-decor-kind'))).toEqual(['ring', 'disc']);
    // 两件都是第三色，份额相加 = 10%
    expect(cs.every((c) => c.getAttribute('data-color-hex') === '#FF7F50')).toBe(true);
    const shares = cs.map((c) => Number(c.getAttribute('data-share')));
    expect(shares[0] + shares[1]).toBeCloseTo(0.1, 10);
  });

  it('4/5 色：每个剩余比例色拆两件（环 + 点），件数 = (色块数 - 2) × 2', () => {
    const { unmount } = render(
      <SchemePreview colors={pick('color_002', 'color_003', 'color_008', 'color_011')} />,
    );
    expect(circles()).toHaveLength(4);
    unmount();

    render(
      <SchemePreview
        colors={pick('color_002', 'color_003', 'color_008', 'color_011', 'color_014')}
      />,
    );
    expect(circles()).toHaveLength(6);
  });

  it('画面元素数 = 铺底 + 英文 + 装饰件数（每个剩余色占两件）', () => {
    const four = render(
      <SchemePreview colors={pick('color_002', 'color_003', 'color_008', 'color_011')} />,
    );
    expect(screen.getByTestId('scheme-preview-composition').getAttribute('data-element-count')).toBe('6');
    four.unmount();

    const three = render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008')} />);
    expect(screen.getByTestId('scheme-preview-composition').getAttribute('data-element-count')).toBe('4');
    three.unmount();

    const five = render(
      <SchemePreview
        colors={pick('color_002', 'color_003', 'color_008', 'color_011', 'color_014')}
      />,
    );
    expect(screen.getByTestId('scheme-preview-composition').getAttribute('data-element-count')).toBe('8');
    five.unmount();

    render(<SchemePreview colors={pick('color_002', 'color_003')} />);
    expect(screen.getByTestId('scheme-preview-composition').getAttribute('data-element-count')).toBe('2');
  });

  it('2 色方案没有装饰圆，只有主色 + 英文', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003')} />);
    expect(circles()).toHaveLength(0);
    expect(screen.getByTestId('scheme-preview-word')).toBeTruthy();
  });

  it('4/5 色：环与点成对出现（v18：每个剩余色 = 1 环 + 1 点）', () => {
    const { unmount } = render(
      <SchemePreview colors={pick('color_002', 'color_003', 'color_008', 'color_011')} />,
    );
    expect(circles().map((c) => c.getAttribute('data-decor-kind'))).toEqual([
      'ring',
      'disc',
      'ring',
      'disc',
    ]);
    unmount();

    render(
      <SchemePreview
        colors={pick('color_002', 'color_003', 'color_008', 'color_011', 'color_014')}
      />,
    );
    expect(circles().map((c) => c.getAttribute('data-decor-kind'))).toEqual([
      'ring',
      'disc',
      'ring',
      'disc',
      'ring',
      'disc',
    ]);
  });

  it('环归「右上」族、点归「左下」族（v18 锚点族）', () => {
    render(
      <SchemePreview
        colors={pick('color_002', 'color_003', 'color_008', 'color_011', 'color_014')}
      />,
    );
    const cs = circles();
    expect(cs.map((c) => c.getAttribute('data-decor-family'))).toEqual([
      'upper-right',
      'lower-left',
      'upper-right',
      'lower-left',
      'upper-right',
      'lower-left',
    ]);
  });

  it('同色两件的份额相加 = 该色总份额（环 87% + 点 13%）', () => {
    const shares = getProportions(5);
    render(
      <SchemePreview
        colors={pick('color_002', 'color_003', 'color_008', 'color_011', 'color_014')}
      />,
    );
    const cs = circles();
    for (let i = 0; i < 3; i++) {
      const ring = Number(cs[i * 2].getAttribute('data-share'));
      const disc = Number(cs[i * 2 + 1].getAttribute('data-share'));
      expect(ring + disc).toBeCloseTo(shares[2 + i], 10);
      expect(ring).toBeCloseTo(shares[2 + i] * 0.87, 10);
      expect(disc).toBeCloseTo(shares[2 + i] * 0.13, 10);
    }
  });

  it('装饰直径随份额递减（同色环 > 同色点），圆环有描边、实心圆没有', () => {
    render(
      <SchemePreview
        colors={pick('color_002', 'color_003', 'color_008', 'color_011', 'color_014')}
      />,
    );
    const cs = circles();
    const diameters = cs.map((c) => Number(c.getAttribute('data-diameter')));
    expect(diameters[0]).toBeGreaterThan(diameters[1]);
    expect(diameters[2]).toBeGreaterThan(diameters[3]);
    expect(diameters[4]).toBeGreaterThan(diameters[5]);
    // 跨色：份额大的装饰件更大
    expect(diameters[0]).toBeGreaterThan(diameters[2]);
    expect(diameters[2]).toBeGreaterThan(diameters[4]);
    expect(Number(cs[0].getAttribute('data-stroke-width'))).toBeGreaterThan(0);
    expect(Number(cs[1].getAttribute('data-stroke-width'))).toBe(0);
  });

  it('装饰元素用色 = 对应色块的 HEX，落在第 3 个及以后的色块上', () => {
    const picked = pick('color_002', 'color_003', 'color_008', 'color_011');
    render(<SchemePreview colors={picked} />);
    const cs = circles();
    // v18：每个剩余色两件（环 + 点），颜色索引按 2、3 顺序
    expect(cs[0].getAttribute('data-color-hex')).toBe(`#${picked[2].hex}`);
    expect(cs[1].getAttribute('data-color-hex')).toBe(`#${picked[2].hex}`);
    expect(cs[2].getAttribute('data-color-hex')).toBe(`#${picked[3].hex}`);
    expect(cs[3].getAttribute('data-color-hex')).toBe(`#${picked[3].hex}`);
    expect(cs[0].getAttribute('data-share')).toBe(String(getProportions(4)[2] * 0.87));
  });

  it('装饰元素全部落在预览区内、离边 ≥ 12px', () => {
    render(
      <SchemePreview
        colors={pick('color_002', 'color_003', 'color_008', 'color_011', 'color_014')}
      />,
    );
    for (const c of circles()) {
      const r = Number(c.getAttribute('r'));
      const cx = Number(c.getAttribute('cx'));
      const cy = Number(c.getAttribute('cy'));
      const stroke = Number(c.getAttribute('stroke-width') ?? '0');
      const outer = r + stroke / 2;
      expect(cx - outer).toBeGreaterThanOrEqual(11.5);
      expect(BOX.w - (cx + outer)).toBeGreaterThanOrEqual(11.5);
      expect(cy - outer).toBeGreaterThanOrEqual(11.5);
      expect(BOX.h - (cy + outer)).toBeGreaterThanOrEqual(11.5);
    }
  });

  it('标注（HEX + 名称）保留：每个色块一行，行序 = 色块顺序', () => {
    const picked = pick('color_002', 'color_003', 'color_008');
    render(<SchemePreview colors={picked} />);
    const legend = screen.getByTestId('scheme-preview-legend');
    expect(legend.getAttribute('data-row-count')).toBe('3');
    for (let i = 0; i < picked.length; i++) {
      const row = screen.getByTestId(`scheme-preview-legend-row-${i}`);
      expect(row.getAttribute('data-color-hex')).toBe(`#${picked[i].hex}`);
      const hex = screen.getByTestId(`scheme-preview-legend-hex-${i}`);
      expect(hex.textContent).toBe(`#${picked[i].hex}`);
      const name = screen.getByTestId(`scheme-preview-legend-name-${i}`);
      expect(name.textContent).toBe(picked[i].name);
    }
  });

  it('标注文字低饱和、无底衬（沿用 mutedTextOn 主色）', () => {
    const picked = pick('color_002', 'color_003');
    render(<SchemePreview colors={picked} />);
    const legend = screen.getByTestId('scheme-preview-legend');
    expect(legend.style.color).toBe(rgbOf(mutedTextOn(`#${picked[0].hex}`)));
    expect(legend.style.backgroundColor).toBe('');
    expect(legend.style.backdropFilter).toBe('');
  });

  it('showLabels=false 时不渲染标注', () => {
    render(
      <SchemePreview colors={pick('color_002', 'color_003')} showLabels={false} />,
    );
    expect(screen.queryByTestId('scheme-preview-legend')).toBeNull();
  });

  it('空态：一个颜色都没有时给出提示', () => {
    render(<SchemePreview colors={[]} />);
    expect(screen.getByTestId('scheme-preview').getAttribute('data-color-count')).toBe('0');
    expect(screen.getByText('还没有选择颜色')).toBeTruthy();
  });
});
