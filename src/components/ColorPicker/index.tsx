import { useMemo, useState } from 'react';
import type { ColorItem, HueGroup, LightnessGroup } from '../../types';
import { filterColors } from '../../utils/color';
import SearchBar from '../SearchBar';
import FilterBar from '../FilterBar';
import ColorGrid from '../ColorGrid';
import styles from './ColorPicker.module.css';

export interface ColorPickerProps {
  open: boolean;
  title: string;
  colors: ColorItem[];
  currentColorId: string | null;
  onPick: (color: ColorItem) => void;
  onClose: () => void;
}

export function ColorPicker({
  open,
  title,
  colors,
  currentColorId,
  onPick,
  onClose,
}: ColorPickerProps) {
  const [query, setQuery] = useState('');
  const [hue, setHue] = useState<HueGroup | 'all'>('all');
  const [lightness, setLightness] = useState<LightnessGroup | 'all'>('all');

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

  if (!open) return null;

  return (
    <div className={styles.overlay} onClick={onClose} data-testid="color-picker-overlay">
      <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
        <div className={styles.handle} />
        <div className={styles.header}>
          <span className={styles.title} data-testid="color-picker-title">
            {title}
          </span>
          <button type="button" className={styles.close} onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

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
          <ColorGrid
            colors={filtered}
            onSelect={onPick}
            selectedColorId={currentColorId}
            emptyText="没有匹配的色卡，换个关键词试试"
          />
        </div>
      </div>
    </div>
  );
}

export default ColorPicker;
