import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppProvider } from '../hooks/useApp';
import SchemeEditor from './SchemeEditor';

/**
 * v16：预览构图按容器像素尺寸算英文字号与装饰圆直径，jsdom 里 getBoundingClientRect 全是 0
 * → 构图层不会渲染。这里只给预览容器一个固定尺寸，其余元素保持原行为。
 */
const PREVIEW_BOX = { w: 390, h: 844 };
const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;

beforeAll(() => {
  Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const id = this.getAttribute?.('data-testid') ?? '';
    if (id.startsWith('editor-preview')) {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: PREVIEW_BOX.w,
        bottom: PREVIEW_BOX.h,
        width: PREVIEW_BOX.w,
        height: PREVIEW_BOX.h,
        toJSON: () => ({}),
      } as DOMRect;
    }
    return originalGetBoundingClientRect.call(this);
  };
});

afterAll(() => {
  Element.prototype.getBoundingClientRect = originalGetBoundingClientRect;
});

// jsdom 没有 PointerEvent 构造器；补一个最小实现，让 pointerdown / move / up
// 能带上 pointerId / pointerType / clientY（拖拽调序测试依赖这几个字段）。
if (typeof (window as unknown as { PointerEvent?: unknown }).PointerEvent !== 'function') {
  class PointerEventShim extends MouseEvent {
    pointerId: number;
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'mouse';
    }
  }
  (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventShim;
}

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

/**
 * v11 多选：选色面板**不再自动关闭**，一次打开可以连续点选多个色块。
 * 这里：打开面板 → 点一个色卡 → 等到色块列表里多了一项。
 */
async function openPicker() {
  fireEvent.click(screen.getByTestId('add-color-button'));
  await waitFor(() => expect(screen.getByTestId('color-picker-overlay')).toBeTruthy());
}

/** 在已打开的选色面板里点选一个色卡 */
async function pickInPicker(colorId: string) {
  const before = rowCount();
  fireEvent.click(screen.getByTestId(`color-card-${colorId}`));
  await waitFor(() => expect(rowCount()).not.toBe(before));
}

