import { useMemo } from 'react';
import type { Assignments, StyleDefinition } from '../../types';
import { resolveBlockColorId } from '../../utils/color';
import regionsData from '../../data/poloRegions.json';
import styles from './PoloSweaterSVG.module.css';

/**
 * polo 领卫衣样式：纯白底版 + 裁片接缝线（干净纸样风）。
 *
 * 渲染模型
 * --------
 * 每个物理区域（领子 / 门襟 / 衣身 / 左袖 / 右袖 / 左袖口 / 右袖口 / 下摆）
 * 是一条 SVG 路径，直接用 fill 上色：
 *   - 底版：纯白 #FFFFFF（未选色 / 未指派也是白）
 *   - 选了色：该裁片换成所选颜色，其余裁片保持纯白
 *   - 裁片之间的分界：用一条浅灰细线（#CCCCCC，1.4px，非缩放描边）勾出来
 *
 * 不再用照片贴图 + background-blend-mode: multiply，也不再依赖 clip-path，
 * 因此不再需要 -webkit- 前缀兜底，iOS Safari 兼容性更好。
 *
 * 逻辑色块（blockId）到物理区域（region.id）的映射见 poloRegions.json：
 *   collar → collar + placket
 *   body   → body
 *   sleeve → sleeve_left + sleeve_right
 *   cuff_rib → cuff_left + cuff_right
 *   hem_rib → hem
 * blockId 一个都没改，所以已保存的配色方案数据完全不受影响。
 */

interface RegionEntry {
  id: string;
  blockId: string;
  svgPathId: string;
  bbox: { x: number; y: number; w: number; h: number };
  /** 画布坐标系下的区域轮廓（绝对坐标），已用 Douglas–Peucker 化简 */
  contour: string;
}

interface PoloRegionManifest {
  canvas: { w: number; h: number };
  regions: RegionEntry[];
  print: { file: string; bbox: { x: number; y: number; w: number; h: number } };
  source: string;
  render: { mode: string; baseFill: string; seamStroke: string; note: string };
}

const manifest = regionsData as unknown as PoloRegionManifest;
const CANVAS_W = manifest.canvas.w;
const CANVAS_H = manifest.canvas.h;

/** 底版颜色：纯白 */
export const BASE_FILL = '#FFFFFF';
/** 裁片接缝线颜色：浅灰细线（不要黑色粗线，也不要卡通描边） */
export const SEAM_STROKE = '#CCCCCC';
/** 接缝线宽（px）。配合 vector-effect="non-scaling-stroke"，缩略图与详情页粗细一致 */
export const SEAM_WIDTH = 1.4;

/** 各区域的叠放顺序（视觉 z-order）：袖子 → 衣身 → 下摆 → 袖口 → 领子 → 门襟 */
const REGION_PAINT_ORDER: string[] = [
  'sleeve_left',
  'sleeve_right',
  'body',
  'hem',
  'cuff_left',
  'cuff_right',
  'placket',
  'collar',
];

/**
 * 兼容旧代码里按 svgPathId 查找路径的用法。
 * 这里返回「svgPathId → 区域轮廓路径」。
 */
export const SVG_PATH_MAP: Record<string, string> = Object.fromEntries(
  manifest.regions.map((r) => [r.svgPathId, r.contour]),
);

export const SVG_PAINT_ORDER: string[] = REGION_PAINT_ORDER.map(
  (id) => manifest.regions.find((r) => r.id === id)?.svgPathId ?? id,
);

/** 各色块「必选」提示徽标位置（画布绝对坐标） */
const REQUIRED_BADGE_POS: Record<string, { x: number; y: number }> = {
  collar: { x: 565, y: 200 },
  body: { x: 700, y: 620 },
  sleeve: { x: 180, y: 330 },
  hem_rib: { x: 470, y: 900 },
  cuff_rib: { x: 360, y: 590 },
};

export interface PoloSweaterSVGProps {
  style: StyleDefinition;
  assignments: Assignments;
  colorMap: Map<string, string>;
  selectedBlockId?: string | null;
  onBlockClick?: (blockId: string) => void;
  interactive?: boolean;
  showBadges?: boolean;
  className?: string;
}

