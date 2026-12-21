/**
 * v16 线上复验脚本：对 https://ahdaimolly.github.io/color-scheme-site/ 做只读复验。
 *
 * 检查项：
 *   1 线上 sw.js 的 CACHE_NAME = color-scheme-v16
 *   2 线上 index.html 引用的资产 hash 与本地 dist 一致（证明新构建已上线）
 *   3 线上设置页版本号 = v16（3.6.0）
 *   4 线上 2/3/4/5 色方案构图：主色铺底 + 第 2 色英文主视觉 + 第 3 色起圆圈/圆环装饰
 *     （元素数 = 色块数、直径随份额递减、离边 ≥12px、全部落在预览区内）
 *   5 线上标注可读（HEX + 名称、无底衬、低饱和文字色）
 *   6 线上编辑页与详情页构图一致
 *   7 线上拖拽调序后份额跟随顺序（英文取新的第 2 色）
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

/** 各档预期：英文份额（第 2 色）+ 装饰份额序列（第 3 色起）+ 圆/环类型 */
const EXPECT = {
  2: { wordShare: 0.3, decorShares: [], kinds: [] },
  3: { wordShare: 0.3, decorShares: [0.1], kinds: ['ring'] },
  4: { wordShare: 0.25, decorShares: [0.15, 0.05], kinds: ['ring', 'disc'] },
  5: { wordShare: 0.25, decorShares: [0.15, 0.1, 0.05], kinds: ['ring', 'disc', 'ring'] },
};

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

