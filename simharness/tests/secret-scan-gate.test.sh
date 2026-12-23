#!/bin/bash
# secret-scan-gate.test.sh — 密钥泄漏扫描守门（质量 B③，2026-10-16 立；2026-12-23 复盘批重写）
# 来源：win10-mig 第四轮明文密钥泄漏事故（7 外部 API key+2 微信 token+1 matrix
# token+QQ 授权码随安装包外泄）的产品化根治——泄漏面从「打包前人工扫」升级为
# 「每次守门机械扫」。
# 扫描面：本仓 git 跟踪文件，vendor/ 除外（钉版上游基线，另走 VENDOR_SYNC 通道）；
#         未跟踪文件不在扫描面（另有 git status 面）。
# 2026-12-23 修复（规格 2026-12-23-full-retro-guards-isolation 变更 1）：原脚本按两仓布局
#   找 .git 目录，单仓整合后一个仓都没扫却恒 PASS。现在仓根按「环境变量 MX_OVERLAY_ROOT →
#   脚本所在仓」解析；零扫描即失败；带反例自检（临时仓植入假令牌必须被报出）。
# 判据：命中密钥模式、不是已知假令牌形态、也不在白名单 → FAIL。输出只带位置与掩码，不落原值。
# 白名单：tests/secret-scan-whitelist.txt 逐行登记「已知安全的假 token 字面量」
#         （测试夹具/文档示例）——新增夹具只加白名单行，不改守门逻辑。
# 模式族（win10 第四轮泄漏清单反推 + 常见密钥前缀）：
#   sk-* / syt_* / m0-*        OpenAI 兼容形态、微信 bot token、mem0
#   <键名>赋值                 api_key、token、secret、授权码；值必须是带引号的 24 位以上字面量
#   gh?_* / github_pat_*       GitHub 令牌
#   AKIA*                      AWS 访问键
#   xox?-* / AIza* / ?k_live_* Slack、Google、Stripe
#   eyJ*.*.*                   JWT
#   -----BEGIN … PRIVATE KEY-----  私钥块：只有同文件里另有 60 位以上的 base64 长行才算命中
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WL="$HERE/tests/secret-scan-whitelist.txt"

Q="['\"]"
PAT="(^|[^A-Za-z0-9])sk-[A-Za-z0-9]{20,}|(^|[^A-Za-z0-9])syt_[A-Za-z0-9]{10,}|(^|[^A-Za-z0-9])m0-[A-Za-z0-9]{20,}"
# 键名的大小写变体都收（apiKey、API_KEY 这类驼峰与全大写写法；2026-12-23 反例自检抓出旧模式只认小写的盲区）
PAT="$PAT|([Aa]pi[_-]?[Kk]ey|API[_-]?KEY|[Tt]oken|TOKEN|[Ss]ecret|SECRET|授权码)${Q}?[[:space:]]*[:=][[:space:]]*${Q}[A-Za-z0-9_-]{24,}${Q}"
PAT="$PAT|(^|[^A-Za-z0-9])(gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})"
PAT="$PAT|(^|[^A-Za-z0-9])AKIA[0-9A-Z]{16}([^A-Za-z0-9]|\$)"
PAT="$PAT|(^|[^A-Za-z0-9])(xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|[sr]k_live_[0-9A-Za-z]{24,})"
PAT="$PAT|(^|[^A-Za-z0-9])eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"
PAT="$PAT|-----BEGIN ([A-Z0-9]+ )?PRIVATE KEY-----"
# 占位/示例常量白名单字面（非真密钥——环境变量名、占位符、文档示例）
SAFE_LITERALS='PROXY_MANAGED|your[_-]|YOUR[_-]|xxx|XXX|<[a-z]|\$\{|change[_-]?me|CHANGE[_-]?ME|placeholder|示例|假|fake|dummy|test[_-]?only'
# 私钥块之后才算数的 base64 长行（真实 PEM 体的每行是 64 位）
PEM_BODY='^[A-Za-z0-9+/]{60,}={0,2}[[:space:]]*$'

WL_ENTRIES=""
load_whitelist() {
  WL_ENTRIES=""
  [ -f "$WL" ] || return 0
  local entry
  while IFS= read -r entry || [ -n "$entry" ]; do
    entry="${entry%%#*}"
    entry="$(printf '%s' "$entry" | tr -d '[:space:]')"
    [ -n "$entry" ] && WL_ENTRIES="${WL_ENTRIES}${entry}
"
  done < "$WL"
}

