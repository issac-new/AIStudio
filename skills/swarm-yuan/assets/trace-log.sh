#!/usr/bin/env bash
# ⚠ 本脚本的 PROJECT_DIR 与 precheck.conf 的 PROJECT_DIR 同名不同义——
# 此处指落盘根（decisions/trace 写入哪个 .swarm-yuan/），precheck 侧指项目源码根。
# 调用者须显式传 --project-dir 指向目标技能目录（而非项目源码目录）。
# trace-log.sh — 全链路调用追踪（swarm-yuan 设计理念 2：每一步具体调用都有信息提示）
# 用法:
#   bash trace-log.sh --node <节点> --actor <技能/子代理> --tool <工具/命令> [--status started|done|fail] [--note <说明>]
#   --node/--actor 可缺省；--tool 必填。
#   bash trace-log.sh --decision --type <Mechanical|Taste|UserChallenge> --suggestion <建议> --user-action <approved|rejected|revised> [--rationale <理由>] [--phase <阶段>] [--reversibility <reversible|costly|one-way>] [--confidence <extracted|inferred|ambiguous>] [--alternatives <备选>] [--missing-context <缺失上下文>] [--cost-if-wrong <代价>]
#   --decision 模式（G1 决策治理）：落盘 .swarm-yuan/decisions.jsonl，对齐 ISO/IEC 42001 人工监督留痕。
#   --reversibility（§2.4，gsd-core v1.8.0 吸收）：决策可逆性评级，缺省 reversible；one-way 应由 AI 在调用前升级 type=UserChallenge。
#   --confidence（知识溯源三标，graphify v0.9.27 吸收）：决策依据的溯源置信度，缺省 inferred。
#   bash trace-log.sh --verify-chain（来源：semantica）：校验 decisions.jsonl 哈希链完整性，exit 0=完整 / 1=断裂。
# 行为（双通道，均无需用户确认）:
#   1) stdout 打印一行结构化提示：→ [<节点>] 调用 <actor> · <tool>（<status>）— <note>
#   2) 追加 JSON 行到 ${PROJECT_DIR:-$(pwd)}/.swarm-yuan/trace.jsonl（与 gate-runs.jsonl 同目录同构）
# 约定:
#   - AI 在每次具体调用（子代理扇出 / 技能调用 / CLI 工具 / 门禁脚本）前调用本脚本一次；
#     长耗时调用结束后可用 --status done/fail 再记一次。
#   - 本脚本自身永不交互、永不 fail 阻塞主流程（落盘失败仅 warn 到 stderr，stdout 提示照常打印）。
# 三平台兼容：bash 3.2 / 无 declare -A / date -u / sed 无 -i。

set -uo pipefail

