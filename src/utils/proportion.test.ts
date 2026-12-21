import { describe, expect, it } from 'vitest';
import {
  PROPORTION_TABLE,
  SHAPE_AREA_FACTOR,
  colorUnderPoint,
  composeComposition,
  estimateLabelSize,
  geometryOf,
  getProportions,
  penetrationBetween,
  pickPrimaryLabelZone,
  pointInShape,
  resolveShapeLabels,
  shapeAreaFor,
  shapeBox,
  shapeSizeFor,
  trianglePoints,
} from './proportion';

/** 全屏预览（iPhone 竖屏）与编辑页内嵌预览的典型尺寸 */
const FULLSCREEN = { w: 390, h: 844 };
const EDITOR = { w: 390, h: 523 };

describe('分档比例表', () => {
  it('与产品口径完全一致', () => {
    expect(PROPORTION_TABLE[2]).toEqual([0.7, 0.3]);
    expect(PROPORTION_TABLE[3]).toEqual([0.6, 0.3, 0.1]);
    expect(PROPORTION_TABLE[4]).toEqual([0.55, 0.25, 0.15, 0.05]);
    expect(PROPORTION_TABLE[5]).toEqual([0.45, 0.25, 0.15, 0.1, 0.05]);
  });

  it('每档之和恒为 1', () => {
    for (const [, shares] of Object.entries(PROPORTION_TABLE)) {
      const sum = shares.reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 10);
    }
  });

  it('每档递减且第 1 个是主色（最大份额）', () => {
    for (const [, shares] of Object.entries(PROPORTION_TABLE)) {
      for (let i = 1; i < shares.length; i++) {
        expect(shares[i]).toBeLessThan(shares[i - 1]);
      }
      expect(shares[0]).toBeGreaterThanOrEqual(0.45);
    }
  });

  it('getProportions：0 → 空，1 → 100%，2~5 → 查表，超过 5 → 用 5 档', () => {
    expect(getProportions(0)).toEqual([]);
    expect(getProportions(1)).toEqual([1]);
    expect(getProportions(2)).toEqual([0.7, 0.3]);
    expect(getProportions(3)).toEqual([0.6, 0.3, 0.1]);
    expect(getProportions(4)).toEqual([0.55, 0.25, 0.15, 0.05]);
    expect(getProportions(5)).toEqual([0.45, 0.25, 0.15, 0.1, 0.05]);
    expect(getProportions(9)).toEqual([0.45, 0.25, 0.15, 0.1, 0.05]);
  });
});

describe('面积 ↔ 线性尺寸换算', () => {
  const W = 390;
  const H = 844;
  const area = W * H;

  it('shapeAreaFor = 份额 × 预览区面积', () => {
    expect(shapeAreaFor(0.3, W, H)).toBeCloseTo(0.3 * area, 6);
    expect(shapeAreaFor(0.05, W, H)).toBeCloseTo(0.05 * area, 6);
  });

  it('方块：面积 = s²', () => {
    const s = shapeSizeFor(0.25, 'square', W, H);
    expect(s).toBeCloseTo(Math.sqrt(0.25 * area), 6);
    expect(s * s).toBeCloseTo(0.25 * area, 4);
  });

  it('圆：面积 = π·d²/4', () => {
    const d = shapeSizeFor(0.15, 'circle', W, H);
    expect(d).toBeCloseTo(Math.sqrt((4 * 0.15 * area) / Math.PI), 6);
    expect((Math.PI * d * d) / 4).toBeCloseTo(0.15 * area, 4);
  });

  it('三角：面积 = √3/4·b²', () => {
    const b = shapeSizeFor(0.1, 'triangle', W, H);
    expect(b).toBeCloseTo(Math.sqrt((4 * 0.1 * area) / Math.sqrt(3)), 6);
    expect((Math.sqrt(3) / 4) * b * b).toBeCloseTo(0.1 * area, 4);
  });

  it('面积系数与文档口径一致', () => {
    expect(SHAPE_AREA_FACTOR.square).toBe(1);
    expect(SHAPE_AREA_FACTOR.circle).toBeCloseTo(4 / Math.PI, 10);
    expect(SHAPE_AREA_FACTOR.triangle).toBeCloseTo(4 / Math.sqrt(3), 10);
  });

  it('非法输入返回 0（不产生 NaN）', () => {
    expect(shapeSizeFor(0, 'square', W, H)).toBe(0);
    expect(shapeSizeFor(0.3, 'square', 0, H)).toBe(0);
    expect(shapeAreaFor(-1, W, H)).toBe(0);
  });
});

