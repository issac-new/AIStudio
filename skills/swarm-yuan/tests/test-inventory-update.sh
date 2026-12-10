#!/usr/bin/env bash
# test-inventory-update.sh — inventory-update.sh 测试（WP-R3-5：局部清单条目更新）
set -uo pipefail
cd "$(dirname "${0}")/.." || exit 1
ROOT="$(pwd)"
SH="scripts/inventory-update.sh"
TMP="$(mktemp -d /tmp/iutest.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
FAIL=0
ok()  { echo "  ✓ $1"; }
bad() { echo "  ✗ $1" >&2; FAIL=1; }

# 造一个 skill 骨架（含 §4/§6/§9 表格 + precheck.conf）
mkdir -p "$TMP/skill/references" "$TMP/skill/scripts" "$TMP/proj/src"
# WP-R3-5：inventory-update.sh 运行时用 dirname BASH_SOURCE 找同目录 trace-log.sh 落痕——
# 测试须模拟真实部署结构：把 inventory-update.sh + trace-log.sh 都拷到测试 skill 的 scripts/ 下。
cp "$ROOT/scripts/inventory-update.sh" "$TMP/skill/scripts/inventory-update.sh"
cp "$ROOT/assets/trace-log.sh" "$TMP/skill/scripts/trace-log.sh"
chmod +x "$TMP/skill/scripts/inventory-update.sh" "$TMP/skill/scripts/trace-log.sh"
SH="$TMP/skill/scripts/inventory-update.sh"
cat > "$TMP/skill/references/reference-manual.md" <<'RMEOF'
# reference-manual.md

## §4 组件库清单

| 维度 | 路径 | 稳定性 | 来源 | 接口/约束 |
|------|------|--------|------|-----------|
| 主组件 A | `src/a.ts` | 稳定 | 探查 | 导出 a |
| 主组件 B | `src/b.ts` | 稳定 | 探查 | 导出 b |
| 工具函数 | `src/util.ts` | 稳定 | 探查 | 导出 add |

## §6 接口清单

| 维度 | 路径 | 稳定性 | 来源 | 接口/约束 |
|------|------|--------|------|-----------|
| 主接口 | `src/api/main.ts` | 稳定 | 探查 | `GET /api/main` |

## §9 数据勾稽

| 维度 | 路径 | 稳定性 | 来源 | 接口/约束 |
|------|------|--------|------|-----------|
| 示例勾稽 | `src/service/order.ts` | 稳定 | 探查 | 订单金额 = Σ 明细 |
RMEOF
echo "PROJECT_DIR=\"$TMP/proj\"" > "$TMP/skill/scripts/precheck.conf"
RM="$TMP/skill/references/reference-manual.md"

# --- 态 1：replace 单条目，行数不变 ---
before=$(wc -l < "$RM" | tr -d ' ')
out=$(bash "$SH" "$TMP/skill" --section §4 --match "util.ts" --replace '| 工具函数 | `src/util.ts` | 禁止改 | 探查 | 导出 add，重写请走 ADR |' 2>&1); rc=$?
[[ $rc -eq 0 ]] && ok "态1 replace exit 0" || bad "态1 replace exit=$rc: $out"
after=$(wc -l < "$RM" | tr -d ' ')
[[ "$before" -eq "$after" ]] && ok "态1 replace 行数不变（${before}）" || bad "态1 行数漂移 ${before}→$after"
grep -q '禁止改' "$RM" && ok "态1 replace 生效（含禁止改）" || bad "态1 replace 未生效"

# --- 态 2：delete 单条目，行数 -1 ---
before=$(wc -l < "$RM" | tr -d ' ')
out=$(bash "$SH" "$TMP/skill" --section §4 --match "a.ts" --delete 2>&1); rc=$?
[[ $rc -eq 0 ]] && ok "态2 delete exit 0" || bad "态2 delete exit=$rc: $out"
after=$(wc -l < "$RM" | tr -d ' ')
[[ "$after" -eq $((before - 1)) ]] && ok "态2 delete 行数 -1（${before}→${after}）" || bad "态2 行数漂移 ${before}→$after"
grep -q 'src/a.ts' "$RM" && bad "态2 delete 未生效" || ok "态2 delete 生效"

