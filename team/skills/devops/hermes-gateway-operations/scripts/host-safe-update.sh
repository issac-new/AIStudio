#!/usr/bin/env bash
# host-safe-update.sh — 把一次 `hermes update` 关进可回滚的事务。
#
# 解决的问题：检出树（~/.hermes/hermes-agent）带着未提交的覆盖层时，`hermes update`
# 先 `git stash push --include-untracked`，更新后三方合并恢复，结果与认证镜像不一致。
# 本脚本按固定顺序做事，失败就回到回滚点：
#   停看门狗 → 持树写锁 → 还原成发行版纯净态 → 更新 → 认证管线 → 验证 →
#   等回合归零后用官方命令重启网关 → 放锁、装回看门狗、写回执。
#
# 两个时序事实（依据见仓内规格 2026-12-06-host-safe-update-wrapper）：
#   - 管线脚本自己取树写锁，锁被持有就空转并返回 0，所以调它之前必须放锁；
#   - 更新器退出时、管线尾段都会把看门狗装回去，所以更新之后要再停一次。
#
# 用法：
#   host-safe-update.sh                            # 预演：只读预检并打印阶段清单
#   host-safe-update.sh --apply                    # 执行
#   host-safe-update.sh --apply --skip-update       # 演练：不跑更新器，只做还原→管线→验证→重启
#   host-safe-update.sh --apply --allow-untracked   # 树上有不属于镜像的未跟踪文件时放行
#
# 退出码：0 成功；1 用法错误；2 预检拒绝（零写操作）；3 执行失败（已回滚，或失败发生在
#         改动之前）；4 树已更新并认证，但有一步要人工跟进（网关未重启或未确认、
#         看门狗没能恢复）。
#
# 兼容 macOS 自带 bash 3.2：不用关联数组、${var,,}、mapfile、&>>。
# 约束：只读写 $HSU_HOME 之下的路径；不读 HERMES_HOME（它指的是某个 profile）。

set -uo pipefail

# ── 配置（全部可被环境变量替换，测试用临时目录）────────────────────────────────
HSU_HOME="${HSU_HOME:-$HOME/.hermes}"
HSU_HERMES="${HSU_HERMES:-hermes}"
HSU_PYTHON="${HSU_PYTHON:-python3}"
HSU_MIN_FREE_GB="${HSU_MIN_FREE_GB:-10}"
HSU_LOG_DIR="${HSU_LOG_DIR:-$HSU_HOME/logs/safe-update}"
HSU_DRAIN_MAX_WAIT="${HSU_DRAIN_MAX_WAIT:-600}"
HSU_DRAIN_POLL="${HSU_DRAIN_POLL:-5}"
HSU_RESTART_WAIT="${HSU_RESTART_WAIT:-180}"
HSU_STATUS_WAIT="${HSU_STATUS_WAIT:-60}"
AISTUDIO_ROOT="${AISTUDIO_ROOT:-}"

TREE="$HSU_HOME/hermes-agent"
OVERLAY="$HSU_HOME/patches/overlay.py"
PIPELINE="$HSU_HOME/patches/apply-source-patches.sh"
GATE_LIB="$HSU_HOME/patches/lib/tree_write_gate.sh"
QUIESCE="$HSU_HOME/bin/pre-update-quiesce.sh"
STORE="$HSU_HOME/cache/overlay-certified"
UPDATE_MARKER="$HSU_HOME/.hermes-update-in-progress"
UPDATE_LOCK="$TREE/.git/hermes-update.lock"

# 更新日志里不该出现的字样。纯净态下更新器不会储藏；本次储藏并恢复时它打印的是
# stashing / Restoring / restored on top，不含 stashed。
UPDATE_BAD_RE='did NOT restore|stashed|stashing before update|Restoring local changes|restored on top of the updated codebase|interrupted'
# 历史遗留自动储藏的提示，与本次无关。
UPDATE_EXEMPT_RE='stashed by earlier updates and never'
# 管线输出里「未认证」的字样；SKIP 两句表示管线根本没跑。
PIPE_SKIP_RE='SKIP run:|SKIP: checkout busy'
PIPE_PARTIAL_RE='CONFLICT|STAMP-SKIPPED|SKIPPED'
# gateway status 的在运行字样有三种形态；它的退出码恒为 0，不能当判据。
STATUS_RUNNING_RE='Gateway is running|Gateway is supervised by launchd|[Dd]etached (fallback|gateway) process is running'

# ── 运行态 ────────────────────────────────────────────────────────────────────
MODE="dry-run"
SKIP_UPDATE=0
ALLOW_PARTIAL=0
ALLOW_BASELINE_MISMATCH=0
ALLOW_UNTRACKED=0

RUN_DIR=""
STAMP=""
STARTED_TS=0
STARTED_AT=""
CUR_STAGE="启动"
STAGE_T0=0
STAGE_OPEN=0
STAGES=""

FINISHED=0
STOPPED=0            # 调用过 stop：退出时必须 start（先置位再调用，信号打断了 stop 也要装回）
PRISTINE=0           # 阶段 4 动过树：失败时要恢复覆盖层
CERTIFIED=0          # 阶段 7 通过：此后失败不回滚
RB_DELETED=""        # 回滚时删掉的覆盖层新建文件（与阶段 4 的 DELETED 分开记，回执里两份都留）
SIGNAL_NAME=""
RESULT="ok"
EXIT_CODE=0

PF_HEAD=""
PF_TAG=""
PF_IMAGE=""
PF_FREE_KB=0
PF_BASELINE=""
PF_FOREIGN_COUNT=0
PF_CREATED_COUNT=0

RB_HEAD=""
RB_DESCRIBE=""
RB_IMAGE=""
RB_RELEASE=""

DELETED=""
KEPT_UNTRACKED=""
UPDATE_RC=""
BAD_TOKENS=""
PIPE_RC=""
PIPE_VERDICT=""
PIPE_EVIDENCE=""
NEW_HEAD=""
NEW_TAG=""
NEW_IMAGE=""
DRAIN_LAST=""
RESTART_RC=""
STATUS_RC=""
PIDS_BEFORE=""
PIDS_AFTER=""
ROLLBACK_ATTEMPTED=0
ROLLBACK_NOTES=""
WARNINGS=""
FAIL_STAGE=""
FAIL_REASON=""

usage() {
  cat <<'EOF'
用法：host-safe-update.sh [--dry-run|--apply] [旗标]

  --dry-run                  默认。只做只读预检并打印阶段清单，不写任何东西
  --apply                    执行
  --skip-update              不跑更新器（演练：还原→管线→验证→重启）
  --allow-partial            管线报告部分镜像后继续（默认判失败并回滚）
  --allow-baseline-mismatch  仓内基线与宿主版本不一致时放行（默认拒绝）
  --allow-untracked          树上有不属于认证镜像的未跟踪文件时放行（默认在预检拒绝）
  -h, --help                 本说明

环境变量（都有默认值）：HSU_HOME HSU_HERMES HSU_PYTHON AISTUDIO_ROOT
HSU_MIN_FREE_GB HSU_LOG_DIR HSU_DRAIN_MAX_WAIT HSU_DRAIN_POLL
HSU_RESTART_WAIT HSU_STATUS_WAIT

退出码：0 成功；1 用法错误；2 预检拒绝；3 执行失败（已回滚或尚未改动）；
        4 树已更新并认证，但有一步要人工跟进。
EOF
}

# ── 日志与阶段记录 ────────────────────────────────────────────────────────────
log() {  # 打到终端；运行目录建立后同时追加到 run.log
  local line
  line="[$(date '+%H:%M:%S')] $*"
  printf '%s\n' "$line"
  if [ -n "$RUN_DIR" ]; then printf '%s\n' "$line" >> "$RUN_DIR/run.log"; fi
  return 0
}

hint() { printf '  提示：%s\n' "$*"; }

warn() {
  WARNINGS="${WARNINGS}${WARNINGS:+$'\n'}$*"
  log "⚠ $*"
  return 0
}

stage_begin() {
  CUR_STAGE="$1"
  STAGE_T0=$(date +%s)
  STAGE_OPEN=1
  log "── $1"
}