describe('形状几何', () => {
  it('三角形顶点构成正三角形，面积为 √3/4·b²', () => {
    const b = 195;
    const pts = trianglePoints(100, 100, b)
      .split(' ')
      .map((p) => p.split(',').map(Number));
    expect(pts).toHaveLength(3);
    const [p1, p2, p3] = pts;
    const side = (a: number[], c: number[]) => Math.hypot(a[0] - c[0], a[1] - c[1]);
    // trianglePoints 输出保留 2 位小数，按 2 位精度比较
    expect(side(p1, p2)).toBeCloseTo(b, 2);
    expect(side(p2, p3)).toBeCloseTo(b, 2);
    expect(side(p3, p1)).toBeCloseTo(b, 2);
  });

  it('shapeBox：方块/圆是正方形盒，三角盒高 = b·√3/2', () => {
    const sq = shapeBox('square', 100, 100, 60);
    expect(sq).toEqual({ x: 70, y: 70, w: 60, h: 60 });
    const tri = shapeBox('triangle', 100, 100, 60);
    expect(tri.w).toBeCloseTo(60, 6);
    expect(tri.h).toBeCloseTo((60 * Math.sqrt(3)) / 2, 6);
  });

  it('pointInShape：落在真实轮廓内才为 true', () => {
    // 三角形中心高处的半宽只有底边一半
    expect(pointInShape('triangle', 100, 100, 100, 100, 100)).toBe(true);
    expect(pointInShape('triangle', 100, 100, 100, 145, 120)).toBe(false);
    expect(pointInShape('circle', 100, 100, 100, 155, 100)).toBe(false);
    expect(pointInShape('circle', 100, 100, 100, 145, 100)).toBe(true);
    expect(pointInShape('square', 100, 100, 100, 149, 100)).toBe(true);
  });

  it('penetrationBetween：相交为正、分离为 0，且按真实轮廓而不是包围盒判定', () => {
    const a = geometryOf('square', 100, 100, 100);
    const b = geometryOf('square', 150, 100, 100);
    expect(penetrationBetween(a, b)).toBeCloseTo(50, 6);

    // 圆与方块：圆心落在方块矩形内但靠近边角 → 圆心到矩形距离 > 半径 ⇒ 不相交
    const rect = geometryOf('square', 100, 100, 100);
    const circle = geometryOf('circle', 165, 165, 40);
    expect(penetrationBetween(rect, circle)).toBe(0);

    // 两个圆分离
    expect(
      penetrationBetween(geometryOf('circle', 0, 0, 50), geometryOf('circle', 200, 0, 50)),
    ).toBe(0);
  });
});

describe('composeComposition：按数量分档的比例构图', () => {
  it.each([2, 3, 4, 5])('%i 色：辅色形状数量 = 色块数 - 1，份额与分档表一致', (n) => {
    const shapes = composeComposition(n, FULLSCREEN.w, FULLSCREEN.h);
    const shares = getProportions(n);
    expect(shapes).toHaveLength(n - 1);
    shapes.forEach((s, i) => {
      expect(s.colorIndex).toBe(i + 1);
      expect(s.share).toBeCloseTo(shares[i + 1], 10);
    });
  });

  it.each([2, 3, 4, 5])('%i 色：每个形状面积 = 份额 × 预览区面积', (n) => {
    const shapes = composeComposition(n, FULLSCREEN.w, FULLSCREEN.h);
    const total = FULLSCREEN.w * FULLSCREEN.h;
    for (const s of shapes) {
      expect(s.scale).toBe(1);
      expect(s.actualArea).toBeCloseTo(s.share * total, 3);
    }
  });

  it.each([2, 3, 4, 5])('%i 色：主色露出的可见面积 = 主色份额', (n) => {
    const shapes = composeComposition(n, FULLSCREEN.w, FULLSCREEN.h);
    const total = FULLSCREEN.w * FULLSCREEN.h;
    const covered = shapes.reduce((acc, s) => acc + s.actualArea, 0);
    expect(1 - covered / total).toBeCloseTo(getProportions(n)[0], 6);
  });

  it.each([2, 3, 4, 5])('%i 色：形状全部落在预览区内（不溢出）', (n) => {
    for (const c of [FULLSCREEN, EDITOR]) {
      const shapes = composeComposition(n, c.w, c.h);
      for (const s of shapes) {
        expect(s.box.x).toBeGreaterThanOrEqual(-0.5);
        expect(s.box.y).toBeGreaterThanOrEqual(-0.5);
        expect(s.box.x + s.box.w).toBeLessThanOrEqual(c.w + 0.5);
        expect(s.box.y + s.box.h).toBeLessThanOrEqual(c.h + 0.5);
      }
    }
  });

  it.each([2, 3, 4, 5])('%i 色：形状之间互不遮挡（真实轮廓零穿透）', (n) => {
    for (const c of [FULLSCREEN, EDITOR]) {
      const shapes = composeComposition(n, c.w, c.h);
      for (let i = 0; i < shapes.length; i++) {
        for (let j = i + 1; j < shapes.length; j++) {
          const pen = penetrationBetween(
            geometryOf(shapes[i].kind, shapes[i].cx, shapes[i].cy, shapes[i].size),
            geometryOf(shapes[j].kind, shapes[j].cx, shapes[j].cy, shapes[j].size),
          );
          expect(pen).toBeLessThanOrEqual(0.5);
        }
      }
    }
  });

  it('小份额色（5%）在 390px 屏宽下仍是可辨认的大尺寸', () => {
    const shapes = composeComposition(5, FULLSCREEN.w, FULLSCREEN.h);
    const tiny = shapes.find((s) => s.share === 0.05);
    expect(tiny).toBeDefined();
    // 5% 份额 → 边长/直径 ≈ 128px ≈ 屏宽的 1/3，远高于「看得清」的下限
    expect(tiny!.size).toBeGreaterThan(100);
    expect(tiny!.size).toBeLessThan(FULLSCREEN.w);
  });

  it('容器尺寸为 0 时不产生形状', () => {
    expect(composeComposition(3, 0, 0)).toEqual([]);
  });
});

