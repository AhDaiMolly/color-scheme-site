import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import SchemeThumb from './index';
import colorsRaw from '../../data/colors.json';
import type { ColorItem } from '../../types';

const colors = colorsRaw as ColorItem[];

function pick(...ids: string[]): ColorItem[] {
  return ids.map((id) => colors.find((c) => c.id === id)!);
}

describe('方案缩略图（纯 CSS 色条，按顺序排列）', () => {
  it('色条数量 = 所选色块数量，每根色条用对应 HEX 上色', () => {
    render(<SchemeThumb colors={pick('color_002', 'color_003', 'color_008')} />);
    const thumb = screen.getByTestId('scheme-thumb-bars');
    expect(thumb.getAttribute('data-color-count')).toBe('3');
    expect(screen.getByTestId('scheme-thumb-bars-bar-0').style.backgroundColor).toBe(
      'rgb(255, 105, 180)',
    );
    expect(screen.getByTestId('scheme-thumb-bars-bar-2').style.backgroundColor).toBe(
      'rgb(255, 127, 80)',
    );
  });

  it('色条顺序与方案 colors 顺序一致（第 1 根即主色）', () => {
    render(<SchemeThumb colors={pick('color_010', 'color_001', 'color_008', 'color_003', 'color_109')} />);
    const ids = [0, 1, 2, 3, 4].map((i) =>
      screen.getByTestId(`scheme-thumb-bars-bar-${i}`).getAttribute('data-color-id'),
    );
    expect(ids).toEqual(['color_010', 'color_001', 'color_008', 'color_003', 'color_109']);
  });

  it('5 个色块仍逐根渲染（不折叠）', () => {
    render(<SchemeThumb colors={pick('color_001', 'color_002', 'color_003', 'color_008', 'color_010')} />);
    expect(
      screen.getByTestId('scheme-thumb-bars').querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]'),
    ).toHaveLength(5);
  });

  it('没有颜色时展示空态', () => {
    render(<SchemeThumb colors={[]} />);
    expect(screen.queryByTestId('scheme-thumb-bars')).toBeNull();
    expect(screen.getByTestId('scheme-thumb-bars-empty')).toBeTruthy();
  });
});
