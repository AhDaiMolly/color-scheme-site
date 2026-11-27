// ===== 类型定义（与架构方案 §3.1 一致）=====

export type HueGroup =
  | 'red' | 'orange' | 'yellow' | 'green' | 'cyan'
  | 'blue' | 'purple' | 'pink' | 'brown' | 'gray' | 'neutral';

export type LightnessGroup = 'light' | 'medium' | 'dark';

/** 色彩条目 */
export interface ColorItem {
  id: string;
  name: string;
  hex: string;              // 6位大写HEX，不含#前缀
  hueGroup: HueGroup;
  lightnessGroup: LightnessGroup;
  isCustom: boolean;
}

/** 色块定义 */
export interface StyleBlock {
  blockId: string;
  blockName: string;
  required: boolean;
  svgPathId: string;
  defaultColorId?: string;
}

/** 样式定义 */
export interface StyleDefinition {
  styleId: string;
  name: string;
  blocks: StyleBlock[];
  defaultViewBox: string;
}

/** 色块-颜色映射 */
export interface Assignments {
  [blockId: string]: string | null;
}

/** 配色方案 */
export interface ColorScheme {
  schemeId: string;
  name: string;
  styleId: string;
  assignments: Assignments;
  createdAt: string;
  updatedAt: string;
  notes: string;
}

/** GitHub Contents API GET 响应 */
export interface GitHubFileResponse {
  sha: string;
  content: string;
  encoding: 'base64';
}

/** 同步状态机 */
export type SyncStatus =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'ready'; version: 'local' | 'remote' | 'synced' }
  | { phase: 'error'; message: string }
  | { phase: 'conflict'; localData: ColorScheme[]; remoteData: ColorScheme[] };

/** App 全局状态 */
export interface AppState {
  colors: ColorItem[];
  styles: StyleDefinition[];
  schemes: ColorScheme[];
  syncStatus: SyncStatus;
  selectedSchemeIds: string[];
}

export const HUE_GROUP_LABELS: Record<HueGroup, string> = {
  red: '红',
  orange: '橙',
  yellow: '黄',
  green: '绿',
  cyan: '青',
  blue: '蓝',
  purple: '紫',
  pink: '粉',
  brown: '棕',
  gray: '灰',
  neutral: '黑白',
};

export const LIGHTNESS_LABELS: Record<LightnessGroup, string> = {
  light: '高明度',
  medium: '中明度',
  dark: '低明度',
};

export const ALL_HUE_GROUPS: HueGroup[] = [
  'red', 'orange', 'yellow', 'green', 'cyan',
  'blue', 'purple', 'pink', 'brown', 'gray', 'neutral',
];