import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import SchemePreview from './index';
import { mutedTextOn } from '../../utils/color';
import colorsRaw from '../../data/colors.json';
import type { ColorItem } from '../../types';

const colors = colorsRaw as ColorItem[];

/** 把 '#RRGGBB' 换成 jsdom 归一化后的 'rgb(r, g, b)'，与 mutedTextOn 同一口径 */
function rgbOf(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

function pick(...ids: string[]): ColorItem[] {
  return ids.map((id) => colors.find((c) => c.id === id)!);
}

describe('方案预览（v12：主色铺底 + 辅色竖列起点 50% / 左移 20vw + 无底色低饱和标注）', () => {
  it('主色全屏铺底：预览区背景色 = 第 1 个色块的 HEX', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008')} />);
    const preview = screen.getByTestId('scheme-preview');
    expect(preview.getAttribute('data-color-count')).toBe('3');
    expect(preview.getAttribute('data-primary-color')).toBe('color_002');
    expect(preview.getAttribute('data-primary-hex')).toBe('#FF69B4');
    expect(preview.style.backgroundColor).toBe('rgb(255, 105, 180)');
    expect(screen.getByTestId('scheme-preview-primary')).toBeTruthy();
  });

  it('主色标注只有「HEX + 色彩名称」两项，不再出现内部编号 002', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003')} />);
    const label = screen.getByTestId('scheme-preview-primary-label');
    expect(screen.getByTestId('scheme-preview-primary-hex').textContent).toBe('#FF69B4');
    expect(screen.getByTestId('scheme-preview-primary-name').textContent).toBe('桃红');
    // 没有编号节点
    expect(screen.queryByTestId('scheme-preview-primary-number')).toBeNull();
    expect(label.textContent).not.toContain('002');
    expect(label.textContent).not.toContain('color_002');
    expect(label.textContent).not.toContain('主色');
    // v12：文字不带底衬、直接用低饱和文字色（深色铺底 → 低饱和深调）
    expect(label.style.color).toBe(rgbOf(mutedTextOn('#FF69B4')));
    // 不再是纯白 / 纯黑这种高饱和对比色
    expect(label.style.color).not.toBe('rgb(255, 255, 255)');
    expect(label.style.color).not.toBe('rgb(46, 46, 46)');
    // 没有任何内联底衬（背景由 CSS 保证为透明，这里断言未注入内联背景块）
    expect(label.style.backgroundColor).toBe('');
    expect(label.style.backgroundImage).toBe('');
  });

  it('辅色以右侧竖排小方块呈现，数量 = 颜色数 - 1，顺序与选择顺序一致', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008', 'color_010')} />);
    const rail = screen.getByTestId('scheme-preview-rail');
    expect(rail.querySelectorAll('[data-testid^="scheme-preview-swatch-"]')).toHaveLength(3);
    expect(screen.getByTestId('scheme-preview-swatch-0').getAttribute('data-color-id')).toBe(
      'color_003',
    );
    expect(screen.getByTestId('scheme-preview-swatch-1').getAttribute('data-color-hex')).toBe(
      '#FF7F50',
    );
    expect(screen.getByTestId('scheme-preview-swatch-2').getAttribute('data-color-id')).toBe(
      'color_010',
    );
  });

  it('每个辅色块旁的标注是「HEX + 名称」，没有内部编号', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003', 'color_008')} />);
    expect(screen.getByTestId('scheme-preview-hex-0').textContent).toBe('#FF0000');
    expect(screen.getByTestId('scheme-preview-name-0').textContent).toBe('樱桃红');
    expect(screen.getByTestId('scheme-preview-hex-1').textContent).toBe('#FF7F50');
    expect(screen.getByTestId('scheme-preview-name-1').textContent).toBe('珊瑚');
    const label0 = screen.getByTestId('scheme-preview-label-0');
    expect(label0.textContent).not.toContain('003');
    expect(label0.textContent).not.toContain('color_003');
    // v12：辅色标注同样是低饱和文字、无内联底衬（文案落在主色铺底上，按主色亮度取档）
    expect(label0.style.color).toBe(rgbOf(mutedTextOn('#FF69B4')));
    expect(label0.style.backgroundColor).toBe('');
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

  it('只有一个颜色时没有辅色栏（但预览仍渲染主色）', () => {
    render(<SchemePreview colors={pick('color_001')} />);
    expect(screen.queryByTestId('scheme-preview-rail')).toBeNull();
    expect(screen.getByTestId('scheme-preview-primary')).toBeTruthy();
  });

  it('没有颜色时展示空态', () => {
    render(<SchemePreview colors={[]} />);
    expect(screen.getByTestId('scheme-preview').getAttribute('data-color-count')).toBe('0');
    expect(screen.queryByTestId('scheme-preview-primary')).toBeNull();
  });

  it('showLabels=false 时不渲染任何标注文字（色块本身仍在）', () => {
    render(<SchemePreview colors={pick('color_002', 'color_003')} showLabels={false} />);
    expect(screen.queryByTestId('scheme-preview-primary-label')).toBeNull();
    expect(screen.queryByTestId('scheme-preview-label-0')).toBeNull();
    expect(screen.getByTestId('scheme-preview-swatch-0')).toBeTruthy();
  });
});
