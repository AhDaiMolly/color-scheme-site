# 色彩 · color-scheme-site

个人缝纫配色辅助工具。纯静态前端 + GitHub Pages 托管 + GitHub 私有数据仓同步，零服务器、零成本、单用户。

- 三个功能块：**色彩库**（350 个预置 HEX 色，色卡网格 / 筛选 / 搜索 / 大图复制 HEX）/ **我的方案**（2~5 个色块的有序组合，主色全屏铺底 + 辅色右侧小方块预览，可挂多张方案实例图）/ **设置**（GitHub 私有数据仓接入）
- 数据存放于你自己的 **GitHub 私有仓**（`data/schemes.json` + `data/instances/`），通过 Contents API 读写
- **令牌只存在浏览器 localStorage**，不进代码库、不进构建产物、不进日志
- 支持 **iOS 添加到主屏幕**（名称「色彩」，粉色主题）

> 历史说明：本应用早期版本做过「polo 领卫衣样式换色」方向，相关组件、裁片贴图、分割脚本已全部移除；数据模型从 v1（色块 → 颜色映射）迁移到 v2（有序色块组合）。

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
├── manifest.json           # PWA 清单（名称「色彩」、粉色主题）
├── sw.js                   # Service Worker（静态资源 cache-first，GitHub API 不缓存）
└── icons/                  # 原创图标 180（apple-touch-icon）/ 192 / 512 / 512-maskable
```

## 四、方案模型（schema v2）

```ts
interface ColorScheme {
  schemeId: string;
  name: string;
  colors: string[];              // 有序色块 id，2~5 个；colors[0] 即主色
  instances: SchemeInstance[];   // 方案实例图（0~N 张）
  notes: string;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;         // 当前为 2
  legacyAssignments?: { [blockId: string]: string | null };  // v1 迁移追溯用
}
```

- **色块顺序即渲染顺序**：第 1 个是主色（全屏铺底），第 2 个起为辅色（预览右侧纵向小方块）。
- **实例图**：客户端压缩（长边 ≤1600px、JPEG 质量 0.8、单张 ≤1MB）后存入 `data/instances/<schemeId>/<序号>.jpg`，`schemes.json` 只存相对路径；删除实例图会同步删掉数据仓文件。上传顺序固定为「先传图片文件 → 再带 sha 更新 schemes.json」。
- **v1 → v2 迁移**：旧的 `assignments`（色块 → 颜色）按 `collar → body → sleeve → hem_rib → cuff_rib` 顺序取已选颜色，转成有序 `colors`（跳过未选、重复色只留第一次）；原始映射保留在 `legacyAssignments` 里备查。客户端读取时也兼容未迁移的旧格式（`normalizeSchemes` 兜底）。

## 五、质量校验命令

```bash
npm run lint        # tsc --noEmit 类型检查
npm run test        # Vitest 单元/组件测试
npm run build       # 生产构建
npm run check:token # 令牌泄漏闸门：扫描 dist/ 里是否残留 PAT
npm run smoke       # 真实 Chromium 端到端冒烟
npm run verify      # lint + test + build + check:token 一条龙

# 依赖漏洞检查（CI 门禁）——必须显式指定官方 registry：
# npm audit 依赖 registry 的 advisory 端点，npmmirror 等镜像源没有该端点，会返回 404。
npm audit --audit-level=high --registry=https://registry.npmjs.org

