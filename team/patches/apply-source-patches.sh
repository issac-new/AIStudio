#!/usr/bin/env bash
# apply-source-patches.sh — idempotent re-application of all hermes-agent
# source patches after `hermes update`. Called by .git/hooks/post-merge and
# safe to run manually any time.
#
# Each patch: check signature → skip if present, else git apply (fallback --3way).
set -uo pipefail

REPO=/.hermes/hermes-agent
PATCHES=/.hermes/patches
LOG=/.hermes/logs/apply-source-patches.log
mkdir -p "$(dirname "$LOG")"
cd "$REPO" || { log "FATAL: cannot cd $REPO"; exit 1; }

# 2026-10-16 (<card-id> 家族)：python 解释器三级解析。历史上 gate 硬编码
# $REPO/venv/bin/python，而 hermes update 半途中断会清空 venv/（10-15 与 10-16
# 两次实测：venv 只剩空 lib/），gate 把「python 不存在导致的执行失败」误报成
# 「文件 does not compile」，10 个文件全是假阳性。解析序：
#   1) venv/bin/python 存在且可跑 → 用（正常态）
#   2) tools 下完整工具链 python（glob 避开字面星号幽灵目录）
#   3) PATH 里任意 python3
PY_RUNTIME=""
for _cand in "$REPO/venv/bin/python"; do
  [ -x "$_cand" ] && "$_cand" -c "" 2>/dev/null && PY_RUNTIME="$_cand" && break
done
if [ -z "$PY_RUNTIME" ]; then
  for _cand in /.hermes/tools/python-3.[0-9]*+2[0-9]*/bin/python3; do
    [ -x "$_cand" ] && "$_cand" -c "" 2>/dev/null && PY_RUNTIME="$_cand" && break
  done
fi
[ -z "$PY_RUNTIME" ] && PY_RUNTIME="$(command -v python3 || echo /usr/bin/python3)"

log() { echo "$(date '+%F %T') $*" | tee -a "$LOG"; }

# >>> swarm:tree-write-gate >>> (<card-id>, 2026-10-03)
# 五波旧基线覆写事故的根治门：本脚本把 patch 回放到主树前必须 (1) 拿树写互斥锁
# （kanban dispatcher spawn 前会发现锁被持有并延迟 spawn），(2) 逐文件校验基线——
# 树文件相对 HEAD 有本地改动（=管线缓存基线过期）即跳过该 patch 并留冲突报告转人工，
# 绝不覆写（fail-closed）。背景：2026-10-03 五波 .bak.<millis> 旧基线覆写，
# 每波 ~14-15 文件、窗口内 spawn 的 worker 全部 ImportError 秒崩。
GATE_LIB=/.hermes/patches/lib/tree_write_gate.sh
if [ -f "$GATE_LIB" ]; then
  # shellcheck disable=SC1090
  source "$GATE_LIB"
  TREE_WRITE_LOCKED=0
  gate_take_lock "$REPO" || { log "SKIP run: tree write lock held ($(cat "$REPO/.write-lock/holder" 2>/dev/null | tr '\n' ' ')) — another pipeline is writing the tree"; exit 0; }
  TREE_WRITE_LOCKED=1
else
  log "WARN: $GATE_LIB missing — running WITHOUT baseline gate (legacy behavior)"
fi
# run-local 合法脏集（2026-10-04 gatefix）：本 run 内已由前序补丁 git apply
# 改写（pre-image 经 git apply 验证）或已 PRESENT（post-image 字节验证）的
# 文件。门禁只防 rogue 旧基线覆写，不防自家管线叠层——否则干净新基线上
# create-hunk 补丁恒拒（新文件不在 HEAD）、后序补丁撞前序目标也恒拒。
_GATE_TOUCHED=" "

_gate_note_touched() { # $1 = patch file
  local f
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    case "$_GATE_TOUCHED" in *" $f "*) ;; *) _GATE_TOUCHED="$_GATE_TOUCHED$f " ;; esac
  done < <(git apply --numstat "$1" 2>/dev/null | awk '$3 {print $3}')
}

gate_maybe_check_baseline() { # $1 = patch file
  # 门库缺失 = 旧行为（不做基线检查）
  [ -f "$GATE_LIB" ] || return 0
  # 受影响文件清单，两类豁免：
  #   1) create-mode 目标：无基线可对账，存在性由循环内 orphan-clear 的
  #      字节级 reverse-check 无损处理，进门禁只会恒拒；
  #   2) 本 run 前序补丁已改写的文件：合法叠层，非 rogue 脏。
  local files="" f created
  created=$(git apply --summary "$1" 2>/dev/null | sed -n 's/^ create mode [0-9]* //p' | tr '\n' ' ')
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    case " $created " in *" $f "*) continue ;; esac
    case "$_GATE_TOUCHED" in *" $f "*) continue ;; esac
    files="$files$f "
  done < <(git apply --numstat "$1" 2>/dev/null | awk '$3 {print $3}')
  [ -n "$files" ] || return 0
  # shellcheck disable=SC2086
  local report
  if ! report=$(gate_check_all "$REPO" $files 2>&1); then
    # 树上有本地改动 = 管线缓存基线过期：绝不覆写，冲突报告转人工。
    # 混入 stdout 日志流，与既有 CONFLICT 处置同通道。
    TREE_CONFLICTED=1
    log "CONFLICT-BASELINE $1 — tree files differ from HEAD; refusing replay (fail-closed). Report:"
    echo "$report" | while IFS= read -r line; do log "  $line"; done
    return 1
  fi
  return 0
}
# <<< swarm:tree-write-gate <<<

