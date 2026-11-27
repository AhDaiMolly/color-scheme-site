import type { ColorItem } from '../../types';
import styles from './ColorCard.module.css';

export interface ColorCardProps {
  color: ColorItem;
  onClick: (color: ColorItem) => void;
  selected?: boolean;
}

export function ColorCard({ color, onClick, selected = false }: ColorCardProps) {
  return (
    <button
      type="button"
      className={`${styles.card} ${selected ? styles.selected : ''}`}
      onClick={() => onClick(color)}
      title={`${color.name} #${color.hex}`}
      aria-label={`${color.name}，HEX ${color.hex}`}
      data-testid={`color-card-${color.id}`}
    >
      <span className={styles.swatch} style={{ backgroundColor: `#${color.hex}` }} />
      <span className={styles.name}>{color.name}</span>
      <span className={styles.hex}>{color.hex}</span>
    </button>
  );
}

export default ColorCard;