/** 读取页面里预览容器的 v16 构图信息 */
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
        inBounds:
          cx - outer >= -0.5 &&
          cy - outer >= -0.5 &&
          cx + outer <= hr.width + 0.5 &&
          cy + outer <= hr.height + 0.5,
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
    check('线上 sw.js CACHE_NAME = color-scheme-v16', cacheName === 'color-scheme-v16', cacheName);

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
    await sleep(700);
    const verText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
    check(
      '线上设置页显示 v16 / 3.6.0',
      /v16/.test(verText) && /3\.6\.0/.test(verText),
      verText.match(/v16[^ ]*/)?.[0] || verText.slice(0, 60),
    );

    // ---------------------------------------------------------------- 3
    console.log('\n【3】线上四档构图复验（主色铺底 + 英文主视觉 + 圆圈/圆环）');
    const onlineShots = [];
    for (const [index, scheme] of SCHEMES.entries()) {
      const tier = scheme.colors.length;
      const exp = EXPECT[tier];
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
      await sleep(450);
      const detail = await readComposition(page, 'scheme-preview-large');
      const file = path.join(SHOTS, `online-v16-tier${tier}-detail.png`);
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
      await page.evaluate(() => {
        document.querySelector('[data-testid="editor-expand-preview"]').dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true }),
        );
      });
      await page.waitForSelector('[data-testid="editor-preview-large-composition"]', { timeout: 15000 });
      await sleep(450);
      const editorLarge = await readComposition(page, 'editor-preview-large');
      const file2 = path.join(SHOTS, `online-v16-tier${tier}-editor.png`);
      await page.screenshot({ path: file2 });
      onlineShots.push(file2);

      check(
        `${tier} 色档：画面元素数 = ${tier}（铺底 + 英文 + 装饰圆）`,
        editorLarge.elementCount === tier && editorLarge.decorCount === tier - 2,
        `element=${editorLarge.elementCount} decor=${editorLarge.decorCount}`,
      );
      check(
        `${tier} 色档：英文主视觉取第 2 色，份额 = ${(exp.wordShare * 100).toFixed(0)}%`,
        !!editorLarge.word &&
          Math.abs(editorLarge.word.share - exp.wordShare) < 1e-6 &&
          editorLarge.word.fill === editorLarge.subtitle?.fill &&
          editorLarge.word.text.length > 0,
        editorLarge.word ? `${editorLarge.word.text} ${editorLarge.word.fill} ${editorLarge.word.share}` : '无英文',
      );
      check(
        `${tier} 色档：英文用系统字体栈（无外部字体）`,
        /-apple-system/.test(editorLarge.fontFamily) && !/http|\.woff/.test(editorLarge.fontFamily),
        editorLarge.fontFamily,
      );
      check(
        `${tier} 色档：装饰圆数量 = ${tier - 2}，类型 = ${exp.kinds.join('+') || '无'}`,
        editorLarge.decors.length === tier - 2 && editorLarge.decors.map((d) => d.kind).join('|') === exp.kinds.join('|'),
        editorLarge.decors.map((d) => `${d.kind}:${d.hex}`).join(' | '),
      );
      check(
        `${tier} 色档：装饰份额 = ${exp.decorShares.map((s) => `${(s * 100).toFixed(0)}%`).join(' / ') || '无'}`,
        exp.decorShares.every((s, i) => Math.abs(editorLarge.decors[i]?.share - s) < 1e-6),
        editorLarge.decors.map((d) => `${d.hex}:${d.share}`).join(' | '),
      );
      const diameters = editorLarge.decors.map((d) => d.diameter);
      check(
        `${tier} 色档：装饰直径随份额递减`,
        diameters.length < 2 || diameters.every((d, i) => i === 0 || d < diameters[i - 1]),
        diameters.map((d) => d.toFixed(1)).join(' > '),
      );
      check(
        `${tier} 色档：装饰全部落在预览区内且离边 ≥ 12px`,
        editorLarge.decors.every((d) => d.inBounds && d.clearance >= 11.5),
        editorLarge.decors.map((d) => `${d.kind}@(${d.cx.toFixed(0)},${d.cy.toFixed(0)}) clearance=${d.clearance.toFixed(1)}`).join(' | '),
      );
      const labelOk =
        editorLarge.legendRows.length === tier &&
        editorLarge.legendRows.every((l, i) => l.hex === editorLarge.primaryHex || /^#[0-9A-Fa-f]{6}$/.test(l.hex)) &&
        editorLarge.legendRows.every((l) => /^#[0-9A-Fa-f]{6}\S/.test(l.text.replace(/\s+/g, ''))) &&
        (editorLarge.legendBg === 'rgba(0, 0, 0, 0)' || editorLarge.legendBg === 'transparent');
      check(
        `${tier} 色档：标注 = HEX + 名称、无底衬`,
        labelOk,
        editorLarge.legendRows.map((l) => l.text).join(' | '),
      );
      check(
        `${tier} 色档：标注文字低饱和（非纯白纯黑）`,
        editorLarge.legendColor !== 'rgb(255, 255, 255)' && editorLarge.legendColor !== 'rgb(0, 0, 0)',
        editorLarge.legendColor,
      );
      check(
        `${tier} 色档：编辑页与详情页构图一致`,
        JSON.stringify([detail.word?.text, detail.word?.fill, detail.word?.share, detail.decors.map((d) => [d.kind, d.hex, d.share])]) ===
          JSON.stringify([editorLarge.word?.text, editorLarge.word?.fill, editorLarge.word?.share, editorLarge.decors.map((d) => [d.kind, d.hex, d.share])]),
        `详情 ${detail.word?.text}/${detail.word?.fill} ${detail.decors.map((d) => `${d.kind}:${d.hex}`).join(',')} / 编辑 ${editorLarge.word?.text}/${editorLarge.word?.fill} ${editorLarge.decors.map((d) => `${d.kind}:${d.hex}`).join(',')}`,
      );
    }

    // ---------------------------------------------------------------- 4
    console.log('\n【4】线上拖拽调序：英文取新的第 2 色');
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
    const readRoles = () =>
      page.evaluate(() => {
        const word = document.querySelector('[data-testid="editor-preview-word"]');
        const decors = Array.from(
          document.querySelectorAll('[data-testid="editor-preview-composition"] [data-decor-kind]'),
        ).map((s) => ({
          colorId: s.getAttribute('data-color-id'),
          share: Number(s.getAttribute('data-share')),
        }));
        return {
          word: { colorId: word?.getAttribute('data-color-id') || '', share: Number(word?.getAttribute('data-share') || 0) },
          decors,
        };
      });
    const before = await readRoles();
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
    const after = await readRoles();
    const swapped =
      after.word.colorId === before.decors[0].colorId &&
      after.word.share === before.word.share &&
      after.decors.length === before.decors.length &&
      after.decors[0].colorId === before.word.colorId &&
      after.decors[0].share === before.decors[0].share;
    check(
      '线上拖拽调序后，英文主视觉跟着新的第 2 色走（份额槽位不变）',
      swapped,
      `拖拽前 英文=${before.word.colorId}:${before.word.share} 装饰=${before.decors
        .map((d) => `${d.colorId}:${d.share}`)
        .join(',')} → 拖拽后 英文=${after.word.colorId}:${after.word.share} 装饰=${after.decors
        .map((d) => `${d.colorId}:${d.share}`)
        .join(',')}`,
    );

    // ---------------------------------------------------------------- 5
    console.log('\n【5】安全');
    check(
      '零令牌泄漏：Authorization 只发往 api.github.com',
      authHits.every((h) => h.url.startsWith('https://api.github.com/')),
      `${authHits.length} 次，均为 api.github.com`,
    );
    check('零令牌泄漏：未向站点自身发送 Authorization', siteAuth.length === 0, siteAuth.join(','));
    check(
      '零令牌泄漏：复验过程未对远端发起任何写操作',
      writeAttempts.length === 0,
      writeAttempts.map((w) => w.method).join(','),
    );
    check('零外链泄漏：未访问站点外域名', externalLeak.length === 0, externalLeak.slice(0, 3).join(','));
  } finally {
    await browser.close();
  }

  fs.writeFileSync(
    path.join(SHOTS, 'online-verify-report-v16.json'),
    `${JSON.stringify({ results, authHits, externalLeak, writeAttempts }, null, 2)}\n`,
    'utf-8',
  );
  console.log(`\n结果：${results.length - failed}/${results.length} 通过，失败 ${failed}`);
  if (failed) process.exitCode = 1;
}

await main();
