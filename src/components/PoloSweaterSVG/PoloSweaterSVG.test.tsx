import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PoloSweaterSVG, SVG_PATH_MAP } from './index';
import stylesRaw from '../../data/styles.json';
import colorsRaw from '../../data/colors.json';
import regionsRaw from '../../data/poloRegions.json';
import { buildColorMap } from '../../utils/color';
import { colorOf, textureOf, maskOf } from '../../test-support/styleProbe';
import type { ColorItem, StyleDefinition } from '../../types';

const styleDef = (stylesRaw as StyleDefinition[])[0];
const colors = colorsRaw as ColorItem[];
const colorMap = buildColorMap(colors);

interface ManifestRegion {
  id: string;
  blockId: string;
  svgPathId: string;
  defaultColor: string;
  tex: string;
  texBox: { x: number; y: number; w: number; h: number };
}
interface Manifest {
  regions: ManifestRegion[];
  render: { mode: string; stageBackground: string; dilatePx: number };
}
const manifest = regionsRaw as unknown as Manifest;

function pieceFor(root: Element, svgPathId: string): HTMLElement {
  const el = root.querySelector(`[data-testid="block-${svgPathId}"]`);
  expect(el).not.toBeNull();
  return el as HTMLElement;
}

describe('PoloSweaterSVG（实拍照片贴图 + multiply 换色）', () => {
  it('渲染全部 8 个物理区域（贴图层 + 交互热区）', () => {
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
    expect(manifest.regions).toHaveLength(8);
    expect(manifest.render.mode).toBe('photo-texture-multiply');
  });

  it('未指派颜色时用实拍图里裁片的本色（默认态即原照片观感，不是纯白底版）', () => {
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        showBadges={false}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    for (const region of manifest.regions) {
      const piece = pieceFor(svg, region.svgPathId);
      expect(colorOf(piece)).toBe(region.defaultColor.toUpperCase());
      // 没有任何一片是纯白底
      expect(colorOf(piece)).not.toBe('#FFFFFF');
    }
  });

  it('每片贴图层都带明暗贴图与轮廓遮罩（同一张图，alpha 通道兼作遮罩）', () => {
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        showBadges={false}
      />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    for (const region of manifest.regions) {
      const piece = pieceFor(svg, region.svgPathId);
      const tex = textureOf(piece);
      const mask = maskOf(piece);
      expect(tex).toMatch(/^url\(/);
      expect(mask).toBe(tex);
      expect(tex).toContain(region.tex.replace(/^\//, ''));
    }
  });

  it('填色后底色变成所选颜色，门襟与领子同属一个色块', () => {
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
    expect(colorOf(collar)).toBe('#FFB6C1');
    expect(collar.getAttribute('data-missing')).toBeNull();
    // 门襟与领子同属 collar 色块
    expect(colorOf(pieceFor(svg, 'polo-placket'))).toBe('#FFB6C1');
    const texts = Array.from(svg.querySelectorAll('text')).map((t) => t.textContent);
    expect(texts.filter((t) => t === '必选')).toHaveLength(0);
  });

  it('未填色的必填色块标记 data-missing 并显示「必选」徽标', () => {
    render(
      <PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} />,
    );
    const svg = screen.getByTestId('polo-sweater-svg');
    // collar / body / sleeve 三个必填色块各一个徽标
    const texts = Array.from(svg.querySelectorAll('text')).map((t) => t.textContent);
    expect(texts.filter((t) => t === '必选')).toHaveLength(3);
    expect(pieceFor(svg, 'polo-collar').getAttribute('data-missing')).toBe('true');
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
    expect(colorOf(l)).toBe(sleeveHex);
    expect(colorOf(r)).toBe(sleeveHex);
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
    expect(colorOf(pieceFor(svg, 'polo-hem-rib'))).toBe(
      colorMap.get('color_002') as string,
    );
    expect(colorOf(pieceFor(svg, 'polo-cuff-rib-left'))).toBe(
      colorMap.get('color_003') as string,
    );
  });

  it('印花与领口粉色波浪缝线是独立最上层，不参与换色', () => {
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        showBadges={false}
      />,
    );
    const stage = screen.getByTestId('polo-sweater-svg');
    const children = Array.from(stage.children);
    const texIndexes = children
      .map((el, i) =>
        (el.getAttribute('data-testid') || '').startsWith('block-polo-') ? i : -1,
      )
      .filter((i) => i >= 0);
    const indexOf = (testid: string) =>
      children.findIndex((el) => el.getAttribute('data-testid') === testid);
    expect(texIndexes).toHaveLength(8);
    // 印花与缝线都在所有裁片贴图层之上
    expect(indexOf('polo-print')).toBeGreaterThan(Math.max(...texIndexes));
    expect(indexOf('polo-stitch')).toBeGreaterThan(Math.max(...texIndexes));
    // 它们不携带 --c ⇒ 不参与换色
    for (const id of ['polo-print', 'polo-stitch']) {
      const el = stage.querySelector(`[data-testid="${id}"]`) as HTMLElement;
      expect(el.getAttribute('style') ?? '').not.toContain('--c');
      const inner = el.querySelector('div') as HTMLElement;
      expect(inner.style.getPropertyValue('--img')).toMatch(/^url\(/);
    }
  });

  it('预览底色是干净浅灰（不是深灰桌面，也不是纯白底版）', () => {
    render(
      <PoloSweaterSVG
        style={styleDef}
        assignments={{}}
        colorMap={colorMap}
        showBadges={false}
      />,
    );
    const stage = screen.getByTestId('polo-sweater-svg');
    expect(stage.style.backgroundColor).toBe('rgb(242, 243, 245)');
    expect(manifest.render.stageBackground).toBe('#F2F3F5');
  });

  it('数据契约不变：仍是 5 个逻辑色块、assignments 键不动', () => {
    const ids = Array.from(new Set(styleDef.blocks.map((b) => b.blockId))).sort();
    expect(ids).toEqual(['body', 'collar', 'cuff_rib', 'hem_rib', 'sleeve']);
    // 物理区域 → 逻辑色块的映射仍然只有这 5 个 key
    const blockIds = Array.from(new Set(manifest.regions.map((r) => r.blockId))).sort();
    expect(blockIds).toEqual(ids);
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
