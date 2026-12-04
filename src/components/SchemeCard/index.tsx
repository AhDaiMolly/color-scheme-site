import { formatFriendlyTime } from '../../utils/id';
import styles from './SchemeCard.module.css';

export interface SchemeCardProps {
  name: string;
  updatedAt: string;
  thumbnail?: React.ReactNode;
  badge?: string;
  selected?: boolean;
  onOpen?: () => void;
  onEdit?: () => void;
  onCopy?: () => void;
  onDelete?: () => void;
  showCheckbox?: boolean;
  onToggleSelect?: () => void;
  onThumbClick?: () => void;
}

export function SchemeCard({
  name,
  updatedAt,
  thumbnail,
  badge,
  selected = false,
  onOpen,
  onEdit,
  onCopy,
  onDelete,
  showCheckbox = false,
  onToggleSelect,
  onThumbClick,
}: SchemeCardProps) {
  return (
    <div
      className={`${styles.card} ${selected ? styles.selected : ''}`}
      data-testid="scheme-card"
      onClick={onOpen}
    >
      {showCheckbox && (
        <input
          type="checkbox"
          className={styles.checkbox}
          checked={selected}
          onChange={onToggleSelect}
          onClick={(e) => e.stopPropagation()}
          aria-label={`选择方案 ${name}`}
          data-testid="scheme-checkbox"
        />
      )}

      <div
        className={styles.thumb}
        onClick={(e) => {
          e.stopPropagation();
          onThumbClick?.();
        }}
        role={onThumbClick ? 'button' : undefined}
        tabIndex={onThumbClick ? 0 : undefined}
        onKeyDown={onThumbClick ? (e) => { if (e.key === 'Enter') onThumbClick(); } : undefined}
        title="点击看大图"
        data-testid="scheme-thumb"
      >
        {thumbnail ?? <div className={styles.thumbPlaceholder}>无预览</div>}
      </div>

      <div className={styles.body}>
        <div className={styles.name} title={name}>
          {name}
        </div>
        <div className={styles.time}>更新于 {formatFriendlyTime(updatedAt)}</div>
        {badge && (
          <div className={styles.badge} data-testid="scheme-badge">
            {badge}
          </div>
        )}

        <div className={styles.actions} onClick={(e) => e.stopPropagation()}>
          {onEdit && (
            <button type="button" className={styles.action} onClick={onEdit} data-testid="scheme-edit">
              编辑
            </button>
          )}
          {onCopy && (
            <button type="button" className={styles.action} onClick={onCopy} data-testid="scheme-copy">
              复制
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              className={`${styles.action} ${styles.danger}`}
              onClick={onDelete}
              data-testid="scheme-delete"
            >
              删除
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default SchemeCard;
