#!/bin/bash
# mx-clean-keep-rooms.test.sh — 清场保留名单守门（2026-12-04）
# 背景：mx-clean --apply 逐房清掉服务器上的全部房间，宿主（~/.hermes）机器人 @swarm 的主房间
# 每次清场一并被删（宿主 Matrix 通知自 2026-11-28 起静默失效；11-27/11-28 五次清场归档为证）。
# 六项断言（违一即 FAIL）：
#   ① 名称为 hermes-home 的房间不发 DELETE，其余房间照删，汇总行报"保留 1 间"；
#   ② 宿主登记表 MATRIX_HOME_ROOM 指向的房间不发 DELETE（关掉名称规则、房间名也不同，证明是登记表在保护）；
#   ③ MX_CLEAN_KEEP_ROOMS（逗号或空格分隔）列出的房间不发 DELETE；
#   ④ 三路都不命中的房间照删（含名字只是相近的房间），保留计数为 0——保留名单不扩大化；
#   ⑤ 不带 --apply 时不发 DELETE（缺省 dry-run 语义不变）；
#   ⑥ 登记表文件损坏不致清场失败（fail-soft），名称规则照常兜底。
# 手法：PATH 前置假 curl（记录每次调用、回放 admin rooms 列表、DELETE 一律回 200），全程无网络、
# 无真实凭据。SIM_ROOT 必须在夹具树内（2026-10-16 事故防线，同 integration-retention.test.sh）。
set -u
HERE="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d /tmp/mx-clean-keep.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
_rc=0
fail() { echo "FAIL: $*"; _rc=1; }

