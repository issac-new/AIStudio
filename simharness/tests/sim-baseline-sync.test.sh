#!/bin/bash
# sim-baseline-sync.test.sh — 推演程序与上游基线的同步把关（2026-12-24 立）
# 规格 docs/superpowers/specs/2026-12-24-design-sim-plan-program-sync.md 变更一第 12 条。
# 背景：推演实体环境不随换血批重建，推演专用补丁与依赖钉版落后于新基线时没人发现。
# 2026-12-24 实测：补丁 643 自上游 v1.0.0 进仓起就贴不上（matrix 分组首行改成了裸 mautrix），
# mx-lib.sh 自愈装包钉的 mautrix 比基线旧一版——重建推演环境会在供给阶段中断。四项断言：
#   (a) 推演专用补丁（_rt 清单里不在 patches/series 的）对仓内注入态已在位或可贴上；
#       已知缺口必须写进下方豁免清单，每条带理由与到期条件，到期未处置由当轮复盘批接手。
#   (b) 推演程序里的 Matrix 依赖钉版等于基线 pyproject.toml matrix 分组的钉版。
#   (c) launchd 环境段 gateway_env 含 KANBAN_UNMARKED_TIER（网关缺省由 launchd 拉起，只读这段）。
#   (d) 定时任务主动建议在推演环境显式关：档位函数取值、日志走 stderr、三份生成器写进 cron 节。
# 报告观测信号行的证据三态断言不在这里：报告生成器没有主守卫（导入即整轮生成），
# 那条断言与报告其余断言同处 tests/report-three-elements.test.ts。
# (a) 依赖 vendor 注入态：未注入时打印 SKIP 行并退出 0，注入后才会真跑（与套件其余
# skip-safe 断言同口径）；(d) 依赖 python3（只用标准库）；其余不依赖注入态。
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
fails=0
fail() { echo "FAIL: $*"; fails=$((fails + 1)); }

# ── (a) 推演专用补丁可贴性 ──────────────────────────────────────────────────────
# 豁免清单：补丁|理由|到期条件。新增条目须在规格挂账清单里有编号。条目只许减：
# 被豁免的补丁一旦重新贴得上，对应条目必须删除（见下方「失效豁免」检查）。
SIM_PATCH_WAIVERS=(
  "636-agent-turn-end-delivery-guard.patch|干完不交卷兜底：对 v1.1.0 上下文失配，新增内容在覆盖层镜像、仓内注入态、纯净基线三处都不在位。mx-setup 走到这里会中断：补丁里的常量名 _git 在源码树别处也有，被判「语义已在位」后在漂移守卫处退出——是启动阻断，不只是缺语义（挂账 N3）|run33 开跑前裁决去留"
  "637-agent-gateway-continuation-pump.patch|网关续作泵：同上四查全空，mx-setup 在这里直接退出，同样阻断启动；补丁第二段还缺 diff --git 文件头（挂账 N3）|run33 开跑前裁决去留"
)
waiver_of() { # <补丁名> → 命中则输出「理由|到期条件」并返回 0
  local p="$1" w
  for w in "${SIM_PATCH_WAIVERS[@]}"; do
    [[ "${w%%|*}" == "$p" ]] && { printf '%s' "${w#*|}"; return 0; }
  done
  return 1
}

_rt_line="$(sed -n -E 's/^[[:space:]]*_rt=\((.*)\)[[:space:]]*$/\1/p' "$HERE/mux/mx-lib.sh" | head -1)"
if [ -z "$_rt_line" ]; then
  fail "(a) mx-lib.sh 里解析不到 _rt 清单——清单行形态变了，本测试的解析要跟着改"
elif ! git -C "$ROOT" status --short -- vendor/hermes-agent | grep -q '^ M '; then
  echo "SKIP(sim-baseline-sync/a): vendor/hermes-agent 未注入——注入后才会核对推演专用补丁可贴性"
