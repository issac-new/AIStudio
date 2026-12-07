#!/usr/bin/env bash
# test-runner-contract.sh — 统一 runner 契约（WP9）
set -uo pipefail
BASE="$(cd "$(dirname "$0")/.." && pwd)"
pass=0; fail=0
ok() { echo "  ✓ $1"; pass=$((pass+1)); }
bad() { echo "  ✗ $1"; fail=$((fail+1)); }

out="$(SWARM_RUN_NO_LOCK=1 bash "$BASE/tests/run.sh" --list 2>/dev/null)"
n="$(printf '%s\n' "$out" | awk 'NF{n++} END{print n+0}')"
[[ "$n" -ge 90 ]] && ok "run.sh --list ${n} 条" || bad "run.sh --list 仅 ${n} 条"

tap="$(SWARM_RUN_NO_LOCK=1 bash "$BASE/tests/run.sh" --level 1 --jobs 1 --format tap --filter test-doc-numbers 2>/dev/null)"
grep -q '^1\.\.1$' <<< "$(printf '%s\n' "$tap")" && ok "TAP 计划 1..1" || bad "TAP 计划缺失"
grep -q '^ok 1 - test-doc-numbers\.sh$' <<< "$(printf '%s\n' "$tap")" && ok "TAP ok 1" || bad "TAP ok 1 缺失"

# 元数据闭环：每个 test-*.sh 必须在 index.tsv 登记（未登记会静默落到 level=2 / 可并行默认）
missing=""
for f in "$BASE"/tests/test-*.sh "$BASE"/tests/scripts/test-*.sh; do
  [[ -f "$f" ]] || continue
  b="$(basename "$f")"
  grep -q "^${b}	" "$BASE/tests/index.tsv" || missing="$missing $b"
done
if [[ -z "$missing" ]]; then
  ok "全部 test-*.sh 已登记 index.tsv"
else
  bad "index.tsv 未登记:${missing}"
fi

# 零命中必须拒绝假绿
if SWARM_RUN_NO_LOCK=1 bash "$BASE/tests/run.sh" --filter __no_such_test__ >/dev/null 2>&1; then
  bad "零命中未 fail-closed"
else
  ok "零命中 fail-closed"
fi

# parallel_safe=no 的测试不得与任何测试并跑；parallel_safe=yes 的测试在 --jobs>1 时须真并行。
# 沙箱 6 个假测试各自用运行标记侦测并发：不安全测试起跑时看到别人在跑、或安全测试起跑时
# 看到不安全测试在跑，都记一条 violation。
SB="$(mktemp -d "${TMPDIR:-/tmp}/swarm-runner-sb.XXXXXX")"
mkdir -p "$SB/tests" "$SB/assets/lib" "$SB/marks"
cp "$BASE/tests/run.sh" "$SB/tests/run.sh"
cp "$BASE/assets/lib/run.sh" "$SB/assets/lib/run.sh"
for spec in a-safe1:yes b-safe2:yes c-unsafe1:no d-safe3:yes e-unsafe2:no f-safe4:yes; do
  name="test-${spec%%:*}.sh"; safe="${spec##*:}"
  printf '%s\t2\t%s\tcontract\t-\n' "$name" "$safe" >> "$SB/tests/index.tsv"
  cat > "$SB/tests/$name" <<EOF
#!/usr/bin/env bash
M="$SB/marks"; me="\$(basename "\$0" .sh)"
: > "\$M/running.\$me"
sleep 0.2
others="\$(ls "\$M"/running.* 2>/dev/null | grep -v "running.\$me\$" || true)"
if [[ "$safe" == "no" && -n "\$others" ]]; then echo "\$me saw: \$others" >> "\$M/violations"; fi
if [[ "$safe" == "yes" ]] && grep -q 'unsafe' <<< "\$others"; then echo "\$me saw unsafe" >> "\$M/violations"; fi
if [[ "$safe" == "yes" ]] && grep -q 'safe' <<< "\$others"; then echo "\$me" >> "\$M/overlaps"; fi
sleep 0.5; rm -f "\$M/running.\$me"
exit 0
EOF
done
if SWARM_RUN_NO_LOCK=1 bash "$SB/tests/run.sh" --level all --jobs 3 >/dev/null 2>&1; then
  ok "沙箱 6 测试 --jobs 3 全部通过"
else
  bad "沙箱 6 测试 --jobs 3 有失败"
fi
if [[ -s "$SB/marks/violations" ]]; then
  bad "parallel_safe=no 测试与他人并跑: $(tr '\n' ';' < "$SB/marks/violations")"
else
  ok "parallel_safe=no 测试全程独占（无并跑）"
fi
if [[ -s "$SB/marks/overlaps" ]]; then
  ok "parallel_safe=yes 测试在 --jobs 3 下真并行（$(wc -l < "$SB/marks/overlaps" | tr -d ' ') 次重叠）"
else
  bad "parallel_safe=yes 测试未并行（--jobs 3 退化为串行）"
fi
rm -rf "$SB"

