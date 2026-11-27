import { useEffect, useState } from 'react';
import rawColors from '../data/colors.json';
import rawStyles from '../data/styles.json';
import type { ColorItem, StyleDefinition } from '../types';

/** 预置色彩库（构建时内联进 bundle，不从数据仓运行时 fetch） */
export function useColors(): ColorItem[] {
  return rawColors as ColorItem[];
}

/** 预置样式库（构建时内联） */
export function useStyles(): StyleDefinition[] {
  return rawStyles as StyleDefinition[];
}