describe('标注落位', () => {
  it('主色标注落在预览区内且不压在任何形状上', () => {
    for (const c of [FULLSCREEN, EDITOR]) {
      for (let n = 2; n <= 5; n++) {
        const shapes = composeComposition(n, c.w, c.h);
        const { w, h } = estimateLabelSize(c.w, c.h);
        const zone = pickPrimaryLabelZone(shapes, c.w, c.h, w, h);
        expect(zone.x).toBeGreaterThanOrEqual(0);
        expect(zone.y).toBeGreaterThanOrEqual(0);
        expect(zone.x + zone.w).toBeLessThanOrEqual(c.w);
        expect(zone.y + zone.h).toBeLessThanOrEqual(c.h);
        for (const s of shapes) {
          expect(
            pointInShape(s.kind, s.cx, s.cy, s.size, zone.sampleX, zone.sampleY),
          ).toBe(false);
        }
      }
    }
  });

  it('每个辅色都有独立标注，且都落在预览区内', () => {
    for (const c of [FULLSCREEN, EDITOR]) {
      for (let n = 2; n <= 5; n++) {
        const shapes = composeComposition(n, c.w, c.h);
        const { w, h } = estimateLabelSize(c.w, c.h);
        const zone = pickPrimaryLabelZone(shapes, c.w, c.h, w, h);
        const labels = resolveShapeLabels(shapes, c.w, c.h, w, h, zone);
        expect(labels).toHaveLength(shapes.length);
        for (const l of labels) {
          expect(l.x).toBeGreaterThanOrEqual(0);
          expect(l.y).toBeGreaterThanOrEqual(0);
          expect(l.x + l.w).toBeLessThanOrEqual(c.w);
          expect(l.y + l.h).toBeLessThanOrEqual(c.h);
        }
        // 标注之间不重叠
        for (let i = 0; i < labels.length; i++) {
          for (let j = i + 1; j < labels.length; j++) {
            const a = labels[i];
            const b = labels[j];
            const overlap =
              a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
            expect(overlap).toBe(false);
          }
        }
      }
    }
  });

  it('小份额色的标注不会压在别的形状上（保证可读）', () => {
    const c = FULLSCREEN;
    for (let n = 2; n <= 5; n++) {
      const shapes = composeComposition(n, c.w, c.h);
      const { w, h } = estimateLabelSize(c.w, c.h);
      const zone = pickPrimaryLabelZone(shapes, c.w, c.h, w, h);
      const labels = resolveShapeLabels(shapes, c.w, c.h, w, h, zone);
      labels.forEach((l, i) => {
        const own = shapes[i];
        for (const other of shapes) {
          if (other === own) continue;
          expect(
            pointInShape(
              other.kind,
              other.cx,
              other.cy,
              other.size,
              l.sampleX,
              l.sampleY,
            ),
          ).toBe(false);
        }
      });
    }
  });
});

describe('colorUnderPoint', () => {
  it('落在形状上取该色，落在空白处取主色', () => {
    const shapes = composeComposition(3, FULLSCREEN.w, FULLSCREEN.h);
    const hexes = ['111111', '222222', '333333'];
    const s = shapes[0];
    expect(colorUnderPoint(shapes, hexes, s.cx, s.cy)).toBe(hexes[s.colorIndex]);
    expect(colorUnderPoint(shapes, hexes, 2, FULLSCREEN.h - 2)).toBe(hexes[0]);
  });
});
