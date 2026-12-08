#!/bin/bash
# mx-curl-timeout.test.sh — 推演产品脚本 curl 超时守门（批四·同类残留清完）
# 规格 docs/superpowers/specs/2026-12-08-residue-sweep.md 变更 1：
# 扫描 simharness/*.sh 与 simharness/mux/*.sh，合并续行、跳过注释行之后，
# 不带 -m 或 --max-time 的 curl 调用数必须为 0（产品后端半死时裸 curl 会
# 无限等待，整条推演链被挂住——2026-11-29 8802 端口实录）。
# 扫描面只含产品脚本（顶层与 mux/）：技能副本由生成器产出、测试脚本里的
# curl 均为打桩，均不在面内（规格 D2）。
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fails=0

# 合并续行：以反斜杠结尾的行与下一行拼成一条逻辑行（缩进保留，供注释判定用）
_merge() {
  awk '
    {
      line = (buf == "") ? $0 : buf $0
      if (line ~ /\\$/) { buf = substr(line, 1, length(line) - 1); next }
      print line; buf = ""
    }
    END { if (buf != "") print buf }
  ' "$1"
}

# 逻辑行里是否有真实 curl 调用：curl 后面跟选项(-)、引号、$ 展开或 http(s) URL。
# 排除 `for c in bash git curl jq …`（curl 后跟普通单词）与 `command -v curl`（后跟 >）。
_has_curl_call() {
  grep -qE '(^|[^[:alnum:]_/.-])curl[[:space:]]+(-|["'"'"'$]|https?://)' <<< "$1"
}

# `curl "${var[@]}"` 形参数组间接调用：回同文件找 var=( … ) 定义块，块内含 -m 才算带超时
_array_has_timeout() {
  local file="$1" var="$2"
  awk -v v="$var" '
    index($0, v "=(") { inb = 1 }
    inb { print }
    inb && index($0, ")") { exit }
  ' "$file" | grep -qE -- '(-m[[:space:]]|--max-time)'
}

for f in "$HERE"/*.sh "$HERE"/mux/*.sh; do
  [ -f "$f" ] || continue
  while IFS= read -r line; do
    # 跳过空行与注释行
    case "$line" in *[![:space:]]*) ;; *) continue ;; esac
    trimmed="${line#"${line%%[![:space:]]*}"}"
    case "$trimmed" in '#'*) continue ;; esac
    _has_curl_call "$line" || continue
    # 带超时的两种写法：行内 -m/--max-time，或形参数组定义里带 -m
    if grep -qE -- '(-m[[:space:]]|--max-time)' <<< "$line"; then continue; fi
    if grep -qE 'curl[[:space:]]+"\$\{[A-Za-z_][A-Za-z0-9_]*\[@\]\}"' <<< "$line"; then
      var="$(sed -E 's/.*curl[[:space:]]+"\$\{([A-Za-z_][A-Za-z0-9_]*)\[@\]\}".*/\1/' <<< "$line")"
      if _array_has_timeout "$f" "$var"; then continue; fi
    fi
    echo "FAIL $f: curl 调用不带 -m/--max-time：$trimmed"
    fails=$((fails + 1))
  done < <(_merge "$f")
done

if [ "$fails" -gt 0 ]; then
  echo "mx-curl-timeout: $fails 处裸 curl"
  exit 1
fi
echo "mx-curl-timeout: PASS（simharness 顶层与 mux/ 全部 curl 调用均带超时）"
