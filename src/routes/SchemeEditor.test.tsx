import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppProvider } from '../hooks/useApp';
import SchemeEditor from './SchemeEditor';
import { loadConfig } from '../services/storage';

/** UTF-8 安全的 base64 编码（btoa 不支持中文，必须先转字节） */
function b64utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function renderEditor() {
  return render(
    <AppProvider>
      <MemoryRouter initialEntries={['/editor/new/polo_sweater']}>
        <Routes>
          <Route path="/editor/:schemeId/:styleId" element={<SchemeEditor />} />
        </Routes>
      </MemoryRouter>
    </AppProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  localStorage.setItem('cs.github.token', 'github_pat_TEST');
  localStorage.setItem('cs.github.repo', 'owner/data');
  localStorage.setItem('cs.github.branch', 'main');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('配色编辑页（AC-S4 / AC-P1）', () => {
  it('展示 SVG 预览与 5 个色块行', () => {
    renderEditor();
    expect(screen.getByTestId('polo-sweater-svg')).toBeTruthy();
    for (const b of ['collar', 'body', 'sleeve', 'hem_rib', 'cuff_rib']) {
      expect(screen.getByTestId(`block-row-${b}`)).toBeTruthy();
    }
  });

  it('点击色块打开选色面板，选择后 SVG 实时换色（AC-P1）', async () => {
    renderEditor();
    const svg = screen.getByTestId('polo-sweater-svg');
    const body = svg.querySelector('[data-testid="hit-polo-body"]') as SVGPathElement;
    expect(body).toBeTruthy();
    // 未填色：衣身用实拍图里这块裁片的本色（米白），不是纯白底版
    const bodyTex = svg.querySelector('[data-testid="block-polo-body"]') as HTMLElement;
    expect((bodyTex.getAttribute('data-color') || '')).toMatch(/^#[0-9A-F]{6}$/i);
    expect((bodyTex.getAttribute('data-color') || '').toUpperCase()).not.toBe('#FFFFFF');

    fireEvent.click(body);
    await waitFor(() => expect(screen.getByTestId('color-picker-overlay')).toBeTruthy());

    // 在面板里选中「樱花粉」color_001
    fireEvent.click(screen.getByTestId('color-card-color_001'));

    await waitFor(() => {
      const body2 = screen.getByTestId('polo-sweater-svg').querySelector(
        '[data-testid="block-polo-body"]',
      ) as HTMLElement;
      expect((body2.getAttribute('data-color') || '').toUpperCase()).toBe('#FFB6C1');
    });
  });

  it('必填色块未选色时保存被拦截并给出提示（AC-S4）', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderEditor();
    fireEvent.click(screen.getByTestId('scheme-save'));
    await waitFor(() => {
      expect(screen.getByTestId('editor-toast').textContent).toContain('必选');
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('必填色块齐全时保存成功并写入远端（AC-P2）', async () => {
    const fetchMock = vi.fn();
    // 1) GET 判断远端文件是否存在
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sha: 'oldsha', content: btoa('[]'), encoding: 'base64' }),
    });
    // 2) GET 取远端现有内容与 sha
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sha: 'oldsha', content: btoa('[]'), encoding: 'base64' }),
    });
    // 3) PUT 写回
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ content: { sha: 'newsha' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    // 依次为 3 个必填色块选色
    for (const blockId of ['collar', 'body', 'sleeve']) {
      const svg = screen.getByTestId('polo-sweater-svg');
      const path = svg.querySelector(`[data-testid="hit-${blockId === 'collar' ? 'polo-collar' : blockId === 'body' ? 'polo-body' : 'polo-sleeve-left'}"]`) as SVGPathElement;
      fireEvent.click(path);
      await waitFor(() => expect(screen.getByTestId('color-picker-overlay')).toBeTruthy());
      fireEvent.click(screen.getByTestId('color-card-color_002'));
      await waitFor(() => expect(screen.queryByTestId('color-picker-overlay')).toBeNull());
    }

    fireEvent.click(screen.getByTestId('scheme-save'));
    await waitFor(() => {
      expect(screen.getByTestId('editor-toast').textContent).toContain('已保存');
    });

    // PUT 请求体应含 schemes 数组
    const putCall = fetchMock.mock.calls.find((c) => c[1]?.method === 'PUT');
    expect(putCall).toBeTruthy();
    const body = JSON.parse((putCall![1] as RequestInit).body as string);
    const decoded = JSON.parse(
      new TextDecoder('utf-8').decode(
        Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0)),
      ),
    );
    expect(decoded).toHaveLength(1);
    expect(decoded[0].assignments.collar).toBe('color_002');
  });

  it('会话内没有远端状态时，保存先拉取远端并连同远端已有方案一起提交（不会覆盖丢失）', async () => {
    const remoteScheme = {
      schemeId: 'scheme_remote_001',
      name: '远端已有方案',
      styleId: 'polo_sweater',
      assignments: { collar: 'color_003', body: 'color_003', sleeve: 'color_003' },
      createdAt: '2026-11-26T10:00:00.000Z',
      updatedAt: '2026-11-26T10:00:00.000Z',
      notes: '',
    };
    const fetchMock = vi.fn();
    // 1) GET 文件是否存在
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ sha: 'remotesha' }) });
    // 2) GET 远端内容与 sha
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        sha: 'remotesha',
        content: b64utf8(JSON.stringify([remoteScheme])),
        encoding: 'base64',
      }),
    });
    // 3) PUT 写回
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ content: { sha: 'newsha' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    for (const blockId of ['collar', 'body', 'sleeve']) {
      const svg = screen.getByTestId('polo-sweater-svg');
      const path = svg.querySelector(
        `[data-testid="hit-${blockId === 'collar' ? 'polo-collar' : blockId === 'body' ? 'polo-body' : 'polo-sleeve-left'}"]`,
      ) as SVGPathElement;
      fireEvent.click(path);
      await waitFor(() => expect(screen.getByTestId('color-picker-overlay')).toBeTruthy());
      fireEvent.click(screen.getByTestId('color-card-color_002'));
      await waitFor(() => expect(screen.queryByTestId('color-picker-overlay')).toBeNull());
    }

    fireEvent.click(screen.getByTestId('scheme-save'));
    await waitFor(() => {
      expect(screen.getByTestId('editor-toast').textContent).toContain('已保存');
    });

    const putCall = fetchMock.mock.calls.find((c) => c[1]?.method === 'PUT');
    expect(putCall).toBeTruthy();
    const body = JSON.parse((putCall![1] as RequestInit).body as string);
    const decoded = JSON.parse(
      new TextDecoder('utf-8').decode(Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0))),
    );
    // 远端已有方案必须一起提交，不能被本次新建覆盖掉
    expect(decoded).toHaveLength(2);
    expect(decoded.map((s: { schemeId: string }) => s.schemeId)).toContain('scheme_remote_001');
    // 且必须用刚拉到的远端 sha 做乐观锁
    expect(body.sha).toBe('remotesha');
  });

  it('未配置 GitHub 时保存给出可读提示', async () => {
    window.localStorage.clear();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderEditor();
    for (const blockId of ['collar', 'body', 'sleeve']) {
      const svg = screen.getByTestId('polo-sweater-svg');
      const path = svg.querySelector(`[data-testid="hit-${blockId === 'collar' ? 'polo-collar' : blockId === 'body' ? 'polo-body' : 'polo-sleeve-left'}"]`) as SVGPathElement;
      fireEvent.click(path);
      await waitFor(() => expect(screen.getByTestId('color-picker-overlay')).toBeTruthy());
      fireEvent.click(screen.getByTestId('color-card-color_002'));
      await waitFor(() => expect(screen.queryByTestId('color-picker-overlay')).toBeNull());
    }
    fireEvent.click(screen.getByTestId('scheme-save'));
    await waitFor(() => {
      expect(screen.getByTestId('editor-toast').textContent).toContain('设置页');
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('点「看大图」按钮弹出大图，可关闭', async () => {
    renderEditor();
    expect(screen.queryByTestId('image-viewer-overlay')).toBeNull();

    fireEvent.click(screen.getByTestId('editor-expand-preview'));
    await waitFor(() => expect(screen.getByTestId('image-viewer-overlay')).toBeTruthy());
    expect(screen.getByTestId('polo-sweater-svg-large')).toBeTruthy();

    fireEvent.click(screen.getByTestId('image-viewer-close'));
    await waitFor(() => expect(screen.queryByTestId('image-viewer-overlay')).toBeNull());
  });

  it('点色块只开选色面板，不会误开大图', async () => {
    renderEditor();
    const svg = screen.getByTestId('polo-sweater-svg');
    const body = svg.querySelector('[data-testid="hit-polo-body"]') as SVGPathElement;
    fireEvent.click(body);
    await waitFor(() => expect(screen.getByTestId('color-picker-overlay')).toBeTruthy());
    // 大图没有被顺带打开
    expect(screen.queryByTestId('image-viewer-overlay')).toBeNull();
  });

  it('样式图上不再有粉色描边（选中色块也不描边）', async () => {
    renderEditor();
    const svg = screen.getByTestId('polo-sweater-svg');
    // 选中衣身
    const body = svg.querySelector('[data-testid="hit-polo-body"]') as SVGPathElement;
    fireEvent.click(body);
    await waitFor(() => expect(screen.getByTestId('color-picker-overlay')).toBeTruthy());

    const after = screen.getByTestId('polo-sweater-svg');
    expect(after.querySelector('[data-testid^="stroke-polo-"]')).toBeNull();
    expect(after.innerHTML).not.toContain('#FF1493');
    expect(after.innerHTML).not.toContain('#FF69B4');
  });
});
