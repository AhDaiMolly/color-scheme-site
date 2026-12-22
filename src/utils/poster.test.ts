/**
 * v18 · 「色卡海报」构图单元测试（全色档覆盖）
 *
 * v18 把 v16.1 三色档确立的构图语法类推到 2/4/5 色档：
 *  - 英文组（CHROMA + A STUDY IN COLOR）**全色档统一**上下居中 + 靠左
 *    （消灭 v16「2 色居中、3~5 色沉左下」两套规则并存的问题）；
 *  - 每个剩余比例色拆成**描边圆环 87% + 实心圆 13%** 两件，
 *    两件面积之和严格等于该色份额（大份额给圆环，实心圆压小份额）；
 *  - 圆环归「右上」族（沿主词向左一字排开），实心圆归「左下」族（沿主词向右排开），
 *    装饰多于 2 件时沿「左下 → 右上」对角线展开；
 *  - 装饰全部画在英文**下层**（绘制顺序，见 SchemePreview），被字形边缘轻微遮挡；
 *  - 离画布边缘 ≥12px，装饰两两不重叠。
 */
import { describe, it, expect } from 'vitest';
import {
  ACCENT_DISC_SHARE_RATIO,
  ACCENT_RING_SHARE_RATIO,
  composePoster,
  decorDiameter,
  decorPlans,
  legendRowWidth,
  MIN_DECOR_OVERLAP,
  MIN_EDGE_CLEARANCE,
  POSTER_SUBTITLE,
  POSTER_WORD,
  posterMargin,
  SUBTITLE_LETTER_SPACING,
  TEXT_OVERLAP_DEPTH,
  textWidthEm,
  textWidthPx,
  WORD_LETTER_SPACING,
} from './poster';
import { getProportions } from './proportion';

const W = 390;
const H = 844;
const TIERS = [2, 3, 4, 5];

/** 圆环的外沿半径（含描边一半） */
function outerRadius(d: { diameter: number; kind: string; strokeWidth: number }): number {
  return d.diameter / 2 + (d.kind === 'ring' ? d.strokeWidth / 2 : 0);
}

/** 装饰件面积（圆环按外接圆算，几何面积口径） */
function area(d: { diameter: number }): number {
  return Math.PI * (d.diameter / 2) ** 2;
}

describe('v18 构图 · 分档比例表（沿用 v15）', () => {
  it('2/3/4/5 色的份额表与 v15 一致', () => {
    expect(getProportions(2)).toEqual([0.7, 0.3]);
    expect(getProportions(3)).toEqual([0.6, 0.3, 0.1]);
    expect(getProportions(4)).toEqual([0.55, 0.25, 0.15, 0.05]);
    expect(getProportions(5)).toEqual([0.45, 0.25, 0.15, 0.1, 0.05]);
  });

  it('1 个颜色 = 主色 100%，0 个颜色 = 空', () => {
    expect(getProportions(1)).toEqual([1]);
    expect(getProportions(0)).toEqual([]);
  });
});