/** 打开选色面板并挑一个颜色（面板保持打开，可继续选） */
async function pick(colorId: string) {
  await openPicker();
  await pickInPicker(colorId);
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

  it('预览实时联动：主色铺底 + 英文主视觉 + 圆环/实心圆两件装饰（v16.1）', async () => {
    renderEditor();
    await pick('color_002');
    await pick('color_003');
    await pick('color_008');

    const preview = screen.getByTestId('editor-preview');
    expect(preview.style.backgroundColor).toBe('rgb(255, 105, 180)');
    // v16：三元素结构 —— 主色铺底 / 第二色承载英文 / 其余色做装饰
    // v16.1：3 色档第三色拆成两件（描边圆环 + 实心圆），所以装饰 2 件、元素 4 个
    const composition = screen.getByTestId('editor-preview-composition');
    expect(composition.getAttribute('data-decor-count')).toBe('2');
    expect(composition.getAttribute('data-element-count')).toBe('4');
    // 英文 = 第二比例色（樱桃红 #FF0000），3 色档第二色份额 30%
    const word = screen.getByTestId('editor-preview-word');
    expect(word.getAttribute('fill')).toBe('#FF0000');
    expect(Number(word.getAttribute('data-share'))).toBeCloseTo(0.3, 10);
    const subtitle = screen.getByTestId('editor-preview-subtitle');
    expect(subtitle.getAttribute('fill')).toBe('#FF0000');
    // 其余比例色（珊瑚 #FF7F50，10%）→ 拆成「描边圆环 + 实心圆」两件装饰
    const decor = screen.getByTestId('editor-preview-decor-0');
    expect(decor.getAttribute('data-decor-kind')).toBe('ring');
    expect(decor.getAttribute('data-color-hex')).toBe('#FF7F50');
    expect(Number(decor.getAttribute('data-share'))).toBeCloseTo(0.087, 10);
    const decor2 = screen.getByTestId('editor-preview-decor-1');
    expect(decor2.getAttribute('data-decor-kind')).toBe('disc');
    expect(decor2.getAttribute('data-color-hex')).toBe('#FF7F50');
    expect(Number(decor2.getAttribute('data-share'))).toBeCloseTo(0.013, 10);
    // 标注只有 HEX + 名称，没有内部编号
    const legend = screen.getByTestId('editor-preview-legend');
    expect(legend.getAttribute('data-row-count')).toBe('3');
    expect(screen.getByTestId('editor-preview-legend-hex-0').textContent).toBe('#FF69B4');
    expect(screen.getByTestId('editor-preview-legend-name-0').textContent).toBe('桃红');
    expect(screen.getByTestId('editor-preview-legend-hex-1').textContent).toBe('#FF0000');
    expect(screen.getByTestId('editor-preview-legend-name-1').textContent).toBe('樱桃红');
  });

  it('重复点同一色卡 = 取消选中（v11 多选可点可撤）', async () => {
    renderEditor();
    await pick('color_002');
    await pickInPicker('color_002');
    expect(rowCount()).toBe(0);
    expect(screen.getByTestId('editor-toast').textContent).toContain('已取消');
  });

  it('最多 5 个色块，第 6 个被拦下', async () => {
    renderEditor();
    for (const id of ['color_001', 'color_002', 'color_003', 'color_008', 'color_010']) {
      await pick(id);
    }
    fireEvent.click(screen.getByTestId('color-card-color_012'));
    await waitFor(() =>
      expect(screen.getByTestId('editor-toast').textContent).toContain('最多 5 个'),
    );
    expect(rowCount()).toBe(5);
  });

  it('拖拽调序：按住 ≡ 手柄向下拖到第 3 行，色块换位、主色随之切换（第一永远是主色）', async () => {
    renderEditor();
    await pick('color_002');
    await pick('color_003');
    await pick('color_008');

    // v12：↑↓ 按钮被拖拽取代（替换而非并存）
    expect(screen.queryByTestId('color-up-1')).toBeNull();
    expect(screen.queryByTestId('color-down-0')).toBeNull();
    expect(screen.getByTestId('drag-hint')).toBeTruthy();

    // jsdom 没有布局引擎：给三行真实的纵向位置（行高 50、行距 56）
    const rows = [0, 1, 2].map((i) => screen.getByTestId(`color-row-${i}`));
    rows.forEach((row, i) => {
      const top = i * 56;
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({
        top,
        height: 50,
        bottom: top + 50,
        left: 0,
        right: 300,
        width: 300,
        x: 0,
        y: top,
        toJSON: () => ({}),
      } as DOMRect);
    });

    const handle = screen.getByTestId('color-drag-0');
    fireEvent.pointerDown(handle, { pointerId: 7, pointerType: 'touch', clientY: 10 });
    // clientY=118 落在第 3 行的上半部分（中点 137）→ 落到索引 2
    fireEvent.pointerMove(handle, { pointerId: 7, pointerType: 'touch', clientY: 118 });
    fireEvent.pointerUp(handle, { pointerId: 7, pointerType: 'touch', clientY: 118 });

    expect(screen.getByTestId('color-row-0').getAttribute('data-color-id')).toBe('color_003');
    expect(screen.getByTestId('color-row-2').getAttribute('data-color-id')).toBe('color_002');
    expect(screen.getByTestId('editor-preview').getAttribute('data-primary-color')).toBe('color_003');
    // 主色徽标跟着第 1 行
    expect(screen.getByTestId('color-row-0').textContent).toContain('主色');
    expect(screen.getByTestId('color-row-2').textContent).not.toContain('主色');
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
    // v12：保存成功后自动退出编辑器，回到「我的方案」列表
    await waitFor(() => expect(screen.getByTestId('list-stub')).toBeTruthy(), { timeout: 2000 });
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

describe('v11 多选选色流程', () => {
  it('面板一次打开可连续点选多个色块，按点选顺序入方案，面板不自动关闭', async () => {
    renderEditor();
    await openPicker();

    // 面板给出多选提示
    expect(screen.getByTestId('color-picker-multi-hint').textContent).toContain('多选模式');

    // 连续点 3 个（面板全程保持打开）
    await pickInPicker('color_003');
    expect(screen.getByTestId('color-picker-overlay')).toBeTruthy();
    await pickInPicker('color_002');
    expect(screen.getByTestId('color-picker-overlay')).toBeTruthy();
    await pickInPicker('color_008');
    expect(screen.getByTestId('color-picker-overlay')).toBeTruthy();

    // 顺序 = 点选顺序（不是色卡库顺序）
    expect(screen.getByTestId('color-row-0').getAttribute('data-color-id')).toBe('color_003');
    expect(screen.getByTestId('color-row-1').getAttribute('data-color-id')).toBe('color_002');
    expect(screen.getByTestId('color-row-2').getAttribute('data-color-id')).toBe('color_008');
    // 第 1 个是主色
    expect(screen.getByTestId('color-row-0').textContent).toContain('主色');
  });

  it('色卡上标出点选序号（1/2/3），已选色卡 aria-pressed=true', async () => {
    renderEditor();
    await openPicker();
    await pickInPicker('color_003');
    await pickInPicker('color_002');

    expect(screen.getByTestId('color-card-order-color_003').textContent).toBe('1');
    expect(screen.getByTestId('color-card-order-color_002').textContent).toBe('2');
    expect(screen.getByTestId('color-card-color_003').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('color-card-color_002').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('color-card-color_008').getAttribute('aria-pressed')).toBe('false');
  });

  it('底部提示条显示已选数量与主色规则，「完成」按钮关闭面板', async () => {
    renderEditor();
    await openPicker();
    await pickInPicker('color_002');
    await pickInPicker('color_003');

    const footer = screen.getByTestId('color-picker-footer');
    expect(footer.textContent).toContain('已选 2 / 5 个色块');
    expect(footer.textContent).toContain('第 1 个为主色');

    fireEvent.click(screen.getByTestId('color-picker-done'));
    await waitFor(() => expect(screen.queryByTestId('color-picker-overlay')).toBeNull());
  });

  it('选中状态会实时回写到编辑页的色块列表与预览', async () => {
    renderEditor();
    await openPicker();
    await pickInPicker('color_002');
    await pickInPicker('color_003');

    expect(rowCount()).toBe(2);
    expect(screen.getByTestId('editor-preview').getAttribute('data-primary-color')).toBe(
      'color_002',
    );
    // v16：2 色 = 主色铺底 + 英文（没有装饰圆）
    expect(
      screen
        .getByTestId('editor-preview-composition')
        .querySelectorAll('[data-testid^="editor-preview-decor-"]'),
    ).toHaveLength(0);
    expect(screen.getByTestId('editor-preview-word')).toBeTruthy();
  });
});

describe('v11 方案名称：默认置空 + 界面兜底', () => {
  it('进入新建页时名称输入框是空的（不再预填「未命名方案+日期」）', () => {
    renderEditor();
    const input = screen.getByTestId('scheme-name-input') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.value).not.toContain('未命名方案');
  });

  it('保存时名称仍为空 → 写入远端的 name 是空字符串', async () => {
    const fetchMock = vi.fn();
    fetchMock.mockResolvedValueOnce(okJson({}));
    fetchMock.mockResolvedValueOnce(
      okJson({ sha: 'sha_1', content: b64utf8('[]'), encoding: 'base64' }),
    );
    fetchMock.mockResolvedValueOnce(okJson({ content: { sha: 'sha_2' } }));
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    await pick('color_002');
    await pick('color_003');
    fireEvent.click(screen.getByTestId('scheme-save'));
    await waitFor(() =>
      expect(screen.getByTestId('editor-toast').textContent).toContain('已保存'),
    );

    const putCall = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'PUT',
    );
    const body = JSON.parse((putCall![1] as RequestInit).body as string) as { content: string };
    const decoded = new TextDecoder('utf-8').decode(
      Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0)),
    );
    const saved = JSON.parse(decoded);
    expect(saved[0].name).toBe('');
    // v12：保存成功后自动退出编辑器，回到「我的方案」列表
    await waitFor(() => expect(screen.getByTestId('list-stub')).toBeTruthy(), { timeout: 2000 });
  });

  it('填写了名称就按填写值保存', async () => {
    const fetchMock = vi.fn();
    fetchMock.mockResolvedValueOnce(okJson({}));
    fetchMock.mockResolvedValueOnce(
      okJson({ sha: 'sha_1', content: b64utf8('[]'), encoding: 'base64' }),
    );
    fetchMock.mockResolvedValueOnce(okJson({ content: { sha: 'sha_2' } }));
    vi.stubGlobal('fetch', fetchMock);

    renderEditor();
    const input = screen.getByTestId('scheme-name-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '秋冬大地色' } });
    await pick('color_002');
    await pick('color_003');
    fireEvent.click(screen.getByTestId('scheme-save'));
    await waitFor(() =>
      expect(screen.getByTestId('editor-toast').textContent).toContain('已保存'),
    );

    const putCall = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'PUT',
    );
    const body = JSON.parse((putCall![1] as RequestInit).body as string) as { content: string };
    const decoded = new TextDecoder('utf-8').decode(
      Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0)),
    );
    const saved = JSON.parse(decoded);
    expect(saved[0].name).toBe('秋冬大地色');
    // v12：保存成功后自动退出编辑器，回到「我的方案」列表
    await waitFor(() => expect(screen.getByTestId('list-stub')).toBeTruthy(), { timeout: 2000 });
  });
});
