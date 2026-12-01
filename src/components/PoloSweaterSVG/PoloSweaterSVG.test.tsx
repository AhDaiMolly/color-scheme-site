import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, act } from '@testing-library/react';
import {
  PoloSweaterSVG,
  SVG_PATH_MAP,
  RENDER_ENGINE_EVENT,
  IMAGE_LOAD_TIMEOUT_MS,
  getRenderEngine,
  type RenderEngineDetail,
} from './index';
import stylesRaw from '../../data/styles.json';
import colorsRaw from '../../data/colors.json';
import regionsRaw from '../../data/poloRegions.json';
import { buildColorMap } from '../../utils/color';
import type { ColorItem, StyleDefinition } from '../../types';

const styleDef = (stylesRaw as StyleDefinition[])[0];
const colors = colorsRaw as ColorItem[];
const colorMap = buildColorMap(colors);

interface ManifestRegion {
  id: string;
  blockId: string;
  svgPathId: string;
  defaultColor: string;
  tex: string;
  texBox: { x: number; y: number; w: number; h: number };
  probe: { x: number; y: number };
}
interface Manifest {
  canvas: { w: number; h: number };
  regions: ManifestRegion[];
  render: { mode: string; engine: string; stageBackground: string };
}
const manifest = regionsRaw as unknown as Manifest;

function metaFor(root: Element, svgPathId: string): HTMLElement {
  const el = root.querySelector('[data-testid="block-' + svgPathId + '"]');
  expect(el).not.toBeNull();
  return el as HTMLElement;
}

interface Fill {
  x: number;
  y: number;
  w: number;
  h: number;
  color: [number, number, number];
}

function parseRgb(css: string): [number, number, number] {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(String(css));
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const hex = /^#([0-9a-f]{6})$/i.exec(String(css).trim());
  if (hex) {
    const v = hex[1];
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }
  return [255, 255, 255];
}

/**
 * jsdom 没有真实 canvas 2d 实现（getContext 返回 null）。
 * 装一个最小 mock 让组件走完 canvas 合成路径，并让 getImageData
 * 按「画布坐标 → 覆盖该点的最后一次填充色」返回像素，模拟 multiply 结果。
 */
function installCanvasMock(opts: { blocked?: boolean; blank?: boolean } = {}) {
  const state = { shouldBlank: Boolean(opts.blank) };
  const STAGE: [number, number, number] = [242, 243, 245];

  const makeCtx = (owner: HTMLCanvasElement) => {
    // 把填充记录挂在 canvas 元素上：drawImage(离屏canvas) 时能沿元素传递过来
    const el = owner as unknown as { __fills?: Fill[] };
    if (!el.__fills) el.__fills = [];
    const self = {
      __fills: el.__fills,
      fillStyle: '#000',
      globalCompositeOperation: 'source-over',
      canvas: owner,
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect(this: { fillStyle: string; __fills?: Fill[] }, x: number, y: number, w: number, h: number) {
        // 整幅铺舞台底色不算裁片填充，跳过以免污染取样
        if (w >= 640) return;
        self.__fills.push({ x, y, w, h, color: parseRgb(this.fillStyle) });
      },
      drawImage(src: unknown) {
        const donor = src as { __fills?: Fill[] } | null;
        if (donor && donor.__fills && donor.__fills.length) {
          donor.__fills.forEach((f) => self.__fills.push({ ...f }));
        }
      },
      getImageData(sx: number, sy: number) {
        if (opts.blocked) throw new Error('SecurityError: tainted canvas');
        if (state.shouldBlank) {
          return { data: new Uint8ClampedArray([STAGE[0], STAGE[1], STAGE[2], 255]) };
        }
        let hit: Fill | null = null;
        for (const f of self.__fills) {
          if (sx >= f.x && sx < f.x + f.w && sy >= f.y && sy < f.y + f.h) hit = f;
        }
        const c = hit ? hit.color : STAGE;
        // multiply 后像素被压暗到选色的 65%，仍属同色系
        const data = new Uint8ClampedArray([
          Math.round(c[0] * 0.65),
          Math.round(c[1] * 0.65),
          Math.round(c[2] * 0.65),
          255,
        ]);
        return { data };
      },
    };
    return self;
  };

  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    return makeCtx(this) as unknown as CanvasRenderingContext2D;
  } as typeof HTMLCanvasElement.prototype.getContext;

  return {
    setBlank(v: boolean) {
      state.shouldBlank = v;
    },
    restore() {
      HTMLCanvasElement.prototype.getContext = original;
    },
  };
}