# JSON 最小转义（统一定义于此——此前 _esc（key-node 段内联）与
# _json_esc（决策段）是同体重复定义；bash 函数须先于执行点定义，故提到主流程最前）
_json_esc() {
  # 按字节遍历，保留 UTF-8；JSON 要求所有 ASCII 控制字符转义，不能删换行或漏制表符。
  local LC_ALL=C value="$1" char code i
  for ((i=0; i<${#value}; i++)); do
    char="${value:i:1}"
    case "$char" in
      '"') printf '\\"' ;;
      '\') printf '\\\\' ;;
      *)
        printf -v code '%d' "'$char"
        if [[ "$code" -ge 0 && "$code" -lt 32 ]]; then printf '\\u%04x' "$code"; else printf '%s' "$char"; fi
        ;;
    esac
  done
}

# mkdir 是三平台共有的互斥操作。只锁读前驱+计算序号+追加这段，避免并发写出分叉链。
# 超时显式报告；不自动删除别的进程持有的锁，进程中断由 trap 清理。
_decision_lock=""
_release_decision_lock() {
  [[ -z "$_decision_lock" ]] || rmdir "$_decision_lock" 2>/dev/null || true
  _decision_lock=""
}
_acquire_decision_lock() {
  local attempt=0 lock="$STATE_DIR/.decisions.lock"
  while ! mkdir "$lock" 2>/dev/null; do
    attempt=$((attempt + 1))
    if [[ "$attempt" -ge 200 ]]; then
      echo "⚠ trace-log: 决策账本锁超时，未写入/未校验（${lock}；确认无写入进程后可清理残留锁）" >&2
      return 1
    fi
    sleep 0.05
  done
  _decision_lock="$lock"
  trap '_release_decision_lock' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

NODE=""; ACTOR=""; TOOL=""; STATUS="started"; NOTE=""
# --decision 模式变量（G1 决策治理）
DECISION_MODE=0; D_TYPE=""; D_SUGGESTION=""; D_USER_ACTION=""; D_RATIONALE=""; D_GOAL=""; D_CLOSURE=""; D_REPAIR_REVIEW=""
D_ALTERNATIVES=""; D_MISSING_CONTEXT=""; D_COST_IF_WRONG=""; D_PHASE=""
D_REVERSIBILITY=""; D_CONFIDENCE=""; D_OUTCOME=""
# --key-node 模式变量（关键节点化）
KEY_NODE_MODE=0; KEY_NODE_NAME=""
# --verify-chain 模式变量（semantica 溯源哈希链吸收）
VERIFY_CHAIN_MODE=0
PROJECT_DIR_ARG=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-dir|--node|--actor|--tool|--status|--note|--key-node|--goal|--closure|--repair-review|--type|--suggestion|--user-action|--rationale|--alternatives|--missing-context|--cost-if-wrong|--phase|--reversibility|--confidence|--outcome)
      if [[ $# -lt 2 ]]; then echo "✗ $1 缺少参数值" >&2; exit 1; fi ;;
  esac
  case "$1" in
    # R106-D10：头部文档一直要求"显式传 --project-dir"，但解析器从未实现该旗标——
    # 传入即落"未知参数"exit 1，决策/调用留痕静默失败。补齐旗标（与 PROJECT_DIR 环境变量同义，旗标优先）。
    --project-dir) PROJECT_DIR_ARG="${2:-}"; shift 2 ;;
    --node)   NODE="${2:-}";   shift 2 ;;
    --actor)  ACTOR="${2:-}";  shift 2 ;;
    --tool)   TOOL="${2:-}";   shift 2 ;;
    --status) STATUS="${2:-}"; shift 2 ;;
    --note)   NOTE="${2:-}";   shift 2 ;;
    --key-node) KEY_NODE_MODE=1; KEY_NODE_NAME="${2:-}"; shift 2 ;;
    --verify-chain) VERIFY_CHAIN_MODE=1; shift ;;
    --decision)  DECISION_MODE=1; shift ;;
    --goal)      D_GOAL="${2:-}"; shift 2 ;;
    --closure)   D_CLOSURE="${2:-}"; shift 2 ;;
    --repair-review) D_REPAIR_REVIEW="${2:-}"; shift 2 ;;
    --type)      D_TYPE="${2:-}"; shift 2 ;;
    --suggestion) D_SUGGESTION="${2:-}"; shift 2 ;;
    --user-action) D_USER_ACTION="${2:-}"; shift 2 ;;
    --rationale) D_RATIONALE="${2:-}"; shift 2 ;;
    --alternatives) D_ALTERNATIVES="${2:-}"; shift 2 ;;
    --missing-context) D_MISSING_CONTEXT="${2:-}"; shift 2 ;;
    --cost-if-wrong) D_COST_IF_WRONG="${2:-}"; shift 2 ;;
    --phase)     D_PHASE="${2:-}"; shift 2 ;;
    --reversibility) D_REVERSIBILITY="${2:-}"; shift 2 ;;
    --confidence)    D_CONFIDENCE="${2:-}";    shift 2 ;;
    --outcome)       D_OUTCOME="${2:-}";       shift 2 ;;
    *) echo "未知参数: $1" >&2
       echo "Usage: bash trace-log.sh --node <节点> --actor <技能/子代理> --tool <工具/命令> [--status started|done|fail] [--note <说明>]" >&2
       echo "       bash trace-log.sh --decision --type <Mechanical|Taste|UserChallenge> --suggestion <建议> --user-action <approved|rejected|revised> [--rationale <理由>] [--phase <阶段>] [--reversibility <reversible|costly|one-way>] [--confidence <extracted|inferred|ambiguous>] [--outcome <implemented|rejected|superseded|proposed>] [--alternatives <备选>] [--missing-context <缺失上下文>] [--cost-if-wrong <代价>]" >&2
       echo "       bash trace-log.sh --key-node <节点名> [--actor <谁>] [--status started|done|fail] [--note <说明>]  # 关键节点调用看板（九节点关键调用）" >&2
       echo "       bash trace-log.sh --verify-chain  # 决策审计轨迹哈希链校验（exit 0=完整 / 1=断裂）" >&2
       exit 1 ;;
  esac
