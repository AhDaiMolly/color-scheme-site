/**
 * v15 · 方案预览「按色块数量分档的比例构图」
 *
 * 口径（唯一事实源，改动请同步 proportion.test.ts 与交付说明）：
 *
 * 1. 分档比例表（PROPORTION_TABLE）
 *    按**色块数量**分档，第 1 个 = 主色 = 最大份额，**顺序即色块顺序**
 *    （拖拽调序后份额跟着顺序走，主色永远是最大份额那一个）。
 *      2 色 → 70 / 30
 *      3 色 → 60 / 30 / 10
 *      4 色 → 55 / 25 / 15 / 5
 *      5 色 → 45 / 25 / 15 / 10 / 5
 *    每档之和恒为 1。
 *
 * 2. 面积口径：**形状面积 = 份额 × 预览区面积**
 *    于是「主色铺底 + 辅色形状叠压」天然满足比例：
 *        主色可见面积 = 1 − Σ(辅色形状面积) = 主色份额
 *    例：3 色档 60/30/10 → 预览区里辅色形状分别占 30% 与 10%，
 *        主色铺底露出的部分正好 60%。
 *
 * 3. 线性尺寸由面积反解（shapeSizeFor）：
 *        方块   面积 = s²          → s = √A
 *        圆     面积 = π·d²/4      → d = √(4A/π)
 *        三角   面积 = √3/4·b²    → b = √(4A/√3)   （正三角形，底边 = 边长 b）
 *
 * 4. 构图（composeComposition）
 *    每档一套「形状 + 目标锚点」模板，再用网格搜索把形状落到
 *    容器里**不出界、尽量零重叠、尽量贴近期望锚点**的位置。
 *    碰撞判定用**真实轮廓**（圆按圆、三角按三角形、方块按矩形），
 *    不是包围盒 —— 否则圆/三角四角的空白会被误判成占位，
 *    竖屏下 4~5 色档会被迫叠成一坨。
 *    模板锚点按竖屏手机比例调过；换容器宽高比时由网格搜索自适应，
 *    因此编辑页小预览与全屏大预览用的是同一套规则。
 */

/** 形状种类：方块 / 圆 / 三角 */
export type ShapeKind = 'square' | 'circle' | 'triangle';

/** 各档位的色彩比例（第 1 个 = 主色 = 最大份额，顺序即色块顺序） */
export const PROPORTION_TABLE: Readonly<Record<number, readonly number[]>> = {
  2: [0.7, 0.3],
  3: [0.6, 0.3, 0.1],
  4: [0.55, 0.25, 0.15, 0.05],
  5: [0.45, 0.25, 0.15, 0.1, 0.05],
};

/** 形状面积系数：area = size² / factor（方块 1 / 圆 4/π / 三角 4/√3） */
export const SHAPE_AREA_FACTOR: Readonly<Record<ShapeKind, number>> = {
  square: 1,
  circle: 4 / Math.PI,
  triangle: 4 / Math.sqrt(3),
};

/**
 * 取某个色块数量对应的比例表。
 * 0 个 → 空；1 个 → 主色 100%；2~5 → 查表；超过 5 → 用 5 档。
 */
export function getProportions(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [1];
  const clamped = Math.min(count, 5);
  return [...PROPORTION_TABLE[clamped]];
}

/** 由份额 + 容器尺寸算出形状的线性尺寸（px） */
export function shapeSizeFor(
  share: number,
  kind: ShapeKind,
  containerW: number,
  containerH: number,
): number {
  if (!(share > 0) || !(containerW > 0) || !(containerH > 0)) return 0;
  const area = share * containerW * containerH;
  return Math.sqrt(area * SHAPE_AREA_FACTOR[kind]);
}

/** 形状的目标面积（px²） */
export function shapeAreaFor(
  share: number,
  containerW: number,
  containerH: number,
): number {
  if (!(share > 0) || !(containerW > 0) || !(containerH > 0)) return 0;
  return share * containerW * containerH;
}

/** 包围盒（px） */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 三角形包围盒高（正三角形：h = b·√3/2） */
function triangleHeight(size: number): number {
  return (size * Math.sqrt(3)) / 2;
}

/** 求某形状在给定中心点下的包围盒 */
export function shapeBox(kind: ShapeKind, cx: number, cy: number, size: number): Box {
  if (kind === 'triangle') {
    const h = triangleHeight(size);
    return { x: cx - size / 2, y: cy - h / 2, w: size, h };
  }
  return { x: cx - size / 2, y: cy - size / 2, w: size, h: size };
}

