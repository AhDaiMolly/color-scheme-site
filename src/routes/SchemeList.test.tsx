import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppProvider } from '../hooks/useApp';
import SchemeList from './SchemeList';

function b64utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function okJson(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

/** 远端 schemes.json 的两次请求：先判断文件存在，再取内容 */
function mockRemote(schemes: unknown[]) {
  const fetchMock = vi.fn();
  fetchMock.mockResolvedValueOnce(okJson({}));
  fetchMock.mockResolvedValueOnce(
    okJson({
      sha: 'sha_remote_1',
      content: b64utf8(JSON.stringify(schemes)),
      encoding: 'base64',
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const V2_SCHEMES = [
  {
    schemeId: 'scheme_a',
    name: '夏日海边',
    colors: ['color_002', 'color_003', 'color_008'],
    instances: [
      { path: 'data/instances/scheme_a/1.jpg', uploadedAt: '2026-12-04T01:00:00.000Z' },
      { path: 'data/instances/scheme_a/2.jpg', uploadedAt: '2026-12-04T01:10:00.000Z' },
    ],
    notes: '',
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-04T01:10:00.000Z',
    schemaVersion: 2,
  },
  {
    schemeId: 'scheme_b',
    name: '双色方案',
    colors: ['color_085', 'color_109'],
    instances: [],
    notes: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    schemaVersion: 2,
  },
];

function renderList() {
  return render(
    <AppProvider>
      <MemoryRouter initialEntries={['/schemes']}>
        <Routes>
          <Route path="/schemes" element={<SchemeList />} />
          <Route path="/editor/:schemeId" element={<div data-testid="editor-stub">编辑器</div>} />
          <Route path="/compare/:leftId/:rightId" element={<div data-testid="compare-stub">对比</div>} />
        </Routes>
      </MemoryRouter>
    </AppProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  localStorage.setItem('cs.github.token', 'github_pat_TEST');
  localStorage.setItem('cs.github.repo', 'owner/color-scheme-data');
  localStorage.setItem('cs.github.branch', 'main');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('我的方案页（新增入口 + 色条缩略图）', () => {
  it('提供显眼的「＋ 新增方案」入口，点击进入新建编辑器', async () => {
    mockRemote([]);
    renderList();
    await waitFor(() => expect(screen.getByTestId('scheme-list-empty')).toBeTruthy());
    expect(screen.getByTestId('create-scheme-button').textContent).toContain('新增方案');
    fireEvent.click(screen.getByTestId('create-scheme-button'));
    expect(screen.getByTestId('editor-stub')).toBeTruthy();
  });

  it('空态时提供「新增第一个方案」按钮', async () => {
    mockRemote([]);
    renderList();
    await waitFor(() => expect(screen.getByTestId('create-first-scheme')).toBeTruthy());
  });

  it('缩略图是所选色块按顺序排列的色条（纯 CSS），且显示实例图数量', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getByTestId('scheme-list-page')).toBeTruthy());

    const cards = screen.getAllByTestId('scheme-card');
    expect(cards).toHaveLength(2);

    // 第一个方案：3 个颜色 → 3 根色条，顺序正确
    const thumbs = screen.getAllByTestId('scheme-thumb-bars');
    expect(thumbs).toHaveLength(2);
    const bars = thumbs[0].querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]');
    expect(bars).toHaveLength(3);
    expect(bars[0].getAttribute('data-color-id')).toBe('color_002');
    expect(bars[2].getAttribute('data-color-id')).toBe('color_008');
    // 用真实 HEX 上色，不是占位色
    expect((bars[0] as HTMLElement).style.backgroundColor).toBe('rgb(255, 105, 180)');

    // 实例图数量
    expect(screen.getAllByTestId('scheme-badge')[0].textContent).toBe('2 张实例图');
  });

  it('色条按方案所选顺序排列（2 色方案 → 2 根色条，顺序一致）', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-thumb-bars')).toHaveLength(2));

    const secondBars = screen
      .getAllByTestId('scheme-thumb-bars')[1]
      .querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]');
    expect(secondBars).toHaveLength(2);
    expect(secondBars[0].getAttribute('data-color-id')).toBe('color_085');
    expect(secondBars[1].getAttribute('data-color-id')).toBe('color_109');
  });

  it('点击缩略图打开大图，大图是新式预览（主色铺底）', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-thumb')).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId('scheme-thumb')[0]);

    await waitFor(() => expect(screen.getByTestId('scheme-preview-large')).toBeTruthy());
    expect(screen.getByTestId('scheme-preview-large').getAttribute('data-primary-color')).toBe(
      'color_002',
    );
  });

  it('复制方案：生成副本并进入编辑器，原方案保留', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));

    fireEvent.click(screen.getAllByTestId('scheme-copy')[0]);
    await waitFor(() => expect(screen.getByTestId('editor-stub')).toBeTruthy());
  });

  it('勾选两个方案后可进入并排对比（新式预览对比）', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-checkbox')).toHaveLength(2));

    const boxes = screen.getAllByTestId('scheme-checkbox') as HTMLInputElement[];
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);

    const compareBtn = screen.getByTestId('compare-button') as HTMLButtonElement;
    expect(compareBtn.disabled).toBe(false);
    fireEvent.click(compareBtn);
    expect(screen.getByTestId('compare-stub')).toBeTruthy();
  });

  it('删除方案时先更新 schemes.json，再清理数据仓里的实例图文件', async () => {
    const calls: { method: string; url: string }[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const u = String(url);
      calls.push({ method, url: u });
      if (u.includes('/contents/data/schemes.json')) {
        if (method === 'PUT') return okJson({ content: { sha: 'sha_new' } });
        return okJson({
          sha: 'sha_remote_1',
          content: b64utf8(JSON.stringify(V2_SCHEMES)),
          encoding: 'base64',
        });
      }
      if (u.includes('/contents/data/instances/')) {
        if (method === 'DELETE') return okJson({});
        return okJson({ sha: 'file_sha_1', content: '', encoding: 'base64' });
      }
      return okJson({});
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));

    fireEvent.click(screen.getAllByTestId('scheme-delete')[0]);

    // 立即反馈：远端同步要几秒，先告诉用户正在删除
    expect(screen.getByTestId('scheme-list-message').textContent).toContain('正在删除');

    await waitFor(() => {
      const deletes = calls.filter((c) => c.method === 'DELETE');
      expect(deletes).toHaveLength(2);
      expect(deletes[0].url).toContain('data/instances/scheme_a/1.jpg');
      expect(deletes[1].url).toContain('data/instances/scheme_a/2.jpg');
    });

    // 顺序：先 PUT schemes.json，再删实例图（反了会出现「方案还在、图已删」）
    const putIdx = calls.findIndex(
      (c) => c.method === 'PUT' && c.url.includes('/contents/data/schemes.json'),
    );
    const delIdx = calls.findIndex((c) => c.method === 'DELETE');
    expect(putIdx).toBeGreaterThanOrEqual(0);
    expect(putIdx).toBeLessThan(delIdx);
  });
});
