#!/bin/bash
# mx-extract-ac-list.test.sh — 验收编号提取容错守门（批四·主驱动容错分支可达）
# 规格 docs/superpowers/specs/2026-12-08-residue-sweep.md 变更 4：
# mx_extract_ac_list 在 set -euo pipefail 下恒以 0 退出、输出去重排序后的 AC 清单
# （没有就输出空串）——旧行内管道在 grep 无命中时把主驱动杀在「记问题单」分支之前
# （本机 bash 3.2.57 复现）。同型的 mx_git_show_first_match 一并守。
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fails=0
fail() { echo "FAIL: $*"; fails=$((fails + 1)); }

CTRL="$(mktemp -d /tmp/mx-ac-list.XXXXXX)" || exit 1
trap 'rm -rf "$CTRL"' EXIT

# 夹具：含验收标准段（乱序+重复编号）、无编号、无该段三种需求书
cat > "$CTRL/doc-with-ac.md" <<'DOC'
# 需求书
## 背景
无关 AC-99 不应入清单（段外）。
## 验收标准
- AC-2 退款原路退回
- AC-1 统一下单双端可用
- AC-2 重复出现的编号只留一次
- AC-10 对账字段齐备
## 风险
DOC
cat > "$CTRL/doc-no-ac.md" <<'DOC'
# 需求书
## 验收标准
- 全部用自然语言描述，没有编号
## 风险
DOC
cat > "$CTRL/doc-no-section.md" <<'DOC'
# 需求书
## 背景
没有验收标准段。
DOC

# 关键形态：在 set -euo pipefail 子 shell 里赋值并走到下一行（旧写法在此处被杀）
run_case() { # <doc> → stdout=清单；子 shell 退出码经文件带回
  bash -c '
    set -euo pipefail
    source "$1/mux/mx-lib.sh" >/dev/null 2>&1
    list=$(mx_extract_ac_list "$2")
    printf "%s" "$list"
    echo reached >> "$3"
  ' _ "$HERE" "$1" "$CTRL/reached"
}

: > "$CTRL/reached"
OUT="$(run_case "$CTRL/doc-with-ac.md")"
grep -q '^reached$' "$CTRL/reached" || fail "有编号场景：赋值后的语句未执行（set -e 下被杀）"
[ "$OUT" = "AC-1 AC-10 AC-2 " ] || fail "有编号场景输出=${OUT}（期望去重排序后 'AC-1 AC-10 AC-2 '）"

: > "$CTRL/reached"
OUT="$(run_case "$CTRL/doc-no-ac.md")"
grep -q '^reached$' "$CTRL/reached" || fail "无编号场景：判空分支不可达（脚本在赋值处退出）——本守门的核心反例"
[ -z "$OUT" ] || fail "无编号场景输出非空：${OUT}"

: > "$CTRL/reached"
OUT="$(run_case "$CTRL/doc-no-section.md")"
grep -q '^reached$' "$CTRL/reached" || fail "无验收标准段场景：赋值后的语句未执行"
[ -z "$OUT" ] || fail "无验收标准段场景输出非空：${OUT}"

: > "$CTRL/reached"
OUT="$(run_case "$CTRL/doc-missing.md")"
grep -q '^reached$' "$CTRL/reached" || fail "文件缺席场景：赋值后的语句未执行"
[ -z "$OUT" ] || fail "文件缺席场景输出非空：${OUT}"

# mx_git_show_first_match：临时 git 仓验证命中/无命中/文件缺席三态
git -C "$CTRL" init -q repo
mkdir -p "$CTRL/repo/docs/requirements"
printf '涉敏：无\n其他行\n' > "$CTRL/repo/docs/requirements/x.freeze.md"
git -C "$CTRL/repo" add . && git -C "$CTRL/repo" -c user.email=t@t -c user.name=t commit -qm init
OUT="$(bash -c '
  set -euo pipefail
  source "$1/mux/mx-lib.sh" >/dev/null 2>&1
  mx_git_show_first_match "$2" "HEAD:docs/requirements/x.freeze.md" "涉敏"
' _ "$HERE" "$CTRL/repo")"
[ "$OUT" = "涉敏：无" ] || fail "git 取行命中场景输出=${OUT}"
OUT="$(bash -c '
  set -euo pipefail
  source "$1/mux/mx-lib.sh" >/dev/null 2>&1
  v=$(mx_git_show_first_match "$2" "HEAD:docs/requirements/x.freeze.md" "不存在的词")
  echo "rc0:$v"
' _ "$HERE" "$CTRL/repo")"
[ "$OUT" = "rc0:" ] || fail "git 取行无命中场景应空串且退出 0：${OUT}"
OUT="$(bash -c '
  set -euo pipefail
  source "$1/mux/mx-lib.sh" >/dev/null 2>&1
  v=$(mx_git_show_first_match "$2" "HEAD:docs/requirements/ghost.md" "涉敏")
  echo "rc0:$v"
' _ "$HERE" "$CTRL/repo")"
[ "$OUT" = "rc0:" ] || fail "git 取行文件缺席场景应空串且退出 0：${OUT}"

if [ "$fails" -gt 0 ]; then
  echo "mx-extract-ac-list: $fails 处失败"
  exit 1
fi
echo "mx-extract-ac-list: PASS（无编号/无段/文件缺席均空串退 0，判空分支可达）"
