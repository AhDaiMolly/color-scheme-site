import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import type { Assignments, StyleDefinition } from '../../types';
import { resolveBlockColorId } from '../../utils/color';
import regionsData from '../../data/poloRegions.json';
import styles from './PoloSweaterSVG.module.css';

/**
 * polo 领卫衣样式：实拍照片分区 + 明暗贴图 multiply 换色（路线 A）。
 *
 * 渲染管线
 * --------
 * 每个物理裁片（领 / 门襟 / 衣身 / 左袖 / 右袖 / 左袖口 / 右袖口 / 下摆）有一张
 * 离线生成的 RGBA 贴图（public/polo/<region>.png）：
 *   RGB 通道 = 该裁片的「明暗系数」（1.0 = 受光面，越暗系数越小，保留布料纹理与褶皱阴影）
 *   A  通道 = 裁片轮廓（已外扩 2px，盖住裁片之间的缝隙）
 *
 * 前端把用户选的颜色放在 `background-color`、贴图放在 `background-image`，
 * 用 `background-blend-mode: multiply` 合成 ⇒ 最终颜色 = 选色 × 真实明暗。
 * 轮廓用同一张图的 alpha 做 `mask-image` 裁出，所以每片都是精确的裁片形状，
 * 不需要 clip-path 多边形（iOS 兼容性更好）。
 *
 * 印花（库洛米）与领口粉色波浪缝线是单独两张覆盖图，铺在最上层、**不参与换色**，
 * 所以无论衣身/领子换成什么颜色，这两处细节都保持原样 —— 与用户认可的 AI 效果图一致。
 *
 * 逻辑色块（blockId）到物理区域（region.id）的映射见 poloRegions.json：
 *   collar  → collar + placket
 *   body    → body
 *   sleeve  → sleeve_left + sleeve_right
 *   cuff_rib → cuff_left + cuff_right
 *   hem_rib → hem
 * blockId 一个都没改，所以已保存的配色方案数据完全不受影响。
 */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RegionEntry {
  id: string;
  blockId: string;
  svgPathId: string;
  bbox: Box;
  /** 画布坐标系下的区域轮廓（绝对坐标），已用 Douglas–Peucker 化简 */
  contour: string;
  /** 明暗贴图（相对 public/） */
  tex: string;
  /** 贴图在画布里的位置与尺寸 */
  texBox: Box;
  /** 裁片在实拍图里的本色（未指派颜色时的回退色） */
  defaultColor: string;
  tone: { lo: number; ref: number; model: string };
}

interface DecorLayer {
  file: string;
  bbox: Box;
}

interface PoloRegionManifest {
  canvas: { w: number; h: number };
  regions: RegionEntry[];
  print: DecorLayer;
  stitch: DecorLayer;
  source: string;
  render: {
    mode: string;
    note: string;
    dilatePx: number;
    stageBackground: string;
  };
}

const manifest = regionsData as unknown as PoloRegionManifest;
const CANVAS_W = manifest.canvas.w;
const CANVAS_H = manifest.canvas.h;

/** 预览底色：干净浅灰，让衣服突出（不用实拍图里的深灰桌面） */
export const STAGE_BG = manifest.render.stageBackground;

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

/** 静态资源前缀（站点部署在 /color-scheme-site/ 下） */
const ASSET_BASE = (import.meta.env?.BASE_URL || '/').replace(/\/*$/, '/');

function assetUrl(file: string): string {
  return `${ASSET_BASE}${file}`;
}

/** 画布绝对坐标 → 百分比定位（stage 的 aspect-ratio 固定为 1440/1080） */
function boxStyle(box: Box): CSSProperties {
  return {
    left: `${(box.x / CANVAS_W) * 100}%`,
    top: `${(box.y / CANVAS_H) * 100}%`,
    width: `${(box.w / CANVAS_W) * 100}%`,
    height: `${(box.h / CANVAS_H) * 100}%`,
  };
}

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
      style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}`, backgroundColor: STAGE_BG }}
      data-testid="polo-sweater-svg"
      role="img"
      aria-label={`${style.name} 配色预览`}
    >
      {/* 贴图层：每片一个 div，选色做背景色、明暗贴图做背景图，multiply 合成 */}
      {orderedRegions.map((region) => {
        const blockId = region.blockId;
        const chosen = resolved.get(blockId) ?? null;
        const missing = chosen === null;
        // 未指派颜色 → 用实拍图里这片裁片自己的本色（默认态即原照片观感）
        const color = chosen ?? region.defaultColor;
        const url = assetUrl(region.tex);
        return (
          <div
            key={region.id}
            className={styles.tex}
            style={
              {
                ...boxStyle(region.texBox),
                '--c': color,
                '--tex': `url(${url})`,
                '--mask': `url(${url})`,
              } as CSSProperties
            }
            data-testid={`block-${region.svgPathId}`}
            data-svg-path-id={region.svgPathId}
            data-block-id={blockId}
            data-region-id={region.id}
            data-missing={missing ? 'true' : undefined}
          />
        );
      })}

      {/* 印花（库洛米）：最上层，不参与换色 */}
      <div
        className={styles.decor}
        style={boxStyle(manifest.print.bbox) as CSSProperties}
        data-testid="polo-print"
      >
        <div
          className={styles.decorInner}
          style={{ '--img': `url(${assetUrl(manifest.print.file)})` } as CSSProperties}
        />
      </div>

      {/* 领口粉色波浪缝线：最上层，不参与换色 */}
      <div
        className={styles.decor}
        style={boxStyle(manifest.stitch.bbox) as CSSProperties}
        data-testid="polo-stitch"
      >
        <div
          className={styles.decorInner}
          style={{ '--img': `url(${assetUrl(manifest.stitch.file)})` } as CSSProperties}
        />
      </div>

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
