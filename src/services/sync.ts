import type { ColorScheme } from '../types';
import {
  GithubError,
  fetchSchemes,
  putSchemes,
  saveSchemes,
  schemesFileExists,
} from './github-api';
import { cacheSchemes, loadCachedSchemes, type GithubConfig } from './storage';
import { normalizeSchemes } from '../utils/scheme';

export type PullSource = 'remote' | 'cache' | 'empty';

export interface PullResult {
  schemes: ColorScheme[];
  sha: string | null;
  source: PullSource;
}

/**
 * 拉取远端 schemes。
 * - 有网且配置完整 → GET 远端（404 时初始化空数组并 PUT 一次）
 * - 网络异常 / 未配置 → 降级读 localStorage 缓存
 * - 无缓存 → 空状态
 *
 * 远端内容统一经过 normalizeSchemes：只有当前模型（v2 colors）一种结构，
 * 客户端永远只见一种结构。
 */
export async function pullSchemes(config: GithubConfig): Promise<PullResult> {
  if (!config.token || !config.repo) {
    const cached = loadCachedSchemes();
    return cached
      ? { schemes: cached.schemes, sha: cached.sha, source: 'cache' }
      : { schemes: [], sha: null, source: 'empty' };
  }
  try {
    const exists = await schemesFileExists(config.token, config.repo, config.branch);
    if (!exists) {
      // 远端首次使用：初始化空文件
      const { sha } = await putSchemes(
        config.token,
        config.repo,
        config.branch,
        [],
        null,
        'chore: init color schemes',
      );
      cacheSchemes([], sha);
      return { schemes: [], sha, source: 'remote' };
    }
    const raw = await fetchSchemes(config.token, config.repo, config.branch);
    const schemes = normalizeSchemes(raw.schemes);
    cacheSchemes(schemes, raw.sha);
    return { schemes, sha: raw.sha, source: 'remote' };
  } catch (err) {
    if (err instanceof GithubError && err.status === 404) {
      const cached = loadCachedSchemes();
      return cached
        ? { schemes: cached.schemes, sha: cached.sha, source: 'cache' }
        : { schemes: [], sha: null, source: 'empty' };
    }
    const cached = loadCachedSchemes();
    if (cached) return { schemes: cached.schemes, sha: cached.sha, source: 'cache' };
    throw err;
  }
}

export interface PushResult {
  sha: string;
}

/**
 * 推送方案到远端。
 * - sha 未知时先 GET 一次取 sha（远端还没有文件则用不带 sha 的 PUT 创建）
 * - 409 冲突时抛出 GithubError(409)，由调用方进冲突流程
 * - 422 缺 sha 时由 saveSchemes 内部重取 sha 重试一次
 */
export async function pushSchemes(
  config: GithubConfig,
  schemes: ColorScheme[],
  sha: string | null,
): Promise<PushResult> {
  let currentSha = sha;
  if (!currentSha) {
    try {
      const fresh = await fetchSchemes(config.token, config.repo, config.branch);
      currentSha = fresh.sha;
    } catch (err) {
      if (!(err instanceof GithubError && err.status === 404)) throw err;
      // 远端还没有该文件 → 后续 PUT 不带 sha 即为「创建」
    }
  }
  const { sha: newSha } = await saveSchemes(
    config.token,
    config.repo,
    config.branch,
    schemes,
    currentSha,
  );
  cacheSchemes(schemes, newSha);
  return { sha: newSha };
}

/**
 * 合并两份方案列表：保留两端所有方案，重复 schemeId 以远端为准。
 * 用于冲突面板的「合并」选项。
 */
export function mergeSchemes(local: ColorScheme[], remote: ColorScheme[]): ColorScheme[] {
  const byId = new Map<string, ColorScheme>();
  for (const s of local) byId.set(s.schemeId, s);
  for (const s of remote) byId.set(s.schemeId, s); // 远端覆盖本地同 ID
  return Array.from(byId.values()).sort((a, b) =>
    a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
  );
}
