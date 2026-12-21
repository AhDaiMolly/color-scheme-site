import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import SchemePreview from './index';
import { mutedTextOn } from '../../utils/color';
import { getProportions, estimateLabelSize } from '../../utils/proportion';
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

/** 从 SVG 元素上量出真实面积（px²） */
function areaOf(el: Element): number {
  const tag = el.tagName.toLowerCase();
  if (tag === 'rect') {
    const w = Number(el.getAttribute('width'));
    const h = Number(el.getAttribute('height'));
    return w * h;
  }
  if (tag === 'circle') {
    const r = Number(el.getAttribute('r'));
    return Math.PI * r * r;
  }
  // polygon：用鞋带公式算多边形面积
  const pts = (el.getAttribute('points') ?? '')
    .trim()
    .split(/\s+/)
    .map((p) => p.split(',').map(Number));
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

function swatchEl(index: number): Element {
  return screen.getByTestId(`scheme-preview-swatch-${index}`);
}

describe('方案预览（v15：按色块数量分档的比例构图）', () => {
  it('主色全屏铺底：预览区背景色 = 第 1 个色块的 HEX', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008')} />);
    const preview = screen.getByTestId('scheme-preview');
    expect(preview.getAttribute('data-color-count')).toBe('3');
    expect(preview.getAttribute('data-primary-color')).toBe('color_002');
    expect(preview.getAttribute('data-primary-hex')).toBe('#FF69B4');
    expect(preview.style.backgroundColor).toBe('rgb(255, 105, 180)');
    expect(screen.getByTestId('scheme-preview-primary')).toBeTruthy();
  });

  it('主色标注只有「HEX + 色彩名称」两项，不出现内部编号', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003')} />);
    const label = screen.getByTestId('scheme-preview-primary-label');
    expect(screen.getByTestId('scheme-preview-primary-hex').textContent).toBe('#FF69B4');
    expect(screen.getByTestId('scheme-preview-primary-name').textContent).toBe('桃红');
    expect(screen.queryByTestId('scheme-preview-primary-number')).toBeNull();
    expect(label.textContent).not.toContain('002');
    expect(label.textContent).not.toContain('主色');
    // 低饱和文字色、无内联底衬
    expect(label.style.color).toBe(rgbOf(mutedTextOn('#FF69B4')));
    expect(label.style.color).not.toBe('rgb(255, 255, 255)');
    expect(label.style.color).not.toBe('rgb(46, 46, 46)');
    expect(label.style.backgroundColor).toBe('');
    expect(label.style.backgroundImage).toBe('');
  });

  it('2 色档：一个大形状（圆），份额 30%', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003')} />);
    const svg = screen.getByTestId('scheme-preview-composition');
    expect(svg.getAttribute('data-shape-count')).toBe('1');
    const s = swatchEl(0);
    expect(s.getAttribute('data-shape')).toBe('circle');
    expect(Number(s.getAttribute('data-share'))).toBeCloseTo(0.3, 10);
    expect(s.getAttribute('data-color-id')).toBe('color_003');
    expect(s.getAttribute('data-color-hex')).toBe('#FF0000');
    // 形状面积 = 份额 × 预览区面积
    expect(areaOf(s)).toBeCloseTo(0.3 * BOX.w * BOX.h, 2);
  });

  it('3 色档：方块 30% + 圆 10%，主色露出 60%', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008')} />);
    const svg = screen.getByTestId('scheme-preview-composition');
    expect(svg.getAttribute('data-shape-count')).toBe('2');
    expect(swatchEl(0).getAttribute('data-shape')).toBe('square');
    expect(Number(swatchEl(0).getAttribute('data-share'))).toBeCloseTo(0.3, 10);
    expect(swatchEl(1).getAttribute('data-shape')).toBe('circle');
    expect(Number(swatchEl(1).getAttribute('data-share'))).toBeCloseTo(0.1, 10);

    const covered = areaOf(swatchEl(0)) + areaOf(swatchEl(1));
    expect(1 - covered / (BOX.w * BOX.h)).toBeCloseTo(0.6, 6);
  });

  it('4 色档：方块 25% + 圆 15% + 三角 5%', () => {
    render(<SchemePreview colors={pick('color_001', 'color_002', 'color_003', 'color_008')} />);
    expect(swatchEl(0).getAttribute('data-shape')).toBe('square');
    expect(Number(swatchEl(0).getAttribute('data-share'))).toBeCloseTo(0.25, 10);
    expect(swatchEl(1).getAttribute('data-shape')).toBe('circle');
    expect(Number(swatchEl(1).getAttribute('data-share'))).toBeCloseTo(0.15, 10);
    expect(swatchEl(2).getAttribute('data-shape')).toBe('triangle');
    expect(Number(swatchEl(2).getAttribute('data-share'))).toBeCloseTo(0.05, 10);
  });

  it('5 色档：方块 25% + 圆 15% + 三角 10% + 方块 5%', () => {
    render(
      <SchemePreview
        colors={pick('color_001', 'color_002', 'color_003', 'color_008', 'color_010')}
      />,
    );
    const svg = screen.getByTestId('scheme-preview-composition');
    expect(svg.getAttribute('data-shape-count')).toBe('4');
    const kinds = [0, 1, 2, 3].map((i) => swatchEl(i).getAttribute('data-shape'));
    expect(kinds).toEqual(['square', 'circle', 'triangle', 'square']);
    const shares = [0, 1, 2, 3].map((i) =>
      Number(swatchEl(i).getAttribute('data-share')),
    );
    shares.forEach((v, i) => expect(v).toBeCloseTo(getProportions(5)[i + 1], 10));
  });

  it('形状顺序 = 色块顺序（拖拽调序后份额跟着走）', () => {
    render(
      <SchemePreview
        colors={pick('color_001', 'color_002', 'color_003', 'color_008', 'color_010')}
      />,
    );
    const ids = [0, 1, 2, 3].map((i) => swatchEl(i).getAttribute('data-color-id'));
    expect(ids).toEqual(['color_002', 'color_003', 'color_008', 'color_010']);
  });

  it('每个辅色形状的面积都等于自己的份额 × 预览区面积', () => {
    for (const n of [2, 3, 4, 5]) {
      const ids = ['color_001', 'color_002', 'color_003', 'color_008', 'color_010'].slice(0, n);
      const { unmount } = render(<SchemePreview colors={pick(...ids)} />);
      const shares = getProportions(n);
      for (let i = 0; i < n - 1; i++) {
        const el = swatchEl(i);
        const expected = shares[i + 1] * BOX.w * BOX.h;
        // 多边形顶点保留 2 位小数，用相对误差判定
        expect(Math.abs(areaOf(el) - expected) / expected).toBeLessThan(0.001);
      }
      unmount();
    }
  });

  it('辅色标注是「HEX + 名称」，无内部编号、无底衬、低饱和文字色', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008')} />);
    expect(screen.getByTestId('scheme-preview-hex-0').textContent).toBe('#FF0000');
    expect(screen.getByTestId('scheme-preview-name-0').textContent).toBe('樱桃红');
    expect(screen.getByTestId('scheme-preview-hex-1').textContent).toBe('#FF7F50');
    expect(screen.getByTestId('scheme-preview-name-1').textContent).toBe('珊瑚');
    const label0 = screen.getByTestId('scheme-preview-label-0');
    expect(label0.textContent).not.toContain('003');
    expect(label0.textContent).not.toContain('color_003');
    expect(label0.style.backgroundColor).toBe('');
    expect(label0.style.backgroundImage).toBe('');
    // 标注落在主色铺底上 → 文字色按主色亮度取低饱和档
    expect(label0.style.color).toBe(rgbOf(mutedTextOn('#FF69B4')));
  });

  it('小份额色（5%）的标注可读：文字色不是纯黑纯白，且不与主色标注重叠', () => {
    render(
      <SchemePreview
        colors={pick('color_001', 'color_002', 'color_003', 'color_008')}
      />,
    );
    const small = screen.getByTestId('scheme-preview-label-2');
    expect(Number(swatchEl(2).getAttribute('data-share'))).toBeCloseTo(0.05, 10);
    expect(small.style.color).not.toBe('rgb(255, 255, 255)');
    expect(small.style.color).not.toBe('rgb(46, 46, 46)');
    // jsdom 里布局尺寸不可靠，用绝对定位的 left/top 判断两个标注是否压在一起
    const primaryLabel = screen.getByTestId('scheme-preview-primary-label');
    const px = Number(primaryLabel.style.left);
    const py = Number(primaryLabel.style.top);
    const sx = Number(small.style.left);
    const sy = Number(small.style.top);
    const { w: lw, h: lh } = estimateLabelSize(BOX.w, BOX.h);
    const overlap =
      px < sx + lw && px + lw > sx && py < sy + lh && py + lh > sy;
    expect(overlap).toBe(false);
  });

  it('浅色主色铺底时用低饱和深调文字（不再是纯黑）', () => {
    render(<SchemePreview colors={pick('color_001', 'color_002')} />);
    const label = screen.getByTestId('scheme-preview-primary-label');
    expect(label.style.color).toBe(rgbOf(mutedTextOn('#FFB6C1')));
    expect(label.style.color).not.toBe('rgb(46, 46, 46)');
  });

  it('极深的主色铺底时自动切到低饱和浅调文字（保证可读）', () => {
    render(<SchemePreview colors={pick('color_010', 'color_002')} />);
    const label = screen.getByTestId('scheme-preview-primary-label');
    expect(label.style.color).toBe(rgbOf(mutedTextOn('#8B0000')));
  });

  it('只有一个颜色时没有辅色形状（但预览仍渲染主色）', () => {
    render(<SchemePreview colors={pick('color_001')} />);
    const svg = screen.getByTestId('scheme-preview-composition');
    expect(svg.getAttribute('data-shape-count')).toBe('0');
    expect(svg.querySelectorAll('[data-share]')).toHaveLength(0);
    expect(screen.getByTestId('scheme-preview-primary')).toBeTruthy();
  });

  it('没有颜色时展示空态', () => {
    render(<SchemePreview colors={[]} />);
    expect(screen.getByTestId('scheme-preview').getAttribute('data-color-count')).toBe('0');
    expect(screen.queryByTestId('scheme-preview-primary')).toBeNull();
  });

  it('showLabels=false 时不渲染任何标注文字（形状本身仍在）', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003')} showLabels={false} />);
    expect(screen.queryByTestId('scheme-preview-primary-label')).toBeNull();
    expect(screen.queryByTestId('scheme-preview-label-0')).toBeNull();
    expect(screen.getByTestId('scheme-preview-swatch-0')).toBeTruthy();
  });
});
