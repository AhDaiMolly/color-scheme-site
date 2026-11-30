/**
 * 测试用：读取「纯白底版 + 裁片接缝线」渲染层的颜色与线条。
 *
 * 组件不再用 HTML 贴图层（background-color + 背景贴图 + 混合模式 + clip-path），
 * 改成直接用 SVG path 的 fill 上色、stroke 画接缝线：
 *   fill   = 所选颜色，未选色时是纯白底 #FFFFFF
 *   stroke = 浅灰接缝线 #CCCCCC
 * 因此测试要断言的是 path 的 fill / stroke 属性。
 */

/** 取内联样式值：jsdom 的 cssstyle 对部分新属性不序列化，故做一次回退解析 */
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

/** 取裁片的填充色（fill 属性，形如 '#FFB6C1' 或 '#FFFFFF'） */
export function fillOf(el: Element): string {
  return (el.getAttribute('fill') ?? '').trim();
}

/** 取裁片的接缝线颜色（stroke 属性） */
export function strokeOf(el: Element): string {
  return (el.getAttribute('stroke') ?? '').trim();
}

/** 取裁片的接缝线宽度（stroke-width 属性） */
export function strokeWidthOf(el: Element): string {
  return (el.getAttribute('stroke-width') ?? '').trim();
}
