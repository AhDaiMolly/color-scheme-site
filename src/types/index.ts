// ===== 类型定义 =====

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

/**
 * 方案实例图。
 * 图片实体存放在数据仓 data/instances/<schemeId>/<序号>.jpg，
 * schemes.json 只存相对路径。
 */
export interface SchemeInstance {
  /** 数据仓内相对路径，例如 data/instances/scheme_xxx/1.jpg */
  path: string;
  /** 上传时间（ISO8601） */
  uploadedAt: string;
  /** 用户侧原始文件名，便于辨认 */
  name?: string;
}

/** 配色方案（schema v2：有序色块组合 + 实例图） */
export interface ColorScheme {
  schemeId: string;
  name: string;
  /** 有序色块 id 列表，2~5 个；colors[0] 为主色 */
  colors: string[];
  /** 方案实例图（可多张） */
  instances: SchemeInstance[];
  notes: string;
  createdAt: string;
  updatedAt: string;
  /** 数据模型版本号 */
  schemaVersion: number;
}

/** 当前数据模型版本 */
export const SCHEMA_VERSION = 2;

/** 方案最少色块数 */
export const MIN_SCHEME_COLORS = 2;

/** 方案最多色块数 */
export const MAX_SCHEME_COLORS = 5;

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
