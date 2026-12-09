#!/bin/bash
# run-gates.sh — harness 守门套件入口
# 解析顺序（2026-10-05 起本地自持优先）：本仓 node_modules/vitest ＞ 借道 overlay
# node_modules。此前只借道 overlay（其 node_modules 软链 upstream，产品仓 v0.7.30
# 升级重装时 vitest 缺席，守门链断——守门依赖不得随产品仓升级漂移）。
set -euo pipefail
# 2026-11-24 事故防线：被 git 钩子调用时，环境里带 GIT_DIR 等内部变量；下面的夹具会自建
# git 仓库、改名分支、截断历史，继承这些变量后操作会落到调用方所在的真实仓库与其远端。
# 入口处一律清掉，让夹具和在普通终端里一样按工作目录自建仓库。
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_COMMON_DIR GIT_OBJECT_DIRECTORY \
  GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_QUARANTINE_PATH GIT_INDEX_VERSION \
  GIT_NAMESPACE GIT_CEILING_DIRECTORIES GIT_DISCOVERY_ACROSS_FILESYSTEM
# N39-20（2026-12-09）：配置类变量同样由外层 git 传给钩子子进程——推送命令行上的 -c 会经
# GIT_CONFIG_PARAMETERS 进来，空前缀 insteadOf 把夹具的本地路径远端改写成 https 而失败
# （2026-12-08 对照复现实锤）。GLOBAL/SYSTEM/NOSYSTEM 同属会改 git 行为的配置通道。
unset GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT GIT_CONFIG_GLOBAL GIT_CONFIG_SYSTEM GIT_CONFIG_NOSYSTEM
# KEY_n 是编号变量（每个命令行 -c 一条），数量不定，按 env 扫描动态清。
_unset_keys="$(env | sed -n 's/^\(GIT_CONFIG_KEY_[0-9][0-9]*\)=.*/\1/p')"
if [ -n "$_unset_keys" ]; then unset $_unset_keys; fi
HERE="$(cd "$(dirname "$0")/.." && pwd)"
# sh 守门先跑（2026-10-10 起：此前 sh 守门无聚合入口从未被自动执行，run12 源层
# HARD=0 在 F1-F18/V8.5 轮回潮 167 处即此缺口——守门不跑等于没有守门）。
# 2026-10-14 起 tests/ 根的 *.test.sh 同入聚合（isolation-boundary/multi-owner-
# stall/nudge-branch-intel 落地时只手动跑过，无自动入口=守门形同虚设的同型缺口）。
# 2026-10-16 并行化：串行全量 sh 守门 ~76s（multi-owner-stall 单文件 40s 大头是
# 16s 硬窗×用例），与 prelaunch 其它项叠加总链 >120s 会被外层工具超时杀中途留孤儿
# ——曾误诊为"看板查询间歇挂死"，实测 29 板全 <6s 零失败，真因=超时杀+孤儿堆积假象。
# 各测试用独立 mktemp CTRL 目录互不共享状态，并行安全；聚合退出码=任一失败即非零。
_pids=(); _names=()
for t in "$HERE"/mux/tests/*.test.sh "$HERE"/tests/*.test.sh; do
  bash "$t" &
  _pids+=($!); _names+=("$t")
done
_gate_rc=0
for _i in "${!_pids[@]}"; do
  wait "${_pids[$_i]}" || { echo "FAIL(sh) ${_names[$_i]}"; _gate_rc=1; }
done
[ "$_gate_rc" -eq 0 ] || exit "$_gate_rc"
# fixtures 防污染（run15 前置 P3-8）：vitest 会回写 fixtures 的时间戳/路径（run14 复盘
# 实锤两次提交污染），退出时一律还原已跟踪 fixtures——测试自身不依赖运行期回写。
restore_fixtures() { git -C "$HERE" checkout -- tests/fixtures/ 2>/dev/null || true; }
trap restore_fixtures EXIT
if [ -x "$HERE/node_modules/.bin/vitest" ]; then
  # 2026-10-16：vitest 偶发 [vitest-worker] Timeout calling "onTaskUpdate"——RPC 通信
  # 抖动（机器负载高时 3 跑中 2 次），180/180 全过但 rc=1 假红，prelaunch ① 被假红
  # 拦过两次。判据=测试全过（无 FAIL 行）且唯一错误是 worker RPC 超时→重跑一次；
  # 重跑仍红=真问题放行失败。禁无脑 retry（那会掩盖真失败）。
  # N39-18（2026-12-09）：赋值后必须挂 || 捕获退出码——set -e 下命令替换返回非 0 会让脚本
  # 在打印前当场退出，vitest 的完整输出全被吞、重跑分支不可达（2026-12-08 三次推送被拦
  # 后无法定位失败用例的直接原因）。|| 形式拿同一退出码且不触发 errexit。
  _vt_rc=0
  _vt_out="$( "$HERE/node_modules/.bin/vitest" run --root "$HERE" "$@" 2>&1 )" || _vt_rc=$?
  if [ "$_vt_rc" -ne 0 ] && ! grep -qE '(^| )FAIL |✗ |failed \(' <<< "$(printf '%s' "$_vt_out")" \
     && grep -q 'Timeout calling' <<< "$(printf '%s' "$_vt_out")" \
     && grep -qE 'Tests +[0-9]+ passed' <<< "$(printf '%s' "$_vt_out")"; then
    echo "[gates] vitest worker RPC 超时但测试全过——重跑一次（区分基础设施抖动与真失败）"
    _vt_rc=0
    _vt_out="$( "$HERE/node_modules/.bin/vitest" run --root "$HERE" "$@" 2>&1 )" || _vt_rc=$?
  fi
  printf '%s\n' "$_vt_out"
  exit $_vt_rc
fi
# 单仓整合（2026-10-24）起回落解析序与 harness-gate-integrity.test.ts 同源：
# env MX_OVERLAY_ROOT ＞ 仓根（patches/+runtime/ 在位即认）＞ 旧 overlay 位兜底。
# 旧版裸 `cd "$MX_OVERLAY_ROOT"`：单仓下 $HERE/../overlay 不存在 → 空串 cd 在
# set -e 下静默退 1——sh 段全过、vitest 段零输出即此形（run23 前置 ① 红真因）。
_ovr="${MX_OVERLAY_ROOT:-}"
if [ -z "$_ovr" ]; then
  if [ -d "$HERE/../patches" ] && [ -d "$HERE/../runtime" ]; then
    _ovr="$(cd "$HERE/.." && pwd)"
  elif [ -d "$HERE/../overlay" ]; then
    _ovr="$(cd "$HERE/../overlay" && pwd)"
  fi
fi
if [ -n "$_ovr" ] && [ -x "$_ovr/node_modules/.bin/vitest" ]; then
  exec "$_ovr/node_modules/.bin/vitest" run --root "$HERE" "$@"
fi
# bash 3.2 兼容（run23 挂账批实测）：$_ovr 后跟全角括号时，3.2 在 C locale 把高位
# 字节并进变量名解析 → set -u 报 _ovr…: unbound variable 杀脚本（worktree 无
# node_modules 走到本分支即触发）。裸变量一律 ${_ovr} 花括号护名。
echo "run-gates: 本仓 node_modules/vitest 缺席且产品根（${_ovr}）无可执行 vitest——cd simharness && npm install 后重跑"
exit 1