# 有空位即起（2026-12-06）：清单序 a（3 秒）、b（0.3 秒）、c，--jobs 2。c 必须在 b 结束后立即起跑，
# 而不是等 a 结束——旧调度按批同步，c 要等整整一批。c 起跑时看到 a 的完成标记即判批间同步复发。
SB2="$(mktemp -d "${TMPDIR:-/tmp}/swarm-runner-sb2.XXXXXX")"
mkdir -p "$SB2/tests" "$SB2/assets/lib" "$SB2/marks"
cp "$BASE/tests/run.sh" "$SB2/tests/run.sh"
cp "$BASE/assets/lib/run.sh" "$SB2/assets/lib/run.sh"
printf 'test-a-long.sh\t2\tyes\tcontract\t-\ntest-b-short.sh\t2\tyes\tcontract\t-\ntest-c-probe.sh\t2\tyes\tcontract\t-\n' > "$SB2/tests/index.tsv"
cat > "$SB2/tests/test-a-long.sh" <<EOF
#!/usr/bin/env bash
sleep 3; touch "$SB2/marks/a-done"
EOF
cat > "$SB2/tests/test-b-short.sh" <<EOF
#!/usr/bin/env bash
sleep 0.3; touch "$SB2/marks/b-done"
EOF
cat > "$SB2/tests/test-c-probe.sh" <<EOF
#!/usr/bin/env bash
[[ -f "$SB2/marks/b-done" ]] || { echo "c 起跑时 b 还没结束"; exit 1; }
[[ -f "$SB2/marks/a-done" ]] && { echo "c 等到 a 结束才起跑：批间同步复发"; exit 1; }
exit 0
EOF
out2="$(SWARM_RUN_NO_LOCK=1 bash "$SB2/tests/run.sh" --level all --jobs 2 2>&1)"
if grep -q '^  ✓ test-c-probe\.sh$' <<< "$(printf '%s\n' "$out2")"; then
  ok "有空位即起：c 在 b 结束后立即起跑，没有等 a"
else
  bad "有空位即起未生效: $(printf '%s' "$out2" | tr '\n' ';')"
