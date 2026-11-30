# 配色方案 · color-scheme-site

个人缝纫配色辅助工具（本期只做 **polo 领卫衣**）。纯静态前端 + GitHub Pages 托管 + GitHub 私有数据仓同步，零服务器、零成本、单用户。

- 三大功能块：**色彩库**（110 个预置 HEX 色）/ **样式库**（代码绘制的 polo 领卫衣 SVG，纯白底版 + 裁片线条）/ **配色方案**（实时预览、保存、复制、并排对比）
- 数据存放于你自己的 **GitHub 私有仓**（`data/schemes.json`），通过 Contents API 读写
- **令牌只存在浏览器 localStorage**，不进代码库、不进构建产物、不进日志
- 支持 **iOS 添加到主屏幕**（名称「配色方案」，粉色主题）

---

## 一、环境要求

| 项目 | 版本 |
| --- | --- |
| Node.js | ≥ 20.19（vite 8 要求 `^20.19.0 \|\| >=22.12.0`）；**CI 与部署用 22** |
| npm | ≥ 10（`npm ci` 足够）；需要重新解析依赖 / 重建锁文件时用 **npm 11**（npm 10.x 解析 vitest 4 会触发 arborist 崩溃） |
| 浏览器 | 支持 ES2020 的现代浏览器；iOS 需 Safari 14+ |

> `scripts/gen-colors.mjs` 依赖 Node **≥ 22.18** 的原生 TypeScript 类型剥离（直接 `import` `src/utils/color.ts`，保证生成脚本与运行时算法同源、不出现第二套口径）。

## 二、快速开始（本地开发）

```bash
npm install          # 安装依赖
npm run dev          # 本地开发服务器（默认 http://localhost:5173）
```

> 路由使用 **HashRouter**（`#/schemes` 这种 hash 路径），因为 GitHub Pages 没有 SPA 的 history fallback，用 hash 路由刷新不会 404。

## 三、构建与本地产物

```bash
npm run build        # = tsc -b && vite build，产物在 dist/
npm run preview      # 本地预览 dist/（注意 base 路径，见下）
```

`vite.config.ts` 里 `base: '/color-scheme-site/'` —— **部署仓库名必须叫 `color-scheme-site`**，否则要把 base 改成你的仓库名（`/你的仓库名/`），否则静态资源会 404。

本地产物目录：

```
dist/
├── index.html
├── assets/index-*.js / index-*.css
├── manifest.json          # PWA 清单（名称「配色方案」、粉色主题）
├── sw.js                  # Service Worker（静态资源 cache-first，GitHub API 不缓存）
└── icons/icon-180x180.png # iOS apple-touch-icon（粉色底）
```

### polo 样式渲染模型（纯白底版 + 裁片线条）

预览是「一张白纸上的纸样」，不是照片：

| 要素 | 做法 |
| --- | --- |
| 裁片 | 8 条 SVG path（领子 / 门襟 / 衣身 / 左右袖 / 左右袖口 / 下摆），轮廓取自样例原图的分割结果，已用 Douglas–Peucker 化简（`scripts/simplify_regions.py`，容差 4px） |
| 底色 | 每片 `fill` 纯白 `#FFFFFF`；用户给某个**逻辑色块**选色后，该色块覆盖的物理区域换成所选色，其余裁片保持纯白 |
| 接缝线 | 每片 `stroke="#CCCCCC"` / `stroke-width="1.4"` + `vector-effect="non-scaling-stroke"`（缩略图与详情页粗细一致），`stroke-linejoin="round"` |
| 印花 | 默认不显示；印花原图留在 `public/polo/print.png` 备用 |
| 背景 | 预览容器纯白 `#FFFFFF` |

逻辑色块 → 物理区域映射（`blockId` 与 `assignments` 的键**从未改动**，已保存的配色方案不受影响）：

```
collar   → collar + placket
body     → body
sleeve   → sleeve_left + sleeve_right
cuff_rib → cuff_left + cuff_right
hem_rib  → hem
```

渲染只用 SVG 的 `fill` / `stroke` 属性，**不再使用照片贴图、`background-blend-mode` 或 `clip-path`**，因此 iOS Safari 不再需要 `-webkit-` 前缀兜底。

## 四、质量校验命令

```bash
npm run lint        # tsc --noEmit 类型检查
npm run test        # Vitest 单元/组件测试（7 个文件 / 66 条）
npm run build       # 生产构建
npm run check:token # 令牌泄漏闸门：扫描 dist/ 里是否残留 PAT
npm run smoke       # 真实 Chromium 端到端冒烟（47 条断言）
npm run verify      # lint + test + build + check:token 一条龙

# 换色效果截图 + 运行时断言（先 build，再跑；输出目录可选，默认 ../artifacts/browser）
node scripts/shoot_recolor.mjs

# 依赖漏洞检查（CI 门禁）——必须显式指定官方 registry：
# npm audit 依赖 registry 的 advisory 端点，npmmirror 等镜像源没有该端点，会返回 404。
npm audit --audit-level=high --registry=https://registry.npmjs.org

# 分组口径核对：用 src/utils/color.ts 的算法独立复算 colors.json 的全部分组
node scripts/verify-groups.mjs
```

