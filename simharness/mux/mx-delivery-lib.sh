#!/bin/bash
# mx-delivery-lib.sh — delivery 协议 v2 的 harness 面（M3，分布式设计 §5/§10）：
# 建案例房 / 发 case-state+stage/gate 消息事件 / 读回事件做断言。
# 事件 JSON 一律经 delivery-event.mjs 构造（合同由 vitest
# delivery-harness-contract.test.ts 钉死）；REST 直连限 sim harness（白名单
# raci-rest-guard.test.ts 的 HARNESS_REST_WHITELIST 收录本目录）。
# 事件类型字符串唯一源=客户端 delivery-protocol.ts；本 lib 只经 state/msg 类型
# 字面量拼 URL，字面量漂移由合同测试间接覆盖（构造器过解析器即含类型约定）。
# 依赖 sset/sget（mx-scenario-lib）：场景脚本已按序 source；独立使用（驱动/冒烟）
# 时自查补挂，勿依赖调用方顺序。

DLV_CASE_TYPE="com.swarmstudio.delivery.case"
DLV_STAGE_TYPE="com.swarmstudio.delivery.stage"
DLV_GATE_TYPE="com.swarmstudio.delivery.gate"

command -v sget >/dev/null 2>&1 || source "$MX_SCRIPT_DIR/mx-scenario-lib.sh"

dlv_event() { # <kind> [args...] → JSON（构造器出口，缺参大声失败）
  node "$(dirname "${BASH_SOURCE[0]}")/delivery-event.mjs" "$@"
}

dlv_room() { # <owner> <caseId> <title> → room_id（案例房；创建者即 owner 得 PL50）
  local tok rid
  tok=$(load_token "$1")
  rid=$(mx "$tok" POST createRoom "$(jq -n --arg n "delivery-$2-$3" \
    '{name:$n, preset:"private_chat", is_direct:false}')" | jq -r '.room_id')
  [[ "$rid" == '!'* ]] || fail "delivery 案例房创建失败: $rid"
  echo "$rid"
}

dlv_invite() { # <owner> <room> <mxid...>（首版漏 load_token 把用户名当 token 发，401 被吞——修复）
  local tok room m
  tok=$(load_token "$1"); room="$2"; shift 2
  for m in "$@"; do mx "$tok" POST "rooms/$room/invite" "{\"user_id\":\"$m\"}" >/dev/null; done
}

# 限流兜底（2026-10-06 实锤：14 人×双身份邀请风暴下 Synapse 限流，dlv_invite 的
# >/dev/null 与 mx_join 无检错把尾部账号静默吞掉——28 账号仅 16 在房）。邀请与
# 入房都带退避重试，循环后按人头核验，缺员记单不静默。
dlv_invite_retry() { # <owner> <room> <mxid>
  local tok; tok=$(load_token "$1")
  local i out
  for i in 1 2 3 4; do
    out=$(mx "$tok" POST "rooms/$2/invite" "{\"user_id\":\"$3\"}" 2>/dev/null)
    [[ -n "$out" && "$out" != *'"errcode"'* ]] && return 0
    sleep 1
  done
  return 1
}

dlv_join_retry() { # <tokenUser> <room>（实现委托 mx-lib 通用件 mx_join_retry）
  mx_join_retry "$(load_token "$1")" "$2"
}

dlv_joined() { # <who> <room> → 已 join 的 mxid 列表（newline 分隔）
  mx "$(load_token "$1")" GET "rooms/$2/joined_members" | jq -r '.joined | keys[]'
}

dlv_case_state() { # <owner> <room> <caseId> <json>（state key=caseId，覆盖写=阶段推进）
  mx "$(load_token "$1")" PUT "rooms/$2/state/$DLV_CASE_TYPE/$3" "$4" >/dev/null
}

DLV_TXN_SEQ="${DLV_TXN_SEQ:-0}"
dlv_msg() { # <who> <room> <type> <json>
  # txn=Matrix 幂等键：同 id 重发会被去重吞消息。date +%s%N 在老 BSD date 上
  # %N 是字面量（同秒同 pid 必撞）；再叠进程内自增序号+随机兜底，任何平台唯一。
  DLV_TXN_SEQ=$((DLV_TXN_SEQ+1))
  local txn="dlv-$$-${DLV_TXN_SEQ}-$(date +%s%N 2>/dev/null || date +%s)-$RANDOM"
  mx "$(load_token "$1")" PUT "rooms/$2/send/$3/$txn" "$4" >/dev/null
}

