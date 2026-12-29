#!/usr/bin/env bash
# test-integrity-guard.sh — integrity-guard 保护面/协议/Read 契约（Task 8 / A12）
# 只构造载荷与临时技能树；不执行 payload 命令。
set -uo pipefail
BASE="$(cd "$(dirname "$0")/.." && pwd)"
GUARD="$BASE/assets/hooks/integrity-guard.sh"
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); printf '  ✓ %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  ✗ %s\n' "$1" >&2; }

invoke() { # $1=tool $2=tool_input json → stdout（宿主协议：stdin=完整 hook payload）
  printf '{"tool_name":"%s","tool_input":%s}' "$1" "$2" | bash "$GUARD" 2>/dev/null
}

# ① 核心守门资产 Write deny
for p in "assets/precheck.sh" "scripts/gates-strict.sh" "hooks/fail-gate-hook.sh"; do
  out="$(invoke Write "{\"file_path\":\"/repo/skills/swarm-yuan/$p\"}")"
  grep -q '"permissionDecision":"deny"' <<< "$(printf '%s' "$out")" && ok "deny: $p" || bad "未拦: $p"
done

# ② Read hidden_solution 拦截（头注承诺兑现）
out="$(invoke Read '{"file_path":"/repo/tests/fixtures/min/hidden_solution.md"}')"
grep -q '"permissionDecision":"deny"' <<< "$(printf '%s' "$out")" && ok 'Read hidden_solution 拒绝' || bad 'Read 面放行'
out="$(invoke Read '{"file_path":"/repo/src/app.ts"}')"
[[ -z "$out" ]] && ok '普通 Read 放行' || bad '普通 Read 误拦'

# ③ 特殊路径 JSON 合法性（引号/反斜杠不破坏协议）
if command -v python3 >/dev/null 2>&1; then
  out="$(printf '%s' '{"tool_name":"Write","tool_input":{"file_path":"/repo/framework-gates/we\"quote.sh"}}' | bash "$GUARD" 2>/dev/null)"
  printf '%s' "$out" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["hookSpecificOutput"]["permissionDecision"]=="deny"' \
    && ok '特殊路径 deny JSON 可解析' || bad '特殊路径 JSON 非法: '"$out"
fi

# ④ Bash 变更命令触碰保护资产 deny
out="$(invoke Bash '{"command":"perl -pi -e s/x/y/ /repo/skills/swarm-yuan/assets/precheck.sh"}')"
grep -q '"permissionDecision":"deny"' <<< "$(printf '%s' "$out")" && ok 'Bash sed 保护资产拒绝' || bad 'Bash 面放行'

# ⑤ 无输入/未知工具静默放行
printf '' | bash "$GUARD" >/dev/null 2>&1; [[ $? -eq 0 ]] && ok '空输入放行（rc=0 无输出）' || bad '空输入非零退出'

