#!/bin/bash
# isolation-boundary.test.sh — 推演/产品隔离边界守门（隔离轮 2026-10-03 立线）
# 三断言（违一即 FAIL，防止边界随时间回蚀）：
#   ①产品零反向依赖：overlay 的运行时代码（custom/、patches/）不得引用 harness
#     （simharness、scripts/aipay）——注释/文档行豁免（溯源注释允许，运行时依赖禁止）。
#   ②harness 对产品仓只读消费：所有 $OVERLAY_ROOT 引用点必须落在白名单
#     （patches/ 读取、deploy-agent-runtime.mjs 调用、custom/ 只读探针、package.json 探测）。
#   ③harness 不写产品/上游树：写原语（rm/mv/cp/rsync/重定向/git 写操作）目标
#     不得为 $OVERLAY_ROOT 或 upstream 树。
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
# 产品树根解析（2026-12-08 复活批）：优先 MX_OVERLAY_ROOT，否则取本仓根（$HERE/..）。
# 旧口径 ../overlay 在单仓布局下不存在，取值变空串、grep 零匹配照常通过（守门空转）；
# 与 run-gates.sh 的解析序同源，并用 patches+runtime 在位校验兜底——解析失败即红，不静默放行。
OVERLAY="${MX_OVERLAY_ROOT:-$(cd "$HERE/.." && pwd)}"
if [[ ! -d "$OVERLAY/patches" || ! -d "$OVERLAY/runtime" ]]; then
  echo "FAIL 0 产品树根解析失败：${OVERLAY}（缺 patches/ 或 runtime/，设 MX_OVERLAY_ROOT 指正）"
  exit 1
fi
fails=0

# ── ① 产品零反向依赖 ──
# 受控豁免（2026-10-21）：custom/server/simcenter/sim-launch.ts 是产品侧「受控 harness
# 启动器」（overlay 7dc600ad，方案=overlay docs/superpowers/specs/2026-10-20-ia-daily-
# sim-separation-and-ux-cleanup.md）——SIM_HARNESS_LAUNCH=1 显式开关（fail-closed）
# + super_admin + 固定脚本 aipay-scenario.sh + 单进程 + 驱动锁防双开。这是产品→harness
# 的显式受控调用面，非无意识运行时依赖；与 ② 的 qgate 只读白名单同构：
# 边界豁免必须带出处，续增须附决策记录（本仓 specs/2026-10-21-isolation-whitelist-
# sim-launch.md）。
# 受控豁免续增（2026-12-08 复活批，出处=2026-11-21 立法与 P1-P4 路线图 spec
# 2026-11-21-sim-product-absorption-roadmap，本批规格 2026-12-08-dormant-guards-revive）：
#   - custom/server/simrun/supervisor.ts：spawnDriver 受控驱动面（P2/P3 产品化，
#     产品端点 start→直 spawn aipay-scenario.sh）；
#   - custom/server/controllers/sim/：场景库/拍摄位只读 REST 投影（P1-P3），默认路径
#     指 simharness 随仓数据、缺席走 fail-soft 空态；
#   - custom/server/harness/rsi-lifecycle.ts：生命周期审计矩阵的 anchor 展示字符串
#     （面板元数据，非运行时依赖）；
#   - custom/test/：Vitest 测试定位设施（simharness-root.ts 自述「只服务 Vitest，
#     不在生产代码引用」），非产品运行时代码。
bad=$(grep -rn "simharness\|scripts/aipay" "$OVERLAY/custom" "$OVERLAY/patches" 2>/dev/null \
  | grep -vE '^\s*[^:]+:[0-9]+:\s*(\+?(//|/\*|\*|<!--|#))' | grep -vE '\.(md|test)\.' \
  | grep -vE 'custom/server/simcenter/sim-launch\.ts' \
  | grep -vE 'custom/server/simrun/supervisor\.ts' \
  | grep -vE 'custom/server/controllers/sim/' \
  | grep -vE 'custom/server/harness/rsi-lifecycle\.ts' \
  | grep -vE 'custom/test/' | head -5 || true)
if [[ -n "$bad" ]]; then
  echo "FAIL ① 产品运行时代码反向引用 harness："; echo "$bad"; fails=1
else
  echo "PASS ① 产品零反向依赖（custom/patches 运行时零引用）"
fi

# ── ② harness 消费白名单 ──
# 白名单=只读消费面（run13 复盘补：custom/qgate 只读 CLI 执行〔release-report 证据〕、
# runtime/plugins 只读配置读取〔style-charter〕——均为 harness→产品只读方向，非反向依赖；
# 2026-11-01 补 runtime/hermes_cli：721 建卡幂等两文件定点补位读 runtime 模板，
# 只写 SIM 快照不写产品仓；2026-11-26 补 archive：pristine 基线导出读 HEAD 子树
# 〔spec 2026-11-26-run32-plan-sync 决策 2——git archive 只读不写仓，产物落 SIM_ROOT/var〕；
# 同日 runtime 消费面收窄为前缀：runtime 覆盖层消费本就整层（deploy-agent-runtime
# --runtime 整层部署），pristine 跳过判定与漂移自愈同源读 runtime/$tf 模板，
# 窄条目（plugins/hermes_cli 字面）罩不住通配形态）
wl='patches|deploy-agent-runtime\.mjs|custom/client|custom/server|custom/qgate|runtime/|package\.json|\.overlay-injected|rev-parse|archive'
bad2=$(grep -rn 'OVERLAY_ROOT' "$HERE"/*.sh "$HERE"/mux/*.sh 2>/dev/null \
  | grep -vE "^\S+:\s*#" \
  | grep '\$OVERLAY_ROOT' | grep -vE "$wl" | head -5 || true)
if [[ -n "$bad2" ]]; then
  echo "FAIL ② harness 存在白名单外的产品仓引用："; echo "$bad2"; fails=1
else
  echo "PASS ② harness 对产品仓只读消费（引用全落白名单）"
fi

# ── ③ 不写产品/上游树 ──
# 只读动词豁免含 archive（2026-11-26）：git archive 只读对象库写 stdout（pristine 基线
# 导出，spec 2026-11-26-run32-plan-sync 决策 2），不属写原语。
bad3=$(grep -rnE '(rm |mv |cp |rsync |tee |git -C )[^#]*\$(OVERLAY_ROOT|NCWK_ROOT)/?(upstream)?' \
  "$HERE"/*.sh "$HERE"/mux/*.sh 2>/dev/null \
  | grep -vE '^\S+:\s*#|git -C [^#]*\b(rev-parse|log|status|diff|ls-files|grep|show|archive)\b|read-only|只读' | head -5 || true)
if [[ -n "$bad3" ]]; then
  echo "FAIL ③ harness 写原语指向产品/上游树："; echo "$bad3"; fails=1
else
  echo "PASS ③ harness 零写原语指向产品/上游树"
fi

[[ $fails = 0 ]] && echo "== 隔离边界三断言全过 ==" || exit 1
