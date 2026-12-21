/**
 * v16 · 分档比例表测试
 *
 * v15 的几何形状构图（方块 / 圆 / 三角）已按用户 2026-12-21 的要求整体推翻，
 * 本文件只保留「分档比例表」这一唯一口径的测试；
 * 份额如何映射到元素大小，见 utils/poster.test.ts。
 */
import { describe, it, expect } from 'vitest';
import { getProportions, PROPORTION_TABLE } from './proportion';

describe('分档比例表', () => {
  it('2/3/4/5 色的份额与 v15 保持一致', () => {
    expect(getProportions(2)).toEqual([0.7, 0.3]);
    expect(getProportions(3)).toEqual([0.6, 0.3, 0.1]);
    expect(getProportions(4)).toEqual([0.55, 0.25, 0.15, 0.05]);
    expect(getProportions(5)).toEqual([0.45, 0.25, 0.15, 0.1, 0.05]);
  });

  it('1 个颜色 = 主色 100%；0 个颜色 = 空数组', () => {
    expect(getProportions(1)).toEqual([1]);
    expect(getProportions(0)).toEqual([]);
  });

  it('超过 5 个颜色按 5 档处理', () => {
    expect(getProportions(6)).toEqual(getProportions(5));
    expect(getProportions(9)).toEqual(getProportions(5));
  });

  it('每一档的份额之和为 1，且第一个是主色（最大份额）', () => {
    for (const count of [2, 3, 4, 5]) {
      const shares = getProportions(count);
      const sum = shares.reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 6);
      expect(shares[0]).toBe(Math.max(...shares));
    }
  });

  it('PROPORTION_TABLE 与 getProportions 同源', () => {
    for (const count of [2, 3, 4, 5]) {
      expect(getProportions(count)).toEqual([...PROPORTION_TABLE[count]]);
    }
  });
});