# 同一字符连续 8 个以上＝顺序造出来的假值
has_long_run() {
  local v="$1" i c prev="" n=0
  for ((i = 0; i < ${#v}; i++)); do
    c="${v:i:1}"
    if [ "$c" = "$prev" ]; then n=$((n + 1)); [ "$n" -ge 8 ] && return 0; else prev="$c"; n=1; fi
  done
  return 1
}

# 末 12 位是 1–4 位短周期重复＝顺序造出来的假值（如 aA9aA9…、9a9a9a…）
has_short_cycle() {
  local v="$1" t p block built
  [ ${#v} -ge 12 ] || return 1
  t="${v: -12}"
  for p in 1 2 3 4; do
    block="${t:0:p}"; built=""
    while [ ${#built} -lt 12 ]; do built="$built$block"; done
    [ "$built" = "$t" ] && return 0
  done
  return 1
}

# 命中串的「主体」：去掉模式连带捕到的前导与尾随边界字符（空格、引号），只留记号本身。
core_of() {
  local m="$1"
  case "$m" in [!A-Za-z0-9]*) m="${m#?}" ;; esac
  case "$m" in *[!A-Za-z0-9]) m="${m%?}" ;; esac
  printf '%s' "$m"
}

# 命中串属于哪个模式族（只用于报告）
family_of() {
  local m; m="$(core_of "$1")"
  case "$m" in
    sk-*) printf 'sk' ;;
    syt_*) printf 'syt' ;;
    m0-*) printf 'm0' ;;
    gh?_*|github_pat_*) printf 'github' ;;
    AKIA*) printf 'aws' ;;
    xox?-*|xox??-*) printf 'slack' ;;
    AIza*) printf 'google' ;;
    ?k_live_*) printf 'stripe' ;;
    eyJ*) printf 'jwt' ;;
    -*) printf 'privkey' ;;
    *) printf 'assign' ;;
  esac
}

# 命中串是否为已知假令牌形态。取值部分：赋值族取引号内的值，其余取主体；族前缀另去掉。
is_fake() {
  local m="$1" v lower body
  v="$(core_of "$m")"
  case "$v" in
    *\"*) v="${v#*\"}"; v="${v%\"*}" ;;
    *\'*) v="${v#*\'}"; v="${v%\'*}" ;;
  esac
  [ -n "$v" ] || return 1
  case "$v" in AKIA*EXAMPLE) return 0 ;; esac
  lower="$(printf '%s' "$v" | tr 'A-Z' 'a-z')"
  # 三处都先把投影读进命令替换、再喂给 grep：内建输出直接接带 -q 的 grep 是 bash 3.2 的断管道陷阱（词法门点名）
  if grep -Eq 'abcdefghijklmnop|zyxwvut|a1b2c3|12345678' <<< "$lower"; then return 0; fi
  # 字母投影含 8 位顺序字母表、或数字投影含 8 位顺序数字＝顺序造出来的假值（如 Xk9aA9aA9…、1a2b3c…）
  if grep -qE 'abcdefgh|zyxwvuts|hgfedcba' <<< "$(printf '%s' "$lower" | tr -cd 'a-z')"; then return 0; fi
  if grep -qE '12345678|01234567|87654321' <<< "$(printf '%s' "$v" | tr -cd '0-9')"; then return 0; fi
  body="$lower"
  # Slack 令牌的主体跟在族前缀（xoxb-、xoxa-、xoxrs- 这类）后面第一个短横线之后；原先按前两个短横线截，
  # xoxb-test-token-… 被截成 token-…，「test 开头」这条假值判据就认不出它
  case "$lower" in
    sk-*) body="${lower#sk-}" ;;
    xox?-*|xox??-*) body="${lower#*-}" ;;
  esac
  case "$body" in
    abc*|test*|mock*|fake*|dummy*|example*|sample*|your*|placeholder*|notreal*) return 0 ;;
  esac
  has_long_run "$v" && return 0
  has_short_cycle "$v" && return 0
  return 1
}

