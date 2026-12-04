import { describe, it, expect } from 'vitest';
import { mergeSchemes } from './sync';
import type { ColorScheme } from '../types';

function make(id: string, updatedAt: string): ColorScheme {
  return {
    schemeId: id,
    name: id,
    colors: ['color_001', 'color_002'],
    instances: [],
    schemaVersion: 2,
    createdAt: '2026-11-27T10:00:00.000Z',
    updatedAt,
    notes: '',
  };
}

describe('冲突合并（架构方案 §4）', () => {
  it('保留两端所有方案', () => {
    const merged = mergeSchemes([make('a', '2026-11-27T10:00:00.000Z')], [make('b', '2026-11-27T11:00:00.000Z')]);
    expect(merged.map((s) => s.schemeId).sort()).toEqual(['a', 'b']);
  });

  it('重复 schemeId 以远端为准', () => {
    const merged = mergeSchemes(
      [make('same', '2026-11-27T10:00:00.000Z')],
      [make('same', '2026-11-27T12:00:00.000Z')],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].updatedAt).toBe('2026-11-27T12:00:00.000Z');
  });

  it('结果按 updatedAt 倒序', () => {
    const merged = mergeSchemes(
      [make('old', '2026-11-27T09:00:00.000Z')],
      [make('new', '2026-11-27T12:00:00.000Z')],
    );
    expect(merged[0].schemeId).toBe('new');
  });
});
