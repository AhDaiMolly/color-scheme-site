import type { ColorItem } from '../../types';
import styles from './ColorCard.module.css';

export interface ColorCardProps {
  color: ColorItem;
  onClick: (color: ColorItem) => void;
  selected?: boolean;
  /** 多选模式下的选择序号（1 起），用于在色卡上标出点选顺序 */
  order?: number;
}

export function ColorCard({ color, onClick, selected = false, order }: ColorCardProps) {
  return (
    <button
      type="button"
      className={`${styles.card} ${selected ? styles.selected : ''}`}
      onClick={() => onClick(color)}
      title={`${color.name} #${color.hex}`}
      aria-label={`${color.name}，HEX ${color.hex}`}
      aria-pressed={selected}
      data-testid={`color-card-${color.id}`}
      data-selected={selected ? 'true' : 'false'}
    >
      <span className={styles.swatch} style={{ backgroundColor: `#${color.hex}` }} />
      <span className={styles.name}>{color.name}</span>
      <span className={styles.hex}>{color.hex}</span>
      {selected && order !== undefined && (
        <span className={styles.order} data-testid={`color-card-order-${color.id}`}>
          {order}
        </span>
      )}
    </button>
  );
}

export default ColorCard;
