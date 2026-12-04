import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  INSTANCE_MAX_BYTES,
  INSTANCE_MAX_EDGE,
  clearInstanceUrlCache,
  compressImage,
  deleteInstance,
  getInstanceObjectUrl,
  instancePath,
  scaleDimensions,
  uploadInstance,
} from './instances';

const TOKEN = 'github_pat_TESTTOKEN';
const REPO = 'owner/data';
const BRANCH = 'main';

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearInstanceUrlCache();
});

function textFile(name: string, bytes = 10): File {
  return new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' });
}

function okJson(body: unknown, status = 200) {
  return { ok: true, status, json: async () => body };
}

describe('实例图尺寸与路径', () => {
  it('长边超过 1600 时等比缩放，长边正好 1600', () => {
    expect(scaleDimensions(3000, 2000)).toEqual({ width: 1600, height: 1067 });
    expect(scaleDimensions(1200, 3000)).toEqual({ width: 640, height: 1600 });
  });

  it('长边不超过 1600 时保持原尺寸', () => {
    expect(scaleDimensions(1600, 900)).toEqual({ width: 1600, height: 900 });
    expect(scaleDimensions(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('非法尺寸返回 0', () => {
    expect(scaleDimensions(0, 100)).toEqual({ width: 0, height: 0 });
  });

  it('路径固定为 data/instances/<schemeId>/<序号>.jpg', () => {
    expect(instancePath('scheme_20261204_101010_abcd', 1)).toBe(
      'data/instances/scheme_20261204_101010_abcd/1.jpg',
    );
  });
});

describe('客户端压缩（长边≤1600 / JPEG 0.8 起 / 每张≤1MB）', () => {
  function stubCanvas(opts: { size: number | ((call: number) => number) }) {
    const ctx = {
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
    let call = 0;
    const qualities: Array<number | undefined> = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      ((cb: BlobCallback, _type?: string, quality?: number) => {
        qualities.push(quality);
        const size = typeof opts.size === 'function' ? opts.size(call) : opts.size;
        call += 1;
        cb(new Blob([new Uint8Array(size)], { type: 'image/jpeg' }));
      }) as typeof HTMLCanvasElement.prototype.toBlob,
    );
    return { ctx, qualities };
  }

  it('正常情况：3000x2000 压成 1600x1067，首轮质量 0.8，白底铺底', async () => {
    const bitmap = { width: 3000, height: 2000, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
    const { ctx, qualities } = stubCanvas({ size: 200 * 1024 });

    const result = await compressImage(textFile('big.jpg'));

    expect(result.width).toBe(1600);
    expect(result.height).toBe(1067);
    expect(result.blob.type).toBe('image/jpeg');
    expect(qualities[0]).toBe(0.8);
    // 透明区会变黑 → 必须先铺白底
    expect(ctx.fillStyle).toBe('#FFFFFF');
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1600, 1067);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it('超过 1MB 时逐级降质量（0.8 → 0.7 …），直到达标', async () => {
    const bitmap = { width: 1600, height: 1200, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
    // 前两轮超限（1.5MB），第三轮达标
    const { qualities } = stubCanvas({
      size: (call) => (call < 2 ? 1.5 * 1024 * 1024 : 500 * 1024),
    });

    const result = await compressImage(textFile('photo.jpg'));

    expect(result.blob.size).toBeLessThanOrEqual(INSTANCE_MAX_BYTES);
    expect(qualities[0]).toBe(0.8);
    expect(qualities[1]).toBeCloseTo(0.7);
    expect(qualities[2]).toBeCloseTo(0.6);
  });

  it('始终超限时给出可读错误，而不是上传超大文件', async () => {
    const bitmap = { width: 1600, height: 1200, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
    stubCanvas({ size: 2 * 1024 * 1024 });

    await expect(compressImage(textFile('huge.jpg'))).rejects.toThrow(/超过 .*KB/);
  });

  it('长边上限按 1600（常量对外可见）', () => {
    expect(INSTANCE_MAX_EDGE).toBe(1600);
    expect(INSTANCE_MAX_BYTES).toBe(1024 * 1024);
  });
});

describe('实例图上传 / 删除（mock Contents API）', () => {
  it('上传：先 PUT 图片文件本身，路径与内容正确', async () => {
    fetchMock.mockResolvedValueOnce(okJson({ content: { sha: 'blobsha' } }));
    const blob = new Blob([new Uint8Array([9, 8, 7])], { type: 'image/jpeg' });

    const res = await uploadInstance(
      TOKEN,
      REPO,
      BRANCH,
      'data/instances/scheme_x/1.jpg',
      blob,
    );

    expect(res.sha).toBe('blobsha');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      'https://api.github.com/repos/owner/data/contents/data/instances/scheme_x/1.jpg',
    );
    expect((init as RequestInit).method).toBe('PUT');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.branch).toBe(BRANCH);
    // 新建文件不能带 sha
    expect(body.sha).toBeUndefined();
    expect(body.message).toContain('上传方案实例图');
    // base64 解码回来是原始字节
    const bin = atob(body.content);
    expect(Array.from(bin, (c) => c.charCodeAt(0))).toEqual([9, 8, 7]);
  });

  it('删除：先取 sha 再 DELETE（Contents API 的 DELETE 必须带 sha）', async () => {
    fetchMock.mockResolvedValueOnce(okJson({ sha: 'fileblob', size: 1234 }));
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) });

    await deleteInstance(TOKEN, REPO, BRANCH, 'data/instances/scheme_x/1.jpg');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [delUrl, delInit] = fetchMock.mock.calls[1];
    expect((delInit as RequestInit).method).toBe('DELETE');
    const body = JSON.parse((delInit as RequestInit).body as string);
    expect(body.sha).toBe('fileblob');
    expect(body.branch).toBe(BRANCH);
    expect(String(delUrl)).toContain('/contents/data/instances/scheme_x/1.jpg');
  });

  it('删除一个已不存在的文件视为成功（404 → 不再 DELETE）', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ message: 'Not Found' }),
    });

    await expect(
      deleteInstance(TOKEN, REPO, BRANCH, 'data/instances/scheme_x/9.jpg'),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('私有仓实例图展示（bytes → blob URL）', () => {
  function stubObjectUrl() {
    let n = 0;
    const create = vi.fn(() => `blob:mock-${n++}`);
    const revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { writable: true, configurable: true, value: create });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, configurable: true, value: revoke });
    return { create, revoke };
  }

  it('经 Contents API 取字节并转 object URL，第二次命中缓存不再请求', async () => {
    const { create } = stubObjectUrl();
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      headers: { get: () => '"etag-1"' },
    });

    const first = await getInstanceObjectUrl(TOKEN, REPO, BRANCH, 'data/instances/s/1.jpg');
    const second = await getInstanceObjectUrl(TOKEN, REPO, BRANCH, 'data/instances/s/1.jpg');

    expect(first).toBe(second);
    expect(create).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>).Accept).toBe('application/vnd.github.raw');
    expect(init.cache).toBe('no-store');
  });

  it('clearInstanceUrlCache 释放所有 blob URL', async () => {
    const { revoke } = stubObjectUrl();
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1]).buffer,
      headers: { get: () => '"e"' },
    });
    await getInstanceObjectUrl(TOKEN, REPO, BRANCH, 'data/instances/s/2.jpg');

    clearInstanceUrlCache();
    expect(revoke).toHaveBeenCalledTimes(1);
  });
});
