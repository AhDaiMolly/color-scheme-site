import { useMemo, useState } from 'react';
import type { ColorItem, HueGroup, LightnessGroup } from '../types';
import { useApp } from '../hooks/useApp';
import { filterColors } from '../utils/color';
import SearchBar from '../components/SearchBar';
import FilterBar from '../components/FilterBar';
import ColorGrid from '../components/ColorGrid';
import ColorDetail from '../components/ColorDetail';
import styles from './ColorLibrary.module.css';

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

  return (
    <div className={styles.page} data-testid="color-library-page">
      <header className={styles.header}>
        <h1 className={styles.title}>色彩库</h1>
        <span className={styles.count} data-testid="color-total">
          共 {colors.length} 色 · 当前 {filtered.length}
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
        <ColorGrid colors={filtered} onSelect={setDetail} />
      </div>

      <ColorDetail color={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

export default ColorLibrary;
