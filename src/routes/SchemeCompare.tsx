import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import { buildColorMap } from '../utils/color';
import PoloSweaterSVG from '../components/PoloSweaterSVG';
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

  return (
    <div className={styles.page} data-testid="scheme-compare-page">
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={() => navigate('/schemes')} aria-label="返回">
          ‹
        </button>
        <h1 className={styles.title}>并排对比</h1>
      </header>

      <div className={styles.compareGrid}>
        {[left, right].map((scheme, idx) => {
          const styleDef = idx === 0 ? leftStyle : rightStyle;
          return (
            <div key={scheme.schemeId} className={styles.side} data-testid={`compare-side-${idx}`}>
              <div className={styles.sideName} title={scheme.name}>
                {scheme.name}
              </div>
              <div className={styles.sideThumb}>
                {styleDef && (
                  <PoloSweaterSVG
                    style={styleDef}
                    assignments={scheme.assignments}
                    colorMap={colorMap}
                    showBadges={false}
                  />
                )}
              </div>
              <button
                type="button"
                className={styles.editBtn}
                onClick={() => navigate(`/editor/${scheme.schemeId}/${scheme.styleId}`)}
              >
                编辑此方案
              </button>
            </div>
          );
        })}
      </div>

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
    </div>
  );
}

export default SchemeCompare;
