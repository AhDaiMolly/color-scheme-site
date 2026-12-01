import '@testing-library/jest-dom/vitest';

/**
 * jsdom 不实现 window.matchMedia —— 横屏对比功能依赖它，
 * 这里补一个可编程的最小实现，默认竖屏。
 *
 * 测试里可以用 `setMatchMediaLandscape(true)` 模拟横屏。
 */
let landscape = false;

export function setMatchMediaLandscape(value: boolean) {
  landscape = value;
}

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      media: query,
      get matches() {
        if (query.includes('orientation: landscape')) return landscape;
        return false;
      },
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}
