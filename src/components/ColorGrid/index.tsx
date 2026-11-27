import type { ColorItem } from '../../types';
import ColorCard from '../ColorCard';
import styles from './ColorGrid.module.css';

export interface ColorGridProps {
  colors: ColorItem[];
  onSelect: (color: ColorItem) => void;
  selectedColorId?: string | null;
  emptyText?: string;
}

export function ColorGrid({ colors, onSelect, selectedColorId, emptyText }: ColorGridProps) {
  if (colors.length === 0) {
    return (
      <div className={styles.empty} data-testid="color-grid-empty">
        {emptyText ?? '没有符合条件的色卡'}
      </div>
    );
  }
  return (
    <div className={styles.grid} data-testid="color-grid" data-count={colors.length}>
      {colors.map((c) => (
        <ColorCard
          key={c.id}
          color={c}
          onClick={onSelect}
          selected={selectedColorId === c.id}
        />
      ))}
    </div>
  );
}

export default ColorGrid;
