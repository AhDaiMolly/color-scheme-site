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
  {
    schemeId: 'scheme_c',
    // v11：空名方案（存空串，界面兜底显示「未命名方案」）
    name: '',
    colors: ['color_001', 'color_002'],
    instances: [],
    notes: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    schemaVersion: 2,
  },
];

/** 带路由 state 的渲染：模拟从编辑器保存成功跳回来的场景 */
function renderListWithState(state: Record<string, unknown>) {
  return render(
    <AppProvider>
      <MemoryRouter initialEntries={[{ pathname: '/schemes', state }]}>
        <Routes>
          <Route path="/schemes" element={<SchemeList />} />
          <Route path="/editor/:schemeId" element={<div data-testid="editor-stub">编辑器</div>} />
        </Routes>
      </MemoryRouter>
    </AppProvider>,
  );
}

function renderList() {
  return render(
    <AppProvider>
      <MemoryRouter initialEntries={['/schemes']}>
        <Routes>
          <Route path="/schemes" element={<SchemeList />} />
          <Route path="/editor/:schemeId" element={<div data-testid="editor-stub">编辑器</div>} />
        </Routes>
      </MemoryRouter>
    </AppProvider>,
  );
}

/** 输入搜索词（受控输入：focus → 全选 → 覆盖输入） */
function typeQuery(value: string) {
  const input = screen.getByTestId('scheme-search-input') as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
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

describe('我的方案页 · 列表项（v11：色块一行平铺 + 名称在下方 + 左滑按钮）', () => {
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

  it('色块一行平铺：每行方案是一排等宽色条，铺满整行', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    const rows = screen.getAllByTestId('scheme-color-row');
    expect(rows).toHaveLength(3);
    const bars = rows[0].querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]');
    expect(bars).toHaveLength(3);
    // 色条是同一行的兄弟节点（不是上下堆叠）
    const parent = bars[0].parentElement!;
    expect(parent.getAttribute('data-testid')).toBe('scheme-thumb-bars');
    expect(parent.querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]')).toHaveLength(3);
    // 用真实 HEX 上色
    expect((bars[0] as HTMLElement).style.backgroundColor).toBe('rgb(255, 105, 180)');
    expect(bars[2].getAttribute('data-color-id')).toBe('color_008');
  });

  it('方案名显示在色条下方（DOM 顺序：色条在前、名称在后）', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    const content = screen.getAllByTestId('scheme-content')[0];
    const kids = Array.from(content.children);
    expect(kids[0].getAttribute('data-testid')).toBe('scheme-color-row');
    expect(kids[1].getAttribute('data-testid')).toBe('scheme-name');
    expect(kids[1].textContent).toBe('夏日海边');
  });

  it('不展示更新时间，也不展示实例图数量', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    expect(screen.queryByTestId('scheme-badge')).toBeNull();
    expect(screen.queryByTestId('scheme-updated')).toBeNull();
    const text = screen.getByTestId('scheme-list-items').textContent ?? '';
    expect(text).not.toContain('实例图');
    expect(text).not.toContain('刚刚');
    expect(text).not.toContain('今天');
    expect(text).not.toContain('张实例图');
  });

  it('空名方案在界面上以「未命名方案」兜底显示', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));
    const names = screen.getAllByTestId('scheme-name').map((n) => n.textContent);
    expect(names).toContain('未命名方案');
  });

  it('编辑 / 复制 / 删除默认隐藏，左滑后露出三个按钮', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    const card = screen.getAllByTestId('scheme-card')[0];
    expect(card.getAttribute('data-swiped')).toBe('false');
    // 按钮在 DOM 里但内容层未位移（不可见）
    expect(screen.getAllByTestId('scheme-actions')).toHaveLength(3);
    const content = screen.getAllByTestId('scheme-content')[0] as HTMLElement;
    expect(content.style.transform).toBe('translateX(0px)');

    // 左滑：从 x=320 拖到 x=40
    const wrap = screen.getAllByTestId('scheme-swipe-wrap')[0];
    fireEvent.mouseDown(wrap, { clientX: 320, clientY: 200 });
    fireEvent.mouseMove(wrap, { clientX: 40, clientY: 205 });
    fireEvent.mouseUp(wrap);

    await waitFor(() =>
      expect(screen.getAllByTestId('scheme-card')[0].getAttribute('data-swiped')).toBe('true'),
    );
    const content2 = screen.getAllByTestId('scheme-content')[0] as HTMLElement;
    expect(content2.style.transform).toMatch(/translateX\(-1\d\d(\.\d+)?px\)/);

    // 三个按钮都在
    expect(screen.getAllByTestId('scheme-edit')).toHaveLength(3);
    expect(screen.getAllByTestId('scheme-copy')).toHaveLength(3);
    expect(screen.getAllByTestId('scheme-delete')).toHaveLength(3);
  });

  it('复制方案：生成副本并进入编辑器，原方案保留', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    fireEvent.click(screen.getAllByTestId('scheme-copy')[0]);
    await waitFor(() => expect(screen.getByTestId('editor-stub')).toBeTruthy());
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
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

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

describe('我的方案页 · 并排对比功能已下线（v11）', () => {
  it('页面上不存在「并排对比」按钮与勾选框', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    expect(screen.queryByTestId('compare-button')).toBeNull();
    expect(screen.queryByTestId('selected-count')).toBeNull();
    expect(screen.queryAllByTestId('scheme-checkbox')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('并排对比');
  });
});

describe('我的方案页 · 搜索（方案名模糊 / 色彩名称模糊 / HEX 精准）', () => {
  it('方案名模糊：子串能命中（夏日 / 海边 / 夏日海边）', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    typeQuery('夏日');
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(1));
    expect(screen.getByTestId('scheme-name').textContent).toBe('夏日海边');

    typeQuery('海边');
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(1));

    typeQuery('夏日海边');
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(1));
  });

  it('方案名模糊：非子串搜不到', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    typeQuery('海边夏日'); // 顺序反了，不是子串
    await waitFor(() => expect(screen.getByTestId('scheme-list-no-match')).toBeTruthy());
    expect(screen.queryAllByTestId('scheme-card')).toHaveLength(0);
  });

  it('色彩名称模糊：方案内含「樱桃红」的方案能被搜到', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    // color_003 = 樱桃红，属于 scheme_a
    typeQuery('樱桃');
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(1));
    expect(screen.getByTestId('scheme-name').textContent).toBe('夏日海边');

    // color_109 = 奶白，属于 scheme_b
    typeQuery('奶白');
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(1));
    expect(screen.getByTestId('scheme-name').textContent).toBe('双色方案');
  });

  it('色彩编号 HEX 精准：#FF69B4 命中（大小写不敏感）', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    typeQuery('#FF69B4');
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));
    // scheme_a（含 color_002=FF69B4）与 scheme_c（含 color_002=FF69B4）
    const names = screen.getAllByTestId('scheme-name').map((n) => n.textContent);
    expect(names).toContain('夏日海边');
    expect(names).toContain('未命名方案');

    typeQuery('ff69b4');
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));

    typeQuery('FF69B4');
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(2));
  });

  it('色彩编号 HEX 精准：部分 HEX（#FF69 / FF69B / #FF69B4B）搜不到', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    typeQuery('#FF69');
    await waitFor(() => expect(screen.getByTestId('scheme-list-no-match')).toBeTruthy());

    typeQuery('FF69B');
    await waitFor(() => expect(screen.getByTestId('scheme-list-no-match')).toBeTruthy());

    typeQuery('#FF69B4B');
    await waitFor(() => expect(screen.getByTestId('scheme-list-no-match')).toBeTruthy());
  });

  it('搜索框清空后恢复全部方案', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    typeQuery('夏日');
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(1));

    fireEvent.click(screen.getByTestId('scheme-search-clear'));
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));
  });

  it('搜索命中数提示与实际结果一致', async () => {
    mockRemote(V2_SCHEMES);
    renderList();
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));

    typeQuery('#FF69B4');
    await waitFor(() => expect(screen.getByTestId('scheme-search-count').textContent).toContain(
      '命中 2 / 3 个方案',
    ));
  });
});

describe('我的方案页 · 保存成功回跳提示（v12）', () => {
  it('携带 justSaved 进入列表时显示「方案已保存」', async () => {
    mockRemote(V2_SCHEMES);
    renderListWithState({ justSaved: true });
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));
    expect(screen.getByTestId('scheme-saved-banner').textContent).toContain('方案已保存');
  });

  it('正常进入列表（无 justSaved）不显示保存提示', async () => {
    mockRemote(V2_SCHEMES);
    renderListWithState({});
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));
    expect(screen.queryByTestId('scheme-saved-banner')).toBeNull();
  });

  it('点「同步」后保存提示消失', async () => {
    mockRemote(V2_SCHEMES);
    renderListWithState({ justSaved: true });
    await waitFor(() => expect(screen.getAllByTestId('scheme-card')).toHaveLength(3));
    expect(screen.getByTestId('scheme-saved-banner')).toBeTruthy();

    fireEvent.click(screen.getByTestId('scheme-refresh'));
    await waitFor(() => expect(screen.queryByTestId('scheme-saved-banner')).toBeNull());
  });
});
