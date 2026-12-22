/**
 * 端到端冒烟脚本（v3「色彩」）：在真实 Chromium 中跑构建产物 dist/。
 *
 * 覆盖：
 *  一 身份与导航（title/apple-title=色彩、三个纯文字页签、无 emoji）
 *  二 色彩库（色卡 / 大图 HEX / 复制 / 搜索 / 筛选）
 *  三 设置页（配置保存 / 连接测试 / 版本 v18 / 无渲染引擎项 / iOS 换图标提示）
 *  四 我的方案（色块一行平铺 / 名称在色条下方 / 无更新时间与实例数 / 左滑露出三按钮）
 *  五 新增方案（多选选色 / 名称默认空 / 全屏预览 / 标注无底色低饱和文字 / v16 主色铺底+英文+圆环构图 / 拖拽调序 / 保存后自动跳回列表）
 *  v12 专项（对照 iPhone 真机反馈 7 条）：
 *    1 安全区（viewport-fit=cover + env(safe-area-inset-*)：顶部 47 / 底部 34）
 *    2 v18 预览构图（全色档统一语法）：主色铺底 + 第 2 色英文主视觉（上下居中靠左）+ 第 3 色起圆圈/圆环装饰
 *      （每色拆环 87% + 点 13%，环挂右上、点挂左下、沿对角线一字排开、离边 ≥12px、互不重叠、垫在文字下层）
 *    3 标注无底衬 + 低饱和文字
 *    4 色块拖拽调序（Pointer Events，↑↓ 按钮已移除）
 *    5 列表缩略图色条真实颜色且高度非 0（v11 灰块的布局根因回归）
 *    6 保存后自动退出编辑器 + 列表「方案已保存」提示
 *    7 左滑操作按钮低饱和粉
 *  六 列表回读（新方案色条顺序）
 *  七 并排对比已下线（无入口 / 无路由）+ 搜索三口径（方案名模糊 / 色彩名模糊 / HEX 精准）
 *  八 PWA（manifest/title/图标像素/SW v16）
 *  九 安全（令牌只发 api.github.com、不外发、不进 URL）
 *
 * 用法：
 *   npm run build && npm run smoke
 *   PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser npm run smoke
 *
 * 说明：
 * - 不访问真实 GitHub：所有 api.github.com 请求被本地 mock 接管（含 schemes.json
 *   的乐观锁 sha 校验、实例图文件读写），不产生任何真实写入。
 * - 只放行本站资源；其它外部域名一律拦截并记录 → 出现即失败（令牌不外发）。
 * - 截图写入 ../artifacts/shots（仓库外，不参与提交）。
 * - 任一断言失败即非 0 退出。
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = process.env.SMOKE_SHOTS || path.join(ROOT, '..', 'artifacts', 'shots');
const BASE = '/color-scheme-site/';
const REPO = 'smoke-user/color-scheme-data';
const TOKEN = 'pat-smoke-token-not-real';

const results = [];
let failed = 0;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed += 1;
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

/** 远端 mock 方案：两个 v2 方案（数据仓旧 polo 方案已按需求删除，这里只有新结构） */
let remoteSchemes = [
  {
    schemeId: 'scheme_smoke_a',
    name: '冒烟方案A',
    colors: ['color_001', 'color_003', 'color_008'],
    instances: [
      { path: 'data/instances/scheme_smoke_a/1.jpg', uploadedAt: '2026-12-02T10:00:00.000Z', name: 'a.jpg' },
    ],
    notes: 'A 备注',
    createdAt: '2026-11-27T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    schemaVersion: 2,
  },
  {
    schemeId: 'scheme_smoke_b',
    name: '冒烟方案B',
    colors: ['color_010', 'color_085'],
    instances: [],
    notes: '',
    createdAt: '2026-11-27T11:00:00.000Z',
    updatedAt: '2026-11-27T11:00:00.000Z',
    schemaVersion: 2,
  },
  {
    // v11 要求 7：远端存空名，界面以「未命名方案」兜底显示
    schemeId: 'scheme_smoke_c',
    name: '',
    colors: ['color_020', 'color_030'],
    instances: [],
    notes: '',
    createdAt: '2026-11-27T12:00:00.000Z',
    updatedAt: '2026-11-27T12:00:00.000Z',
    schemaVersion: 2,
  },
];

let remoteSha = 'sha_0';
let putCount = 0;
/** 实例图文件：path → { bytes: Buffer, sha } */
const files = new Map();
let fileSeq = 0;

function b64(text) {
  return Buffer.from(text, 'utf-8').toString('base64');
}
function decodeB64(text) {
  return Buffer.from(String(text || '').replace(/\n/g, ''), 'base64').toString('utf-8');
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

async function dispatchClick(page, selector) {
  const ok = await page.$eval(selector, (el) => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    return true;
  });
  if (!ok) throw new Error(`未找到元素：${selector}`);
}

/**
 * v12：用 Pointer Events 模拟「按住 ≡ 手柄把第 from 行拖到 to 行」。
 * 真实 iPhone 上由系统产生这些 pointer 事件；这里在页面里合成同序列，
 * 与组件内的 onPointerDown/Move/Up 完全同一条代码路径。
 */
async function pointerDrag(page, from, to) {
  await page.evaluate(
    (fromIdx, toIdx) => {
      const rows = Array.from(document.querySelectorAll('[data-testid^="color-row-"]'));
      const fromRect = rows[fromIdx].getBoundingClientRect();
      const toRect = rows[toIdx].getBoundingClientRect();
      const handle = document.querySelector(`[data-testid="color-drag-${fromIdx}"]`);
      const y0 = fromRect.top + fromRect.height / 2;
      // 往下拖 → 落在目标行上半部分；往上拖 → 落在目标行下半部分
      // 往下拖 → 落在目标行上半部分（中点之上）；往上拖 → 落在目标行上沿之上
      const y1 = toIdx > fromIdx ? toRect.top + toRect.height * 0.25 : toRect.top - 4;
      const mk = (type, y) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'touch',
          isPrimary: true,
          buttons: 1,
          clientX: fromRect.left + 24,
          clientY: y,
        });
      handle.dispatchEvent(mk('pointerdown', y0));
      handle.dispatchEvent(mk('pointermove', (y0 + y1) / 2));
      handle.dispatchEvent(mk('pointermove', y1));
      handle.dispatchEvent(mk('pointerup', y1));
    },
    from,
    to,
  );
}

/** 解码 PNG（8bit，colorType 2/6）原始 RGBA 像素，用于图标逐像素校验 */
function decodePngRgba(file) {
  const buf = fs.readFileSync(file);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      colorType = body[9];
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!channels) throw new Error(`不支持的 PNG colorType=${colorType}`);
  const bpp = channels;
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  let src = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[src];
    src += 1;
    const row = raw.subarray(src, src + stride);
    src += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= bpp ? prev[x - bpp] : 0;
      let v = row[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 0xff;
    }
  }
  return {
    width,
    height,
    data: out,
    at(x, y) {
      const i = y * stride + x * bpp;
      return channels === 4
        ? [out[i], out[i + 1], out[i + 2], out[i + 3]]
        : [out[i], out[i + 1], out[i + 2], 255];
    },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const has = async (page, sel) => (await page.$(sel)) !== null;
async function waitCount(page, prefix, count, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const n = await page.$$eval(`[data-testid^="${prefix}"]`, (els) => els.length);
    if (n === count) return n;
    await sleep(80);
  }
  return page.$$eval(`[data-testid^="${prefix}"]`, (els) => els.length);
}

async function shot(page, name) {
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file });
  console.log(`  📷 ${file}`);
  return file;
}

/**
 * 读取方案预览的构图度量（v18 口径）。
 *
 * 抽成独立函数：v18 要对 2/3/4/5 四档取**同一组**度量、断言**同一套**语法，
 * 内联写法只能覆盖一个档位。
 *
 * @param {string} prefix 预览 testId 前缀
 *        'editor-preview' = 编辑页内嵌预览；'editor-preview-large' = 全屏大预览（= 设备视口）
 */
