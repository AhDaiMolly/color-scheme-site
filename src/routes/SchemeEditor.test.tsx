import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppProvider } from '../hooks/useApp';
import SchemeEditor from './SchemeEditor';

function rowCount(): number {
  return document.querySelectorAll('[data-testid^="color-row-"]').length;
}

function imageCount(): number {
  return document.querySelectorAll('[data-testid^="instance-image-"]').length;
}

function b64utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function okJson(body: unknown, status = 200) {
  return { ok: true, status, json: async () => body };
}

function renderEditor() {
  return render(
    <AppProvider>
      <MemoryRouter initialEntries={['/editor/new']}>
        <Routes>
          <Route path="/editor/:schemeId" element={<SchemeEditor />} />
          <Route path="/schemes" element={<div data-testid="list-stub">列表</div>} />
        </Routes>
      </MemoryRouter>
    </AppProvider>,
  );
}

/** 打开选色面板并挑一个颜色 */
async function pick(colorId: string) {
  fireEvent.click(screen.getByTestId('add-color-button'));
  await waitFor(() => expect(screen.getByTestId('color-picker-overlay')).toBeTruthy());
  fireEvent.click(screen.getByTestId(`color-card-${colorId}`));
  await waitFor(() => expect(screen.queryByTestId('color-picker-overlay')).toBeNull());
}

function stubImagePipeline() {
  const bitmap = { width: 1200, height: 900, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillStyle: '',
    fillRect: vi.fn(),
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
    ((cb: BlobCallback) => {
      cb(new Blob([new Uint8Array(1024)], { type: 'image/jpeg' }));
    }) as typeof HTMLCanvasElement.prototype.toBlob,
  );
  Object.defineProperty(URL, 'createObjectURL', {
    writable: true,
    configurable: true,
    value: vi.fn(() => 'blob:local-instance'),
  });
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

describe('新增方案：2~5 个色块，第 1 个是主色', () => {
  it('进入新建页默认空色板，预览提示未选色', () => {
    renderEditor();
    expect(screen.getByTestId('color-list-empty')).toBeTruthy();
    expect(screen.getByTestId('editor-preview').getAttribute('data-color-count')).toBe('0');
    expect(screen.getByTestId('scheme-editor-page').textContent).toContain(
      '第 1 个色块即主色',
    );
  });

  it('依次选 3 个颜色：色块顺序 = 选择顺序，第 1 个带「主色」标识', async () => {
    renderEditor();
    await pick('color_002');
    await pick('color_003');
    await pick('color_008');

    expect(screen.getByTestId('color-row-0').getAttribute('data-color-id')).toBe('color_002');
    expect(screen.getByTestId('color-row-1').getAttribute('data-color-id')).toBe('color_003');
    expect(screen.getByTestId('color-row-2').getAttribute('data-color-id')).toBe('color_008');
    expect(screen.getByTestId('color-row-0').textContent).toContain('主色');
    expect(screen.getByTestId('color-row-1').textContent).not.toContain('主色');
  });

  it('预览实时联动：主色铺底 + 辅色右侧小方块', async () => {
    renderEditor();
    await pick('color_002');
    await pick('color_003');
    await pick('color_008');

    const preview = screen.getByTestId('editor-preview');
    expect(preview.style.backgroundColor).toBe('rgb(255, 105, 180)');
    expect(screen.getByTestId('editor-preview-rail')).toBeTruthy();
    expect(
      screen
        .getByTestId('editor-preview-rail')
        .querySelectorAll('[data-testid^="editor-preview-swatch-"]'),
    ).toHaveLength(2);
    // 编号标注
    expect(screen.getByTestId('editor-preview-primary-number').textContent).toBe('002');
    expect(screen.getByTestId('editor-preview-label-0').textContent).toContain('003');
  });

  it('重复选同一色卡会被拒绝并提示位置', async () => {
    renderEditor();
    await pick('color_002');
    await pick('color_002');
    expect(rowCount()).toBe(1);
    expect(screen.getByTestId('editor-toast').textContent).toContain('已在第 1 位');
  });

  it('最多 5 个色块，第 6 个被拦下', async () => {
    renderEditor();
    for (const id of ['color_001', 'color_002', 'color_003', 'color_008', 'color_010']) {
      await pick(id);
    }
    await pick('color_012');
    expect(rowCount()).toBe(5);
    expect(screen.getByTestId('editor-toast').textContent).toContain('最多 5 个');
  });

  it('上移 / 下移改变顺序，主色随之切换（第一永远是主色）', async () => {
    renderEditor();
    await pick('color_002');
    await pick('color_003');

    fireEvent.click(screen.getByTestId('color-up-1'));
    expect(screen.getByTestId('color-row-0').getAttribute('data-color-id')).toBe('color_003');
    expect(screen.getByTestId('color-row-1').getAttribute('data-color-id')).toBe('color_002');
    expect(screen.getByTestId('editor-preview').getAttribute('data-primary-color')).toBe(
      'color_003',
    );
    // 第 1 位不能再上移
    expect((screen.getByTestId('color-up-0') as HTMLButtonElement).disabled).toBe(true);
  });

  it('移除第 1 个色块后，原第 2 个自动成为主色', async () => {
    renderEditor();
    await pick('color_002');
    await pick('color_003');

    fireEvent.click(screen.getByTestId('color-remove-0'));
    expect(screen.getByTestId('color-row-0').getAttribute('data-color-id')).toBe('color_003');
    expect(screen.getByTestId('color-row-0').textContent).toContain('主色');
  });
});

describe('保存方案', () => {
  it('少于 2 个颜色时拦截并提示，不发任何请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderEditor();
    await pick('color_001');

    fireEvent.click(screen.getByTestId('scheme-save'));
    await waitFor(() =>
      expect(screen.getByTestId('editor-toast').textContent).toContain('2~5 个色块'),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('3 个颜色时写入远端：colors 顺序保持、schemaVersion=2、instances 为空', async () => {
    const fetchMock = vi.fn();
    fetchMock.mockResolvedValueOnce(okJson({})); // 文件存在判断
    fetchMock.mockResolvedValueOnce(
      okJson({ sha: 'sha_1', content: b64utf8('[]'), encoding: 'base64' }),
    );
    fetchMock.mockResolvedValueOnce(okJson({ content: { sha: 'sha_2' } }));
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    await pick('color_002');
    await pick('color_003');
    await pick('color_008');
    fireEvent.click(screen.getByTestId('scheme-save'));

    await waitFor(() =>
      expect(screen.getByTestId('editor-toast').textContent).toContain('已保存'),
    );

    const putCall = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'PUT',
    );
    expect(putCall).toBeTruthy();
    const body = JSON.parse((putCall![1] as RequestInit).body as string) as {
      content: string;
      sha: string;
    };
    const decoded = new TextDecoder('utf-8').decode(
      Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0)),
    );
    const saved = JSON.parse(decoded);
    expect(saved).toHaveLength(1);
    expect(saved[0].colors).toEqual(['color_002', 'color_003', 'color_008']);
    expect(saved[0].schemaVersion).toBe(2);
    expect(saved[0].instances).toEqual([]);
    expect(saved[0].schemeId).toMatch(/^scheme_\d{8}_\d{6}_[a-z0-9]+$/);
    // 乐观锁基线
    expect(body.sha).toBe('sha_1');
  });
});

