import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Assignments, StyleDefinition } from '../../types';
import { resolveBlockColorId } from '../../utils/color';
import regionsData from '../../data/poloRegions.json';
import styles from './PoloSweaterSVG.module.css';

/**
 * polo 领卫衣：**Canvas 2D 合成换色**（WebKit 安全方案）。
 *
 * 为什么换掉上一版
 * ----------------
 * 上一版用「background-blend-mode: multiply + mask-image + clip-path」堆合成，
 * 在桌面 Chromium 上正常，但在手机上不可靠（这套组合依赖各引擎对混合/遮罩的
 * 实现细节）。本版只用 Canvas 2D —— iOS Safari 10 起就稳定支持
 * `globalCompositeOperation`，不依赖任何 CSS 混合 / 遮罩 / 裁形。
 *
 * 合成流程（每片裁片 → 透明图层 → 舞台）
 * --------------------------------------
 *   1. 离屏 canvas 先 fillRect(用户选色)
 *   2. globalCompositeOperation = 'multiply'，把**明暗贴图**（_shade.png）画上去
 *        ⇒ 选色 × 真实布面明暗（褶皱、受光面都保留）
 *        ※ 必须是 A=255 的不透明明暗贴图：源 alpha 参与 multiply 会把颜色冲淡
 *   3. globalCompositeOperation = 'destination-in'，把**软蒙版**（_mask.png）画一次
 *        ⇒ 用它的 alpha 裁出裁片形状（泊松软蒙版，Σα=1）
 *   4. 把离屏结果以 'lighter' 叠加到**透明图层**上
 *        ※ 顺序 source-over 会让覆盖率 1−Π(1−αᵣ)<1 ⇒ 浅灰舞台底从接缝漏出
 *          ⇒ 每条接缝出现 1px 白线（用户两次看到的「描边」）
 *        ※ 'lighter' 加法叠加 + Σα=1 ⇒ 接缝处不漏底、也不过曝
 *   5. 图层以 source-over 合成到舞台 canvas（舞台底色为浅灰）
 *
 * 自检与降级
 * ----------
 * 合成完成后用 getImageData 抽样各裁片的 probe 点：
 *   - 采样点必须是「不透明 + 与选色同色相」
 *   - multiply 后必然是「选色的同名色系、被明暗压暗」，所以允许亮度差异，
 *     但要求色相偏差在容差内
 * 任一片不合格 ⇒ 判定 canvas 路径不可用 ⇒ 整幅降级为「纯色平铺填充」
 * （按裁片蒙版填纯色，无明暗），保证 App 仍然可用，并把引擎状态暴露给设置页。
 *
 * 样式图约定
 * ----------
 * 「先浅灰底 + 各片裁片」的图上**不画任何描边/轮廓线**（用户两次否掉描边）。
 * 选中反馈只靠色块列表行高亮；点击命中靠一层完全透明的 SVG 路径热区。
 *
 * 数据契约不变：仍是 5 个逻辑色块（collar / body / sleeve / hem_rib / cuff_rib），
 * 已保存的配色方案（只存 blockId + colorId）完全不受影响。
 */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RegionEntry {
  id: string;
  blockId: string;
  svgPathId: string;
  bbox: Box;
  /** 画布坐标系下的区域轮廓（点击热区用） */
  contour: string;
  /** 泊松软蒙版（相对 public/）：RGB=255，A=软蒙版 alpha（destination-in 用） */
  tex: string;
  /** 泊松明暗贴图（相对 public/）：RGB=明暗系数，A=255 不透明（multiply 用） */
  texShade: string;
  /** 贴图在画布里的位置与尺寸 */
  texBox: Box;
  /** 裁片本色（未指派颜色、或降级为纯色时的回退色） */
  defaultColor: string;
  tone: { lo: number; ref: number; model: string };
  /** 自检取样点（画布绝对坐标，取区域内离边界最远处） */
  probe: { x: number; y: number };
}

interface PoloRegionManifest {
  canvas: { w: number; h: number };
  regions: RegionEntry[];
  source: string;
  render: {
    mode: string;
    engine: string;
    note: string;
    stageBackground: string;
    overlapPx: number;
    shrinkPx: number;
    darkCap: number;
  };
}

