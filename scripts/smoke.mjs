/**
 * 端到端冒烟脚本：在真实 Chromium 中跑构建产物 dist/，
 * 覆盖三大功能块 + 设置页同步 + iOS PWA 配置 + 令牌不外发。
 *
 * 用法：
 *   npm run build && npm run smoke
 *   # 自定义浏览器路径：PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser npm run smoke
 *
 * 说明：
 * - 本脚本不访问真实 GitHub：所有 api.github.com 请求被拦截并返回本地 mock 数据，
 *   因此无需任何真实令牌，也不会对任何真实仓库产生写入。
 * - 其它外部域名一律拦截并记录，出现即判定失败（验证「令牌不外发」）。
 * - 断言失败即以非 0 退出码结束。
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

const results = [];
let failed = 0;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed += 1;
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

/** 远端 mock 方案：两个方案用于验证并排对比 */
const REMOTE_SCHEMES = [
  {
    schemeId: 'scheme_smoke_a',
    name: '冒烟方案A',
    styleId: 'polo_sweater',
    assignments: { collar: 'color_001', body: 'color_003', sleeve: 'color_003', hem_rib: null, cuff_rib: null },
    createdAt: '2026-11-27T10:00:00.000Z',
    updatedAt: '2026-11-27T10:00:00.000Z',
    notes: '',
  },
  {
    schemeId: 'scheme_smoke_b',
    name: '冒烟方案B',
    styleId: 'polo_sweater',
    assignments: { collar: 'color_005', body: 'color_010', sleeve: 'color_010', hem_rib: null, cuff_rib: null },
    createdAt: '2026-11-27T11:00:00.000Z',
    updatedAt: '2026-11-27T11:00:00.000Z',
    notes: '',
  },
];

function b64(text) {
  return Buffer.from(text, 'utf-8').toString('base64');
}

/** 静态服务器：把 dist/ 挂到 /color-scheme-site/ 下（与 vite base 一致） */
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
      file = path.join(DIST, 'index.html'); // SPA 回退
    }
    const mime = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.svg': 'image/svg+xml',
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

