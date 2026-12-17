// v14 感知密度排查：在 HSL 网格上采样，算每个网格点到「最近库内色」的距离，
// 超过阈值的点即为感知缺口（用户按 HEX 精确搜会「找不到」的位置）。
//
// 距离口径与产品内「HEX 相近色兜底」完全一致：
//   加权欧氏距离 = sqrt(0.299*ΔR² + 0.587*ΔG² + 0.114*ΔB²)，R/G/B ∈ [0,255]
// 同一套口径 → 排查结论可以直接当成兜底功能的验收标准。
//
// 运行：node scripts/analyze-density.mjs [--threshold 18]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 距离口径直接复用运行时源码，保证「排查结论 == 产品兜底行为」
const { hexToRgb, hexToHsl, hslToHex, weightedDistance } = await import('../src/utils/color.ts');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const colors = JSON.parse(readFileSync(join(root, 'src', 'data', 'colors.json'), 'utf-8'));

const argv = process.argv.slice(2);
const thresholdArg = argv.indexOf('--threshold');
const THRESHOLD = thresholdArg >= 0 ? Number(argv[thresholdArg + 1]) : 18;

// ── 网格定义 ───────────────────────────────────────────────
// 色相 12° 步长 × 30 档；饱和度 4 档；明度 7 档（见下方说明：明度轴显式覆盖到 0.92）
const HUES = Array.from({ length: 30 }, (_, i) => i * 12);
const SATS = [0.18, 0.40, 0.65, 0.90];
// v13 的排查只铺到 L≤0.75，正是「浅奶油区」没被扫到的原因之一。
// 本轮明度轴显式延伸到 0.92（#FEF1CF 的 L≈0.925 就住在这一带）。
const LIGHTS = [0.12, 0.25, 0.40, 0.55, 0.70, 0.82, 0.92];


const lib = colors.map((c) => ({ ...c, norm: c.hex.toUpperCase() }));

function nearest(hex) {
  let best = null, bestD = Infinity;
  for (const c of lib) {
    const d = weightedDistance(hex, c.norm);
    if (d < bestD) { bestD = d; best = c; }
  }
  return { best, bestD };
}

// ── 采样 ───────────────────────────────────────────────────
const points = [];
for (const h of HUES) {
  for (const s of SATS) {
    for (const l of LIGHTS) {
      const hex = hslToHex(h, s, l).slice(1); // 去 #
      const { best, bestD } = nearest(hex);
      points.push({ h, s, l, hex, d: bestD, nearest: best.id, nearestName: best.name });
    }
  }
}

const gaps = points.filter((p) => p.d > THRESHOLD);

// ── 统计 ───────────────────────────────────────────────────
console.log(`库内颜色数: ${colors.length}`);
console.log(`网格: 色相 ${HUES.length} 档 × 饱和度 ${SATS.length} 档 × 明度 ${LIGHTS.length} 档 = ${points.length} 个采样点`);
console.log(`阈值: 加权距离 > ${THRESHOLD} 记为缺口`);
console.log(`缺口总数: ${gaps.length} / ${points.length} (${((gaps.length / points.length) * 100).toFixed(1)}%)`);

// 覆盖率（网格点最近距离 ≤ 阈值）
const covered = points.length - gaps.length;
console.log(`覆盖率: ${((covered / points.length) * 100).toFixed(1)}%`);

// 距离分位数
const ds = points.map((p) => p.d).sort((a, b) => a - b);
const q = (p) => ds[Math.min(ds.length - 1, Math.floor(ds.length * p))].toFixed(1);
console.log(`最近距离分位: p50=${q(0.5)} p75=${q(0.75)} p90=${q(0.9)} p95=${q(0.95)} p99=${q(0.99)} max=${ds[ds.length - 1].toFixed(1)}`);

