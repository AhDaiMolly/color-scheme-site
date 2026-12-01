/**
 * v9 截图脚本：泊松换色 + 缝线吸附 + 轮廓样条平滑的验收证据（全部在真实 Chromium 里跑真实应用）。
 *
 * 产出：
 *   01_default.png            默认态（未指派颜色＝样式图本色米白）
 *   02_recolor_dark.png       深色换色（领酒红 + 衣身/袖/下摆藏蓝 + 袖口酒红）
 *   03_recolor_contrast.png   撞色换色（领金黄 + 衣身森林绿 + 袖皇家蓝）
 *   04_large_image.png        看大图（放大后同样零描边）
 *   05_landscape_compare.png  横屏沉浸对比
 *   06_engine_tag.png         设置页渲染引擎/版本号诊断（证明用的是 Canvas 2D）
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
const OUT = process.argv[2] || path.join(ROOT, '..', 'artifacts', 'ui_v9');

const COLORS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'colors.json'), 'utf-8'));
const colorIdByHex = (hex) => {
  const hit = COLORS.find((c) => c.hex.toUpperCase() === hex.toUpperCase());
  if (!hit) throw new Error(`颜色库中没有 #${hex}`);
  return hit.id;
};

const REMOTE_SCHEMES = [
  {
    schemeId: 'scheme_ui_a',
    name: '方案A · 酒红领藏蓝身',
    styleId: 'polo_sweater',
    assignments: {
      collar: colorIdByHex('8B0000'),
      body: colorIdByHex('000080'),
      sleeve: colorIdByHex('000080'),
      hem_rib: colorIdByHex('000080'),
      cuff_rib: colorIdByHex('8B0000'),
    },
    createdAt: '2026-11-27T10:00:00.000Z',
    updatedAt: '2026-12-01T02:00:00.000Z',
    notes: '',
  },
  {
    schemeId: 'scheme_ui_b',
    name: '方案B · 金黄领绿身',
    styleId: 'polo_sweater',
    assignments: {
      collar: colorIdByHex('FFD700'),
      body: colorIdByHex('228B22'),
      sleeve: colorIdByHex('4169E1'),
      hem_rib: colorIdByHex('228B22'),
      cuff_rib: colorIdByHex('FFD700'),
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

/** 按「色块列表行 → 选色面板 → 色卡」的真实交互路径给某个逻辑色块上色 */
async function pickColor(page, blockId, hex) {
  const colorId = colorIdByHex(hex);
  await dispatchClick(page, `[data-testid="block-row-${blockId}"] button`);
  await page.waitForSelector('[data-testid="color-picker-overlay"]');
  await dispatchClick(page, `[data-testid="color-picker-overlay"] [data-testid="color-card-${colorId}"]`);
  await page.waitForFunction(() => !document.querySelector('[data-testid="color-picker-overlay"]'));
  await sleep(350);
}

async function shootStage(page, file) {
  const el = await page.$('[data-testid="polo-sweater-svg"]');
  if (!el) throw new Error('找不到样式图 stage');
  await el.screenshot({ path: path.join(OUT, file) });
  console.log('截图：' + file);
}

