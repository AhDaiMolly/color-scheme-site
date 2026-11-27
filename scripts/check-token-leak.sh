#!/usr/bin/env bash
# 令牌泄漏闸门：扫描目标目录（默认 dist/）中是否混入真实 GitHub 令牌。
#
# 正则刻意要求「前缀 + 足够长的随机串」，避免把 UI 占位符
# （例如设置页输入框的 placeholder "github_pat_…"）误判为泄漏。
# 真实令牌格式：
#   - classic PAT : ghp_ + 36 位 [A-Za-z0-9]
#   - OAuth / U2S / S2S / refresh : gho_ / ghu_ / ghs_ / ghr_ + 随机串
#   - fine-grained : github_pat_ + 22 位 + "_" + 59 位
set -euo pipefail

TARGET="${1:-dist}"

if [ ! -d "$TARGET" ]; then
  echo "令牌泄漏检查：目录不存在 $TARGET" >&2
  exit 1
fi

PATTERN='gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}'

if grep -rEn "$PATTERN" "$TARGET" >/dev/null 2>&1; then
  echo "::error::在 $TARGET 中检测到疑似 GitHub 令牌："
  grep -rEn "$PATTERN" "$TARGET" | cut -c1-160
  exit 1
fi

echo "令牌泄漏检查通过（扫描目录：$TARGET）"
