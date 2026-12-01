import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { ColorScheme } from '../types';
import { useApp } from '../hooks/useApp';
import { buildColorMap } from '../utils/color';
import PoloSweaterSVG from '../components/PoloSweaterSVG';
import ImageViewer from '../components/ImageViewer';
import styles from './SchemeCompare.module.css';

export function SchemeCompare() {
  const { leftId, rightId } = useParams();
  const navigate = useNavigate();
  const { colors, styles: styleDefs, schemes } = useApp();

  const colorMap = useMemo(() => buildColorMap(colors), [colors]);

  const left = schemes.find((s) => s.schemeId === leftId);
  const right = schemes.find((s) => s.schemeId === rightId);

  const leftStyle = left ? styleDefs.find((s) => s.styleId === left.styleId) : undefined;
  const rightStyle = right ? styleDefs.find((s) => s.styleId === right.styleId) : undefined;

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

  /** 列出两个方案在每个色块上的色差，便于文字对比 */
  const diffRows = useMemo(() => {
    if (!leftStyle || !left || !right) return [];
    const seen = new Set<string>();
    const rows: { name: string; left: string; right: string; same: boolean }[] = [];
    for (const b of leftStyle.blocks) {
      if (seen.has(b.blockId)) continue;
      seen.add(b.blockId);
      const lc = left.assignments[b.blockId];
      const rc = right.assignments[b.blockId];
      const lh = lc ? colors.find((c) => c.id === lc)?.hex ?? '—' : '—';
      const rh = rc ? colors.find((c) => c.id === rc)?.hex ?? '—' : '—';
      rows.push({ name: b.blockName, left: lh, right: rh, same: lh === rh });
    }
    return rows;
  }, [leftStyle, left, right, colors]);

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

  /** 渲染一个方案的大图（可点击放大） */
  const renderSide = (scheme: ColorScheme, idx: number) => {
    const styleDef = idx === 0 ? leftStyle : rightStyle;
    return (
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
          {styleDef && (
            <PoloSweaterSVG
              style={styleDef}
              assignments={scheme.assignments}
              colorMap={colorMap}
              showBadges={false}
            />
          )}
        </div>
        {!immersive && (
          <button
            type="button"
            className={styles.editBtn}
            onClick={() => navigate(`/editor/${scheme.schemeId}/${scheme.styleId}`)}
          >
            编辑此方案
          </button>
        )}
      </div>
    );
  };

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
        {renderSide(left, 0)}
        {renderSide(right, 1)}
      </div>

      {!immersive && (
        <div className={styles.table}>
          <div className={styles.tableHead}>
            <span className={styles.th}>色块</span>
            <span className={styles.th}>{left.name}</span>
            <span className={styles.th}>{right.name}</span>
          </div>
          {diffRows.map((r) => (
            <div key={r.name} className={styles.tr}>
              <span className={styles.td}>{r.name}</span>
              <span className={`${styles.td} ${styles.mono}`}>{r.left}</span>
              <span className={`${styles.td} ${styles.mono}`}>{r.right}</span>
            </div>
          ))}
        </div>
      )}

      {/* 大图浏览 */}
      <ImageViewer open={viewerIdx !== null} onClose={() => setViewerIdx(null)}>
        {viewerIdx !== null && (() => {
          const scheme = viewerIdx === 0 ? left : right;
          const sDef = viewerIdx === 0 ? leftStyle : rightStyle;
          return sDef && (
            <PoloSweaterSVG
              style={sDef}
              assignments={scheme.assignments}
              colorMap={colorMap}
              showBadges={false}
              testId="polo-sweater-svg-large"
            />
          );
        })()}
      </ImageViewer>
    </div>
  );
}

export default SchemeCompare;