# --- 态 3：append 单条目，行数 +1 ---
before=$(wc -l < "$RM" | tr -d ' ')
out=$(bash "$SH" "$TMP/skill" --section §6 --append '| 新接口 | `src/api/new.ts` | 稳定 | 探查 | `GET /api/new` |' 2>&1); rc=$?
[[ $rc -eq 0 ]] && ok "态3 append exit 0" || bad "态3 append exit=$rc: $out"
after=$(wc -l < "$RM" | tr -d ' ')
[[ "$after" -eq $((before + 1)) ]] && ok "态3 append 行数 +1（${before}→${after}）" || bad "态3 行数漂移 ${before}→$after"
grep -q 'api/new' "$RM" && ok "态3 append 生效" || bad "态3 append 未生效"

# --- 态 4：多义命中报错（不给多行执行）---
before=$(wc -l < "$RM" | tr -d ' ')
out=$(bash "$SH" "$TMP/skill" --section §4 --match "src/" --delete 2>&1); rc=$?
[[ $rc -eq 1 ]] && ok "态4 多义命中 exit 1" || bad "态4 多义命中 exit=${rc}（应 1）: $out"
grep -q '多义命中' <<< "$(echo "$out")" && ok "态4 多义命中提示" || bad "态4 缺多义提示: $out"
after=$(wc -l < "$RM" | tr -d ' ')
[[ "$before" -eq "$after" ]] && ok "态4 多义命中未改文件" || bad "态4 文件被改 ${before}→$after"

# --- 态 5：§ 段隔离（§4 改不影响 §6）---
before6=$(awk '/^## §6/,0' "$RM" | wc -l | tr -d ' ')
bash "$SH" "$TMP/skill" --section §4 --match "b.ts" --delete >/dev/null 2>&1
after6=$(awk '/^## §6/,0' "$RM" | wc -l | tr -d ' ')
[[ "${before6}" -eq "${after6}" ]] && ok "态5 § 段隔离（§6 不变）" || bad "态5 §6 被误改 ${before6}→${after6}"

# --- 态 6：非 §4/§6/§9 段拒绝 ---
out=$(bash "$SH" "$TMP/skill" --section §5 --match "x" --delete 2>&1); rc=$?
[[ $rc -eq 1 ]] && grep -q '仅支持' <<< "$(echo "$out")" && ok "态6 非 §4/§6/§9 拒绝" || bad "态6 未拒绝: exit=$rc $out"

# --- 态 7：无命中报错 ---
out=$(bash "$SH" "$TMP/skill" --section §4 --match "nonexistent" --delete 2>&1); rc=$?
[[ $rc -eq 1 ]] && grep -q '无命中' <<< "$(echo "$out")" && ok "态7 无命中报错" || bad "态7 未报错: exit=$rc $out"

# --- 态 8：新行格式校验（R39-D9：契约对齐模板两列口径——单列拒绝，两列放行）---
out=$(bash "$SH" "$TMP/skill" --section §4 --match "x" --replace "| 单列 |" 2>&1); rc=$?
[[ $rc -eq 1 ]] && grep -q '至少 2 列' <<< "$(echo "$out")" && ok "态8a 单列行拒绝" || bad "态8a 未拒绝: exit=$rc $out"
out=$(bash "$SH" "$TMP/skill" --section §4 --match "util.ts" --replace "| a.ts | 两列行（模板口径） |" 2>&1); rc=$?
[[ $rc -eq 0 ]] && ok "态8b 两列行放行（模板契约）" || bad "态8b 两列行被误拒: exit=$rc $out"

# --- 态 9：decisions.jsonl 落痕（G1 决策治理）---
[[ -f "$TMP/proj/.swarm-yuan/decisions.jsonl" ]] && ok "态9 decisions.jsonl 落盘" || bad "态9 未落盘"
grep -q 'inventory-update' "$TMP/proj/.swarm-yuan/decisions.jsonl" && ok "态9 jsonl 含 inventory-update 决策" || bad "态9 jsonl 缺决策"

# --- 态 10（批五）：落痕取 PROJECT_DIR 不执行 conf——命令替换不被 source，项目目录仍读对 ---
# 批四 D3 遗留：此前 source 整份 conf 只为读 PROJECT_DIR 一个键。两种布局各锁一遍：
# 10a 库缺席（仅 inventory-update.sh + trace-log.sh 并置）走保守文本回退；10b 生成物布局
# （scripts/ 并置 spec-first-lib.sh）走 spf_conf_val。
MK10="$TMP/marker10"
cp "$TMP/skill/references/reference-manual.md" "$TMP/rm10.bak"
# 前序态已改删 §4 的 util.ts 行——本态换一张干净的 §4 表（否则 --match 无命中，脚本走不到读 conf 那一步）
cat > "$TMP/skill/references/reference-manual.md" <<'RM10'
# reference-manual.md

