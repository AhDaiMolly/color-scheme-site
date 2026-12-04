import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { ColorScheme } from '../types';
import { useApp } from '../hooks/useApp';
import { resolveColorItems } from '../utils/color';
import { colorNumber } from '../utils/scheme';
import SchemePreview from '../components/SchemePreview';
import ImageViewer from '../components/ImageViewer';
import styles from './SchemeCompare.module.css';

export function SchemeCompare() {
  const { leftId, rightId } = useParams();
  const navigate = useNavigate();
  const { colors, schemes } = useApp();

  const left = schemes.find((s) => s.schemeId === leftId);
  const right = schemes.find((s) => s.schemeId === rightId);

  const leftColors = useMemo(
    () => (left ? resolveColorItems(colors, left.colors) : []),
    [left, colors],
  );
  const rightColors = useMemo(
    () => (right ? resolveColorItems(colors, right.colors) : []),
    [right, colors],
  );

  /** 横屏沉浸对比模式 */
  const [landscape, setLandscape] = useState(false);
  const [immersive, setImmersive] = useState(false);
  /** 大图浏览 */
  const [viewerIdx, setViewerIdx] = useState<number | null>(null);

  useEffect(() => {
    // 老旧 WebView 可能没有 matchMedia，做降级保护
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(orientation: landscape) and (min-height: 320px)');
    const update = () => {
      const isLandscape = mq.matches;
      setLandscape(isLandscape);
      // 横屏时自动进入沉浸对比模式
      setImmersive(isLandscape);
    };
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  /** 沉浸模式需要撑满全屏并隐藏底部导航：用 body class 与全局 CSS 联动 */
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('immersive-mode', immersive);
    return () => document.body.classList.remove('immersive-mode');
  }, [immersive]);

  /** 按色位逐个对比两个方案的配色（色位 1 = 主色） */
  const diffRows = useMemo(() => {
    const max = Math.max(leftColors.length, rightColors.length);
    const rows: {
      index: number;
      role: string;
      left: string;
      right: string;
      same: boolean;
    }[] = [];
    for (let i = 0; i < max; i += 1) {
      const l = leftColors[i];
      const r = rightColors[i];
      const lh = l ? `#${l.hex}` : '—';
      const rh = r ? `#${r.hex}` : '—';
      rows.push({
        index: i,
        role: i === 0 ? '主色' : `辅色 ${i}`,
        left: l ? `${colorNumber(l.id)} · ${l.name} ${lh}` : '—',
        right: r ? `${colorNumber(r.id)} · ${r.name} ${rh}` : '—',
        same: Boolean(l && r && l.hex === r.hex),
      });
    }
    return rows;
  }, [leftColors, rightColors]);

  if (!left || !right) {
    return (
      <div className={styles.page} data-testid="scheme-compare-page">
        <div className={styles.empty}>方案不存在或已删除</div>
        <button type="button" className={styles.backBtn} onClick={() => navigate('/schemes')}>
          返回方案列表
        </button>
      </div>
    );
  }

  /** 渲染一个方案的预览（可点击放大） */
  const renderSide = (scheme: ColorScheme, items: typeof leftColors, idx: number) => (
    <div
      key={scheme.schemeId}
      className={styles.side}
      data-testid={`compare-side-${idx}`}
      data-landscape={immersive ? 'true' : undefined}
    >
      {!immersive && (
        <div className={styles.sideName} title={scheme.name}>
          {scheme.name}
        </div>
      )}
      <div
        className={styles.sideThumb}
        onClick={() => setViewerIdx(idx)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter') setViewerIdx(idx); }}
        title="点击看大图"
        data-testid="compare-side-thumb"
        data-landscape={immersive ? 'true' : undefined}
      >
        <SchemePreview colors={items} showLabels={false} testId={`compare-preview-${idx}`} />
      </div>
      {!immersive && (
        <button
          type="button"
          className={styles.editBtn}
          onClick={() => navigate(`/editor/${scheme.schemeId}`)}
        >
          编辑此方案
        </button>
      )}
    </div>
  );

  return (
    <div
      className={`${styles.page} ${immersive ? styles.pageImmersive : ''}`}
      data-testid="scheme-compare-page"
      data-immersive={immersive ? 'true' : undefined}
    >
      {!immersive && (
        <header className={styles.header}>
          <button type="button" className={styles.back} onClick={() => navigate('/schemes')} aria-label="返回">
            ‹
          </button>
          <h1 className={styles.title}>并排对比</h1>
        </header>
      )}

      {immersive && (
        <button
          type="button"
          className={styles.immersiveExit}
          onClick={() => setImmersive(false)}
          data-testid="immersive-exit"
          aria-label="退出横屏对比"
        >
          ✕ 退出横屏对比
        </button>
      )}

      {!immersive && landscape && (
        <div className={styles.landscapeHint}>
          <button
            type="button"
            className={styles.landscapeBtn}
            onClick={() => setImmersive(true)}
            data-testid="landscape-enter"
          >
            ↻ 横屏全屏对比
          </button>
        </div>
      )}

      <div className={`${styles.compareGrid} ${immersive ? styles.compareGridImmersive : ''}`}>
        {renderSide(left, leftColors, 0)}
        {renderSide(right, rightColors, 1)}
      </div>

      {!immersive && (
        <div className={styles.table}>
          <div className={styles.tableHead}>
            <span className={styles.th}>色位</span>
            <span className={styles.th}>{left.name}</span>
            <span className={styles.th}>{right.name}</span>
          </div>
          {diffRows.map((r) => (
            <div key={r.index} className={styles.tr} data-testid={`compare-row-${r.index}`}>
              <span className={styles.td}>{r.role}</span>
              <span className={`${styles.td} ${styles.mono}`}>{r.left}</span>
              <span className={`${styles.td} ${styles.mono}`}>{r.right}</span>
            </div>
          ))}
        </div>
      )}

      {/* 大图浏览 */}
      <ImageViewer open={viewerIdx !== null} onClose={() => setViewerIdx(null)}>
        {viewerIdx !== null && (
          <div className={styles.largePreview}>
            <SchemePreview
              colors={viewerIdx === 0 ? leftColors : rightColors}
              testId="compare-preview-large"
            />
          </div>
        )}
      </ImageViewer>
    </div>
  );
}

export default SchemeCompare;
