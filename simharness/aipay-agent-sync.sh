#!/bin/bash
# aipay-agent-sync.sh — 把 overlay 的 hermes-agent 侧 patch 部署到**实际运行**的 agent 运行时
#
# 为什么需要：`npm run inject` 只把 patch 打进入仓构建用的
#   upstream/hermes-agent（workspace 树），而推演实例执行的是
#   HERMES_BIN=~/.hermes/hermes-agent/venv/bin/hermes（安装树）。
#   两棵树互不相干，故 agent 侧 patch 长期对推演无效（09-23 实锤：安装树
#   HERMES_CUSTOM 标记数为 0，372 的 tick socket 短路径回落从未生效）。
#
# 安全边界：安装树可能带着使用者在跑的本地改动。本脚本
#   - 只按 patch 自身涉及的文件路径作业，绝不整树 checkout / reset；
#   - 已应用（--reverse --check 通过）→ 幂等跳过；
#   - 不能干净应用 → 记为冲突、不强行 apply、不改任何文件，末尾非零退出交人裁决。
#
# 为什么不"全量同步所有 agent patch"：这些 patch 是照着旧上游写的，而安装树会随
#   `hermes update` 前进（现 v0.21.4）。上下文恰好还能对上的旧 patch 未必仍必要
#   （如 178 补的 kanban CLI 动词，现上游已自带），盲套可能重复注入或改坏语义。
#   故改为**显式点名**：默认只部署推演实需且已核过的一项，其余逐条评估后再加。
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# V1（aipay-lib.sh）退役后自包含：PATCHDIR/PATH 原由 aipay-lib 提供，此处内联。
# PATCHDIR 取**本树**（worktree 检出各自生效）的 patches 目录。
OVERLAY_ROOT="${MX_OVERLAY_ROOT:-$(cd "$SCRIPT_DIR/../overlay" 2>/dev/null && pwd || echo "$SCRIPT_DIR/..")}"
PATCHDIR="$OVERLAY_ROOT/patches"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

AGENT_TREE="${HERMES_AGENT_TREE:-$HOME/.hermes/hermes-agent}"
# 与 inject.mjs 的路由规则保持一致（scripts/inject.mjs 的 HERMES_AGENT_PATCH_PREFIXES
# 是路由前缀的单一事实源，此为 shell 侧镜像——改任一侧必须同步另一侧，否则 patch 会被
# 静默跳过：候选 0 exit 0 无告警）。两侧集合相等由守门测试
# custom/server/__tests__/ensure-injected-delta-guard.test.ts 双向断言，增删不同步即红。
# 当前全集：
#   hermes_cli/ plugins/ agent/ apps/ assets/ acp_ gateway/ tests/gateway/
#   tests/hermes_cli/ optional-mcps/ optional-skills/ tools/ tests/tools/ tests/agent/ model_tools.py toolsets.py tests/home_io_guard.py
AGENT_PREFIXES='^(hermes_cli/|plugins/|agent/|apps/|assets/|acp_|gateway/|tests/gateway/|tests/hermes_cli/|optional-mcps/|optional-skills/|tools/|tests/tools/|tests/agent/|hermes_state|persistence/|model_tools\.py|toolsets\.py|tests/home_io_guard\.py|approval/|tests/approval/|completion_contract\.py)'

