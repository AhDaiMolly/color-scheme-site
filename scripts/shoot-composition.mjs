/**
 * v16 构图截图脚本：在真实 Chromium（iPhone 视口 390×844 @2x）里渲染
 * 2/3/4/5 色四档「主色铺底 + 英文主视觉 + 圆圈/圆环装饰」全屏预览，每档出一张 PNG。
 *
 * v16 变化（用户 2026-12-21 原话推翻 v15 几何构图）：
 *   - 主色（色块 1）铺满画布作底
 *   - 第 2 比例色承载英文主视觉（SVG <text>，系统字体栈）
 *   - 第 3 色起用实心圆 / 描边圆环做装饰，直径随份额递减、离边 ≥12px
 *
 * 不访问真实 GitHub：api.github.com 的 schemes.json 被本地 mock 接管，
 * 只发 GET / 只读；站点之外的域名一律拦截并记录（出现即失败）。
 *
 * 用法：
 *   npm run build && node scripts/shoot-composition.mjs
 *   SHOTS_DIR=/path/to/out node scripts/shoot-composition.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = process.env.SHOTS_DIR || path.join(ROOT, '..', 'artifacts', 'shots');
const BASE = '/color-scheme-site/';
const REPO = 'shoot-user/color-scheme-data';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (text) => Buffer.from(text, 'utf-8').toString('base64');

/** 四档演示方案：配色取自站内色库，比例由分档表决定 */
const SCHEMES = [
  {
    schemeId: 'shoot_2',
    name: '两色 70/30',
    colors: ['color_167', 'color_086'],
    instances: [],
    notes: '',
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    schemaVersion: 2,
  },
  {
    schemeId: 'shoot_3',
    name: '三色 60/30/10',
    colors: ['color_167', 'color_028', 'color_207'],
    instances: [],
    notes: '',
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    schemaVersion: 2,
  },
  {
    schemeId: 'shoot_4',
    name: '四色 55/25/15/5',
    colors: ['color_094', 'color_213', 'color_027', 'color_207'],
    instances: [],
    notes: '',
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    schemaVersion: 2,
  },
  {
    schemeId: 'shoot_5',
    name: '五色 45/25/15/10/5',
    colors: ['color_081', 'color_213', 'color_027', 'color_205', 'color_347'],
    instances: [],
    notes: '',
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    schemaVersion: 2,
  },
];

