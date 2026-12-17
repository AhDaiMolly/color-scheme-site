import { useMemo, useState } from 'react';
import type { ColorItem, HueGroup, LightnessGroup } from '../types';
import { useApp } from '../hooks/useApp';
import { filterColors, isHexQuery, nearestColors, normalizeHex } from '../utils/color';
import SearchBar from '../components/SearchBar';
import FilterBar from '../components/FilterBar';
import ColorGrid from '../components/ColorGrid';
import ColorCard from '../components/ColorCard';
import ColorDetail from '../components/ColorDetail';
import styles from './ColorLibrary.module.css';

/** 相近色兜底：最多展示 5 张 */
const NEAR_COUNT = 5;

export function ColorLibrary() {
  const { colors } = useApp();
  const [query, setQuery] = useState('');
  const [hue, setHue] = useState<HueGroup | 'all'>('all');
  const [lightness, setLightness] = useState<LightnessGroup | 'all'>('all');
  const [detail, setDetail] = useState<ColorItem | null>(null);

  const counts = useMemo(() => {
    const hueCounts: Record<string, number> = {};
    const lightnessCounts: Record<string, number> = {};
    for (const c of colors) {
      hueCounts[c.hueGroup] = (hueCounts[c.hueGroup] ?? 0) + 1;
      lightnessCounts[c.lightnessGroup] = (lightnessCounts[c.lightnessGroup] ?? 0) + 1;
    }
    return { hue: hueCounts, lightness: lightnessCounts, total: colors.length };
  }, [colors]);

  const filtered = useMemo(
    () => filterColors(colors, query, hue, lightness),
    [colors, query, hue, lightness],
  );

  /**
   * v14 · HEX 相近色兜底（治本）
   * ------------------------------------------------------------------
   * 用户输入一个 6 位 HEX（带不带 # 都识别）且全库没有精确命中时，
   * 不再只给一个干巴巴的空态，而是直接排出「最接近的颜色」。
   * 距离口径 = utils/color.ts 的 weightedDistance（0.299/0.587/0.114 加权欧氏距离），
   * 与 scripts/analyze-density.mjs 的感知密度排查完全一致。
   *
   * 有精确命中时行为不变（仍走正常筛选结果，不展示兜底面板）。
   */
  const hexQuery = useMemo(
    () => (isHexQuery(query) ? normalizeHex(query) : null),
    [query],
  );
  const hasExactHit = useMemo(
    () => (hexQuery ? colors.some((c) => normalizeHex(c.hex) === hexQuery) : false),
    [colors, hexQuery],
  );
  const showNearFallback = !!hexQuery && !hasExactHit;
  const nearList = useMemo(
    () => (showNearFallback ? nearestColors(colors, hexQuery as string, NEAR_COUNT) : []),
    [colors, hexQuery, showNearFallback],
  );

  return (
    <div className={styles.page} data-testid="color-library-page">
      <header className={styles.header}>
        <h1 className={styles.title}>色彩库</h1>
        <span className={styles.count} data-testid="color-total">
          共 {colors.length} 色 ·{' '}
          {showNearFallback ? `相近 ${nearList.length}` : `当前 ${filtered.length}`}
        </span>
      </header>

      <div className={styles.controls}>
        <SearchBar value={query} onChange={setQuery} />
        <FilterBar
          hue={hue}
          lightness={lightness}
          onHueChange={setHue}
          onLightnessChange={setLightness}
          counts={counts}
        />
      </div>

      <div className={styles.list}>
        {showNearFallback ? (
          <section className={styles.near} data-testid="color-near-fallback">
            <p className={styles.nearHint} data-testid="color-near-hint">
              没有该色号，以下是最接近的颜色
            </p>
            <p className={styles.nearMeta}>
              查询色号 <code data-testid="color-near-query">#{hexQuery}</code>
              <span className={styles.nearScope}>
                · 在全部 {colors.length} 色中按感知距离排序
              </span>
            </p>
            <div className={styles.nearGrid} data-testid="color-near-grid">
              {nearList.map(({ color, distance }) => (
                <div
                  key={color.id}
                  className={styles.nearItem}
                  data-testid={`color-near-item-${color.id}`}
                >
                  <ColorCard color={color} onClick={setDetail} />
                  <span
                    className={styles.nearDistance}
                    data-testid={`color-near-distance-${color.id}`}
                  >
                    距离 {distance.toFixed(1)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <ColorGrid colors={filtered} onSelect={setDetail} />
        )}
      </div>

      <ColorDetail color={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

export default ColorLibrary;
