#!/bin/bash
# mx-setup.sh — 单 gateway 多路复用拓扑一次性幂等准备（方案 V2.0 §4 P0-4）
#
# 产出（SIM_ROOT=/Users/cuishi/lab/ncwk-sim-mux）：
#   24 matrix 账号 + 单 hermes root + 12 Orchestrator profile + 22 研发专职 agent profile
#   + 每账号 2 块独立 kanban（board.json 挂 team 围栏）+ fleet-manifest + 技能同构副本
# 幂等：账号/板按存在性跳过；配置/manifest 每次重生成（模板同步，漂移自动收敛）。
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/mx-lib.sh"

log "=== mx-setup：多路复用拓扑准备（SIM_ROOT=${SIM_ROOT}；节点=$(node_mode_desc)）==="

# ── 0. 前置检查 ─────────────────────────────────────────
# matrix 接入三模式（2026-10-12 双模式轮）：
#   MX_SYNAPSE_MODE=docker（默认，mac 单机现状）：docker exec 本机容器建 admin
#   MX_SYNAPSE_MODE=api     ：远端 synapse，用 MX_REG_SECRET 走注册 API 建 admin
#   MX_SYNAPSE_MODE=manual  ：远端 synapse 且不开放注册 API——admin 人工预建，
#                             此处只验登录可用（密码走 user_pass 约定式）
MX_SYNAPSE_MODE="${MX_SYNAPSE_MODE:-docker}"
case "$MX_SYNAPSE_MODE" in
  docker)
    command -v docker >/dev/null || fail "docker 不可用"
    docker exec "$SYNAPSE_CONTAINER" true 2>/dev/null || fail "synapse 容器 $SYNAPSE_CONTAINER 未运行"
    ;;
  api)
    [[ -n "${MX_REG_SECRET:-}" ]] || fail "MX_SYNAPSE_MODE=api 需要 MX_REG_SECRET（synapse registration_shared_secret）"
    curl -sf -m 5 "$HS/_matrix/client/versions" >/dev/null || fail "远端 homeserver 不可达：$HS"
    ;;
  manual)
    curl -sf -m 5 "$HS/_matrix/client/versions" >/dev/null || fail "远端 homeserver 不可达：$HS"
    ;;
  *) fail "未知 MX_SYNAPSE_MODE=${MX_SYNAPSE_MODE}（docker|api|manual）" ;;
esac
[[ -x "$HERMES_BIN" ]] || fail "HERMES_BIN 不可执行：$HERMES_BIN"
[[ -f "$HOME/.hermes/config.yaml" ]] || fail "宿主 config.yaml 不存在（模型配置来源）"
[[ -f "$STUDIO_DIST/server/index.js" ]] || fail "studio 构建产物缺失：$STUDIO_DIST/server/index.js（先 npm run build:full）"
curl -sf -m 3 "${MX_HINDSIGHT_API:-http://localhost:8888}/health" >/dev/null \
  || fail "hindsight 记忆服务（${MX_HINDSIGHT_API:-http://localhost:8888}）不可用——家族共享记忆依赖它（用户裁决 2026-09-25），请先拉起 hindsight-api 再跑"

# -- 0a. decision backend probe (F-7; fail-open, same discipline as 5.6-10)
# JEV gates & toolresultguard both degrade fail-open: offline = issue log, not blocking.
# Probe also snapshots version triple (mlx / mlx-vlm / model dir) into evidence.
MX_DECISION_API="${MX_DECISION_API:-http://127.0.0.1:8000}"
mkdir -p "$SIM_ROOT/evidence"
if curl -sf -m 3 "$MX_DECISION_API/health" >/dev/null 2>&1; then
  {
    echo "# decision-backend snapshot (F-7, $(date '+%F %T'))"
    echo "- endpoint: $MX_DECISION_API/health OK"
    "$HOME/lab/clef-runtime/venv/bin/python" -c 'import mlx.core as m, mlx_vlm; print(f"- mlx: {m.__version__}"); print(f"- mlx-vlm: {mlx_vlm.__version__}")' 2>/dev/null \
      || echo "- mlx/mlx-vlm probe failed (venv missing, honest note)"
    ls -1 ~/.cache/huggingface/hub 2>/dev/null | grep -i clef | sed 's/^/- model-snapshot: /' | head -2 \
      || echo "- model snapshot dir not found (honest note)"
  } > "$SIM_ROOT/evidence/decision-backend-snapshot.txt"
  log "decision backend online ($MX_DECISION_API), snapshot -> evidence/decision-backend-snapshot.txt"
else
  echo "ISSUE|decision-backend-degraded|product|decision backend ($MX_DECISION_API/health) probe failed - JEV gates & toolresultguard degrade fail-open (F-7, not blocking; start via ~/lab/clef-runtime/start-clef.sh)" >> "$SIM_ROOT/evidence/issues.log"
  log "WARN decision backend offline (fail-open, issue logged, not blocking)"
