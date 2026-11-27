import type { ColorScheme } from '../types';

const TOKEN_KEY = 'cs.github.token';
const REPO_KEY = 'cs.github.repo'; // 形如 owner/repo
const BRANCH_KEY = 'cs.github.branch';
const SCHEMES_CACHE_KEY = 'cs.cache.schemes';
const SCHEMES_SHA_KEY = 'cs.cache.sha';

/** GitHub 接入配置（令牌 + 仓库）。令牌只落在 localStorage，绝不进代码库 / 日志。 */
export interface GithubConfig {
  token: string;
  repo: string;   // owner/repo
  branch: string; // 默认 main
}

function safeLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveToken(token: string): void {
  safeLocalStorage()?.setItem(TOKEN_KEY, token);
}

export function loadToken(): string {
  return safeLocalStorage()?.getItem(TOKEN_KEY) ?? '';
}

export function saveRepo(repo: string, branch = 'main'): void {
  const s = safeLocalStorage();
  if (!s) return;
  s.setItem(REPO_KEY, repo);
  s.setItem(BRANCH_KEY, branch);
}

export function loadRepo(): string {
  return safeLocalStorage()?.getItem(REPO_KEY) ?? '';
}

export function loadBranch(): string {
  return safeLocalStorage()?.getItem(BRANCH_KEY) ?? 'main';
}

export function loadConfig(): GithubConfig {
  return {
    token: loadToken(),
    repo: loadRepo(),
    branch: loadBranch(),
  };
}

export function isConfigured(cfg: GithubConfig): boolean {
  return Boolean(cfg.token && cfg.repo && cfg.repo.includes('/'));
}

export function clearConfig(): void {
  const s = safeLocalStorage();
  if (!s) return;
  s.removeItem(TOKEN_KEY);
  s.removeItem(REPO_KEY);
  s.removeItem(BRANCH_KEY);
}

/** 缓存远端 schemes（离线读用） */
export function cacheSchemes(schemes: ColorScheme[], sha: string | null): void {
  const s = safeLocalStorage();
  if (!s) return;
  try {
    s.setItem(SCHEMES_CACHE_KEY, JSON.stringify(schemes));
    if (sha) s.setItem(SCHEMES_SHA_KEY, sha);
  } catch {
    /* 配额满时静默失败，不阻塞主流程 */
  }
}

export function loadCachedSchemes(): { schemes: ColorScheme[]; sha: string | null } | null {
  const s = safeLocalStorage();
  if (!s) return null;
  const raw = s.getItem(SCHEMES_CACHE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return { schemes: parsed as ColorScheme[], sha: s.getItem(SCHEMES_SHA_KEY) };
  } catch {
    return null;
  }
}

/** 导出本地方案为 JSON 文件（冲突时先保底） */
export function exportSchemesToFile(schemes: ColorScheme[], filename?: string): void {
  const payload = JSON.stringify(schemes, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  a.href = url;
  a.download = filename ?? `color-schemes-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
