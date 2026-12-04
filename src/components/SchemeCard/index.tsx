import { useRef, useState } from 'react';
import type { ColorItem } from '../../types';
import { displaySchemeName } from '../../utils/scheme';
import SchemeThumb from '../SchemeThumb';
import styles from './SchemeCard.module.css';

export interface SchemeCardProps {
  /** 方案名（可能为空串，界面用「未命名方案」兜底） */
  name: string;
  /** 已按方案顺序解析好的颜色条目 */
  colors: ColorItem[];
  /** 点击色块行 → 全屏预览 */
  onPreview?: () => void;
  /** 点击方案名 → 进入编辑器 */
  onOpen?: () => void;
  /** 左滑露出的操作按钮 */
  onEdit?: () => void;
  onCopy?: () => void;
  onDelete?: () => void;
}

/** 三个操作按钮的总宽度（编辑 / 复制 / 删除，各 64px） */
const ACTION_WIDTH = 192;

interface GestureState {
  x: number;
  y: number;
  decided: boolean;
  horizontal: boolean;
}

/**
 * 我的方案列表项（v11）：
 * - 色块**一行平铺**铺满整行（等宽色条），方案名显示在色条**下方**；
 * - **不显示**更新时间、实例图数量；
 * - 编辑 / 复制 / 删除改为**左滑露出的隐藏按钮**（iOS 式 swipe actions）。
 */
export function SchemeCard({
  name,
  colors,
  onPreview,
  onOpen,
  onEdit,
  onCopy,
  onDelete,
}: SchemeCardProps) {
  const [offset, setOffset] = useState(0);
  const gesture = useRef<GestureState | null>(null);

  const startGesture = (x: number, y: number) => {
    gesture.current = { x, y, decided: false, horizontal: false };
  };

  const moveGesture = (x: number, y: number) => {
    const g = gesture.current;
    if (!g) return;
    const dx = x - g.x;
    const dy = y - g.y;
    if (!g.decided) {
      if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
        g.decided = true;
        g.horizontal = true;
      } else if (Math.abs(dy) > 6) {
        // 纵向：交给页面滚动，放弃本次手势
        gesture.current = null;
        return;
      } else {
        return;
      }
    }
    if (g.horizontal) {
      setOffset(Math.max(-ACTION_WIDTH, Math.min(0, dx)));
    }
  };

  const endGesture = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g || !g.horizontal) return;
    setOffset((current) => (current < -ACTION_WIDTH / 2 ? -ACTION_WIDTH : 0));
  };

  /** 内容层点击：若左滑已展开则先收起，否则放行给具体子元素 */
  const handleContentClick = () => {
    if (offset !== 0) {
      setOffset(0);
    }
  };

  const displayName = displaySchemeName(name);
  const swiped = offset !== 0;

  return (
    <div
      className={`${styles.card} ${swiped ? styles.swiped : ''}`}
      data-testid="scheme-card"
      data-swiped={swiped ? 'true' : 'false'}
    >
      <div
        className={styles.swipeWrap}
        data-testid="scheme-swipe-wrap"
        style={{ touchAction: 'pan-y' }}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) startGesture(t.clientX, t.clientY);
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (t) moveGesture(t.clientX, t.clientY);
        }}
        onTouchEnd={endGesture}
        onMouseDown={(e) => startGesture(e.clientX, e.clientY)}
        onMouseMove={(e) => moveGesture(e.clientX, e.clientY)}
        onMouseUp={endGesture}
        onMouseLeave={endGesture}
      >
        {/* 左滑露出的操作按钮（默认藏在右侧，不占布局宽度） */}
        <div className={styles.actions} data-testid="scheme-actions">
          {onEdit && (
            <button
              type="button"
              className={`${styles.action} ${styles.editAction}`}
              onClick={onEdit}
              data-testid="scheme-edit"
            >
              编辑
            </button>
          )}
          {onCopy && (
            <button
              type="button"
              className={`${styles.action} ${styles.copyAction}`}
              onClick={onCopy}
              data-testid="scheme-copy"
            >
              复制
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              className={`${styles.action} ${styles.deleteAction}`}
              onClick={onDelete}
              data-testid="scheme-delete"
            >
              删除
            </button>
          )}
        </div>

        <div
          className={styles.content}
          style={{ transform: `translateX(${offset}px)` }}
          onClick={handleContentClick}
          data-testid="scheme-content"
        >
          <div
            className={styles.colorRow}
            onClick={(e) => {
              e.stopPropagation();
              if (offset !== 0) {
                setOffset(0);
                return;
              }
              onPreview?.();
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onPreview?.();
            }}
            title="点击看全屏预览"
            data-testid="scheme-color-row"
          >
            <SchemeThumb colors={colors} testId="scheme-thumb-bars" />
          </div>

          <div
            className={styles.name}
            title={displayName}
            onClick={(e) => {
              e.stopPropagation();
              if (offset !== 0) {
                setOffset(0);
                return;
              }
              onOpen?.();
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onOpen?.();
            }}
            data-testid="scheme-name"
          >
            {displayName}
          </div>
        </div>
      </div>
    </div>
  );
}

export default SchemeCard;