# 分组口径核对：用 src/utils/color.ts 的算法独立复算 colors.json 的全部分组
node scripts/verify-groups.mjs
```

### 冒烟脚本说明

`scripts/smoke.mjs` 用 `puppeteer-core` 驱动本机 Chromium 访问 **构建产物**（不是 dev server），覆盖：

1. 身份：`<title>` / `apple-mobile-web-app-title` / manifest = 「色彩」；
2. 底部导航只有三个页签（色彩库 / 我的方案 / 设置），**不存在**样式库；
3. 色彩库：350 张色卡、大图 HEX、复制按钮、HEX/名称搜索、色相与明度筛选；
4. 新增方案：选 3 个色块 → 预览主色铺底 + 右侧辅色小方块 + 编号标注 → 保存 → 列表缩略图为顺序色条；
5. 实例图：上传图片成功、缩略图可看大图；
6. 设置页：保存配置、令牌只落 localStorage、测试连接、立即同步（Contents API GET/PUT 带 Authorization）、降级读本地缓存且**不发起 PUT**；
7. iOS PWA：capable / 主屏名称 / theme-color / apple-touch-icon / manifest；
8. 安全与产物：无第三方域名外发请求。

脚本内所有 `api.github.com` 请求都被拦截并返回本地 mock，**不需要任何真实令牌，也不会写任何真实仓库**。需要本机有 Chromium：

```bash
# Debian/Ubuntu
apt-get install -y chromium-browser
# 或手动指定路径
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser npm run smoke
```

## 六、部署到 GitHub Pages（站点仓）

当前仓库的 Pages 实际走的是 **legacy 构建：`gh-pages` 分支 + `/` 目录**，站点仓里**没有** GitHub Actions workflow，部署不依赖它。

发布步骤：

1. 源码推到 `main` 分支（含 `package-lock.json`）。
2. 本地构建并把产物提交到 `gh-pages` 分支根目录（**必须带 `.nojekyll`**，legacy 构建由 Jekyll 处理，没有它会丢掉资源目录）。
3. **每次发布都要把 `public/sw.js` 的 `CACHE_NAME` 递增**（`color-scheme-v9` → `v10` → …），并同步改 `src/version.ts` 的 `APP_VERSION`。Service Worker 是静态资源 cache-first，只有 SW 脚本字节变化才会触发 install 并用新资源重建缓存；只换产物不换版本号，已安装过站点的用户会一直命中旧 `index.html`。
4. 推送后 Pages 自动触发一次 legacy 构建（Actions 里表现为动态工作流 `pages build and deployment`），构建记录可在 Actions runs 页面查看；仓库 `GET /pages` 返回 `source = {branch: gh-pages, path: /}`、`build_type = legacy`。
5. 访问 `https://<你的用户名>.github.io/color-scheme-site/`。

> 注意：**PAT 缺 Workflows 写权限时推不动 `.github/workflows/`**（git 与 Contents API 都会被拒）。本仓不使用 Actions 发布，因此不受此限制；若将来改回 Actions 发布，先给令牌加 `Workflows: write`。

## 七、配置 GitHub 私有数据仓

1. 新建 **私有仓库** `color-scheme-data`（名字可改，但要和设置页填的一致）。
2. 在数据仓里新建 `data/schemes.json`，内容为 `[]`（空数组）。留空也行，首次同步会自动创建。
3. 仓库默认分支保持 `main`（设置页可改）。
4. 生成 **fine-grained PAT**：
   - GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token；
   - **Repository access**：Only select repositories → 选中 `color-scheme-data`；
   - **Permissions → Repository permissions → Contents**：`Read and write`；
   - 其它权限保持默认（无需勾选 Workflows / Administration / Gists 等）；
   - 生成后复制令牌（只显示一次），到期时间建议 90 天或 1 年。
5. 打开应用「设置」页 → 填入 **Personal Access Token**、**仓库（owner/repo）**、**分支** → 「保存配置」→ 「测试连接」→「立即同步」。

> 令牌只写入本机浏览器的 `localStorage`（键名 `cs.github.token`），不会被上传到任何服务器；应用只向 `api.github.com` 发送请求。

## 八、iOS 添加到主屏幕

1. 用 **iOS Safari** 打开 `https://<你的用户名>.github.io/color-scheme-site/`；
2. 点底部「分享」→「添加到主屏幕」；
3. 确认名称为 **「色彩」** →「添加」。

主屏图标为 180×180 原创图标（粉色圆角底 + 2×2 多彩色块），启动后全屏无地址栏（`display: standalone`），状态栏主题色粉色 `#FF69B4`。

> **改版后主屏幕旧图标不会自动刷新**：iOS 会一直缓存首次添加时的名称与图标。需要长按删掉旧图标，再重新「添加到主屏幕」。

## 九、目录结构

