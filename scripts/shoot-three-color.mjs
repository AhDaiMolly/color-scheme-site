/**
 * v16.1 三色档构图效果图脚本：在真实 Chromium（iPhone 视口 390×844 @2x）里渲染
 * 「糖果电波」三色档（#FC3B7F / #FEF1CF / #0032A8），出「详情页全屏」与「编辑页」截图。
 *
 * v16.1 变化（用户 2026-12-21 原话）：
 *   - 英文组上下居中 + 靠左
 *   - 第三色（10%）拆成「描边圆环 + 实心圆」两件，大小不同，分布在文字左下 / 右上
 *   - 两件装饰都被英文文字轻微遮挡（圆在下层：装饰先画、英文后画）
 *
 * 不访问真实 GitHub：api.github.com 的 schemes.json 被本地 mock 接管，只发 GET / 只读；
 * 站点之外的域名一律拦截并记录（出现即失败）。
 *
 * 用法：
 *   npm run build && node scripts/shoot-three-color.mjs
 *   SHOTS_DIR=/path/to/out node scripts/shoot-three-color.mjs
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

/** 三色档演示方案：糖果电波（色块 id 取自站内色库 v17：111 玫粉 / 201 浅奶油 / 351 深钴蓝） */
const SCHEMES = [
  {
    schemeId: 'scheme_20261221_160152_g8f0',
    name: '糖果电波',
    colors: ['color_111', 'color_201', 'color_351'],
    instances: [],
    notes: '',
    createdAt: '2026-12-21T08:01:52.000Z',
    updatedAt: '2026-12-21T08:01:52.000Z',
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

/**
 * 读取预览容器的构图信息（英文主视觉 / 装饰 / 标注）+ 遮挡量化：
 *  - overlapDepth：字形包围盒压进装饰外沿的深度（px）＝「被字体遮挡一点点」的量化口径
 *  - overlapArea：字形包围盒与装饰外接圆的交集面积（px²）
 */
async function readComposition(page, testId) {
  return page.evaluate((id) => {
    const svg = document.querySelector(`[data-testid="${id}-composition"]`);
    if (!svg) return null;
    const host = document.querySelector(`[data-testid="${id}"]`);
    const hr = host.getBoundingClientRect();
    const num = (s, a) => Number(s.getAttribute(a));
    const word = document.querySelector(`[data-testid="${id}-word"]`);
    const subtitle = document.querySelector(`[data-testid="${id}-subtitle"]`);
    const wordBox = word
      ? (() => {
          const b = word.getBBox();
          return { x: b.x, y: b.y, width: b.width, height: b.height, right: b.x + b.width, bottom: b.y + b.height };
        })()
      : null;
    const decors = Array.from(svg.querySelectorAll('[data-decor-kind]')).map((s) => {
      const r = num(s, 'r');
      const stroke = num(s, 'data-stroke-width');
      const cx = num(s, 'cx');
      const cy = num(s, 'cy');
      const outer = r + stroke / 2;
      let overlapDepth = 0;
      let overlapArea = 0;
      if (wordBox) {
        // 圆心到字形包围盒的最短距离；< outer 即为交叠
        const dx = Math.max(wordBox.x - cx, 0, cx - wordBox.right);
        const dy = Math.max(wordBox.y - cy, 0, cy - wordBox.bottom);
        const dist = Math.hypot(dx, dy);
        overlapDepth = Math.max(0, outer - dist);
        // 交集面积（圆 ∩ 矩形，数值积分 40×40 网格）
        const step = outer / 20;
        for (let x = cx - outer; x < cx + outer; x += step) {
          for (let y = cy - outer; y < cy + outer; y += step) {
            const px = x + step / 2;
            const py = y + step / 2;
            const inCircle = (px - cx) ** 2 + (py - cy) ** 2 <= outer * outer;
            const inBox =
              px >= wordBox.x && px <= wordBox.right && py >= wordBox.y && py <= wordBox.bottom;
            if (inCircle && inBox) overlapArea += step * step;
          }
        }
      }
      return {
        kind: s.getAttribute('data-decor-kind'),
        hex: s.getAttribute('data-color-hex'),
        colorId: s.getAttribute('data-color-id'),
        share: Number(s.getAttribute('data-share')),
        diameter: num(s, 'data-diameter'),
        stroke,
        cx,
        cy,
        outer,
        clearance: Math.min(cx - outer, cy - outer, hr.width - (cx + outer), hr.height - (cy + outer)),
        overlapDepth,
        overlapArea,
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
      svgOrder: Array.from(svg.children).map((c) => c.tagName.toLowerCase()),
      word: word
        ? {
            text: (word.textContent || '').trim(),
            fill: word.getAttribute('fill'),
            colorId: word.getAttribute('data-color-id'),
            share: Number(word.getAttribute('data-share')),
            fontSize: num(word, 'data-font-size'),
            letterSpacing: word.getAttribute('letter-spacing') || '',
            fontWeight: word.getAttribute('font-weight') || '',
            x: num(word, 'x'),
            y: num(word, 'y'),
          }
        : null,
      wordBox,
      subtitle: subtitle
        ? {
            text: (subtitle.textContent || '').trim(),
            fill: subtitle.getAttribute('fill'),
            fontSize: num(subtitle, 'data-font-size'),
            letterSpacing: subtitle.getAttribute('letter-spacing') || '',
            x: num(subtitle, 'x'),
            y: num(subtitle, 'y'),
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

  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('cs.github.token', 'pat-shoot-token-not-real');
    localStorage.setItem('cs.github.repo', 'shoot-user/color-scheme-data');
    localStorage.setItem('cs.github.branch', 'main');
  });

  const report = [];
  try {
    const scheme = SCHEMES[0];

    // ---- 详情页（「我的方案」列表 → 点色条 → 全屏预览） ----
    await page.goto(`${baseUrl}#/schemes`, { waitUntil: 'networkidle2' });
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="scheme-list-items"]');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="scheme-card"]').length >= 1,
      { timeout: 8000 },
    );
    await page.evaluate(() => {
      const card = document.querySelector('[data-testid="scheme-card"]');
      card
        .querySelector('[data-testid="scheme-color-row"]')
        .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    await page.waitForSelector('[data-testid="scheme-preview-large-composition"]', { timeout: 8000 });
    await sleep(500);
    await page.screenshot({ path: path.join(SHOTS, 'three-color-01-detail-fullscreen.png') });
    const detail = await readComposition(page, 'scheme-preview-large');
    await page.keyboard.press('Escape');
    await sleep(280);

    // ---- 编辑页（内嵌预览 + 全屏预览） ----
    // 客户端路由跳转（**不整页重载**）：全局 context 里已拉到的 schemes 会被重载清空，
    // 编辑页直进时拿不到方案就会显示空态。
    await page.evaluate((id) => {
      window.location.hash = `#/editor/${id}`;
    }, scheme.schemeId);
    try {
      await page.waitForSelector('[data-testid="editor-preview-composition"]', { timeout: 12000 });
    } catch (e) {
      const diag = await page.evaluate(() => ({
        hash: window.location.hash,
        testids: Array.from(document.querySelectorAll('[data-testid]')).map((el) => el.getAttribute('data-testid')).slice(0, 40),
        body: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 400),
      }));
      console.error('编辑页诊断：', JSON.stringify(diag, null, 2));
      await page.screenshot({ path: path.join(SHOTS, 'three-color-debug-editor.png') });
      throw e;
    }
    await sleep(450);
    await page.screenshot({ path: path.join(SHOTS, 'three-color-02-editor-inline.png') });
    const editorInline = await readComposition(page, 'editor-preview');

    await dispatchClick(page, '[data-testid="editor-expand-preview"]');
    await page.waitForSelector('[data-testid="editor-preview-large-composition"]', { timeout: 8000 });
    await sleep(500);
    await page.screenshot({ path: path.join(SHOTS, 'three-color-03-editor-fullscreen.png') });
    const editorLarge = await readComposition(page, 'editor-preview-large');
    await page.keyboard.press('Escape');
    await sleep(250);

    report.push({ detail, editorInline, editorLarge, externalLeak });

    const fmt = (c) =>
      c
        ? [
            `主色 ${c.primaryHex}`,
            `英文 ${c.word?.text}(${c.word?.fill} ${(c.word?.share * 100).toFixed(0)}%) x=${c.word?.x} y=${c.word?.y}`,
            `副标 ${c.subtitle?.text}(${c.subtitle?.fill}) x=${c.subtitle?.x} y=${c.subtitle?.y}`,
            `装饰 ${c.decors
              .map(
                (d) =>
                  `${d.kind}:${d.hex}:${(d.share * 100).toFixed(1)}%:⌀${d.diameter.toFixed(1)}:描边${d.stroke.toFixed(1)}:遮深${d.overlapDepth.toFixed(1)}px:交叠${d.overlapArea.toFixed(0)}px²:离边${d.clearance.toFixed(1)}px`,
              )
              .join(' ')}`,
            `SVG 顺序 ${c.svgOrder.join(' > ')}`,
          ].join('\n    ')
        : 'null';

    console.log('== 详情页全屏 ==\n    ' + fmt(detail));
    console.log('== 编辑页内嵌 ==\n    ' + fmt(editorInline));
    console.log('== 编辑页全屏 ==\n    ' + fmt(editorLarge));

    fs.writeFileSync(
      path.join(SHOTS, 'three-color-report.json'),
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
