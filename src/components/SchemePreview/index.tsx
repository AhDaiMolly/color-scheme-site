import { useEffect, useMemo, useRef, useState } from 'react';
import type { ColorItem } from '../../types';
import { mutedTextOn } from '../../utils/color';
import {
  colorUnderPoint,
  composeComposition,
  estimateLabelSize,
  pickPrimaryLabelZone,
  resolveShapeLabels,
  trianglePoints,
} from '../../utils/proportion';
import styles from './SchemePreview.module.css';

export interface SchemePreviewProps {
  /** 已按方案顺序解析好的颜色条目（colors[0] 为主色） */
  colors: ColorItem[];
  /** 是否显示颜色标注（HEX + 名称） */
  showLabels?: boolean;
  testId?: string;
}

type ShapeSvgProps = {
  key: string;
  'data-testid': string;
  'data-color-id': string;
  'data-color-hex': string;
  'data-shape': string;
  'data-share': number;
  fill: string;
};

/**
 * 方案预览（v15）：按色块数量分档的**比例构图**。
 *
 * - 主色（colors[0]）铺满整个视口作底；
 * - 辅色（colors[1..]）按分档比例表用 **圆 / 方块 / 三角** 组合呈现，
 *   每个形状的**面积 = 该色份额 × 预览区面积**（见 utils/proportion.ts）；
 *   于是主色铺底露出的部分正好等于主色份额（60-30-10 的视觉比例成立）。
 * - 标注仍是 **HEX + 色彩名称** 两项、**无底衬**、**低饱和文字色**，
 *   位置跟着形状走（贴在形状外沿，小份额色的标注放在邻近处保证可读）。
 *
 * 渲染用 SVG（三角 = polygon），不依赖实验性 CSS 特性，iOS 兼容。
 */
export function SchemePreview({
  colors,
  showLabels = true,
  testId = 'scheme-preview',
}: SchemePreviewProps) {
  const primary = colors[0];
  const hostRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  // 量出预览容器尺寸（编辑页小预览 / 全屏大预览都靠它自适应）
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const layout = useMemo(() => {
    if (!primary || box.w <= 0 || box.h <= 0) return null;
    const shapes = composeComposition(colors.length, box.w, box.h);
    const { w: lw, h: lh } = estimateLabelSize(box.w, box.h);
    const primaryZone = pickPrimaryLabelZone(shapes, box.w, box.h, lw, lh);
    const labels = resolveShapeLabels(shapes, box.w, box.h, lw, lh, primaryZone);
    return { shapes, primaryZone, labels };
  }, [primary, colors.length, box.w, box.h]);

  if (!primary) {
    return (
      <div
        ref={hostRef}
        className={styles.preview}
        data-testid={testId}
        data-color-count="0"
      >
        <div className={styles.empty}>还没有选择颜色</div>
      </div>
    );
  }

  const hexes = colors.map((c) => c.hex);

  return (
    <div
      ref={hostRef}
      className={styles.preview}
      data-testid={testId}
      data-color-count={colors.length}
      data-primary-color={primary.id}
      data-primary-hex={`#${primary.hex}`}
      style={{ backgroundColor: `#${primary.hex}` }}
    >
      <div className={styles.primary} data-testid={`${testId}-primary`} />

      {layout && (
        <svg
          className={styles.composition}
          data-testid={`${testId}-composition`}
          data-shape-count={layout.shapes.length}
          width={box.w}
          height={box.h}
          viewBox={`0 0 ${box.w} ${box.h}`}
          role="presentation"
          focusable="false"
        >
          {layout.shapes.map((s) => {
            const item = colors[s.colorIndex];
            const hex = `#${item.hex}`;
            const common: ShapeSvgProps = {
              key: `${s.colorIndex}-${s.kind}`,
              'data-testid': `${testId}-swatch-${s.colorIndex - 1}`,
              'data-color-id': item.id,
              'data-color-hex': hex,
              'data-shape': s.kind,
              'data-share': s.share,
              fill: hex,
            };
            if (s.kind === 'square') {
              return (
                <rect
                  {...common}
                  x={s.box.x}
                  y={s.box.y}
                  width={s.size}
                  height={s.size}
                />
              );
            }
            if (s.kind === 'circle') {
              return <circle {...common} cx={s.cx} cy={s.cy} r={s.size / 2} />;
            }
            return (
              <polygon {...common} points={trianglePoints(s.cx, s.cy, s.size)} />
            );
          })}
        </svg>
      )}

      {showLabels && layout && (
        <div
          className={styles.primaryLabel}
          data-testid={`${testId}-primary-label`}
          data-side={layout.primaryZone.side}
          style={{
            left: layout.primaryZone.x,
            top: layout.primaryZone.y,
            color: mutedTextOn(
              colorUnderPoint(
                layout.shapes,
                hexes,
                layout.primaryZone.sampleX,
                layout.primaryZone.sampleY,
              ),
            ),
          }}
        >
          <span data-testid={`${testId}-primary-hex`}>#{primary.hex}</span>
          {' '}
          <span data-testid={`${testId}-primary-name`}>{primary.name}</span>
        </div>
      )}

      {showLabels &&
        layout &&
        layout.labels.map((l) => {
          const item = colors[l.colorIndex];
          const under = colorUnderPoint(layout.shapes, hexes, l.sampleX, l.sampleY);
          return (
            <div
              key={l.colorIndex}
              className={styles.shapeLabel}
              data-testid={`${testId}-label-${l.colorIndex - 1}`}
              data-color-id={item.id}
              data-side={l.side}
              style={{ left: l.x, top: l.y, color: mutedTextOn(under) }}
            >
              <span data-testid={`${testId}-hex-${l.colorIndex - 1}`}>#{item.hex}</span>
              {' '}
              <span data-testid={`${testId}-name-${l.colorIndex - 1}`}>{item.name}</span>
            </div>
          );
        })}

    </div>
  );
}

export default SchemePreview;