/** 三角形三个顶点（正三角形，底边水平、尖端朝上，以包围盒中心定位） */
export function trianglePoints(cx: number, cy: number, size: number): string {
  const h = triangleHeight(size);
  return [
    `${round(cx)},${round(cy - h / 2)}`,
    `${round(cx + size / 2)},${round(cy + h / 2)}`,
    `${round(cx - size / 2)},${round(cy + h / 2)}`,
  ].join(' ');
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// ───────────────────────── 精确几何（碰撞判定用） ─────────────────────────

type Pt = [number, number];
type Poly = Pt[];

type Geom =
  | { type: 'poly'; poly: Poly }
  | { type: 'circle'; cx: number; cy: number; r: number };

function rectPoly(cx: number, cy: number, size: number): Poly {
  const h = size / 2;
  return [
    [cx - h, cy - h],
    [cx + h, cy - h],
    [cx + h, cy + h],
    [cx - h, cy + h],
  ];
}

function trianglePoly(cx: number, cy: number, size: number): Poly {
  const h = triangleHeight(size);
  return [
    [cx, cy - h / 2],
    [cx + size / 2, cy + h / 2],
    [cx - size / 2, cy + h / 2],
  ];
}

/** 形状 → 几何体 */
export function geometryOf(
  kind: ShapeKind,
  cx: number,
  cy: number,
  size: number,
): Geom {
  if (kind === 'circle') return { type: 'circle', cx, cy, r: size / 2 };
  if (kind === 'triangle') return { type: 'poly', poly: trianglePoly(cx, cy, size) };
  return { type: 'poly', poly: rectPoly(cx, cy, size) };
}

function project(poly: Poly, ax: number, ay: number): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const [x, y] of poly) {
    const v = x * ax + y * ay;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return [min, max];
}

/** 凸多边形之间的最小平移距离（SAT）；不相交返回 0 */
function polyPenetration(a: Poly, b: Poly): number {
  let minOverlap = Infinity;
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const ex = p2[0] - p1[0];
      const ey = p2[1] - p1[1];
      const len = Math.hypot(ex, ey);
      if (len === 0) continue;
      const ax = -ey / len;
      const ay = ex / len;
      const pa = project(a, ax, ay);
      const pb = project(b, ax, ay);
      const overlap = Math.min(pa[1], pb[1]) - Math.max(pa[0], pb[0]);
      if (overlap <= 0) return 0;
      if (overlap < minOverlap) minOverlap = overlap;
    }
  }
  return minOverlap === Infinity ? 0 : minOverlap;
}

function pointInPoly(p: Pt, poly: Poly): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const hit =
      yi > p[1] !== yj > p[1] &&
      p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function distPointSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function distPointPoly(p: Pt, poly: Poly): number {
  if (pointInPoly(p, poly)) return 0;
  let min = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const d = distPointSeg(p, poly[j], poly[i]);
    if (d < min) min = d;
  }
  return min;
}

/**
 * 两个形状的穿透深度（px）：0 = 不相交，>0 = 相交的「最小平移距离」。
 * 圆用圆、三角用三角形、方块用矩形，都是真实轮廓，不是包围盒。
 */
export function penetrationBetween(a: Geom, b: Geom): number {
  if (a.type === 'circle' && b.type === 'circle') {
    const d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
    return Math.max(0, a.r + b.r - d);
  }
  if (a.type === 'circle') {
    return Math.max(0, a.r - distPointPoly([a.cx, a.cy], (b as { poly: Poly }).poly));
  }
  if (b.type === 'circle') {
    return Math.max(0, b.r - distPointPoly([b.cx, b.cy], (a as { poly: Poly }).poly));
  }
  return polyPenetration((a as { poly: Poly }).poly, (b as { poly: Poly }).poly);
}

/** 某点是否落在形状真实轮廓内 */
export function pointInShape(kind: ShapeKind, cx: number, cy: number, size: number, x: number, y: number): boolean {
  if (kind === 'circle') {
    const r = size / 2;
    return Math.hypot(x - cx, y - cy) <= r;
  }
  const poly = kind === 'triangle' ? trianglePoly(cx, cy, size) : rectPoly(cx, cy, size);
  return pointInPoly([x, y], poly);
}