/** 读取画布上若干点的实际像素（证明真的换色了，而不是贴图没加载） */
async function probePixels(page) {
  return page.evaluate(() => {
    const c = document.querySelector('[data-testid="polo-canvas"]');
    if (!c) return null;
    const ctx = c.getContext('2d');
    // canvas 后备存储 = 逻辑尺寸 × dpr；getImageData 用的是后备存储坐标
    const dpr = c.width / 1280;
    const pts = {
      collar: [399, 182],
      body: [555, 577],
      sleeve_left: [201, 376],
      sleeve_right: [862, 433],
      hem: [250, 774],
      cuff_left: [319, 537],
    };
    const out = {};
    for (const [k, [x, y]] of Object.entries(pts)) {
      const d = ctx.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data;
      out[k] = `${d[0]},${d[1]},${d[2]}`;
    }
    return out;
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

    // ---------- ① 默认态 ----------
    await page.goto(`${baseUrl}#/editor/new/polo_sweater`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="polo-sweater-svg"]');
    await page.waitForFunction(() => {
      const c = document.querySelector('[data-testid="polo-canvas"]');
      if (!c) return false;
      try {
        const d = c.getContext('2d').getImageData(400, 180, 1, 1).data;
        return d[3] > 0;
      } catch {
        return false;
      }
    }, { timeout: 15000 });
    await sleep(500);
    await shootStage(page, '01_default.png');
    console.log('默认态像素：', JSON.stringify(await probePixels(page)));

    // ---------- ② 深色换色 ----------
    await pickColor(page, 'collar', '8B0000');
    await pickColor(page, 'body', '000080');
    await pickColor(page, 'sleeve', '000080');
    await pickColor(page, 'hem_rib', '000080');
    await pickColor(page, 'cuff_rib', '8B0000');
    await shootStage(page, '02_recolor_dark.png');
    console.log('深色换色像素：', JSON.stringify(await probePixels(page)));

    // ---------- ③ 撞色换色 ----------
    await pickColor(page, 'collar', 'FFD700');
    await pickColor(page, 'body', '228B22');
    await pickColor(page, 'sleeve', '4169E1');
    await pickColor(page, 'hem_rib', '228B22');
    await pickColor(page, 'cuff_rib', 'FFD700');
    await shootStage(page, '03_recolor_contrast.png');
    console.log('撞色换色像素：', JSON.stringify(await probePixels(page)));

    // ---------- ④ 看大图 ----------
    await dispatchClick(page, '[data-testid="editor-expand-preview"]');
    await page.waitForSelector('[data-testid="image-viewer-overlay"]');
    await page.waitForSelector('[data-testid="polo-sweater-svg-large"]');
    await sleep(600);
    await page.screenshot({ path: path.join(OUT, '04_large_image.png') });
    console.log('截图：04_large_image.png');
    await dispatchClick(page, '[data-testid="image-viewer-close"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="image-viewer-overlay"]'));

    // ---------- ⑤ 横屏沉浸对比 ----------
    await page.goto(`${baseUrl}#/settings`, { waitUntil: 'networkidle2' });
    await page.evaluate(() => {
      localStorage.setItem('cs.github.token', 'github_pat_UI_SCREENSHOT_FAKE');
      localStorage.setItem('cs.github.repo', 'mock-user/color-scheme-data');
      localStorage.setItem('cs.github.branch', 'main');
    });
    await page.setViewport({ width: 1180, height: 820, deviceScaleFactor: 2 });
    await page.goto(`${baseUrl}#/schemes`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="scheme-card"]');
    await page.goto(`${baseUrl}#/compare/scheme_ui_a/scheme_ui_b`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="compare-side-0"] svg');
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="scheme-compare-page"]')?.getAttribute('data-immersive') ===
        'true',
      { timeout: 8000 },
    );
    await sleep(700);
    await page.screenshot({ path: path.join(OUT, '05_landscape_compare.png') });
    console.log('截图：05_landscape_compare.png');

    // ---------- ⑥ 设置页引擎诊断 ----------
    await page.setViewport({ width: 900, height: 1400, deviceScaleFactor: 2 });
    await page.goto(`${baseUrl}#/settings`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="settings-engine-tag"]', { timeout: 10000 }).catch(() => {});
    await sleep(500);
    const diag = await page.evaluate(() => {
      const txt = document.body.innerText;
      const m = txt.match(/v\d+\s*[（(][^）)]*[）)]/);
      const e = txt.match(/canvas[^\n]{0,30}/);
      return { version: m ? m[0] : null, engine: e ? e[0] : null };
    });
    console.log('设置页诊断：', JSON.stringify(diag));
    await page.screenshot({ path: path.join(OUT, '06_engine_tag.png') });
    console.log('截图：06_engine_tag.png');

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