done

# --verify-chain 模式（semantica 溯源哈希链吸收，provenance/schemas.py checksum+
# sequence_id+previous_checksum 三字段改写）：校验 decisions.jsonl 的链完整性。
#   ① 逐行重算 checksum（body 篡改可检出）
#   ② previous_checksum 链（行删除后继失配可检出）
#   ③ seq 连续（重编号/跳号可检出）
# 旧格式行（无链字段，链功能引入前落盘）跳过不计——链从首个带链字段的行起算（诚实披露边界）。

# R141 D1（trade-forge 实证）：独立调用时 PROJECT_DIR 未定且 CWD 在技能目录内
# （<project>/.claude/skills/<skill>/...），STATE_DIR 逐字落 pwd 使决策/trace 账本写进
# 技能侧 .swarm-yuan 碎片（正本在项目侧，D-140-01 三条决策曾因此写错侧）。
# 解析顺序：--project-dir 显式 > 环境变量 > 同目录 precheck.conf 的 PROJECT_DIR >
# CWD 在技能目录内则上溯项目根 > 逐字 pwd（历史行为兜底）。state-machine.sh 同条带。
_tl_resolve_project_dir() {
  local d p
  if [[ -n "${PROJECT_DIR_ARG:-}" ]]; then printf '%s' "$PROJECT_DIR_ARG"; return 0; fi
  if [[ -n "${PROJECT_DIR:-}" ]]; then printf '%s' "$PROJECT_DIR"; return 0; fi
  d="$(cd "$(dirname "$0")" && pwd)"
  p=""
  if [[ -f "$d/precheck.conf" ]]; then
    # 单源解析：优先 spec-first-lib 的 spf_conf_val（引号感知剪注释/自引用/占位符）——
    # 旧内联 sed 不剥行内注释与 ${PROJECT_DIR:-...} 自引用，PROJECT_DIR 会连同注释成为
    # 字面量路径（实测在仓根生成垃圾目录）。库缺失才走保守回退。
    if [[ -f "$d/spec-first-lib.sh" ]]; then
      p="$( ( . "$d/spec-first-lib.sh" >/dev/null 2>&1; spf_conf_val "$d/precheck.conf" PROJECT_DIR ) 2>/dev/null || true )"
    else
      p="$(grep -m1 '^PROJECT_DIR=' "$d/precheck.conf" 2>/dev/null | cut -d'#' -f1 | sed 's/^PROJECT_DIR=//; s/^"//; s/"$//; s/[[:space:]]*$//' | tr -d '\r')"
      case "$p" in '${PROJECT_DIR:-'*'}') p="${p#\${PROJECT_DIR:-}"; p="${p%\}}" ;; esac
    fi
    case "$p" in "<"*">"|"") p="" ;; esac
  fi
  if [[ -z "$p" ]]; then
    p="$(pwd)"
    p="$(printf '%s' "$p" | sed -E 's|/\.[^/]+/skills/[^/]+(/.*)?$||')"
  fi
  printf '%s' "$p"
}
TL_PROJECT_DIR="$(_tl_resolve_project_dir)"

