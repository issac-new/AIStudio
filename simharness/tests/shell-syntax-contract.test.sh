#!/bin/bash
# shell-syntax-contract.test.sh — 推演 shell 文件的词法契约（2026-12-08 七项裁决执行批第 5 项）
# 两条约束，各带一组夹具自检（先证明门认得出违规写法、不误报合规写法，再扫真文件）：
#   ① 内建输出直接喂给带 -q 的 grep 的管道。grep -q 一命中就退出并关掉管道，写端在 pipefail
#      下还有没写完的数据时吃到 Broken pipe，本该通过的断言被判成失败：2026-12-08 zcode 4.2.0
#      同步批的合并档回归里 issue-clearance.test.sh 第 175 行实锤（yuan 测试脚本 2026-12-07
#      已整批改成 here-string，见提交 7adfc02b7）。写法：前面各段先进命令替换，读完再喂给
#      grep -q。判据是词法的：同一行里 echo/printf 之后出现单竖线，其后出现带 -q 的 grep。
#      盲区：跨行的管道。查 tests/ 与 mux/ 的全部 shell 文件。
#   ② $名字 后面紧跟非 ASCII 字符。bash 3.2 在 UTF-8 语言环境下会把多字节字符的第一个字节
#      吞进变量名，set -u 下报 unbound variable（/bin/bash 3.2.57 实测）：同一次回归里
#      issue-clearance.test.sh 第 178 行走进失败分支时实锤。写法：${名字}。判据是字节级的
#      （变量名后一个字节不小于 0x80），单引号里的字面量也会被报出，报出后逐处看。
#      查测试脚本与 mux/ 全部 shell 文件，外加 skills/aipaydev-dev 与 var-templates 下三个
#      已清文件（mux 其余产品脚本原属「待裁决」，2026-12-08 词法清扫批花括号面已清并入门）。
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pass=0; fail=0
ok() { pass=$((pass+1)); echo "PASS $1"; }
bad() { fail=$((fail+1)); echo "FAIL $1"; }

pipe_hits() {  # $1=文件；输出命中行（行号:内容）
  # 竖线之后只许再出现同一管道的后续各段（中间不能有 ; 或 &），所以同一行里后面的其他断言不算。
  grep -nE '(echo|printf)[^;&|]*\|([^;&|]*\|)*[^;&|]*grep[^|;&]*-q' "$1" 2>/dev/null
}

brace_hits() {  # $@=文件；输出命中行（文件:行号:内容）
  python3 - "$@" <<'PY'
import re
import sys

for name in sys.argv[1:]:
    with open(name, 'rb') as fh:
        for n, line in enumerate(fh.read().split(b'\n'), 1):
            if line.lstrip().startswith(b'#'):
                continue
            if re.search(rb'\$[A-Za-z_][A-Za-z0-9_]*[\x80-\xff]', line):
                print(f"{name}:{n}:{line.decode('utf-8', 'replace').strip()}")
PY
}

SB="$(mktemp -d "${TMPDIR:-/tmp}/sim-shell-contract.XXXXXX")"
trap 'rm -rf "$SB"' EXIT

# ── ① 断言管道：夹具用变量拼出来，本文件里不出现字面的违规写法，免得守门扫到自己 ──
w1=echo; w2=printf; q1='grep -q'
{
  printf '%s "$out" | %s "x"\n' "$w1" "$q1"                                   # 1 竞态写法
  printf '%s "x" <<< "$(%s "$out")"\n' "$q1" "$w1"                             # 2 here-string：不算
  printf '%s "%s" "$out" | grep -F "y" | %s "z"\n' "$w2" '%s\n' "$q1"          # 3 多段、末段带 -q：竞态写法
  printf '%s "$out" | grep -c "x"\n' "$w1"                                     # 4 grep -c 读到末尾：不算
  printf 'ok "态1 %s 命中"\n' "$q1"                                             # 5 只出现在字符串里：不算
} > "$SB/pipe.sh"
fx_pipe="$(pipe_hits "$SB/pipe.sh" | cut -d: -f1 | tr '\n' ' ')"
[[ "$fx_pipe" == "1 3 " ]] && ok "词法门认得出「内建输出直接喂给带 -q 的 grep」的写法，here-string、grep -c 与只出现在字符串里的不误报" \
  || bad "断言管道词法门判别错了（应为第 1、3 行）: ${fx_pipe:-无命中}"

# ── ② 花括号：全角右括号用字节拼出来 ──
fw=$'\xef\xbc\x89'
{
  printf 'echo "rc=%s%s"\n' '$RC8' "$fw"            # 1 变量后紧跟全角字符：违规
  printf 'echo "rc=${%s}%s"\n' 'RC8' "$fw"           # 2 加了花括号：不算
  printf 'echo "rc=%s-x%s"\n' '$RC8' "$fw"           # 3 变量名后是 ASCII 字符：不算
} > "$SB/brace.sh"
fx_brace="$(brace_hits "$SB/brace.sh" | cut -d: -f2 | tr '\n' ' ')"
[[ "$fx_brace" == "1 " ]] && ok "花括号门认得出「变量后紧跟非 ASCII 字符」的写法，加了花括号与变量名后是 ASCII 的不误报" \
  || bad "花括号门判别错了（应为第 1 行）: ${fx_brace:-无命中}"

# ── 扫真文件 ──
# 扫面（2026-12-08 词法清扫批扩展）：tests/ 与 mux/ 全量之外，aipay 场景/同步脚本、
# var-templates 与 aipaydev-dev 技能脚本（.swarm-yuan 效果冻结快照除外）的管道面也已清，一并入扫。
pipe_files="$(find "$HERE/tests" "$HERE/mux" -name '*.sh' -type f -not -path '*/fixtures/*')
$(find "$HERE/skills/aipaydev-dev/scripts" "$HERE/var-templates" -name '*.sh' -type f -not -path '*/.swarm-yuan/*' 2>/dev/null)
$HERE/aipay-scenario.sh
$HERE/aipay-agent-sync.sh"
real_pipe="$(for f in $pipe_files; do pipe_hits "$f" | sed "s|^|${f#"$HERE"/}:|"; done)"
if [[ -z "$real_pipe" ]]; then
  ok "tests/、mux/、aipay 场景/同步、var-templates 与 aipaydev-dev 技能脚本里没有把内建输出直接喂给带 -q 的 grep 的管道"
else
  bad "内建输出直接喂给带 -q 的 grep（改成 here-string）: $(printf '%s' "$real_pipe" | tr '\n' ';')"
fi

brace_files="$(find "$HERE/tests" "$HERE/mux" -name '*.sh' -type f -not -path '*/fixtures/*')
$(for f in skills/aipaydev-dev/scripts/gate-rules.sh skills/aipaydev-dev/scripts/gates-warn.sh var-templates/run-watch-v3.sh; do printf '%s/%s\n' "$HERE" "$f"; done)"
real_brace="$(brace_hits $brace_files | sed "s|$HERE/||")"
if [[ -z "$real_brace" ]]; then
  ok "测试脚本、mux/ 全部 shell 文件与 skills/var-templates 三个已清文件里没有「变量后紧跟非 ASCII 字符」的写法"
else
  bad "变量后紧跟非 ASCII 字符（bash 3.2 会把它吞进变量名，加花括号）: $(printf '%s' "$real_brace" | tr '\n' ';')"
fi

[ "$fail" -eq 0 ] && echo "shell-syntax-contract: ALL-PASS ($pass ok)" || { echo "shell-syntax-contract: ${fail} FAIL"; exit 1; }