describe('v18 构图 · 英文主视觉（全色档统一口径）', () => {
  it('第二比例色承载英文：主词 + 说明行，位置贴左留白', () => {
    for (const count of TIERS) {
      const L = composePoster(count, W, H);
      expect(L.text).not.toBeNull();
      expect(L.text!.word).toBe(POSTER_WORD);
      expect(L.text!.subtitle).toBe(POSTER_SUBTITLE);
      expect(L.text!.wordX).toBe(L.content.x);
      expect(L.text!.subtitleX).toBe(L.content.x);
      expect(L.text!.wordFontSize).toBeGreaterThan(10);
      expect(L.text!.subtitleFontSize).toBeGreaterThan(6);
    }
  });

  it('主词字距收紧、说明行字距放宽（排版层次）', () => {
    expect(WORD_LETTER_SPACING).toBeLessThan(0);
    expect(SUBTITLE_LETTER_SPACING).toBeGreaterThan(0);
  });

  it('第二色份额越大 → 英文字号越大（视觉分量随份额走）', () => {
    const three = composePoster(3, W, H).text!.wordFontSize;
    const four = composePoster(4, W, H).text!.wordFontSize;
    expect(three).toBeGreaterThan(four);
    expect(three / four).toBeCloseTo(0.3 / 0.25, 1);
  });

  it('排版宽度随字号线性放大（可算可测）', () => {
    const em = textWidthEm(POSTER_WORD, WORD_LETTER_SPACING);
    expect(em).toBeGreaterThan(3);
    expect(textWidthPx(POSTER_WORD, 100, WORD_LETTER_SPACING)).toBeCloseTo(em * 100, 5);
  });

  it('2/3/4/5 色档：英文组一律上下居中 + 靠左（v18 统一口径）', () => {
    for (const count of TIERS) {
      const L = composePoster(count, W, H);
      const typeBox = L.text!.box;
      // 上下居中：英文组（主词字顶 → 说明行基线）在内容区里上下留白相等
      const topGap = typeBox.y - L.content.y;
      const bottomGap = L.content.y + L.content.h - L.text!.subtitleBaseline;
      expect(Math.abs(topGap - bottomGap)).toBeLessThanOrEqual(0.01);
      // 靠左：主词与说明行都贴内容区左边
      expect(L.text!.wordX).toBe(L.content.x);
      expect(L.text!.subtitleX).toBe(L.content.x);
      // 标注（规格表）贴内容区底边 —— 规则不变
      expect(L.legend.y + L.legend.height).toBeCloseTo(L.content.y + L.content.h, 6);
    }
  });

  it('v16 的「2 色居中、3~5 色沉左下」两套规则已消灭：各档英文组中线重合', () => {
    for (const count of TIERS) {
      const L = composePoster(count, W, H);
      const typeMid = L.text!.box.y + L.text!.box.h / 2;
      const contentMid = L.content.y + L.content.h / 2;
      expect(typeMid).toBeCloseTo(contentMid, 1);
      // v16 的 4/5 色档是「沉左下」：英文组底部贴近标注块。v18 之后不再下沉。
      expect(L.text!.box.y + L.text!.box.h).toBeLessThan(L.legend.y - 40);
    }
  });
});

describe('v18 构图 · 装饰生成计划（环 87% + 点 13%）', () => {
  it('每个剩余色拆两件：描边圆环 + 实心圆，份额之和 = 该色总份额', () => {
    for (const count of TIERS) {
      const shares = getProportions(count);
      const plans = decorPlans(count, shares);
      expect(plans).toHaveLength(Math.max(0, (count - 2) * 2));
      for (let i = 2; i < count; i++) {
        const own = plans.filter((p) => p.colorIndex === i);
        expect(own).toHaveLength(2);
        expect(own.map((p) => p.kind)).toEqual(['ring', 'disc']);
        const sum = own.reduce((s, p) => s + p.share, 0);
        expect(sum).toBeCloseTo(shares[i], 10);
      }
    }
  });

  it('分配比例固定 87% / 13%（大份额给圆环、实心圆压小份额）', () => {
    expect(ACCENT_RING_SHARE_RATIO).toBe(0.87);
    expect(ACCENT_DISC_SHARE_RATIO).toBeCloseTo(0.13, 10);
    const plans = decorPlans(5, getProportions(5));
    for (const p of plans) {
      const total = getProportions(5)[p.colorIndex];
      expect(p.share).toBeCloseTo(total * (p.kind === 'ring' ? 0.87 : 0.13), 10);
    }
  });

  it('环归「右上」族、点归「左下」族', () => {
    const plans = decorPlans(5, getProportions(5));
    expect(plans.map((p) => p.family)).toEqual([
      'upper-right',
      'lower-left',
      'upper-right',
      'lower-left',
      'upper-right',
      'lower-left',
    ]);
  });
});