# >>> swarm:skills-guard-v2 >>> (Fix-2, 2026-09-08, task <card-id>)
# Counter-reconciliation around bundled-skills patch replay. In the 09-08
# incident the bundled patch replayed while the repo tree was mid-autostash
# (emptied via the shared-layer symlinks) and nobody compared counts before
# vs after. Guard semantics live in ~/.hermes/shared/skills-count-guard.sh.
# Usage: guard_snapshot_and_check <label> runs replay-body; if the SKILL.md
# count drops or empty shells appear, we try restoring repo-tree skills from
# the parked autostash / stash backups and alarm loudly.
GUARD=/.hermes/shared/skills-count-guard.sh
guard_before() { [ -x "$GUARD" ] && "$GUARD" snapshot || echo 0; }
guard_check() { # $1=before $2=label
  local before="$1" after rc msg restored=0
  after=$("$GUARD" snapshot)
  msg=$(bash "$GUARD" check "$before" "$after")
  rc=$?
  if [ "$rc" -ne 0 ]; then
    log "SKILLS-GUARD rc=$rc after $2: $(echo "$msg" | head -2 | tr '\n' ' ')"
    # Try restoring repo-tree skills from parked autostash / stash backups
    # (the 09-08 data source). Best-effort: re-check after restore; alarm
    # regardless so a human always sees this.
    local stash_tar
    stash_tar=$(ls -t "$PATCHES"/stash-backup-*/[0-9]*-untracked.tar 2>/dev/null | head -1)
    if [ -n "$stash_tar" ]; then
      log "SKILLS-GUARD attempting restore from $stash_tar (skills/ entries only)"
      tar tzf "$stash_tar" 2>/dev/null | grep '^skills/' > "$PATCHES/.skills-restore-list.tmp"
      if [ -s "$PATCHES/.skills-restore-list.tmp" ]; then
        tar xzf "$stash_tar" -C "$REPO" -T "$PATCHES/.skills-restore-list.tmp" 2>>"$LOG" \
          && restored=1 && log "SKILLS-GUARD restore applied from autostash backup"
      fi
      rm -f "$PATCHES/.skills-restore-list.tmp"
    fi
    after=$("$GUARD" snapshot)
    local msg2 rc2
    msg2=$(bash "$GUARD" check "$before" "$after"); rc2=$?
    if [ "$rc2" -ne 0 ]; then
      log "SKILLS-GUARD STILL DAMAGED after restore (before=$before after=$after) — MANUAL REVIEW NEEDED (empty-shell list in guard output above)"
    else
      log "SKILLS-GUARD recovered after autostash restore (count back to $after)"
    fi
    if [ "$restored" = "1" ]; then
      log "SKILLS-GUARD restored files are untracked — review \`git -C $REPO status --short -- skills/\` and commit or re-park as appropriate"
    fi
  else
    log "skills-guard ok after $2: $before -> $after"
  fi
}
# <<< swarm:skills-guard-v2 <<<

