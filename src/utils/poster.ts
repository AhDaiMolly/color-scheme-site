/**
 * v18 · 方案预览「色卡海报」构图（2/3/4/5 色档统一语法）
 *
 * 口径（唯一事实源，改动请同步 poster.test.ts 与交付说明）：
 *
 * 1. 三类元素（用户 2026-12-21 原话：「主色铺底，上面一段英文……其他比例色就用不同大小的圆圈、圆环做装饰」）
 *    - 主色（colors[0]）铺满整个画布作底；
 *    - 第二比例色（colors[1]）承载**一段英文**（主词 + 说明行），是画面主视觉；
 *    - 其余比例色（colors[2..]）用**描边圆环 / 实心圆**做装饰。
 *
 * 2. 分档比例表沿用 v15/v16（见 utils/proportion.ts），份额映射：
 *    - 第二色份额 → 英文**字号**（字号越大 = 视觉分量越重）；
 *    - 其余色份额 → 该色**全部装饰件的面积和**（直径 ∝ √份额 ⇒ 面积 ∝ 份额）。
 *
 * 3. 英文组：**上下居中 + 靠左**（2/3/4/5 色档统一口径）
 *    —— v16 之前是「2 色整组居中、3~5 色沉左下」两套规则并存，v18 统一成一套。
 *    标注（HEX + 名称）仍贴内容区**底边**左角（规格表规则不变）。
 *
 * 4. 装饰规则（v16.1 三色档确立，v18 类推到全色档）
 *    - 每个剩余色拆成**两件**：描边圆环（面积 87%）+ 实心圆（面积 13%），
 *      两件面积之和 = 该色份额 ⇒ 配色比例不变（大份额给圆环，实心圆压小份额）；
 *    - 圆环挂主词**右上**（描边中线穿过末字母笔画），实心圆挂英文组**左下**（圆顶被首字母压住）；
 *    - 同族多件时沿主词一字排开（圆环向左、实心圆向右）⇒ 整体呈「左下 → 右上」的对角线；
 *    - 全部画在英文**下层**（靠 SVG 绘制顺序：装饰先画、英文后画），
 *      字形边缘轻微压住装饰 —— 即用户要的「被字体遮挡一点点」；
 *    - 离画布边缘 ≥ MIN_EDGE_CLEARANCE(12px)；装饰两两不重叠（含圆环外沿）。
 *
 * 5. 尺寸口径
 *    - 英文主词字号 F = 内容区宽 × WORD_WIDTH_FILL ÷ 主词排版宽度(em) × 字号系数；
 *      字号系数 = clamp(第二色份额 ÷ 0.30, 0.80, 1.00)；
 *    - 说明行字号 = F × SUBTITLE_RATIO，字距放宽到 0.26em；
 *    - 装饰件直径 = DECOR_DIAMETER_BASE × min(画布宽, 画布高) × √(份额 ÷ 0.15)。
 */
import { getProportions } from './proportion';

/** 主视觉英文：主词（大字、紧字距、800 字重） */
export const POSTER_WORD = 'CHROMA';
/** 主视觉英文：说明行（小字、宽字距、600 字重） */
export const POSTER_SUBTITLE = 'A STUDY IN COLOR';

/** 四周留白 = clamp(min(W,H) × MARGIN_RATIO, MARGIN_MIN, MARGIN_MAX) */
const MARGIN_RATIO = 0.085;
const MARGIN_MIN = 16;
const MARGIN_MAX = 44;
/** 元素离画布边缘的最小净空（px） */
export const MIN_EDGE_CLEARANCE = 12;

/** 主词填充内容区宽度的比例（留一点气口，不顶到右留白） */
const WORD_WIDTH_FILL = 0.88;
/** 主词字距（em，负值 = 收紧） */
export const WORD_LETTER_SPACING = -0.02;
/** 说明行字号相对主词的比例 */
const SUBTITLE_RATIO = 0.28;
/** 说明行字距（em，正值 = 放宽） */
export const SUBTITLE_LETTER_SPACING = 0.26;
/** 第二色份额 → 字号系数的参考基准（0.30 → 1.00） */
const TEXT_SHARE_REFERENCE = 0.3;
const TEXT_SHARE_MIN_SCALE = 0.8;
/** 说明行基线相对主词基线的额外下移（em） */
const SUBTITLE_BASELINE_GAP = 0.26;
/** 标注块相对说明行基线的下移（em） */
const LEGEND_GAP = 0.34;

