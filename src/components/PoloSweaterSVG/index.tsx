import { useId, useMemo } from 'react';
import type { Assignments, StyleDefinition } from '../../types';
import { resolveBlockColorId } from '../../utils/color';
import styles from './PoloSweaterSVG.module.css';

/**
 * polo 领卫衣矢量路径（viewBox 0 0 400 500）。
 * 路径在代码中硬编码（架构方案 §5.3 方案 A），零网络依赖。
 */
export const SVG_PATH_MAP: Record<string, string> = {
  // 衣身：肩线以下躯干
  'polo-body':
    'M 148,92 C 156,76 244,76 252,92 L 262,112 C 270,132 272,162 272,202 L 268,410 L 132,410 L 128,202 C 128,162 130,132 138,112 Z',
  // 左袖：自肩线延伸至袖口
  'polo-sleeve-left':
    'M 140,94 C 116,102 96,124 82,154 C 72,176 64,202 58,232 L 88,258 C 96,228 108,196 122,166 C 132,144 140,120 142,100 Z',
  // 右袖
  'polo-sleeve-right':
    'M 260,94 C 284,102 304,124 318,154 C 328,176 336,202 342,232 L 312,258 C 304,228 292,196 278,166 C 268,144 260,120 258,100 Z',
  // 下摆罗纹
  'polo-hem-rib': 'M 129,376 L 271,376 L 268,414 Q 200,422 132,414 Z',
  // 左袖口罗纹
  'polo-cuff-rib-left': 'M 58,232 L 88,258 L 101,243 L 71,217 Z',
  // 右袖口罗纹
  'polo-cuff-rib-right': 'M 342,232 L 312,258 L 299,243 L 329,217 Z',
  // polo 领子（外圈 + 内颈口镂空，evenodd 填充规则）
  'polo-collar':
    'M 158,74 C 162,54 238,54 242,74 C 246,100 228,130 208,160 L 200,170 L 192,160 C 172,130 154,100 158,74 Z ' +
    'M 170,76 C 174,64 226,64 230,76 C 233,94 220,110 206,130 L 200,138 L 194,130 C 180,110 167,94 170,76 Z',
  // 门襟（装饰性，随领子颜色）
  'polo-placket': 'M 192,148 L 208,148 L 206,208 L 194,208 Z',
};

/** 绘制顺序（视觉 z-order）：袖子 → 衣身 → 下摆 → 袖口 → 领子 */
export const SVG_PAINT_ORDER: string[] = [
  'polo-sleeve-left',
  'polo-sleeve-right',
  'polo-body',
  'polo-hem-rib',
  'polo-cuff-rib-left',
  'polo-cuff-rib-right',
  'polo-collar',
  'polo-placket',
];

/** 各色块「必选」提示徽标位置 */
const REQUIRED_BADGE_POS: Record<string, { x: number; y: number }> = {
  collar: { x: 200, y: 108 },
  body: { x: 200, y: 250 },
  sleeve: { x: 100, y: 186 },
  hem_rib: { x: 200, y: 396 },
  cuff_rib: { x: 74, y: 240 },
};

