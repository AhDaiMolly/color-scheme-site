import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SchemeCard from './index';
import colorsRaw from '../../data/colors.json';
import type { ColorItem } from '../../types';

const colors = colorsRaw as ColorItem[];

function pick(...ids: string[]): ColorItem[] {
  return ids.map((id) => colors.find((c) => c.id === id)!);
}

function renderCard(props: Partial<React.ComponentProps<typeof SchemeCard>> = {}) {
  const handlers = {
    onPreview: vi.fn(),
    onOpen: vi.fn(),
    onEdit: vi.fn(),
    onCopy: vi.fn(),
    onDelete: vi.fn(),
  };
  render(
    <SchemeCard
      name="夏日海边"
      colors={pick('color_002', 'color_003', 'color_008')}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

/** 模拟一次左滑（鼠标） */
function swipeLeft(from = 320, to = 40, y = 200) {
  const wrap = screen.getByTestId('scheme-swipe-wrap');
  fireEvent.mouseDown(wrap, { clientX: from, clientY: y });
  fireEvent.mouseMove(wrap, { clientX: to, clientY: y + 2 });
  fireEvent.mouseUp(wrap);
}

describe('SchemeCard（v11：一行平铺 + 名称在下方 + 左滑隐藏按钮）', () => {
  it('色条一行平铺，方案名在色条下方', () => {
    renderCard();
    const content = screen.getByTestId('scheme-content');
    const kids = Array.from(content.children);
    expect(kids[0].getAttribute('data-testid')).toBe('scheme-color-row');
    expect(kids[1].getAttribute('data-testid')).toBe('scheme-name');
    expect(screen.getByTestId('scheme-name').textContent).toBe('夏日海边');
    // 3 根色条在同一行
    const bars = screen
      .getByTestId('scheme-color-row')
      .querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]');
    expect(bars).toHaveLength(3);
  });

  it('空名以「未命名方案」兜底显示', () => {
    renderCard({ name: '' });
    expect(screen.getByTestId('scheme-name').textContent).toBe('未命名方案');
  });

  it('默认不展开（内容层位移 0），按钮层已在 DOM 中', () => {
    renderCard();
    expect(screen.getByTestId('scheme-card').getAttribute('data-swiped')).toBe('false');
    expect((screen.getByTestId('scheme-content') as HTMLElement).style.transform).toBe(
      'translateX(0px)',
    );
    expect(screen.getByTestId('scheme-edit')).toBeTruthy();
    expect(screen.getByTestId('scheme-copy')).toBeTruthy();
    expect(screen.getByTestId('scheme-delete')).toBeTruthy();
  });

  it('鼠标左滑超过一半 → 展开按钮层', () => {
    renderCard();
    swipeLeft();
    expect(screen.getByTestId('scheme-card').getAttribute('data-swiped')).toBe('true');
    const content = screen.getByTestId('scheme-content') as HTMLElement;
    expect(content.style.transform).toBe('translateX(-192px)');
  });

  it('左滑幅度不足一半 → 弹回原位', () => {
    renderCard();
    swipeLeft(320, 260); // 只滑 60px
    expect(screen.getByTestId('scheme-card').getAttribute('data-swiped')).toBe('false');
    const content = screen.getByTestId('scheme-content') as HTMLElement;
    expect(content.style.transform).toBe('translateX(0px)');
  });

  it('触摸事件同样能左滑展开（iOS 路径）', () => {
    renderCard();
    const wrap = screen.getByTestId('scheme-swipe-wrap');
    fireEvent.touchStart(wrap, { touches: [{ clientX: 320, clientY: 200 }] });
    fireEvent.touchMove(wrap, { touches: [{ clientX: 40, clientY: 202 }] });
    fireEvent.touchEnd(wrap);
    expect(screen.getByTestId('scheme-card').getAttribute('data-swiped')).toBe('true');
    const content = screen.getByTestId('scheme-content') as HTMLElement;
    expect(content.style.transform).toBe('translateX(-192px)');
  });

  it('纵向滑动不触发左滑（留给页面滚动）', () => {
    renderCard();
    const wrap = screen.getByTestId('scheme-swipe-wrap');
    fireEvent.mouseDown(wrap, { clientX: 300, clientY: 100 });
    fireEvent.mouseMove(wrap, { clientX: 295, clientY: 260 });
    fireEvent.mouseUp(wrap);
    expect(screen.getByTestId('scheme-card').getAttribute('data-swiped')).toBe('false');
  });

  it('三个按钮各自触发对应回调', () => {
    const handlers = renderCard();
    swipeLeft();
    fireEvent.click(screen.getByTestId('scheme-edit'));
    fireEvent.click(screen.getByTestId('scheme-copy'));
    fireEvent.click(screen.getByTestId('scheme-delete'));
    expect(handlers.onEdit).toHaveBeenCalled();
    expect(handlers.onCopy).toHaveBeenCalled();
    expect(handlers.onDelete).toHaveBeenCalled();
  });

  it('点色条触发预览，点名称进入详情', () => {
    const handlers = renderCard();
    fireEvent.click(screen.getByTestId('scheme-color-row'));
    expect(handlers.onPreview).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('scheme-name'));
    expect(handlers.onOpen).toHaveBeenCalled();
  });
});