else
  _used=()
  for p in $_rt_line; do
    # 在主序列里的补丁由仓内注入负责，这里只管推演自用的
    grep -qxF "$p" "$ROOT/patches/series" && continue
    if git -C "$ROOT" apply --reverse --check --directory=vendor/hermes-agent "$ROOT/patches/$p" >/dev/null 2>&1; then
      echo "  (a) 已在位  $p"
      continue
    fi
    if git -C "$ROOT" apply --check --directory=vendor/hermes-agent "$ROOT/patches/$p" >/dev/null 2>&1; then
      echo "  (a) 可贴上  $p"
      continue
    fi
    if _w="$(waiver_of "$p")"; then
      # 变量后紧跟全角字符时一律加花括号：bash 3.2 会把高位字节并进变量名（set -u 下报 unbound variable）
      echo "  (a) WAIVE   ${p}：${_w}"
      _used+=("$p")
      continue
    fi
    fail "(a) $p 对当前基线既不在位也贴不上，且不在豁免清单——推演供给会在这里中断"
  done
  for w in "${SIM_PATCH_WAIVERS[@]}"; do
    _wp="${w%%|*}"
    _hit=0
    for _u in "${_used[@]:-}"; do [[ "$_u" == "$_wp" ]] && { _hit=1; break; }; done
    if [ "$_hit" != 1 ]; then
      fail "(a) 豁免条目已失效，请删除：${_wp}（它已不在 _rt 清单、已贴得上或已不在位）"
    fi
  done
fi

# ── (b) Matrix 依赖钉版等于基线 ─────────────────────────────────────────────────
# 基线取 git 索引里的纯净文件（不取工作树），避免注入态或手改影响读数。
_py="$(git -C "$ROOT" show HEAD:vendor/hermes-agent/pyproject.toml | sed -n '/^matrix = \[/,/^\]/p')"
if [ -z "$_py" ]; then
  fail "(b) 基线 pyproject.toml 里取不到 matrix 依赖段"
else
  for spec in mautrix aiohttp aiosqlite asyncpg aiohttp-socks; do
    v="$(printf '%s\n' "$_py" | sed -n -E 's/^  "'"${spec}"'==([0-9.]+); sys_platform == .linux.",$/\1/p' | head -1)"
    if [ -z "$v" ]; then
      fail "(b) 基线 matrix 依赖段里取不到 ${spec} 的钉版"
      continue
    fi
    if ! grep -q -F -- "${spec}==${v}" "$HERE/mux/mx-lib.sh" "$HERE/mux/mx-sim-mautrix-ensure.sh"; then
      fail "(b) 推演程序里没有基线钉版 ${spec}==${v}"
    fi
    # 程序里出现的该包钉版，只要有一个不等于基线就是落后
    _bad="$(grep -n -E -- "${spec}==[0-9.]+" "$HERE/mux/mx-lib.sh" "$HERE/mux/mx-sim-mautrix-ensure.sh" | grep -v -F -- "${spec}==${v}" || true)"
    if [ -n "$_bad" ]; then
      fail "(b) ${spec} 钉版与基线 ${spec}==${v} 不一致：$(printf '%s' "$_bad" | tr '\n' ';' | cut -c1-200)"
    fi
  done
fi

# ── (c) launchd 环境段含派单层缺省 ──────────────────────────────────────────────
_env_body="$(sed -n -E '/^gateway_env\(\) \{/,/^\}/p' "$HERE/mux/mx-sim-gateway-service.sh")"
if [ -z "$_env_body" ]; then
  fail "(c) mx-sim-gateway-service.sh 里取不到 gateway_env 函数体"
elif ! grep -q '<key>KANBAN_UNMARKED_TIER</key>' <<< "$_env_body"; then
  fail "(c) gateway_env 缺 KANBAN_UNMARKED_TIER——网关由 launchd 拉起时读不到，未标层卡按 T2 不派发"
fi