stage_end() {  # $1 结果 $2 说明；一个阶段只记第一次
  local detail
  detail=$(printf '%s' "${2:-}" | tr '\t\n\r' '   ')
  if [ "$STAGE_OPEN" = 1 ]; then
    STAGES="${STAGES}${CUR_STAGE}"$'\t'"$1"$'\t'"$(( $(date +%s) - STAGE_T0 ))"$'\t'"${detail}"$'\n'
    STAGE_OPEN=0
  fi
  return 0
}

# ── 取数函数 ──────────────────────────────────────────────────────────────────
# GIT_OPTIONAL_LOCKS=0：只读命令不借机刷新索引，不在别人的更新窗口里抢 index.lock
git_tree() { GIT_OPTIONAL_LOCKS=0 git -C "$TREE" "$@"; }

git_head() { git_tree rev-parse HEAD 2>/dev/null; }

short10() { printf '%s' "$1" | cut -c1-10; }

# overlay.py 的默认家目录是写死的，不跟随 HSU_HOME，必须显式传 --home。
# -I -B 与管线调用它的方式一致：隔离模式、不落字节码。
overlay() { "$HSU_PYTHON" -I -B "$OVERLAY" --home "$HSU_HOME" "$@"; }

# 读一次 overlay.py status：OV_RC 退出码，OV_IMAGE 镜像 id，OV_VERIFY verify 结果，
# OV_HEAD 取前 10 位，OV_OUT 全文。
overlay_status() {
  OV_RC=0
  OV_OUT=$(overlay status 2>&1) || OV_RC=$?
  OV_IMAGE=$(printf '%s\n' "$OV_OUT" | sed -n 's/^image: \([0-9a-f]*\) built .*/\1/p' | sed -n '1p')
  OV_VERIFY=$(printf '%s\n' "$OV_OUT" | sed -n 's/^verify: \([A-Z]*\) .*/\1/p' | sed -n '1p')
  OV_HEAD=$(printf '%s\n' "$OV_OUT" | sed -n 's/^verify: [A-Z]* head=\([0-9a-f]*\) .*/\1/p' | sed -n '1p')
  return 0
}

# 退出码：0=被持有（或读不到，按被占用处理） 1=空闲。探测方式与看门狗同源：
# 非阻塞排他锁能加上就是空闲，加不上就是有活着的持有者；探测本身不改变占有状态。
update_lock_held() {
  [ -e "$1" ] || return 1
  "$HSU_PYTHON" -I -B - "$1" <<'PY'
import fcntl, os, sys
try:
    try:
        fd = os.open(sys.argv[1], os.O_RDWR)
    except OSError:
        fd = os.open(sys.argv[1], os.O_RDONLY)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            fcntl.flock(fd, fcntl.LOCK_UN)
        except OSError:
            sys.exit(0)
        sys.exit(1)
    finally:
        os.close(fd)
except OSError:
    sys.exit(2)
PY
}

update_in_progress() {
  [ -e "$UPDATE_MARKER" ] && return 0
  local rc
  update_lock_held "$UPDATE_LOCK"
  rc=$?
  [ "$rc" -eq 1 ] && return 1
  return 0
}

# HEAD 上的发行版标签（形如 v0.23.6）；HEAD 不在这样的标签上则输出空。
# 同一提交挂多个标签时 describe 可能挑中别的，此时改取挂在该提交上的第一个同形标签
# （与 overlay.py 的 release_base 同口径）。
release_tag_at_head() {
  local tag
  tag=$(git_tree describe --tags --exact-match HEAD 2>/dev/null | sed -n '1p')
  if grep -Eq '^v[0-9]+(\.[0-9]+)+$' <<< "$tag"; then
    printf '%s' "$tag"
    return 0
  fi
  git_tree tag --points-at HEAD 2>/dev/null | grep -E '^v[0-9]+(\.[0-9]+)+$' | sed -n '1p'
  return 0
}

# 读进行中的回合数。退出码沿用技能文档的判据：0=没有回合 10=还有回合 2=网关没应答
# 3=读取出错；2、3 一律按「有工作在跑」处理。输出一行 COUNT，外加若干行 ITEM。
# 只读动作，不改变网关状态。
active_work_probe() {
  "$HSU_PYTHON" -I -B - "$HSU_HOME" <<'PY'
import json, os, socket, sys
home = sys.argv[1]
def bail(code, detail):
    print("COUNT ? %s" % detail)
    sys.exit(code)
path = os.path.join(home, "gateway.sock")
if not os.path.exists(path):
    # 家目录路径过长时网关把套接字放在别处，用 gateway.sock.path 指针文件指过去
    pointer = os.path.join(home, "gateway.sock.path")
    try:
        with open(pointer, encoding="utf-8-sig") as handle:
            path = handle.read().strip()
    except OSError:
        path = ""
    if not path or not os.path.exists(path):
        bail(2, "no-socket")
try:
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    sock.settimeout(6)
    sock.connect(path)
    sock.sendall(b'{"verb":"active-work","id":1,"protocol":1}\n')
    buf = b""
    while b"\n" not in buf:
        chunk = sock.recv(65536)
        if not chunk:
            break
        buf += chunk
    reply = json.loads(buf.decode())
except Exception as exc:
    bail(2, "no-answer %s" % type(exc).__name__)
if not isinstance(reply, dict) or not reply.get("ok"):
    bail(3, "reply-error %s" % (reply.get("error") if isinstance(reply, dict) else "not-a-dict"))
work = (reply.get("result") or {}).get("active_work") or []
for item in work:
    print("ITEM %s" % json.dumps(item, ensure_ascii=False, sort_keys=True))
print("COUNT %d" % len(work))
sys.exit(0 if not work else 10)
PY
}

