/**
 * UI 截图脚本（本次需求专项）：无粉色描边 / 看大图 / 横屏沉浸对比。
 *
 * 在真实 Chromium 里打开构建产物 dist/：
 *   ① 配色编辑界面选中「衣身」——样式图上没有任何粉色描边（只有列表行粉色高亮）
 *   ② 点「看大图」弹出的全屏大图
 *   ③ 横屏下两方案并排大图的沉浸对比
 *
 * 不碰真实 GitHub：api.github.com 全部 mock，其余外部请求一律拦截。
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
const OUT = process.argv[2] || path.join(ROOT, '..', 'artifacts', 'ui');

const REMOTE_SCHEMES = [
  {
    schemeId: 'scheme_ui_a',
    name: '方案A · 酒红领米白衣身',
    styleId: 'polo_sweater',
    assignments: {
      collar: 'color_010',
      body: 'color_102',
      sleeve: 'color_010',
      hem_rib: 'color_010',
      cuff_rib: 'color_010',
    },
    createdAt: '2026-11-27T10:00:00.000Z',
    updatedAt: '2026-12-01T02:00:00.000Z',
    notes: '',
  },
  {
    schemeId: 'scheme_ui_b',
    name: '方案B · 樱桃红撞色',
    styleId: 'polo_sweater',
    assignments: {
      collar: 'color_003',
      body: 'color_010',
      sleeve: 'color_001',
      hem_rib: 'color_010',
      cuff_rib: 'color_003',
    },
    createdAt: '2026-11-27T11:00:00.000Z',
    updatedAt: '2026-12-01T03:00:00.000Z',
    notes: '',
  },
];

function b64(text) {
  return Buffer.from(text, 'utf-8').toString('base64');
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
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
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
    '/usr/local/bin/browser',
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('https://api.github.com/')) {
        const cors = {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Accept, X-GitHub-Api-Version, Content-Type',
          'Access-Control-Expose-Headers': '*',
        };
        if (req.method() === 'OPTIONS') {
          req.respond({ status: 204, headers: cors, body: '' });
          return;
        }
        req.respond({
          status: 200,
          headers: cors,
          contentType: 'application/json',
          body: JSON.stringify({
            sha: 'remotesha',
            content: b64(JSON.stringify(REMOTE_SCHEMES)),
            encoding: 'base64',
          }),
        });
        return;
      }
      if (url.startsWith(baseUrl) || url.startsWith('data:') || url.startsWith('blob:')) {
        req.continue();
        return;
      }
      req.respond({ status: 204, body: '' });
    });

    // ---------- ① 编辑界面选中「衣身」，样式图无粉色描边 ----------
    await page.goto(`${baseUrl}#/editor/new/polo_sweater`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="polo-sweater-svg"]');
    await dispatchClick(page, '[data-testid="hit-polo-body"]');
    await page.waitForSelector('[data-testid="color-picker-overlay"]');
    await dispatchClick(page, '[data-testid="color-picker-overlay"] [data-testid="color-card-color_102"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="color-picker-overlay"]'));
    await sleep(300);

    const strokeInfo = await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="polo-sweater-svg"]');
      const html = stage ? stage.innerHTML : '';
      const activeRow = document.querySelector('[data-testid="block-row-body"]');
      return {
        strokeNodes: document.querySelectorAll('[data-testid^="stroke-polo-"]').length,
        pinkDeep: html.includes('#FF1493'),
        pinkLight: html.includes('#FF69B4'),
        strokedPaths: Array.from(stage?.querySelectorAll('path') || []).filter(
          (p) => (p.getAttribute('stroke') || 'none') !== 'none',
        ).length,
        activeRowBorder: activeRow ? getComputedStyle(activeRow).borderColor : null,
      };
    });
    console.log('样式图描边检查：', JSON.stringify(strokeInfo));

    await page.screenshot({ path: path.join(OUT, '01_editor_no_pink_stroke.png') });
    console.log('截图：01_editor_no_pink_stroke.png');
    const stageEl = await page.$('[data-testid="polo-sweater-svg"]');
    if (stageEl) {
      await stageEl.screenshot({ path: path.join(OUT, '01b_editor_svg_only.png') });
      console.log('截图：01b_editor_svg_only.png');
    }

    // ---------- ② 点「看大图」 ----------
    await dispatchClick(page, '[data-testid="editor-expand-preview"]');
    await page.waitForSelector('[data-testid="image-viewer-overlay"]');
    await page.waitForSelector('[data-testid="polo-sweater-svg-large"]');
    await sleep(400);
    await page.screenshot({ path: path.join(OUT, '02_large_image.png') });
    console.log('截图：02_large_image.png');
    await dispatchClick(page, '[data-testid="image-viewer-close"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="image-viewer-overlay"]'));

    // ---------- ③ 横屏沉浸对比 ----------
    await page.setViewport({ width: 900, height: 1400, deviceScaleFactor: 2 });
    // 先写入 GitHub 接入配置（占位令牌，api.github.com 已被 mock），否则方案列表不拉远端
    await page.goto(`${baseUrl}#/settings`, { waitUntil: 'networkidle2' });
    await page.evaluate(() => {
      localStorage.setItem('cs.github.token', 'github_pat_UI_SCREENSHOT_FAKE');
      localStorage.setItem('cs.github.repo', 'mock-user/color-scheme-data');
      localStorage.setItem('cs.github.branch', 'main');
    });
    await page.goto(`${baseUrl}#/schemes`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="scheme-card"]');
    await page.setViewport({ width: 1180, height: 820, deviceScaleFactor: 2 });
    await page.goto(`${baseUrl}#/compare/scheme_ui_a/scheme_ui_b`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="compare-side-0"] svg');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="scheme-compare-page"]')?.getAttribute('data-immersive') ===
        'true',
      { timeout: 8000 },
    );
    await sleep(500);
    const immersiveInfo = await page.evaluate(() => ({
      immersive: document.querySelector('[data-testid="scheme-compare-page"]')?.getAttribute('data-immersive'),
      hasExit: !!document.querySelector('[data-testid="immersive-exit"]'),
      svgs: document.querySelectorAll('[data-testid="scheme-compare-page"] svg').length,
    }));
    console.log('横屏沉浸状态：', JSON.stringify(immersiveInfo));
    await page.screenshot({ path: path.join(OUT, '03_landscape_compare.png') });
    console.log('截图：03_landscape_compare.png');

    // 附：竖屏常规对比（用于说明「竖屏保持现状」）
    await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2 });
    await page.goto(`${baseUrl}#/compare/scheme_ui_a/scheme_ui_b`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="compare-side-0"] svg');
    await sleep(400);
    await page.screenshot({ path: path.join(OUT, '04_portrait_compare.png') });
    console.log('截图：04_portrait_compare.png');

    console.log('\n全部截图已输出到：' + OUT);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
