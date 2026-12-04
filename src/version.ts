/**
 * 应用版本（与 public/sw.js 的 CACHE_NAME 同步维护）。
 *
 * 用途：
 *  - 设置页显示「当前版本号」，方便用户/支持人员核对手机上跑的是不是最新包；
 *  - SW 的缓存版本号写在 sw.js 里（CACHE_NAME = 'color-scheme-v11'），
 *    这里的 APP_VERSION 用同一个序号（v11），改版本时两处一起改。
 */
export const APP_VERSION = 'v11';
export const APP_VERSION_LABEL = '3.1.0';
