import { describe, it, expect } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import BottomNav from './components/BottomNav';
import { APP_VERSION, APP_VERSION_LABEL } from './version';

function file(rel: string): string {
  return resolve(process.cwd(), rel);
}

function read(rel: string): string {
  return readFileSync(file(rel), 'utf8');
}

describe('应用身份：名称 = 色彩（AC-N1）', () => {
  it('index.html 的 <title> 与 apple-mobile-web-app-title 都是「色彩」', () => {
    const html = read('index.html');
    expect(html).toMatch(/<title>色彩<\/title>/);
    expect(html).toMatch(/<meta name="apple-mobile-web-app-title" content="色彩"/);
    expect(html).not.toContain('配色方案</title>');
  });

  it('manifest 的 name / short_name 都是「色彩」，主题色仍是粉色', () => {
    const manifest = JSON.parse(read('public/manifest.json'));
    expect(manifest.name).toBe('色彩');
    expect(manifest.short_name).toBe('色彩');
    expect(manifest.theme_color).toBe('#FF69B4');
    expect(manifest.display).toBe('standalone');
  });

  it('manifest 声明 192/512/512-maskable 三个图标，文件真实存在且是 PNG', () => {
    const manifest = JSON.parse(read('public/manifest.json'));
    expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual([
      '192x192',
      '512x512',
      '512x512',
    ]);
    for (const icon of manifest.icons as Array<{ src: string }>) {
      const filePath = icon.src.replace('/color-scheme-site/', 'public/');
      const buf = readFileSync(file(filePath));
      // PNG 魔数
      expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(statSync(file(filePath)).size).toBeGreaterThan(1024);
    }
    // apple-touch-icon 180
    const apple = readFileSync(file('public/icons/icon-180x180.png'));
    expect(apple.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  });

  it('底部导航只有 色彩库 / 我的方案 / 设置 三个页签，没有样式库', () => {
    render(
      <MemoryRouter>
        <BottomNav />
      </MemoryRouter>,
    );
    expect(screen.getByText('色彩库')).toBeTruthy();
    expect(screen.getByText('我的方案')).toBeTruthy();
    expect(screen.getByText('设置')).toBeTruthy();
    expect(screen.queryByText('样式库')).toBeNull();
    const nav = screen.getByTestId('bottom-nav');
    expect(nav.querySelectorAll('a')).toHaveLength(3);
  });
});

describe('版本号与缓存版本（发布可核对）', () => {
  it('version.ts 对外暴露 v11 / 3.1.0', () => {
    expect(APP_VERSION).toBe('v11');
    expect(APP_VERSION_LABEL).toBe('3.1.0');
  });

  it('sw.js 的 CACHE_NAME 为 color-scheme-v11', () => {
    const sw = read('public/sw.js');
    expect(sw).toMatch(/CACHE_NAME\s*=\s*'color-scheme-v11'/);
  });
});
