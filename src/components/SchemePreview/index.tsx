import type { ColorItem } from '../../types';
import { readableTextOn } from '../../utils/color';
import styles from './SchemePreview.module.css';

export interface SchemePreviewProps {
  /** 已按方案顺序解析好的颜色条目（colors[0] 为主色） */
  colors: ColorItem[];
  /** 是否显示颜色标注（HEX + 名称） */
  showLabels?: boolean;
  testId?: string;
}

/**
 * 方案预览（v11 全屏版）：
 * - 主色（colors[0]）铺满整个视口；
 * - 辅色（colors[1..]）以 25vw 见方的小方块在右侧竖向**无缝紧密**排列
 *   （无白边、无描边、无阴影、gap = 0）；
 * - 标注只给两项：**HEX 十六进制 + 色彩名称**（不再出现 color_002 这类内部编号）。
 */
export function SchemePreview({
  colors,
  showLabels = true,
  testId = 'scheme-preview',
}: SchemePreviewProps) {
  const primary = colors[0];

  if (!primary) {
    return (
      <div className={styles.preview} data-testid={testId} data-color-count="0">
        <div className={styles.empty}>还没有选择颜色</div>
      </div>
    );
  }

  const textColor = readableTextOn(primary.hex);
  const secondary = colors.slice(1);

  return (
    <div
      className={styles.preview}
      data-testid={testId}
      data-color-count={colors.length}
      data-primary-color={primary.id}
      data-primary-hex={`#${primary.hex}`}
      style={{ backgroundColor: `#${primary.hex}` }}
    >
      <div className={styles.primary} data-testid={`${testId}-primary`} />

      {showLabels && (
        <div
          className={styles.primaryLabel}
          data-testid={`${testId}-primary-label`}
          style={{ color: textColor }}
        >
          <span data-testid={`${testId}-primary-hex`}>#{primary.hex}</span>
          {' '}
          <span data-testid={`${testId}-primary-name`}>{primary.name}</span>
        </div>
      )}

      {secondary.length > 0 && (
        <div className={styles.rail} data-testid={`${testId}-rail`}>
          {secondary.map((c, i) => (
            <div className={styles.railItem} key={`${c.id}-${i}`}>
              {showLabels && (
                <span
                  className={styles.railLabel}
                  data-testid={`${testId}-label-${i}`}
                  data-color-id={c.id}
                  style={{ color: textColor }}
                >
                  <span data-testid={`${testId}-hex-${i}`}>#{c.hex}</span>
                  {' '}
                  <span data-testid={`${testId}-name-${i}`}>{c.name}</span>
                </span>
              )}
              <span
                className={styles.swatch}
                data-testid={`${testId}-swatch-${i}`}
                data-color-id={c.id}
                data-color-hex={`#${c.hex}`}
                style={{ backgroundColor: `#${c.hex}` }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default SchemePreview;
