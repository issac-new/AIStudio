#!/usr/bin/env bash
# test-upgrade-dryrun-zero-write.sh — 干跑零写入守门：--upgrade --dry-run 对「整个项目目录」零写入。
# 既有 test-r141-upgrade-dryrun 只比对技能目录，且只用 lite 档；非 lite 档的
# _fg_render_l2_kit 会向项目写 .swarm-yuan/hooks/，干跑路径此前没有守卫（2026-12-09 探针实证）。
# 本测试对 standard 与 compliance 两档各做一次：项目目录（含 .git）前后快照逐字节一致。
set -uo pipefail
cd "$(dirname "${0}")/.." || exit 1
FAIL=0
ok()  { echo "  ✓ $1"; }
bad() { echo "  ✗ $1" >&2; FAIL=1; }

GEN="$(pwd)/scripts/generate-skill.sh"
TMP="$(mktemp -d /tmp/r190.XXXXXX)"
trap 'rm -rf "${TMP}"' EXIT

# 项目目录快照：全部文件（含隐藏文件与 .git 内部）的相对路径＋内容哈希，排序后可比。
snapshot() {
  ( cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 2>/dev/null )
}

run_case() {  # $1=档位 $2=用例名 $3=夹具函数（在快照前改造项目）
  # 分行赋值：同一条 local 的各参数先整体展开再赋值，后面的 ${prof} 会取到外层循环的旧值。
  local prof="$1" tag="$2" fixture="$3"
  local label="${prof}·${2}" name="svc190-${prof}-${2}"
  local PROJ="${TMP}/proj-${prof}-${2}"
  mkdir -p "${PROJ}/src"
  printf '[package]\nname = "%s"\nversion = "0.1.0"\nedition = "2021"\n' "${name}" > "${PROJ}/Cargo.toml"
  printf 'fn main() { println!("hi"); }\n' > "${PROJ}/src/main.rs"
  # 干跑路径上项目侧钩子的渲染以「项目是 git 工作树」为前提；非 git 项目该函数直接返回，
  # 用非 git 夹具测不到写入面。
  git init -q "${PROJ}"
  # 先按 lite 档建技能：lite 不渲染项目侧钩子，升档预演才会走到写入面。
  bash "${GEN}" --profile lite "${name}" "${PROJ}" "${PROJ}/.claude/skills" >"${TMP}/create-${prof}-${tag}.log" 2>&1
  [[ -f "${PROJ}/.claude/skills/${name}/SKILL.md" ]] || { bad "${label} 前置: lite 技能生成失败（见 ${TMP}/create-${prof}-${2}.log）"; return; }
  "$fixture" "${PROJ}"

  local snap_before rc out snap_after diff_out
  snap_before="$(snapshot "${PROJ}")"
  rc=0; out="$(bash "${GEN}" --upgrade --dry-run --profile "${prof}" "${name}" "${PROJ}" 2>&1)" || rc=$?
  snap_after="$(snapshot "${PROJ}")"

  if [[ "${rc}" -eq 0 ]] && grep -q 'DRY-RUN 预演报告' <<< "$(printf '%s' "${out}")"; then
    ok "${label} ① --upgrade --dry-run → exit 0 且出预演报告"
  else
    bad "${label} ① 预演未按预期（rc=${rc}）：$(printf '%s' "${out}" | tail -3)"
  fi
  if [[ "${snap_before}" == "${snap_after}" ]]; then
    ok "${label} ② 预演后整个项目目录（含 .git）与快照逐字节一致（零写入）"
  else
    diff_out="$(diff <(printf '%s\n' "${snap_before}") <(printf '%s\n' "${snap_after}") | grep -E '^[<>]' | sed -E 's/^([<>]) [0-9a-f]+ /\1 /' | head -12)"
    bad "${label} ② 预演写入了项目目录：${diff_out//$'\n'/；}"
  fi
}

no_fixture() { :; }
# 陈旧副本夹具：项目侧钩子副本内容落后于资产原文（非升档场景也会被改写）。
stale_kit_fixture() {
  mkdir -p "$1/.swarm-yuan/hooks"
  printf '# stale\n' > "$1/.swarm-yuan/hooks/spec-first-lib.sh"
}

for prof in standard compliance; do
  run_case "${prof}" "raise" no_fixture
done
run_case standard "stale" stale_kit_fixture

# ③ 实升对照：守卫只拦干跑，真实升级仍要渲染项目侧副本（与资产原文逐字节一致）。
PROJ="${TMP}/proj-standard-stale"
rc=0; bash "${GEN}" --upgrade --profile standard svc190-standard-stale "${PROJ}" >"${TMP}/real.log" 2>&1 || rc=$?
if [[ "${rc}" -eq 0 ]] && cmp -s assets/spec-first-lib.sh "${PROJ}/.swarm-yuan/hooks/spec-first-lib.sh" \
   && cmp -s assets/hooks/spec-first-pre-commit.sh "${PROJ}/.swarm-yuan/hooks/spec-first-pre-commit.sh"; then
  ok "③ 实升对照：真实升级后项目侧副本在位且与资产原文一致（守卫未误伤实升）"
else
  bad "③ 实升对照失败（rc=${rc}）：真实升级未渲染项目侧副本或内容不一致"
fi

[[ "${FAIL}" -eq 0 ]] && echo "PASS: upgrade --dry-run 项目零写入全绿" || { echo "FAIL: upgrade --dry-run 存在红项" >&2; exit 1; }