# patch filenames — presence detection is done via `git apply --reverse --check`
# (byte-level), so no per-patch signature strings are needed.
# 2026-09-05 regeneration after upstream #102117 god-file decomposition:
# bigmodel-401 -> folded into provider-identity-rewrite; npm-loglevel ->
# folded into main-local (moved to main_tui_launch.py); kanban-domain-isolation
# -> folded into kanban-local (files shared with guardrail/worktree-default).
SPECS=(
  # 2026-10-27 empty-stream root fix: dispatcher policies carry a foreign provider
  # slug; the worker home resolves api_mode by exact-URL custom_providers match, or
  # a Responses route falls to chat_completions (404-in-200 empty stream).
  # v2 same day: the managed-worker child reaches the ladder with NO base_url (the
  # launch override drops route-bound keys for a provider pick) — the exact-URL rule
  # never fires and _routed_client_kwargs resolves the URL only AFTER the ladder
  # pinned the wrong wire. Empty-URL twin: the named custom entry IS the route
  # identity, its declared api_mode + base_url are adopted; _build_client gets the
  # adopted URL (anthropic wire has no routed-endpoint fallback).
  # NOTE: the SERVING tree is installs/<hash>/environments/<hash>/workspace (the
  # gateway + managed children import from there via the editable finder) — cp the
  # patched file over after regenerating, or the fix never runs:
  #   cp agent/agent_init.py <workspace>/agent/agent_init.py
  # Regenerate:
  #   git diff HEAD -- agent/agent_init.py
  # RETIRED 2026-12-03 (v0.23.6 升级预演): 两块内容（per-model 工具覆盖＋apimode route declare）
  # 均由 AIStudio 仓内部署覆盖层（补丁 408 等, --force 送达）承载, D4 重叠以仓内为准。
  # "hermes-agent-init-apimode-route-declare.patch"
  "hermes-skill-contract-gate.patch"          # skill create 门（HERMES_SKILL_CONTRACT_GATE=1 启用，默认 off，fail-open；<card-id> 复盘修正）
  "hermes-skill-contract-gate-bridge.patch"   # 同上：bridge 模块本体
  # 2026-11-21 根治（卡 <card-id>）：MCP 工具准入 schema gate 接线。此前只活在
  # worktree（从未入 SPECS），11-20 update 冲掉后连续 13 夜 rc2 无人知。本补丁
  # = tools/mcp_tool_registration.py 的 swarm:tool_schema_gate 接线 + tools/tool_schema_gate.py 模块本体。
  "rederived-20261203/hermes-mcp-tool-schema-gate.patch"
  "rederived-20261203/hermes-mcp-stderr-pump-grandchild-exit.patch"
    # RETIRED 2026-12-03 (v0.23.6 升级预演): 上游把 weixin 平台外移为 official plugin, 树内 adapter 不存在；
    # 与 AIStudio 仓内补丁 794 同批退役。
    # "hermes-weixin-noise-shared.patch"
  "hermes-gateway-noise-filter-layer7.patch"
  "hermes-main-local.patch"
  "hermes-tui-widgets-doc.patch"
  "hermes-provider-identity-rewrite.patch"
  "hermes-tui-file-link-allowlist.patch"
  # truncated-args-repair-gate RETIRED 2026-10-09: patch was an EOF-newline
  # stub (11 lines); the repair gate landed upstream via #32086 (has_truncated_tool_args).
  "hermes-skills-sync-fence-aware.patch"
  "hermes-skills-sync-fence-aware-tests.patch"
  # 2026-10-04 <card-id>: kanban_* 工具不带 board 落 default 板报 unknown id——
  # 跨板只读 fallback（show/comment/complete 全 guards，expected_run_id 防外卡终结）
  "hermes-update-fleet-foreign-unmapped.patch"
  # 2026-10-01 stranding incident: git stash apply is not idempotent — a repair
  # actor re-applied part of the overlay mid-update, the apply refused, and the
  # failure handler _reset_hard'd the overlay away (gateway restarted unpatched).
  # Content-aware pre-flight + no-reset refusal handling. Regenerate with:
  #   git diff HEAD -- hermes_cli/update_cmd_stash.py tests/hermes_cli/test_update_autostash.py
  "hermes-update-stash-idempotent-restore.patch"
  # 2026-10-02: update_tree fixture now neutralizes retarget_to_owning_install
  # (upstream 268820136fab 09-25) — pytest on the real in-tree venv driving a tmp
  # clone was misread as a redirected install and re-exec'd out of the tests;
  # 39 update-flow tests red locally since 09-28. Same convention as
  # test_update_existing_branch_baseline.py:226. (was an uncommented SPECS
  # element logging SKIP every run — 2026-10-04 gatefix)
  "hermes-update-tests-retarget-neutralize.patch"
  "hermes-gateway-multiplex-active-primary.patch"
  # 2026-10-22 隔离：3way 重放往 gateway/control_socket.py、gateway/session_a2a.py、
  # hermes_state_local.py 写冲突标记（23:20 拍 ROLLBACK FAILED 两连）。对当前 HEAD
  # 已 CONFLICT，待重推导后重新入列。隔离期看门狗不再碰它。
  # "hermes-desktop-lineage-selfheal.patch"
  "rederived-20261203/hermes-action-gate-p1-2b.patch"
  # 2026-10-02 收编（原 untracked-only，事故复盘发现零补丁保护）:
  # matrix room-ops tools = register_tools 约定动态加载（同 a2a 先例，在用）。
  "hermes-platform-matrix-room-ops-tools.patch"
  # outbound notice guard = 模块完成 9/9 绿 + 3 接线测试 xfail(strict)（接线未落地）。
  "hermes-gateway-outbound-notice-guard.patch"
  # 2026-09-19 决策、2026-09-21 落地：bundled-skills 退役（真源 = post-merge 快照
  # manifest + skill-fence；该补丁与 fence 互删互还原是死循环根源）。漂移 5 文件
  # 已折叠进留存的补丁文件本体（.bak-20260921-pre-drift-fold 为旧版），召回可用。
  "hermes-subprocess-home-override-bridge.patch"
  # 2026-09-21: rescued a stray tracked-file edit (not in any patch) out of the
  # 09-21 autostash reconciliation — a 5-line RSV paren-URL practice note. Stray
  # edits live in patches or they die with the next stash sweep.
  "hermes-grounded-citations-rsv-note.patch"
  # 2026-09-21: absorbed from profiles/orchestrator/patches (4th patch system,
  # re-applied only by a workspace script — the 09-21 update wiped it silently;
  # hermes-update-safe flagged it). One pipeline, one truth.
  # kanban 链 2026-10-09 收敛：local/crossboard/udf/rearm 退役，内容并入
  # hermes-kanban-consolidated.patch（SPECS 末位，吞 dispatch-tree-write-gate
  # 与 oct06-drift-capture 的 kanban 领地，故必须排在它们之后）。
  # 2026-10-01: node-deps --reuse certified a torn node_modules (679/1323
  # locked homes existed without package.json; package files landed 14s AFTER
  # the receipt → an overlapped npm ci had shredded the tree), so every update
  # died at "Missing prepared esbuild dependency". The gate now requires a
  # non-empty package.json per locked home, so a torn tree self-heals instead
  # of being certified forever. workspaceTool names the repair command.
  "hermes-node-deps-torn-tree-gate.patch"
  "hermes-node-deps-torn-tree-gate-tests.patch"
  # 2026-11-27 RESTORED: the 11-09 commit-carried reanchor (<card-id>) was parked
  # by the ~11-20 hermes update (refs/hermes-update-backups/) and the 11-24 dist
  # lost the layer (user: "status bar 怎么没有了"). Rebuilt via 3way from
  # tui-ccswitch-statusbar.patch.retired-20261109 (base) + usage-colors delta
  # extracted from parked 503bf1142a9. Consolidated into ONE owner patch
  # (基座+配色收敛单链, supersedes the dual-tracked decisions/tui-usage-window-colors.patch
  # which went missing). Archived copies stay untouched.
  "tui-ccswitch-statusbar.patch"
  # 2026-10-03 (<card-id>): dispatch 侧 tree-write-gate —— update/patch 管线
  # 持 .write-lock 期间 dispatcher 延迟 spawn（防 worker 撞 mixed old/new 树
  # ImportError 秒崩，五波事故根治的 dispatcher 半边）。管线半边见
  # apply-source-patches.sh swarm:tree-write-gate 段。
  # 2026-10-01: rescued a stray tracked-file edit out of the evening audit
  # (was live only in the working tree + stuck autostashes, no patch claimed
  # it): [tool.hermes.extras-platforms] matrix extra opened to darwin so
  # mautrix[encryption] installs on macOS. Stray edits live in patches or
  # they die with the next stash sweep / reset --hard.
  "rederived-20261203/hermes-pyproject-darwin-matrix.patch"
  # 2026-10-06 update (424 commits) recovery: the 10-05 22:52 stale-actor
  # overwrite waves left the autostash holding an OLD-tree snapshot, so the
  # un-fenced October drift (no patch claimed it) survived ONLY in that stash.
  # Captured after pruning what upstream 424 had since absorbed (run_inbound
  # inline rehome -> run_inbound_media.py, capacity retry -> _queued_events,
  # node-deps torn-tree gate #128935, PLUGIN-COMPAT block already reverted)
  # and what the stale overwrite had regressed (providers list, --interpreter,
  # install_hint, utf-8-sig). Contents: hosted_rooms collab_event_id (§6-T4b),
  # matrix plugin.yaml provides_tools opt-in, memory set single-writer funnel
  # (R2), kanban HERMES_CUSTOM[v020] set-project/--reasoning/--raci/set-reasoning/
  # estimate + duration hardening, cron --base-url. Stray edits live in patches
  # or they die with the next stash sweep / reset --hard.
  # RETIRED 2026-11-03 (v0.22.6 重定基): 与 rederived-20261103 快照领地全重叠（6 文件），
  # 且 v0.22.6 上 hosted_rooms collab_event_id 已被上游吸收；其余内容（memory 单写漏斗、
  # kanban HERMES_CUSTOM、cron --base_url、plugin.yaml provides_tools）由 11-03 快照独家
  # 承载。旧版已入 archive-20261103-rebaseline/。
  # "hermes-oct06-drift-capture.patch"
  # 2026-11-29 v0.23.5 收口（AIStudio spec 2026-11-29-host-closeout-v0235）： 目标文件里落在仓内部署面的部分由仓内产物取代，只保留部署面外的部分（按 v0.23.5 重新推导）。
  # "hermes-kanban-consolidated.patch"
  "rederived-20261129/hermes-kanban-consolidated-outside.patch"
  # 2026-11-22 <card-id>（CQ16 治理，用户拍板 Phase 1）：CompletionHandoff 三支柱
  # 归一 —— complete_task 收卡时把 metadata["artifacts"] 别名映射到 canonical
  # artifacts_produced、补 findings/decisions 空骨架，并把系统补写记入
  # handoff_autofilled（CQ16 原生口径不计分）。pre-image 依赖上一条
  # hermes-kanban-consolidated（kanban_db.py）；2026-11-24 已并入 consolidated，最终树正反向 check 均过，
  # 前向重放后目标文件 md5 与落地态一致。回滚：
  #   git -C ~/.hermes/hermes-agent apply -R ~/.hermes/patches/hermes-cq16-handoff-normalize.patch
  # "hermes-cq16-handoff-normalize.patch"  # 2026-11-24 folded into hermes-kanban-consolidated.patch for idempotent reverse-check
  # 2026-11-29 v0.23.5 收口（AIStudio spec 2026-11-29-host-closeout-v0235）： RETIRED——由AIStudio 仓内补丁 823（测试随补丁入仓）取代，原文件保留。
  # "hermes-cq16-handoff-normalize-tests.patch"  # 同上：tests/test_handoff_normalize.py（新文件，12 用例含 1 条端到端收卡走查）+ tests/tools/test_kanban_tools.py 两处 exact-metadata 断言改为「原键保留 + 三支柱恒在」
  "hermes-kanban-connect-envgate.patch"  # 2026-10-23 京东融合收口：_init_if_needed env 门控重锚（原 hunk 随上游重构失锚，P6 曾 FAIL）
  # RETIRED 2026-12-03 (方案 A 收口): kanban_db.py 写闸定义已由 rederived-20261203/hermes-aistudio-agent-overlay.patch 承载（并消除尾部 pin_first/kanban_home 重复定义），原文件已归档至 patches/retired/archive-20261203-optionA/。
  # "hermes-kanban-guardrail-rearm-20261203.patch"  # 2026-12-03 v0.23.6 重放后补定义：GUARDRAIL_UDF_NAME/_GUARDRAIL_TABLES/register_write_sanction_udf/install_guardrail_triggers/_guardrail_trigger_name（kanban_db.py 尾部锚定）。.5 时代定义由 consolidated 家族携带，outside 变体丢定义致 kanban_db_connect.py:91/796 AttributeError（dispatcher 全瘫）；自 stash c25f20c3 overlay 提取，契约测试 tests/hermes_cli/test_kanban_guardrail_contract.py 5/5 过。
  "hermes-gateway-startup-restore-durable-queue.patch"  # 2026-12-03 已收消息不可因进程死亡丢失（用户判不可接受）：_startup_restore_queue 由纯内存 list 改为镜像 state/gateway-startup-restore-queue.jsonl（入队即落盘、drain 成功即删、boot 经 load_persisted_restore_queue 重载，7d GC，匿名事件按 text+chat 哈希键）。配套 weixin 适配器收件箱在插件侧（~/.hermes/plugins/weixin/adapter.py，非本管线管辖）。测试 tests/gateway/test_startup_restore_durable_queue.py 5/5。
  # 2026-12-03 13:18 曾 RETIRE（内容级判定: 83 行由 AIStudio 仓内补丁 417/741/807/793 承载，D4 仓内优先）。
  # 同日 13:45 复活改判：退役前提"覆盖层部署会送达"依赖的 AIStudio deploy 通道当日携带 .5 残留
  # （subgoal 悬空打断 weixin），且清树重放后本特性在树中实际消失（tools/kanban_tools.py 无 workspace_kind）。
  # tui-patch-watchdog 已加外来脏内容自愈（同日）：外来覆盖会被回收后重放本补丁，reverse-fail 拉锯不再成立。
  # SPECS 是 ~/.hermes 部署层的单一事实源；AIStudio 仓内版与本文本重叠时以本管线为准。
  "rederived-20261203/hermes-kanban-tool-default-dir.patch"  # 2026-11-18 kanban_create 工具层省略 workspace_kind 不再强制 worktree：传 None 给 DB 层 overlay（普通板→板管理 per-task dir，项目板→项目仓 worktree）。旧行为每张未指定卡都从板 default_workdir 大仓全量 checkout（外置盘 ~626MB/~5s/卡）。探针四绿 + reverse-check 过。
  # 2026-11-23 (<card-id>, loop 失败连续性升级卡): CQ16 三支柱的**指令面**补齐 —— 纯文本零行为变更。
  # agent/prompt_builder.py（worker 协议第 5 条）+ tools/kanban_tools_schemas.py（kanban_complete 描述 + metadata 参数）
  # 点名 artifacts_produced/findings/decisions 并写明「无内容写 [] 也算合规」。根因=worker 只写工具描述点名的键
  # （findings 79% / decisions 50% / artifacts_produced 47% / ontology_version 9%）。必须排在 default-dir 之后
  # 2026-11-24 已并入 default-dir，避免后续 hunk 破坏属主的幂等反向校验。
  # "hermes-cq16-handoff-instruction.patch"  # 2026-11-24 folded into hermes-kanban-tool-default-dir.patch for idempotent reverse-check
  # 2026-10-16: kanban 写闸 UDF 注册 — guard 触发器 (kanban_write_sanctioned) 持久
  # 在 DB 文件，UDF 须每次 conn open 时调 conn.create_function 注入。源码侧
  # 这层代码 2026-09-10 重放过一次，但被误 retire；本次实测 add back 后
  # 14 个板的 dispatcher tick 立即恢复（fanfan-pm-plan + 13 platforms）。
  # "hermes-kanban-write-guardrail-udf.patch"  # 2026-11-24 retired duplicate: registration is carried by hermes-kanban-connect-envgate.patch
  # 2026-11-20 挂载修复: 409 结构包补丁自 11-10 就存在但漏挂 SPECS(commit 4a26ed1 只落了
  # commit 轨), 重放会丢 plugin_api.py 内容; 现补挂。零文件重叠于 consolidated。
  "hermes-kanban-409-problemjson.patch"
  # worker 端 hermes_bootstrap._root + _early_recovery._project_root 读 env 优先于 __file__，
  # 让 git worktree cwd 下跑的 worker（python -m hermes_cli.main 自动 sys.path[0]=cwd）
  # 仍指向主仓 PM install state（否则 committed_venv(worktree)=None raise）。
  "hermes-worktree-worker-project-root.patch"
  # hermes-raci-column-restore.patch（2026-10-13）：raci 注入根治——kanban_create
  # --raci/raci= 全链五断点（CLI flag/parser、CLI 传递、tool 注入、schema 声明、
  # create_task 写列+Task 读回）+ kanban-write-guardrail UDF 随 stash pop 丢失的
  # 一并恢复。v020 特性被上游 424-commit 更新波冲掉后的完整重建。
  # 2026-11-29 v0.23.5 收口（AIStudio spec 2026-11-29-host-closeout-v0235）： RETIRED——由AIStudio 仓内部署面（目标文件全由仓内产物覆盖）取代，原文件保留。
  # "hermes-raci-column-restore.patch"
  # 2026-10-28 (<card-id>) 救援: 10-24-083407 update autostash 挂起 4 天未 settle，
  # 归档盘点发现 tools/approval.py 的 smart-approve-session-cache 是唯一真孤儿
  # （树上无、无 patch 认领、stash 外不可达）：smart APPROVE 后按 (session,pattern)
  # 缓存判决，省 ~4500 次/天守门微型请求；DENY/ESCALATE 不缓存；开关
  # approvals.smart_cache 默认开。孤儿改动住进 patch 才能活过下次 stash sweep。
  # 2026-11-24: also carries the previously unowned dual-sign/deferred/outcome-ledger approval blocks recovered from autostash 570c241.
  # RETIRED 2026-12-03 (v0.23.6 升级预演): 智能缓存块由仓内补丁 813 落 approval/gate.py 承载（覆盖层送达）。
  # "hermes-smart-approve-session-cache.patch"
  "hermes-gateway-followup-dreaming-deferred.patch"
  # 2026-10-16 (清零轮救援): 10-15 update 中断把整层本地 overlay 卷进 autostash，
  # orchestrator 清零轮按 skill 归档→drop 解锁 defer 后，由 update autostash apply
  # 恢复到工作树。本 patch 是恢复后全量 M 态的快照，含 G2 占位 assignee
  # 真伪校验等无单独 patch 认领的裸改动。生成时 reverse-check 已通过（幂等）。
  # 与 hermes-kanban-consolidated / raci-column-restore 有领地重叠——重放时若上游
  # 已吸收会判 PRESENT(skip)；若 CONFLICT 按 3way 保本地语义。救援存档见
  # patches/stash-backup-20261016/。
  # 2026-10-28 (<card-id> 重推导轮): 10-27 update 波后快照漂移 → 以当日终态重生成。
  # 旧 20261023 版已入 archive-20261023-rebaseline/。
  # 2026-11-03 (update 双败救援轮): 06:09/14:06 两次 update 均在 stash-reset 步死于
  # index.lock 竞态，overlay 全量困于 autostash-20261103-060917（tag
  # stash-archive-20261103-060917 + stash-backup-20261103/ 双保险）。10-26~10-31 三波
  # 修复（runaway_guard / session_rotation / session_telemetry / shutdown_watchdog /
  # board_team_keys / kanban_gates / tool_schema_gate 等 24 create + 19 tracked 残差）
  # 从未折叠进任何 patch。本版改用残差法生成：一次性 worktree @bf0203a 先放 31 个
  # 个别补丁，快照只收无主残差——31+snapshot == stash 逐字节复刻（RC1/RC2/RC3 全零，
  # 含 create-hunk 认证），与个别补丁零领地重叠。desktop-lineage-selfheal 已被上游
  # 吸收（bf0203a 原生含 session_a2a / control_socket / hermes_state_local），保持
  # 注释退役。旧 20261028 版已入 archive-20261103-rebaseline/。
  # 2026-11-29 v0.23.5 收口（AIStudio spec 2026-11-29-host-closeout-v0235）： 目标文件里落在仓内部署面的部分由仓内产物取代，只保留部署面外的部分（按 v0.23.5 重新推导）。
  # "rederived-20261103/hermes-local-overlay-20261103.patch"
  "rederived-20261129/hermes-local-overlay-20261103-outside.patch"
  # 2026-11-03 (双败救援防线固化): update 的 git 阶段前 bootout 树治愈型 watchdog
  # （tui-patch-watchdog / thread-sentinel），atexit 一切退出路径恢复；测试沙箱 home
  # 无脚本自动跳过。配套：tree-strike-sentinel 已根修 GIT_OPTIONAL_LOCKS=0（保留观察
  # 不抢锁）、thread-sentinel 加三信号 update 守卫、本脚本尾部兜底 start（覆盖 SIGKILL
  # 悬挂）。重导出：git diff HEAD -- hermes_cli/update_cmd.py
  "hermes-update-tree-quiesce-hook.patch"
  # 2026-11-05 (网关重启风暴根治, 方案B): loop-liveness watchdog 加宿主高载容忍——
  # 1min loadavg >= factor×cpu_count 时 strike 升级推迟自杀并重置计数（预算内），
  # 防止「高载饿死事件循环→exit(75)→重启进同一饿死宿主→再自杀」的循环
  # （2026-11-05 实测: loadavg 112/16核, 66 分钟 8 次 PID 变更）。预算耗尽仍杀
  # （防高载掩护真卡死）。config 键 gateway.loop_watchdog_hostile_load_factor/
  # _deferrals（0=禁用）。基于 overlay-20261103 后的树生成，必须排其后。
  # 重导出: 见 patches/gateway-loop-watchdog-hostile-load.patch 头注。
  # 2026-11-29 v0.23.5 收口（AIStudio spec 2026-11-29-host-closeout-v0235）： RETIRED——由AIStudio 仓内补丁 826＋runtime 模板（高负载容忍改补丁承载并补测试）取代，原文件保留。
  # "gateway-loop-watchdog-hostile-load.patch"
  # 2026-11-10 (<card-id> R3 结构包 + <card-id> R1+R2 快修, 409 走查整改):
  # kanban dashboard plugin_api.py —— ①四 409 路由 OpenAPI responses= 声明
  # (PATCH /tasks/{id} / POST terminate / reclaim / reassign); ②409 错误体演进
  # RFC 9457 problem+json ({type,title,status,detail}, Content-Type
  # application/problem+json, ProblemConflict + _ProblemRoute 路由级渲染,
  # 8 个 kanban/<variant> type token); ③reclaim/reassign _require_task 前置
  # (unknown-id→404) + detail 文本收窄/补主体/补救方向。曾于 10-31 落地未 commit,
  # 被 11-10 01:08 update reset --hard 冲掉; 本次 hunk 移植回当前 HEAD 并 commit
  # (commit 记账 + patch 持久双轨)。与 hermes-kanban-consolidated.patch 零文件
  # 重叠(它只碰 kanban_db*/kanban_swarm/tools)。验收: walkthrough_probe 53 判据
  # 与 10-31 终态逐条一致(G7 declared=4, 409SWEEP 14/14 新契约), pytest kanban
  # 100 过/4 既有失败(model_override 域, 基线即败)。
  # 2026-11-14 <card-id> / <gap-id> 根治: 冻结收据(invalid_provider)回合不再硬失败。
  # 10-22 custom:cc-switch→cc-switch-route 半截改名把死 provider 冻进会话收据,每回合
  # AuthError "Unknown provider"(frozen_runtime_config 使活配置救不了冻结会话)。
  # resolve_runtime_provider 现对「冻结作用域内 AuthError(code=invalid_provider)」回退
  # 活配置默认 provider+model 并打 WARNING fallback: <dead>→<default> (invalid_provider);
  # 活作用域拼错名仍原样抛(fail-closed), 默认路由也坏时回抛原始错误。仅碰
  # runtime_provider.py + 新增 tests/hermes_cli/test_invalid_provider_fallback.py。
  # 探针: grep -c "swarm:invalid-provider-fallback" runtime_provider.py == 2;
  # 行为验收: .venv/bin/python -m pytest tests/hermes_cli/test_invalid_provider_fallback.py
  "hermes-invalid-provider-frozen-fallback.patch"
  # 2026-11-20 基线清账: 11-19 P12/kanban 会话产物折叠成补丁——acceptance_report.py +
  # delivery_version.py 双模块 + 3 个 tests(W2 重放链重导出, 原 commit 内容全量保留)。
  # 2026-11-29 v0.23.5 收口（AIStudio spec 2026-11-29-host-closeout-v0235）： RETIRED——由AIStudio 仓内部署面（目标文件全由仓内产物覆盖）取代，原文件保留。
  # "hermes-kanban-acceptance-delivery.patch"
  # 2026-11-20 基线清账: P12 disclosure 段(2026-10-04 九源轮)从 serving workspace 回填成
  # 补丁——repo 版曾在 11-18 reset 重放中被洗掉, 仅 serving workspace 幸存。
  "hermes-p12-disclosure.patch"
  # 2026-11-21 收编：44 个历史"无主"overlay 文件（api_server 诊断图/conversation_loop/
  # turn_* 家族/goals/zh.yaml 等，内容=系统连跑数周的活功能）此前不在任何补丁台账，
  # 每次 update 都面临搁浅/漂移且管线全绿也测不出。本补丁=当前树字节快照
  # （reverse-check 认证），逐文件语义审阅按增量继续。同日 index reset 清掉了
  # 00:05 僵尸 stash 遗留的陈旧暂存态。
  # 2026-11-29 v0.23.5 收口（AIStudio spec 2026-11-29-host-closeout-v0235）： 目标文件里落在仓内部署面的部分由仓内产物取代，只保留部署面外的部分（按 v0.23.5 重新推导）。
  # "hermes-legacy-residue-20261121.patch"
  # RETIRED 2026-12-03 (方案 A 收口): 经源码核验两文件（agent/message_metadata.py、agent/turn_context.py）均属 v0.23.5 倒退残留（破坏 _handoff_only_content/persistence/api_content 回填），已归档至 patches/retired/archive-20261203-optionA/。
  # "rederived-20261203/hermes-legacy-residue-outside.patch"
  # 2026-11-21 孤儿模块收编：gateway/session_kanban.py（tracked M）+ 5 个 untracked 模块
  # （context_compressor_retry/message_content/hermes_state_readpool/outcome_policy + test）——
  # 此前无 patch 无 commit，update 的 reset --hard 必冲掉。reverse-check 认证 + 单 commit 双轨。
  # 2026-11-24 v0.23.4: agent/message_content.py retired for the upstream move to session_rules.turns; outcome vectors are packaged under tests/fixtures, with AISTUDIO_ROOT enabling the cross-repo mirror test.
  # 2026-11-29 v0.23.5 收口（AIStudio spec 2026-11-29-host-closeout-v0235）： 目标文件里落在仓内部署面的部分由仓内产物取代，只保留部署面外的部分（按 v0.23.5 重新推导）。
  # "hermes-orphan-modules-20261121.patch"
  "rederived-20261203/hermes-orphan-modules-20261121-outside.patch"
  # 2026-11-21 21:0x: 配置防护网补键 —— _PROTECTED_CONFIG_PATHS += custom_providers
  # （20:32 半途 update 迁移整键洗掉 53 份 config 的防复发；backup.py 安全网）。
  "hermes-config-safety-custom-providers.patch"
  # 2026-11-21 覆写波根治：陈旧会话拒写守卫 — file_tools 装载时刻早于
  # .hermes-code-certified-stamp（本脚本认证成功写入）即拒绝写仓库文件；
  # fail-open。配套：.git/info/exclude 已排除戳记文件。4 场景实测通过。
  # 2026-11-29 v0.23.5 收口（AIStudio spec 2026-11-29-host-closeout-v0235）： RETIRED——由AIStudio 仓内 runtime/tools/file_tools.py 模板（陈旧会话拒写守卫）取代，原文件保留。
  # "hermes-stale-session-edit-guard.patch"
  # 2026-11-21 18:4x: hermes-restored-modules-20261121.patch 已卸载——复盘发现
  # 这 6 个模块本就是本 overlay 的 create-targets（紧急救援时误判为无主）；
  # 双所有者会造成 "already exists" 蛇咬尾。补丁文件留 patches/ 作存档。
  # 2026-12-02 读池预算扩容：48-profile 多路复用网关 vs _READ_POOL_PROCESS_MAX=24 的结构性失配，
  # 80k/天读池耗尽告警、TUI 会话读排队到锁后写连接（切换/加载超时、列表不全的直接根因）。
  # 8→16（单库）/ 24→64（进程）；EMFILE 防线仍由描述符余量门把守（该门与许可数无关地让路）。
  # 依赖 hermes-orphan-modules（本文件是其 create-target 的增量内容补丁，必须挂其后）。
  "hermes-readpool-multiplex-budget-20261202.patch"
  # 2026-12-03 依赖重建风暴根治（108 代 / 54GB 把系统盘写到 99%）：上游 pm/plugin_eviction.py 的逐出试验
  # 与「仅核心」证明每试一个插件就建一整套环境，成功路径永久留盘。新模块 pm/verdict_builds.py 让这类
  # 构建得出结论即删；热文件只动 1 行 import + 3 处调用。与现有补丁无领地重叠（此前无补丁触及 pm/）。
  # 签名：grep -c "pm.verdict_builds import remove_build" pm/plugin_eviction.py == 1，且 pm/verdict_builds.py 存在。
  "hermes-pm-verdict-builds-removed.patch"
  # 2026-12-03 代次膨胀止血（配套 venv.py311 symlink 换出）：pm/workspace.py 的 replay 整体 copytree
  # 上一代 workspace，_MEMBER_EXCLUDE 排除了 venv 却漏 venv.py311，2GB 旧解释器逐代繁殖（每代 ~5GB 的主因）。
  # 一行集合修复 + 回归测试；源树真身已移 ~/.hermes/legacy/venv.py311 并留绝对 symlink。
  "hermes-pm-member-exclude-legacy-venv.patch"
  # 2026-12-03 方案 A 单载体收口（AIStudio spec 2026-12-03-host-single-carrier-overlay-patch）：
  # 宿主管线作唯一补丁权威——由 AIStudio `node scripts/deploy-agent-runtime.mjs --export-host-patch --write`
  # 从 git 受控真源（patches/series + runtime-manifest.json + runtime/）生成并经洁净室全量正反认证。
  # 恢复 action_gate 接线、kanban 闸门、approval_ledger、runaway_guard、evidence_reducer 等全部面内能力；
  # 必须排在所有宿主管线前序补丁之后（含 3way 合入的 run_startup/readpool/plugin_api/test_kanban_db）。
  "rederived-20261203/hermes-aistudio-agent-overlay.patch"
  # 2026-12-04 微信出站 2b（peer-wait 停泊回复＋对方来信自动补发＋机主通知）：
  # iLink sendmessage 报 session not ready（-2 prepare failed）时，不再让定时器/重启清扫白耗重试次数，
  # 重启时采用(adopt)保活不发；对方下次来信刷新 context_token 时（宿主侧触发：gateway/run_inbound.py 的
  # _wake_peer_waiting_on_inbound，在 _handle_message 入口读 event.raw_message["context_token"]；官方
  # plugins/weixin/adapter.py 不改，插件升级不丢）按创建时间顺序自动补发并附补发标记，同时通过
  # home_channel/日志通知机主。配投递账本、入站唤醒与多路复用生命周期测试。
  "hermes-weixin-peer-wait-redelivery-20261204.patch"
)

