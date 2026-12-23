#!/usr/bin/env bash
# test-registry —— 事实注册表对账（WP1）
# 覆盖：--check 通过态 / 变异必红（防 vacuous pass）/ --counts 关键计数。
set -uo pipefail
PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
NAME=test-registry
OK=0; FAIL=0
ok()  { OK=$((OK+1));  echo "  ok $*"; }
bad() { FAIL=$((FAIL+1)); echo "  fail $*"; }

# 1) 对账通过态
if bash "$ROOT/scripts/registry-render.sh" --check >/tmp/test-registry.log 2>&1; then
  ok "--check 通过"
else
  bad "--check 未通过（详见 /tmp/test-registry.log）"
  sed -n '1,20p' /tmp/test-registry.log
fi

# 2) 变异必红：fixture 列改指向不存在目录 -> check 必须 exit 1（vacuous pass 防线）
TMP=$(mktemp -d "${TMPDIR:-/tmp}/reg-mut.XXXXXX"); trap 'rm -rf "$TMP"' EXIT
cp -R "$ROOT/assets/registry" "$TMP/registry"
sed '3s#tests/gate-fixtures/branch#__mutated_missing__#' "$TMP/registry/gates.tsv" > "$TMP/g" && mv "$TMP/g" "$TMP/registry/gates.tsv"
if grep -q '__mutated_missing__' "$TMP/registry/gates.tsv"; then ok "变异已写入（行3 fixture=不存在路径）"; else bad "变异未写入（测试自身 sed 失效）"; fi
if SWARM_REGISTRY_DIR="$TMP/registry" bash "$ROOT/scripts/registry-render.sh" --check >/dev/null 2>&1; then
  bad "变异未被发现（fixture 列篡改后仍通过 = vacuous pass）"
else
  ok "变异必红（gates.fixture 列篡改被检出）"
fi

# 3) 变异必红：enforce 声明与 gate-enforce-level.conf 有效分层分叉
cp -R "$ROOT/assets/registry" "$TMP/registry2"
sed '3s/\tstrict\t/\tadvisory\t/' "$TMP/registry2/gates.tsv" > "$TMP/g2" && mv "$TMP/g2" "$TMP/registry2/gates.tsv"
if grep -q $'\tadvisory\t' "$TMP/registry2/gates.tsv"; then ok "变异已写入（行3 enforce=advisory）"; else bad "变异未写入（测试自身 sed 失效）"; fi
if SWARM_REGISTRY_DIR="$TMP/registry2" bash "$ROOT/scripts/registry-render.sh" --check >/dev/null 2>&1; then
  bad "enforce 声明分叉未被发现"
else
  ok "enforce 声明≠有效分层被检出"
fi

# 3b) 变异必红：runtimes.tsv 基线改动后，upstream-baseline 状态表必须失配
cp -R "$ROOT/assets/registry" "$TMP/registry3"
awk 'BEGIN{FS=OFS="\t"} $1=="openspec"{$7="v0.0.0-mutated"} {print}' \
  "$TMP/registry3/runtimes.tsv" > "$TMP/r3" && mv "$TMP/r3" "$TMP/registry3/runtimes.tsv"
if grep -q 'v0.0.0-mutated' "$TMP/registry3/runtimes.tsv"; then
  ok "变异已写入（openspec 基线篡改）"
else
  bad "变异未写入（测试自身 awk 失效）"
fi
if SWARM_REGISTRY_DIR="$TMP/registry3" bash "$ROOT/scripts/registry-render.sh" --check >/dev/null 2>&1; then
  bad "runtimes.tsv 基线改动未反映到 upstream-baseline（双源漂移未被检出）"
else
  ok "双源漂移必红（状态表 ≠ runtimes.tsv）"
fi

# 3c) 生命周期报告可用（只读，不因观察项而失败）
if bash "$ROOT/scripts/registry-render.sh" --lifecycle >/tmp/test-registry-lifecycle.log 2>&1 \
   && grep -q '生命周期候选' /tmp/test-registry-lifecycle.log; then
  ok "--lifecycle 输出候选清单"
else
  bad "--lifecycle 未输出候选清单"
fi

# 4) counts 关键计数（与 facts 闭合一的再断言）
C=$(bash "$ROOT/scripts/registry-render.sh" --counts)
for kv in REG_GATES_TOTAL=59 REG_REFERENCES=64 REG_UNIVERSAL_FILES=114 REG_UNIVERSAL_FILES_CORE=52 REG_RUNTIMES_WIRED=15; do
  if grep -qx "$kv" <<< "$(printf '%s\n' "$C")"; then ok "$kv"; else bad "缺 $kv"; fi
done

