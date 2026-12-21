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

    # 提交信息优先级：环境变量 COMMIT_MESSAGE > 本地 HEAD（git log -1）> 兜底文案
    import subprocess
    message = (os.environ.get('COMMIT_MESSAGE') or '').strip()
    if not message:
        try:
            message = subprocess.run(['git', 'log', '-1', '--format=%B'],
                                     cwd=str(ROOT), capture_output=True, text=True, check=True).stdout.strip()
        except Exception:
            message = ''
    if not message:
        message = f'chore: 更新 {BRANCH} 分支内容'

    commit = api('POST', '/git/commits', {
        'message': message,
        'tree': final_tree,
        'parents': [parent_sha],
    })
    new_commit = commit['sha']
    print(f'Commit: {new_commit}')

    ref = api('PATCH', f'/git/refs/heads/{BRANCH}', {'sha': new_commit, 'force': False})
    print(f'Ref updated: {ref["ref"]} -> {ref["object"]["sha"]}')

if __name__ == '__main__':
    main()