# ── (d) 定时任务主动建议在推演环境显式关 ──────────────────────────────────────
# 上游 v1.1.0 起 cron.proactive 未设即开；审批臂不认建议卡，开着会把回合挂到审批超时。
# 档位单一事实源=mx-lib 的 _mx_cron_proactive，三份配置生成器经 env CRON_PROACTIVE 读它
# 并写进 cron 节。断言三层：档位函数的取值；日志走 stderr（函数放进命令替换时 stdout
# 只有档位值）；三生成器逐份写档位，且不覆盖 cron 节已有的其它键。
_fn="$(sed -n -E '/^_mx_cron_proactive\(\) \{/,/^\}/p' "$HERE/mux/mx-lib.sh")"
if [ -z "$_fn" ]; then
  fail "(d) mx-lib.sh 里取不到 _mx_cron_proactive 函数体"
else
  for _case in "=off" "on=on" "off=off" "yes=off" "1=off"; do
    _in="${_case%%=*}"; _want="${_case##*=}"
    _got="$(MX_CRON_PROACTIVE="$_in" bash -c 'log() { :; }; '"$_fn"'; _mx_cron_proactive' 2>/dev/null)"
    [ "$_got" = "$_want" ] || fail "(d) MX_CRON_PROACTIVE=「${_in}」时 _mx_cron_proactive 输出「${_got}」，应为「${_want}」"
  done
  _errf="$(mktemp -t sim-baseline-sync-d.XXXXXX)"
  MX_CRON_PROACTIVE=maybe bash -c 'log() { printf "logged:%s" "$*" >&2; }; '"$_fn"'; _mx_cron_proactive' >/dev/null 2>"$_errf"
  grep -q 'logged:' "$_errf" || fail "(d) MX_CRON_PROACTIVE 取值非法时没有记日志"
  rm -f "$_errf"
fi
_d_out="$(python3 - "$HERE/mux/mx-lib.sh" <<'PYEOF' 2>&1
import os, re, sys, textwrap
src = open(sys.argv[1], encoding='utf-8').read()
blocks = list(re.finditer(
    r"^([ \t]*)_cron = out\.get\('cron'\)\n[ \t]*out\['cron'\] = \{\*\*\(_cron if isinstance\(_cron, dict\) else \{\}\), 'proactive': os\.environ\['CRON_PROACTIVE'\]\}",
    src, re.M))
problems = []
if len(blocks) != 3:
    problems.append(f'写 cron 节的生成器 {len(blocks)} 份，应为 3 份（根配置、用户档、智能体档）')
passers = src.count('CRON_PROACTIVE="$(_mx_cron_proactive)"')
if passers != len(blocks):
    problems.append(f'传档位的生成器 {passers} 份与写档位的 {len(blocks)} 份对不上')
for i, m in enumerate(blocks, 1):
    code = textwrap.dedent(m.group(0))
    for preset, want in (({'cron': {'max_runs': 3}}, {'max_runs': 3, 'proactive': 'off'}),
                         ({'cron': 'not-a-map'}, {'proactive': 'off'}),
                         ({}, {'proactive': 'off'})):
        os.environ['CRON_PROACTIVE'] = 'off'
        ns = {'os': os, 'out': dict(preset)}
        exec(code, ns)
        got = ns['out'].get('cron')
        if got != want:
            problems.append(f'第 {i} 份生成器：原 cron={preset!r} 得到 {got!r}，应为 {want!r}')
if blocks:
    os.environ['CRON_PROACTIVE'] = 'on'
    ns = {'os': os, 'out': {}}
    exec(textwrap.dedent(blocks[0].group(0)), ns)
    if ns['out'].get('cron') != {'proactive': 'on'}:
        problems.append(f'档位为 on 时没原样写入：{ns["out"].get("cron")!r}')
for p in problems:
    print('PROBLEM', p)
PYEOF
)"
[ -z "$_d_out" ] || fail "(d) 生成器写定时任务档位：$(printf '%s' "$_d_out" | tr '\n' ';' | cut -c1-300)"

if [ "$fails" -gt 0 ]; then
  echo "sim-baseline-sync: $fails 处失败"
  exit 1
fi
echo "sim-baseline-sync: PASS（推演专用补丁可贴性、Matrix 钉版、launchd 环境段、定时任务档位四项断言通过）"