```
color-scheme-site/
├── index.html                 # 入口 HTML（含 iOS PWA meta）
├── public/
│   ├── manifest.json           # PWA 清单
│   ├── sw.js                   # Service Worker
│   └── icons/                  # 原创图标 180/192/512/512-maskable
├── scripts/
│   ├── gen-colors.mjs          # 色彩库数据生成脚本（可复现 350 条色卡，分组由算法生成）
│   ├── verify-groups.mjs       # 分组口径核对：独立复算 colors.json 全部分组
│   ├── check-token-leak.sh     # 令牌泄漏闸门（CI 与本地共用）
│   ├── smoke.mjs               # 真实浏览器端到端冒烟
│   ├── make-icons.py           # 图标生成脚本（原创矢量构图 + 超采样抗锯齿）
│   ├── push_main_api.py        # 用 Git Data API 推 main（沙箱代理下比 git push 稳）
│   └── deploy_ghpages.py       # 用 Git Data API 发布 dist/ 到 gh-pages
├── src/
│   ├── components/             # BottomNav / ColorCard / ColorGrid / ColorPicker / ColorDetail / FilterBar / SearchBar / SchemeCard / SchemePreview / SchemeThumb / InstanceGallery / ImageViewer
│   ├── data/
│   │   └── colors.json         # 110 个预置 HEX 色（含色相/明度分组）
│   ├── hooks/                  # useApp（全局状态）/ useColors / useOnlineStatus
│   ├── routes/                 # ColorLibrary / SchemeList / SchemeEditor / SchemeCompare / Settings
│   ├── services/               # github-api（Contents API）/ sync（拉取推送与合并）/ instances（实例图上传压缩）/ storage（localStorage）
│   ├── types/                  # 共享类型与标签文案
│   └── utils/                  # color（HEX/HSL/筛选/可读文字色）/ scheme（迁移与校验）/ id
├── vite.config.ts / tsconfig.json
└── package.json
```

## 十、色卡数据与分组口径

`src/data/colors.json` 的 **350 条色卡的 `hueGroup` / `lightnessGroup` 字段由算法生成，不允许手工维护**：

- 唯一口径是 `src/utils/color.ts` 里的 `deriveHueGroup` / `deriveLightnessGroup`（HEX → HSL 后按阈值分箱）。
- 重新生成：`node scripts/gen-colors.mjs`（Node ≥ 22.18）。脚本直接 `import` `src/utils/color.ts`，因此生成结果与运行时算法**逐条一致**；写盘前会自检 HEX 唯一性，重复即报错退出。
- 核对：`node scripts/gen-colors.mjs` —— 从 MASTER 名单重新生成 `src/data/colors.json`（分组由 `src/utils/color.ts` 同一算法算出，HEX/名称重复会直接抛错）。单测 `src/utils/color.test.ts` 里有一条「全量色卡分组与算法逐条一致」的防回归断言。
- 感知密度：`node scripts/analyze-density.mjs --threshold 18` —— 在 HSL 网格上算每个采样点到最近库内色的加权距离，输出缺口热区与覆盖率（与产品内「HEX 相近色兜底」同一距离口径）。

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

## 十一、数据与冲突

- 远端文件固定为 `data/schemes.json`，内容是方案数组（JSON）；实例图落在 `data/instances/<schemeId>/`。
- 写入采用 **乐观锁**：带上远端 `sha` 提交；远端已变更会返回 409，此时应用会自动把本地版本导出成 JSON 备份文件，并弹出「本地覆盖远端 / 远端覆盖本地 / 合并两端」三选一面板。
- 离线时自动降级读 localStorage 缓存，保存会被禁用并给出提示。
- 「立即同步」只有在 **确实拉到远端数据**（`source === 'remote'`）时才写回；拉取降级为本地缓存（`cache`）或无数据（`empty`）时**跳过推送**，避免空提交、以及用过期缓存覆盖远端。

## 十二、安全约定

- 令牌只落 `localStorage`，不写代码库、不进构建产物、不打日志；请求只发往 `api.github.com`。
- CI 与本地都用 `scripts/check-token-leak.sh` 扫描产物，防止误把 PAT 提交进仓库。
- 站点本身无后端、无数据库、无第三方 CDN 脚本与统计代码。
