#!/usr/bin/env python3
"""比对远端 main 分支的树与本地工作区，确认待推送的差异范围。

只输出文件名与 blob sha 前缀，不输出任何令牌内容。
"""
import os
import sys
import json
import hashlib
import urllib.request
import urllib.error
from pathlib import Path

PAT = os.environ['GITHUB_PAT']
REPO = 'AhDaiMolly/color-scheme-site'
API = f'https://api.github.com/repos/{REPO}'
BRANCH = os.environ.get('BRANCH', 'main')
ROOT = Path(__file__).resolve().parent.parent

IGNORE = {'.git', 'node_modules', 'dist', '__pycache__', '.pat', 'artifacts', '.DS_Store'}


def api(method, path, data=None):
    body = json.dumps(data).encode() if data else None
    req = urllib.request.Request(
        f'{API}{path}', data=body, method=method,
        headers={'Authorization': f'Bearer {PAT}',
                 'Accept': 'application/vnd.github+json',
                 'Content-Type': 'application/json',
                 'X-GitHub-Api-Version': '2022-11-28'})
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as e:
        print(f'HTTP {e.code} {path}: {e.read().decode(errors="replace")[:200]}')
        raise


def local_files():
    out = {}
    for dp, dirs, files in os.walk(ROOT, topdown=True):
        dirs[:] = [d for d in dirs if d not in IGNORE]
        for f in files:
            if f == 'tsconfig.tsbuildinfo':
                continue
            fp = Path(dp) / f
            rel = str(fp.relative_to(ROOT))
            raw = fp.read_bytes()
            sha = hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest()
            out[rel] = sha
    return out


def remote_files():
    ref = api('GET', f'/git/ref/heads/{BRANCH}')
    head = ref['object']['sha']
    c = api('GET', f'/git/commits/{head}')
    tree_sha = c['tree']['sha']
    t = api('GET', f'/git/trees/{tree_sha}?recursive=1')
    out = {}
    for item in t['tree']:
        if item['type'] == 'blob':
            out[item['path']] = item['sha']
    return head, out


def main():
    head, remote = remote_files()
    local = local_files()
    print(f'remote {BRANCH} head = {head}')
    print(f'remote files = {len(remote)}, local files = {len(local)}')

    only_remote = sorted(set(remote) - set(local))
    only_local = sorted(set(local) - set(remote))
    changed = sorted(p for p in set(local) & set(remote) if local[p] != remote[p])

    print(f'\n--- 仅远端有（本地缺失，将被删除）{len(only_remote)} ---')
    for p in only_remote:
        print(f'  - {p}  {remote[p][:9]}')
    print(f'\n--- 仅本地有（新增）{len(only_local)} ---')
    for p in only_local:
        print(f'  + {p}  {local[p][:9]}')
    print(f'\n--- 内容不同（更新）{len(changed)} ---')
    for p in changed:
        print(f'  M {p}  {remote[p][:9]} -> {local[p][:9]}')
    return 0


if __name__ == '__main__':
    sys.exit(main())