# SPECS 清单（补丁文件名，每行一个）。解析口径同 overlay.py 的 load_specs：
# 先去掉 # 注释，再从 SPECS=( 到右括号之间取带引号的 .patch 名。
specs_entries() {
  awk '
    { sub(/#.*/, "") }
    !inside && index($0, "SPECS=(") { inside = 1; sub(/^.*SPECS=\(/, "") }
    inside {
      line = $0
      while (match(line, /"[^"]+\.patch"/)) {
        print substr(line, RSTART + 1, RLENGTH - 2)
        line = substr(line, RSTART + RLENGTH)
      }
      if (index($0, ")")) exit
    }' "$PIPELINE" 2>/dev/null
  return 0
}

# 镜像清单里 kind=created 的路径（覆盖层新建、发行版没有的文件），每行一个。
# $1=镜像 id。清单读不到时回退：SPECS 里各补丁触及、且发行版提交里没有的路径。
created_paths() {
  local manifest="$STORE/images/$1/manifest.json"
  if [ ! -f "$manifest" ]; then manifest="$STORE/current/manifest.json"; fi
  if [ -f "$manifest" ]; then
    "$HSU_PYTHON" -I -B - "$manifest" <<'PY' && return 0
import json, sys
try:
    with open(sys.argv[1], encoding="utf-8") as handle:
        files = (json.load(handle) or {}).get("files") or {}
except (OSError, ValueError):
    sys.exit(3)
for rel, meta in files.items():
    if isinstance(meta, dict) and meta.get("kind") == "created":
        print(rel)
PY
  fi
  created_paths_from_specs
}

created_paths_from_specs() {
  local home_canon specs rel patch numstat path
  home_canon=$(cd "$HSU_HOME" 2>/dev/null && pwd -P) || return 1
  specs=$(specs_entries)
  [ -n "$specs" ] || return 1
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    patch="$HSU_HOME/patches/$rel"
    [ -f "$patch" ] || continue
    # 在任何仓库之外解析补丁（口径同 overlay.py 的 _outside_repo）：只读补丁文本，不碰任何索引
    numstat=$(GIT_CEILING_DIRECTORIES="$home_canon" git -C "$HSU_HOME/patches" apply --numstat -- "$patch" 2>/dev/null) || continue
    while IFS=$'\t' read -r _add _del path; do
      [ -n "$path" ] || continue
      case "$path" in *'=>'*) continue ;; esac
      path="${path#a/}"; path="${path#b/}"
      git_tree cat-file -e "$RB_RELEASE:$path" 2>/dev/null && continue
      printf '%s\n' "$path"
    done <<< "$numstat"
  done <<< "$specs"
  return 0
}

current_image_id() {
  local target
  target=$(readlink "$STORE/current" 2>/dev/null) || return 1
  printf '%s' "${target#images/}"
}

# 仓内 hermes-agent 基线版本：vendor/VENDOR.md 里 `| hermes-agent |` 行的版本列
aistudio_baseline() {
  [ -n "$AISTUDIO_ROOT" ] || return 1
  grep -E '^\|[[:space:]]*hermes-agent[[:space:]]*\|' "$AISTUDIO_ROOT/vendor/VENDOR.md" 2>/dev/null \
    | sed -n '1p' | awk -F'|' '{ gsub(/[ `]/, "", $4); print $4 }'
}

# ── 树写锁 ────────────────────────────────────────────────────────────────────
lock_release() {
  if type gate_release_lock >/dev/null 2>&1; then gate_release_lock "$TREE"; fi
  return 0
}

# 树写锁此刻是否由本进程持有（holder 里记的是本脚本的 pid）。
# gate_take_lock 对「目录已存在」一律返回失败，分不清是别人持有还是自己持有，所以要单独判。
lock_held_by_me() {
  [ "$(sed -n 's/^pid=//p' "$TREE/.write-lock/holder" 2>/dev/null)" = "$$" ]
}

# ── 还原纯净的三步 ────────────────────────────────────────────────────────────
# 只删「覆盖层新建、且此刻没有被 git 跟踪」的文件。发行版自带的文件、目录、
# 越界路径都不动；删完把因此变空、且发行版里没有的目录收掉（rmdir 只收得动空目录）。
# stdin=候选路径，每行一个；$1=发行版提交。每删掉一个就把路径打到 stdout。
delete_overlay_files() {
  local release="$1" rel target parent
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    case "$rel" in
      /*|..|../*|*/..|*/../*|.git|.git/*) continue ;;
    esac
    target="$TREE/$rel"
    if [ ! -e "$target" ] && [ ! -L "$target" ]; then continue; fi
    if [ -d "$target" ] && [ ! -L "$target" ]; then continue; fi
    git_tree cat-file -e "$release:$rel" 2>/dev/null && continue
    if rm -f "$target"; then
      printf '%s\n' "$rel"
      parent=$(dirname "$target")
      while [ "$parent" != "$TREE" ] && [ "$parent" != "/" ]; do
        if git_tree cat-file -e "$release:${parent#"$TREE"/}" 2>/dev/null; then break; fi
        rmdir "$parent" 2>/dev/null || break
        parent=$(dirname "$parent")
      done
    fi
  done
  return 0
}

# 镜像新建的路径与「此刻 git 看得见的未跟踪文件」的交集或差集。
# $1=镜像新建路径（每行一个）$2=left（交集：没删掉的）或 kept（差集：不属于镜像的）
created_vs_untracked() {
  awk -v mode="$2" 'FNR==1 { n++ } n==1 { created[$0]=1; next } ($0 in created) == (mode == "left")' \
    <(printf '%s\n' "$1") <(git_tree ls-files --others --exclude-standard)
  return 0
}

# 还原纯净后剩下的状态行。自己持有的树写锁是树内的一个目录，宿主的忽略规则里
# 没有它，持锁期间必然出现在 porcelain 里，这一行不算。
pristine_status() {
  git_tree status --porcelain --untracked-files=normal 2>/dev/null | grep -v '^?? \.write-lock/$'
  return 0
}

# ══ 预检（只读）════════════════════════════════════════════════════════════════
reject() {  # $1 原因
  log "✗ 预检不通过：$1"
  FAIL_STAGE="0 预检"
  FAIL_REASON="$1"
  stage_end "rejected" "$1"
  return 0
}

free_gb_text() {
  awk -v kb="$PF_FREE_KB" 'BEGIN { printf "%.1f", kb / 1048576 }'
}

preflight() {
  stage_begin "0 预检"
  local f cur_release avail_kb baseline created foreign

  for f in "$OVERLAY" "$PIPELINE" "$GATE_LIB" "$QUIESCE"; do
    if [ ! -f "$f" ]; then
      reject "缺少宿主脚本：$f"
      return 1
    fi
  done
  if ! grep -q '^gate_take_lock()' "$GATE_LIB" 2>/dev/null || ! grep -q '^gate_release_lock()' "$GATE_LIB" 2>/dev/null; then
    reject "树写锁库不对：$GATE_LIB 里没有 gate_take_lock / gate_release_lock"
    return 1
  fi
  if [ ! -e "$TREE/.git" ]; then
    reject "检出树不是 git 仓库：$TREE"
    return 1
  fi

  # 无在途更新：标记不存在，内核锁不存在或没有被持有
  if [ -e "$UPDATE_MARKER" ]; then
    reject "有更新正在进行：$UPDATE_MARKER 存在"
    return 1
  fi
  update_lock_held "$UPDATE_LOCK"
  case $? in
    0) reject "更新占有着检出树：$UPDATE_LOCK 被内核锁持有"; return 1 ;;
    2) reject "读不到更新锁 ${UPDATE_LOCK}，按被占用处理"; return 1 ;;
  esac

  # 树当前是认证镜像：只有树上的内容全部可由镜像重现，才允许还原纯净
  overlay_status
  if [ "$OV_RC" -ne 0 ] || [ "$OV_VERIFY" != "PASS" ]; then
    reject "树当前不是认证镜像（verify=${OV_VERIFY:-读不到}，overlay.py status 退出码 ${OV_RC}）"
    hint "先修复再更新：python3 $OVERLAY repair，然后确认 verify 为 PASS"
    return 1
  fi

  # HEAD 在发行版标签上
  PF_HEAD=$(git_head)
  PF_TAG=$(release_tag_at_head)
  if [ -z "$PF_HEAD" ] || [ -z "$PF_TAG" ]; then
    reject "HEAD 不在发行版标签上（git describe --tags --exact-match HEAD 没有给出形如 vX.Y.Z 的标签）"
    return 1
  fi
  cur_release=$(git_tree rev-parse "$PF_TAG^{commit}" 2>/dev/null)
  if [ "$cur_release" != "$PF_HEAD" ]; then
    reject "HEAD 与标签 $PF_TAG 指向的提交不一致"
    return 1
  fi
  if [ -n "$OV_HEAD" ] && [ "$OV_HEAD" != "$(short10 "$PF_HEAD")" ]; then
    reject "预检期间 HEAD 发生了变化（overlay.py 读到 ${OV_HEAD}，git 读到 $(short10 "$PF_HEAD")）"
    return 1
  fi
  PF_IMAGE="$OV_IMAGE"
  RB_RELEASE="$cur_release"

  # 检出树所在盘的可用空间
  avail_kb=$(df -Pk "$TREE" 2>/dev/null | awk 'NR==2 { print $4 }')
  case "$avail_kb" in
    ''|*[!0-9]*)
      reject "读不到 $TREE 所在盘的可用空间（df）"
      return 1
      ;;
  esac
  PF_FREE_KB="$avail_kb"
  if [ "$avail_kb" -lt $(( HSU_MIN_FREE_GB * 1024 * 1024 )) ]; then
    reject "检出树所在盘可用空间不足：$(free_gb_text) GB，阈值 ${HSU_MIN_FREE_GB} GB"
    return 1
  fi

  # 仓内基线：--skip-update 时版本不会变，等式在这里就能核；带更新时留到阶段 7
  baseline=$(aistudio_baseline)
  if [ -n "$AISTUDIO_ROOT" ]; then
    if [ -z "$baseline" ]; then
      reject "读不到仓内 hermes-agent 基线版本：$AISTUDIO_ROOT/vendor/VENDOR.md 里没有 hermes-agent 表格行"
      return 1
    fi
    if [ "$SKIP_UPDATE" = 1 ] && [ "$baseline" != "$PF_TAG" ] && [ "$ALLOW_BASELINE_MISMATCH" = 0 ]; then
      reject "仓内基线 $baseline 与宿主当前版本 $PF_TAG 不一致：先做仓内换血（vendor/hermes-agent 基线 == 目标版本）再跑"
      return 1
    fi
  fi
  PF_BASELINE="$baseline"

  # 不属于镜像的未跟踪文件：还原纯净后它们还在，会让 porcelain 不为空
  created=$(created_paths "$PF_IMAGE")
  if [ -z "$created" ]; then
    reject "读不到镜像清单（manifest.json 读不到，SPECS 回退也没有结果），无法精确还原纯净"
    hint "先跑一次认证管线重建镜像：bash $PIPELINE"
    return 1
  fi
  PF_CREATED_COUNT=$(printf '%s\n' "$created" | grep -c .)
  foreign=$(created_vs_untracked "$created" kept | sort)
  PF_FOREIGN_COUNT=$(printf '%s\n' "$foreign" | grep -c .)
  if [ "$PF_FOREIGN_COUNT" -gt 0 ] && [ "$ALLOW_UNTRACKED" = 0 ]; then
    reject "树上有 $PF_FOREIGN_COUNT 个不属于认证镜像的未跟踪文件，例如：$(printf '%s\n' "$foreign" | sed -n '1,3p' | tr '\n' ' ')"
    hint "它们不在镜像管辖内，本脚本不会删；带着它们，还原纯净后 git status --porcelain 不为空"
    hint "确认它们不会被新版覆盖后，加 --allow-untracked 放行（文件逐个记入回执）；或者先人工清理"
    return 1
  fi

  stage_end "ok" "verify PASS head=$(short10 "$PF_HEAD") tag=$PF_TAG image=${PF_IMAGE:-?} free=$(free_gb_text)GB created=$PF_CREATED_COUNT foreign=$PF_FOREIGN_COUNT"
  log "✓ 预检通过：HEAD $(short10 "$PF_HEAD")（${PF_TAG}），认证镜像 ${PF_IMAGE:-未知}，verify PASS"
  log "  将删除 $PF_CREATED_COUNT 个镜像新建的文件；不属于镜像的未跟踪文件 $PF_FOREIGN_COUNT 个"
  return 0
}

flags_text() {  # 本次运行带上的旗标（原样转述给「确认后执行」那一行）
  local text=""
  [ "$SKIP_UPDATE" = 1 ] && text="$text --skip-update"
  [ "$ALLOW_PARTIAL" = 1 ] && text="$text --allow-partial"
  [ "$ALLOW_BASELINE_MISMATCH" = 1 ] && text="$text --allow-baseline-mismatch"
  [ "$ALLOW_UNTRACKED" = 1 ] && text="$text --allow-untracked"
  printf '%s' "$text"
  return 0
}

print_proof() {
  local step5
  if [ "$SKIP_UPDATE" = 1 ]; then
    step5="  5 更新          （--skip-update：不跑更新器）"
  else
    step5="  5 更新          hermes update --yes --no-gateway-restart，然后再停一次看门狗"
  fi
  log "=== 预演：预检通过，未做任何改动 ==="
  log "  检出树        $TREE"
  log "  回滚点        HEAD $(short10 "$PF_HEAD")（${PF_TAG}），镜像 ${PF_IMAGE:-未知}"
  log "  可用空间      $(free_gb_text) GB（阈值 ${HSU_MIN_FREE_GB} GB）"
  log "  仓内基线      ${PF_BASELINE:-未核对（未给 AISTUDIO_ROOT）}"
  log "  将删除        $PF_CREATED_COUNT 个镜像新建的文件"
  log "  非镜像未跟踪  $PF_FOREIGN_COUNT 个$([ "$ALLOW_UNTRACKED" = 1 ] && printf '（--allow-untracked：放行）')"
  log "  日志目录      $HSU_LOG_DIR/<时间戳>/"
  log "将执行的阶段："
  printf '%s\n' \
    "  1 停看门狗      pre-update-quiesce.sh stop" \
    "  2 取树写锁      gate_take_lock" \
    "  3 记回滚点      HEAD、git describe、镜像 id" \
    "  4 还原纯净      git reset --hard <发行版提交>，只删 $PF_CREATED_COUNT 个镜像新建的文件" \
    "$step5" \
    "  5b 再停看门狗   更新器退出时会把看门狗装回去" \
    "  6 管线          放锁 → OVERLAY_TRIGGER=safe-update apply-source-patches.sh → 取回锁" \
    "  7 验证          overlay.py status 的 verify 为 PASS，HEAD 等于新发行版提交" \
    "  8 重启网关      等进行中的回合归零（上限 ${HSU_DRAIN_MAX_WAIT} 秒）→ hermes gateway restart → 确认 gateway status" \
    "  9 收尾          放锁、pre-update-quiesce.sh start、写回执"
  log "确认无误后执行：bash $0 --apply$(flags_text)"
}

# ══ 统一出口 ════════════════════════════════════════════════════════════════════
# $1 阶段 $2 原因。先回滚（仅阶段 4 到 7），再放锁、装回看门狗、写回执、非零退出。
fail() {
  local code=3
  FAIL_STAGE="$1"
  FAIL_REASON="$2"
  stage_end "failed" "$2"
  log "✗ [$1] $2"
  if [ "$CERTIFIED" = 1 ]; then
    # 走到这里代码已更新并通过认证，回滚反而让运行中的网关新旧模块混用，所以不回滚
    RESULT="certified-needs-followup"
    code=4
    log "  树已更新并通过认证，没有回滚。人工跟进后执行：hermes gateway restart"
  else
    RESULT="failed"
    if [ "$PRISTINE" = 1 ]; then rollback; fi
  fi
  if [ -n "$SIGNAL_NAME" ]; then RESULT="${RESULT}+interrupted"; fi
  finish "$code"
}

rb_note() {
  ROLLBACK_NOTES="${ROLLBACK_NOTES}${ROLLBACK_NOTES:+$'\n'}$*"
  log "  [回滚] $*"
  return 0
}

# 把一份「每行一个元素」的清单落成文件：清单为空就是空文件，不为空时末尾带换行。
# 命令替换会吃掉末尾换行，直接 printf 进文件会少一个换行，逐行比对的读取方就对不上。
write_list() {  # $1=文件 $2=清单
  : > "$1"
  [ -n "$2" ] && printf '%s\n' "$2" >> "$1"
  return 0
}

# 把树还原成某个发行版提交的纯净态：已跟踪文件回到该提交的内容，再删掉清单里的覆盖层新建
# 文件（不属于清单的未跟踪文件不动）。回滚用；阶段 4 的还原另有一套带核对的流程（do_pristine）。
# 退出码非 0 表示 git reset --hard 失败——此时树改到了哪一步不可知，调用方不得继续改树。
pristine_tree() {  # $1=发行版提交 $2=覆盖层新建路径（每行一个）
  local release="$1" list="$2" gone
  if ! git_tree reset -q --hard "$release" >>"$RUN_DIR/rollback.log" 2>&1; then return 1; fi
  gone=$(delete_overlay_files "$release" <<< "$list")
  [ -n "$gone" ] && RB_DELETED="${RB_DELETED}${gone}"$'\n'
  return 0
}

# 回滚动作失败只报告，不掩盖原来的失败。
# 顺序：树还原成此刻 HEAD 的纯净态 → 切回回滚点 → 再还原成回滚点发行版的纯净态 →
# 切回回滚点镜像 → overlay.py restore。任何一步失败都不再往下做：树的状态不可知时继续改它只会更糟。
rollback() {
  local head_now rc out list cur_id moved before
  ROLLBACK_ATTEMPTED=1
  log "→ 回滚到回滚点 $(short10 "$RB_HEAD")（${RB_DESCRIBE}，镜像 ${RB_IMAGE:-未知}）"
  if update_in_progress; then
    rb_note "更新器仍占有检出树（更新标记或内核锁在位）：未回滚，人工处理；更新器的恢复流程结束前不要改树"
    return 0
  fi
  if ! lock_held_by_me && ! gate_take_lock "$TREE"; then
    rb_note "取不到树写锁：未回滚，人工处理"
    return 0
  fi
  head_now=$(git_head)
  moved=0
  if [ "$head_now" != "$RB_HEAD" ]; then
    moved=1
    # 管线可能已经把覆盖层写回树。带着这些本地改动切换，git 会以「本地改动将被覆盖」拒绝，
    # HEAD 就留在了新版上——所以先把树还原成此刻 HEAD 的纯净态，再切换。
    cur_id=$(current_image_id)
    before=$( { created_paths "$cur_id"; created_paths_from_specs; } 2>/dev/null | sort -u)
    if ! pristine_tree "$head_now" "$before"; then
      rb_note "把树还原成 $(short10 "$head_now") 的纯净态失败（见 rollback.log）：没有切换 HEAD，人工处理"
      return 0
    fi
    if git_tree checkout -q --detach "$RB_HEAD" 2>>"$RUN_DIR/rollback.log"; then
      rb_note "HEAD $(short10 "$head_now") → $(short10 "$RB_HEAD")"
    else
      rb_note "git checkout --detach 失败，HEAD 仍在 $(short10 "$head_now")：树不可信，人工处理"
      return 0
    fi
  fi
  if [ "$moved" = 1 ] && [ -n "$UPDATE_RC" ]; then
    rb_note "更新器已经移动过 HEAD：它的收尾（依赖安装、状态迁移）不随本回滚撤销，请人工核对依赖环境"
  fi
  # 树已在回滚点上：管线可能已经把覆盖层写回了它（阶段 6、7 失败），同样先还原纯净。
  # 新镜像留下的覆盖层文件也要收掉：取「此刻的镜像」与「回滚点镜像」两份清单的并集
  cur_id=$(current_image_id)
  list=$( { created_paths "$cur_id"; created_paths "$RB_IMAGE"; } 2>/dev/null | sort -u)
  if ! pristine_tree "$RB_RELEASE" "$list"; then
    rb_note "把树还原成回滚点发行版的纯净态失败（见 rollback.log）：未恢复覆盖层，人工处理"
    return 0
  fi
  printf '%s' "$RB_DELETED" > "$RUN_DIR/rollback-deleted.txt"
  # 下面两条路都要调管线或 overlay.py restore，它们各自取树写锁，持有者不是自己就空转或
  # 返回 BUSY，所以先放锁
  lock_release
  if [ -n "$RB_IMAGE" ] && [ -f "$STORE/images/$RB_IMAGE/manifest.json" ]; then
    if ( cd "$STORE" && ln -sfn "images/$RB_IMAGE" current ); then
      out=$(overlay restore 2>&1)
      rc=$?
      printf '%s\n' "$out" >> "$RUN_DIR/rollback.log"
      if [ "$rc" -eq 0 ]; then
        rb_note "认证镜像 $RB_IMAGE 已恢复（overlay.py restore 退出码 0）"
      else
        rb_note "overlay.py restore 退出码 ${rc}：未自动恢复，人工处理"
      fi
    else
      rb_note "把 current 切回 images/$RB_IMAGE 失败：未自动恢复，人工处理"
    fi
  else
    # 镜像 id 拿不到或镜像已被清理：只跑一次管线，认证状态不经镜像恢复
    out=$(OVERLAY_TRIGGER=safe-update-rollback bash "$PIPELINE" </dev/null 2>&1)
    rc=$?
    printf '%s\n' "$out" >> "$RUN_DIR/rollback.log"
    rb_note "回滚点镜像不可用（id=${RB_IMAGE:-空}）：只跑了一次管线（退出码 ${rc}）——未自动恢复，请核对 overlay.py status"
  fi
  overlay_status
  rb_note "回滚后 overlay.py verify=${OV_VERIFY:-?}（退出码 ${OV_RC}）"
  gate_take_lock "$TREE" || true
  return 0
}

# $1 退出码。放锁 → 装回看门狗 → 写回执 → 打印结论 → 退出。
finish() {
  local code="$1" out rc
  trap - EXIT TERM INT HUP
  if [ "$FINISHED" = 1 ]; then exit "$code"; fi
  FINISHED=1
  if [ "$MODE" = "apply" ] && [ -n "$RUN_DIR" ]; then
    stage_end "done" ""
    lock_release
    if [ "$STOPPED" = 1 ]; then
      out=$(bash "$QUIESCE" start 2>&1)
      rc=$?
      STOPPED=0
      if [ "$rc" -eq 0 ]; then
        log "✓ 树写锁已放，看门狗已装回"
      else
        warn "看门狗没能装回（pre-update-quiesce.sh start 退出码 ${rc}）：手动执行 bash $QUIESCE start"
        if [ "$code" -eq 0 ]; then code=4; RESULT="needs-followup"; fi
      fi
    fi
    EXIT_CODE="$code"
    write_receipt
  fi
  log "=== 结果：${RESULT}（退出码 ${code}）==="
  if [ -n "$FAIL_STAGE" ]; then
    log "  失败阶段：$FAIL_STAGE"
    log "  原因：$FAIL_REASON"
  fi
  if [ -n "$RUN_DIR" ]; then log "  回执：$RUN_DIR/receipt.json"; fi
  exit "$code"
}

# EXIT 兜底：未经 finish 的退出（变量未定义、内部错误）也要放锁、装回看门狗。
# SIGKILL 拦不住：那时需人工执行 pre-update-quiesce.sh start。
on_exit() {
  local code=$?
  trap - EXIT
  [ "$FINISHED" = 1 ] && return 0
  FINISHED=1
  if [ "$MODE" = "apply" ] && [ -n "$RUN_DIR" ]; then
    log "✗ 异常退出（退出码 ${code}，阶段：${CUR_STAGE}）——执行兜底清理"
    stage_end "abnormal-exit" "退出码 $code"
    lock_release
    if [ "$STOPPED" = 1 ]; then
      bash "$QUIESCE" start >/dev/null 2>&1
      STOPPED=0
    fi
    RESULT="abnormal-exit"
    EXIT_CODE=3
    write_receipt
  fi
  return 0
}

# 信号在当前前台命令结束后才被处理：不打断正在跑的更新器与管线，由它们自己收尾。
on_signal() {
  local sig="$1"
  if [ "$FINISHED" = 1 ]; then exit 143; fi
  SIGNAL_NAME="$sig"
  fail "$CUR_STAGE" "被 SIG$sig 中断"
}

# ══ 阶段 4 到 8 ───────────────────────────────────────────────────────────────
do_pristine() {
  local created st left
  PRISTINE=1
  log "  git reset --hard $(short10 "$RB_RELEASE")（${RB_DESCRIBE}）"
  if ! git_tree reset -q --hard "$RB_RELEASE" >>"$RUN_DIR/pristine.log" 2>&1; then
    FAIL_REASON="git reset --hard 失败，见 pristine.log"
    return 1
  fi
  created=$(created_paths "$RB_IMAGE")
  DELETED=$(delete_overlay_files "$RB_RELEASE" <<< "$created")
  write_list "$RUN_DIR/pristine-deleted.txt" "$DELETED"
  log "  已删除 $(printf '%s\n' "$DELETED" | grep -c .) 个镜像新建的文件（清单：pristine-deleted.txt）"
  # 更新器会把与新版撞路径的未跟踪文件一并储藏，所以镜像新建的文件必须一个不剩
  left=$(created_vs_untracked "$created" left)
  if [ -n "$left" ]; then
    FAIL_REASON="有镜像新建的文件没删掉：$(printf '%s\n' "$left" | sed -n '1,3p' | tr '\n' ' ')"
    return 1
  fi
  st=$(pristine_status)
  if [ -n "$st" ]; then
    if [ "$ALLOW_UNTRACKED" = 1 ] && ! grep -qv '^?? ' <<< "$st"; then
      KEPT_UNTRACKED=$(printf '%s\n' "$st" | sed 's/^?? //' | sort)
      log "  保留 $(printf '%s\n' "$KEPT_UNTRACKED" | grep -c .) 个不属于镜像的未跟踪条目（--allow-untracked）"
    else
      printf '%s\n' "$st" > "$RUN_DIR/pristine-status.txt"
      FAIL_REASON="还原后 git status --porcelain 还有 $(printf '%s\n' "$st" | grep -c .) 行，见 pristine-status.txt"
      return 1
    fi
  fi
  log "  检出树已是发行版纯净态"
  return 0
}

tail_log() {  # $1 日志文件 $2 行数
  local total first line
  [ -f "$1" ] || return 0
  total=$(wc -l < "$1" | tr -d ' ')
  total=${total:-0}
  first=$(( total > $2 ? total - $2 + 1 : 1 ))
  sed -n "${first},\$p" "$1" | cut -c1-300 | while IFS= read -r line; do log "    $line"; done
  return 0
}

do_update() {
  local rc hit
  log "  hermes update --yes --no-gateway-restart（日志：update.log）"
  "$HSU_HERMES" update --yes --no-gateway-restart </dev/null >"$RUN_DIR/update.log" 2>&1
  rc=$?
  UPDATE_RC="$rc"
  if [ "$rc" -ne 0 ]; then
    FAIL_REASON="更新器退出码 $rc"
    return 1
  fi
  hit=$(grep -n -E "$UPDATE_BAD_RE" "$RUN_DIR/update.log" | grep -v -E "$UPDATE_EXEMPT_RE")
  if [ -n "$hit" ]; then
    BAD_TOKENS=$(printf '%s\n' "$hit" | sed -n '1,5p' | cut -c1-200)
    FAIL_REASON="更新日志里出现了储藏或中断的字样（纯净态下不应出现）：$(printf '%s' "$BAD_TOKENS" | tr '\n' ' ')"
    return 1
  fi
  if grep -q -E "$UPDATE_EXEMPT_RE" "$RUN_DIR/update.log"; then
    warn "更新器提示有历史遗留的自动储藏（$(grep -c -E "$UPDATE_EXEMPT_RE" "$RUN_DIR/update.log") 行），与本次无关"
  fi
  log "  更新器退出码 0，日志里没有储藏或中断的字样"
  return 0
}

pipe_classify() {
  local log_file="$RUN_DIR/pipeline.log"
  if grep -q -E "$PIPE_SKIP_RE" "$log_file"; then
    PIPE_VERDICT="not-run"
  elif grep -q -E "$PIPE_PARTIAL_RE" "$log_file"; then
    PIPE_VERDICT="partial"
  elif [ "$PIPE_RC" -ne 0 ]; then
    PIPE_VERDICT="error"
  else
    PIPE_VERDICT="certified"
  fi
  PIPE_EVIDENCE=$(grep -E "$PIPE_SKIP_RE|$PIPE_PARTIAL_RE|TREE_CONFLICTED|BUILD-FAILED|ERROR|=== done" "$log_file" | sed -n '1,5p' | cut -c1-200)
  return 0
}

# 等进行中的回合归零。读数记到 drain.log；终端只在读数变化时打一行。
wait_for_idle() {
  local waited=0 rc out count line last_shown=""
  while :; do
    out=$(active_work_probe)
    rc=$?
    count=$(printf '%s\n' "$out" | sed -n 's/^COUNT //p' | sed -n '1p')
    case "$rc" in
      0) log "  进行中的回合：0"; return 0 ;;
      10) line="进行中的回合：$count" ;;
      *) line="读不到进行中的回合数（退出码 ${rc}）——按「有」处理" ;;
    esac
    printf '%s %s\n' "$(date '+%F %T')" "$line" >> "$RUN_DIR/drain.log"
    printf '%s\n' "$out" | grep '^ITEM ' >> "$RUN_DIR/drain.log"
    if [ "$line" != "$last_shown" ]; then log "  $line"; last_shown="$line"; fi
    DRAIN_LAST="$line"
    if [ "$waited" -ge "$HSU_DRAIN_MAX_WAIT" ]; then return 1; fi
    sleep "$HSU_DRAIN_POLL"
    waited=$(( waited + HSU_DRAIN_POLL ))
  done
}

gateway_status() {
  STATUS_OUT=$("$HSU_HERMES" gateway status </dev/null 2>&1)
  STATUS_RC=$?
  return 0
}

status_pids() {  # $1=status 输出 → 排序去重后的进程号；该形态不暴露进程号时为空
  # 进程号有三种写法：(PID: 123)、(PID: 123, 456)（多路复用器会列多个）、(PID 123)
  printf '%s\n' "$1" | grep -E 'PID[: ]+[0-9]' | sed 's/.*PID[: ]*//' | tr -c '0-9\n' '\n' \
    | grep -E '^[0-9]+$' | sort -u | tr '\n' ' '
  return 0
}

# 重启后确认网关在运行。退出码恒为 0 的命令只能看输出。重启是异步的：命令返回时旧进程可能
# 还没被替换掉，所以「在运行、但进程号与重启前相同」先按「还没确认」继续等；到时限仍是同一个
# 进程号，才判「重启没有生效」。
confirm_status() {
  local waited=0
  while :; do
    gateway_status
    printf '%s\n' "$STATUS_OUT" > "$RUN_DIR/status.log"
    if [ "$STATUS_RC" -eq 0 ] && grep -q -E "$STATUS_RUNNING_RE" <<< "$STATUS_OUT"; then
      PIDS_AFTER=$(status_pids "$STATUS_OUT")
      if [ -n "$PIDS_AFTER" ] && [ "$PIDS_AFTER" = "$PIDS_BEFORE" ]; then
        if [ "$waited" -lt "$HSU_STATUS_WAIT" ]; then
          sleep 2
          waited=$(( waited + 2 ))
          continue
        fi
        FAIL_REASON="gateway status 显示在运行，但进程号在 ${HSU_STATUS_WAIT} 秒内一直与重启前相同（${PIDS_AFTER}）：重启没有生效"
        return 1
      fi
      log "  网关在运行（gateway status）"
      return 0
    fi
    if [ "$waited" -ge "$HSU_STATUS_WAIT" ]; then
      FAIL_REASON="gateway status 在 ${HSU_STATUS_WAIT} 秒内没有确认网关在运行（最后一次读数见 status.log）"
      return 1
    fi
    sleep 2
    waited=$(( waited + 2 ))
  done
}

# ══ 执行 ──────────────────────────────────────────────────────────────────────
run_apply() {
  local out rc waited t0 suffix

  RUN_DIR="$HSU_LOG_DIR/$STAMP"
  # 目录名精确到秒：同一秒内的第二次运行加序号，不覆盖上一次的日志与回执
  suffix=0
  while [ -e "$RUN_DIR" ]; do
    suffix=$(( suffix + 1 ))
    RUN_DIR="$HSU_LOG_DIR/$STAMP-$suffix"
  done
  if ! mkdir -p "$HSU_LOG_DIR" 2>/dev/null || ! mkdir "$RUN_DIR" 2>/dev/null; then
    log "✗ 建不了运行目录：$RUN_DIR"
    exit 3
  fi
  log "=== 开始执行（${RUN_DIR}）==="
  log "  回滚点：HEAD $(short10 "$PF_HEAD")（${PF_TAG}），镜像 ${PF_IMAGE:-未知}"

  stage_begin "1 停看门狗"
  STOPPED=1
  out=$(bash "$QUIESCE" stop 2>&1)
  rc=$?
  log "  pre-update-quiesce.sh stop → 退出码 ${rc}：$(printf '%s' "$out" | tr '\n' ' ' | cut -c1-200)"
  if [ "$rc" -ne 0 ]; then
    fail "1 停看门狗" "pre-update-quiesce.sh stop 退出码 ${rc}：仍有看门狗在载，它们会在还原纯净期间改树"
  fi
  log "  若本脚本随后被 SIGKILL，手动装回看门狗：bash $QUIESCE start"
  stage_end "ok" "stop 退出码 0"

  stage_begin "2 取树写锁"
  # 树写锁库的日志路径默认写死在家目录里，让它跟随 HSU_HOME
  export GATE_LOG="${GATE_LOG:-$HSU_HOME/logs/tree-write-gate.log}"
  mkdir -p "$(dirname "$GATE_LOG")" 2>/dev/null || true
  # shellcheck disable=SC1090
  . "$GATE_LIB"
  if ! gate_take_lock "$TREE"; then
    fail "2 取树写锁" "树写锁被别的管线持有：看板派发器也据此让路，等它放锁再试"
  fi
  stage_end "ok" "已持有 $TREE/.write-lock"

  stage_begin "3 记回滚点"
  RB_HEAD=$(git_head)
  RB_DESCRIBE=$(release_tag_at_head)
  RB_IMAGE="$PF_IMAGE"
  if [ "$RB_HEAD" != "$PF_HEAD" ]; then
    fail "3 记回滚点" "取锁后 HEAD 已经变了（预检时 $(short10 "$PF_HEAD")，现在 $(short10 "$RB_HEAD")）"
  fi
  log "  回滚点：HEAD $(short10 "$RB_HEAD")（${RB_DESCRIBE}），镜像 ${RB_IMAGE:-未知}"
  stage_end "ok" "head=$(short10 "$RB_HEAD") tag=$RB_DESCRIBE image=${RB_IMAGE:-none}"

  stage_begin "4 还原纯净"
  if ! do_pristine; then fail "4 还原纯净" "$FAIL_REASON"; fi
  stage_end "ok" "reset 到 $(short10 "$RB_RELEASE")，删除 $(printf '%s\n' "$DELETED" | grep -c .) 个镜像新建文件"

  if [ "$SKIP_UPDATE" = 1 ]; then
    stage_begin "5 更新（已跳过）"
    log "  --skip-update：不跑更新器"
    stage_end "skipped" "--skip-update"
  else
    stage_begin "5 更新"
    if ! do_update; then
      tail_log "$RUN_DIR/update.log" 30
      fail "5 更新" "$FAIL_REASON"
    fi
    stage_end "ok" "update 退出码 0"
  fi

  # 更新器退出时（本地补丁钩子的 atexit）会把看门狗装回去，必须再停一次
  stage_begin "5b 再停看门狗"
  out=$(bash "$QUIESCE" stop 2>&1)
  rc=$?
  if [ "$rc" -ne 0 ]; then
    fail "5b 再停看门狗" "更新后 pre-update-quiesce.sh stop 退出码 ${rc}：看门狗会与阶段 6 的管线抢树写锁"
  fi
  stage_end "ok" "stop 退出码 0"

  stage_begin "6 管线"
  # 管线自己取树写锁：锁被持有它就空转并返回 0，所以先放锁，它返回后再取回
  lock_release
  log "  已放锁；OVERLAY_TRIGGER=safe-update bash ${PIPELINE}（日志：pipeline.log）"
  OVERLAY_TRIGGER=safe-update bash "$PIPELINE" </dev/null >"$RUN_DIR/pipeline.log" 2>&1
  PIPE_RC=$?
  # 自己仍持有锁也算取到：那说明放锁那一行没有生效、管线被锁挡下没跑，随后的分类会把它判成「没跑」。
  # 只有锁在别人手里才等。
  lock_held_by_me || {
    waited=0
    while ! gate_take_lock "$TREE"; do
      if [ "$waited" -ge 60 ]; then
        fail "6 管线" "管线返回后 60 秒内取不回树写锁：有别的管线在写树"
      fi
      sleep 2
      waited=$(( waited + 2 ))
    done
  }
  log "  已取回树写锁；管线退出码 $PIPE_RC"
  pipe_classify
  case "$PIPE_VERDICT" in
    certified) ;;
    partial)
      if [ "$ALLOW_PARTIAL" = 1 ]; then
        warn "管线报告部分镜像，已按 --allow-partial 放行：$(printf '%s' "$PIPE_EVIDENCE" | tr '\n' '|' | cut -c1-300)"
      else
        fail "6 管线" "管线报告部分镜像（补丁在新版上套不上）：$(printf '%s' "$PIPE_EVIDENCE" | tr '\n' '|' | cut -c1-300)"
      fi
      ;;
    not-run) fail "6 管线" "管线没有跑：$(printf '%s' "$PIPE_EVIDENCE" | cut -c1-200)" ;;
    *) fail "6 管线" "管线退出码 ${PIPE_RC}，未认证：$(printf '%s' "$PIPE_EVIDENCE" | tr '\n' '|' | cut -c1-300)" ;;
  esac
  stage_end "ok" "管线退出码 ${PIPE_RC}，$PIPE_VERDICT"

  stage_begin "7 验证"
  overlay_status
  if [ "$OV_VERIFY" != "PASS" ] && ! { [ "$ALLOW_PARTIAL" = 1 ] && [ "$OV_VERIFY" = "PARTIAL" ]; }; then
    log "  $(printf '%s\n' "$OV_OUT" | sed -n '1,8p' | tr '\n' '|' | cut -c1-400)"
    fail "7 验证" "管线之后 verify=${OV_VERIFY:-读不到}（overlay.py status 退出码 ${OV_RC}）"
  fi
  NEW_HEAD=$(git_head)
  NEW_TAG=$(release_tag_at_head)
  if [ -z "$NEW_TAG" ] || [ "$(git_tree rev-parse "$NEW_TAG^{commit}" 2>/dev/null)" != "$NEW_HEAD" ]; then
    fail "7 验证" "HEAD 不在发行版标签上（git describe --tags --exact-match HEAD 无同形标签）"
  fi
  if [ -n "$AISTUDIO_ROOT" ] && [ "$PF_BASELINE" != "$NEW_TAG" ]; then
    if [ "$ALLOW_BASELINE_MISMATCH" = 1 ]; then
      warn "仓内基线 $PF_BASELINE 与更新后的宿主版本 $NEW_TAG 不一致（--allow-baseline-mismatch 放行）"
    else
      fail "7 验证" "仓内基线 $PF_BASELINE 与更新后的宿主版本 $NEW_TAG 不一致：载体补丁是按 $PF_BASELINE 导出的，先做仓内换血再重跑"
    fi
  fi
  CERTIFIED=1
  NEW_IMAGE="$OV_IMAGE"
  if [ "$OV_VERIFY" = "PARTIAL" ]; then warn "树等于一个部分镜像（--allow-partial 放行）"; fi
  log "  树已认证：HEAD $(short10 "$NEW_HEAD")（${NEW_TAG}），镜像 ${NEW_IMAGE:-未知}，verify $OV_VERIFY"
  stage_end "ok" "verify=$OV_VERIFY tag=$NEW_TAG image=${NEW_IMAGE:-none}"

  stage_begin "8 重启网关"
  if ! wait_for_idle; then
    fail "8 重启网关" "进行中的回合在 ${HSU_DRAIN_MAX_WAIT} 秒内没有归零（${DRAIN_LAST}），未重启网关：按规程不打断回合，等它结束后执行 hermes gateway restart"
  fi
  gateway_status
  PIDS_BEFORE=$(status_pids "$STATUS_OUT")
  log "  hermes gateway restart（日志：restart.log）"
  # 后台启动并限时等它返回：排空可达数百秒，没装服务时它还会在前台接管网关，都不能卡死本脚本
  "$HSU_HERMES" gateway restart </dev/null >"$RUN_DIR/restart.log" 2>&1 &
  RESTART_PID=$!
  RESTART_RC=""
  t0=$(date +%s)
  while kill -0 "$RESTART_PID" 2>/dev/null; do
    if [ $(( $(date +%s) - t0 )) -ge "$HSU_RESTART_WAIT" ]; then
      RESTART_RC="running"
      break
    fi
    sleep 0.2 2>/dev/null || sleep 1
  done
  if [ -z "$RESTART_RC" ]; then
    wait "$RESTART_PID"
    RESTART_RC=$?
  fi
  case "$RESTART_RC" in
    0) ;;
    running)
      fail "8 重启网关" "gateway restart 在 ${HSU_RESTART_WAIT} 秒内没有返回（可能仍在排空，或已在前台接管网关）：命令没有被终止，稍后用 hermes gateway status 确认"
      ;;
    *)
      tail_log "$RUN_DIR/restart.log" 20
      fail "8 重启网关" "gateway restart 退出码 ${RESTART_RC}（有活会话时官方命令会拒绝重启）"
      ;;
  esac
  if ! confirm_status; then
    tail_log "$RUN_DIR/status.log" 20
    fail "8 重启网关" "$FAIL_REASON"
  fi
  stage_end "ok" "排空后重启，gateway status 确认在运行"

  stage_begin "9 收尾"
  finish 0
}

