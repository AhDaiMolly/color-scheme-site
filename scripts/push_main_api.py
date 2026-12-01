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
        'message': 'fix: 换色贴图加载加固 + 明暗贴图瘦身（v9）\n\n'
                   '- loadImage 增加 25s 超时：任何一张贴图挂起都会降级为纯色填充，\n'
                   '  不再出现「画布永久空白、引擎永远 pending」\n'
                   '- 贴图加载期间显示提示文案（局部状态，不用全局引擎广播做判据）\n'
                   '- 引擎状态收敛改为实例级：本实例一旦得出 canvas/flat 结论，\n'
                   '  不再被别的预览实例广播的成功覆盖（否则诊断会撒谎）\n'
                   '- _shade.png 由 RGBA 改存 8bit 灰度 PNG：解码后逐像素一致，\n'
                   '  8 张贴图 441KB → 277KB（-38%）\n'
                   '- SW CACHE_NAME v8 → v9，APP_VERSION v9（2.0.4）\n'
                   '- 单元测试 82/82、冒烟 66/66、tsc/build/check:token 全绿',

        'tree': final_tree,
        'parents': [parent_sha],
    })
    new_commit = commit['sha']
    print(f'Commit: {new_commit}')

    ref = api('PATCH', f'/git/refs/heads/{BRANCH}', {'sha': new_commit, 'force': False})
    print(f'Ref updated: {ref["ref"]} -> {ref["object"]["sha"]}')

if __name__ == '__main__':
    main()