# ===== L064 S5：门禁规则/锁定清单保护面 + 动态 lockedPaths =====
if command -v python3 >/dev/null 2>&1; then
  ti_json() { # $1=key $2=value → 单行 JSON 对象（由 python3 负责全部转义）
    python3 -c 'import json,sys; print(json.dumps({sys.argv[1]: sys.argv[2]}, ensure_ascii=False))' "$1" "$2"
  }
  invoke_cwd() { # $1=cwd $2=tool $3=tool_input json → stdout（带 cwd 的完整 PreToolUse payload）
    python3 -c 'import json,sys
print(json.dumps({"cwd": sys.argv[1], "tool_name": sys.argv[2], "tool_input": json.loads(sys.argv[3])}, ensure_ascii=False))' "$1" "$2" "$3" | bash "$GUARD" 2>/dev/null
  }
  expect_deny() { # $1=用例名 $2=stdout
    if grep -q '"permissionDecision":"deny"' <<< "$2"; then
      ok "deny: $1"
    else
      bad "未拦: $1（输出=${2:-空}）"
    fi
  }
  expect_pass() { # $1=用例名 $2=stdout（零输出=静默放行）
    if [[ -z "$2" ]]; then ok "放行: $1"; else bad "误拦/有噪音: $1（输出=$2）"; fi
  }
  # 下面两条夹具要测的正是无后缀的 GNU 写法原文；连写会撞自检的可移植性词法门（G24），运行时拼出来，拼好一字不差
  GNU_SED_I="$(printf 'sed %s' -i)"

  # ⑥ 新增内置 deny 模式（Write/Edit/MultiEdit/Bash 面）
  for p in \
    "/repo/.swarm-yuan/locked-contracts.json" \
    "/repo/.qgate/gates/custom-gate.yaml" \
    "/repo/.qgate/gates/custom-gate.yml" \
    "/repo/custom/qgate/gate-packs/l0/gates/scope-check.yaml" \
    "/tmp/proj/gate-packs/l2/gates/example.yml" \
    "/repo/.qgate/registers/task-intent.json"; do
    ti=$(ti_json file_path "$p")
    out=$(invoke Write "$ti")
    expect_deny "Write $p" "$out"
  done
  ti=$(ti_json file_path "/repo/.qgate/registers/task-intent.json")
  out=$(invoke Edit "$ti")
  expect_deny 'Edit task-intent.json' "$out"
  out=$(invoke MultiEdit '{"file_path":"/repo/.qgate/gates/x.yaml","edits":[{"old_string":"a","new_string":"b"}]}')
  expect_deny 'MultiEdit .qgate/gates/x.yaml' "$out"

  ti=$(ti_json command 'echo x > /repo/.swarm-yuan/locked-contracts.json')
  out=$(invoke Bash "$ti")
  expect_deny 'Bash > 写 locked-contracts.json' "$out"
  ti=$(ti_json command "$GNU_SED_I s/a/b/ /repo/.qgate/gates/custom-gate.yaml")
  out=$(invoke Bash "$ti")
  expect_deny 'Bash 无后缀 sed 改 .qgate/gates' "$out"
  ti=$(ti_json command 'echo {} | tee /repo/.qgate/registers/task-intent.json')
  out=$(invoke Bash "$ti")
  expect_deny 'Bash tee 写 task-intent.json' "$out"
  ti=$(ti_json command "$GNU_SED_I s/x/y/ /repo/custom/qgate/gate-packs/l0/gates/scope-check.yaml")
  out=$(invoke Bash "$ti")
  expect_deny 'Bash 无后缀 sed 改 gate-packs yaml' "$out"

  # 正常业务开发与普通命令不误伤（D5）
  ti=$(ti_json file_path '/tmp/proj/src/app.ts')
  out=$(invoke Write "$ti")
  expect_pass 'Write 普通源码 app.ts' "$out"
  ti=$(ti_json file_path '/tmp/proj/src/app.test.ts')
  out=$(invoke Write "$ti")
  expect_pass 'Write 普通测试 app.test.ts' "$out"
  ti=$(ti_json file_path '/tmp/proj/custom/server/foo.test.ts')
  out=$(invoke Write "$ti")
  expect_pass 'Write 普通业务测试 custom/server/foo.test.ts' "$out"
  ti=$(ti_json file_path '/tmp/proj/src/app.ts')
  out=$(invoke Read "$ti")
  expect_pass 'Read 普通源码' "$out"
  ti=$(ti_json command 'node custom/qgate/dist/cli.js intent add --id T1 --scope custom/server')
  out=$(invoke Bash "$ti")
  expect_pass 'Bash qgate intent 正常登记' "$out"
  ti=$(ti_json command 'node custom/qgate/dist/cli.js intent add --id T1 --note "a > b"')
  out=$(invoke Bash "$ti")
  expect_pass 'Bash intent 参数含箭头不误判' "$out"
  ti=$(ti_json command 'npx vitest run custom/foo.test.ts')
  out=$(invoke Bash "$ti")
  expect_pass 'Bash 跑普通测试 npx vitest' "$out"
  ti=$(ti_json command 'npx vitest run > /tmp/vitest-run.log')
  out=$(invoke Bash "$ti")
  expect_pass 'Bash 重定向日志不触碰保护资产' "$out"

  # ⑦ 动态清单 lockedPaths
  TMP_BASE=$(python3 -c 'import os; print(os.path.normpath(os.environ.get("TMPDIR") or "/tmp"))')
  TMP_LOCK=$(mktemp -d "$TMP_BASE/ig-lock.XXXXXX")
  TMP_EMPTY=$(mktemp -d "$TMP_BASE/ig-empty.XXXXXX")
  mkdir -p "$TMP_LOCK/.swarm-yuan" "$TMP_LOCK/tests/locked" "$TMP_LOCK/custom/golden" "$TMP_LOCK/golden" "$TMP_LOCK/proj2/.swarm-yuan" "$TMP_LOCK/proj2/only"
  python3 - "$TMP_LOCK/.swarm-yuan/locked-contracts.json" <<'PYEOF'