/** 装饰件直径基准：份额 0.15 时直径 = BASE × min(W,H) */
const DECOR_DIAMETER_BASE = 0.25;
/** 装饰元素彼此之间的额外间隙（px）：两圆不重叠之外再留一点呼吸感 */
const DECOR_GAP = 5;
const DECOR_DIAMETER_REF_SHARE = 0.15;
/** 圆环描边宽度 = 直径 × 该系数（下限 2px） */
const RING_STROKE_RATIO = 0.13;

/**
 * 每个剩余色拆两件时的**面积分配**：描边圆环 87% + 实心圆 13%。
 *
 * 为什么偏心：① 描边圆环只画一圈边（墨量 ≈ 0.45 × 外接圆面积），要压得住实心圆，
 * 圆环必须占大头；② 实心圆是**实打实的色块**，再大一点就会把说明行
 * 「A STUDY IN COLOR」压进去（看着像「字撞圆」而不是「圆被字挡了一点」）。
 *
 * 代价（已知并接受）：两件的**上墨量**之和 ≈ 单件同份额圆环的 1.16 倍
 * （几何面积口径仍严格相等，见 decorPlans 的注释与单测）。
 */
export const ACCENT_RING_SHARE_RATIO = 0.87;
export const ACCENT_DISC_SHARE_RATIO = 1 - ACCENT_RING_SHARE_RATIO;

/**
 * 字形压过装饰边缘的深度（px）——「被字体遮挡一点点」的量化口径：
 * 字形墨迹伸进圆边缘约 6px，圆本身仍完整可见（不被大面积遮住）。
 */
export const TEXT_OVERLAP_DEPTH = 6;

/**
 * 实心圆与主词字形的**最小遮挡深度**（px）。
 *
 * 冲突消解时实心圆会沿基线向下漂移，漂太深就把「圆顶被首字母压住一点点」漂没了
 * （v18 开发中实测：4 色档最小实心圆被下推到恰好贴在基线上 = 零遮挡）。
 * 这里给漂移设一条下限：圆顶最多到「基线下方 2px」，保证每件装饰都被字形压住一点点。
 */
export const MIN_DECOR_OVERLAP = 2;

/** 沿主词滑动锚点时的步进（px） */
const ANCHOR_STEP = 2;

/** 45° 方向单位向量（√2/2）：装饰挂在字形的斜对角上时用 */
const SQRT_HALF = Math.SQRT1_2;

/** 英文组与标注块之间的最小间距（矮画布兜底时用） */
const LEGEND_KEEPOUT = 8;

export type DecorKind = 'disc' | 'ring';
/** 装饰件的归属锚点族 */
export type DecorFamily = 'upper-right' | 'lower-left';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 英文文字块 */
export interface PosterText {
  word: string;
  wordFontSize: number;
  wordX: number;
  wordBaseline: number;
  wordWidth: number;
  subtitle: string;
  subtitleFontSize: number;
  subtitleX: number;
  subtitleBaseline: number;
  subtitleWidth: number;
  /** 主词 + 说明行的外接矩形（避让用） */
  box: Box;
}

/** 标注（规格表） */
export interface PosterLegend {
  x: number;
  y: number;
  width: number;
  height: number;
  rowHeight: number;
  rows: Array<{ colorIndex: number }>;
}

/** 装饰圆 / 圆环 */
export interface PosterDecoration {
  colorIndex: number;
  kind: DecorKind;
  /** 该件分到的面积份额（与直径 ∝ √份额 对应） */
  share: number;
  /** 归属锚点族：upper-right = 挂主词右上；lower-left = 挂英文组左下 */
  family: DecorFamily;
  cx: number;
  cy: number;
  diameter: number;
  strokeWidth: number;
}

export interface PosterLayout {
  margin: number;
  content: Box;
  /** 无第二个颜色时为 null */
  text: PosterText | null;
  legend: PosterLegend;
  decorations: PosterDecoration[];
}

// ───────────────────────── 字体度量（Helvetica/Arial Bold，大写字宽表） ─────────────────────────

/**
 * 大写拉丁字母在 Helvetica-Bold 下的步进宽度（单位 1/1000 em）。
 * 系统字体栈最终会落到 Arial / Helvetica（iOS 走 SF Pro，宽度差 < 3%），
 * 用这张表可以在不依赖 canvas measureText 的前提下算出稳定的排版宽度。
 */
const GLYPH_ADVANCE: Record<string, number> = {
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278,
  J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722,
  S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  ' ': 278, '.': 278, ',': 278, '-': 333, '/': 278, '&': 722, "'": 238,
  '·': 333, '—': 1000,
};
const DIGIT_ADVANCE = 556;
const LOWERCASE_ADVANCE = 667;