if [[ "$VERIFY_CHAIN_MODE" -eq 1 ]]; then
  STATE_DIR="${TL_PROJECT_DIR}/.swarm-yuan"
  DEC_FILE="$STATE_DIR/decisions.jsonl"
  if [[ ! -f "$DEC_FILE" ]]; then
    echo "verify-chain: $DEC_FILE 不存在——无决策留痕可校验（vacuously intact）"
    exit 0
  fi
  _acquire_decision_lock || exit 1
  _prev=""; _expect_seq=""; _checked=0; _broken=0; _legacy=0; _lineno=0
  while IFS= read -r _row || [[ -n "$_row" ]]; do
    _lineno=$((_lineno + 1))
    if grep -q '"checksum":"' <<< "$_row"; then
      : # 带链字段的行——进入下方链校验
    else
      if [[ "$_checked" -gt 0 ]]; then
        echo "verify-chain: 断裂于第 ${_lineno} 行——链中出现无校验字段的记录" >&2
        _broken=1; break
      fi
      _legacy=$((_legacy + 1)); continue
    fi
    if ! grep -qE ',"seq":[1-9][0-9]*,"previous_checksum":"[0-9]*","checksum":"[0-9]+"}$' <<< "$_row"; then
      echo "verify-chain: 第 ${_lineno} 行链字段格式异常" >&2
      _broken=1; break
    fi
    _seq=$(printf '%s' "$_row" | sed -n 's/.*"seq":\([0-9][0-9]*\).*/\1/p')
    _stored_prev=$(printf '%s' "$_row" | sed -n 's/.*"previous_checksum":"\([^"]*\)".*/\1/p')
    _stored_sum=$(printf '%s' "$_row" | sed -n 's/.*"checksum":"\([^"]*\)".*/\1/p')
    # body = 行内容剔除三个链字段后重排（写侧与校侧同构：按写侧构造序 seq|prev|body）
    _body=$(printf '%s' "$_row" | sed -e 's/,"seq":[0-9]*,"previous_checksum":"[^"]*","checksum":"[^"]*"//' )
    _calc_sum=$(printf '%s' "${_seq}|${_stored_prev}|${_body}" | cksum | awk '{print $1}')
    if [[ -z "$_expect_seq" ]]; then
      # 写侧序号含前导 legacy 行；起点前驱须空，删除首条链记录不能被当成新起点。
      if [[ "$_seq" != "$_lineno" || -n "$_stored_prev" ]]; then
        echo "verify-chain: 断裂于第 ${_lineno} 行——链起点序号/前驱失配" >&2
        _broken=1; break
      fi
    else
      if [[ "$_seq" != "$_expect_seq" || "$_stored_prev" != "$_prev" ]]; then
        echo "verify-chain: 断裂于第 ${_lineno} 行——seq=${_seq:-?}（期望 ${_expect_seq}）/ previous_checksum 链失配" >&2
        _broken=1; break
      fi
    fi
    if [[ "$_calc_sum" != "$_stored_sum" ]]; then
      echo "verify-chain: 第 ${_lineno} 行 checksum 失配（body 被篡改或跨工具重写）" >&2
      _broken=1; break
    fi
    _checked=$((_checked + 1)); _prev="$_stored_sum"; _expect_seq=$((_seq + 1))
  done < "$DEC_FILE"
  if [[ "$_broken" -eq 1 ]]; then
    echo "verify-chain: FAIL（decisions.jsonl 链断裂——按红线「不隐瞒失败」处理：勿改写历史行，续写修复决策并留痕）"
    exit 1
  fi
  _legacy_note=""
  [[ "$_legacy" -gt 0 ]] && _legacy_note="——旧格式（无链字段），链自首个带链字段行起算"
  echo "verify-chain: OK（链完整：${_checked} 行校验通过，${_legacy} 行 legacy 跳过${_legacy_note}）"
  exit 0
