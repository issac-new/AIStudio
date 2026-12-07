#!/usr/bin/env bash
# run.sh — 统一测试 runner（WP9）
#
# 用法:
#   bash tests/run.sh [--level all|0-5|0,1] [--jobs N] [--isolated]
#                     [--format text|tap] [--filter SUBSTR] [--list]
#
# 元数据: tests/index.tsv（test / level / parallel_safe / owner / since）。
#   未登记的测试默认 level=2、parallel_safe=yes。
# 并行: parallel_safe=yes 的测试保持 --jobs 个在跑，任一结束立刻补位（有空位即起）；
#   parallel_safe=no 的测试排到最后逐个独占，不与任何测试同跑。
# 隔离: --isolated 为每个测试设置独立 TMPDIR；不修改 HOME。
# 锁: 同一仓库树单实例；SWARM_RUN_NO_LOCK=1 可跳过（供 runner 自身契约测试）。
set -uo pipefail

BASE="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
. "$BASE/assets/lib/run.sh"
IDX="$BASE/tests/index.tsv"
JOBS=1
LEVEL="all"
FORMAT="text"
FILTER=""
ISOLATED=0
LIST=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --level) LEVEL="${2:?--level 需要 all|0-5|0,1}"; shift 2 ;;
    --jobs) JOBS="${2:?--jobs 需要正整数}"; shift 2 ;;
    --isolated) ISOLATED=1; shift ;;
    --format) FORMAT="${2:?--format 需要 text|tap}"; shift 2 ;;
    --filter) FILTER="${2:?--filter 需要子串}"; shift 2 ;;
    --list) LIST=1; shift ;;
    -h|--help) sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done
case "$JOBS" in ''|*[!0-9]*|0) echo "--jobs 必须是正整数" >&2; exit 2 ;; esac
case "$FORMAT" in text|tap) ;; *) echo "--format 只支持 text|tap" >&2; exit 2 ;; esac

# 单实例锁（按仓库路径哈希；陈旧锁回收）
if [[ "${SWARM_RUN_NO_LOCK:-0}" != "1" ]]; then
  LOCK_DIR="${TMPDIR:-/tmp}/swarm-yuan-run.$(printf '%s' "$BASE" | cksum | awk '{print $1}').lock"
  if ! run_lock "$LOCK_DIR"; then
    owner="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
    echo "✗ 已有 runner 在本仓库树运行（pid ${owner}）" >&2
    exit 2
  fi
  trap 'run_unlock "$LOCK_DIR"' EXIT
fi

level_of() {  # $1=test basename → level（index 优先，默认 2）
  local l=""
  if [[ -f "$IDX" ]]; then
    l="$(awk -F '\t' -v n="$1" '!/^#/ && $1==n {print $2; exit}' "$IDX")"
  fi
  printf '%s' "${l:-2}"
}
safe_of() {  # $1=test basename → yes/no（默认 yes）
  local s=""
  if [[ -f "$IDX" ]]; then
    s="$(awk -F '\t' -v n="$1" '!/^#/ && $1==n {print $3; exit}' "$IDX")"
  fi
  printf '%s' "${s:-yes}"
}
level_match() {  # $1=level → rc 0=选中
  local l="$1"
  if [[ "$LEVEL" == "all" ]]; then return 0; fi
  if [[ "$LEVEL" == *-* ]]; then
    local lo="${LEVEL%-*}" hi="${LEVEL#*-}"
    [[ "$l" -ge "$lo" && "$l" -le "$hi" ]]
    return
  fi
  case ",${LEVEL}," in *",${l},"*) return 0 ;; *) return 1 ;; esac
}

TESTS=(); LEVELS=(); SAFE=()
for t in "$BASE"/tests/test-*.sh "$BASE"/tests/scripts/test-*.sh; do
  [[ -f "$t" ]] || continue
  n="$(basename "$t")"
  [[ -n "$FILTER" && "$n" != *"$FILTER"* ]] && continue
  l="$(level_of "$n")"
  level_match "$l" || continue
  TESTS+=("$t"); LEVELS+=("$l"); SAFE+=("$(safe_of "$n")")
done

N="${#TESTS[@]}"
if [[ "$LIST" -eq 1 ]]; then
  i=0
  while [[ "$i" -lt "$N" ]]; do
    printf '%s\t%s\t%s\n' "${LEVELS[$i]}" "${SAFE[$i]}" "$(basename "${TESTS[$i]}")"
    i=$((i+1))
  done
  exit 0
fi
if [[ "$N" -eq 0 ]]; then
  echo "✗ 零测试命中（level=${LEVEL} filter=${FILTER}）——拒绝假绿" >&2
  exit 2
fi

LOG_DIR="$(run_tmpdir swarm-run)"
PASS=0; FAIL=0; IDXNO=0
[[ "$FORMAT" == "tap" ]] && echo "1..${N}"

