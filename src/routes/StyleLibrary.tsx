import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import { buildColorMap } from '../utils/color';
import PoloSweaterSVG from '../components/PoloSweaterSVG';
import styles from './StyleLibrary.module.css';

export function StyleLibrary() {
  const { styles: styleDefs, colors } = useApp();
  const navigate = useNavigate();
  const colorMap = useMemo(() => buildColorMap(colors), [colors]);

  return (
    <div className={styles.page} data-testid="style-library-page">
      <header className={styles.header}>
        <h1 className={styles.title}>样式库</h1>
        <span className={styles.count}>本期 {styleDefs.length} 个样式</span>
      </header>

      <div className={styles.list}>
        {styleDefs.map((s) => (
          <button
            key={s.styleId}
            type="button"
            className={styles.card}
            onClick={() => navigate(`/editor/new/${s.styleId}`)}
            data-testid={`style-card-${s.styleId}`}
          >
            <div className={styles.thumb}>
              <PoloSweaterSVG
                style={s}
                assignments={{}}
                colorMap={colorMap}
                showBadges={false}
              />
            </div>
            <div className={styles.info}>
              <div className={styles.name}>{s.name}</div>
              <div className={styles.blocks}>
                {Array.from(
                  new Map(s.blocks.map((b) => [b.blockId, b])).values(),
                ).map((b) => (
                  <span key={b.blockId} className={styles.blockTag}>
                    {b.blockName}
                    {b.required ? '' : '（可选）'}
                  </span>
                ))}
              </div>
              <div className={styles.cta}>点击开始配色 →</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export default StyleLibrary;