/** 文本的排版宽度（em）：字宽之和 + 每字符字距 */
export function textWidthEm(text: string, letterSpacingEm = 0): number {
  let sum = 0;
  for (const ch of text) {
    if (ch >= '0' && ch <= '9') sum += DIGIT_ADVANCE;
    else if (ch >= 'a' && ch <= 'z') sum += LOWERCASE_ADVANCE;
    else sum += GLYPH_ADVANCE[ch] ?? 600;
  }
  return sum / 1000 + text.length * letterSpacingEm;
}

/** 文本的排版宽度（px） */
export function textWidthPx(
  text: string,
  fontSize: number,
  letterSpacingEm = 0,
): number {
  return textWidthEm(text, letterSpacingEm) * fontSize;
}

/** CJK 名称 + `#HEX` 的标注行宽度估算（px） */
export function legendRowWidth(
  hex: string,
  name: string,
  fontSize: number,
): number {
  const hexWidth = textWidthPx(`#${hex}`, fontSize);
  let cjk = 0;
  for (const ch of name) cjk += ch.charCodeAt(0) > 0x2e80 ? fontSize : fontSize * 0.55;
  return 3 + 7 + hexWidth + 6 + cjk;
}

// ───────────────────────── 构图 ─────────────────────────

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** 画布留白 */
export function posterMargin(w: number, h: number): number {
  return Math.round(clamp(Math.min(w, h) * MARGIN_RATIO, MARGIN_MIN, MARGIN_MAX));
}

/** 装饰件直径（px）：份额越大圆越大（直径 ∝ √份额 ⇒ 面积 ∝ 份额） */
export function decorDiameter(
  share: number,
  w: number,
  h: number,
): number {
  if (!(share > 0) || !(w > 0) || !(h > 0)) return 0;
  return (
    DECOR_DIAMETER_BASE *
    Math.min(w, h) *
    Math.sqrt(share / DECOR_DIAMETER_REF_SHARE)
  );
}

/**
 * 份额收成 **4 位小数**（避免 0.1×0.87 = 0.08700000000000001 这类浮点噪声）。
 *
 * 为什么是 4 位而不是 3 位：3 位取整会破坏「同色两件面积和 = 该色份额」这条硬约束 ——
 * 0.15 拆成 0.131 + 0.020 = 0.151（多了 0.001），0.05 拆成 0.044 + 0.007 = 0.051。
 * 4 位取整下 0.15 → 0.1305 + 0.0195、0.05 → 0.0435 + 0.0065、0.1 → 0.087 + 0.013，
 * 三档的和都精确回到该色份额（浮点残差 ~1e-17）。
 */
function roundShare(v: number): number {
  return Math.round(v * 10000) / 10000;
}

/** 一件装饰的生成计划（颜色 + 类型 + 该件分到的面积份额 + 锚点族） */
export interface DecorPlan {
  colorIndex: number;
  kind: DecorKind;
  share: number;
  family: DecorFamily;
}

/**
 * 装饰生成计划：一个颜色 → 两件装饰（描边圆环 + 实心圆）。
 *
 * - 每件剩余色都按 **环 87% + 点 13%** 拆分，两件**面积之和 = 该色份额**
 *   （直径仍按 `diameter ∝ √share` 算 ⇒ 面积 ∝ 份额）；
 * - 圆环归「右上」族（挂主词右上），实心圆归「左下」族（挂英文组左下）；
 * - 2 色档没有剩余色 ⇒ 没有装饰件。
 */
export function decorPlans(count: number, shares: number[]): DecorPlan[] {
  const plans: DecorPlan[] = [];
  for (let i = 2; i < shares.length; i++) {
    const total = shares[i];
    plans.push({
      colorIndex: i,
      kind: 'ring',
      share: roundShare(total * ACCENT_RING_SHARE_RATIO),
      family: 'upper-right',
    });
    plans.push({
      colorIndex: i,
      kind: 'disc',
      share: roundShare(total * ACCENT_DISC_SHARE_RATIO),
      family: 'lower-left',
    });
  }
  return plans;
}

/** 把矩形四边外扩 pad（用于装饰元素与文字块之间的安全间距） */
function inflate(box: Box, pad: number): Box {
  return {
    x: box.x - pad,
    y: box.y - pad,
    w: box.w + pad * 2,
    h: box.h + pad * 2,
  };
}