// ───────────────────────── 构图 ─────────────────────────

/** 单个形状的最终落位 */
export interface ShapePlacement {
  /** 在方案里的颜色下标（0 = 主色；辅色从 1 开始） */
  colorIndex: number;
  kind: ShapeKind;
  /** 份额（0~1） */
  share: number;
  /** 中心点 px */
  cx: number;
  cy: number;
  /** 线性尺寸 px：方块边长 / 圆直径 / 三角边长 */
  size: number;
  /** 目标面积 px² */
  area: number;
  /** 实际面积 px²（size 受容器尺寸约束被缩小时会小于 area） */
  actualArea: number;
  /** 尺寸缩放系数（1 = 未缩放；容器装不下时才 < 1） */
  scale: number;
  /** 包围盒 px */
  box: Box;
}

/** 每档的构图模板：形状 + 期望锚点（容器宽高的比例） */
interface Template {
  kind: ShapeKind;
  ax: number;
  ay: number;
}

const TEMPLATES: Readonly<Record<number, readonly Template[]>> = {
  1: [],
  // 2 色：一个大圆悬在上方偏右，主色从四周大面积露出
  2: [{ kind: 'circle', ax: 0.58, ay: 0.31 }],
  // 3 色：大方块右上 + 小圆左下，形成对角张力
  3: [
    { kind: 'square', ax: 0.68, ay: 0.24 },
    { kind: 'circle', ax: 0.24, ay: 0.63 },
  ],
  // 4 色：方块左上 + 圆右中 + 三角右下错落
  4: [
    { kind: 'square', ax: 0.40, ay: 0.22 },
    { kind: 'circle', ax: 0.74, ay: 0.50 },
    { kind: 'triangle', ax: 0.72, ay: 0.80 },
  ],
  // 5 色：方块右上 + 圆左中 + 三角右下 + 小方块点缀右侧空档
  5: [
    { kind: 'square', ax: 0.62, ay: 0.19 },
    { kind: 'circle', ax: 0.23, ay: 0.47 },
    { kind: 'triangle', ax: 0.74, ay: 0.80 },
    { kind: 'square', ax: 0.80, ay: 0.35 },
  ],
};

/** 网格搜索的分辨率（每轴候选点数） */
const GRID_X = 72;
const GRID_Y = 120;

function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function expand(b: Box, by: number): Box {
  return { x: b.x - by, y: b.y - by, w: b.w + by * 2, h: b.h + by * 2 };
}

/** 形状能放进容器时的最大尺寸（超出则等比缩到刚好放下） */
function maxFittingSize(kind: ShapeKind, containerW: number, containerH: number): number {
  if (kind === 'triangle') {
    const byWidth = containerW;
    const byHeight = containerH / (Math.sqrt(3) / 2);
    return Math.min(byWidth, byHeight);
  }
  return Math.min(containerW, containerH);
}

/**
 * 生成一档的构图：返回每个辅色形状的落位。
 * 容器尺寸为 0 时返回空数组。
 */
