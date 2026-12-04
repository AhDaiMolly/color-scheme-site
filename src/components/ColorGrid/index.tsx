import type { ColorItem } from '../../types';
import ColorCard from '../ColorCard';
import styles from './ColorGrid.module.css';

export interface ColorGridProps {
  colors: ColorItem[];
  onSelect: (color: ColorItem) => void;
  /** 单选模式：当前选中的色卡 id */
  selectedColorId?: string | null;
  /** 多选模式：已选中的色卡 id 列表（按选择顺序） */
  selectedColorIds?: string[];
  emptyText?: string;
}

export function ColorGrid({
  colors,
  onSelect,
  selectedColorId,
  selectedColorIds,
  emptyText,
}: ColorGridProps) {
  if (colors.length === 0) {
    return (
      <div className={styles.empty} data-testid="color-grid-empty">
        {emptyText ?? '没有符合条件的色卡'}
      </div>
    );
  }
  const multi = selectedColorIds !== undefined;
  return (
    <div className={styles.grid} data-testid="color-grid" data-count={colors.length}>
      {colors.map((c, i) => (
        <ColorCard
          key={c.id}
          color={c}
          onClick={onSelect}
          selected={multi ? selectedColorIds.includes(c.id) : selectedColorId === c.id}
          order={multi && selectedColorIds.includes(c.id) ? selectedColorIds.indexOf(c.id) + 1 : undefined}
        />
      ))}
    </div>
  );
}

export default ColorGrid;
