import type { ColorScheme, GitHubFileResponse } from '../types';

const API_BASE = 'https://api.github.com';
const SCHEMES_PATH = 'data/schemes.json';

/** 供调用方展示的错误：带 HTTP 状态，便于给出可读提示 */
export class GithubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GithubError';
    this.status = status;
  }
}

/**
 * 构造请求头。令牌只会发往 api.github.com（唯一调用目标），
 * 不进入任何日志 / URL / 错误信息。
 */
function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
}

/**
 * GitHub API 响应带 `Cache-Control: private, max-age=60`，
 * 浏览器会在 60 秒内直接复用缓存副本：读到的 sha / 内容会停留在旧版本，
 * 导致乐观锁拿着过期 sha 去 PUT → 必然 409 冲突，列表页也会显示过期方案。
 * 因此所有 GitHub API 请求都必须绕过 HTTP 缓存（no-store），每次都拿权威数据。
 */
const API_FETCH_CACHE = 'no-store' as const;

function decodeBase64(content: string): string {
  const cleaned = content.replace(/\n/g, '');
  const binary = atob(cleaned);
  // UTF-8 → 字符串（中文方案名必须正确解码）
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return bytesToBase64(bytes);
}

/** 字节数组 → base64（二进制文件，如实例图 JPEG） */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

async function toGithubError(res: Response): Promise<GithubError> {
  let detail = '';
  try {
    const body = await res.json();
    detail = body?.message ?? '';
  } catch {
    /* 非 JSON 响应体 */
  }
  switch (res.status) {
    case 401:
      return new GithubError('令牌无效或已过期，请到设置页重新配置 PAT。', 401);
    case 403:
      return new GithubError(
        detail?.includes('rate limit')
          ? 'GitHub API 调用频率超限，请稍后再试。'
          : '没有访问该仓库的权限，请确认 PAT 已授权该私有仓的 Contents 读写。',
        403,
      );
    case 404:
      return new GithubError('数据文件不存在，请确认仓库名与分支正确。', 404);
    case 409:
      return new GithubError('远端文件已变更（冲突），请处理冲突后重试。', 409);
    case 422:
      return new GithubError('请求参数不合法（可能缺少 sha）。', 422);
    default:
      return new GithubError(detail || `GitHub API 请求失败（HTTP ${res.status}）。`, res.status);
  }
}

/** 校验令牌是否可用 */
export async function verifyToken(token: string): Promise<{ login: string }> {
  const res = await fetch(`${API_BASE}/user`, {
    method: 'GET',
    headers: authHeaders(token),
    cache: API_FETCH_CACHE,
  });
  if (!res.ok) throw await toGithubError(res);
  const data = await res.json();
  return { login: String(data?.login ?? '') };
}

/** 读取 schemes.json，返回解析后的方案数组与文件 sha */
export async function fetchSchemes(
  token: string,
  repo: string,
  branch: string,
): Promise<{ schemes: ColorScheme[]; sha: string }> {
  const url = `${API_BASE}/repos/${repo}/contents/${SCHEMES_PATH}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: authHeaders(token),
    cache: API_FETCH_CACHE,
  });
  if (!res.ok) throw await toGithubError(res);
  const data = (await res.json()) as GitHubFileResponse;
  const text = decodeBase64(data.content);
  let parsed: unknown = [];
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = [];
  }
  const schemes = Array.isArray(parsed) ? (parsed as ColorScheme[]) : [];
  return { schemes, sha: data.sha };
}

/** 写入 schemes.json（乐观锁：必须带 sha） */
export async function putSchemes(
  token: string,
  repo: string,
  branch: string,
  schemes: ColorScheme[],
  sha: string | null,
  message = 'chore: update color schemes',
): Promise<{ sha: string }> {
  const url = `${API_BASE}/repos/${repo}/contents/${SCHEMES_PATH}`;
  const body: Record<string, unknown> = {
    message,
    content: encodeBase64(JSON.stringify(schemes, null, 2)),
    branch,
  };
  if (sha) body.sha = sha;
  const res = await fetch(url, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(body),
    cache: API_FETCH_CACHE,
  });
  if (!res.ok) throw await toGithubError(res);
  const data = await res.json();
  return { sha: String(data?.content?.sha ?? '') };
}

/** 远端是否已存在 schemes.json */
export async function schemesFileExists(
  token: string,
  repo: string,
  branch: string,
): Promise<boolean> {
  const url = `${API_BASE}/repos/${repo}/contents/${SCHEMES_PATH}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: authHeaders(token),
    cache: API_FETCH_CACHE,
  });
  if (res.status === 404) return false;
  if (!res.ok) throw await toGithubError(res);
  return true;
}

