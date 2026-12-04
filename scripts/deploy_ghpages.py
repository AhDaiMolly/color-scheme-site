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

    msg = ('chore: 发布 v10「色彩」— 纯色块方案 + 新图标\n\n'
           '- 应用更名「色彩」，新图标（多彩色卡，180/192/512）\n'
           '- 我的方案改为 2~5 有序色块组合 + 实例多图\n'
           '- 移除 polo 样式库与贴图换色链路\n'
           '- SW CACHE_NAME v10，APP_VERSION v10（3.0.0）')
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
