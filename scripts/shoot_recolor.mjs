/**
 * 换色效果截图脚本（实拍照片贴图 + multiply 换色）。
 *
 * 在真实 Chromium 里打开构建产物 dist/，用配色编辑页真实点选颜色，
 * 对每个配色方案截取预览图，同时做运行时断言：
 *   1) 8 个裁片贴图层齐备，每片底色 --c == 方案指定色（未指派则为实拍图本色）
 *   2) 每片都挂明暗贴图 --tex 与轮廓遮罩 --mask（同一张图，alpha 兼作遮罩）
 *   3) 计算样式 background-blend-mode == multiply、mask-image 生效
 *      ⇒ 最终颜色 = 选色 × 真实明暗（褶皱与布料纹理保留）
 *   4) 印花与领口粉色波浪缝线是独立最上层，不参与换色
 *   5) 预览底色是干净浅灰 #F2F3F5
 *
 * 覆盖场景刻意包含：默认（实拍原色）、酒红领+米白衣身（贴近用户认可的 AI 效果图）、
 * 撞色（亮红领 / 酒红衣身 / 樱花粉袖），用于核对深浅交界处是否还浮浅色缝。
 *
 * 用法：
 *   npm run build && node scripts/shoot_recolor.mjs [输出目录]
 *   # 自定义浏览器路径：PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const BASE = '/color-scheme-site/';
const OUT = process.argv[2] || path.join(ROOT, '..', 'artifacts', 'browser');

const COLOR_LIST = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'colors.json'), 'utf8'));
const COLOR_BY_ID = new Map(COLOR_LIST.map((c) => [c.id, c]));
const MANIFEST = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src', 'data', 'poloRegions.json'), 'utf8'),
);
const REGION_BY_SVG = new Map(MANIFEST.regions.map((r) => [r.svgPathId, r]));

/** 可选色块未指派时的跟随关系（与 src/utils/color.ts 保持一致） */
const OPTIONAL_FALLBACK = { hem_rib: 'body', cuff_rib: 'sleeve' };

/** 配色方案：logical blockId → colorId */
const SCENARIOS = [
  {
    key: 'default_photo',
    title: '默认状态：不选色（实拍原色 + 布料纹理 + 库洛米印花 + 领口粉色波浪缝线）',
    assignments: {},
  },
  {
    key: 'wine_trim',
    title: '酒红领/门襟/袖/袖口/下摆 + 米白衣身（贴近用户认可的 AI 效果图）',
    assignments: {
      collar: 'color_010',
      body: 'color_102',
      sleeve: 'color_010',
      hem_rib: 'color_010',
      cuff_rib: 'color_010',
    },
  },
  {
    key: 'clash',
    title: '撞色：樱桃红领 + 酒红衣身 + 樱花粉袖（深浅交界压力测试）',
    assignments: {
      collar: 'color_003',
      body: 'color_010',
      sleeve: 'color_001',
      hem_rib: 'color_010',
      cuff_rib: 'color_003',
    },
  },
];

const results = [];
let failed = 0;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed += 1;
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function expectedHex(colorId) {
  const c = COLOR_BY_ID.get(colorId);
  if (!c) throw new Error(`色板里没有 ${colorId}`);
  return `#${c.hex.replace('#', '').toUpperCase()}`;
}

/** 某个物理裁片在当前方案下应该显示的底色 */
function expectedColor(svgPathId, assignments) {
  const region = REGION_BY_SVG.get(svgPathId);
  if (!region) throw new Error(`清单里没有 ${svgPathId}`);
  const direct = assignments[region.blockId];
  if (direct) return expectedHex(direct);
  const fb = OPTIONAL_FALLBACK[region.blockId];
  if (fb && assignments[fb]) return expectedHex(assignments[fb]);
  return region.defaultColor.toUpperCase();
}

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (!urlPath.startsWith(BASE)) {
      res.writeHead(404).end('not found');
      return;
    }
    const rel = urlPath.slice(BASE.length) || 'index.html';
    let file = path.join(DIST, rel);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(DIST, 'index.html');
    }
    const mime = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
    }[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime }).end(fs.readFileSync(file));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function resolveChromium() {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return null;
}