### 冒烟脚本说明

`scripts/smoke.mjs` 用 `puppeteer-core` 驱动本机 Chromium 访问 **构建产物**（不是 dev server），覆盖：

1. 色彩库：110 张色卡、大图 HEX、复制按钮、HEX/名称搜索、色相与明度筛选；
2. 样式库 + 实时换色：8 条 SVG 路径、必选徽标、点色块换色、色块互不影响、可选色块跟随；
3. 设置页：保存配置、令牌只落 localStorage、测试连接、立即同步（Contents API GET/PUT 带 Authorization）、远端不可用时降级读本地缓存且**不发起 PUT**；
4. 方案列表：拉取远端方案、缩略图、勾选两个并排对比、复制方案生成副本；
5. iOS PWA：capable / 主屏名称 / theme-color / apple-touch-icon / manifest；
6. 安全与产物：无第三方域名外发请求。

脚本内所有 `api.github.com` 请求都被拦截并返回本地 mock，**不需要任何真实令牌，也不会写任何真实仓库**。需要本机有 Chromium：

```bash
# Debian/Ubuntu
apt-get install -y chromium-browser
# 或手动指定路径
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser npm run smoke
```

## 五、部署到 GitHub Pages（站点仓）

当前仓库的 Pages 实际走的是 **legacy 构建：`gh-pages` 分支 + `/` 目录**，站点仓里**没有** GitHub Actions workflow（目录结构里若出现 `.github/workflows/` 属描述过期，部署不依赖它）。

发布步骤：

1. 源码推到 `main` 分支（含 `package-lock.json`）。
2. 本地构建并把产物提交到 `gh-pages` 分支根目录：

   ```bash
   npm ci && npm run build
   cp -r dist/. ../gh-pages-root/     # 目标目录需含 .nojekyll
   cd ../gh-pages-root && git init && git add -A && git commit -m "publish"
   git push -f origin gh-pages
   ```

   - **必须带 `.nojekyll`**：legacy 构建由 Jekyll 处理，没有它会丢掉资源目录。
   - `dist/` 里已经包含 `vite.config.ts` 的 `base: '/color-scheme-site/'`，`sw.js` / `manifest.json` / `icons/` 由 `public/` 原样拷贝。
   - **每次发布都要把 `public/sw.js` 的 `CACHE_NAME` 递增**（`color-scheme-v1` → `v2` → …）。Service Worker 是静态资源 cache-first，只有 SW 脚本字节变化才会触发 install 并用新资源重建缓存；只换产物不换版本号，已安装过站点的用户会一直命中旧 `index.html`。
3. 推送后 Pages 自动触发一次 legacy 构建（Actions 里表现为动态工作流 `pages build and deployment`），构建记录可在 Actions runs 页面查看；仓库 `GET /pages` 返回的 `source = {branch: gh-pages, path: /}`、`build_type = legacy`。
4. 访问 `https://<你的用户名>.github.io/color-scheme-site/`。

> 注意：**PAT 缺 Workflows 写权限时推不动 `.github/workflows/`**（git 与 Contents API 都会被拒）。本仓已不使用 Actions 发布，因此不受此限制；若将来改回 Actions 发布，先给令牌加 `Workflows: write`。

## 六、配置 GitHub 私有数据仓

1. 新建 **私有仓库** `color-scheme-data`（名字可改，但要和设置页填的一致）。
2. 在数据仓里新建目录与文件 `data/schemes.json`，内容为 `[]`（空数组）。留空也行，首次同步会自动创建。
3. 仓库默认分支保持 `main`（设置页可改）。
4. 生成 **fine-grained PAT**：
   - GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token；
   - **Repository access**：Only select repositories → 选中 `color-scheme-data`；
   - **Permissions → Repository permissions → Contents**：`Read and write`；
   - 其它权限保持默认（无需勾选 Workflows / Administration / Gists 等）；
   - 生成后复制令牌（只显示一次），到期时间建议 90 天或 1 年。
5. 打开应用「设置」页 → 填入 **Personal Access Token**、**仓库（owner/repo）**、**分支** → 「保存配置」→ 「测试连接」→「立即同步」。

> 令牌只写入本机浏览器的 `localStorage`（键名 `cs.github.token`），不会被上传到任何服务器；应用只向 `api.github.com` 发送请求。

## 七、iOS 添加到主屏幕

1. 用 **iOS Safari** 打开 `https://<你的用户名>.github.io/color-scheme-site/`；
2. 点底部「分享」→ 「添加到主屏幕」；
3. 确认名称为 **「配色方案」** → 「添加」。

主屏图标为 180×180 粉色图标，启动后全屏无地址栏（`display: standalone`），状态栏主题色粉色 `#FF69B4`。iOS 不支持 `beforeinstallprompt`，只能手动添加。

## 八、目录结构