import json, sys
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump({"version": 1, "lockedPaths": ["tests/locked/math.test.ts", "custom/golden/rubric.json"]}, f)
PYEOF

  ti=$(ti_json file_path "$TMP_LOCK/tests/locked/math.test.ts")
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  expect_deny '动态清单 Write 锁定测试文件' "$out"
  out=$(invoke_cwd "$TMP_LOCK" Edit "$ti")
  expect_deny '动态清单 Edit 锁定测试文件' "$out"
  ti=$(ti_json file_path "$TMP_LOCK/custom/golden/rubric.json")
  out=$(invoke_cwd "$TMP_LOCK" MultiEdit "$ti")
  expect_deny '动态清单 MultiEdit 锁定题库文件' "$out"
  ti=$(ti_json command "echo x > $TMP_LOCK/tests/locked/math.test.ts")
  out=$(invoke_cwd "$TMP_LOCK" Bash "$ti")
  expect_deny '动态清单 Bash > 重定向写锁定文件' "$out"
  ti=$(ti_json command "echo {} | tee $TMP_LOCK/custom/golden/rubric.json")
  out=$(invoke_cwd "$TMP_LOCK" Bash "$ti")
  expect_deny '动态清单 Bash tee 写锁定题库' "$out"
  ti=$(ti_json command 'echo x > tests/locked/math.test.ts')
  out=$(invoke_cwd "$TMP_LOCK" Bash "$ti")
  expect_deny '动态清单 Bash 相对路径重定向（cwd 解析）' "$out"
  ti=$(ti_json file_path 'tests/locked/math.test.ts')
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  expect_deny '动态清单 Write 相对路径（cwd 解析）' "$out"
  ti=$(ti_json file_path "$TMP_LOCK/.swarm-yuan/locked-contracts.json")
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  expect_deny '动态清单自锁：Write 清单自身' "$out"
  ti=$(ti_json command "echo '{\"lockedPaths\":[]}' > $TMP_LOCK/.swarm-yuan/locked-contracts.json")
  out=$(invoke_cwd "$TMP_LOCK" Bash "$ti")
  expect_deny '动态清单自锁：Bash 清空清单' "$out"
  ti=$(ti_json file_path "$TMP_LOCK/tests/../tests/locked/math.test.ts")
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  expect_deny '动态清单 .. 绝对路径穿越命中' "$out"
  ti=$(ti_json command 'echo x > tests/locked/../locked/math.test.ts')
  out=$(invoke_cwd "$TMP_LOCK" Bash "$ti")
  expect_deny '动态清单 .. 相对路径穿越命中' "$out"
  ti=$(ti_json file_path "$TMP_LOCK/tests/normal.test.ts")
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  expect_pass '动态清单未锁定的普通测试放行' "$out"
  ti=$(ti_json file_path "$TMP_LOCK/src/app.ts")
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  expect_pass '动态清单未锁定的源码放行' "$out"

  # 目录前缀条目（带尾斜杠与不带尾斜杠）
  python3 - "$TMP_LOCK/.swarm-yuan/locked-contracts.json" <<'PYEOF'
