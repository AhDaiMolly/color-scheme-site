#!/usr/bin/env python3
"""把 dist/ 发布到 gh-pages 分支（GitHub Pages legacy 模式，需 .nojekyll）。"""
import os, sys, json, base64, hashlib
from pathlib import Path
import urllib.request

PAT = os.environ['GITHUB_PAT']
REPO = 'AhDaiMolly/color-scheme-site'
API = f'https://api.github.com/repos/{REPO}'
H = {'Authorization': f'Bearer {PAT}', 'Accept': 'application/vnd.github+json',
     'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28'}
BRANCH = 'gh-pages'
DIST = Path(__file__).resolve().parent.parent / 'dist'

def api(method, path, data=None):
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(f'{API}{path}', data=body, method=method, headers=H)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as e:
        print(f'HTTP {e.code} {path}: {e.read().decode(errors="replace")[:300]}')
        raise

def blob(raw: bytes) -> str:
    r = api('POST', '/git/blobs', {'encoding': 'base64', 'content': base64.b64encode(raw).decode()})
    return r['sha']

def main():
    # 父提交
    try:
        parent = api('GET', f'/git/refs/heads/{BRANCH}')['object']['sha']
    except urllib.error.HTTPError:
        parent = None
    print(f'Parent: {parent}')

    files = sorted(p for p in DIST.rglob('*') if p.is_file())
    # legacy Pages 必须带 .nojekyll
    nojekyll = DIST / '.nojekyll'
    if not nojekyll.exists():
        nojekyll.write_text('')

    tree = []
    for fp in files:
        raw = fp.read_bytes()
        sha = blob(raw)
        rel = str(fp.relative_to(DIST))
        tree.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': sha})
        print(f'  {sha[:9]} {rel} ({len(raw)}B)')
    # .nojekyll
    tree.append({'path': '.nojekyll', 'mode': '100644', 'type': 'blob',
                 'sha': blob(b'')})
    print(f'  (empty) .nojekyll')

    r = api('POST', '/git/trees', {'tree': tree})
    final_tree = r['sha']
    print(f'Tree: {final_tree}')

    msg = ('chore: 发布 v11「色彩」— 图标重绘 + 方案流程 10 条界面改造\n\n'
           '- 新图标：浅米色底 + 不规则彩色方块叠加（180/192/512/maskable）\n'
           '- 新增方案支持多选色块（2~5，按点选顺序，第 1 个为主色）\n'
           '- 方案预览全屏铺满，标注只留 HEX + 色彩名称\n'
           '- 辅色块去白边、右侧竖向无缝排列、边长 25vw\n'
           '- 下线并排对比功能\n'
           '- 我的方案：色块一行平铺、名称在下方、按钮左滑露出、去更新时间/实例数\n'
           '- 我的方案搜索：方案名/色彩名模糊，HEX 精准\n'
           '- 页签改纯文字；新增方案名称默认置空（空名兜底「未命名方案」）\n'
           '- SW CACHE_NAME v11，APP_VERSION v11（3.1.0）')
    commit = api('POST', '/git/commits', {'message': msg, 'tree': final_tree,
                                          'parents': [parent] if parent else []})
    new_sha = commit['sha']
    print(f'Commit: {new_sha}')

    if parent:
        api('PATCH', f'/git/refs/heads/{BRANCH}', {'sha': new_sha, 'force': True})
    else:
        api('POST', '/git/refs', {'ref': f'refs/heads/{BRANCH}', 'sha': new_sha})
    print(f'gh-pages -> {new_sha}')

if __name__ == '__main__':
    main()