fi


# ── 0b. SIM 执行面快照供给（隔离轮 2026-10-03）：先快照后打补丁——
#     agent 源码快照就位后，390/391/533/534 与 runtime manifest 全部落 SIM 自有树，
#     宿主 ~/.hermes/hermes-agent 不再被推演写入。dist 快照使 studio 与活注入树解耦。
mx_provision_agent_src
mx_provision_product_dist

# ── 1. 运行时 patch（390/391 → SIM 源码快照树）───────────
mx_apply_agent_patches
# 快照新鲜度戳（2026-11-03 burn 实锤立法）：树更新后必须网关重启才进进程——常驻
# 网关在 setup 之前被 launchd 拉起时（mx-clean 骨架重建竞态），后续 setup 刷树而
# mx-up 见健康即「跳过」，进程吃旧模块（stream_held ImportError 全 agent 死）。
# mx-up 消费本戳：树新于网关进程启动时间＝弹跳重启。
mkdir -p "$SIM_ROOT/var" 2>/dev/null || true
touch "$SIM_ROOT/var/agent-src.stamp"

# ── 1b. overlay/runtime 部署（B1 结构化 raci 等 7 文件；与 inject 出口同源，
#        mx 流程不经 inject 故显式幂等同步，失败只告警不阻断）─────────────
# pristine 源（2026-11-26 run32）加 --force：SIM 树=纯净上游基线（缺补丁语义锚），
# runtime 模板才是整理态权威——缺省「保留目标」策略会保住无锚基线版（612 年龄锚
# 缺失实录）；宿主快照模式维持缺省策略（防宿主热修被模板旧版覆盖，AGENTS.md §10）。
_deploy_force=()
[[ "${HERMES_AGENT_SRC_PRISTINE:-0}" == "1" ]] && _deploy_force=(--force)
if [[ -f "$OVERLAY_ROOT/scripts/deploy-agent-runtime.mjs" ]]; then
  ( cd "$OVERLAY_ROOT" && node scripts/deploy-agent-runtime.mjs --apply "${_deploy_force[@]}" --runtime "$AGENT_SRC" ) \
    || log "runtime 部署告警（结构化 raci 等能力依赖它，需人工复核 deploy-agent-runtime）"
fi

# ── 2. matrix 账号（产品通道供给，R31 2026-10-06 用户裁决直接落地）────
# 界面上线是必须要求：除系统引导账号 @admin（产品端点无法自举第一个 admin，
# docker exec 幂等保底）外，全部账号经邀请流 POST /api/governance/invites 供给（D21 切换）
# ——#/app/accounts「邀请账号」同源（D21），建号即 roster+invites 双台账提交（probe 锚
# rosterCommit=edc6ed2）。studio 先于 gateway 拉（/health/ready 只看自身
# bootstrap，不探 gateway）；账号在位即跳过（appendTableRow 不去重，重复
# 调会加重复 roster 行）；synapse 直建仅剩 admin 一处=系统引导语义。
# admin 建号按模式分叉：docker=容器内 CLI（现状）；api=注册 shared-secret 三步握手；
# manual=人工已建，验登录即可。其余 24 账号仍走产品通道（governance API，天然远端）。
# 节点分工（2026-10-12 三机轮）：账号供给与 roster 登记只在导演机做一次（studio 在
# 导演机，governance 单写者）；agent 节点跳过本段，只验本节点档案 token 已同步到位。
if [[ "$MX_ROLE" == "agent" ]]; then
  log "MX_ROLE=agent：跳过账号供给段（导演机已建）——校验本节点 creds"
  for u in $(node_users); do
    for n in "$u" "$u-agent"; do
      [[ -s "$CREDS_DIR/$n.token" ]] || fail "creds/$n.token 缺位——先在导演机跑账号供给，再同步 creds/<档案>*.token 到本节点"
    done
  done
  log "本节点 creds 校验通过（$(node_users | wc -l | tr -d ' ') 档案 ×2 token）"
else
case "$MX_SYNAPSE_MODE" in
  docker) synapse_register "admin" "$(user_pass admin)" ;;
  api)    synapse_register_api "admin" "$(user_pass admin)" ;;
  manual)
    tok=$(mx_login "admin" "$(user_pass admin)" 2>/dev/null | tr -d '\n')
    [[ -n "$tok" && "$tok" != "null" ]] || fail "manual 模式：admin 登录失败——请在远端 homeserver 人工创建 admin（密码按 user_pass 约定式）后重跑"
    log "manual 模式：admin 已在位（登录验证通过）"
    ;;