# ══ 回执 ═══════════════════════════════════════════════════════════════════════
jstr() {  # $1 任意文本 → 一个 JSON 字符串字面量（其余控制字符剔除，换行与制表转义）
  local s="$1"
  s=$(printf '%s' "$s" | LC_ALL=C tr -d '\000-\010\013\014\016-\037')
  s=${s//\\/\\\\}
  s=${s//\"/\\\"}
  s=${s//$'\r'/\\r}
  s=${s//$'\n'/\\n}
  s=${s//$'\t'/\\t}
  printf '"%s"' "$s"
}

json_array() {  # stdin=每行一个元素 → JSON 数组
  local first=1 line
  printf '['
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    if [ "$first" = 0 ]; then printf ', '; fi
    first=0
    printf '%s' "$(jstr "$line")"
  done
  printf ']'
  return 0
}

stages_json() {  # STAGES（制表符分隔：阶段 结果 秒数 说明）→ JSON 数组
  local first=1 name result secs detail
  while IFS=$'\t' read -r name result secs detail; do
    [ -n "$name" ] || continue
    case "$secs" in ''|*[!0-9]*) secs=0 ;; esac
    if [ "$first" = 0 ]; then printf ',\n'; fi
    first=0
    printf '    {"name": %s, "result": %s, "seconds": %s, "detail": %s}' "$(jstr "$name")" "$(jstr "$result")" "$secs" "$(jstr "$detail")"
  done <<< "$STAGES"
  if [ "$first" = 0 ]; then printf '\n'; fi
  return 0
}

receipt_number() {  # $1 文本 $2 非数字时的替代（须是数字）
  case "$1" in
    ''|*[!0-9]*) printf '%s' "$2" ;;
    *) printf '%s' "$1" ;;
  esac
  return 0
}

receipt_bool() {  # $1=1/0
  if [ "$1" = 1 ]; then printf 'true'; else printf 'false'; fi
  return 0
}

write_receipt() {
  local file="$RUN_DIR/receipt.json"
  [ -n "$RUN_DIR" ] || return 0
  {
    printf '{\n'
    printf '  "schema": 1,\n'
    printf '  "script": "host-safe-update.sh",\n'
    printf '  "started_at": %s,\n' "$(jstr "$STARTED_AT")"
    printf '  "finished_at": %s,\n' "$(jstr "$(date '+%Y-%m-%d %H:%M:%S')")"
    printf '  "duration_s": %d,\n' "$(( $(date +%s) - STARTED_TS ))"
    printf '  "mode": %s,\n' "$(jstr "$MODE$(flags_text)")"
    printf '  "result": %s,\n' "$(jstr "$RESULT")"
    printf '  "exit_code": %s,\n' "$(receipt_number "$EXIT_CODE" 3)"
    printf '  "signal": %s,\n' "$(jstr "${SIGNAL_NAME:-}")"
    printf '  "home": %s,\n' "$(jstr "$HSU_HOME")"
    printf '  "tree": %s,\n' "$(jstr "$TREE")"
    printf '  "log_dir": %s,\n' "$(jstr "$RUN_DIR")"
    printf '  "rollback_point": {"head": %s, "describe": %s, "image": %s},\n' "$(jstr "$RB_HEAD")" "$(jstr "$RB_DESCRIBE")" "$(jstr "$RB_IMAGE")"
    printf '  "preflight": {"head": %s, "tag": %s, "image": %s, "free_gb": %s, "created_count": %d, "foreign_untracked_count": %d},\n' \
      "$(jstr "$PF_HEAD")" "$(jstr "$PF_TAG")" "$(jstr "$PF_IMAGE")" \
      "$(awk -v kb="$PF_FREE_KB" 'BEGIN { printf "%.3f", kb / 1048576 }')" "$PF_CREATED_COUNT" "$PF_FOREIGN_COUNT"
    printf '  "baseline": {"root": %s, "version": %s, "new_tag": %s},\n' "$(jstr "$AISTUDIO_ROOT")" "$(jstr "$PF_BASELINE")" "$(jstr "$NEW_TAG")"
    printf '  "new": {"head": %s, "tag": %s, "image": %s},\n' "$(jstr "$NEW_HEAD")" "$(jstr "$NEW_TAG")" "$(jstr "$NEW_IMAGE")"
    printf '  "stages": [\n'
    stages_json
    printf '  ],\n'
    printf '  "pristine": {"deleted": %s, "kept_untracked": %s},\n' "$(json_array <<< "$DELETED")" "$(json_array <<< "$KEPT_UNTRACKED")"
    printf '  "update": {"ran": %s, "exit_code": %s, "bad_tokens": %s},\n' "$(receipt_bool "$([ "$SKIP_UPDATE" = 1 ] && printf 0 || printf 1)")" "$(receipt_number "$UPDATE_RC" -1)" "$(jstr "$BAD_TOKENS")"
    printf '  "pipeline": {"exit_code": %s, "verdict": %s, "evidence": %s},\n' "$(receipt_number "$PIPE_RC" -1)" "$(jstr "$PIPE_VERDICT")" "$(jstr "$PIPE_EVIDENCE")"
    printf '  "restart": {"last_reading": %s, "exit_code": %s, "status_rc": %s, "pids_before": %s, "pids_after": %s},\n' \
      "$(jstr "$DRAIN_LAST")" "$(receipt_number "$RESTART_RC" -1)" "$(receipt_number "$STATUS_RC" -1)" "$(jstr "$PIDS_BEFORE")" "$(jstr "$PIDS_AFTER")"
    printf '  "rollback": {"attempted": %s, "notes": %s},\n' "$(receipt_bool "$ROLLBACK_ATTEMPTED")" "$(json_array <<< "$ROLLBACK_NOTES")"
    printf '  "failure": {"stage": %s, "reason": %s},\n' "$(jstr "$FAIL_STAGE")" "$(jstr "$FAIL_REASON")"
    printf '  "warnings": %s\n' "$(json_array <<< "$WARNINGS")"
    printf '}\n'
  } > "$file.tmp" 2>/dev/null
  mv "$file.tmp" "$file" 2>/dev/null || true
  return 0
}

# ══ 入口 ═══════════════════════════════════════════════════════════════════════
parse_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --dry-run) MODE="dry-run" ;;
      --apply) MODE="apply" ;;
      --skip-update) SKIP_UPDATE=1 ;;
      --allow-partial) ALLOW_PARTIAL=1 ;;
      --allow-baseline-mismatch) ALLOW_BASELINE_MISMATCH=1 ;;
      --allow-untracked) ALLOW_UNTRACKED=1 ;;
      -h|--help) usage; exit 0 ;;
      *) printf '未知参数：%s\n\n' "$1" >&2; usage >&2; exit 1 ;;
    esac
    shift
  done
  return 0
}

validate_env() {
  local name
  for name in HSU_MIN_FREE_GB HSU_DRAIN_MAX_WAIT HSU_DRAIN_POLL HSU_RESTART_WAIT HSU_STATUS_WAIT; do
    case "${!name}" in
      ''|*[!0-9]*)
        printf '%s 必须是非负整数，现在是：%s\n' "$name" "${!name}" >&2
        return 1
        ;;
    esac
  done
  return 0
}

main() {
  parse_args "$@"
  validate_env || exit 1
  STARTED_TS=$(date +%s)
  STARTED_AT=$(date '+%Y-%m-%d %H:%M:%S')
  STAMP=$(date '+%Y%m%d-%H%M%S')
  trap 'on_exit' EXIT
  trap 'on_signal TERM' TERM
  trap 'on_signal INT' INT
  trap 'on_signal HUP' HUP
  preflight || exit 2
  if [ "$MODE" != "apply" ]; then
    print_proof
    exit 0
  fi
  run_apply
}

main "$@"
