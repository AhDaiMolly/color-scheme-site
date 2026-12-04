import { useEffect, useCallback } from 'react';
import styles from './ImageViewer.module.css';

export interface ImageViewerProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /**
   * 全屏铺满模式（v11）：内容占满整个视口，不留边距 / 圆角 / 黑色留白。
   * 方案预览（编辑页与详情页）统一用它，保证两处预览完全一致。
   */
  fullBleed?: boolean;
}

export function ImageViewer({ open, onClose, children, fullBleed = false }: ImageViewerProps) {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    },
    [onClose],
  );

  useEffect(() => {
    if (open) {
      document.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [open, handleKeyDown]);

  /** 全屏预览时隐藏底部导航，让预览真正占满整个视口 */
  useEffect(() => {
    if (!open || !fullBleed) return;
    document.body.classList.add('preview-fullscreen');
    return () => document.body.classList.remove('preview-fullscreen');
  }, [open, fullBleed]);

  if (!open) return null;

  return (
    <div
      className={`${styles.overlay} ${fullBleed ? styles.overlayFullBleed : ''}`}
      onClick={onClose}
      data-testid="image-viewer-overlay"
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        className={styles.closeBtn}
        onClick={onClose}
        aria-label="关闭大图"
        data-testid="image-viewer-close"
      >
        ✕
      </button>
      <div
        className={`${styles.content} ${fullBleed ? styles.contentFullBleed : ''}`}
        onClick={(e) => e.stopPropagation()}
        data-testid="image-viewer-content"
      >
        {children}
      </div>
    </div>
  );
}

export default ImageViewer;