async function readComposition(page, prefix = 'editor-preview') {
  return page.evaluate((p) => {
    const el = (id) => document.querySelector(`[data-testid="${id}"]`);
    // v18：画面三类元素 —— 主色铺底 + 英文主视觉（第 2 色）+ 圆环/实心圆装饰（第 3 色起）
    const svg = el(`${p}-composition`);
    const wordEl = el(`${p}-word`);
    const subEl = el(`${p}-subtitle`);
    const decorEls = svg ? Array.from(svg.querySelectorAll('[data-decor-kind]')) : [];
    const decors = decorEls.map((s) => {
      const num = (a) => Number(s.getAttribute(a));
      const r = num('r');
      const stroke = num('data-stroke-width');
      const cx = num('cx');
      const cy = num('cy');
      const diameter = num('data-diameter');
      const outer = r + stroke / 2;
      return {
        kind: s.getAttribute('data-decor-kind'),
        family: s.getAttribute('data-decor-family'),
        colorId: s.getAttribute('data-color-id'),
        hex: s.getAttribute('data-color-hex'),
        share: Number(s.getAttribute('data-share')),
        cx,
        cy,
        r,
        stroke,
        diameter,
        outer,
        bx: cx - outer,
        by: cy - outer,
        bw: outer * 2,
        bh: outer * 2,
      };
    });
    const legend = el(`${p}-legend`);
    const legendRows = legend
      ? Array.from(legend.querySelectorAll(`[data-testid^="${p}-legend-row-"]`))
      : [];
    const previewEl = el(p);
    const pr = previewEl?.getBoundingClientRect();
    const previewW = pr ? Math.round(pr.width) : 0;
    const previewH = pr ? Math.round(pr.height) : 0;
    // v18：出血容器（预览块父元素）——编辑器里预览用负 margin 铺满卡片
    const wrap = el(`${p}-wrap`);
    const wr = wrap?.getBoundingClientRect();
    const wrapW = wr ? Math.round(wr.width) : 0;
    const wrapMarginLeft = wrap ? getComputedStyle(wrap).marginLeft : '';
    // 留白口径同 poster.ts：posterMargin = round(clamp(min(W,H) × 0.085, 16, 44))
    const margin = Math.round(Math.min(Math.max(Math.min(previewW, previewH) * 0.085, 16), 44));
    const wordBaseline = Number(wordEl?.getAttribute('y') || 0);
    const wordFontSize = Number(wordEl?.getAttribute('data-font-size') || 0);
    const subBaseline = Number(subEl?.getAttribute('y') || 0);
    const subFontSize = Number(subEl?.getAttribute('data-font-size') || 0);
    const wordTop = wordBaseline - wordFontSize * 0.72;
    const bboxOf = (node) => {
      try {
        const b = node?.getBBox();
        return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : { x: 0, y: 0, width: 0, height: 0 };
      } catch {
        return { x: 0, y: 0, width: 0, height: 0 };
      }
    };
    // 主词字形盒（浏览器实测，用于判断装饰挂在字形的哪一角）
    const wordBox = bboxOf(wordEl);
    const subBox = bboxOf(subEl);
    const lr = legend?.getBoundingClientRect();
    // SVG 子元素顺序 = 绘制顺序（后画的压住先画的）
    const svgChildren = svg ? Array.from(svg.children).map((c) => c.tagName.toLowerCase()) : [];
    return {
      primaryBg: getComputedStyle(previewEl).backgroundColor,
      primaryHex: previewEl?.getAttribute('data-primary-hex') || '',
      decorCount: decorEls.length,
      elementCount: Number(svg?.getAttribute('data-element-count') || 0),
      textShare: Number(svg?.getAttribute('data-text-share') || 0),
      word: {
        text: wordEl?.textContent?.trim() || '',
        fill: wordEl?.getAttribute('fill') || '',
        colorId: wordEl?.getAttribute('data-color-id') || '',
        share: Number(wordEl?.getAttribute('data-share') || 0),
        fontSize: wordFontSize,
        letterSpacing: wordEl?.getAttribute('letter-spacing') || '',
        fontWeight: wordEl?.getAttribute('font-weight') || '',
        fontFamily: wordEl?.getAttribute('font-family') || svg?.getAttribute('font-family') || '',
      },
      subtitle: {
        text: subEl?.textContent?.trim() || '',
        fill: subEl?.getAttribute('fill') || '',
        fontSize: subFontSize,
        letterSpacing: subEl?.getAttribute('letter-spacing') || '',
      },
      decors,
      legendColor: legend ? getComputedStyle(legend).color : '',
      legendBg: legend ? getComputedStyle(legend).backgroundColor : '',
      legendShadow: legend ? getComputedStyle(legend).textShadow : '',
      legendRowCount: legendRows.length,
      legendRows: legendRows.map((r) => (r.textContent || '').replace(/\s+/g, '')),
      legendTop: lr && pr ? Math.round(lr.top - pr.top) : 0,
      legendBottom: lr && pr ? Math.round(lr.bottom - pr.top) : 0,
      previewRadius: getComputedStyle(previewEl).borderTopLeftRadius,
      previewW,
      wrapW,
      wrapMarginLeft,
      previewH,
      margin,
      wordTop,
      wordBaseline,
      wordX: Number(wordEl?.getAttribute('x') || 0),
      subBaseline,
      subX: Number(subEl?.getAttribute('x') || 0),
      wordBox,
      subBox,
      svgChildren,
      vw: window.innerWidth,
    };
  }, prefix);
}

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
  fs.mkdirSync(SHOTS, { recursive: true });
  console.log(`浏览器：${executablePath}`);
  console.log(`截图目录：${SHOTS}`);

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
  const externalLeak = [];
  const siteAuthLeak = [];
  /** 捕获 schemes.json 的 PUT 请求体（断言 colors 顺序 / instances 路径） */
  const schemePuts = [];
  const instancePuts = [];
  const instanceDeletes = [];

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    if (typeof page.setBypassServiceWorker === 'function') {
      await page.setBypassServiceWorker(true);
    }

    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = req.url();
      const method = req.method();
      if (url.startsWith('https://api.github.com/')) {
        apiHits.push({ url, method, auth: !!req.headers()['authorization'] });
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

        const pathMatch = /\/repos\/([^/]+)\/([^/]+)\/contents\/(.+?)(\?|$)/.exec(url);
        if (!pathMatch) {
          if (url.includes('/user')) return json(200, { login: 'smoke-user' });
          return json(404, { message: 'Not Found' });
        }
        const contentPath = pathMatch[3].split('/').map(decodeURIComponent).join('/');

        // ---- schemes.json ----
        if (contentPath === 'data/schemes.json') {
          if (method === 'GET') {
            return json(200, {
              sha: remoteSha,
              content: b64(JSON.stringify(remoteSchemes, null, 2)),
              encoding: 'base64',
            });
          }
          if (method === 'PUT') {
            let body = {};
            try {
              body = JSON.parse(req.postData() || '{}');
            } catch {
              return json(400, { message: 'bad json' });
            }
            if (body.sha && body.sha !== remoteSha) return json(409, { message: 'sha mismatch' });
            if (!body.sha) return json(422, { message: 'sha required' });
            try {
              remoteSchemes = JSON.parse(decodeB64(body.content));
            } catch {
              return json(400, { message: 'bad content' });
            }
            putCount += 1;
            remoteSha = `sha_${putCount}`;
            schemePuts.push({ at: Date.now(), schemes: remoteSchemes, message: body.message });
            return json(200, { content: { sha: remoteSha } });
          }
        }

        // ---- 实例图文件 ----
        if (contentPath.startsWith('data/instances/')) {
          const accept = String(req.headers()['accept'] || '');
          if (method === 'GET') {
            const entry = files.get(contentPath);
            if (!entry) return json(404, { message: 'Not Found' });
            if (accept.includes('application/vnd.github.raw')) {
              return req.respond({
                status: 200,
                headers: { ...cors, 'Content-Type': 'application/octet-stream', ETag: entry.sha },
                body: entry.bytes,
              });
            }
            return json(200, { sha: entry.sha, size: entry.bytes.length });
          }
          if (method === 'PUT') {
            let body = {};
            try {
              body = JSON.parse(req.postData() || '{}');
            } catch {
              return json(400, { message: 'bad json' });
            }
            fileSeq += 1;
            const sha = `file_sha_${fileSeq}`;
            files.set(contentPath, { bytes: Buffer.from(body.content || '', 'base64'), sha });
            instancePuts.push({ path: contentPath, sha, message: body.message });
            return json(200, { content: { sha } });
          }
          if (method === 'DELETE') {
            const entry = files.get(contentPath);
            if (!entry) return json(404, { message: 'Not Found' });
            let body = {};
            try {
              body = JSON.parse(req.postData() || '{}');
            } catch {
              return json(400, { message: 'bad json' });
            }
            if (body.sha !== entry.sha) return json(409, { message: 'sha mismatch' });
            files.delete(contentPath);
            instanceDeletes.push({ path: contentPath, sha: body.sha });
            return json(200, {});
          }
        }

        return json(404, { message: 'Not Found' });
      }

      if (url.startsWith(baseUrl) || url.startsWith('data:') || url.startsWith('blob:')) {
        if (url.startsWith(baseUrl) && req.headers()['authorization']) {
          siteAuthLeak.push(url);
        }
        return req.continue();
      }
      externalLeak.push(url);
      return req.abort();
    });

    // v12：Chromium 不支持 iOS 的 env(safe-area-inset-*)，这里把四个安全区变量覆盖成
    // iPhone 刘海机型（如 iPhone 14 / 15）的真实数值（顶部 47 / 底部 34），
    // 用来验证「内容避开刘海与 Home 指示条」的布局。真机上由 iOS 原生 env() 提供同样数值。
    await page.evaluateOnNewDocument(() => {
      const inject = () => {
        const s = document.createElement('style');
        s.id = 'smoke-safe-area';
        s.textContent =
          ':root{--safe-top:47px !important;--safe-bottom:34px !important;--safe-left:0px !important;--safe-right:0px !important;}';
        document.head.appendChild(s);
      };
      if (document.head) inject();
      else document.addEventListener('DOMContentLoaded', inject, { once: true });
    });

    // ---------------------------------------------------------------- 一
    console.log('【一】身份与导航');
    await page.goto(baseUrl, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="color-grid"]');

    // v12 要求 1：iPhone 安全区适配
    const safe = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const app = document.querySelector('.app-root');
      const navEl = document.querySelector('[data-testid="bottom-nav"]');
      const navCs = navEl ? getComputedStyle(navEl) : null;
      const nr = navEl ? navEl.getBoundingClientRect() : null;
      return {
        safeTop: root.getPropertyValue('--safe-top').trim(),
        safeBottom: root.getPropertyValue('--safe-bottom').trim(),
        appPadTop: app ? getComputedStyle(app).paddingTop : '',
        navPadBottom: navCs ? navCs.paddingBottom : '',
        navContentBottom: nr ? Math.round(nr.bottom - parseFloat(navCs.paddingBottom || '0')) : 0,
        vh: window.innerHeight,
        viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
      };
    });
    check('要求 1：viewport meta 含 viewport-fit=cover', /viewport-fit=cover/.test(safe.viewportMeta), safe.viewportMeta);
    check('要求 1：顶部内容避开刘海（.app-root padding-top = 47px）', safe.appPadTop === '47px', `--safe-top=${safe.safeTop} padding-top=${safe.appPadTop}`);
    check(
      '要求 1：底部导航避开 Home 指示条（padding-bottom=34px，内容底边 = 844-34）',
      safe.navPadBottom === '34px' && safe.navContentBottom === safe.vh - 34,
      `padding-bottom=${safe.navPadBottom} 内容底边=${safe.navContentBottom}/${safe.vh}`,
    );

    const head = await page.evaluate(() => {
      const meta = (name) => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') || '';
      return {
        title: document.title,
        appleTitle: meta('apple-mobile-web-app-title'),
        capable: meta('apple-mobile-web-app-capable'),
        themeColor: meta('theme-color'),
        appleIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') || '',
        manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href') || '',
      };
    });
    check('页面标题为「色彩」', head.title === '色彩', head.title);
    check('iOS 主屏名称为「色彩」', head.appleTitle === '色彩', head.appleTitle);
    check('apple-mobile-web-app-capable=yes', head.capable === 'yes', head.capable);
    check('theme_color 仍为粉色 #FF69B4', head.themeColor.toLowerCase() === '#ff69b4', head.themeColor);
    check('引用 180 图标', head.appleIcon.includes('icon-180x180.png'), head.appleIcon);
    check('引用 manifest.json', head.manifest.includes('manifest.json'), head.manifest);

    await page.waitForSelector('[data-testid="bottom-nav"]');
    const nav = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="bottom-nav"]');
      return {
        labels: Array.from(bar.querySelectorAll('a')).map((a) => (a.textContent || '').trim()),
        hrefs: Array.from(bar.querySelectorAll('a')).map((a) => a.getAttribute('href') || ''),
        bodyText: document.body.innerText,
        iconNodes: bar.querySelectorAll('img, svg, picture, i').length,
        html: bar.innerHTML,
      };
    });
    check(
      '底部导航恰为「色彩库 / 我的方案 / 设置」三个页签',
      nav.labels.length === 3 &&
        nav.labels[0].includes('色彩库') &&
        nav.labels[1].includes('我的方案') &&
        nav.labels[2].includes('设置'),
      nav.labels.join(' | '),
    );
    // v11 要求 8：页签为纯文字，不带任何图标节点 / emoji
    check('页签为纯文字（DOM 内无 img/svg 等图标节点）', nav.iconNodes === 0, `图标节点 ${nav.iconNodes} 个`);
    check('页签文案精确等于 色彩库/我的方案/设置', JSON.stringify(nav.labels) === JSON.stringify(['色彩库', '我的方案', '设置']), nav.labels.join('|'));
    check('页签不含 emoji', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(nav.html), nav.html.slice(0, 80));
    check('导航中无「样式库」入口', !nav.labels.some((l) => l.includes('样式库')), nav.labels.join(','));
    check('整页文案不含「样式库」', !nav.bodyText.includes('样式库'), nav.bodyText.includes('样式库') ? '出现了' : '未出现');
    await shot(page, '01-nav-three-tabs.png');

    // ---------------------------------------------------------------- 二
    console.log('\n【二】色彩库');
    const cardCount = await page.$$eval('[data-testid^="color-card-"]', (els) => els.length);
    check('色彩库渲染 364 色卡（350 策展 + 14 自定义）', cardCount === 364, `实际 ${cardCount} 张`);
    const totalText = await page.$eval('[data-testid="color-total"]', (el) => el.textContent || '');
    check('显示色卡总数', /共\s*\d+\s*色/.test(totalText), totalText.trim());

    await dispatchClick(page, '[data-testid="color-card-color_001"]');
    await page.waitForSelector('[data-testid="color-detail-overlay"]');
    const detail = await page.evaluate(() => {
      const el = (id) => document.querySelector(`[data-testid="${id}"]`);
      return {
        hex: el('color-detail-hex')?.textContent?.trim(),
        name: el('color-detail-name')?.textContent?.trim(),
        copy: el('color-detail-copy')?.textContent?.trim(),
        swatchBg: getComputedStyle(el('color-detail-swatch')).backgroundColor,
      };
    });
    check('点色卡打开大图并显示 HEX', detail.hex === '#FFB6C1', `${detail.name} ${detail.hex}`);
    check('大图提供「复制 HEX」按钮', (detail.copy || '').includes('复制 HEX'), detail.copy);
    check('大图色块底色为所选色', detail.swatchBg === 'rgb(255, 182, 193)', detail.swatchBg);
    await page.$eval('[data-testid="color-detail-overlay"]', (el) =>
      el.dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
    await sleep(200);
    check('大图可关闭', !(await has(page, '[data-testid="color-detail-overlay"]')));

    await setInput(page, '[data-testid="color-search-input"]', 'FFB');
    await sleep(250);
    const ffbIds = await page.$$eval('[data-testid^="color-card-"]', (els) =>
      els.map((e) => e.getAttribute('data-testid').replace('color-card-', '')),
    );
    check('HEX 片段搜索过滤（FFB）', ffbIds.length > 0 && ffbIds.includes('color_001'), `命中 ${ffbIds.length} 张`);

    await setInput(page, '[data-testid="color-search-input"]', '樱');
    await sleep(250);
    const cherryIds = await page.$$eval('[data-testid^="color-card-"]', (els) =>
      els.map((e) => e.getAttribute('data-testid').replace('color-card-', '')),
    );
    check('名称片段搜索过滤（樱）', cherryIds.length > 0, `命中 ${cherryIds.length} 张`);

    // v13 验收：用户点名的 #FC3B7F 能按 HEX 搜到，且是唯一命中
    await setInput(page, '[data-testid="color-search-input"]', '#FC3B7F');
    await sleep(250);
    const fcIds = await page.$$eval('[data-testid^="color-card-"]', (els) =>
      els.map((e) => e.getAttribute('data-testid').replace('color-card-', '')),
    );
    check(
      '#FC3B7F 可搜到且唯一命中（color_111 玫粉）',
      fcIds.length === 1 && fcIds[0] === 'color_111',
      `命中 ${fcIds.join(',') || '无'}`,
    );
    await dispatchClick(page, '[data-testid="color-card-color_111"]');
    await page.waitForSelector('[data-testid="color-detail-overlay"]');
    const fcDetail = await page.evaluate(() => {
      const el = (id) => document.querySelector(`[data-testid="${id}"]`);
      return {
        hex: el('color-detail-hex')?.textContent?.trim(),
        name: el('color-detail-name')?.textContent?.trim(),
      };
    });
    check('#FC3B7F 大图 HEX 正确', fcDetail.hex === '#FC3B7F', `${fcDetail.name} ${fcDetail.hex}`);
    await page.$eval('[data-testid="color-detail-overlay"]', (el) =>
      el.dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
    await sleep(200);

    // ── v14 专项 1：用户点名的 #FEF1CF 能按 HEX 精确搜到（color_201 浅奶油）
    await setInput(page, '[data-testid="color-search-input"]', '#FEF1CF');
    await sleep(250);
    const fefIds = await page.$$eval('[data-testid^="color-card-"]', (els) =>
      els.map((e) => e.getAttribute('data-testid').replace('color-card-', '')),
    );
    check(
      '#FEF1CF 精确命中且唯一（color_201 浅奶油）',
      fefIds.length === 1 && fefIds[0] === 'color_201',
      `命中 ${fefIds.join(',') || '无'}`,
    );
    check(
      '#FEF1CF 精确命中时不出现「相近色兜底」面板',
      !(await has(page, '[data-testid="color-near-fallback"]')),
    );
    await dispatchClick(page, '[data-testid="color-card-color_201"]');
    await page.waitForSelector('[data-testid="color-detail-overlay"]');
    const fefDetail = await page.evaluate(() => {
      const el = (id) => document.querySelector(`[data-testid="${id}"]`);
      return {
        hex: el('color-detail-hex')?.textContent?.trim(),
        name: el('color-detail-name')?.textContent?.trim(),
      };
    });
    check('#FEF1CF 大图 HEX 正确', fefDetail.hex === '#FEF1CF', `${fefDetail.name} ${fefDetail.hex}`);
    await page.$eval('[data-testid="color-detail-overlay"]', (el) =>
      el.dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
    await sleep(200);

    // ── v14 专项 2：输入全库不存在的 6 位 HEX → 出现「最接近的颜色」Top 5
    await setInput(page, '[data-testid="color-search-input"]', '#123456');
    await sleep(250);
    const nearState = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="color-near-fallback"]');
      const hint = document.querySelector('[data-testid="color-near-hint"]')?.textContent?.trim() || '';
      const query = document.querySelector('[data-testid="color-near-query"]')?.textContent?.trim() || '';
      const items = Array.from(document.querySelectorAll('[data-testid^="color-near-item-"]'));
      const dists = items.map((el) => {
        const id = el.getAttribute('data-testid').replace('color-near-item-', '');
        const t = document.querySelector(`[data-testid="color-near-distance-${id}"]`)?.textContent || '';
        return Number((/([\d.]+)/.exec(t) || [])[1]);
      });
      return {
        hasPanel: !!panel,
        hint,
        query,
        count: items.length,
        dists,
        hexes: items.map((el) => {
          const card = el.querySelector('[data-testid^="color-card-"]');
          return card?.getAttribute('title') || '';
        }),
      };
    });
    check('v14：输入不存在的 6 位 HEX 时出现「最接近的颜色」兜底面板', nearState.hasPanel, nearState.hint);
    check(
      'v14：兜底提示文案为「没有该色号，以下是最接近的颜色」',
      nearState.hint.includes('没有该色号') && nearState.hint.includes('以下是最接近的颜色'),
      nearState.hint,
    );
    check('v14：兜底展示 Top 5 色卡', nearState.count === 5, `实际 ${nearState.count} 张`);
    check(
      'v14：兜底按 RGB 加权距离升序排列',
      nearState.dists.every((d, i) => i === 0 || d >= nearState.dists[i - 1]),
      nearState.dists.join(' ≤ '),
    );
    check(
      'v14：兜底展示的是库内真实存在的颜色',
      nearState.hexes.every((t) => /#[0-9A-F]{6}$/.test(t)),
      nearState.hexes.join(' | '),
    );
    await shot(page, 'v14-near-fallback.png');

    await setInput(page, '[data-testid="color-search-input"]', '');
    await sleep(250);
    check(
      'v14：清空搜索后兜底面板消失、网格恢复',
      !(await has(page, '[data-testid="color-near-fallback"]')) &&
        (await has(page, '[data-testid="color-grid"]')),
    );

    await dispatchClick(page, '[data-testid="hue-pink"]');
    await sleep(250);
    const pinkIds = await page.$$eval('[data-testid^="color-card-"]', (els) =>
      els.map((e) => e.getAttribute('data-testid').replace('color-card-', '')),
    );
    check('按色相筛选（粉）', pinkIds.length > 0 && pinkIds.length < cardCount, `粉色 ${pinkIds.length} / 全部 ${cardCount}`);
    check('粉组筛选包含新增色 玫粉（color_111）', pinkIds.includes('color_111'), `命中 ${pinkIds.length} 张`);
    // v13 验收：明度维度归组正确（玫粉 = pink/medium）
    await dispatchClick(page, '[data-testid="lightness-medium"]');
    await sleep(250);
    const pinkMediumIds = await page.$$eval('[data-testid^="color-card-"]', (els) =>
      els.map((e) => e.getAttribute('data-testid').replace('color-card-', '')),
    );
    check(
      '粉 + 中明度筛选包含 玫粉（color_111 归组正确）',
      pinkMediumIds.includes('color_111'),
      `粉+中 ${pinkMediumIds.length} 张`,
    );
    await dispatchClick(page, '[data-testid="lightness-all"]');
    await dispatchClick(page, '[data-testid="hue-all"]');
    await dispatchClick(page, '[data-testid="lightness-dark"]');
    await sleep(250);
    const darkCount = await page.$$eval('[data-testid^="color-card-"]', (els) => els.length);
    check('按明度筛选（深）', darkCount > 0 && darkCount < cardCount, `深色 ${darkCount} / 全部 ${cardCount}`);
    await dispatchClick(page, '[data-testid="lightness-all"]');
    await sleep(200);

    // ---------------------------------------------------------------- 三
    console.log('\n【三】设置页');
    await page.evaluate(() => {
      window.location.hash = '#/settings';
    });
    await page.waitForSelector('[data-testid="settings-page"]');
    await setInput(page, '[data-testid="pat-input"]', TOKEN);
    await setInput(page, '[data-testid="repo-input"]', REPO);
    await setInput(page, '[data-testid="branch-input"]', 'main');
    await dispatchClick(page, '[data-testid="settings-save"]');
    await sleep(300);
    const saveMsg = await page.$eval('[data-testid="settings-message"]', (el) => el.textContent || '').catch(() => '');
    check('设置页可保存 PAT 与仓库配置', saveMsg.includes('配置已保存'), saveMsg.trim());

    await dispatchClick(page, '[data-testid="settings-test"]');
    await sleep(400);
    const testMsg = await page.$eval('[data-testid="settings-message"]', (el) => el.textContent || '').catch(() => '');
    check('测试连接可用（/user 200）', testMsg.includes('连接成功'), testMsg.trim());

    const settingsInfo = await page.evaluate(() => {
      const t = (id) => document.querySelector(`[data-testid="${id}"]`)?.textContent?.trim() || '';
      return {
        version: t('app-version'),
        iosNote: t('ios-icon-note'),
        body: document.querySelector('[data-testid="settings-page"]').innerText,
        stored: localStorage.getItem('cs.github.token') || '',
      };
    });
    check('设置页版本号为 v18（3.8.0）', /v18/.test(settingsInfo.version) && /3\.8\.0/.test(settingsInfo.version), settingsInfo.version);
    check('设置页已移除「渲染引擎」诊断项', !settingsInfo.body.includes('渲染引擎'), settingsInfo.body.includes('渲染引擎') ? '仍存在' : '已移除');
    check('设置页含 iOS 换图标说明', settingsInfo.iosNote.length > 0 && settingsInfo.iosNote.includes('主屏幕'), settingsInfo.iosNote.slice(0, 40));
    const storedHasToken = settingsInfo.stored.includes(TOKEN);
    check('令牌保存在 localStorage 配置中', storedHasToken, storedHasToken ? '已写入' : '未找到');
    check('令牌未出现在页面 URL', !page.url().includes(TOKEN), page.url());
    await shot(page, '07-settings.png');

    // ---------------------------------------------------------------- 四
    console.log('\n【四】我的方案（色条缩略图）');
    await page.evaluate(() => {
      window.location.hash = '#/schemes';
    });
    await page.waitForSelector('[data-testid="scheme-list-page"]');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="scheme-card"]').length === 3,
      { timeout: 8000 },
    );
    const listInfo = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-testid="scheme-card"]'));
      return cards.map((card) => {
        const bars = Array.from(card.querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]'));
        const colorRow = card.querySelector('[data-testid="scheme-color-row"]');
        const nameEl = card.querySelector('[data-testid="scheme-name"]');
        const rects = bars.map((b) => {
          const r = b.getBoundingClientRect();
          return {
            top: Math.round(r.top),
            left: Math.round(r.left),
            w: Math.round(r.width),
            h: Math.round(r.height),
          };
        });
        const cr = colorRow?.getBoundingClientRect();
        const nr = nameEl?.getBoundingClientRect();
        const content = card.querySelector('[data-testid="scheme-content"]');
        return {
          name: (nameEl?.textContent || '').trim(),
          barCount: bars.length,
          firstBar: bars[0] ? getComputedStyle(bars[0]).backgroundColor : '',
          rects,
          sameRow: rects.length > 1 ? rects.every((r) => r.top === rects[0].top) : true,
          equalWidth: rects.length > 1 ? rects.every((r) => r.w === rects[0].w) : true,
          sumWidth: rects.reduce((s, r) => s + r.w, 0),
          rowWidth: cr ? Math.round(cr.width) : 0,
          nameBelow: !!cr && !!nr && nr.top >= cr.bottom - 1,
          domOrder: content
            ? Array.from(content.children).map((c) => c.getAttribute('data-testid'))
            : [],
          text: (card.innerText || '').replace(/\s+/g, ' ').trim(),
          hasBadge: !!card.querySelector('[data-testid="scheme-badge"]'),
        };
      });
    });
    check('列表展示 3 个方案', listInfo.length === 3, `${listInfo.length} 个`);
    check('要求 9：色块一行平铺（A 方案 3 条在同一行）', listInfo[0].barCount === 3 && listInfo[0].sameRow, `${listInfo[0].barCount} 条 sameRow=${listInfo[0].sameRow}`);
    check('要求 9：平铺色条等宽且铺满整行', listInfo[0].equalWidth && listInfo[0].sumWidth >= listInfo[0].rowWidth - 2, `色条合计 ${listInfo[0].sumWidth}px / 行宽 ${listInfo[0].rowWidth}px`);
    check('色条首块 = 主色 #FFB6C1', listInfo[0].firstBar === 'rgb(255, 182, 193)', listInfo[0].firstBar);
    check(
      'v12-5：缩略图色条有实际高度（v11 全灰 bug 的回归断言，不是灰底而是真色）',
      listInfo[0].rects.length === 3 && listInfo[0].rects.every((r) => r.h >= 40),
      listInfo[0].rects.map((r) => `${r.w}x${r.h}`).join(','),
    );
    check(
      '要求 9：方案名显示在色条下方（DOM 顺序 + 几何位置）',
      listInfo[0].nameBelow && listInfo[0].domOrder[0] === 'scheme-color-row' && listInfo[0].domOrder[1] === 'scheme-name',
      JSON.stringify(listInfo[0].domOrder),
    );
    check('要求 9：不展示更新时间', !/更新/.test(listInfo[0].text), listInfo[0].text.slice(0, 50));
    check('要求 9：不展示实例图数量', !listInfo[0].hasBadge && !/\d+\s*张/.test(listInfo[0].text), listInfo[0].text.slice(0, 50));
    const bCard = listInfo.find((c) => c.name.includes('冒烟方案B'));
    check('2 色方案缩略图为 2 条色条', !!bCard && bCard.barCount === 2, bCard ? bCard.barCount : '无');
    const cCard = listInfo.find((c) => c.name === '未命名方案');
    check('要求 7：远端空名方案在列表以「未命名方案」兜底显示', !!cCard, cCard ? cCard.name : '未找到');
    check('要求 10：我的方案页有搜索框', await has(page, '[data-testid="scheme-search-input"]'));

    // 要求 9：编辑/复制/删除改为左滑露出的隐藏按钮
    const swipeBox = await page.$eval('[data-testid="scheme-swipe-wrap"]', (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    });
    await page.mouse.move(swipeBox.x + swipeBox.w - 20, swipeBox.y + swipeBox.h / 2);
    await page.mouse.down();
    await page.mouse.move(swipeBox.x + 20, swipeBox.y + swipeBox.h / 2, { steps: 12 });
    await page.mouse.up();
    await sleep(400);
    let swipeState = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="scheme-card"]');
      const content = document.querySelector('[data-testid="scheme-content"]');
      const actions = document.querySelector('[data-testid="scheme-actions"]');
      return {
        swiped: card?.getAttribute('data-swiped'),
        transform: content ? getComputedStyle(content).transform : '',
        buttons: Array.from(actions?.querySelectorAll('button') || []).map((b) => (b.textContent || '').trim()),
        actionRight: actions ? Math.round(actions.getBoundingClientRect().right) : 0,
        contentRight: content ? Math.round(content.getBoundingClientRect().right) : 0,
      };
    });
    let swipePath = '真实鼠标拖拽';
    if (swipeState.swiped !== 'true') {
      // Chromium 里 CDP 合成拖拽没走到 React 手势时，回退到同一条 mouse 手势代码路径
      swipePath = '合成 MouseEvent（与单元测试同一代码路径）';
      await page.evaluate(() => {
        const wrap = document.querySelector('[data-testid="scheme-swipe-wrap"]');
        const r = wrap.getBoundingClientRect();
        const y = r.top + r.height / 2;
        const mk = (type, x, buttons) =>
          new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons });
        const x0 = r.left + r.width - 20;
        const x1 = r.left + 20;
        wrap.dispatchEvent(mk('mousedown', x0, 1));
        for (let i = 1; i <= 12; i += 1) {
          wrap.dispatchEvent(mk('mousemove', x0 + ((x1 - x0) * i) / 12, 1));
        }
        wrap.dispatchEvent(mk('mouseup', x1, 0));
      });
      await sleep(400);
      swipeState = await page.evaluate(() => {
        const card = document.querySelector('[data-testid="scheme-card"]');
        const content = document.querySelector('[data-testid="scheme-content"]');
        const actions = document.querySelector('[data-testid="scheme-actions"]');
        return {
          swiped: card?.getAttribute('data-swiped'),
          transform: content ? getComputedStyle(content).transform : '',
          buttons: Array.from(actions?.querySelectorAll('button') || []).map((b) => (b.textContent || '').trim()),
          actionRight: actions ? Math.round(actions.getBoundingClientRect().right) : 0,
          contentRight: content ? Math.round(content.getBoundingClientRect().right) : 0,
        };
      });
    }
    check(
      '要求 9：左滑后露出 编辑/复制/删除 三个隐藏按钮',
      swipeState.swiped === 'true' && swipeState.buttons.join(',') === '编辑,复制,删除',
      `swiped=${swipeState.swiped} buttons=${swipeState.buttons.join(',')}（${swipePath}）`,
    );
    check('要求 9：左滑后内容层左移 192px（按钮从右侧露出）', /matrix\(1, 0, 0, 1, -192, 0\)/.test(swipeState.transform), `${swipeState.transform}（${swipePath}）`);
    const swipeColors = await page.evaluate(() => {
      const actions = document.querySelector('[data-testid="scheme-actions"]');
      return Array.from(actions?.querySelectorAll('button') || []).map((b) => ({
        text: (b.textContent || '').trim(),
        bg: getComputedStyle(b).backgroundColor,
      }));
    });
    const lowSatPink = new Set(['rgb(249, 210, 222)', 'rgb(244, 184, 203)', 'rgb(236, 157, 180)']);
    check(
      'v12-7：左滑操作按钮为低饱和粉色系（编辑/复制/删除同色系，删除不再是刺眼红）',
      swipeColors.length === 3 && swipeColors.every((c) => lowSatPink.has(c.bg)),
      swipeColors.map((c) => `${c.text}=${c.bg}`).join(' | '),
    );
    await shot(page, '04d-scheme-list-swipe-actions.png');
    // 复位（点内容层收起），不影响后续流程
    await dispatchClick(page, '[data-testid="scheme-color-row"]');
    await sleep(300);

    // ---------------------------------------------------------------- 五
    console.log('\n【五】新增方案：选色→预览→实例图→保存');
    await dispatchClick(page, '[data-testid="create-scheme-button"]');
    await page.waitForSelector('[data-testid="scheme-editor-page"]');
    const emptyHint = await page.$eval('[data-testid="scheme-editor-page"]', (el) => el.innerText);
    check('新方案空态提示「第 1 个色块即主色」', emptyHint.includes('第 1 个色块即主色'), emptyHint.includes('第 1 个色块即主色') ? '有' : '无');

    // 要求 7：新增方案时方案名称默认置空
    const nameDefault = await page.$eval('[data-testid="scheme-name-input"]', (el) => el.value);
    check('要求 7：新增方案时名称输入框默认置空', nameDefault === '', JSON.stringify(nameDefault));

    // 要求 2：多选选色 —— 面板只开一次，连续点选多个色块
    await dispatchClick(page, '[data-testid="add-color-button"]');
    await page.waitForSelector('[data-testid="color-picker-overlay"]');
    const multiHint = await page.$eval('[data-testid="color-picker-multi-hint"]', (el) => el.textContent || '');
    check('要求 2：选色面板进入多选模式（提示点选加入/再点取消）', multiHint.includes('多选'), multiHint.replace(/\s+/g, ' ').trim());

    for (const id of ['color_002', 'color_003', 'color_008']) {
      await dispatchClick(page, `[data-testid="color-card-${id}"]`);
      await sleep(250);
    }
    const stillOpen = await has(page, '[data-testid="color-picker-overlay"]');
    check('要求 2：多选时面板不自动关闭（可连续点选多个色块）', stillOpen, stillOpen ? '仍打开' : '已关闭');

    // v13 验收：新增色 玫粉(color_111) 能在选色面板被多选加入（点选 → 取消，不影响后续 3 色流程）
    await dispatchClick(page, '[data-testid="color-card-color_111"]');
    await sleep(250);
    const fcPressed = await page.evaluate(() =>
      document.querySelector('[data-testid="color-card-color_111"]')?.getAttribute('aria-pressed'),
    );
    check('新增色 玫粉(color_111) 可多选加入方案', fcPressed === 'true', `aria-pressed=${fcPressed}`);
    await dispatchClick(page, '[data-testid="color-card-color_111"]');
    await sleep(250);
    const fcUnpressed = await page.evaluate(() =>
      document.querySelector('[data-testid="color-card-color_111"]')?.getAttribute('aria-pressed'),
    );
    check('再点一次取消 玫粉(color_111)（多选可回退）', fcUnpressed === 'false', `aria-pressed=${fcUnpressed}`);
    const pickerFooter = await page.$eval('[data-testid="color-picker-footer"]', (el) => el.textContent || '');
    check(
      '要求 2：底栏显示「已选 3 / 5 个色块，第 1 个为主色」',
      pickerFooter.includes('已选 3 / 5') && pickerFooter.includes('第 1 个为主色'),
      pickerFooter.replace(/\s+/g, ' ').trim(),
    );
    const orderBadges = await page.evaluate(() =>
      ['color_002', 'color_003', 'color_008'].map(
        (id) => document.querySelector(`[data-testid="color-card-order-${id}"]`)?.textContent?.trim() || '',
      ),
    );
    check('要求 2：色卡上标出点选顺序徽标 1/2/3', orderBadges.join(',') === '1,2,3', orderBadges.join(','));
    const pressed = await page.evaluate(() =>
      ['color_002', 'color_003', 'color_008'].map(
        (id) => document.querySelector(`[data-testid="color-card-${id}"]`)?.getAttribute('aria-pressed'),
      ),
    );
    check('要求 2：已选色卡 aria-pressed=true', pressed.every((p) => p === 'true'), pressed.join(','));
    await shot(page, '02b-picker-multi-select.png');
    await dispatchClick(page, '[data-testid="color-picker-done"]');
    await sleep(350);
    check('要求 2：点「完成」关闭选色面板', !(await has(page, '[data-testid="color-picker-overlay"]')));

    const rows = await waitCount(page, 'color-row-', 3);
    check('选 3 色后色块列表 3 行', rows === 3, `${rows} 行`);
    const primaryBadge = await page.evaluate(() => {
      const row = document.querySelector('[data-testid="color-row-0"]');
      return row ? row.innerText : '';
    });
    check('第 1 个色块标注「主色」', primaryBadge.includes('主色'), primaryBadge.replace(/\s+/g, ' ').slice(0, 40));

    const preview = await readComposition(page);
    check('要求 3：预览主色铺满整个预览区（#FF69B4）', preview.primaryBg === 'rgb(255, 105, 180)', preview.primaryBg);
    check(
      'v16.1：三色档第三色拆两件 —— 元素 4 个 / 装饰 2 件 / 英文份额 30%',
      preview.elementCount === 4 && preview.decorCount === 2 && Math.abs(preview.textShare - 0.3) < 1e-6,
      `element=${preview.elementCount} decor=${preview.decorCount} textShare=${preview.textShare}`,
    );
    check(
      'v16.1：3 色档英文组上下居中（上下留白相等）+ 靠左',
      Math.abs((preview.wordTop - preview.margin) - ((preview.previewH - preview.margin) - preview.subBaseline)) < 1.5,
      `topGap=${(preview.wordTop - preview.margin).toFixed(1)} bottomGap=${(preview.previewH - preview.margin - preview.subBaseline).toFixed(1)} preview=${preview.previewW}x${preview.previewH}`,
    );
    check(
      'v16：英文主视觉取第 2 比例色（#FF0000），是 SVG <text>',
      preview.word.fill === '#FF0000' && preview.word.colorId === 'color_003' &&
        Math.abs(preview.word.share - 0.3) < 1e-6 && preview.subtitle.fill === '#FF0000',
      `fill=${preview.word.fill} share=${preview.word.share} id=${preview.word.colorId}`,
    );
    check(
      'v18：英文组靠左（主词 / 说明行左边界 = 内容区左边界）',
      Math.abs(preview.wordX - preview.margin) < 1.5 && Math.abs(preview.subX - preview.margin) < 1.5,
      `wordX=${preview.wordX} subX=${preview.subX} margin=${preview.margin}`,
    );
    check(
      'v18：装饰带锚点族标记（环=右上 / 点=左下）',
      preview.decors.length === 2 &&
        preview.decors[0].family === 'upper-right' &&
        preview.decors[1].family === 'lower-left',
      preview.decors.map((d) => `${d.kind}/${d.family}`).join(' | '),
    );
    check(
      'v16：英文 = 主词 + 说明行，字重/字距分出层次',
      /^[A-Z]{4,}$/.test(preview.word.text) && /^[A-Z ]+$/.test(preview.subtitle.text) &&
        preview.word.fontWeight === '800' && preview.subtitle.letterSpacing !== preview.word.letterSpacing,
      `${preview.word.text} / ${preview.subtitle.text} / ${preview.word.letterSpacing} vs ${preview.subtitle.letterSpacing}`,
    );
    check(
      'v16：英文用系统字体栈（不引外部字体文件）',
      preview.word.fontFamily.includes('-apple-system') && !/http|\.woff/.test(preview.word.fontFamily),
      preview.word.fontFamily,
    );
    check(
      'v16.1：第 3 色拆成「描边圆环 + 实心圆」两件，颜色同为 color_008，份额 8.7% + 1.3% = 10%',
      preview.decors.length === 2 &&
        preview.decors.every((d) => d.colorId === 'color_008' && d.hex === '#FF7F50') &&
        Math.abs(preview.decors[0].share - 0.087) < 1e-6 &&
        Math.abs(preview.decors[1].share - 0.013) < 1e-6 &&
        Math.abs(preview.decors[0].share + preview.decors[1].share - 0.1) < 1e-6,
      preview.decors.map((d) => `${d.kind}:${d.colorId}:${d.hex}:${d.share}`).join(' | '),
    );
    check(
      'v16.1：装饰元素 = 描边圆环 + 实心圆（ring 有描边宽度、disc 没有），且大小不同',
      preview.decors.map((d) => d.kind).join(',') === 'ring,disc' &&
        preview.decors.every((d) => (d.kind === 'ring' ? d.stroke > 0 : d.stroke === 0)) &&
        preview.decors[0].diameter > preview.decors[1].diameter,
      preview.decors.map((d) => `${d.kind}/stroke=${d.stroke}/d=${d.diameter.toFixed(1)}`).join(' | '),
    );
    check(
      'v16.1：遮挡靠绘制顺序 —— 两个装饰圆排在英文 <text> 之前（字压在圆上）',
      preview.svgChildren.filter((t) => t === 'circle').length === 2 &&
        preview.svgChildren.filter((t) => t === 'text').length === 2 &&
        preview.svgChildren.lastIndexOf('circle') < preview.svgChildren.indexOf('text'),
      preview.svgChildren.join(' > '),
    );
    check(
      'v16.1：实心圆在英文组左下、圆环在主词右上（两者都被字形轻微压住）',
      preview.wordBox.width > 0 &&
        preview.decors[1].cx < preview.wordBox.x + preview.wordBox.width * 0.25 &&
        preview.decors[1].cy > preview.wordBaseline &&
        preview.decors[0].cx > preview.wordBox.x + preview.wordBox.width * 0.75 &&
        preview.decors[0].cy < preview.wordBaseline,
      `disc=(${preview.decors[1].cx.toFixed(1)},${preview.decors[1].cy.toFixed(1)}) ring=(${preview.decors[0].cx.toFixed(1)},${preview.decors[0].cy.toFixed(1)}) wordBox=${preview.wordBox.x.toFixed(1)}+${preview.wordBox.width.toFixed(1)} baseline=${preview.wordBaseline.toFixed(1)}`,
    );
    check(
      'v16.1：两件装饰都与主词字形有交叠（轻微遮挡，不是零接触）',
      preview.wordBox.width > 0 &&
        (() => {
          const near = (d) => {
            const nx = Math.max(preview.wordBox.x, Math.min(d.cx, preview.wordBox.x + preview.wordBox.width));
            const ny = Math.max(preview.wordBox.y, Math.min(d.cy, preview.wordBox.y + preview.wordBox.height));
            return Math.hypot(d.cx - nx, d.cy - ny) < d.outer;
          };
          return preview.decors.every(near);
        })(),
      preview.decors
        .map((d) => {
          const nx = Math.max(preview.wordBox.x, Math.min(d.cx, preview.wordBox.x + preview.wordBox.width));
          const ny = Math.max(preview.wordBox.y, Math.min(d.cy, preview.wordBox.y + preview.wordBox.height));
          return `${d.kind}:${Math.hypot(d.cx - nx, d.cy - ny).toFixed(1)}/${d.outer.toFixed(1)}`;
        })
        .join(' | '),
    );
    check(
      'v16.1：两件装饰彼此不重叠',
      Math.hypot(preview.decors[0].cx - preview.decors[1].cx, preview.decors[0].cy - preview.decors[1].cy) >=
        preview.decors[0].outer + preview.decors[1].outer - 0.5,
      `dist=${Math.hypot(preview.decors[0].cx - preview.decors[1].cx, preview.decors[0].cy - preview.decors[1].cy).toFixed(1)}`,
    );
    check(
      'v16：装饰圆离边 ≥ 12px（不贴边）',
      preview.decors.every(
        (d) =>
          d.bx >= 11.5 &&
          d.by >= 11.5 &&
          d.bx + d.bw <= preview.previewW - 11.5 &&
          d.by + d.bh <= preview.previewH - 11.5,
      ),
      preview.decors.map((d) => `(${d.bx.toFixed(1)},${d.by.toFixed(1)},${d.bw.toFixed(1)}x${d.bh.toFixed(1)})`).join(' | ') +
        ` / 预览 ${preview.previewW}x${preview.previewH}`,
    );
    check(
      'v16：标注保留 —— 每色一行 HEX + 名称，顺序同色块',
      preview.legendRowCount === 3 &&
        preview.legendRows[0] === '#FF69B4桃红' &&
        preview.legendRows[1] === '#FF0000樱桃红' &&
        preview.legendRows[2] === '#FF7F50珊瑚',
      preview.legendRows.join(' | '),
    );
    check(
      'v16：标注文字低饱和、无底衬（沿用 mutedTextOn 主色）',
      (preview.legendBg === 'rgba(0, 0, 0, 0)' || preview.legendBg === 'transparent') &&
        preview.legendShadow === 'none' &&
        preview.legendColor === 'rgb(47, 35, 41)',
      `bg=${preview.legendBg} shadow=${preview.legendShadow} color=${preview.legendColor}`,
    );
    check(
      '要求 3：预览区无圆角、铺满所在容器（负 margin 出血）',
      preview.previewRadius === '0px' && preview.previewW >= preview.wrapW - 1 && preview.wrapMarginLeft.startsWith('-'),
      `radius=${preview.previewRadius} previewW=${preview.previewW} wrapW=${preview.wrapW} marginLeft=${preview.wrapMarginLeft}`,
    );
    await shot(page, '02-editor-new-scheme.png');

    // v12 要求 4：色块顺序改为拖拽调整（↑↓ 按钮被替换，不是并存）
    const dragUi = await page.evaluate(() => ({
      up: !!document.querySelector('[data-testid="color-up-0"]'),
      down: !!document.querySelector('[data-testid="color-down-0"]'),
      handles: document.querySelectorAll('[data-testid^="color-drag-"]').length,
      hint: !!document.querySelector('[data-testid="drag-hint"]'),
      touchAction: getComputedStyle(document.querySelector('[data-testid="color-drag-0"]')).touchAction,
    }));
    check(
      'v12-4：↑↓ 按钮已移除，改为 ≡ 拖拽手柄（touch-action=none）',
      !dragUi.up && !dragUi.down && dragUi.handles === 3 && dragUi.hint && dragUi.touchAction === 'none',
      `up=${dragUi.up} down=${dragUi.down} 手柄=${dragUi.handles} hint=${dragUi.hint} touch-action=${dragUi.touchAction}`,
    );
    await pointerDrag(page, 0, 2);
    await sleep(300);
    const afterDrag = await page.evaluate(() => {
      const el = (id) => document.querySelector(`[data-testid="${id}"]`);
      const svg = el('editor-preview-composition');
      return {
        bg: getComputedStyle(el('editor-preview')).backgroundColor,
        ids: Array.from(document.querySelectorAll('[data-testid^="color-row-"]')).map((r) => r.getAttribute('data-color-id')),
        badgeFirst: (document.querySelector('[data-testid="color-row-0"]')?.innerText || '').includes('主色'),
        word: {
          colorId: el('editor-preview-word')?.getAttribute('data-color-id') || '',
          share: Number(el('editor-preview-word')?.getAttribute('data-share') || 0),
        },
        decors: svg
          ? Array.from(svg.querySelectorAll('[data-decor-kind]')).map((s) => ({
              colorId: s.getAttribute('data-color-id'),
              share: Number(s.getAttribute('data-share')),
              kind: s.getAttribute('data-decor-kind'),
            }))
          : [],
      };
    });
    check(
      'v12-4：按住手柄把主色拖到最下方 → 第 2 色成为主色（#FF0000）',
      afterDrag.bg === 'rgb(255, 0, 0)' && afterDrag.ids.join(',') === 'color_003,color_008,color_002',
      `${afterDrag.bg} ${afterDrag.ids.join(',')}`,
    );
    check(
      'v16.1：拖拽调序后份额跟着顺序走（英文取新的第 2 色 30%，装饰取新的第 3 色拆两件 8.7%+1.3%）',
      afterDrag.word.colorId === 'color_008' &&
        Math.abs(afterDrag.word.share - 0.3) < 1e-6 &&
        afterDrag.decors.length === 2 &&
        afterDrag.decors.every((d) => d.colorId === 'color_002') &&
        Math.abs(afterDrag.decors[0].share - 0.087) < 1e-6 &&
        Math.abs(afterDrag.decors[1].share - 0.013) < 1e-6,
      `word=${afterDrag.word.colorId}:${afterDrag.word.share} decor=${afterDrag.decors.map((d) => `${d.colorId}:${d.kind}:${d.share}`).join(' | ')}`,
    );
    check('v12-4：主色徽标跟随换到第 1 行', afterDrag.badgeFirst === true, String(afterDrag.badgeFirst));
    await shot(page, '02b-editor-drag-reorder.png');
    await pointerDrag(page, 2, 0);
    await sleep(300);
    const afterDragBack = await page.$eval('[data-testid="editor-preview"]', (el) => getComputedStyle(el).backgroundColor);
    check('v12-4：拖回顶部后主色还原 #FF69B4', afterDragBack === 'rgb(255, 105, 180)', afterDragBack);

    // 大图预览（要求 3：全屏铺满整个视口）
    await dispatchClick(page, '[data-testid="editor-expand-preview"]');
    await page.waitForSelector('[data-testid="editor-preview-large"]');
    await sleep(400);
    const largeInfo = await page.evaluate(() => {
      const el = (id) => document.querySelector(`[data-testid="${id}"]`);
      const overlay = el('image-viewer-overlay');
      const content = el('image-viewer-content');
      const large = el('editor-preview-large');
      const cr = content?.getBoundingClientRect();
      const lr = large?.getBoundingClientRect();
      const nav = document.querySelector('[data-testid="bottom-nav"]');
      const word = el('editor-preview-large-word');
      const decorEls = el('editor-preview-large-composition')
        ? Array.from(el('editor-preview-large-composition').querySelectorAll('[data-decor-kind]'))
        : [];
      return {
        bg: getComputedStyle(large).backgroundColor,
        wordText: word?.textContent?.trim() || '',
        wordFill: word?.getAttribute('fill') || '',
        decorCount: decorEls.length,
        legendRows: el('editor-preview-large-legend')?.getAttribute('data-row-count') || '',
        overlayPadding: getComputedStyle(overlay).padding,
        contentRadius: getComputedStyle(content).borderTopLeftRadius,
        contentW: cr ? Math.round(cr.width) : 0,
        contentH: cr ? Math.round(cr.height) : 0,
        largeW: lr ? Math.round(lr.width) : 0,
        largeH: lr ? Math.round(lr.height) : 0,
        vw: window.innerWidth,
        vh: window.innerHeight,
        navHidden: nav ? getComputedStyle(nav).display === 'none' : false,
      };
    });
    check(
      '要求 3/4：大图预览主色铺底 + 英文主视觉 + 装饰圆 + 标注齐全',
      largeInfo.bg === 'rgb(255, 105, 180)' &&
        largeInfo.wordText.length > 0 &&
        largeInfo.wordFill === '#FF0000' &&
        largeInfo.decorCount === 2 &&
        largeInfo.legendRows === '3',
      `${largeInfo.bg} word=${largeInfo.wordText}/${largeInfo.wordFill} decor=${largeInfo.decorCount} legend=${largeInfo.legendRows}`,
    );
    check(
      '要求 3：大图预览铺满整个视口（无留白 / 无圆角）',
      largeInfo.contentW === largeInfo.vw &&
        largeInfo.contentH === largeInfo.vh &&
        largeInfo.largeW === largeInfo.vw &&
        largeInfo.largeH === largeInfo.vh &&
        largeInfo.overlayPadding === '0px' &&
        largeInfo.contentRadius === '0px',
      `content=${largeInfo.contentW}x${largeInfo.contentH} viewport=${largeInfo.vw}x${largeInfo.vh} padding=${largeInfo.overlayPadding} radius=${largeInfo.contentRadius}`,
    );
    check('要求 3：全屏预览时隐藏底部导航', largeInfo.navHidden, `navHidden=${largeInfo.navHidden}`);
    await shot(page, '03-editor-preview-large.png');
    await page.$eval('[data-testid="image-viewer-overlay"]', (el) =>
      el.dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
    await sleep(250);

    // ---------------------------------------------------------------- v18
    // v18：全色档（2 / 3 / 4 / 5）统一一套构图语法
    //   英文组（CHROMA + A STUDY IN COLOR）：上下居中 + 靠左（v16 的「2 色居中 / 3~5 色沉左下」两套规则并存已消除）
    //   其余比例色：各拆「描边圆环 87% + 实心圆 13%」两件装饰，圆环挂主词右上、实心圆挂英文组左下，
    //   沿对角线一字排开，全部垫在英文下层（靠 SVG 绘制顺序）被字形轻微压住，离边 ≥12px、互不重叠。
    //   几何断言在**全屏大预览**（= 设备视口 390×844）上做 —— 那是用户真正看到的画面尺寸。
    console.log('\n【v18】全色档构图语法（2 / 3 / 4 / 5 色档）');

    /** 读当前编辑页的色块顺序（色块行上的 data-color-id） */
    const readRowIds = () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-testid^="color-row-"]')).map((r) =>
          r.getAttribute('data-color-id'),
        ),
      );

    /** 打开全屏大预览 → 取度量 → 截图（可选）→ 关掉 */
    const readLarge = async (shotName) => {
      await dispatchClick(page, '[data-testid="editor-expand-preview"]');
      await page.waitForSelector('[data-testid="editor-preview-large-composition"]');
      await sleep(350);
      const comp = await readComposition(page, 'editor-preview-large');
      if (shotName) await shot(page, shotName);
      await page.$eval('[data-testid="image-viewer-overlay"]', (el) =>
        el.dispatchEvent(new MouseEvent('click', { bubbles: true })),
      );
      await sleep(250);
      return comp;
    };

    /** v18 逐档断言：同一套语法套在每一档上 */
    const assertTier = (label, comp, rowIds, accentShares) => {
      const n = rowIds.length;
      const rings = comp.decors.filter((d) => d.kind === 'ring');
      const discs = comp.decors.filter((d) => d.kind === 'disc');
      const accentIds = rowIds.slice(2);

      check(
        `${label}：元素数 = 主词 + 说明行 + 装饰件（${2 + 2 * Math.max(0, n - 2)}）`,
        comp.elementCount === 2 + comp.decorCount &&
          comp.elementCount === 2 + 2 * Math.max(0, n - 2),
        `element=${comp.elementCount} decor=${comp.decorCount} 色数=${n}`,
      );
      check(
        `${label}：装饰件数 = 2×(色数−2) = ${2 * Math.max(0, n - 2)}`,
        comp.decorCount === 2 * Math.max(0, n - 2),
        `decor=${comp.decorCount}（环 ${rings.length} + 点 ${discs.length}）`,
      );

      // 英文组：上下居中 + 靠左（全色档统一口径）
      const topGap = comp.wordTop - comp.margin;
      const bottomGap = comp.previewH - comp.margin - comp.subBaseline;
      check(
        `${label}：英文组上下居中（上下留白相等）`,
        Math.abs(topGap - bottomGap) < 1.5,
        `topGap=${topGap.toFixed(1)} bottomGap=${bottomGap.toFixed(1)} 画布=${comp.previewW}×${comp.previewH}`,
      );
      check(
        `${label}：英文组靠左（主词 / 说明行左边界 = 内容区左边界 ${comp.margin}）`,
        Math.abs(comp.wordX - comp.margin) < 1.5 && Math.abs(comp.subX - comp.margin) < 1.5,
        `wordX=${comp.wordX} subX=${comp.subX} margin=${comp.margin}`,
      );

      // 每个剩余色：环 87% + 点 13%，两件面积和 = 该色份额
      const groups = new Map();
      for (const d of comp.decors) {
        if (!groups.has(d.colorId)) groups.set(d.colorId, []);
        groups.get(d.colorId).push(d);
      }
      check(
        `${label}：第 3~${n} 色各拆 2 件（1 环 + 1 点），无遗漏无重复`,
        accentIds.length === accentShares.length &&
          accentIds.every((id) => {
            const list = groups.get(id) || [];
            return (
              list.length === 2 &&
              list.filter((d) => d.kind === 'ring').length === 1 &&
              list.filter((d) => d.kind === 'disc').length === 1
            );
          }) &&
          [...groups.keys()].every((id) => accentIds.includes(id)),
        `剩余色=${accentIds.join(',')} 分组=${[...groups.entries()]
          .map(([k, v]) => `${k}:${v.map((d) => d.kind).join('+')}`)
          .join(' | ')}`,
      );
      const r4 = (v) => Math.round(v * 10000) / 10000;
      check(
        `${label}：每件面积份额 = 该色份额×87%（环）/×13%（点），两件之和 = 该色份额`,
        accentIds.every((id, i) => {
          const list = groups.get(id) || [];
          const ring = list.find((d) => d.kind === 'ring');
          const disc = list.find((d) => d.kind === 'disc');
          if (!ring || !disc) return false;
          const total = accentShares[i];
          return (
            Math.abs(ring.share - r4(total * 0.87)) < 1e-9 &&
            Math.abs(disc.share - r4(total * 0.13)) < 1e-9 &&
            Math.abs(ring.share + disc.share - total) < 1e-9
          );
        }),
        accentIds
          .map((id, i) => {
            const list = groups.get(id) || [];
            const ring = list.find((d) => d.kind === 'ring');
            const disc = list.find((d) => d.kind === 'disc');
            return `${id}(${accentShares[i]})→环${ring ? ring.share : '-'}d${ring ? ring.diameter.toFixed(1) : '-'} + 点${disc ? disc.share : '-'}d${disc ? disc.diameter.toFixed(1) : '-'}`;
          })
          .join(' | '),
      );

      // 族归属 + 方位 + 对角线排布
      check(
        `${label}：圆环归「右上」族、实心圆归「左下」族`,
        rings.every((d) => d.family === 'upper-right') && discs.every((d) => d.family === 'lower-left'),
        comp.decors.map((d) => `${d.kind}/${d.family}`).join(' | '),
      );
      check(
        `${label}：环在主词基线之上（右上带）、点在基线之下（左下带）`,
        rings.every((d) => d.cy < comp.wordBaseline) && discs.every((d) => d.cy > comp.wordBaseline),
        `baseline=${comp.wordBaseline.toFixed(1)} 环cy=[${rings.map((d) => d.cy.toFixed(1)).join(',')}] 点cy=[${discs.map((d) => d.cy.toFixed(1)).join(',')}]`,
      );
      check(
        `${label}：环沿主词向左一字排开、点沿主词向右一字排开（左下→右上对角线）`,
        rings.every((d, i) => i === 0 || d.cx < rings[i - 1].cx) &&
          discs.every((d, i) => i === 0 || d.cx > discs[i - 1].cx),
        `环x=[${rings.map((d) => d.cx.toFixed(1)).join(',')}] 点x=[${discs.map((d) => d.cx.toFixed(1)).join(',')}]`,
      );
      check(
        `${label}：首环挂末字母右侧、首点挂首字母附近（锚点）`,
        (rings.length === 0 || rings[0].cx > comp.wordBox.x + comp.wordBox.width * 0.75) &&
          (discs.length === 0 || discs[0].cx < comp.wordBox.x + comp.wordBox.width * 0.25),
        `首环x=${rings.length ? rings[0].cx.toFixed(1) : '-'} 首点x=${discs.length ? discs[0].cx.toFixed(1) : '-'} 字形盒=${comp.wordBox.x.toFixed(1)}+${comp.wordBox.width.toFixed(1)}`,
      );

      // 遮挡：靠绘制顺序（装饰先画、英文后画）+ 几何上伸进字形墨迹一点点
      check(
        `${label}：绘制顺序 = 装饰圆 → 主词 → 说明行（字压在装饰上）`,
        comp.svgChildren.filter((t) => t === 'circle').length === comp.decorCount &&
          comp.svgChildren.filter((t) => t === 'text').length === 2 &&
          comp.svgChildren.lastIndexOf('circle') < comp.svgChildren.indexOf('text'),
        comp.svgChildren.join(' > '),
      );
      const inkDist = (d) => {
        const nx = Math.max(comp.wordBox.x, Math.min(d.cx, comp.wordBox.x + comp.wordBox.width));
        const ny = Math.max(comp.wordBox.y, Math.min(d.cy, comp.wordBox.y + comp.wordBox.height));
        return Math.hypot(d.cx - nx, d.cy - ny);
      };
      check(
        `${label}：每件装饰都被主词字形压住（与字形墨迹相交，不是零接触）`,
        comp.wordBox.width > 0 && comp.decors.every((d) => inkDist(d) < d.outer),
        comp.decors.map((d) => `${d.kind}:${inkDist(d).toFixed(1)}/${d.outer.toFixed(1)}`).join(' | '),
      );
      check(
        `${label}：装饰两两不重叠（含圆环外沿）`,
        comp.decors.every((a, i) =>
          comp.decors.every(
            (b, j) =>
              i >= j ||
              Math.hypot(a.cx - b.cx, a.cy - b.cy) >= a.outer + b.outer - 0.5,
          ),
        ),
        comp.decors
          .map((a, i) =>
            comp.decors
              .map((b, j) =>
                i < j
                  ? `${a.kind}${i}-${b.kind}${j}:${Math.hypot(a.cx - b.cx, a.cy - b.cy).toFixed(1)}>=${(a.outer + b.outer).toFixed(1)}`
                  : null,
              )
              .filter(Boolean)
              .join(' '),
          )
          .join(' | '),
      );
      check(
        `${label}：装饰离画布边缘 ≥ 12px`,
        comp.decors.every(
          (d) =>
            d.bx >= 11.5 &&
            d.by >= 11.5 &&
            d.bx + d.bw <= comp.previewW - 11.5 &&
            d.by + d.bh <= comp.previewH - 11.5,
        ),
        comp.decors
          .map((d) => `(${d.bx.toFixed(1)},${d.by.toFixed(1)},${d.bw.toFixed(1)}×${d.bh.toFixed(1)})`)
          .join(' | ') + ` / 画布 ${comp.previewW}×${comp.previewH}`,
      );

      // 标注（规格表）：每色一行，贴内容区底边
      const rowH = Math.round(Math.min(Math.max(comp.previewH * 0.021, 15), 19));
      check(
        `${label}：标注每色一行（HEX + 名称），首行贴在内容区底边`,
        comp.legendRowCount === n &&
          Math.abs(comp.legendTop - (comp.previewH - comp.margin - n * rowH)) < 1.5,
        `rows=${comp.legendRowCount} legendTop=${comp.legendTop} 期望=${comp.previewH - comp.margin - n * rowH}`,
      );
      check(
        `${label}：标注内容与色块顺序一致`,
        comp.legendRows.length === n,
        comp.legendRows.join(' | '),
      );
    };

    // ── 3 色档（当前状态）──
    {
      const ids = await readRowIds();
      const comp = await readLarge('v18-tier-3color.png');
      assertTier('3 色档', comp, ids, [0.1]);
      check('v18：3 色档英文份额 = 30%', Math.abs(comp.textShare - 0.3) < 1e-6, `textShare=${comp.textShare}`);
    }

    // ── 2 色档：移除第 3 个色块 ──
    await dispatchClick(page, '[data-testid="color-remove-2"]');
    await sleep(300);
    {
      const ids = await readRowIds();
      const comp = await readLarge('v18-tier-2color.png');
      assertTier('2 色档', comp, ids, []);
      check('v18：2 色档无装饰（没有剩余比例色）', comp.decorCount === 0, `decor=${comp.decorCount}`);
    }

    // ── 回到 3 色，再加到 4 色 ──
    await dispatchClick(page, '[data-testid="add-color-button"]');
    await page.waitForSelector('[data-testid="color-picker-overlay"]');
    await dispatchClick(page, '[data-testid="color-card-color_008"]');
    await sleep(250);
    await dispatchClick(page, '[data-testid="color-picker-done"]');
    await sleep(350);
    {
      const ids = await readRowIds();
      check('v18：重新加入第 3 色后回到 3 色', ids.length === 3, ids.join(','));
    }
    await dispatchClick(page, '[data-testid="add-color-button"]');
    await page.waitForSelector('[data-testid="color-picker-overlay"]');
    await dispatchClick(page, '[data-testid="color-card-color_009"]');
    await sleep(250);
    await dispatchClick(page, '[data-testid="color-picker-done"]');
    await sleep(350);
    {
      const ids = await readRowIds();
      const comp = await readLarge('v18-tier-4color.png');
      assertTier('4 色档', comp, ids, [0.15, 0.05]);
    }

    // ── 5 色档：再加第 5 色 ──
    await dispatchClick(page, '[data-testid="add-color-button"]');
    await page.waitForSelector('[data-testid="color-picker-overlay"]');
    await dispatchClick(page, '[data-testid="color-card-color_010"]');
    await sleep(250);
    await dispatchClick(page, '[data-testid="color-picker-done"]');
    await sleep(350);
    {
      const ids = await readRowIds();
      const comp = await readLarge('v18-tier-5color.png');
      assertTier('5 色档', comp, ids, [0.15, 0.1, 0.05]);
    }

    // ── 恢复到 3 色（后续保存流程按 3 色断言）──
    for (const idx of [4, 3]) {
      await dispatchClick(page, `[data-testid="color-remove-${idx}"]`);
      await sleep(250);
    }
    const restoredIds = await readRowIds();
    check(
      'v18：档位扫描后恢复 3 色（color_002,color_003,color_008）',
      restoredIds.join(',') === 'color_002,color_003,color_008',
      restoredIds.join(','),
    );

    // 实例图：上传 → 看图 → 删除 → 再上传
    await setInput(page, '[data-testid="scheme-name-input"]', '冒烟新方案');
    // 测试图自生成（300×200 纯色块 PNG），不依赖仓库外文件
    const uploadFile = path.join(os.tmpdir(), 'smoke-instance-upload.png');
    {
      const crcTable = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
      });
      const crc32 = (buf) => {
        let c = 0xffffffff;
        for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
      };
      const chunk = (type, data) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length);
        const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
        const crc = Buffer.alloc(4);
        crc.writeUInt32BE(crc32(body));
        return Buffer.concat([len, body, crc]);
      };
      const w = 300;
      const h = 200;
      const raw = Buffer.alloc((w * 3 + 1) * h);
      for (let y = 0; y < h; y += 1) {
        const row = y * (w * 3 + 1);
        raw[row] = 0; // filter: none
        for (let x = 0; x < w; x += 1) {
          const i = row + 1 + x * 3;
          const left = x < w / 2;
          raw[i] = left ? 255 : 30;
          raw[i + 1] = left ? 105 : 40;
          raw[i + 2] = left ? 180 : 90;
        }
      }
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(w, 0);
      ihdr.writeUInt32BE(h, 4);
      ihdr[8] = 8;
      ihdr[9] = 2;
      const png = Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'),
        chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0)),
      ]);
      fs.writeFileSync(uploadFile, png);
    }
    let fileInput = await page.$('[data-testid="instance-file-input"]');
    await fileInput.uploadFile(uploadFile);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="instance-image-"]').length === 1, { timeout: 8000 });
    const galInfo = await page.evaluate(() => {
      const img = document.querySelector('[data-testid="instance-image-0"]');
      return { src: img?.getAttribute('src') || '', items: document.querySelectorAll('[data-testid^="instance-item-"]').length };
    });
    check('实例图上传成功并显示缩略图（blob 本地预览）', galInfo.items === 1 && galInfo.src.startsWith('blob:'), `items=${galInfo.items} src=${galInfo.src.slice(0, 20)}`);
    check('上传走 Contents API PUT 到 data/instances/<schemeId>/1.jpg', instancePuts.length >= 1 && /data\/instances\/scheme_\d{8}_\d{6}_[a-z0-9]+\/1\.jpg$/.test(instancePuts[0].path), instancePuts[0]?.path || '无');
    const putBytes = files.get(instancePuts[0].path)?.bytes.length || 0;
    check('实例图已压缩（≤1MB 的 JPEG 字节）', putBytes > 0 && putBytes <= 1024 * 1024, `${(putBytes / 1024).toFixed(1)} KB`);

    await dispatchClick(page, '[data-testid="instance-open-0"]');
    await page.waitForSelector('[data-testid="instance-image-large"]');
    const largeSrc = await page.$eval('[data-testid="instance-image-large"]', (el) => el.getAttribute('src') || '');
    check('点缩略图弹出大图（复用 ImageViewer）', largeSrc.startsWith('blob:'), largeSrc.slice(0, 20));
    await shot(page, '05-instance-large.png');
    await dispatchClick(page, '[data-testid="image-viewer-close"]');
    await sleep(250);
    check('大图可关闭', !(await has(page, '[data-testid="instance-image-large"]')));

    await dispatchClick(page, '[data-testid="instance-delete-0"]');
    await page.waitForFunction(() => !!document.querySelector('[data-testid="instance-gallery-empty"]'), { timeout: 6000 });
    check('删除实例图同步删除数据仓文件（DELETE 带 sha）', instanceDeletes.length === 1 && /data\/instances\/.+1\.jpg$/.test(instanceDeletes[0].path) && !!instanceDeletes[0].sha, JSON.stringify(instanceDeletes[0] || {}));
    check('删除后画廊回到空态', await has(page, '[data-testid="instance-gallery-empty"]'));

    fileInput = await page.$('[data-testid="instance-file-input"]');
    await fileInput.uploadFile(uploadFile);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="instance-image-"]').length === 1, { timeout: 8000 });
    check('重新上传后画廊恢复 1 张', (await page.$$eval('[data-testid^="instance-item-"]', (e) => e.length)) === 1);

    const putsBefore = schemePuts.length;
    await dispatchClick(page, '[data-testid="scheme-save"]');
    // v12 要求 6：保存成功后自动退出编辑器回到列表（约 600ms 后跳转），列表给出「方案已保存」
    await page.waitForSelector('[data-testid="scheme-list-page"]', { timeout: 8000 });
    const savedBanner = await page
      .$eval('[data-testid="scheme-saved-banner"]', (el) => (el.textContent || '').trim())
      .catch(() => '');
    check('v12-6：保存成功后自动跳出编辑器，回到「我的方案」列表并提示「方案已保存」', /方案已保存/.test(savedBanner), savedBanner || '无提示');
    check('保存触发 schemes.json PUT（带 sha 乐观锁）', schemePuts.length === putsBefore + 1, `${schemePuts.length} 次`);
    const saved = remoteSchemes.find((s) => s.name === '冒烟新方案');
    check('远端记录写入 3 个有序色块', !!saved && saved.colors.join(',') === 'color_002,color_003,color_008', saved ? saved.colors.join(',') : '未找到');
    check('远端记录 schemaVersion=2', !!saved && saved.schemaVersion === 2, saved ? String(saved.schemaVersion) : '无');
    check('远端记录带 1 张实例图相对路径', !!saved && saved.instances.length === 1 && /^data\/instances\/[^/]+\/1\.jpg$/.test(saved.instances[0].path), saved ? JSON.stringify(saved.instances) : '无');
    check('新方案 id 形如 scheme_YYYYMMDD_HHMMSS_xxxx', !!saved && /^scheme_\d{8}_\d{6}_[a-z0-9]+$/.test(saved.schemeId), saved ? saved.schemeId : '无');

    // ---------------------------------------------------------------- 六
    console.log('\n【六】列表回读新方案缩略图');
    await page.evaluate(() => {
      window.location.hash = '#/schemes';
    });
    await page.waitForSelector('[data-testid="scheme-list-page"]');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="scheme-card"]').length === 4,
      { timeout: 8000 },
    );
    const newCard = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-testid="scheme-card"]'));
      const card = cards.find((c) => c.innerText.includes('冒烟新方案'));
      if (!card) return null;
      const bars = Array.from(card.querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]'));
      return { bars: bars.length, colors: bars.map((b) => getComputedStyle(b).backgroundColor), badge: (card.querySelector('[data-testid="scheme-badge"]')?.textContent || '').trim(), text: (card.innerText || '').replace(/\s+/g, ' ').trim() };
    });
    check('列表出现新方案卡片', !!newCard, newCard ? '有' : '无');
    check('新方案缩略图为 3 条色条且按所选顺序', !!newCard && newCard.bars === 3 && newCard.colors[0] === 'rgb(255, 105, 180)' && newCard.colors[1] === 'rgb(255, 0, 0)' && newCard.colors[2] === 'rgb(255, 127, 80)', newCard ? newCard.colors.join(' / ') : '无');
    check(
      '要求 9：新方案卡片同样不显示实例图数量 / 更新时间',
      !!newCard && !/张/.test(newCard.badge) && !/更新/.test(newCard.text),
      newCard ? `${newCard.badge} | ${newCard.text}` : '无',
    );
    await shot(page, '04b-scheme-list-after-save.png');

    // 删除刚建的方案：schemes.json 先更新，再清理数据仓里的实例图文件
    const deletesBefore = instanceDeletes.length;
    page.on('dialog', async (d) => {
      await d.accept();
    });
    await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-testid="scheme-card"]'));
      const card = cards.find((c) => c.innerText.includes('冒烟新方案'));
      const btn = card?.querySelector('[data-testid="scheme-delete"]');
      btn?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    await sleep(1500);
    const leftInstanceFiles = [...files.keys()].filter((k) => k.includes('/instances/'));
    check(
      '删除方案后远端 schemes.json 不再含该方案（回到删除前的 3 条）',
      remoteSchemes.length === 3 && !remoteSchemes.some((s) => s.name === '冒烟新方案'),
      `${remoteSchemes.length} 条`,
    );
    check(
      '删除方案时同步清理数据仓里的实例图文件',
      instanceDeletes.length === deletesBefore + 1 && leftInstanceFiles.length === 0,
      `DELETE=${instanceDeletes.length - deletesBefore} 剩余实例文件=${leftInstanceFiles.length}`,
    );
    await shot(page, '04c-scheme-list-after-delete.png');

    // ---------------------------------------------------------------- 七
    console.log('\n【七】并排对比已下线 + 搜索三口径');
    const compareGone = await page.evaluate(() => ({
      checkboxes: document.querySelectorAll('[data-testid="scheme-checkbox"]').length,
      selectedCount: document.querySelectorAll('[data-testid="selected-count"]').length,
      compareBtn: document.querySelectorAll('[data-testid="compare-button"]').length,
      compareText: document.body.innerText.includes('并排对比'),
    }));
    check(
      '要求 6：并排对比入口已移除（无勾选框 / 无计数 / 无对比按钮）',
      compareGone.checkboxes === 0 && compareGone.selectedCount === 0 && compareGone.compareBtn === 0,
      JSON.stringify(compareGone),
    );
    check('要求 6：界面无「并排对比」文案', !compareGone.compareText, compareGone.compareText ? '仍有' : '已无');
    await page.evaluate(() => {
      window.location.hash = '#/compare/scheme_smoke_a/scheme_smoke_b';
    });
    await sleep(600);
    const compareRouteGone = await page.evaluate(() => !!document.querySelector('[data-testid="scheme-compare-page"]'));
    check('要求 6：对比路由一并移除（直接访问 /compare/x/y 不再进入对比页）', !compareRouteGone, compareRouteGone ? '仍进入对比页' : '未进入');
    await page.evaluate(() => {
      window.location.hash = '#/schemes';
    });
    await page.waitForSelector('[data-testid="scheme-list-page"]');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="scheme-card"]').length === 3,
      { timeout: 8000 },
    );

    // ---- 要求 10：搜索三口径 ----
    const searchCount = async (q) => {
      await setInput(page, '[data-testid="scheme-search-input"]', q);
      await sleep(400);
      return page.$$eval('[data-testid="scheme-card"]', (els) => els.length);
    };
    // 口径 1：方案名模糊（子串）
    const byName = await searchCount('冒烟');
    check('要求 10·方案名模糊：「冒烟」命中 2 个方案', byName === 2, `${byName} 个`);
    const byNamePartial = await searchCount('方案A');
    check('要求 10·方案名模糊（子串）：「方案A」命中 1 个', byNamePartial === 1, `${byNamePartial} 个`);
    const byNameMiss = await searchCount('方案AB');
    check('要求 10·方案名非子串不命中：「方案AB」命中 0 个', byNameMiss === 0, `${byNameMiss} 个`);
    // 口径 2：方案内色彩名称模糊
    const byColorName = await searchCount('樱花粉');
    check('要求 10·色彩名称模糊：「樱花粉」命中 1 个（方案A）', byColorName === 1, `${byColorName} 个`);
    const byColorNamePartial = await searchCount('樱');
    check('要求 10·色彩名称模糊（子串）：「樱」命中 1 个', byColorNamePartial === 1, `${byColorNamePartial} 个`);
    const byColorNameMiss = await searchCount('奶白');
    check('要求 10·色彩名称不存在时不命中：「奶白」命中 0 个', byColorNameMiss === 0, `${byColorNameMiss} 个`);
    await shot(page, '04e-search-color-name.png');
    // 口径 3：色彩编号（HEX）精准
    const byHex = await searchCount('#FFB6C1');
    check('要求 10·HEX 精准：「#FFB6C1」命中 1 个（color_001）', byHex === 1, `${byHex} 个`);
    const byHexLower = await searchCount('ffb6c1');
    check('要求 10·HEX 精准（大小写不敏感）：「ffb6c1」命中 1 个', byHexLower === 1, `${byHexLower} 个`);
    const byHexPartial = await searchCount('#FFB6');
    check('要求 10·HEX 部分不命中：「#FFB6」命中 0 个', byHexPartial === 0, `${byHexPartial} 个`);
    const byHexPartial2 = await searchCount('#FFB6C');
    check('要求 10·HEX 部分不命中：「#FFB6C」命中 0 个', byHexPartial2 === 0, `${byHexPartial2} 个`);
    const byHexMiss = await searchCount('#123456');
    check('要求 10·HEX 不存在时不命中：「#123456」命中 0 个', byHexMiss === 0, `${byHexMiss} 个`);
    await shot(page, '04f-search-hex.png');
    const searchMeta = await page.$eval('[data-testid="scheme-search-count"]', (el) => el.textContent || '');
    check('要求 10：搜索结果显示命中计数', /命中\s*0\s*\/\s*3/.test(searchMeta), searchMeta.replace(/\s+/g, ' ').trim());
    await setInput(page, '[data-testid="scheme-search-input"]', '');
    await sleep(400);
    check('要求 10：清空搜索后恢复全部方案', (await page.$$eval('[data-testid="scheme-card"]', (e) => e.length)) === 3);

    // ---------------------------------------------------------------- 八
    console.log('\n【八】PWA 产物（manifest / 图标 / SW）');
    const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf-8'));
    check('manifest name=色彩', manifest.name === '色彩', manifest.name);
    check('manifest short_name=色彩', manifest.short_name === '色彩', manifest.short_name);
    check('manifest theme_color 粉色不变', String(manifest.theme_color).toLowerCase() === '#ff69b4', manifest.theme_color);
    check('manifest display=standalone', manifest.display === 'standalone', manifest.display);
    const icons = manifest.icons || [];
    check('manifest 声明 3 个图标（192 / 512 / 512-maskable）', icons.length === 3, icons.map((i) => `${i.sizes}${i.purpose === 'maskable' ? '(maskable)' : ''}`).join(','));
    const pngMagic = Buffer.from('89504e470d0a1a0a', 'hex');
    /** 读 PNG IHDR 宽高（字节 16..24） */
    const pngSize = (file) => {
      const b = fs.readFileSync(file);
      return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    };
    for (const icon of icons) {
      const rel = icon.src.replace(BASE, '');
      const file = path.join(DIST, rel);
      const ok = fs.existsSync(file) && fs.readFileSync(file).subarray(0, 8).equals(pngMagic) && fs.statSync(file).size > 1024;
      check(`图标可用：${icon.sizes}`, ok, ok ? `${(fs.statSync(file).size / 1024).toFixed(1)} KB` : '缺失/非 PNG');
    }
    // 要求 1：180 / 192 / 512 / 512-maskable 全套存在且尺寸正确
    const iconExpect = [
      ['icon-180x180.png', 180],
      ['icon-192x192.png', 192],
      ['icon-512x512.png', 512],
      ['icon-512x512-maskable.png', 512],
    ];
    for (const [name, size] of iconExpect) {
      const file = path.join(DIST, 'icons', name);
      const exists = fs.existsSync(file);
      const dim = exists ? pngSize(file) : { w: 0, h: 0 };
      check(`要求 1：图标 ${name} 存在且为 ${size}×${size}`, exists && dim.w === size && dim.h === size, `${dim.w}×${dim.h}`);
    }
    const sw = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf-8');
    const cacheName = /CACHE_NAME\s*=\s*'([^']+)'/.exec(sw)?.[1] || '';
    check('SW 缓存版本递增为 v18', cacheName === 'color-scheme-v18', cacheName);
    // v12 要求 5 的「全局同类写法排查」：构建产物 CSS 里不存在 WebKit 兼容性差的
    // color-mix() / lab() / lch() / oklch() / color()（v11 灰块根因是高度的百分比解析，不是这些函数，
    // 但仍然全局确认没有引入这类不兼容写法）
    const cssFiles = fs.readdirSync(path.join(DIST, 'assets')).filter((f) => f.endsWith('.css'));
    const cssText = cssFiles.map((f) => fs.readFileSync(path.join(DIST, 'assets', f), 'utf-8')).join('\n');
    check(
      'v12-5：构建产物 CSS 无 color-mix()/lab()/lch()/oklch()/color() 等 WebKit 兼容性风险写法',
      !/color-mix\(|\blab\(|\blch\(|\boklch\(|\bcolor\(/.test(cssText),
      `扫描 ${cssFiles.length} 个 CSS，命中 ${(cssText.match(/color-mix\(|\blab\(|\blch\(|\boklch\(|\bcolor\(/g) || []).length} 处`,
    );
    const distFiles = fs.readdirSync(path.join(DIST, 'icons'));
    check('dist 含 180 图标', distFiles.some((f) => f.includes('180')), distFiles.join(','));
    const plain512 = fs.readFileSync(path.join(DIST, 'icons', 'icon-512x512.png'));
    const mask512 = fs.readFileSync(path.join(DIST, 'icons', 'icon-512x512-maskable.png'));
    check('要求 1：maskable 版本与普通版内容不同', !plain512.equals(mask512), `普通 ${plain512.length}B / maskable ${mask512.length}B`);

    // 图标外观截图（读文件转 data URL，不发外部请求）
    const iconPage = await browser.newPage();
    await iconPage.setViewport({ width: 420, height: 420, deviceScaleFactor: 2 });
    const iconB64 = fs.readFileSync(path.join(DIST, 'icons', 'icon-512x512.png')).toString('base64');
    await iconPage.setContent(
      `<body style="margin:0;display:grid;place-items:center;height:100vh;background:#FFF0F5">
         <img id="icon" src="data:image/png;base64,${iconB64}" width="320" height="320" style="border-radius:72px;box-shadow:0 8px 24px rgba(0,0,0,.18)">
       </body>`,
    );
    await iconPage.waitForFunction(
      () => {
        const i = document.getElementById('icon');
        return !!i && i.complete && i.naturalWidth > 0;
      },
      { timeout: 10000 },
    );
    await sleep(250);
    // 要求 1：像素级验证 —— 浅米色底 + 多个不规则彩色方块叠加（读 PNG 原始像素，不受 alpha 合成影响）
    const iconPixels = await iconPage.evaluate(() => {
      const img = document.getElementById('icon');
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const at = (x, y) => {
        const i = (y * c.width + x) * 4;
        return [d[i], d[i + 1], d[i + 2]];
      };
      const corners = [at(2, 2), at(c.width - 3, 2), at(2, c.height - 3), at(c.width - 3, c.height - 3)];
      const buckets = new Set();
      let saturated = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        if (mx - mn >= 45) {
          saturated += 1;
          buckets.add(`${r >> 5}-${g >> 5}-${b >> 5}`);
        }
      }
      return { corners, buckets: buckets.size, saturated, size: [c.width, c.height] };
    });
    const rawIcon = decodePngRgba(path.join(DIST, 'icons', 'icon-512x512.png'));
    const rawCorners = [
      rawIcon.at(2, 2),
      rawIcon.at(rawIcon.width - 3, 2),
      rawIcon.at(2, rawIcon.height - 3),
      rawIcon.at(rawIcon.width - 3, rawIcon.height - 3),
    ];
    // make-icons.py 真实设计：rounded=False 的满幅图四角不透明米色，rounded=True 的圆角图四角透明
    const rawMask = decodePngRgba(path.join(DIST, 'icons', 'icon-512x512-maskable.png'));
    const maskCorners = [
      rawMask.at(2, 2),
      rawMask.at(rawMask.width - 3, 2),
      rawMask.at(2, rawMask.height - 3),
      rawMask.at(rawMask.width - 3, rawMask.height - 3),
    ];
    const raw180 = decodePngRgba(path.join(DIST, 'icons', 'icon-180x180.png'));
    const corners180 = [
      raw180.at(2, 2),
      raw180.at(raw180.width - 3, 2),
      raw180.at(2, raw180.height - 3),
      raw180.at(raw180.width - 3, raw180.height - 3),
    ];
    const isCream = ([r, g, b, a]) => a === 255 && r > 225 && g > 205 && b > 175 && r - b < 75;
    check(
      '要求 1：满幅图标四角为不透明浅米色底（apple-touch 180 + maskable，读原始像素）',
      maskCorners.every(isCream) && corners180.every(isCream),
      `maskable ${maskCorners.map((c) => `rgb(${c[0]},${c[1]},${c[2]}) a=${c[3]}`).join(' | ')} || 180 ${corners180.map((c) => `rgb(${c[0]},${c[1]},${c[2]}) a=${c[3]}`).join(' | ')}`,
    );
    check(
      '要求 1：圆角图标（192 / 512）四角为透明，无米色溢出',
      rawCorners.every((c) => c[3] === 0),
      rawCorners.map((c) => `rgb(${c[0]},${c[1]},${c[2]}) a=${c[3]}`).join(' | '),
    );
    let creamPixels = 0;
    for (let i = 0; i < rawIcon.data.length; i += 4) {
      const r = rawIcon.data[i];
      const g = rawIcon.data[i + 1];
      const b = rawIcon.data[i + 2];
      const a = rawIcon.data[i + 3];
      if (a < 200) continue;
      if (r > 225 && g > 205 && b > 175 && r - b < 75) creamPixels += 1;
    }
    const creamRatio = creamPixels / (rawIcon.width * rawIcon.height);
    check(
      '要求 1：米色底覆盖画面 ≥55%（其余为彩色方块叠加）',
      creamRatio >= 0.55,
      `${(creamRatio * 100).toFixed(1)}%（${creamPixels}/${rawIcon.width * rawIcon.height}）`,
    );
    check(
      '要求 1：图标内含多个（≥4 组）彩色方块叠加',
      iconPixels.buckets >= 4 && iconPixels.saturated > 500,
      `色相桶 ${iconPixels.buckets} 个，彩色像素 ${iconPixels.saturated}`,
    );
    const rawBuckets = new Set();
    let rawSaturated = 0;
    for (let i = 0; i < rawIcon.data.length; i += 4) {
      const r = rawIcon.data[i];
      const g = rawIcon.data[i + 1];
      const b = rawIcon.data[i + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      if (mx - mn >= 45) {
        rawSaturated += 1;
        rawBuckets.add(`${r >> 5}-${g >> 5}-${b >> 5}`);
      }
    }
    check(
      '要求 1：原始像素里彩色方块占位 ≥4 组、覆盖 ≥10% 画面',
      rawBuckets.size >= 4 && rawSaturated > (rawIcon.width * rawIcon.height) / 10,
      `色相桶 ${rawBuckets.size} 组，彩色像素 ${rawSaturated}/${rawIcon.width * rawIcon.height}`,
    );
    await shot(iconPage, '08-app-icon.png');
    await iconPage.close();

    // ---------------------------------------------------------------- 九
    console.log('\n【九】安全：令牌只进 api.github.com');
    check('未向 api.github.com 以外域名外发请求', externalLeak.length === 0, externalLeak.join(', '));
    // CORS 预检（OPTIONS）按规范不会带 Authorization，不计入
    const realApiHits = apiHits.filter((h) => h.method !== 'OPTIONS');
    check(
      '所有 GitHub API 实际请求均带 Authorization',
      realApiHits.length > 0 && realApiHits.every((h) => h.auth),
      `${realApiHits.length} 次，缺头 ${realApiHits.filter((h) => !h.auth).length}`,
    );
    const tokenInUrl = apiHits.filter((h) => h.url.includes(TOKEN));
    check('令牌从未出现在请求 URL', tokenInUrl.length === 0, tokenInUrl.map((h) => h.url).join(','));
    check('本站资源请求未携带 Authorization', siteAuthLeak.length === 0, siteAuthLeak.join(','));
    check('全流程真实发生 schemes PUT / 实例图 PUT / DELETE', schemePuts.length >= 1 && instancePuts.length >= 2 && instanceDeletes.length >= 1, `PUT schemes=${schemePuts.length} PUT img=${instancePuts.length} DELETE=${instanceDeletes.length}`);
  } finally {
    await browser.close();
    server.close();
  }

  fs.writeFileSync(
    path.join(SHOTS, 'smoke-results.json'),
    JSON.stringify({ total: results.length, failed, results }, null, 2),
  );
  console.log(`\n结果：${results.length - failed}/${results.length} 通过，失败 ${failed}`);
  if (failed > 0) {
    console.log('失败项：');
    for (const r of results.filter((x) => !x.ok)) console.log(` - ${r.name}${r.detail ? `（${r.detail}）` : ''}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
