/**
 * v16 · 方案预览「色卡海报」构图
 *
 * 口径（唯一事实源，改动请同步 poster.test.ts 与交付说明）：
 *
 * 1. 三类元素（用户 2026-12-21 原话：「主色铺底，上面一段英文……其他比例色就用不同大小的圆圈、圆环做装饰」）
 *    - 主色（colors[0]）铺满整个画布作底；
 *    - 第二比例色（colors[1]）承载**一段英文**（主词 + 说明行），是画面主视觉；
 *    - 其余比例色（colors[2..]）用**实心圆 / 描边圆环**做装饰，大小按份额递减、错落分布。
 *
 * 2. 分档比例表沿用 v15（见 utils/proportion.ts），份额映射：
 *    - 第二色份额 → 英文**字号**（字号越大 = 视觉分量越重）；
 *    - 其余色份额 → 装饰圆**直径**（份额大的圆大，直径 ∝ √份额 ⇒ 圆面积 ∝ 份额）。
 *
 * 3. 尺寸口径
 *    - 英文主词字号 F = 内容区宽 × WORD_WIDTH_FILL ÷ 主词排版宽度(em) × 字号系数；
 *      字号系数 = clamp(第二色份额 ÷ 0.30, 0.80, 1.00)；
 *    - 说明行字号 = F × SUBTITLE_RATIO，字距放宽到 0.26em；
 *    - 装饰圆直径 = DECOR_DIAMETER_BASE × min(画布宽, 画布高) × √(份额 ÷ 0.15)。
 *
 * 4. 排版与留白
 *    - 四周留白 = clamp(min(W,H) × 0.085, 16, 44)；
 *    - 所有元素都落在留白内，离画布边缘 ≥ MIN_EDGE_CLEARANCE(12px)
 *      （v15 遗留的「元素贴边 → 观感粗糙」问题）；
 *    - 版面是**对角线构图**：英文主词 + 标注沉在左下（标注底边与内容区底边齐平），
 *      装饰圆从右上角沿对角线向左下收拢；2 色（无装饰圆）时英文组竖向居中；
 *    - 装饰圆之间、装饰圆与英文块 / 标注块之间**不允许重叠**（网格搜索避让，
 *      圆环按「外沿半径 = 半径 + 描边宽/2」参与碰撞计算）。
 *
 * 5. 标注（HEX + 名称）固定在画面**左下角**，排成「色卡规格表」：
 *    每行 = 一个 3px 同色色条 + `#HEX` + 色彩名称；
 *    文字沿用 mutedTextOn(主色)（低饱和、无底衬），行序 = 色块顺序。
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

/** 装饰圆直径基准：份额 0.15 时直径 = BASE × min(W,H) */
const DECOR_DIAMETER_BASE = 0.25;
/** 装饰元素彼此之间的额外间隙（px）：两圆不重叠之外再留一点呼吸感 */
const DECOR_GAP = 5;
const DECOR_DIAMETER_REF_SHARE = 0.15;
/** 圆环描边宽度 = 直径 × 该系数（下限 2px） */
const RING_STROKE_RATIO = 0.13;

/**
 * 装饰元素的目标锚点（在被自身半径裁剪过的可行区域内取相对位置）。
 * v16 构图：**右上角 → 左下方的对角线**。
 * ax = 1 ⇒ 圆/环的右沿与内容区右沿对齐（贴住右留白，视觉上「压角」）；
 * 尺寸最大的装饰排在最上（右上角），其后逐级向左下收拢，
 * 与左下角的英文块构成一条对角线 —— 而不是一条平铺的竖直列。
 */
const DECOR_ANCHORS: ReadonlyArray<{ ax: number; ay: number }> = [
  { ax: 1, ay: 0.05 },
  { ax: 0.84, ay: 0.23 },
  { ax: 0.66, ay: 0.41 },
];

/** 装饰元素与英文块 / 标注块之间的额外安全间距（px） */
const DECOR_CLEARANCE = 12;

export type DecorKind = 'disc' | 'ring';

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
  share: number;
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

