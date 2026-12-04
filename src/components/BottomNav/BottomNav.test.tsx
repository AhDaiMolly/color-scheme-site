import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import BottomNav from './index';

function renderNav() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <BottomNav />
    </MemoryRouter>,
  );
}

describe('底部页签（v11：纯文字，无图标）', () => {
  it('三个页签分别是「色彩库 / 我的方案 / 设置」', () => {
    renderNav();
    expect(screen.getByTestId('bottom-nav-library').textContent).toBe('色彩库');
    expect(screen.getByTestId('bottom-nav-schemes').textContent).toBe('我的方案');
    expect(screen.getByTestId('bottom-nav-settings').textContent).toBe('设置');
  });

  it('页签里没有 emoji / 图标元素（只有文字节点）', () => {
    renderNav();
    for (const id of ['bottom-nav-library', 'bottom-nav-schemes', 'bottom-nav-settings']) {
      const el = screen.getByTestId(id);
      // 没有 img / svg / 图标 span
      expect(el.querySelector('img')).toBeNull();
      expect(el.querySelector('svg')).toBeNull();
      // 只允许一个文字 span
      const spans = el.querySelectorAll('span');
      expect(spans).toHaveLength(1);
      expect(spans[0].textContent?.trim()).toBe(el.textContent?.trim());
      // 不含任何 emoji（emoji 码点区间）
      expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(el.textContent ?? '')).toBe(false);
    }
  });

  it('整个导航栏文本里不含 emoji', () => {
    renderNav();
    const nav = screen.getByTestId('bottom-nav');
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(nav.textContent ?? '')).toBe(false);
  });
});
