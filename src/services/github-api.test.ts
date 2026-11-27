import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GithubError, fetchSchemes, putSchemes, verifyToken, saveSchemes } from './github-api';
import type { ColorScheme } from '../types';

const TOKEN = 'github_pat_TESTTOKEN';
const REPO = 'owner/data';
const BRANCH = 'main';

function b64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const SAMPLE: ColorScheme[] = [
  {
    schemeId: 'scheme_20261127_001',
    name: '樱花粉方案',
    styleId: 'polo_sweater',
    assignments: { collar: 'color_001', body: 'color_002', sleeve: 'color_002' },
    createdAt: '2026-11-27T14:08:00.000Z',
    updatedAt: '2026-11-27T14:08:00.000Z',
    notes: '',
  },
];

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GitHub Contents API 封装', () => {
  it('verifyToken 请求 /user 并返回登录名', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ login: 'alice' }),
    });
    const res = await verifyToken(TOKEN);
    expect(res.login).toBe('alice');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://api.github.com/user');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('所有请求都绕过浏览器 HTTP 缓存（cache: no-store），避免读到过期 sha 误报 409 冲突', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ login: 'alice' }) });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sha: 's1', content: btoa('[]'), encoding: 'base64' }),
    });
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ content: { sha: 's2' } }) });

    await verifyToken(TOKEN);
    await fetchSchemes(TOKEN, REPO, BRANCH);
    await putSchemes(TOKEN, REPO, BRANCH, SAMPLE, 's1');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const call of fetchMock.mock.calls) {
      expect((call[1] as RequestInit).cache).toBe('no-store');
    }
  });

  it('401 抛出带可读中文提示的 GithubError', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Bad credentials' }),
    });
    await expect(verifyToken(TOKEN)).rejects.toThrow(/令牌无效/);
  });

  it('403 抛出权限提示', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ message: 'Forbidden' }),
    });
    await expect(verifyToken(TOKEN)).rejects.toThrow(/权限/);
  });

  it('fetchSchemes 正确解码 base64（含中文方案名）', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        sha: 'abc123',
        content: b64(JSON.stringify(SAMPLE)),
        encoding: 'base64',
      }),
    });
    const { schemes, sha } = await fetchSchemes(TOKEN, REPO, BRANCH);
    expect(sha).toBe('abc123');
    expect(schemes).toHaveLength(1);
    expect(schemes[0].name).toBe('樱花粉方案');
  });

  it('fetchSchemes 的 URL 带 ref=分支 参数', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sha: 's', content: b64('[]'), encoding: 'base64' }),
    });
    await fetchSchemes(TOKEN, REPO, 'dev');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/contents/data/schemes.json?ref=dev');
  });

  it('putSchemes 发送 base64 content 与 sha', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ content: { sha: 'newsha' } }),
    });
    const { sha } = await putSchemes(TOKEN, REPO, BRANCH, SAMPLE, 'oldsha');
    expect(sha).toBe('newsha');
    const init = fetchMock.mock.calls[0][1];
    const body = JSON.parse(init.body as string);
    expect(body.sha).toBe('oldsha');
    expect(body.branch).toBe(BRANCH);
    // base64 解码需按 UTF-8 处理（方案名含中文）
    const decoded = new TextDecoder('utf-8').decode(
      Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0)),
    );
    expect(decoded).toBe(JSON.stringify(SAMPLE, null, 2));
  });

  it('409 冲突抛出 GithubError(409)', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ message: 'is at ... but expected ...' }),
    });
    await expect(putSchemes(TOKEN, REPO, BRANCH, SAMPLE, 'oldsha')).rejects.toBeInstanceOf(
      GithubError,
    );
    await expect(
      putSchemes(TOKEN, REPO, BRANCH, SAMPLE, 'oldsha'),
    ).rejects.toThrow(/冲突/);
  });

  it('422 时重新取 sha 并重试一次（saveSchemes）', async () => {
    // 第 1 次 PUT → 422
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({ message: 'sha is required' }),
    });
    // 第 2 次 GET → 返回最新 sha
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sha: 'freshsha', content: b64('[]'), encoding: 'base64' }),
    });
    // 第 3 次 PUT → 成功
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ content: { sha: 'finalsha' } }),
    });

    const res = await saveSchemes(TOKEN, REPO, BRANCH, SAMPLE, 'oldsha');
    expect(res.sha).toBe('finalsha');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('网络异常时保留原始错误（不吞异常）', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(fetchSchemes(TOKEN, REPO, BRANCH)).rejects.toThrow('Failed to fetch');
  });
});