const manifest = regionsData as unknown as PoloRegionManifest;
const CANVAS_W = manifest.canvas.w;
const CANVAS_H = manifest.canvas.h;

/** 预览底色：干净浅灰，让衣服突出（不用实拍图里的深灰桌面） */
export const STAGE_BG = manifest.render.stageBackground;

/** 各区域的叠放顺序（视觉 z-order）：袖子 → 衣身 → 下摆 → 袖口 → 领子 → 门襟 */
const REGION_PAINT_ORDER: string[] = [
  'sleeve_left',
  'sleeve_right',
  'body',
  'hem',
  'cuff_left',
  'cuff_right',
  'collar',
  'placket',
];

/** 兼容旧代码：svgPathId → 区域轮廓路径 */
export const SVG_PATH_MAP: Record<string, string> = Object.fromEntries(
  manifest.regions.map((r) => [r.svgPathId, r.contour]),
);

export const SVG_PAINT_ORDER: string[] = REGION_PAINT_ORDER.map(
  (id) => manifest.regions.find((r) => r.id === id)?.svgPathId ?? id,
);

/** 各色块「必选」提示徽标位置（画布绝对坐标） */
const REQUIRED_BADGE_POS: Record<string, { x: number; y: number }> = {
  collar: { x: 505, y: 138 },
  body: { x: 560, y: 640 },
  sleeve: { x: 150, y: 300 },
  hem_rib: { x: 420, y: 890 },
  cuff_rib: { x: 330, y: 600 },
};

const ASSET_BASE = (import.meta.env?.BASE_URL || '/').replace(/\/*$/, '/');
function assetUrl(file: string): string {
  return `${ASSET_BASE}${file}`;
}

/** 渲染引擎状态（设置页展示，便于诊断真机问题） */
export type RenderEngine = 'canvas' | 'flat' | 'pending';
export const RENDER_ENGINE_EVENT = 'polo-render-engine';

export interface RenderEngineDetail {
  engine: RenderEngine;
  /** 自检失败原因（降级时给出，便于排查） */
  reason?: string;
}

/** 把引擎状态广播出去：同一次渲染里多个预览实例共用一个最新状态 */
let lastEngine: RenderEngineDetail = { engine: 'pending' };
const engineListeners = new Set<(d: RenderEngineDetail) => void>();

export function getRenderEngine(): RenderEngineDetail {
  return lastEngine;
}

function publishEngine(detail: RenderEngineDetail) {
  lastEngine = detail;
  engineListeners.forEach((fn) => {
    try {
      fn(detail);
    } catch {
      /* 监听者异常不影响渲染 */
    }
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<RenderEngineDetail>(RENDER_ENGINE_EVENT, { detail }));
  }
}

export function subscribeRenderEngine(fn: (d: RenderEngineDetail) => void): () => void {
  engineListeners.add(fn);
  return () => engineListeners.delete(fn);
}

export interface PoloSweaterSVGProps {
  style: StyleDefinition;
  assignments: Assignments;
  colorMap: Map<string, string>;
  selectedBlockId?: string | null;
  onBlockClick?: (blockId: string) => void;
  interactive?: boolean;
  showBadges?: boolean;
  className?: string;
  testId?: string;
}

/** hex → [r,g,b]；容错 #RGB / #RRGGBB */
function hexToRgb(hex: string): [number, number, number] | null {
  const h = hex.trim().replace(/^#/, '');
  if (h.length === 3) {
    const r = parseInt(h[0] + h[0], 16);
    const g = parseInt(h[1] + h[1], 16);
    const b = parseInt(h[2] + h[2], 16);
    return [r, g, b];
  }
  if (h.length !== 6) return null;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) return null;
  return [r, g, b];
}

/**
 * 自检：采样点像素是否「是所选颜色被压暗后的样子」。
 * multiply 只会把每个通道往下压（≤ 选色），所以判据是：
 *   不透明、且逐通道 0 <= px <= color + 少量容差、同时不能是纯黑（说明贴图丢了）
 */
function sampleMatches(
  data: Uint8ClampedArray,
  idx: number,
  color: [number, number, number],
  stage: [number, number, number],
): boolean {
  const a = data[idx + 3];
  if (a < 200) return false; // 该处没有画出东西 ⇒ 贴图/蒙版没生效
  const r = data[idx];
  const g = data[idx + 1];
  const b = data[idx + 2];
  // 与舞台底色一致 ⇒ 该处根本没被裁片覆盖（贴图没加载成功）
  if (Math.abs(r - stage[0]) <= 2 && Math.abs(g - stage[1]) <= 2 && Math.abs(b - stage[2]) <= 2) {
    return false;
  }
  const tol = 12;
  const le = (v: number, c: number) => v <= c + tol;
  const sane = r + g + b > 18; // 不是死黑
  return sane && le(r, color[0]) && le(g, color[1]) && le(b, color[2]);
}

/**
 * 单张贴图的加载超时（毫秒）。
 *
 * 为什么必须有：合成要等齐 16 张贴图，任何一张请求挂起（弱网 / 连接被墙 / CDN 抽风）
 * 都会让 Promise 永远不 settle ⇒ 画布永久停在空舞台、引擎永远停在 'pending'。
 * 超时后走既有的「纯色平铺」降级路径：衣服照样可见，只是没有明暗质感，
 * 好过让用户盯着一块空白。
 */
export const IMAGE_LOAD_TIMEOUT_MS = 25000;

function loadImage(src: string, timeoutMs: number = IMAGE_LOAD_TIMEOUT_MS): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      img.onload = null;
      img.onerror = null;
      reject(new Error(`image-timeout:${src}`));
    }, timeoutMs);
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    img.onload = () => done(() => resolve(img));
    img.onerror = () => done(() => reject(new Error(`image load failed: ${src}`)));
    img.src = src;
  });
}