fi
# 完成顺序是 b、c、a；汇报顺序仍须是清单顺序 a、b、c。
order2="$(printf '%s\n' "$out2" | grep '^  [✓✗]' | awk '{print $2}' | tr '\n' ' ')"
[[ "$order2" == "test-a-long.sh test-b-short.sh test-c-probe.sh " ]] && ok "汇报按清单顺序（完成顺序是 b、c、a）" || bad "汇报顺序乱了: $order2"
rm -f "$SB2"/marks/*-done
tap2="$(SWARM_RUN_NO_LOCK=1 bash "$SB2/tests/run.sh" --level all --jobs 2 --format tap 2>/dev/null)"
[[ "$(printf '%s\n' "$tap2" | grep '^ok ' | tr '\n' '|')" == "ok 1 - test-a-long.sh|ok 2 - test-b-short.sh|ok 3 - test-c-probe.sh|" ]] \
  && ok "TAP 编号与汇报都按清单顺序" || bad "TAP 顺序或编号乱了: $(printf '%s' "$tap2" | tr '\n' ';')"
# --jobs 1 仍是逐个串行：c 起跑时 a 必然已结束，探针按设计失败——证明探针不是恒真。
rm -f "$SB2"/marks/*-done
if SWARM_RUN_NO_LOCK=1 bash "$SB2/tests/run.sh" --level all --jobs 1 >/dev/null 2>&1; then
  bad "--jobs 1 下探针不该通过（恒真探针）"
else
  ok "探针有效：--jobs 1 逐个串行时探针判红"
fi
rm -rf "$SB2"

# 可并行测试不得让「会往自身目录写文件」的生成器对着真源树跑（2026-12-06 v1.0.27 全量回归实录：
# test-r122 对真树跑 gen-enforce-level.sh，瞬时文件 assets/gate-enforce-level.conf.tmp 撞上 test-r118
# 的整目录复制，cp 报 No such file）。此类生成器先复制到临时目录再跑，做法见 scripts/self-check.sh
# 的 check_enforce_level_regen。判据是词法的：以 bash/sh/source/exec 调用、或处在命令位置的
# 真树路径即判红；只读模式、判存在、复制命令不算执行。盲区：换一个指向真树的变量名就绕过——
# 配套口径写在 index.tsv 表头，新增此类生成器时同步 realtree_gen_hits 里的名单。
realtree_gen_hits() {  # $1=测试文件；输出命中行（行号:内容）
  local names='BASE|ROOT|SKILL_DIR|SWARM_YUAN_HOME' gens='gen-enforce-level|split-gates|registry-render'
  local path="\"\\$\{?(${names})\}?/scripts/(${gens})\.sh\""
  grep -nE "(bash|sh|source|exec)[[:space:]]+${path}|(^|[;&|]+)[[:space:]]*${path}" "$1" 2>/dev/null \
    | grep -vE -- '--check|--counts|--lifecycle'
}
# 夹具用变量拼出来：本文件里不出现字面的违规写法，免得守门扫到自己。
SB3="$(mktemp -d "${TMPDIR:-/tmp}/swarm-runner-sb3.XXXXXX")"
g1=gen-enforce-level.sh; g2=split-gates.sh; g3=registry-render.sh
{
  printf 'bash "$BASE/scripts/%s" > "$TMP/enforce-gen.log" 2>&1\n' "$g1"
  printf 'bash "${ROOT}/scripts/%s"\n' "$g3"
  printf 'bash "$ROOT/scripts/%s" --check\n' "$g3"
  printf 'cp "$BASE/scripts/%s" "$REGEN/scripts/"\n' "$g1"
  printf 'bash "$REGEN/scripts/%s"\n' "$g1"
  printf 'bash "$BASE/scripts/%s"\n' "$g2"
  printf '[ -f "$BASE/scripts/%s" ] && echo exists\n' "$g1"
  printf 'patch_split_copy "$ROOT/scripts/%s" "$MINI" "$SB/scripts/%s"\n' "$g2" "$g2"
  printf 'x=1; "$%s/scripts/%s" --flag\n' 'BASE' "$g1"
  printf 'true && "$%s/scripts/%s"\n' 'BASE' "$g2"
} > "$SB3/fixture.sh"
fx_hits="$(realtree_gen_hits "$SB3/fixture.sh" | cut -d: -f1 | tr '\n' ' ')"
[[ "$fx_hits" == "1 2 6 9 10 " ]] && ok "词法门认得出对真树直跑的写法（bash 调用与命令位置），只读模式、判存在、复制命令不误报" \
  || bad "词法门判别错了（应为第 1、2、6、9、10 行）: ${fx_hits:-无命中}"
real_hits="$(for f in "$BASE"/tests/test-*.sh; do realtree_gen_hits "$f" | sed "s|^|$(basename "$f"):|"; done)"
if [[ -z "$real_hits" ]]; then
  ok "测试里没有让生成器对真源树直跑"
else
  bad "生成器对真源树直跑（改成临时副本）: $(printf '%s' "$real_hits" | tr '\n' ';')"
fi
rm -rf "$SB3"

# 断言用的管道不得让内建 echo/printf 直接喂给 grep -q。grep -q 一命中就退出并关掉管道，写端在 pipefail
# 下吃到 Broken pipe，本该通过的断言被判成失败；机器负载越高越容易出现（2026-12-04 test-gate-report
# 19 处、2026-12-07 v1.0.28 全量回归里三个锁测试同时变红，两次实锤）。写法：前面各段先进命令替换，
# 读完再喂给 grep -q，本文件与各测试里已全部改成这种写法。判据是词法的：同一行里 echo/printf 之后
# 出现单竖线，其后出现带 -q 的 grep。盲区：跨行的管道；夹具正文里的写法同样要守。
early_exit_grep_hits() {  # $1=测试文件；输出命中行（行号:内容）
  # 竖线之后只许再出现同一管道的后续各段（中间不能有 ; 或 &），所以同一行里后面的其他断言不算。
  grep -nE '(echo|printf)[^;&|]*\|([^;&|]*\|)*[^;&|]*grep[^|;&]*-q' "$1" 2>/dev/null
}
# 夹具用变量拼出来：本文件里不出现字面的违规写法，免得守门扫到自己。
SB4="$(mktemp -d "${TMPDIR:-/tmp}/swarm-runner-sb4.XXXXXX")"
w1=echo; w2=printf; q1='grep -q'
{
  printf '%s "$out" | %s "x"\n' "$w1" "$q1"                                   # 1 竞态写法
  printf '%s "x" <<< "$(%s "$out")"\n' "$q1" "$w1"                             # 2 here-string：不算
  printf '%s "%s" "$out" | grep -F "y" | %s "z"\n' "$w2" '%s\n' "$q1"          # 3 多段、末段带 -q：竞态写法
  printf '%s "$out" | grep -c "x"\n' "$w1"                                     # 4 grep -c 读到末尾：不算
  printf 'ok "态1 %s 命中"\n' "$q1"                                             # 5 只出现在字符串里：不算
} > "$SB4/fixture.sh"
fx4="$(early_exit_grep_hits "$SB4/fixture.sh" | cut -d: -f1 | tr '\n' ' ')"
[[ "$fx4" == "1 3 " ]] && ok "词法门认得出「内建输出直接喂给带 -q 的 grep」的写法，here-string、grep -c 与只出现在字符串里的不误报" \
  || bad "词法门判别错了（应为第 1、3 行）: ${fx4:-无命中}"
real4="$(for f in "$BASE"/tests/test-*.sh "$BASE"/tests/scripts/test-*.sh "$BASE"/tests/e2e/*.sh; do early_exit_grep_hits "$f" | sed "s|^|$(basename "$f"):|"; done)"
if [[ -z "$real4" ]]; then
  ok "测试里没有把内建输出直接喂给带 -q 的 grep 的断言"
else
  bad "内建输出直接喂给带 -q 的 grep（改成 here-string）: $(printf '%s' "$real4" | tr '\n' ';')"
fi
rm -rf "$SB4"

echo "PASS test-runner-contract ($pass ok, $fail fail)"
[[ "$fail" -eq 0 ]]