dlv_stage() { # <who> <room> <caseId> <stage> <worker-account> <outcome> <artifactRef|-> [extra...]
  local who="$1" room="$2" cid="$3" st="$4" acc="$5" out="$6" ref="$7"; shift 7
  local args=(stage --case-id "$cid" --stage "$st" --worker-account "$acc" --outcome "$out" --reported-by "$who")
  [[ "$ref" != "-" ]] && args+=(--artifact-ref "$ref")
  dlv_msg "$who" "$room" "$DLV_STAGE_TYPE" "$(dlv_event "${args[@]}" "$@")"
}

dlv_gate_try() { # <gate> <verdict> <summary> [who]——六闸事件化安全包装（run25 复盘）
  # run25 实锤（M3 断言：缺 pass 的门=G2）：脚本只在 G5 派发 gate 事件，G1/G2/G3/G4/G6
  # 落键时零事件——交付面板六闸灯只有一盏会亮。本包装在闸落键点各派一次，且：
  #   * dlv 关闭（MX_DELIVERY=0）直接返回；
  #   * 无案例房（lite/夹具轮 dlv_room/dlv_case 未初始化）跳过并记 note，绝不缺参 exit
  #     （run12 实锤：dlv_gate 缺参 exit 4 被 set -e 击杀驱动成重启循环）；
  #   * 发送失败只记 note 不阻断（事件化是观测面，不是闸判据）。
  local g="$1" v="$2" sum="$3" who="${4:-fanfan}" room cid
  dlv_enabled || return 0
  room="$(sget dlv_room 2>/dev/null || true)"; cid="$(sget dlv_case 2>/dev/null || true)"
  if [[ -z "$room" || -z "$cid" ]]; then
    note "[M3] ${g} gate 事件跳过（无案例房：lite/夹具轮）"; return 0
  fi
  dlv_gate "$who" "$room" "$cid" "$g" "$v" human "$sum" >/dev/null 2>&1 \
    && note "[M3] ${g} gate 事件已发（${v}）" \
    || note "[M3] ${g} gate 事件发送失败（不阻断）"
}

dlv_gate() { # <who> <room> <caseId> <gate> <verdict> <evid-kind> <evid-summary> [extra...]
  local who="$1" room="$2" cid="$3" g="$4" v="$5" k="$6" s="$7"; shift 7
  dlv_msg "$who" "$room" "$DLV_GATE_TYPE" "$(dlv_event gate --case-id "$cid" --gate "$g" --verdict "$v" \
    --evidence-kind "$k" --evidence-summary "$s" --decided-by "$who" "$@")"
}

dlv_events() { # <who> <room> <type> → 事件 content 列表（时间正序）
  # 带查询串的端点走 mx_messages 同款直连（mx() 无条件拼 ?access_token 会打断查询串）
  curl -sf -m 15 "$HS/_matrix/client/v3/rooms/$2/messages?access_token=$(load_token "$1")&dir=b&limit=200" \
    | jq -c --arg t "$3" '.chunk | reverse | .[] | select(.type == $t) | .content'
}

dlv_case_state_read() { # <who> <room> <caseId> → 当前 state content
  mx "$(load_token "$1")" GET "rooms/$2/state/$DLV_CASE_TYPE/$3" | jq -c .
}

dlv_assert() { # <desc> <expr...>：断言失败即 fail（M3 验收门）
  local desc="$1"; shift
  if ! eval "$*" >/dev/null 2>&1; then fail "[M3 断言] $desc"; fi
  note "[M3 断言] $desc ✓"
}

# ── M3 场景事件化（aipay-scenario 接入面；缺省启用=产品真实形态，R29 全程开启）──
# 差距审计 P15/R29（2026-10-06 拍板）：delivery 协议面默认开启——保真形态原则
# （正本 §4.3）下，产品既有的 Delivery Cases 面板应被协议事件真实喂数；MX_DELIVERY=0
# 显式关闭由 scenario 自动记单 product-surface-degraded（§5.6 采集纪律⑩ 降级口径）。
dlv_enabled() { [[ "${MX_DELIVERY:-1}" == "1" ]]; }