/**
 * 降级路径：按裁片蒙版填「纯色」（无明暗）。
 * 有贴图就借它的 alpha 裁形；没有贴图就用矢量轮廓兜底，保证每片都可见。
 */
function paintFlat(
  target: CanvasRenderingContext2D,
  region: RegionEntry,
  colorCss: string,
  img: HTMLImageElement | null,
  stage: string,
) {
  target.globalCompositeOperation = 'source-over';
  target.fillStyle = stage;

  if (img) {
    const box = region.texBox;
    const tmp = document.createElement('canvas');
    tmp.width = Math.max(1, Math.round(box.w));
    tmp.height = Math.max(1, Math.round(box.h));
    const tctx = tmp.getContext('2d');
    if (tctx) {
      tctx.fillStyle = colorCss;
      tctx.fillRect(0, 0, box.w, box.h);
      tctx.globalCompositeOperation = 'destination-in';
      tctx.drawImage(img, 0, 0, box.w, box.h);
      target.drawImage(tmp, box.x, box.y);
      return;
    }
  }

  const pts = parseContour(region.contour);
  if (pts.length >= 3) {
    target.fillStyle = colorCss;
    target.beginPath();
    pts.forEach(([x, y], i) => (i ? target.lineTo(x, y) : target.moveTo(x, y)));
    target.closePath();
    target.fill();
  } else {
    target.fillStyle = colorCss;
    target.fillRect(region.bbox.x, region.bbox.y, region.bbox.w, region.bbox.h);
  }
}

