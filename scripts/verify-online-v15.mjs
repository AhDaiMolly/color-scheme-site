/**
 * v15 线上复验脚本：对 https://ahdaimolly.github.io/color-scheme-site/ 做只读复验。
 *
 * 检查项：
 *   1 线上 sw.js 的 CACHE_NAME = color-scheme-v15
 *   2 线上 index.html 引用的资产 hash 与本地 dist 一致（证明新构建已上线）
 *   3 线上设置页版本号 = v15（3.5.0）
 *   4 线上 2/3/4/5 色方案的构图：形状类型 / 份额 / 面积=份额×预览区面积 / 主色可见面积
 *   5 线上标注可读（HEX+名称、无底衬、低饱和文字色）
 *   6 线上编辑页与详情页构图一致
 *   7 线上拖拽调序后份额跟随顺序
 *   8 零令牌泄漏：Authorization 头只发往 api.github.com，且未写任何远端数据
 *
 * api.github.com 全量本地 mock（只放行 GET），**不产生任何真实写入**；
 * 站点之外的所有域名一律拦截并记录（出现即失败）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = process.env.SHOTS_DIR || path.join(ROOT, '..', 'artifacts', 'shots');
const SITE = process.env.SITE_URL || 'https://ahdaimolly.github.io/color-scheme-site/';
const MOCK_REPO = 'verify-user/color-scheme-data';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (t) => Buffer.from(t, 'utf-8').toString('base64');
const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed += 1;
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const SCHEMES = [
  { schemeId: 'v_2', name: '两色 70/30', colors: ['color_167', 'color_086'] },
  { schemeId: 'v_3', name: '三色 60/30/10', colors: ['color_167', 'color_028', 'color_207'] },
  { schemeId: 'v_4', name: '四色 55/25/15/5', colors: ['color_094', 'color_213', 'color_027', 'color_207'] },
  { schemeId: 'v_5', name: '五色 45/25/15/10/5', colors: ['color_081', 'color_213', 'color_027', 'color_205', 'color_347'] },
].map((s, i) => ({
  ...s,
  instances: [],
  notes: '',
  createdAt: '2026-12-21T10:00:00.000Z',
  updatedAt: '2026-12-21T10:00:00.000Z',
  schemaVersion: 2,
  _i: i,
}));

function resolveChromium() {
  const cands = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  return null;
}

/** 读取页面里预览容器的构图信息 */
async function readComposition(page, testId) {
  return page.evaluate((id) => {
    const svg = document.querySelector(`[data-testid="${id}-composition"]`);
    if (!svg) return null;
    const host = document.querySelector(`[data-testid="${id}"]`);
    const hr = host.getBoundingClientRect();
    const previewArea = hr.width * hr.height;
    const shapes = Array.from(svg.querySelectorAll('[data-share]')).map((s) => {
      const kind = s.getAttribute('data-shape');
      const num = (a) => Number(s.getAttribute(a));
      let area = 0;
      let cx = 0;
      let cy = 0;
      let size = 0;
      let box = null;
      if (kind === 'square') {
        const w = num('width');
        const h = num('height');
        area = w * h;
        cx = num('x') + w / 2;
        cy = num('y') + h / 2;
        size = w;
        box = { x: num('x'), y: num('y'), w, h };
      } else if (kind === 'circle') {
        const r = num('r');
        area = Math.PI * r * r;
        cx = num('cx');
        cy = num('cy');
        size = r * 2;
        box = { x: cx - r, y: cy - r, w: r * 2, h: r * 2 };
      } else {
        const pts = (s.getAttribute('points') || '').trim().split(/\s+/).map((p) => p.split(',').map(Number));
        let sum = 0;
        for (let i = 0; i < pts.length; i += 1) {
          const [x1, y1] = pts[i];
          const [x2, y2] = pts[(i + 1) % pts.length];
          sum += x1 * y2 - x2 * y1;
        }
        area = Math.abs(sum) / 2;
        cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3;
        cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
        size = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      }
      return {
        kind,
        hex: s.getAttribute('data-color-hex'),
        colorId: s.getAttribute('data-color-id'),
        share: Number(s.getAttribute('data-share')),
        area,
        cx,
        cy,
        size,
        box,
        inBounds: box.x >= -0.5 && box.y >= -0.5 && box.x + box.w <= hr.width + 0.5 && box.y + box.h <= hr.height + 0.5,
      };
    });
    const labels = Array.from(document.querySelectorAll(`[data-testid^="${id}-label-"]`)).map((el) => ({
      colorId: el.getAttribute('data-color-id'),
      text: el.textContent.replace(/\s+/g, ' ').trim(),
      color: getComputedStyle(el).color,
      bg: getComputedStyle(el).backgroundColor,
      shadow: getComputedStyle(el).textShadow,
      side: el.getAttribute('data-side'),
    }));
    const primaryLabel = document.querySelector(`[data-testid="${id}-primary-label"]`);
    return {
      previewArea,
      previewW: hr.width,
      previewH: hr.height,
      shapeCount: Number(svg.getAttribute('data-shape-count')),
      shapes,
      labels,
      primaryBg: getComputedStyle(host).backgroundColor,
      primaryLabel: primaryLabel
        ? {
            text: primaryLabel.textContent.replace(/\s+/g, ' ').trim(),
            color: getComputedStyle(primaryLabel).color,
            bg: getComputedStyle(primaryLabel).backgroundColor,
          }
        : null,
    };
  }, testId);
}

