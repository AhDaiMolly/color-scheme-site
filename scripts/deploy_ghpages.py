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

    msg = ('chore: 发布 v17「色彩」— 色彩库扩容：新增 14 个自定义色（color_351…color_364）\n\n'
           '- 登记配色方案带入的 14 个 HEX 在既有 350 色库中无精确匹配，按既有自定义色契约（isCustom）追加在表尾\n'
           '- 追加后的 id 为 color_351…color_364，既有 350 个色卡的 id 与 HEX 逐字节不变\n'
           '- SW CACHE_NAME v17，APP_VERSION v17（3.7.0）')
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