## §4 组件库清单

| 路径 | 说明与约束 |
|------|------------|
| `src/util.ts` | 导出 add |
RM10
cat > "$TMP/skill/scripts/precheck.conf" <<EOF
PROJECT_DIR="$TMP/proj"  # 行内注释
BOGUS=\$(touch "$MK10")
EOF
out=$(bash "$SH" "$TMP/skill" --section §4 --match "util.ts" --replace '| 工具函数 | `src/util.ts` | 禁止改 | 探查 | 导出 add（态10a） |' 2>&1); rc=$?
[[ $rc -eq 0 ]] && ok "态10a 库缺席 exit 0" || bad "态10a exit=$rc: $out"
[[ ! -e "$MK10" ]] && ok "态10a conf 命令替换未执行（marker 不存在）" || bad "态10a conf 被 source 执行了"
before10=$(wc -l < "$TMP/proj/.swarm-yuan/decisions.jsonl" | tr -d ' ')
cp "$ROOT/assets/spec-first-lib.sh" "$TMP/skill/scripts/spec-first-lib.sh"
out=$(bash "$SH" "$TMP/skill" --section §4 --match "util.ts" --replace '| 工具函数 | `src/util.ts` | 禁止改 | 探查 | 导出 add（态10b） |' 2>&1); rc=$?
[[ $rc -eq 0 ]] && ok "态10b 生成物布局 exit 0" || bad "态10b exit=$rc: $out"
[[ ! -e "$MK10" ]] && ok "态10b conf 命令替换未执行（marker 不存在）" || bad "态10b conf 被 source 执行了"
after10=$(wc -l < "$TMP/proj/.swarm-yuan/decisions.jsonl" | tr -d ' ')
[[ "$after10" -eq $((before10 + 1)) ]] \
  && ok "态10b 决策落痕写到 conf 的 PROJECT_DIR（含行内注释的值读对）" \
  || bad "态10b 落痕行数 ${before10}→${after10}（应 +1；为 0 增长说明 PROJECT_DIR 没读对）"
rm -f "$TMP/skill/scripts/spec-first-lib.sh"
cp "$TMP/rm10.bak" "$TMP/skill/references/reference-manual.md"

# --- 态 10c（批五）：库路径非空转——覆盖层 precheck.patch.conf 的 PROJECT_DIR 胜出（五层链）---
# 10a/10b 的值在保守回退下也能读对，区分不了「走库」与「走回退」；覆盖层只有走库才读得到。
mkdir -p "$TMP/proj2"
cp "$ROOT/assets/spec-first-lib.sh" "$TMP/skill/scripts/spec-first-lib.sh"
printf 'PROJECT_DIR="%s"\n' "$TMP/proj2" > "$TMP/skill/scripts/precheck.patch.conf"
cat > "$TMP/skill/references/reference-manual.md" <<'RM10'
# reference-manual.md

## §4 组件库清单

| 路径 | 说明与约束 |
|------|------------|
| `src/util.ts` | 导出 add |
RM10
out=$(bash "$SH" "$TMP/skill" --section §4 --match "util.ts" --replace '| 工具函数 | `src/util.ts` | 禁止改 | 探查 | 导出 add（态10c） |' 2>&1); rc=$?
[[ $rc -eq 0 ]] && ok "态10c exit 0" || bad "态10c exit=$rc: $out"
[[ -f "$TMP/proj2/.swarm-yuan/decisions.jsonl" ]] \
  && ok "态10c 覆盖层 PROJECT_DIR 生效（落痕写到 proj2）" \
  || bad "态10c 覆盖层未生效（proj2 无 decisions.jsonl）"
rm -f "$TMP/skill/scripts/precheck.patch.conf" "$TMP/skill/scripts/spec-first-lib.sh"
cp "$TMP/rm10.bak" "$TMP/skill/references/reference-manual.md"
echo "PROJECT_DIR=\"$TMP/proj\"" > "$TMP/skill/scripts/precheck.conf"

[[ $FAIL -eq 0 ]] && { echo "PASS test-inventory-update"; exit 0; } || { echo "FAIL test-inventory-update" >&2; exit 1; }