function circleHitsBox(
  cx: number,
  cy: number,
  r: number,
  box: Box,
): boolean {
  const nx = clamp(cx, box.x, box.x + box.w);
  const ny = clamp(cy, box.y, box.y + box.h);
  return Math.hypot(cx - nx, cy - ny) < r;
}

function circleHitsCircle(
  cx: number,
  cy: number,
  r: number,
  other: { cx: number; cy: number; r: number },
  gap = 0,
): boolean {
  return Math.hypot(cx - other.cx, cy - other.cy) < r + other.r + gap;
}

interface PlacedCircle {
  cx: number;
  cy: number;
  r: number;
}

/** 元素（含圆环外沿）是否满足离画布边缘 ≥ MIN_EDGE_CLEARANCE */
function withinCanvas(
  cx: number,
  cy: number,
  r: number,
  w: number,
  h: number,
): boolean {
  return (
    cx - r >= MIN_EDGE_CLEARANCE - 0.5 &&
    cx + r <= w - MIN_EDGE_CLEARANCE + 0.5 &&
    cy - r >= MIN_EDGE_CLEARANCE - 0.5 &&
    cy + r <= h - MIN_EDGE_CLEARANCE + 0.5
  );
}

/**
 * 兜底落位（正常情况下不会触发）：把装饰件放到内容区的空位上，
 * 避开英文块与标注块 —— 画布太小、挂不上主词时用。
 */
function placeDecoration(
  radius: number,
  anchor: { ax: number; ay: number },
  content: Box,
  obstacles: Box[],
  placed: PlacedCircle[],
): { cx: number; cy: number } {
  const minX = content.x + radius;
  const maxX = content.x + content.w - radius;
  const minY = content.y + radius;
  const maxY = content.y + content.h - radius;
  if (maxX < minX || maxY < minY) {
    return { cx: content.x + content.w / 2, cy: content.y + content.h / 2 };
  }
  const anchorX = minX + anchor.ax * (maxX - minX);
  const anchorY = minY + anchor.ay * (maxY - minY);

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const GRID = 32;

  let best: { cx: number; cy: number; score: number } | null = null;
  for (let gx = 0; gx <= GRID; gx++) {
    for (let gy = 0; gy <= GRID; gy++) {
      const cx = gx === 0 && gy === 0 ? anchorX : minX + (gx / GRID) * spanX;
      const cy = gx === 0 && gy === 0 ? anchorY : minY + (gy / GRID) * spanY;
      if (cx < minX - 0.5 || cx > maxX + 0.5) continue;
      if (cy < minY - 0.5 || cy > maxY + 0.5) continue;
      let hit = false;
      for (const b of obstacles) {
        if (circleHitsBox(cx, cy, radius, b)) {
          hit = true;
          break;
        }
      }
      if (hit) continue;
      for (const p of placed) {
        if (circleHitsCircle(cx, cy, radius, p, DECOR_GAP)) {
          hit = true;
          break;
        }
      }
      if (hit) continue;
      const dx = (cx - anchorX) / spanX;
      const dy = (cy - anchorY) / spanY;
      const score = dx * dx + dy * dy;
      if (!best || score < best.score) best = { cx, cy, score };
    }
  }
  if (best) return { cx: best.cx, cy: best.cy };
  return { cx: clamp(anchorX, minX, maxX), cy: clamp(anchorY, minY, maxY) };
}

/**
 * 装饰件落位：全部挂在英文组上，并被字形「轻微遮挡」。
 *
 * - **右上族（描边圆环）**：锚点从末字母右侧笔画中点出发，沿主词**向左**一字排开；
 *   圆心 = 锚点 + (描边中线半径) × 45° ⇒ 描边正好压在字笔画上；
 * - **左下族（实心圆）**：锚点从首字母出发，沿主词**向右**一字排开；
 *   圆心 = 锚点正下方 (半径 − 遮挡深度) ⇒ 圆顶被字形压住一点点；
 *   圆底不越过说明行字顶（不然变成「字撞圆」），空间不够时把圆上移、压字更深一点。
 *
 * 遮挡靠**绘制顺序**实现（装饰先画、英文后画，见 SchemePreview），
 * 几何上只需让装饰边缘伸进字形墨迹一点点。
 */
