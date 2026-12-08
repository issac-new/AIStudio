#!/bin/sh
# merge-vendor-guard.sh — 推送前核对：合并提交是否丢掉了分支侧的 vendor 基线变更。
# 被 .swarm-yuan/hooks/pre-push 引用；POSIX sh，不依赖 bash 特性。

# 用法：merge_vendor_drop_check <基点> <尖端>
# 输出：每个「分支侧 vendor 有变更而合并提交与第一父相同」的合并提交一行；无输出表示通过。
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
    # 第二父的 vendor 树与第一父不同，而合并提交的 vendor 树与第一父相同 → 分支侧变更被丢弃
    if [ "$_v_p2" != "$_v_p1" ] && [ "$_v_mc" = "$_v_p1" ]; then
      echo "$_mc"
    fi
  done
}
