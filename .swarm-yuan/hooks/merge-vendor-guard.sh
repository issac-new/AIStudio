#!/bin/sh
# merge-vendor-guard.sh — 推送前核对：合并提交是否丢掉了分支侧的 vendor 基线变更。
# 被 .swarm-yuan/hooks/pre-push 引用；POSIX sh，不依赖 bash 特性。

# 用法：merge_vendor_drop_check <基点> <尖端>
# 输出：每个「第二父一侧 vendor 有变更而合并提交与第一父相同」的合并提交一行；无输出表示通过。
merge_vendor_drop_check() {
  _base="$1"
  _tip="$2"
  [ -z "$_base" ] || [ -z "$_tip" ] && return 0
  git rev-list --merges "$_base..$_tip" 2>/dev/null | while read -r _mc; do
    _p1=$(git rev-parse --verify -q "$_mc^1" 2>/dev/null) || continue
    _p2=$(git rev-parse --verify -q "$_mc^2" 2>/dev/null) || continue
    _v_mc=$(git rev-parse --verify -q "$_mc:vendor" 2>/dev/null) || continue
    _v_p1=$(git rev-parse --verify -q "$_p1:vendor" 2>/dev/null) || continue
    _v_p2=$(git rev-parse --verify -q "$_p2:vendor" 2>/dev/null) || continue
    # 第二父一侧 vendor 有变更＝它的 vendor 树与共同祖先的不同。不拿第二父与第一父直接比：
    # 把主干合进分支时第二父是主干，vendor 比分支旧却自共同祖先起没有任何变更，按第一父比会把
    # 「分支侧变更完整保留」误报成丢内容（2026-12-23 v1.0.36 发版轮推送实录）。
    # 一侧有变更，而合并提交的 vendor 树与第一父相同 → 这一侧的变更被丢弃。
    _mb=$(git merge-base "$_p1" "$_p2" 2>/dev/null) || _mb="$_p2"
    _v_mb=$(git rev-parse --verify -q "$_mb:vendor" 2>/dev/null) || _v_mb=none
    if [ "$_v_p2" != "$_v_mb" ] && [ "$_v_mc" = "$_v_p1" ]; then
      echo "$_mc"
    fi
  done
}