for patch in "${SPECS[@]}"; do
  [ -f "$PATCHES/$patch" ] || { log "SKIP $patch (missing patch file)"; continue; }

  # Already fully applied? Skip WITHOUT touching anything — including the files
  # the patch creates (they are legitimately present, not orphans). MUST precede
  # the baseline gate (2026-10-04 gatefix): an applied patch leaves its targets
  # dirty (= post-images), which the gate would misread as rogue dirt and refuse
  # before this check could run.
  if git apply --reverse --check "$PATCHES/$patch" >/dev/null 2>&1; then
    log "PRESENT $patch (already applied, skipped)"
    _gate_note_touched "$PATCHES/$patch"
    continue
  fi

  # swarm:tree-write-gate (<card-id>): baseline check BEFORE anything touches
  # the tree. Dirty target file = stale pipeline baseline -> refuse this patch.
  if ! gate_maybe_check_baseline "$PATCHES/$patch"; then
    continue
  fi

  # swarm:skills-guard-v2 (Fix-2): reconcile around bundled-skills replay
  GUARD_BEFORE_NOW=$(guard_before)

  # Not present. Clear orphan patch-created files that would block forward-apply.
  # `hermes update`'s `git reset --hard` reverts TRACKED files but leaves UNTRACKED
  # ones, so a patch that CREATES a file (e.g. its test) otherwise fails with
  # "already exists" and the WHOLE patch — source hunks included — is silently
  # skipped (the orphan test stays but the feature is gone). Removal is lossless:
  # it only fires when the survivor is byte-identical to the patch's post-image
  # (per-file reverse-check passes), so the patch simply recreates it.
  while read -r created; do
    [ -n "$created" ] || continue
    if [ -e "$created" ] \
      && git apply --check --reverse --include="$created" "$PATCHES/$patch" >/dev/null 2>&1; then
      rm -f "$created" && log "CLEARED orphan $created (was blocking $patch)"
    fi
  done < <(git apply --summary "$PATCHES/$patch" 2>/dev/null | sed -n 's/^ create mode [0-9]* //p')

  if git apply --check "$PATCHES/$patch" >/dev/null 2>&1; then
    git apply "$PATCHES/$patch" && log "APPLIED $patch"
    _gate_note_touched "$PATCHES/$patch"
  elif git apply --3way "$PATCHES/$patch" >/dev/null 2>&1; then
    log "APPLIED(3way) $patch"
    _gate_note_touched "$PATCHES/$patch"
  else
    # 2026-09-19 marker-crash fix: `git apply --3way` writes conflict markers into the
    # working tree BEFORE failing (exit != 0) — a markered hermes_cli/*.py then bricks
    # the next `hermes update` at import time (update_cmd_fleet.py, 2026-09-19 10:45:
    # watchdog re-apply left markers in 4 files, every later `hermes update` died with
    # SyntaxError). Roll every file this patch touched back to HEAD instead of leaving
    # markers behind; log loudly so the re-derive action is visible.
    while read -r conflicted; do
      [ -n "$conflicted" ] || continue
      if grep -qE '^(<{7} ours|>{7} theirs)' "$conflicted" 2>/dev/null; then
        # `git checkout -- <path>` REFUSES unmerged (UU) paths — the one state a
        # 3way conflict actually leaves (2026-09-21: first live fire of this gate,
        # revert FAILED on tests/gateway/test_weixin.py). `checkout HEAD --` resets
        # index+worktree for the path, unmerged or not.
        if git checkout HEAD -- "$conflicted" 2>/dev/null; then
          TREE_CONFLICTED=1
          log "CONFLICT $patch — 3way conflict markers ROLLED BACK to HEAD: $conflicted"
        else
          TREE_CONFLICTED=1
          log "CONFLICT $patch — ROLLBACK FAILED for $conflicted — MANUAL FIX NEEDED"
        fi
      fi
    done < <(git apply --numstat "$PATCHES/$patch" 2>/dev/null | awk '$3 {print $3}')
    TREE_CONFLICTED=1
    log "CONFLICT $patch — manual resolution needed (ACTION REQUIRED: re-derive this patch against the new upstream, see memory hermes-patch-overlay-map)"
  fi

  # swarm:skills-guard-v2 (Fix-2) 注释：原 bundled-skills 专用 reconcile 块于
  # 2026-10-15 清理 — bundled-skills patch 已退役（真源 = post-merge 快照 + skill-fence）。
