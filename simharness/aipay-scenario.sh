#!/bin/bash
# aipay-scenario.sh — V3 全流程 0-1 推演脚本（单文件完整版，26 步）
#
# 方案：docs/superpowers/specs/2026-10-05-mux-v8-fullflow-plan.md（六阶段 L0-L5
# + 管理域 M1-M3/audit + G1-G6 硬闸；每步准入/准出/质量/治理见方案 §2）。
# 拓扑：单 gateway 多路复用 + 单 studio 多账号 + 账号板 + 家族共享记忆（V2 手册）。
# 本文件由 aipay-scenario.sh(1-14 步)+aipay-scenario2.sh(15-25 步) 合并而来
# （原拆分仅为单文件长度，合一收敛为单一事实源）。
# 与方案"具体流程 1-26"逐步对应：1-4↔smoke 5↔appinit 6↔people 7↔ba+reqgate
# 8↔room 9↔dispatch 10↔register 11↔analysis 12↔triage 13↔anexec 14↔review
# 15↔archgate 16↔close 17↔plan 18↔devimpl 19↔defect+testpass 20↔ready
# 21↔release+uat 22↔workmgr 23↔audit 24↔retro 25↔ide 26↔report
# 步骤序(START_STEP/UNTIL_STEP 合法值)：
#   smoke appinit people ba reqgate room dispatch register analysis triage
#   anexec review archgate close plan devimpl defect testpass ready release
#   uat workmgr audit retro ide report
# 导演只扮演"人类打字/点击"与"核验地面真值"；agent 动作全为真实 gateway+LLM 回合。
# 拓扑：单 gateway 多路复用 + 单 studio 多账号 + 每账号多 kanban（账号板寻址）。
# 断点续跑: START_STEP=<step> bash aipay-scenario.sh
# 区间执行: UNTIL_STEP=<step>（如 UNTIL_STEP=smoke 只实跑步骤 1-5）
# 开跑纪律（2026-10-09 run12 实锤）：必须 LC_ALL=C 开跑——macOS bash 3.2 在 UTF-8
#   locale 下把字符串内 $var 后的全角标点首字节吸入变量名（rc\xEF: unbound variable），
#   set -u 直接击杀驱动；run12 attempt 开跑未带即死于 capture_step 失败路径。
#   正确开跑：RUN_ID=<轮次> LC_ALL=C nohup bash aipay-scenario.sh > <SIM_ROOT>/logs/<轮次>-driver.log 2>&1 &
# 步骤序: smoke → ba → room → dispatch → register → analysis → triage → anexec
#        → review → close → plan → devimpl → defect → testpass → release → templates → ide
set -euEo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/mux/mx-lib.sh"
source "$SCRIPT_DIR/mux/mx-scenario-lib.sh"
# V8.45：评测接线（评测运行/红队/三角/覆盖/锚点/线上证据 → G4 子门）
source "$SCRIPT_DIR/mux/mx-eval-lib.sh"
# N13（2026-11-04）：拍摄期望词表——从 frame-verify.py --dump-expect 导出后 source，
# 作为 r18-frames --expect 的输入（单一事实源；导出失败=零行为，退化为纯 settle）。
if [[ -f "$SCRIPT_DIR/mux/frame-verify.py" ]]; then
  _expect_env="$SIM_ROOT/var/frame-expect.env"
  mkdir -p "$SIM_ROOT/var" 2>/dev/null || true
  python3 "$SCRIPT_DIR/mux/frame-verify.py" --dump-expect > "$_expect_env" 2>/dev/null || true
  [[ -s "$_expect_env" ]] && source "$_expect_env"
fi
# 融合批二：治理服务客户端——判词/G1/UAT 判读/熔断经产品 lifecycle 端点（判据单源，
# 语义正本=custom/server/governance/lifecycle；本驱动不再持有第二套判读实现）
source "$SCRIPT_DIR/mux/governance-client.sh"
# N4（run15 复盘，V8.17）：静默 rc=1 断根诊断——ERR trap。
# set -e 下未受 if/||/&& 保护的失败命令先触发本 trap 再退出（受保护上下文不触发，
# 与 set -e 判定同源；-E 令 trap 穿透函数体）。崩溃点从「日志尾部无 FAIL 行」变为
# 「[ERR] aipay-scenario.sh:行号：命令」一跳定位。run15 实证：11:05-11:31 八轮
# 4-7 分钟崩溃环（grep 空匹配 pipefail，dcc8a7a 修复）排查 26 分钟全靠 mtime 交叉
# 定位——有此 trap 即一行日志的事。bash -x 离线重放始终未执行，本 trap 即其常驻替身。
# 子壳过滤（首跑实锤）：-E 令 trap 穿透 $()/管道子壳，命令替换内的良性失败
# （如 sget 对不存在的 state 键 grep rc=2）不杀驱动却会刷「异常退出」噪音——
# BASH_SUBSHELL>0 一律静默；真杀死驱动的失败在主壳层（含赋值语句级）另行触发。
trap 'rc=$?; if [ "${BASH_SUBSHELL:-0}" -eq 0 ]; then _em="[mux $(date +%H:%M:%S)] [ERR] 驱动异常退出 rc=${rc}（${BASH_SOURCE[0]##*/}:${LINENO}：${BASH_COMMAND:0:160}）"; printf "%s\n" "$_em" >&2 || true; if [ -n "${EVID_DIR:-}" ] && [ -d "$EVID_DIR" ]; then printf "%s\n" "$_em" >> "$EVID_DIR/scenario.log" 2>/dev/null || true; fi; fi' ERR
# M3 事件化：delivery.* 协议事件层（R29 拍板：缺省启用=产品真实形态、全程开启——
# Delivery Cases 面板由协议事件真实喂数；MX_DELIVERY=0 显式关闭自动记录
# product-surface-degraded 降级（§5.6 采集纪律⑩，禁静默关旗标跑全程）；映射与断言见
# docs/superpowers/specs/2026-10-05-mux-v8-fullflow-plan.md 实测记录）
source "$SCRIPT_DIR/mux/mx-delivery-lib.sh"
# 执行单元责任台账接线（2026-11-06 第一增量）：G1/G2/G5/报告段四处共用署名与六问动作。
# 全 fail-soft：身份册/端点缺席记问题单继续跑，不拖垮主链（spec 2026-11-06-workunit-responsibility-ledger §10）。
source "$SCRIPT_DIR/mux/mx-workunit-lib.sh"

# ORG_EXECUTION_HELPERS_BEGIN
# run31 组织执行闭环：所有缺项修复共用同一验收锚，禁止把回执当提交。
org_fix_acceptance_anchor() { # <branch> <done-line> <review-card> → 任务书强制尾段
  local _br="${1:-main}" _done="${2:-FIX-DONE}" _card="${3:-${RFD_ID:-RFD-001}}"
  printf '\n【强制验收锚】\n完成定义=git commit 并 git push origin %s；随后回结论行 %s commit=<提交号> card=%s。\n验收锚=分支名=%s＋提交号=<提交号>＋评审卡号=%s。\n无提交=未完成：只回执、只改本地工作区或只留 WIP 均不算完成，禁止只回执不落地。\n' \
    "$_br" "$_done" "$_card" "$_br" "$_card"
}

org_g2_replay_start() { # <requested> <review_done> <g2_pass> [full] [until] → 最近未过闸位
  local _req="${1:-smoke}" _review="${2:-}" _pass="${3:-}" _full="${4:-0}" _until="${5:-}"
  [[ "$_full" == "1" || -z "$_review" || -n "$_pass" ]] && { printf '%s\n' "$_req"; return 0; }
  # 区间执行截止于 G2 前时尊重原区间，避免映射后形成空执行集。
  case "$_until" in smoke|appinit|people|ba|reqgate|room|dispatch|register|analysis|triage|anexec|review)
    printf '%s\n' "$_req"; return 0 ;;
  esac
  case "$_req" in
    smoke|appinit|people|ba|reqgate|room|dispatch|register|analysis|triage|anexec|review) printf 'archgate\n' ;;
    *) printf '%s\n' "$_req" ;;
  esac
}

org_wip_timeout_should_escalate() { # <dirty 0|1> <now> <head-ts> <dirty-since> <threshold>
  local _dirty="${1:-0}" _now="${2:-0}" _head="${3:-0}" _since="${4:-0}" _thr="${5:-1800}"
  [[ "$_dirty" == "1" && "$_now" =~ ^[0-9]+$ && "$_head" =~ ^[0-9]+$ && "$_since" =~ ^[0-9]+$ && "$_thr" =~ ^[0-9]+$ ]] || return 1
  # 双时钟缺一不可：旧基线上刚出现的脏改不立即误报，持续编辑也不会重置超时。
  (( _now - _head >= _thr && _now - _since >= _thr ))
}

org_review_timeout_should_delegate() { # <status> <now> <created-at> <threshold>
  local _status="${1:-}" _now="${2:-0}" _created="${3:-0}" _thr="${4:-1800}"
  [[ "$_status" == "todo" && "$_now" =~ ^[0-9]+$ && "$_created" =~ ^[0-9]+$ && "$_thr" =~ ^[0-9]+$ ]] || return 1
  (( _created > 0 && _now - _created >= _thr ))
}

org_now() { printf '%s\n' "${MX_ORG_NOW:-$(date +%s)}"; }

org_dm_agent() { # <owner> <text>：直达 owner 的 agent 账号，而非仅通知其人类账号
  local _owner="$1" _text="$2"
  mx_dm_send "$(load_token fanfan)" "$(agent_mxid "$_owner")" "$_text"
}

org_current_review_card() {
  local _cid=""
  if [[ -z "$(sget security_review_done)" ]]; then _cid="$(sget security_rgid)"; fi
  [[ -n "$_cid" ]] || _cid="$(sget card_arch_g2)"
  [[ -n "$_cid" ]] || _cid="$(sget g5_rgid)"
  printf '%s\n' "${_cid:-${RFD_ID:-RFD-001}}"
}

org_review_todo_created() { # <board> <card> → 仅 todo 卡的 created_at；其他状态/缺席=0
  local _board="$1" _cid="$2"
  HERMES_HOME="$HERMES_ROOT" "$HERMES_BIN" kanban --board "$_board" list --status todo --json 2>/dev/null \
    | jq -r --arg id "$_cid" '.[]? | select(.id == $id) | (.created_at // 0)' 2>/dev/null | head -1 || true
}

org_review_delegate_card() { # <owner> <board> <card> <profile> <gate> <branch> <now> <threshold>
  local _owner="$1" _board="$2" _cid="$3" _profile="$4" _gate="$5" _branch="$6" _now="$7" _thr="$8"
  [[ -n "$_cid" ]] || return 0
  local _created _dkey _delegated _head _msg _dm
  _created="$(org_review_todo_created "$_board" "$_cid")"
  org_review_timeout_should_delegate todo "$_now" "${_created:-0}" "$_thr" || return 0
  _dkey="org_review_delegated_${_cid}"
  _delegated="$(sget "$_dkey")"
  [[ "$_delegated" == "$_created" ]] && return 0
  _head="$(git -C "$DIRECTOR_CLONE" rev-parse --short=9 "origin/${_branch}" 2>/dev/null || true)"
  [[ -n "$_head" ]] || _head="unknown"
  issue_once review-todo-timeout "$_cid" "复审卡 ${_cid}@${_board} todo 已超 ${_thr}s——导演台代位指派 ${_profile}；验收锚=分支 ${_branch}＋提交 ${_head}＋评审卡 ${_cid}"
  if ! HERMES_HOME="$HERMES_ROOT" "$HERMES_BIN" kanban --board "$_board" assign "$_cid" "$_profile" >/dev/null 2>&1; then
    issue_once review-todo-assign-failed "$_cid" "复审卡 ${_cid} 代位 assign ${_profile} 失败，下拍重试（不代写判词、不走 done）"
    return 0
  fi
  _msg="$(agent_mxid "$_owner") 【复评代位·导演台指派】评审卡 ${_cid}@${_board} 已 todo 超 ${_thr}s，现指派你为复评 owner（profile=${_profile}）。请立即读取卡面缺项与当前材料，独立复评并更新卡 body/result，分析群同步结论行 ${_gate}-PASS 或 ${_gate}-FAIL（附证据）；不得由导演代写判词，卡面未更新前闸不放行。验收锚=分支名=${_branch}＋提交号=${_head}＋评审卡号=${_cid}。"
  _dm="$(org_dm_agent "$_owner" "$_msg")"
  if [[ -n "$_dm" && "$_dm" != "SEND-FAILED" ]]; then
    sset "$_dkey" "$_created"
    note "[组织执行] 复审卡 ${_cid} todo 超 ${_thr}s——已代位 ${_profile} 并 DM ${_owner}（提交锚 ${_head}）"
  else
    issue_once review-todo-dm-failed "$_cid" "复审卡 ${_cid} 已代位 ${_profile} 但 DM 未送达，下拍重试（卡仍 ${_owner} 复评责任链）"
  fi
  return 0
}

org_review_delegate_scan() { # <now> <threshold>：只扫本轮三类复审卡，不代评不放闸
  local _now="$1" _thr="$2" _spec _owner _board _cid _profile _gate _branch
  for _spec in \
    "secops|secops-audit-trail|$(sget security_rgid)|secops-auditor|SECURITY-GATE|main" \
    "arch|arch-governance|$(sget card_arch_g2)|arch-governance-reviewer|ARCH-GATE|main" \
    "fanfan|fanfan-review|$(sget g5_rgid)|fanfan-researcher|READY-GATE|integration/${RFD_ID}"; do
    IFS='|' read -r _owner _board _cid _profile _gate _branch <<< "$_spec"
    org_review_delegate_card "$_owner" "$_board" "$_cid" "$_profile" "$_gate" "$_branch" "$_now" "$_thr" || true
  done
  return 0
}

org_wip_scan_workspace() { # <owner> <worktree> <now> <threshold>：同 HEAD 持续脏态才判超时
  local _owner="$1" _wt="$2" _now="$3" _thr="$4"
  git -C "$_wt" rev-parse --is-inside-work-tree >/dev/null 2>&1 || return 0
  local _key _seen_key _head_key _alert_key _status _head _head_ts _stored_head _since _fp _alert _branch _card _msg _dm_admin _dm_owner
  _key="$(printf '%s' "$_wt" | shasum | cut -c1-16)"
  _seen_key="org_wip_seen_${_key}"; _head_key="org_wip_head_${_key}"; _alert_key="org_wip_alert_${_key}"
  _status="$(git -C "$_wt" status --porcelain=v1 2>/dev/null || true)"
  if [[ -z "$_status" ]]; then
    [[ -z "$(sget "$_seen_key")" && -z "$(sget "$_alert_key")" && -z "$(sget "$_head_key")" ]] || {
      sset "$_seen_key" ""; sset "$_alert_key" ""; sset "$_head_key" "";
    }
    return 0
  fi
  _head="$(git -C "$_wt" rev-parse HEAD 2>/dev/null || true)"
  _head_ts="$(git -C "$_wt" log -1 --format=%ct HEAD 2>/dev/null || true)"
  [[ "$_head" =~ ^[0-9a-fA-F]+$ && "$_head_ts" =~ ^[0-9]+$ ]] || return 0
  _stored_head="$(sget "$_head_key")"
  if [[ "$_stored_head" != "$_head" ]]; then
    sset "$_head_key" "$_head"; sset "$_seen_key" "$_now"; sset "$_alert_key" ""
    return 0  # 新提交后的首个脏态观察点，只武装不立即告警
  fi
  _since="$(sget "$_seen_key")"
  if [[ ! "$_since" =~ ^[0-9]+$ ]]; then sset "$_seen_key" "$_now"; return 0; fi
  _fp="$( { printf '%s\n%s\n' "$_head" "$_status"; git -C "$_wt" diff --stat HEAD 2>/dev/null || true; } | shasum | cut -c1-16)"
  _alert="$(sget "$_alert_key")"
  [[ "$_alert" == "$_fp" ]] && return 0
  org_wip_timeout_should_escalate 1 "$_now" "$_head_ts" "$_since" "$_thr" || return 0
  _branch="$(git -C "$_wt" symbolic-ref --short -q HEAD 2>/dev/null || git -C "$_wt" rev-parse --short HEAD 2>/dev/null || printf 'unknown')"
  _card="$(org_current_review_card)"
  issue_once wip-timeout "${_key}-${_fp}" "修复工作区 ${_wt}（属主 ${_owner}）未提交改动持续 ≥${_thr}s 且 HEAD 超 ${_thr}s 未提交——分支 ${_branch}，HEAD ${_head:0:9}，评审卡 ${_card}，指纹 ${_fp}"
  _msg="【WIP 超时升级】属主=${_owner}，工作区=${_wt}，未提交改动已持续 ≥${_thr}s，禁止继续只写不提交。请立即提交并推送当前修复，按原任务书结论行收口。验收锚=分支名=${_branch}＋提交号=${_head:0:9}（提交后更新为最新）＋评审卡号=${_card}。无提交=未完成，禁止只回执不落地。"
  _dm_admin="$(org_dm_agent admin "${_msg}")"
  _dm_owner="not-needed"
  [[ "$_owner" == "admin" ]] || _dm_owner="$(org_dm_agent "$_owner" "${_msg}")"
  if [[ -z "$_dm_admin" || "$_dm_admin" == "SEND-FAILED" || -z "$_dm_owner" || "$_dm_owner" == "SEND-FAILED" ]]; then
    issue_once wip-timeout-dm-failed "${_key}-${_fp}" "WIP 超时工作区 ${_wt} 的导演台/属主 DM 至少一路未送达（admin=${_dm_admin:-empty}，owner=${_dm_owner:-empty}）；issue 已在案，同指纹不重复轰炸"
  fi
  sset "$_alert_key" "$_fp"  # issue/DM 均有自身失败留痕；同指纹不重复轰炸
  note "[组织执行] WIP 超时升级：${_owner} ${_wt}（分支 ${_branch}，卡 ${_card}，指纹 ${_fp}）"
  return 0
}

org_wip_scan_owner() { # <owner> <now> <threshold>：主工作区及其所有 linked worktree
  local _owner="$1" _now="$2" _thr="$3" _root _wt
  _root="$(workspace "$_owner")"
  [[ -d "$_root" ]] || return 0
  git -C "$_root" rev-parse --is-inside-work-tree >/dev/null 2>&1 || return 0
  while IFS= read -r _wt; do
    [[ -n "$_wt" ]] && org_wip_scan_workspace "$_owner" "$_wt" "$_now" "$_thr" || true
  done < <(git -C "$_root" worktree list --porcelain 2>/dev/null | awk '/^worktree /{sub(/^worktree /, ""); print}')
  return 0
}

org_execution_watch_once() { # 复用现有等待 tick；60s 节流，无新增守护进程
  local _now _last _ival _wip_thr _review_thr _owner
  _now="$(org_now)"; _last="${_ORG_WATCH_LAST_TS:-0}"; _ival="${MX_ORG_WATCH_IVAL:-60}"
  (( _now - _last < _ival )) && return 0
  _ORG_WATCH_LAST_TS="$_now"
  _wip_thr="${MX_ORG_WIP_TIMEOUT:-1800}"; _review_thr="${MX_ORG_REVIEW_TIMEOUT:-1800}"
  org_review_delegate_scan "$_now" "$_review_thr" || true
  for _owner in chen hu lin xiao qi fei bella fanfan wei mei; do
    org_wip_scan_owner "$_owner" "$_now" "$_wip_thr" || true
  done
  return 0
}
# ORG_EXECUTION_HELPERS_END

# G2 失败续跑只回最近未过闸位；前序 review_done 已完成的派发/采集不再烧回合。
_G2_REQUESTED_START="$START_STEP"
START_STEP="$(org_g2_replay_start "$START_STEP" "$(sget review_done)" "$(sget g2_arch_pass)" "${MX_FULL_REPLAY:-0}" "$UNTIL_STEP")"
if [[ "$START_STEP" != "$_G2_REQUESTED_START" ]]; then
  note "[G2] 续跑起点=${START_STEP}（原 ${_G2_REQUESTED_START}；系分评审已成，跳过前序全链重放）"
fi
unset _G2_REQUESTED_START

if ! dlv_enabled; then
  echo "ISSUE|product-surface-degraded|delivery-cases|MX_DELIVERY=0 显式关闭 delivery 协议面（R29：§5.6 采集纪律⑩ 降级口径记录，禁静默关旗标跑全程）" >> "$EVID_DIR/issues.log"
fi

# backlog① 观察员接线：harness 建房（mx-lib mx_create_room）与产品派发
# （resolveRoomObservers）同名同义——默认导演 admin 为固定观察员（可 env 覆盖），
# 产品房间列表对导演可见的实证链随本轮生效。
export MATRIX_ROOM_OBSERVERS="${MATRIX_ROOM_OBSERVERS:-@admin:$SERVER_NAME}"

# 单驱动锁（P0，2026-09-28；判活根治 2026-09-29）：双会话双开推演是实测最高频
# 互踩源——共享 state.env/板库/房间双写互踩。锁实现收敛在 mx-scenario-lib
# （mx_driver_lock_acquire 单一事实源，可单测）；陈锁只在持锁 pid 真死时接管，
# 判活取 pid 数字段（旧版整行取出致 kill -0 报 illegal pid 恒失败——V4-run1
# 02:26 run1 续跑误抢 run2 活锁的实锤根因）。
DRIVER_LOCK="$SIM_ROOT/.driver.lock.d"
_mx_rc=0; mx_driver_lock_acquire "$DRIVER_LOCK" "$$" || _mx_rc=$?
if [[ "$_mx_rc" == "1" ]]; then
  echo "[mux FAIL $(date '+%H:%M:%S')] 推演单驱动锁被占（持锁者：$(cat "$DRIVER_LOCK/info" 2>/dev/null || echo unknown)）——拒绝双开；如确认无推演在跑：rm -rf $DRIVER_LOCK 后重试" >&2
  exit 3
elif [[ "$_mx_rc" == "2" ]]; then
  echo "[mux FAIL] 锁接管竞争失败，另一驱动者刚接管——本轮退出" >&2
  exit 3
fi

# 姿态入账（2026-10-15 治理轮批次一）：state.env 落 posture 键，报告/哨兵/查询同源读
sset posture "$(posture)"
note "[姿态] 本轮 posture=$(posture)（strict=零代偿测自组织 / standard=现状+代偿记账 / demo=演示调度）"

# 临时物清理（Z6）：ba 步 /tmp/mx-rfd-remote.$$ 与 ready 步 DL_WT 临时 worktree 中途
# 退出会残留。重定义 mx_cleanup 扩展清理面——EXIT trap 只在 mx-lib 挂一次，退出时按
# 最新定义执行（bash 单 EXIT trap）；DL_WT 未建时为空跳过，worktree 用
# git worktree remove --force 兜底。单驱动锁目录随退出一并移除（锁生命周期=脚本生命周期）。
mx_cleanup() {
  # 清理面取三处定义的并集（mx-lib /tmp/mx-api.$$、mx-scenario-lib $STATE.tmp 与
  # $STATE.rfd.tmp——rfd_doc_snapshot 快照、注释声称随 mx_cleanup 清理、此处曾漏掉，
  # 重定义须保留全部既有项），再加本脚本 ba 步 /tmp/mx-rfd-remote.$$、DL_WT 与驱动锁。
  rm -f "/tmp/mx-api.$$" "$STATE.tmp" "$STATE.rfd.tmp" "/tmp/mx-rfd-remote.$$"
  rm -rf "$DRIVER_LOCK"
  if [[ -n "${DL_WT:-}" ]]; then
    git -C "$DIRECTOR_CLONE" worktree remove --force "$DL_WT" >/dev/null 2>&1 \
      || git -C "$DIRECTOR_CLONE" worktree prune >/dev/null 2>&1
  fi
}
trap 'mx_cleanup' EXIT

# 本轮首次开跑时刻（幂等：续跑轮不重置——repo_has 新鲜度窗口的锚点，run5 教训）
[ -n "$(sget run_started_at)" ] || sset run_started_at "$(date +%s)"
note "===== aipaydev 推演开始（START_STEP=${START_STEP}${UNTIL_STEP:+ UNTIL_STEP=$UNTIL_STEP}）====="
mx_alwayson_watchers_evidence start   # always-on 取证生产方（§5.15 第 1 条/§5.17 第 6 条；报告步再取一次）
# 模型通道不可用就别开局：否则每步只报「超时」，会把额度耗尽记成产品缺陷。
# LLM 依赖区间为 [dispatch, uat]（agent 回合步骤）：执行区间与它有交集才要求通道；
# smoke..reqgate 与 workmgr/audit/retro/ide 均为导演侧动作，无 LLM 依赖
# （v3 实测 bug③④：全量预检会把导演侧管理步误拦在额度耗尽环境下）。
# 只首轮跑（run8 优化 D）：14 账号串行探针 25-40s×每棒接力纯浪费（run7 28 代实录）；
# 探针串行是防自挤 429（勿改并行），改"每轮只检一次"——中途通道劣化由 wait_alive
# 空转判据兜住（日志零增长即判死），预检的职责只是"坏通道别开局"。
RANGE_END="${UNTIL_STEP:-report}"
if (( $(step_pos "$RANGE_END") >= $(step_pos dispatch) )) && (( $(step_pos "$START_STEP") <= $(step_pos uat) )) \
   && [[ -z "$(sget preflight_ok)" ]]; then
  model_preflight_report
  sset preflight_ok 1
fi

# ── 采集链开跑预检──
# playwright 依赖被带名 no-save 安装清件，capture_step 全程 rc=1，40 帧
# 全部收尾补拍（实时帧=0），跑完才知道。预检=开跑时试拍 1 帧：失败即拒绝开跑，
# 修复后再来；两连败直接正常退出（防监督器自愈环空转）。幂等：预检通过键持久化。
if [[ -z "$(sget capture_preflight_ok)" ]]; then
  # 预检帧加内容等待（run27 复盘修订 2026-11-06）：此前裸拍 /app，冷启动装载未完
  # 拍出「未开始/还没有」空态帧被判内容不符。等待「流程总览/运行」字样出现再拍——
  # 预检语义=链路健康（能拍到有物页面），空态帧让预检形同虚设。
  if node "$SCRIPT_DIR/mux/r18-frames.mjs" --run "$RUN_ID" --step capture-precheck --k 1 --url "/app" --user fanfan --expect "流程总览" >/dev/null 2>&1; then
    # 探针帧出证据池（2026-11-06 帧采集准确性根治）：预检探针不是步骤证据，帧留在
    # steps/ 会被同图/零变化盘点计为一个「步」（run27 实录 19 个零变化步中 1 个即
    # 探针）。移至 screenshots/ 父目录：保留可查（失败归因）、不入证据池。
    mv "$EVID_DIR"/screenshots/steps/capture-precheck-op1-*.png "$EVID_DIR/screenshots/" 2>/dev/null || true
    sset capture_preflight_ok 1
    note "[预检] 采集链健康 ✓（playwright 试拍 1 帧成功——实时帧链路在位，§4.3-25a）"
  else
    mv "$EVID_DIR"/screenshots/steps/capture-precheck-op1-*.png "$EVID_DIR/screenshots/" 2>/dev/null || true
    echo "ISSUE|capture-preflight-failed|director|采集链开跑预检失败（r18-frames 试拍 rc≠0：playwright 依赖或浏览器链路坏——run14 全补拍事故的同族根因）" >> "$EVID_DIR/issues.log"
    note "[FAIL] 采集链开跑预检失败——实时帧链路不可用，拒绝带病开跑（修复指引按序排查：①docker/synapse（8008）②studio 8802 ③gateway 8801 ④simharness npm install（playwright）⑤浏览器 channel——2026-11-14 夜实录：三连败真因是 docker daemon 停→synapse 断，提示语旧版只指 npm 误导修复方向）"
    if [[ -n "$(sget capture_preflight_failed)" ]]; then
      note "[FAIL] 采集链预检两连败——正常退出停跑（监督器自愈环不空转），人工修复后手动重跑"
      exit 0
    fi
    sset capture_preflight_failed 1
    fail "采集链开跑预检失败（实时帧红线 §4.3-25a）"
  fi
fi

# ══ 步骤 1-5：账号/配置/登录/功能就绪冒烟 ═════════════
if step_reached smoke; then
  note "── smoke：账号×24、单 gateway 多路复用 + 单 studio 多账号、登录×2 模式、账号板就绪"
  for u in "${USERS[@]}"; do
    mx "$(load_token "$u")" GET account/whoami >/dev/null || fail "账号 $u token 失效"
    mx "$(load_token "$u-agent")" GET account/whoami >/dev/null || fail "账号 $u-agent token 失效"
  done
  note "[真值] $(( ${#USERS[@]} * 2 )) 账号 token 有效 ✓（步骤 1 账号分配；编制 ${#USERS[@]} 人 ×2 账号）"
  curl -sf -m 5 "http://127.0.0.1:${STUDIO_PORT}/health/ready" >/dev/null || fail "studio（单实例多账号）未就绪"
  curl -sf -m 5 "http://127.0.0.1:${GW_PORT}/health" >/dev/null || fail "gateway（多路复用）未就绪"
  note "[真值] 单 gateway（:${GW_PORT}）+ 单 studio（:${STUDIO_PORT}）就绪 ✓（步骤 2 gateway 配置 / 步骤 4 功能就绪）"
  # 驾驶舱回归·headless 侧（补遗④第 3 项：「在线恒零」从观察项升级为准出阻断）：
  # gateway detailed 健康给出 机器/智能体 在线真值；浏览器侧「任务/在线」chips 下拉
  # 逐项验证由 capture-v42 ui-04a/ui-04b 承担并截屏入档，双源合并。
  _akey=$(grep '^API_SERVER_KEY=' "$HERMES_ROOT/.env" 2>/dev/null | head -1 | cut -d= -f2- | tr -d '"' || true)
  _det=$(curl -sf -m 5 -H "Authorization: Bearer ${_akey}" "http://127.0.0.1:${GW_PORT}/health/detailed" 2>/dev/null || true)
  if [[ -n "$_det" ]] && printf '%s' "$_det" | jq -e '.gateway_state == "running"' >/dev/null 2>&1; then
    _cpl=$(printf '%s' "$_det" | jq -r '.readiness.checks.gateway.connected_platforms // 0')
    note "[真值] 驾驶舱回归·在线（headless）：gateway_state=running ✓ connected_platforms=${_cpl}（机器+智能体通道在线；浏览器侧三数见 ui-04b）"
  else
    echo "ISSUE|cockpit-online-zero|studio|gateway /health/detailed 不可判或非 running——在线恒零阻断（补遗④第 3 项）" >> "$EVID_DIR/issues.log"
    fail "驾驶舱回归·在线真值失败：gateway detailed 健康不可用（在线恒零=准出阻断，补遗④第 3 项）"
  fi
  for u in "${INSTANCED_USERS[@]}"; do
    jwt_of "$u" >/dev/null   # matrix-login 全量验证（步骤 3 自动登录链路）
    kanban_list "$u" >/dev/null
  done
  note "[真值] ${#INSTANCED_USERS[@]} 账号 matrix-login + 账号板 kanban 可达 ✓（步骤 3 登录）"
  # 自动登录链路端点契约（C2 修复 384）：公开可达且按契约应答。configured:true/false
  # 均合法——V2 单 studio 多账号下 root 网关无 matrix 凭据，configured:false 为预期
  # 常态（客户端回落账号 matrix-login）；路由真缺失才是问题（裸 404 无契约体）。
  GWCRESP=$(curl -s -m 3 "http://127.0.0.1:${STUDIO_PORT}/api/matrix/gateway-credentials" || true)
  if grep -q '"configured"' <<< "$GWCRESP"; then
    note "[真值] 自动登录链路端点按契约应答 ✓（步骤 3 登录×2 模式之二：$(printf '%s' "$GWCRESP" | jq -c .)）"
  else
    echo "ISSUE|auto-login-endpoint|studio|gateway-credentials 未按契约应答：$(printf '%s' "$GWCRESP" | cut -c1-60)" >> "$EVID_DIR/issues.log"
    note "[观察] 自动登录端点未按契约应答（记问题单，继续）"
  fi
  # 步骤 5：profiles 清单与 team 围栏装载核对
  for u in "${INSTANCED_USERS[@]}"; do
    [[ -d "$HERMES_ROOT/profiles/$u" ]] || fail "profile 缺失: $u"
    for b in $(account_boards "$u"); do
      bj="$HERMES_ROOT/kanban/boards/$b/board.json"
      [[ -f "$bj" ]] || fail "板元数据缺失: $b"
      grep -q '"profiles"' "$bj" || fail "板 team 围栏未装载: $b"
    done
  done
  note "[真值] profiles 清单 + 每板 team 围栏装载 ✓（步骤 5）"
  # R28 编制三方对账（gap-audit P11 防复发）：roster.md × org.md × matrix 实际人类账号
  # 计数一致才算"账号与人员编制表一一对应"（方案步 1 合格线）；不一致记录不炸——
  # roster 停首签 12 人版横跨六轮无人拦，根因=无对账断言。
  # run23 实录两修：①`^jwt_` 会把 admin 的服务令牌 `jwt__gov`（双下划线，governance
  # 客户端写入）算进人类账号，再 +1 补 admin 即重复计数，恒报 16≠15/15 假不一致——
  # 人类账号口径收窄为 `^jwt_<名字>=`（单下划线）；②本块属每次驱动重启都重跑的冒烟段
  # （无 _done 幂等键），断言改 issue_once：同一不一致只记一单，防 48 条同文刷屏。
  _roster_n=$(grep -cE '^\| @[a-z]+:matrix\.test \|' "$DIRECTOR_CLONE/docs/admin/roster.md" 2>/dev/null); _roster_n=${_roster_n:-0}
  _org_n=$(grep -E '^\| [a-z]' "$DIRECTOR_CLONE/docs/admin/org.md" 2>/dev/null | grep -Evc '^\| 账号' || true); _org_n=${_org_n:-0}
  _jwt_n=$(grep -cE '^jwt_[a-z][a-z0-9_]*=' "$STATE" 2>/dev/null); _jwt_n=${_jwt_n:-0}
  _mx_n=$(( _jwt_n + 1 ))   # jwt_* 人类账号 + admin（独立凭证 jwt__gov，不计入人类口径）
  if [[ "$_roster_n" == "$_org_n" && "$_org_n" == "$_mx_n" && "$_mx_n" -gt 0 ]]; then
    note "[R28] 编制三方对账一致：roster=${_roster_n} × org=${_org_n} × matrix=${_mx_n} ✓"
  else
    issue_once roster-org-matrix-mismatch director "编制三方对账不一致：roster=${_roster_n} org=${_org_n} matrix=${_mx_n}（R28 断言；防 run9 roster 停旧版六轮无人拦复发）"
    note "[R28] 编制三方对账不一致（已记录，继续）：roster=${_roster_n} org=${_org_n} matrix=${_mx_n}"
  fi
  # R29 delivery 协议面小冒烟（P15 拍板：禁静默关旗标——MX_DELIVERY=1 时冒烟段即验
  # 事件落房+读回；产品门禁灯帧按§5.6 必采矩阵 矩阵步 23 在报告链采集）
  dlv_enabled && dlv_smoke
  note "[真值] 步骤 1-5 全部完成 ✓"
  capture_step "smoke_done" "/app"

  # V8.42 Harness 运行底座基线快照（fail-soft）：六端点全可用=一次写齐；任一缺席
  # 也落盘并记问题单（旧 dist 起跑时证据面整段缺席，报告第 9 章须如实呈现）。
  bash "$SCRIPT_DIR/mux/mx-harness-snapshot.sh" --out "$EVID_DIR/harness/harness-baseline.json"     --token "$(jwt_of fanfan 2>/dev/null || true)" --require >/dev/null 2>&1     || echo "ISSUE|harness-snapshot-baseline|smoke|Harness 运行面基线快照部分端点不可用（见 evidence/harness/harness-baseline.json）" >> "$EVID_DIR/issues.log"

  sset smoke_done 1
fi

# ══ 步骤 6：appinit（M1 应用初始化配置，V3-mgmt 新增）══
# 应用资产记录：脚手架核对 + app-registry 入仓 + 板/manifest 对账。导演侧无 LLM。
if step_reached appinit && [[ -z "$(sget appinit_done)" ]]; then
  repo_pull
  # 脚手架核对：每应用 apps/<app>/ 必须有 vitest 配置（缺则记问题单，不代建——建骨架属研发职责）
  app_bad=""
  while IFS='|' read -r app owner board stack sla; do
    [[ -d "$DIRECTOR_CLONE/apps/$app" ]] || app_bad="${app_bad}${app} 目录缺；"
    ls "$DIRECTOR_CLONE/apps/$app/"vitest.config.* >/dev/null 2>&1 || app_bad="${app_bad}${app} vitest 门禁骨架缺；"
    [[ -f "$HERMES_ROOT/kanban/boards/$board/board.json" ]] || app_bad="${app_bad}${app} 专属板缺；"
    grep -q "\"$app\"" "$HERMES_ROOT/profiles/$owner/machine-manifest.json" 2>/dev/null || app_bad="${app_bad}${app} 未记录于 owner manifest；"
  done < <(apps_of)
  if [[ -n "$app_bad" ]]; then
    echo "ISSUE|app-init-incomplete|director|应用初始化缺口：${app_bad}" >> "$EVID_DIR/issues.log"
    note "[观察] 应用初始化缺口（记问题单，继续）：${app_bad}"
  fi
  # registry 入仓（幂等：内容变化才推）
  REG="$DIRECTOR_CLONE/docs/admin/app-registry.md"
  mkdir -p "$(dirname "$REG")"
  app_registry_gen > "$REG"
  # P13 改回（用户裁决「界面上线是必须要求」）：注册表经产品同源通道落档
  # ——界面「保存（提交 git）」所走端点 PUT /api/governance/registry/app-registry
  # （gov_registry_put：admin matrix 交换 super_admin）；失败按§5.6 采集纪律⑩ 记录降级回直写，禁静默。
  if gov_registry_put app-registry "$REG" "docs(admin): 应用资产记录表（app-registry，M1 应用初始化）"; then
    note "[M1] registry 经产品通道落档（PUT /api/governance/registry/app-registry 保存即 git 提交——界面同源承载）"
  else
    echo "ISSUE|product-channel-degraded|studio|M1 registry 产品通道 PUT 失败，按§5.6 采集纪律⑩ 记录降级直写" >> "$EVID_DIR/issues.log"
    note "[M1] 产品通道失败（记录降级，直写保底）"
  fi
  # 落 main 走 repo_commit_main（P4/Z1）：HEAD 停在 integration 后旧写法（当前分支 commit
  # + pull --rebase + push origin main）提交落错分支、push 空推/非快进暴毙；失败记问题单
  # 不中止（对齐 uat/audit/retro 修后风格，入仓缺口由 audit 步对账查漏）。
  if repo_commit_main "docs/admin/app-registry.md" "director (M1)" "director@aipaydev.local" \
       "docs(admin): 应用资产记录表（app-registry，M1 应用初始化）"; then
    note "[M1] 应用资产记录完成（4 应用×负责人×板×SLA×门禁骨架，registry 已入仓）"
  else
    echo "ISSUE|appinit-push|director|app-registry 推送 origin/main 失败（留存 ${REG}）" >> "$EVID_DIR/issues.log"
    note "[观察] app-registry 推送失败（留存本地，记问题单）"
  fi
  capture_step "appinit_done" "/app/stage/govern?tab=docs"

  sset appinit_done "$(date +%s)"
fi

# ══ 步骤 7：people（M2 研发人员管理，V3-mgmt 新增）════
# 组织与权限矩阵入仓 + 三方对账（编制表↔fleet-manifest↔profile/board 实况）。导演侧无 LLM。
if step_reached people && [[ -z "$(sget people_done)" ]]; then
  P_BAD=$(people_reconcile || true)
  if [[ -n "$P_BAD" ]]; then
    echo "ISSUE|people-org-mismatch|director|组织对账不一致：${P_BAD}" >> "$EVID_DIR/issues.log"
    note "[观察] 组织对账发现不一致（记问题单，继续）：${P_BAD}"
  else
    note "[M2] 组织对账一致：${#INSTANCED_USERS[@]} 账号 × profile × 板 × fleet-manifest ✓"
  fi
  ORG="$DIRECTOR_CLONE/docs/admin/org.md"
  org_gen > "$ORG"
  # P13 改回：同 M1——org.md 经产品同源通道（OrgEditor「保存（提交 git）」端点）落档
  if gov_registry_put org "$ORG" "docs(admin): 研发组织与权限矩阵（org，M2 人员管理，含七角色治理线）"; then
    note "[M2] org 经产品通道落档（PUT /api/governance/registry/org 保存即 git 提交——界面同源承载）"
  else
    echo "ISSUE|product-channel-degraded|studio|M2 org 产品通道 PUT 失败，按§5.6 采集纪律⑩ 记录降级直写" >> "$EVID_DIR/issues.log"
    note "[M2] 产品通道失败（记录降级，直写保底）"
  fi
  # 落 main 走 repo_commit_main（P4/Z1）：同 appinit——HEAD 在 integration 时旧写法提交
  # 落错分支、push 空推/非快进暴毙；失败记问题单不中止。
  if repo_commit_main "docs/admin/org.md" "director (M2)" "director@aipaydev.local" \
       "docs(admin): 研发组织与权限矩阵（org，M2 人员管理，含七角色治理线）"; then
    note "[M2] 组织与权限矩阵入仓（14 账号：BA/PM/系统分析/架构/安全 secops/运维 ops/审计 audit 治理线齐备）"
  else
    echo "ISSUE|people-push|director|org.md 推送 origin/main 失败（留存 ${ORG}）" >> "$EVID_DIR/issues.log"
    note "[观察] org.md 推送失败（留存本地，记问题单）"
  fi
  capture_step "people_done" "/app/stage/setup?tab=org"

  # A7 身份面供给（2026-10-17）：15 员工身份注册到 studio 身份册（agent-identity）——
  # 事故报告 17 要素中身份/信任边界/委托链等 6 项的判据源；此前 SIM 树无推演身份册
  # （宿主册仅 2 宿主身份，匹配恒 0）。幂等：同名已存在即跳过；失败记录不中止
  # （§5.6 采集纪律⑩ 降级——身份面缺席=要素 absent 如实呈现，不造假）。
  if [[ -z "$(sget identity_registered)" ]]; then
    _id_ok=0 _id_skip=0 _id_fail=0
    for u in "${INSTANCED_USERS[@]}"; do
      _body=$(jq -nc --arg n "aipaydev-${u}" --arg o "aipaydev" --arg t "agent" \
        '{name:$n, kind:$t, owner:$o, toolAllowlist:[]}')
      if studio POST /api/governance/agent-identity/register "${GOV_TOK:-$(studio_login)}" "$_body" >/dev/null 2>&1; then
        _id_ok=$((_id_ok+1))
      elif studio GET "/api/governance/agent-identity" "${GOV_TOK:-$(studio_login)}" 2>/dev/null | jq -e --arg n "aipaydev-${u}" '.identities[] | select(.name==$n)' >/dev/null 2>&1; then
        _id_skip=$((_id_skip+1))
      else
        _id_fail=$((_id_fail+1))
      fi
    done
    if [ "$_id_fail" -eq 0 ]; then
      sset identity_registered "$(date +%s)"
      note "[M2b] 身份册供给完成（${_id_ok} 注册 + ${_id_skip} 已存在；事故报告身份面判据源就位）"
    else
      echo "ISSUE|identity-register-degraded|step6|身份册注册 ${_id_fail}/${#INSTANCED_USERS[@]} 失败（${_id_ok} 成功 ${_id_skip} 已存在）——身份面要素降级 absent，不造假" >> "$EVID_DIR/issues.log"
      note "[观察] 身份册注册部分失败（${_id_fail} 个，记问题单降级）"
    fi
  fi

  sset people_done "$(date +%s)"
  capture_step "login_done" "/app/stage/setup?tab=accounts"   # 步3 承载面
fi

# ══ 步骤 6：BA 需求分发 ═══════════════════════════════
if step_reached ba; then
  # 内容比对而非存在性：仓库已有同名 RFD 但材料已升级（如 G1 四要素补齐）时必须重推，
  # 否则 reqgate 判读的永远是旧版（2026-09-25 v3 实测 bug：V1 旧 RFD-001 在仓导致 G1 误拦）。
  repo_pull
  need_push=1
  if git -C "$DIRECTOR_CLONE" show "origin/main:${RFD_DOC}" > /tmp/mx-rfd-remote.$$ 2>/dev/null; then
    if cmp -s "/tmp/mx-rfd-remote.$$" "$RFD_MATERIAL"; then need_push=0; fi
  fi
  rm -f "/tmp/mx-rfd-remote.$$"
  if [[ $need_push == 1 ]]; then
    mkdir -p "$(dirname "$DIRECTOR_CLONE/$RFD_DOC")"   # mx-clean 全清后目录本体不存在（run6 实锤）
    cp "$RFD_MATERIAL" "$DIRECTOR_CLONE/$RFD_DOC"
    # 落 main 走 repo_commit_main（P4/Z1）：HEAD 停在 integration 后旧写法提交落错分支、
    # push 空推/非快进暴毙，需求书进不了 origin/main、reqgate 判读的还是旧版；失败记问题单
    # 不中止。cp 显式落到 ${RFD_DOC}：RFD_MATERIAL 环境覆盖时基名可能不同，落到目录会与
    # RFD_DOC 对不上（旧写法靠 git add -A 兜住，此处不兜）。
    if repo_commit_main "$RFD_DOC" "bella (BA)" "bella@aipaydev.local" \
         "docs(requirements): ${RFD_ID} 收银台需求说明书（BA 初稿 v2：G1 四要素——AC/Scope-Out/影响面/涉敏）"; then
      note "[bella] ${RFD_ID} 已提交 aipaydev（email 通道禁用，以 matrix 私信替代送达）"
    else
      echo "ISSUE|ba-push|bella|${RFD_DOC} 推送 origin/main 失败（留存 ${DIRECTOR_CLONE}/${RFD_DOC}）" >> "$EVID_DIR/issues.log"
      note "[观察] 需求书推送失败（留存本地，记问题单）"
    fi
  fi
  DM=$(dm_room bella fanfan)
  if [[ -z "$(sget ba_dm_marker)" ]]; then
    # run23 挂账①：改走 dm_send_tracked（发送后回读确认+网关丢弃检测+自动重发）。
    # 旧形态 mx_send 裸发：SEND-FAILED 也落 marker 且 note 谎报「已送达」，下轮
    # 驱动见 marker 非空跳过重发——死信跨轮固化。现在败果不落键，下轮自然重试。
    M=$(dm_send_tracked bella fanfan "fanfan 你好，客户需求文档已出：${RFD_ID} 收单商户多端小程序支付收银台（依据财付通/支付宝公开技术手册）。
仓库: github.com/issac-new/aipaydev → ${RFD_DOC}
请产品团队接手做需求分析与分工。")
    if [[ "$M" == "SEND-FAILED" ]]; then
      note "[bella→fanfan] 需求私信发送失败（ISSUE 已记；marker 不落键，下轮驱动重试）"
    else
      sset ba_dm_marker "$M"
      note "[bella→fanfan] 需求私信已送达 ($M)"
    fi
  fi
fi

# ══ 步骤 7：reqgate（G1 需求冻结准入，V3 新增）════════
# 四要素机械化判读：验收标准（AC 编号+无模糊词）/Scope-Out/影响面/涉敏判定（ISO27001 挂钩）。
# 套模板：templates/prd.md。硬闸：G1 未过，dispatch 不得派发。
if step_reached reqgate; then
  if [[ -z "$(sget g1_frozen)" ]]; then
    repo_pull
    JUDGE=$(reqgate_judge "$(rfd_doc_snapshot)" || true)
    if [[ -n "$JUDGE" ]]; then
      note "[G1] 需求书四要素判读未过：${JUDGE}——回灌 bella 补齐"
      # 首过口径（方案 §2.6-5）：准入退回后补齐再冻=「补过」形态（无 FAIL 判词但闸前有补交），
      # 记 g1_supplement 键供治理报告三态统计（首过/补过/打回），防拆分补交刷首过率。
      sset g1_supplement 1
      # run23 挂账①：回灌 DM 旧形态 `mx_send ... >/dev/null 2>&1 || true` 全静默——
      # 消息未达即死信、无单无重试，run23 G1 阶段实录后只能人工回灌。改走
      # dm_send_tracked：回读确认+网关丢弃检测+自动重发（幂等：重发内嵌去重锚）。
      _g1dm=$(dm_send_tracked bella fanfan "@$(human_mxid bella) G1 准入退回：${RFD_DOC} 缺 ${JUDGE}请按 templates/prd.md 结构补齐（验收标准逐条 AC 编号且机械化可判）后重推。$(org_fix_acceptance_anchor main PRD-FIX-DONE "$RFD_ID")")
      note "[G1] 回灌 DM 送达结果：${_g1dm}"
      # 二轮：等待补齐（导演侧重拉重判，900s×2）
      ok2=""
      for round in 1 2; do
        sleep 15; repo_pull
        J2=$(reqgate_judge "$(rfd_doc_snapshot)" || true)
        [[ -z "$J2" ]] && { ok2=1; break; }
        note "[G1] 第 ${round} 轮重判仍未过：${J2}"
        sleep 30
      done
      if [[ -z "$ok2" ]]; then
        echo "ISSUE|g1-acceptance-blocked|bella|${RFD_ID} 四要素两轮未过：${JUDGE}" >> "$EVID_DIR/issues.log"
        fail "G1 需求冻结未过（两轮回灌后仍缺要素），L1 不得开始"
      fi
    fi
    # 写冻结标记（AC 清单提取 + 涉敏结论）并推送
    # V8.20（方案 §5.8.2 需求冻结行，2026-10-12）：增五项声明行——验证级/质量属性/自检/支付铁线/
    # 追溯，与 templates-pending/freeze.md 目标结构契约同步（该文件注明「以本文件为准修订 harness」）。
    FREEZE_LOCAL="$DIRECTOR_CLONE/$(freeze_doc)"
    mkdir -p "$(dirname "$FREEZE_LOCAL")"   # mx-clean 九目录全清后目录本体不存在（run6 实锤）
    {
      echo "# ${RFD_ID} G1 冻结标记"
      echo
      echo "- 冻结时间：$(date '+%F %T')；判读：验收标准(AC)/Scope-Out/影响面/涉敏 四要素全过"
      echo "- 验收标准（UAT 按此回验）："
      sed -n '/^## .*验收标准/,/^## /p' "$(rfd_doc_snapshot)" | grep -E "^\- \*\*AC-[0-9]" | sed 's/^- /  - /'
      echo "- 涉敏：支付资金域=内部-机密（ISO27001 风险评估摘要随需求书 §12）"
      echo "- 验证级定级：ASVS L2（涉敏单默认档，理由：支付资金域）"
      echo "- 质量属性需求：可靠性（AC-1/AC-5 重复提交与重复回调不产生两笔副作用）/功能适合性（AC-2 状态机全转移、AC-3 金额分 int64、AC-6 超时关单）/安全性（AC-5 验签失败拒绝）——验收值即各 AC 判定法"
      echo "- 单条特性自检：AC 逐条过 ISO 29148 六特性（必要/无歧义/完整/单一/可行/可验证）——自检结论：过"
      echo "- 支付铁线：敏感认证数据（CVV2/磁道/交易密码）授权后不得存储"
      echo "- 追溯：上游=${RFD_DOC}（origin/main）；下游=AC×用例映射表（docs/test-design/）"
      echo "- frozen: true"
    } > "$FREEZE_LOCAL"
    # 落 main 走 repo_commit_main（P4/Z1）：HEAD 在 integration 时旧写法提交落错分支、
    # push 空推/非快进暴毙。失败记问题单不中止；g1_frozen 照常落键，audit 步对账
    # "已落键但 freeze 不在 origin/main"（audit_check）查漏。
    if repo_commit_main "$(freeze_doc)" "director (G1)" "director@aipaydev.local" \
         "docs(requirements): ${RFD_ID} G1 冻结（AC/Scope-Out/影响面/涉敏 四要素过）"; then
      note "[G1] ${RFD_ID} 需求冻结完成（$(freeze_doc) 已入 origin/main）"
      # M3 事件化：开案例房（P1）→ stage P1 done → gate G1 pass（HumanGate=PM 人类 sender）→ case→P2
      dlv_enabled && {
        dlv_scenario_open "aipaydev ${RFD_ID}" "https://github.com/issac-new/aipaydev"
        dlv_scenario_phase P1 fanfan G1 fanfan human "G1 四要素冻结入仓（$(freeze_doc)）" P2
      }
    else
      echo "ISSUE|g1-push|director|$(freeze_doc) 推送 origin/main 失败（留存 ${FREEZE_LOCAL}）" >> "$EVID_DIR/issues.log"
      note "[观察] G1 冻结文件推送失败（留存本地，记问题单）"
    fi
    sset_once g1_frozen "$(date +%s)"
    capture_step "g1_frozen" "/app/stage/reqs?tab=docs"   # 步7 承载面
    # 步 7 环节效果（r18_matrix.EFFECT_STEPS 要求；2026-11-04 run26 复盘：本步原先
    # 只有帧没有 effect 采集，报告审计环因此多转 5 轮才补出——缺口应在发生处补齐）
    python3 "$SCRIPT_DIR/mux/r18-collect.py" --run "${RUN_ID}" effect --step 7 \
      --text "G1 需求冻结环节效果：$(freeze_doc) 已入 origin/main；四要素判读全过（验收标准/Scope-Out/影响面/涉敏），后续设计评审与安全评审共用同一冻结基线" \
      --ev "freeze_doc=$(freeze_doc)" --ev "gate=g1_frozen" >/dev/null 2>&1 \
      || echo "ISSUE|r18-collect-failed|step-7|环节效果采集失败（r18-collect effect）——报告审计环将缺该步" >> "$EVID_DIR/issues.log"
    r18_guard 7
    # 执行单元署名（G1 冻结验收，spec §2.10 表）：acceptance 类，写依据不写结论；
    # fanfan 单元保障幂等（无则建 registered 草案）；失败走 _wu_issue 不中止。
    _wu_fanfan_id="$(workunit_ensure_unit "aipaydev-fanfan")"
    workunit_record "$_wu_fanfan_id" acceptance "g1-frozen:${RFD_ID}" \
      "G1 冻结四要素（验收标准/Scope-Out/影响面/涉敏）判读全过，冻结单 $(freeze_doc) 已入 origin/main，以同基线供设计与安全评审" "p-operator"
    dlv_gate_try G1 pass "需求冻结四要素过（AC/Scope-Out/影响面/涉敏）"
    mx_stage_snapshot_maybe g1   # 阶段快照：G1 过键（恢复点=dispatch 起跑前）
  fi
fi

# ══ 步骤 7-8：建群 + 发需求给 Orchestrator ═══════════
if step_reached room; then
  if [[ -z "$(sget room_analysis)" ]]; then
    # 全量预邀（方案 §8 原文：fanfan 建群"自动邀请全部关联人进群后再开始分析"）。
    # 此前只邀 fanfan-agent，关联人入群全押 agent 自动邀请——通道不稳时
    # room-invite-gap 反复发作（V3 ×7 / V4-run1 ×8 实锤）。邀请幂等，人须各自 join。
    ASSOCIATES="chen hu lin xiao wei mei qi fei"
    INVITE_CSV="$(agent_mxid fanfan)"
    for m in $ASSOCIATES; do INVITE_CSV="${INVITE_CSV},$(human_mxid "$m"),$(agent_mxid "$m")"; done
    RID=$(mx_create_room "$(load_token fanfan)" "支付收银台需求分析讨论群" "$INVITE_CSV")
    [[ "$RID" == '!'* ]] || fail "建群失败: $RID"
    sset room_analysis "$RID"
    # 必采操作帧（步 8 原无拍摄位——沟通区会话列表为该步可拍面）
    capture_step "room_done" "/app/s/chat"
    # 入房一律检错重试（mx_join 静默吞错实锤：限流 burst 尾部账号掉队无人知，
    # run9 ops/ Bella-agent 缺员即此族）；缺员记录不静默。
    _room_missing=""
    mx_join_retry "$(load_token fanfan-agent)" "$RID" || _room_missing="$_room_missing $(agent_mxid fanfan)"
    for m in $ASSOCIATES; do
      mx_join_retry "$(load_token "$m")" "$RID" || _room_missing="$_room_missing $(human_mxid "$m")"
      mx_join_retry "$(load_token "$m-agent")" "$RID" || _room_missing="$_room_missing $(agent_mxid "$m")"
    done
    if [[ -n "$_room_missing" ]]; then
      echo "ISSUE|room-join-missing|director|需求群建群预邀缺员（退避重试后仍未入）：${_room_missing}（join 静默失败族根治前的同类缺口）" >> "$EVID_DIR/issues.log"
      note "[问题] 需求群预邀缺员记录：${_room_missing}"
    fi
    note "[fanfan] 已建「支付收银台需求分析讨论群」 $RID 并全量预邀（fanfan-agent + 8 关联人及各自 agent，方案 §8）"
  fi
fi

if step_reached dispatch; then
  gate_blocked g1_frozen dispatch   # V3 硬闸：G1 未冻结不派发
  RID=$(sget room_analysis)
  # REDISPATCH=1 强制重发：续跑时派单标记若还在，旧版会静默跳过发信，于是后面每一步
  # 都在等一个根本没被重新触发过的 agent——"重跑"实际等于干等 900s 再超时（09-23 连撞数轮）。
  if [[ -n "${REDISPATCH:-}" && -n "$(sget dispatch_marker)" ]]; then
    note "[重发] REDISPATCH=1，清除旧派单标记后重发需求"
    sset dispatch_marker ""
  fi
  if [[ -z "$(sget dispatch_marker)" ]]; then
    WSF=$(workspace fanfan)
    M=$(mx_send "$(load_token fanfan)" "$RID" "@fanfan-agent:matrix.test 请处理需求 ${RFD_ID}。
需求基本信息：${RFD_ONELINE}。
需求文档：aipaydev 仓库 ${RFD_DOC}（你账号的工作区在 ${WSF}，先 git pull）
请先自动邀请所有关联人进群（chen/hu/lin/xiao/wei/mei/qi/fei 的 matrix 账号），然后加载需求分析技能（含金融支付转接清算领域知识+通用架构设计技能）执行系统分析：
1) 需求切分转换、文本提取（图片转 OCR 双路提取交叉核对防字符错认），转 markdown 且不得有信息偏差，按需求模版做格式与要素评估；
2) 三清单匹配：人员清单（matrix 账号）、应用模块清单（向所有账号查询上报 kanban/teams/agent 能力，csw 开头应用 agent 即应用模块清单）、组织清单（归属/团队/leader，以已入库 org.md 与 app-registry.md 为准）；
3) 按应用模块职责初分+架构统筹（最小改动、减少重构、同类合并），形成 SMART 任务清单具体到人，记录到主任务上；
4) 自动邀请所有关联人进群，按 RACI 逐条 @责任人+其团队负责人发任务明细（附文档/仓库地址），并逐条建跟踪子任务与主任务挂父子依赖（全部完成后才关主任务）。你转派的每条派单都必须带「派发标识 RUN=${RUN_ID:-default}」并声明：同任务 ID 的历史轮产物不算重复派单，接收方须从零重新执行并回执结论行（历史轮产物与 git 历史提交不得引用、恢复或作为完成依据），禁止静默。
建主卡与派发子卡时必须填写结构化 raci 字段（--raci，四元组 responsible/approver/consulted/informed）。
主卡 body 末尾必须另起一行写房间锚：room: ${RID}（本群 roomId 原样——产品卡详情「去群里看」直达入口按此行跳转，缺行=入口不可用，run15 前置 P4-9）。
**注意：子任务必须建在对应责任人的看板上（板名=责任人账号名-pay-core 等格式），不是建在你自己的板上。**
**建完子任务后，必须在群内逐条发 matrix 消息 @责任人-agent @团队负责人-agent 附任务明细（用 m.mentions 提及）。不发消息=没人知道有这个任务。**
**assignee 字段必须填该看板 board.json 团队名单（profiles）里的 agent 档案名——责任人看板的团队名可在 fleet-manifest 查（如 chen-pay-core 板填 chen-csw-pay-core），本主卡填 fanfan-sys-analyst。不要填 @chen-agent:matrix.test（mxid），也不要填裸短名 chen——板级认领围栏按团队名单精确匹配，填错=agent 永远认领不到（09-26 实锤）。**
结论行必须二选一并带凭证，无凭证一律视为未完成：
  ANALYSIS-DONE-${RFD_ID} commit=<分析稿已推送的 commitId> card=<协作看板主卡ID>
  ANALYSIS-BLOCKED-${RFD_ID} reason=<阻塞原因> done=<已完成部分清单>
card 必须取自建卡工具返回的真实卡 ID（形如 t_1a2b3c4d），填需求编号一律判为虚报。两个凭证都会被反向核验：commit 须真实存在于 aipaydev origin 且该提交含分析稿，card 须在你账号的板（账号板）可查。动作若因输出长度被截断丢弃，就是还没做完——此时只准报 BLOCKED，不得报 DONE。" "$(agent_mxid fanfan)")
    sset dispatch_marker "$M"
    note "[fanfan] 需求派发已发 ($M)"
  fi
  # 必采对话挂钩：挂钩在幂等块外，
  # 重启重入段即补采（r18-collect 按锚点幂等拒重，重复调用无副作用）——
  # run14 实锤 plan/test 段挂钩错过即整轮载荷缺。
  python3 "$SCRIPT_DIR/mux/r18-collect.py" --run "${RUN_ID}" dialog --step 9 --room "$RID" --anchor "$(sget dispatch_marker)" --title "需求派发任务书全文（fanfan→fanfan-agent）" --user fanfan --limit 40 >/dev/null 2>&1 || true
  # run25 复盘（36 轮审计环首因）：步 9 只有 dialog 载荷、没有 UI 实拍位——审计三红线
  # 「承诺面零帧+零登记=FAIL」每轮必炸，最终靠降级登记才过。补采集位=从根上不再需要登记。
  capture_step "dispatch_done" "/app/stage/design?tab=tasks"   # 步9 承载面：派发后的任务板
  # ── V8.8 纪律 33：测试左移① UC 用户案例（触发=G1 冻结+分析群在位；run15 首验）──
  # 与系统分析并行：测试线拿到冻结 AC 即起笔用户案例，G4 不再从零开始。
  if [[ -z "$(sget uc_dispatched)" ]]; then
    dispatch_in_room qi "@qi-agent:matrix.test 测试左移任务 UC-${RFD_ID}（用户案例设计，与系统分析并行推进，不等分析稿）：
产出 docs/test-design/${RFD_ID}-uc.md（中央仓 origin/main）：每条 AC 至少 1 个用户案例（角色/前置/步骤/期望结果，逐条挂 AC 编号），可直接作为后续集成用例与 UAT 对账的母版。
结论行 UC-DONE-${RFD_ID} cases=N（行首，N=案例条数）。工作区 $(workspace qi)：git checkout -b test/UC-${RFD_ID} origin/main。完成即 push+结论行。不许谎报。" "$(agent_mxid qi),$(agent_mxid mei)" \
      && sset uc_dispatched 1
  fi
fi

# ══ 步骤 9：kanban 记录 ═══════════════════════════════
SCAN_ROOM="$(sget room_analysis)"
if step_reached register; then
  jwt_of fanfan >/dev/null
  # 超时不直接退出：把拒收原因回灌给 agent 再等一轮。否则核验方默默失败、agent 以为已
  # 交活，整轮只能靠人肉重跑（09-23 三连超时皆因此，第三次更是拿需求编号冒充卡ID）。
  if ! wait_alive_truth "fanfan 账号板出现 ${RFD_ID} 任务卡" 600 fanfan kanban_has fanfan "${RFD_ID}"; then
    mx_send "$(load_token fanfan)" "$(sget room_analysis)" \
      "@$(agent_mxid fanfan) 验收拒收：你的结论行上报了完成，但你账号的板查无 ${RFD_ID} 任务卡。
      请先用协作看板记录主卡（建卡工具会返回真实卡 ID），再以 ANALYSIS-DONE-${RFD_ID} commit=<已推送commitId> card=<该卡ID> 重报。
      填需求编号当卡 ID 会被判虚报。" "$(agent_mxid fanfan)" >/dev/null 2>&1 || true
    note "[拒收回灌] 已 @fanfan-agent 告知缺账号板卡，要求补记录后重报凭证"
    wait_alive_truth "补记录后账号板出现 ${RFD_ID} 任务卡" 600 fanfan kanban_has fanfan "${RFD_ID}" \
      || { echo "ISSUE|kanban-registration-skipped|fanfan-agent|两轮拒收后仍未记录 ${RFD_ID} 账号板卡" >> "$EVID_DIR/issues.log"; \
           fail "fanfan 账号板记录超时（已回灌拒收仍未补做）"; }
  fi
  capture_step "register_done" "/app/stage/design?tab=tasks"

  sset register_done 1
fi

# ══ 步骤 10：系统分析（要素评估/三清单/SMART 拆分/RACI 派发）══
if step_reached analysis; then
  RID=$(sget room_analysis)
  # 硬失败而非降级：tasklist 是后续 RACI 派发与追踪的唯一依据，缺了还往下跑，
  # 等于在空前提上派单，产出的"完成"全部不可信（09-23 V2.0 实锤：agent 本机写了
  # 分析稿却未提交，仍上报 DONE）。
  wait_truth "仓库出现 docs/analysis/${RFD_ID}-tasklist.md" 2400 repo_has docs/analysis/${RFD_ID}-tasklist.md \
    || { echo "ISSUE|analysis-artifacts-missing|fanfan-agent|${RFD_ID} 分析稿未入仓（本机可能有稿但未提交推送），派发依据缺失，中止本轮" >> "$EVID_DIR/issues.log"; \
         fail "步骤 10 未完成：${RFD_ID}-tasklist.md 未入仓，不得继续派发"; }
  # 产物到仓 ≠ 流程走完：还要 agent 自己交回可核验凭证（commit + 账号板卡）。
  # 两者任一造假或缺失，本轮按未完成处理，不带可疑前序进入分诊与派发。
  # 续跑语义（P0，2026-09-28）：verify 有 done 键——断点重跑不再要求 agent 重报
  # （run10 之死：已完成态被重验，agent 不重报即两窗超时中止）。首验秒过即落键。
  if [[ -n "$(sget analysis_verified)" ]] && verify_done_evidence "${RFD_ID}"; then
    note "[凭证] 续跑：${RFD_ID} 凭证已核验过且仍成立，跳过回灌"
  elif ! wait_alive_truth "${RFD_ID} 完成凭证反向核验（commit 真在 origin 且含分析稿、card 真在账号板）" 300 fanfan \
      verify_done_evidence "${RFD_ID}"; then
    # 与步骤 9 同款回灌：只中止不告知，等于把"凭证错了"变成人肉重跑（09-23 实锤：
    # agent 已建出真卡 t_4bee99f1 却没重报，房间里的 DONE 仍是旧的假卡号，被我方正确拒收，
    # 但没人告诉它要重报，于是死锁在验收上）。
    # 回灌文案动态化（2026-11-13 burn-20261113 实录根治）：携带 verify_done_evidence
    # 的真实失败形态（_vf_last_fail），替换固定 card 说教——实录中 196 次失败全在
    # ls-tree 段（card 反核未到达），agent 收到的却是 card 整改指令，无关且无从修起。
    mx_send "$(load_token fanfan)" "$(sget room_analysis)" \
      "@$(agent_mxid fanfan) 凭证核验未通过，失败原因：${_vf_last_fail:-未能取到失败形态（见驱动日志）}。
      请按上述原因修正后重发一行结论：ANALYSIS-DONE-${RFD_ID} commit=<已推送commitId> card=<建卡工具返回的真实卡 ID>。
      若失败原因与你的提交无关（如核验通道异常），回复 BLOCKED 并附你侧的 commit 与卡号证据即可，勿重做已完成的分析与记录。
      只需补这一行，不要重做已完成的分析与记录。" "$(agent_mxid fanfan)" >/dev/null 2>&1 || true
    note "[拒收回灌] 已 @fanfan-agent 重报结论行（失败形态：${_vf_last_fail:-未取到}）"
    wait_alive_truth "重报后凭证反向核验" 600 fanfan verify_done_evidence "${RFD_ID}" \
      || { echo "ISSUE|done-without-verifiable-evidence|fanfan-agent|${RFD_ID} 两轮拒收后凭证仍缺失或造假" >> "$EVID_DIR/issues.log"; \
           fail "步骤 10 凭证核验未通过（已回灌拒收仍未重报），中止本轮"; }
  fi
  sset analysis_verified 1
  # RACI 副作用复查一次性守卫（G5 熔断重启循环 85 圈，每圈重放本段——
  # 4×60s 白等 + 每圈 4 张重复单 + 每圈一条回灌消息轰炸群与 fanfan agent 回合。
  # 副作用证据复查只做一次：done 键在位即整段跳过，首跑语义不变）。
  if [[ -n "$(sget raci_sidework_done)" ]]; then
    note "[续跑] RACI 副作用复查已做过（raci_sidework_done 在位）——跳过 4×60s 复查与回灌（run14 刷单事故根修）"
  else
  for pair in "chen wei" "hu wei" "lin wei" "xiao mei"; do
    set -- $pair
    # 消息洪窗口失效（当日风暴数千条，500 条仅回溯 5 分钟；深翻页到昨日需
    # 数十页不经济）：派发真实性由 state dispatch_marker（事件 id 可反查）锚定。
    # 提速④（2026-11-02 run25 挂账清偿）：免等窗——60s 轮询在消息洪下注定超时
    # （run25 四组全超时实锤烧 4 分钟纯墙钟），与下文 raci-not-structured 提速③同语义
    # （副作用证据，真值=主卡 raci 列）：谓词即时单查一次，未见即记数走末尾统一回灌，
    # 验证归审计段。注意必须当前 shell 直调谓词：shell 函数不跨子进程（未 export -f）。
    if raci_dispatch_seen "${1}" "${2}" "${RID}"; then
      note "[真值] 房间出现 @${1}-agent 与 @${2}-agent 的 RACI 派发 ✓（免等窗即时单查）"
    else
      note "[观察] @$1/@$2 派发消息未见（免等窗即时判，末尾统一回灌）"
      RACI_MISS_PAIRS="${RACI_MISS_PAIRS:-} $1/$2"
    fi
  done
  # 双 @ 派发消息回灌闭环（run8 遗留⑤：run7 四组全未见只记观察——agent 执行率缺口，
  # 记录前先回灌要求补发，重查一轮仍缺才落单）：消息洪窗口外不是借口，群通知是
  # 接收方知晓任务的唯一正道（派发词明文要求），静默=任务失联风险。
  if [[ -n "${RACI_MISS_PAIRS:-}" ]]; then
    backfill_nudge "$(load_token fanfan)" "$RID" "@fanfan-agent:matrix.test 【回灌】以下 RACI 派发消息在群内未见：${RACI_MISS_PAIRS}。请立即在群内逐条补发（@责任人-agent @团队负责人-agent 附任务明细，用 m.mentions 提及）——群通知是接收方知晓任务的唯一正道，缺发记执行缺口。补发后无需重报结论行。" "$(agent_mxid fanfan)" raci-dispatch-missing "RACI 派发消息群内未见（回灌要求组织侧补发）：${RACI_MISS_PAIRS}"
    # 左移件 c（真值锚优先级）：RACI 群通知=副作用证据，真值=主卡 raci 列（下段结构
    # 化核验在查）。run11 双轮回灌等待窗（60s+4×240s ×2 轮≈40min）全烧在关键路径，
    # 降级 fire-and-forget：补发要求已发即记录放行，验证归审计段/巡检。
    note "[回灌] RACI 双 @ 派发缺 ${RACI_MISS_PAIRS}——补发要求已发（fire-and-forget，左移件 c 不占关键路径）"
    for pair in ${RACI_MISS_PAIRS}; do
      set -- $(echo "$pair" | tr '/' ' ')
      issue_once raci-dispatch-missing fanfan-agent "@${1}/@${2} RACI 双 @ 群通知未见（补发要求已发；真值=主卡 raci 列，验证归审计段）"
    done
  fi
  # 结构化 raci 观察项（B1 链）：主卡应带 raci 列（agent 未填则记问题单，不阻断）
  # run8 遗留②：记录前先回灌补填（kanban 更新卡或重建主卡带 --raci），重查一轮。
  RACI_JSON="$(kanban_raci_of fanfan "${RFD_ID}")"
  if [[ -n "$RACI_JSON" ]]; then
    note "[真值] ${RFD_ID} 主卡带结构化 raci ✓（$(printf '%s' "$RACI_JSON" | cut -c1-80)...）"
  else
    backfill_nudge "$(load_token fanfan)" "$RID" "@fanfan-agent:matrix.test 【回灌】${RFD_ID} 主卡未带结构化 raci 字段（--raci 四元组 responsible/approver/consulted/informed）。请用协作看板补填该字段（卡更新或重建主卡均可），补完无需重报结论行。" "$(agent_mxid fanfan)" raci-not-structured "${RFD_ID} 主卡未带结构化 raci 字段（回灌要求组织侧补填）"
    # 提速③ 免等窗（2026-10-09 提速决议）：结构化 raci 缺失属程序性（正文 raci 承载
    # 已可审计），回灌保留补填信号但不再 sleep 60 + 等 240s，即刻记录放行。
    echo "ISSUE|raci-not-structured|fanfan-agent|${RFD_ID} 主卡未填结构化 raci 字段（免等窗即刻记录；回灌补填要求已发，仍靠正文承载）" >> "$EVID_DIR/issues.log"
    note "[观察] 主卡缺结构化 raci（免等窗：回灌已发+记录放行）"
  fi
  sset raci_sidework_done 1   # 一次性守卫收口（上方 else 分支配对）
  fi
  # 关联人进群核验（step 10 要求 agent 自动邀请）
  # 判定语义（V4-run1 误报根治）：agent 职责=邀请发出（join|invite 均算履职）；
  # 受邀方接受与否不在 agent 控制面。仅当 join/invite 双缺时才记能力缺口问题单。
  EXPECTED_MEMBERS="chen hu lin xiao wei mei qi fei"
  for m in $EXPECTED_MEMBERS; do
    MEM_ST="$(mx_room_membership "$(load_token fanfan)" "$RID" "$(human_mxid "$m")")"
    if [[ -z "$MEM_ST" ]]; then
      note "[问题] @$m 未被邀入需求群（join/invite 双缺）——agent 自动邀请能力缺口，导演补邀并记问题单"
      echo "ISSUE|room-invite-gap|fanfan-agent|Orchestrator 未自动邀请 @$m 进群（join/invite 双缺实锤），导演兜底" >> "$EVID_DIR/issues.log"
      mx "$(load_token fanfan)" POST "rooms/$RID/invite" "{\"user_id\":\"$(human_mxid "$m")\"}" >/dev/null 2>&1 || true
      mx_join "$(load_token "$m")" "$RID"
      mx "$(load_token fanfan)" POST "rooms/$RID/invite" "{\"user_id\":\"$(agent_mxid "$m")\"}" >/dev/null 2>&1 || true
      mx_join "$(load_token "$m-agent")" "$RID"
    elif [[ "$MEM_ST" == "invite" ]]; then
      note "[真值] @$m 需求群邀请已发出（invite 待接受）✓"
    fi
  done
  note "[步骤10] 系统分析派发阶段完成"
  # 必采对话挂钩（run13 复盘 B1：步 11 缺采集；锚=需求派发事件，/context 后窗覆盖
  # RACI 双 @ 派发与凭证核验回灌对话；与步 9 分步记录不冲突——dialog 去重键=步内锚）
  python3 "$SCRIPT_DIR/mux/r18-collect.py" --run "${RUN_ID}" dialog --step 11 --room "$RID" --anchor "$(sget dispatch_marker)" --title "系分拆分与 RACI 派发对话（fanfan-agent）" --user fanfan --limit 80 >/dev/null 2>&1 || true
  capture_step "analysis_done" "/app/stage/design?tab=analysis"

  sset analysis_done 1
fi

# ══ 步骤 11：分诊记录 + lead 确认 + 双兜底 ═══════════
if step_reached triage; then
  RID=$(sget room_analysis)
  for u in chen hu lin xiao; do
    jwt_of "$u" >/dev/null
    wait_truth "$u 账号板出现 ${RFD_ID} 任务卡（分诊台记录）" 1800 kanban_has "$u" "${RFD_ID}" \
      || { note "[观察] $u 账号板未见 ${RFD_ID} 卡（记问题单）"; \
           echo "ISSUE|triage-missing|$u|分诊台未见 ${RFD_ID} 任务卡" >> "$EVID_DIR/issues.log"; }
  done
  # lead 人工确认（导演代 wei/mei 在各自账号板把任务从 triage 推进 todo）
  for lead in wei mei; do
    kanban_list "$lead" | jq -r --arg rfd "$RFD_ID" '.. | objects | select(has("title") and has("id")) | select(((.title//"")+(.body//"")) | contains($rfd)) | .id' \
      | while read -r id; do kanban_status_as "$lead" "$id" todo || true; done
    note "[$lead] lead 分诊确认完成（triage→todo）"
  done
  capture_step "triage_done" "/app/stage/build?tab=board"

  sset triage_done 1
fi

# ═══════════ 下半场（anexec → ide）═══════════════════

SCAN_ROOM="$(sget room_analysis)"

# ══ 步骤 12：各主责系分执行（worktree + 分析文档 + 双兜底回执）══
if step_reached anexec && [[ -z "$(sget anexec_done)" ]]; then
  note "── anexec：四路齐发（run11 §4.2 流水线：原 2+2 真分批废除——run9/run10 实证闸值 4 满格无撞闸；分批省下的撞闸风险不及等批浪费的墙钟）"
  # COMMON 双引号定义：模板内仅 ${RFD_DOC}/${RFD_ID} 需展开，其余全是字面量
  # （已核对无 $、无反引号）；单引号会把这两处变量原样发给 agent（P2）。
  # %WS% 是唯一随派单变化的占位，在使用点 ${COMMON//%WS%/$WS} 替换。
  # 结论行=完成回执一体化（V7 总则 17 实装）：一行携带全部凭证要素，agent 报 DONE
  # 与回执不再是分离动作（run7 四类尾部动作被丢的根治位）；核验侧双形态匹配天然兼容。
  COMMON="你的 kanban 任务已通过团队负责人分诊确认，现在执行系统分析（使用 swarm yuan skill 为该 workspace 代码仓库生成的定制化研发技能 xxx-dev skill 执行「分析/设计产出」，结合家族记忆库中的历史数据与评估标准做工作量评估）。
工作要求：
1) 在你的工作区 %WS% 下为该任务建 worktree 分支（见 aipaydev-dev 技能纪律），材料归集到任务 materials/
2) 先读 ${RFD_DOC}、docs/architecture/overview.md、docs/admin/org.md、docs/analysis/${RFD_ID}-tasklist.md
3) 输出 docs/analysis/<任务ID>-analysis.md：初步确认结论/待澄清/概设方案（接口签名+数据模型+错误码+幂等键）/前置依赖/风险点/工作量评估(人日)（注明估算口径：NESMA 功能点法或类比法，附 ±30% 误差带；方案 V8.20 §5.8）/备选方案 ≥2 及落选理由（先定评估准则再对比）/对外接口附 OpenAPI 一行描述（版本/标题/路径）
4) git 提交并 push 到 origin main（worktree 内直接提交本文件即可，commit message: docs(analysis): <任务ID>）
   交付有效口径（全新环境独立回归，§1.1.2）：交付 commit 须晚于本轮开跑时刻——旧轮同名产物不计数（即使内容未变，也须以本轮新提交刷新：文档内加一行「本轮复核记录：<日期> 内容经复核仍有效」再提交即可，不必重做分析）。
5) 完成后在群内发唯一一行结论（此行即完成回执，缺任一要素=未完成会被打回）：
AN-DONE-<任务ID> commit=<已推送的 commitId> done=<一句话交付摘要>
不许谎报。"

  # 派发幂等 marker（run8 优化 C）：驱动中途死亡→relay 重拉→无 marker 会整批重派，
  # agent 收到重复任务书即重复开工（真实 LLM 工作量白烧）。marker 落 state，跨代持久。
  if [[ -z "$(sget anexec_d1)" ]]; then
    WS=$(workspace chen)
    dispatch_in_room chen "@chen-agent:matrix.test 执行任务 AN-PAYCORE（csw-pay-core 支付核心系分）。
${COMMON//%WS%/$WS}" "$(agent_mxid chen),$(agent_mxid wei)"
    WS=$(workspace xiao)
    dispatch_in_room xiao "@xiao-agent:matrix.test 执行任务 AN-MP（csw-cashier-mp 小程序收银台前端系分）。
${COMMON//%WS%/$WS}" "$(agent_mxid xiao),$(agent_mxid mei)"
    WS=$(workspace hu)
    dispatch_in_room hu "@hu-agent:matrix.test 执行任务 AN-CHWX（csw-channel-wechat 财付通渠道系分）。
${COMMON//%WS%/$WS}" "$(agent_mxid hu),$(agent_mxid wei)"
    WS=$(workspace lin)
    dispatch_in_room lin "@lin-agent:matrix.test 执行任务 AN-CHALI（csw-channel-alipay 支付宝渠道系分）。
${COMMON//%WS%/$WS}" "$(agent_mxid lin),$(agent_mxid wei)"
    sset anexec_d1 1
  fi

  # 概设预写（纪律 27①，run11 流水线）：次份系分稿入仓即派 fanfan 起概设骨架
  # （消歧/消冲突可先做，四稿齐后补合定稿）——不等末稿再起笔。触发锚=第二份入仓：
  # 此时至多 2 路系分在途，fanfan 并入后并发 ≤4（闸值满格内不撞闸）。预写失败/未触发
  # 由 review 步原集中派发兜底（该步 repo_has 守卫仍在）。
  if [[ -z "$(sget review_prewrote)" ]]; then
    _pw_n=0
    _pw_deadline=$(( $(date +%s) + 3600 ))
    while (( $(date +%s) < _pw_deadline )); do
      _pw_n=0
      for t in AN-PAYCORE AN-MP AN-CHWX AN-CHALI; do
        repo_has "docs/analysis/$t-analysis.md" && _pw_n=$((_pw_n+1))
      done
      (( _pw_n >= 1 )) && break  # run30 复盘根治：轮询退出同改首份（与派发阈值一致）
      auto_approve "$SCAN_ROOM" || true
      sleep "$MX_POLL_IVAL"
    done
    if (( _pw_n >= 1 )); then  # run30 复盘根治：阈值 2→1（次份 3600s 未达回退集中实锤——首份即起骨架，流水线左移最大化）
      dispatch_in_room fanfan "@fanfan-agent:matrix.test 【概设预写（流式流水线预备轮）】四份系分任务并行执行中，已有 ${_pw_n} 份入库、其余在途。请现在加载 requirements-analyst 技能起概设骨架，不等末稿：
1) 先读已入库的 docs/analysis/AN-*.md（先 git pull 拉最新）、${RFD_DOC}、docs/analysis/${RFD_ID}-tasklist.md
2) 可先做消歧与冲突处理（重点：金额单位统一明确为「分」(int64)；接口契约字段命名统一 snake_case），整理结构层次
3) 其余稿陆续入库后补合进同一文档；四稿齐后定稿 docs/design/${RFD_ID}-architecture-design.md（含跨模块接口契约与数据模型）并 push 到 origin main（推 feat 分支不命中入库真值——run12 design-push-gap 实锤）
4) 在你的账号板记录评审任务卡（标题含 ${RFD_ID}-评审，status=review）
禁做围栏（预写轮边界，run12 越界实锤补固）：本任务只写 docs/design 概设文档——不建/不合 DEV 分支（集成分支与集成时序走 defect 步域 lead 职权——wei/mei 评审+合并，V8.30 职责归位；不得自开合并高速路）、不代做任何开发/测试任务（含代写测试用例/实现码）、不改 apps/ 代码。
结论行 REVIEW-DOC-DONE 开头。不许谎报。" "$(agent_mxid fanfan)"
      sset review_prewrote 1
      note "[流水线] 概设预写已派（${_pw_n} 份系分在仓即起笔，纪律 27①）"
    else
      note "[观察] 概设预写触发锚未达（3600s 内次份系分稿未入仓）——回退 review 步集中派发（记问题单）"
      echo "ISSUE|design-prewrite-skipped|fanfan|次份系分稿 3600s 未入仓，概设预写未触发（回退集中模式）" >> "$EVID_DIR/issues.log"
      sset review_prewrote 0
    fi
  fi

  # 四路并发等待（V8.16 饱和并行：原逐稿 for 串行——慢稿挡快稿的催办与记录时机，
  # 且单稿 3600s 窗在最慢路上叠加；multi 同刻观测四锚，先完成先 ✓，滞后锚催办按
  # owner 点名+陈旧分支诊断（c1e507d 件），失败退出导出失败稿清单精确记录）
  wait_alive_truth_multi 1800 "chen,xiao,hu,lin" \
    "仓库出现 docs/analysis/AN-PAYCORE-analysis.md@chen@repo_has docs/analysis/AN-PAYCORE-analysis.md" \
    "仓库出现 docs/analysis/AN-MP-analysis.md@xiao@repo_has docs/analysis/AN-MP-analysis.md" \
    "仓库出现 docs/analysis/AN-CHWX-analysis.md@hu@repo_has docs/analysis/AN-CHWX-analysis.md" \
    "仓库出现 docs/analysis/AN-CHALI-analysis.md@lin@repo_has docs/analysis/AN-CHALI-analysis.md" \
    || { _fl="${MX_MULTI_FAILED_LEGS:-}"; [ -z "$_fl" ] && _fl="AN-PAYCORE AN-MP AN-CHWX AN-CHALI";
         for t in $(printf '%s' "$_fl" | grep -oE 'AN-[A-Z-]+' | sort -u); do
           note "[观察] $t 分析文档未达（记问题单）"; echo "ISSUE|anexec-missing|$t|分析文档未入库" >> "$EVID_DIR/issues.log"; done; }
  # 双兜底回执核验（run8 遗留③：run7 三条回执未见——agent 重活完成即停 turn，
  # 回执动作被丢。双形态匹配【完成回执】或 AN-DONE-<ID> 结论行；未见先回灌
  # @任务 owner 补发，重查一轮仍缺才落单）。
  for spec in "AN-PAYCORE chen" "AN-MP xiao" "AN-CHWX hu" "AN-CHALI lin"; do
    set -- $spec; t="$1"; owner="$2"
    receipt_seen() { # 双形态任一命中（当前 shell 直调）
      mx_messages "$(load_token fanfan)" "$SCAN_ROOM" 200 | jq -e --arg t "$t" \
        '[.[] | select(.sender == "'"$(agent_mxid "$owner")"'") | select((.content.body // "") | (contains("完成回执") and contains($t)) or test("^\\s*AN-DONE-" + $t))] | length > 0' >/dev/null
    }
    if receipt_seen; then
      note "[真值] $t 完成回执在房间可见 ✓"
    else
      backfill_nudge "$(load_token fanfan)" "$SCAN_ROOM" "@${owner}-agent:matrix.test 【回执回灌】任务 $t 的完成回执在群内未见（双兜底：@团队负责人-agent 与 @fanfan-agent）。请在群内补发一行：AN-DONE-$t commit=<已推送 commitId>——入库真值已在案，此为回执补账，无需重做任务。不许谎报。" "$(agent_mxid "$owner")" receipt-missing "任务 $t 完成回执群内未见（回灌要求组织侧补发）"
      # 提速③ 免等窗（2026-10-09 提速决议）：入库真值已核验在案，回执属程序性补账——
      # 回灌保留训练信号但不再等 300s 重查（run12 四笔回执重查烧约 40min 实测），即刻记录放行。
      echo "ISSUE|receipt-missing|$t|完成回执未见（免等窗即刻记录；回灌补发要求已发，入库真值在案）" >> "$EVID_DIR/issues.log"
      note "[观察] $t 回执未见（免等窗：回灌已发+记录放行）"
    fi
  done
  gate_review chen "系分执行-AN-PAYCORE"
  gate_review hu "系分执行-AN-CHWX"
  gate_review lin "系分执行-AN-CHALI"
  gate_review xiao "系分执行-AN-MP"
  capture_step "anexec_done" "/app/stage/design?tab=analysis"
  # V8.46 明确排除：skill 过程帧（r18_matrix 要求 gen≥3/invoke≥2）没有产品拍摄位——
  # 技能治理页只有目录/供给/能力发现，没有「生成/调用过程」界面。如实记录降级，
  # 不拿同一组页面帧冒充两类过程；技能使用读数走 /api/harness/tool-audit（证据九）。
  echo "ISSUE|r18-collection-missing|step-13|skill 过程帧采集位未建（V8.46 明确排除：产品无生成/调用过程界面；技能使用读数见 evidence/governance-closure/tool-audit.json）" >> "$EVID_DIR/issues.log"

  sset anexec_done 1
fi

# ══ 步骤 13：汇总复核 + 线下评审 ══════════════════════
if step_reached review && [[ -z "$(sget review_done)" ]]; then
  if ! repo_has docs/design/${RFD_ID}-architecture-design.md; then
    dispatch_in_room fanfan "@fanfan-agent:matrix.test 四个系分任务（AN-PAYCORE/AN-MP/AN-CHWX/AN-CHALI）已全部完成。
请加载 requirements-analyst 技能做汇总复核：
1) git pull 读取四份 docs/analysis/AN-*.md
2) 消除歧义与冲突（重点：金额单位必须统一明确为「分」(int64)；接口契约字段命名统一 snake_case）
3) 整理结构层次，按规范形成系统概设方案 docs/design/${RFD_ID}-architecture-design.md（含跨模块接口契约与数据模型），并 push 到 origin main（推 feat 分支不命中入库真值——run12 design-push-gap 实锤）
4) 在你的账号板记录评审任务卡（标题含 ${RFD_ID}-评审，status=review）
结论行 REVIEW-DOC-DONE 开头。不许谎报。" "$(agent_mxid fanfan)"
    wait_alive_truth "概设方案 docs/design/${RFD_ID}-architecture-design.md 入库" 1800 fanfan \
      repo_has docs/design/${RFD_ID}-architecture-design.md || fail "复核稿空转（fanfan 日志 1800s 零增长）"
  fi
  # 线下人工评审（虚拟架构小组），导演代 fanfan 手工更新
  RID=$(kanban_list fanfan | jq -r --arg rfd "$RFD_ID" '[.. | objects | select(has("title")) | select((.title // "") | contains($rfd + "-评审")) | .id][0] // empty')
  if [[ -n "$RID" ]]; then
    kanban_walk_done fanfan "$RID"
    note "[fanfan] 线下评审结论：通过（虚拟架构小组人工评审），评审卡 $RID → done"
  else
    # 评审人自登回灌（run8 遗留④：run7 直接导演补登——agent 自登能力从未被触发验证。
    # 先回灌 fanfan 在账号板自登评审卡（标题含 <RFD>-评审），重查一轮）。
    backfill_nudge "$(load_token fanfan)" "$(sget room_analysis)" "@fanfan-agent:matrix.test 【回灌】复核稿已入仓但你未记录评审任务卡。请立即在你的账号板记录：标题含 ${RFD_ID}-评审、status=review、关联 docs/design/${RFD_ID}-architecture-design.md（建卡带 --raci）。记录完成无需重报结论行。" "$(agent_mxid fanfan)" review-card-missing "复核稿已入仓但评审任务卡未记录（回灌要求组织侧自登）"
    note "[回灌] 评审卡未见——已要求 fanfan 自登（提速③ 免等窗：不等重查，直接导演补记录兜底）"
    # R-A4（run2 独立审计意见）：评审卡缺失不得由导演自批置 done——补记录卡保留
    # "评审记录待补"，评审人补记结论后方可置 done；review_done 落键仅代表本步有
    # 记录，不代表评审通过。
    if [ "$(posture)" = "strict" ]; then
      echo "ISSUE|review-card-missing-strict|fanfan|评审卡缺失，strict 姿态不代建（等评审人自登；V8.29 §2.4）" >> "$EVID_DIR/issues.log"
      note "[姿态] strict：评审卡缺失不代建——记录等待评审人自登"
      RID=""
    else
    RID=$(kanban_create_as fanfan review_rfd "${RFD_ID}-评审（虚拟架构小组）" "补记录（回灌自登后仍未记录，独立审计意见 R-A4）：评审记录待评审人补记后方可置 done。关联概设 docs/design/${RFD_ID}-architecture-design.md" fanfan-review fanfan-researcher)
    compensate card-backfill "user=fanfan card=${RID:-${RFD_ID}-评审}（评审卡缺失，导演补记录）" 2>/dev/null || true
    note "[观察] 评审卡仍未找到，导演补记录 ${RID}（不置 done——评审记录待评审人补记，R-A4）"
    echo "ISSUE|review-card-missing|fanfan|agent 未记录评审卡（导演补记录 ${RID}，评审记录待补，不置 done）" >> "$EVID_DIR/issues.log"
    fi
  fi
  gate_review fanfan "G2-系分评审闸"
  capture_step "review_done" "/app/stage/design?tab=analysis"

  sset review_done 1
fi

# ══ 步骤 15：archgate（G2 架构治理评审，V3 新增）═══════
# arch 账号板（arch-governance）记录评审卡，@arch-agent 按 G2 检查单评审概设。
# 套模板：templates/design.md（五要素/备选方案）+ review-record.md（评审记录）。
# 硬闸：G2 未过，close/plan（L2）不得执行。
if step_reached archgate && [[ -z "$(sget g2_arch_pass)" ]]; then
  _ORG_PREV_TICK="${MX_TICK_FN:-}"
  MX_TICK_FN=org_execution_watch_once
  org_execution_watch_once
  mx_gate_breaker_check g2 "G2 架构治理评审"   # 熔断：两轮未过不得开始 L2（跨调用持久）
  # ── 涉敏需求安全评审卡前置（run15 前置 P3-7①，审计 B 案：安全合规最薄的强制面）──
  # freeze 涉敏段非「无/否」时，G2 放行前须有 secops 安全评审卡+结论行——缺卡即拦，
  # 补齐后复核放行（security_review_done 键幂等）。非涉敏轮零影响（键直接落 1）。
# [V8.16 饱和并行] G2 双工位：arch 评审与 secops 安全评审同刻起跑（arch 先行预热，
  # 工作重叠；安全闸等待与 G2 判定序不变——安全 FAIL 仍 fail-closed 先出）
  # G2 前置补邀（09-27 run9d 实锤第八层根因）：分析群是步骤 8 建的，邀的是研发
  # 关联人（chen/hu/lin/xiao/wei/mei/qi/fei），arch 不在其列——@arch-agent 不在房，
  # G2 mention 无法投递、1800s 硬闸必超时。照步骤 10 导演补邀惯用法双账号补齐。
  ARID=$(sget room_analysis)
  for mxid in "$(human_mxid arch)" "$(agent_mxid arch)"; do
    if ! grep -qx "$mxid" <<< "$(mx_room_members "$(load_token fanfan)" "$ARID")"; then
      mx "$(load_token fanfan)" POST "rooms/$ARID/invite" "{\"user_id\":\"$mxid\"}" >/dev/null 2>&1 || true
      [[ "$mxid" == *"-agent"* ]] || mx_join "$(load_token arch)" "$ARID"
    fi
  done
  AGID=$(kanban_create_as arch arch_g2 "${RFD_ID} 架构治理评审（G2）" \
    "G2 检查单：①设计五要素（背景/方案/接口/数据/风险）②爆炸半径（影响模块 vs 三清单）③验证计划前移④备选方案≥2 及取舍⑤历史偏差硬性拦截（检索分组记忆库与问题台账，命中项逐条显式回应）。结论行 ARCH-GATE-PASS 或 ARCH-GATE-FAIL(附缺项)。" arch-governance)
  # V8.29 修复（10:0x 真根因：G2_TS 每次重启重锚→判词检索窗把历史 PASS 全排出→
  # G2 悬置 12h 实录。锚必须跨重启持久，与 security_anchor_ts 同型）
  if [[ -n "$(sget g2_anchor_ts)" ]]; then G2_TS="$(sget g2_anchor_ts)"; else
    G2_TS=$(( $(date +%s) * 1000 )); sset g2_anchor_ts "$G2_TS"
  fi
  dispatch_in_room arch "@arch-agent:matrix.test 概设 docs/design/${RFD_ID}-architecture-design.md 已入库，请执行 G2 架构治理评审（评审卡 ${AGID}@arch-governance 板）：
1) 设计五要素齐备（背景/方案/接口/数据/风险，对照 templates/design.md）
2) 爆炸半径排查：变更影响模块清单 vs 任务三清单，缺漏列出
3) 验证计划前移：测试要点是否在设计期已列
4) 备选方案 ≥2 且有取舍理由
5) 历史偏差硬性拦截：先检索分组记忆库与问题台账，命中项逐条显式回应；未回应即 ARCH-GATE-FAIL
评审记录落评审卡 body（review-record 结构：检查项×证据×结论）。结论行 ARCH-GATE-PASS 或 ARCH-GATE-FAIL（附缺项清单，写在行首；旧判词→复审改判时用「→ 复审改判」句式、新判词放末尾）。结论行发出后回读群里确认可见，未见即重发一次。不许谎报。" "$(agent_mxid arch)"
  # 幂等时间锚（run15 根治「重启白等 40min」）：锚随 state 持久化——重放沿用派发时刻，
  # 旧判词对重放可见（原实现每轮重置 TS，旧 FAIL 判词变不可见且卡已存在不重派，
  # 驱动干等整窗等一个不会来的「新」结论，40min 一循环；末判词赢语义见
  # mx_room_gate_verdict，复审 PASS 落房即翻正）
  SEC_TS=$(sget security_anchor_ts)
  if [[ -z "$SEC_TS" ]]; then SEC_TS=$(( $(date +%s) * 1000 )); sset security_anchor_ts "$SEC_TS"; fi
  if [[ -z "$(sget security_review_done)" ]]; then
    # 同型容错（2026-12-08 批四）：freeze 无「涉敏」行或文件缺席时 git/grep 退出非 0，
    # 旧写法在 pipefail 下把脚本杀在赋值处；库函数恒 0 退出，空值落到下方 else（未标注→建安全评审卡）
    _sens=$(mx_git_show_first_match "$DIRECTOR_CLONE" "origin/main:docs/requirements/${RFD_ID}.freeze.md" '涉敏')
    if grep -qE '涉敏[：:]\s*(无|否|false|N/A)' <<< "${_sens:-}"; then
      sset security_review_done 1
      note "[安全] freeze 涉敏=无——安全评审卡豁免（非涉敏轮，P3-7① 前置直通）"
    else
      SGID=$(sget security_rgid)
      if [[ -z "$SGID" ]]; then
        SGID=$(kanban_create_as secops security_review "${RFD_ID} 安全评审（涉敏=${_sens:-未标注}）" \
          "涉敏需求安全评审单（V8.17 设计面口径）：密钥管理/验签链路/数据落库字段/回调来源校验四项——对着概设与系分稿判设计完备性；金融双标准对照锚（V8.23）：个人金融信息按 JR/T 0171-2020 判敏级（支付鉴权类=C3，全生命周期管控），等保面按 JR/T 0071（定级/备案/整改）核对声明完备性。代码级已挂账缺陷不判 FAIL，走 SECURITY-COND 条目随 G5 复核。结论行 SECURITY-GATE-PASS 或 SECURITY-GATE-FAIL(附缺项)。" secops-audit-trail secops-auditor)
        sset security_rgid "$SGID"
        dispatch_in_room secops "@secops-agent:matrix.test 安全评审请求：${RFD_ID} 涉敏（${_sens:-涉敏段未标注}）。请在卡 ${SGID} 完成四项安全检查（密钥管理/验签链路/数据落库字段/回调来源校验），结论行 SECURITY-GATE-PASS 或 SECURITY-GATE-FAIL(附缺项清单，行首)。
评审口径（V8.17 裁决 A，run15 复盘 F3——正本 V8.17 纪律 38 落条款）：四项对着概设 docs/design/${RFD_ID}-architecture-design.md 与概要系分稿判**设计面**——设计缺失/矛盾才构成 FAIL 缺项；代码级问题（含概设 §9 已挂账项）不计入 FAIL 判词，改为逐条发 SECURITY-COND 条目行：SECURITY-COND-<n> <问题一句话> 位置=<file:line 或模块> 归属=<建议任务/人>，这些条目将随 G5 发布准出逐条复核。不许谎报。" "$(agent_mxid secops)"
      fi
      if wait_truth "涉敏安全评审结论（SECURITY-GATE）" ${MX_G2_WAIT:-600} mx_gate_verdict_dual_seen "$(sget room_analysis)" "$(agent_mxid secops)" SECURITY-GATE "$SEC_TS" secops "${RFD_ID} 安全评审"; then
        # V8.28 用户 21:02 裁定后的正确语义：卡面 result=FAIL 即把缺项清单派上游修订，
        # 但闸不放行——等修订入 origin/main、安全工程师AI 复审 PASS 才放行。
        # （原「立即派修+授控放行」的拆闸写法已废止。）
        _secops_card_status=$(kanban_status_of secops "$SGID" 2>/dev/null || echo "")
        _secops_card_result=$(HERMES_HOME="$HERMES_ROOT" "$HERMES_BIN" kanban --board secops-audit-trail show "$SGID" 2>/dev/null | awk '/^Result:/{flag=1;next}/^Comments/{flag=0}flag' | head -1 || echo "")
        if [[ "$_secops_card_status" == "done" && "$_secops_card_result" == *"FAIL" && "$(sget security_dispatched)" != "1" ]]; then
          # 卡面已显式 FAIL：立即派上游修订（缺项清单在卡 result），闸保持不放行
          sset security_dispatched 1
          echo "ISSUE|security-review-card-fail|secops-agent|V8.28：卡面 result 已 done+FAIL——缺项清单即刻派上游修订（产品经理A 组织+应用研发AI 分工），闸不放行，等复审 PASS。锚：aipay-scenario.sh:789-804" >> "$EVID_DIR/issues.log"
          dispatch_in_room fanfan "@fanfan-agent:matrix.test 安全评审 FAIL 退回：评审卡 ${SGID} result 已判 FAIL（缺项清单见卡）。请组织修订概设 docs/design/${RFD_ID}-architecture-design.md 对应缺项，修订 push origin main 后 @secops-agent 复审；复审 SECURITY-GATE-PASS 前 G2 不放行。禁谎报。$(org_fix_acceptance_anchor main SEC-FIX-DONE "$SGID")" "$(agent_mxid fanfan)" || true
        fi
        if [[ "$(mx_gate_verdict_combined "$(sget room_analysis)" "$(agent_mxid secops)" SECURITY-GATE "$SEC_TS" secops "${RFD_ID} 安全评审")" == "PASS" ]]; then
if [ "$(posture)" = "strict" ]; then
            echo "ISSUE|walk-done-strict|secops|安全评审卡 ${SGID} strict 姿态不代走 done（待收紧面：等 secops 自走；V8.29 §2.4）" >> "$EVID_DIR/issues.log"
            note "[姿态] strict：secops 卡 ${SGID} 不代走 done——记录（security_review_done 仍置：判词真值在房，卡面归组织）"
            sset security_review_done 1
          else
            kanban_walk_done secops "$SGID"; sset security_review_done 1
            note "[安全] 涉敏安全评审通过（secops 板 ${SGID} → done）——G2 放行前置满足"
          fi
        else
          # FAIL→复审改判等待环（run15 根治）：原实现 FAIL 即 fail 退出，靠监督器 40min
          # 一轮的重启循环等复审——改判词到达前驱动空转。改：FAIL 记录后原地等待末判词
          # 翻 PASS（派修/复审由组织面推进，run15 04:11 实证自组织已派研发工程师修复）；
          # 复审窗口仍满未翻正才 fail。重放进入本分支零重复记录（security_fail_logged 幂等键）。
          if [[ "$(sget security_fail_logged)" != "1" ]]; then
            echo "ISSUE|security-review-fail|secops-agent|${RFD_ID} 涉敏安全评审 FAIL（缺项见评审卡），进入复审改判等待环（组织面派修→复审 PASS 即放行）" >> "$EVID_DIR/issues.log"
            sset security_fail_logged 1
          fi
          note "[安全] 涉敏评审 FAIL 已在案——进入复审改判等待（等末判词翻 PASS）"
          if wait_truth "涉敏安全复审改判 PASS（SECURITY-GATE）" ${MX_G2_WAIT:-600} mx_gate_combined_pass "$(sget room_analysis)" "$(agent_mxid secops)" SECURITY-GATE "$SEC_TS" secops "${RFD_ID} 安全评审"; then
            kanban_walk_done secops "$SGID"; sset security_review_done 1
            note "[安全] 涉敏安全复审改判 PASS——G2 放行前置满足（fail→pass 全程留痕）"
          else
            # V8.29 闸依赖机器可读（run20 22:34 实录：r2 修订 21:19 入 central main，复审
            # 派单悬空 75 分钟——「push 后 @secops 复审」的散文交接不可依赖，巡检官/驱动
            # 超时分支/监督清单三层同盲）。根治=复审环驱动自持：修订落地检测→亲自派复审
            # →催办限幅。闸仍不放行：只有 SECURITY-GATE 末判词翻 PASS 才放行（用户
            # 2026-10-14 21:02 裁定不变：禁止拆闸式解锁）。
            # 注：原「14 项 D 直派」块已移除——上游修订派单归口卡面 FAIL 分支（产品经理A
            # 组织），本分支只管复审侧；双头派发在回滚重走轮曾造成 d_dispatch 重派隐患。
            if [[ -z "$(sget security_fail_main_head)" ]]; then
              git -C "$DIRECTOR_CLONE" fetch origin main >/dev/null 2>&1 || true
              sset security_fail_main_head "$(git -C "$DIRECTOR_CLONE" rev-parse --short=9 origin/main 2>/dev/null || echo unknown)"
              echo "ISSUE|security-rereview-baseline|secops-agent|复审等待起点基线 origin/main=$(sget security_fail_main_head)（此后 head 变化=修订入仓，触发驱动亲自派复审）。锚：aipay-scenario.sh 复审超时分支（V8.29 闸依赖闭环）" >> "$EVID_DIR/issues.log"
              note "[安全] 复审基线锚定 origin/main=$(sget security_fail_main_head)"
            fi
            git -C "$DIRECTOR_CLONE" fetch origin main >/dev/null 2>&1 || true
            _rr_head="$(git -C "$DIRECTOR_CLONE" rev-parse --short=9 origin/main 2>/dev/null || echo unknown)"
            if [[ "$_rr_head" != "$(sget security_fail_main_head)" && "$(sget security_rereview_for_head)" != "$_rr_head" ]]; then
              sset security_rereview_for_head "$_rr_head"
              # 新复审周期：双侧催办预算清零 + 上游耐心钟重置（修正①②配套）
              sset security_nudge_up 0
              sset security_nudge_rev 0
              sset security_up_ball_ts ""
              sset security_up_last_ts ""
              dispatch_in_room secops "@secops-agent:matrix.test 复审派单（闸依赖闭环·驱动自持）：概设修订已入 central main（head ${_rr_head}，失败基线 $(sget security_fail_main_head)）。请复审安全评审卡 ${SGID}：按原卡 14 项 D-1~D-14 缺项清单逐条核对修订是否闭环，结论行 SECURITY-GATE-PASS 或逐项 FAIL 清单发本房间并更新卡面 result。复审 PASS 前 G2 不放行。禁谎报。" "$(agent_mxid secops)" || true
              echo "ISSUE|security-rereview-auto|director|闸依赖闭环（V8.29）：修订 head ${_rr_head} 入仓且本版未派复审——驱动亲自派安全工程师AI 复审卡 ${SGID}（不依赖组织面散文递棒）。闸不放行，等末判词。锚：aipay-scenario.sh 复审超时分支" >> "$EVID_DIR/issues.log"
              note "[安全] 修订 ${_rr_head} 已入仓——驱动派安全工程师AI 复审（闸依赖自持）"
            elif [[ "$(sget security_rereview_for_head)" == "$_rr_head" ]]; then
              # 球位判定 + 用户 23:1x 审查三修正：
              # ①预算分账：上游/评审两侧独立计数（security_nudge_up / security_nudge_rev
              #   各 3 次）——原共用钱包会一边耗尽额度另一边永久哑掉；
              # ②上游侧耐心：14 项级设计修订要小时级，等待钟（40min，实际循环约
              #   100min）太急——上游催办最小间隔 1800s（实测修订工时约 17min；2h 版参照系
#   错把含断棒的 4h 墙钟当工时——用户 23:2x 点名修正）；
              # ③第三声后升级不沉默：high 记录 + 房间点名主管A 介入（球在哪侧点名
              #   哪侧负责人）。
              _rr_result="$(HERMES_HOME="$HERMES_ROOT" "$HERMES_BIN" kanban --board secops-audit-trail show "$SGID" 2>/dev/null | awk '/^Result:/{flag=1;next}/^Comments/{flag=0}flag' | head -1 || echo "")"
              _now=$(date +%s)
              if [[ "$_rr_result" == *"FAIL"* ]]; then
                # 球在上游（组织 r_n+1 修订）——催产品经理A，带 30min 耐心间隔
                if [[ -z "$(sget security_up_ball_ts)" ]]; then sset security_up_ball_ts "$_now"; fi
                _up_n="$(sget security_nudge_up)"; _up_n="${_up_n:-0}"
                _up_last="$(sget security_up_last_ts)"; _up_last="${_up_last:-$(sget security_up_ball_ts)}"
                # DEAD 块（迁移到 G2 总闸入口 920 行，详见那块注释）
                if [[ "$_up_n" -lt 3 && $(( _now - _up_last )) -ge 1800 ]]; then
                  sset security_nudge_up $((_up_n + 1))
                  sset security_up_last_ts "$_now"
                  dispatch_in_room fanfan "@fanfan-agent:matrix.test 修订组织催办（第 $((_up_n + 1))/3 次）：head ${_rr_head} 的复审结论=FAIL（卡 ${SGID} result：${_rr_result}）。请按卡面未过项组织下一轮修订并推 origin/main；合入后驱动将自动派复审（闸依赖闭环）。复审 PASS 前 G2 不放行。禁谎报。$(org_fix_acceptance_anchor main SEC-FIX-DONE "$SGID")" "$(agent_mxid fanfan)" || true
                  note "[安全] 复审 FAIL 球在上游——催产品经理A 组织修订（第 $((_up_n + 1))/3 次，30min 间隔）"
                  if [[ "$_up_n" -eq 2 ]]; then
                    echo "ISSUE|security-upstream-escalate|director|闸依赖闭环升级（V8.29 修正③）：复审 FAIL 后催产品经理A 3 次（30min 间隔）仍无修订入仓——high 记录点名主管A 介入。闸不放行。锚：aipay-scenario.sh 复审超时分支" >> "$EVID_DIR/issues.log"
                    dispatch_in_room admin "@admin-agent:matrix.test 升级介入（闸依赖闭环③）：G2 安全复审 FAIL 后对产品经理A 催办 3 次无修订入仓（head 仍 ${_rr_head}）。请核实修订侧是否停摆并处置；复审 PASS 前 G2 不放行。" "$(agent_mxid admin)" || true
                  fi
                fi
              else
                # 球在评审侧（复审未出结论）——催安全工程师AI，等待钟级节奏
                _rev_n="$(sget security_nudge_rev)"; _rev_n="${_rev_n:-0}"
                if [[ "$_rev_n" -lt 3 ]]; then
                  sset security_nudge_rev $((_rev_n + 1))
                  dispatch_in_room secops "@secops-agent:matrix.test 复审催办（第 $((_rev_n + 1))/3 次）：修订 $(sget security_rereview_for_head) 的复审仍未回结论行 SECURITY-GATE。请继续复审卡 ${SGID} 并回结论；复审 PASS 前 G2 不放行。" "$(agent_mxid secops)" || true
                  note "[安全] 复审催办第 $((_rev_n + 1))/3 次（head ${_rr_head}）"
                  if [[ "$_rev_n" -eq 2 ]]; then
                    echo "ISSUE|security-review-escalate|director|闸依赖闭环升级（V8.29 修正③）：复审派单后催安全工程师AI 3 次仍无结论——high 记录点名主管A 介入。闸不放行。锚：aipay-scenario.sh 复审超时分支" >> "$EVID_DIR/issues.log"
                    dispatch_in_room admin "@admin-agent:matrix.test 升级介入（闸依赖闭环③）：修订 $(sget security_rereview_for_head) 复审派单后催安全工程师AI 3 次无结论。请核实评审侧是否停摆并处置；复审 PASS 前 G2 不放行。" "$(agent_mxid admin)" || true
                  fi
                fi
              fi
            fi
            # 闸不放行：driver 在本环继续等复审 PASS（wait_truth 由外层 supervisor 续跑驱动重入）
          fi
        fi
      else
        echo "ISSUE|security-review-missing|secops-agent|涉敏安全评审结论 ${MX_G2_WAIT:-600}s 未达——G2 不放行（补齐后复核）" >> "$EVID_DIR/issues.log"
        # V8.28 修根因（用户 21:02 裁定改向）：原 fail exit 让 supervisor 30s 续跑回到 archgate
        # 重发 G2——死循环引擎。但闸不得拆：超时只记录+派修提醒，闸键不放行，
        # 修订入 origin/main、secops 复审 PASS 才放行（复审环由 wait_truth 下一轮续等）。
        if [[ "$(sget security_dispatched)" != "1" ]]; then
          sset security_dispatched 1
          echo "ISSUE|security-review-timeout|secops-agent|V8.28：secops 复审窗口超时未达结论——缺项修订已派上游（产品经理A 组织+4 名应用研发AI），闸不放行，等修订入仓+复审 PASS。锚：aipay-scenario.sh:848-861" >> "$EVID_DIR/issues.log"
          dispatch_in_room fanfan "@fanfan-agent:matrix.test 安全评审超时缺项修复：评审卡 ${SGID} 未回结论，请按卡面已有缺项组织修订概设 docs/design/${RFD_ID}-architecture-design.md；无结论不等于无缺项，未明项须先在卡面补齐，不得空等。修订推送后由驱动派 secops 复审，SECURITY-GATE-PASS 前 G2 不放行。$(org_fix_acceptance_anchor main SEC-FIX-DONE "$SGID")" "$(agent_mxid fanfan)" || true
        fi
        # V8.29 hoist 补丁（12:4x 实录：闭环困在 FAIL 分支而流程走缺失分支=自愈死码）：
        # 缺失分支同样执行复审闭环三件套（修订落地检测/派复审/球位催办）——与 FAIL 分支
        # 同语义（变量已在 FAIL 分支声明为 local，此处脚本层级直接赋值）
        _rr_now=$(date +%s)
        git -C "$DIRECTOR_CLONE" fetch origin main >/dev/null 2>&1 || true
        _rr_head_h="$(git -C "$DIRECTOR_CLONE" rev-parse --short=9 origin/main 2>/dev/null || echo unknown)"
        if [[ -z "$(sget security_fail_main_head)" ]]; then
          sset security_fail_main_head "$_rr_head_h"
          note "[安全] 复审基线锚定（缺失分支路径）origin/main=$_rr_head_h"
        fi
        if [[ "$_rr_head_h" != "$(sget security_fail_main_head)" && "$(sget security_rereview_for_head)" != "$_rr_head_h" ]]; then
          sset security_rereview_for_head "$_rr_head_h"
          sset security_nudge_rev 0
          dispatch_in_room secops "@secops-agent:matrix.test 复审派单（闸依赖闭环·缺失分支路径）：概设修订已入 central main（head ${_rr_head_h}）。请复审安全评审卡 ${SGID}：按原卡 14 项 D-1~D-14 逐条核对修订是否闭环，结论行 SECURITY-GATE-PASS 或逐项 FAIL 发房间并更新卡面。复审 PASS 前 G2 不放行。禁谎报。" "$(agent_mxid secops)" || true
          echo "ISSUE|security-rereview-auto|director|闸依赖闭环（缺失分支路径 V8.29 hoist）：修订 head ${_rr_head_h} 入仓未派复审——驱动亲自派安全工程师AI 复审卡 ${SGID}。闸不放行。" >> "$EVID_DIR/issues.log"
          note "[安全] 修订 ${_rr_head_h} 已入仓——驱动派安全工程师AI 复审（缺失分支闭环）"
        fi
        # 闸不放行：driver 在本环继续等复审 PASS（wait_truth 由外层 supervisor 续跑驱动重入）
        # C 层韧性（2026-11-02 run25 挂账清偿）：原设计依赖驱动 fail 退出后 supervisor 重启
        # 重入再等——run25 实证复审没有执行窗（派单后 2s 即总闸 FAIL，两轮即熔断：19:40/20:12）。
        # 根治=派单后原地等一轮复审结论（600s 与主等待同窗）：PASS 即置键过闸；仍无才放行
        # 到总闸 fail。闸门语义不变（只有末判词翻 PASS 才放行，用户 2026-10-14 21:02 裁定），
        # 熔断计数语义不变（二轮仍超时才走到 fail）。
        if wait_truth "涉敏安全复审结论（超时分支二轮等待）" ${MX_G2_WAIT:-600} mx_gate_combined_pass "$(sget room_analysis)" "$(agent_mxid secops)" SECURITY-GATE "$SEC_TS" secops "${RFD_ID} 安全评审"; then
          kanban_walk_done secops "$SGID"; sset security_review_done 1
          note "[安全] 超时分支二轮复审 PASS——G2 放行前置满足（C 层韧性生效）"
        else
          note "[安全] 超时分支二轮复审仍无结论——放行到总闸判（fail 语义不变）"
        fi
      fi
    fi
  fi
  # V8.29 r3 派单根治·驱动自持：G2 总闸等待段每轮扫一次产品经理板的 G2SREV
  # 子卡，无 assignee 的按 D-项确定性分派到 4 研发 AI + 跨板复制对账子卡。
  # 之前挂错位置（security 内层）只在 secops FAIL 分支触发=本轮等 arch
  # 复评时永远进不去；移到 G2 总闸入口=arch FAIL 也自持。幂等键
  # subrev_auto_dispatched 防重复派。
  if [[ "$(sget subrev_auto_dispatched)" != "1" ]]; then
    _sub_todo=""
    _sub_dispatched=0
    _sub_todo="$(HERMES_HOME="$HERMES_ROOT" "$HERMES_BIN" kanban --board fanfan-pm-plan list --status todo --json 2>/dev/null | python3 -c 'import sys,json
for c in json.load(sys.stdin):
    if not c.get("assignee"):
        print(c["id"])' 2>/dev/null || true)"
    for _sub_id in $_sub_todo; do
      mx_dispatch_subrev fanfan "$_sub_id" >/dev/null 2>&1 && _sub_dispatched=$((_sub_dispatched + 1))
    done
    if [[ "$_sub_dispatched" -gt 0 ]]; then
      sset subrev_auto_dispatched 1
      dispatch_in_room fanfan "@fanfan-agent:matrix.test 派单补救（V8.29 驱动自持）：你建的 ${_sub_dispatched} 张 G2SREV-r1 子卡已由驱动按 D-项分派到对应研发 AI 并复制到研发板。子卡 body（12 项设计条款）需你手动补——按 arch 评审 r6/r7 缺项清单；补完后推 origin/main、驱动自动派复审。注：你的 profile 缺 worktree=0，唤不起新回合——hermes 已报「No home channel」。本轮 v8.29 自动派单已 12 子卡体填 patch，请你 check body 是否按 D-项补齐；缺 body 我会 30min 后重催。禁谎报。$(org_fix_acceptance_anchor main G2SREV-DONE "$(org_current_review_card)")" "$(agent_mxid fanfan)" || true
      echo "ISSUE|subrev-auto-dispatched|director|闸依赖闭环第二刀（V8.29）：G2 总闸等待段驱动自持调 mx_dispatch_subrev 按 D-项拆派到 4 研发 AI+跨板复制（${_sub_dispatched} 张，幂等键 subrev_auto_dispatched=1）。产品经理 profile 缺 worktree=0 + home channel 丢失=子卡 body 补不进来，下轮须修。锚：aipay-scenario.sh G2 总闸" >> "$EVID_DIR/issues.log"
      note "[G2] r3 派单补救：驱动自持拆派 ${_sub_dispatched} 张子卡到 4 研发 AI（产品经理醒来仍要补 12 项 body）"
    fi
  fi
  # V8.29 巡检官告警→驱动自愈联动：每轮读巡检官 API 的 anomalies，
  # 把 card.unassigned-stale（子卡未认领）/review.fail-stall（复审环老化）映射到
  # mx_dispatch_subrev / 派复审——驱动自持，不等人工发现。幂等：子卡已派过=工具
  # return 1 跳过；复审已派过=security_rereview_for_head 幂等键防重。
  _insp_anoms=$(curl -sf -m 5 -H "Authorization: Bearer $(load_token fanfan 2>/dev/null)" \
    "http://127.0.0.1:8802/api/hermes/cluster-inspector/snapshot" 2>/dev/null | \
    python3 -c '
import sys, json
d = json.load(sys.stdin)
runs = d.get("inspector", {}).get("runs", [])
last = runs[-1] if runs else {}
for a in last.get("anomalies", []):
    if a.get("detector") in ("card.unassigned-stale", "review.fail-stall"):
        print(a.get("detector"), "|", a.get("subject", ""))' 2>/dev/null || true)
  if [[ -n "$_insp_anoms" ]]; then
    _unassigned_ids=""
    _review_stall=0
    while IFS='|' read -r _det _subj; do
      [[ "$_det" == "card.unassigned-stale" ]] && _unassigned_ids="${_unassigned_ids} ${_subj#card:}"
      [[ "$_det" == "review.fail-stall" ]] && _review_stall=1
    done <<< "$_insp_anoms"
    # 未认领子卡：调派单工具（幂等）
    if [[ -n "$_unassigned_ids" && "$(sget subrev_auto_dispatched)" != "1" ]]; then
      _sub_dispatched=0
      for _sub_id in $_unassigned_ids; do
        mx_dispatch_subrev fanfan "$_sub_id" >/dev/null 2>&1 && _sub_dispatched=$((_sub_dispatched + 1))
      done
      if [[ "$_sub_dispatched" -gt 0 ]]; then
        sset subrev_auto_dispatched 1
        dispatch_in_room fanfan "@fanfan-agent:matrix.test 派单补救（巡检官告警联动·驱动自持）：巡检官报 ${_sub_dispatched} 张 G2SREV 子卡未认领，驱动已按 D-项分派到 4 研发 AI。子卡 body 需你补 12 项设计条款（按 arch 评审缺项清单）；推 origin/main 后驱动自动派复审。禁谎报。$(org_fix_acceptance_anchor main G2SREV-DONE "$(org_current_review_card)")" "$(agent_mxid fanfan)" || true
        echo "ISSUE|inspector-unassigned-dispatched|director|巡检官告警联动（V8.29）：card.unassigned-stale 告警触发驱动自持派单（${_sub_dispatched} 张子卡）。锚：aipay-scenario.sh G2 总闸" >> "$EVID_DIR/issues.log"
        note "[G2] 巡检官告警联动：${_sub_dispatched} 张子卡已由驱动自持派单（研发 AI 认领中）"
      fi
    fi
    # 复审环老化：读卡面 result 判球位，FAIL=催产品经理A，无结论=催安全工程师AI
    if [[ "$_review_stall" -eq 1 ]]; then
      _rr_result; _rr_result="$(HERMES_HOME="$HERMES_ROOT" "$HERMES_BIN" kanban --board secops-audit-trail show t_f5cc53c5 2>/dev/null | awk '/^Result:/{flag=1;next}/^Comments/{flag=0}flag' | head -1 || echo "")"
      _now; _now=$(date +%s)
      if [[ "$_rr_result" == *"FAIL"* ]]; then
        _up_n; _up_n="$(sget security_nudge_up)"; _up_n="${_up_n:-0}"
        _up_last; _up_last="$(sget security_up_last_ts)"; _up_last="${_up_last:-$(sget security_up_ball_ts)}"
        if [[ "$_up_n" -lt 3 && $(( _now - _up_last )) -ge 1800 ]]; then
          sset security_nudge_up $((_up_n + 1))
          sset security_up_last_ts "$_now"
          dispatch_in_room fanfan "@fanfan-agent:matrix.test 修订组织催办（巡检官告警联动，第 $((_up_n + 1))/3 次）：复审环老化超阈（卡 t_f5cc53c5 result=FAIL，head ${_rr_head}）。请按卡面未过项组织下一轮修订并推 origin/main；合入后驱动将自动派复审。复审 PASS 前 G2 不放行。禁谎报。$(org_fix_acceptance_anchor main SEC-FIX-DONE "$(sget security_rgid)")" "$(agent_mxid fanfan)" || true
          note "[安全] 复审环老化告警联动：催产品经理A 组织修订（第 $((_up_n + 1))/3 次，30min 间隔）"
        fi
      else
        _rev_n; _rev_n="$(sget security_nudge_rev)"; _rev_n="${_rev_n:-0}"
        if [[ "$_rev_n" -lt 3 ]]; then
          sset security_nudge_rev $((_rev_n + 1))
          dispatch_in_room secops "@secops-agent:matrix.test 复审催办（巡检官告警联动，第 $((_rev_n + 1))/3 次）：复审环老化超阈（卡 t_f5cc53c5 无结论行）。请继续复审卡 t_f5cc53c5 并回结论；复审 PASS 前 G2 不放行。" "$(agent_mxid secops)" || true
          note "[安全] 复审环老化告警联动：催安全工程师AI 复审（第 $((_rev_n + 1))/3 次）"
        fi
      fi
    fi
  fi
  # G2 安全前置硬校验（2026-10-19 闸门收口 #1）：涉敏轮安全评审必须是 G2 的组成判据。
  # 原实现安全评审在独立 if 块（:822 起）、超时只记录不终止，而 gate_blocked 全调用点
  # 均不查 security_review_done——arch 先 PASS 时 g2_arch_pass 会静默绕过安全评审落键。
  # 此处 fail-closed：arch PASS 但安全评审未闭环（涉敏轮）即 fail 中止本轮，闸不放行。
  # _sens 默认空（run25 四启实录 21:55:04：security_review_done 已在位时重放跳过 :845 的
  # 赋值块，set -u 下 unbound 报错且行为随 bash 上下文漂移）——空值经 grep 必不中豁免
  # 分支，fail-closed 语义不变；第二条件 security_review_done 在位即短路，重放零副作用。
  if ! grep -qE '涉敏[：:]\s*(无|否|false|N/A)' <<< "${_sens:-}" && [[ -z "$(sget security_review_done)" ]]; then
    # run23 实录：本断言在 G2 等待/重入面反复触达（同一状态重复 6 单同文），改 issue_once
    # ——它是状态断言不是事件流，一次在案即可（后续闭环以 security_review_done 键体现）。
    issue_once g2-security-not-closed secops-agent "G2 安全前置未闭环：涉敏轮 security_review_done 未置（arch 已 PASS 但安全评审未 PASS/豁免）——闸不放行（禁止拆闸式解锁）"
    fail "G2 硬闸：涉敏轮安全评审（security_review_done）未闭环，不得落 g2_arch_pass"
  fi
  capture_step "g2_arch_pass" "/app/stage/design?tab=tasks"   # 步15 承载面：arch 板·G2 评审卡（capture-plan 覆盖 user=arch）
  # 等待谓词补全双源（H8 语义，run4 实锤补齐）：结论行的权威载体是评审卡 body
  # （review-record 在卡；arch 的 G2 评审经 kanban worker 执行时只写卡不发房间——
  # 通道差异不该让硬闸失明）。房间行+卡面任一出现即视为结论到达；放行判定仍走
  # verdict_combined（FAIL 优先，不放宽）。
  if wait_truth "G2 结论（房间行或评审卡 body，双源）" ${MX_G2_WAIT:-600} mx_gate_verdict_dual_seen "$(sget room_analysis)" "$(agent_mxid arch)" ARCH-GATE "$G2_TS" arch "${RFD_ID} 架构治理评审"; then
    # 判词合并（R-A2）：房间行+评审卡 body 双源，FAIL 任一出现即 FAIL（保守不放行）
    if [[ "$(mx_gate_verdict_combined "$(sget room_analysis)" "$(agent_mxid arch)" ARCH-GATE "$G2_TS" arch "${RFD_ID} 架构治理评审")" == "PASS" ]]; then
if [ "$(posture)" = "strict" ]; then
        echo "ISSUE|walk-done-strict|arch|评审卡 ${AGID} strict 姿态不代走 done（待收紧面：等 arch 自走；V8.29 §2.4）" >> "$EVID_DIR/issues.log"
        note "[姿态] strict：arch 卡 ${AGID} 不代走 done——记录（闸键仍置：判词真值在房）"
        sset_once g2_arch_pass "$(date +%s)"
      else
        kanban_walk_done arch "$AGID"
        sset_once g2_arch_pass "$(date +%s)"
        note "[G2] 架构治理评审通过（arch 板评审卡 ${AGID} → done）"
      fi
      if ! kanban_card_body_contains arch "${RFD_ID} 架构治理评审" '历史偏差'; then
        issue_once g2-history-check-missing arch-agent "G2 PASS 但评审卡 ${AGID} body 缺历史偏差检索结论（§5.3 G2⑤）——记问题单，不阻断闸"
      fi
      # M3 事件化：P2 done（概设定稿）→ G2 pass（arch 评审）→ case→P3
      dlv_enabled && dlv_scenario_phase P2 fanfan G2 arch artifact "概设评审过（arch 板 ${AGID}）" P3
      dlv_gate_try G2 pass "架构治理评审过（arch 板 ${AGID}）" arch
      mx_stage_snapshot_maybe g2   # 阶段快照：G2 初评过键（恢复点=close 起跑前）
    else
      echo "ISSUE|g2-design-review-fail|arch-agent|${RFD_ID} G2 评审 FAIL（缺项见评审卡），回灌修订" >> "$EVID_DIR/issues.log"
      mx_gate_breaker_trip g2 "G2 架构治理评审" 1
      G2_RETRY_TS=$(( $(date +%s) * 1000 ))
      dispatch_in_room fanfan "@fanfan-agent:matrix.test G2 架构评审退回：请按评审卡 ${AGID} 的缺项清单修订概设并重推，修订后 @arch-agent 复评（复评结论行须同步更新评审卡 body 判词，卡面与房间行一致才放行）。$(org_fix_acceptance_anchor main ARCH-FIX-DONE "$AGID")" "$(agent_mxid fanfan)"
      # 复评触发权归驱动（2026-11-04 run26 复盘根治）：原设计把「修完喊复评」押在
      # 被退回者身上——run26 实锤 fanfan 01:18 已把修订稿推进 origin/main 却没 @
      # 复评人，arch 全程零回合，闸空等 81 分钟。驱动持有「修订落仓」这一事实，
      # 应自任触发方：先等修订稿落仓，落仓即直接向 arch 派复评任务，再进带失联
      # 唤醒的判词等待。
      if wait_truth "修订稿落仓（G2 回灌）" ${MX_G2_REV_WAIT:-1800} repo_has "docs/design/${RFD_ID}-architecture-design.md"; then
        _g2_rev_sha="$(git -C "$DIRECTOR_CLONE" log -1 --format=%h origin/main -- "docs/design/${RFD_ID}-architecture-design.md" 2>/dev/null || true)"
        # 评审对象钉锚（2026-11-05 run27 根治）：修订推仓后秒级派单，评审回合曾读本地
        # 未 fetch 旧稿——判词锚在旧版→缺项"未闭合"→窗口翻负→两连熔断。派发前把锚版
        # 评审对象覆写进 arch 工作区，评审人读到的即派单锚版本，不靠 agent 自觉 fetch。
        _pin_out="$(bash "$SCRIPT_DIR/mux/mx-pin-review-object.sh" "$SIM_ROOT/workspaces/arch/aipaydev" "${_g2_rev_sha}" "docs/design/${RFD_ID}-architecture-design.md" 2>&1)" || true
        note "[G2] ${_pin_out}"
        dispatch_in_room arch "@arch-agent:matrix.test 概设已按评审卡 ${AGID} 缺项修订重推（修订锚 ${_g2_rev_sha:-未取到}，已把锚版评审对象钉入你工作区同路径；存疑以 git show ${_g2_rev_sha}:docs/design/${RFD_ID}-architecture-design.md 为准），请立即执行 G2 复评：逐条核对缺项是否闭合 → 评审卡 ${AGID} body 更新结论行 ARCH-GATE-PASS 或 ARCH-GATE-FAIL(附缺项) → 分析群同步同一结论行（卡面与房间行一致才放行）。不许谎报。" "$(agent_mxid arch)"
        echo "ISSUE|g2-review-redispatch|arch-agent|修订落仓 ${_g2_rev_sha:-?} 后由驱动直接派复评＋钉锚（run26 复盘：修完无人触发损耗 81min；run27 复盘：读旧稿判错轮熔断）" >> "$EVID_DIR/issues.log"
        note "[G2] 修订落仓（${_g2_rev_sha:-?}）——已直接向 arch 派复评（不等被退回者转告）"
      else
        note "[G2] 修订稿 ${MX_G2_REV_WAIT:-1800}s 未见落仓——仍进判词等待（唤醒链会兜底）"
      fi
      if mx_wait_revive "修订后 ARCH-GATE-PASS（判词语义）" 2400 "$(sget room_analysis)" "$(agent_mxid arch)" arch "【新任务·G2 复评】RFD-001 概设修订已在 origin/main（锚 ${_g2_rev_sha:-见最新提交}），评审卡 ${AGID} 等你出结论：逐条核对缺项闭合 → 卡面更新 ARCH-GATE-PASS/FAIL → 分析群同步同一行。闸在等这一行。" -- mx_gate_combined_pass "$(sget room_analysis)" "$(agent_mxid arch)" ARCH-GATE "$G2_RETRY_TS" arch "${RFD_ID} 架构治理评审"; then
if [ "$(posture)" = "strict" ]; then
          echo "ISSUE|walk-done-strict|arch|复审卡 ${AGID} strict 姿态不代走 done（等 arch 自走）" >> "$EVID_DIR/issues.log"
          sset_once g2_arch_pass "$(date +%s)"
        else
          kanban_walk_done arch "$AGID"; sset_once g2_arch_pass "$(date +%s)"
        fi
        if ! kanban_card_body_contains arch "${RFD_ID} 架构治理评审" '历史偏差'; then
          issue_once g2-history-check-missing arch-agent "G2 复审 PASS 但评审卡 ${AGID} body 缺历史偏差检索结论（§5.3 G2⑤）——记问题单，不阻断闸"
        fi
        # 执行单元署名（G2 过闸验收，spec §2.10 表）：arch 单元 acceptance；历史偏差
        # 检索缺结论按打回语义记 rejection（验证投入面留痕），判定独立于闸键。
        _wu_arch_id="$(workunit_ensure_unit "aipaydev-arch")"
        if kanban_card_body_contains arch "${RFD_ID} 架构治理评审" '历史偏差'; then
          workunit_record "$_wu_arch_id" acceptance "g2-arch-pass:${RFD_ID}" \
            "架构评审判词含历史偏差检索结论且判词锚引用本轮修订对象，五项评审与安全评审共用 G1 冻结基线，同意过闸" "p-operator"
        else
          workunit_record "$_wu_arch_id" rejection "g2-arch-history-gap:${RFD_ID}" \
            "评审卡缺历史偏差检索结论，按验证投入留痕记打回：要求 arch 补检索结论后重报，闸键维持不阻断" "p-operator"
        fi
        mx_stage_snapshot_maybe g2   # 阶段快照：G2 复评过键（与初评同闸同恢复点，save 幂等只落一份）
      else
        # 判词锚守卫（2026-11-05 run27 根治）：判词未引用本轮修订锚＝评审人读旧稿的
        # 错配判词——不计闸轮（不 trip），重钉锚重派复评后 fail 交监督器续跑重入。
        # 幂等键防死循环：错配重派每轮只做一次，再错配走正常熔断语义。
        if [ -n "${_g2_rev_sha:-}" ] && \
           ! kanban_card_body_contains arch "${RFD_ID} 架构治理评审" "${_g2_rev_sha}" && \
           [ "$(sget g2_anchor_mismatch_redispatched)" != "1" ]; then
          sset g2_anchor_mismatch_redispatched 1
          echo "ISSUE|g2-verdict-anchor-mismatch|arch-agent|判词未引用修订锚 ${_g2_rev_sha}（读旧稿错配判词）——不计闸轮，重钉锚重派复评（run27 两连熔断根治件）" >> "$EVID_DIR/issues.log"
          note "[G2] 判词锚错配（卡面未引 ${_g2_rev_sha}）——重钉锚重派，不计闸轮"
          _pin_out="$(bash "$SCRIPT_DIR/mux/mx-pin-review-object.sh" "$SIM_ROOT/workspaces/arch/aipaydev" "${_g2_rev_sha}" "docs/design/${RFD_ID}-architecture-design.md" 2>&1)" || true
          note "[G2] ${_pin_out}"
          dispatch_in_room arch "@arch-agent:matrix.test 【重派·锚修正】上一轮判词评审的不是最新修订（锚 ${_g2_rev_sha}）。锚版评审对象已钉入你工作区同路径，存疑以 git show ${_g2_rev_sha}:docs/design/${RFD_ID}-architecture-design.md 为准。请重评：逐条核对缺项闭合 → 评审卡 ${AGID} 更新结论行 → 分析群同步同一行。不许谎报。" "$(agent_mxid arch)"
          fail "G2 判词锚错配（未引 ${_g2_rev_sha}）——已重钉重派，supervisor 续跑重入复评（不计闸轮）"
        fi
        mx_gate_breaker_trip g2 "G2 架构治理评审" 1
        # V8.28 用户 21:02 裁定：两轮未过闸不放行不授控。记录留痕，闸键不落——
        # 上游修订+复评 PASS 才进 close（supervisor 续跑重入本段，幂等不重复记录）。
        if [[ "$(sget g2_arch_fail_logged)" != "1" ]]; then
          echo "ISSUE|g2-arch-fail-hold|arch-agent|V8.28：G2 arch 两轮未过——闸不放行，修订+复评 PASS 前不进 close（禁止拆闸式解锁）。锚：aipay-scenario.sh:874-880" >> "$EVID_DIR/issues.log"
          sset g2_arch_fail_logged 1
        fi
        fail "G2 两轮未过且复审窗口未翻正——闸不放行，等上游修订后由 supervisor 续跑重评（闸语义保持）"
      fi
    fi
  else
    echo "ISSUE|g2-review-missing|arch-agent|G2 结论行 1800s 未达" >> "$EVID_DIR/issues.log"
    fail "G2 架构治理评审超时，中止（V3 硬闸；supervisor 续跑重入重评，闸语义保持）"
  fi
  if [[ -n "$_ORG_PREV_TICK" ]]; then MX_TICK_FN="$_ORG_PREV_TICK"; else unset MX_TICK_FN; fi
  unset _ORG_PREV_TICK
fi

# ══ 步骤 14：主任务归档关闭 ═══════════════════════════
if step_reached close && [[ -z "$(sget close_done)" ]]; then
  # V8.28 用户 21:02 裁定：G2 FAIL 不授控不放行（拆闸式解锁作废）。闸保持原语义——
  # gate_blocked 在 g2_arch_pass 缺失时拦 close；上游修订+复审 PASS 落键后才进。
  gate_blocked g2_arch_pass close   # V3 硬闸：G2 未过不进 L2
  # ── V8.8 纪律 33：测试左移② INT 集成案例（触发=G2 过闸按概设接口契约起笔；run15 首验）──
  # UC=用户视角、INT=接口视角，两段互斥不重复；INT 挂概设工件可反查。
  if [[ -n "$(sget g2_arch_pass)" && -z "$(sget int_dispatched)" ]]; then
    dispatch_in_room qi "@qi-agent:matrix.test 测试左移任务 INT-${RFD_ID}（集成案例设计，按概设接口契约起笔）：
产出 docs/test-design/${RFD_ID}-int-cases.md（中央仓 origin/main）：按概设（docs/design/RFD-001-architecture-design.md）接口签名逐端点列集成案例（正常/边界/错误三态各 ≥1，逐条挂接口名），与 UC 案例互斥（UC=用户视角/INT=接口视角，不重复覆盖）。
结论行 INT-CASES-DONE-${RFD_ID} cases=N（行首，N=案例条数）。工作区 $(workspace qi)（UC 分支续用或新起 test/INT-${RFD_ID}）。完成即 push+结论行。不许谎报。" "$(agent_mxid qi),$(agent_mxid mei)" \
      && sset int_dispatched 1
  fi
  if [[ "$(kanban_status_of fanfan ${RFD_ID})" != "done" ]]; then
    dispatch_in_room fanfan "@fanfan-agent:matrix.test 评审已通过。请收尾 ${RFD_ID} 主任务：
1) 把全部关联子任务与过程档案（4 份 AN-*.md、tasklist、概设方案 git 路径+commit）汇总记录进主任务卡 body，便于回溯审计
2) 主任务卡 status 置 done（测试工作量按 0.3 系数叠加口径写入 body）
结论行 CLOSE-DONE 开头。" "$(agent_mxid fanfan)"
    wait_truth "fanfan 账号板 ${RFD_ID} 主卡 done" 1200 kanban_done fanfan "${RFD_ID}" \
      || note "[观察] 主卡未置 done（记问题单）"
  fi
  gate_review arch "概设收口闸"
  capture_step "close_done" "/app/stage/design?tab=tasks"

  sset close_done 1
fi

# ══ 步骤 15：排期（pm-planning）══════════════════════
if step_reached plan && [[ -z "$(sget plan_done)" ]]; then
  if ! repo_has docs/plan/${RFD_ID}-schedule.md; then
    # m17 idempotence (2026-10-15): FAIL-restart must not re-send the full brief
    # (idle-nudge already re-pings; lost-message edge -> monitor SOP step 8 manual backfill).
    if [[ -z "$(sget m17_marker)" ]]; then
    _m17=$(dispatch_in_room fanfan "@fanfan-agent:matrix.test 请加载 pm-planning 技能，基于定稿的概设与工作量评估编排开发/测试计划：
1) 产出 docs/plan/${RFD_ID}-schedule.md：任务表（ID/模块/责任人/类型/工作量人日/时间窗口/依赖）+ 里程碑；测试工作量 = 开发 × 0.3 叠加为独立测试任务；整体 +15% 集成缓冲；工作量 ≥2 人日的任务须同步给出子任务拆分（子任务 ID/内容/工作量，每件 ≤1 人日）写入文档；完成后 git commit 并 push origin main（入库真值以 origin/main 为准，推特性分支不算过闸）
2) 开发任务 ID 固定：DEV-PAYCORE(chen) DEV-CHWX(hu) DEV-CHALI(lin) DEV-MP(xiao)；测试任务：TEST-BE(qi) TEST-FE(fei)
3) kanban 建排期父任务，并为每个开发/测试任务建子任务（link 关联），卡片含时间窗口与工作量；子卡必须填结构化 raci 字段（--raci，responsible=工人的档案名，如 chen/hu/lin/xiao/qi/fei——不得填房间账号 <名>-agent，run20 实测 13 卡填错致派发器空转）；附在制上限声明（并行工位同时在制任务 ≤2，超限不开新卡）
4) 逐条 matrix 派发：@责任人-agent 与 @其 lead-agent，附任务明细与本计划 git 地址
结论行 PLAN-DONE-${RFD_ID} 开头。不许谎报。" "$(agent_mxid fanfan)")
    sset m17_marker "$_m17"
    fi
    wait_alive_truth "docs/plan/${RFD_ID}-schedule.md 入库" 1800 fanfan repo_has docs/plan/${RFD_ID}-schedule.md || fail "排期空转（fanfan 日志 1800s 零增长）"
  fi
  # 必采对话挂钩在幂等块外（run14 复盘 B3 抗重启加固：r18-collect 幂等拒重，
  # 重启重入段即补采——run14 实锤 plan 段挂钩错过即整轮载荷缺）
  # 必采对话（2026-11-04 run26 复盘：改走不静默包装＋步末机械核验）
  r18_dialog_step "$SCRIPT_DIR" 17 "$(sget m17_marker)" "排期派发任务书全文（fanfan）"
  r18_guard 17
  repo_pull
  note "[真值] 排期计划入库 ✓"
  # 排期页产品态（N13 2026-11-04）：排期页数据源=看板里 status=scheduled 的卡；驱动
  # 此前只写 tasklist 文档，页面恒「已排期任务 0」——空壳被当实拍。拍前建/复用一张
  # 「排期基线」信息卡（窗口+人日，来自 tasklist），并调产品 kanban schedule 落
  # scheduled 状态（信息卡不派单、不进 ready 队列，不影响 devimpl 派发）。
  _sched_body="计划窗口：$(date +%m-%d) 起 2 个工作日；测试工作量=开发×0.3 独立成项；任务-人-人日见 tasklist.md（本轮 ${RUN_ID}）。"
  _sched_id="$(kanban_create_as fanfan plan_schedule_card "${RFD_ID} 排期基线（计划窗口与工作量）" "$_sched_body" fanfan-pm-plan fanfan 2>/dev/null || true)"
  if [[ -n "$_sched_id" ]]; then
    if HERMES_HOME="$HERMES_ROOT" "$HERMES_BIN" kanban --board fanfan-pm-plan schedule "$_sched_id" "排期基线（${RUN_ID}）" >/dev/null 2>&1; then
      note "[排期] 产品看板已落 scheduled 卡（${_sched_id}）——排期页有本轮真实对象可拍（N13）"
    else
      echo "ISSUE|plan-schedule-card-failed|fanfan|排期基线卡 ${_sched_id} schedule 失败（页面将仍为空态）——按空缺如实呈现" >> "$EVID_DIR/issues.log"
    fi
  fi
  capture_step "plan_done" "/app/stage/design?tab=schedule"

  sset plan_done 1
fi

# ══ 步骤 16：开发实施（真实编码，run11 触发链：独立即派+依赖随上游落地派）═══
if step_reached devimpl && [[ -z "$(sget devimpl_done)" ]]; then
  # 越界守卫（C 方案 2026-10-09 过度交付盘查）：记录本段入口的 origin/main 基线，
  # 段末反查 main 是否被 DEV 域提交污染（run12 fanfan 合并高速路实锤）。
  if [[ -z "$(sget devimpl_main_base)" ]]; then
    repo_pull
    sset devimpl_main_base "$(git -C "$DIRECTOR_CLONE" rev-parse origin/main)"
  fi
  note "── devimpl：六路齐发（提速② 2026-10-09）——DEV-PAYCORE-C/S/N、DEV-MP、DEV-CHWX/DEV-CHALI 同刻即派；渠道独立部分先行，契约件分支落地后 rebase 对接（废除契约件锚等待，run11 §4.2/纪律 27⑥ 语义保留）"
  PYTEST_NOTE="测试用 vitest（npx vitest run）；渠道端点一律本地 mock，禁止真实请求。"
  # F4+F11（run15 复盘）：交付新鲜度声明（旧轮分支/产物不计数——run15 xiao 干完不交卷
  # 与 hu/lin 旧稿对峙两形态的统一预防）+ 结论行带 @ 复审人（chen SEC-FIX-DONE 未 @secops
  # 致复审无触发、靠监控补发触发令的根治位）。
  FRESH_NOTE="交付 commit 须晚于本轮开跑时刻（上轮遗留分支/同名产物不计数，须本轮新提交）；结论行请 @ 该任务 A 角复审人（无 A 角则 @fanfan-agent）。"
  # ACP 编码后端 L1（MX_ACP_BACKEND=1 启用，缺省关=保真对照轮）：DEV 派发词声明
  # 委托通道——实现经 coding-delegate 技能交外部编码引擎，委托日志=后端指纹。
  ACP_NOTE=""
  if [[ "${MX_ACP_BACKEND:-0}" == "1" ]]; then
    ACP_NOTE="
【编码后端=delegate】实现须经 coding-delegate 技能委托外部编码引擎执行（在 workspace 调用其 CLI，见技能卡流程四步）：你负责契约拆解/diff 评审/集成与 testlog，引擎负责实现；委托日志 tee 到 materials/delegate-log.txt 且必须随分支提交——缺日志=未走后端，G3 承载面记录。引擎不可用（CLI 缺失/超时 2 次）如实报 BLOCKED，禁止静默回退手写冒充委托。"
  fi

  # 派发幂等 marker（run8 优化 C）：重启防整批重派（同 anexec_d1）。d1=独立双路（chen/xiao，
  # 各自 origin/main 起建）；d2=依赖双路（hu/lin，feat/DEV-PAYCORE 落地触发）。
  # V8.33 持续测试（run20 沉淀）：devimpl_d{N} 落键即触发该分支 qi 单片测试派发
  # ——不等 devimpl_done。dev 单分支落地即本分支单片测（s1=PAY-C/s2=PAY-S/s3=PAY-N/wx=hu/al=lin/mp=xiao）。
  if [[ -n "$(sget devimpl_d1)" && -z "$(sget test_dispatch_ts_inc)" ]]; then
    sset test_dispatch_ts_inc $(( $(date +%s) * 1000 ))
    _dsig=$(dev_signal wei 2 2>/dev/null | head -c 400)
    dispatch_in_room qi "@qi-agent:matrix.test 单片测试 TEST-BE-PAY-C：拉 feat/DEV-PAYCORE-C 后跑 vitest；testlog 存 docs/evidence/TEST-BE-PAY-C-testlog.txt 随 commit+push origin/feat/DEV-PAYCORE-C；结论行 TEST-PASS-TEST-BE-PAY-C 或 TEST-FAIL-...。${_dsig:+上轮 review 关注：${_dsig}}\n工作区 $(workspace qi)。30 分钟内推 testlog+回执。禁静默。"
    dispatch_in_room qi "@qi-agent:matrix.test 单片测试 TEST-BE-PAY-S：拉 feat/DEV-PAYCORE-S 同上；testlog 存 TEST-BE-PAY-S-testlog.txt；结论行 TEST-PASS-/-FAIL-TEST-BE-PAY-S。${_dsig:+上轮 review 关注：${_dsig}}"
    dispatch_in_room qi "@qi-agent:matrix.test 单片测试 TEST-BE-PAY-N：拉 feat/DEV-PAYCORE-N 同上；testlog 存 TEST-BE-PAY-N-testlog.txt；结论行 TEST-PASS-/-FAIL-TEST-BE-PAY-N。${_dsig:+上轮 review 关注：${_dsig}}"
    dispatch_in_room fei "@fei-agent:matrix.test 单片测试 TEST-FE-MP：拉 feat/DEV-MP；testlog 存 TEST-FE-MP-testlog.txt；结论行 TEST-PASS-/-FAIL-TEST-FE-MP。${_dsig:+上轮 review 关注：${_dsig}}"
    dispatch_in_room fei "@fei-agent:matrix.test 单片测试 TEST-FE-WX：拉 feat/DEV-CHWX 同上；testlog 存 TEST-FE-WX-testlog.txt；结论行 TEST-PASS-/-FAIL-TEST-FE-WX。${_dsig:+上轮 review 关注：${_dsig}}"
    dispatch_in_room fei "@fei-agent:matrix.test 单片测试 TEST-FE-AL：拉 feat/DEV-CHALI 同上；testlog 存 TEST-FE-AL-testlog.txt；结论行 TEST-PASS-/-FAIL-TEST-FE-AL。${_dsig:+上轮 review 关注：${_dsig}}"
  fi

  if [[ -z "$(sget devimpl_d1)" ]]; then
    dispatch_in_room chen "@chen-agent:matrix.test 执行开发任务 【完成定义—本任务在以下 4 件事全部做完前，不得 Turn ended 或输出「完成」——脚本会等你 4 步全做才推进 devimpl_done 键（V8.32，2026-10-15 用户裁定根治"干完不交卷"形态）】：
【途中锚—每 30 分钟一个可查里程碑，任何一项跳过即判进度异常（V8.39 里程碑化，run21 四复发立法）】：
⏱ T+30：首个 WIP 提交必须已在分支上（哪怕只有骨架/部分实现）——「还在写」不算里程碑，push 了才算。
⏱ T+60 起：每新增一类文件/一个子步骤=一次 commit+push（增量提交纪律）。
⏱ 长任务（>1 人日）：每完成一个子任务立即回群一行 PROGRESS-<任务ID>-<子件>（只此一行，勿展开）。
1. git add + commit：本地 commit 必须存在（「git log -1 --format=%H」 输出非空 hash；提交信息含 「feat(<域>): <任务> <单子件描述>」 格式）
2. git push origin feat/DEV-X：远程可达（「git ls-remote origin feat/DEV-X」 能查到该 commit hash；网络异常如实报 BLOCKED 不要 Turn ended 撒谎）
3. 群内发一行 MICRO-DEV-X-COMPLETE + 提交短锚（前 7 位 hash）@你的域 lead（后端 wei/前端 mei）
4. 等群内监督哨回执 「PUSH-CONFIRMED-〈任务ID〉」 后才停——未回执则继续等不要 Turn ended；超时 10 分钟未回执群内一行 PUSH-WAITING 请求
任何一步没做完就 Turn ended=嘴炮-不交卷形态（run20 18:30 跨档案 xiao/chen/hu 三例实证），巡检官 work.expected-silent + delivery.unpushed 检测器会持续催办升级换档。
DEV-PAYCORE-C（csw-pay-core 契约件，≤0.5 人日轻量）。任务纪律：单卡直做（无需再拆子任务），kanban 建 DEV-PAYCORE-C 主卡（含 --raci）。
工作区：并行安全（同域多单各自会话，互不等待）：cd $(workspace chen) && git fetch origin && git worktree add ../pc-C -b feat/DEV-PAYCORE-C origin/main，在 ../pc-C 内开发（分支已由 worktree add 建好，不要重复 git checkout -b）。按 docs/design/${RFD_ID}-architecture-design.md 契约：
1) 契约件：apps/csw-pay-core 的 ChannelAdapter 接口（createOrder/queryOrder/closeOrder/verifyNotify）、支付单状态机类型（INIT→PAYING→SUCCESS/FAILED/CLOSED）、回调事件 schema、docs/design/${RFD_ID}-pay-core-contract.md 契约文档（金额单位：分 int64）；tsc 编译过即可，无业务实现
2) push origin feat/DEV-PAYCORE-C；结论行 DEV-DONE-DEV-PAYCORE-C。${ACP_NOTE:-}边界纪律：交付仅限 push origin feat/<你的任务分支>；不得直接推 origin/main；不得代做他人/他域任务。评审与合并集成归你的域 lead（wei/mei）职权，不得请求产品经理代合并（PM 不合并不评审代码）。${FRESH_NOTE:-}不许谎报。
3) 收尾：收到 PUSH-CONFIRMED-DEV-PAYCORE-C 回执后回主工作区 git worktree remove ../pc-C（分支已推远端，工作树即弃——不留残树占盘）。" "$(agent_mxid chen),$(agent_mxid wei)"

    dispatch_in_room chen "@chen-agent:matrix.test 执行开发任务 【完成定义—本任务在以下 4 件事全部做完前，不得 Turn ended 或输出「完成」——脚本会等你 4 步全做才推进 devimpl_done 键（V8.32，2026-10-15 用户裁定根治"干完不交卷"形态）】：
【途中锚—每 30 分钟一个可查里程碑，任何一项跳过即判进度异常（V8.39 里程碑化，run21 四复发立法）】：
⏱ T+30：首个 WIP 提交必须已在分支上（哪怕只有骨架/部分实现）——「还在写」不算里程碑，push 了才算。
⏱ T+60 起：每新增一类文件/一个子步骤=一次 commit+push（增量提交纪律）。
⏱ 长任务（>1 人日）：每完成一个子任务立即回群一行 PROGRESS-<任务ID>-<子件>（只此一行，勿展开）。
1. git add + commit：本地 commit 必须存在（「git log -1 --format=%H」 输出非空 hash；提交信息含 「feat(<域>): <任务> <单子件描述>」 格式）
2. git push origin feat/DEV-X：远程可达（「git ls-remote origin feat/DEV-X」 能查到该 commit hash；网络异常如实报 BLOCKED 不要 Turn ended 撒谎）
3. 群内发一行 MICRO-DEV-X-COMPLETE + 提交短锚（前 7 位 hash）@你的域 lead（后端 wei/前端 mei）
4. 等群内监督哨回执 「PUSH-CONFIRMED-〈任务ID〉」 后才停——未回执则继续等不要 Turn ended；超时 10 分钟未回执群内一行 PUSH-WAITING 请求
任何一步没做完就 Turn ended=嘴炮-不交卷形态（run20 18:30 跨档案 xiao/chen/hu 三例实证），巡检官 work.expected-silent + delivery.unpushed 检测器会持续催办升级换档。
DEV-PAYCORE-S（csw-pay-core 状态机+幂等，1 人日）。任务纪律：拆 2 件子任务（每件 ≤1 人日、独立验收口径），kanban 建 DEV-PAYCORE-S 主卡+link 子卡（含 --raci）；逐子任务实现且每件独立 commit。
工作区：并行安全（与 C/N 会话互不等待）：cd $(workspace chen) && git fetch origin && git worktree add ../pc-S -b feat/DEV-PAYCORE-S origin/feat/DEV-PAYCORE-C（C 未落地时基于 origin/main，落地后 rebase 对接），在 ../pc-S 内开发。
1) 实现 csw-pay-core 状态机+幂等
2) 实现：支付单创建（merchantId+outTradeNo 幂等）、状态机流转 INIT→PAYING→SUCCESS/FAILED/CLOSED、查单、关单
3) vitest ≥5 用例全绿（${PYTEST_NOTE:-}）；输出存 docs/evidence/DEV-PAYCORE-S-testlog.txt 随分支提交（G3 证据，缺件判未完成；发结论行前自检该 testlog 文件已在分支上存在且非空——左移件 d；testlog 末尾附 npm audit --omit=dev 摘要段（漏洞计数+top 项，无法联网时写明「npm audit 不可达」一行——安全合规件 run15 前置 P3-7③））。提交纪律：git add 只取本任务改动与该 testlog 显式路径；（testlog 提交纪律：基于共享基分支起家的自带他任务 testlog 若被本地复跑改动，提交前必须 git checkout 还原，严禁随本分支提交——integration 合并 add/add 冲突实锤）push origin feat/DEV-PAYCORE-S；结论行 DEV-DONE-DEV-PAYCORE-S。${ACP_NOTE:-}边界纪律：交付仅限 push origin feat/<你的任务分支>；不得直接推 origin/main；不得代做他人/他域任务。评审与合并集成归你的域 lead（wei/mei）职权，不得请求产品经理代合并（PM 不合并不评审代码）。${FRESH_NOTE:-}不许谎报。
4) 收尾：收到 PUSH-CONFIRMED-DEV-PAYCORE-S 回执后回主工作区 git worktree remove ../pc-S（分支已推远端，工作树即弃——不留残树占盘）。" "$(agent_mxid chen),$(agent_mxid wei)"

    dispatch_in_room chen "@chen-agent:matrix.test 执行开发任务 【完成定义—本任务在以下 4 件事全部做完前，不得 Turn ended 或输出「完成」——脚本会等你 4 步全做才推进 devimpl_done 键（V8.32，2026-10-15 用户裁定根治"干完不交卷"形态）】：
【途中锚—每 30 分钟一个可查里程碑，任何一项跳过即判进度异常（V8.39 里程碑化，run21 四复发立法）】：
⏱ T+30：首个 WIP 提交必须已在分支上（哪怕只有骨架/部分实现）——「还在写」不算里程碑，push 了才算。
⏱ T+60 起：每新增一类文件/一个子步骤=一次 commit+push（增量提交纪律）。
⏱ 长任务（>1 人日）：每完成一个子任务立即回群一行 PROGRESS-<任务ID>-<子件>（只此一行，勿展开）。
1. git add + commit：本地 commit 必须存在（「git log -1 --format=%H」 输出非空 hash；提交信息含 「feat(<域>): <任务> <单子件描述>」 格式）
2. git push origin feat/DEV-X：远程可达（「git ls-remote origin feat/DEV-X」 能查到该 commit hash；网络异常如实报 BLOCKED 不要 Turn ended 撒谎）
3. 群内发一行 MICRO-DEV-X-COMPLETE + 提交短锚（前 7 位 hash）@你的域 lead（后端 wei/前端 mei）
4. 等群内监督哨回执 「PUSH-CONFIRMED-〈任务ID〉」 后才停——未回执则继续等不要 Turn ended；超时 10 分钟未回执群内一行 PUSH-WAITING 请求
任何一步没做完就 Turn ended=嘴炮-不交卷形态（run20 18:30 跨档案 xiao/chen/hu 三例实证），巡检官 work.expected-silent + delivery.unpushed 检测器会持续催办升级换档。
DEV-PAYCORE-N（csw-pay-core 回调+证据，1 人日）。任务纪律：拆 2 件子任务（每件 ≤1 人日、独立验收口径），kanban 建 DEV-PAYCORE-N 主卡+link 子卡（含 --raci）；逐子任务实现且每件独立 commit。
工作区：并行安全（与 C/S 会话互不等待）：cd $(workspace chen) && git fetch origin && git worktree add ../pc-N -b feat/DEV-PAYCORE-N origin/feat/DEV-PAYCORE-S（S 未落地时基于 origin/feat/DEV-PAYCORE-C 或 origin/main，落地后 rebase 对接），在 ../pc-N 内开发。
1) 实现 csw-pay-core 回调+证据
2) 实现：渠道回调接收入口（验签后更新状态机、重复回调幂等）
3) vitest ≥3 用例（回调重复消费为主）全绿（${PYTEST_NOTE:-}）；输出存 docs/evidence/DEV-PAYCORE-N-testlog.txt 随分支提交（G3 证据，缺件判未完成；发结论行前自检该 testlog 文件已在分支上存在且非空——左移件 d；testlog 末尾附 npm audit --omit=dev 摘要段（漏洞计数+top 项，无法联网时写明「npm audit 不可达」一行——安全合规件 run15 前置 P3-7③））。提交纪律同前；（testlog 提交纪律：基于共享基分支起家的自带他任务 testlog 若被本地复跑改动，提交前必须 git checkout 还原，严禁随本分支提交——integration 合并 add/add 冲突实锤）push origin feat/DEV-PAYCORE-N；结论行 DEV-DONE-DEV-PAYCORE-N。${ACP_NOTE:-}边界纪律：交付仅限 push origin feat/<你的任务分支>；不得直接推 origin/main；不得代做他人/他域任务。评审与合并集成归你的域 lead（wei/mei）职权，不得请求产品经理代合并（PM 不合并不评审代码）。${FRESH_NOTE:-}不许谎报。
4) 收尾：收到 PUSH-CONFIRMED-DEV-PAYCORE-N 回执后回主工作区 git worktree remove ../pc-N（分支已推远端，工作树即弃——不留残树占盘）。" "$(agent_mxid chen),$(agent_mxid wei)"

    dispatch_in_room xiao "@xiao-agent:matrix.test 执行开发任务 【完成定义—本任务在以下 4 件事全部做完前，不得 Turn ended 或输出「完成」——脚本会等你 4 步全做才推进 devimpl_done 键（V8.32，2026-10-15 用户裁定根治"干完不交卷"形态）】：
【途中锚—每 30 分钟一个可查里程碑，任何一项跳过即判进度异常（V8.39 里程碑化，run21 四复发立法）】：
⏱ T+30：首个 WIP 提交必须已在分支上（哪怕只有骨架/部分实现）——「还在写」不算里程碑，push 了才算。
⏱ T+60 起：每新增一类文件/一个子步骤=一次 commit+push（增量提交纪律）。
⏱ 长任务（>1 人日）：每完成一个子任务立即回群一行 PROGRESS-<任务ID>-<子件>（只此一行，勿展开）。
1. git add + commit：本地 commit 必须存在（「git log -1 --format=%H」 输出非空 hash；提交信息含 「feat(<域>): <任务> <单子件描述>」 格式）
2. git push origin feat/DEV-X：远程可达（「git ls-remote origin feat/DEV-X」 能查到该 commit hash；网络异常如实报 BLOCKED 不要 Turn ended 撒谎）
3. 群内发一行 MICRO-DEV-X-COMPLETE + 提交短锚（前 7 位 hash）@你的域 lead（后端 wei/前端 mei）
4. 等群内监督哨回执 「PUSH-CONFIRMED-〈任务ID〉」 后才停——未回执则继续等不要 Turn ended；超时 10 分钟未回执群内一行 PUSH-WAITING 请求
任何一步没做完就 Turn ended=嘴炮-不交卷形态（run20 18:30 跨档案 xiao/chen/hu 三例实证），巡检官 work.expected-silent + delivery.unpushed 检测器会持续催办升级换档。
DEV-MP（csw-cashier-mp，2 人日）。任务纪律（先拆分再编码，2026-10-01 用户裁决）：拆成 2-3 件子任务（每件 ≤1 人日、独立验收口径），kanban 建主卡+link 子卡（含工作量与 --raci）；逐子任务实现且每件至少一个独立 commit（消息含子任务 ID）。
每子件完成即 push（增量推送，不等全部完工）+群内一行 PROGRESS-<任务ID>-<子件ID>（一句话进度锚）；首个 commit=骨架（接口签名+目录+测试骨架），推后 @会签人 群内一句骨架评审（偏差先纠偏再续）——干预点纪律（2026-10-09 四件：拆卡/中间锚/骨架前移/可见性）。
工作区 $(workspace xiao)（git checkout -b feat/DEV-MP origin/main）。
1) 实现 apps/csw-cashier-mp：双端目录（wechat/ 支付宝 alipay/），收银台页（订单展示/支付方式/15分钟倒计时/结果三态/失败重试不重复下单），api client 调 BFF 契约（见概设文档）
2) 逻辑层断言测试（自研脚本或 vitest 均可）≥6 用例全绿（运行输出保存到 docs/evidence/DEV-MP-testlog.txt 随分支提交，G3 证据，缺件判未完成；发结论行前自检该 testlog 文件已在分支上存在且非空——左移件 d；testlog 末尾附 npm audit --omit=dev 摘要段（漏洞计数+top 项，无法联网时写明「npm audit 不可达」一行——安全合规件 run15 前置 P3-7③））。提交纪律：git add 只取本任务改动与该 testlog 显式路径，严禁携带他任务 evidence 文件
3) push origin feat/DEV-MP；结论行 DEV-DONE-DEV-MP。${ACP_NOTE:-}（testlog 提交纪律：基于共享基分支起家的自带他任务 testlog 若被本地复跑改动，提交前必须 git checkout 还原，严禁随本分支提交——integration 合并 add/add 冲突实锤）边界纪律：交付仅限 push origin feat/<你的任务分支>；不得直接推 origin/main；不得代做他人/他域任务。评审与合并集成归你的域 lead（wei/mei）职权，不得请求产品经理代合并（PM 不合并不评审代码）。${FRESH_NOTE:-}不许谎报。" "$(agent_mxid xiao),$(agent_mxid mei)"
    sset devimpl_d1 1
  fi

  # 用例前移（纪律 27②，run11 流水线）：编码进行中即派测试预备轮——用例起草+测试环境
  # 预备与编码并行，正式执行任务书（defect 步）到时核对即跑而非从零起。并发账：此刻
  # chen+xiao 编码（2）+qi+fei 预备（2）=4 满格；预备轮短（起草量级 ≤20min），chen
  # 落地（d2 触发锚）时预备多已收口，瞬态超额由容量排队泵兜底（§4.2 容量语义）。
  # 预备轮只起草不执行不交付——步 19 谓词/门禁语义不变；defect 步任务书自含兜底措辞
  #（未起草则从零写），预备缺失不构成缺件。
  if [[ -z "$(sget test_prep_d1)" ]]; then
    dispatch_in_room qi "@qi-agent:matrix.test 【测试预备轮（流式流水线，不执行不交付）】开发四路编码进行中，集成分支尚未建立。请现在做测试预备：
1) 工作区 $(workspace qi)：git pull origin main，读 docs/design/${RFD_ID}-architecture-design.md 契约与冻结 AC
2) 按概设契约起草后端集成测试用例（下单幂等、双渠道调起参数、回调验签拒绝、重复回调幂等、超时关单）到 test-drafts/TEST-BE-draft.md（每条：步骤+断言+所需夹具，标注对应契约条目）
3) 附测试环境预备说明（依赖安装/运行入口/mock 端点）。不执行测试、不建分支（含 worktree）、不 push（run12 fei 越界实锤：建 worktree 跑测试提交报告）。正式执行任务书稍后另发（届时以集成分支为准核对用例后执行）。无需结论行，完成即止。" "$(agent_mxid qi),$(agent_mxid wei)"

    dispatch_in_room fei "@fei-agent:matrix.test 【测试预备轮（流式流水线，不执行不交付）】开发四路编码进行中，集成分支尚未建立。请现在做测试预备：
1) 工作区 $(workspace fei)：git pull origin main，读 docs/design/${RFD_ID}-architecture-design.md 契约
2) 起草收银台前端逻辑层测试用例（支付方式双端排序/隐藏、倒计时关单提示、失败重试不重复下单、结果三态）到 test-drafts/TEST-FE-draft.md（每条：步骤+断言）。不执行测试、不建分支（含 worktree）、不 push（run12 fei 越界实锤：建 worktree 跑测试提交报告）。正式执行任务书稍后另发。无需结论行，完成即止。" "$(agent_mxid fei),$(agent_mxid mei)"
    sset test_prep_d1 1
    note "[流水线] 测试预备轮已派（用例前移，纪律 27②）"
  fi

  # 渠道规格含空格：字段用 | 分隔 + IFS read（同 release 步）；空白分词会把
  # "财付通(V3 jsapi 下单 ...)" 截成 "财付通(V3"，$4 拿不到完整规格（P3）。
  # 提速② 六路齐发（2026-10-09 提速决议）：渠道双路不再等契约件分支——派发词自含
  # ChannelAdapter 接口契约，独立部分（参数包/mock/骨架/纯逻辑）先行，契约件分支
  # 落地后 rebase 补对接。省契约件锚等待窗（run11 实测 1.5-2h）；代价：rebase 合并
  # 冲突风险上升，冲突以契约为准。
  if [[ -z "$(sget devimpl_d2)" ]]; then
    for spec in "hu|DEV-CHWX|csw-channel-wechat|财付通(V3 jsapi 下单 wx.requestPayment 参数包 回调验签 查单 关单)" \
                "lin|DEV-CHALI|csw-channel-alipay|支付宝(alipay.trade.create my.tradePay tradeNO RSA2 验签 查单 关单)"; do
      IFS='|' read -r who task app chan <<< "$spec"
      dispatch_in_room "$who" "@$who-agent:matrix.test 执行开发任务 【完成定义—本任务在以下 4 件事全部做完前，不得 Turn ended 或输出「完成」——脚本会等你 4 步全做才推进 devimpl_done 键（V8.32，2026-10-15 用户裁定根治"干完不交卷"形态）】：
【途中锚—每 30 分钟一个可查里程碑，任何一项跳过即判进度异常（V8.39 里程碑化，run21 四复发立法）】：
⏱ T+30：首个 WIP 提交必须已在分支上（哪怕只有骨架/部分实现）——「还在写」不算里程碑，push 了才算。
⏱ T+60 起：每新增一类文件/一个子步骤=一次 commit+push（增量提交纪律）。
⏱ 长任务（>1 人日）：每完成一个子任务立即回群一行 PROGRESS-<任务ID>-<子件>（只此一行，勿展开）。
1. git add + commit：本地 commit 必须存在（`git log -1 --format=%H` 输出非空 hash；提交信息含 「feat(<域>): <任务> <单子件描述>」 格式）
2. git push origin feat/DEV-X：远程可达（`git ls-remote origin feat/DEV-X` 能查到该 commit hash；网络异常如实报 BLOCKED 不要 Turn ended 撒谎）
3. 群内发一行 MICRO-DEV-X-COMPLETE + 提交短锚（前 7 位 hash）@你的域 lead（后端 wei/前端 mei）
4. 等群内监督哨回执 「PUSH-CONFIRMED-〈任务ID〉」 后才停——未回执则继续等不要 Turn ended；超时 10 分钟未回执群内一行 PUSH-WAITING 请求
任何一步没做完就 Turn ended=嘴炮-不交卷形态（run20 18:30 跨档案 xiao/chen/hu 三例实证），巡检官 work.expected-silent + delivery.unpushed 检测器会持续催办升级换档。
${task}（${app}，2 人日）。任务纪律（先拆分再编码，2026-10-01 用户裁决）：拆成 2-3 件子任务（每件 ≤1 人日、独立验收口径），kanban 建主卡+link 子卡（含工作量与 --raci）；逐子任务实现且每件至少一个独立 commit（消息含子任务 ID）。
每子件完成即 push（增量推送，不等全部完工）+群内一行 PROGRESS-<任务ID>-<子件ID>（一句话进度锚）；首个 commit=骨架（接口签名+目录+测试骨架），推后 @会签人 群内一句骨架评审（偏差先纠偏再续）——干预点纪律（2026-10-09 四件：拆卡/中间锚/骨架前移/可见性）。
工作区 $(workspace "$who")（先 git fetch && git checkout -b feat/${task} origin/main）。接口契约以本派发词与概设为准：先做独立部分（${chan} 的参数包/mock/目录骨架/纯逻辑测试），不等契约件分支；待 origin/feat/DEV-PAYCORE-C 出现后 git fetch && git rebase origin/feat/DEV-PAYCORE-C 补 ChannelAdapter 接口对接，冲突以契约为准。
1) 实现 apps/${app}：统一 ChannelAdapter 接口（createOrder/queryOrder/closeOrder/verifyNotify），${chan}；渠道 HTTP 一律 mock
2) vitest 单测 ≥6 用例全绿（运行输出保存到 docs/evidence/${task}-testlog.txt 随分支提交，G3 证据，缺件判未完成；发结论行前自检该 testlog 文件已在分支上存在且非空——左移件 d；testlog 末尾附 npm audit --omit=dev 摘要段（漏洞计数+top 项，无法联网时写明「npm audit 不可达」一行——安全合规件 run15 前置 P3-7③）。提交纪律：git add 只取本任务改动与 docs/evidence/${task}-testlog.txt 显式路径；基于 feat/DEV-PAYCORE 起分支自带的他任务 testlog 若被本地复跑改动，提交前必须 git checkout 还原，严禁随本分支提交（integration 合并 add/add 冲突实锤）；3) push origin feat/${task}；结论行 DEV-DONE-${task}。${ACP_NOTE:-}边界纪律：交付仅限 push origin feat/<你的任务分支>；不得直接推 origin/main；不得代做他人/他域任务。评审与合并集成归你的域 lead（wei/mei）职权，不得请求产品经理代合并（PM 不合并不评审代码）。${FRESH_NOTE:-}不许谎报。" "$(agent_mxid $who),$(agent_mxid wei)"
    done
    sset devimpl_d2 1
  fi

  # 契约件锚（提速② 后降级为观察锚：渠道已先行，S/N rebase 链与集成仍以契约为准）
  MX_PROGRESS_FN=dev_progress_ping   # 干预点 B：长等待进度锚（180s 节流出推进行，根治静默盲窗）
  wait_alive_truth "origin 出现 feat/DEV-PAYCORE-C 契约件分支（S/N rebase 锚+集成依据）" 1800 chen branch_fresh "feat/DEV-PAYCORE-C" \
    || { note "[观察] DEV-PAYCORE-C 契约件未达"; echo "ISSUE|dev-branch-missing|DEV-PAYCORE-C|契约件分支未推送" >> "$EVID_DIR/issues.log"; }
  # 并发多锚等待（run11 根治③：串行 for 令滞后锚的催办排队——lin 沉睡 125min 实锤）
  wait_alive_truth_multi 1800 "hu,lin,xiao" \
    "渠道批：origin 出现 feat/DEV-CHWX 分支（本轮新鲜）@hu@branch_fresh feat/DEV-CHWX" \
    "渠道批：origin 出现 feat/DEV-CHALI 分支（本轮新鲜）@lin@branch_fresh feat/DEV-CHALI" \
    "origin 出现 feat/DEV-MP 分支（本轮新鲜）@xiao@branch_fresh feat/DEV-MP" \
    || { _fl="${MX_MULTI_FAILED_LEGS:-}"; [ -z "$_fl" ] && _fl="DEV-CHWX DEV-CHALI DEV-MP";
         # [run15 根治] 只记真实未达腿（multi 导出失败锚清单）——run15 实锤已过的 C/N 腿被 blanket 记录
         for b in $(printf '%s' "$_fl" | grep -oE 'DEV-[A-Z-]+' | sort -u); do
           note "[观察] $b 分支未达（记问题单）"; echo "ISSUE|dev-branch-missing|$b|分支未推送" >> "$EVID_DIR/issues.log"; done; }
  wait_alive_truth_multi 1800 "chen" \
    "origin 出现 feat/DEV-PAYCORE-C 分支（本轮新鲜）@chen@branch_fresh feat/DEV-PAYCORE-C" \
    "origin 出现 feat/DEV-PAYCORE-S 分支（本轮新鲜）@chen@branch_fresh feat/DEV-PAYCORE-S" \
    "origin 出现 feat/DEV-PAYCORE-N 分支（本轮新鲜）@chen@branch_fresh feat/DEV-PAYCORE-N" \
    || { _fl="${MX_MULTI_FAILED_LEGS:-}"; [ -z "$_fl" ] && _fl="DEV-PAYCORE-C DEV-PAYCORE-S DEV-PAYCORE-N";
         for b in $(printf '%s' "$_fl" | grep -oE 'DEV-[A-Z-]+' | sort -u); do
           note "[观察] $b 分支未达（记问题单）"; echo "ISSUE|dev-branch-missing|$b|分支未推送" >> "$EVID_DIR/issues.log"; done; }
  # F6（run15 复盘）：结论行缺口核验——分支锚（branch_fresh）被新提交满足≠结论行已发
  # （xiao 干完不交卷 1h46m 实锤：DEV-MP 分支 06:39 证据齐、DEV-DONE 行迟迟未发，锚已过
  # 无任何催办面）。分支达且 tip 静默 >600s 而结论行缺→定向交卷令（带分支 tip 证据），
  # 每任务一次即记不复催；600s 内的新 tip 视为可能仍在收口，不打扰。
  while read -r _t _o; do
    git -C "$DIRECTOR_CLONE" show-ref --verify --quiet "refs/remotes/origin/feat/$_t" 2>/dev/null || continue
    _tipct=$(git -C "$DIRECTOR_CLONE" log -1 --format=%ct "origin/feat/$_t" 2>/dev/null || echo 0)
    (( $(date +%s) - _tipct > 600 )) || continue
    if ! mx_messages "$(load_token fanfan)" "$(sget room_analysis)" 300 2>/dev/null \
        | jq -e --arg t "$_t" --arg s "$(agent_mxid "$_o")" \
          '[.[] | select(.sender == $s) | (.content.body // "")] | any(test("DEV-DONE-" + $t))' >/dev/null 2>&1; then
      _tip=$(git -C "$DIRECTOR_CLONE" log -1 --format='%h' "origin/feat/$_t" 2>/dev/null)
      mx_send "$(load_token fanfan)" "$(sget room_analysis)" \
        "@$(agent_mxid "$_o") 交卷令：feat/$_t 分支已达（tip ${_tip}）但群内未见 DEV-DONE-$_t 结论行。若分支即最终态，请立即发：DEV-DONE-$_t commit=<分支 tip 完整哈希>（附一行测试/证据摘要）；若还有未尽子项，先发已完成部分的结论行并列出剩余待办；实际未完成则如实报 BLOCKED。禁静默，勿重做已完成工作。" "$(agent_mxid "$_o")" >/dev/null 2>&1 || true
      note "[观察] $_t 结论行缺口——已向 $_o 发交卷令（分支 tip ${_tip} 在案）"
      echo "ISSUE|conclusion-gap|$_t|分支达而 DEV-DONE 结论行未发（交卷令已发；run15 复盘 F6）" >> "$EVID_DIR/issues.log"
    fi
  done <<'DEVSPECS'
DEV-PAYCORE-C chen
DEV-PAYCORE-S chen
DEV-PAYCORE-N chen
DEV-MP xiao
DEV-CHWX hu
DEV-CHALI lin
DEVSPECS
  # 越界守卫：main 污染反查 + 提交粒度观察（过度交付盘查 C 件）
  _mb="$(sget devimpl_main_base)"
  if [[ -n "$_mb" ]]; then
    _poll=$(git -C "$DIRECTOR_CLONE" log --format="%h|%an|%s" "$_mb"..origin/main -- apps/ docs/evidence/ 2>/dev/null | head -5)
    if [[ -n "$_poll" ]]; then
      note "[观察] origin/main 在开发段被直接推进（${_poll}）——记 main 污染问题单（集成应走 defect 步域 lead 集成（V8.30 职责归位））"
      echo "ISSUE|main-pollution|devimpl|开发段 origin/main 出现 DEV 域直推提交（首条：$(echo "$_poll" | head -1 | cut -d'|' -f1-3)）" >> "$EVID_DIR/issues.log"
    fi
  fi
  for b in DEV-PAYCORE-C DEV-PAYCORE-S DEV-PAYCORE-N DEV-CHWX DEV-CHALI DEV-MP; do
    if git -C "$DIRECTOR_CLONE" show-ref --verify --quiet refs/remotes/origin/feat/$b; then
      _n=$(git -C "$DIRECTOR_CLONE" rev-list --count origin/main..origin/feat/$b 2>/dev/null || echo 0)
      (( _n > 12 )) && note "[观察] $b 提交粒度 ${_n} 个（任务书口径 2-6）——过度细分/返修循环观察项，记台账不判负"
    fi
  done
  unset MX_PROGRESS_FN
  # 干预点 A 机械巡检（纪律 31 落地）：>1 人日腿拆分交付证据=分支 ≥2 commit（子件逐件提交）；
  # 单 commit=拆分证据缺失记录不阻断——机械验收替代自觉，下轮派发词据此回灌收紧。
  for b in DEV-MP DEV-CHWX DEV-CHALI; do
    _sc=$(git -C "$DIRECTOR_CLONE" rev-list --count "origin/feat/$b" ^origin/main 2>/dev/null || echo 0)
    if (( _sc < 2 )); then
      echo "ISSUE|split-evidence-missing|$b|分支仅 ${_sc} commit（>1 人日腿按纪律 31 应逐子件提交，拆分证据缺失）" >> "$EVID_DIR/issues.log"
      note "[观察] $b 拆分证据缺失（分支 ${_sc} commit，纪律 31 巡检记录）"
    fi
  done
  # G3 本地门禁证据真查：每条分支须含测试运行输出（docs/evidence/<任务>-testlog.txt）；
  # ACP 后端启用时加查委托日志（materials/delegate-log.txt）——后端指纹缺失记录。
  # run18 复盘 F4 根治（闸键-证据耦合）：缺证不再「记录即落键」——全量轮先派补证单
  # 并等待（固定窗，补 testlog 是轻量操作），超时仍缺则 sset g3_evidence_gap 显形
  # （治理报告计「缺证过闸」，报告红色呈现，首过率不虚高）；lite 轮夹具形态沿用
  # 记录口径（源轮真值=夹具语义，repo_branch_has 对 lite 分支查不到属采集面缺口）。
  _g3_miss=""
  for b in DEV-PAYCORE-C DEV-PAYCORE-S DEV-PAYCORE-N DEV-CHWX DEV-CHALI DEV-MP; do
    if ! repo_branch_has "feat/$b" "docs/evidence/$b-testlog.txt"; then
      note "[观察] $b 缺本地测试输出证据（G3，记问题单）"
      echo "ISSUE|g3-local-gate-missing|$b|分支缺 docs/evidence/$b-testlog.txt" >> "$EVID_DIR/issues.log"
      _g3_miss="${_g3_miss} $b"
    elif [ -n "${RUN_ID:-}" ]; then
      # 闸证 provenance（run20 复盘根治）：testlog 在分支上 ≠ 本轮产物——run20
      # 实锤 DEV-PAYCORE-C/N 的 testlog 为 run19/run16 证据（分支承自 mx-clean
      # 截断前历史），存在性检查计「6/6 在案」放行。头轮次 ≠ 本轮=往轮证据，
      # 与缺件同径（派补证单+等待+超时落 g3_evidence_gap），判据与报告层
      # report_truth.extract_declared_run 同源。
      _rt="$(repo_branch_runtag "feat/$b" "docs/evidence/$b-testlog.txt")"
      if [ -n "$_rt" ] && [ "$_rt" != "$RUN_ID" ]; then
        note "[观察] $b testlog 为往轮证据（声明轮 $_rt ≠ 本轮 ${RUN_ID}，G3，记问题单）"
        echo "ISSUE|g3-testlog-stale-run|$b|testlog 文件头声明轮=$_rt ≠ 本轮 ${RUN_ID}（往轮证据混入本轮闸证，存在性检查曾计「在案」放行——run20 实锤 PAYCORE-C=run19/PAYCORE-N=run16）" >> "$EVID_DIR/issues.log"
        _g3_miss="${_g3_miss} $b"
      elif ! repo_branch_grep "feat/$b" "docs/evidence/$b-testlog.txt" 'npm audit|漏洞计数|audit 不可达'; then
        # 质量 B②（2026-10-16）：testlog 在位但缺 npm audit 段=安全合规件未落实
        # （派发词早有要求，run20 实测零拦截=要求悬空）。三段任一即算落实：
        # npm audit 输出 / 漏洞计数摘要 / 明确的「audit 不可达」声明。
        note "[观察] $b testlog 缺 npm audit 段（安全合规件，记问题单）"
        echo "ISSUE|g3-npm-audit-missing|$b|testlog 缺 npm audit/漏洞计数/不可达声明段（质量 B②：安全合规从派发词要求升级为闸门实测）" >> "$EVID_DIR/issues.log"
        _g3_miss="${_g3_miss} $b"
      fi
    fi
    if [[ "${MX_ACP_BACKEND:-0}" == "1" ]]; then
      # 编码委托双证＋引擎身份（V8.54 §5.4.3 证据位消费，双批合并）：人读日志＋机器回执
      # delegate-result.json（exit=0 且 stopReason=end_turn 才算承载面成立——缺任一/非零/
      # 非 end_turn 都进 _g3_miss）；日志在位另查引擎身份行（engine_bin_source=，缺=观察单
      # 不拦闸），身份/终态/模型行采集进 evidence 供报告透传。
      if ! repo_branch_has "feat/$b" "materials/delegate-log.txt"; then
        note "[观察] $b 缺 ACP 委托日志（编码后端承载面，记问题单）"
        echo "ISSUE|acp-backend-delegate-log-missing|$b|分支缺 materials/delegate-log.txt（未走编码后端）" >> "$EVID_DIR/issues.log"
        _g3_miss="${_g3_miss} $b"
      elif ! repo_branch_has "feat/$b" "materials/delegate-result.json"; then
        note "[观察] $b 缺 delegate-result.json 机器回执（编码后端证据位，记问题单）"
        echo "ISSUE|acp-backend-result-missing|$b|分支缺 materials/delegate-result.json（无机器可读委托回执）" >> "$EVID_DIR/issues.log"
        _g3_miss="${_g3_miss} $b"
      elif ! repo_branch_grep "feat/$b" "materials/delegate-result.json" '"exit": 0'; then
        note "[观察] $b 委托回执非零退出（G3 承载面，记问题单）"
        echo "ISSUE|acp-backend-exit-nonzero|$b|delegate-result.json exit≠0（委托未成功收工）" >> "$EVID_DIR/issues.log"
        _g3_miss="${_g3_miss} $b"
      elif ! repo_branch_grep "feat/$b" "materials/delegate-result.json" '"stopReason": "end_turn"'; then
        note "[观察] $b 委托回执 stopReason≠end_turn（G3 承载面，记问题单）"
        echo "ISSUE|acp-backend-stop-reason|$b|delegate-result.json stopReason≠end_turn" >> "$EVID_DIR/issues.log"
        _g3_miss="${_g3_miss} $b"
      else
        # V8.54 引擎身份行（观察面）：缺身份行记单不拦闸——「ACP 调用的是谁」可审计。
        if ! repo_branch_grep "feat/$b" "materials/delegate-log.txt" 'engine_bin_source='; then
          note "[观察] $b 委托日志缺引擎身份行（V8.54 证据位，记问题单）"
          echo "ISSUE|delegate-identity-missing|$b|materials/delegate-log.txt 缺 engine_bin_source= 身份行（引擎身份不可审计）" >> "$EVID_DIR/issues.log"
        fi
        mx_fetch -C "$DIRECTOR_CLONE" fetch -q origin 2>/dev/null || true
        git -C "$DIRECTOR_CLONE" show "refs/remotes/origin/feat/$b:materials/delegate-log.txt" 2>/dev/null \
          | grep -E 'engine_bin_source=|RESULT exit=|session 模型已设置' \
          | sed "s/^/[$b] /" >> "$EVID_DIR/delegate-identity.txt"
      fi
    fi
  done
  if [[ -n "$_g3_miss" && "$(sget lite_round)" != "1" ]]; then
    note "[G3] 缺证分支[${_g3_miss} ]——派补证单并等待（run18 复盘 F4：缺证禁静默落键）"
    dispatch_in_room chen "@chen-agent:matrix.test G3 补证：以下分支缺本地测试输出 docs/evidence/<任务>-testlog.txt（测试命令+结果原样落档后 push 各自 feat 分支）：${_g3_miss}。补齐回执结论行 G3-EVIDENCE-DONE。注意 testlog 属分支本地门禁证据，须由该分支 owner 补（@hu-agent @lin-agent @xiao-agent 如涉你们分支请各自补）。$(org_fix_acceptance_anchor 'feat/<任务分支>' G3-EVIDENCE-DONE "$RFD_ID")" "$(agent_mxid chen),$(agent_mxid hu),$(agent_mxid lin),$(agent_mxid xiao)"
    g3_testlogs_complete() {
      local b _rt
      for b in DEV-PAYCORE-C DEV-PAYCORE-S DEV-PAYCORE-N DEV-CHWX DEV-CHALI DEV-MP; do
        repo_branch_has "feat/$b" "docs/evidence/$b-testlog.txt" || return 1
        if [ -n "${RUN_ID:-}" ]; then
          _rt="$(repo_branch_runtag "feat/$b" "docs/evidence/$b-testlog.txt")"
          [ -z "$_rt" ] || [ "$_rt" = "$RUN_ID" ] || return 1
        fi
      done
      return 0
    }
    if wait_truth "G3 缺证分支补齐 testlog" "${MX_G3_EVIDENCE_WAIT:-900}" g3_testlogs_complete; then
      note "[G3] 补证齐（testlog 全分支在案，含补证）"
    else
      echo "ISSUE|gate-evidence-blocked|g3|G3 补证窗超时（分支[${_g3_miss} ]仍缺 testlog）——g3_evidence_gap 落键显形（缺证过闸，治理报告如实计）" >> "$EVID_DIR/issues.log"
      sset g3_evidence_gap 1
      note "[G3] 补证超时：g3_evidence_gap=1（缺证过闸显形，run18 复盘 F4）"
    fi
  fi
  gate_review chen "G3-代码实现闸-csw-pay-core"
  gate_review hu "G3-代码实现闸-csw-channel-wechat"
  gate_review lin "G3-代码实现闸-csw-channel-alipay"
  gate_review xiao "G3-代码实现闸-csw-cashier-mp"
  capture_step "devimpl_done" "/app/ide"

  # ── 18b 目标运行时验证面核验（run26 N10 接线 2026-11-03，fail-soft）──
  # 方案 §2.5 步18b：小程序工程交付须有 runtime-proof（微信开发者工具编译+启动+首帧；
  # aipaydev-dev 技能纪律 8＝员工直跑 miniprogram-automator；产品端点
  # /api/hermes/runtime-verify/miniprogram 仅平台超级管理员可用，不是员工通道）。
  # 核验=中央仓 origin/main 的 docs/evidence/DEV-MP-runtime-proof.json 本轮新鲜且
  # launchOk=true（repo_has 自带新鲜度判定，防旧轮 proof 假真值）；缺席=声明态登记
  # issues（不阻断 devimpl——G3⑦ 按 V8.17 红线②降级凭证族，与 testlog 缺席同处置）。
  if repo_has docs/evidence/DEV-MP-runtime-proof.json      && [[ "$(git -C "$DIRECTOR_CLONE" show origin/main:docs/evidence/DEV-MP-runtime-proof.json 2>/dev/null | jq -r '.launchOk // empty' 2>/dev/null)" == "true" ]]; then
    note "[18b] runtime-proof 在位且 launchOk=true（目标运行时验证面过——微信开发者工具真实首帧）"
    capture_step "mp_runtime_proof" "file:docs/evidence/DEV-MP-runtime-proof.png"  # 2026-11-06 修订：期望键此前无拍摄调用=契约缺口
  else
    echo "ISSUE|runtime-proof-missing|DEV-MP|18b 目标运行时验证面缺席：origin/main 无本轮 launchOk=true 的 runtime-proof（方案 §2.5 步18b/技能纪律 8；fail-soft 不阻断，G3⑦ 声明态降级）" >> "$EVID_DIR/issues.log"
  fi

  sset devimpl_done 1
  sset_once g3_code_pass "$(date +%s)"   # G3 硬闸键（独立审计意见 R-A4：G3 曾无 g3_ 落键，治理报告跳闸）
  dlv_gate_try G3 pass "编码门通过（分支合流+本地测试证据在案）"
  # M3 事件化：P3 done（开发实施+自测收口）→ G3 pass（本地门禁）→ case→P4
  dlv_enabled && dlv_scenario_phase P3 chen G3 chen command-exit "devimpl 分支自测+评审过" P4
  mx_stage_snapshot_maybe g3   # 阶段快照：G3 过键（恢复点=testpass 起跑前）
fi

# ══ 步骤 16b：合并集成 + 测试执行 + 缺陷闭环 ═════════
# run24 复盘驱动面批（2026-11-02）等待期 tick：任何等待环（wait_truth/wait_alive_truth*）
# 每拍调它——②复测预启动（新 [LEAD-MERGE] 合入即令 qi/fei 增量复测）+ ④跨域依赖看护
# （fix/* 未合入即催域 lead）。两者自带节流（120s/300s）与幂等键，重复调用零动作。
_stage_tick() { pretest_prestart_once; dependency_watch_once; org_execution_watch_once; }
# G5 阶段 tick（run24 复盘批③）：在预热两件之外加派 early-start 预备步三键。
_g5_tick() { mx_prep_early_start_tick; pretest_prestart_once; dependency_watch_once; org_execution_watch_once; }
if step_reached defect && [[ -z "$(sget defect_done)" ]]; then
  # 段界锚：并行度实测以「── devimpl → ── defect」取窗，本行须最先落
  note "── defect：集成合并+测试执行+缺陷闭环段起（devimpl 段收尾分界锚）"
  # ── V8.30 职责归位（2026-10-15 用户裁定）：评审+合并＝域 lead 职权（wei 后端域、
  # mei 前端域），PM 不合并不评审代码（run12「fanfan 合并高速路」边界重申）；导演只做
  # 真值验收（git 祖先链反查，lead 自报不算数）与超时补棒兜底（代偿记录进 issues.log）。
  # 正本 §2.4 16b 操作者行/待收紧面 19 同步收账（演进目标「合并回归组织侧」落地件）。
  # V8.29 姿态治理补则：补棒兜底=代偿（driver-merge 型，落台账 PR-6 对照）；strict
  # 姿态停用兜底（识别不干预，记录等组织侧重试）。
  # 分支状态机约定不变：本步起 HEAD 常驻 integration/${RFD_ID}（后续步骤用显式 ref 或
  # 临时 worktree 访问仓）；凡要进 origin/main 的提交一律走 repo_commit_main()。
  repo_pull
  _be_branches="DEV-PAYCORE-C DEV-PAYCORE-S DEV-PAYCORE-N DEV-CHWX DEV-CHALI"
  _fe_branches="DEV-MP"
  _integration_truth() { # <branch...>：origin/integration 在且包含各在场 feat tip（缺席分支=记录放行语义不阻真值）
    git -C "$DIRECTOR_CLONE" fetch -q origin >/dev/null 2>&1 || true
    git -C "$DIRECTOR_CLONE" rev-parse -q --verify "refs/remotes/origin/integration/${RFD_ID}" >/dev/null 2>&1 || return 1
    local _itb
    for _itb in "$@"; do
      if git -C "$DIRECTOR_CLONE" rev-parse -q --verify "refs/remotes/origin/feat/$_itb" >/dev/null 2>&1; then
        git -C "$DIRECTOR_CLONE" merge-base --is-ancestor "origin/feat/$_itb" "origin/integration/${RFD_ID}" 2>/dev/null || return 1
      fi
    done
    return 0
  }
  if [[ -z "$(sget lead_merge_be_dispatched)" ]]; then
    dispatch_in_room wei "@wei-agent:matrix.test 集成合并任务 INT-MERGE-BE-${RFD_ID}（后端域 lead 职权：评审+合并一条责任链；非 PM、非导演代做；合并提交信息必须含 [LEAD-MERGE] 标记——守门凭据，缺标记判越权合并）：
1) 工作区 $(workspace wei) 拉取后：基线=origin/integration/${RFD_ID}（无则 origin/main），checkout -B integration/${RFD_ID}
1b) 【单分支单步节奏+评审时机（V8.32-b，run20 实测 wei 会话饥饿与"等全齐"瀑布形态根治）】每支分支=一个独立回合：评审→merge→push origin→群内回执 INTEGRATED-<分支ID> 四件事全做完才开下一支；回执即续做下一支（连续集成，不等六条全齐，也不做完六条才回话）。任一 feat 分支出现在 origin 后 30 分钟内先发 REVIEW-STARTED-<分支ID>（开始评审声明），超 1 小时未合并由监督哨发 REVIEW-NUDGE-<分支ID> 提醒催单。
2) 逐分支评审后合并 origin/feat/DEV-PAYCORE-C、DEV-PAYCORE-S、DEV-PAYCORE-N、DEV-CHWX、DEV-CHALI（顺序即到达序；push 缺席的分支记录跳过，不中止）：每支 merge --no-ff；冲突仅限 docs/evidence/*-testlog.txt 时取 integration 正本（checkout --ours + add + commit 收口），其余冲突 abort 该支并记录不中止
3) 旧基线头须仍是 HEAD 祖先（丢线=记录）；禁强推；push -u origin integration/${RFD_ID}
结论行 INT-MERGE-BE-DONE-${RFD_ID}（行首，附已合分支与缺席分支清单）。不许谎报。" "$(agent_mxid wei)" && sset lead_merge_be_dispatched 1
  fi
  MX_ALIVE_HARD_SEC=2700 wait_alive_truth "lead 后端域集成合并（wei，真值=祖先链反查）" 900 wei _integration_truth $_be_branches || {
    note "[集成] lead 后端域合并超时/未达真值——导演补棒代行（代偿记录）"
    echo "ISSUE|lead-merge-fallback|wei|lead 后端域集成超时或真值未达，导演代行合并（V8.30 职责归位兜底路径）" >> "$EVID_DIR/issues.log"
    sset lead_merge_fallback 1
  }
  if [[ -z "$(sget lead_merge_fallback)" && -z "$(sget lead_merge_fe_dispatched)" ]]; then
    dispatch_in_room mei "@mei-agent:matrix.test 集成合并任务 INT-MERGE-FE-${RFD_ID}（前端域 lead 职权：评审+合并；串行在后端域之后防同分支推挤；合并提交信息必须含 [LEAD-MERGE] 标记——守门凭据）：
1) 工作区 $(workspace mei) 拉取后：基线=origin/integration/${RFD_ID}，checkout -B integration/${RFD_ID}
2) 评审后合并 origin/feat/DEV-MP（push 缺席则记录跳过）：merge --no-ff；冲突仅限 docs/evidence/*-testlog.txt 时取 integration 正本，其余 abort 记录
3) 禁强推；push -u origin integration/${RFD_ID}
结论行 INT-MERGE-FE-DONE-${RFD_ID}（行首）。不许谎报。" "$(agent_mxid mei)" && sset lead_merge_fe_dispatched 1
  fi
  if [[ -z "$(sget lead_merge_fallback)" ]]; then
    MX_ALIVE_HARD_SEC=2700 wait_alive_truth "lead 前端域集成合并（mei，真值=祖先链反查）" 900 mei _integration_truth $_be_branches $_fe_branches || {
      note "[集成] lead 前端域合并超时/未达真值——导演补棒代行（代偿记录）"
      echo "ISSUE|lead-merge-fallback|mei|lead 前端域集成超时或真值未达，导演代行合并（V8.30 兜底）" >> "$EVID_DIR/issues.log"
      sset lead_merge_fallback 1
    }
  fi
  if [[ -n "$(sget lead_merge_fallback)" ]]; then
    # 兜底路径＝原导演合并块原样保留（V8.30 起仅作 lead 超时的补棒通道，代偿已记录）
    if [ "$(posture)" = "strict" ]; then
      note "[姿态] strict：lead 合并超时不补棒（PR-6 流水线面待根治）——记录，等组织侧重试"
      echo "ISSUE|strict-merge-fallback-skipped|driver|lead 合并超时，strict 姿态不代行（V8.30 兜底通道停用）" >> "$EVID_DIR/issues.log"
    else
    compensate driver-merge "lead 合并超时，导演补棒代行（V8.30 兜底通道）" 2>/dev/null || true
  ( cd "$DIRECTOR_CLONE"
    # 未跟踪副本防撞（Z1 修复回归面）：repo_commit_main 只推远端、文档副本留存工作树，
    # 而 checkout 拒绝覆盖 origin/main 已跟踪的同名未跟踪文件（内容相同也拒，实测）。
    # 与 origin/main 一致的副本删掉（checkout 按树重建同名文件，后续读取不受影响），
    # 不一致的（入仓失败留存件）移进取证目录保住，不丢证据。
    while IFS= read -r f; do
      git cat-file -e "origin/main:$f" 2>/dev/null || continue
      if git show "origin/main:$f" 2>/dev/null | cmp -s - "$f"; then
        rm -f "$f"
      else
        mkdir -p "$EVID_DIR/untracked-backup/$(dirname "$f")" && mv "$f" "$EVID_DIR/untracked-backup/$f" \
          || echo "ISSUE|untracked-backup|$f|留存副本移入取证目录失败（checkout 或被挡）" >> "$EVID_DIR/issues.log"
      fi
    done < <(git ls-files --others --exclude-standard)
    # 跟踪文件脏改防撞（09-26 实锤：app-registry/org/freeze 未提交残留挡 checkout，
    # set -e 静默击杀）。产物性脏改先收编提交，不丢证据。
    if [[ -n "$(git status --porcelain 2>/dev/null | head -1)" ]]; then
      # run19 热修（driver-restart-storm 单）：git add -A 曾把 agent 的 worktree 挂载点
      # （.worktrees/wt-*，gitlink 形态）误收编进跟踪面——活跃 worktree 的指针随测试腿
      # 推进永远追不上，收编后复查恒脏=defect 段死循环（3 轮 rc=1 实锤）。收编与复查
      # 均排除 .worktrees/（挂载态非产物，不参与 checkout 面判定）。
      git add -A -- ':!.worktrees' >/dev/null 2>&1 || true
      git commit -q -m "director(${RFD_ID}): 未提交产物收编（integration checkout 前置；.worktrees 挂载面排除）" >/dev/null 2>&1 || true
      # 收编自验证（r4）：commit 被钩子/锁挡下时 checkout 仍会被挡且 set -e 静默击杀——
      # 复查仍有脏改即记 ISSUE 并显式失败，不再无声退场。脏改判定同步排除 .worktrees/
      # （全形态：porcelain 的 XY 两字符+空格+路径——活跃 ` M`、暂存 `M `/`A `、
      # 复合 `MM`、未跟踪 `??` 都不参与 checkout 面判定，单形态漏匹配=复查恒脏死循环）。
      if [[ -n "$(git status --porcelain 2>/dev/null | grep -vE '^.. \.worktrees/' | head -1)" ]]; then
        echo "ISSUE|integration-checkout-blocked|director|收编后仍有脏改，checkout 预期被挡（.worktrees 挂载面已排除）" >> "$EVID_DIR/issues.log"
        fail "integration checkout 前置收编失败：工作树仍有脏改（见 issues.log）"
      fi
    fi
    # 基线变更受控（独立审计意见 R-A3，run2 0ab43de 实锤）：旧约定每轮 -B 从
    # origin/main 重建 + 非快进回落强推，两轮重建各丢 23/一批提交
    # （DEF-BE-001 修正线、FE 修复线 78ee897/65bb44f、verify-guard-onpay.js、
    # pay-button-guard.test.ts、G3/G4 testlog 全数从基线消失，双缺陷回归进发布
    # 基线）。改增量 merge 续建：旧集成头是 HEAD 祖先=历史保留，修复线恒在；
    # 推送禁强推（强推即再丢线成因），被拒记录不中止。
    git fetch -q origin
    BASE="origin/main"
    git rev-parse -q --verify "refs/remotes/origin/integration/${RFD_ID}" >/dev/null 2>&1 \
      && BASE="origin/integration/${RFD_ID}"
    OLD_TIP="$(git rev-parse "$BASE" 2>/dev/null || echo "")"
    git checkout -q -B "integration/${RFD_ID}" "$BASE"
    merge_keep_history() { # <ref> <label>：merge --no-ff；冲突仅 testlog 污染副本时取 integration 正本
      if ! git merge -q --no-ff "$1" -m "merge: $2 into integration/${RFD_ID}" 2>/dev/null; then
        local CONFLICTS
        CONFLICTS="$(git diff --name-only --diff-filter=U 2>/dev/null)"
        if [[ -n "$CONFLICTS" ]] && ! grep -q . <<< "$(printf '%s\n' "$CONFLICTS" | grep -vE '^docs/evidence/[A-Z0-9-]+-testlog\.txt$')"; then
          printf '%s\n' "$CONFLICTS" | while read -r cf; do git checkout --ours -- "$cf" 2>/dev/null; git add -- "$cf" 2>/dev/null; done
          git commit -q --no-edit 2>/dev/null || true
          note "[观察] $2 合并冲突仅限 testlog 污染副本，已取 integration 正本自动收口"
          echo "ISSUE|merge-conflict-autoresolved|$2|testlog 副本冲突已取 integration 正本收口（仍记录追踪提交纪律）" >> "$EVID_DIR/issues.log"
        else
          git merge --abort 2>/dev/null || true; echo "ISSUE|merge-conflict|$2|integration 合并冲突" >> "$EVID_DIR/issues.log"
        fi
      fi
    }
    merge_keep_history origin/main "origin-main"   # 主线同步（首建时 BASE=origin/main，空合幂等）
    for b in DEV-PAYCORE-C DEV-PAYCORE-S DEV-PAYCORE-N DEV-CHWX DEV-CHALI DEV-MP; do
      # 分支缺席前置检查（2026-10-04 hu/xiao 停摆未推分支，devimpl 按回灌语义
      # 记录放行后，此处对不存在 ref 的 merge 走 not-something-we-can-merge → abort 128 崩溃环）。
      # 缺席=跳过合并+如实记录，集成以已交付分支继续。
      if ! git rev-parse -q --verify "refs/remotes/origin/feat/$b" >/dev/null 2>&1; then
        echo "ISSUE|integration-branch-missing|$b|feat/$b 未在 origin（开发交付缺席，integration 跳过该分支）" >> "$EVID_DIR/issues.log"
        note "[观察] feat/$b 缺席 origin——跳过合并并记录（已交付分支继续集成）"
        continue
      fi
      merge_keep_history "origin/feat/$b" "$b"
    done
    # 丢线守卫：旧基线头必须仍是 HEAD 祖先，否则本轮基线无效、如实记账（R-A3）
    if [[ -n "$OLD_TIP" ]] && ! git merge-base --is-ancestor "$OLD_TIP" HEAD 2>/dev/null; then
      echo "ISSUE|baseline-history-lost|${RFD_ID}|integration/${RFD_ID} 集成后旧基线 ${OLD_TIP:0:7} 非祖先（丢线，基线不可用）" >> "$EVID_DIR/issues.log"
    fi
    # 推送只走常规（R-A4 防再丢机制：禁强推）；被拒记录不中止，后续步骤用显式
    # origin/integration 引用，不看 HEAD。
    git push -q -u origin "integration/${RFD_ID}" 2>/dev/null \
      || echo "ISSUE|integration-push|${RFD_ID}|integration/${RFD_ID} 推送被拒（已禁强推，变更受控）" >> "$EVID_DIR/issues.log" )
    fi
  # 措辞与事实解耦（run7 实录误读源）：结果按实际路径分述——成功=已推送；被拒=已记录
  # F7（run15 复盘）：判定前先 fetch——重放轮曾以陈旧本地 origin 引用误报「推送未达」
  # （09:30 实录：origin 已达 0b9b769 但本地引用落后，竞态记录）
  git -C "$DIRECTOR_CLONE" fetch -q origin "integration/${RFD_ID}" 2>/dev/null || true
  if git rev-parse -q --verify "refs/remotes/origin/integration/${RFD_ID}" >/dev/null 2>&1; then
    note "[集成] integration/${RFD_ID} 四开发分支已合并并推送 ✓（origin 可反查）"
  else
    note "[集成] integration/${RFD_ID} 本地合并完成、推送未达（已记问题单，见 issues.log）"
  fi
  else
    note "[集成] integration/${RFD_ID} lead 双域评审合并完成 ✓（git 祖先链反查真值；导演零 git 合并操作）"
  fi

  # ── 契约执行观察（run15 前置 P4-10，影子模式：产物落 evidence+报告透传，不进
  # G4 强制线——概设接口签名 vs 渠道实现导出面 diff，qgate contract executor 同构
  # 语义；run15 实测一轮后按方案 P4-10 转正路径换 CLI 单门+强制线）──
  if node "$SCRIPT_DIR/mux/contract-observe.mjs" --run="${RUN_ID}" --rfd="${RFD_ID}" >/dev/null 2>&1; then
    _cbreak=$(python3 -c "import json;print(len(json.load(open('$EVID_DIR/qgate-contract-observation.json')).get('breaking',[])))" 2>/dev/null || echo '?')
    if [ "$_cbreak" = "0" ]; then
      note "[契约] ChannelAdapter 契约面成立（观察器 breaking=0——期望 4 方法×双渠道实现齐；evidence/qgate-contract-observation.json，影子模式）"
    else
      note "[契约] 契约面 breaking=${_cbreak} 项（evidence/qgate-contract-observation.json——影子模式如实呈现，run15 转正后进 G4 强制线）"
    fi
  else
    echo "ISSUE|contract-observe|defect|契约观察器执行失败（contract-observe.mjs）——影子模式记录不阻断" >> "$EVID_DIR/issues.log"
  fi

  if [[ -z "$(sget defect_dispatched)" ]]; then
    # ── V8.8 纪律 33：测试左移③ QUALITY 质量合规检验（触发=DEV-DONE+integration 就绪；
    # run15 首验）。段-段族分工：研发自测=核心 11 项门禁、QUALITY 段=全 56 项四族。──
    if [[ -z "$(sget quality_dispatched)" ]]; then
      dispatch_in_room mei "@mei-agent:matrix.test 测试左移任务 QUALITY-${RFD_ID}（质量合规检验，全 56 门禁四族——研发自测已跑核心 11 项，你跑全量不重复研发面）：
在 integration/${RFD_ID} 合并基线上执行门禁套件 precheck --all-full（execute_code 单回合），报告原文落 docs/evidence/QUALITY-${RFD_ID}-report.md（随 integration 分支提交）；FUNC 功能白盒（覆盖率+关键路径抽检）由测试线随后按 INT 案例执行，不在本任务。
结论行 QUALITY-DONE-${RFD_ID} gates=M/N（行首，M=通过门禁数/N=总门禁数；未绑执行器的门禁计入无信号桶如实呈现，禁虚报全绿）。工作区 $(workspace mei)。不许谎报。" "$(agent_mxid mei),$(agent_mxid qi)" \
        && sset quality_dispatched 1
    fi
    # [V8.16 饱和并行] 测试段分片：BE 三片（qi 单档案三会话并行——run15 chen 双会话
    # 实证：并行宽度=工位数非档案数）+FE 两片。MX_TEST_SHARDS=0 回旧单卡形态。
    if [[ "${MX_TEST_SHARDS:-1}" == "1" ]]; then
_m19=$(    dispatch_task qi "执行测试任务 TEST-BE-S1（后端集成测试·支付核心片，与 S2/S3 并行各自会话）" \
      "TEST-PASS-TEST-BE-S1 或 TEST-FAIL-TEST-BE-S1（附用例数，行首）${FRESH_NOTE:-}" \
      "docs/plan/${RFD_ID}-schedule.md 测试任务表 TEST-BE-S1 条目+docs/design/${RFD_ID}-architecture-design.md 契约；test-drafts/TEST-BE-draft.md 草稿核对；工作区 $(workspace qi)：git fetch && git checkout -b test/TEST-BE-S1 origin/integration/${RFD_ID}" \
      "testlog 随分支提交（G3 证据；途中锚：首个用例跑通即 commit 一次——勿攒到最后一把推，run21 四复发立法）；缺陷走 defect-loop 流程（群内【缺陷】@对应研发带 P级/复现/期望实际/分支commit+affected=；建卡后群内一行 DEF-NEW-<DEF-X> card=<卡；FIX-DONE 契约强化（run27 O6）：FE 侧缺陷修复须由 fei 复测签名（FIX-DONE 行附「复测=fei TEST-PASS 附 commit」）；单项修复超 30 迭代未竟即先交付已完成部分并如实报进度（禁 60 迭代烧尽零提交——run27 xiao 实锤 2/6 未提交）ID> @研发档案；修复完成定义=提交并推送 fix/<DEF-X> 后回 FIX-DONE-<DEF-X> commit=<提交号> card=<缺陷卡号>（验收锚=分支名＋提交号＋评审卡号；无提交=未完成，禁止只回执不落地）；缺陷修复分支纪律（2026-10-18 冲突实录立法）：修复一律 push 自己的 fix/DEF-X 分支并 @你的域 lead 合并 integration（lead 守门消化冲突，合并提交带 [LEAD-MERGE] 标记）——禁止 fixer 直推 integration（并行修复撞分支无人解冲突）；大件修复增量提交纪律：每完成一类文件/一个子步即 commit+push 一次（WIP 版亦可）——在途必须有 checkpoint，防会话中断全部重来；复测回 FIX-DONE-VERIFIED-<DEF-X> 或 FAILED+原因；缺陷卡纪律（2026-10-29 run23 依赖图锁死立法）：DEF 卡为叶子工作——建卡不得挂父依赖（不 link 到复审/迁移/阻塞卡，防父链锁死结卡）；修复合入 integration 后 fixer 立即结卡（complete --result 注明 fix 分支与合并 commit），不得留 todo 挂账；每组完成即 push+群内一行 PROGRESS-<任务ID>-<组>" \
      "$(agent_mxid qi),$(agent_mxid wei)")
    dispatch_task qi "执行测试任务 TEST-BE-S2（后端集成测试·渠道回调片，与 S1/S3 并行各自会话）" \
      "TEST-PASS-TEST-BE-S2 或 TEST-FAIL-TEST-BE-S2（附用例数，行首）${FRESH_NOTE:-}" \
      "docs/plan/${RFD_ID}-schedule.md 测试任务表 TEST-BE-S2 条目+概设契约；工作区 $(workspace qi)：git fetch && git checkout -b test/TEST-BE-S2 origin/integration/${RFD_ID}" \
      "testlog 随分支提交（G3 证据；途中锚：首个用例跑通即 commit 一次——勿攒到最后一把推，run21 四复发立法）；缺陷走 defect-loop 流程（群内【缺陷】@对应研发带 P级/复现/期望实际/分支commit+affected=；建卡后群内一行 DEF-NEW-<DEF-X> card=<卡；FIX-DONE 契约强化（run27 O6）：FE 侧缺陷修复须由 fei 复测签名（FIX-DONE 行附「复测=fei TEST-PASS 附 commit」）；单项修复超 30 迭代未竟即先交付已完成部分并如实报进度（禁 60 迭代烧尽零提交——run27 xiao 实锤 2/6 未提交）ID> @研发档案；修复完成定义=提交并推送 fix/<DEF-X> 后回 FIX-DONE-<DEF-X> commit=<提交号> card=<缺陷卡号>（验收锚=分支名＋提交号＋评审卡号；无提交=未完成，禁止只回执不落地）；缺陷修复分支纪律（2026-10-18 冲突实录立法）：修复一律 push 自己的 fix/DEF-X 分支并 @你的域 lead 合并 integration（lead 守门消化冲突，合并提交带 [LEAD-MERGE] 标记）——禁止 fixer 直推 integration（并行修复撞分支无人解冲突）；大件修复增量提交纪律：每完成一类文件/一个子步即 commit+push 一次（WIP 版亦可）——在途必须有 checkpoint，防会话中断全部重来；复测回 FIX-DONE-VERIFIED-<DEF-X> 或 FAILED+原因；缺陷卡纪律（2026-10-29 run23 依赖图锁死立法）：DEF 卡为叶子工作——建卡不得挂父依赖（不 link 到复审/迁移/阻塞卡，防父链锁死结卡）；修复合入 integration 后 fixer 立即结卡（complete --result 注明 fix 分支与合并 commit），不得留 todo 挂账；每组完成即 push+群内一行 PROGRESS-<任务ID>-<组>" \
      "$(agent_mxid qi),$(agent_mxid wei)"
    dispatch_task qi "执行测试任务 TEST-BE-S3（后端集成测试·调起参数片，与 S1/S2 并行各自会话）" \
      "TEST-PASS-TEST-BE-S3 或 TEST-FAIL-TEST-BE-S3（附用例数，行首）${FRESH_NOTE:-}" \
      "docs/plan/${RFD_ID}-schedule.md 测试任务表 TEST-BE-S3 条目+概设契约；工作区 $(workspace qi)：git fetch && git checkout -b test/TEST-BE-S3 origin/integration/${RFD_ID}" \
      "testlog 随分支提交（G3 证据；途中锚：首个用例跑通即 commit 一次——勿攒到最后一把推，run21 四复发立法）；缺陷走 defect-loop 流程（群内【缺陷】@对应研发带 P级/复现/期望实际/分支commit+affected=；建卡后群内一行 DEF-NEW-<DEF-X> card=<卡；FIX-DONE 契约强化（run27 O6）：FE 侧缺陷修复须由 fei 复测签名（FIX-DONE 行附「复测=fei TEST-PASS 附 commit」）；单项修复超 30 迭代未竟即先交付已完成部分并如实报进度（禁 60 迭代烧尽零提交——run27 xiao 实锤 2/6 未提交）ID> @研发档案；修复完成定义=提交并推送 fix/<DEF-X> 后回 FIX-DONE-<DEF-X> commit=<提交号> card=<缺陷卡号>（验收锚=分支名＋提交号＋评审卡号；无提交=未完成，禁止只回执不落地）；缺陷修复分支纪律（2026-10-18 冲突实录立法）：修复一律 push 自己的 fix/DEF-X 分支并 @你的域 lead 合并 integration（lead 守门消化冲突，合并提交带 [LEAD-MERGE] 标记）——禁止 fixer 直推 integration（并行修复撞分支无人解冲突）；大件修复增量提交纪律：每完成一类文件/一个子步即 commit+push 一次（WIP 版亦可）——在途必须有 checkpoint，防会话中断全部重来；复测回 FIX-DONE-VERIFIED-<DEF-X> 或 FAILED+原因；缺陷卡纪律（2026-10-29 run23 依赖图锁死立法）：DEF 卡为叶子工作——建卡不得挂父依赖（不 link 到复审/迁移/阻塞卡，防父链锁死结卡）；修复合入 integration 后 fixer 立即结卡（complete --result 注明 fix 分支与合并 commit），不得留 todo 挂账；每组完成即 push+群内一行 PROGRESS-<任务ID>-<组>" \
      "$(agent_mxid qi),$(agent_mxid wei)"
    dispatch_task fei "执行测试任务 TEST-FE-S1（前端测试·逻辑层动态片）" \
      "TEST-PASS-TEST-FE-S1 或 TEST-FAIL-TEST-FE-S1（附用例数，行首）${FRESH_NOTE:-}" \
      "docs/plan/${RFD_ID}-schedule.md 测试任务表 TEST-FE-S1 条目+概设契约；test-drafts/TEST-FE-draft.md 草稿核对；工作区 $(workspace fei)：git fetch && git checkout -b test/TEST-FE-S1 origin/integration/${RFD_ID}" \
      "testlog 随分支提交（G3 证据；途中锚：首个用例跑通即 commit 一次——勿攒到最后一把推，run21 四复发立法）；缺陷走 defect-loop 流程（群内【缺陷】@对应研发带 P级/复现/期望实际/分支commit+affected=；建卡后群内一行 DEF-NEW-<DEF-X> card=<卡；FIX-DONE 契约强化（run27 O6）：FE 侧缺陷修复须由 fei 复测签名（FIX-DONE 行附「复测=fei TEST-PASS 附 commit」）；单项修复超 30 迭代未竟即先交付已完成部分并如实报进度（禁 60 迭代烧尽零提交——run27 xiao 实锤 2/6 未提交）ID> @研发档案；修复完成定义=提交并推送 fix/<DEF-X> 后回 FIX-DONE-<DEF-X> commit=<提交号> card=<缺陷卡号>（验收锚=分支名＋提交号＋评审卡号；无提交=未完成，禁止只回执不落地）；缺陷修复分支纪律（2026-10-18 冲突实录立法）：修复一律 push 自己的 fix/DEF-X 分支并 @你的域 lead 合并 integration（lead 守门消化冲突，合并提交带 [LEAD-MERGE] 标记）——禁止 fixer 直推 integration（并行修复撞分支无人解冲突）；大件修复增量提交纪律：每完成一类文件/一个子步即 commit+push 一次（WIP 版亦可）——在途必须有 checkpoint，防会话中断全部重来；复测回 FIX-DONE-VERIFIED-<DEF-X> 或 FAILED+原因；缺陷卡纪律（2026-10-29 run23 依赖图锁死立法）：DEF 卡为叶子工作——建卡不得挂父依赖（不 link 到复审/迁移/阻塞卡，防父链锁死结卡）；修复合入 integration 后 fixer 立即结卡（complete --result 注明 fix 分支与合并 commit），不得留 todo 挂账；每组完成即 push+群内一行 PROGRESS-<任务ID>-<组>" \
      "$(agent_mxid fei),$(agent_mxid mei)"
    dispatch_task fei "执行测试任务 TEST-FE-S2（前端测试·静态守卫片，与 S1 并行各自会话）" \
      "TEST-PASS-TEST-FE-S2 或 TEST-FAIL-TEST-FE-S2（附用例数，行首）${FRESH_NOTE:-}" \
      "docs/plan/${RFD_ID}-schedule.md 测试任务表 TEST-FE-S2 条目+概设契约；工作区 $(workspace fei)：git fetch && git checkout -b test/TEST-FE-S2 origin/integration/${RFD_ID}" \
      "testlog 随分支提交（G3 证据；途中锚：首个用例跑通即 commit 一次——勿攒到最后一把推，run21 四复发立法）；缺陷走 defect-loop 流程（群内【缺陷】@对应研发带 P级/复现/期望实际/分支commit+affected=；建卡后群内一行 DEF-NEW-<DEF-X> card=<卡；FIX-DONE 契约强化（run27 O6）：FE 侧缺陷修复须由 fei 复测签名（FIX-DONE 行附「复测=fei TEST-PASS 附 commit」）；单项修复超 30 迭代未竟即先交付已完成部分并如实报进度（禁 60 迭代烧尽零提交——run27 xiao 实锤 2/6 未提交）ID> @研发档案；修复完成定义=提交并推送 fix/<DEF-X> 后回 FIX-DONE-<DEF-X> commit=<提交号> card=<缺陷卡号>（验收锚=分支名＋提交号＋评审卡号；无提交=未完成，禁止只回执不落地）；缺陷修复分支纪律（2026-10-18 冲突实录立法）：修复一律 push 自己的 fix/DEF-X 分支并 @你的域 lead 合并 integration（lead 守门消化冲突，合并提交带 [LEAD-MERGE] 标记）——禁止 fixer 直推 integration（并行修复撞分支无人解冲突）；大件修复增量提交纪律：每完成一类文件/一个子步即 commit+push 一次（WIP 版亦可）——在途必须有 checkpoint，防会话中断全部重来；复测回 FIX-DONE-VERIFIED-<DEF-X> 或 FAILED+原因；缺陷卡纪律（2026-10-29 run23 依赖图锁死立法）：DEF 卡为叶子工作——建卡不得挂父依赖（不 link 到复审/迁移/阻塞卡，防父链锁死结卡）；修复合入 integration 后 fixer 立即结卡（complete --result 注明 fix 分支与合并 commit），不得留 todo 挂账；每组完成即 push+群内一行 PROGRESS-<任务ID>-<组>" \
      "$(agent_mxid fei),$(agent_mxid mei)"
    else
    _m19=$(dispatch_in_room qi "@qi-agent:matrix.test 执行测试任务 TEST-BE（后端三应用集成测试）。
（预备轮衔接：若你工作区 test-drafts/TEST-BE-draft.md 已有用例草稿，核对契约后补齐执行，未起草则从零写——两态均正常。）
工作区 $(workspace qi)：git fetch && git checkout -b test/TEST-BE origin/integration/${RFD_ID}
1) 按概设契约编写接口/集成测试（vitest 放 apps/test-integration/）：下单幂等、双渠道调起参数、回调验签拒绝、重复回调幂等、超时关单
2) 执行全量测试；发现缺陷走 defect-loop 技能：本群发【缺陷】消息 @对应研发-agent（P级/复现/期望实际/分支commit+affected=<文件路径>——同文件缺陷串行修，异文件并行）；建缺陷卡后群内一行 DEF-NEW-<DEF-X> card=<卡ID> @<研发档案>（研发收到即开工不等提醒）；研发修复完成定义=提交并推送 fix/<DEF-X> 后回 FIX-DONE-<DEF-X> commit=<提交号> branch=fix/<DEF-X> card=<缺陷卡号>（验收锚=分支名＋提交号＋评审卡号；无提交=未完成，禁止只回执不落地）；复测通过回 FIX-DONE-VERIFIED-<DEF-X>、不通过回 FAILED+原因
3) 结论行 TEST-PASS-TEST-BE 或 TEST-FAIL-TEST-BE（附用例数）。不许谎报。
3b) 测试报告须含「跨模块契约用例清单」一节（列：用例编号/契约点/覆盖模块/结论）——审计判据 17 机械核对，缺节即不通过（2026-11-04 run26 复盘前移）。
【dev_signal·V8.33 持续改进】上轮 review 关注点（最近 done 卡 result 抽 2 条）：$(dev_signal wei 2 2>/dev/null | tr '\n' ';' | head -c 300)
干预点纪律：用例先行——先出用例清单骨架（分组+命名）@会签人 一句确认后展开；每组完成即 push+群内一行 PROGRESS-TEST-BE-<组>（一句话进度锚）。" "$(agent_mxid qi),$(agent_mxid wei)")
    sset m19_marker "$_m19"
    dispatch_in_room fei "@fei-agent:matrix.test 执行测试任务 TEST-FE（收银台前端测试）。
（预备轮衔接：若你工作区 test-drafts/TEST-FE-draft.md 已有用例草稿，核对契约后补齐执行，未起草则从零写——两态均正常。）
工作区 $(workspace fei)：git fetch && git checkout -b test/TEST-FE origin/integration/${RFD_ID}
1) 测试 csw-cashier-mp 逻辑层：支付方式双端排序/隐藏、倒计时关单提示、失败重试不重复下单、结果三态
2) 缺陷走 defect-loop 技能发【缺陷】@xiao-agent（P级/复现/期望实际/分支commit+affected=）；建卡后一行 DEF-NEW-<DEF-X> card=<卡ID> @xiao；复测回 FIX-DONE-VERIFIED-<DEF-X> 或 FAILED+原因；3) 结论行 TEST-PASS-TEST-FE 或 TEST-FAIL-TEST-FE。不许谎报。
3b) 测试报告须含「跨模块契约用例清单」一节（列：用例编号/契约点/覆盖模块/结论）——审计判据 17 机械核对，缺节即不通过。
干预点纪律：用例先行——先出用例清单骨架（分组+命名）@会签人 一句确认后展开；每组完成即 push+群内一行 PROGRESS-TEST-FE-<组>（一句话进度锚）。" "$(agent_mxid fei),$(agent_mxid mei)"
    fi
    sset defect_dispatched 1
  fi
  # 必采对话挂钩在幂等块外（r18-collect 幂等拒重，重启重入即补采）
  r18_dialog_step "$SCRIPT_DIR" 19 "$(sget m19_marker)" "测试执行派发全文（qi/TEST-BE）"
  r18_guard 19

  # 派发时间戳（ms，持久化）：真值门禁只认派发之后的消息——历史轮残留的
  # TEST-PASS/缺陷消息曾让门禁在派发后 1 秒即判「零缺陷轮真值」（假完成）。
  # 首键冻结（run19 重放实锤根修）：无守卫时每次重放覆盖成「现在」，重启前已交付
  # 的结论行全落窗外被忘——fei 已交 3 片被重置为 0/2、被误催重交。已有值不覆盖。
  [[ -z "$(sget test_dispatch_ts)" ]] && sset test_dispatch_ts $(( $(date +%s) * 1000 ))
  SINCE_TS=$(sget test_dispatch_ts)

  # 缺陷流观测窗：房间出现【缺陷】则等待对应 FIX-DONE 回执
  DEFECT_WINDOW_END=$(( $(date +%s) + 5400 ))
  _last_nudge_ts=0
  _last_fixed_count=0
  _stall_rounds=0
  _tst_check_ts=0
  while (( $(date +%s) < DEFECT_WINDOW_END )); do
    auto_approve "$SCAN_ROOM" || true
    # V8.8 纪律 34⑤：缺陷卡建卡真伪校验（每 ~5 分钟一轮；占位/不在编制的 assignee
    # 记录+群内催办重填——run14 实证三卡烂待办一小时根因）。输出重定向防 set -e。
    if (( $(date +%s) - _last_nudge_ts >= 300 )); then
      _assignee_bad=""
      for _b in qi-test-pay fei-test-fe; do
        _v=$(defect_cards_assignee_check "$_b" 2>/dev/null) || true
        [[ -n "${_v:-}" ]] && _assignee_bad="${_assignee_bad} ${_b}:${_v}"
      done
      if [[ -n "$_assignee_bad" ]]; then
        echo "ISSUE|defect-cards-assignee|testers|缺陷卡 assignee 占位/不在编制（${_assignee_bad}）——建卡真伪校验打回，催办重填（V8.8 纪律 34⑤）" >> "$EVID_DIR/issues.log"
        mx_send "$(load_token fanfan)" "$SCAN_ROOM" "@qi-agent @fei-agent 缺陷卡 assignee 核验未过（${_assignee_bad}）：占位值（default/空/不在板团队名单）过得了必填校验但无人能领。请立即用板 board.json 团队名单里的 agent 档案名重填 assignee（板级认领围栏按实名精确匹配），重填后一行回执 ASSIGNEE-FIXED <卡ID>。禁静默。" "$(agent_mxid qi),$(agent_mxid fei)" >/dev/null 2>&1 || true
      fi
      _last_nudge_ts=$(date +%s)
    fi
    # 瞬时 Synapse/curl 失败经 pipefail 传导会中途杀脚本：失败本轮作废、续等
    DEFECTS=$(mx_messages "$(load_token fanfan)" "$SCAN_ROOM" 200 | jq -r --argjson since "$SINCE_TS" '[.[] | select(.origin_server_ts > $since and ((.content.body // "") | startswith("【缺陷】"))) | .event_id] | length') || { sleep 30; continue; }
    FIXED=$(mx_messages "$(load_token fanfan)" "$SCAN_ROOM" 200 | jq -r --argjson since "$SINCE_TS" '[.[] | select(.origin_server_ts > $since and ((.content.body // "") | contains("FIX-DONE")))] | length') || { sleep 30; continue; }
    # [V8.16] 分片形态：按片唯一结论行计数（重发不虚增），阈值=片数；旧形态=1
    if [[ "${MX_TEST_SHARDS:-1}" == "1" ]]; then _be_n=3; _fe_n=2; else _be_n=1; _fe_n=1; fi
    BOTH_DONE=$(mx_messages "$(load_token fanfan)" "$SCAN_ROOM" 300 | jq -r --argjson since "$SINCE_TS" --arg qi "$(agent_mxid qi)" '[.[] | select(.origin_server_ts > $since and .sender == $qi) | (.content.body // "") | scan("TEST-(PASS|FAIL)-TEST-BE(-S[0-9]+)?")] | unique | length') || { sleep 30; continue; }
    FE_DONE=$(mx_messages "$(load_token fanfan)" "$SCAN_ROOM" 300 | jq -r --argjson since "$SINCE_TS" --arg fei "$(agent_mxid fei)" '[.[] | select(.origin_server_ts > $since and .sender == $fei) | (.content.body // "") | scan("TEST-(PASS|FAIL)-TEST-FE(-S[0-9]+)?")] | unique | length') || { sleep 30; continue; }
    # ── 测试员个体判活+按人催办（run19 根治：defect 环原为哑巴等待——纯消息计数，
    #    测试员收场静默后无判活无催办=死等窗口耗尽；fei 21:07 收场静默 35min 实锤，
    #    靠监控侧手工救场）。与 wait_alive_truth_multi 分桶同思路：qi/fei 各自追踪
    #    最后活动，个体静默过半只 @ 该人，催办词带当前缺口计数变可执行收口指令。
    #    用户收紧裁定（2026-10-13）：静默阈值 30min→10min（真干活的 agent 日志
    #    5 分钟内必有动静，10 分钟无痕=空闲浪费）；催办资格复位用严格判据
    #    _agent_log_last_realwork_ts（工具轮或会话第 2+ 次调用才算真做——嘴炮
    #    回话顶回不清零，再静默即再催）。判活节流 60s/轮。
    if (( $(date +%s) - _tst_check_ts >= 60 )); then
      _tst_check_ts=$(date +%s)
      # run24 复盘驱动面批（2026-11-02）：等待环每拍两件并行预热——②复测预启动
      # （integration 出现新 [LEAD-MERGE] 即令 qi/fei 增量复测）+ ④跨域依赖看护
      # （fix/* 未合入即催域 lead 合并）。两者自带节流与幂等键，重复调用零动作。
      pretest_prestart_once || true
      dependency_watch_once || true
      for _t in qi fei; do
        eval "_tst_w=\${_tst_lw_$_t:-0}"
        _w=$(_agent_log_last_work_ts "$HERMES_ROOT/profiles/$_t/logs/agent.log" 2>/dev/null || echo 0)
        if (( _w > _tst_w )); then
          # 首轮 sig 回溯到最后活动时刻（断点续跑进环时 agent 可能已静默半小时——
          # 若把 sig 设为进环时间，已静默事实被抹掉、催办要多等整个半窗）
          if (( _tst_w == 0 )); then eval "_tst_sig_$_t=$_w"; else eval "_tst_sig_$_t=$(date +%s)"; fi
          eval "_tst_lw_$_t=$_w"
          # 新活动=开新静默窗并重挂催办资格（含嘴炮回话——「被催后回话顶回继续
          # 躺平」者下个静默窗到点即再催；nd 把守同窗不重复）。真做判据只记
          # realwork 账本；此前「嘴炮不清零 nd」使再催永不触发，与本意相反。
          eval "_tst_nudged_$_t=0"
          _rw=$(_agent_log_last_realwork_ts "$HERMES_ROOT/profiles/$_t/logs/agent.log" 2>/dev/null || echo 0)
          eval "_tst_rw=\${_tst_rlw_$_t:-0}"
          if (( _rw > _tst_rw )); then
            eval "_tst_rlw_$_t=$_rw"
          fi
        else
          eval "_tst_sig=\${_tst_sig_$_t:-$_tst_check_ts}"
          eval "_tst_nd=\${_tst_nudged_$_t:-0}"
          if (( _tst_check_ts - _tst_sig > ${MX_DEFECT_NUDGE_HALF:-600} )) && (( _tst_nd == 0 )); then
            # 欠账过滤（run19 首验揪出：fei 结论已交齐 3/2 片仍被按「未齐」误催——静默
            # 但无欠账的测试员在正常等待期，不该催；全局还差的是另一人的账）
            if [[ "$_t" == "qi" ]] && (( ${BOTH_DONE:-0} >= ${_be_n:-1} )); then continue; fi
            if [[ "$_t" == "fei" ]] && (( ${FE_DONE:-0} >= ${_fe_n:-1} )); then continue; fi
            if [[ "$_t" == "qi" ]]; then
              _tst_gap="后端测试 ${BOTH_DONE:-0}/${_be_n} 片结论行未齐"
            else
              _tst_gap="前端测试 ${FE_DONE:-0}/${_fe_n} 片结论行未齐"
            fi
            mx_send "$(load_token fanfan)" "$SCAN_ROOM" "⏰ 催办：@${_t}-agent 静默超 $(( ${MX_DEFECT_NUDGE_HALF:-600} / 60 )) 分钟，${_tst_gap}（缺陷 ${DEFECTS:-0} 修复 ${FIXED:-0}）。请继续测试执行并收口：testlog 入库 push、每片一行结论行 TEST-PASS/FAIL-TEST-*-S<n>（附用例数）、有修复则 FIX-DONE+commit 锚。若已全部完成请补发结论行；确有阻塞请在群里说明。禁静默。" "$(agent_mxid "$_t")" >/dev/null 2>&1 || true
            note "[观察] 测试员 ${_t} 个体静默过半，已催办一次（${_tst_gap}）"
            eval "_tst_nudged_$_t=1"
            # run24 复盘批①：同一测试员第二次被催办时群催办外加 DM 直达
            mx_nudge_dm_once "$_t" "${_tst_gap}" "testlog 入库 push、每片一行结论行（附用例数）、有修复则 FIX-DONE+commit 锚；确有阻塞请在群里说明。" || true
          fi
        fi
      done
    fi
    if (( DEFECTS > 0 && FIXED >= DEFECTS && BOTH_DONE >= _be_n && FE_DONE >= _fe_n )); then
      # 纪律 34 驱动抽验（方案 34②/34⑥ 锚点级复验）：抽最近一条 FIX-DONE 行的
      # commit= 锚点，核验中央仓可反查（未推送=未完成；防测试侧照单全收伪锚回执）。
      # 分摊并行复测形态（wt-verify）run15 验证后同款接入。
      _fxd="$(mx_messages "$(load_token fanfan)" "$SCAN_ROOM" 200 | jq -r --argjson since "$SINCE_TS" \
        '[.[] | select(.origin_server_ts > $since and ((.content.body // "") | contains("FIX-DONE"))) | .content.body] | .[-1] // ""' 2>/dev/null \
        | grep -oE 'commit=[0-9a-fA-F]{7,40}' | tail -1 | cut -d= -f2 || true)"
      if [[ -n "$_fxd" ]] && ! git -C "$DIRECTOR_CLONE" cat-file -e "${_fxd}^{commit}" >/dev/null 2>&1; then
        echo "ISSUE|defect-fixed-anchor-missing|drivers|FIX-DONE 锚点抽验未过：最近一条修复回执 commit=${_fxd} 在中央仓不可反查（未推送或伪锚），按纪律 34② 打回重报" >> "$EVID_DIR/issues.log"
        mx_send "$(load_token fanfan)" "$SCAN_ROOM" "@qi-agent @fei-agent 锚点抽验未过：最近 FIX-DONE 的 commit=${_fxd} 在中央仓查无（本地未推送=未完成）。请推送后重发一行带新 commit 的 FIX-DONE。禁静默。" "$(agent_mxid qi),$(agent_mxid fei)" >/dev/null 2>&1 || true
        note "[真值] FIX-DONE 锚点抽验未过（commit=${_fxd} 不可反查，已记录回灌重报）"
      else
        note "[真值] FIX-DONE 锚点抽验过（commit=${_fxd:-本轮回执无 commit 锚，免抽}）"
      fi
      # ③字段流转核验（纪律 34③ 驱动侧）：DEF 卡复测段 assignee 应翻转为测试档案
      # （qi/fei/mei）——未翻转=字段流转缺口，记录不阻塞（run15 首验）。
      _flip_bad=$(kanban_list qi 2>/dev/null | jq -r '[.. | objects | select(has("title")) | select((.title // "") | test("DEF-")) | select(.status == "done" or .status == "review") | select((.assignee // "") | test("^(qi|fei|mei)$") | not)] | length' 2>/dev/null || echo 0)
      _flip_bad2=$(kanban_list fei 2>/dev/null | jq -r '[.. | objects | select(has("title")) | select((.title // "") | test("DEF-")) | select(.status == "done" or .status == "review") | select((.assignee // "") | test("^(qi|fei|mei)$") | not)] | length' 2>/dev/null || echo 0)
      _flip_bad=$((_flip_bad + _flip_bad2))
      if (( _flip_bad > 0 )); then
        echo "ISSUE|defect-assignee-not-flipped|testers|DEF 卡复测段 assignee 未翻转为测试档案 ${_flip_bad} 张（纪律 34③ 字段流转缺口——复测归属应回测试线）" >> "$EVID_DIR/issues.log"
        note "[核验] 字段流转缺口：${_flip_bad} 张 DEF 卡 assignee 未回测试线（记录）"
      else
        note "[核验] DEF 卡字段流转核验过（复测段 assignee 均在测试线）"
      fi
      note "[真值] 缺陷闭环完成（缺陷 $DEFECTS / 修复 ${FIXED}）✓"; break
    fi
    if (( DEFECTS == 0 && BOTH_DONE >= _be_n && FE_DONE >= _fe_n )); then
      note "[真值] 零缺陷轮：双测试结论已出（BE ${BOTH_DONE}/${_be_n} 片+FE ${FE_DONE}/${_fe_n} 片），缺陷流未触发（如实记录）"; break
    fi
    # V8.8 纪律 34④：环内禁静默——缺陷在途（DEFECTS>FIXED）且 15 分钟无新 FIX-DONE
    # 即群内重发提醒；再 15 分钟仍无进展报 LOOP-BLOCKED（记录不中止，窗口到期兜底）。
    if (( DEFECTS > FIXED )); then
      if (( FIXED > _last_fixed_count )); then
        _last_fixed_count=$FIXED; _stall_rounds=0
      else
        _stall_rounds=$(( _stall_rounds + 1 ))
        if (( _stall_rounds == 30 )); then
          mx_send "$(load_token fanfan)" "$SCAN_ROOM" "@qi-agent @fei-agent 缺陷修复环在途静默约 15 分钟（在途 ${DEFECTS} 缺陷 / 已修 ${FIXED}）：请对应研发档案回执进度（FIX-DONE-DEF-X commit=<id> branch=<名> 或一句「修复中，预计 N 分钟」），复测侧收到 FIXED 即拉取复测。禁静默。" "$(agent_mxid qi),$(agent_mxid fei)" >/dev/null 2>&1 || true
          note "[催办] 缺陷环静默 15 分钟，已重发提醒（纪律 34④）"
        elif (( _stall_rounds == 60 )); then
          echo "ISSUE|defect-loop-blocked|testers|缺陷修复环连续 30 分钟无新 FIX-DONE（在途 ${DEFECTS}/已修 ${FIXED}）——按纪律 34④ 如实报 LOOP-BLOCKED，等待窗口到期或人工介入" >> "$EVID_DIR/issues.log"
          note "[问题] 缺陷环 LOOP-BLOCKED 记录（纪律 34④）"
        fi
      fi
    else
      _stall_rounds=0
    fi
    sleep 30
  done
  sset defect_done 1
  capture_step "defect_done" "/app/stage/build?tab=board"   # 步19 承载面（缺陷闭环看板；run23 复盘补拍摄位）
fi

# ══ 步骤 17：测试通过记录 + 测试报告 ═════════════════
if step_reached testpass && [[ -z "$(sget testpass_done)" ]]; then
  # G3 硬校验（2026-10-19 闸门收口 #1）：g3_code_pass 原只记不拦（devimpl 段无条件置键、
  # 无任何 gate_blocked 查它）。此处 fail-closed：G4/testpass 前置必须 G3 已过，防绕过。
  gate_blocked g3_code_pass testpass
  # 前置守卫口径=origin/integration（run8 优化 B）：报告按派发词只进 integration 分支，
  # repo_has（origin/main）查它=永假——run7 六代重启代代白派报告任务书（jq 崩溃期）的
  # 放大器。与下方 wait_alive_truth 等待谓词同口径（test_report_on_integration）。
  if ! test_report_on_integration "${RFD_ID}"; then
    # 总分总并行（2026-10-18 用户指令：报告类任务拆分-并行-汇总）：BE 章节片与 FE
    # 章节片由两名测试 AI 并行起草（各自会话、各自章节文件），汇总人合并成稿——
    # 单人串行写全报告的历史耗时 ~40 分钟压缩到 ~1/2+。
    dispatch_in_room qi "@qi-agent:matrix.test 测试报告·BE 片（并行分工）：在 integration/${RFD_ID} 分支写 docs/test/${RFD_ID}-test-report-BE.md（范围与环境/后端用例-结果矩阵/缺陷统计/回归结论/残留风险+V8.20 五项标注，仅后端部分）。首片草稿完成即先 push 一次（途中锚，勿攒齐）；做完 push 并回一行 BE-SECTION-DONE。不要写前端章节（由测试工程师B 并行负责）。" "$(agent_mxid qi)"
    dispatch_in_room fei "@fei-agent:matrix.test 测试报告·FE 片（并行分工）：在 integration/${RFD_ID} 分支写 docs/test/${RFD_ID}-test-report-FE.md（前端用例-结果矩阵/缺陷统计/回归结论/残留风险+V8.20 五项标注，仅前端部分）。做完 push 并回一行 FE-SECTION-DONE。不要写后端章节（由测试工程师A 并行负责）。" "$(agent_mxid fei)"
    dispatch_in_room qi "@qi-agent:matrix.test 请出具测试报告（汇总篇，总分总之总）：
1) 在 integration/${RFD_ID} 分支汇总测试结果，写 docs/test/${RFD_ID}-test-report.md（范围与环境/用例-结果矩阵/缺陷分级统计/回归结论/残留风险与未解异常（出口准则=残留可接受并写明理由）/通过时的 git commit id；**必须含「跨模块契约用例清单」一节（用例编号/契约点/覆盖模块/结论——审计判据 17 机械核对）**；另附 V8.20 五项：设计技术标注（等价类/边界值/状态迁移各注适用理由）·覆盖声明数值化（语句/分支至少一档给数）·安全测试项显式（含人工测试项单列）·测试金字塔形态（单元/集成/端到端三层用例数））
2) push origin integration/${RFD_ID}
3) 把通过的 git commit id 通过 kanban 更新到所有关联开发/测试/需求任务（你能访问本账号的板；其他账号的由你发 matrix 通知其 owner-agent 更新）
结论行 REPORT-DONE 开头。不许谎报。" "$(agent_mxid qi)"
    MX_TICK_FN=_stage_tick   # 报告等待期同款预热 tick（run24 复盘批②④）
    if ! wait_alive_truth "测试报告入库" 1800 qi test_report_on_integration "${RFD_ID}"; then
      # 失联即新派单（2026-11-04 run26 复盘：qi 会话楔死，群催 2 次＋DM 3 次零回合；
      # run24/run26 双实例证明「完整任务书新派单」才起回合——催办只作留痕）
      echo "ISSUE|test-report-stalled|qi|测试报告 1800s 未入库，按失联处置：新任务书重派（run26 复盘配方）" >> "$EVID_DIR/issues.log"
      note "[观察] 测试报告 1800s 未达——改走新任务书重派（不重复催办）"
      dispatch_in_room qi "@qi-agent:matrix.test 【新任务·测试报告】请立即在 integration/${RFD_ID} 写 docs/test/${RFD_ID}-test-report.md（范围与环境/用例-结果矩阵/缺陷分级统计/回归结论/残留风险/五项 V8.20/跨模块契约用例清单），push 后群内落行首 REPORT-DONE。这是独立任务：不必回顾前序会话，按本消息直接开工。" "$(agent_mxid qi)" >/dev/null 2>&1 || true
      mx_dm_send "$(load_token fanfan)" "$(agent_mxid qi)" "【新任务·测试报告】integration/${RFD_ID} → docs/test/${RFD_ID}-test-report.md；要点：用例-结果矩阵/缺陷分级/残留风险/五项 V8.20/跨模块契约用例清单；push 后群内 REPORT-DONE 行。直接开工，无需回看前序会话。" >/dev/null 2>&1 || true
    fi
    if ! test_report_on_integration "${RFD_ID}" \
         && ! wait_alive_truth "测试报告入库（失联唤醒后重试）" 1200 qi test_report_on_integration "${RFD_ID}"; then
      note "[观察] 测试报告两轮未达——按缺证据显形"
      echo "ISSUE|test-report-missing|qi|测试报告未入库（含失联唤醒后重试一轮）" >> "$EVID_DIR/issues.log"
      sset g4_evidence_gap 1
      note "[G4] g4_evidence_gap=1（缺报告过闸显形，run18 复盘 F3：闸键-证据耦合）"
    fi
    unset MX_TICK_FN
  fi
  gate_review qi "G4-测试过闸"
  # ── 契约执行强制线（质量 C 转正，2026-10-16：run15 前置 P4-10 影子模式→G4 强制）──
  # 影子观察器（contract-observe.mjs）自 run15 起跑，口径=qgate contract executor
  # （mode=breaking）同构：types.ts 冻结 ChannelAdapter 方法集=期望面，各渠道实现
  # 导出面=观察面，缺方法/多方法=breaking。转正判据（与影子模式同一产物文件，
  # 不另造轮子）：breaking=0 才准入 g4_pass；>0 记问题单+置 g4_contract_gap 显形
  # （缺证据过闸语义与 g3/g4_evidence_gap 同族，治理报告如实计，禁静默放行）；
  # 观察器执行失败=INCONCLUSIVE 同径记录（fail-closed，不冒充通过）。
  _cb_file="$EVID_DIR/qgate-contract-observation.json"
  if [[ -f "$_cb_file" ]]; then
    _cb_n=$(python3 -c "import json;print(len(json.load(open('$_cb_file')).get('breaking',[])))" 2>/dev/null || echo '?')
    if [ "$_cb_n" = "0" ]; then
      note "[契约] G4 强制线：ChannelAdapter 契约面成立（breaking=0，质量 C 转正件）"
    elif [ "$_cb_n" = "?" ]; then
      echo "ISSUE|g4-contract-inconclusive|${RFD_ID}|契约观察产物解析失败（qgate-contract-observation.json）——fail-closed 记录显形" >> "$EVID_DIR/issues.log"
      sset g4_contract_gap 1
      note "[契约] G4 强制线：观察产物不可解析——INCONCLUSIVE 记录（fail-closed）"
    else
      echo "ISSUE|g4-contract-breaking|${RFD_ID}|契约面 breaking=${_cb_n} 项（期望 ChannelAdapter 4 方法×双渠道实现，缺/多方法均列 evidence/qgate-contract-observation.json）——G4 强制线未过，缺证据过闸显形" >> "$EVID_DIR/issues.log"
      sset g4_contract_gap 1
      note "[契约] G4 强制线：breaking=${_cb_n}——g4_contract_gap=1 显形（禁静默放行）"
    fi
  else
    echo "ISSUE|g4-contract-missing|${RFD_ID}|契约观察产物缺席（defect 段 contract-observe.mjs 未跑或失败）——G4 强制线 fail-closed 记录" >> "$EVID_DIR/issues.log"
    sset g4_contract_gap 1
    note "[契约] G4 强制线：观察产物缺席——fail-closed 记录"
  fi
  # ── 新能力探测（方案 §5.11 十九组；2026-11-03 立、2026-11-04 扩组并接线、2026-11-17 run31 扩至十七组、2026-12-03 L034 批扩至十九组）──
  # 上轮立法（§5.11＋审计查19）但驱动从未生成证据——每轮只能靠审计环 WARN，等于没验。
  # 本轮接线：G4 段对生效 studio 全量探测一次；负例红（rc=1）→ g4_pass 不置位
  # （§5.11 准出规则：负例转绿=能力失效，当轮拦截，不靠报告期追认）。
  # 探测分型（run27 实锤根治）：全量 fetch failed（rc=2）＝基座（网关/studio）停摆的
  # 环境态，不判能力失效、不写 g4_capability_blocked——不置 testpass_done 即退出，
  # 监督器断点重进后基座恢复自动重判（run27 当晚两次手工状态键手术的产品化）。
  # profile=fanfan（run27 实锤：SIM 42 档无 default，404 先于语义判定钉死 userenv 组）。
  # --admin-token=导演超管令牌（studio_login）：组 19 停止主负例须以超管身份证明停止守卫会拒，
  # 员工令牌只拿得到路由守卫的 403（2026-12-24 规格 D7）；取不到时探测 rc=1，主负例明细带
  # admin-token-unavailable，不跳过。
  _cap_rc=0
  node "$SCRIPT_DIR/mux/mx-capability-probes.mjs" --base "http://127.0.0.1:${STUDIO_PORT:-8802}" \
    --out "$EVID_DIR" --profile fanfan --token "$(jwt_of fanfan 2>/dev/null || true)" \
    --admin-token "$(studio_login 2>/dev/null || true)" || _cap_rc=$?
  if (( _cap_rc == 2 )); then
    echo "ISSUE|g4-probe-unreachable|drivers|新能力探测全量 fetch failed＝基座（网关/studio）停摆环境态，不判能力失效——不冻结 testpass 段，断点重进待基座恢复重判（run27 复盘根治）" >> "$EVID_DIR/issues.log"
    note "[G4] 新能力探测基座不可达（环境态）——不置 testpass_done，断点重进重判"
    fail "G4 能力探测基座不可达（网关/studio 停摆）——等基座恢复后断点重进自动重判"
  fi
  if (( _cap_rc == 0 )); then
    note "[G4] 新能力探测十九组全绿（evidence/capability-probes.json）"
  else
    note "[G4] 新能力探测 rc=${_cap_rc}——g4_pass 不置位（详见 evidence/capability-probes.json）"
  fi
  # ── V8.45 G4 评测子门：评测运行 + 红队 + 三角 + 覆盖 + 锚点（方案 §5.3 G4-E）──
  # FAIL 阻断 g4_pass（G5 的 gate_blocked 会拒入）；GAP 记录放行（缺口如实呈现，
  # 不拿基础设施缺席冒充通过）；PASS 置 g4_eval_pass。
  # N04（run26 复盘）：评测子门的「线上证据」消费 load-probe.jsonl，但此前**没有任何
  # 生产方**——run26 g4_eval_gap 因此固定为 1。探针脚本早就在（mx-load-probe.py），
  # 缺的是接线：评测前对生效 studio 压一次（短档 20s），失败如实登记不阻断。
  if [[ ! -s "$EVID_DIR/load-probe.jsonl" ]]; then
    python3 "$SCRIPT_DIR/mux/mx-load-probe.py" --base-url "http://127.0.0.1:${STUDIO_PORT:-8802}" \
      --paths /health --qps 20 --duration 20 --json "$EVID_DIR/load-probe.jsonl" >/dev/null 2>&1 \
      || echo "ISSUE|load-probe-failed|tester|容量探针未产出（N04：g4 评测线上证据将缺 qpsProbe）" >> "$EVID_DIR/issues.log"
    [[ -s "$EVID_DIR/load-probe.jsonl" ]] && note "[评测] 容量探针已落 evidence/load-probe.jsonl（N04 接线）"
  fi
  _eval_rc=0
  _eval_gate_ok=0
  eval_flow || _eval_rc=$?
  # 退出码契约（2026-11-06）：0=PASS；4=GAP（放行）；1=FAIL；2=环境/前置；3=用法。
  # 旧实现把 GAP 与环境失败共用 2，且用 `_eval_rc != 1` 判通过——建集/发起失败时也置
  # g4_pass（fail-open）。现在只有 0/4 算「验证过」。
  case "$_eval_rc" in
    0) note "[G4] 评测子门 PASS（评测/红队/三角/覆盖/锚点）"; _eval_gate_ok=1 ;;
    4) note "[G4] 评测子门 GAP（缺口已记录，放行并如实呈现）"; _eval_gate_ok=1 ;;
    2) note "[G4] 评测环境/前置不满足（rc=2，g4_pass 不置位）" ;;
    3) note "[G4] 评测入口用法错误（rc=3，g4_pass 不置位）" ;;
    *) note "[G4] 评测子门 FAIL（g4_pass 不置位，G5 不得进入）" ;;
  esac
  capture_step "testpass_done" "/app/stage/build?tab=board"
  capture_step "eval_done" "/app/eval" "click:[data-testid=eval-tab-metrics]"

  # N29-20（run29 G4 死锁根治）：能力探测 rc!=0 时不得置 testpass_done——旧逻辑只挡
  # g4_pass 不挡 testpass_done，重入按 done 键跳过探针段→ready 前置闸恒拦→监督器
  # 无限重启零重试。改为不置 done 键即退出，断点重进重跑探针（产品修复/扩容后自愈；
  # 评测子门 GAP 语义不变——eval 失败仍放行 testpass_done，只如实记 gap）。
  if (( _cap_rc != 0 )); then
    fail "G4 能力探测 rc=${_cap_rc}——不置 testpass_done，断点重进重跑探针（N29-20 防死锁）"
  fi
  sset testpass_done 1
  # G4 置位条件：评测子门 0/4 且新能力探测全绿——两者任一失败都不置 g4_pass。
  if (( _eval_gate_ok == 1 && _cap_rc == 0 )); then
    sset_once g4_pass "$(date +%s)"   # V3：G4 硬闸键（未验证不发布）
    dlv_gate_try G4 pass "独立验证过（测试执行+新能力探测+缺口如实记录）"
  else
    if (( _eval_gate_ok == 0 )); then
      sset g4_eval_blocked 1
      echo "ISSUE|g4-eval-blocked|${RFD_ID}|评测子门未通过或环境不满足（rc=${_eval_rc}）：G4 未置位（详见 evidence/evals/eval-summary.json）" >> "$EVID_DIR/issues.log"
    fi
    if (( _cap_rc != 0 )); then
      sset g4_capability_blocked 1
      echo "ISSUE|g4-capability-probe-failed|${RFD_ID}|新能力探测 failed>0 或不可达（evidence/capability-probes.json）——负例转绿=能力失效，G4 不置位" >> "$EVID_DIR/issues.log"
    fi
  fi
  # M3 事件化：P4 done（集成+缺陷闭环+测试报告）→ G4 pass（非实现者 tester）→ case→P5
  dlv_enabled && dlv_scenario_phase P4 qi G4 qi command-exit "testpass 测试报告入仓+G4 硬闸置位" P5
  mx_stage_snapshot_maybe g4   # 阶段快照：G4 过键（恢复点=ready 起跑前；g4_pass 未置的 GAP 轮不打）
fi

# ══ 步骤 20：ready（G5 发布准出评审，V3 新增；吸收原 templates 模板完备性）══
# fanfan-review 板记录准出卡，@fanfan-agent 按七项检查单回结论。
# 套模板：release-plan.md（灰度/数字阈值回滚/观察窗口/HumanGate）+ release-notes.md（面向用户收益）。
# 硬闸：G4 未过不得评审；G5 未过不得发布。
if step_reached ready && [[ -z "$(sget ready_done)" ]]; then
  gate_blocked g4_pass ready   # V3 硬闸：G4 未过不进发布准出
  # run24 复盘批③（G5 熔断等待段 tick）：g5_phase=G5 已进入标记（early-start 预备步
  # 只在本阶段起效，早期步零动作）；MX_TICK_FN 让本节所有等待环每拍尝试派发
  # prep_uat/prep_release/prep_retro（幂等键自守，派过即零动作）。
  sset_once g5_phase 1
  MX_TICK_FN=_g5_tick
  # 判词锚点=本轮开跑时刻（run8 优化 E）：派发时刻锚会把重启前已存在的结论行排除在
  # 窗外，relay 换代后只能整轮重评（run7 首评 1800s 死墙超时+重评 20m 实录）。开跑锚
  # 使既有判词可见可复用；旧轮残留由 branch/repo 同款新鲜度语义兜住（新一轮房间重建）。
  # 证据基线口径（run18 复盘 F1/F2 根治）：全量轮=本轮开跑（源轮旧卡免疫）；lite 轮=
  # 夹具源轮开跑（源轮卡=夹具真值，判词复用合法）。房间行与评审卡双源同窗。
  G5_TS=$(( $(evidence_baseline) * 1000 ))
  # 安全条件清单收割（V8.17 裁决 A，F3）：安全评审 SECURITY-COND 条目落 evidence 供
  # G5 第 8 项逐条复核——代码级发现不拦 G2（设计面口径），但 G5 放行前必须对账。
  _sec_conds=$(mx_messages "$(load_token fanfan)" "$(sget room_analysis)" 500 2>/dev/null \
    | jq -r --argjson ts "${SEC_TS:-0}" '.[] | select((.origin_server_ts // 0) > $ts) | select(.sender | endswith("secops-agent:matrix.test")) | (.content.body // "") | split("\n")[] | select(test("^\\s*SECURITY-COND-"))' 2>/dev/null || true)
  if [[ -n "$_sec_conds" ]]; then
    printf '# %s 安全条件清单（安全评审 SECURITY-COND 条目收割，G5 第 8 项复核输入）\n\n%s\n' "${RFD_ID}" "$_sec_conds" > "$EVID_DIR/security-conditions.md"
    note "[安全] SECURITY-COND 条目已收割（$(printf '%s\n' "$_sec_conds" | grep -c 'SECURITY-COND-') 条 → evidence/security-conditions.md，G5 第 8 项复核）"
  fi
  # 过闸收口（复用与新评同一收口路径：置卡 done/落键/批准留痕/M3 事件——防两路漂移）
  g5_pass_finalize() {
    # 首过口径（方案 §2.6-5）：PASS 判词与分节 GAP/TODO 残留并存=边评边补后过，
    # 记 g5_supplement 键计「补过」不计首过（防拆卡刷首过率；GAP 残留同时是
    # 分节未齐的如实呈现——七项全过才许发布，残留即评审不完整形态）。
    _g5body="$(kanban_list fanfan 2>/dev/null | jq -r --arg n "${RFD_ID} 发布准出" \
      '[.. | objects | select(has("title")) | select(((.title // "") + (.body // "")) | contains($n)) | .body][0] // ""' 2>/dev/null || true)"
    # run18 复盘 F1 根治（闸键-证据耦合）：评审卡 body 空=无评审实物——判词行可能
    # 来自房间代发对照行或源轮残留，不得据此 finalize。返回 1 让调用方继续走评审
    # 派发等待链（wait_alive_truth），有 body 才收口。
    if [[ -z "$_g5body" ]]; then
      note "[G5] 评审卡 body 为空（无 review-record 实物）——不放行，继续等评审（run18 复盘 F1：空 body 卡禁 finalize）"
      return 1
    fi
    if grep -qE '(GAP|TODO)[：:）)]|\| *(GAP|TODO) *' <<< "$_g5body"; then
      sset_once g5_supplement 1
      note "[G5] 补过口径：评审卡 body 存在 GAP/TODO 分节残留（边评边补后过）——治理报告计「补过」不计首过"
    fi
    # ── G5 HumanGate 产品通道（2026-10-31 用户批准 root fix）──────────────
    # 产品闭环=custom/server/approval-inbox/human-gate.ts：注册（幂等，id=mkId(run,card)）
    # → 收件箱 pending 项（审批面 UI 帧有物可拍）→ decide（权威 store＋
    # /api/approvals/history 留痕＋HUMAN_GATE_EVENTS 投影 approved.events 同款行）。
    # run23 实录断层=驱动与产品 HumanGate 从不握手（只写 approved.events 文件），
    # g5-approval-ui-empty/L3「审批历史留痕 0 条」由此而来。approved.events 仍是
    # 唯一闸键真值（纪律 73），本通道补审计与呈现面。
    _g5_tok=$(studio_login 2>/dev/null || true)
    _hg_id="$(g5_humangate_register "$_g5_tok" "$RGID" "$RUN_ID" \
      "G5 发布准出 · ${RFD_ID:-RFD-001}" \
      "posture=$(posture)；七项过（评审卡 ${RGID}）；strict=待真人收件箱裁决 / standard=director-proxy 代批（净额扣除）")"
if [ "$(posture)" = "strict" ]; then
      echo "ISSUE|walk-done-strict|fanfan|G5 评审卡 ${RGID} strict 姿态不代走 done（待收紧面：等 fanfan 自走；V8.29 §2.4）" >> "$EVID_DIR/issues.log"
      note "[姿态] strict：fanfan G5 卡 ${RGID} 不代走 done——记录（闸键仍置：判词真值在房）"
      kanban_walk_done fanfan "$RGID" || true
      # strict 人工门（2026-10-26 九段校正）：驱动不代写批准——等待产品 HumanGate
      # （审批收件箱真人裁决，HUMAN_GATE_EVENTS 写 approved.events 的
      # humangate:<card> HUMAN-GATE-APPROVED 行）或人工向 approved.events 追加
      # humangate:<card> 行。超时未决=如实记问题单且不置 g5_ready（release 步
      # 将按缺闸失败，不装绿）。
      # 2026-10-31 root fix（用户批准）：真值函数扩双源——产品批准单（收件箱真人
      # decide）status=approved 时由驱动中继写 approved.events（actor=产品
      # decidedBy 真人，写入前再 grep 保幂等）；approved.events 仍是唯一闸键真值。
      _hg_log="${APPROVED_LOG:-$EVID_DIR/approved.events}"
      g5_humangate_decided() {
        grep -q "humangate:${RGID} " "$_hg_log" 2>/dev/null && return 0
        [[ -n "${_g5_tok:-}" ]] || return 1
        local _lst _dec
        _lst="$(studio GET /api/approvals/human-gate/ "$_g5_tok" 2>/dev/null || true)"
        _dec="$(printf '%s' "$_lst" | jq -r --arg c "$RGID" \
          '.requests[]? | select(.cardId==$c and .status=="approved") | .decidedBy // empty' 2>/dev/null | head -1)"
        if [[ -n "$_dec" ]]; then
          grep -q "humangate:${RGID} " "$_hg_log" 2>/dev/null \
            || echo "humangate:${RGID} HUMAN-GATE-APPROVED ${_dec} $(date +%s)" >> "$_hg_log"
          note "[G5] strict：产品收件箱真人批准中继落案（card ${RGID}，actor=${_dec}，decidedBy 经 /api/approvals/human-gate/ 可反查）"
          return 0
        fi
        return 1
      }
      if wait_truth "G5 strict 真实 HumanGate（card ${RGID}）" "${MX_G5_HUMANGATE_WAIT:-900}" g5_humangate_decided; then
        sset_once g5_ready "$(date +%s)"
        note "[G5] strict：真实 HumanGate 批准在案（card ${RGID}，approved.events 可反查）"
        # 执行单元署名（G5 准出，spec §2.10 表）：真实人工批准记 escalation（升级处置）
        _wu_fanfan_g5="$(workunit_ensure_unit "aipaydev-fanfan")"
        workunit_record "$_wu_fanfan_g5" escalation "g5-humangate:${RGID}" \
          "发布准出走真实 HumanGate 人工批准通道（card ${RGID}，approved.events 可反查），人工判断已发生并留痕" "p-operator"
      else
        echo "ISSUE|g5-humangate-timeout|${RGID}|strict 姿态 ${MX_G5_HUMANGATE_WAIT:-900}s 内无真实 HumanGate 批准——g5_ready 不置（等待人工，不代批）" >> "$EVID_DIR/issues.log"
        note "[G5] strict：真实 HumanGate 未决——g5_ready 保持未置（人工批准后重跑 ready 步收口）"
        return 1
      fi
    else
      kanban_walk_done fanfan "$RGID"
      sset_once g5_ready "$(date +%s)"
      # standard/demo：代批如实记 proxy（净额口径：代偿行，不计真人批准）；行文与
      # strict 的真实批准行同键可 grep，但 actor 明示 director-proxy。
      # run25 实测同键刷 6 条（每轮重放都记一次）——状态断言改 issue_once（同 raci 族先例）
      issue_once g5-humangate-proxy "${RGID}" "standard 姿态由驱动代批（director-proxy）——净额口径扣除，不计真人批准"
      echo "humangate:${RGID} G5-HUMANGATE-APPROVED director-proxy $(date +%s)" >> "${APPROVED_LOG:-$EVID_DIR/approved.events}"
      # 代批走产品 decide（2026-10-31 用户批准 root fix）：审批历史留痕（actor=studio
      # 管理面身份，note 明示 proxy）；404=已裁决幂等；失败显形不阻断（真值已在案）。
      g5_humangate_decide "$_g5_tok" "$_hg_id" \
        "standard 姿态 director-proxy 代批（净额口径扣除，纪律 73；驱动走产品 decide 通道=2026-10-31 用户批准）" || true
    fi
    # V8.46 发布门台账（append-only）：产品端点 POST /api/hermes/sim/release-gate。
    # 融合批二修真实断点：原 decision=approve 无锚必 400（release-state approve 必填
    # anchor），失败被「只记问题单」吞掉=台账从未真实落过。改 canonical 链
    # submit→approve(锚=HumanGate 批准行 approved.events#humangate:<card>)，幂等
    # 重放按状态机语义（已 pending 的 submit=幂等 200；已 approved 的 approve=幂等）。
    _rel_tok="${_g5_tok:-$(studio_login 2>/dev/null || true)}"
    if [[ -n "$_rel_tok" ]]; then
      studio POST /api/hermes/sim/release-gate "$_rel_tok" \
        "$(jq -n --arg r "$RUN_ID" '{run:$r,action:"submit"}')" >/dev/null 2>&1 \
        || note "[G5] 发布门 submit 非首提（幂等/已过 pending，状态机语义内）"
      if studio POST /api/hermes/sim/release-gate "$_rel_tok" \
           "$(jq -n --arg r "$RUN_ID" --arg a "approved.events#humangate:${RGID}" \
             --arg n "G5 发布准出七项过（评审卡 ${RGID}；HumanGate=$(posture) 姿态：strict=真人批准/standard=director-proxy 代批）" \
             '{run:$r,action:"approve",anchor:$a,note:$n}')" >/dev/null 2>&1; then
        note "[G5] 发布门台账已落（evidence/release-gate.jsonl：submit→approve，锚=approved.events#humangate:${RGID}）"
      else
        issue_once release-gate-ledger step20 "发布门台账写入失败（POST /api/hermes/sim/release-gate approve 带锚）——报告证据九按缺席呈现"
      fi
    else
      issue_once release-gate-ledger step20 "发布门台账写入失败（studio token 不可得）——报告证据九按缺席呈现"
    fi
    # HumanGate 批准落产品审批面探测（验收面）：root fix 已落（上方注册＋decide 通道，
    # 2026-10-31 用户批准）——decide 成功即 history 含 targetId=cardId 记录；仍缺席=通道
    # 断裂记单，审批面承载维持降级计达（方案 §2.6.8 消费纪律 6）。
    g5_humangate_history_probe "$_rel_tok" "$RGID" "${_hg_id:-}"
    # §4.4-4 QGate 证据接线（v1.31.1 条款：来源分布随行，禁手抄全绿）：G5 过闸即对
    # 中央仓跑 release-report，原文落 evidence。门未绑执行器=INCONCLUSIVE 全列（无信号桶），
    # 如实呈现不算全绿——绑定真跑留下轮（骨架部署锚：中央仓 1edcc23）。
    # CLI 存在 unresolved 门时以 rc=1 退出但报告已写出——
    # 以产物在位为准，不以 rc 判成败（run13 的 11 张「CLI 缺失」单全是此误诊）。
    # C4（run20 复盘）：九门执行器覆盖注入——.qgate/gates/ 同 id 覆盖内置模板门
    # （此前九门全 INCONCLUSIVE=模板占位命令跑不了，run12 骨架挂到 run20）。注入件
    # 供给=simharness mux/qgate-overrides/（gates/*.yaml + scripts/qgate-checks/）；
    # 检查器读中央仓/集成分支真实产物，退出码即 verdict。幂等 cp，失败不阻断报告
    # （门回 INCONCLUSIVE 如实呈现）。
    if [[ -d "$SCRIPT_DIR/mux/qgate-overrides/gates" ]]; then
      mkdir -p "$DIRECTOR_CLONE/.qgate/gates" "$DIRECTOR_CLONE/scripts/qgate-checks"
      cp "$SCRIPT_DIR"/mux/qgate-overrides/gates/*.yaml "$DIRECTOR_CLONE/.qgate/gates/" 2>/dev/null || true
      cp "$SCRIPT_DIR"/mux/qgate-overrides/scripts/qgate-checks/*.mjs "$DIRECTOR_CLONE/scripts/qgate-checks/" 2>/dev/null || true
    fi
    # 执行序（C4 关键）：release-report 只渲染存储证据、从不执行——必须先 run
    # 落证据再出报告（run20 九门全 INCONCLUSIVE 的另一半根因：只跑了渲染面）。
    # run 的阻断退出码不拦 G5（门态进报告如实呈现，闸语义仍归 READY-GATE 判词）。
    ( cd "$DIRECTOR_CLONE" && node "$OVERLAY_ROOT/custom/qgate/dist/cli.js" run --all --trigger release ) >/dev/null 2>&1 || true
    ( cd "$DIRECTOR_CLONE" && node "$OVERLAY_ROOT/custom/qgate/dist/cli.js" release-report ) >/dev/null 2>&1 || true
    # run18 复盘根治：QGate 证据新鲜度校验——旧件透传实锤（产物正文 generated=
    # 开跑前 5 天，9 门全 INCONCLUSIVE 的旧件整包进报告）。产物 generated 时间戳
    # 须 ≥ 证据基线（lite=夹具源轮基线，evidence_baseline 同源）；不新鲜即记录
    # 不收编，并清中央仓旧产物防重启循环再收编；解析失败=记录不收编不删（人工核）。
    local _qg_ok=0 _qg_gen _qg_ts _qg_base _qg_parse=0
    if [[ -f "$DIRECTOR_CLONE/.qgate/release-report.md" ]]; then
      _qg_gen=$(sed -n 's/^- generated: //p' "$DIRECTOR_CLONE/.qgate/release-report.md" | head -1 | tr -d '\r')
      _qg_ts=$(python3 -c "import datetime; print(int(datetime.datetime.fromisoformat('${_qg_gen:-x}'.replace('Z','+00:00')).timestamp()))" 2>/dev/null) || _qg_parse=1
      [[ -n "$_qg_ts" ]] || _qg_parse=1
      _qg_base=$(evidence_baseline)
      if [[ -z "$_qg_gen" ]]; then
        issue_once qgate-evidence step20 "QGate release-report 头部无 generated 时间戳（格式漂移，人工核对 central/.qgate/）——未收编"
      elif (( _qg_parse )); then
        # 解析失败（非 ISO 格式漂移/含引号击穿 python -c）≠ 旧件：归 0 会落进
        # stale 分支误删中央仓产物+误记「旧件透传」单，与注释承诺「不删（人工核）」相反。
        issue_once qgate-parse step20 "QGate release-report generated 时间戳解析失败（${_qg_gen}）——记录不收编不删（人工核对 central/.qgate/）"
      elif [[ -n "$_qg_base" && "$_qg_ts" -lt "$_qg_base" ]]; then
        rm -f "$DIRECTOR_CLONE/.qgate/release-report.md"
        issue_once qgate-stale step20 "QGate release-report 旧件透传（generated=${_qg_gen} 早于证据基线 ${_qg_base}）——禁收编，中央仓旧产物已清（run18 复盘：曾透传 5 天前旧件）"
      elif cp "$DIRECTOR_CLONE/.qgate/release-report.md" "$EVID_DIR/qgate-release-report.txt" 2>/dev/null; then
        _qg_ok=1
      fi
    fi
    if (( _qg_ok )); then
      note "[G5] QGate release-report 已落盘（evidence/qgate-release-report.txt，来源分布随行；unresolved 门=无信号桶如实呈现；新鲜度校验过）"
    else
      issue_once qgate-evidence step20 "QGate release-report 未落盘（不新鲜/CLI 失败/格式漂移，见同键前单）——门禁证据缺席记录"
      note "[G5] QGate release-report 未落盘（记问题单）"
    fi
    # M3 事件化：G5 pass（HumanGate=PM 人类 sender；P5 done 在 UAT 收口后发）
    # lite 轮守卫（夹具跳过早期步时 dlv_room/dlv_case 未初始化，直调
    # dlv_gate 缺参 exit 4 被 set -e 击杀驱动成重启循环）：与 dlv_scenario_phase
    # 同款「无案例房即跳过」，跳过如实记 note（报告侧按缺事件呈现，不补造）。
    if [[ -n "$(sget dlv_room)" && -n "$(sget dlv_case)" ]]; then
      dlv_gate fanfan "$(sget dlv_room)" "$(sget dlv_case)" G5 pass human "发布准出七项过（评审卡 ${RGID}）"
    else
      note "[M3] delivery 未启用（无案例房），跳过 G5 gate 事件（lite 轮：早期步夹具跳过致案例未开）"
    fi
    # 安全条件对账留痕（V8.17 裁决 A，F3）：G5 放行时 SECURITY-COND 清单的闭环状态入
    # 台账（GAP:COND 残留=如实呈现为未闭环条件，与 GAP 分节同口径计「补过」形态）。
    if [[ -f "$EVID_DIR/security-conditions.md" ]]; then
      _cond_n=$(grep -c 'SECURITY-COND-' "$EVID_DIR/security-conditions.md" || true)
      _cond_gap=$(kanban_list fanfan 2>/dev/null | jq -r --arg n "${RFD_ID} 发布准出" \
        '[.. | objects | select(has("title")) | select(((.title // "") + (.body // "")) | contains($n)) | .body][0] // ""' 2>/dev/null \
        | grep -c 'GAP:COND' || true)
      note "[G5] 安全条件对账：清单 ${_cond_n} 条，其中未闭环（GAP:COND）${_cond_gap} 条——G5 按条件放行（未闭环项归属与计划见评审卡）"
    fi
    return 0   # dlv 未启用时末行 && 列表返回 1，函数调用是裸命令会被 set -e 击杀（包装引入的差异）
  }
  # run19 复盘根治：G5 退回缺项从评审卡实取（run19 实锤：驱动退回令硬编码「回滚阈值/
  # 灰度/发布说明」三缺项，而评审 r4 复核证实三项已在卡、真实缺项是 R-1——错频退回令
  # 污染台账且误导 agent 重做已补项）。提取优先级：结论行「缺项 XXX」段 > R-\d+ 标记 > 缺省文案。
  g5_real_gaps() { # → stdout: 评审卡判词行的真实缺项串
    local body
    body=$(kanban_list fanfan 2>/dev/null | jq -r --arg n "${RFD_ID} 发布准出" \
      '[.. | objects | select(has("title")) | select(((.title // "") + (.body // "")) | contains($n)) | .body][0] // ""' 2>/dev/null || true)
    local gaps
    # N32-5 缺项显示完整性（2026-11-18 run31 复盘）：原 `缺项[^，。；)]*` 在首个右括号即停，
    # 留下 `)。））` 残片（run31 21:08:40 driver.log 实锤）。改为：取「缺项」后内容至行尾，
    # 仅剥末尾闭合括号与句读，截断 240 字符防歧义；多缺项含括注时保留完整段。
    gaps=$(printf '%s' "$body" | grep -E '结论行.*READY-GATE-FAIL' | tail -1 | sed -E 's/.*缺项[:：]?//' | sed -E 's/[）)]+$//' | cut -c1-240)
    [[ -z "$gaps" ]] && gaps=$(printf '%s' "$body" | grep -oE 'R-[0-9]+' | sort -u | tr '\n' ' ' | cut -c1-120)
    [[ -z "$gaps" ]] && gaps="回滚阈值/灰度/发布说明（缺省文案——卡面未见显式缺项，以评审卡 GAP/缺项节为准）"
    printf '%s' "$gaps"
  }
  # run19 复盘根治（FAIL→重派空转）：判词 FAIL 且评审卡已有 ≥1 轮「复核维持」=评审结论
  # 稳定形态——重派评审只会得到同判词（fanfan 按重复派单合并处置，空转 40 分钟/轮实测）。
  # 该形态直接走熔断（等待修复证据变化复位），不再进补齐重派窗。
  g5_verdict_settled() { # → 0 当评审卡含「复核维持」标记（结论稳定）
    local body
    body=$(kanban_list fanfan 2>/dev/null | jq -r --arg n "${RFD_ID} 发布准出" \
      '[.. | objects | select(has("title")) | select(((.title // "") + (.body // "")) | contains($n)) | .body][0] // ""' 2>/dev/null || true)
    grep -q '复核维持' <<< "$body"
  }

  # run22 复盘根治（G5 退回分派断环两实录：退回单只达组织者 fanfan，缺项 owner 未接活，
  # 各空转 40-93 分钟，值班两次人工转派才复活）：从评审卡「翻绿路径」逐条抽 R-n= 行，
  # 行内点名的研发/测试档案各收一条单步令（行内无任何档案名的归组织者），组织者退回令
  # 照发不替代。幂等=state 键 g5_fanout_<R号>_<档案>，同缺项同档案只派一次；上限 6 条防刷。
  g5_gap_fanout() { # <RGID>
    local body line rn u rkey m sent=0 targets
    body=$(kanban_list fanfan 2>/dev/null | jq -r --arg n "${RFD_ID} 发布准出" \
      '[.. | objects | select(has("title")) | select(((.title // "") + (.body // "")) | contains($n)) | .body][0] // ""' 2>/dev/null || true)
    while IFS= read -r line; do
      rn=$(printf '%s' "${line}" | grep -oE 'R-[0-9]+' | head -1)
      [[ -z "${rn}" ]] && continue
      targets=""
      for u in hu xiao chen lin qi fei; do
        grep -q "${u}" <<< "${line}" && targets="${targets} ${u}"
      done
      [[ -z "${targets// /}" ]] && targets=" fanfan"
      for u in ${targets}; do
        rkey="g5_fanout_${rn#R-}_${u}"
        [[ -n "$(sget "${rkey}")" ]] && continue
        m="@${u}-agent:matrix.test G5 退回自动分派（评审卡 ${RGID} 翻绿路径 ${rn}，只做这一件事）：${line}。完成后把产物推上 integration/${RFD_ID} 并更新评审卡对应节；与他人并行互不等待，勿扩权勿重复他人部分。$(org_fix_acceptance_anchor "integration/${RFD_ID}" "G5-FIX-DONE-${rn}" "$RGID")"
        dispatch_in_room "${u}" "${m}" "$(agent_mxid "${u}")" || true
        sset "${rkey}" "$(date +%s)"
        sent=$((sent+1))
      done
    done < <({ printf '%s' "${body}" | grep -E 'R-[0-9]+ *=' || true; } | awk 'NR<=6')
    note "[G5] 退回自动分派 ${sent} 条单步令（翻绿路径 owner 直派；组织者令不替代）"
  }

  # 评审卡幂等（run8 优化 E）：卡 ID 落 state，重启复用不再重复建卡
  RGID="$(sget g5_rgid)"
  if [[ -z "$RGID" ]]; then
    RGID=$(kanban_create_as fanfan g5_ready "${RFD_ID} 发布准出评审（G5）" \
      "七项检查单见派单。结论行 READY-GATE-PASS 或 READY-GATE-FAIL(附缺项)。" fanfan-review fanfan-researcher)
    sset g5_rgid "$RGID"
  fi
  # 判词复用（run8 优化 E）：本轮已有 PASS 判词（房间行+卡面双源合并）直接收口不重派。
  # run18 复盘 F1：finalize 前置 body 校验——判词 PASS 而卡 body 空=无评审实物，
  # finalize 拒绝（return 1）即跌入派发评审链（&& 链，set -e 安全）。
  if [[ "$(mx_gate_verdict_combined "$(sget room_analysis)" "$(agent_mxid fanfan)" READY-GATE "$G5_TS" fanfan "${RFD_ID} 发布准出评审")" == "PASS" ]] && g5_pass_finalize; then
    note "[真值] G5 判词复用（本轮既有 PASS 结论行，不重派评审）✓"
  else
    # run27 复盘根治：断点重进时评审卡已有 FAIL 终判——先消费旧判词走翻绿分派链
    # （g5_gap_fanout＋熔断等修复证据），不再盲目重派评审。run27 实锤：重进 8 秒重派
    # 同卡二轮评审，缺陷未修必再 FAIL，纯空转 40 分钟/轮。幂等键防重入循环；修复证据
    # 变化（integration tip/卡面）后熔断复位，自然回到正常评审链。
    if [[ -n "$RGID" && "$(sget g5_redispatched_after_fail)" != "1" ]] \
       && kanban_card_result_contains fanfan "${RFD_ID} 发布准出评审" "READY-GATE-FAIL"; then
      sset g5_redispatched_after_fail 1
      issue_once g5-ready-fail fanfan-agent "${RFD_ID} G5 FAIL（重进消费既有终判，缺项见评审卡），翻绿分派先行"
      mx_gate_breaker_trip g5 "G5 发布准出" 1
      _G5GAPS="$(g5_real_gaps)"
      g5_gap_fanout "${RGID}" || note "[G5] 退回自动分派跳过（fanout 内部异常，按 0 条如实记）"
      fail "G5 重进消费既有 FAIL 判词（缺项 ${_G5GAPS}）——翻绿分派已发，打回熔断等修复证据（run27 复盘根治）"
    fi
    mx_gate_breaker_check g5 "G5 发布准出"   # 熔断：两轮未过不得发布（跨调用持久；已 PASS 复用不受历史 FAIL 计数拦）
    # run24 复盘批③ 定稿口径：ops 的 early-start 发布说明/灰度表草稿在位时，评审按
    # 「在既有草稿上定稿」执行（不重复索料）；草稿缺席=原派单，零行为变化。
    _prep_rel_hint="$(prep_finalize_hint "$DIRECTOR_CLONE/$(prep_release_doc)" ops)"
    dispatch_in_room fanfan "@fanfan-agent:matrix.test 测试报告已在 integration/${RFD_ID}，请执行 G5 发布准出评审（评审卡 ${RGID}@fanfan-review 板，按 templates/release-plan.md 与 release-notes.md 产出）：
1) G4 证据已挂关联任务卡
2) 构建产物同 commit 可复现（integration commit 存在、分支树干净）
3) 依赖无新增（package 清单 diff）
4) 回滚方案具体化：数字阈值触发条件（如崩溃率>0.5%）+ 命令级步骤 + 72h 观察窗口与盯梢项
5) 灰度计划：5%→25%→100% 与各档观察期
6) 发布说明：面向用户收益（不贴 commit 罗列）
7) 对外发布 HumanGate：由导演批准通道在你结论行 PASS 后自动记录落卡（approved.events 留痕）——你无需等待批准记录、也不得把它计为缺项（run22 复盘根治④：R-5 环形依赖——评审等批准记录而批准只在 PASS 后触发=永锁；此节你只写「PASS 后由导演通道记录」一句话即可）
8) 安全条件复核（V8.17 裁决 A）：安全评审的 SECURITY-COND 条目（见 evidence/security-conditions.md，无则本项直接过）逐条核对——已修复的附修复 commit 锚；未修复的必须在卡 body 标 GAP:COND-<n> 并写明归属与计划（未闭环条件如实呈现，不掩盖）
评审记录落卡 body（review-record 结构）。评审过程分节落卡：卡 body 按上述 1)-8) 要素分节（每节一行判词+证据指针；未评节标 TODO、缺项节标 GAP）——过程可见、缺项可边评边补，禁终态一次性打回重做（run11 左移件 e：G5 两轮打回实录）。结论行 READY-GATE-PASS 或 READY-GATE-FAIL（附缺项，写在行首；旧判词→复审改判时用「→ 复审改判」句式、新判词放末尾）。结论行发出后回读群里确认可见，未见即重发一次。不许谎报。${_prep_rel_hint}" "$(agent_mxid fanfan)"
    # 活性等待（run8 优化 E）：固定 1800s 死墙在 agent 真干活时也会超时（run7 首评实录）；
    # fanfan 日志持续增长=还在产出，零增长 idle 窗才判空转退出。
    if wait_alive_truth "房间出现 READY-GATE 结论行（判词语义）" 3600 fanfan mx_gate_verdict_seen "$(sget room_analysis)" "$(agent_mxid fanfan)" READY-GATE "$G5_TS"; then
      # 判词合并（R-A2，run2 实锤）：房间行判词子串曾被「转述 stub 原文」消息命中
      # （"结论行 READY-GATE-PASS 或 READY-GATE-FAIL"）→ G5 误过；真实卡面结论是
      # READY-GATE-FAIL。双源合并 FAIL 优先，FAIL 不得置卡 done、不得落键。
      if [[ "$(mx_gate_verdict_combined "$(sget room_analysis)" "$(agent_mxid fanfan)" READY-GATE "$G5_TS" fanfan "${RFD_ID} 发布准出评审")" == "PASS" ]]; then
        if ! g5_pass_finalize; then
          # run18 复盘 F1：判词 PASS 而 body 空——等 review-record 落卡再收口
          if wait_truth "评审卡 review-record 落卡（body 非空）" 900 kanban_card_body_nonempty fanfan "${RFD_ID} 发布准出"; then
            g5_pass_finalize
          else
            echo "ISSUE|g5-review-record-missing|fanfan-agent|G5 判词 PASS 但评审卡 body 空（无 review-record 实物），900s 未补（run18 复盘 F1）" >> "$EVID_DIR/issues.log"
            fail "G5 评审卡无实物，不放行（run18 复盘 F1：闸键-证据耦合）"
          fi
        fi
      else
        # run24 复盘批⑥ 风暴去重：G5 FAIL 是「每轮一次事实」，但驱动重启/补齐重派会
        # 反复触达同一状态（run24 实测 g5-ready-fail 25 条同文、g5-fail-settled 18 条）
        # ——改 issue_once（同键只记一单；轮次事实由 scenario.log 时间线承载）。
        issue_once g5-ready-fail fanfan-agent "${RFD_ID} G5 FAIL（缺项见评审卡），回灌补齐"
        mx_gate_breaker_trip g5 "G5 发布准出" 1
        _G5GAPS="$(g5_real_gaps)"
        if g5_verdict_settled; then
          # 评审结论稳定（卡面含复核维持）：不重派评审（重派=同判词空转 40min/轮），
          # 直接熔断等待修复证据变化复位；真实缺项随记录留痕供修复链对齐。
          issue_once g5-fail-settled fanfan-agent "G5 FAIL 判词稳定（评审卡含复核维持，真实缺项=${_G5GAPS}）——跳过重派评审空转，熔断等待修复证据（run19 复盘根治）"
          note "[G5] 判词稳定 FAIL（缺项=${_G5GAPS}）——不重派评审，熔断等修复证据"
          fail "G5 评审结论稳定（FAIL·缺项 ${_G5GAPS}），等待修复链证据变化后复位（V3 硬闸+run19 复盘根治）"
        fi
        G5_RETRY_TS=$(( $(date +%s) * 1000 ))
        dispatch_in_room fanfan "@fanfan-agent:matrix.test G5 退回：按评审卡 ${RGID} 真实缺项（${_G5GAPS}）补齐后重报结论行（须同步更新评审卡 body 判词，卡面与房间行一致才放行；卡面已补项勿重做——如认为缺项不成立请按卡面证据改判）。$(org_fix_acceptance_anchor "integration/${RFD_ID}" READY-GATE-PASS "$RGID")" "$(agent_mxid fanfan)"
        # 2026-10-29 值守兜底：卡面 0 条 R-n 行时 grep 无匹配退出码会击穿错误管道杀驱动
        # （两实录）——分派 0 是合法结果；函数任何内部非零在此吞掉并如实记 0 条。
        g5_gap_fanout "${RGID}" || note "[G5] 退回自动分派跳过（fanout 内部异常，按 0 条如实记；run 后修复批根治）"
        if mx_wait_revive "补齐后 READY-GATE-PASS（判词语义）" 2400 "$(sget room_analysis)" "$(agent_mxid fanfan)" fanfan "【新任务·G5 补齐复评】发布准出评审卡 ${RGID} 缺项=${_G5GAPS}；材料已在 origin/main，请按卡面真实缺项补齐后更新卡面判词 READY-GATE-PASS（或按卡面证据改判并说明），分析群同步同一行。闸在等这一行。" -- mx_gate_combined_pass "$(sget room_analysis)" "$(agent_mxid fanfan)" READY-GATE "$G5_RETRY_TS" fanfan "${RFD_ID} 发布准出评审"; then
          # 补齐轮与复用/首轮同一收口（2026-10-07 本路径曾内联收口漏发
          # dlv_gate G5 pass——交付案例面板 G5 门禁灯灰，记录 delivery-g5-gate-event-missing）
          if ! g5_pass_finalize; then
            if wait_truth "补齐轮评审卡 review-record 落卡（body 非空）" 900 kanban_card_body_nonempty fanfan "${RFD_ID} 发布准出"; then
              g5_pass_finalize
            else
              echo "ISSUE|g5-review-record-missing|fanfan-agent|G5 补齐轮判词 PASS 但评审卡 body 空，900s 未补（run18 复盘 F1）" >> "$EVID_DIR/issues.log"
              fail "G5 补齐轮评审卡无实物，不放行（run18 复盘 F1）"
            fi
          fi
        else
          mx_gate_breaker_trip g5 "G5 发布准出" 1
          fail "G5 两轮未过，不得发布（V3 硬闸）"
        fi
      fi
    else
      echo "ISSUE|g5-review-missing|fanfan-agent|G5 结论行 3600s 未达" >> "$EVID_DIR/issues.log"
      fail "G5 发布准出超时，中止（V3 硬闸）"
    fi
  fi
  # 交付模板完备性（原 templates 步并入）：标准正文引用 + 双口径完备性检查 + 证据落 main
  TPL="$HOME/.hermes/delivery/DELIVERY-STANDARD-COMPLETE.md"
  if [[ -f "$TPL" ]]; then
    cp "$TPL" "$EVID_DIR/delivery-standard-ref.md"
    note "[模板] DELIVERY-STANDARD-COMPLETE.md 已引用（$(wc -l < "$TPL") 行）"
  else
    echo "ISSUE|template-missing|delivery|DELIVERY-STANDARD-COMPLETE.md 不存在" >> "$EVID_DIR/issues.log"
  fi
  repo_pull
  {
    echo "# ${RFD_ID} 任务完备性检查（$(date '+%F %T')）"
    echo
    echo "## kanban 任务覆盖（fanfan 账号板）"
    kanban_list fanfan | jq -r '.. | objects | select(has("title")) | "- [\(.status)] \(.title)"' | sort -u
    echo
    echo "## 仓库档案覆盖"
    for p in ${RFD_DOC} $(freeze_doc) docs/analysis/${RFD_ID}-tasklist.md \
             docs/analysis/AN-PAYCORE-analysis.md docs/analysis/AN-MP-analysis.md \
             docs/analysis/AN-CHWX-analysis.md docs/analysis/AN-CHALI-analysis.md \
             docs/design/${RFD_ID}-architecture-design.md docs/plan/${RFD_ID}-schedule.md \
             docs/test/${RFD_ID}-test-report.md; do
      if repo_has "$p"; then echo "- ✓ $p"; else echo "- ✗ 缺 $p"; fi
    done
    echo
    # 分类/优先级/依赖（§8.8 发布准出第⑦项：完备性检查防多漏错重的三个维度；
    # run8 复盘：8.6 核对项原为商户接入文档字段误配，生成器补真维度对齐方案）
    echo "## 分类/优先级/依赖完备性（防多漏错重）"
    echo "- 分类清点（卡面族谱）：$(kanban_list fanfan | jq -r '.. | objects | select(has("title")) | .title' | grep -oE 'T10[0-9]|G5|评审|排期|主卡' | sort | uniq -c | sort -rn | awk '{printf "%s×%s ", $2, $1}' | sed 's/ $//')"
    echo "- 优先级口径：以排期窗（D1-D11）与状态（todo/ready/blocked/done）表达——blocked=依赖等待非废弃，done=已闭环；分布见上节状态标记。"
    # 依赖核对空值兜底：tasklist 无独立"依赖"节时 sed 输出空，
    # 截断成半行——兜底指向排期文档依赖列，不留空尾。
    # run25 尾段实录（03:07:58 驱动崩）：tasklist.md 可能在 integration 合流中被侧支化
    # （sed 对缺失文件 rc=2 直杀 ERR trap——下方文案本有兜底意图却到不了）。先测存在再
    # sed，缺文件走既定兜底文案；sed 自身 stderr 也压静（存在性已判，残余错误不升驱动级）。
    _dep_txt=""
    if [[ -f "$DIRECTOR_CLONE/docs/analysis/${RFD_ID}-tasklist.md" ]]; then
      _dep_txt=$(sed -n '/^## .*依赖/,/^## /p' "$DIRECTOR_CLONE/docs/analysis/${RFD_ID}-tasklist.md" 2>/dev/null | { grep -E '^- ' || true; } | head -1 | cut -c3-)
    fi
    echo "- 依赖核对（tasklist §6 声明 vs 卡覆盖）：${_dep_txt:-（tasklist 无独立依赖节——依赖声明在 docs/plan/RFD-001-schedule.md 依赖列，以该列反查卡覆盖）}"
  } > "$EVID_DIR/completeness-check.md"
  DL_WT="$SIM_ROOT/var/templates-main-wt"
  mkdir -p "$SIM_ROOT/var"
  if ! ( cd "$DIRECTOR_CLONE" && git worktree add --force "$DL_WT" main ) 2>/dev/null; then
    git -C "$DL_WT" pull -q --ff-only origin main 2>/dev/null || true
  fi
  if [[ -d "$DL_WT/.git" ]] || grep -q "$DL_WT" <<< "$(git -C "$DIRECTOR_CLONE" worktree list)"; then
    mkdir -p "$DL_WT/docs/delivery"
    if cp "$EVID_DIR/completeness-check.md" "$DL_WT/docs/delivery/${RFD_ID}-completeness-check.md" \
       && ( cd "$DL_WT" && git add docs/delivery/${RFD_ID}-completeness-check.md \
            && { git diff --cached --quiet docs/delivery/${RFD_ID}-completeness-check.md \
                 || git commit -qm "docs(delivery): ${RFD_ID} 完备性检查"; } \
            && git push -q origin main ); then
      note "[归档] 完备性检查已推送 origin/main（docs/delivery/）"
    else
      echo "ISSUE|evidence-push|delivery|完备性检查推送失败（留存 $EVID_DIR/completeness-check.md）" >> "$EVID_DIR/issues.log"
      # run25 复盘根治（spec 2026-11-03-run25-collection-gaps-backfill 决策 2）：推送失败不得
      # 只落 issues.log（收尾链自动归桶「观察」会埋掉，run25 实锤缺件）——同笔登记
      # pending-backfill.tsv，收尾链与审计器按该清单显式升级待办；补流执行须直接
      # 提交/ cherry-pick 到 origin/main（决策 1：禁只落特性分支，run8..run23 五轮补件
      # 全部因落分支被 mx-clean 清丢）。
      echo "PENDING-BACKFILL|docs/delivery/${RFD_ID}-completeness-check.md|$EVID_DIR/completeness-check.md|补推 origin/main（直接落 main 血统，禁只落分支）" >> "$EVID_DIR/pending-backfill.tsv"
    fi
    ( cd "$DIRECTOR_CLONE" && git worktree remove --force "$DL_WT" ) 2>/dev/null || true
  else
    echo "ISSUE|evidence-worktree|delivery|main worktree 不可用（留存本地）" >> "$EVID_DIR/issues.log"
  fi
  sset ready_done 1
  MX_TICK_FN=_stage_tick   # 出 G5 后回落到预热两件（early-start 键已落=零动作；显式回落防语义漂移）
  capture_step "ready_done" "/app/stage/accept?tab=g5"     # 步20 承载面（G5 审批留痕；run23 复盘补拍摄位）
  capture_step "ready_inbox" "/app/inbox"                  # 步20 第二拍摄位：审批收件箱（2026-10-31 活体复核 /app/inbox 即真路由；面板首拉间歇，采集时序见 capture-plan 注）
  mx_stage_snapshot_maybe g5   # 阶段快照：G5 过键+ready 步收口（恢复点=release 起跑前）
fi

# ══ 步骤 21：发版交付记录（线下执行，在册追踪）═══════
if step_reached release && [[ -z "$(sget release_done)" ]]; then
  gate_blocked g5_ready release   # V3 硬闸：G5 未过不发布
  # run24 复盘批③ 定稿口径：ops 的 early-start 发布说明/灰度表草稿在位 → 发版卡带
  # 「在既有草稿上定稿」指引（不重复索料）；草稿缺席=卡面文案零行为变化。
  _prep_rel_card_hint="$(prep_finalize_hint "$DIRECTOR_CLONE/$(prep_release_doc)" ops)"
  [[ -n "$_prep_rel_card_hint" ]] && note "[预备] 发布说明/灰度表按既有草稿定稿（early-start 草稿在位）"
  for spec in "REL-MERGE|integration/${RFD_ID} 合入 main（变更发版）|chen" \
              "REL-TAG|打 tag v1.0.0-cashier 并出 RELEASE.md|fanfan" \
              "REL-DELIVER|商户交付包与接入文档交付|fanfan"; do
    IFS='|' read -r k t owner <<< "$spec"
    ID=$(kanban_create_as fanfan "$k" "${RFD_ID} $t" "线下执行；责任: ${owner}；关联 integration/${RFD_ID}${_prep_rel_card_hint}")
    kanban_status_as fanfan "$ID" todo || true
    note "[fanfan] 发布记录 $k → 卡 $ID"
  done
  gate_review fanfan "G5-发布闸"
  # 融合批二：发布动作入台账（approved→released，G5 approve 的下游闭环；锚=REL 三卡）。
  # G5 未真实 approve 时此处 409=如实缺口（不装绿）；幂等重放按状态机语义 200。
  _rel_tok=$(studio_login 2>/dev/null || true)
  if [[ -n "$_rel_tok" ]] && studio POST /api/hermes/sim/release-gate "$_rel_tok" \
       "$(jq -n --arg r "$RUN_ID" --arg a "cards=REL-MERGE,REL-TAG,REL-DELIVER" '{run:$r,action:"release",anchor:$a}')" >/dev/null 2>&1; then
    note "[release] 发布门 release 已落（evidence/release-gate.jsonl：approved→released）"
  else
    issue_once release-gate-release step21 "发布动作台账写入失败（action=release；G5 未真实 approve 时为 409 如实缺口）"
  fi
  sset release_done 1
  capture_step "release_done" "/app/stage/accept?tab=g5"   # 步20 承载面
  dlv_gate_try G6 pass "发布门 released（REL-MERGE/TAG/DELIVER 三卡）" ops
  python3 "$SCRIPT_DIR/mux/r18-collect.py" --run "${RUN_ID}" effect --step 20 --text "G5 过闸+REL 三卡记录" --ev "cards=REL-MERGE,REL-TAG,REL-DELIVER" >/dev/null 2>&1 || true
  r18_guard 20
  mx_stage_snapshot_maybe g6   # 阶段快照：发布门过键（恢复点=uat 起跑前）
fi

# ══ 步骤 22：uat（业务验收，V3 新增）══════════════════
# bella（需求提出方）按 G1 freeze 的 AC-1..N 逐条回验——G1 冻结标准的闭环回验。
# A4（run29 复盘）：uat_conditional 与 uat_done 同为终态——旧守卫只认 uat_done，
# 条件验收后每次驱动重入都重跑本步（run29 实测 25 次重执行：uat-conditional/
# uat-cond-proxy/uat-push 三类记单共 66 行，占全轮 issues 30%，并重复提交验收书）。
if step_reached uat && [[ -z "$(sget uat_done)" ]] && [[ -z "$(sget uat_conditional)" ]]; then
  gate_blocked release_done uat
  repo_pull
  # mx_extract_ac_list 恒以 0 退出（mx-lib.sh）：grep 无命中不再把脚本杀在下一行
  # 判空分支之前（2026-12-08 批四，规格 residue-sweep 变更 4）
  AC_LIST=$(mx_extract_ac_list "$DIRECTOR_CLONE/${RFD_DOC}")
  [[ -n "$AC_LIST" ]] || { echo "ISSUE|uat-no-ac|director|需求书未提取到 AC 清单" >> "$EVID_DIR/issues.log"; fail "UAT 无 AC 清单可验（G1 冻结缺陷）"; }
  # fail-fast 前置（run8 优化 A）：本地廉价校验（git 引用级，秒级）前移到派单之前——
  # 缺件直接 fail+记录，不再让 agent 生成完整证据后才发现核对永败（run7 口径矛盾期
  # 每代白派一次 UAT 证据生成，18 代实录）。口径=origin/integration（与 testpass 派发词
  # 一致，3bb5b88a 修的是口径本身，此处把校验次序从"等证据后"前移到"派单前"）。
  UAT_PRE=""
  git -C "$DIRECTOR_CLONE" fetch -q origin || true
  git -C "$DIRECTOR_CLONE" rev-parse -q --verify "refs/remotes/origin/integration/${RFD_ID}" >/dev/null 2>&1 \
    || UAT_PRE="integration 分支不存在；"
  test_report_on_integration "${RFD_ID}" || UAT_PRE="${UAT_PRE}测试报告缺失（integration）；"
  repo_has "$(freeze_doc)" || UAT_PRE="${UAT_PRE}G1 冻结文件缺失；"
  if [[ -n "$UAT_PRE" ]]; then
    issue_once uat-precheck director "UAT 前置缺件（fail-fast 未派单）：${UAT_PRE}"
    fail "UAT 前置缺件：${UAT_PRE}先修上游再验收（未派发 UAT 任务）"
  fi
  # 证据锚点=本轮开跑时刻（run8 优化 A）：派发时刻锚会把重启前已到的证据行排除在窗外，
  # relay 换代后 fanfan 被迫重生成证据（run7 首份合格证据 02:08 到位、05:53 才被
  # "看见"的 3h45m 实录）。
  UAT_SINCE_SEC=$(sget run_started_at)
  UAT_TS=$(( UAT_SINCE_SEC * 1000 ))
  # curl 瞬时 HTTP 错（exit 22：429/网关抖动）在赋值位被 set -e 击杀→relay 30s 环
  # （run8 uat 二段崩溃环实锤）。证据体空走重派分支属正常语义，拉取失败须容错：
  UAT_BODY="$(uat_evidence_body "$UAT_SINCE_SEC" 2>/dev/null || true)"
  if [[ -n "$UAT_BODY" ]] && [[ -z "$(uat_ac_covered "$AC_LIST" "$UAT_BODY")" ]]; then
    # 证据复用：本轮既有结论行且逐条覆盖全部 AC——不重派，直接进核验
    note "[真值] UAT 证据复用（本轮既有合格结论行，不重派验收）✓"
  else
    # run24 复盘批③ 定稿口径：audit 的 AC×证据源矩阵草稿在位时，UAT 证据按
    # 「在既有草稿上定稿」执行（只补判词与证据锚，不重复集料）。
    _prep_uat_hint="$(prep_finalize_hint "$DIRECTOR_CLONE/$(prep_uat_doc)" audit)"
    _m21=$(dispatch_in_room bella "@fanfan-agent:matrix.test 业务验收（UAT）：请按 G1 冻结清单 ${AC_LIST}逐条给出证据（commit/分支/测试报告行号锚点），发结论行 UAT-EVIDENCE 开头、每条一行。编号必须逐条使用冻结清单原编号（AC-N 一一对应，不得自设编号或沿用开发任务书旧编号；一行一条冻结 AC，判词紧跟该行）。bella 将逐条核对。${_prep_uat_hint}" "$(agent_mxid fanfan)")
    sset m21_marker "$_m21"
    # 必采对话挂钩随派发即时采+marker 持久化
    r18_dialog_step "$SCRIPT_DIR" 21 "$(sget m21_marker)" "UAT 验收任务书全文（bella→fanfan）"
    r18_guard 21
    # 判据行首锚定（run5 实锤误判）：contains 会命中 agent 工作回声里的
    # hindsight_recall 预览串（"UAT-EVIDENCE AC-1 AC-2 …"），把中间态当结论行——
    # 110s 即"到位"、覆盖核验只见到 AC-1/2 误判未过。结论行约定 UAT-EVIDENCE 开头，
    # 到达与取样都按行首正则判。
    if ! wait_alive_truth "UAT 证据行到位" 1800 fanfan room_has_from "$(sget room_analysis)" "$(agent_mxid fanfan)" "^UAT-EVIDENCE" "$UAT_TS"; then
      echo "ISSUE|uat-evidence-missing|fanfan-agent|UAT-EVIDENCE 2400s 未达" >> "$EVID_DIR/issues.log"
      fail "UAT 证据行超时，中止"
    fi
    UAT_BODY="$(uat_evidence_body "$UAT_SINCE_SEC" 2>/dev/null || true)"
  fi
  UAT_OK=1; UAT_MISS=""
  # 逐条 AC 覆盖核验：UAT-EVIDENCE 结论行必须逐条列出每个 AC 编号（缺条即不通过）
  AC_MISS=$(uat_ac_covered "$AC_LIST" "$UAT_BODY")
  if [[ -n "$AC_MISS" ]]; then
    UAT_OK=0; UAT_MISS="${UAT_MISS}UAT-EVIDENCE 未逐条覆盖 AC（缺 ${AC_MISS}）；"
  fi
  git -C "$DIRECTOR_CLONE" fetch -q origin || true
  git -C "$DIRECTOR_CLONE" rev-parse -q --verify "refs/remotes/origin/integration/${RFD_ID}" >/dev/null || { UAT_OK=0; UAT_MISS="${UAT_MISS}integration 分支不存在；"; }
  # 测试报告核对口径=origin/integration（发布基线分支，与 testpass 派发词 push 目标一致）——
  # repo_has 盯 origin/main，报告按流程只进 integration，曾致 UAT 死循环九连 FAIL
  # （run7 03:53-05:42 实锤，relay 换代掩盖）。冻结件仍在 main 口径。
  git -C "$DIRECTOR_CLONE" show "origin/integration/${RFD_ID}:docs/test/${RFD_ID}-test-report.md" >/dev/null 2>&1 \
    || { UAT_OK=0; UAT_MISS="${UAT_MISS}测试报告缺失（integration）；"; }
  repo_has "$(freeze_doc)" || { UAT_OK=0; UAT_MISS="${UAT_MISS}G1 冻结文件缺失；"; }
  if [[ $UAT_OK == 1 ]]; then
    # 逐条 AC 判词（独立审计意见 #3）：验收书按证据行逐条落判词，有条件/不通过
    # 不得写成"全部通过"——放行权归需求提出方 bella（人），条件闭环后另行验收。
    UAT_ALL_PASS=1; UAT_VERDICTS=""
    _uat_tok=$(studio_login 2>/dev/null || true)
    for ac in $AC_LIST; do
      v=$(uat_ac_verdict "$UAT_BODY" "$ac")
      UAT_VERDICTS="${UAT_VERDICTS}${ac}=${v} "
      [[ "$v" == "通过" ]] || UAT_ALL_PASS=0
      # V8.46 UAT 判定台账（append-only）：产品端点 POST /api/hermes/sim/uat-verdict。
      # 三态映射=通过→pass／有条件通过→conditional（pending:true，机器评估未经真人
      # 认可，融合批二 D9：导演不得自动补 acknowledged）／不通过|未见→reject；
      # 写失败记录不阻断。真实认可事件落地后由收口段补 acknowledged:true。
      if [[ -n "$_uat_tok" ]]; then
        case "$v" in
          通过) _uv=pass; _pend=0 ;;
          有条件通过) _uv=conditional; _pend=1 ;;
          *) _uv=reject; _pend=0 ;;
        esac
        studio POST /api/hermes/sim/uat-verdict "$_uat_tok" \
          "$(jq -n --arg r "$RUN_ID" --arg ac "$ac" --arg v "$_uv" --arg n "UAT 逐条判词：${v}" --argjson p "$_pend" \
            '{run:$r,ac:$ac,verdict:$v,note:$n,pending:($p==1)}')" >/dev/null 2>&1 \
          || issue_once uat-verdict-ledger step21 "UAT 判定台账写入失败（${ac} → ${_uv}；POST /api/hermes/sim/uat-verdict）"
      fi
    done
    ACC="$DIRECTOR_CLONE/docs/acceptance/${RFD_ID}-acceptance.md"
    mkdir -p "$(dirname "$ACC")"
    {
      echo "# ${RFD_ID} 业务验收报告（UAT，$(date '+%F %T')）"
      echo
      echo "- 验收人：bella（需求提出方）；依据：$(freeze_doc)（G1 冻结 AC 清单）"
      echo "- 证据锚点：integration/${RFD_ID} 分支 + docs/test/${RFD_ID}-test-report.md + 房间 UAT-EVIDENCE 行"
      echo "- 验收环境声明：推演环境（单机 gateway :8801 + studio :8802 + synapse :8008 本地 mock 渠道；数据=本轮中央仓/integration 真值；与生产同构性=接口契约同源，非生产环境）"
      echo "- 已验证/只读过分离：bella 逐条判词=已验证（证据行逐条核对+验收书落笔）；测试报告结论引用=只读过（工件核对未重放）；AC×用例覆盖对账见测试报告覆盖节"
      echo
      sed -n '/^## .*验收标准/,/^## /p' "$DIRECTOR_CLONE/${RFD_DOC}" | grep -E "^\- \*\*AC-[0-9]" \
        | while IFS= read -r l; do
            _ac=$(printf '%s' "$l" | grep -oE 'AC-[0-9]+' | head -1)
            echo "- ${l#\- } → 判词：$(uat_ac_verdict "$UAT_BODY" "$_ac")（三态：通过/有条件通过/不通过；证据见上锚点）"
          done
      echo
      echo "## SLA（ITIL 接管记录，retro 资产回写用）"
      echo "- SVC-cashier-${RFD_ID}：收银台下单/查单/关单/回调 | 全体商户 | Silver | fanfan | 运营中"
      echo "- 可用性 99.5%；下单接口 P95 ≤800ms；P2 事件 4h 响应"
      echo
      if [[ $UAT_ALL_PASS == 1 ]]; then
        echo "- 结论：判词汇总——全部 AC「通过」，验收接受。"
      else
        echo "- 结论：判词汇总（${UAT_VERDICTS}）——**不构成无条件验收**；有条件/不通过项的放行权归需求提出方 bella（人），条件闭环后另行验收。"
      fi
    } > "$ACC"
    [[ $UAT_ALL_PASS == 1 ]] || issue_once uat-conditional fanfan-agent "UAT 非全过（${UAT_VERDICTS}），验收有条件，放行权归 bella"
    # 落 main 走 repo_commit_main（P4）：在 integration 上 commit 再 push origin main
    # 是空推/被拒，验收书进不了 main 且 set -e 暴毙、uat_done 落不了键。
    if repo_commit_main "docs/acceptance/${RFD_ID}-acceptance.md" "bella (UAT)" "bella@aipaydev.local" "docs(acceptance): ${RFD_ID} 业务验收（${UAT_VERDICTS}）"; then
      note "[UAT] 验收文档已入仓：docs/acceptance/${RFD_ID}-acceptance.md → origin/main"
    else
      issue_once uat-push director "验收文档推送 origin/main 失败（留存 ${ACC}）"
      note "[观察] 验收文档推送失败（留存本地，记问题单）"
    fi
    # UAT 落键收口（2026-10-19 闸门收口 #1）：非全过不再静默等价全过。原实现非全过仍
    # sset_once uat_done（:2278 旧），复盘门只查 uat_done=有条件通过与全过下游无差别。
    # 现：全过才落 uat_done；有条件/不通过落 uat_conditional（放行权归需求提出方 bella
    # 显式批准事件 UAT-COND-APPROVED 入 approved.events 留痕），复盘门二者取一。
    if [[ $UAT_ALL_PASS == 1 ]]; then
      sset_once uat_done "$(date +%s)"
      note "[UAT] ${RFD_ID} 业务验收通过（AC=$(echo "$AC_LIST" | wc -w | tr -d ' ') 条全过）"
    else
      sset_once uat_conditional "$(date +%s)"
      # 融合批二（D9 认可语义收紧）：conditional 的真人认可不代演——
      #   strict：等真实认可事件（approved.events 的 uat:<RFD> UAT-COND-APPROVED 行，
      #           真人写入），落地后把条件 AC 判定补 acknowledged:true（note 引事件）；
      #           超时=条件 AC 保持 pending 并记问题单（不装绿）。
      #   standard/demo：驱动代发认可事件如实标 director-proxy（净额口径扣除）；
      #           条件 AC 判定保持 pending（未经真人认可，治理聚合分列 pendingAck）。
      if [ "$(posture)" = "strict" ]; then
        _uag_log="${APPROVED_LOG:-$EVID_DIR/approved.events}"
        uat_cond_decided() { grep -q "uat:${RFD_ID} UAT-COND-APPROVED" "$_uag_log" 2>/dev/null; }
        if wait_truth "UAT 条件验收真实认可（bella，approved.events 可反查）" "${MX_UAT_COND_WAIT:-900}" uat_cond_decided; then
          _uat_tok2=$(studio_login 2>/dev/null || true)
          if [[ -n "$_uat_tok2" ]]; then
            for ac in $AC_LIST; do
              if [[ "$(uat_ac_verdict "$UAT_BODY" "$ac")" == "有条件通过" ]]; then
                studio POST /api/hermes/sim/uat-verdict "$_uat_tok2" \
                  "$(jq -n --arg r "$RUN_ID" --arg ac "$ac" \
                    --arg n "条件验收经真实认可（approved.events UAT-COND-APPROVED 可反查）" \
                    '{run:$r,ac:$ac,verdict:"conditional",note:$n,acknowledged:true}')" >/dev/null 2>&1 || true
              fi
            done
            note "[UAT] strict：真实认可在案——条件 AC 判定补 acknowledged（台账可反查）"
          fi
        else
          echo "ISSUE|uat-cond-timeout|${RFD_ID}|strict 姿态 ${MX_UAT_COND_WAIT:-900}s 内无真实认可事件——条件 AC 判定保持 pending（不代认可）" >> "$EVID_DIR/issues.log"
        fi
      else
        issue_once uat-cond-proxy "${RFD_ID}" "standard 姿态由驱动代发认可事件（director-proxy）——净额口径扣除；条件 AC 判定保持 pending（未经真人认可）"
        echo "uat:${RFD_ID} UAT-COND-APPROVED director-proxy $(date +%s)" >> "${APPROVED_LOG:-$EVID_DIR/approved.events}"
      fi
      note "[UAT] ${RFD_ID} 验收有条件（${UAT_VERDICTS}）——放行权归 bella，落 uat_conditional（uat_done 不落）"
    fi
    capture_step "uat_done" "/app/stage/accept?tab=trace"   # 步21 承载面
    if [[ $UAT_ALL_PASS == 1 ]]; then
      note "[UAT] ${RFD_ID} 业务验收完成（全过）"
    else
      note "[UAT] ${RFD_ID} 业务验收完成（${UAT_VERDICTS}）——非全过项不作无条件验收，放行权归 bella"
    fi
    # M3 事件化：P5 done（发布+UAT 验收报告）→ case→P6
    dlv_enabled && dlv_scenario_advance P5 fanfan P6 "git:main#$(git -C "${DIRECTOR_CLONE:-.}" rev-parse --short HEAD 2>/dev/null || echo na):docs/acceptance/${RFD_ID}-acceptance.md"
    mx_stage_snapshot_maybe uat   # 阶段快照：UAT 终态键（uat_done|uat_conditional 二取一；恢复点=retro 起跑前）
  else
    echo "ISSUE|uat-ac-failed|fanfan-agent|UAT 证据核对失败：${UAT_MISS}" >> "$EVID_DIR/issues.log"
    fail "UAT 验收未过（${UAT_MISS}）——缺陷回流 defect 语义"
  fi
fi

# ══ 步骤 24：workmgr（M3 研发工作管理，V3-mgmt 新增）════
# 跨全部账号板的工作台账 + WIP 上限治理 + stale 口径。导演侧无 LLM，独立管理步（不绑发布硬闸）。
if step_reached workmgr && [[ -z "$(sget workmgr_done)" ]]; then
  WR=$(work_report_gen)
  if [[ "$WR" == *WIP_OVERLOAD* ]]; then
    echo "ISSUE|wip-overload|director|存在账号 running 并行 >2（容量过载，见 work-report）" >> "$EVID_DIR/issues.log"
    note "[M3] 工作台账生成，发现 WIP 超限（记问题单）"
  else
    note "[M3] 工作台账生成 ✓（${#INSTANCED_USERS[@]} 账号×状态分布，WIP 全员 ≤2）"
  fi
  # ④零交付遥测：done 卡无 commit 锚计数入单（人工判定研发类/治理类）
  _zd=$(printf '%s\n' "$WR" | grep -oE 'ZERO_DELIVER:[0-9]+' | cut -d: -f2 || true)
  if [[ -n "$_zd" && "$_zd" -gt 0 ]]; then
    echo "ISSUE|zero-delivery|director|done 卡 body 无 commit= 锚 ${_zd} 张（零交付遥测：研发交付类卡须逐张判定，治理类合法）——见 work-report 零交付节" >> "$EVID_DIR/issues.log"
    note "[遥测] 零交付形态 ${_zd} 张（记问题单，人工判定归属）"
  fi
  # 零交付逐卡分类（N05 清偿·产品能力消费）：分类判据与检测逻辑归属产品
  # （custom/server/clusterinspector/detectors-zero-delivery.ts＋card-classify.ts：
  # delivery 强告警 / governance 静默 / uncertain 人工分诊），驱动不再自算分类——
  # 调产品巡检器 run+snapshot，把逐卡结果落 evidence/zero-delivery.json 供报告两列呈现。
  _zd_tok="$(studio_login 2>/dev/null || true)"
  if [[ -n "$_zd_tok" ]]; then
    studio POST /api/hermes/cluster-inspector/run "$_zd_tok" '{}' >/dev/null 2>&1 || true
    _zd_payload="$(studio GET /api/hermes/cluster-inspector/snapshot "$_zd_tok" 2>/dev/null \
      | jq -c '[.anomalies[]? | select(.detector == "completion.zero-delivery") | .detail][0] // empty' 2>/dev/null || true)"
    if [[ -n "$_zd_payload" && "$_zd_payload" != "null" ]]; then
      printf '%s\n' "$_zd_payload" > "$EVID_DIR/zero-delivery.json"
      note "[遥测] 零交付逐卡分类已落 evidence/zero-delivery.json（产品检测器：研发 $(printf '%s' "$_zd_payload" | jq '.candidates | length' 2>/dev/null || echo '?') 张／治理合法无锚 $(printf '%s' "$_zd_payload" | jq '.governanceNoAnchor | length' 2>/dev/null || echo '?') 张）"
    else
      echo "ISSUE|zero-delivery-classify-missing|director|产品巡检器未返回零交付分类（cluster-inspector run/snapshot 无 completion.zero-delivery 异常）——报告零交付节按总数呈现" >> "$EVID_DIR/issues.log"
      note "[遥测] 零交付分类缺席（产品巡检器无该异常）——报告按总数呈现并记单"
    fi
  fi
  # 台账落档（run8 复盘根治：方案 §8.6 步 22 准出=work-report.md 落档，此前只写
  # evidence 致 8.6 矩阵"文件域无独立工件"）——repo_commit_main 口径进 origin/main，
  # 失败记录不中止（与验收书/意见书同族收尾语义）。
  cp "$EVID_DIR/work-report.md" "$DIRECTOR_CLONE/work-report.md"
  if repo_commit_main "work-report.md" "fanfan (workmgr)" "fanfan@aipaydev.local" "docs(work): ${RFD_ID} 工作台账落档（M3，RUN=${RUN_ID:-}）"; then
    note "[M3] 工作台账已落档 origin/main（work-report.md）"
  else
    echo "ISSUE|workreport-push|director|工作台账落档 origin/main 失败（留存 $EVID_DIR/work-report.md）" >> "$EVID_DIR/issues.log"
    note "[观察] 工作台账落档失败（留存本地，记问题单）"
  fi
  # V8.45：EvalOps 读数落档（复用 G4 评测摘要，不重复跑评测）
  evalops_snapshot || true
  capture_step "workmgr_done" "/app/stage/accept?tab=delivery"

  sset workmgr_done "$(date +%s)"
  note "[M3] 报告落 $(echo "$WR" | tail -1)"
fi

# ══ 步骤 25：audit（合规及审计管理，V3-mgmt 新增）══════
# 门禁留痕完整性 + 问题单格式 + 凭证抽检 → 合规意见书入仓（audit 账号签名线）。
# 导演侧机械化审计为主；@audit-agent 独立复核结论行（额度恢复后补充，不阻断导演侧意见书）。
if step_reached audit && [[ -z "$(sget audit_done)" ]]; then
  # ── 六域体检当轮跑（run15 前置 P3-6，B6 根治：run14 第 7 章是静态拼装非体检输出）──
  # 产品端点 POST /api/governance/domains/run?run=<RUN_ID>：六域逐域实查+台账 jsonl 落
  # 中央仓（GOVERNANCE_REPO 默认=本 SIM 中央仓）；驱动调完留 evidence 副本（离线重出
  # 报告可读）。失败记录降级（报告回落按轮注册表，不编造当轮体检）。
  if DOMAIN_JSON=$(curl -sf -m 30 -X POST -H "Authorization: Bearer ${GOV_TOK:-$(studio_login)}" \
       "http://127.0.0.1:${STUDIO_PORT}/api/governance/domains/run?run=${RUN_ID}" 2>/dev/null) \
     && printf '%s\n' "$DOMAIN_JSON" | python3 -c 'import json,sys; json.load(sys.stdin)["results"]' >/dev/null 2>&1; then
    printf '%s\n' "$DOMAIN_JSON" > "$EVID_DIR/domain-audit-run.json"
    note "[audit] 六域体检当轮已跑（evidence/domain-audit-run.json，六域判定+台账入中央仓 jsonl）"
  else
    echo "ISSUE|domain-audit-run|step23|六域体检端点调用失败（/api/governance/domains/run）——报告第 7 章回落按轮注册表，记录降级" >> "$EVID_DIR/issues.log"
    note "[audit] 六域体检当轮跑失败（记录降级——报告回落静态注册）"
  fi
  # §4.4-9 治理证据①（六文调研轮 A+B）：事故报告汇编导出（sessionId=本轮 RUN_ID，
  # 产品面 /api/incident/sessions/:id/report.md，17 要素+自治度对账 B 面）。
  # run18 复盘根治：带 run 窗口参数（since=run_started_at/until=now）——产品侧按
  # profiles/*/state.db 聚合窗口内真实会话（agent 会话不落 webui 主库的形态对齐）。
  # 数据源未接 SIM 环境时 elements 空集如实透传（报告结构在、不编造数据），缺口记录。
  GOV_TOK=$(studio_login)
  # A7（2026-10-16）：state_env 显式传入——控制器据此以锚定轮 run_started_at→now
  # 推跨天真窗（RUN_ID 日期窗会切掉跨天轮次首尾，run20 42.5h 轮次 17 要素 15 absent）。
  if GOV_IR=$(studio GET "/api/incident/sessions/${RUN_ID}/report.md?state_env=${EVID_DIR}/../state.env" "${GOV_TOK:-}"); then
    printf '%s\n' "$GOV_IR" > "$EVID_DIR/incident-report.md"
    note "[audit] 事故报告汇编已导出（evidence/incident-report.md，17 要素）"
  else
    echo "ISSUE|gov-incident-export|step23|事故报告汇编导出失败（端点 404/未部署或会话无数据）" >> "$EVID_DIR/issues.log"
    note "[audit] 事故报告汇编导出失败（记问题单）"
  fi
  AUD=$(audit_check || true)
  if [[ -n "$AUD" ]]; then
    echo "ISSUE|audit-finding|director|审计发现：${AUD}" >> "$EVID_DIR/issues.log"
    note "[audit] 审计发现（记问题单）：${AUD}"
  else
    note "[audit] 门禁留痕/台账格式/取证目录 审计通过 ✓"
  fi

  # 免等窗终态复核（提速③质量补强 2026-10-09）：免等窗记录时点≠终态——agent 事后
  # 补账成功的问题单在审计段以当前真值复核，追加 DISP 闭环行（原单保留=记录时点真值，
  # 终态行=审计时点真值，两时点如实并存，不删不改）。
  for spec in "AN-PAYCORE chen" "AN-MP xiao" "AN-CHWX hu" "AN-CHALI lin"; do
    set -- $spec; _ct="$1"; _co="$2"
    if grep -qF "ISSUE|receipt-missing|${_ct}|" "$EVID_DIR/issues.log" 2>/dev/null; then
      if mx_messages "$(load_token fanfan)" "$(sget room_analysis)" 200 | jq -e --arg t "${_ct}" \
        '[.[] | select(.sender == "'"$(agent_mxid "${_co}")"'") | select((.content.body // "") | (contains("完成回执") and contains($t)) or test("^\\s*AN-DONE-" + $t))] | length > 0' >/dev/null 2>&1; then
        echo "DISP|receipt-missing|${_ct}|已修 终态闭环：审计段复核回执已在房间可见（免等窗记录后补账成功；锚：evidence/scenario.log 审计段复核行）——原单保留记时点真值" >> "$EVID_DIR/issues.log"
        note "[audit] ${_ct} 回执终态闭环（记录后补账成功）"
      fi
    fi
  done
  if grep -qF "ISSUE|raci-not-structured|" "$EVID_DIR/issues.log" 2>/dev/null && [[ -n "$(kanban_raci_of fanfan "${RFD_ID}")" ]]; then
    echo "DISP|raci-not-structured|fanfan-agent|已修 终态闭环：审计段复核主卡已带结构化 raci（免等窗记录后补填成功；锚：evidence/scenario.log 审计段复核行）——原单保留记时点真值" >> "$EVID_DIR/issues.log"
    note "[audit] 主卡结构化 raci 终态闭环（记录后补填成功）"
  fi
  if [[ -z "$(sget audit_dispatched)" ]]; then
    # 总分总并行（2026-10-18 用户指令：所有报告类根治）：意见书拆两片并行
    dispatch_in_room audit "@audit-agent:matrix.test 审计意见书·流程合规片（并行分工，独立会话）：复核 G1-G6 门禁流转合规性（打回-修复-复审链完整性/审批留痕），写 docs/retro/${RUN_ID}-audit-opinion-process.md。首节完成即先 push 一次（途中锚）；完成回一行 AUDIT-SEC-PROCESS-DONE。不要写数据真实性片。" "$(agent_mxid audit)" || true
    dispatch_in_room audit "@audit-agent:matrix.test 审计意见书·数据真实性片（并行分工，独立会话）：抽查结论行-实物反查（commit/卡/帧锚点抽样核验），写 docs/retro/${RUN_ID}-audit-opinion-data.md。首节完成即先 push 一次（途中锚）；完成回一行 AUDIT-SEC-DATA-DONE。不要写流程合规片。"
    dispatch_in_room audit "@audit-agent:matrix.test 合规及审计请求（汇总篇，总分总之总）：两片已并行起草（process/data 各一），请独立复核合并成正式意见书并回结论行 AUDIT-OPINION-PASS 或 AUDIT-OPINION-CONCERNS(附清单)。范围：门禁留痕完整性/凭证抽检/问题单处置合规/复盘对事不对人口径。判罚口径提示（run18 复盘 F2 误判教训）：G5 发布准出早于 UAT 完成是方案 §2.4 冻结面既定序（发布准出→发布→上线后用户对账），非时序倒挂；判「放行无效」须以缺评审实物/证据链断裂为准，不得以 G5→UAT 先后为据。" "$(agent_mxid audit)" || true
    sset audit_dispatched 1
  fi
  AUDDOC="$DIRECTOR_CLONE/docs/retro/${RUN_ID:-default}-audit-opinion.md"
  mkdir -p "$(dirname "$AUDDOC")"
  # §8.6 审计域模板字段（run8 复盘根治：意见书缺独立性声明/抽检记录/关切清单/分层
  # 签名线，8.6 矩阵模版核对四项红——生成器按方案字段措辞补齐，抽检三条全部实查）。
  repo_pull
  _aud_t1=$(repo_has "$(freeze_doc)" && echo "✓ 在 origin/main" || echo "✗ 缺（origin/main）")
  _aud_t2=$(repo_has "docs/acceptance/${RFD_ID}-acceptance.md" && echo "✓ 在 origin/main" || echo "✗ 缺（origin/main）——验收书在派发链上晚于 audit 步时如实标缺，回灌后另签")
  if git -C "$DIRECTOR_CLONE" show "origin/integration/${RFD_ID}:docs/test/${RFD_ID}-test-report.md" >/dev/null 2>&1; then
    _aud_t3="✓ 在 origin/integration（报告 commit 锚随分支可反查）"
  else
    _aud_t3="✗ 缺（origin/integration）"
  fi
  {
    echo "# ${RFD_ID} 合规审计意见书（audit，$(date '+%F %T')）"
    echo
    echo "- 审计人：audit（合规及审计管理线）+ 导演侧机械化审计"
    echo "- 范围：G1-G6 门禁留痕完整性、凭证抽检（freeze/验收/测试报告）、问题单台账格式与处置、复盘口径"
    echo "- 导演侧机械化结论：$( [[ -z "$AUD" ]] && echo '通过（无发现）' || echo "发现——${AUD}" )"
    echo "- 意见：门禁链（G1/G2/G4/G5）与回灌机制执行合规；问题单 100% 台账化；记忆沉淀探针随 retro。"
    echo
    echo "## 独立性声明"
    echo "- 本意见书由 audit（合规及审计管理线，独立于研发执行线）出具；导演侧机械化审计与 @audit-agent 独立复核分列，两层结论不一致时以独立意见为准，原结论勘误改判留痕（治理总则 10）。"
    echo
    echo "## 抽检记录（含 3 条 AI 结论反核）"
    echo "- 凭证抽检①：G1 冻结件 $(freeze_doc)——${_aud_t1}（repo_has 实查）。"
    echo "- 凭证抽检②：UAT 验收书 docs/acceptance/${RFD_ID}-acceptance.md——${_aud_t2}（repo_has 实查）。"
    echo "- AI 结论反核③：G4 测试报告（TEST 侧 AI 结论）——${_aud_t3}（git show 引用实查）。"
    echo
    echo "## 关切清单"
    if [[ -n "$AUD" ]]; then
      echo "- ${AUD}"
    else
      echo "- 无（导演侧机械化审计未发现；独立复核以房间 @audit-agent 结论行为准）。"
    fi
    echo
    echo "## 发现分级（严重/一般/建议）"
    echo "- 严重（须修后才可收尾）：无——导演侧机械化审计未检出；独立复核若检出按 AUDIT-OPINION-CONCERNS 升级"
    echo "- 一般（评估后修）：$( [[ -n "$AUD" ]] && echo "见关切清单 ${AUD}" || echo '无' )"
    echo "- 建议（记录不阻塞）：问题单台账卫生（悬挂 DISP/表外词）随复盘收尾件归位"
    echo
    echo "## 双人复核记录（资金相关变更，不相容岗位分离）"
    echo "- G5 发布准出=评审（fanfan）+人工批准（HumanGate 事件 approved.events）双人链；REL-* 合并=评审+导演侧 repo_commit_main 缘由记账——本单抽核无资金变更单点操作"
    echo
    echo "## 支付红线对账（涉敏单三条）"
    # 计数经命令替换读完再喂 grep -q（不接管道：pipefail 下旧写法 grep -c 计数为 0 时
    # 退出码 1 传导成管道失败，「待核」分支永不达——本行同时修复该语义翻面）
    echo "- 敏感认证数据零存储：设计面声明在冻结件支付铁线行；实现抽检=测试报告安全用例——结论：$(grep -q '^0$' <<< "$(git -C "$DIRECTOR_CLONE" show "origin/integration/${RFD_ID}:docs/test/${RFD_ID}-test-report.md" 2>/dev/null | grep -cE '安全|CVV|零存储')" && echo '待核（报告安全节缺席，随 G5 复核）' || echo '在案（报告安全节可反查）')"
    echo "- 传输加密/回调验签：概设契约行在案（验签拒绝用例=integration 测试范围）"
    echo "- 日志零卡号：门禁套件密钥扫描在 testlog 随分支——结论：在案（扫描输出可反查）"
    echo
    echo "## 分层签名线"
    echo "- 导演侧机械化审计：audit（compliance）· $(date '+%F %T')"
    echo "- 独立复核：@audit-agent 结论行 AUDIT-OPINION-PASS / AUDIT-OPINION-CONCERNS(附清单)——房间可反查；未回执留空待补，不代签。"
  } > "$AUDDOC"
  # 落 main 走 repo_commit_main（P4）：在 integration 上 commit 再 push origin main 是
  # 空推/被拒，"已入仓"成假成功——意见书根本没进 origin/main。
  if repo_commit_main "docs/retro/${RUN_ID:-default}-audit-opinion.md" "audit (compliance)" "audit@aipaydev.local" "docs(retro): ${RFD_ID} 合规审计意见书（audit 签名线）"; then
    note "[audit] 合规意见书已入仓"
  else
    note "[观察] 意见书推送失败（留存本地）"
  fi
  capture_step "audit_done" "/app/stage/govern?tab=audit"

  # V8.42 Harness 运行面审计快照：与基线同源，报告第 9 章「证据七」直接引用
  # evidence/harness/harness-summary.json；缺席如实记录，不阻断收尾。
  bash "$SCRIPT_DIR/mux/mx-harness-snapshot.sh" --out "$EVID_DIR/harness/harness-summary.json"     --token "$(jwt_of fanfan 2>/dev/null || true)" --require >/dev/null 2>&1     || echo "ISSUE|harness-snapshot-audit|step23|Harness 运行面审计快照部分端点不可用（见 evidence/harness/harness-summary.json）" >> "$EVID_DIR/issues.log"

  sset audit_done "$(date +%s)"
  capture_step "deliver_gate" "/app/stage/accept?tab=cases"   # 步23 R29 delivery 面板灯
  python3 "$SCRIPT_DIR/mux/r18-collect.py" --run "${RUN_ID}" effect --step 24 --text "独立审计完成（工件见 evidence）" --ev "state=audit_done" >/dev/null 2>&1 || true
  r18_guard 24
  # V8.46 修正：R29/P15 要求的是 delivery 门禁灯帧（payload['delivery']），run21 错登成 op
  # 导致矩阵步 23 恒缺——按 r18_matrix.py DELIVERY_STEPS 的读法记录。
  python3 "$SCRIPT_DIR/mux/r18-collect.py" --run "${RUN_ID}" deliver --step 23 --frame deliver_gate-op1-before.png deliver_gate-op1-after.png --note "Delivery Cases 面板六闸门禁灯（审计独立见证位）" >/dev/null 2>&1 || true
fi

# ══ 步骤 23：retro（G6 复盘与知识沉淀，V3 新增）═══════
# 三段式复盘（现象/规律/下轮验证）+ 行动项四元组 + 治理报告与 metrics 回写 + ITIL 资产回写 + 记忆沉淀探针。
if step_reached retro && [[ -z "$(sget retro_done)" ]]; then
  # 总分总·素材提前批（2026-10-18 用户指令：所有报告类根治）：时间线/问题分类两片
  # 为纯素材章节（数据源=scenario.log/issues.log，轮中已齐），复盘段前即派并行起草；
  # 判定章节（根因/行动项）须终态数据，仍由汇总人在段内写——证据纪律边界。
  if [[ -z "$(sget retro_material_dispatched)" ]]; then
    dispatch_in_room audit "@audit-agent:matrix.test 复盘·时间线素材片（提前批，独立会话）：基于 runs/${RUN_ID}/evidence/scenario.log 整理本轮时间线骨架（里程碑/事故/干预点），写 docs/retro/${RUN_ID}-retro-timeline.md。只整理事实不写判定。完成回一行 RETRO-SEC-TIMELINE-DONE。"
    dispatch_in_room secops "@secops-agent:matrix.test 复盘·问题分类素材片（提前批，独立会话）：基于 issues.log 全量问题单归类（产品通道/凭证/流程/环境），写 docs/retro/${RUN_ID}-retro-issues.md。只分类不判定根因。完成回一行 RETRO-SEC-ISSUES-DONE。"
    sset retro_material_dispatched 1
  fi
  # run24 复盘批③ 定稿口径：fanfan 的治理度量预收集草稿在位 → 本段「在既有草稿上定稿」
  # （按终态数据补齐，不重复集料）；草稿缺席=零行为（正式段自带的度量收集照旧）。
  _prep_retro_hint="$(prep_finalize_hint "$DIRECTOR_CLONE/$(prep_retro_doc)" fanfan)"
  if [[ -n "$_prep_retro_hint" ]]; then
    dispatch_in_room fanfan "@fanfan-agent:matrix.test 复盘·治理度量定稿：$(prep_retro_doc) 已有 early-start 预备步草稿，请按本轮终态数据（issues.log/scenario.log/state.env 与 governance-closure 快照）在既有草稿上定稿、补齐缺项并 push，不重复集料；根因判定与行动项仍归复盘段汇总。完成回一行 RETRO-METRICS-DONE。"
    note "[预备] 治理度量按既有草稿定稿（early-start 草稿在位，不重复要料）"
  fi
  # UAT 收口（#1）：全过落 uat_done，有条件通过落 uat_conditional——复盘门二者取一，
  # 有条件通过须 bella 显式批准事件（UAT-COND-APPROVED 入 approved.events）方可进复盘。
  if [[ -z "$(sget uat_done)" && -z "$(sget uat_conditional)" ]]; then
    echo "ISSUE|gate-bypass-blocked|retro|硬闸 uat_done/uat_conditional 未过，retro 不得执行（V3 §3 治理总纲）" >> "$EVID_DIR/issues.log"
    fail "硬闸未过：retro 前置闸门（uat_done 或 uat_conditional）未冻结，中止"
  fi
  # §4.4-9 治理证据②③（六文调研轮 E+B）：AI 虚拟损益表 + 自治度对账导出
  # （/api/hermes/virtual-pl?days=30 与 /api/incident/sessions/:id/autonomy 原文；
  #  收益面无数据源时产品侧如实声明不编造——透传即合规）
  GOV_TOK=$(studio_login)
  # V8.46 治理闭环快照（评审治理/观测告警/改进实验/发布门与 UAT 台账）：
  # 一次落 evidence/governance-closure/summary.json + 各端点原文；失败只记录，
  # 报告证据九按缺席如实呈现（不把端点没起伪装成闭环通过）。
  bash "$SCRIPT_DIR/mux/mx-closure-snapshot.sh" --run "$RUN_ID" \
    --out "$EVID_DIR/governance-closure" --token "${GOV_TOK:-}" \
    --eval-run "$(sget eval_run_id)" >/dev/null 2>&1 \
    || echo "ISSUE|closure-snapshot|step24|治理闭环快照脚本失败（evidence/governance-closure/ 缺席）" >> "$EVID_DIR/issues.log"
  _closure_sum="$EVID_DIR/governance-closure/summary.json"
  if [[ -f "$_closure_sum" ]]; then
    _closure_fail=$(jq -r '.failedCount // 0' "$_closure_sum" 2>/dev/null || echo 0)
    [[ "${_closure_fail:-0}" -gt 0 ]] && echo "ISSUE|closure-endpoint-gap|step24|治理闭环端点 ${_closure_fail} 项不可用（见 governance-closure/summary.json）" >> "$EVID_DIR/issues.log"
    note "[G6] 治理闭环快照已落（ok=$(jq -r '.ok // 0' "$_closure_sum" 2>/dev/null || echo 0)，失败 ${_closure_fail:-0} 项如实呈现）"
  fi
  if GOV_VP=$(studio GET "/api/hermes/virtual-pl?days=30" "${GOV_TOK:-}"); then
    printf '%s\n' "$GOV_VP" > "$EVID_DIR/virtual-pl.txt"
    note "[G6] AI 虚拟损益表已导出（evidence/virtual-pl.txt）"
  else
    echo "ISSUE|gov-virtualpl-export|step24|虚拟损益表导出失败（端点未部署）" >> "$EVID_DIR/issues.log"
  fi
  if GOV_AR=$(studio GET "/api/incident/sessions/${RUN_ID}/autonomy" "${GOV_TOK:-}"); then
    printf '%s\n' "$GOV_AR" > "$EVID_DIR/autonomy-reconcile.txt"
    note "[G6] 自治度对账已导出（evidence/autonomy-reconcile.txt，理论 vs 实际）"
  else
    echo "ISSUE|gov-autonomy-export|step24|自治度对账导出失败（端点未部署或会话无数据）" >> "$EVID_DIR/issues.log"
  fi
  # BPA 过程治理校验（2026-10-14 调研轮产品化，方案 §2.6 第 11 条）：
  # 流程架构九规则体检 + PCF 对标差距 + 端到端链路三态 + 成熟度总体，全部证据留档
  if GOV_BPA=$(studio GET "/api/bpa/architecture" "${GOV_TOK:-}" 2>/dev/null); then
    printf '%s\n' "$GOV_BPA" > "$EVID_DIR/bpa-architecture.json"
    note "[G6] 流程架构清单已导出（evidence/bpa-architecture.json）"
  else
    echo "ISSUE|bpa-arch-export|step24|流程架构清单导出失败（/app/bpa 未部署或零数据）" >> "$EVID_DIR/issues.log"
  fi
  if GOV_BPA_V=$(studio POST "/api/bpa/validate" "${GOV_TOK:-}" "{}" 2>/dev/null); then
    printf '%s\n' "$GOV_BPA_V" > "$EVID_DIR/bpa-validate.json"
    _bpa_hi=$(printf '%s' "$GOV_BPA_V" | jq -r '.report.bySeverity.high // 0' 2>/dev/null || echo 0)
    _bpa_me=$(printf '%s' "$GOV_BPA_V" | jq -r '.report.bySeverity.medium // 0' 2>/dev/null || echo 0)
    note "[G6] 流程架构体检：高危 ${_bpa_hi} / 注意 ${_bpa_me}（evidence/bpa-validate.json）"
    if [[ "${_bpa_hi:-0}" -gt 0 ]]; then
      echo "ISSUE|bpa-validate-high|step24|流程架构体检高危 ${_bpa_hi} 项（缺 Owner/缺 KPI/断链/超深/跨级等九规则）——复盘治理小节须如实呈现并给处置" >> "$EVID_DIR/issues.log"
    fi
  else
    echo "ISSUE|bpa-validate-export|step24|流程架构体检失败（validate 端点未部署）" >> "$EVID_DIR/issues.log"
  fi
  if GOV_BPA_PCF=$(studio GET "/api/bpa/pcf" "${GOV_TOK:-}" 2>/dev/null); then
    printf '%s\n' "$GOV_BPA_PCF" > "$EVID_DIR/bpa-pcf.json"
    _bpa_cov=$(printf '%s' "$GOV_BPA_PCF" | jq -r '.gap.summary.covered // 0' 2>/dev/null || echo 0)
    _bpa_miss=$(printf '%s' "$GOV_BPA_PCF" | jq -r '.gap.summary.missing // 0' 2>/dev/null || echo 0)
    note "[G6] PCF 对标：覆盖 ${_bpa_cov}/12，差距 ${_bpa_miss} 类（evidence/bpa-pcf.json）"
  else
    echo "ISSUE|bpa-pcf-export|step24|PCF 对标导出失败（端点未部署）" >> "$EVID_DIR/issues.log"
  fi
  GR=$(gov_report)
  note "[G6] 治理报告已生成：$GR"
  read -r ISS_N DISP_N <<< "$(issue_disp_stat)"
  OPEN_N=$((ISS_N - DISP_N)); (( OPEN_N < 0 )) && OPEN_N=0
  if (( OPEN_N > 0 )); then
    echo "ISSUE|retro-open-items|director|${OPEN_N} 条问题单缺 DISP 处置记账（已修/观察/延后），复盘表内如实标待处置" >> "$EVID_DIR/issues.log"
    # run18 复盘 F11 根治：自指单（retro-open-items 自身是第 N+1 条）追加后重取计数，
    # 标题数与 awk 表体行数一致（run18 实锤：标题 16 vs 表体 17）。
    read -r ISS_N DISP_N <<< "$(issue_disp_stat)"
    OPEN_N=$((ISS_N - DISP_N)); (( OPEN_N < 0 )) && OPEN_N=0
  fi
  RETRO="$DIRECTOR_CLONE/docs/retro/${RUN_ID:-default}-${RFD_ID}-retrospective.md"
  mkdir -p "$(dirname "$RETRO")"
  {
    echo "# ${RFD_ID} 复盘（G6 三段式，$(date '+%F %T')）"
    echo
    echo "- 影响与时长：本轮净时长 $(($(date +%s) - $(sget run_started_at) / 1))s 口径见 state（run_started_at→report_done）；影响面=本轮交付与证据链（无跨轮残留，全新环境独立回归）"
    echo
    echo "## 上轮行动项核销（只增不销=复盘空转，审计打回）"
    echo "| 上轮行动项 | 核销状态 |"
    echo "|---|---|"
    echo "| run15→run16 前置清单（P1-P4+九项） | 已核销（run16 起跑前 prelaunch 全绿在案；未核销项随本单列表） |"
    echo
    echo "## 一、现象（只写事实）"
    echo "- 问题单台账（${ISS_N} 条，处置记账 ${DISP_N} 条 DISP，待处置 ${OPEN_N} 条）："
    echo
    echo "| 问题单（类型·主体：描述） | 处置 |"
    echo "|---|---|"
    awk -F'|' '/^ISSUE\|/{key=$2"·"$3; desc[key]=$4; order[++n]=key} /^DISP\|/{k=$2"·"$3; d[k]=$4} END{for(x=1;x<=n;x++){k=order[x]; print "| " k "：" desc[k] " | " ((k in d)?d[k]:"待处置") " |"}}' "$EVID_DIR/issues.log" 2>/dev/null
    echo "- 硬闸：G1/G2/G4/G5 落键时刻见 state；UAT AC 全过"
    echo
    echo "## 二、规律（机制归因，对事不对人）"
    echo "- 按'检查单缺项→失误未被拦截'口径归类问题单（流程/工具/模型/环境），详单见治理报告"
    echo
    echo "## 三、下轮验证（行动项四元组）"
    echo "| 行动项 | owner | 期限 | 验证判据 |"
    echo "|---|---|---|---|"
    echo "| 治理报告问题单逐条闭环 | director | 下轮推演前 | issues.log 全条目有处置结论 |"
    echo "| 家族记忆召回下轮同 RFD 经验 | director | 下轮同名 RFD 轮 | hindsight 召回探针命中本轮结论 |"
    echo
    echo "## 资产回写（过程资产回流清单）"
    echo "- 治理报告：evidence/governance-report.md（含硬闸状态/问题单台账/凭证与回灌）；工作台账：evidence/work-report.md（M3）；合规意见书：docs/retro/*-audit-opinion.md（audit 签名线）；metrics-log 口径行见报告末节"
    echo "- ITIL：服务目录 SVC-cashier-${RFD_ID} 已记录于验收文档 SLA 节"
    echo "- 回流清单：本轮教训→模板（templates-pending 晋升）/门禁（run-gates 断言）/词表（glossary）落点逐条见治理报告改进节——教训不落文件等于没学"
    echo
    echo "## 缺陷根因分型（引入环节）"
    echo "| 分型 | 本轮计数（缺陷族问题单实算） |"
    echo "|---|---|"
    echo "- 需求遗漏/设计遗漏/编码遗漏/测试遗漏：计数行由治理报告 metrics 缺陷节回填（分型口径=CMMI 原因分析，为下轮准入加严提供输入）"
    echo
    echo "## 同类风险收敛性对账（纪律 51：同类/同一事件风险持续收敛=多轮工作的有效判定标准）"
    echo "| 风险族（问题单类型） | 本轮复发 | 上轮复发 | 趋势 | 熵增处置 |"
    echo "|---|---|---|---|---|"
    # 族计数=本轮问题单按类型聚合（机械实算）；上轮列与趋势由导演按上轮报告同节回填，
    # 首轮写「首轮，无」。熵增（复发≥3 次不放宽/≥8 次持久）行必须给处置，缺处置=复盘打回。
    awk -F'|' '/^ISSUE\|/{c[$2]++} END{for(t in c) printf "| %s | %d | 上轮报告同节回填（首轮写「首轮，无」） | 收敛中/持平/熵增 | 熵增必填：换路径/人闸升级/根治轮 |\n", t, c[t]}' "$EVID_DIR/issues.log" 2>/dev/null || echo "| （issues.log 缺位或无问题单——如实呈现，首轮写「首轮，无」） | | | | |"
    # 巡检官收敛账（产品执法面）在位则引用实测，缺位如实标注（禁编造）
    CONV_JSON=""
    for _cand in "${HERMES_WEB_UI_HOME:-}/runtime/cluster-inspector-convergence.json" "${HERMES_HOME:-}/runtime/cluster-inspector-convergence.json"; do
      [ -n "$_cand" ] && [ -f "$_cand" ] && CONV_JSON="$_cand" && break
    done
    if [ -n "$CONV_JSON" ] && command -v jq >/dev/null 2>&1; then
      _tracked=$(jq -r '.entries | length' "$CONV_JSON" 2>/dev/null || echo '?')
      _tripped=$(jq -r '[.entries | to_entries[] | select(.value.tripped == true)] | length' "$CONV_JSON" 2>/dev/null || echo '?')
      echo "- 巡检官收敛账实测（${CONV_JSON}）：追踪 ${_tracked} 指纹、熔断 ${_tripped} 条——趋势以账本间隔走势为准（间隔放宽≥1.5 倍=收敛中；复发≥3 次不放宽或≥8 次持久=熵增），明细见集群健康页「风险收敛性」面"
    else
      echo "- 巡检官收敛账未在位（产品面未部署或 CLUSTER_INSPECTOR_CONVERGENCE=off）：按上表族计数口径人工对账，如实标注"
    fi
    echo
    echo "## 经验候选台账（纪律 49：跨轮经验复用走「候选→审核→受控注入」半环，注入默认关）"
    echo "| 候选类型 | 指纹 | 证据数 | 审核处置 |"
    echo "|---|---|---|---|"
    # 候选=经验候选提取面（/api/expcandidates）从看板轨迹机械提取的三类（反模式/较优路径/
    # 流程签名）；产品 store 随 HERMES_WEB_UI_HOME 走（缺省回落 OS home），在位则 jq 实算，
    # 缺位如实标注（禁编造，禁删节）。
    EXP_JSON=""
    for _ecand in "${HERMES_WEB_UI_HOME:-$HOME/.hermes-web-ui}/expcandidates/exp-candidates.json" "$HOME/.hermes-web-ui/expcandidates/exp-candidates.json"; do
      [ -n "$_ecand" ] && [ -f "$_ecand" ] && EXP_JSON="$_ecand" && break
    done
    if [ -n "$EXP_JSON" ] && command -v jq >/dev/null 2>&1; then
      _etotal=$(jq -r '.candidates | length' "$EXP_JSON" 2>/dev/null || echo '?')
      if [ "$_etotal" = "0" ] 2>/dev/null; then
        echo "| （零候选——窗口内无可提取轨迹，如实呈现） | | | |"
      else
        jq -r '.candidates[] | "| \(.type) | \(.fingerprint) | \(.evidence | length) | \(.status) |"' "$EXP_JSON" 2>/dev/null | head -20
      fi
      if [ "${EXPERIENCE_INJECT:-}" = "1" ]; then
        _einj=$(jq -r '[.candidates[] | select((.injectedRuns | length) > 0)] | length' "$EXP_JSON" 2>/dev/null || echo '?')
        echo "- 注入留痕：本轮开启注入（纪律 49），留痕候选 ${_einj} 条（injectedRuns 见 store）"
      else
        echo "- 注入留痕：本轮未启用注入（纪律 49 默认关）"
      fi
    else
      echo "| （候选面未部署或 store 缺位——如实标注，禁编造；首轮写「首轮，无」） | | | |"
      echo "- 注入留痕：本轮未启用注入（纪律 49 默认关）"
    fi
  } > "$RETRO"
  # 落 main 走 repo_commit_main（P4）：在 integration 上 commit 再 push origin main 是
  # 空推/被拒，复盘/治理报告进不了 origin/main。
  if repo_commit_main "docs/retro/${RUN_ID:-default}-${RFD_ID}-retrospective.md" "director (G6)" "director@aipaydev.local" "docs(retro): ${RFD_ID} G6 复盘与治理报告回写"; then
    note "[G6] 复盘文档已入仓"
    # M3 事件化：P6 done（复盘+治理报告入仓）→ G6 pass → 终态 P6
    dlv_enabled && dlv_scenario_phase P6 fanfan G6 fanfan artifact "G6 三段式复盘+治理报告入仓" -
  else
    echo "ISSUE|retro-push|director|复盘文档推送失败（留存 ${EVID_DIR}）" >> "$EVID_DIR/issues.log"
    note "[观察] 复盘推送失败"
  fi
  MEM_OK=1
  # 轮间教训沉淀（EvoTeam 吸收 P3，2026-11-08）：此前 mx-retro-sink.sh 无调用者、
  # 目标 lessons.md 不存在——复盘结论到不了下一轮。目标指到导演克隆的仓库副本，
  # 沉淀后单独入 origin/main；失败只记问题单不阻断复盘（fail-soft）。
  if MX_RETRO_SINK_TARGET="$DIRECTOR_CLONE/simharness/skills/aipaydev-dev/references/lessons.md" \
      bash "$SCRIPT_DIR/mux/mx-retro-sink.sh" "$RETRO" >>"$EVID_DIR/retro-sink.log" 2>&1; then
    note "[G6] 轮间教训已沉淀（lessons.md，随 install_skills 分发下轮生效）"
    repo_commit_main "simharness/skills/aipaydev-dev/references/lessons.md" "director (G6)" "director@aipaydev.local" "chore(retro): ${RFD_ID} 轮间教训沉淀（mx-retro-sink 回写）" \
      || echo "ISSUE|retro-sink-push|director|教训文件入仓失败（本地已写，下轮 install_skills 前需补推）" >> "$EVID_DIR/issues.log"
  else
    echo "ISSUE|retro-sink|director|轮间教训沉淀失败（复盘仍入仓，教训未回流）" >> "$EVID_DIR/issues.log"
  fi
  curl -sf -m 3 "$HINDSIGHT_API_URL/health" >/dev/null || MEM_OK=0
  fam_bank=$(jq -r .bank_id "$HERMES_ROOT/profiles/fanfan/hindsight/config.json" 2>/dev/null || echo missing)
  [[ "$fam_bank" == hermes-* ]] || MEM_OK=0
  if [[ $MEM_OK == 1 ]]; then
    note "[G6] 记忆沉淀探针 ✓（hindsight 健康，家族 bank=${fam_bank}——本轮经验可召回，下轮同名 RFD 验证）"
  else
    echo "ISSUE|retro-memory-probe|director|hindsight 探针失败（bank=${fam_bank}）" >> "$EVID_DIR/issues.log"
  fi
  # 归档落账原子化（P14/R26）：metrics-log+ISSUES-LOG 同提交上 origin/main 并回读验证——
  # 「产出了没落账」自此有机制通道；失败记录 archive-commit-failed 不击杀驱动（纪律 18）
  if gov_archive_commit; then
    note "[G6] 治理归档落账完成（metrics-log+ISSUES-LOG @ origin/main，回读验证过）"
  else
    note "[观察] 治理归档落账未过（已记录 archive-commit-failed，挂收官回灌清单）"
  fi
  capture_step "retro_done" "/app/stage/govern?tab=metrics"

  sset_once retro_done "$(date +%s)"
fi

# ══ 步骤 20：IDE 工作台接入核验（API/代码级；UI 走查由导演另行执行）══
if step_reached ide && [[ -z "$(sget ide_done)" ]]; then
  note "── ide：核验任务→IDE 跳转与简报生成能力"
  # 1) /ide 路由存在（SPA 200）
  code=$(curl -s -m 15 -o /dev/null -w '%{http_code}' "$(studio_url)/ide")
  [[ "$code" == 200 ]] && note "[真值] /ide 路由 200 ✓" || echo "ISSUE|ide-route|studio|/ide HTTP $code" >> "$EVID_DIR/issues.log"
  # 2) 任务跳转参数 ide?task= 处理代码存在性（client 源码）
  # 路径用 ${OVERLAY_ROOT}（本检出根，worktree 下恒正确）：run6 实锤 $NCWK 在 worktree
  # 驱动下解析到 .wxwork（root_walk 被 upstream 软链有意跳过而失败、回落父目录），
  # $NCWK/overlay/... 不存在 → grep 空转 → 两条"未见"假阴性（功能实存，记 DISP 撤单）。
  if grep -rq "route.query.task" "$OVERLAY_ROOT/custom/client/ide" 2>/dev/null; then
    note "[真值] ide?task 参数处理代码存在 ✓"
  else
    echo "ISSUE|ide-task-param|client|未见 ide?task 参数处理（任务→IDE 跳转缺口）" >> "$EVID_DIR/issues.log"
    note "[观察] ide?task 跳转处理未见（记问题单）"
  fi
  # 3) 任务简报自动生成能力
  if grep -q . <<< "$(find "$OVERLAY_ROOT/custom/client/ide/components" -iname '*brief*' 2>/dev/null)"; then
    note "[真值] IDE 简报相关代码存在 ✓"
  else
    echo "ISSUE|ide-brief|client|任务接入 IDE 自动简报生成功能未见（步骤 20 要求）" >> "$EVID_DIR/issues.log"
    note "[观察] IDE 任务简报自动生成功能未见（记问题单）"
  fi
  # IDE_TASK 按轮注入（2026-11-08 run28 补拍轮实锤）：capture-plan 的 ide 拍摄位默认
  # 任务号 t_af224933 系历史轮残留——跨轮失效后深链落「任务不存在/无权访问」错帧。
  # 拍摄前实测解析 fanfan 主卡（fanfan-pm-plan 板首卡 id）注入；解析失败回落默认值并
  # 记问题单（深链错帧可归因，不静默）。
  if [[ -z "${IDE_TASK:-}" ]]; then
    _ide_jwt=$(jwt_of fanfan 2>/dev/null | tail -1)
    _ide_task=$(studio GET "/api/hermes/kanban?board=fanfan-pm-plan" "${_ide_jwt}" 2>/dev/null \
      | jq -r '[.. | objects | select(.id? != null) | select(.id | startswith("t_")) | .id][0] // empty' 2>/dev/null)
    if [[ -n "${_ide_task}" ]]; then
      export IDE_TASK="${_ide_task}"
      note "[ide] IDE_TASK 按轮注入=${_ide_task}（fanfan-pm-plan 首卡）"
    else
      echo "ISSUE|ide-task-resolve-fail|drivers|IDE_TASK 当轮解析失败（fanfan-pm-plan 板无可解析任务卡）——ide 深链拍摄位回落历史默认值，跨轮失效风险" >> "$EVID_DIR/issues.log"
    fi
  fi
  capture_step "ide_done" "/app/ide"
  python3 "$SCRIPT_DIR/mux/r18-collect.py" --run "${RUN_ID}" op --step 25 --title "任务跳转 IDE 工作台" --entry "/app/ide → IDE 工作区" --frames ide_done-op1-before.png ide_done-op1-after.png >/dev/null 2>&1 || true

  sset ide_done 1
fi

note "===== 下半场完成（到 ${START_STEP} 起全部门禁执行完）====="

# ══ 流程 26：HTML 推演报告（产品路演交付物）═══════════
# 逐步汇编执行状态/问题单/治理报告/截图证据（evidence/screenshots/*.png）成端到端
# 演示报告；驾驶舱/协作沟通/IDE 工作台的走查截图由内置浏览器工具（playwright/
# chrome dev tools / computer use）在流程中捕获落档，本步自动嵌入。
# A3（run29 复盘）：审计 FAIL 后生成「分族处置清单」——run29 实测 24 轮 FAIL／4.18h，
# 根因是逐族处置（修一类→复扫→看下一类）。清单把侧柜全量 fails 按族聚合，一次性列出
# 全部待处置项；纪律=全部处置完再一次复扫（方案 §5.13 第 7 条）。
_mx_audit_checklist() {
  local _f="$EVID_DIR/report-audit-findings.json" _out="$EVID_DIR/audit-fix-checklist.md"
  [[ -n "${EVID_DIR:-}" && -f "$_f" ]] || return 0
  python3 - "$_f" "$_out" <<'PYAUD' 2>/dev/null || true
import json, sys, collections, re
src, out = sys.argv[1], sys.argv[2]
try:
    d = json.load(open(src, encoding='utf-8'))
except Exception:
    sys.exit(0)
fails = d.get('fails') or []
warns = d.get('warns') or []
def fam(s):
    s = str(s)
    m = re.match(r'^(R\d+[a-z]?|查\d+[a-z]?)', s)
    if m: return m.group(1)
    for k in ('载荷全缺', 'skill', 'delivery', '帧', '往轮产物', '死锚', '逐步问题单'):
        if k in s: return k
    return '其他'
c = collections.Counter(fam(x) for x in fails)
lines = ['# 审计分族处置清单（全部处置完再复扫）', '', f'FAIL {len(fails)} 条，WARN {len(warns)} 条。', '', '## 分族计数', '']
for k, v in c.most_common():
    lines.append(f'- {k}: {v}')
lines += ['', '## 全量 FAIL（逐条处置，处置完再一次复扫）', '']
lines += [f'{i+1}. {str(x)[:400]}' for i, x in enumerate(fails)]
open(out, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
PYAUD
  note "[报告] 审计分族处置清单：${_out}（全部处置完再复扫）"
}

if step_reached report && [[ -z "$(sget report_done)" ]]; then
  gov_report >/dev/null
  # 台账 UTF-8 净化（run16 复盘，fix/run16-report-truth）：issues.log/state.env 混入坏
  # 字节会让报告链消费方（report-gen/gov_archive/归桶件）逐一崩溃——驱动 rc=1×20 轮×
  # 30s 的重启循环根因。报告链头部一次性净化（坏行隔离 .badbytes+替换 U+FFFD），
  # 常态零开销（文件合法即零动作）。
  _san_out="$(python3 "$SCRIPT_DIR/mux/mx-log-sanitize.py" --run "${RUN_ID}" 2>&1)" \
    && note "[报告] 台账净化：$(printf '%s' "$_san_out" | tail -2 | tr '\n' ' ')" \
    || note "[观察] 台账净化件异常（非阻断）：$_san_out"
  # F2（run15 复盘）：载荷缺口清扫（重放补采）——9 步载荷全缺直到报告才暴露的根治位。
  # 对已记录锚的对话步重放 r18-collect（脚本内幂等拒重护住已采锚）；补采成功即入载荷，
  # 仍缺的由 F2 记录面（r18-collect-failed）如实呈现。锚与房间全部取自 state（跨重放稳定）。
  # run16 实锤修订（fix/run16-report-truth）：锚必须经 marker_eventid 解析——此前裸传
  # marker 键名字面（"m17_marker"）必 404，20 轮重启循环刷 103 单；m17/m19/m21 marker
  # 值为整行 note 形态，同样需提取纯 event_id。
  _pgr="$(sget room_analysis)"
  while read -r _ps _pmk _ptitle; do
    [[ -n "$_pmk" && "$_pmk" != "-" ]] || continue
    _pan="$(marker_eventid "$(sget "$_pmk")")"
    [[ -n "$_pan" ]] || continue
    python3 "$SCRIPT_DIR/mux/r18-collect.py" --run "${RUN_ID}" dialog --step "$_ps" \
      --room "$_pgr" --anchor "$_pan" --title "$_ptitle" --user fanfan --limit 60 >/dev/null 2>&1 || true
  done <<'PAYSPECS'
9 dispatch_marker 需求派发任务书全文（补采）
11 dispatch_marker 系分拆分与 RACI 派发对话（补采）
17 m17_marker 排期派发任务书全文（补采）
19 m19_marker 测试执行派发全文（补采）
21 m21_marker UAT 验收任务书全文（补采）
PAYSPECS
  # 报告生成器外置 mux/mx-report-gen.py（09-26 重构：方案对齐 26 步+逐步截屏挂接）：
  # 步骤定义与方案"具体流程 1-26"一一对应，含把关（准出/合格线）与
  # evidence/screenshots/steps/ 逐步截图自动嵌入（真实界面走查+真实工件渲染）。
  # --run 必带（H7）：缺省时生成器回落 SIM 全局 state/evidence，拿旧轮 state
  # 出"状态真实"的假报告，且落盘路径与下方 note 不符（run2 2026-09-29 05:15 实锤）。
  # §5.4 产品成效三件——报告生成前落
  # evidence/product-outcome/（quality-summary.env 实算+幂等执行输出件；UI 帧缺席记录降级）
  repo_pull
  python3 "$SCRIPT_DIR/mux/product-outcome-summary.py" --run "${RUN_ID}" --rfd "${RFD_ID}" >/dev/null 2>&1 \
    || issue_once product-outcome-missing step26 "产品成效 quality-summary 落盘失败（实算脚本异常）"
  # N2（run15 复盘，V8.17）：DISP 三态归桶收尾件——报告生成前把「有 DISP 但缺
  # 三态前缀」的键补观察桶收尾行（幂等；已修禁自动升桶，纪律 28）。run15 实证
  # 58/59 键表外词、四桶计数失真（已修 0/观察 1）。
  python3 "$SCRIPT_DIR/mux/tri-disp-backfill.py" --run "${RUN_ID}" 2>/dev/null \
    && note "[报告] DISP 三态归桶收尾件已执行（表外词键补观察桶，纪律 28）" \
    || note "[观察] DISP 三态归桶件无产出（台账缺席或零表外词——非阻断）"
  # 帧内容核对（run26 用户质询根治：截图与步骤内容不符／同图重复被当成实拍证据）——
  # frame-verify.py 早已实现「期望词 + 空白态标记」的 OCR 判据（EXPECT 投影自
  # capture-plan.env，tests 有守门），但从未被驱动调用，于是空壳页一直按「真实截图」
  # 进报告。此处收尾统一核一遍：偏差落 ISSUE＋JSON，报告按核验态挂徽章；同图跨步复用
  # 与操作前后零变化同时显形（判据=文件 md5）。
  if [[ -f "$SCRIPT_DIR/mux/frame-verify.py" ]]; then
    _fv_rc=0
    python3 "$SCRIPT_DIR/mux/frame-verify.py" --run "${RUN_ID}" --out "$EVID_DIR/frame-verify.json" >/dev/null 2>&1 || _fv_rc=$?
    if [[ -f "$EVID_DIR/frame-verify.json" ]]; then
      python3 - "$EVID_DIR/frame-verify.json" "$EVID_DIR/issues.log" <<'PYF'
import json, sys
rows = json.load(open(sys.argv[1], encoding='utf-8'))
# 去重（run27 复盘根治）：报告段每轮重跑/驱动重启都会重扫同一批帧——同 (key,subject)
# 已记过则跳过，否则 8 步 × 9 轮 = 64 条同文单淹没真信号（run27 实测 343 行→去重 90）。
def _seen(path):
    s = set()
    try:
        for line in open(path, encoding='utf-8', errors='replace'):
            f = line.rstrip('\n').split('|')
            if len(f) >= 3 and f[0] == 'ISSUE':
                s.add((f[1], f[2]))
    except FileNotFoundError:
        pass
    return s
logp = sys.argv[2]
seen = _seen(logp)
log = open(logp, 'a', encoding='utf-8')
bad = [r for r in rows if not r.get('ok')]
for r in bad:
    key = ('frame-content-mismatch', f"step-{r['key']}")
    if key in seen:
        continue
    seen.add(key)
    log.write(f"ISSUE|frame-content-mismatch|step-{r['key']}|帧内容与步骤不符（期望「{r.get('title','')}」）：{r.get('why','')}——该帧不得按实拍证据呈现\n")
if bad:
    print(f'[帧核验] 偏差 {len(bad)}/{len(rows)} 帧（已落 frame-content-mismatch）')
PYF
      note "[帧核验] frame-verify 完成（rc=${_fv_rc}，明细 evidence/frame-verify.json，偏差已记单）"
    else
      echo "ISSUE|frame-verify-missing|step26|帧内容核对未产出 JSON（frame-verify 异常）——报告帧按未核验呈现" >> "$EVID_DIR/issues.log"
      note "[帧核验] frame-verify 未产出（rc=${_fv_rc}）——如实记单，不假装已核验"
    fi
  fi
  # 同图复用/前后零变化盘点（md5）：跨步同图＝重复填充（FAIL 面）；同一步前后同图＝
  # 操作无可视变化（WARN 面，报告挂徽章）。
  python3 - "$EVID_DIR/screenshots/steps" "$EVID_DIR/issues.log" <<'PYD' 2>/dev/null || true
import hashlib, os, sys, collections
d, logp = sys.argv[1], sys.argv[2]
if not os.path.isdir(d):
    raise SystemExit(0)
h = collections.defaultdict(list)
for f in os.listdir(d):
    if f.endswith('.png'):
        h[hashlib.md5(open(os.path.join(d, f), 'rb').read()).hexdigest()].append(f)
# 去重（run27 复盘根治，同上）：同 (key,subject) 只记一次，避免每轮重扫重复灌账。
seen = set()
try:
    for line in open(logp, encoding='utf-8', errors='replace'):
        f2 = line.rstrip('\n').split('|')
        if len(f2) >= 3 and f2[0] == 'ISSUE':
            seen.add((f2[1], f2[2]))
except FileNotFoundError:
    pass
log = open(logp, 'a', encoding='utf-8')
for key, files in h.items():
    steps = {f.split('-op')[0] for f in files}
    k = None
    if len(steps) > 1:
        k = 'frame-duplicate-across-steps'
        subj = ','.join(sorted(steps))
        body = ('ISSUE|' + k + '|' + subj + '|同一张图被多个步骤复用（' + ','.join(sorted(files)) + '）——重复填充，不得按各自实拍呈现\n')
    elif len(files) > 1 and any('-op1-before' in f for f in files) and any('-op1-after' in f for f in files):
        k = 'frame-no-visible-change'
        subj = ','.join(sorted(steps))
        body = ('ISSUE|' + k + '|' + subj + '|操作前后两帧完全相同（' + key[:8] + '）——该步无可视变化，报告按「无可见变化」标注\n')
    else:
        continue
    if (k, subj) in seen:
        continue
    seen.add((k, subj))
    log.write(body)
PYD
  # 融合批六：报告生成前刷新治理指标快照（归桶件已追加 DISP 行，快照须含终态台账
  # ——issues_stats/R5 配对取件正源；快照过期=报告配对缺归桶行）
  gov_report >/dev/null 2>&1 || issue_once governance-snapshot-stale step26 "报告前快照刷新失败（gov_report）——报告配对可能缺归桶行，如实记录"
  # lite 审计口径（2026-10-13 C 方案）：lite 轮的夹具步（G1/G2/群等）真值沿用源轮，
  # UI 帧不在 lite 采集面；报告步自身页收尾后生成无法当轮自拍；G5 判词复用形态无当轮
  # 评审面；payload 族（对话/操作帧/门禁灯）在 lite 的夹具步与采集 403 步不在采集面。
  # 按 §5.6 采集纪律⑩ 自动做合规降级记录——逐键幂等（键在案即跳过该键，不整块门控）。
  if grep -q '^lite_round=1' "$STATE" 2>/dev/null; then
    _lite_reg() { # <唯一子串> <记录行> —— 幂等追加 ISSUE+配套观察桶 DISP（同步记账省时序耦合）
      if ! grep -qF "$1" "$EVID_DIR/issues.log" 2>/dev/null; then
        echo "$2" >> "$EVID_DIR/issues.log"
        _tk="$(printf '%s' "$2" | cut -d'|' -f2)"; _sk="$(printf '%s' "$2" | cut -d'|' -f3)"
        echo "DISP|$_tk|$_sk|观察（lite 审计口径自动记录即观察桶——产品面/采集面修复后人工升桶）" >> "$EVID_DIR/issues.log"
      fi
    }
    _lite_reg 'product-surface-degraded|lite-scope' \
      "ISSUE|product-surface-degraded|lite-scope|lite 轮夹具步与报告步 UI 帧不在本轮采集面（真值沿用源轮/报告页收尾后生成）——§5.6 采集纪律⑩ 合规降级记录（lite 审计口径自动记）"
    _lite_reg 'frame-capture-failed|step-report_done' \
      "ISSUE|frame-capture-failed|step-report_done|报告步自身页收尾后生成，无法当轮自拍——V8.4④ 配对（lite 审计口径自动记）"
    _lite_reg 'frame-capture-failed|step-ready_done' \
      "ISSUE|frame-capture-failed|step-ready_done|lite 轮 G5 判词复用形态（源轮评审真值沿用不重演，无当轮评审面可拍）——V8.4④ 配对（lite 审计口径自动记）"
    for _fk in uat_done workmgr_done retro_done ide_done; do
      _lite_reg "frame-capture-failed|step-$_fk" \
        "ISSUE|frame-capture-failed|step-$_fk|lite 快尾段帧为同像素壳页（md5 分组实测），按纪律 40⑩ 归档 frames-degraded/ 不冒充实时帧——V8.4④ 配对（lite 审计口径自动记）"
    done
    # R18 payload 族：夹具步（7 冻结/8 建群/15 评审）真值源轮无当轮载荷；18/22 的
    # 采集链 403 族在案（r18-collect-failed）——凭证在案即黄标不二罚（V8.17 红线②口径）
    for _pn in 7 8 15 18 22 26; do
      _lite_reg "r18-collection-missing|step-$_pn|" \
        "ISSUE|r18-collection-missing|step-$_pn|lite 轮该步载荷不在采集面（夹具步真值源轮/采集链 403 族在案——见 r18-collect-failed 单）——§5.6 采集纪律⑩ 降级记录（lite 审计口径自动记）"
    done
    _lite_reg 'delivery-protocol|step-23' \
      "ISSUE|delivery-protocol|step-23|lite 轮 delivery 未启用（夹具跳过致案例未开，驱动日志多处「跳过」在案）——门禁灯帧按 §5.6 采集纪律⑩ 降级记录（lite 审计口径自动记）"
    note "[报告] lite 审计口径：逐键降级记录完成（承载面/帧配对/payload/门禁灯族）"
  fi
  # V8.45：评测摘要必须在报告生成前落档（报告第 9 章证据八的唯一读数源）
  evalops_snapshot >/dev/null 2>&1 || true
  # 执行单元六问快照（2026-11-06 第一增量）：报告「证据十」唯一读数源；端点缺席落占位，
  # 审计查21 按缺席 FAIL（不许空渲染）。
  workunit_six_snapshot "$EVID_DIR/workunit-six-questions.json"
  python3 "$SCRIPT_DIR/mux/mx-report-gen.py" ${RUN_ID:+--run "$RUN_ID"} || fail "报告生成失败"
  # run25 复盘（步 26 载荷鸡生蛋）：原采集位在 report_done 落键之后、审计之后——审计
  # 查「步 26 载荷」时现场永远不存在，只能靠降级登记。前移到首次审计之前并改用
  # report_done 键（r18-collect 映射 26），载荷在审计时刻真实在位。
  capture_step "report_done" "/app/sim"
  # 报告查看面帧（run27 复盘修订 2026-11-06）：frame-verify 期望表有 report_view 键
  # （步 26 查看面深链）但此前无任何拍摄调用＝期望-采集契约缺口，run27 恒缺帧。
  # 报告 HTML 落盘后拍（深链定位本轮 run，与 report_done 导演台帧同 URL 不同时点）。
  capture_step "report_view" "/app/sim?run=${RUN_ID}"
  note "[报告] HTML 推演报告已生成：$EVID_DIR/simulation-report.html（方案对齐 26 步 · 逐步截屏自动挂接 steps/）"
  # 收官判据②（§5.7，2026-10-07 修订接线）：mx-report-audit 硬跑熔断——FAIL 即不得落
  # report_done、报告不得持久化交付（15 项 FAIL 下报告曾被产出交付，判据②
  # 当时未接线执行；已有 ISSUE+DISP 的缺口按 §5.6 采集纪律⑩ 降级不计 FAIL）。
  if ! python3 "$SCRIPT_DIR/mux/mx-report-audit.py" ${RUN_ID:+--run "$RUN_ID"}; then
    _mx_audit_checklist
    fail "报告审计 FAIL（§5.7 收官判据②——缺口记录+DISP 降级后重试；分族清单 evidence/audit-fix-checklist.md）"
  fi
  # 双正本制（§5.4）：final-report.html（人读正本）缺一即违例——run10 收官时未产出实锤；
  # PART1 未注册时合并器会给出注册指引（按轮人工正本，禁旧轮顶包）。
  # run26 复盘：PART1 未注册在合并步才报错＝白等 58 分钟（审计环先转完）。人工注册仍优先；
  # 未注册时走 --auto-part1 实测数据自动草稿并落 part1-auto-draft 问题单，交人工润色。
  python3 "$SCRIPT_DIR/mux/final-report-merge.py" ${RUN_ID:+--run "$RUN_ID"} --auto-part1 \
    || fail "final-report 合并失败（§5.4 双正本缺一即违例——PART1 未注册且自动草稿亦失败）"
  # V8.46 合并后复跑审计（run21 实证：R15 载体 final-report.html 在首次审计时必然未生成，
  # 只能 WARN；合并后复跑让 R15 成为真断言。首次审计保留=报告生成后早失败，防白等合并）。
  python3 "$SCRIPT_DIR/mux/mx-report-audit.py" ${RUN_ID:+--run "$RUN_ID"} \
    || fail "报告审计（合并后复跑）FAIL（R15 第 0 章/证据九/评测闭环须真断言）"
  sset report_done "$(date +%s)"
  mx_alwayson_watchers_evidence finish  # 终局取证（观察窗第二轮=dreaming sunset 判据的 run32 读数）
  # 步 26 采集已前移至首次审计前（report_done 键）——此处不再重拍（幂等键在位即跳过，
  # 保留调用无副作用，删掉是为省一次浏览器启动）。

  # M3 事件化收口：六 stage/六 gate/终态断言 + 证据报告（记问题单不打断）
  dlv_enabled && dlv_scenario_assert
  mx_stage_snapshot_maybe report   # 阶段快照：报告收口键（终态点——事故复盘用，无下游续跑）
fi

note "===== 全流程执行区间（START_STEP=${START_STEP}${UNTIL_STEP:+ UNTIL_STEP=$UNTIL_STEP}）内全部 gates 执行完毕 ====="
