import { useState } from 'react';
import type { ColorItem } from '../../types';
import { HUE_GROUP_LABELS, LIGHTNESS_LABELS } from '../../types';
import styles from './ColorDetail.module.css';

export interface ColorDetailProps {
  color: ColorItem | null;
  onClose: () => void;
}

export function ColorDetail({ color, onClose }: ColorDetailProps) {
  const [copied, setCopied] = useState(false);

  if (!color) return null;

  const hexWithHash = `#${color.hex}`;

  const copyHex = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(hexWithHash);
      } else {
        // 降级：execCommand
        const ta = document.createElement('textarea');
        ta.value = hexWithHash;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose} data-testid="color-detail-overlay">
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        <button type="button" className={styles.close} onClick={onClose} aria-label="关闭">
          ✕
        </button>

        <div
          className={styles.bigSwatch}
          style={{ backgroundColor: hexWithHash }}
          data-testid="color-detail-swatch"
        />

        <div className={styles.info}>
          <div className={styles.name} data-testid="color-detail-name">
            {color.name}
          </div>
          <div className={styles.hex} data-testid="color-detail-hex">
            {hexWithHash}
          </div>
          <div className={styles.tags}>
            <span className={styles.tag}>{HUE_GROUP_LABELS[color.hueGroup]}</span>
            <span className={styles.tag}>{LIGHTNESS_LABELS[color.lightnessGroup]}</span>
          </div>
          <button
            type="button"
            className={styles.copyBtn}
            onClick={copyHex}
            data-testid="color-detail-copy"
          >
            {copied ? '已复制 ✓' : '复制 HEX'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ColorDetail;