done

# apply-kanban-worktree-default.sh retired 2026-11-25: its forced worktree default
# contradicted the current plain-board managed-dir contract (Optional[str] = None).
# TUI patches have their own apply scripts (with build step) — delegate
for script in apply-tui-patches.sh apply-acp-client-codex-fix.sh; do
  [ -f "$PATCHES/$script" ] && bash "$PATCHES/$script" >> "$LOG" 2>&1 && log "RAN $script"
done

# Rebuild TUI dist if any .tsx patch was (re)applied
if git diff --name-only HEAD 2>/dev/null | grep -q '\.tsx$'; then
  log "rebuilding TUI dist..."
  (cd ui-tui && npm run build) >> "$LOG" 2>&1 && log "TUI dist rebuilt"
fi

# 2026-09-19 final gate: no patched .py may leave this script un-compilable (same
# marker-crash class: a broken overlay file bricks the next `hermes update` import).
# 2026-10-03 gate (<card-id>): this loop reverts files to HEAD — an overwrite —
# so each revert is baseline-gated too (never roll back an overlay the current
# patches no longer know about).
while read -r pyf; do
  [ -f "$pyf" ] || continue
  if ! "$PY_RUNTIME" -m py_compile "$pyf" >/dev/null 2>&1; then
    if [ -f "$GATE_LIB" ] && ! gate_check_file "$REPO" "$pyf"; then
      log "SYNTAX-GATE ✗ $pyf does not compile AND has local changes — NOT reverting (baseline gate); MANUAL FIX NEEDED"
      continue
    fi
    log "SYNTAX-GATE ✗ $pyf does not compile — reverting to HEAD"
    git checkout HEAD -- "$pyf" 2>/dev/null || log "SYNTAX-GATE ✗ revert FAILED for $pyf — MANUAL FIX NEEDED"
  fi