describe('方案实例图（多张上传 / 大图 / 删除）', () => {
  it('上传一张图片：先传文件到 data/instances/<schemeId>/1.jpg，再进图库', async () => {
    stubImagePipeline();
    const fetchMock = vi.fn();
    fetchMock.mockResolvedValueOnce(okJson({ content: { sha: 'img_sha' } }));
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    const input = screen.getByTestId('instance-file-input');
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array(2048)], '实例.jpg', { type: 'image/jpeg' })] },
    });

    await waitFor(() => expect(screen.getByTestId('instance-gallery')).toBeTruthy());
    expect(imageCount()).toBe(1);
    expect(screen.getByTestId('instance-image-0').getAttribute('src')).toBe('blob:local-instance');
    expect(screen.getByTestId('editor-toast').textContent).toContain('已上传 1 张');

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(
      /^https:\/\/api\.github\.com\/repos\/owner\/color-scheme-data\/contents\/data\/instances\/scheme_\d{8}_\d{6}_[a-z0-9]+\/1\.jpg$/,
    );
    expect((init as RequestInit).method).toBe('PUT');
  });

  it('连续上传两张：序号递增为 2.jpg，图库出现两张', async () => {
    stubImagePipeline();
    const fetchMock = vi.fn();
    fetchMock.mockResolvedValue(okJson({ content: { sha: 'img_sha' } }));
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    const input = screen.getByTestId('instance-file-input');
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array(1024)], 'a.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => expect(imageCount()).toBe(1));

    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array(1024)], 'b.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => expect(imageCount()).toBe(2));

    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls[1]).toMatch(/\/2\.jpg$/);
  });

  it('上传失败时给出错误提示，不会假装成功', async () => {
    stubImagePipeline();
    const fetchMock = vi.fn();
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ message: 'Forbidden' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    fireEvent.change(screen.getByTestId('instance-file-input'), {
      target: { files: [new File([new Uint8Array(1024)], 'x.jpg', { type: 'image/jpeg' })] },
    });

    await waitFor(() =>
      expect(screen.getByTestId('editor-toast').textContent).toContain('实例图上传失败'),
    );
    expect(screen.queryByTestId('instance-gallery')).toBeNull();
  });

  it('点击实例图可看大图（复用 ImageViewer）', async () => {
    stubImagePipeline();
    const fetchMock = vi.fn();
    fetchMock.mockResolvedValueOnce(okJson({ content: { sha: 'img_sha' } }));
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    fireEvent.change(screen.getByTestId('instance-file-input'), {
      target: { files: [new File([new Uint8Array(1024)], 'x.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => expect(screen.getByTestId('instance-open-0')).toBeTruthy());

    fireEvent.click(screen.getByTestId('instance-open-0'));
    await waitFor(() => expect(screen.getByTestId('instance-image-large')).toBeTruthy());
    expect(screen.getByTestId('instance-image-large').getAttribute('src')).toBe(
      'blob:local-instance',
    );
  });

  it('删除实例图：同步删数据仓文件，图库回到空态', async () => {
    stubImagePipeline();
    const fetchMock = vi.fn();
    // 1) 上传
    fetchMock.mockResolvedValueOnce(okJson({ content: { sha: 'img_sha' } }));
    // 2) 删除：先取文件 sha
    fetchMock.mockResolvedValueOnce(okJson({ sha: 'file_sha', size: 1024 }));
    // 3) 删除：DELETE
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    fireEvent.change(screen.getByTestId('instance-file-input'), {
      target: { files: [new File([new Uint8Array(1024)], 'x.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => expect(imageCount()).toBe(1));

    fireEvent.click(screen.getByTestId('instance-delete-0'));
    await waitFor(() => expect(screen.getByTestId('instance-gallery-empty')).toBeTruthy());
    expect(screen.getByTestId('editor-toast').textContent).toContain('实例图已删除');

    const del = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'DELETE',
    );
    expect(del).toBeTruthy();
    const delBody = JSON.parse((del![1] as RequestInit).body as string);
    expect(delBody.sha).toBe('file_sha');
  });
});