esac
# admin-agent：系统引导账号的 AI 助理（与 admin 同属 bootstrap 例外，不经邀请流）。
# 供 G2 安全升级等 @admin-agent 派发使用；synapse_register 幂等，manual 模式只校验在位。
case "$MX_SYNAPSE_MODE" in
  docker|api) synapse_register "admin-agent" "$(user_pass admin-agent)" ;;
  manual)
    synapse_list_users | grep -qx "@admin-agent:$SERVER_NAME" || fail "manual 模式：admin-agent 缺失——请按 user_pass 约定人工创建后重跑"
    ;;
esac
ensure_studio_up || fail "studio 提前拉起失败（R31 产品通道前置；查 $LOGS_DIR/studio.log）"
log "studio 就绪（:${STUDIO_PORT}，产品通道前置）"
for u in "${USERS[@]}"; do
  [[ "$u" == "admin" ]] && continue
  gov_provision_user "$u" || fail "产品通道供给失败：${u}（端点/鉴权链查 studio.log；禁回退 synapse 直建——排查后重试）"
  log "账号供给（产品通道）：$u + $u-agent（建号即 roster 提交）"
done
for n in "${USERS[@]}" $(for u in "${USERS[@]}"; do echo "$u-agent"; done); do
  tok=$(mx_login "$n" "$(login_password_for "$n")" | tr -d '\n')
  [[ -n "$tok" && "$tok" != "null" ]] || fail "matrix 登录失败：$n"
  save_token "$n" "$tok"
done
log "$(( ${#USERS[@]} * 2 )) 账号就绪"
# 称谓纪律·显示名（2026-10-14 用户指令）：token 就绪即 PUT displayname 职能称呼——
# 下轮 mx-clean 重建后不回落裸账号名；studio users 表随 matrix-login 的
# syncMatrixMetadata（server controllers/auth.ts:711/727）自动回填，无需另写。
mx_apply_displaynames "${USERS[@]}" $(for u in "${USERS[@]}"; do echo "$u-agent"; done)
# 账号清单入档 roster（去 token；token 留 creds/*.token 600，密码按约定式不落明文）
{
  echo "# matrix 账号清单 roster（$(date '+%F %T')；编制 ${#USERS[@]} 人 ×2 账号）"
  echo
  echo "| 账号 | mxid | 用途 |"
  echo "|---|---|---|"
  for u in "${USERS[@]}"; do
    echo "| $u | $(human_mxid "$u") | 人类（登录密码按 Aipay_<账号>_2026 约定） |"
    echo "| $u-agent | $(agent_mxid "$u") | AI 助理（token 见 creds/$u-agent.token） |"
  done
} > "$CREDS_DIR/roster.md"
chmod 600 "$CREDS_DIR/roster.md"
fi   # MX_ROLE=agent 跳段结束（导演机路径）

# ── 3. 单 root 配置 ─────────────────────────────────────
write_root_config

# ── 4. profiles：Orchestrator + 研发专职 agent（按节点切片；solo=全编制）──
for u in $(node_users); do
  write_user_profile "$u"
  install_skills "$HERMES_ROOT/profiles/$u"
  write_user_manifest "$u"
  for a in $(agents_of "$u"); do
    write_agent_profile "$u" "$a"
    install_skills "$HERMES_ROOT/profiles/$(agent_profile "$u" "$a")"
  done
done
profile_count=$(find "$HERMES_ROOT/profiles" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')
log "profiles 就绪：${profile_count} 个（${#INSTANCED_USERS[@]} Orchestrator + agent，admin 不起实例）"

# ── 4b. provider 归一（宿主快照 vs SIM 0.22.2 命名差，2026-10-19）：write_root_config/
#        write_*_profile 从宿主 ~/.hermes/config.yaml 快照派生，宿主新式 builtin
#        provider（ZCode 3.15 命名空间）SIM 快照不识别 → 每回合 "Primary provider
#        auth failed" WARNING + fallback。归一到快照在册的 custom:cc-switch/
#        glm-5.3-flash。宿主再换 provider 时此步须同步（判据=网关日志零
#        Primary provider auth failed）。
_norm_cnt=0
for _cfg in "$HERMES_ROOT/config.yaml" "$HERMES_ROOT"/profiles/*/config.yaml; do
  [ -f "$_cfg" ] || continue
  if grep -q 'provider: builtin:bigmodel-coding-plan' "$_cfg" 2>/dev/null; then
    python3 - "$_cfg" <<'PYN'
import sys, re, pathlib
p = pathlib.Path(sys.argv[1]); s = p.read_text(encoding='utf-8')
s = s.replace('provider: builtin:bigmodel-coding-plan', 'provider: custom:cc-switch')
s = re.sub(r'^(\s*)default: GLM-5\.3\s*$', lambda m: m.group(1) + 'default: glm-5.3-flash', s, count=1, flags=re.M)
p.write_text(s, encoding='utf-8')
PYN
    _norm_cnt=$((_norm_cnt+1))
  fi
done
[ "$_norm_cnt" -gt 0 ] && log "provider 归一：${_norm_cnt} 份 config（builtin:bigmodel-coding-plan → custom:cc-switch/glm-5.3-flash）"

# ── 4c. 会话轮换档位归一（705 run23 实证根治）：多路复用下每个 profile 读的是**自己
#        家的** config.yaml（gateway._gateway_config_home → get_hermes_home_override），
#        根 config 写了不生效——run23 实录档位只在根时各 profile 仍 report 档，轮换只
#        发建议不改会话，上下文继续涨到 126K/241K 被上游流截断。此处按 profile 逐份补
#        `session_rotation: mode: auto`（幂等；实现体=mux/mx_rotation_mode.py 单一事实源）。
mxp_rotation_mode() { # <mode> ；不传=auto
  python3 "$SCRIPT_DIR/mux/mx_rotation_mode.py" --mode "${1:-auto}" \
    "$HERMES_ROOT/config.yaml" --glob "$HERMES_ROOT/profiles/*/config.yaml" 2>/dev/null || true
}
_rot_out="$(mxp_rotation_mode auto)"
[ -n "$_rot_out" ] && log "会话轮换档位归一：${_rot_out}"