# 5) 离线清单数据行 ↔ 注册表基线（2026-12-23 复盘批变更 7，吸收总账 P263）。
# 此前这层对账只挂在全量档的技能全量面（test-r118-release-hardening ⑥），合并档与推送前档
# 跑不到——R161、R162 两轮清单落后注册表六行，到 R163 才追平。带版本的安装行逐行比：
# 清单 spec 里的版本 = 注册表 baseline 里的版本。宿主两行与大小写不同的三行按别名对应。
cmp_manifest() {  # $1=离线清单  $2=runtimes.tsv → 每条漂移一行，末行「COMPARED <比对行数>」
  local mf="$1" tsv="$2" cmp=0 id ch spec note rid base mver rver
  while IFS='|' read -r id ch spec note; do
    case "$ch" in
      npm) mver=${spec##*@} ;;
      pip) mver=${spec##*==} ;;
      *) continue ;;
    esac
    rid="$id"
    case "$id" in
      claude-code-host) rid=claude-code ;;
      codex-host) rid=codex-cli ;;
      gitnexus) rid=GitNexus ;;
      ecc) rid=ECC ;;
    esac
    base=$(awk -F'\t' -v r="$rid" '$1==r {print $7; exit}' "$tsv")
    rver=$(printf '%s\n' "$base" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+([-.][0-9]+)*' | tail -1)
    cmp=$((cmp+1))
    if [ -z "$rver" ] || [ "$mver" != "$rver" ]; then
      echo "DRIFT $id: 清单 $mver ↔ 注册表 ${rver:-无此行}"
    fi
  done <<EOF
$(grep -Ev '^[[:space:]]*(#|$)' "$mf")
EOF
  echo "COMPARED $cmp"
}
REAL_OUT=$(cmp_manifest "$ROOT/scripts/offline-manifest.conf" "$ROOT/assets/registry/runtimes.tsv")
# 先读后查（here-string）：grep -q 一命中就退出，内建输出直接接管道会在 pipefail 下拿到断管道的退出码（仓内词法门的写法）
if grep -qx 'COMPARED 10' <<< "$REAL_OUT" && ! grep -q '^DRIFT' <<< "$REAL_OUT"; then
  ok "离线清单 10 行带版本安装行与注册表基线逐行一致"
else
  bad "离线清单与注册表基线不一致：$(printf '%s' "$REAL_OUT" | tr '\n' ';')"
fi
# 变异必红：把清单里第一条带版本的 npm 安装行改掉版本，对账必须点名这一行。
# 版本号从清单里现取、不写死：写死的话组件一进位，这里的替换就落空，每轮进位都得改测试。
MUT_LINE=$(grep -m1 -E '^[A-Za-z0-9_.-]+[|]npm[|]' "$ROOT/scripts/offline-manifest.conf")
# 三列都用 shell 自带的字符串截取取：cut 在中英文混排的行上会按 locale 报 Illegal byte sequence
MUT_ID=${MUT_LINE%%|*}
MUT_REST=${MUT_LINE#*|}        # npm|spec|note
MUT_SPEC=${MUT_REST#*|}        # spec|note
MUT_SPEC=${MUT_SPEC%%|*}       # spec
MUT_PKG=${MUT_SPEC%@*}
MUT_VER=${MUT_SPEC##*@}
# 末段加一：末段不是纯数字时加一也会得到另一个版本，照样构成漂移
MUT_NEW=$(printf '%s\n' "$MUT_VER" | awk '{ n=split($0, p, "."); p[n]=p[n]+1; out=p[1]; for (i=2; i<=n; i++) out=out "." p[i]; print out }')
MUT_NEW_SPEC="$MUT_PKG@$MUT_NEW"
awk -F'|' -v id="$MUT_ID" -v old="$MUT_SPEC" -v new="$MUT_NEW_SPEC" \
  'BEGIN{OFS="|"} $1==id && $3==old && !done { $3=new; done=1 } {print}' \
  "$ROOT/scripts/offline-manifest.conf" > "$TMP/manifest-mut.conf"
if [ -n "$MUT_LINE" ] && grep -qF "|$MUT_NEW_SPEC|" "$TMP/manifest-mut.conf"; then ok "变异已写入（${MUT_ID} ${MUT_VER}→${MUT_NEW}）"; else bad "变异未写入（清单里找不到带版本的 npm 安装行，或测试自身改写失效）"; fi
MUT_OUT=$(cmp_manifest "$TMP/manifest-mut.conf" "$ROOT/assets/registry/runtimes.tsv")
if [ -n "$MUT_ID" ] && grep -q "^DRIFT $MUT_ID: 清单 $MUT_NEW " <<< "$MUT_OUT"; then
  ok "变异必红（清单版本与注册表不一致被检出）"
else
  bad "清单落后注册表未被发现：$(printf '%s' "$MUT_OUT" | tr '\n' ';')"
fi

echo "$NAME: $OK ok / $FAIL fail"
[ "$FAIL" = 0 ]