let remoteSchemes = SCHEMES;

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (!urlPath.startsWith(BASE)) {
      res.writeHead(404).end('not found');
      return;
    }
    const rel = urlPath.slice(BASE.length) || 'index.html';
    let file = path.join(DIST, rel);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
    const mime =
      {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.png': 'image/png',
        '.svg': 'image/svg+xml',
      }[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' }).end(fs.readFileSync(file));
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

/** 读取页面里预览容器的 v16 构图信息（英文主视觉 / 圆圈圆环 / 标注） */
async function readComposition(page, testId) {
  return page.evaluate((id) => {
    const svg = document.querySelector(`[data-testid="${id}-composition"]`);
    if (!svg) return null;
    const host = document.querySelector(`[data-testid="${id}"]`);
    const hr = host.getBoundingClientRect();
    const num = (s, a) => Number(s.getAttribute(a));
    const word = document.querySelector(`[data-testid="${id}-word"]`);
    const subtitle = document.querySelector(`[data-testid="${id}-subtitle"]`);
    const decors = Array.from(svg.querySelectorAll('[data-decor-kind]')).map((s) => {
      const r = num(s, 'r');
      const stroke = num(s, 'data-stroke-width');
      const cx = num(s, 'cx');
      const cy = num(s, 'cy');
      const outer = r + stroke / 2;
      return {
        kind: s.getAttribute('data-decor-kind'),
        hex: s.getAttribute('data-color-hex'),
        colorId: s.getAttribute('data-color-id'),
        share: Number(s.getAttribute('data-share')),
        diameter: num(s, 'data-diameter'),
        stroke,
        cx,
        cy,
        clearance: Math.min(cx - outer, cy - outer, hr.width - (cx + outer), hr.height - (cy + outer)),
      };
    });
    const legend = document.querySelector(`[data-testid="${id}-legend"]`);
    const legendRows = legend
      ? Array.from(legend.querySelectorAll(`[data-testid^="${id}-legend-row-"]`)).map((el) => ({
          colorId: el.getAttribute('data-color-id'),
          hex: el.getAttribute('data-color-hex'),
          text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
          color: getComputedStyle(el).color,
          bg: getComputedStyle(el).backgroundColor,
        }))
      : [];
    return {
      previewW: Math.round(hr.width),
      previewH: Math.round(hr.height),
      primaryBg: getComputedStyle(host).backgroundColor,
      primaryHex: host.getAttribute('data-primary-hex'),
      elementCount: Number(svg.getAttribute('data-element-count')),
      decorCount: Number(svg.getAttribute('data-decor-count')),
      textShare: Number(svg.getAttribute('data-text-share')),
      fontFamily: svg.getAttribute('font-family') || '',
      word: word
        ? {
            text: (word.textContent || '').trim(),
            fill: word.getAttribute('fill'),
            colorId: word.getAttribute('data-color-id'),
            share: Number(word.getAttribute('data-share')),
            fontSize: num(word, 'data-font-size'),
            letterSpacing: word.getAttribute('letter-spacing') || '',
            fontWeight: word.getAttribute('font-weight') || '',
          }
        : null,
      subtitle: subtitle
        ? {
            text: (subtitle.textContent || '').trim(),
            fill: subtitle.getAttribute('fill'),
            fontSize: num(subtitle, 'data-font-size'),
            letterSpacing: subtitle.getAttribute('letter-spacing') || '',
          }
        : null,
      decors,
      legendColor: legend ? getComputedStyle(legend).color : '',
      legendBg: legend ? getComputedStyle(legend).backgroundColor : '',
      legendRows,
    };
  }, testId);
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
  fs.mkdirSync(SHOTS, { recursive: true });

  const puppeteer = require('puppeteer-core');
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}${BASE}`;
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const externalLeak = [];
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  if (typeof page.setBypassServiceWorker === 'function') await page.setBypassServiceWorker(true);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('https://api.github.com/')) {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Accept, X-GitHub-Api-Version, Content-Type',
        'Access-Control-Expose-Headers': '*',
        'Access-Control-Allow-Credentials': 'true',
      };
      const json = (status, body) =>
        req.respond({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors, body: '' });
      const m = /\/repos\/([^/]+)\/([^/]+)\/contents\/(.+?)(\?|$)/.exec(url);
      if (!m) {
        if (url.includes('/user')) return json(200, { login: 'shoot-user' });
        return json(404, { message: 'Not Found' });
      }
      const contentPath = m[3].split('/').map(decodeURIComponent).join('/');
      if (contentPath === 'data/schemes.json' && req.method() === 'GET') {
        return json(200, {
          sha: 'sha_shoot',
          content: b64(JSON.stringify(remoteSchemes, null, 2)),
          encoding: 'base64',
        });
      }
      return json(404, { message: 'Not Found' });
    }
    if (url.startsWith(baseUrl) || url.startsWith('data:') || url.startsWith('blob:')) {
      return req.continue();
    }
    externalLeak.push(url);
    return req.abort();
  });

  // 配置 GitHub 接入（仅本地 mock），让方案列表能从 mock 远端拉取方案
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('cs.github.token', 'pat-shoot-token-not-real');
    localStorage.setItem('cs.github.repo', 'shoot-user/color-scheme-data');
    localStorage.setItem('cs.github.branch', 'main');
  });

  const report = [];
  try {
    for (const [index, scheme] of SCHEMES.entries()) {
      const tier = scheme.colors.length;
      // 每个档位都**整页重载一次**：编辑器组件在同一实例内切换 schemeId 不会重置
      // 已 hydrate 的状态，只有整页重载才拿到干净方案。
      await page.goto(`${baseUrl}#/schemes`, { waitUntil: 'networkidle2' });
      await page.reload({ waitUntil: 'networkidle2' });
      await page.waitForSelector('[data-testid="scheme-list-items"]');
      await page.waitForFunction(
        () => document.querySelectorAll('[data-testid="scheme-card"]').length >= 4,
        { timeout: 8000 },
      );

      // ---- 详情页（「我的方案」）全屏预览 ----
      await page.evaluate((i) => {
        const card = document.querySelectorAll('[data-testid="scheme-card"]')[i];
        card
          .querySelector('[data-testid="scheme-color-row"]')
          .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      }, index);
      await page.waitForSelector('[data-testid="scheme-preview-large-composition"]', { timeout: 8000 });
      await sleep(400);
      await page.screenshot({ path: path.join(SHOTS, `v16-tier${tier}-detail-fullscreen.png`) });
      const detail = await readComposition(page, 'scheme-preview-large');
      await page.keyboard.press('Escape');
      await sleep(280);

      // ---- 编辑页内嵌预览 ----
      await page.evaluate((id) => {
        window.location.hash = `#/editor/${id}`;
      }, scheme.schemeId);
      await page.waitForSelector('[data-testid="editor-preview-composition"]', { timeout: 8000 });
      await sleep(350);
      await page.screenshot({ path: path.join(SHOTS, `v16-tier${tier}-editor-inline.png`) });

      // ---- 编辑页全屏预览 ----
      await dispatchClick(page, '[data-testid="editor-expand-preview"]');
      await page.waitForSelector('[data-testid="editor-preview-large-composition"]', { timeout: 8000 });
      await sleep(400);
      await page.screenshot({ path: path.join(SHOTS, `v16-tier${tier}-editor-fullscreen.png`) });
      const editor = await readComposition(page, 'editor-preview-large');
      await page.keyboard.press('Escape');
      await sleep(250);

      report.push({ tier, name: scheme.name, detail, editor });
      console.log(
        `✔ ${tier} 色 详情页：主色 ${detail.primaryHex} / 英文 ${detail.word?.text}(${detail.word?.fill} ${(detail.word?.share * 100).toFixed(0)}%) / 装饰 ${detail.decors
          .map((d) => `${d.kind}:${d.hex}:${(d.share * 100).toFixed(0)}%:⌀${d.diameter.toFixed(0)}`)
          .join(' ')}`,
      );
      console.log(
        `✔ ${tier} 色 编辑页：主色 ${editor.primaryHex} / 英文 ${editor.word?.text}(${editor.word?.fill} ${(editor.word?.share * 100).toFixed(0)}%) / 装饰 ${editor.decors
          .map((d) => `${d.kind}:${d.hex}:${(d.share * 100).toFixed(0)}%:⌀${d.diameter.toFixed(0)}`)
          .join(' ')}`,
      );
    }

    fs.writeFileSync(
      path.join(SHOTS, 'v16-composition-report.json'),
      `${JSON.stringify({ report, externalLeak }, null, 2)}\n`,
      'utf-8',
    );
    console.log(`\n外链泄漏：${externalLeak.length ? externalLeak.join(', ') : '无'}`);
    console.log(`截图目录：${SHOTS}`);
    if (externalLeak.length) process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
}

await main();
