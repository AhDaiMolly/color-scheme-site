import { useEffect, useCallback } from 'react';
import styles from './ImageViewer.module.css';

export interface ImageViewerProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export function ImageViewer({ open, onClose, children }: ImageViewerProps) {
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

  if (!open) return null;

  return (
    <div
      className={styles.overlay}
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
        className={styles.content}
        onClick={(e) => e.stopPropagation()}
        data-testid="image-viewer-content"
      >
        {children}
      </div>
    </div>
  );
}

export default ImageViewer;