describe('v18 构图 · 圆圈 / 圆环装饰（全色档）', () => {
  it('2 色方案没有装饰圆（只有主色 + 英文）', () => {
    const L = composePoster(2, W, H);
    expect(L.decorations).toHaveLength(0);
    expect(L.text).not.toBeNull();
  });

  it('3/4/5 色：每个剩余色各两件装饰（环 + 点）', () => {
    expect(composePoster(3, W, H).decorations).toHaveLength(2);
    expect(composePoster(4, W, H).decorations).toHaveLength(4);
    expect(composePoster(5, W, H).decorations).toHaveLength(6);
  });

  it('每档：同色两件的面积之和 = 该色单件装饰的面积（配色比例不变）', () => {
    for (const count of [3, 4, 5]) {
      const L = composePoster(count, W, H);
      const shares = getProportions(count);
      for (let i = 2; i < count; i++) {
        const own = L.decorations.filter((d) => d.colorIndex === i);
        expect(own).toHaveLength(2);
        expect(own[0].share + own[1].share).toBeCloseTo(shares[i], 10);
        // 面积 ∝ 份额 ⇒ 两件面积和 = 单件「该色总份额」圆环的面积
        expect(area(own[0]) + area(own[1])).toBeCloseTo(
          area({ diameter: decorDiameter(shares[i], W, H) }),
          4,
        );
      }
    }
  });

  it('同档内：环比点大（环 87% > 点 13%）', () => {
    for (const count of [3, 4, 5]) {
      const ds = composePoster(count, W, H).decorations;
      for (let i = 0; i < ds.length; i += 2) {
        expect(ds[i].kind).toBe('ring');
        expect(ds[i].diameter).toBeGreaterThan(ds[i + 1].diameter);
      }
    }
  });

  it('直径随份额递减（份额大的装饰件大）', () => {
    const d = composePoster(5, W, H).decorations;
    expect(d[0].diameter).toBeGreaterThan(d[2].diameter);
    expect(d[2].diameter).toBeGreaterThan(d[4].diameter);
    expect(d[1].diameter).toBeGreaterThan(d[3].diameter);
    expect(d[3].diameter).toBeGreaterThan(d[5].diameter);
  });

  it('直径 ∝ √份额 ⇒ 圆面积 ∝ 份额', () => {
    const big = decorDiameter(0.15, W, H);
    const small = decorDiameter(0.05, W, H);
    expect((small * small) / (big * big)).toBeCloseTo(0.05 / 0.15, 4);
  });

  it('圆环有描边宽度、实心圆没有', () => {
    const d = composePoster(5, W, H).decorations;
    expect(d[0].strokeWidth).toBeGreaterThan(0);
    expect(d[1].strokeWidth).toBe(0);
  });

  it('装饰之间互不重叠（含圆环外沿）', () => {
    for (const count of [3, 4, 5]) {
      const ds = composePoster(count, W, H).decorations;
      for (let i = 0; i < ds.length; i++) {
        for (let j = i + 1; j < ds.length; j++) {
          const a = ds[i];
          const b = ds[j];
          const dist = Math.hypot(a.cx - b.cx, a.cy - b.cy);
          expect(dist).toBeGreaterThanOrEqual(outerRadius(a) + outerRadius(b) - 0.5);
        }
      }
    }
  });

  it('装饰不压标注块（规格表区域保持干净）', () => {
    for (const count of [3, 4, 5]) {
      const L = composePoster(count, W, H);
      const legendBox = {
        x: L.legend.x,
        y: L.legend.y,
        w: L.legend.width,
        h: L.legend.height,
      };
      for (const d of L.decorations) {
        const r = outerRadius(d);
        const nx = Math.max(legendBox.x, Math.min(d.cx, legendBox.x + legendBox.w));
        const ny = Math.max(legendBox.y, Math.min(d.cy, legendBox.y + legendBox.h));
        expect(Math.hypot(d.cx - nx, d.cy - ny)).toBeGreaterThanOrEqual(r - 0.5);
      }
    }
  });

  it('圆环沿主词向左一字排开、实心圆沿主词向右排开（对角线展开）', () => {
    for (const count of [3, 4, 5]) {
      const ds = composePoster(count, W, H).decorations;
      const rings = ds.filter((d) => d.family === 'upper-right');
      const discs = ds.filter((d) => d.family === 'lower-left');
      // 圆环：cx 严格递减（从右上往左展开）
      for (let i = 1; i < rings.length; i++) {
        expect(rings[i].cx).toBeLessThan(rings[i - 1].cx);
      }
      // 实心圆：cx 严格递增（从左下往右展开）
      for (let i = 1; i < discs.length; i++) {
        expect(discs[i].cx).toBeGreaterThan(discs[i - 1].cx);
      }
      // 首件圆环挂在主词右上（末字母处），首件实心圆挂在主词左下（首字母处）
      expect(rings[0].cx).toBeGreaterThan(L0(count).text!.wordX + L0(count).text!.wordWidth * 0.6);
      expect(discs[0].cx).toBeLessThan(L0(count).text!.wordX + L0(count).text!.wordFontSize);
    }
  });

  it('全色档：实心圆埋在基线之下（被字形边缘轻微遮挡），且不撞说明行', () => {
    for (const count of [3, 4, 5]) {
      const L = composePoster(count, W, H);
      const capHeight = L.text!.wordFontSize * 0.72;
      const capBottom = L.text!.box.y + capHeight;
      const subtitleCapTop = L.text!.subtitleBaseline - L.text!.subtitleFontSize * 0.72;
      for (const d of L.decorations.filter((x) => x.kind === 'disc')) {
        const top = d.cy - d.diameter / 2;
        const bottom = d.cy + d.diameter / 2;
        // 圆顶埋在基线之上（= 被字形压住一点），且至少压住 MIN_DECOR_OVERLAP 这么深
        expect(top).toBeLessThan(capBottom);
        expect(capBottom - top).toBeGreaterThanOrEqual(MIN_DECOR_OVERLAP - 0.01);
        // 遮挡深度有限：不是大面积盖住字
        expect(capBottom - top).toBeLessThanOrEqual(TEXT_OVERLAP_DEPTH * 3);
        // 圆底不越过说明行字顶（不然「字撞圆」）
        expect(bottom).toBeLessThanOrEqual(subtitleCapTop + 0.01);
      }
    }
  });

  it('全色档：圆环的描边带穿过主词字带（被字形边缘轻微遮挡）', () => {
    for (const count of [3, 4, 5]) {
      const L = composePoster(count, W, H);
      const capHeight = L.text!.wordFontSize * 0.72;
      const capTop = L.text!.box.y;
      const capBottom = capTop + capHeight;
      for (const d of L.decorations.filter((x) => x.kind === 'ring')) {
        const outer = outerRadius(d);
        // 圆环上下都要跨过字带 ⇒ 描边带与字形有交叠
        expect(d.cy - outer).toBeLessThan(capBottom);
        expect(d.cy + outer).toBeGreaterThan(capTop);
      }
    }
  });

  it('3 色档与 v16.1 已发布版本逐值一致（本次不动三色档）', () => {
    const L = composePoster(3, W, H);
    const [ring, disc] = L.decorations;
    // 圆环：末字母右上
    expect(ring.kind).toBe('ring');
    expect(ring.share).toBeCloseTo(0.087, 10);
    expect(ring.diameter).toBeCloseTo(74.2537877821731, 6);
    expect(ring.cx).toBeCloseTo(329.2073388018582, 6);
    expect(ring.cy).toBeCloseTo(380.2129398005624, 6);
    // 实心圆：首字母左下
    expect(disc.kind).toBe('disc');
    expect(disc.share).toBeCloseTo(0.013, 10);
    expect(disc.diameter).toBeCloseTo(28.703222815565503, 6);
    expect(disc.cx).toBeCloseTo(37.700996574560406, 6);
    expect(disc.cy).toBeCloseTo(434.844253563526, 6);
  });
});

