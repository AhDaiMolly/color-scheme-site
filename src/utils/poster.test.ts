/**
 * v16 · 「色卡海报」构图单元测试
 *
 * 覆盖用户 2026-12-21 的三元素结构要求：
 *  - 主色铺底（预览层负责，这里校验布局里的画布=整块画布）
 *  - 第二比例色承载英文（字号随第二色份额变化）
 *  - 其余比例色 = 圆圈 / 圆环装饰（直径随份额递减、互不重叠、不压文字）
 * 以及 v15 遗留的「元素贴边 → 观感粗糙」问题（离边 ≥12px）。
 */
import { describe, it, expect } from 'vitest';
import {
  composePoster,
  decorDiameter,
  decorKindFor,
  legendRowWidth,
  MIN_EDGE_CLEARANCE,
  POSTER_SUBTITLE,
  POSTER_WORD,
  posterMargin,
  SUBTITLE_LETTER_SPACING,
  textWidthEm,
  textWidthPx,
  WORD_LETTER_SPACING,
} from './poster';
import { getProportions } from './proportion';

const W = 390;
const H = 844;

describe('v16 构图 · 分档比例表（沿用 v15）', () => {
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

describe('v16 构图 · 英文主视觉', () => {
  it('第二比例色承载英文：主词 + 说明行，位置贴左留白', () => {
    const L = composePoster(3, W, H);
    expect(L.text).not.toBeNull();
    expect(L.text!.word).toBe(POSTER_WORD);
    expect(L.text!.subtitle).toBe(POSTER_SUBTITLE);
    expect(L.text!.wordX).toBe(L.content.x);
    expect(L.text!.subtitleX).toBe(L.content.x);
    expect(L.text!.wordFontSize).toBeGreaterThan(10);
    expect(L.text!.subtitleFontSize).toBeGreaterThan(6);
  });

  it('主词字距收紧、说明行字距放宽（排版层次）', () => {
    expect(WORD_LETTER_SPACING).toBeLessThan(0);
    expect(SUBTITLE_LETTER_SPACING).toBeGreaterThan(0);
  });

  it('第二色份额越大 → 英文字号越大（视觉分量随份额走）', () => {
    // 3 色档第二色 30%（scale=1） vs 4 色档第二色 25%（scale=0.833）
    const three = composePoster(3, W, H).text!.wordFontSize;
    const four = composePoster(4, W, H).text!.wordFontSize;
    expect(three).toBeGreaterThan(four);
    // 份额比例 ≈ 字号比例
    expect(three / four).toBeCloseTo(0.3 / 0.25, 1);
  });

  it('排版宽度随字号线性放大（可算可测）', () => {
    const em = textWidthEm(POSTER_WORD, WORD_LETTER_SPACING);
    expect(em).toBeGreaterThan(3);
    expect(textWidthPx(POSTER_WORD, 100, WORD_LETTER_SPACING)).toBeCloseTo(em * 100, 5);
  });
});

describe('v16 构图 · 圆圈 / 圆环装饰', () => {
  it('2 色方案没有装饰圆（只有主色 + 英文）', () => {
    const L = composePoster(2, W, H);
    expect(L.decorations).toHaveLength(0);
    expect(L.text).not.toBeNull();
  });

  it('3/4/5 色：装饰数 = 色块数 - 2，颜色索引从第 3 个色起', () => {
    expect(composePoster(3, W, H).decorations).toHaveLength(1);
    expect(composePoster(4, W, H).decorations).toHaveLength(2);
    expect(composePoster(5, W, H).decorations).toHaveLength(3);
    expect(composePoster(5, W, H).decorations.map((d) => d.colorIndex)).toEqual([2, 3, 4]);
  });

  it('实心圆与描边圆环混用（第 3/5 个色=圆环，第 4 个色=实心圆）', () => {
    expect(decorKindFor(2)).toBe('ring');
    expect(decorKindFor(3)).toBe('disc');
    expect(decorKindFor(4)).toBe('ring');
    const kinds = composePoster(5, W, H).decorations.map((d) => d.kind);
    expect(kinds).toEqual(['ring', 'disc', 'ring']);
  });

  it('直径随份额递减（份额大的圆大）', () => {
    const d = composePoster(5, W, H).decorations;
    expect(d[0].diameter).toBeGreaterThan(d[1].diameter);
    expect(d[1].diameter).toBeGreaterThan(d[2].diameter);
  });

  it('直径 ∝ √份额 ⇒ 圆面积 ∝ 份额', () => {
    const big = decorDiameter(0.15, W, H);
    const small = decorDiameter(0.05, W, H);
    const areaRatio = (small * small) / (big * big);
    expect(areaRatio).toBeCloseTo(0.05 / 0.15, 4);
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
          const ra = a.diameter / 2 + (a.kind === 'ring' ? a.strokeWidth / 2 : 0);
          const rb = b.diameter / 2 + (b.kind === 'ring' ? b.strokeWidth / 2 : 0);
          const dist = Math.hypot(a.cx - b.cx, a.cy - b.cy);
          expect(dist).toBeGreaterThanOrEqual(ra + rb - 0.5);
        }
      }
    }
  });

  it('装饰不压英文块、不压标注块', () => {
    for (const count of [3, 4, 5]) {
      const L = composePoster(count, W, H);
      const typeBox = L.text!.box;
      const legendBox = {
        x: L.legend.x,
        y: L.legend.y,
        w: L.legend.width,
        h: L.legend.height,
      };
      for (const d of L.decorations) {
        const r = d.diameter / 2 + (d.kind === 'ring' ? d.strokeWidth / 2 : 0);
        for (const box of [typeBox, legendBox]) {
          const nx = Math.max(box.x, Math.min(d.cx, box.x + box.w));
          const ny = Math.max(box.y, Math.min(d.cy, box.y + box.h));
          expect(Math.hypot(d.cx - nx, d.cy - ny)).toBeGreaterThanOrEqual(r - 0.5);
        }
      }
    }
  });
});

describe('v16 构图 · 留白与边界', () => {
  it('四周留白 ≥ 12px（修掉 v15 的「元素贴边」）', () => {
    const margin = posterMargin(W, H);
    expect(margin).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE);
    const L = composePoster(5, W, H);
    expect(L.margin).toBe(margin);
    for (const d of L.decorations) {
      const r = d.diameter / 2 + (d.kind === 'ring' ? d.strokeWidth / 2 : 0);
      expect(d.cx - r).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE - 0.5);
      expect(W - (d.cx + r)).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE - 0.5);
      expect(d.cy - r).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE - 0.5);
      expect(H - (d.cy + r)).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE - 0.5);
    }
  });

  it('英文块与标注块都落在留白内', () => {
    const L = composePoster(5, W, H);
    expect(L.text!.box.x).toBeGreaterThanOrEqual(L.margin - 0.5);
    expect(L.text!.box.y).toBeGreaterThanOrEqual(L.margin - 0.5);
    expect(L.legend.x).toBeGreaterThanOrEqual(L.margin - 0.5);
    expect(L.legend.y + L.legend.height).toBeLessThanOrEqual(H - L.margin + 0.5);
  });

  it('极小画布不崩、且仍留出最小净空', () => {
    const L = composePoster(4, 120, 90);
    expect(L.margin).toBeGreaterThanOrEqual(MIN_EDGE_CLEARANCE);
    expect(L.text).not.toBeNull();
  });
});

describe('v16 构图 · 标注（HEX + 名称）', () => {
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