/** 装饰圆直径（px）：份额越大圆越大（直径 ∝ √份额 ⇒ 面积 ∝ 份额） */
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

/** 装饰元素类型：第 3 个色=圆环，第 4 个色=实心圆，第 5 个色=圆环（实心/描边混用） */
export function decorKindFor(colorIndex: number): DecorKind {
  return colorIndex % 2 === 0 ? 'ring' : 'disc';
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

/**
 * 网格搜索：把一个装饰圆放到「不压文字块、不压其它装饰、且尽量靠近目标锚点」的位置。
 * 候选点 = 锚点 + 可行区域上的均匀网格；先取零碰撞里离锚点最近的。
 */
function placeDecoration(
  radius: number,
  anchor: { ax: number; ay: number },
  content: Box,
  obstacles: Box[],
  placed: Array<{ cx: number; cy: number; r: number }>,
): { cx: number; cy: number } {
  // 可行中心区间：留白内再扣掉自身半径 ⇒ 元素离画布边缘 ≥ margin ≥ 16px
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

  // ── 装饰元素（先算尺寸，位置稍后由网格搜索决定） ──
  const decorations: PosterDecoration[] = [];
  for (let i = 2; i < shares.length; i++) {
    const share = shares[i];
    let diameter = decorDiameter(share, w, h);
    // 装不下时等比缩到刚好放进留白区
    const maxD = Math.min(content.w, content.h);
    if (diameter > maxD) diameter = maxD;
    const kind = decorKindFor(i);
    decorations.push({
      colorIndex: i,
      kind,
      share,
      cx: 0,
      cy: 0,
      diameter,
      strokeWidth: kind === 'ring' ? Math.max(2, diameter * RING_STROKE_RATIO) : 0,
    });
  }

  // ── 纵向结构 ──
  const capHeight = wordFontSize * 0.72;
  const subtitleBaselineGap = wordFontSize * SUBTITLE_BASELINE_GAP + subtitleFontSize * 1.15;
  const legendTopGap = wordFontSize * LEGEND_GAP;
  const typeBoxHeight = capHeight + subtitleBaselineGap;

  // 标注块宽度（取最坏情况：7 字符 HEX + 4 个 CJK）
  const legendWidth = legendRowWidth('FFFFFF', '色色色色', legendFontSize);
  const legendHeight = count * legendRowHeight;

  // 英文 + 标注作为一组：
  // - 有装饰圆（3~5 色）时**下沉到画面下方**，标注块底边与内容区底边齐平，
  //   与右上角的装饰圆形成一条对角线，避免下半屏空一大块（v15 观感粗糙的成因之一）；
  // - 2 色（无装饰圆）时保持竖向居中，画面重心居中稳定。
  const groupHeight = typeBoxHeight + legendTopGap + legendHeight;
  const wordTop = decorations.length
    ? content.y + Math.max(0, content.h - groupHeight)
    : content.y + Math.max(0, (content.h - groupHeight) / 2);
  const legendY = wordTop + typeBoxHeight + legendTopGap;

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

  // ── 装饰元素落位：避开英文块与标注块，互相也不重叠 ──
  const obstacles: Box[] = [
    inflate(text.box, DECOR_CLEARANCE),
    inflate(
      { x: legend.x, y: legend.y, w: legend.width, h: legend.height },
      DECOR_CLEARANCE,
    ),
  ];
  const placedCircles: Array<{ cx: number; cy: number; r: number }> = [];
  decorations.forEach((d, idx) => {
    const anchor = DECOR_ANCHORS[idx % DECOR_ANCHORS.length];
    // 圆环按外沿半径参与碰撞（描边画在路径两侧）
    const radius = d.diameter / 2 + (d.kind === 'ring' ? d.strokeWidth / 2 : 0);
    const pos = placeDecoration(radius, anchor, content, obstacles, placedCircles);
    d.cx = pos.cx;
    d.cy = pos.cy;
    placedCircles.push({ cx: d.cx, cy: d.cy, r: radius });
  });

  return { margin, content, text, legend, decorations };
}
