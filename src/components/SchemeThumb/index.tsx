import type { ColorItem } from '../../types';
import styles from './SchemeThumb.module.css';

export interface SchemeThumbProps {
  /** 已按方案顺序解析好的颜色条目 */
  colors: ColorItem[];
  testId?: string;
}

/**
 * 方案列表缩略图：所选色块按顺序排列的纯 CSS 色条。
 * 不生成任何图片。
 */
export function SchemeThumb({ colors, testId = 'scheme-thumb-bars' }: SchemeThumbProps) {
  if (!colors || colors.length === 0) {
    return (
      <div className={styles.empty} data-testid={`${testId}-empty`}>
        无颜色
      </div>
    );
  }

  return (
    <div className={styles.thumb} data-testid={testId} data-color-count={colors.length}>
      {colors.map((c, i) => (
        <span
          key={`${c.id}-${i}`}
          className={styles.bar}
          data-testid={`${testId}-bar-${i}`}
          data-color-id={c.id}
          data-color-hex={`#${c.hex}`}
          style={{ backgroundColor: `#${c.hex}` }}
        />
      ))}
    </div>
  );
}

export default SchemeThumb;
