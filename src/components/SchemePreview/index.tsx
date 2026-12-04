import type { ColorItem } from '../../types';
import { colorNumber } from '../../utils/scheme';
import { readableTextOn } from '../../utils/color';
import styles from './SchemePreview.module.css';

export interface SchemePreviewProps {
  /** 已按方案顺序解析好的颜色条目（colors[0] 为主色） */
  colors: ColorItem[];
  /** 是否显示颜色编号标注 */
  showLabels?: boolean;
  testId?: string;
}

/**
 * 新式方案预览：
 * - 主色（colors[0]）全屏铺底；
 * - 辅色（colors[1..]）以小方块纵向排列在预览右侧；
 * - 每个色块旁标注「编号 · 名称 · HEX」。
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
          <span className={styles.primaryBadge}>主色</span>
          <span data-testid={`${testId}-primary-number`}>{colorNumber(primary.id)}</span>
          {' · '}
          <span>{primary.name}</span>
          {' · '}
          <span data-testid={`${testId}-primary-hex`}>#{primary.hex}</span>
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
                  <span className={styles.railIndex}>{i + 2}.</span>
                  {colorNumber(c.id)}
                  {' · '}
                  {c.name}
                  {' · '}
                  <span data-testid={`${testId}-hex-${i}`}>#{c.hex}</span>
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
