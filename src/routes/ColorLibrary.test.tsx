import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ColorLibrary from './ColorLibrary';
import { AppProvider } from '../hooks/useApp';
import colorsRaw from '../data/colors.json';
import type { ColorItem } from '../types';

const colors = colorsRaw as ColorItem[];

function renderWithProvider(ui: React.ReactElement) {
  return render(
    <AppProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </AppProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('色彩库页（AC-C1 / AC-C2 / AC-C4 / AC-C6 / AC-C7）', () => {
  it('渲染 100+ 色卡并显示总数', () => {
    renderWithProvider(<ColorLibrary />);
    expect(screen.getByTestId('color-total').textContent).toMatch(/共 \d+ 色/);
    const grid = screen.getByTestId('color-grid');
    expect(Number(grid.getAttribute('data-count'))).toBeGreaterThanOrEqual(100);
  });

  it('点击色卡打开大图并显示正确 HEX（AC-C2）', () => {
    renderWithProvider(<ColorLibrary />);
    fireEvent.click(screen.getByTestId('color-card-color_001'));
    expect(screen.getByTestId('color-detail-hex').textContent).toBe('#FFB6C1');
    expect(screen.getByTestId('color-detail-name').textContent).toBe('樱花粉');
  });

  it('提供「复制 HEX」按钮（AC-C3）', () => {
    renderWithProvider(<ColorLibrary />);
    fireEvent.click(screen.getByTestId('color-card-color_001'));
    expect(screen.getByTestId('color-detail-copy').textContent).toContain('复制 HEX');
  });

  it('按色相筛选后仅显示该分组（AC-C4）', () => {
    renderWithProvider(<ColorLibrary />);
    const notPink = colors.find((c) => c.hueGroup !== 'pink')!;
    fireEvent.click(screen.getByTestId('hue-pink'));
    const grid = screen.getByTestId('color-grid');
    const count = Number(grid.getAttribute('data-count'));
    expect(count).toBeGreaterThan(0);
    // 非粉色色卡不应出现在结果里
    expect(screen.queryByTestId(`color-card-${notPink.id}`)).toBeNull();
    const cards = grid.querySelectorAll('[data-testid^="color-card-"]');
    cards.forEach((c) => {
      const id = c.getAttribute('data-testid')!.replace('color-card-', '');
      const item = colors.find((x) => x.id === id)!;
      expect(item.hueGroup).toBe('pink');
    });
  });

  it('按明度筛选后仅显示高明度（AC-C5）', () => {
    renderWithProvider(<ColorLibrary />);
    const dark = colors.find((c) => c.lightnessGroup === 'dark')!;
    fireEvent.click(screen.getByTestId('lightness-light'));
    const grid = screen.getByTestId('color-grid');
    expect(Number(grid.getAttribute('data-count'))).toBeGreaterThan(0);
    // 低明度色卡不应出现在高明度结果里
    expect(screen.queryByTestId(`color-card-${dark.id}`)).toBeNull();
  });

  it('搜索 HEX 片段实时过滤（AC-C6）', () => {
    renderWithProvider(<ColorLibrary />);
    const input = screen.getByTestId('color-search-input');
    fireEvent.change(input, { target: { value: 'FFB' } });
    const grid = screen.getByTestId('color-grid');
    expect(Number(grid.getAttribute('data-count'))).toBeGreaterThan(0);
    expect(screen.getByTestId('color-card-color_001')).toBeTruthy();
  });

  it('搜索名称片段实时过滤（AC-C7）', () => {
    renderWithProvider(<ColorLibrary />);
    const input = screen.getByTestId('color-search-input');
    fireEvent.change(input, { target: { value: '樱' } });
    const grid = screen.getByTestId('color-grid');
    expect(Number(grid.getAttribute('data-count'))).toBeGreaterThan(0);
  });

  it('无匹配时展示空态', () => {
    renderWithProvider(<ColorLibrary />);
    fireEvent.change(screen.getByTestId('color-search-input'), {
      target: { value: 'ZZZZZZZZ' },
    });
    expect(screen.getByTestId('color-grid-empty')).toBeTruthy();
  });
});