function placeDecorations(
  decorations: PosterDecoration[],
  text: PosterText,
  legend: PosterLegend,
  content: Box,
  w: number,
  h: number,
): void {
  const capHeight = text.wordFontSize * 0.72;
  const capTop = text.box.y;
  const capBottom = capTop + capHeight;
  const capMid = capTop + capHeight / 2;
  const wordRight = text.wordX + text.wordWidth;
  const lastAdvance =
    (GLYPH_ADVANCE[POSTER_WORD[POSTER_WORD.length - 1]] / 1000) * text.wordFontSize;
  const firstAdvance = (GLYPH_ADVANCE[POSTER_WORD[0]] / 1000) * text.wordFontSize;
  // 说明行（副标题）的字顶：实心圆不能压进去
  const subtitleCapTop = text.subtitleBaseline - text.subtitleFontSize * 0.72;

  const placed: PlacedCircle[] = [];
  const obstacles: Box[] = [
    inflate(text.box, 0),
    inflate({ x: legend.x, y: legend.y, w: legend.width, h: legend.height }, 12),
  ];

  const conflicts = (cx: number, cy: number, r: number): boolean =>
    placed.some((p) => circleHitsCircle(cx, cy, r, p, DECOR_GAP));

  // ── 右上族：描边圆环 ──
  for (const d of decorations.filter((x) => x.family === 'upper-right')) {
    const r = d.diameter / 2;
    const outer = r + d.strokeWidth / 2;
    const mid = r - d.strokeWidth / 2; // 描边中线半径
    let done = false;
    // 首选锚点 = 末字母右侧笔画中点（v16.1 三色档原样），后续沿主词向左排开
    for (let step = 0; step < 400; step++) {
      const anchorX = wordRight - lastAdvance * 0.25 - step * ANCHOR_STEP;
      if (anchorX < text.wordX + firstAdvance * 0.2) break;
      const cx = anchorX + mid * SQRT_HALF;
      const cy = capMid - mid * SQRT_HALF;
      if (!withinCanvas(cx, cy, outer, w, h)) continue;
      if (conflicts(cx, cy, outer)) continue;
      d.cx = cx;
      d.cy = cy;
      done = true;
      break;
    }
    if (!done) {
      const pos = placeDecoration(outer, { ax: 1, ay: 0.08 }, content, obstacles, placed);
      d.cx = pos.cx;
      d.cy = pos.cy;
    }
    placed.push({ cx: d.cx, cy: d.cy, r: outer });
  }

  // ── 左下族：实心圆 ──
  for (const d of decorations.filter((x) => x.family === 'lower-left')) {
    const r = d.diameter / 2;
    let done = false;
    // 首选锚点 = 首字母（v16.1 三色档原样），后续沿主词向右排开
    for (let step = 0; step < 400; step++) {
      const anchorX = text.wordX + firstAdvance * 0.1 + step * ANCHOR_STEP;
      if (anchorX > wordRight - firstAdvance * 0.2) break;
      const cx = anchorX;
      // 圆底不越过说明行字顶（窄画布时上移，遮挡深度只会更深、不会穿字）
      const maxCy = subtitleCapTop - r;
      // 圆顶默认埋在基线上方 TEXT_OVERLAP_DEPTH 处（被字形边缘轻微压住）；
      // 允许在「基线 ~ 说明行字顶」这条窄带里下移 —— 用来给上方圆环让位，
      // 免得圆环被挤走（v16.1 三色档只有 1 个实心圆，本分支不会触发）
      const preferredCy = Math.min(capBottom + (r - TEXT_OVERLAP_DEPTH), maxCy);
      // 漂移上限：圆顶最多落到「基线下方 MIN_DECOR_OVERLAP」——
      // 再往下就完全沉到基线以下，脱离主词字形，「被字体边缘轻微遮挡」就失效了。
      // 越界时改为沿主词向右换位（外层 step 循环），而不是继续下沉。
      const driftLimit = Math.min(maxCy, capBottom + r - MIN_DECOR_OVERLAP);
      for (let cy = preferredCy; cy <= driftLimit + 0.001; cy += 1) {
        if (!withinCanvas(cx, cy, r, w, h)) continue;
        if (conflicts(cx, cy, r)) continue;
        d.cx = cx;
        d.cy = cy;
        done = true;
        break;
      }
      if (done) break;
    }
    if (!done) {
      const pos = placeDecoration(r, { ax: 0.06, ay: 0.9 }, content, obstacles, placed);
      d.cx = pos.cx;
      d.cy = pos.cy;
    }
    placed.push({ cx: d.cx, cy: d.cy, r });
  }
}

/**
 * 生成一档的「色卡海报」构图。
 * @param count 色块数量（1~5）
 */
