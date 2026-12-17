// v14 色彩库扩充：按「感知密度缺口」批量新增颜色。
//
// 目标函数：贪心最大覆盖（greedy max-coverage）
//   1) 需求集 = HSL 细网格（色相 6° 步长），代表「用户可能想要的任意颜色」；
//   2) 每个需求点有一个覆盖半径（明度分带设定）：
//        L < 0.70 → 15（补感知空洞，上轮 >40 的颗粒度太粗）
//        L ≥ 0.70 → 8 （浅色/奶油区加密：用户连续报缺的就是这一带）
//   3) 反复选「能新覆盖最多需求点」的候选色加入，直到达标或达到总量上限；
//   4) 硬约束：任一新色与库内任意色的加权 RGB 距离 ≥ 15（颗粒度约束）。
//
// 距离口径与产品内「HEX 相近色兜底」一致：0.299/0.587/0.114 加权欧氏距离。
//
// 运行：node scripts/gen-colors-v14.mjs [--target 330]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 距离口径直接复用运行时源码（0.299/0.587/0.114 加权欧氏距离）
const { hexToRgb, hslToHex, weightedDistanceRgb } = await import('../src/utils/color.ts');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const colors = JSON.parse(readFileSync(join(root, 'src', 'data', 'colors.json'), 'utf-8'));

const argv = process.argv.slice(2);
const TARGET = argv.includes('--target') ? Number(argv[argv.indexOf('--target') + 1]) : 330;
const HARD_MIN = 15;          // 任两色（含既有）最小加权距离
const R_LOW = 15;             // 中/低明度覆盖半径
const R_HIGH = 8;             // 浅色/奶油区覆盖半径
const HIGH_L = 0.70;         // 明度分界

function rgbOf(hex) {
  const v = hexToRgb(hex);
  return v ? [v.r, v.g, v.b] : null;
}
/** 与运行时 utils/color.ts 同一口径（加权欧氏距离） */
function dist(a, b) {
  return weightedDistanceRgb({ r: a[0], g: a[1], b: a[2] }, { r: b[0], g: b[1], b: b[2] });
}

// ── 需求网格（细）───────────────────────────────────────────
const HUES = Array.from({ length: 60 }, (_, i) => i * 6);
const SATS = [0.10, 0.20, 0.30, 0.42, 0.55, 0.68, 0.80, 0.92];
const LIGHTS = [];
for (let l = 0.05; l <= 0.97; l += 0.045) LIGHTS.push(Math.round(l * 1000) / 1000);

const demand = [];
for (const h of HUES) {
  for (const s of SATS) {
    for (const l of LIGHTS) {
      const hex = hslToHex(h, s, l).slice(1);
      demand.push({ hex, rgb: rgbOf(hex), h, s, l, r: l >= HIGH_L ? R_HIGH : R_LOW });
    }
  }
}

// 粗网格（验收口径：840 点，与 analyze-density.mjs 一致）
const C_HUES = Array.from({ length: 30 }, (_, i) => i * 12);
const C_SATS = [0.18, 0.40, 0.65, 0.90];
const C_LIGHTS = [0.12, 0.25, 0.40, 0.55, 0.70, 0.82, 0.92];
const coarse = [];
for (const h of C_HUES) for (const s of C_SATS) for (const l of C_LIGHTS) {
  const hex = hslToHex(h, s, l).slice(1);
  coarse.push({ hex, rgb: rgbOf(hex), h, s, l });
}

// ── 候选池（与需求集同构 + 额外加密）────────────────────────
const CAND_HUES = Array.from({ length: 120 }, (_, i) => i * 3);
const CAND_SATS = [0.08, 0.14, 0.20, 0.26, 0.33, 0.40, 0.48, 0.56, 0.64, 0.73, 0.82, 0.90, 0.97];
const CAND_LIGHTS = [];
for (let l = 0.04; l <= 0.98; l += 0.02) CAND_LIGHTS.push(Math.round(l * 1000) / 1000);

const candidates = [];
const seenHex = new Set();
for (const h of CAND_HUES) for (const s of CAND_SATS) for (const l of CAND_LIGHTS) {
  const hex = hslToHex(h, s, l).slice(1);
  if (seenHex.has(hex)) continue;
  seenHex.add(hex);
  candidates.push({ hex, rgb: rgbOf(hex), h, s, l });
}
console.log(`候选池 ${candidates.length} 色 / 需求点 ${demand.length} / 粗网格 ${coarse.length}`);

