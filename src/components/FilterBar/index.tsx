import { ALL_HUE_GROUPS, HUE_GROUP_LABELS, LIGHTNESS_LABELS } from '../../types';
import type { HueGroup, LightnessGroup } from '../../types';
import styles from './FilterBar.module.css';

export interface FilterBarProps {
  hue: HueGroup | 'all';
  lightness: LightnessGroup | 'all';
  onHueChange: (hue: HueGroup | 'all') => void;
  onLightnessChange: (lightness: LightnessGroup | 'all') => void;
  counts?: { hue: Record<string, number>; lightness: Record<string, number>; total: number };
}

export function FilterBar({
  hue,
  lightness,
  onHueChange,
  onLightnessChange,
  counts,
}: FilterBarProps) {
  const lightnessKeys: LightnessGroup[] = ['light', 'medium', 'dark'];

  return (
    <div className={styles.wrap}>
      <div className={styles.row} data-testid="filter-hue-row">
        <span className={styles.label}>色相</span>
        <div className={styles.chips}>
          <button
            type="button"
            className={`${styles.chip} ${hue === 'all' ? styles.active : ''}`}
            onClick={() => onHueChange('all')}
            data-testid="hue-all"
          >
            全部{counts ? ` (${counts.total})` : ''}
          </button>
          {ALL_HUE_GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              className={`${styles.chip} ${hue === g ? styles.active : ''}`}
              onClick={() => onHueChange(g)}
              data-testid={`hue-${g}`}
            >
              {HUE_GROUP_LABELS[g]}
              {counts ? ` (${counts.hue[g] ?? 0})` : ''}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.row} data-testid="filter-lightness-row">
        <span className={styles.label}>明度</span>
        <div className={styles.chips}>
          <button
            type="button"
            className={`${styles.chip} ${lightness === 'all' ? styles.active : ''}`}
            onClick={() => onLightnessChange('all')}
            data-testid="lightness-all"
          >
            全部
          </button>
          {lightnessKeys.map((l) => (
            <button
              key={l}
              type="button"
              className={`${styles.chip} ${lightness === l ? styles.active : ''}`}
              onClick={() => onLightnessChange(l)}
              data-testid={`lightness-${l}`}
            >
              {LIGHTNESS_LABELS[l]}
              {counts ? ` (${counts.lightness[l] ?? 0})` : ''}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default FilterBar;
