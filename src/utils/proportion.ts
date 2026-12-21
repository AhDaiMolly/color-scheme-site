/**
 * 分档比例表（v16）
 *
 * 各档位的色彩比例：第 1 个 = 主色（铺底，最大份额），顺序即色块顺序。
 * 这张表是「份额 → 元素大小」的唯一口径来源：
 *  - 第二色份额 → 英文主视觉的字号（见 utils/poster.ts）；
 *  - 其余色份额 → 装饰圆 / 圆环的直径（见 utils/poster.ts）。
 *
 * v15 的几何形状构图（方块 / 圆 / 三角）已按用户 2026-12-21 的要求整体推翻，
 * 相关机器（shapeSizeFor / geometryOf / composeComposition …）随之删除。
 */

/** 各档位的色彩比例（第 1 个 = 主色 = 最大份额，顺序即色块顺序） */
export const PROPORTION_TABLE: Readonly<Record<number, readonly number[]>> = {
  2: [0.7, 0.3],
  3: [0.6, 0.3, 0.1],
  4: [0.55, 0.25, 0.15, 0.05],
  5: [0.45, 0.25, 0.15, 0.1, 0.05],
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