done < <(git diff --name-only HEAD -- "*.py" 2>/dev/null)

# 2026-10-14 dep gate (<card-id>): 补丁引入「未声明的第三方 import」= 下次 update
# 重建 venv 后 fail-closed 全站锁死（pyyaml 事故：action_gate 的 import yaml 搭了
# extra 传递依赖便车，重建卸掉 extra 即消失）。所有 patch 重放完、语法门过完之后
# 机械扫描一遍；有缺口只告警不阻断（本脚本中途退出会卡死下方的树写锁释放）。
if [ -f "$PATCHES/assert_no_undeclared_patch_imports.py" ]; then
  DEP_GATE_OUT=$("$PY_RUNTIME" "$PATCHES/assert_no_undeclared_patch_imports.py" "$REPO" "$PATCHES" 2>&1)
  DEP_GATE_RC=$?
  if [ "$DEP_GATE_RC" -ne 0 ]; then
    log "DEP-GATE ✗ 补丁引入未声明第三方 import（重建 venv 会复发 fail-closed 锁死）："
    printf '%s\n' "$DEP_GATE_OUT" | while IFS= read -r l; do log "DEP-GATE   $l"; done
    log "DEP-GATE 修法：import 改到已声明依赖（首选），或 pyproject.toml 声明后 hermes pm lock"
  else
    log "DEP-GATE ✓ no undeclared third-party imports in patches"
  fi
