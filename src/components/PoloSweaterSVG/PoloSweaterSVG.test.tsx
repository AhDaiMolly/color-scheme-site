import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PoloSweaterSVG, SVG_PATH_MAP } from './index';
import stylesRaw from '../../data/styles.json';
import colorsRaw from '../../data/colors.json';
import { buildColorMap } from '../../utils/color';
import type { ColorItem, StyleDefinition } from '../../types';

const styleDef = (stylesRaw as StyleDefinition[])[0];
const colors = colorsRaw as ColorItem[];
const colorMap = buildColorMap(colors);

describe('PoloSweaterSVG（AC-S2 / AC-S3 / AC-S4 / AC-P1）', () => {
  it('渲染全部 8 条路径（5 个逻辑色块 + 门襟）', () => {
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
      expect(svg.querySelector(`[data-svg-path-id="${pathId}"]`)).not.toBeNull();
    }
  });

  it('未填色时必填色块显示「必选」徽标', () => {
    render(
      <PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} />,
    );
    // collar / body / sleeve 三个必填色块各一个徽标
    const badges = screen.getByTestId('polo-sweater-svg').querySelectorAll('text');
    const texts = Array.from(badges).map((t) => t.textContent);
    expect(texts.filter((t) => t === '必选')).toHaveLength(3);
  });

  it('填色后徽标消失且 path 填入对应 hex', () => {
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
    const collar = svg.querySelector('[data-svg-path-id="polo-collar"]') as SVGPathElement;
    expect(colorMap.get('color_001')).toBe('#FFB6C1'); // 契约：color_001=樱花粉
    expect(collar.getAttribute('fill')).toBe('#FFB6C1');
    expect(collar.getAttribute('stroke-dasharray')).toBeNull();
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
    const l = svg.querySelector('[data-svg-path-id="polo-sleeve-left"]') as SVGPathElement;
    const r = svg.querySelector('[data-svg-path-id="polo-sleeve-right"]') as SVGPathElement;
    const sleeveHex = colorMap.get('color_003');
    expect(sleeveHex).toMatch(/^#[0-9A-F]{6}$/);
    expect(l.getAttribute('fill')).toBe(sleeveHex);
    expect(r.getAttribute('fill')).toBe(sleeveHex);
  });

  it('可选色块未指派时跟随衣身颜色', () => {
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
    const hem = svg.querySelector('[data-svg-path-id="polo-hem-rib"]') as SVGPathElement;
    const cuff = svg.querySelector('[data-svg-path-id="polo-cuff-rib-left"]') as SVGPathElement;
    expect(hem.getAttribute('fill')).toBe(colorMap.get('color_002')); // 跟随衣身
    expect(cuff.getAttribute('fill')).toBe(colorMap.get('color_003')); // 跟随袖子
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
    (svg.querySelector('[data-svg-path-id="polo-body"]') as SVGPathElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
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
    (svg.querySelector('[data-svg-path-id="polo-body"]') as SVGPathElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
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
    const body = svg.querySelector('[data-svg-path-id="polo-body"]') as SVGPathElement;
    expect(body.getAttribute('stroke')).toBe('#FF1493');
    expect(body.getAttribute('stroke-width')).toBe('3');
  });
});