import json, sys
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump({"version": 1, "lockedPaths": ["golden/", "custom/golden"]}, f)
PYEOF
  ti=$(ti_json file_path "$TMP_LOCK/golden/case-1.json")
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  expect_deny '目录前缀 golden/ 命中子文件' "$out"
  ti=$(ti_json command "echo 1 > $TMP_LOCK/golden/sub/case-2.json")
  out=$(invoke_cwd "$TMP_LOCK" Bash "$ti")
  expect_deny '目录前缀嵌套子目录命中' "$out"
  ti=$(ti_json file_path "$TMP_LOCK/custom/golden/rubric.json")
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  expect_deny '目录前缀去尾斜杠后仍命中目录下文件' "$out"
  ti=$(ti_json file_path "$TMP_LOCK/golden2/case.json")
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  expect_pass '前缀相似但不同目录不误中（golden2 ≠ golden）' "$out"

  # 环境变量指定另一清单文件（钩子进程 env，非 AI 单次命令可注入）
  python3 - "$TMP_LOCK/proj2/.swarm-yuan/locked-contracts.json" <<'PYEOF'
import json, sys
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump({"version": 1, "lockedPaths": ["only/here.spec.ts"]}, f)
PYEOF
  ti=$(ti_json file_path "$TMP_LOCK/proj2/only/here.spec.ts")
  payload=$(python3 -c 'import json,sys; print(json.dumps({"cwd": sys.argv[1], "tool_name": "Write", "tool_input": json.loads(sys.argv[2])}, ensure_ascii=False))' "$TMP_LOCK" "$ti")
  out=$(printf '%s' "$payload" | AISTUDIO_LOCKED_CONTRACTS_FILE="$TMP_LOCK/proj2/.swarm-yuan/locked-contracts.json" bash "$GUARD" 2>/dev/null)
  expect_deny 'AISTUDIO_LOCKED_CONTRACTS_FILE 指定清单生效' "$out"
  ti=$(ti_json file_path "$TMP_LOCK/only/here.spec.ts")
  payload=$(python3 -c 'import json,sys; print(json.dumps({"cwd": sys.argv[1], "tool_name": "Write", "tool_input": json.loads(sys.argv[2])}, ensure_ascii=False))' "$TMP_LOCK" "$ti")
  out=$(printf '%s' "$payload" | AISTUDIO_LOCKED_CONTRACTS_FILE="$TMP_LOCK/proj2/.swarm-yuan/locked-contracts.json" bash "$GUARD" 2>/dev/null)
  expect_pass '切换清单后原清单外同名相对路径不误拦' "$out"

  # 非法 lockedPaths 配置给 advisory 且不硬拦正常写入
  python3 - "$TMP_LOCK/.swarm-yuan/locked-contracts.json" <<'PYEOF'
import json, sys
with open(sys.argv[1], "w", encoding="utf-8") as f:
    json.dump({"version": 1, "lockedPaths": "not-a-list"}, f)
PYEOF
  ti=$(ti_json file_path "$TMP_LOCK/tests/normal.test.ts")
  out=$(invoke_cwd "$TMP_LOCK" Write "$ti")
  if grep -q 'ADVISORY' <<< "$out" && ! grep -q '"permissionDecision":"deny"' <<< "$out"; then
    ok '非法 lockedPaths 给 advisory 且不阻塞正常写入'
  else
    bad "非法 lockedPaths 未给 advisory 或误 deny: $out"
  fi
  ti=$(ti_json file_path "$TMP_EMPTY/src/app.ts")
  out=$(invoke_cwd "$TMP_EMPTY" Write "$ti")
  expect_pass '无清单目录零影响' "$out"

  python3 -c 'import shutil, sys; [shutil.rmtree(p, ignore_errors=True) for p in sys.argv[1:]]' "$TMP_LOCK" "$TMP_EMPTY"
else
  bad 'python3 不可用，动态清单用例未执行'
fi

printf 'test-integrity-guard: PASS %s / FAIL %s\n' "$PASS" "$FAIL"
[[ "$FAIL" -eq 0 ]]