```
color-scheme-site/
├── index.html                 # 入口 HTML（含 iOS PWA meta）
├── public/
│   ├── manifest.json           # PWA 清单
│   ├── sw.js                   # Service Worker
│   ├── icons/                  # 粉色图标 180/192/512
│   └── polo/print.png          # polo 印花原图（默认不显示，留作备用）
├── scripts/
│   ├── gen-colors.mjs          # 色彩库数据生成脚本（可复现 110 条色卡，分组由算法生成）
│   ├── verify-groups.mjs       # 分组口径核对：独立复算 colors.json 全部分组
│   ├── check-token-leak.sh     # 令牌泄漏闸门（CI 与本地共用）
│   ├── smoke.mjs               # 真实浏览器端到端冒烟
│   ├── shoot_recolor.mjs       # 换色效果截图 + 运行时断言（纯白底版口径）
│   ├── simplify_regions.py     # polo 裁片轮廓化简（Douglas–Peucker）
│   └── make-icons.py           # 图标生成脚本
├── src/
│   ├── components/             # PoloSweaterSVG / ColorCard / ColorGrid / ColorPicker / ColorDetail / FilterBar / SearchBar / SchemeCard / BottomNav
│   ├── data/
│   │   ├── colors.json         # 110 个预置 HEX 色（含色相/明度分组）
│   │   ├── styles.json         # polo 领卫衣的 5 个逻辑色块定义
│   │   └── poloRegions.json    # polo 8 个物理裁片的 SVG 轮廓 + 渲染参数（纯白底 + 裁片线）
│   ├── hooks/                  # useApp（全局状态）/ useOnlineStatus
│   ├── routes/                 # ColorLibrary / StyleLibrary / SchemeList / SchemeEditor / SchemeCompare / Settings
│   ├── services/               # github-api（Contents API）/ sync（拉取推送与合并）/ storage（localStorage）
│   ├── test-support/           # styleProbe（读取 SVG path 的 fill / stroke 断言辅助）
│   ├── types/                  # 共享类型与标签文案
│   └── utils/                  # color（HEX/HSL/筛选/色块回退）/ id
├── vite.config.ts / tsconfig.json
└── package.json
```

## 九、色卡数据与分组口径

`src/data/colors.json` 的 **110 条色卡的 `hueGroup` / `lightnessGroup` 字段由算法生成，不允许手工维护**：

- 唯一口径是 `src/utils/color.ts` 里的 `deriveHueGroup` / `deriveLightnessGroup`（HEX → HSL 后按阈值分箱）。
- 重新生成：`node scripts/gen-colors.mjs`（Node ≥ 22.18）。脚本直接 `import` `src/utils/color.ts`，因此生成结果与运行时算法**逐条一致**；写盘前会自检 HEX 唯一性，重复即报错退出。
- 核对：`node scripts/verify-groups.mjs` —— 独立复算全部 110 条并打印抽样表，输出 `mismatches = 0` 才算通过。单测 `src/utils/color.test.ts` 里也有一条「全量色卡分组与算法逐条一致」的防回归断言。

当前分组分布（算法口径）：

| 维度 | 分布 |
| --- | --- |
| 色相 | red 14 · pink 9 · orange 19 · yellow 14 · green 9 · cyan 12 · blue 12 · purple 8 · gray 8 · neutral 5 |
| 明度 | light 28 · medium 60 · dark 22 |

> **两点已知副作用（算法本身的性质，不是数据错误，需要产品侧决策）：**
> 1. 算法里 **没有 brown 分支**，因此「棕」这一筛选项恒为 0 条（`咖啡 6F4E37` 被判为 orange/dark）。
> 2. 近白色（雪白 `FFFAFA`、珍珠白 `F8F8FF`、象牙白 `FFFFF0` 等）在 HSL 下饱和度接近 1，会被判进 red / blue / yellow 等彩色组。
>
> 若要修，需要改 `deriveHueGroup`（增加近白阈值与 brown 分支）并重跑 `gen-colors.mjs`——那属于算法变更，会连带影响 `colors.json` 与筛选口径，本期未做。

## 十、数据与冲突

- 远端文件固定为 `data/schemes.json`，内容是方案数组（JSON）。
- 写入采用 **乐观锁**：带上远端 `sha` 提交；远端已变更会返回 409，此时应用会自动把本地版本导出成 JSON 备份文件，并弹出「本地覆盖远端 / 远端覆盖本地 / 合并两端」三选一面板。
- 离线时自动降级读 localStorage 缓存，保存会被禁用并给出提示。
- 「立即同步」只有在 **确实拉到远端数据**（`source === 'remote'`）时才写回；拉取降级为本地缓存（`cache`）或无数据（`empty`）时**跳过推送**并提示「本次未写回远端」，避免空提交、以及用过期缓存覆盖远端。

## 十一、安全约定

- 令牌只落 `localStorage`，不写代码库、不进构建产物、不打日志；请求只发往 `api.github.com`。
- CI 与本地都用 `scripts/check-token-leak.sh` 扫描产物，防止误把 PAT 提交进仓库。
- 站点本身无后端、无数据库、无第三方 CDN 脚本与统计代码。