export function PoloSweaterSVG({
  style,
  assignments,
  colorMap,
  selectedBlockId = null,
  onBlockClick,
  interactive = false,
  showBadges = true,
  className,
  testId = 'polo-sweater-svg',
}: PoloSweaterSVGProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [engine, setEngine] = useState<RenderEngine>(lastEngine.engine);
  const [engineReason, setEngineReason] = useState<string | undefined>(lastEngine.reason);
  /**
   * 本实例是否正在等贴图（**局部状态**，不用全局引擎广播）——
   * 全局 lastEngine 是跨实例共享的，别处先渲染过会让新实例一上来就是 'canvas'，
   * 用它当「正在加载」判据会误判。首次贴图就绪后不再提示（避免改色时闪烁）。
   */
  const [loading, setLoading] = useState(false);
  const renderedOnceRef = useRef(false);
  /**
   * 本实例是否已经得出自己的渲染结论。
   *
   * 引擎状态是**全局广播**（同一页多个预览实例共用一份最新状态，供设置页诊断）。
   * 但广播会把别的实例的「成功」灌到本实例上 —— 如果本实例其实是超时降级了，
   * 状态会被改回 'canvas'，诊断信息就成了假话。
   * 所以：本实例一旦自己得出结论（canvas / flat），就不再采纳全局广播。
   */
  const settledRef = useRef(false);

  /** 逻辑 blockId → 已解析的颜色（hex 或 null=必选未填） */
  const resolved = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const block of style.blocks) {
      const colorId = resolveBlockColorId(block, assignments);
      map.set(block.blockId, colorId ? colorMap.get(colorId) ?? null : null);
    }
    return map;
  }, [style.blocks, assignments, colorMap]);

  const requiredBlocks = useMemo(() => {
    const set = new Set<string>();
    for (const b of style.blocks) if (b.required) set.add(b.blockId);
    return set;
  }, [style.blocks]);

  /** 按 z-order 排好的区域列表 */
  const orderedRegions = useMemo(() => {
    const byId = new Map(manifest.regions.map((r) => [r.id, r]));
    const ordered: RegionEntry[] = [];
    for (const id of REGION_PAINT_ORDER) {
      const r = byId.get(id);
      if (r) ordered.push(r);
    }
    for (const r of manifest.regions) if (!ordered.includes(r)) ordered.push(r);
    return ordered;
  }, []);

  /** 每片裁片的最终颜色（未指派 ⇒ 裁片本色） */
  const regionColors = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of orderedRegions) {
      const chosen = resolved.get(r.blockId) ?? null;
      m.set(r.id, chosen ?? r.defaultColor);
    }
    return m;
  }, [orderedRegions, resolved]);

  const draw = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      settledRef.current = true;
      setEngine('flat');
      setEngineReason('no-2d-context');
      publishEngine({ engine: 'flat', reason: 'no-2d-context' });
      return;
    }

    // 首次贴图加载期间给个提示；已渲染过一次就不再提示（改色时贴图命中缓存，很快）
    if (!renderedOnceRef.current) setLoading(true);

    // 设备像素比：限制在 2，避免大屏手机上过度绘制
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const pxW = Math.round(CANVAS_W * dpr);
    const pxH = Math.round(CANVAS_H * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const stage = hexToRgb(STAGE_BG) ?? [242, 243, 245];
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = STAGE_BG;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // 先把 8 张「明暗贴图」+ 8 张「软蒙版」全部加载完（任何一张失败 ⇒ 整体走降级）
    let shadeImages: HTMLImageElement[];
    let maskImages: HTMLImageElement[];
    try {
      [shadeImages, maskImages] = await Promise.all([
        Promise.all(orderedRegions.map((r) => loadImage(assetUrl(r.texShade)))),
        Promise.all(orderedRegions.map((r) => loadImage(assetUrl(r.tex)))),
      ]);
    } catch (err) {
      setLoading(false);
      ctx.fillStyle = STAGE_BG;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      for (const r of orderedRegions) {
        ctx.fillStyle = regionColors.get(r.id) ?? r.defaultColor;
        paintFlat(ctx, r, regionColors.get(r.id) ?? r.defaultColor, null, STAGE_BG);
      }
      const reason = err instanceof Error ? err.message : 'image-load-failed';
      settledRef.current = true;
      setEngine('flat');
      setEngineReason(reason);
      publishEngine({ engine: 'flat', reason });
      return;
    }

    // 离屏合成画布（逐片擦除重画）+ 透明图层（各片加法叠加）
    const off = document.createElement('canvas');
    off.width = pxW;
    off.height = pxH;
    const offCtx = off.getContext('2d');
    const layer = document.createElement('canvas');
    layer.width = pxW;
    layer.height = pxH;
    const layerCtx = layer.getContext('2d');

    if (offCtx && layerCtx) {
      layerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // 'lighter' = 预乘加法；配合构建期保证的 Σα=1 ⇒ 接缝不漏底、不过曝
      layerCtx.globalCompositeOperation = 'lighter';

      for (let i = 0; i < orderedRegions.length; i += 1) {
        const region = orderedRegions[i];
        const shadeImg = shadeImages[i];
        const maskImg = maskImages[i];
        const color = hexToRgb(regionColors.get(region.id) ?? region.defaultColor) ?? [255, 255, 255];
        const colorCss = `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
        const box = region.texBox;

        offCtx.setTransform(1, 0, 0, 1, 0, 0);
        offCtx.globalCompositeOperation = 'source-over';
        offCtx.clearRect(0, 0, pxW, pxH);
        offCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        // 1) 选色打底
        offCtx.fillStyle = colorCss;
        offCtx.fillRect(box.x, box.y, box.w, box.h);
        // 2) 乘上真实明暗（明暗贴图 A=255，multiply 不衰减颜色）
        offCtx.globalCompositeOperation = 'multiply';
        offCtx.drawImage(shadeImg, box.x, box.y, box.w, box.h);
        // 3) 用软蒙版 alpha 裁出裁片形状（泊松软蒙版）
        offCtx.globalCompositeOperation = 'destination-in';
        offCtx.drawImage(maskImg, box.x, box.y, box.w, box.h);
        offCtx.globalCompositeOperation = 'source-over';

        layerCtx.drawImage(off, 0, 0, CANVAS_W, CANVAS_H);
      }

      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(layer, 0, 0, CANVAS_W, CANVAS_H);
    } else {
      // 离屏画布都拿不到（极罕见）⇒ 直接平铺
      for (const r of orderedRegions) {
        const colorCss = regionColors.get(r.id) ?? r.defaultColor;
        ctx.fillStyle = colorCss;
        paintFlat(ctx, r, colorCss, null, STAGE_BG);
      }
    }

    // 像素自检：逐片采样 probe 点
    let fail: string | null = null;
    try {
      for (const r of orderedRegions) {
        const c = hexToRgb(regionColors.get(r.id) ?? r.defaultColor);
        if (!c) continue; // 解析不了的颜色跳过（不因数据问题误判引擎）
        const sx = Math.min(pxW - 1, Math.max(0, Math.round(r.probe.x * dpr)));
        const sy = Math.min(pxH - 1, Math.max(0, Math.round(r.probe.y * dpr)));
        const px = ctx.getImageData(sx, sy, 1, 1).data;
        if (!sampleMatches(px, 0, c, stage)) {
          fail = `probe-failed:${r.id}`;
          break;
        }
      }
    } catch (err) {
      fail = err instanceof Error ? err.message : 'getImageData-blocked';
    }

    setLoading(false);

    if (fail) {
      // 降级：整幅重画为纯色平铺（按裁片蒙版填纯色，不含明暗）
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = STAGE_BG;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      for (const r of orderedRegions) {
        ctx.fillStyle = regionColors.get(r.id) ?? r.defaultColor;
        paintFlat(ctx, r, regionColors.get(r.id) ?? r.defaultColor, maskImages[orderedRegions.indexOf(r)] ?? null, STAGE_BG);
      }
      setEngine('flat');
      setEngineReason(fail);
      publishEngine({ engine: 'flat', reason: fail });
    } else {
      settledRef.current = true;
      setEngine('canvas');
      setEngineReason(undefined);
      publishEngine({ engine: 'canvas' });
      renderedOnceRef.current = true;
    }

  }, [orderedRegions, regionColors]);

  useEffect(() => {
    void draw();
  }, [draw]);

  // 监听其他实例广播的引擎状态（本实例自己的 setState 也会触发，做去重）
  useEffect(() => {
    return subscribeRenderEngine((d) => {
      // 本实例已有结论 ⇒ 不采纳全局广播（避免被别的实例覆盖成假状态）
      if (settledRef.current) return;
      setEngine((prev) => (prev === d.engine ? prev : d.engine));
      setEngineReason(d.reason);
    });
  }, []);

  const handleClick = (blockId: string) => {
    if (!interactive || !onBlockClick) return;
    onBlockClick(blockId);
  };

  return (
    <div
      className={`${styles.stage} ${className ?? ''}`}
      style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}`, backgroundColor: STAGE_BG }}
      data-testid={testId}
      data-render-engine={engine}
      role="img"
      aria-label={`${style.name} 配色预览`}
    >
      {/* 唯一的视觉层：Canvas 2D 合成结果。样式图上不画任何描边/轮廓线。 */}
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        data-testid="polo-canvas"
        width={CANVAS_W}
        height={CANVAS_H}
        aria-hidden="true"
      />

      {/* 贴图加载中提示：慢网下不让舞台长时间空白（不遮挡裁片、无描边） */}
      {loading && (
        <div className={styles.loadingHint} data-testid="polo-loading-hint">
          正在加载面料贴图…
        </div>
      )}

      {/* 每片裁片的渲染元信息：供测试断言与诊断（不可见、无描边） */}
      {orderedRegions.map((region) => (
        <span
          key={region.id}
          hidden
          data-testid={`block-${region.svgPathId}`}
          data-svg-path-id={region.svgPathId}
          data-block-id={region.blockId}
          data-region-id={region.id}
          data-color={regionColors.get(region.id)}
          data-tex={region.tex}
          data-tex-box={`${region.texBox.x},${region.texBox.y},${region.texBox.w},${region.texBox.h}`}
          data-probe={`${region.probe.x},${region.probe.y}`}
          data-missing={resolved.get(region.blockId) ? undefined : 'true'}
        />
      ))}

      {/* 点击命中层：完全透明的 SVG 路径，无描边、无填充色 */}
      <svg
        className={styles.overlay}
        viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
        preserveAspectRatio="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden={!interactive}
      >
        {orderedRegions.map((region) => (
          <path
            key={`hit-${region.id}`}
            d={region.contour}
            fill="transparent"
            stroke="none"
            className={interactive ? styles.hit : undefined}
            onClick={interactive ? () => handleClick(region.blockId) : undefined}
            data-testid={`hit-${region.svgPathId}`}
            data-svg-path-id={region.svgPathId}
            data-block-id={region.blockId}
          />
        ))}

        {/* 「必选」提示徽标（每个逻辑色块只提示一次）—— 中性灰 */}
        {showBadges &&
          Array.from(requiredBlocks).map((blockId) => {
            if (resolved.get(blockId)) return null;
            const pos = REQUIRED_BADGE_POS[blockId];
            if (!pos) return null;
            return (
              <g key={`badge-${blockId}`} pointerEvents="none">
                <rect
                  x={pos.x - 30}
                  y={pos.y - 18}
                  width="60"
                  height="30"
                  rx="15"
                  fill="rgba(255,255,255,0.85)"
                  stroke="#C0C0C0"
                  strokeWidth="1.5"
                />
                <text
                  x={pos.x}
                  y={pos.y + 6}
                  textAnchor="middle"
                  fontSize="20"
                  fill="#888888"
                  fontWeight="600"
                >
                  必选
                </text>
              </g>
            );
          })}
      </svg>

      {import.meta.env?.MODE !== 'production' && engine !== 'canvas' ? (
        <span className={styles.engineTag} data-testid="polo-engine-tag">
          {engine}
          {engineReason ? `:${engineReason}` : ''}
        </span>
      ) : null}
    </div>
  );
}

/** 'M x y L x y ... Z' → 顶点数组 */
function parseContour(d: string): Array<[number, number]> {
  const toks = d.replace(/,/g, ' ').trim().split(/\s+/);
  const pts: Array<[number, number]> = [];
  let i = 0;
  while (i < toks.length) {
    if (toks[i] === 'M' || toks[i] === 'L') {
      const x = Number(toks[i + 1]);
      const y = Number(toks[i + 2]);
      if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
      i += 3;
    } else {
      i += 1;
    }
  }
  return pts;
}

export default PoloSweaterSVG;
