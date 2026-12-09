#!/usr/bin/env bash
# test-shell-lexical-contract.sh — 技能 shell 分发面的词法契约（2026-12-09 依赖补丁批同期的
# 词法回移批加门；判据与 simharness/tests/shell-syntax-contract.test.sh 同源）。
# 两条 bash 3.2 陷阱，各带夹具自检（先证门认得出违规、不误报合规，再扫真文件）：
#   ① 内建输出直接喂给带 -q 的 grep 的管道：grep -q 命中即退出并关管道，写端在 pipefail 下
#      吃 Broken pipe，本该通过的断言被判失败。改写形态＝here-string（2026-12-08 词法清扫批
#      先例 c9b88df1d；2026-12-09 回移批把技能本体 119 处清零）。
#   ② $名字 后紧跟非 ASCII 字节：bash 3.2 在 UTF-8 locale 下把多字节首字节吞进变量名，
#      set -u 下报 unbound variable。改写形态＝${名字}。
# 扫面＝进生成物的分发面与技能内部机器：scripts/、assets 顶层 *.sh、assets/hooks、
# assets/gates、assets/lib、verifier、runtime（e2e 夹具除外）。framework-gates/ 与
# tool-adapters/ 不在本扫面（按项目框架门与宿主适配器，2026-12-09 时点尚有存量，
# 清扫属独立批次——见规格 2026-12-09-swarm-yuan-assets-lexical-backport.md）。
set -uo pipefail
BASE="$(cd "$(dirname "$0")/.." && pwd)"
pass=0
fail=0
ok() { pass=$((pass+1)); echo "PASS $1"; }
bad() { fail=$((fail+1)); echo "FAIL $1"; }

pipe_hits() { # $1=文件；输出命中行
  grep -nE '(echo|printf)[^;&|]*\|([^;&|]*\|)*[^;&|]*grep[^|;&]*-q' "$1" 2>/dev/null
}

brace_hits() { # $@=文件；输出命中行（文件:行号:内容）
  python3 - "$@" <<'PY'
import re
import sys

for name in sys.argv[1:]:
    with open(name, 'rb') as fh:
        for n, line in enumerate(fh.read().split(b'\n'), 1):
            if line.lstrip().startswith(b'#'):
                continue
            if re.search(rb'\$[A-Za-z_][A-Za-z0-9_]*[\x80-\xff]', line):
                print(f"{name}:{n}:{line.decode('utf-8', 'replace').strip()[:160]}")
PY
}

SB="$(mktemp -d "${TMPDIR:-/tmp}/sy-lex.XXXXXX")"
trap 'rm -rf "$SB"' EXIT

# ── 夹具自检①：管道面 ──
w1=echo; w2=printf; q1='grep -q'
{
  printf '%s "$out" | %s "x"\n' "$w1" "$q1"                        # 1 竞态写法
  printf '%s "x" <<< "$(%s "$out")"\n' "$q1" "$w1"                 # 2 here-string：不算
  printf '%s "x" | %s -c "y"\n' "$w1" "$w2"                        # 3 grep -c 读到末尾：不算
  printf 'ok "态1 %s 命中"\n' "$q1"                                 # 4 只出现在字符串里：不算
  printf '%s "$out" | LC_ALL=C %s "⚠"\n' "$w1" "$q1"               # 5 env 前缀管道：竞态写法
} > "$SB/pipe.sh"
fx_pipe="$(pipe_hits "$SB/pipe.sh" | cut -d: -f1 | tr '\n' ' ')"
[[ "$fx_pipe" == "1 5 " ]] && ok "管道门认得出「内建输出喂给带 -q 的 grep」（含 env 前缀），here-string、grep -c 与字符串里的不误报" \
  || bad "管道门判别错了（应为第 1、5 行）: ${fx_pipe:-无命中}"

# ── 夹具自检②：花括号面 ──
fw=$'\xef\xbc\x89'
{
  printf 'echo "rc=%s%s"\n' '$RC9' "$fw"          # 1 变量后紧跟全角：违规
  printf 'echo "rc=${%s}%s"\n' 'RC9' "$fw"        # 2 加了花括号：不算
  printf 'echo "rc=%s-x%s"\n' '$RC9' "$fw"        # 3 后随 ASCII：不算
} > "$SB/brace.sh"
fx_brace="$(brace_hits "$SB/brace.sh" | cut -d: -f2 | tr '\n' ' ')"
[[ "$fx_brace" == "1 " ]] && ok "花括号门认得出「变量后紧跟非 ASCII 字节」，花括号与 ASCII 后随不误报" \
  || bad "花括号门判别错了（应为第 1 行）: ${fx_brace:-无命中}"

# ── 扫真文件（分发面）──
pipe_files="$(find "$BASE/scripts" "$BASE/assets/hooks" "$BASE/assets/gates" "$BASE/assets/lib" "$BASE/verifier" "$BASE/runtime" -name '*.sh' -type f 2>/dev/null | grep -v '/e2e/')
$(ls "$BASE"/assets/*.sh 2>/dev/null)"
real_pipe=""
for f in $pipe_files; do
  h="$(pipe_hits "$f" | sed "s|^|${f#"$BASE"/}:|")"
  [[ -n "$h" ]] && real_pipe="${real_pipe}${h}
"
done
if [[ -z "$real_pipe" ]]; then
  ok "scripts、assets 顶层、hooks、gates、lib、verifier、runtime 里没有内建输出直接喂给带 -q 的 grep 的管道"
else
  bad "内建输出直接喂给带 -q 的 grep（改成 here-string）: $(printf '%s' "$real_pipe" | tr '\n' ';')"
fi

real_brace="$(brace_hits $pipe_files)"
if [[ -z "$real_brace" ]]; then
  ok "分发面里没有「变量后紧跟非 ASCII 字节」的写法"
else
  bad "\$变量 后紧跟非 ASCII 字节（改成 \${变量}）: $(printf '%s' "$real_brace" | tr '\n' ';')"
fi

echo "shell-lexical-contract: $((pass + fail)) 项，$pass PASS，$fail FAIL"
[[ "$fail" -eq 0 ]]