# 要部署的 patch：位置参数优先，否则用默认清单（空格分隔，可用 AIPAY_AGENT_PATCHES 覆盖）
DEFAULT_PATCHES="372-agent-tick-socket-fallback.patch 390-agent-kanban-home-default-board.patch 391-agent-kanban-board-team-fence.patch 533-agent-gateway-capacity-storm.patch 534-agent-gateway-outbound-notice-guard.patch"
if (( $# > 0 )); then
  WANT=("$@")
else
  read -r -a WANT <<< "${AIPAY_AGENT_PATCHES:-$DEFAULT_PATCHES}"
fi

[[ -d "$AGENT_TREE/.git" ]] || { echo "✗ 不是 git 仓库：$AGENT_TREE" >&2; exit 2; }
cd "$AGENT_TREE" || exit 2

applied=0; skipped=0; conflicts=0; total=0
CONFLICT_LIST=()

for p in "${WANT[@]}"; do
  [[ -n "$p" ]] || continue
  [[ -f "$PATCHDIR/$p" ]] || { echo "  ! 缺 patch 文件: $p" >&2; conflicts=$((conflicts+1)); CONFLICT_LIST+=("$p (缺 patch 文件)"); continue; }

  # 只看第一个目标路径，判定归属（与 inject.mjs 同规则；2026-10-11 同步 diff --git
  # 行回退——594/595/596/599/600 手写补丁无 ---/+++ 头，仅靠头匹配会静默跳过）
  target=$(grep -m1 -E '^(---|\+\+\+) [ab]/' "$PATCHDIR/$p" | sed -E 's/^(---|\+\+\+) [ab]\///; s/[[:space:]].*$//')
  if [[ -z "$target" ]]; then
    target=$(grep -m1 -E '^diff --git a/' "$PATCHDIR/$p" | sed -E 's/^diff --git a\///; s/ b\/.*$//')
  fi
  if ! printf '%s' "$target" | grep -qE "$AGENT_PREFIXES"; then
    continue                                   # 属 hermes-studio，由 npm run inject 负责
  fi
  total=$((total+1))

  if git apply --reverse --check "$PATCHDIR/$p" >/dev/null 2>&1; then
    skipped=$((skipped+1)); continue                       # 已在位，幂等
  fi
  if git apply --check "$PATCHDIR/$p" >/dev/null 2>&1; then
    if git apply --whitespace=nowarn "$PATCHDIR/$p" >/dev/null 2>&1; then
      applied=$((applied+1)); echo "  ✓ 已部署 $p"
    else
      conflicts=$((conflicts+1)); CONFLICT_LIST+=("$p (apply 失败)")
    fi
  else
    conflicts=$((conflicts+1)); CONFLICT_LIST+=("$p (与本地改动冲突)")
  fi
done

# ── 环境工作区漂移修复（点名清单，2026-09-30 run5 实锤）────────
# HERMES_HOME/installs/<hash>/environments/<env>/workspace 是 agent 运行时的
# **快照副本**（各自带 venv，kanban worker 在其内跑 cli_single_query）。上游
# `hermes update` 只推进 ~/.hermes/hermes-agent，环境快照不会跟着走——run5 实锤：
# 8e7dd4ef/3cb43390 两个环境的 tools/kanban_tools.py 缺 register_current_worker_from_env，
# 而其 hermes_cli/cli_single_query.py 已带该 import → worker 启动即 ImportError →
# dispatcher 连败 2 次自动熔断执行卡（T-103/104/105/107 同源崩）。
# 修法=点名补齐缺失符号（只插入缺失函数块，不动环境本地改动如 3cb43390 的
# workspace_kind 形参微调；改前先存 .bak）。判定点名：import 在而 def 缺=漂移。
env_fix_fn="register_current_worker_from_env"
env_block=$(awk "/^def ${env_fix_fn}\(/{f=1} f && /^def / && !/^def ${env_fix_fn}\(/{exit} f{print}" \
  "$AGENT_TREE/tools/kanban_tools.py" 2>/dev/null || true)
env_fixed=0; env_scan=0
if [[ -n "$env_block" && -n "${HERMES_HOME:-}" && -d "${HERMES_HOME}/installs" ]]; then
  for wk in "$HERMES_HOME"/installs/*/environments/*/workspace; do
    kt="$wk/tools/kanban_tools.py"; sq="$wk/hermes_cli/cli_single_query.py"
    [[ -f "$kt" && -f "$sq" ]] || continue
    env_scan=$((env_scan+1))
    grep -q "from tools.kanban_tools import ${env_fix_fn}" "$sq" 2>/dev/null || continue
    grep -q "def ${env_fix_fn}(" "$kt" 2>/dev/null && continue
    bak="$kt.bak.$(date +%s)"
    cp "$kt" "$bak"
    printf '\n\n%s\n' "$env_block" >> "$kt"
    python3 -c "import ast,sys; ast.parse(open(sys.argv[1]).read())" "$kt" 2>/dev/null \
      && { rm -f "$bak"; env_fixed=$((env_fixed+1)); echo "  ✓ 环境工作区补齐 ${env_fix_fn}：${wk#"$HERMES_HOME"/}" ; } \
      || { mv "$bak" "$kt" 2>/dev/null; echo "  ✗ 补齐后语法校验失败，已回滚：$kt" >&2; }
  done
fi
echo "环境工作区漂移：扫描 ${env_scan} ｜ 补齐 ${env_fixed}（点名 ${env_fix_fn}）"

echo "────────────────────────────────────────────"
echo "agent 运行时 patch：候选 $total ｜ 新部署 $applied ｜ 已在位 $skipped ｜ 冲突 $conflicts"
if (( conflicts > 0 )); then
  for c in "${CONFLICT_LIST[@]}"; do echo "  ✗ $c"; done
  echo "未强行应用任何冲突 patch，安装树保持原样。请人工处置后重跑。"
  exit 1
fi
if (( applied > 0 )); then
  echo "提示：已改运行时代码，需重启各 profile gateway 才生效。"
fi
