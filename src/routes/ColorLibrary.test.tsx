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

/**
 * v14 · HEX 相近色兜底（治本）
 * 正例：输入一个全库不存在的 6 位 HEX → 展示「没有该色号，以下是最接近的颜色」+ Top 5 色卡
 * 反例：输入一个确实存在的 6 位 HEX → 精确命中，不展示兜底面板
 */
describe('v14 · HEX 搜索的相近色兜底', () => {
  it('输入不存在的 6 位 HEX 时展示兜底面板 + Top 5 相近色', () => {
    renderWithProvider(<ColorLibrary />);
    fireEvent.change(screen.getByTestId('color-search-input'), {
      target: { value: '#123456' },
    });
    expect(screen.getByTestId('color-near-fallback')).toBeTruthy();
    expect(screen.getByTestId('color-near-hint').textContent).toContain('没有该色号');
    expect(screen.getByTestId('color-near-hint').textContent).toContain('以下是最接近的颜色');
    expect(screen.getByTestId('color-near-query').textContent).toBe('#123456');
    const items = Array.from(
      document.querySelectorAll('[data-testid^="color-near-item-"]'),
    );
    expect(items.length).toBe(5);
    // 距离标注按升序出现（从专门的距离节点读，避免把 HEX 里的数字也吸进来）
    const dists = items.map((el) => {
      const id = el.getAttribute('data-testid')!.replace('color-near-item-', '');
      const text = document.querySelector(`[data-testid="color-near-distance-${id}"]`)?.textContent ?? '';
      return Number(/([\d.]+)/.exec(text)![1]);
    });
    for (let i = 1; i < dists.length; i += 1) {
      expect(dists[i]).toBeGreaterThanOrEqual(dists[i - 1]);
    }
  });

  it('不带 # 的 6 位 HEX 同样触发兜底', () => {
    renderWithProvider(<ColorLibrary />);
    fireEvent.change(screen.getByTestId('color-search-input'), {
      target: { value: '123456' },
    });
    expect(screen.getByTestId('color-near-fallback')).toBeTruthy();
    expect(screen.getByTestId('color-near-query').textContent).toBe('#123456');
  });

  it('输入已存在的 6 位 HEX 时精确命中，不展示兜底面板', () => {
    renderWithProvider(<ColorLibrary />);
    fireEvent.change(screen.getByTestId('color-search-input'), {
      target: { value: '#FEF1CF' },
    });
    expect(screen.queryByTestId('color-near-fallback')).toBeNull();
    expect(screen.getByTestId('color-grid')).toBeTruthy();
    // #FEF1CF 精确命中 color_201（浅奶油）
    const ids = Array.from(
      screen.getByTestId('color-grid').querySelectorAll('[data-testid^="color-card-"]'),
    ).map((el) => el.getAttribute('data-testid'));
    expect(ids).toEqual(['color-card-color_201']);
  });

  it('非 6 位输入（3 位短 HEX / 中文名）不触发兜底', () => {
    renderWithProvider(<ColorLibrary />);
    const input = screen.getByTestId('color-search-input');
    fireEvent.change(input, { target: { value: 'FFF' } });
    expect(screen.queryByTestId('color-near-fallback')).toBeNull();
    fireEvent.change(input, { target: { value: '樱' } });
    expect(screen.queryByTestId('color-near-fallback')).toBeNull();
  });

  it('兜底里的色卡可点开大图并显示其真实 HEX', () => {
    renderWithProvider(<ColorLibrary />);
    fireEvent.change(screen.getByTestId('color-search-input'), {
      target: { value: '#123456' },
    });
    const first = document.querySelector('[data-testid^="color-near-item-"] [data-testid^="color-card-"]')!;
    const id = first.getAttribute('data-testid')!.replace('color-card-', '');
    fireEvent.click(first);
    const expected = colors.find((c) => c.id === id)!;
    expect(screen.getByTestId('color-detail-hex').textContent).toBe(`#${expected.hex}`);
    expect(screen.getByTestId('color-detail-name').textContent).toBe(expected.name);
  });
});