/** 取某档布局（避免在断言里重复构造） */
function L0(count: number) {
  return composePoster(count, W, H);
}

describe('v18 构图 · 留白与边界', () => {
  it('四周留白 ≥ 12px（修掉 v15 的「元素贴边」）', () => {
    const margin = posterMargin(W, H);
    expect(margin).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE);
    for (const count of TIERS) {
      const L = composePoster(count, W, H);
      expect(L.margin).toBe(margin);
      for (const d of L.decorations) {
        const r = outerRadius(d);
        expect(d.cx - r).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE - 0.5);
        expect(W - (d.cx + r)).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE - 0.5);
        expect(d.cy - r).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE - 0.5);
        expect(H - (d.cy + r)).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE - 0.5);
      }
    }
  });

  it('英文块与标注块都落在留白内', () => {
    for (const count of TIERS) {
      const L = composePoster(count, W, H);
      expect(L.text!.box.x).toBeGreaterThanOrEqual(L.margin - 0.5);
      expect(L.text!.box.y).toBeGreaterThanOrEqual(L.margin - 0.5);
      expect(L.legend.x).toBeGreaterThanOrEqual(L.margin - 0.5);
      expect(L.legend.y + L.legend.height).toBeLessThanOrEqual(H - L.margin + 0.5);
    }
  });

  it('极小画布不崩、且仍留出最小净空', () => {
    const L = composePoster(4, 120, 90);
    expect(L.margin).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE);
    expect(L.text).not.toBeNull();
  });
});

describe('v18 构图 · 标注（HEX + 名称）', () => {
  it('每个色块一行，行序 = 色块顺序', () => {
    const L = composePoster(4, W, H);
    expect(L.legend.rows).toHaveLength(4);
    expect(L.legend.rows.map((r) => r.colorIndex)).toEqual([0, 1, 2, 3]);
    expect(L.legend.rowHeight).toBeGreaterThan(0);
    expect(L.legend.height).toBe(L.legend.rowHeight * 4);
  });

  it('标注行宽度按 HEX + 名称估算（够放下内容）', () => {
    const w = legendRowWidth('FFFFFF', '雾霾蓝', 11);
    expect(w).toBeGreaterThan(60);
  });
});