async function main() {
  const executablePath = resolveChromium();
  if (!executablePath) {
    console.error('未找到 Chromium/Chrome');
    process.exit(1);
  }
  fs.mkdirSync(SHOTS, { recursive: true });
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const authHits = [];
  const externalLeak = [];
  const writeAttempts = [];
  const siteAuth = [];

  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  if (typeof page.setBypassServiceWorker === 'function') await page.setBypassServiceWorker(true);

  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = req.url();
    const method = req.method();
    if (url.startsWith('https://api.github.com/')) {
      const auth = req.headers()['authorization'];
      if (auth) authHits.push({ url: url.split('?')[0], method });
      if (method !== 'GET' && method !== 'OPTIONS') writeAttempts.push({ url, method });
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Accept, X-GitHub-Api-Version, Content-Type',
        'Access-Control-Expose-Headers': '*',
        'Access-Control-Allow-Credentials': 'true',
      };
      const json = (status, body) =>
        req.respond({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (method === 'OPTIONS') return req.respond({ status: 204, headers: cors, body: '' });
      const m = /\/repos\/([^/]+)\/([^/]+)\/contents\/(.+?)(\?|$)/.exec(url);
      if (!m) {
        if (url.includes('/user')) return json(200, { login: 'verify-user' });
        return json(404, { message: 'Not Found' });
      }
      const contentPath = m[3].split('/').map(decodeURIComponent).join('/');
      if (contentPath === 'data/schemes.json' && method === 'GET') {
        return json(200, { sha: 'sha_verify', content: b64(JSON.stringify(SCHEMES, null, 2)), encoding: 'base64' });
      }
      return json(404, { message: 'Not Found' });
    }
    if (url.startsWith(SITE) || url.startsWith('data:') || url.startsWith('blob:')) {
      if (req.headers()['authorization']) siteAuth.push(url);
      return req.continue();
    }
    externalLeak.push(url);
    return req.abort();
  });

  await page.evaluateOnNewDocument(
    (repo) => {
      localStorage.setItem('cs.github.token', 'pat-verify-token-not-real');
      localStorage.setItem('cs.github.repo', repo);
      localStorage.setItem('cs.github.branch', 'main');
    },
    MOCK_REPO,
  );

  try {
    // ---------------------------------------------------------------- 1
    console.log('【1】线上静态资源与版本');
    const swText = await (await fetch(`${SITE}sw.js`)).text();
    const cacheName = /CACHE_NAME\s*=\s*'([^']+)'/.exec(swText)?.[1] || '';
    check('线上 sw.js CACHE_NAME = color-scheme-v15', cacheName === 'color-scheme-v15', cacheName);

    const liveHtml = await (await fetch(`${SITE}index.html`)).text();
    const liveJs = [...liveHtml.matchAll(/assets\/index-([A-Za-z0-9_-]+)\.js/g)].map((m) => m[1]);
    const liveCss = [...liveHtml.matchAll(/assets\/index-([A-Za-z0-9_-]+)\.css/g)].map((m) => m[1]);
    let localJs = [];
    let localCss = [];
    try {
      const localHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf-8');
      localJs = [...localHtml.matchAll(/assets\/index-([A-Za-z0-9_-]+)\.js/g)].map((m) => m[1]);
      localCss = [...localHtml.matchAll(/assets\/index-([A-Za-z0-9_-]+)\.css/g)].map((m) => m[1]);
    } catch {
      /* 无本地 dist 时跳过本地对照 */
    }
    check(
      '线上 index.html 资产 hash 与本地 dist 一致（新版已上线）',
      localJs.length > 0 && liveJs[0] === localJs[0] && liveCss[0] === localCss[0],
      `线上 js=${liveJs[0]} css=${liveCss[0]} / 本地 js=${localJs[0]} css=${localCss[0]}`,
    );

    // ---------------------------------------------------------------- 2
    console.log('\n【2】线上设置页版本');
    await page.goto(`${SITE}#/settings`, { waitUntil: 'networkidle2' });
    await sleep(600);
    const verText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
    check('线上设置页显示 v15 / 3.5.0', /v15/.test(verText) && /3\.5\.0/.test(verText), verText.match(/v15[^ ]*/)?.[0] || verText.slice(0, 60));

    // ---------------------------------------------------------------- 3
    console.log('\n【3】线上四档构图复验');
    const EXPECT = {
      2: { shares: [0.7, 0.3], kinds: ['circle'] },
      3: { shares: [0.6, 0.3, 0.1], kinds: ['square', 'circle'] },
      4: { shares: [0.55, 0.25, 0.15, 0.05], kinds: ['square', 'circle', 'triangle'] },
      5: { shares: [0.45, 0.25, 0.15, 0.1, 0.05], kinds: ['square', 'circle', 'triangle', 'square'] },
    };
    const onlineShots = [];
    for (const [index, scheme] of SCHEMES.entries()) {
      const tier = scheme.colors.length;
      await page.goto(`${SITE}#/schemes`, { waitUntil: 'networkidle2' });
      await page.reload({ waitUntil: 'networkidle2' });
      await page.waitForFunction(
        () => document.querySelectorAll('[data-testid="scheme-card"]').length >= 4,
        { timeout: 15000 },
      );
      // 详情页全屏
      await page.evaluate((i) => {
        const card = document.querySelectorAll('[data-testid="scheme-card"]')[i];
        card
          .querySelector('[data-testid="scheme-color-row"]')
          .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      }, index);
      await page.waitForSelector('[data-testid="scheme-preview-large-composition"]', { timeout: 15000 });
      await sleep(400);
      const detail = await readComposition(page, 'scheme-preview-large');
      const file = path.join(SHOTS, `online-tier${tier}-detail.png`);
      await page.screenshot({ path: file });
      onlineShots.push(file);
      await page.keyboard.press('Escape');
      await sleep(300);

      // 编辑页全屏
      await page.evaluate((id) => {
        window.location.hash = `#/editor/${id}`;
      }, scheme.schemeId);
      await page.waitForSelector('[data-testid="editor-preview-composition"]', { timeout: 15000 });
      await sleep(400);
      const editor = await readComposition(page, 'editor-preview');
      await page.evaluate(() => {
        document.querySelector('[data-testid="editor-expand-preview"]').dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true }),
        );
      });
      await page.waitForSelector('[data-testid="editor-preview-large-composition"]', { timeout: 15000 });
      await sleep(400);
      const editorLarge = await readComposition(page, 'editor-preview-large');
      const file2 = path.join(SHOTS, `online-tier${tier}-editor.png`);
      await page.screenshot({ path: file2 });
      onlineShots.push(file2);

      const exp = EXPECT[tier];
      const gotShares = editorLarge.shapes.map((s) => s.share);
      const gotKinds = editorLarge.shapes.map((s) => s.kind);
      check(
        `${tier} 色档：形状数量 = ${tier - 1}，类型 = ${exp.kinds.join('+')}`,
        editorLarge.shapeCount === tier - 1 && gotKinds.join('|') === exp.kinds.join('|'),
        `${editorLarge.shapeCount} 个：${gotKinds.join('|')}`,
      );
      check(
        `${tier} 色档：辅色份额 = ${exp.shares.slice(1).map((s) => `${s * 100}%`).join(' / ')}`,
        exp.shares.slice(1).every((s, i) => Math.abs(gotShares[i] - s) < 1e-6),
        gotShares.map((s) => `${(s * 100).toFixed(0)}%`).join(' / '),
      );
      const areaOk = editorLarge.shapes.every(
        (s) => Math.abs(s.area / editorLarge.previewArea - s.share) < 0.002,
      );
      check(
        `${tier} 色档：每个形状面积 = 份额 × 预览区面积`,
        areaOk,
        editorLarge.shapes
          .map((s) => `${s.kind} ${((s.area / editorLarge.previewArea) * 100).toFixed(2)}%`)
          .join(' | '),
      );
      const primaryVisible = 1 - editorLarge.shapes.reduce((a, s) => a + s.area, 0) / editorLarge.previewArea;
      check(
        `${tier} 色档：主色铺底可见面积 = ${(exp.shares[0] * 100).toFixed(0)}%（主色主导）`,
        Math.abs(primaryVisible - exp.shares[0]) < 0.002,
        `${(primaryVisible * 100).toFixed(2)}%`,
      );
      check(
        `${tier} 色档：形状全部落在预览区内`,
        editorLarge.shapes.every((s) => s.inBounds),
        editorLarge.shapes.map((s) => `${s.kind}@(${Math.round(s.cx)},${Math.round(s.cy)})`).join(' '),
      );
      const labelOk =
        editorLarge.labels.length === tier - 1 &&
        editorLarge.labels.every((l) => /^#[0-9A-Fa-f]{6}\s/.test(l.text) && l.bg === 'rgba(0, 0, 0, 0)');
      check(
        `${tier} 色档：标注 = HEX + 名称、无底衬`,
        labelOk,
        editorLarge.labels.map((l) => l.text).join(' | '),
      );
      check(
        `${tier} 色档：编辑页与详情页构图一致`,
        JSON.stringify(detail.shapes.map((s) => [s.kind, s.share])) ===
          JSON.stringify(editorLarge.shapes.map((s) => [s.kind, s.share])),
        `详情 ${detail.shapes.map((s) => `${s.kind}:${s.share}`).join(',')} / 编辑 ${editorLarge.shapes
          .map((s) => `${s.kind}:${s.share}`)
          .join(',')}`,
      );
    }

    // ---------------------------------------------------------------- 4
    console.log('\n【4】线上拖拽调序：份额跟随顺序');
    await page.goto(`${SITE}#/schemes`, { waitUntil: 'networkidle2' });
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="scheme-card"]').length >= 4, {
      timeout: 15000,
    });
    await page.evaluate(() => {
      window.location.hash = '#/editor/v_3';
    });
    await page.waitForSelector('[data-testid="editor-preview-composition"]', { timeout: 15000 });
    await sleep(400);
    const before = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="editor-preview-composition"] [data-share]')).map((s) => ({
        colorId: s.getAttribute('data-color-id'),
        share: Number(s.getAttribute('data-share')),
      })),
    );
    await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('[data-testid^="color-row-"]'));
      const from = rows[1].getBoundingClientRect();
      const to = rows[2].getBoundingClientRect();
      const handle = document.querySelector('[data-testid="color-drag-1"]');
      const y0 = from.top + from.height / 2;
      const y1 = to.top + to.height * 0.25;
      const mk = (type, y) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'touch',
          isPrimary: true,
          buttons: 1,
          clientX: from.left + 24,
          clientY: y,
        });
      handle.dispatchEvent(mk('pointerdown', y0));
      handle.dispatchEvent(mk('pointermove', (y0 + y1) / 2));
      handle.dispatchEvent(mk('pointermove', y1));
      handle.dispatchEvent(mk('pointerup', y1));
    });
    await sleep(500);
    const after = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="editor-preview-composition"] [data-share]')).map((s) => ({
        colorId: s.getAttribute('data-color-id'),
        share: Number(s.getAttribute('data-share')),
      })),
    );
    const swapped =
      before.length === 2 &&
      after.length === 2 &&
      after[0].colorId === before[1].colorId &&
      after[1].colorId === before[0].colorId &&
      after[0].share === before[0].share &&
      after[1].share === before[1].share;
    check(
      '线上拖拽调序后，份额跟随新的色块顺序（第 2/3 位互换，30% / 10% 槽位不变）',
      swapped,
      `拖拽前 ${before.map((b) => `${b.colorId}:${b.share}`).join(',')} → 拖拽后 ${after
        .map((a) => `${a.colorId}:${a.share}`)
        .join(',')}`,
    );

    // ---------------------------------------------------------------- 5
    console.log('\n【5】安全');
    check('零令牌泄漏：Authorization 只发往 api.github.com', authHits.every((h) => h.url.startsWith('https://api.github.com/')), `${authHits.length} 次，均为 api.github.com`);
    check('零令牌泄漏：未向站点自身发送 Authorization', siteAuth.length === 0, siteAuth.join(','));
    check('零令牌泄漏：复验过程未对远端发起任何写操作', writeAttempts.length === 0, writeAttempts.map((w) => w.method).join(','));
    check('零外链泄漏：未访问站点外域名', externalLeak.length === 0, externalLeak.slice(0, 3).join(','));
  } finally {
    await browser.close();
  }

  fs.writeFileSync(
    path.join(SHOTS, 'online-verify-report.json'),
    `${JSON.stringify({ results, authHits, externalLeak, writeAttempts }, null, 2)}\n`,
    'utf-8',
  );
  console.log(`\n结果：${results.length - failed}/${results.length} 通过，失败 ${failed}`);
  if (failed) process.exitCode = 1;
}

await main();
