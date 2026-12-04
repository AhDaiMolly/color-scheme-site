import rawColors from '../data/colors.json';
import type { ColorItem } from '../types';

/** 预置色彩库（构建时内联进 bundle，不从数据仓运行时 fetch） */
export function useColors(): ColorItem[] {
  return rawColors as ColorItem[];
}
