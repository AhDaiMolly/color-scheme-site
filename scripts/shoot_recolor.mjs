/**
 * 换色效果截图脚本（纯白底版 + 裁片接缝线）。
 *
 * 在真实 Chromium 里打开构建产物 dist/，用配色编辑页真实点选颜色，
 * 对每个配色方案截取预览图，同时做运行时断言：
 *   1) 底版：所有裁片 fill = #FFFFFF，每片 stroke = #CCCCCC / 1.4px（接缝线清晰）
 *   2) 预览底色纯白（stage background = rgb(255,255,255)）
 *   3) 选色后对应裁片 fill == 色板里选定的颜色，且接缝线仍在
 *   4) 不再使用照片贴图 / 混合模式 / clip-path
 *
 * 覆盖场景刻意包含：默认未选色、全白底版、红领+袖白衣身、全藏蓝，
 * 以便分别核对「底版 / 撞色 / 整体换色」三种状态。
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

const BASE_FILL = '#FFFFFF';
const SEAM_STROKE = '#CCCCCC';
const SEAM_WIDTH = '1.4';

/** 配色方案：logical blockId → colorId；不填的键表示该块保持纯白底 */
const SCENARIOS = [
  {
    key: 'base_default',
    title: '默认状态：一个颜色都没选（全白底 + 必选徽标）',
    assignments: {},
  },
  {
    key: 'base_white',
    title: '干净底版：全部选纯白 #FFFFFF（只剩裁片线条）',
    assignments: {
      collar: 'color_101',
      body: 'color_101',
      sleeve: 'color_101',
      hem_rib: 'color_101',
      cuff_rib: 'color_101',
    },
  },
  {
    key: 'red_trim',
    title: '樱桃红领+袖+罗纹 / 纯白衣身（撞色）',
    assignments: {
      collar: 'color_003',
      body: 'color_101',
      sleeve: 'color_003',
      hem_rib: 'color_003',
      cuff_rib: 'color_003',
    },
  },
  {
    key: 'navy_all',
    title: '全藏蓝（领 / 身 / 袖 / 罗纹全部换色）',
    assignments: {
      collar: 'color_056',
      body: 'color_056',
      sleeve: 'color_056',
      hem_rib: 'color_056',
      cuff_rib: 'color_056',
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
    await page.setViewport({ width: 430, height: 900, deviceScaleFactor: 2 });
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

      // 截图时隐藏「选中/必填未填」的描边（编辑器交互提示，不属于衣物本身渲染）
      await page.addStyleTag({
        content: '[data-testid^="stroke-"]{display:none !important;}',
      });

      // 通过真实交互选色：点色块行 → 选色面板 → 点色卡
      for (const [blockId, colorId] of Object.entries(sc.assignments)) {
        await dispatchClick(page, `[data-testid="block-row-${blockId}"] button`);
        await page.waitForSelector('[data-testid="color-picker-overlay"]');
        await dispatchClick(page, `[data-testid="color-card-${colorId}"]`);
        await page.waitForFunction(
          () => !document.querySelector('[data-testid="color-picker-overlay"]'),
        );
      }

      // 运行时断言 1/2：底版纯白 + 接缝线清晰 + 没有贴图
      const look = await page.evaluate(() => {
        const pieces = Array.from(document.querySelectorAll('[data-testid^="block-polo-"]'));
        const stage = document.querySelector('[data-testid="polo-sweater-svg"]');
        const cs = stage ? getComputedStyle(stage) : null;
        return {
          count: pieces.length,
          fills: pieces.map((el) => el.getAttribute('fill')),
          strokes: pieces.map((el) => el.getAttribute('stroke')),
          widths: pieces.map((el) => el.getAttribute('stroke-width')),
          styles: pieces.map((el) => el.getAttribute('style') ?? '').join('|'),
          stageBg: cs ? cs.backgroundColor : null,
        };
      });

      check(`[${sc.key}] 渲染 8 个裁片`, look.count === 8, `实际 ${look.count} 个`);
      check(
        `[${sc.key}] 每片都有浅灰接缝线 ${SEAM_STROKE} / ${SEAM_WIDTH}px`,
        look.strokes.every((s) => s === SEAM_STROKE) && look.widths.every((w) => w === SEAM_WIDTH),
        `stroke=${[...new Set(look.strokes)].join(',')} width=${[...new Set(look.widths)].join(',')}`,
      );
      check(
        `[${sc.key}] 不再使用照片贴图 / 混合模式 / clip-path`,
        !/background-image|multiply|clip-path/.test(look.styles),
        look.styles.slice(0, 80),
      );
      check(
        `[${sc.key}] 预览底色纯白`,
        look.stageBg === 'rgb(255, 255, 255)',
        `stage bg=${look.stageBg}`,
      );

      // 运行时断言 3：各逻辑块的填充色 == 方案里指定的颜色（没指定的保持纯白底）
      const fills = await page.evaluate(() => {
        const out = {};
        for (const el of document.querySelectorAll('[data-testid^="block-polo-"]')) {
          const id = el.getAttribute('data-testid');
          out[id] = el.getAttribute('fill');
        }
        return out;
      });
      const expectFill = (blockId) => {
        const colorId = sc.assignments[blockId];
        return colorId ? expectedHex(colorId) : BASE_FILL;
      };
      check(
        `[${sc.key}] 衣身填充 == 方案指定色`,
        fills['block-polo-body'] === expectFill('body'),
        `实际=${fills['block-polo-body']} 期望=${expectFill('body')}`,
      );
      check(
        `[${sc.key}] 领口填充 == 方案指定色`,
        fills['block-polo-collar'] === expectFill('collar'),
        `实际=${fills['block-polo-collar']} 期望=${expectFill('collar')}`,
      );
      check(
        `[${sc.key}] 袖子填充 == 方案指定色`,
        fills['block-polo-sleeve-left'] === expectFill('sleeve'),
        `实际=${fills['block-polo-sleeve-left']} 期望=${expectFill('sleeve')}`,
      );

      // 运行时断言 4：衣身区域命中衣身热区（点击能选到这块）
      const hit = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="polo-sweater-svg"]');
        const rect = el.getBoundingClientRect();
        const toClient = (x, y) => ({
          x: rect.left + (x / 1440) * rect.width,
          y: rect.top + (y / 1080) * rect.height,
        });
        const p = toClient(760, 700);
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

    // 静态检查：构建产物里旧的贴图管线（混合模式 / clip-path）必须已经消失
    const cssFile = fs
      .readdirSync(path.join(DIST, 'assets'))
      .find((f) => f.endsWith('.css'));
    const cssText = cssFile ? fs.readFileSync(path.join(DIST, 'assets', cssFile), 'utf8') : '';
    check(
      '构建产物不再含 -webkit-background-blend-mode（贴图管线已移除）',
      !cssText.includes('-webkit-background-blend-mode'),
      cssFile || 'no css',
    );
    check(
      '构建产物不再含 -webkit-clip-path（贴图裁切已移除）',
      !cssText.includes('-webkit-clip-path'),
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