fi
if [[ "$DECISION_MODE" -eq 0 && -z "$TOOL" && "$KEY_NODE_MODE" -eq 0 ]]; then
  echo "Usage: bash trace-log.sh --node <节点> --actor <技能/子代理> --tool <工具/命令> [--status started|done|fail] [--note <说明>]" >&2
  echo "       bash trace-log.sh --decision --type <Mechanical|Taste|UserChallenge> --suggestion <建议> --user-action <approved|rejected|revised> [--reversibility <reversible|costly|one-way>] [--confidence <extracted|inferred|ambiguous>] [...]" >&2
  echo "       bash trace-log.sh --key-node <节点名> [--actor <谁>] [--status started|done|fail] [--note <说明>]" >&2
  exit 1
fi

# --key-node 模式（关键节点化）：落盘 .swarm-yuan/key-nodes.jsonl
# 九节点视角的"关键调用看板"——trace.jsonl 是全链路流水，key-nodes.jsonl 是节点级关键调用记录。
# 用法：bash trace-log.sh --key-node "①探查仓库" --actor "swarm-yuan/ai" --status started --note "三路并行+图谱工具"
#       bash trace-log.sh --key-node "⑦写回项目记忆" --status done --note "memory-writeback.sh"
if [[ "$KEY_NODE_MODE" -eq 1 ]]; then
  if [[ -z "$KEY_NODE_NAME" ]]; then
    echo "⚠ --key-node 缺节点名，降级记录（exit 0 不阻塞）" >&2
    exit 0
  fi
  STATE_DIR="${TL_PROJECT_DIR}/.swarm-yuan"
  if mkdir -p "$STATE_DIR" 2>/dev/null; then
    ts="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    _kn_line=$(printf '{"ts":"%s","key_node":"%s","actor":"%s","status":"%s","note":"%s"}' \
      "$ts" "$(_json_esc "$KEY_NODE_NAME")" "$(_json_esc "${ACTOR:-swarm-yuan/ai}")" \
      "$(_json_esc "$STATUS")" "$(_json_esc "$NOTE")")
    if ! printf '%s\n' "$_kn_line" >> "$STATE_DIR/key-nodes.jsonl" 2>/dev/null; then
      echo "⚠ trace-log: key-nodes.jsonl 落盘失败（不阻塞）" >&2
    else
      echo "→ [关键节点] ${KEY_NODE_NAME} · ${ACTOR:-swarm-yuan/ai} · ${STATUS}${NOTE:+ — ${NOTE}}"
    fi
  else
    echo "⚠ trace-log: 无法创建 ${STATE_DIR}（不阻塞）" >&2
  fi
  exit 0
fi
# --decision 模式必填校验（缺则降级记录，永不 fail 阻塞主流程）
if [[ "$DECISION_MODE" -eq 1 ]]; then
  if [[ -z "$D_TYPE" || -z "$D_SUGGESTION" || -z "$D_USER_ACTION" ]]; then
    echo "⚠ --decision 模式缺 --type/--suggestion/--user-action，降级记录（exit 0 不阻塞）" >&2
    [[ -z "$D_TYPE" ]] && D_TYPE="Unknown"
    [[ -z "$D_SUGGESTION" ]] && D_SUGGESTION="(missing)"
    [[ -z "$D_USER_ACTION" ]] && D_USER_ACTION="unknown"
  fi
  # UserChallenge 五要素校验（缺则 type 追加 :incomplete）
  if [[ "$D_TYPE" == "UserChallenge" ]]; then
    if [[ -z "$D_ALTERNATIVES" || -z "$D_MISSING_CONTEXT" || -z "$D_COST_IF_WRONG" ]]; then
      echo "⚠ UserChallenge 缺五要素（alternatives/missing_context/cost_if_wrong），降级记录为 UserChallenge:incomplete" >&2
      D_TYPE="UserChallenge:incomplete"
    fi
  fi
  # 可逆性/置信度缺省（§2.4 + 知识溯源三标）
  [[ -z "$D_REVERSIBILITY" ]] && D_REVERSIBILITY="reversible"
  [[ -z "$D_CONFIDENCE" ]] && D_CONFIDENCE="inferred"
  # 决策生命周期 outcome 缺省推导（dsh Agent Notes 四态吸收——未采纳决策也是治理证据）：
  # user_action=rejected → outcome=rejected；其余缺省 implemented；显式 --outcome 优先（superseded/proposed）
  if [[ -z "$D_OUTCOME" ]]; then
    case "$D_USER_ACTION" in
      rejected) D_OUTCOME="rejected" ;;
      *)        D_OUTCOME="implemented" ;;
    esac
  fi