export function composePoster(count: number, w: number, h: number): PosterLayout {
  const margin = posterMargin(w, h);
  const content: Box = {
    x: margin,
    y: margin,
    w: Math.max(0, w - margin * 2),
    h: Math.max(0, h - margin * 2),
  };
  const shares = getProportions(count);

  // ── 1 色：只有主色铺底，没有英文也没有装饰 ──
  if (shares.length < 2) {
    return {
      margin,
      content,
      text: null,
      legend: { x: margin, y: margin, width: 0, height: 0, rowHeight: 0, rows: [] },
      decorations: [],
    };
  }

  // ── 英文文字块 ──
  const secondShare = shares[1];
  const scale = clamp(secondShare / TEXT_SHARE_REFERENCE, TEXT_SHARE_MIN_SCALE, 1);
  const wordEm = textWidthEm(POSTER_WORD, WORD_LETTER_SPACING);
  const wordFontSize = (content.w * WORD_WIDTH_FILL * scale) / wordEm;
  const wordWidth = textWidthPx(POSTER_WORD, wordFontSize, WORD_LETTER_SPACING);
  const subtitleFontSize = wordFontSize * SUBTITLE_RATIO;
  const subtitleWidth = textWidthPx(
    POSTER_SUBTITLE,
    subtitleFontSize,
    SUBTITLE_LETTER_SPACING,
  );

  // ── 标注（规格表）尺寸 ──
  const legendRowHeight = Math.round(clamp(h * 0.021, 15, 19));
  const legendFontSize = Math.round(clamp(h * 0.013, 10, 12));

  // ── 装饰件（先算尺寸，位置稍后落位） ──
  const decorations: PosterDecoration[] = decorPlans(count, shares).map((plan) => {
    let diameter = decorDiameter(plan.share, w, h);
    // 装不下时等比缩到刚好放进留白区
    const maxD = Math.min(content.w, content.h);
    if (diameter > maxD) diameter = maxD;
    return {
      colorIndex: plan.colorIndex,
      kind: plan.kind,
      share: plan.share,
      family: plan.family,
      cx: 0,
      cy: 0,
      diameter,
      strokeWidth:
        plan.kind === 'ring' ? Math.max(2, diameter * RING_STROKE_RATIO) : 0,
    };
  });

  // ── 纵向结构 ──
  const capHeight = wordFontSize * 0.72;
  const subtitleBaselineGap = wordFontSize * SUBTITLE_BASELINE_GAP + subtitleFontSize * 1.15;
  const typeBoxHeight = capHeight + subtitleBaselineGap;

  // 标注块宽度（取最坏情况：7 字符 HEX + 4 个 CJK）
  const legendWidth = legendRowWidth('FFFFFF', '色色色色', legendFontSize);
  const legendHeight = count * legendRowHeight;

  // 纵向排布（v18 统一口径，2/3/4/5 色档一致）：
  // - 英文组（主词 + 说明行）在内容区里**上下居中、靠左**；
  // - 标注（规格表）贴内容区**底边**左角（与 v16 一致，规则不变）。
  const legendY = content.y + content.h - legendHeight;
  let wordTop = content.y + Math.max(0, (content.h - typeBoxHeight) / 2);
  // 兜底：矮画布上英文组会撞到标注块 → 把英文组上移
  if (wordTop + typeBoxHeight > legendY - LEGEND_KEEPOUT) {
    wordTop = Math.max(content.y, legendY - LEGEND_KEEPOUT - typeBoxHeight);
  }

  const wordBaseline = wordTop + capHeight;
  const subtitleBaseline = wordBaseline + subtitleBaselineGap;

  const text: PosterText = {
    word: POSTER_WORD,
    wordFontSize,
    wordX: content.x,
    wordBaseline,
    wordWidth,
    subtitle: POSTER_SUBTITLE,
    subtitleFontSize,
    subtitleX: content.x,
    subtitleBaseline,
    subtitleWidth,
    box: {
      x: content.x,
      y: wordTop,
      w: Math.max(wordWidth, subtitleWidth),
      h: typeBoxHeight,
    },
  };

  const legend: PosterLegend = {
    x: content.x,
    y: legendY,
    width: legendWidth,
    height: legendHeight,
    rowHeight: legendRowHeight,
    rows: Array.from({ length: count }, (_, i) => ({ colorIndex: i })),
  };

  // ── 装饰件落位：全部挂在英文组上，被字形轻微遮挡 ──
  placeDecorations(decorations, text, legend, content, w, h);

  return { margin, content, text, legend, decorations };
}