dlv_scenario_open() { # <caseTitle> <repoUrl>：开案例房+邀全员+join（幂等：sset dlv_room）
  local title="$1" repo="$2" u room case_id
  [[ -n "$(sget dlv_room)" ]] && { note "[M3] delivery 案例已开（$(sget dlv_room)），跳过"; return 0; }
  case_id="dlv-${RUN_ID:-run}-$(date +%H%M%S)"
  room=$(dlv_room fanfan "$case_id" "$title")
  local missing=""
  for u in "${INSTANCED_USERS[@]}"; do
    # 幂等：先查在房名单（建房者已在房，重复邀会被 Synapse 400）
    if ! dlv_joined fanfan "$room" | grep -q "^$(human_mxid "$u")$"; then
      dlv_invite_retry fanfan "$room" "$(human_mxid "$u")" && dlv_join_retry "$u" "$room" \
        || missing="$missing $u"
    fi
    # R29 身份缝修复（backlog 批次 1，2026-10-06 用户裁决）：产品免密登录用 bot
    # 身份（@<user>-agent，gateway Orchestrator channel），不邀 bot=案例面板在
    # 真实登录形态下空态。bot 同步邀+join+index 双写（index 按账号各写一份，
    # 面板读的是登录账号自己的 account-data）。
    if ! dlv_joined fanfan "$room" | grep -q "^$(agent_mxid "$u")$"; then
      dlv_invite_retry fanfan "$room" "$(agent_mxid "$u")" && dlv_join_retry "$u-agent" "$room" \
        || missing="$missing $u-agent"
    fi
    dlv_index_update_acct "$u-agent" "$(agent_mxid "$u")" "$room" 2>/dev/null || true
  done
  [[ -n "$missing" ]] && {
    echo "ISSUE|delivery-room-member-missing|director|delivery 案例房邀入缺员（限流退避后仍缺）：${missing}（R29 冒烟）" >> "$EVID_DIR/issues.log"
    note "[M3] delivery 案例房缺员记单：${missing}"
  }
  sset dlv_room "$room"; sset dlv_case "$case_id"
  dlv_case_state fanfan "$room" "$case_id" "$(dlv_event case --case-id "$case_id" --title "$title" \
    --repo-url "$repo" --tier standard --stage P1 --owner fanfan --updated-by fanfan)"
  dlv_index_update fanfan "$room"
  note "[M3] delivery 案例已开：$case_id → ${room}（人类+bot 双身份已邀+join+index 双写）"
}

dlv_scenario_phase() { # <stage> <stageWorker> <gate> <decider> <evidKind> <summary> <nextStage|->
  local st="$1" w="$2" g="$3" d="$4" k="$5" s="$6" next="$7"
  local room case_id; room=$(sget dlv_room); case_id=$(sget dlv_case)
  [[ -z "$room" ]] && { note "[M3] delivery 未启用（无案例房），跳过 $st/$g"; return 0; }
  dlv_stage "$d" "$room" "$case_id" "$st" "$w" done -
  dlv_gate  "$d" "$room" "$case_id" "$g" pass "$k" "$s"
  if [[ "$next" != "-" ]]; then
    dlv_case_state fanfan "$room" "$case_id" "$(dlv_event case --case-id "$case_id" \
      --title "aipaydev ${RFD_ID:-scenario}" --repo-url "https://github.com/issac-new/aipaydev" \
      --tier standard --stage "$next" --owner fanfan --updated-by fanfan \
      --frozen-acceptance "${RFD_ID:-na} G1 冻结清单")"
  fi
  note "[M3] delivery 事件：stage $st done + gate $g pass$( [[ "$next" != "-" ]] && echo " + case→$next")"
}

dlv_scenario_assert() { # 结尾断言（六 stage/六 gate/终态）+ 证据报告
  local room case_id st_n g rej final out
  room=$(sget dlv_room)
  [[ -z "$room" ]] && return 0
  case_id=$(sget dlv_case)
  st_n=$(dlv_events fanfan "$room" "$DLV_STAGE_TYPE" | jq -s --arg c "$case_id" \
    '[.[] | select(.caseId==$c and .outcome=="done")] | [.[].stage] | unique | length')
  local missing=""
  for G in G1 G2 G3 G4 G5 G6; do
    dlv_events fanfan "$room" "$DLV_GATE_TYPE" | jq -s --arg c "$case_id" --arg g "$G" \
      '[.[] | select(.caseId==$c and .gate==$g and .verdict=="pass")] | length' | grep -q '^0$' && missing="$missing $G"
  done
  final=$(dlv_case_state_read fanfan "$room" "$case_id" | jq -r '.stage')
  out="$EVID_DIR/delivery-events"; mkdir -p "$out"
  {
    echo "# M3 V3 事件化断言（$(date '+%F %T')）"
    echo "- case: $case_id  room: $room"
    echo "- 六 stage done 计数: ${st_n}（期望 6）"
    echo "- 缺 pass 的门:${missing:- 无}"
    echo "- case 终态: ${final}（期望 P6）"
  } > "$out/report.md"
  if [[ "$st_n" == 6 && -z "$missing" && "$final" == "P6" ]]; then
    note "[M3] V3 事件化断言全过（六 stage/六 gate/终态 P6）→ $out/report.md"
  else
    echo "ISSUE|m3-v3-events|director|delivery 事件化断言未全过（stage=$st_n missing=[${missing}] final=${final}）" >> "$EVID_DIR/issues.log"
    note "[M3] V3 事件化断言未全过（记问题单，详见 $out/report.md）"
  fi
}