async function dispatchClick(page, selector) {
  await page.$eval(selector, (el) => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error('未找到 dist/index.html，请先执行 npm run build');
    process.exit(1);
  }
  const executablePath = resolveChromium();
  if (!executablePath) {
    console.error('未找到 Chromium/Chrome');
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });

  const puppeteer = require('puppeteer-core');
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}${BASE}`;
  console.log(`浏览器：${executablePath}\n被测地址：${baseUrl}\n`);

  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 900, height: 1400, deviceScaleFactor: 2 });
    if (typeof page.setBypassServiceWorker === 'function') {
      await page.setBypassServiceWorker(true);
    }
    // 截图任务不碰远端：拦截一切外部请求
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith(baseUrl) || url.startsWith('data:')) {
        req.continue();
      } else {
        req.respond({ status: 204, body: '' });
      }
    });

    for (const sc of SCENARIOS) {
      // 每个场景从空白方案开始，避免状态串场
      await page.goto(`${baseUrl}#/editor/new/polo_sweater`, { waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-testid="polo-sweater-svg"]');

      // 截图时隐藏「选中/必填未填」的描边与「必选」徽标（编辑器交互提示，不属于衣物本身渲染）
      await page.addStyleTag({
        content:
          '[data-testid^="stroke-"]{display:none !important;}' +
          '[data-testid="polo-sweater-svg"] text,[data-testid="polo-sweater-svg"] rect{display:none !important;}',
      });

      // 通过真实交互选色：点色块行 → 选色面板 → 点色卡
      for (const [blockId, colorId] of Object.entries(sc.assignments)) {
        await dispatchClick(page, `[data-testid="block-row-${blockId}"] button`);
        await page.waitForSelector('[data-testid="color-picker-overlay"]');
        await dispatchClick(
          page,
          `[data-testid="color-picker-overlay"] [data-testid="color-card-${colorId}"]`,
        );
        await page.waitForFunction(
          () => !document.querySelector('[data-testid="color-picker-overlay"]'),
        );
      }

      const look = await page.evaluate(() => {
        const pieces = Array.from(document.querySelectorAll('[data-testid^="block-polo-"]'));
        const stage = document.querySelector('[data-testid="polo-sweater-svg"]');
        const cs = stage ? getComputedStyle(stage) : null;
        const children = Array.from(stage?.children || []);
        const idx = (id) =>
          children.findIndex((el) => el.getAttribute('data-testid') === id);
        const texIndexes = children
          .map((el, i) =>
            (el.getAttribute('data-testid') || '').startsWith('block-polo-') ? i : -1,
          )
          .filter((i) => i >= 0);
        return {
          count: pieces.length,
          colors: pieces.map((el) => (el.style.getPropertyValue('--c') || '').trim()),
          tex: pieces.map((el) => (el.style.getPropertyValue('--tex') || '').trim()),
          mask: pieces.map((el) => (el.style.getPropertyValue('--mask') || '').trim()),
          blend: pieces.map((el) => getComputedStyle(el).backgroundBlendMode),
          masked: pieces.map((el) => getComputedStyle(el).maskImage),
          hasPrint: idx('polo-print') >= 0,
          hasStitch: idx('polo-stitch') >= 0,
          decorAbove:
            idx('polo-print') >= 0 &&
            idx('polo-stitch') >= 0 &&
            Math.min(idx('polo-print'), idx('polo-stitch')) > Math.max(...texIndexes),
          stageBg: cs ? cs.backgroundColor : null,
        };
      });

      check(`[${sc.key}] 渲染 8 个裁片贴图层`, look.count === 8, `实际 ${look.count} 个`);
      check(
        `[${sc.key}] 每片底色 --c 为合法 HEX`,
        look.colors.length === 8 && look.colors.every((c) => /^#[0-9A-F]{6}$/i.test(c)),
        look.colors.join(','),
      );
      check(
        `[${sc.key}] 每片挂明暗贴图 + 轮廓遮罩（--tex === --mask）`,
        look.tex.every((t) => /^url\(/.test(t)) &&
          look.mask.every((m, i) => m === look.tex[i]),
        look.tex[0],
      );
      check(
        `[${sc.key}] background-blend-mode = multiply（颜色 × 真实明暗）`,
        look.blend.every((b) => b === 'multiply'),
        [...new Set(look.blend)].join(','),
      );
      check(
        `[${sc.key}] mask-image 裁出裁片形状`,
        look.masked.every((m) => m && m !== 'none' && m.includes('url(')),
        (look.masked[0] || '').slice(0, 60),
      );
      check(
        `[${sc.key}] 印花与领口粉色波浪缝线为独立最上层（不参与换色）`,
        look.hasPrint && look.hasStitch && look.decorAbove,
        `print=${look.hasPrint} stitch=${look.hasStitch} above=${look.decorAbove}`,
      );
      check(
        `[${sc.key}] 预览底色为干净浅灰 #F2F3F5`,
        look.stageBg === 'rgb(242, 243, 245)',
        `stage bg=${look.stageBg}`,
      );

      // 各物理裁片的底色 == 方案指定色（未指派 → 实拍图本色）
      const colorMap = {};
      for (const el of await page.$$('[data-testid^="block-polo-"]')) {
        const id = await el.evaluate((e) => e.getAttribute('data-testid'));
        const c = await el.evaluate((e) => (e.style.getPropertyValue('--c') || '').trim());
        colorMap[id] = c.toUpperCase();
      }
      for (const svgPathId of ['polo-collar', 'polo-body', 'polo-sleeve-left', 'polo-hem-rib']) {
        const expect = expectedColor(svgPathId, sc.assignments);
        const actual = colorMap[`block-${svgPathId}`];
        check(
          `[${sc.key}] ${svgPathId} 底色 == 期望色`,
          actual === expect,
          `实际=${actual} 期望=${expect}`,
        );
      }

      // 衣身区域命中衣身热区（点击能选到这块）
      const hit = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="polo-sweater-svg"]');
        const rect = el.getBoundingClientRect();
        const p = {
          x: rect.left + (760 / 1440) * rect.width,
          y: rect.top + (700 / 1080) * rect.height,
        };
        const target = document.elementFromPoint(p.x, p.y);
        return target ? target.getAttribute('data-testid') || target.tagName : null;
      });
      check(
        `[${sc.key}] 衣身区域命中衣身热区`,
        hit === 'hit-polo-body' || hit === 'block-polo-body',
        `hit=${hit}`,
      );

      const preview = await page.$('[data-testid="polo-sweater-svg"]');
      const file = path.join(OUT, `recolor_${sc.key}.png`);
      await preview.screenshot({ path: file });
      console.log(`  截图：${file}`);
    }

    // 静态检查：iOS 兼容前缀必须留在构建产物里
    const cssFile = fs.readdirSync(path.join(DIST, 'assets')).find((f) => f.endsWith('.css'));
    const cssText = cssFile ? fs.readFileSync(path.join(DIST, 'assets', cssFile), 'utf8') : '';
    check(
      '构建产物含 -webkit-background-blend-mode（iOS 15 前缀兜底）',
      cssText.includes('-webkit-background-blend-mode'),
      cssFile || 'no css',
    );
    check(
      '构建产物含 -webkit-mask-image（iOS 15 前缀兜底）',
      cssText.includes('-webkit-mask-image'),
      cssFile || 'no css',
    );
    check(
      '构建产物含 background-blend-mode: multiply',
      cssText.includes('background-blend-mode:multiply') ||
        cssText.includes('background-blend-mode: multiply'),
      cssFile || 'no css',
    );

    console.log(`\n共 ${results.length} 项断言，失败 ${failed} 项`);
  } finally {
    await browser.close();
    server.close();
  }

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
