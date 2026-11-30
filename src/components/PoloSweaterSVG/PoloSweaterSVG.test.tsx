import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PoloSweaterSVG, SVG_PATH_MAP, BASE_FILL, SEAM_STROKE } from './index';
import stylesRaw from '../../data/styles.json';
import colorsRaw from '../../data/colors.json';
import { buildColorMap } from '../../utils/color';
import { fillOf, strokeOf, strokeWidthOf } from '../../test-support/styleProbe';
import type { ColorItem, StyleDefinition } from '../../types';

const styleDef = (stylesRaw as StyleDefinition[])[0];
const colors = colorsRaw as ColorItem[];
const colorMap = buildColorMap(colors);

function pieceFor(svg: Element, svgPathId: string): SVGPathElement {
  const el = svg.querySelector(`[data-testid="block-${svgPathId}"]`);
  expect(el).not.toBeNull();
  return el as SVGPathElement;
}

describe('PoloSweaterSVG（纯白底版 + 裁片接缝线）', () => {
  it('渲染全部 8 个物理区域（5 个逻辑色块 + 门襟）', () => {
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        showBadges={false}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    for (const pathId of Object.keys(SVG_PATH_MAP)) {
      expect(svg.querySelector(`[data-testid="block-${pathId}"]`)).not.toBeNull();
      expect(svg.querySelector(`[data-testid="hit-${pathId}"]`)).not.toBeNull();
    }
  });

  it('底版是纯白填充（未选色也是白），每片都带浅灰接缝线', () => {
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        showBadges={false}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    for (const pathId of Object.keys(SVG_PATH_MAP)) {
      const piece = pieceFor(svg, pathId);
      expect(fillOf(piece)).toBe(BASE_FILL);
      expect(fillOf(piece)).toBe('#FFFFFF');
      expect(strokeOf(piece)).toBe(SEAM_STROKE);
      expect(strokeOf(piece)).toBe('#CCCCCC');
      expect(strokeWidthOf(piece)).toBe('1.4');
      // 非缩放描边：缩略图与详情页的线条粗细一致
      expect(piece.getAttribute('vector-effect')).toBe('non-scaling-stroke');
    }
  });

  it('未填色时必填色块显示「必选」徽标', () => {
    render(
      <PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} />,
    );
    // collar / body / sleeve 三个必填色块各一个徽标
    const texts = Array.from(
      screen.getByTestId('polo-sweater-svg').querySelectorAll('text'),
    ).map((t) => t.textContent);
    expect(texts.filter((t) => t === '必选')).toHaveLength(3);
  });

  it('填色后徽标消失，且对应裁片填充为所选颜色', () => {
    const assignments = {
      collar: 'color_001',
      body: 'color_002',
      sleeve: 'color_002',
    };
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={assignments}
        colorMap={colorMap}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    const collar = pieceFor(svg, 'polo-collar');
    expect(colorMap.get('color_001')).toBe('#FFB6C1'); // 契约：color_001=樱花粉
    expect(fillOf(collar)).toBe('#FFB6C1');
    expect(collar.getAttribute('data-missing')).toBeNull();
    // 门襟与领子同属 collar 色块
    expect(fillOf(pieceFor(svg, 'polo-placket'))).toBe('#FFB6C1');
    const texts = Array.from(svg.querySelectorAll('text')).map((t) => t.textContent);
    expect(texts.filter((t) => t === '必选')).toHaveLength(0);
  });

  it('左右袖子同属一个逻辑色块，颜色同步', () => {
    const assignments = {
      collar: 'color_001',
      body: 'color_002',
      sleeve: 'color_003',
    };
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={assignments}
        colorMap={colorMap}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    const l = pieceFor(svg, 'polo-sleeve-left');
    const r = pieceFor(svg, 'polo-sleeve-right');
    const sleeveHex = colorMap.get('color_003') as string;
    expect(sleeveHex).toMatch(/^#[0-9A-F]{6}$/);
    expect(fillOf(l)).toBe(sleeveHex);
    expect(fillOf(r)).toBe(sleeveHex);
  });

  it('可选色块未指派时跟随衣身 / 袖子颜色', () => {
    const assignments = {
      collar: 'color_001',
      body: 'color_002',
      sleeve: 'color_003',
    };
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={assignments}
        colorMap={colorMap}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    const hem = pieceFor(svg, 'polo-hem-rib');
    const cuff = pieceFor(svg, 'polo-cuff-rib-left');
    expect(fillOf(hem)).toBe(colorMap.get('color_002') as string);
    expect(fillOf(cuff)).toBe(colorMap.get('color_003') as string);
  });

  it('底版不再挂照片贴图与混合模式（纯 SVG 填充）', () => {
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        showBadges={false}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    for (const pathId of Object.keys(SVG_PATH_MAP)) {
      const piece = pieceFor(svg, pathId);
      expect(piece.getAttribute('style') ?? '').not.toContain('background');
      expect(piece.getAttribute('style') ?? '').not.toContain('clip-path');
      expect(piece.getAttribute('style') ?? '').not.toContain('multiply');
    }
    // 也不再需要 clipPath 定义
    expect(svg.querySelectorAll('clipPath')).toHaveLength(0);
  });

  it('interactive 模式下点击色块回调对应 blockId', () => {
    const onBlockClick = vi.fn();
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        interactive
        onBlockClick={onBlockClick}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    const hit = svg.querySelector('[data-testid="hit-polo-body"]') as SVGPathElement;
    hit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onBlockClick).toHaveBeenCalledWith('body');
  });

  it('非 interactive 模式点击不触发回调', () => {
    const onBlockClick = vi.fn();
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        onBlockClick={onBlockClick}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    const hit = svg.querySelector('[data-testid="hit-polo-body"]') as SVGPathElement;
    hit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onBlockClick).not.toHaveBeenCalled();
  });

  it('选中色块时描边加粗为粉色', () => {
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        selectedBlockId="body"
        interactive
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    const stroke = svg.querySelector('[data-testid="stroke-polo-body"]') as SVGPathElement;
    expect(stroke.getAttribute('stroke')).toBe('#FF1493');
    expect(stroke.getAttribute('stroke-width')).toBe('3');
    // 必填未填的色块用浅粉虚线描边
    const collarStroke = svg.querySelector('[data-testid="stroke-polo-collar"]') as SVGPathElement;
    expect(collarStroke.getAttribute('stroke')).toBe('#FF69B4');
    expect(collarStroke.getAttribute('stroke-dasharray')).toBe('6 4');
  });
});