dlv_scenario_advance() { # <stage> <worker> <nextStage> [artifactRef]：只发 stage done + case 推进（无门）
  local st="$1" w="$2" next="$3" ref="${4:--}"
  local room case_id; room=$(sget dlv_room); case_id=$(sget dlv_case)
  [[ -z "$room" ]] && return 0
  dlv_stage fanfan "$room" "$case_id" "$st" "$w" done "$ref"
  dlv_case_state fanfan "$room" "$case_id" "$(dlv_event case --case-id "$case_id" \
    --title "aipaydev ${RFD_ID:-scenario}" --repo-url "https://github.com/issac-new/aipaydev" \
    --tier standard --stage "$next" --owner fanfan --updated-by fanfan \
    --frozen-acceptance "${RFD_ID:-na} G1 冻结清单")"
  note "[M3] delivery 事件：stage $st done + case→$next"
}

dlv_index_update() { # <who> <roomId>：案例发现机制——account-data index 幂等并入 roomId
  dlv_index_update_acct "$1" "$(human_mxid "$1")" "$2"
}

dlv_index_update_acct() { # <tokenUser> <mxid> <roomId>：人/bot 通用的 index 写入（R29 双写面）
  local who="$1" uid="$2" rid="$3" cur rooms tok
  tok=$(load_token "$who")
  cur=$(curl -sf -m 15 "$HS/_matrix/client/v3/user/$uid/account_data/com.swarmstudio.delivery.index?access_token=$tok" 2>/dev/null || echo '{}')
  rooms=$(jq -c --arg r "$rid" '(.roomIds // []) + [$r] | unique' <<<"$cur")
  curl -sf -m 15 -X PUT "$HS/_matrix/client/v3/user/$uid/account_data/com.swarmstudio.delivery.index?access_token=$tok" \
    -H 'Content-Type: application/json' -d "$(jq -nc --argjson rs "$rooms" --arg by "$uid" \
      '{schemaVersion:2, roomIds:$rs, updatedBy:$by, updatedAt:(now*1000|floor)}')" >/dev/null
}

dlv_smoke() { # R29 小冒烟（P15 拍板）：案例房开张+stage/gate 事件落房读回——MX_DELIVERY=1 时 smoke 段调用
  dlv_scenario_open "RFD-001 收银台（${RUN_ID:-run}）" "${CENTRAL_REPO_URL:-https://github.com/issac-new/aipaydev.git}" || return 0
  local room case_id; room=$(sget dlv_room); case_id=$(sget dlv_case)
  [[ -z "$room" || -z "$case_id" ]] && { note "[R29] delivery 冒烟前置缺失（room/case 未落键），跳过"; return 0; }
  dlv_stage fanfan "$room" "$case_id" P1 fanfan done - >/dev/null 2>&1 || true
  dlv_gate fanfan "$room" "$case_id" G1 pass human "R29 冒烟：G1 灯位事件（${RUN_ID:-run}）" >/dev/null 2>&1 || true
  if dlv_events fanfan "$room" "$DLV_GATE_TYPE" 2>/dev/null | grep -q 'G1'; then
    note "[R29] delivery 小冒烟 ✓：case=${case_id} room=${room} 事件落房可读回；门禁灯帧=r18-frames 面板实拍+r18-collect.py deliver 登记（§5.6 必采矩阵 矩阵步 23）"
  else
    echo "ISSUE|delivery-protocol-smoke|product|delivery 冒烟事件落房读回失败（P15/R29）——面板投影存疑，门禁灯帧按§5.6 采集纪律⑩ 记单降级" >> "$EVID_DIR/issues.log"
    note "[R29] delivery 小冒烟读回失败（已记单，继续）"
  fi
}
