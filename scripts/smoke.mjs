/**
 * 端到端冒烟脚本（v3「色彩」）：在真实 Chromium 中跑构建产物 dist/。
 *
 * 覆盖：
 *  一 身份与导航（title/apple-title=色彩、三个页签无样式库）
 *  二 色彩库（色卡 / 大图 HEX / 复制 / 搜索 / 筛选）
 *  三 设置页（配置保存 / 连接测试 / 版本 v10 / 无渲染引擎项 / iOS 换图标提示）
 *  四 我的方案（v2 与旧格式兼容、色条缩略图、实例徽标、新增入口）
 *  五 新增方案（2~5 色、主色铺底、辅色右侧小方块、编号标注、排序、实例上传/看图/删除、保存）
 *  六 列表回读（新方案色条缩略图）
 *  七 并排对比（新式预览 + 色位差异表 + 横屏沉浸）
 *  八 PWA（manifest/title/图标/SW 版本）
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

    // ---------------------------------------------------------------- 一
    console.log('【一】身份与导航');
    await page.goto(baseUrl, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="color-grid"]');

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
    check('导航中无「样式库」入口', !nav.labels.some((l) => l.includes('样式库')), nav.labels.join(','));
    check('整页文案不含「样式库」', !nav.bodyText.includes('样式库'), nav.bodyText.includes('样式库') ? '出现了' : '未出现');
    await shot(page, '01-nav-three-tabs.png');

    // ---------------------------------------------------------------- 二
    console.log('\n【二】色彩库');
    const cardCount = await page.$$eval('[data-testid^="color-card-"]', (els) => els.length);
    check('色彩库渲染 100+ 色卡', cardCount >= 100, `实际 ${cardCount} 张`);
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
    await setInput(page, '[data-testid="color-search-input"]', '');
    await sleep(250);

    await dispatchClick(page, '[data-testid="hue-pink"]');
    await sleep(250);
    const pinkCount = await page.$$eval('[data-testid^="color-card-"]', (els) => els.length);
    check('按色相筛选（粉）', pinkCount > 0 && pinkCount < cardCount, `粉色 ${pinkCount} / 全部 ${cardCount}`);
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
    check('设置页版本号为 v10（3.0.0）', /v10/.test(settingsInfo.version) && /3\.0\.0/.test(settingsInfo.version), settingsInfo.version);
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
      () => document.querySelectorAll('[data-testid="scheme-card"]').length === 2,
      { timeout: 8000 },
    );
    const listInfo = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-testid="scheme-card"]'));
      return cards.map((card) => {
        const bars = Array.from(card.querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]'));
        return {
          name: (card.querySelector('[class*="name"]')?.textContent || '').trim(),
          barCount: bars.length,
          firstBar: bars[0] ? getComputedStyle(bars[0]).backgroundColor : '',
          badge: (card.querySelector('[data-testid="scheme-badge"]')?.textContent || '').trim(),
        };
      });
    });
    check('列表展示 2 个方案', listInfo.length === 2, `${listInfo.length} 个`);
    check('方案缩略图为色条（A 方案 3 条）', listInfo[0].barCount === 3, `${listInfo[0].barCount} 条`);
    check('色条首块 = 主色 #FFB6C1', listInfo[0].firstBar === 'rgb(255, 182, 193)', listInfo[0].firstBar);
    check('有实例图的方案显示张数徽标', /1\s*张/.test(listInfo[0].badge), listInfo[0].badge || '无');
    const bCard = listInfo.find((c) => c.name.includes('冒烟方案B'));
    check('2 色方案缩略图为 2 条色条', !!bCard && bCard.barCount === 2, bCard ? bCard.barCount : '无');
    await shot(page, '04-scheme-list-thumbs.png');

    // ---------------------------------------------------------------- 五
    console.log('\n【五】新增方案：选色→预览→实例图→保存');
    await dispatchClick(page, '[data-testid="create-scheme-button"]');
    await page.waitForSelector('[data-testid="scheme-editor-page"]');
    const emptyHint = await page.$eval('[data-testid="scheme-editor-page"]', (el) => el.innerText);
    check('新方案空态提示「第 1 个色块即主色」', emptyHint.includes('第 1 个色块即主色'), emptyHint.includes('第 1 个色块即主色') ? '有' : '无');

    for (const id of ['color_002', 'color_003', 'color_008']) {
      await dispatchClick(page, '[data-testid="add-color-button"]');
      await page.waitForSelector('[data-testid="color-picker-overlay"]');
      await dispatchClick(page, `[data-testid="color-card-${id}"]`);
      await sleep(150);
      const stillPicker = await has(page, '[data-testid="color-picker-overlay"]');
      if (stillPicker) {
        // 多选模式下选完需要确认关闭
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
    await sleep(300);
    if (await has(page, '[data-testid="color-picker-overlay"]')) {
      await page.$eval('[data-testid="color-picker-overlay"]', (el) =>
        el.dispatchEvent(new MouseEvent('click', { bubbles: true })),
      );
      await sleep(250);
    }

    const rows = await waitCount(page, 'color-row-', 3);
    check('选 3 色后色块列表 3 行', rows === 3, `${rows} 行`);
    const primaryBadge = await page.evaluate(() => {
      const row = document.querySelector('[data-testid="color-row-0"]');
      return row ? row.innerText : '';
    });
    check('第 1 个色块标注「主色」', primaryBadge.includes('主色'), primaryBadge.replace(/\s+/g, ' ').slice(0, 40));

    const preview = await page.evaluate(() => {
      const el = (id) => document.querySelector(`[data-testid="${id}"]`);
      const rail = el('editor-preview-rail');
      return {
        primaryBg: getComputedStyle(el('editor-preview')).backgroundColor,
        primaryNumber: el('editor-preview-primary-number')?.textContent?.trim(),
        primaryHex: el('editor-preview-primary-hex')?.textContent?.trim(),
        primaryTextColor: getComputedStyle(el('editor-preview-primary-label')).color,
        railCount: rail ? rail.querySelectorAll('[data-testid^="editor-preview-swatch-"]').length : 0,
        label0: el('editor-preview-label-0')?.textContent?.trim() || '',
        label1: el('editor-preview-label-1')?.textContent?.trim() || '',
      };
    });
    check('预览主色全屏铺底（#FF69B4）', preview.primaryBg === 'rgb(255, 105, 180)', preview.primaryBg);
    check('主色标注含编号 002 与 HEX', preview.primaryNumber === '002' && preview.primaryHex === '#FF69B4', `${preview.primaryNumber} ${preview.primaryHex}`);
    check('深色主色上使用浅色文字', preview.primaryTextColor === 'rgb(255, 255, 255)', preview.primaryTextColor);
    check('辅色以 2 个小方块排在右侧', preview.railCount === 2, `${preview.railCount} 个`);
    check(
      '辅色方块标注颜色编号（2.003 / 3.008）',
      preview.label0.includes('003') && preview.label1.includes('008'),
      `${preview.label0.replace(/\s+/g, ' ')} | ${preview.label1.replace(/\s+/g, ' ')}`,
    );
    await shot(page, '02-editor-new-scheme.png');

    // 排序：下移主色 → 第 2 色成为主色；再上移还原
    await dispatchClick(page, '[data-testid="color-down-0"]');
    await sleep(250);
    const afterDown = await page.$eval('[data-testid="editor-preview"]', (el) => getComputedStyle(el).backgroundColor);
    check('下移后第 2 色变为主色（#FF0000）', afterDown === 'rgb(255, 0, 0)', afterDown);
    const upDisabled = await page.evaluate(() => {
      const d = document.querySelector('[data-testid="color-up-0"]');
      return { disabled: !!d?.disabled, p: document.querySelector('[data-testid="editor-preview-primary-number"]')?.textContent?.trim() };
    });
    check('新主色上移按钮禁用（主色不能前移）', upDisabled.disabled === true && upDisabled.p === '003', `disabled=${upDisabled.disabled} 编号=${upDisabled.p}`);
    await dispatchClick(page, '[data-testid="color-up-1"]');
    await sleep(250);
    const afterUp = await page.$eval('[data-testid="editor-preview"]', (el) => getComputedStyle(el).backgroundColor);
    check('上移还原后主色回到 #FF69B4', afterUp === 'rgb(255, 105, 180)', afterUp);

    // 大图预览
    await dispatchClick(page, '[data-testid="editor-expand-preview"]');
    await page.waitForSelector('[data-testid="editor-preview-large"]');
    const largeInfo = await page.evaluate(() => {
      const el = (id) => document.querySelector(`[data-testid="${id}"]`);
      return {
        bg: getComputedStyle(el('editor-preview-large')).backgroundColor,
        number: el('editor-preview-large-primary-number')?.textContent?.trim(),
      };
    });
    check('大图预览同样主色铺底并带编号', largeInfo.bg === 'rgb(255, 105, 180)' && largeInfo.number === '002', `${largeInfo.bg} ${largeInfo.number}`);
    await shot(page, '03-editor-preview-large.png');
    await page.$eval('[data-testid="image-viewer-overlay"]', (el) =>
      el.dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
    await sleep(250);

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
    await page.waitForFunction(() => {
      const t = document.querySelector('[data-testid="editor-toast"]');
      return !!t && /已保存/.test(t.textContent || '');
    }, { timeout: 8000 });
    const toast = await page.$eval('[data-testid="editor-toast"]', (el) => el.textContent || '');
    check('保存成功提示', toast.includes('已保存到 GitHub 数据仓'), toast.trim());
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
      () => document.querySelectorAll('[data-testid="scheme-card"]').length === 3,
      { timeout: 8000 },
    );
    const newCard = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-testid="scheme-card"]'));
      const card = cards.find((c) => c.innerText.includes('冒烟新方案'));
      if (!card) return null;
      const bars = Array.from(card.querySelectorAll('[data-testid^="scheme-thumb-bars-bar-"]'));
      return { bars: bars.length, colors: bars.map((b) => getComputedStyle(b).backgroundColor), badge: (card.querySelector('[data-testid="scheme-badge"]')?.textContent || '').trim() };
    });
    check('列表出现新方案卡片', !!newCard, newCard ? '有' : '无');
    check('新方案缩略图为 3 条色条且按所选顺序', !!newCard && newCard.bars === 3 && newCard.colors[0] === 'rgb(255, 105, 180)' && newCard.colors[1] === 'rgb(255, 0, 0)' && newCard.colors[2] === 'rgb(255, 127, 80)', newCard ? newCard.colors.join(' / ') : '无');
    check('新方案卡片显示实例图徽标', !!newCard && /1\s*张/.test(newCard.badge), newCard ? newCard.badge : '无');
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
      '删除方案后远端 schemes.json 不再含该方案（回到删除前的 2 条）',
      remoteSchemes.length === 2 && !remoteSchemes.some((s) => s.name === '冒烟新方案'),
      `${remoteSchemes.length} 条`,
    );
    check(
      '删除方案时同步清理数据仓里的实例图文件',
      instanceDeletes.length === deletesBefore + 1 && leftInstanceFiles.length === 0,
      `DELETE=${instanceDeletes.length - deletesBefore} 剩余实例文件=${leftInstanceFiles.length}`,
    );
    await shot(page, '04c-scheme-list-after-delete.png');

    // ---------------------------------------------------------------- 七
    console.log('\n【七】并排对比（新式预览）');
    const boxes = await page.$$('[data-testid="scheme-checkbox"]');
    await boxes[0].click();
    await boxes[1].click();
    await sleep(250);
    const selCount = await page.$eval('[data-testid="selected-count"]', (el) => el.textContent || '');
    check('勾选 2 个方案后计数为 2', /2/.test(selCount), selCount.trim());
    await dispatchClick(page, '[data-testid="compare-button"]');
    await page.waitForSelector('[data-testid="scheme-compare-page"]');
    const cmp = await page.evaluate(() => ({
      sides: ['compare-side-0', 'compare-side-1'].filter(
        (id) => !!document.querySelector(`[data-testid="${id}"]`),
      ).length,
      previews: ['compare-preview-0', 'compare-preview-1'].filter(
        (id) => !!document.querySelector(`[data-testid="${id}"]`),
      ).length,
      primary: document.querySelector('[data-testid="compare-preview-0"]')?.getAttribute('data-primary-color') || '',
      rows: document.querySelectorAll('[data-testid^="compare-row-"]').length,
    }));
    check('对比页左右各一套新式预览', cmp.sides === 2 && cmp.previews === 2, `sides=${cmp.sides} previews=${cmp.previews}`);
    check('对比预览带主色数据（无标注时仍可辨色）', cmp.primary.length > 0, cmp.primary);
    check('对比页有色位差异表', cmp.rows >= 3, `${cmp.rows} 行`);
    await shot(page, '06-compare.png');

    // 横屏沉浸：切到横屏后自动进入沉浸对比；退出沉浸后应出现「横屏全屏对比」按钮，可再次进入
    await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2 });
    await sleep(500);
    const readImmersive = () =>
      page.$eval('[data-testid="scheme-compare-page"]', (el) => el.getAttribute('data-immersive'));
    const immersiveOnLandscape = await readImmersive();
    check('横屏时对比页自动进入沉浸模式', immersiveOnLandscape === 'true', `data-immersive=${immersiveOnLandscape}`);
    const hasExitBtn = await has(page, '[data-testid="immersive-exit"]');
    check('沉浸模式下存在「退出横屏对比」按钮', hasExitBtn, hasExitBtn ? '有' : '无');
    await shot(page, '06b-compare-immersive.png');
    if (hasExitBtn) {
      await dispatchClick(page, '[data-testid="immersive-exit"]');
      await sleep(400);
      const immersiveAfterExit = await readImmersive();
      check('可退出横屏沉浸模式', immersiveAfterExit !== 'true', `data-immersive=${immersiveAfterExit}`);
      const hasLandscapeBtn = await has(page, '[data-testid="landscape-enter"]');
      check('退出沉浸后出现「横屏全屏对比」按钮', hasLandscapeBtn, hasLandscapeBtn ? '有' : '无');
      if (hasLandscapeBtn) {
        await dispatchClick(page, '[data-testid="landscape-enter"]');
        await sleep(400);
        const immersiveAgain = await readImmersive();
        check('点击按钮可再次进入横屏沉浸模式', immersiveAgain === 'true', `data-immersive=${immersiveAgain}`);
      }
    }
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await sleep(300);

    // ---------------------------------------------------------------- 八
    console.log('\n【八】PWA 产物（manifest / 图标 / SW）');
    const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf-8'));
    check('manifest name=色彩', manifest.name === '色彩', manifest.name);
    check('manifest short_name=色彩', manifest.short_name === '色彩', manifest.short_name);
    check('manifest theme_color 粉色不变', String(manifest.theme_color).toLowerCase() === '#ff69b4', manifest.theme_color);
    check('manifest display=standalone', manifest.display === 'standalone', manifest.display);
    const icons = manifest.icons || [];
    check('manifest 声明 3 个图标（180/192/512）', icons.length === 3, icons.map((i) => i.sizes).join(','));
    const pngMagic = Buffer.from('89504e470d0a1a0a', 'hex');
    for (const icon of icons) {
      const rel = icon.src.replace(BASE, '');
      const file = path.join(DIST, rel);
      const ok = fs.existsSync(file) && fs.readFileSync(file).subarray(0, 8).equals(pngMagic) && fs.statSync(file).size > 1024;
      check(`图标可用：${icon.sizes}`, ok, ok ? `${(fs.statSync(file).size / 1024).toFixed(1)} KB` : '缺失/非 PNG');
    }
    const sw = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf-8');
    const cacheName = /CACHE_NAME\s*=\s*'([^']+)'/.exec(sw)?.[1] || '';
    check('SW 缓存版本递增为 v10', cacheName === 'color-scheme-v10', cacheName);
    const distFiles = fs.readdirSync(path.join(DIST, 'icons'));
    check('dist 含 180 图标', distFiles.some((f) => f.includes('180')), distFiles.join(','));

    // 图标外观截图（读文件转 data URL，不发外部请求）
    const iconPage = await browser.newPage();
    await iconPage.setViewport({ width: 420, height: 420, deviceScaleFactor: 2 });
    const iconB64 = fs.readFileSync(path.join(DIST, 'icons', 'icon-512x512.png')).toString('base64');
    await iconPage.setContent(
      `<body style="margin:0;display:grid;place-items:center;height:100vh;background:#FFF0F5">
         <img src="data:image/png;base64,${iconB64}" width="320" height="320" style="border-radius:72px;box-shadow:0 8px 24px rgba(0,0,0,.18)">
       </body>`,
    );
    await sleep(250);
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
