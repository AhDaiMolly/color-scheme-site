#!/usr/bin/env python3
"""用 Git Data API 推送 main 分支（绕开 git push 代理 502）。"""
import os, sys, json, base64, hashlib, time, itertools
from pathlib import Path
import urllib.request

PAT = os.environ['GITHUB_PAT']
REPO = 'AhDaiMolly/color-scheme-site'
API = f'https://api.github.com/repos/{REPO}'
HEADERS = lambda: {'Authorization': f'Bearer {PAT}', 'Accept': 'application/vnd.github+json',
                     'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28'}
BRANCH = 'main'
ROOT = Path(__file__).resolve().parent.parent  # repo root

def api(method, path, data=None):
    url = f'{API}{path}'
    body = json.dumps(data).encode() if data else None
    req = urllib.request.Request(url, data=body, method=method, headers=HEADERS())
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as e:
        msg = e.read().decode(errors='replace')
        print(f'HTTP {e.code} {path}: {msg[:200]}')
        raise

def file_blob(fp: Path) -> str:
    raw = fp.read_bytes()
    sha = hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest()
    r = api('POST', '/git/blobs', {'encoding': 'base64', 'content': base64.b64encode(raw).decode()})
    got = r['sha']
    assert got == sha, f'mismatch: {got} vs {sha}'
    return got

def collect_files(root: Path):
    ignore = {'.git', 'node_modules', 'dist', '__pycache__', '.pat', 'artifacts',
               'tsconfig.tsbuildinfo', '.DS_Store'}
    entries = []
    for dp, dirs, files in os.walk(root, topdown=True):
        dirs[:] = [d for d in dirs if d not in ignore]
        for f in files:
            fp = Path(dp) / f
            rel = str(fp.relative_to(root))
            entries.append((rel, fp))
    return entries

def make_tree(files):
    tree = []
    for rel, fp in files:
        sha = file_blob(fp)
        tree.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': sha})
        print(f'  blob {sha[:9]} {rel}')
    r = api('POST', '/git/trees', {'tree': tree})
    return r['sha']

def main():
    parent = api('GET', f'/git/refs/heads/{BRANCH}')
    parent_sha = parent['object']['sha']
    print(f'Parent: {parent_sha}')

    files = collect_files(ROOT)
    print(f'Files: {len(files)}')
    tree_items = []
    for rel, fp in files:
        sha = file_blob(fp)
        tree_items.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': sha})
        print(f'  blob {sha[:9]} {rel}')
    r = api('POST', '/git/trees', {'tree': tree_items})
    final_tree = r['sha']
    print(f'Final tree: {final_tree}')

    commit = api('POST', '/git/commits', {
        'message': 'feat: 图标重绘 + 方案流程 10 条界面改造 (v11 / 3.1.0)\n\n'
                   '- 新图标：浅米色底 + 不规则彩色方块错位叠加（180/192/512/maskable 全套重绘）\n'
                   '- 新增方案改为多选色块：点选即加入、再点取消，按点选顺序入方案（2~5，第 1 个为主色）\n'
                   '- 方案预览全屏铺满视口（去卡片边距/圆角/留白），编辑页与详情页一致\n'
                   '- 预览标注只保留 HEX + 色彩名称，去掉内部编号\n'
                   '- 辅色块去白边/描边/阴影，右侧竖向无缝排列，边长 25vw\n'
                   '- 下线并排对比功能（路由、入口、勾选计数与相关测试）\n'
                   '- 新增方案名称默认置空，空名统一兜底显示「未命名方案」\n'
                   '- 应用内页签改纯文字（色彩库 / 我的方案 / 设置）\n'
                   '- 我的方案列表：色块一行平铺、方案名在下方、去掉更新时间与实例图数量、按钮左滑露出\n'
                   '- 我的方案搜索：方案名模糊 + 色彩名称模糊 + HEX 精准匹配\n'
                   '- SW CACHE_NAME v11，APP_VERSION v11（3.1.0）',

        'tree': final_tree,
        'parents': [parent_sha],
    })
    new_commit = commit['sha']
    print(f'Commit: {new_commit}')

    ref = api('PATCH', f'/git/refs/heads/{BRANCH}', {'sha': new_commit, 'force': False})
    print(f'Ref updated: {ref["ref"]} -> {ref["object"]["sha"]}')

if __name__ == '__main__':
    main()