/** 罗纹纹理（装饰线，不参与换色） */
const RIB_LINES: { x1: number; y1: number; x2: number; y2: number }[] = [
  { x1: 150, y1: 380, x2: 150, y2: 414 },
  { x1: 175, y1: 380, x2: 175, y2: 417 },
  { x1: 200, y1: 380, x2: 200, y2: 419 },
  { x1: 225, y1: 380, x2: 225, y2: 417 },
  { x1: 250, y1: 380, x2: 250, y2: 414 },
];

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
  /**
   * 同一页面可能同时渲染多件卫衣（方案列表缩略图、并排对比），
   * 因此 path 的 DOM id 必须按实例唯一，否则会产出重复 id（HTML 非法，
   * 也会让 document.querySelector('#polo-body') 命中错误节点）。
   * 稳定选择器统一用 data-svg-path-id，不随实例变化。
   */
  const instanceId = useId().replace(/[^a-zA-Z0-9]/g, '');

  /** 逻辑 blockId → 已解析的颜色（hex 或 null=必选未填） */
  const resolved = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const block of style.blocks) {
      const colorId = resolveBlockColorId(block, assignments);
      map.set(block.blockId, colorId ? colorMap.get(colorId) ?? null : null);
    }
    return map;
  }, [style.blocks, assignments, colorMap]);

  /** svgPathId → 所属逻辑 blockId */
  const pathToBlock = useMemo(() => {
    const map = new Map<string, string>();
    for (const block of style.blocks) map.set(block.svgPathId, block.blockId);
    return map;
  }, [style.blocks]);

  /** 逻辑 blockId → 是否必填 */
  const requiredBlocks = useMemo(() => {
    const set = new Set<string>();
    for (const b of style.blocks) if (b.required) set.add(b.blockId);
    return set;
  }, [style.blocks]);

  const collarColor = resolved.get('collar') ?? '#E5E5E5';
  const collarStroke = resolved.get('collar') ? '#BDBDBD' : '#FF69B4';
  const sleeveColor = resolved.get('sleeve') ?? '#E5E5E5';

  const handleClick = (blockId: string) => {
    if (!interactive || !onBlockClick) return;
    onBlockClick(blockId);
  };

  /** 必填色块尚未填色 → 灰底 + 粉色虚线 + 提示徽标 */
  const renderPath = (svgPathId: string) => {
    const blockId = pathToBlock.get(svgPathId);
    if (!blockId) return null;
    const fill = resolved.get(blockId) ?? null;
    const missing = fill === null;
    const isSelected = selectedBlockId === blockId;
    const d = SVG_PATH_MAP[svgPathId];
    if (!d) return null;

    return (
      <path
        key={svgPathId}
        id={`${svgPathId}-${instanceId}`}
        d={d}
        fill={fill ?? '#E8E8E8'}
        fillRule={svgPathId === 'polo-collar' ? 'evenodd' : undefined}
        stroke={
          isSelected ? '#FF1493' : missing ? '#FF69B4' : '#BDBDBD'
        }
        strokeWidth={isSelected ? 3 : missing ? 2 : 1}
        strokeDasharray={missing ? '6 4' : undefined}
        className={interactive ? styles.clickable : undefined}
        onClick={interactive ? () => handleClick(blockId) : undefined}
        style={{ cursor: interactive ? 'pointer' : 'default' }}
        data-testid={`block-${svgPathId}`}
        data-svg-path-id={svgPathId}
        data-block-id={blockId}
      />
    );
  };

  /** 已提示过的必填 blockId，避免同一逻辑色块重复画徽标 */
  const badgeShown = new Set<string>();

  return (
    <svg
      className={`${styles.svg} ${className ?? ''}`}
      viewBox={style.defaultViewBox}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={`${style.name} 配色预览`}
      data-testid="polo-sweater-svg"
    >
      {/* 背景底板 */}
      <rect x="0" y="0" width="400" height="500" fill="transparent" />

      {SVG_PAINT_ORDER.map((svgPathId) => {
        if (svgPathId === 'polo-placket') {
          // 门襟与纽扣：随领子颜色绘制
          return (
            <g key={svgPathId}>
              <path
                id={`polo-placket-${instanceId}`}
                d={SVG_PATH_MAP['polo-placket']}
                fill={collarColor}
                stroke={collarStroke}
                strokeWidth={1}
                data-svg-path-id="polo-placket"
              />
              <circle cx="200" cy="172" r="3.2" fill="rgba(0,0,0,0.28)" />
              <circle cx="200" cy="190" r="3.2" fill="rgba(0,0,0,0.28)" />
            </g>
          );
        }
        return renderPath(svgPathId);
      })}

      {/* 下摆罗纹纹理 */}
      {resolved.get('hem_rib') ? (
        <g>
          {RIB_LINES.map((l, i) => (
            <line
              key={i}
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              stroke="rgba(0,0,0,0.16)"
              strokeWidth="1.4"
            />
          ))}
        </g>
      ) : null}

      {/* 袖口罗纹纹理 */}
      {resolved.get('cuff_rib') ? (
        <g>
          <line x1="66" y1="225" x2="93" y2="247" stroke="rgba(0,0,0,0.18)" strokeWidth="1.2" />
          <line x1="62" y1="229" x2="89" y2="251" stroke="rgba(0,0,0,0.18)" strokeWidth="1.2" />
          <line x1="334" y1="225" x2="307" y2="247" stroke="rgba(0,0,0,0.18)" strokeWidth="1.2" />
          <line x1="338" y1="229" x2="311" y2="251" stroke="rgba(0,0,0,0.18)" strokeWidth="1.2" />
        </g>
      ) : null}

      {/* 「必选」提示徽标（每个逻辑色块只提示一次） */}
      {showBadges &&
        style.blocks.map((block) => {
          if (!block.required) return null;
          if (badgeShown.has(block.blockId)) return null;
          badgeShown.add(block.blockId);
          if (resolved.get(block.blockId)) return null;
          const pos = REQUIRED_BADGE_POS[block.blockId];
          if (!pos) return null;
          return (
            <g key={`badge-${block.blockId}`} pointerEvents="none">
              <rect
                x={pos.x - 17}
                y={pos.y - 11}
                width="34"
                height="20"
                rx="10"
                fill="#FFF0F5"
                stroke="#FF69B4"
                strokeWidth="1.4"
              />
              <text
                x={pos.x}
                y={pos.y + 3.5}
                textAnchor="middle"
                fontSize="12"
                fill="#FF1493"
                fontWeight="600"
              >
                必选
              </text>
            </g>
          );
        })}

      {/* 袖子颜色指示（可选）：在两个袖口外侧画小圆点提示 */}
      {interactive && resolved.get('sleeve') ? (
        <g pointerEvents="none" opacity="0">
          <circle cx="0" cy="0" r="0" fill={sleeveColor} />
        </g>
      ) : null}
    </svg>
  );
}

export default PoloSweaterSVG;