// 按明度档统计缺口（热区一维）
console.log('\n── 缺口按明度档分布 ──');
const byLight = {};
for (const p of points) {
  const key = p.l.toFixed(2);
  byLight[key] ??= { total: 0, gaps: 0, sum: 0, max: 0 };
  byLight[key].total++;
  byLight[key].sum += p.d;
  if (p.d > THRESHOLD) byLight[key].gaps++;
  byLight[key].max = Math.max(byLight[key].max, p.d);
}
for (const k of Object.keys(byLight).sort((a, b) => a - b)) {
  const v = byLight[k];
  const pct = ((v.gaps / v.total) * 100).toFixed(0);
  console.log(`  L=${k}  缺口 ${String(v.gaps).padStart(3)}/${v.total} (${pct.padStart(3)}%)  均距 ${(v.sum / v.total).toFixed(1)}  最大 ${v.max.toFixed(1)}`);
}

// 按色相档统计缺口（热区一维）
console.log('\n── 缺口按色相档分布 ──');
const byHue = {};
for (const p of points) {
  byHue[p.h] ??= { total: 0, gaps: 0, sum: 0 };
  byHue[p.h].total++;
  byHue[p.h].sum += p.d;
  if (p.d > THRESHOLD) byHue[p.h].gaps++;
}
for (const k of Object.keys(byHue).map(Number).sort((a, b) => a - b)) {
  const v = byHue[k];
  const pct = ((v.gaps / v.total) * 100).toFixed(0);
  const bar = '█'.repeat(v.gaps);
  console.log(`  H=${String(k).padStart(3)}°  缺口 ${String(v.gaps).padStart(3)}/${v.total} (${pct.padStart(3)}%)  均距 ${(v.sum / v.total).toFixed(1)}  ${bar}`);
}

// 二维热区：色相段 × 明度段
console.log('\n── 缺口热区矩阵（色相段 × 明度段，数字=缺口数/该格采样点）──');
const HUE_BANDS = [
  ['红 340-20', (h) => h >= 340 || h <= 20],
  ['橙 20-45', (h) => h > 20 && h <= 45],
  ['黄 45-70', (h) => h > 45 && h <= 70],
  ['绿 70-160', (h) => h > 70 && h <= 160],
  ['青 160-200', (h) => h > 160 && h <= 200],
  ['蓝 200-255', (h) => h > 200 && h <= 255],
  ['紫 255-300', (h) => h > 255 && h <= 300],
  ['粉 300-340', (h) => h > 300 && h <= 340],
];
const LIGHT_BANDS = [
  ['L .08-.18', (l) => l <= 0.18],
  ['L .18-.37', (l) => l > 0.18 && l <= 0.37],
  ['L .37-.62', (l) => l > 0.37 && l <= 0.62],
  ['L .62-.76', (l) => l > 0.62 && l <= 0.76],
  ['L .76-1.0', (l) => l > 0.76],
];
for (const [hn, hf] of HUE_BANDS) {
  const cells = [];
  for (const [ln, lf] of LIGHT_BANDS) {
    const sel = points.filter((p) => hf(p.h) && lf(p.l));
    const g = sel.filter((p) => p.d > THRESHOLD).length;
    cells.push(`${g}/${sel.length}`.padStart(9));
  }
  console.log(`  ${hn.padEnd(11)} ${cells.join('')}`);
}
console.log('  ' + ' '.repeat(11) + LIGHT_BANDS.map(([n]) => n.padStart(9)).join(''));

// 最稀缺的 40 个网格点（离库内最远）
console.log('\n── 最稀缺的 40 个网格点（新增色的候选落点）──');
const worst = [...points].sort((a, b) => b.d - a.d).slice(0, 40);
for (const p of worst) {
  console.log(`  ${p.hex}  d=${p.d.toFixed(1).padStart(5)}  H=${String(p.h).padStart(3)} S=${p.s.toFixed(2)} L=${p.l.toFixed(2)}  最近=${p.nearest} ${p.nearestName}`);
}

// 导出网格与缺口，供生成脚本复用
const out = {
  threshold: THRESHOLD,
  gridSize: points.length,
  gapCount: gaps.length,
  coverage: covered / points.length,
  points,
  gaps,
};
writeFileSyncSafe(join(root, 'artifacts', 'density-grid.json'), JSON.stringify(out, null, 1));

function writeFileSyncSafe(p, content) {
  import('node:fs').then(({ mkdirSync, writeFileSync }) => {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content, 'utf-8');
    console.log(`\ngrid written -> ${p}`);
  });
}