else
  log "WARN: $PATCHES/assert_no_undeclared_patch_imports.py missing — dep gate skipped"
fi

# 2026-11-17 serving-workspace sync: the gateway imports Python source from the
# committed PM workspace, not this checkout. Copy the SPECS-owned overlay there
# (backup first) so "repo patch PRESENT + tests green" cannot leave production on
# stale code. Skipped while an update owns the checkout; the next watchdog tick
# after the update window completes the sync.
if [ -f "$PATCHES/sync-serving-workspace.py" ]; then
  WS_SYNC_OUT=$("$PY_RUNTIME" "$PATCHES/sync-serving-workspace.py" 2>&1)
  WS_SYNC_RC=$?
  printf '%s\n' "$WS_SYNC_OUT" | while IFS= read -r l; do log "$l"; done
  [ "$WS_SYNC_RC" -eq 0 ] || log "SERVING-WORKSPACE ✗ sync helper failed rc=$WS_SYNC_RC"
else
  log "SERVING-WORKSPACE WARN helper missing — manual workspace sync still required"
fi

# 2026-09-24 stale-process sweep: a long-lived process that predates the newest
# .py holds pre-update modules in sys.modules; the first post-update lazy
# import of new code then dies with "cannot import name X" (2026-09-24:
# safe_strftime — TUI turn crash loop, traceback line numbers from the NEW
# file). The sweep kills the provably-respawned (TUI gateway: node TUI
# auto-respawn; orchestrator gateway: launchd KeepAlive) and warns the rest.
# No output redirect — the sweep appends to $LOG itself.
[ -f "$PATCHES/stale-process-sweep.sh" ] && bash "$PATCHES/stale-process-sweep.sh" && log "RAN stale-process-sweep.sh"

