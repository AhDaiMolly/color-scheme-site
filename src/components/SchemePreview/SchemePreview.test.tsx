import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import SchemePreview from './index';
import colorsRaw from '../../data/colors.json';
import type { ColorItem } from '../../types';

const colors = colorsRaw as ColorItem[];

function pick(...ids: string[]): ColorItem[] {
  return ids.map((id) => colors.find((c) => c.id === id)!);
}

describe('方案预览（v11：主色铺底 + 辅色右侧 25vw 无缝小方块 + HEX/名称标注）', () => {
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
    // 深/艳色铺底 → 浅色字
    expect(label.style.color).toBe('rgb(255, 255, 255)');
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
  });

  it('浅色主色铺底时改用深色文字', () => {
    render(<SchemePreview colors={pick('color_001', 'color_002')} />);
    const label = screen.getByTestId('scheme-preview-primary-label');
    expect(label.style.color).toBe('rgb(46, 46, 46)');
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
