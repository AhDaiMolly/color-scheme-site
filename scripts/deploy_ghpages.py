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

    msg = ('''chore: 发布 v18「色彩」— 全色档构图语法统一（2/3/4/5 色档）

- 英文组（CHROMA + A STUDY IN COLOR）全色档统一上下居中 + 靠左，废止 v16「2 色居中、3~5 色沉左下」双规则
- 剩余比例色拆为描边圆环 87% + 实心圆 13%，两件面积和严格等于该色份额
- 装饰垫在英文下层被字形边缘轻微遮挡，离画布边 ≥12px、两两不重叠
- 份额取整改为 4 位小数，保证「同色两件和 = 该色份额」严格成立
- SW CACHE_NAME v18，APP_VERSION v18（3.8.0）''')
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