# 分组：parallel_safe=no 的测试排到最后逐个独占（安装/卸载、self-check 缓存、离线包等共享状态测试）。
SAFE_IDX=(); UNSAFE_IDX=()
k=0
while [[ "$k" -lt "$N" ]]; do
  if [[ "${SAFE[$k]}" == "no" ]]; then UNSAFE_IDX+=("$k"); else SAFE_IDX+=("$k"); fi
  k=$((k+1))
done

RC=(); LOGF=(); PID=()
i=0
while [[ "$i" -lt "$N" ]]; do RC[i]=""; i=$((i+1)); done

run_one() {  # $1=TESTS 下标；后台执行，日志与 rc 文件按清单序号命名
  local idx="$1" iso=""
  if [[ "$ISOLATED" -eq 1 ]]; then
    iso="$(mktemp -d "${TMPDIR:-/tmp}/swarm-iso.XXXXXX")"
  fi
  (
    if [[ -n "$iso" ]]; then TMPDIR="$iso" bash "${TESTS[$idx]}" > "${LOGF[$idx]}" 2>&1; else bash "${TESTS[$idx]}" > "${LOGF[$idx]}" 2>&1; fi
    echo $? > "${LOGF[$idx]}.rc"
    [[ -n "$iso" ]] && rm -rf "$iso"
  ) &
  PID[$idx]=$!
}

report_one() {  # $1=TESTS 下标
  local idx="$1" rc name
  rc="$(cat "${LOGF[$idx]}.rc" 2>/dev/null || echo 1)"
  [[ "$rc" =~ ^[0-9]+$ ]] || rc=1
  IDXNO=$((IDXNO+1))
  name="$(basename "${TESTS[$idx]}")"
  if [[ "$rc" -eq 0 ]]; then
    PASS=$((PASS+1))
    if [[ "$FORMAT" == "tap" ]]; then echo "ok ${IDXNO} - ${name}"; else echo "  ✓ ${name}"; fi
  else
    FAIL=$((FAIL+1))
    if [[ "$FORMAT" == "tap" ]]; then
      echo "not ok ${IDXNO} - ${name}"
      echo "# log: ${LOGF[$idx]}"
    else
      echo "  ✗ ${name}（日志: ${LOGF[$idx]}）"
    fi
  fi
}

report_ready() {  # $@=清单顺序的下标；从游标起连续完成的逐个汇报，完成顺序不影响汇报顺序
  local order=("$@") k="$CURSOR"
  while [[ "$k" -lt "${#order[@]}" && -n "${RC[${order[$k]}]}" ]]; do
    report_one "${order[$k]}"
    k=$((k+1))
  done
  CURSOR="$k"
}

# 调度（2026-12-06 起「有空位即起」）：parallel_safe=yes 的测试保持 jobs 个在跑，任一结束就补下一个；
# 旧调度按批启动、等整批结束才起下一批，每批被最慢的测试拖住（141 锁测试实测平均并发 2.2／名义 8）。
# parallel_safe=no 的测试排到最后逐个独占（安装/卸载、self-check 缓存、离线包等共享状态测试）。
# bash 3.2 无 wait -n：以 rc 文件落盘（或作业进程已不在）为结束信号，每 0.2 秒巡一次。
run_pool() {  # $1=并发数 $2..=TESTS 下标（清单顺序）；起跑与汇报都按清单顺序
  local jobs="$1"; shift
  local order=("$@") total="${#order[@]}" qi=0 running=0 i idx
  CURSOR=0
  [[ "$total" -eq 0 ]] && return 0
  while [[ "$CURSOR" -lt "$total" ]]; do
    i=0
    while [[ "$i" -lt "$qi" ]]; do  # 收割
      idx="${order[$i]}"
      if [[ -z "${RC[$idx]}" ]]; then
        if [[ -f "${LOGF[$idx]}.rc" ]] || ! kill -0 "${PID[$idx]}" 2>/dev/null; then
          wait "${PID[$idx]}" 2>/dev/null || true
          RC[$idx]="$(cat "${LOGF[$idx]}.rc" 2>/dev/null || echo 1)"
          running=$((running-1))
        fi
      fi
      i=$((i+1))
    done
    report_ready ${order[@]+"${order[@]}"}
    while [[ "$running" -lt "$jobs" && "$qi" -lt "$total" ]]; do  # 补位
      idx="${order[$qi]}"; qi=$((qi+1))
      LOGF[$idx]="$LOG_DIR/$(printf '%03d' "$idx")-$(basename "${TESTS[$idx]}" .sh).log"
      run_one "$idx"
      running=$((running+1))
    done
    [[ "$CURSOR" -lt "$total" ]] && sleep 0.2
  done
}
run_pool "$JOBS" ${SAFE_IDX[@]+"${SAFE_IDX[@]}"}
run_pool 1 ${UNSAFE_IDX[@]+"${UNSAFE_IDX[@]}"}

echo "=== runner: ${PASS} 通过 / ${FAIL} 失败（共 ${N}，jobs=${JOBS}，独占串行 ${#UNSAFE_IDX[@]}）==="
if [[ "$FAIL" -eq 0 ]]; then rm -rf "$LOG_DIR"; exit 0; fi
echo "失败日志保留: $LOG_DIR"
exit 1