// ── 空间索引（RGB 立方体分桶，桶边长 = 最大半径）────────────
const CELL = Math.max(R_LOW, R_HIGH) + 2;
function cellKey(rgb) {
  return `${rgb[0] >> 6},${rgb[1] >> 6},${rgb[2] >> 6}`;
}
/** 找出与 rgb 距离 ≤ radius 的候选下标集合 */
function buildIndex(list, radius) {
  const idx = new Map();
  list.forEach((c, i) => {
    const k = cellKey(c.rgb);
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push(i);
  });
  return { idx, radius };
}
const { idx: candIdx } = buildIndex(candidates, R_LOW);

function neighborsWithin(rgb, radius, index) {
  const out = [];
  const cx = rgb[0] / CELL | 0, cy = rgb[1] / CELL | 0, cz = rgb[2] / CELL | 0;
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = index.idx.get(`${cx + dx},${cy + dy},${cz + dz}`);
        if (!bucket) continue;
        for (const i of bucket) {
          const c = index.list ? index.list[i] : candidates[i];
          if (dist(c.rgb, rgb) <= radius) out.push(i);
        }
      }
  return out;
}

// 库内现有色（用于 HARD_MIN 约束）
// 种子色 #FEF1CF（用户明确点名要补）先行入池：它与既有「杏仁黄 FFEBCD」仅相距 4.7，
// 低于 15 的颗粒度门槛 —— 这是「用户点名必加」的显式例外，在交付说明里单列，
// 不把它伪装成「满足 ≥15」。其余批量生成色一律严格 ≥15。
const SEED = { hex: 'FEF1CF', name: '浅奶油' };
const lib = [
  ...colors.map((c) => ({ hex: c.hex.toUpperCase(), rgb: rgbOf(c.hex.toUpperCase()) })),
  { hex: SEED.hex, rgb: rgbOf(SEED.hex) },
];
const libIdx = buildIndex(lib, HARD_MIN);

// ── 贪心最大覆盖 ───────────────────────────────────────────
// covered[d] = 该需求点是否已被某个库内色在半径内覆盖
const demandCover = candidates.map(() => []);
const covered = new Uint8Array(demand.length);
for (const c of lib) {
  // 库内色覆盖哪些需求点（按需求点自身半径）
  for (let di = 0; di < demand.length; di++) {
    const d = demand[di];
    if (dist(c.rgb, d.rgb) <= d.r) covered[di] = 1;
  }
}
let coveredCount = covered.reduce((a, b) => a + b, 0);

// 预计算每个候选 → 它能覆盖的需求点（按需求点半径）
for (let ci = 0; ci < candidates.length; ci++) {
  const c = candidates[ci];
  for (let di = 0; di < demand.length; di++) {
    const d = demand[di];
    if (dist(c.rgb, d.rgb) <= d.r) demandCover[ci].push(di);
  }
}
// 预计算每个候选 → 距它 HARD_MIN 以内的库内色（用于硬约束）
function minLibDist(rgb) {
  let best = Infinity;
  for (const c of lib) {
    const d = dist(rgb, c.rgb);
    if (d < best) best = d;
  }
  return best;
}
const minLibCache = candidates.map((c) => minLibDist(c.rgb));

// 已选新色之间也要 ≥15
const chosen = [];
const chosenRgb = [];

function coverageStats() {
  // 粗网格覆盖率（半径 15）
  let ok = 0;
  for (const p of coarse) {
    let best = Infinity;
    for (const c of lib) { const d = dist(p.rgb, c.rgb); if (d < best) best = d; }
    for (const r of chosenRgb) { const d = dist(p.rgb, r); if (d < best) best = d; }
    if (best <= 15) ok++;
  }
  return ok / coarse.length;
}

let iter = 0;
const MAX_ITER = 400;
while (chosen.length < TARGET - colors.length && iter < MAX_ITER) {
  iter++;
  let bestCi = -1, bestGain = 0, bestTie = -1;
  for (let ci = 0; ci < candidates.length; ci++) {
    const list = demandCover[ci];
    if (list.length === 0) continue;
    let gain = 0;
    for (const di of list) if (!covered[di]) gain++;
    if (gain === 0) continue;
    if (minLibCache[ci] < HARD_MIN) continue;       // 与既有色太近
    let ok = true;
    for (const r of chosenRgb) {
      if (dist(candidates[ci].rgb, r) < HARD_MIN) { ok = false; break; }
    }
    if (!ok) continue;
    // 平局时优先「离既有库更远」的（更大的最小距离 → 更均匀）
    if (gain > bestGain || (gain === bestGain && minLibCache[ci] > bestTie)) {
      bestGain = gain; bestCi = ci; bestTie = minLibCache[ci];
    }
  }
  if (bestCi < 0) { console.log(`  第 ${iter} 轮无可用候选，提前停止`); break; }
  const c = candidates[bestCi];
  chosen.push(c);
  chosenRgb.push(c.rgb);
  for (const di of demandCover[bestCi]) covered[di] = 1;
  coveredCount += bestGain;
  if (iter % 10 === 0 || iter < 5) {
    console.log(`  第 ${iter} 轮：+${c.hex} (H${c.h} S${c.s.toFixed(2)} L${c.l.toFixed(2)}) 覆盖 +${bestGain} → 需求覆盖率 ${(coveredCount / demand.length * 100).toFixed(1)}%  粗网格(T=15)覆盖率 ${(coverageStats() * 100).toFixed(1)}%`);
  }
}

