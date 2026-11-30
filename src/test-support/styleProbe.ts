/**
 * 测试用：读取「实拍照片贴图 + multiply 换色」渲染层的颜色与资源。
 *
 * 组件渲染的是 HTML 贴图层（不再是 SVG path 的 fill/stroke）：
 *   --c     = 该裁片最终使用的底色（用户选色；未指派时用实拍图里这片裁片的本色）
 *   --tex   = 明暗贴图 URL（RGB = 明暗系数，保留布料纹理与褶皱阴影）
 *   --mask  = 裁片轮廓遮罩 URL（与 --tex 同一张图，用 alpha 通道裁出裁片形状）
 *
 * jsdom 的 cssstyle 支持自定义属性，故可直接 getPropertyValue('--c')。
 */

/** 取内联样式值（含自定义属性回退解析） */
export function styleValue(el: Element, prop: string): string {
  const inline = (el as HTMLElement).style?.getPropertyValue(prop);
  if (inline) return inline.trim();
  const attr = el.getAttribute('style') ?? '';
  const m = attr.match(new RegExp(`${prop}\\s*:\\s*([^;]+)`));
  return m ? m[1].trim() : '';
}

/** '#RRGGBB' → jsdom 归一化后的 'rgb(r, g, b)' */
export function toRgb(hex: string): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgb(${r}, ${g}, ${b})`;
}

/** 取裁片底色（--c 自定义属性，形如 '#FFB6C1'） */
export function colorOf(el: Element): string {
  return styleValue(el, '--c').toUpperCase();
}

/** 取裁片明暗贴图 URL */
export function textureOf(el: Element): string {
  return styleValue(el, '--tex');
}

/** 取裁片轮廓遮罩 URL */
export function maskOf(el: Element): string {
  return styleValue(el, '--mask');
}

/** 取 SVG path 的 fill（覆盖层用） */
export function fillOf(el: Element): string {
  return (el.getAttribute('fill') ?? '').trim();
}

/** 取 SVG path 的 stroke（覆盖层用） */
export function strokeOf(el: Element): string {
  return (el.getAttribute('stroke') ?? '').trim();
}

/** 取 SVG path 的 stroke-width（覆盖层用） */
export function strokeWidthOf(el: Element): string {
  return (el.getAttribute('stroke-width') ?? '').trim();
}