/**
 * 保存方案：乐观锁 + 422 自动重取 sha 重试一次。
 * - 409 抛出，由调用方进入冲突流程
 * - 网络错误 / 5xx 抛出，调用方保留内存编辑态
 */
export async function saveSchemes(
  token: string,
  repo: string,
  branch: string,
  schemes: ColorScheme[],
  sha: string | null,
): Promise<{ sha: string }> {
  try {
    return await putSchemes(token, repo, branch, schemes, sha);
  } catch (err) {
    if (err instanceof GithubError && err.status === 422 && sha) {
      // 缺 sha / sha 失效 → 重新取一次 sha 再试
      const fresh = await fetchSchemes(token, repo, branch);
      return await putSchemes(token, repo, branch, schemes, fresh.sha);
    }
    throw err;
  }
}

// ===== 实例图文件（data/instances/<schemeId>/<序号>.jpg）=====

/**
 * 读取任意文件的元信息（sha + 大小）。
 * 用于删除实例图前先取 sha（Contents API 的 DELETE 必须带 sha）。
 */
export async function fetchFileMeta(
  token: string,
  repo: string,
  branch: string,
  path: string,
): Promise<{ sha: string; size: number }> {
  const url = `${API_BASE}/repos/${repo}/contents/${encodeURIContentPath(path)}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: authHeaders(token),
    cache: API_FETCH_CACHE,
  });
  if (!res.ok) throw await toGithubError(res);
  const data = await res.json();
  return { sha: String(data?.sha ?? ''), size: Number(data?.size ?? 0) };
}

/**
 * 读取任意文件的原始字节。
 * 私有仓的 raw URL 不能直接给 <img> 用（带不上 Authorization），
 * 所以必须经 API 取回字节再转 object URL。
 */
export async function fetchFileBytes(
  token: string,
  repo: string,
  branch: string,
  path: string,
): Promise<{ bytes: Uint8Array; sha: string }> {
  const url = `${API_BASE}/repos/${repo}/contents/${encodeURIContentPath(path)}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github.raw',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    cache: API_FETCH_CACHE,
  });
  if (!res.ok) throw await toGithubError(res);
  const buf = await res.arrayBuffer();
  return { bytes: new Uint8Array(buf), sha: res.headers.get('etag') ?? '' };
}

/** 写入任意文件（新建时 sha 传 null；覆盖时带当前 sha） */
export async function putFile(
  token: string,
  repo: string,
  branch: string,
  path: string,
  bytes: Uint8Array,
  sha: string | null,
  message: string,
): Promise<{ sha: string }> {
  const url = `${API_BASE}/repos/${repo}/contents/${encodeURIContentPath(path)}`;
  const body: Record<string, unknown> = {
    message,
    content: bytesToBase64(bytes),
    branch,
  };
  if (sha) body.sha = sha;
  const res = await fetch(url, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(body),
    cache: API_FETCH_CACHE,
  });
  if (!res.ok) throw await toGithubError(res);
  const data = await res.json();
  return { sha: String(data?.content?.sha ?? '') };
}

/** 删除任意文件（Contents API 的 DELETE 必须带文件 sha） */
export async function deleteFile(
  token: string,
  repo: string,
  branch: string,
  path: string,
  sha: string,
  message: string,
): Promise<void> {
  const url = `${API_BASE}/repos/${repo}/contents/${encodeURIContentPath(path)}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: authHeaders(token),
    body: JSON.stringify({ message, sha, branch }),
    cache: API_FETCH_CACHE,
  });
  if (!res.ok) throw await toGithubError(res);
}

/** 路径分段编码（保留 /，其余转义） */
function encodeURIContentPath(path: string): string {
  return path
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}