export function composeComposition(
  count: number,
  containerW: number,
  containerH: number,
): ShapePlacement[] {
  if (!(containerW > 0) || !(containerH > 0)) return [];

  const shares = getProportions(count);
  const templates = TEMPLATES[Math.min(count, 5)] ?? [];
  const placed: ShapePlacement[] = [];

  for (let i = 1; i < shares.length; i++) {
    const share = shares[i];
    const tpl = templates[i - 1];
    if (!tpl) break;

    const idealSize = shapeSizeFor(share, tpl.kind, containerW, containerH);
    if (!(idealSize > 0)) continue;

    // 容器实在装不下时等比缩小（正常尺寸下不会触发）
    const limit = maxFittingSize(tpl.kind, containerW, containerH);
    const size = Math.min(idealSize, limit);
    const scale = idealSize > 0 ? size / idealSize : 1;

    const anchorX = tpl.ax * containerW;
    const anchorY = tpl.ay * containerH;

    // 候选点：模板锚点 + 均匀网格
    const candidates: Array<{ x: number; y: number }> = [{ x: anchorX, y: anchorY }];
    for (let gx = 0; gx <= GRID_X; gx++) {
      for (let gy = 0; gy <= GRID_Y; gy++) {
        candidates.push({
          x: (gx / GRID_X) * containerW,
          y: (gy / GRID_Y) * containerH,
        });
      }
    }

    let zeroHit: { x: number; y: number; score: number } | null = null;
    let minHit: { x: number; y: number; score: number; pen: number } | null = null;

    for (const c of candidates) {
      const box = shapeBox(tpl.kind, c.x, c.y, size);
      // 必须完整落在容器内
      if (
        box.x < -0.5 ||
        box.y < -0.5 ||
        box.x + box.w > containerW + 0.5 ||
        box.y + box.h > containerH + 0.5
      ) {
        continue;
      }

      const geom = geometryOf(tpl.kind, c.x, c.y, size);
      let pen = 0;
      for (const p of placed) {
        pen += penetrationBetween(geom, geometryOf(p.kind, p.cx, p.cy, p.size));
      }

      const dx = (c.x - anchorX) / containerW;
      const dy = (c.y - anchorY) / containerH;
      // 贴边惩罚：鼓励留一点呼吸空间
      const edge = Math.min(
        box.x,
        box.y,
        containerW - (box.x + box.w),
        containerH - (box.y + box.h),
      );
      const edgePenalty = edge < 2 ? 0.2 : 0;
      const score = dx * dx + dy * dy + edgePenalty;

      if (pen <= 0.01) {
        if (!zeroHit || score < zeroHit.score) zeroHit = { x: c.x, y: c.y, score };
      }
      if (!minHit || pen < minHit.pen - 0.01 || (Math.abs(pen - minHit.pen) <= 0.01 && score < minHit.score)) {
        minHit = { x: c.x, y: c.y, score, pen };
      }
    }

    const picked = zeroHit ?? minHit;
    const cx = picked ? picked.x : anchorX;
    const cy = picked ? picked.y : anchorY;
    const box = shapeBox(tpl.kind, cx, cy, size);
    placed.push({
      colorIndex: i,
      kind: tpl.kind,
      share,
      cx,
      cy,
      size,
      area: shapeAreaFor(share, containerW, containerH),
      actualArea:
        tpl.kind === 'circle'
          ? Math.PI * (size / 2) ** 2
          : tpl.kind === 'triangle'
            ? (Math.sqrt(3) / 4) * size ** 2
            : size ** 2,
      scale,
      box,
    });
  }

  return placed;
}

/** 标注落位（相对容器的 px） */
export interface LabelPlacement {
  /** 颜色下标（0 = 主色） */
  colorIndex: number;
  /** 标注框左上角 */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 标注相对形状的方向 */
  side: 'left' | 'right' | 'top' | 'bottom';
  /** 取色用的锚点（判断标注落在哪种颜色的背景上） */
  sampleX: number;
  sampleY: number;
}

/**
 * 选主色标注的位置：优先左下角，避开所有形状真实轮廓；
 * 四个角都被占时选重叠面积最小的那个。
 */
export function pickPrimaryLabelZone(
  shapes: ShapePlacement[],
  containerW: number,
  containerH: number,
  labelW: number,
  labelH: number,
  pad = 12,
): LabelPlacement {
  const corners: Array<{ side: 'left' | 'right' | 'top' | 'bottom'; x: number; y: number }> = [
    { side: 'left', x: pad, y: containerH - labelH - pad },
    { side: 'top', x: pad, y: pad },
    { side: 'right', x: containerW - labelW - pad, y: containerH - labelH - pad },
    { side: 'bottom', x: containerW - labelW - pad, y: pad },
  ];

  let best: { label: LabelPlacement; overlap: number } | null = null;
  for (const c of corners) {
    const box: Box = { x: c.x, y: c.y, w: labelW, h: labelH };
    let overlap = 0;
    for (const s of shapes) {
      if (pointInShape(s.kind, s.cx, s.cy, s.size, c.x + labelW / 2, c.y + labelH / 2)) {
        overlap += 1;
      }
    }
    if (!best || overlap < best.overlap) {
      best = {
        overlap,
        label: {
          colorIndex: 0,
          x: c.x,
          y: c.y,
          w: labelW,
          h: labelH,
          side: c.side,
          sampleX: c.x + labelW / 2,
          sampleY: c.y + labelH / 2,
        },
      };
    }
    if (overlap === 0) break;
  }
  return best!.label;
}

/**
 * 标注落位用的「有效包围盒」：反映形状在质心高度处的**真实可见宽度**。
 * 三角形在质心高度只有底边的一半宽，用包围盒会把标注推得太远。
 */