# swarm:tree-write-gate (<card-id>): release the tree write lock on every exit path
if [ "${TREE_WRITE_LOCKED:-0}" = "1" ] && [ -f "$GATE_LIB" ]; then
  gate_release_lock "$REPO"
fi

# 2026-11-03: 兜底恢复被 update 窗口 quiesce 的守护（覆盖 atexit 未及的 SIGKILL 悬挂
# 场景：updater 进程被杀 → stop 状态遗留）。仅在无 update 标记（更新已结束）时执行；
# pre-update-quiesce.sh start 自身幂等（已加载即跳过），watchdog 每拍跑本脚本也不构成
# 循环。
if [ ! -e "$HOME/.hermes/.hermes-update-in-progress" ] \
  && [ -x "$HOME/.hermes/bin/pre-update-quiesce.sh" ]; then
  bash "$HOME/.hermes/bin/pre-update-quiesce.sh" start >> "$HOME/.hermes/logs/pre-update-quiesce.log" 2>&1
fi

# 2026-11-21: 全量认证成功戳记 — 陈旧会话拒写守卫（tools/file_tools.py
# _check_stale_repo_write）的比较基准：装载时刻早于本戳的进程不得写仓库文件。
if [ -z "${TREE_CONFLICTED:-}" ]; then
  date +%s > "$REPO/.hermes-code-certified-stamp"
else
  log "STAMP-SKIPPED (conflicts present — not a clean certification)"
fi

log "done"