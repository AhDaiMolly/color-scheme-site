/**
 * 实测 Canvas 2D 混合模式语义（Chromium）。
 *
 * 目的：确定换色合成管线的每一像素公式，避免凭规范记忆写错：
 *   1) fillRect(color) + multiply(shade: RGB=tone, A=255)  => 颜色与明暗系数怎么乘
 *   2) multiply 结果 + destination-in(mask: RGB=255, A=alpha) => 结果颜色到底是哪个
 *   3) 'lighter' 叠加多片裁片 => Σalpha 与 RGB 的累加方式
 *   4) 旧版单贴图（RGB=tone, A=alpha）在接缝处是否产生 1px 暗线
 *
 * 用法：node scripts/probe_blend.mjs
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/chromium-browser',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  const page = await browser.newPage();
  const out = await page.evaluate(() => {
    const mk = (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    };
    const px = (ctx, x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);

    // --- 1) multiply：dest=fillRect(color), src=shade(RGB=128, A=255) ---
    const a = mk(4, 4);
    const actx = a.getContext('2d');
    actx.fillStyle = 'rgb(200, 50, 50)';
    actx.fillRect(0, 0, 4, 4);
    const shade = mk(4, 4);
    const sctx = shade.getContext('2d');
    const sImg = sctx.createImageData(4, 4);
    for (let i = 0; i < 4 * 4; i++) {
      sImg.data[i * 4] = 128;
      sImg.data[i * 4 + 1] = 128;
      sImg.data[i * 4 + 2] = 128;
      sImg.data[i * 4 + 3] = 255;
    }
    sctx.putImageData(sImg, 0, 0);
    actx.globalCompositeOperation = 'multiply';
    actx.drawImage(shade, 0, 0);
    const r1 = px(actx, 1, 1);

    // --- 1b) multiply with 半透明 shade (RGB=128, A=128) ---
    const a1b = mk(4, 4);
    const actx1b = a1b.getContext('2d');
    actx1b.fillStyle = 'rgb(200, 50, 50)';
    actx1b.fillRect(0, 0, 4, 4);
    const shadeHalf = mk(4, 4);
    const shctx = shadeHalf.getContext('2d');
    const shImg = shctx.createImageData(4, 4);
    for (let i = 0; i < 4 * 4; i++) {
      shImg.data[i * 4] = 128;
      shImg.data[i * 4 + 1] = 128;
      shImg.data[i * 4 + 2] = 128;
      shImg.data[i * 4 + 3] = 128;
    }
    shctx.putImageData(shImg, 0, 0);
    actx1b.globalCompositeOperation = 'multiply';
    actx1b.drawImage(shadeHalf, 0, 0);
    const r1b = px(actx1b, 1, 1);

    // --- 2) destination-in：dest = multiply 结果, src = mask(RGB=255, A=128) ---
    const a2 = mk(4, 4);
    const actx2 = a2.getContext('2d');
    actx2.fillStyle = 'rgb(200, 50, 50)';
    actx2.fillRect(0, 0, 4, 4);
    actx2.globalCompositeOperation = 'multiply';
    actx2.drawImage(shade, 0, 0);
    const mask = mk(4, 4);
    const mctx = mask.getContext('2d');
    const mImg = mctx.createImageData(4, 4);
    for (let i = 0; i < 4 * 4; i++) {
      mImg.data[i * 4] = 255;
      mImg.data[i * 4 + 1] = 255;
      mImg.data[i * 4 + 2] = 255;
      mImg.data[i * 4 + 3] = 128;
    }
    mctx.putImageData(mImg, 0, 0);
    actx2.globalCompositeOperation = 'destination-in';
    actx2.drawImage(mask, 0, 0);
    const r2 = px(actx2, 1, 1);

    // --- 2b) destination-in 后再 source-over 到浅灰底 ---
    const a2b = mk(4, 4);
    const actx2b = a2b.getContext('2d');
    actx2b.fillStyle = 'rgb(242, 243, 245)';
    actx2b.fillRect(0, 0, 4, 4);
    const inner = mk(4, 4);
    const ictx = inner.getContext('2d');
    ictx.fillStyle = 'rgb(200, 50, 50)';
    ictx.fillRect(0, 0, 4, 4);
    ictx.globalCompositeOperation = 'multiply';
    ictx.drawImage(shade, 0, 0);
    ictx.globalCompositeOperation = 'destination-in';
    ictx.drawImage(mask, 0, 0);
    actx2b.globalCompositeOperation = 'source-over';
    actx2b.drawImage(inner, 0, 0);
    const r2b = px(actx2b, 1, 1);

    // --- 3) lighter：两片各 α=0.5 叠加到透明层 ---
    const layer = mk(4, 4);
    const lctx = layer.getContext('2d');
    const half = (color) => {
      const c = mk(4, 4);
      const cx = c.getContext('2d');
      cx.fillStyle = color;
      cx.fillRect(0, 0, 4, 4);
      cx.globalCompositeOperation = 'destination-in';
      cx.drawImage(mask, 0, 0); // α=128
      return c;
    };
    lctx.globalCompositeOperation = 'lighter';
    lctx.drawImage(half('rgb(200, 0, 0)'), 0, 0);
    lctx.drawImage(half('rgb(0, 0, 200)'), 0, 0);
    const r3 = px(lctx, 1, 1);

    // --- 4) 旧版单贴图接缝：两片各 α=128 相邻，source-over 叠加 ---
    const old = mk(4, 4);
    const octx = old.getContext('2d');
    octx.fillStyle = 'rgb(242, 243, 245)';
    octx.fillRect(0, 0, 4, 4);
    const halfShade = mk(4, 4);
    const hsctx = halfShade.getContext('2d');
    const hsImg = hsctx.createImageData(4, 4);
    for (let i = 0; i < 4 * 4; i++) {
      hsImg.data[i * 4] = 128;
      hsImg.data[i * 4 + 1] = 128;
      hsImg.data[i * 4 + 2] = 128;
      hsImg.data[i * 4 + 3] = 128;
    }
    hsctx.putImageData(hsImg, 0, 0);
    const oldInner = mk(4, 4);
    const oictx = oldInner.getContext('2d');
    oictx.fillStyle = 'rgb(200, 50, 50)';
    oictx.fillRect(0, 0, 4, 4);
    oictx.globalCompositeOperation = 'multiply';
    oictx.drawImage(halfShade, 0, 0);
    oictx.globalCompositeOperation = 'destination-in';
    oictx.drawImage(halfShade, 0, 0);
    octx.drawImage(oldInner, 0, 0);
    octx.drawImage(oldInner, 0, 0); // 第二片压上来
    const r4 = px(octx, 1, 1);

    return {
      multiply_opaque_shade: r1,
      multiply_half_shade: r1b,
      destination_in_result: r2,
      destination_in_then_over: r2b,
      lighter_two_halves: r3,
      old_single_texture_double: r4,
    };
  });
  console.log(JSON.stringify(out, null, 2));
} finally {
  await browser.close();
}