# ── 4d. config schema 对齐（v52 盖章，2026-11-07 specs/2026-11-07-sim-config-schema-align.md）──
# 三生成器（write_root_config/write_user_profile/write_agent_profile）仍产 legacy
# custom_providers（列表四键形态），宿主 v0.23.0 已全量迁 providers map＋_config_version: 52。
# 用产品自身 migrate_config 幂等盖章：兼容读取层 get_compatible_custom_providers 两种键
# 都认（按 name+base_url+model 去重），通道无感。护栏：变更键必须 ⊆ 三键白名单且版本戳
# 落地，违例回滚该份原件、告警跳过——fail-soft 不阻断 setup（与 4b/4c 同风格）。
_mxpy_schema=$(_mx_yaml_py) || _mxpy_schema=""
_schema_ok=0; _schema_skip=0
for _cfg in "$HERMES_ROOT/config.yaml" "$HERMES_ROOT"/profiles/*/config.yaml; do
  [ -f "$_cfg" ] || continue
  if [ -z "$_mxpy_schema" ]; then _schema_skip=$((_schema_skip+1)); continue; fi
  cp "$_cfg" "$_cfg.schema-align.bak"
  if HERMES_HOME="$(dirname "$_cfg")" MX_AGENT_SRC="$AGENT_SRC" "$_mxpy_schema" - "$_cfg" <<'PYN'
import os, shutil, sys, yaml
cfg_path = sys.argv[1]
sys.path.insert(0, os.environ.get('MX_AGENT_SRC') or '')
try:
    from hermes_cli.config import migrate_config
except Exception as exc:  # 依赖缺位＝该份跳过，不阻断 setup
    print(f'migrate_config 不可导入: {exc}', file=sys.stderr)
    sys.exit(1)
before = yaml.safe_load(open(cfg_path)) or {}
migrate_config(interactive=False, quiet=True)
after = yaml.safe_load(open(cfg_path)) or {}
allowed = ('_config_version', 'providers', 'custom_providers')
bad = [k for k in set(before) | set(after)
       if before.get(k) != after.get(k) and k not in allowed]
if bad or after.get('_config_version') is None:
    shutil.copy2(cfg_path + '.schema-align.bak', cfg_path)  # 违例回滚该份
    print(f'schema 迁移违例: changed={bad}', file=sys.stderr)
    sys.exit(1)
os.remove(cfg_path + '.schema-align.bak')  # 通过后清临时备份
PYN
  then _schema_ok=$((_schema_ok+1)); else _schema_skip=$((_schema_skip+1)); log "config schema 对齐跳过：${_cfg}（见 stderr，原件保留）"; fi
done
log "config schema 对齐：${_schema_ok} 份盖章，${_schema_skip} 份跳过"

# ── 4e. 重建初始化自愈（2026-11-27 run32 四轮烧机实录根治，spec 2026-11-27-sim-rebuild-init）──
# 空库 studio 有三道一次性初始化，缺一即烧机连败（run32 实录：账号激活门 ×2 + 浏览器锚点 ×1）：
# ①超管引导：webui DB 无活动超管时 reset-default-login（只写 SIM WEBUI_HOME，禁触宿主）；
# ②账号预激活：v0.8.30 激活门（ACCOUNT_PENDING_ACTIVATION/PROFILE_GRANT_REQUIRED）要求
#   matrix 交换建行的用户 status=active 且绑定 profile——run31 时代无此门，重建首启须
#   逐账号「首登建行→管理面激活+grant」，admin 交换账号（governance 判读 _gov_tok 来源）
#   同闸（run32 G1 判读「服务不可达」实锤=_gov_tok 空）。密码换 matrix token 走 creds
#   约定式（与上方登录段同源），激活走 PUT /api/auth/users/:id（超管闸）。
# ③浏览器锚点：PLAYWRIGHT_BROWSERS_PATH=$SIM_ROOT/pw-browsers 缺 chromium 时
#   npx playwright install chromium（采集链预检的回落引擎；宿主 Chrome 故障时唯一兜底）。
# 幂等：三项均「已满足即跳过」，反复跑 setup 无副作用。段内失败只告警不阻断（与 4b-4d 同风格）；
# 但 ②若整批失败会复现 G1 判读不可达——尾行自检 studio_login 并大声告警。
if [[ "$MX_ROLE" != "agent" ]]; then
  _HWUI_CLI="$(command -v hermes-web-ui || echo /opt/homebrew/bin/hermes-web-ui)"
  _webui_db="$WEBUI_HOME/hermes-web-ui.db"
  _sa=0
  if [[ -f "$_webui_db" ]]; then
    _sa=$(sqlite3 "file:$_webui_db?mode=ro" "SELECT count(*) FROM users WHERE role='super_admin' AND status='active'" 2>/dev/null || echo 0)
  fi
  if [ "$_sa" = "0" ]; then
    if HERMES_WEB_UI_HOME="$WEBUI_HOME" "$_HWUI_CLI" reset-default-login >/dev/null 2>&1; then
      log "超管引导：webui DB 无活动超管，已 reset-default-login（${_webui_db}）"
    else
      log "超管引导告警：reset-default-login 失败——治理判读链将不可用，人工检查 $_HWUI_CLI"
    fi
  fi
  _at=$(curl -sf -m 5 -X POST "http://127.0.0.1:${STUDIO_PORT}/api/auth/login" -H 'content-type: application/json' \
    -d '{"username":"admin","password":"123456"}' | python3 -c 'import json,sys; print(json.load(sys.stdin).get("token",""))' 2>/dev/null || true)
  if [ -n "$_at" ]; then
    _act=0; _skip=0
    for u in $(node_users); do
      _mt=$(mx_login "$u" "$(login_password_for "$u")" 2>/dev/null | tr -d '\n')
      [ -n "$_mt" ] || { _skip=$((_skip+1)); continue; }
      _uid=$(human_mxid "$u")
      printf '{"matrixAccessToken":"%s","matrixUserId":"%s","homeserverUrl":"%s"}' "$_mt" "$_uid" "$HS" \
        | curl -sf -m 5 -X POST "http://127.0.0.1:${STUDIO_PORT}/api/auth/matrix-login" -H 'content-type: application/json' --data @- >/dev/null 2>&1 || true
      _row=$(sqlite3 "file:$_webui_db?mode=ro" "SELECT id||'|'||status FROM users WHERE matrix_user_id='$_uid'" 2>/dev/null)
      _rid="${_row%%|*}"; _rst="${_row##*|}"
      [ "$_rst" = "active" ] && continue
      [ -n "$_rid" ] || { _skip=$((_skip+1)); continue; }
      _pr=$(curl -sf -m 5 -X PUT "http://127.0.0.1:${STUDIO_PORT}/api/auth/users/$_rid" \
        -H "authorization: Bearer $_at" -H 'content-type: application/json' \
        -d "{\"status\":\"active\",\"profiles\":[\"$u\"]}" 2>/dev/null) && _act=$((_act+1)) || _skip=$((_skip+1))
    done
    [ "$_act" -gt 0 ] && log "账号预激活：${_act} 个置 active+grant（跳过 ${_skip}——已激活或登录缺 token）"
    _govtok=$(curl -sf -m 5 -X POST "http://127.0.0.1:${STUDIO_PORT}/api/auth/matrix-login" -H 'content-type: application/json' \
      --data "$(printf '{"matrixAccessToken":"%s","matrixUserId":"%s","homeserverUrl":"%s"}' \
        "$(mx_login admin "$(login_password_for admin)" 2>/dev/null | tr -d '\n')" "$(human_mxid admin)" "$HS")" \
      | python3 -c 'import json,sys; print("1" if json.load(sys.stdin).get("token") else "0")' 2>/dev/null || echo 0)
    [ "$_govtok" = "1" ] || log "治理判读自检告警：admin 交换仍不可用（G1 判读链将走不可达兜底）——人工补激活 admin 交换账号"
  else
    log "账号预激活告警：admin 初始口令不可登录（超管引导缺位）——治理判读链与预激活整段跳过"
  fi
  if ! ls "$SIM_ROOT/pw-browsers"/chromium* >/dev/null 2>&1; then
    if ( cd "$HARNESS_ROOT" && PLAYWRIGHT_BROWSERS_PATH="$SIM_ROOT/pw-browsers" npx playwright install chromium >/dev/null 2>&1 ); then
      log "浏览器锚点：chromium 已装 $SIM_ROOT/pw-browsers（采集链回落引擎）"
    else
      log "浏览器锚点告警：playwright install 失败——采集链预检将拒绝开跑，人工执行 PLAYWRIGHT_BROWSERS_PATH=$SIM_ROOT/pw-browsers npx playwright install chromium"
    fi
  fi
  # 4f 模型车道自检（2026-11-28 七轮烧机实录，spec 2026-11-28-sim-plan-proc-sync）：cc-switch
  # 车道路由以故障转移队列为准（providers.in_failover_queue=1），仅建行不入队=通道永不路由
  # （11-27 恢复缺口实录）。队列空或成员无一健康即大声告警不阻断——车道属宿主共享面，修复
  # 走 cc-switch（换 key/调队列），供给段不代改。
  _ccdb="$HOME/.cc-switch/cc-switch.db"
  if [ -f "$_ccdb" ]; then
    _q=$(sqlite3 "$_ccdb" "SELECT count(*) FROM providers WHERE app_type='hermes' AND in_failover_queue=1" 2>/dev/null || echo 0)
    _qh=$(sqlite3 "$_ccdb" "SELECT count(*) FROM provider_health h JOIN providers p ON p.id=h.provider_id AND p.app_type=h.app_type WHERE p.app_type='hermes' AND p.in_failover_queue=1 AND h.is_healthy=1" 2>/dev/null || echo 0)
    if [ "$_q" = "0" ]; then
      log "模型车道告警：hermes 车道故障转移队列为空（in_failover_queue 全 0）——agent LLM 调用将全 503（11-27 实录），人工补队列成员"
    elif [ "$_qh" = "0" ]; then
      log "模型车道告警：hermes 车道队列成员当前无一健康（429/401 类）——agent 靠熔断冷却重试骑行，开跑前宜先恢复或换通道"
    else
      log "模型车道自检：队列 ${_q} 成员、健康 ${_qh}"
    fi
  else
    log "模型车道告警：cc-switch DB 缺席（${_ccdb}）——直连车道不可用"
  fi
fi

# ── 5. 每账号 2 块独立 kanban + team 围栏（按节点切片）───
# 围栏=全编制名册（2026-11-02 立法 specs/2026-11-02-board-fence-full-roster.md）：SIM 单
# home 内基名＋全部子编制 profile 都是合法领卡人（缺陷卡跨板指派子编制、修订卡指基名），
# 只挂板主单 profile 会整批 skipped_nonspawnable（run24 修运行态未修供给、run25 复发实锤）。
_roster=""
for u in $(node_users); do
  _roster="$_roster $u"
  for a in $(agents_of "$u"); do _roster="$_roster $(agent_profile "$u" "$a")"; done
done
for u in $(node_users); do
  for b in $(boards_of "$u"); do
    slug="${b%%:*}"; agent="${b##*:}"
    if [[ ! -d "$HERMES_ROOT/kanban/boards/$slug" ]]; then
      HERMES_HOME="$HERMES_ROOT" "$HERMES_BIN" kanban boards create "$slug" --name "$slug" >/dev/null \
        || fail "建板失败：$slug"
      log "已建板 $slug"
    fi
    # shellcheck disable=SC2086
    set_board_team "$slug" $_roster "$(agent_profile "$u" "$agent")"
    set_board_workdir "$slug" "$SIM_ROOT/workspaces/$u/aipaydev"
  done
done
# default 板 = 串板哨兵（G2 门禁要求全程零任务）
log "default 板保留为串板哨兵"

# ── 5a. studio user_profiles 重播（0→1 ACL 真值；mx-clean 2b2 清空后由此重建）──
#       每账号 = 本账号 profile（default）+ 两块板的 team agent profile；admin 是
#       super_admin 走角色旁路不映射。studio 用户行由 matrix-login 建号产生，
#       缺席即跳过（账号首次登录后重跑本脚本收敛）。幂等：先清后播。
#       查找键=matrix_user_id（2026-11-27 run32 根治：v0.8.30 起建行用户名带 hash
#       后缀 fanfan-<12hex>，按基名精确匹配恒落空→只清不播，grant 全灭致
#       PROFILE_GRANT_REQUIRED 连环——采集链三连败+G2 判读断的共因）。
WEBUI_DB="$WEBUI_HOME/hermes-web-ui.db"
if [ -f "$WEBUI_DB" ]; then
  mxp_sqlite "$WEBUI_DB" "delete from user_profiles;" || true
  _seeded=0
  for u in $(node_users); do
    _uid=$(mxp_sqlite "$WEBUI_DB" "select id from users where matrix_user_id='@${u}:${SERVER_NAME:-matrix.test}' limit 1;")
    [ -n "${_uid:-}" ] || continue
    mxp_sqlite "$WEBUI_DB" "insert or replace into user_profiles(user_id,profile_name,is_default,created_at) values(${_uid},'${u}',1,strftime('%s','now')*1000);" || true
    for a in $(agents_of "$u"); do
      if mxp_sqlite "$WEBUI_DB" "insert or replace into user_profiles(user_id,profile_name,is_default,created_at) values(${_uid},'$(agent_profile "$u" "$a")',0,strftime('%s','now')*1000);" ; then
        _seeded=$((_seeded+1))
      fi
    done
  done
  log "user_profiles 重播完成（agent 映射 ${_seeded} 条；studio 用户行缺席的账号登录后重跑收敛）"
fi

# ── 5b. 中央仓克隆（导演真值反查）+ 本机 bare 真值锚 + 每账号工作区 ──────────
# 克隆后立即剥掉 remote URL 里的 token：git clone <带token URL> 会把它永久写进每个
# clone 的 remote.origin.url——随后 runs.tar/workspaces.tar 归档与 push 失败时的
# stderr（进 relay/scenario 日志=证据链）都会带着凭据扩散
gh_clone_sanitize() { # <cloneDir>：token 只用于拉取，落盘 remote 一律还原无凭据形态
  git -C "$1" remote set-url origin "https://github.com/${GH_REPO}.git" 2>/dev/null || true
}
# ── 工作区 origin 单一性（run24 复盘驱动面批⑤，2026-11-02）──────────────
# 实录锚：run24 双仓分裂——部分 agent 工作区 origin 仍是 GitHub 真远端旧根，而驱动
# 真值锚（repo_has/branch_fresh/merge-base）查本机 central bare；四路系分推了 GitHub，
# 驱动一条都认不到（gate 判「未交付」，agent 自认已交付，双方各说各话）。
# 立法：所有工作区（以及导演 clone、工作树）的 origin 一律=本机 bare 单一入口；
# GitHub 只作 bare 的同步上游（保留为具名 remote `github`，仅供出入库搬运）。
CENTRAL_BARE="${MX_CENTRAL_BARE:-$SIM_ROOT/central-origin.git}"
mx_central_bare_ensure() {
  if [[ ! -d "$CENTRAL_BARE" ]]; then
    mkdir -p "$(dirname "$CENTRAL_BARE")"
    git init -q --bare "$CENTRAL_BARE" || fail "中央 bare 初始化失败：$CENTRAL_BARE"
    log "中央 bare 已建：${CENTRAL_BARE}"
  fi
  # 种子供给（首建/空仓）：从导演 clone 灌入分支——不带 token、不额外走网络。
  # 关键：刚 clone 的导演仓往往只有 refs/remotes/origin/*（无本地分支），旧写法只推
  # refs/heads/* 会推空（实测 WARN）。故先按远端跟踪引用铺底，再以本地分支覆盖同名
  # （本地若有 checkout 后提交则本地更新，后者为准）。
  if [[ -z "$(git -C "$CENTRAL_BARE" for-each-ref --count=1 refs/heads 2>/dev/null)" ]]; then
    local _rs="" _r
    _rs="$(git -C "$DIRECTOR_CLONE" for-each-ref --format='%(refname)' 'refs/remotes/origin/*' 2>/dev/null \
      | grep -v '/HEAD$' \
      | while IFS= read -r _r; do printf '+%s:refs/heads/%s ' "$_r" "${_r#refs/remotes/origin/}"; done)"
    [[ -n "$_rs" ]] && git -C "$DIRECTOR_CLONE" push -q "$CENTRAL_BARE" $_rs 2>/dev/null || true
    git -C "$DIRECTOR_CLONE" push -q "$CENTRAL_BARE" '+refs/heads/*:refs/heads/*' 2>/dev/null || true
    # HEAD 指 main（bare 缺省 HEAD=master 会让工作区 clone 报 "nonexistent ref" 且无 checkout）
    if git -C "$CENTRAL_BARE" rev-parse -q --verify refs/heads/main >/dev/null 2>&1; then
      git -C "$CENTRAL_BARE" symbolic-ref HEAD refs/heads/main 2>/dev/null || true
    fi
    if [[ -n "$(git -C "$CENTRAL_BARE" for-each-ref --count=1 refs/heads 2>/dev/null)" ]]; then
      log "中央 bare 已从导演 clone 种子化（分支谱系就位）"
    else
      log "WARN 中央 bare 种子化失败（导演 clone 无分支或推送失败）——工作区 origin 仍指向 bare，需人工补种"
    fi
  fi
}
mx_origin_to_bare() { # <repo-dir>：origin 指向本机 bare（幂等；GitHub 留作具名 remote）
  local _d="$1" _cur
  [[ -d "$_d/.git" ]] || return 0
  _cur="$(git -C "$_d" remote get-url origin 2>/dev/null || true)"
  if [[ "$_cur" != "$CENTRAL_BARE" ]]; then
    # GitHub 出口保留为 `github` 具名 remote（缺省 clone 时才挂；既有 origin 若是 GitHub 也记下来）
    if ! git -C "$_d" remote get-url github >/dev/null 2>&1; then
      case "$_cur" in
        https://github.com/*) git -C "$_d" remote add github "$_cur" 2>/dev/null || true ;;
        *) git -C "$_d" remote add github "https://github.com/${GH_REPO}.git" 2>/dev/null || true ;;
      esac
    fi
    git -C "$_d" remote set-url origin "$CENTRAL_BARE" 2>/dev/null \
      || git -C "$_d" remote add origin "$CENTRAL_BARE" 2>/dev/null || true
    log "origin 归一：${_d}（${_cur:-空} → ${CENTRAL_BARE}）"
  fi
}
if [[ ! -d "$DIRECTOR_CLONE/.git" ]]; then
  mkdir -p "$(dirname "$DIRECTOR_CLONE")"
  git clone -q "$(gh_clone_url)" "$DIRECTOR_CLONE" || fail "中央仓克隆失败（github token 见 gh_token 链）"
  gh_clone_sanitize "$DIRECTOR_CLONE"
  log "中央仓已克隆：${DIRECTOR_CLONE}（remote URL 已剥 token）"
fi
# 多机分工（MX_NODE 层）：agent 节点以 GitHub 为中枢（本机 bare 只有导演机那份，各节点
# 各建一份会让「谁推的算数」再次漂移），只在导演/单机路径建 bare 并归一。
if [[ "$MX_ROLE" == "agent" ]]; then
  log "MX_ROLE=agent：工作区 origin 保持 GitHub 中枢（本机 bare 立法只在导演/单机生效）"
else
  mx_central_bare_ensure
  mx_origin_to_bare "$DIRECTOR_CLONE"
fi
# 治理基线接线（2026-10-04 台账与规则页 404 实锤）：studio 的 resolveRosterFile 从服务目录
# 向上探测 <dir>/runtime/governance；SIM 根软链到中央仓 runtime/governance（单一事实源、
# agent 侧继续 git 版本化），三数据源（能力台账/决策规则/状态本体）随装即在。
# 24h 审查：原先嵌在首装守卫内——存量 SIM_ROOT（mx-clean 不删中央仓克隆）永不重放，
# 404 只在全新装机被修；两条命令自身幂等，移出守卫每轮供给。
mkdir -p "$SIM_ROOT/runtime"
mxp_link_dir "$SIM_ROOT/central/$MX_CENTRAL_NAME/runtime/governance" "$SIM_ROOT/runtime/governance"
for u in $(node_users); do
  WS=$(workspace "$u")
  if [[ ! -d "$WS/.git" ]]; then
    mkdir -p "$(dirname "$WS")"
    # 导演/单机：从本机 bare 克隆（run24 复盘批⑤）——origin 生来就是真值锚，且不带任何
    # token；旧实现从 gh_clone_url 克隆再剥 token，origin 仍是 GitHub，四路系分推了驱动
    # 认不到的远端（run24 双仓分裂实录）。agent 节点沿用 GitHub 中枢（多机跨节点真值）。
    if [[ "$MX_ROLE" == "agent" ]]; then
      git clone -q "$(gh_clone_url)" "$WS" || fail "账号工作区克隆失败：$u"
    else
      git clone -q "$CENTRAL_BARE" "$WS" || fail "账号工作区克隆失败：${u}（bare=${CENTRAL_BARE}）"
    fi
    # [LEAD-MERGE] 客户端守门（2026-10-18 立法 run21 三文件冲突实录）：工作区本地
    # pre-push 钩子——直推 integration/* 须含 [LEAD-MERGE] 标记，fixer 推 fix/DEF-X
    # 分支不受限。中央仓本地化前的可执行层（服务端 pre-receive 已备 git-hooks/）。
    cp "$HARNESS_ROOT/mux/git-hooks/pre-push-client" "$WS/.git/hooks/pre-push" 2>/dev/null \
      && chmod +x "$WS/.git/hooks/pre-push" || true
    [[ "$MX_ROLE" == "agent" ]] && gh_clone_sanitize "$WS" || true
    git -C "$WS" -c user.name="$u" -c user.email="$u@aipaydev.local" config user.name "$u"
    git -C "$WS" -c user.name="$u" -c user.email="$u@aipaydev.local" config user.email "$u@aipaydev.local"
    log "账号工作区就绪：${WS}（origin=$(git -C "$WS" remote get-url origin 2>/dev/null)）"
  fi
  # 存量工作区 origin 归一（幂等）：上轮遗留的 GitHub origin 一律拉回 bare——
  # 这是「四路系分推 GitHub、驱动认不到」的根治点（run24 复盘批⑤）。
  [[ "$MX_ROLE" == "agent" ]] || mx_origin_to_bare "$WS"
done

# ── 6. fleet-manifest ───────────────────────────────────
write_fleet_manifest
log "fleet-manifest.json 就绪"

log "=== mx-setup 完成 ==="
log "下一步：mx-up.sh 拉起单 gateway（${GW_PORT}）+ 单 studio（${STUDIO_PORT}），mx-smoke.sh 走门禁"