/** 阻止真图片加载（jsdom 不解码图片），让 loadImage 立即成功返回伪对象 */
function stubImages() {
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    decoding = '';
    width = 1;
    height = 1;
    set src(_v: string) {
      setTimeout(() => this.onload && this.onload(), 0);
    }
  }
  (globalThis as unknown as { Image: unknown }).Image = FakeImage;
}

describe('PoloSweaterSVG（Canvas 2D 合成换色，WebKit 安全方案）', () => {
  let mock: ReturnType<typeof installCanvasMock>;

  beforeEach(() => {
    stubImages();
    mock = installCanvasMock();
  });

  afterEach(() => {
    mock.restore();
    cleanup();
  });

  it('渲染全部 8 个物理区域（渲染元信息 + 交互热区），清单为 canvas 模式', () => {
    render(<PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} showBadges={false} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    for (const pathId of Object.keys(SVG_PATH_MAP)) {
      expect(stage.querySelector('[data-testid="block-' + pathId + '"]')).not.toBeNull();
      expect(stage.querySelector('[data-testid="hit-' + pathId + '"]')).not.toBeNull();
    }
    expect(manifest.regions).toHaveLength(8);
    expect(manifest.render.mode).toBe('canvas-multiply');
    expect(manifest.render.engine).toBe('canvas2d');
  });

  it('唯一视觉层是 canvas，不再有 blend / mask 的贴图 div', () => {
    render(<PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} showBadges={false} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    expect(stage.querySelector('canvas[data-testid="polo-canvas"]')).not.toBeNull();
    const markup = stage.innerHTML;
    expect(markup).not.toContain('background-blend-mode');
    expect(markup).not.toContain('mask-image');
    expect(markup).not.toContain('clip-path');
    expect(stage.querySelectorAll('[data-region-id]')).toHaveLength(8);
  });

  it('每片都带明暗贴图路径、贴图框与自检取样点', () => {
    render(<PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} showBadges={false} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    for (const region of manifest.regions) {
      const meta = metaFor(stage, region.svgPathId);
      expect(meta.getAttribute('data-tex')).toBe(region.tex);
      expect(meta.getAttribute('data-tex-box')).toBe(
        region.texBox.x + ',' + region.texBox.y + ',' + region.texBox.w + ',' + region.texBox.h,
      );
      expect(meta.getAttribute('data-probe')).toBe(region.probe.x + ',' + region.probe.y);
    }
  });

  it('未指派颜色时每片用样式图本色（默认态≈原照片，不是纯白底版）', () => {
    render(<PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} showBadges={false} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    for (const region of manifest.regions) {
      const meta = metaFor(stage, region.svgPathId);
      expect((meta.getAttribute('data-color') || '').toUpperCase()).toBe(region.defaultColor.toUpperCase());
      expect((meta.getAttribute('data-color') || '').toUpperCase()).not.toBe('#FFFFFF');
    }
  });

  it('填色后颜色生效，门襟与领子同属 collar 色块', async () => {
    const assignments = { collar: 'color_001', body: 'color_002', sleeve: 'color_002' };
    render(<PoloSweaterSVG style={styleDef} assignments={assignments} colorMap={colorMap} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    expect(colorMap.get('color_001')).toBe('#FFB6C1');
    expect(metaFor(stage, 'polo-collar').getAttribute('data-color')).toBe('#FFB6C1');
    expect(metaFor(stage, 'polo-collar').getAttribute('data-missing')).toBeNull();
    expect(metaFor(stage, 'polo-placket').getAttribute('data-color')).toBe('#FFB6C1');
    await waitFor(() => expect(stage.getAttribute('data-render-engine')).toBe('canvas'));
  });

  it('必填色块未填时标记 data-missing 并显示 3 个「必选」徽标', () => {
    render(<PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    const texts = Array.from(stage.querySelectorAll('text')).map((t) => t.textContent);
    expect(texts.filter((t) => t === '必选')).toHaveLength(3);
    expect(metaFor(stage, 'polo-collar').getAttribute('data-missing')).toBe('true');
  });

  it('左右袖同属 sleeve 色块，颜色同步', () => {
    const assignments = { collar: 'color_001', body: 'color_002', sleeve: 'color_003' };
    render(<PoloSweaterSVG style={styleDef} assignments={assignments} colorMap={colorMap} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    const hex = colorMap.get('color_003') as string;
    expect(metaFor(stage, 'polo-sleeve-left').getAttribute('data-color')).toBe(hex);
    expect(metaFor(stage, 'polo-sleeve-right').getAttribute('data-color')).toBe(hex);
  });

  it('可选色块未指派时跟随衣身 / 袖子颜色', () => {
    const assignments = { collar: 'color_001', body: 'color_002', sleeve: 'color_003' };
    render(<PoloSweaterSVG style={styleDef} assignments={assignments} colorMap={colorMap} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    expect(metaFor(stage, 'polo-hem-rib').getAttribute('data-color')).toBe(colorMap.get('color_002'));
    expect(metaFor(stage, 'polo-cuff-rib-left').getAttribute('data-color')).toBe(colorMap.get('color_003'));
  });

  it('样式图上零描边：没有任何可见 stroke / 粉色轮廓', () => {
    render(
      <PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} selectedBlockId="body" interactive />,
    );
    const stage = screen.getByTestId('polo-sweater-svg');
    const markup = stage.innerHTML;
    expect(markup).not.toContain('#FF1493');
    expect(markup).not.toContain('#FF69B4');
    expect(stage.querySelector('[data-testid^="stroke-polo-"]')).toBeNull();
    const paths = Array.from(stage.querySelectorAll('path'));
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) {
      expect(p.getAttribute('fill')).toBe('transparent');
      expect(p.getAttribute('stroke')).toBe('none');
    }
  });

  it('Canvas 2D 路径自检通过 → 引擎为 canvas', async () => {
    render(<PoloSweaterSVG style={styleDef} assignments={{ collar: 'color_001' }} colorMap={colorMap} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    await waitFor(() => expect(stage.getAttribute('data-render-engine')).toBe('canvas'));
  });

  it('自检失败（采样点全是底色）→ 降级为纯色填充，并广播 flat 状态', async () => {
    mock.setBlank(true);
    const detail: RenderEngineDetail[] = [];
    const onEvt = (e: Event) => detail.push((e as CustomEvent<RenderEngineDetail>).detail);
    window.addEventListener(RENDER_ENGINE_EVENT, onEvt);
    render(<PoloSweaterSVG style={styleDef} assignments={{ collar: 'color_001' }} colorMap={colorMap} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    await waitFor(() => expect(stage.getAttribute('data-render-engine')).toBe('flat'));
    expect(getRenderEngine().engine).toBe('flat');
    expect(getRenderEngine().reason).toMatch(/probe-failed/);
    const last = detail[detail.length - 1];
    expect(last.engine).toBe('flat');
    window.removeEventListener(RENDER_ENGINE_EVENT, onEvt);
  });

  it('getImageData 被禁用（画布被污染）也不崩，降级为 flat', async () => {
    const blocked = installCanvasMock({ blocked: true });
    try {
      render(<PoloSweaterSVG style={styleDef} assignments={{ collar: 'color_001' }} colorMap={colorMap} />);
      const stage = screen.getByTestId('polo-sweater-svg');
      await waitFor(() => expect(stage.getAttribute('data-render-engine')).toBe('flat'));
    } finally {
      blocked.restore();
    }
  });

  it('预览底色是干净浅灰', () => {
    render(<PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} showBadges={false} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    expect(stage.style.backgroundColor).toBe('rgb(242, 243, 245)');
    expect(manifest.render.stageBackground).toBe('#F2F3F5');
  });

  it('数据契约不变：仍是 5 个逻辑色块', () => {
    const ids = Array.from(new Set(styleDef.blocks.map((b) => b.blockId))).sort();
    expect(ids).toEqual(['body', 'collar', 'cuff_rib', 'hem_rib', 'sleeve']);
    const blockIds = Array.from(new Set(manifest.regions.map((r) => r.blockId))).sort();
    expect(blockIds).toEqual(ids);
  });

  it('interactive 点击色块回调对应 blockId；非 interactive 不触发', () => {
    const onBlockClick = vi.fn();
    render(
      <PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} interactive onBlockClick={onBlockClick} />,
    );
    const stage = screen.getByTestId('polo-sweater-svg');
    (stage.querySelector('[data-testid="hit-polo-body"]') as SVGPathElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    expect(onBlockClick).toHaveBeenCalledWith('body');
  });

  it('非 interactive 模式点击不触发回调', () => {
    const onBlockClick = vi.fn();
    render(<PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} onBlockClick={onBlockClick} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    (stage.querySelector('[data-testid="hit-polo-body"]') as SVGPathElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    expect(onBlockClick).not.toHaveBeenCalled();
  });

  it('贴图加载未完成时显示加载提示（不让舞台空着）', () => {
    class NeverImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      decoding = '';
      set src(_v: string) {
        /* 永不 settle：模拟慢网/挂起请求 */
      }
    }
    (globalThis as unknown as { Image: unknown }).Image = NeverImage;
    render(<PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} />);
    expect(screen.getByTestId('polo-loading-hint')).not.toBeNull();
  });

  it('贴图加载超时 → 降级为纯色填充（不再永久白屏），并广播 flat + image-timeout 原因', async () => {
    class NeverImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      decoding = '';
      set src(_v: string) {
        /* 永不 settle */
      }
    }
    (globalThis as unknown as { Image: unknown }).Image = NeverImage;
    const detail: RenderEngineDetail[] = [];
    const onEvt = (e: Event) => detail.push((e as CustomEvent<RenderEngineDetail>).detail);
    window.addEventListener(RENDER_ENGINE_EVENT, onEvt);
    vi.useFakeTimers();
    try {
      render(<PoloSweaterSVG style={styleDef} assignments={{ collar: 'color_001' }} colorMap={colorMap} />);
      const stage = screen.getByTestId('polo-sweater-svg');
      // 贴图一直不 settle ⇒ 一直显示加载提示，不会静默空白
      expect(screen.getByTestId('polo-loading-hint')).not.toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(IMAGE_LOAD_TIMEOUT_MS + 50);
      });
      // 本实例的结论必须是 flat（超时降级），且提示消失
      expect(stage.getAttribute('data-render-engine')).toBe('flat');
      expect(screen.queryByTestId('polo-loading-hint')).toBeNull();
      // 并且广播出去的原因里带 image-timeout
      const mine = detail.filter((d) => d.engine === 'flat' && /image-timeout/.test(String(d.reason)));
      expect(mine.length).toBeGreaterThan(0);
    } finally {
      window.removeEventListener(RENDER_ENGINE_EVENT, onEvt);
      vi.useRealTimers();
    }
  });

  it('必选徽标为中性灰', () => {
    render(<PoloSweaterSVG style={styleDef} assignments={{}} colorMap={colorMap} />);
    const stage = screen.getByTestId('polo-sweater-svg');
    const badgeText = stage.querySelector('text') as SVGTextElement;
    expect(badgeText.getAttribute('fill')).toBe('#888888');
  });
});