SCANNED=0; HITS=0; HIT_LINES=""
# 扫描一个 git 仓的跟踪文件（vendor/ 除外）；命中写进 HIT_LINES（已掩码），条数写进 HITS。
scan_repo() {
  local root="$1" line path rest lineno content m core fam masked kept
  SCANNED=0; HITS=0; HIT_LINES=""
  SCANNED="$(git -C "$root" ls-files -z -- . ':(exclude)vendor' 2>/dev/null | tr -cd '\0' | wc -c | tr -d '[:space:]')"
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    path="${line%%:*}"; rest="${line#*:}"; lineno="${rest%%:*}"; content="${rest#*:}"
    masked="$content"; kept=""
    while IFS= read -r m; do
      [ -n "$m" ] || continue
      core="$(core_of "$m")"
      # 占位/示例字面、白名单登记的假令牌，都按命中主体判，不按整行判：按整行判的话，
      # 同一行里挨着占位词或白名单字面量的真密钥会被一并放走。
      if grep -qE "$SAFE_LITERALS" <<< "$core"; then continue; fi
      local entry safe=0
      while IFS= read -r entry; do
        [ -n "$entry" ] || continue
        case "$core" in *"$entry"*) safe=1; break ;; esac
      done <<< "$WL_ENTRIES"
      [ "$safe" = 1 ] && continue
      case "$core" in
        -*)  # 私钥块：同文件里没有 base64 长行就只是个标记字符串
          if [ "$(grep -cE "$PEM_BODY" "$root/$path" 2>/dev/null || true)" -gt 0 ]; then kept="$kept privkey"; fi ;;
        *)  if ! is_fake "$m"; then kept="$kept $(family_of "$m")"; fi ;;
      esac
      masked="${masked//"$core"/"${core:0:4}…"}"
    done < <(printf '%s' "$content" | grep -oE "$PAT" || true)
    [ -n "$kept" ] || continue
    HITS=$((HITS + 1))
    HIT_LINES="${HIT_LINES}${path}:${lineno} [${kept# }]  ${masked}
"
  done < <(git -C "$root" grep -nIE "$PAT" -- . ':(exclude)vendor' 2>/dev/null || true)
}

# 反例自检：临时仓里植入三枚形态上不像假令牌的值，必须恰好报出三处；干净文件与孤立的私钥标记不得误报。
# 第三枚与一个占位词同一行：占位放行只认命中主体，不许因为同一行里有占位词就把旁边的真值一并放走。
# 植入值在源码里拆成两段、运行时再拼起来——门扫不到自己的反例，也就不必给自己开白名单。
self_test() {
  local t n key_val aws_tail mix_val
  key_val='t3r1LKyfU4wLFfUYYu1ZagCumCWvDFc5'
  aws_tail='U9GKLM4CCZ7550R9'
  mix_val='Wq7Rt2Yh9Kx4Pz6Nv8Bc3Md5Lg'
  t="$(mktemp -d /tmp/secret-scan-selftest.XXXXXX)" || return 1
  printf 'const cfg = { apiKey: "%s" };\n' "$key_val" > "$t/a.js"
  printf 'key_id = AKIA%s\n' "$aws_tail" > "$t/b.yaml"
  printf '%s\n' 'const clean = 1;' > "$t/c.js"
  printf '%s\n' '-----BEGIN RSA PRIVATE KEY-----' > "$t/d.txt"
  printf 'const retry = { token: "${RETRY_TOKEN}", apiKey: "%s" };\n' "$mix_val" > "$t/e.js"
  git -C "$t" init -q && git -C "$t" add -A || { rm -rf "$t"; return 1; }
  scan_repo "$t"
  n="$HITS"
  rm -rf "$t"
  if [ "$n" -ne 3 ]; then
    echo "FAIL 反例自检：植入 3 枚假令牌，扫描报出 ${n} 处（应恰好 3 处）"
    return 1
  fi
  return 0
}

main() {
  load_whitelist
  self_test || return 1

  local root="${MX_OVERLAY_ROOT:-}"
  if [ -z "$root" ]; then
    root="$(git -C "$HERE" rev-parse --show-toplevel 2>/dev/null || true)"
  fi
  if [ -z "$root" ] || [ ! -e "$root/.git" ]; then
    echo "FAIL 密钥泄漏扫描：找不到仓根（MX_OVERLAY_ROOT=${MX_OVERLAY_ROOT:-<未设>}）"
    return 1
  fi

  scan_repo "$root"
  if [ "$SCANNED" -eq 0 ]; then
    echo "FAIL 密钥泄漏扫描：零扫描（仓根 $root 下没有跟踪文件可扫）"
    return 1
  fi
  if [ "$HITS" -gt 0 ]; then
    printf '%s' "$HIT_LINES" | sed 's/^/HIT /'
    echo "FAIL 密钥泄漏扫描：${HITS} 处未登记命中（轮换泄漏 key+登记白名单或改为占位符）"
    return 1
  fi
  echo "PASS 密钥泄漏扫描（${SCANNED} 个跟踪文件，零未登记命中；反例自检 3/3 报出）"
}

# 被别的脚本 source 时不执行；只有作为命令运行才扫描。
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main
fi