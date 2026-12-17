#!/usr/bin/env python3
"""v14 部署：用 Git Data API 推送 main 与 gh-pages（绕开沙箱代理下 git push 的 502）。

只上传「内容确实变了」的 blob：先本地算 git blob sha，与远端 tree 里的 sha 一致就直接复用，
不产生多余 commit / 不浪费 API 配额。

用法：
    GITHUB_PAT=$(cat /tmp/.pat_v14) python3 scripts/deploy_v14.py --branch main
    GITHUB_PAT=$(cat /tmp/.pat_v14) python3 scripts/deploy_v14.py --branch gh-pages
"""
import base64
import hashlib
import http.client
import json
import os
import sys
from pathlib import Path

REPO = 'AhDaiMolly/color-scheme-site'
API = f'https://api.github.com/repos/{REPO}'
ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / 'dist'

# 本地工作区的临时脚本 / 中间产物，不进仓库
SCRATCH = {
    'dl.py', 'fetch_repo.py', 'remote_blobs.json', 'remote_main_blobs.json',
    'remote_paths.txt', 'remote_main_tree.json', 'deploy_v14.py',
}
SKIP_DIRS = {'.git', 'node_modules', 'dist', '__pycache__', 'artifacts'}


def conn():
    return http.client.HTTPSConnection('api.github.com', timeout=60)


CN = conn()


def api(method, path, data=None, raw=False):
    body = json.dumps(data).encode() if data is not None else None
    headers = {
        'Authorization': f"Bearer {os.environ['GITHUB_PAT']}",
        'Accept': 'application/vnd.github.raw' if raw else 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'color-scheme-deploy',
        'X-GitHub-Api-Version': '2022-11-28',
    }
    CN.request(method, f'https://api.github.com/repos/{REPO}{path}', body=body, headers=headers)
    resp = CN.getresponse()
    payload = resp.read()
    if resp.status >= 300:
        raise RuntimeError(f'HTTP {resp.status} {path}: {payload[:400]!r}')
    return payload if raw else json.loads(payload)


def blob_sha(raw: bytes) -> str:
    return hashlib.sha1(b'blob %d\0' % len(raw) + raw).hexdigest()


def remote_tree(branch):
    ref = api('GET', f'/git/refs/heads/{branch}')
    commit = ref['object']['sha']
    tree = api('GET', f'/git/trees/{commit}?recursive=1')
    assert not tree.get('truncated'), 'tree 被截断'
    out = {}
    for e in tree['tree']:
        if e['type'] == 'blob':
            out[e['path']] = {'sha': e['sha'], 'mode': e['mode']}
    return commit, out


def push_blob(raw: bytes) -> str:
    r = api('POST', '/git/blobs', {
        'encoding': 'base64',
        'content': base64.b64encode(raw).decode(),
    })
    assert r['sha'] == blob_sha(raw), f'blob sha 不一致: {r["sha"]}'
    return r['sha']


def local_files(base: Path):
    files = []
    for dp, dirs, names in os.walk(base):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for n in names:
            fp = Path(dp) / n
            rel = str(fp.relative_to(base))
            if rel in SCRATCH:
                continue
            files.append((rel, fp))
    return sorted(files)


def deploy(branch: str, base: Path, message: str, extra: dict | None = None):
    parent, remote = remote_tree(branch)
    print(f'[{branch}] parent = {parent}  (远端 {len(remote)} 个文件)')

    tree_items = []
    changed = []
    for rel, fp in local_files(base):
        raw = fp.read_bytes()
        sha = blob_sha(raw)
        old = remote.get(rel)
        if old and old['sha'] == sha:
            tree_items.append({'path': rel, 'mode': old['mode'], 'type': 'blob', 'sha': sha})
            continue
        uploaded = push_blob(raw)
        tree_items.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': uploaded})
        changed.append((rel, uploaded, len(raw)))
        print(f'  + {uploaded[:9]} {rel} ({len(raw)}B)')

    # 远端有、本地没有的文件要显式删除
    local_paths = {rel for rel, _ in local_files(base)}
    for rel in remote:
        if rel not in local_paths:
            tree_items.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': '0000000000000000000000000000000000000000'})
            changed.append((rel, 'DELETED', 0))
            print(f'  - {rel}')

    if extra:
        for rel, raw in extra.items():
            uploaded = push_blob(raw)
            tree_items = [t for t in tree_items if t['path'] != rel]
            tree_items.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': uploaded})
            changed.append((rel, uploaded, len(raw)))
            print(f'  + {uploaded[:9]} {rel} ({len(raw)}B) [extra]')

    tree = api('POST', '/git/trees', {'tree': tree_items})
    print(f'[{branch}] tree = {tree["sha"]}')

    commit = api('POST', '/git/commits', {
        'message': message,
        'tree': tree['sha'],
        'parents': [parent],
    })
    new_sha = commit['sha']
    print(f'[{branch}] commit = {new_sha}')

    api('PATCH', f'/git/refs/heads/{branch}', {'sha': new_sha, 'force': False})
    print(f'[{branch}] ref -> {new_sha}  （变更 {len(changed)} 个文件）')
    return new_sha, changed


MAIN_MSG = """feat: 色彩库第二轮加密扩充到 350 色 + HEX 相近色兜底（v14 / 3.4.0）

色库扩充
- 补齐用户点名的 #FEF1CF（color_201 浅奶油），与既有 米白/玉米丝/杏仁黄 区分
- 按 HSL 网格感知密度排查（色相 12° × 饱和度 4 档 × 明度 7 档 = 840 点）批量新增 150 色
- 颗粒度约束由 v13 的 >40 放松到 >=15，浅色/奶油区加密
- HEX 全库唯一、名称全库唯一、id 顺延、hueGroup/lightnessGroup 仍由 src/utils/color.ts 同一算法生成

新功能：HEX 搜索的相近色兜底（治本）
- 色彩库搜索框输入 6 位 HEX（带不带 # 都识别）且无精确命中时，展示「没有该色号，以下是最接近的颜色」
- Top 5 按 RGB 加权距离（0.299/0.587/0.114）排序，可点开大图
- 有精确命中时行为不变；方案搜索不受影响
- 距离口径与 scripts/analyze-density.mjs 的感知密度排查完全同源

工程
- SW CACHE_NAME v13 -> v14；APP_VERSION v14 / 3.4.0（设置页同步）
- 单测：数量/唯一性/分组断言更新，新增 #FEF1CF 收录、840 点网格覆盖率 >= 95%、
  相近色兜底正反用例、距离口径单测
- 新增 scripts/analyze-density.mjs（密度排查）、scripts/gen-colors-v14.mjs（贪心覆盖生成）、
  scripts/v14-names.mjs（命名表）
"""

PAGES_MSG = """chore: 发布 v14「色彩」— 色库 350 色 + HEX 相近色兜底

- 色库 200 -> 350 色（含 #FEF1CF 浅奶油）
- 色彩库搜索：6 位 HEX 无精确命中时给出 Top 5 相近色
- SW CACHE_NAME v14，APP_VERSION v14（3.4.0）
"""


def main():
    branch = sys.argv[sys.argv.index('--branch') + 1] if '--branch' in sys.argv else 'main'
    if branch == 'main':
        sha, changed = deploy('main', ROOT, MAIN_MSG)
    else:
        extra = {'.nojekyll': b''}
        sha, changed = deploy('gh-pages', DIST, PAGES_MSG, extra=extra)
    print(json.dumps({'branch': branch, 'commit': sha, 'changed': len(changed)},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