fi

# 1) stdout 结构化提示（主通道：用户可见"调用了何种工具及技能"）
_line="→ "
[[ -n "$NODE" ]] && _line="${_line}[${NODE}] "
_line="${_line}调用 "
[[ -n "$ACTOR" ]] && _line="${_line}${ACTOR} · "
_line="${_line}${TOOL}"
[[ "$STATUS" != "started" ]] && _line="${_line}（${STATUS}）"
[[ -n "$NOTE" ]] && _line="${_line} — ${NOTE}"
# decision 模式跳过空"调用"行（落盘段自带决策提示）
[[ "$DECISION_MODE" -eq 0 ]] && echo "$_line"

# --decision 模式：落盘 decisions.jsonl（G1 决策治理，永不 fail 阻塞主流程）
if [[ "$DECISION_MODE" -eq 1 ]]; then
  STATE_DIR="${TL_PROJECT_DIR}/.swarm-yuan"
  if mkdir -p "$STATE_DIR" 2>/dev/null; then
    ts="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    # goal_id + closure（来源：better-harness）：审计单元以"目标闭环"为单位（而非"运行/会话"）
    # （一个用户目标 + 一个验收边界；change set ↔ final validation set 链接才 closed）
    [[ -z "$D_CLOSURE" ]] && D_CLOSURE="open"
    # digest 链式锚定（来源：HarnessEval）：decisions 记录引用同项目 trace.jsonl 末行 hash。
    # 下游 artifact（decisions）的 digest 含上游（trace 末行）：trace 被篡改 → ref_trace_hash 失配 → 全链 stale 可检出。
    _ref_trace_hash=""
    if [[ -f "$STATE_DIR/trace.jsonl" ]]; then
      _last_line=$(tail -1 "$STATE_DIR/trace.jsonl" 2>/dev/null || printf '')
      if [[ -n "$_last_line" ]]; then
        _ref_trace_hash=$(printf '%s' "$_last_line" | cksum | awk '{print $1}')
      fi
    fi
    _dec_line=$(printf '{"ts":"%s","phase":"%s","type":"%s","ai_suggestion":"%s","user_action":"%s","outcome":"%s","rationale":"%s","actor":"%s","alternatives":"%s","missing_context":"%s","cost_if_wrong":"%s","reversibility":"%s","confidence":"%s","goal_id":"%s","closure":"%s","repair_review":"%s","ref_trace_hash":"%s"' \
      "$ts" "$(_json_esc "$D_PHASE")" "$(_json_esc "$D_TYPE")" "$(_json_esc "$D_SUGGESTION")" \
      "$(_json_esc "$D_USER_ACTION")" "$(_json_esc "$D_OUTCOME")" "$(_json_esc "$D_RATIONALE")" "$(_json_esc "${ACTOR:-swarm-yuan/ai}")" \
      "$(_json_esc "$D_ALTERNATIVES")" "$(_json_esc "$D_MISSING_CONTEXT")" "$(_json_esc "$D_COST_IF_WRONG")" \
      "$(_json_esc "$D_REVERSIBILITY")" "$(_json_esc "$D_CONFIDENCE")" "$(_json_esc "$D_GOAL")" "$(_json_esc "$D_CLOSURE")" "$(_json_esc "$D_REPAIR_REVIEW")" "$_ref_trace_hash")
    # semantica 溯源哈希链吸收（provenance/schemas.py:102 三字段）：决策行追加
    # seq + previous_checksum + checksum——body 篡改/行删除（后继 prev 失配）/重编号（seq 断档）
    # 三类破坏均可由 --verify-chain 检出。checksum = cksum("seq|prev|body")，写读两侧同构。
    # P216 冻结（2026-12-20）：账本已于 2026-12-08 退役（末行 UserChallenge 退役声明），
    # 决策改写各规格「决策记录」段——写侧 fail-closed，防止退役后再有追加（8 行流失教训）。
    if [[ -f "$STATE_DIR/decisions.jsonl" ]]; then
      _dec_frozen=$(tail -1 "$STATE_DIR/decisions.jsonl" 2>/dev/null || printf '')
      # 先读后查（here-string）：内建输出不直接接带 -q 的 grep（仓内词法门的写法）
      if grep -q '本账本冻结为历史' <<< "$_dec_frozen"; then
        echo "✗ trace-log: decisions.jsonl 已冻结（2026-12-08 退役声明为末行，P216）——决策写规格「决策记录」段，不在本账本留痕" >&2
        exit 1
      fi
    fi
    _acquire_decision_lock || exit 0
    _dec_seq=1; _dec_prev=""
    if [[ -f "$STATE_DIR/decisions.jsonl" ]]; then
      _dec_total=$(wc -l < "$STATE_DIR/decisions.jsonl" 2>/dev/null || printf '0')
      _dec_seq=$(( _dec_total + 1 ))
      _dec_last=$(tail -1 "$STATE_DIR/decisions.jsonl" 2>/dev/null || printf '')
      if [[ -n "$_dec_last" ]]; then
        _dec_prev=$(printf '%s' "$_dec_last" | sed -n 's/.*"checksum":"\([^"]*\)".*/\1/p')
        [[ -z "$_dec_prev" ]] && _dec_prev=""   # 前行是 legacy 旧格式（无 checksum）→ 链自此行起算
      fi
    fi
    # checksum 覆盖「完整 JSON body + seq + prev」——写读两侧同构：校侧剔除链字段后得到同一 body
    _dec_sum=$(printf '%s' "${_dec_seq}|${_dec_prev}|${_dec_line}}" | cksum | awk '{print $1}')
    _dec_line=$(printf '%s,"seq":%s,"previous_checksum":"%s","checksum":"%s"}' \
      "$_dec_line" "$_dec_seq" "$_dec_prev" "$_dec_sum")
    if ! printf '%s\n' "$_dec_line" >> "$STATE_DIR/decisions.jsonl" 2>/dev/null; then
      echo "⚠ trace-log: decisions.jsonl 落盘失败（$STATE_DIR/decisions.jsonl 不可写），决策未留痕（不阻塞）" >&2
    else
      echo "→ [决策留痕] type=$D_TYPE action=$D_USER_ACTION → $STATE_DIR/decisions.jsonl"
    fi
  else
    echo "⚠ trace-log: 无法创建 ${STATE_DIR}，决策未留痕（不阻塞）" >&2
  fi
  exit 0
fi

# 2) 落盘 trace.jsonl（失败仅 warn，不阻塞主流程）
STATE_DIR="${TL_PROJECT_DIR}/.swarm-yuan"
if mkdir -p "$STATE_DIR" 2>/dev/null; then
  ts="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  if ! printf '{"ts":"%s","node":"%s","actor":"%s","tool":"%s","status":"%s","note":"%s"}\n' \
    "$ts" "$(_json_esc "$NODE")" "$(_json_esc "$ACTOR")" "$(_json_esc "$TOOL")" \
    "$(_json_esc "$STATUS")" "$(_json_esc "$NOTE")" >> "$STATE_DIR/trace.jsonl" 2>/dev/null; then
    echo "⚠ trace-log: 落盘失败（$STATE_DIR/trace.jsonl 不可写），仅保留 stdout 提示" >&2
  fi
else
  echo "⚠ trace-log: 无法创建 ${STATE_DIR}，仅保留 stdout 提示" >&2
fi
exit 0