function effectiveBox(s: ShapePlacement): Box {
  if (s.kind === 'triangle') {
    return { x: s.cx - s.size / 4, y: s.box.y, w: s.size / 2, h: s.box.h };
  }
  return s.box;
}

/**
 * 给每个辅色形状安排标注位置：贴着形状外沿，
 * 优先选「放得下且不压到别的形状 / 主色标注」的一侧。
 */
export function resolveShapeLabels(
  shapes: ShapePlacement[],
  containerW: number,
  containerH: number,
  labelW: number,
  labelH: number,
  primaryZone?: LabelPlacement,
): LabelPlacement[] {
  const out: LabelPlacement[] = [];
  const gap = 6;

  for (const s of shapes) {
    const eb = effectiveBox(s);
    const sides: Array<{ side: LabelPlacement['side']; x: number; y: number; sx: number; sy: number }> = [
      {
        side: 'right',
        x: eb.x + eb.w + gap,
        y: s.cy - labelH / 2,
        sx: eb.x + eb.w + gap + 2,
        sy: s.cy,
      },
      {
        side: 'left',
        x: eb.x - gap - labelW,
        y: s.cy - labelH / 2,
        sx: eb.x - gap - 2,
        sy: s.cy,
      },
      {
        side: 'bottom',
        x: s.cx - labelW / 2,
        y: s.box.y + s.box.h + gap - 2,
        sx: s.cx,
        sy: s.box.y + s.box.h + gap,
      },
      {
        side: 'top',
        x: s.cx - labelW / 2,
        y: s.box.y - gap - labelH,
        sx: s.cx,
        sy: s.box.y - gap - 2,
      },
    ];

    let picked: LabelPlacement | null = null;

    for (const cand of sides) {
      // 必须落在容器内
      if (cand.x < 0 || cand.y < 0 || cand.x + labelW > containerW || cand.y + labelH > containerH) {
        continue;
      }
      const box: Box = { x: cand.x, y: cand.y, w: labelW, h: labelH };
      // 标注中心点不能落在任何形状真实轮廓上
      let clash = false;
      const cx = cand.x + labelW / 2;
      const cy = cand.y + labelH / 2;
      for (const other of shapes) {
        if (other === s) continue;
        if (pointInShape(other.kind, other.cx, other.cy, other.size, cx, cy)) {
          clash = true;
          break;
        }
      }
      // 不能压到主色标注
      if (!clash && primaryZone) {
        if (
          cx > primaryZone.x &&
          cx < primaryZone.x + primaryZone.w &&
          cy > primaryZone.y &&
          cy < primaryZone.y + primaryZone.h
        ) {
          clash = true;
        }
      }
      if (clash) continue;
      picked = {
        colorIndex: s.colorIndex,
        x: cand.x,
        y: cand.y,
        w: labelW,
        h: labelH,
        side: cand.side,
        sampleX: cand.sx,
        sampleY: cand.sy,
      };
      break;
    }

    if (!picked) {
      // 实在放不下：退到形状下方
      const x = Math.max(0, Math.min(containerW - labelW, s.cx - labelW / 2));
      const y = Math.max(0, Math.min(containerH - labelH, s.box.y + s.box.h + gap - 2));
      picked = {
        colorIndex: s.colorIndex,
        x,
        y,
        w: labelW,
        h: labelH,
        side: 'bottom',
        sampleX: s.cx,
        sampleY: y + labelH / 2,
      };
    }
    out.push(picked);
  }

  return out;
}

/** 标注框尺寸估算（用于落位计算；实际渲染由 CSS 决定） */
export function estimateLabelSize(containerW: number, containerH: number): { w: number; h: number } {
  return {
    w: Math.max(72, Math.min(150, containerW * 0.34)),
    h: Math.max(18, Math.min(30, containerH * 0.05)),
  };
}

/**
 * 取某个点落在哪种颜色的背景上（后画的形状盖前面的）。
 * @param hexes 颜色下标 → HEX（不含 #）
 */
export function colorUnderPoint(
  shapes: ShapePlacement[],
  hexes: string[],
  x: number,
  y: number,
): string {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (pointInShape(s.kind, s.cx, s.cy, s.size, x, y)) {
      return hexes[s.colorIndex] ?? hexes[0] ?? '#FFFFFF';
    }
  }
  return hexes[0] ?? '#FFFFFF';
}