console.log(`\n新增候选色 ${chosen.length} 个`);
console.log(`需求集覆盖率 ${(coveredCount / demand.length * 100).toFixed(1)}%`);
console.log(`粗网格 T=15 覆盖率 ${(coverageStats() * 100).toFixed(1)}%`);

// 新色按明度带分布（重点看浅色/奶油带加密了多少）
const bands = { 'L<0.30 暗': 0, 'L0.30-0.55 中深': 0, 'L0.55-0.72 中浅': 0, 'L0.72-0.85 浅': 0, 'L>=0.85 极浅/奶油': 0 };
for (const c of chosen) {
  if (c.l < 0.30) bands['L<0.30 暗']++;
  else if (c.l < 0.55) bands['L0.30-0.55 中深']++;
  else if (c.l < 0.72) bands['L0.55-0.72 中浅']++;
  else if (c.l < 0.85) bands['L0.72-0.85 浅']++;
  else bands['L>=0.85 极浅/奶油']++;
}
console.log('新色明度带分布:', JSON.stringify(bands));

// 新色按色相带分布
const hueBands = {};
for (const c of chosen) {
  const k = Math.floor(c.h / 30) * 30;
  hueBands[k] = (hueBands[k] ?? 0) + 1;
}
console.log('新色色相带分布:', JSON.stringify(hueBands));

// 最小两两距离校验（硬约束 ≥15）
let minPair = Infinity, minPairPair = null;
for (let i = 0; i < chosen.length; i++) {
  for (let j = i + 1; j < chosen.length; j++) {
    const d = dist(chosen[i].rgb, chosen[j].rgb);
    if (d < minPair) { minPair = d; minPairPair = [chosen[i].hex, chosen[j].hex]; }
  }
}
let minToLib = Infinity, minToLibPair = null;
for (const c of chosen) {
  for (const l of lib) {
    const d = dist(c.rgb, l.rgb);
    if (d < minToLib) { minToLib = d; minToLibPair = [c.hex, l.hex]; }
  }
}
console.log(`新色两两最小距离 ${minPair.toFixed(1)} (${minPairPair.join(' vs ')})`);
console.log(`新色 vs 既有库最小距离 ${minToLib.toFixed(1)} (${minToLibPair.join(' vs ')})`);

mkdirSync(join(root, 'artifacts'), { recursive: true });
writeFileSync(
  join(root, 'artifacts', 'v14-new-colors.json'),
  JSON.stringify(
    [{ hex: SEED.hex, h: 0, s: 0, l: 0, seed: true, name: SEED.name },
     ...chosen.map((c) => ({ hex: c.hex, h: c.h, s: c.s, l: c.l }))],
    null, 1,
  ),
  'utf-8',
);
console.log('候选清单 → artifacts/v14-new-colors.json');

// ── 分带覆盖率（粗网格，按明度带）──────────────────────────
console.log('\n── 扩充后粗网格分带覆盖率（T=15）──');
const LB = [
  ['L 0.08-0.18', (l) => l <= 0.18], ['L 0.18-0.37', (l) => l > 0.18 && l <= 0.37],
  ['L 0.37-0.62', (l) => l > 0.37 && l <= 0.62], ['L 0.62-0.76', (l) => l > 0.62 && l <= 0.76],
  ['L 0.76-1.00', (l) => l > 0.76],
];
const allRgb = [...lib.map((c) => c.rgb), ...chosenRgb];
for (const [ln, lf] of LB) {
  const sel = coarse.filter((p) => lf(p.l));
  let ok = 0, maxd = 0, sum = 0;
  for (const p of sel) {
    let best = Infinity;
    for (const r of allRgb) { const d = dist(p.rgb, r); if (d < best) best = d; }
    sum += best; maxd = Math.max(maxd, best);
    if (best <= 15) ok++;
  }
  console.log(`  ${ln}  覆盖 ${ok}/${sel.length} (${(ok / sel.length * 100).toFixed(1)}%)  均距 ${(sum / sel.length).toFixed(1)}  最大 ${maxd.toFixed(1)}`);
}