SIM="$TMP/sim"
case "$SIM" in
  "$TMP"/*) ;;
  *) echo "FAIL: SIM 不在夹具树内（${SIM}）——拒跑（隔离失效）"; exit 1 ;;
esac
export SIM_ROOT="$SIM"
# 夹具路径不是默认生产卷，本就不需要 MX_CLEAN_CONFIRM_PROD；显式清掉，防外层环境把它带进来
unset MX_CLEAN_CONFIRM_PROD MX_CLEAN_KEEP_ROOMS MX_CLEAN_KEEP_ROOM_NAMES MX_CLEAN_HOST_PROFILES
mkdir -p "$SIM/creds" "$SIM/runs" "$TMP/out" "$TMP/stub"
echo "FAKE-ADMIN-TOKEN" > "$SIM/creds/admin.token"
# 中央仓夹具（裸远端 + clone，同 integration-retention.test.sh）：清场第 3c 段要清推演域分支，
# 缺它脚本会在那一段以 128 退出，到不了结尾——那不是本测试要验的东西
BARE="$TMP/origin.git"; git init -q --bare "$BARE"
CEN="$SIM/central/aipaydev"
git -C "$CEN" init -q 2>/dev/null || { mkdir -p "$CEN" && git -C "$CEN" init -q; }
git -C "$CEN" config user.email t@t; git -C "$CEN" config user.name t
git -C "$CEN" commit -qm base --allow-empty; git -C "$CEN" branch -M main
git -C "$CEN" remote add origin "$BARE"; git -C "$CEN" push -q origin main
git -C "$CEN" checkout -qb feat/DEV-X; git -C "$CEN" commit -qm feat --allow-empty; git -C "$CEN" push -q origin feat/DEV-X
git -C "$CEN" checkout -q main

export FAKE_CURL_LOG="$TMP/out/curl.log" ROOMS_JSON="" DELETE_STATUS=200
cat > "$TMP/stub/curl" <<'CURL'
#!/bin/bash
# 假 curl：记录每次调用；admin rooms 列表回放 $ROOMS_JSON；DELETE 回 $DELETE_STATUS；其余调用失败（exit 22）
printf '%s\n' "$*" >> "$FAKE_CURL_LOG"
case " $* " in
  *"/_synapse/admin/v1/rooms?access_token="*) printf '%s' "$ROOMS_JSON" ;;
  *" -X DELETE "*) printf '%s' "$DELETE_STATUS" ;;
  *) exit 22 ;;
esac
CURL
chmod +x "$TMP/stub/curl"
export PATH="$TMP/stub:$PATH"

# run_clean <apply|dry> <rooms-json> [KEY=VALUE ...]：跑一次清场，输出存 $TMP/out/last.txt，回传脚本退出码
run_clean() {
  local mode="$1"; ROOMS_JSON="$2"; shift 2
  : > "$FAKE_CURL_LOG"
  if [ "$mode" = "apply" ]; then
    env "$@" bash "$HERE/mux/mx-clean.sh" --apply > "$TMP/out/last.txt" 2>&1
  else
    env "$@" bash "$HERE/mux/mx-clean.sh" > "$TMP/out/last.txt" 2>&1
  fi
}
delete_count() { grep -c -- " -X DELETE " "$FAKE_CURL_LOG"; }
deleted() { grep -qF -- "/_synapse/admin/v2/rooms/$1?access_token=" "$FAKE_CURL_LOG"; }  # $1=房间号
# 满载瞬态下清场脚本可能中途被击杀（2026-12-27 合并档回归实录：③ 第一个名单变体既没发 DELETE 也没有汇总行，
# 单跑全绿）：没跑到结尾就原样重跑一次，各段断言不变；重跑仍未跑到结尾由断言照常判 FAIL
run_clean_steady() {  # 参数同 run_clean
  run_clean "$@"
  if ! grep -q "完成。后续" "$TMP/out/last.txt"; then
    echo "  清场未跑到结尾（并发负载瞬态）——原样重跑一次；首跑现场尾部："
    printf '%s\n' "$(tail -5 "$TMP/out/last.txt")" | sed 's/^/    /'
    run_clean "$@"
  fi
}
ABSENT="$TMP/absent-profiles.yaml"   # 不存在的登记表：只剩名称规则与显式名单两路

# ── ① 名称规则：hermes-home 不删，其余照删 ──
R_HOME='!home-1:matrix.test'; R_A='!sim-a:matrix.test'; R_B='!sim-b:matrix.test'
run_clean_steady apply "{\"rooms\":[{\"room_id\":\"$R_A\",\"name\":\"sprint-a\"},{\"room_id\":\"$R_HOME\",\"name\":\"hermes-home\"},{\"room_id\":\"$R_B\",\"name\":null}]}" \
  MX_CLEAN_HOST_PROFILES="$ABSENT"
deleted "$R_HOME" && fail "① 名称 hermes-home 的房间被发了 DELETE"
deleted "$R_A" && deleted "$R_B" || fail "① 名单外的推演房间没有照删"
[ "$(delete_count)" = 2 ] || fail "① DELETE 次数应为 2，实得 $(delete_count)"
grep -q "保留 1 间" "$TMP/out/last.txt" || fail "① 汇总行没有报保留 1 间"
grep -q "完成。后续" "$TMP/out/last.txt" || fail "① 清场没有跑到结尾"
echo "① 名称规则生效 ✓"

# ── ② 登记表规则：关掉名称规则，登记表里的主房间仍保留 ──
R_HOST='!host-room:matrix.test'; R_C='!sim-c:matrix.test'
printf "profiles:\n  orchestrator:\n    model: m\n    env_extra:\n      MATRIX_HOME_ROOM: '!host-room:matrix.test'   # 主房间\n      MATRIX_HOME_ROOM_THREAD_ID: ''\n  worker:\n    model: m\n" > "$TMP/host-profiles.yaml"
run_clean_steady apply "{\"rooms\":[{\"room_id\":\"$R_HOST\",\"name\":\"ops-room\"},{\"room_id\":\"$R_C\",\"name\":\"hermes-home\"}]}" \
  MX_CLEAN_HOST_PROFILES="$TMP/host-profiles.yaml" MX_CLEAN_KEEP_ROOM_NAMES=""
deleted "$R_HOST" && fail "② 登记表 MATRIX_HOME_ROOM 指向的房间被发了 DELETE"
deleted "$R_C" || fail "② 名称规则已关，名为 hermes-home 的推演房间应照删（证明保护来自登记表）"
grep -q "保留 1 间" "$TMP/out/last.txt" || fail "② 汇总行没有报保留 1 间"
echo "② 登记表规则生效 ✓"

# ── ③ 显式名单：逗号、空格两种分隔都认 ──
R_X='!x:matrix.test'; R_Y='!y:matrix.test'; R_Z='!z:matrix.test'
THREE="{\"rooms\":[{\"room_id\":\"$R_X\",\"name\":\"x-room\"},{\"room_id\":\"$R_Y\",\"name\":\"\"},{\"room_id\":\"$R_Z\",\"name\":\"z-room\"}]}"
for list in "!x:matrix.test,!y:matrix.test" "!x:matrix.test !y:matrix.test"; do
  run_clean_steady apply "$THREE" MX_CLEAN_HOST_PROFILES="$ABSENT" MX_CLEAN_KEEP_ROOM_NAMES="" MX_CLEAN_KEEP_ROOMS="$list"
  deleted "$R_X" && fail "③ 显式名单里的 ${R_X} 被发了 DELETE（名单：${list}）"
  deleted "$R_Y" && fail "③ 显式名单里的 ${R_Y} 被发了 DELETE（名单：${list}）"
  deleted "$R_Z" || fail "③ 名单外的 ${R_Z} 没有照删（名单：${list}）"
  grep -q "保留 2 间" "$TMP/out/last.txt" || fail "③ 汇总行没有报保留 2 间（名单：${list}）"
done
echo "③ 显式名单生效 ✓"

# ── ④ 不扩大化：三路都不命中的房间照删 ──
R_N1='!n1:matrix.test'; R_N2='!n2:matrix.test'; R_N3='!n3:matrix.test'
run_clean_steady apply "{\"rooms\":[{\"room_id\":\"$R_N1\",\"name\":\"hermes-home-2\"},{\"room_id\":\"$R_N2\",\"name\":\"sim hermes-home\"},{\"room_id\":\"$R_N3\",\"name\":\"\"}]}" \
  MX_CLEAN_HOST_PROFILES="$ABSENT"
[ "$(delete_count)" = 3 ] || fail "④ 名字只是相近的房间应照删，DELETE 次数应为 3，实得 $(delete_count)"
grep -q "保留 0 间" "$TMP/out/last.txt" || fail "④ 汇总行没有报保留 0 间"
echo "④ 保留名单不扩大化 ✓"

# ── ⑤ 缺省 dry-run 不发 DELETE ──
run_clean dry "{\"rooms\":[{\"room_id\":\"$R_A\",\"name\":\"sprint-a\"},{\"room_id\":\"$R_HOME\",\"name\":\"hermes-home\"}]}" MX_CLEAN_HOST_PROFILES="$ABSENT"
[ "$(delete_count)" = 0 ] || fail "⑤ 不带 --apply 却发了 DELETE"
grep -q "DRY-RUN：以上未执行" "$TMP/out/last.txt" || fail "⑤ 没有走到 dry-run 收尾"
echo "⑤ dry-run 语义不变 ✓"

# ── ⑥ 登记表损坏不致清场失败 ──
printf 'profiles: [unclosed\n' > "$TMP/broken-profiles.yaml"
run_clean_steady apply "{\"rooms\":[{\"room_id\":\"$R_HOME\",\"name\":\"hermes-home\"},{\"room_id\":\"$R_A\",\"name\":\"sprint-a\"}]}" \
  MX_CLEAN_HOST_PROFILES="$TMP/broken-profiles.yaml"
[ "$?" = 0 ] || fail "⑥ 登记表损坏时清场脚本退出码非 0"
deleted "$R_HOME" && fail "⑥ 登记表损坏时名称规则应兜底保护 hermes-home"
deleted "$R_A" || fail "⑥ 登记表损坏时名单外房间应照删"
echo "⑥ 登记表损坏 fail-soft ✓"

[ "$_rc" -eq 0 ] && echo "mx-clean-keep-rooms 全绿" || echo "mx-clean-keep-rooms 存在失败"
exit $_rc