export function PoloSweaterSVG({
  style,
  assignments,
  colorMap,
  selectedBlockId = null,
  onBlockClick,
  interactive = false,
  showBadges = true,
  className,
}: PoloSweaterSVGProps) {
  /** 逻辑 blockId → 已解析的颜色（hex 或 null=必选未填） */
  const resolved = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const block of style.blocks) {
      const colorId = resolveBlockColorId(block, assignments);
      map.set(block.blockId, colorId ? colorMap.get(colorId) ?? null : null);
    }
    return map;
  }, [style.blocks, assignments, colorMap]);

  /** 逻辑 blockId → 是否必填 */
  const requiredBlocks = useMemo(() => {
    const set = new Set<string>();
    for (const b of style.blocks) if (b.required) set.add(b.blockId);
    return set;
  }, [style.blocks]);

  /** 按 z-order 排好的区域列表 */
  const orderedRegions = useMemo(() => {
    const byId = new Map(manifest.regions.map((r) => [r.id, r]));
    const ordered: RegionEntry[] = [];
    for (const id of REGION_PAINT_ORDER) {
      const r = byId.get(id);
      if (r) ordered.push(r);
    }
    // 兜底：清单里新增但顺序表未覆盖的区域
    for (const r of manifest.regions) if (!ordered.includes(r)) ordered.push(r);
    return ordered;
  }, []);

  const handleClick = (blockId: string) => {
    if (!interactive || !onBlockClick) return;
    onBlockClick(blockId);
  };

  return (
    <div
      className={`${styles.stage} ${className ?? ''}`}
      style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
      data-testid="polo-sweater-svg"
      role="img"
      aria-label={`${style.name} 配色预览`}
    >
      {/* 裁片层：纯白底 + 所选颜色 + 浅灰接缝线 */}
      <svg
        className={styles.garment}
        viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
        preserveAspectRatio="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        focusable="false"
      >
        {orderedRegions.map((region) => {
          const blockId = region.blockId;
          const fill = resolved.get(blockId) ?? null;
          const missing = fill === null;
          return (
            <path
              key={region.id}
              d={region.contour}
              fill={fill ?? BASE_FILL}
              stroke={SEAM_STROKE}
              strokeWidth={SEAM_WIDTH}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className={styles.piece}
              onClick={interactive ? () => handleClick(blockId) : undefined}
              data-testid={`block-${region.svgPathId}`}
              data-svg-path-id={region.svgPathId}
              data-block-id={blockId}
              data-region-id={region.id}
              data-missing={missing ? 'true' : undefined}
            />
          );
        })}
      </svg>

      {/* 交互热区 + 描边 + 徽标：走 SVG 矢量层，保证点击命中与描边精确 */}
      <svg
        className={styles.overlay}
        viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
        preserveAspectRatio="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden={!interactive}
      >
        {orderedRegions.map((region) => {
          const blockId = region.blockId;
          return (
            <path
              key={`hit-${region.id}`}
              d={region.contour}
              fill="transparent"
              stroke="none"
              className={interactive ? styles.hit : undefined}
              onClick={interactive ? () => handleClick(blockId) : undefined}
              data-testid={`hit-${region.svgPathId}`}
              data-svg-path-id={region.svgPathId}
              data-block-id={blockId}
            />
          );
        })}

        {/* 选中 / 必填未填 的描边 */}
        {orderedRegions.map((region) => {
          const blockId = region.blockId;
          const fill = resolved.get(blockId) ?? null;
          const missing = fill === null;
          const isSelected = selectedBlockId === blockId;
          if (!missing && !isSelected) return null;
          return (
            <path
              key={`stroke-${region.id}`}
              d={region.contour}
              fill="none"
              stroke={isSelected ? '#FF1493' : '#FF69B4'}
              strokeWidth={isSelected ? 3 : 2}
              strokeDasharray={missing && !isSelected ? '6 4' : undefined}
              strokeLinejoin="round"
              pointerEvents="none"
              data-testid={`stroke-${region.svgPathId}`}
              data-svg-path-id={region.svgPathId}
              data-block-id={blockId}
            />
          );
        })}

        {/* 「必选」提示徽标（每个逻辑色块只提示一次） */}
        {showBadges &&
          Array.from(requiredBlocks).map((blockId) => {
            if (resolved.get(blockId)) return null;
            const pos = REQUIRED_BADGE_POS[blockId];
            if (!pos) return null;
            return (
              <g key={`badge-${blockId}`} pointerEvents="none">
                <rect
                  x={pos.x - 30}
                  y={pos.y - 18}
                  width="60"
                  height="30"
                  rx="15"
                  fill="#FFF0F5"
                  stroke="#FF69B4"
                  strokeWidth="2"
                />
                <text
                  x={pos.x}
                  y={pos.y + 6}
                  textAnchor="middle"
                  fontSize="20"
                  fill="#FF1493"
                  fontWeight="600"
                >
                  必选
                </text>
              </g>
            );
          })}
      </svg>
    </div>
  );
}

export default PoloSweaterSVG;