/** 用原生 setter 写值并派发 input 事件（受控组件可靠写法） */
async function setInput(page, selector, value) {
  await page.$eval(
    selector,
    (el, v) => {
      const proto =
        el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    value,
  );
}

/** 直接派发 click 事件（避免被上层浮层/徽标遮挡导致命中检测失败） */
async function dispatchClick(page, selector) {
  const ok = await page.$eval(selector, (el) => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    return true;
  });
  if (!ok) throw new Error(`未找到元素：${selector}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error('未找到 dist/index.html，请先执行 npm run build');
    process.exit(1);
  }
  const executablePath = resolveChromium();
  if (!executablePath) {
    console.error('未找到 Chromium/Chrome，可用 PUPPETEER_EXECUTABLE_PATH 指定路径');
    process.exit(1);
  }
  console.log(`浏览器：${executablePath}`);

  const puppeteer = require('puppeteer-core');
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}${BASE}`;
  console.log(`被测地址：${baseUrl}\n`);

  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const apiHits = [];
  const authLeak = [];
  // 置为 true 时让 /contents 请求返回 503，用于模拟「连不上远端、只能降级读本地缓存」
  let failContentsGet = false;

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    // 让页面请求绕过 Service Worker，保证 mock 拦截生效（也避免缓存干扰断言）
    if (typeof page.setBypassServiceWorker === 'function') {
      await page.setBypassServiceWorker(true);
    }

    // 拦截所有外部请求：api.github.com 返回 mock，其余一律不外发
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('https://api.github.com/')) {
        apiHits.push({ url, method: req.method(), auth: !!req.headers()['authorization'] });
        // 真实 GitHub API 允许跨域，mock 必须带上同样的 CORS 头，
        // 否则浏览器预检（OPTIONS）失败，前端只会看到 "Failed to fetch"
        const cors = {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers':
            'Authorization, Accept, X-GitHub-Api-Version, Content-Type',
          'Access-Control-Expose-Headers': '*',
        };
        if (req.method() === 'OPTIONS') {
          req.respond({ status: 204, headers: cors, body: '' });
          return;
        }
        // P2-2 回归：模拟「连不上远端」——contents 读取返回 503，
        // 预期前端降级读本地缓存，并且不发起 PUT（不空提交、不用过期缓存覆盖远端）
        if (failContentsGet && req.method() === 'GET' && url.includes('/contents/data/schemes.json')) {
          req.respond({
            status: 503,
            headers: cors,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'mock outage' }),
          });
          return;
        }
        if (req.method() === 'PUT') {
          req.respond({
            status: 200,
            headers: cors,
            contentType: 'application/json',
            body: JSON.stringify({ content: { sha: 'smokesha' } }),
          });
          return;
        }
        if (url.includes('/user')) {
          req.respond({
            status: 200,
            headers: cors,
            contentType: 'application/json',
            body: JSON.stringify({ login: 'smoke-user' }),
          });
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
      // 其余请求：只放行本站资源
      if (url.startsWith(baseUrl) || url.startsWith('data:') || url.startsWith('blob:')) {
        req.continue();
        return;
      }
      authLeak.push(url);
      req.abort();
    });

    // ---------------------------------------------------------------- 一
    console.log('【一】色彩库：色卡 / 大图 / 搜索 / 筛选');
    await page.goto(baseUrl, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="color-grid"]');

    const cardCount = await page.$$eval('[data-testid^="color-card-"]', (els) => els.length);
    check('色彩库渲染 100+ 色卡', cardCount >= 100, `实际 ${cardCount} 张`);

    const totalText = await page.$eval('[data-testid="color-total"]', (el) => el.textContent || '');
    check('显示色卡总数', /共\s*\d+\s*色/.test(totalText), totalText.trim());

    // 点色卡 → 大图 + HEX + 复制按钮
    await page.click('[data-testid="color-card-color_001"]');
    await page.waitForSelector('[data-testid="color-detail-hex"]');
    const hexText = await page.$eval('[data-testid="color-detail-hex"]', (el) => el.textContent?.trim() || '');
    const hexName = await page.$eval('[data-testid="color-detail-name"]', (el) => el.textContent?.trim() || '');
    check('点色卡打开大图并显示 HEX', hexText === '#FFB6C1', `${hexName} ${hexText}`);
    const copyText = await page.$eval('[data-testid="color-detail-copy"]', (el) => el.textContent?.trim() || '');
    check('大图提供「复制 HEX」按钮', copyText.includes('复制 HEX'), copyText);
    const swatchBg = await page.$eval('[data-testid="color-detail-swatch"]', (el) =>
      getComputedStyle(el).backgroundColor,
    );
    check('大图色块底色为所选色', swatchBg === 'rgb(255, 182, 193)', swatchBg);
    // 关闭大图（点遮罩）
    await dispatchClick(page, '[data-testid="color-detail-overlay"]');
    await sleep(200);
    const detailGone = await page.$('[data-testid="color-detail-hex"]');
    check('大图可关闭', detailGone === null);

    // HEX 片段搜索
    await setInput(page, '[data-testid="color-search-input"]', 'FFB');
    await page.waitForFunction(
      () => {
        const g = document.querySelector('[data-testid="color-grid"]');
        return g && Number(g.getAttribute('data-count')) > 0;
      },
      { timeout: 5000 },
    );
    const ffbIds = await page.$$eval('[data-testid^="color-card-"]', (els) =>
      els.map((el) => (el.getAttribute('data-testid') || '').replace('color-card-', '')),
    );
    check('HEX 片段搜索过滤（FFB）', ffbIds.length > 0 && ffbIds.includes('color_001'), `命中 ${ffbIds.length} 张：${ffbIds.join(',')}`);

    // 名称片段搜索
    await setInput(page, '[data-testid="color-search-input"]', '樱');
    await sleep(300);
    const cherryIds = await page.$$eval('[data-testid^="color-card-"]', (els) =>
      els.map((el) => (el.getAttribute('data-testid') || '').replace('color-card-', '')),
    );
    check('名称片段搜索过滤（樱）', cherryIds.length > 0, `命中 ${cherryIds.length} 张：${cherryIds.join(',')}`);

    // 清空搜索后按色相筛选
    await setInput(page, '[data-testid="color-search-input"]', '');
    await sleep(200);
    await page.click('[data-testid="hue-pink"]');
    await sleep(300);
    const pinkCount = await page.$$eval('[data-testid^="color-card-"]', (els) => els.length);
    check('按色相筛选（粉）', pinkCount > 0 && pinkCount < cardCount, `粉色 ${pinkCount} / 全部 ${cardCount}`);

    // 按明度筛选（先清掉色相筛选，得到全量深色数量）
    await page.click('[data-testid="hue-all"]');
    await sleep(200);
    await page.click('[data-testid="lightness-dark"]');
    await sleep(300);
    const darkCount = await page.$$eval('[data-testid^="color-card-"]', (els) => els.length);
    check('按明度筛选（深）', darkCount > 0 && darkCount < cardCount, `深色 ${darkCount} / 全部 ${cardCount}`);
    await page.click('[data-testid="hue-all"]');
    await page.click('[data-testid="lightness-all"]');
    await sleep(200);

    // ---------------------------------------------------------------- 二
    console.log('\n【二】样式库 + 实时换色预览');
    await page.goto(`${baseUrl}#/styles`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="style-card-polo_sweater"]');
    const styleText = await page.$eval('[data-testid="style-card-polo_sweater"]', (el) => el.textContent || '');
    check('样式库展示 polo领卫衣', styleText.includes('polo领卫衣'), styleText.trim().slice(0, 30).replace(/\s+/g, ' '));

    await page.click('[data-testid="style-card-polo_sweater"]');
    await page.waitForSelector('[data-testid="scheme-editor-page"]');
    await page.waitForSelector('[data-testid="polo-sweater-svg"]');

    const pathCount = await page.$$eval('[data-testid^="block-polo-"]', (els) => els.length);
    check('渲染 8 个裁片路径（5 个逻辑色块 + 门襟等物理区域）', pathCount === 8, `实际 ${pathCount} 条`);

    const hitCount = await page.$$eval('[data-testid^="hit-polo-"]', (els) => els.length);
    check('渲染 8 个交互热区', hitCount === 8, `实际 ${hitCount} 条`);

    // Canvas 2D 合成管线：唯一视觉层是 canvas，样式图 DOM 不含 blend/mask/clip-path
    const baseLook = await page.evaluate(() => {
      const pieces = Array.from(document.querySelectorAll('[data-testid^="block-polo-"]'));
      const stage = document.querySelector('[data-testid="polo-sweater-svg"]');
      const cs = stage ? getComputedStyle(stage) : null;
      const canvas = stage ? stage.querySelector('canvas[data-testid="polo-canvas"]') : null;
      const html = stage ? stage.innerHTML : '';
      // 统计整棵子树里是否残留旧的 CSS 合成写法
      const blendNodes = Array.from(stage?.querySelectorAll('*') || []).filter((el) => {
        const s2 = getComputedStyle(el);
        return (
          (s2.backgroundBlendMode && s2.backgroundBlendMode !== 'normal') ||
          (s2.webkitBackgroundBlendMode && s2.webkitBackgroundBlendMode !== 'normal') ||
          (s2.maskImage && s2.maskImage !== 'none') ||
          (s2.webkitMaskImage && s2.webkitMaskImage !== 'none') ||
          (s2.clipPath && s2.clipPath !== 'none')
        );
      }).length;
      return {
        count: pieces.length,
        colors: pieces.map((el) => el.getAttribute('data-color') || ''),
        tex: pieces.map((el) => el.getAttribute('data-tex') || ''),
        probes: pieces.map((el) => el.getAttribute('data-probe') || ''),
        hasCanvas: !!canvas,
        canvasW: canvas ? canvas.width : 0,
        canvasH: canvas ? canvas.height : 0,
        engine: stage ? stage.getAttribute('data-render-engine') : null,
        blendNodes,
        hasPrint: !!stage?.querySelector('[data-testid="polo-print"]'),
        hasStitch: !!stage?.querySelector('[data-testid="polo-stitch"]'),
        stageBg: cs ? cs.backgroundColor : null,
      };
    });
    check('样式图唯一视觉层是 <canvas>（无贴图 div 管线）', baseLook.hasCanvas && baseLook.canvasW > 0, `canvas=${baseLook.canvasW}x${baseLook.canvasH}`);
    check(
      '样式图 DOM 不含 blend / mask / clip-path（WebKit 不依赖的写法全部移除）',
      baseLook.blendNodes === 0,
      `残留合成节点=${baseLook.blendNodes}`,
    );
    check(
      '8 片裁片元信息齐全（data-color / data-tex / data-probe）',
      baseLook.count === 8 &&
        baseLook.colors.length === 8 &&
        baseLook.colors.every((c) => /^#[0-9A-F]{6}$/i.test(c)) &&
        !baseLook.colors.includes('#FFFFFF') &&
        baseLook.tex.every((t) => t.endsWith('.png')) &&
        baseLook.probes.every((p) => /^\d+,\d+$/.test(p)),
      baseLook.colors.join(','),
    );
    check(
      '旧印花 / 缝线装饰层已彻底移除',
      baseLook.hasPrint === false && baseLook.hasStitch === false,
      `print=${baseLook.hasPrint} stitch=${baseLook.hasStitch}`,
    );
    check('Canvas 2D 渲染引擎自检通过（data-render-engine=canvas）', baseLook.engine === 'canvas', `engine=${baseLook.engine}`);
    check('预览底色为干净浅灰 #F2F3F5', baseLook.stageBg === 'rgb(242, 243, 245)', `stage bg=${baseLook.stageBg}`);

    const badges = await page.$$eval('[data-testid="polo-sweater-svg"] text', (els) =>
      els.filter((t) => t.textContent === '必选').length,
    );
    check('未填色时必选色块显示「必选」徽标', badges === 3, `${badges} 个`);

    // —— P1-1：原图态样式图上不得有任何粉色描边 ——
    const strokeDefault = await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="polo-sweater-svg"]');
      const html = stage ? stage.innerHTML : '';
      return {
        strokeNodes: document.querySelectorAll('[data-testid^="stroke-polo-"]').length,
        pinkDeep: html.includes('#FF1493'),
        pinkLight: html.includes('#FF69B4'),
      };
    });
    check(
      '原图态：样式图无粉色描边（无 stroke-* 节点、无 #FF1493/#FF69B4）',
      strokeDefault.strokeNodes === 0 && !strokeDefault.pinkDeep && !strokeDefault.pinkLight,
      `stroke节点=${strokeDefault.strokeNodes} 深粉=${strokeDefault.pinkDeep} 浅粉=${strokeDefault.pinkLight}`,
    );

    // 点衣身色块 → 选色面板 → 选色后 SVG 实时换色
    await dispatchClick(page, '[data-testid="hit-polo-body"]');
    await page.waitForSelector('[data-testid="color-picker-overlay"]');
    await page.click('[data-testid="color-picker-overlay"] [data-testid="color-card-color_001"]');
    await page.waitForFunction(
      () =>
        (
          document
            .querySelector('[data-testid="block-polo-body"]')
            ?.getAttribute('data-color') || ''
        ).toUpperCase() === '#FFB6C1',
      { timeout: 5000 },
    );
    const bodyColor = await page.$eval('[data-testid="block-polo-body"]', (el) =>
      el.getAttribute('data-color'),
    );
    check('点击色块选色后实时换色（data-color）', bodyColor.toUpperCase() === '#FFB6C1', `data-color=${bodyColor}`);

    // Canvas 实际像素：衣身选色后，canvas 上该点的像素必须是「樱花粉被明暗压暗」而不是底色/白
    const bodyPixel = await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="polo-sweater-svg"]');
      const canvas = stage?.querySelector('canvas[data-testid="polo-canvas"]');
      if (!canvas) return null;
      const ctx = canvas.getContext('2d');
      const meta = document.querySelector('[data-testid="block-polo-body"]');
      const [px, py] = (meta?.getAttribute('data-probe') || '0,0').split(',').map(Number);
      const dpr = canvas.width / 1280;
      const d = ctx.getImageData(Math.round(px * dpr), Math.round(py * dpr), 1, 1).data;
      return { r: d[0], g: d[1], b: d[2], a: d[3] };
    });
    check(
      'canvas 实际像素已按选色合成（樱花粉色相、非底色非白）',
      !!bodyPixel &&
        bodyPixel.a > 200 &&
        bodyPixel.r >= bodyPixel.g &&
        Math.abs(bodyPixel.g - bodyPixel.b) <= 16 &&
        bodyPixel.r >= 150 &&
        !(Math.abs(bodyPixel.r - 242) <= 3 && Math.abs(bodyPixel.g - 243) <= 3 && Math.abs(bodyPixel.b - 245) <= 3),
      bodyPixel ? `rgb(${bodyPixel.r},${bodyPixel.g},${bodyPixel.b})` : '无 canvas',
    );

    // —— P1-1：选中衣身后样式图上仍然不得出现粉色描边 ——
    const strokeSelected = await page.evaluate(() => {
      const stage = document.querySelector('[data-testid="polo-sweater-svg"]');
      const html = stage ? stage.innerHTML : '';
      const paths = Array.from(stage?.querySelectorAll('path') || []);
      return {
        strokeNodes: document.querySelectorAll('[data-testid^="stroke-polo-"]').length,
        pinkDeep: html.includes('#FF1493'),
        pinkLight: html.includes('#FF69B4'),
        strokedPaths: paths.filter((p) => (p.getAttribute('stroke') || 'none') !== 'none').length,
      };
    });
    check(
      '选中衣身后：样式图仍无粉色描边（无 stroke-*、无带 stroke 的 path）',
      strokeSelected.strokeNodes === 0 &&
        strokeSelected.strokedPaths === 0 &&
        !strokeSelected.pinkDeep &&
        !strokeSelected.pinkLight,
      `stroke节点=${strokeSelected.strokeNodes} 带stroke的path=${strokeSelected.strokedPaths} 深粉=${strokeSelected.pinkDeep} 浅粉=${strokeSelected.pinkLight}`,
    );

    // —— P1-2：编辑页点「看大图」→ 全屏大图 → 可关闭 ——
    await dispatchClick(page, '[data-testid="editor-expand-preview"]');
    await page.waitForSelector('[data-testid="image-viewer-overlay"]');
    await page.waitForSelector('[data-testid="polo-sweater-svg-large"]');
    const largeCount = await page.$$eval('[data-testid="polo-sweater-svg-large"]', (els) => els.length);
    check('编辑页「看大图」弹出全屏大图', largeCount === 1, `大图层 ${largeCount} 个`);
    const largeStroke = await page.$eval('[data-testid="polo-sweater-svg-large"]', (el) =>
      el.innerHTML.includes('#FF1493') || el.innerHTML.includes('#FF69B4'),
    );
    check('大图中同样无粉色描边', largeStroke === false, `含粉色=${largeStroke}`);
    await dispatchClick(page, '[data-testid="image-viewer-close"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="image-viewer-overlay"]'), {
      timeout: 5000,
    });
    check('大图可关闭返回编辑页', (await page.$('[data-testid="image-viewer-overlay"]')) === null);

    // 领子另选一色，验证色块之间独立
    await dispatchClick(page, '[data-testid="hit-polo-collar"]');
    await page.waitForSelector('[data-testid="color-picker-overlay"]');
    await page.click('[data-testid="color-picker-overlay"] [data-testid="color-card-color_005"]');
    await page.waitForFunction(
      () =>
        (
          document
            .querySelector('[data-testid="block-polo-collar"]')
            ?.getAttribute('data-color') || ''
        ).toUpperCase() === '#B22222',
      { timeout: 5000 },
    );
    const collarColor = await page.$eval('[data-testid="block-polo-collar"]', (el) =>
      el.getAttribute('data-color'),
    );
    const bodyStill = await page.$eval('[data-testid="block-polo-body"]', (el) =>
      el.getAttribute('data-color'),
    );
    check(
      '不同色块独立换色',
      collarColor.toUpperCase() === '#B22222' && bodyStill.toUpperCase() === '#FFB6C1',
      `领=${collarColor} 身=${bodyStill}`,
    );

    // 可选色块未指派 → 跟随衣身
    const hemColor = await page.$eval('[data-testid="block-polo-hem-rib"]', (el) =>
      el.getAttribute('data-color'),
    );
    check('可选色块未指派时跟随衣身色', hemColor.toUpperCase() === '#FFB6C1', `下摆=${hemColor}`);

    // 必选色块未填 → 用实拍图里该裁片的本色，并标记 data-missing
    const sleeveLook = await page.$eval('[data-testid="block-polo-sleeve-left"]', (el) => ({
      color: el.getAttribute('data-color'),
      missing: el.getAttribute('data-missing'),
    }));
    check(
      '未填色的必选色块用实拍图本色并标记 data-missing',
      /^#[0-9A-F]{6}$/i.test(sleeveLook.color) && sleeveLook.missing === 'true',
      `袖=${sleeveLook.color} missing=${sleeveLook.missing}`,
    );

    // ---------------------------------------------------------------- 三
    console.log('\n【三】设置页：配置 / 测试连接 / 同步');
    await page.goto(`${baseUrl}#/settings`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="settings-page"]');

    await setInput(page, '[data-testid="pat-input"]', 'github_pat_SMOKEFAKE_TOKEN_0000');
    await setInput(page, '[data-testid="repo-input"]', 'smoke-user/color-scheme-data');
    await setInput(page, '[data-testid="branch-input"]', 'main');
    await page.click('[data-testid="settings-save"]');
    await page.waitForSelector('[data-testid="settings-message"]');
    const saveMsg = await page.$eval('[data-testid="settings-message"]', (el) => el.textContent?.trim() || '');
    check('设置页可保存 PAT 与仓库配置', saveMsg.includes('配置已保存'), saveMsg);

    // —— 渲染引擎 + 版本号（真机问题诊断入口）——
    const diag = await page.evaluate(() => ({
      engine: document.querySelector('[data-testid="render-engine"]')?.textContent?.trim() || '',
      version: document.querySelector('[data-testid="app-version"]')?.textContent?.trim() || '',
    }));
    check(
      '设置页展示「渲染引擎：canvas」（真机诊断入口）',
      /canvas/.test(diag.engine),
      diag.engine,
    );
    check('设置页展示当前版本号 v8（2.0.3）', /v8/.test(diag.version), diag.version);

    const stored = await page.evaluate(() => ({
      token: localStorage.getItem('cs.github.token'),
      repo: localStorage.getItem('cs.github.repo'),
      branch: localStorage.getItem('cs.github.branch'),
    }));
    check(
      '令牌仅落在 localStorage（cs.github.token）',
      stored.token === 'github_pat_SMOKEFAKE_TOKEN_0000' &&
        stored.repo === 'smoke-user/color-scheme-data' &&
        stored.branch === 'main',
      JSON.stringify(stored),
    );

    // 测试连接（走 /user 与 contents 接口）
    await page.click('[data-testid="settings-test"]');
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="settings-message"]');
        return el && /连接成功|连接失败/.test(el.textContent || '');
      },
      { timeout: 10000 },
    );
    const testMsg = await page.$eval('[data-testid="settings-message"]', (el) => el.textContent?.trim() || '');
    check('测试连接可用', testMsg.includes('连接成功'), testMsg);

    // 立即同步（走 Contents API 读 + 写）
    await page.click('[data-testid="settings-sync"]');
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="settings-message"]');
        return el && /同步完成|同步失败/.test(el.textContent || '');
      },
      { timeout: 10000 },
    );
    const syncMsg = await page.$eval('[data-testid="settings-message"]', (el) => el.textContent?.trim() || '');
    check('立即同步（Contents API 读写）成功', syncMsg.includes('同步完成'), syncMsg);

    const putHit = apiHits.find((h) => h.method === 'PUT');
    check(
      '同步写走 Contents API PUT 且带 Authorization',
      !!putHit && putHit.auth === true && putHit.url.includes('/contents/data/schemes.json'),
      putHit ? putHit.url : '无 PUT',
    );
    const getHit = apiHits.find((h) => h.method === 'GET' && h.url.includes('/contents/data/schemes.json'));
    check('同步读走 Contents API GET', !!getHit && getHit.auth === true, getHit ? getHit.url : '无 GET');

    // P2-2 回归：远端读失败（503）→ 必须降级读本地缓存，且不发起 PUT
    // 旧行为会把过期缓存 / 空结果写回远端（空提交 + 覆盖远端），这里锁死新行为
    const putsBefore = apiHits.filter((h) => h.method === 'PUT').length;
    failContentsGet = true;
    await page.waitForFunction(
      () => {
        const btn = document.querySelector('[data-testid="settings-sync"]');
        return btn && !btn.disabled;
      },
      { timeout: 10000 },
    );
    await page.click('[data-testid="settings-sync"]');
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="settings-message"]');
        return el && /未写回远端|同步失败/.test(el.textContent || '');
      },
      { timeout: 10000 },
    );
    const degradedMsg = await page.$eval('[data-testid="settings-message"]', (el) => el.textContent?.trim() || '');
    check('远端不可用时提示「未写回远端」', degradedMsg.includes('未写回远端'), degradedMsg);
    const putsAfter = apiHits.filter((h) => h.method === 'PUT').length;
    check(
      '远端不可用时不发起 PUT（不空提交 / 不用过期缓存覆盖远端）',
      putsAfter === putsBefore,
      `PUT 次数 ${putsBefore} → ${putsAfter}`,
    );
    failContentsGet = false;

    // ---------------------------------------------------------------- 四
    console.log('\n【四】方案列表 · 并排对比 · 复制');
    await page.goto(`${baseUrl}#/schemes`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="scheme-card"]');
    const schemeCards = await page.$$eval('[data-testid="scheme-card"]', (els) => els.length);
    check('从 GitHub 拉取并展示方案', schemeCards === 2, `${schemeCards} 个方案`);

    const thumbs = await page.$$eval('[data-testid="scheme-card"] svg', (els) => els.length);
    check('方案列表带 SVG 缩略图', thumbs >= 2, `${thumbs} 个缩略图`);

    // —— P1-2：列表页点缩略图 → 看大图 → 可关闭 ——
    await dispatchClick(page, '[data-testid="scheme-card"] [data-testid="scheme-thumb"]');
    await page.waitForSelector('[data-testid="image-viewer-overlay"]');
    await page.waitForSelector('[data-testid="polo-sweater-svg-large"]');
    check('方案列表点缩略图弹出大图', (await page.$('[data-testid="polo-sweater-svg-large"]')) !== null);
    await dispatchClick(page, '[data-testid="image-viewer-close"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="image-viewer-overlay"]'), {
      timeout: 5000,
    });
    check('列表大图可关闭', (await page.$('[data-testid="image-viewer-overlay"]')) === null);

    const dupIds = await page.$$eval('[data-testid="scheme-list-page"] path[id]', (els) => {
      const ids = els.map((e) => e.id);
      return ids.length - new Set(ids).size;
    });
    check('同页多张 SVG 不产生重复 DOM id', dupIds === 0, `重复 ${dupIds} 个`);

    // 勾选两个 → 并排对比
    await page.$$eval('[data-testid="scheme-checkbox"]', (els) => {
      els[0].click();
      els[1].click();
    });
    await sleep(200);
    const compareDisabled = await page.$eval('[data-testid="compare-button"]', (el) => el.disabled);
    check('勾选两个方案后「并排对比」按钮可用', compareDisabled === false);

    await page.click('[data-testid="compare-button"]');
    await page.waitForSelector('[data-testid="compare-side-0"] svg');
    await page.waitForSelector('[data-testid="compare-side-1"] svg');
    const leftCollar = await page.$eval(
      '[data-testid="compare-side-0"] [data-testid="block-polo-collar"]',
      (el) => el.getAttribute('data-color'),
    );
    const rightCollar = await page.$eval(
      '[data-testid="compare-side-1"] [data-testid="block-polo-collar"]',
      (el) => el.getAttribute('data-color'),
    );
    const collarSet = [leftCollar, rightCollar].sort().join(',');
    check(
      '并排对比渲染两个 SVG 且配色不同',
      collarSet === '#B22222,#FFB6C1',
      `左领=${leftCollar} 右领=${rightCollar}`,
    );

    // —— P1-2：横屏自动切「两张大图并排」的沉浸对比模式 ——
    await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2 });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="scheme-compare-page"]')?.getAttribute('data-immersive') === 'true',
      { timeout: 5000 },
    );
    const immersive = await page.evaluate(() => {
      const pageEl = document.querySelector('[data-testid="scheme-compare-page"]');
      const sides = [0, 1].map((i) => document.querySelector(`[data-testid="compare-side-${i}"]`));
      const text = pageEl?.textContent || '';
      return {
        flag: pageEl?.getAttribute('data-immersive'),
        sideFlags: sides.map((s) => s?.getAttribute('data-landscape')),
        sideSvgs: sides.map((s) => (s?.querySelector('svg') ? 1 : 0)),
        hasExit: !!document.querySelector('[data-testid="immersive-exit"]'),
        hasDiffTable: text.includes('色块'),
      };
    });
    check(
      '横屏自动进入沉浸对比（data-immersive=true，两侧均标记横屏）',
      immersive.flag === 'true' && immersive.sideFlags[0] === 'true' && immersive.sideFlags[1] === 'true',
      `flag=${immersive.flag} sides=${JSON.stringify(immersive.sideFlags)}`,
    );
    check(
      '横屏沉浸：两张大图并排渲染',
      immersive.sideSvgs[0] === 1 && immersive.sideSvgs[1] === 1,
      `左=${immersive.sideSvgs[0]} 右=${immersive.sideSvgs[1]}`,
    );
    check(
      '横屏沉浸：隐藏差异表并提供退出按钮',
      !immersive.hasDiffTable && immersive.hasExit,
      `差异表=${immersive.hasDiffTable} 退出按钮=${immersive.hasExit}`,
    );
    // 沉浸模式必须真正「只留两张大图」：底部导航隐藏 + 内容铺满全宽
    const immersiveLayout = await page.evaluate(() => {
      const main = document.querySelector('.app-main');
      const nav = document.querySelector('[data-testid="bottom-nav"]');
      const sides = Array.from(
        document.querySelectorAll('[data-testid="compare-side-0"],[data-testid="compare-side-1"]'),
      );
      const svgs = Array.from(document.querySelectorAll('[data-testid^="compare-side-"] svg'));
      return {
        bodyClass: document.body.classList.contains('immersive-mode'),
        mainWidth: main ? Math.round(main.getBoundingClientRect().width) : 0,
        viewportWidth: window.innerWidth,
        navHidden: nav ? getComputedStyle(nav).display === 'none' : false,
        sideCount: sides.length,
        svgWidths: svgs.map((s) => Math.round(s.getBoundingClientRect().width)),
        svgHeights: svgs.map((s) => Math.round(s.getBoundingClientRect().height)),
      };
    });
    check(
      '横屏沉浸：底部导航隐藏且内容铺满全屏宽度',
      immersiveLayout.bodyClass &&
        immersiveLayout.navHidden &&
        immersiveLayout.mainWidth >= immersiveLayout.viewportWidth - 2,
      `bodyClass=${immersiveLayout.bodyClass} 导航隐藏=${immersiveLayout.navHidden} main宽=${immersiveLayout.mainWidth}/${immersiveLayout.viewportWidth}`,
    );
    check(
      '横屏沉浸：两张大图都撑开（宽度接近半屏）',
      immersiveLayout.sideCount === 2 &&
        immersiveLayout.svgWidths.every((w) => w > immersiveLayout.viewportWidth * 0.35),
      `大图宽=${JSON.stringify(immersiveLayout.svgWidths)} 视口宽=${immersiveLayout.viewportWidth}`,
    );
    // 横屏沉浸下点其中一张 → 单张大图
    await dispatchClick(page, '[data-testid="compare-side-0"] [data-testid="compare-side-thumb"]');
    await page.waitForSelector('[data-testid="image-viewer-overlay"]', { timeout: 5000 });
    check('横屏沉浸下点缩略图仍可看单张大图', (await page.$('[data-testid="polo-sweater-svg-large"]')) !== null);
    await dispatchClick(page, '[data-testid="image-viewer-close"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="image-viewer-overlay"]'), {
      timeout: 5000,
    });
    // 退出沉浸 → 恢复常规布局
    await dispatchClick(page, '[data-testid="immersive-exit"]');
    await page.waitForFunction(
      () => document.querySelector('[data-testid="scheme-compare-page"]')?.getAttribute('data-immersive') === null,
      { timeout: 5000 },
    );
    check('退出横屏沉浸后恢复常规对比布局', (await page.$('[data-testid="immersive-exit"]')) === null);
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await sleep(200);

    // 复制方案 → 进入编辑页生成副本
    await page.goto(`${baseUrl}#/schemes`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="scheme-copy"]');
    await page.click('[data-testid="scheme-copy"]');
    await page.waitForSelector('[data-testid="scheme-editor-page"]');
    const copyName = await page.$eval('[data-testid="scheme-name-input"]', (el) => el.value);
    check('复制方案生成副本并进入编辑页', copyName === '冒烟方案A 副本', copyName);

    // ---------------------------------------------------------------- 五
    console.log('\n【五】iOS PWA 配置');
    await page.goto(`${baseUrl}#/settings`, { waitUntil: 'networkidle2' });
    const head = await page.evaluate(() => {
      const meta = (name) => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') || '';
      const link = (rel) => document.querySelector(`link[rel="${rel}"]`)?.getAttribute('href') || '';
      return {
        capable: meta('apple-mobile-web-app-capable'),
        statusBar: meta('apple-mobile-web-app-status-bar-style'),
        title: meta('apple-mobile-web-app-title'),
        themeColor: meta('theme-color'),
        appleIcon: link('apple-touch-icon'),
        manifest: link('manifest'),
      };
    });
    check('apple-mobile-web-app-capable=yes', head.capable === 'yes', head.capable);
    check('主屏名称为「配色方案」', head.title === '配色方案', head.title);
    check('theme_color 为粉色 #FF69B4', head.themeColor.toLowerCase() === '#ff69b4', head.themeColor);
    check('引用 apple-touch-icon', head.appleIcon.includes('icon-180x180.png'), head.appleIcon);
    check('引用 manifest.json', head.manifest.includes('manifest.json'), head.manifest);

    const manifest = await page.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      const res = await fetch(link ? link.getAttribute('href') : 'manifest.json');
      return res.json();
    });
    check(
      'manifest 名称/主题色/图标正确',
      manifest.name === '配色方案' &&
        manifest.short_name === '配色方案' &&
        manifest.theme_color === '#FF69B4' &&
        manifest.display === 'standalone' &&
        manifest.icons.length >= 2,
      JSON.stringify({
        name: manifest.name,
        short_name: manifest.short_name,
        theme: manifest.theme_color,
        icons: manifest.icons.length,
      }),
    );

    // 粉色主题：主按钮底色 + 次级按钮粉色描边/文字
    const theme = await page.evaluate(() => {
      const primary = document.querySelector('[data-testid="settings-save"]');
      const secondary = document.querySelector('[data-testid="settings-sync"]');
      return {
        primaryBg: primary ? getComputedStyle(primary).backgroundColor : '',
        secondaryBg: secondary ? getComputedStyle(secondary).backgroundColor : '',
        secondaryColor: secondary ? getComputedStyle(secondary).color : '',
      };
    });
    check('主按钮为粉色 #FF69B4', theme.primaryBg === 'rgb(255, 105, 180)', theme.primaryBg);
    check(
      '次级按钮为粉色系',
      theme.secondaryBg === 'rgb(255, 246, 250)' && theme.secondaryColor === 'rgb(194, 24, 91)',
      `底色=${theme.secondaryBg} 文字=${theme.secondaryColor}`,
    );

    // ---------------------------------------------------------------- 六
    console.log('\n【六】安全与产物');
    check('未向 api.github.com 以外的域名外发请求', authLeak.length === 0, authLeak.join(', '));
    const distFiles = fs.readdirSync(path.join(DIST, 'icons'));
    check(
      '图标资源已生成',
      distFiles.includes('icon-180x180.png') && distFiles.includes('icon-512x512.png'),
      distFiles.join(', '),
    );
    const distAll = fs.readdirSync(DIST);
    check('产物含 manifest 与 service worker', distAll.includes('manifest.json') && distAll.includes('sw.js'), distAll.join(', '));
  } finally {
    await browser.close();
    server.close();
  }

  console.log(`\n———— 冒烟结果：${results.length - failed}/${results.length} 通过 ————`);
  if (failed > 0) {
    console.error(`有 ${failed} 项断言失败`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('冒烟脚本异常：', err);
  process.exit(1);
});
