import { useEffect, useMemo, useRef, useState } from 'react';
import type { ColorItem } from '../../types';
import { mutedTextOn } from '../../utils/color';
import {
  composePoster,
  SUBTITLE_LETTER_SPACING,
  WORD_LETTER_SPACING,
} from '../../utils/poster';
import { getProportions } from '../../utils/proportion';
import styles from './SchemePreview.module.css';

export interface SchemePreviewProps {
  /** 已按方案顺序解析好的颜色条目（colors[0] 为主色） */
  colors: ColorItem[];
  /** 是否显示颜色标注（HEX + 名称） */
  showLabels?: boolean;
  testId?: string;
}

/** 系统字体栈：不引外部字体文件，iOS 离线可用、零加载成本 */
const SYSTEM_FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

/**
 * 方案预览（v16）：「色卡海报」构图 —— **主色铺底 + 英文主视觉 + 圆圈/圆环装饰**。
 *
 * 画面只有三类元素（用户 2026-12-21 原话）：
 *  - 主色（colors[0]）铺满画布作底；
 *  - 第二比例色（colors[1]）承载一段英文（大字主词 + 宽字距说明行），是画面主视觉；
 *  - 其余比例色（colors[2..]）用实心圆 / 描边圆环做装饰，大小按份额递减、错落分布。
 *
 * 构图计算在 utils/poster.ts（唯一事实源）；这里只负责渲染。
 * 渲染用 SVG 基础元素（text / circle）+ 系统字体栈，禁用实验特性，iOS 兼容。
 */
export function SchemePreview({
  colors,
  showLabels = true,
  testId = 'scheme-preview',
}: SchemePreviewProps) {
  const primary = colors[0];
  const hostRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  // 量出预览容器尺寸（编辑页内嵌预览 / 全屏大预览都靠它自适应）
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
    return composePoster(colors.length, box.w, box.h);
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

  const second = colors[1];
  const labelColor = mutedTextOn(`#${primary.hex}`);
  // 第二比例色的份额（英文的视觉分量由此决定）
  const secondShare = getProportions(colors.length)[1] ?? 0;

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

      {layout && layout.text && second && (
        <svg
          className={styles.composition}
          data-testid={`${testId}-composition`}
          data-decor-count={layout.decorations.length}
          data-element-count={layout.text ? 2 + layout.decorations.length : 1}
          data-text-share={secondShare}
          width={box.w}
          height={box.h}
          viewBox={`0 0 ${box.w} ${box.h}`}
          fontFamily={SYSTEM_FONT_STACK}
          role="presentation"
          focusable="false"
        >
          {/*
            其余比例色：实心圆 / 描边圆环做装饰。
            **先画装饰、后画英文** —— 3 色档两件装饰挂在文字上下角，
            要的就是「被字体遮挡一点点」（字压在圆上），靠的就是这个绘制顺序。
          */}
          {layout.decorations.map((d, idx) => {
            const item = colors[d.colorIndex];
            const hex = `#${item.hex}`;
            const key = `decor-${idx}-${d.colorIndex}`;
            if (d.kind === 'ring') {
              return (
                <circle
                  key={key}
                  data-testid={`${testId}-decor-${idx}`}
                  data-decor-kind="ring"
                  data-decor-family={d.family}
                  data-color-id={item.id}
                  data-color-hex={hex}
                  data-share={d.share}
                  data-diameter={d.diameter}
                  data-stroke-width={d.strokeWidth}
                  cx={d.cx}
                  cy={d.cy}
                  r={d.diameter / 2}
                  fill="none"
                  stroke={hex}
                  strokeWidth={d.strokeWidth}
                />
              );
            }
            return (
              <circle
                key={key}
                data-testid={`${testId}-decor-${idx}`}
                data-decor-kind="disc"
                data-decor-family={d.family}
                data-color-id={item.id}
                data-color-hex={hex}
                data-share={d.share}
                data-diameter={d.diameter}
                cx={d.cx}
                cy={d.cy}
                r={d.diameter / 2}
                fill={hex}
              />
            );
          })}

          {/* 主视觉英文：主字（第二比例色） */}
          <text
            key="poster-word"
            data-testid={`${testId}-word`}
            data-role="word"
            data-color-id={second.id}
            data-color-hex={`#${second.hex}`}
            data-share={secondShare}
            data-font-size={layout.text.wordFontSize}
            x={layout.text.wordX}
            y={layout.text.wordBaseline}
            fontSize={layout.text.wordFontSize}
            fontWeight={800}
            letterSpacing={`${WORD_LETTER_SPACING}em`}
            fill={`#${second.hex}`}
          >
            {layout.text.word}
          </text>
          {/* 主视觉英文：说明行（同色、更小、宽字距） */}
          <text
            key="poster-subtitle"
            data-testid={`${testId}-subtitle`}
            data-role="subtitle"
            data-color-id={second.id}
            data-color-hex={`#${second.hex}`}
            data-font-size={layout.text.subtitleFontSize}
            x={layout.text.subtitleX}
            y={layout.text.subtitleBaseline}
            fontSize={layout.text.subtitleFontSize}
            fontWeight={600}
            letterSpacing={`${SUBTITLE_LETTER_SPACING}em`}
            fill={`#${second.hex}`}
          >
            {layout.text.subtitle}
          </text>
        </svg>
      )}

      {showLabels && layout && layout.legend.rows.length > 0 && (
        <div
          className={styles.legend}
          data-testid={`${testId}-legend`}
          data-row-count={layout.legend.rows.length}
          style={{
            left: layout.legend.x,
            top: layout.legend.y,
            color: labelColor,
          }}
        >
          {layout.legend.rows.map((row) => {
            const item = colors[row.colorIndex];
            return (
              <div
                key={row.colorIndex}
                className={styles.legendRow}
                data-testid={`${testId}-legend-row-${row.colorIndex}`}
                data-color-id={item.id}
                data-color-hex={`#${item.hex}`}
                style={{ height: layout.legend.rowHeight }}
              >
                <span
                  className={styles.legendBar}
                  data-testid={`${testId}-legend-bar-${row.colorIndex}`}
                  style={{ backgroundColor: `#${item.hex}` }}
                />
                <span
                  className={styles.legendHex}
                  data-testid={`${testId}-legend-hex-${row.colorIndex}`}
                >
                  #{item.hex}
                </span>
                <span
                  className={styles.legendName}
                  data-testid={`${testId}-legend-name-${row.colorIndex}`}
                >
                  {item.name}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default SchemePreview;
