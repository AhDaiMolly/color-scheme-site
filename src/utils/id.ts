/** 生成方案 ID：scheme_YYYYMMDD_HHMMSS_<rand> */
export function generateSchemeId(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const hh = pad(now.getHours());
  const mm = pad(now.getMinutes());
  const ss = pad(now.getSeconds());
  const rand = Math.random().toString(36).slice(2, 6);
  return `scheme_${y}${m}${d}_${hh}${mm}${ss}_${rand}`;
}

/** 默认方案名：未命名方案 2026-11-27 14:08 */
export function generateDefaultSchemeName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const hh = pad(now.getHours());
  const mm = pad(now.getMinutes());
  return `未命名方案 ${y}-${m}-${d} ${hh}:${mm}`;
}

/** ISO8601 时间戳 */
export function nowIso(): string {
  return new Date().toISOString();
}

/** 友好时间：刚刚 / 今天 15:48 / 11-20 09:12 */
export function formatFriendlyTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  if (diffMs >= 0 && diffMs < 60_000) return '刚刚';
  const pad = (n: number) => String(n).padStart(2, '0');
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `今天 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameYear = d.getFullYear() === now.getFullYear();
  const datePart = sameYear
    ? `${d.getMonth() + 1}-${pad(d.getDate())}`
    : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${datePart} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
