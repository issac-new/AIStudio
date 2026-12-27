#!/usr/bin/env bash
# spec-first-lib.sh — spec-first 判定单一事实源（R101 四层拦截模型的判定内核）
#
# 消费方（判据同源，四层各取所需）：
#   L1 写时   hooks/fail-gate-hook.sh（Write/Edit PreToolUse deny）
#   L2 提交时 hooks/spec-first-pre-commit.sh（git pre-commit exit 1）
#   L3 门禁时 gates-warn.sh check_spec_first（precheck --all 序列 fail）
#   L4 准入   state-machine.sh guard build（SPEC_REQUIRED=1 硬拦）
# 此前判据三处复制（fail-gate-hook 内联 ×2 + state-machine 审批环）——R36-D10/R75-D3
# 两轮都在同一判据上修过缺陷，复制面即回归面；本库收敛后再接新层。
#
# 契约：纯函数、无副作用、不读环境变量（解析优先级由调用方决定后传参）；
#       恒 rc=0（输出空=未命中/未配置），调用方按输出判定——hook 上下文非零退出会干扰宿主协议。
# bash 3.2 兼容：无关联数组、无 ${var,,}、local 声明与赋值拆行（同行引用前变量 unbound 坑）。

# 引号感知的行内注释剥离（R128：cut -d'#' 不看上下文——BASE_BRANCH="release/#hotfix" 这类
# 合法值被腰斩，WRITABLE_DIRS 同病）。语义对齐 shell 字面量：单引号内一切字面（含 #）；
# 双引号内 \ 转义下一字符（\" 不闭合、\# 不是注释）；引号外 \# 转义不算注释，裸 # 才是注释起点。
# 本函数只判注释边界、不做反转义——值里的反斜杠原样保留（消费方语义不变）。
spf_strip_comment() {  # stdin=conf 行 → stdout 去注释后的行（无注释=原样；恒 rc=0）
  LC_ALL=C awk '
  {
    out = ""; state = 0; n = length($0)
    for (i = 1; i <= n; i++) {
      c = substr($0, i, 1)
      if (state == 1) {              # 单引号：字面直到闭合
        if (c == "\047") state = 0
        out = out c; continue
      }
      if (state == 2) {              # 双引号：\ 转义下一字符，" 闭合
        if (c == "\\" && i < n) { out = out c substr($0, i+1, 1); i++; continue }
        if (c == "\"") state = 0
        out = out c; continue
      }
      if (c == "#") break            # 引号外裸 # = 注释起点
      if (c == "\\" && i < n) { out = out c substr($0, i+1, 1); i++; continue }  # \# 转义不算注释
      if (c == "\047") state = 1
      else if (c == "\"") state = 2
      out = out c
    }
    print out
  }'
  return 0
}

# <占位符> 剥离（R128 收敛：precheck _find_spec_file 与 gates-warn check_spec_first 三处
# 手写习语的单一事实源）。骨架 conf 的 KEY=${KEY:-默认} 形态不得当真实值消费——剥壳取默认。
# 旧三处习语按 KEY 逐字前缀匹配，本函数放宽为任意 ${标识符:-…} 形态（同一意图：跨变量
# 复制的占位符不再漏剥）；非占位形态（含 state-machine 侧「<占位符>」尖括号语义）原样透传。
spf_strip_placeholder() {  # $1=原始 conf 值 → stdout（占位形态剥壳取默认；其余原样；恒 rc=0）
  local _v="${1:-}"
  case "$_v" in
    '${'[A-Za-z_]*':-'*'}') _v="${_v#*':-'}"; _v="${_v%'}'}" ;;
  esac
  printf '%s' "${_v}"
  return 0
}

# conf 末行赋值解析（剥行内注释/空白/引号；解析 ${VAR:-def} 自引用默认）。
# R128 起注释剥离为引号感知（spf_strip_comment，见上）——与 state-machine _sm_conf_val 的
# 逐字节对齐就此打破（那边仍是 cut 版；state-machine 自有 conf 值不含 #，行为不变，
# 对齐债务记录于 R128 报告）。其余链（首尾空白/引号/自引用默认）保持原样。
# 注意：<占位符> 剥离是 state-machine 侧语义（骨架 conf 占位符不得当真实值消费），
# 由 _sm_conf_val 包装层追加——本函数不含，保证 fail-gate-hook 行为零变化。
# conf 读取面的待读文件表。传入文件名是五层之一 → 所在目录的五层链（层名与次序同 conf.sh
# 的 conf_files，由 test-effective-conf 的跨层对照锁定）；不是五层之一 → 只有传入文件本身。
# 后者是 R128 起的既有契约：调用方给哪个文件就读哪个文件（test-r129 态2 与
# tests/bats/spec-first-lib.bats 用任意文件名锁它）。批三 6d 改成只看所在目录、不认传入文件名，
# 两个守卫同时变红——规格 2026-12-12-yuan-sweep-red-closeout。stdout 每行一个路径，实存与否由调用方判。
_spf_conf_files() {  # $1=conf 文件路径 → stdout 待读文件（每行一个）
  local _p="$1" _d _l
  _d="$(dirname "$_p")"
  case "${_p##*/}" in
    precheck.conf|precheck.arch.conf|precheck.compliance.conf|precheck.industry.conf|precheck.patch.conf)
      for _l in precheck.conf precheck.arch.conf precheck.compliance.conf precheck.industry.conf precheck.patch.conf; do
        printf '%s\n' "${_d}/${_l}"
      done ;;
    *) printf '%s\n' "$_p" ;;
  esac
  return 0
}

spf_conf_val() {  # $1=conf 文件路径（五层之一=所在目录五层链，其它文件名=只读该文件） $2=变量名 → stdout 值（文件缺失/未配置=空）
  # 批三 6d（规格 2026-12-10-retro-batch3-release-governance）：五层链同读——与 conf.sh 的
  # conf_value 同语义（后层赋值胜出，赋空也算赋值）。此前只读传入单文件，升级自建的
  # precheck.patch.conf 覆盖层对 L1/L2/L4 不可见，四层同判据在配置面分裂。待读文件由
  # _spf_conf_files 给出：五层文件名走传入文件所在目录的五层固定序，其它文件名只读传入文件
  # （单文件布局行为与旧版逐字节一致）。spf_writable_dirs 同法；剥离/引号处理对末层胜出值只做一次。
  local _in="$1" _k="$2"
  local _v="" _f _lv
  while IFS= read -r _f; do
    [[ -f "$_f" ]] || continue
    grep -q "^${_k}=" "$_f" 2>/dev/null || continue
    _lv=$(grep "^${_k}=" "$_f" 2>/dev/null | tail -1 | spf_strip_comment | sed "s/^${_k}=//" || true)
    _v="$_lv"
  done < <(_spf_conf_files "$_in")
  # R118：只剥首尾空白，保留内部空格（含空格路径不得被压扁）。
  _v="${_v#"${_v%%[![:space:]]*}"}"
  _v="${_v%"${_v##*[![:space:]]}"}"
  _v="${_v%\"}"; _v="${_v#\"}"
  # R129：单引号值同样剥壳——bash source 语义下 VAR='x' 与 VAR="x" 等价，旧版只剥双引号，
  # 单引号值原样带引号读出，消费方拿裸值比较即 mismatch（R128 范围外登记项）
  _v="${_v%\'}"; _v="${_v#\'}"
  case "$_v" in
    "\${${_k}:-"*'}') _v="${_v#\$\{${_k}:-}"; _v="${_v%\}}" ;;
  esac
  printf '%s' "$_v"
  return 0
}

# WRITABLE_DIRS 解析（fail-gate-hook 原内联链对齐：括号剥离须容忍行尾注释——
# 行尾锚定的 s/)$// 在 conf 模板惯例「WRITABLE_DIRS=()  # TODO:model」下剥不掉括号，
# 历史缺陷见 fail-gate-hook 注记，勿回退为行尾锚定写法；R128 起注释剥离引号感知，
# 目录名含 # 不再被腰斩，引号由 s/"//g 统一去）。
spf_writable_dirs() {  # $1=conf 文件路径 → stdout 空格分隔目录表（未配置=空）
  # 多层可见性：用户把 WRITABLE_DIRS 挪进 patch 覆盖层时，L1/L2 须读到末层胜出值
  #（与运行时链同语义；旧版只读主 conf 单文件，patch 覆盖对 hook 不可见）。
  # 覆盖语义=后层赋值替换前层（数组整体替换），非并集。待读文件同 spf_conf_val（_spf_conf_files）。
  local _c="$1" _v="" _f
  while IFS= read -r _f; do
    [[ -f "$_f" ]] || continue
    if grep -q '^WRITABLE_DIRS=' "$_f" 2>/dev/null; then
      _v=$(grep '^WRITABLE_DIRS=' "$_f" | tail -1 | spf_strip_comment | sed -e 's/^WRITABLE_DIRS=(//' -e 's/[[:space:]]*)[[:space:]]*$//' -e 's/"//g' || true)
    fi
  done < <(_spf_conf_files "$_c")
  printf '%s' "$_v"
  return 0
}

# 已批准 spec 检测（判据：含「## 决策记录」段且非占位——与 workflow.md ③ 节点产物定义一致）。
spf_find_approved_spec() {  # $1=项目根 $2=spec glob $3=正文视图（默认 worktree）→ stdout 命中路径（空=无）
  local _root="$1" _glob="$2" _view="${3:-worktree}"
  local _sf
  if [[ "$_view" == "index" ]]; then
    # 主干仍按存在性判定，但批准证据同样必须随本次提交落盘。
    while IFS= read -r -d '' _sf; do
      case "$_sf" in
        ${_glob})
          if git -C "$_root" show ":${_sf}" 2>/dev/null | spf_approved_stream; then
            printf '%s' "${_root}/${_sf}"
            return 0
          fi ;;
      esac
    done < <(git -C "$_root" ls-files -z 2>/dev/null)
    return 0
  fi
  for _sf in "${_root}"/${_glob}; do
    [[ -f "$_sf" ]] || continue
    if spf_is_approved_spec "$_sf"; then
      printf '%s' "$_sf"
      return 0
    fi
  done
  return 0
}

# 单文件「已批准」判据（自 spf_find_approved_spec 抽出——R109-D8 关联判定复用同一批准语义，
# 候选集收紧但批准标准不变）。
spf_approved_stream() {  # stdin=完整 spec 正文；读完流，避免 grep -q 使上游 SIGPIPE 误判。
  LC_ALL=C awk '
    /^## .*决策记录/ { approved=1 }
    /待填充|<占位符>/ { placeholder=1 }
    END { exit (!approved || placeholder) }
  '
}

spf_is_approved_spec() {  # $1=spec 文件绝对路径 → rc 0=已批准 1=否
  [[ -f "$1" ]] || return 1
  spf_approved_stream < "$1"
}

# R109-D8 spec-变更关联模型（根治 R108-D8：L2/L3 原判据=「工作区存在任一已批准 spec」，
# 首 spec 合入 main 后，从 main 切出的分支天然携带历史 spec——无 spec 提交也放行，
# 护栏退化为存在性检查（rust-forge probe 实证）。修复：特性分支上，治理本次变更的 spec
# 须出现在变更集里，历史 spec 不再天然放行）。
#
# 分层语义（四层各取所需，判据同源本库）：
#   L1 写时 / L4 准入：保持存在性（写时无提交可言；build 准入问「项目有无已批准 spec」）。
#   L2 提交时：关联面 = staged ∪ branch（本次提交含 spec，或本分支写过 spec）。
#   L3 门禁时：关联面 = staged ∪ branch ∪ untracked（开发中态：spec 已写未提交也认）。
#   基分支（main/master/BASE_BRANCH）上：保留存在性——主干直提交归分支门（check_branch）
#   管，合并后全量复查依赖存在性通过（三点 diff 虽含 spec，但主干语义按宽口径放行）。
#
# base 解析与 precheck _git_base 同口径：BASE_BRANCH(conf) > main > master > HEAD~1。
# fail-open：非 git 仓库 / 无提交 / 当前在基分支 → 调用方回退存在性（见 spf_on_base_branch）。
spf_on_base_branch() {  # $1=项目根 $2=conf 路径（可空——读 BASE_BRANCH） → rc 0=在基分支/不可判 1=特性分支
  local _root="$1" _conf="${2:-}"
  local _cur _base=""
  _cur=$(cd "$_root" 2>/dev/null && git branch --show-current 2>/dev/null || true)
  [[ -z "$_cur" ]] && return 0                    # detached/非 git——不可判按基分支宽口径
  if [[ -n "$_conf" && -f "$_conf" ]]; then
    _base="$(spf_conf_val "$_conf" BASE_BRANCH)"
  fi
  [[ -z "$_base" ]] && _base="main"
  case "$_cur" in
    main|master|"$_base") return 0 ;;
  esac
  return 1
}

# 变更集内已批准 spec（关联判定主体）。
# $1=项目根 $2=spec glob（相对根） $3=关联面（空格分隔：staged branch untracked）
# $4=conf 路径（可空——branch 面的 BASE_BRANCH 优先级来源，与 precheck _git_base 同口径）
# $5=正文视图（默认 worktree；L2 传 index，校验实际将提交的 index blob）
# $6=排除表（可空，空格分隔仓库相对路径——命中 glob 但属排除对象的候选跳过。
#    消费方：design-sync 传 DESIGN_DOCS（设计正本自身常含「## 决策记录」章且落 SPEC_GLOB，
#    不排除会抢注 governing 选择——正本是被同步对象，不是治理 spec；2026-10-26 立法轮实证）
# → stdout 命中路径（空=变更集内无已批准 spec）。变更集决定候选，正文视图决定证据快照；
# L2 的 index 已含未改动的 HEAD 文件，既认本分支已提交 spec，也尊重 staged 删除/撤回批准。
spf_find_governing_spec() {
  # 排除表取第 6 位起的全部实参：调用方以未加引号的 $_docs 展开时是多个词，
  # 只取 $6 会把多值排除表静默降级成单值（2026-11-01 实证：四值表只排第一条）。
  local _root="$1" _glob="$2" _faces="$3" _conf="${4:-}" _view="${5:-worktree}" _exclude="${*:6}"
  local _cand _p _base _content _changed=""
  [[ -d "$_root" ]] || return 0
  case " ${_faces} " in
    *" branch "*)
      _base=""
      [[ -n "$_conf" && -f "$_conf" ]] && _base="$(spf_conf_val "$_conf" BASE_BRANCH)"
      if [[ -z "$_base" ]] || ! git -C "$_root" rev-parse --verify -q "$_base" >/dev/null 2>&1; then
        _base=""
      fi
      if [[ -z "$_base" ]] && git -C "$_root" rev-parse --verify -q main >/dev/null 2>&1; then
        _base="main"
      elif [[ -z "$_base" ]] && git -C "$_root" rev-parse --verify -q master >/dev/null 2>&1; then
        _base="master"
      elif [[ -z "$_base" ]]; then
        git -C "$_root" rev-parse --verify -q HEAD~1 >/dev/null 2>&1 && _base="HEAD~1"
      fi
      # 命令替换吞尾换行——face 间拼接须显式补分隔（实测两 face 首尾粘连成废行）
      [[ -n "$_base" ]] && _changed="${_changed}${_changed:+$'\n'}$(git -C "$_root" -c core.quotepath=off diff --name-only "${_base}...HEAD" 2>/dev/null || true)"
      ;;
  esac
  case " ${_faces} " in
    *" staged "*) _changed="${_changed}${_changed:+$'\n'}$(git -C "$_root" -c core.quotepath=off diff --cached --name-only 2>/dev/null || true)" ;;
  esac
  case " ${_faces} " in
    *" untracked "*) _changed="${_changed}${_changed:+$'\n'}$(git -C "$_root" -c core.quotepath=off ls-files --others --exclude-standard 2>/dev/null || true)" ;;
  esac
  [[ -z "$_changed" ]] && return 0
  while IFS= read -r _cand; do
    [[ -z "${_cand:-}" ]] && continue
    # 排除表命中即跳过（design-sync 消费：正本不是治理 spec）
    if [[ -n "$_exclude" ]]; then
      local _ex_hit=0 _ex
      for _ex in $_exclude; do
        [[ "$_cand" == "$_ex" ]] && { _ex_hit=1; break; }
      done
      [[ "$_ex_hit" -eq 1 ]] && continue
    fi
    # glob 匹配（bash 3.2 兼容：case 模式内变量展开即 glob；spec glob 形如 docs/specs/*.md）
    case "$_cand" in
      ${_glob})
        _p="${_root}/${_cand}"
        if [[ "$_view" == "index" ]]; then
          # 不读工作区：未暂存的批准/占位正文不能改变此次 commit 的裁决。
          _content=$(git -C "$_root" show ":${_cand}" 2>/dev/null) || continue
          if spf_approved_stream <<< "$_content"; then
            printf '%s' "$_p"
            return 0
          fi
        elif spf_is_approved_spec "$_p"; then
          printf '%s' "$_p"
          return 0
        fi
        ;;
    esac
  done <<< "$_changed"
  return 0
}

# 与 spf_find_governing_spec 同一份候选与同一判据，逐行输出全部命中（用于收据多绑定）。
spf_find_governing_specs() {
  local _root="$1" _glob="$2" _faces="$3" _conf="${4:-}" _view="${5:-worktree}" _exclude="${*:6}"
  local _cand _p _base _content _changed=""
  [[ -d "$_root" ]] || return 0
  case " ${_faces} " in
    *" branch "*)
      _base=""
      [[ -n "$_conf" && -f "$_conf" ]] && _base="$(spf_conf_val "$_conf" BASE_BRANCH)"
      if [[ -z "$_base" ]] || ! git -C "$_root" rev-parse --verify -q "$_base" >/dev/null 2>&1; then
        _base=""
      fi
      if [[ -z "$_base" ]] && git -C "$_root" rev-parse --verify -q main >/dev/null 2>&1; then
        _base="main"
      elif [[ -z "$_base" ]] && git -C "$_root" rev-parse --verify -q master >/dev/null 2>&1; then
        _base="master"
      elif [[ -z "$_base" ]]; then
        git -C "$_root" rev-parse --verify -q HEAD~1 >/dev/null 2>&1 && _base="HEAD~1"
      fi
      [[ -n "$_base" ]] && _changed="${_changed}${_changed:+$'\n'}$(git -C "$_root" -c core.quotepath=off diff --name-only "${_base}...HEAD" 2>/dev/null || true)"
      ;;
  esac
  case " ${_faces} " in
    *" staged "*) _changed="${_changed}${_changed:+$'\n'}$(git -C "$_root" -c core.quotepath=off diff --cached --name-only 2>/dev/null || true)" ;;
  esac
  case " ${_faces} " in
    *" untracked "*) _changed="${_changed}${_changed:+$'\n'}$(git -C "$_root" -c core.quotepath=off ls-files --others --exclude-standard 2>/dev/null || true)" ;;
  esac
  [[ -z "$_changed" ]] && return 0
  while IFS= read -r _cand; do
    [[ -z "${_cand:-}" ]] && continue
    if [[ -n "$_exclude" ]]; then
      local _ex_hit=0 _ex
      for _ex in $_exclude; do
        [[ "$_cand" == "$_ex" ]] && { _ex_hit=1; break; }
      done
      [[ "$_ex_hit" -eq 1 ]] && continue
    fi
    case "$_cand" in
      ${_glob})
        _p="${_root}/${_cand}"
        if [[ "$_view" == "index" ]]; then
          _content=$(git -C "$_root" show ":${_cand}" 2>/dev/null) || continue
          if spf_approved_stream <<< "$_content"; then
            printf '%s\n' "$_p"
          fi
        elif spf_is_approved_spec "$_p"; then
          printf '%s\n' "$_p"
        fi
        ;;
    esac
  done <<< "$_changed"
  return 0
}

# 路径是否落入可写区（fail-gate-hook 原匹配语义：相对段命中 */<dir>/* 或项目根前缀 <root>/<dir>/）。
# $2=项目根（可空——空时前缀模式退化为 /<dir>/，与原 "${PROJECT_DIR:-}/${_d}/" 展开等价）。
# R106-D14 修复①（传参两态兼容）：L3 门禁传 "${WRITABLE_DIRS[*]}"（空格拼接单串），L1/L2 传裸数组
# （多个参数）——原实现只按独立参数迭代，拼接串被当成一个超长"目录名"整体匹配，多目录
# 可写区永远不命中（go-forge 回归实证：internal 改动 L3 判"未触及"）。单参内再按空白拆分，两态通吃。
# R106-D14 修复②（文件型条目）：WRITABLE_DIRS 可含文件条目（如 main.go）——原模式强制尾斜杠
# （*/<dir>/），文件路径永不能命中（死条目）。补 "${_proj}/${_part}" 精确匹配分支。
spf_path_in_dirs() {  # $1=规范化路径 $2=项目根(可空) $3..=目录/文件表（多参数或空格拼接单串均可） → rc 0=命中 1=未命中
  local _p="$1" _proj="$2"
  shift 2
  local _d _part
  for _d in "$@"; do
    # shellcheck disable=SC2086  # 有意按空白拆分（拼接串形态）；路径含空格的条目不在本表语义内
    for _part in $_d; do
      [[ -z "${_part}" ]] && continue
      case "$_p" in
        *"/${_part}/"*|"${_proj}/${_part}/"*|"${_proj}/${_part}") return 0 ;;
      esac
    done
  done
  return 1
}

# draft 骨架判定（骨架期无 spec 是常态，四层拦截全部放行——与 fail-gate-hook draft 分支同口径）。
spf_is_draft() {  # $1=SKILL.md 路径（可空） → rc 0=draft 1=非 draft/缺文件
  [[ -n "${1:-}" && -f "$1" ]] && grep -q '^status: draft' "$1" 2>/dev/null
}

# ===== 设计文档同步（DESIGN_SYNC——声明式+机械核验，2026-10-26 立法）=====
# 判据：DESIGN_SYNC_REQUIRED=1 时 spec 须含「设计文档影响」段（DESIGN_SYNC: touched/none）；
# touched 所列 DESIGN_DOCS 路径必须出现在变更集（声明与兑现同一批——与 R109-D8 spec
# 变更关联模型同构）；none 放行（合理性归节点⑦独立审查背书，机械层不猜）。
# fail-open 面（与主判据同哲学）：开关未启用 / DESIGN_DOCS 未配（opt-in 两半齐才生效）/
# 无 governing spec（缺失归主判据管）/ spec 正文不可读。

# DESIGN_DOCS 解析（与 spf_writable_dirs 同链：剥行尾注释/括号/引号，空格分隔输出）。
spf_design_docs() {  # $1=conf 文件路径 → stdout 空格分隔文档路径表（未配置=空）
  local _v=""
  if [[ -f "$1" ]]; then
    _v=$(grep '^DESIGN_DOCS=' "$1" 2>/dev/null | tail -1 | spf_strip_comment | sed -e 's/^DESIGN_DOCS=(//' -e 's/[[:space:]]*)[[:space:]]*$//' -e 's/"//g' || true)
  fi
  printf '%s' "${_v}"
  return 0
}

# 变更集文件清单（faces 语义与 spf_find_governing_spec 对齐：staged/branch/untracked）。
spf_changed_files() {  # $1=项目根 $2=关联面 $3=conf 路径（可空）→ stdout 变更文件（仓库相对路径，每行一条）
  local _root="$1" _faces="$2" _conf="${3:-}"
  local _base _changed=""
  [[ -d "$_root" ]] || return 0
  case " ${_faces} " in
    *" branch "*)
      _base=""
      [[ -n "$_conf" && -f "$_conf" ]] && _base="$(spf_conf_val "$_conf" BASE_BRANCH)"
      if [[ -z "$_base" ]] || ! git -C "$_root" rev-parse --verify -q "$_base" >/dev/null 2>&1; then
        _base=""
      fi
      if [[ -z "$_base" ]] && git -C "$_root" rev-parse --verify -q main >/dev/null 2>&1; then
        _base="main"
      elif [[ -z "$_base" ]] && git -C "$_root" rev-parse --verify -q master >/dev/null 2>&1; then
        _base="master"
      elif [[ -z "$_base" ]]; then
        git -C "$_root" rev-parse --verify -q HEAD~1 >/dev/null 2>&1 && _base="HEAD~1"
      fi
      [[ -n "$_base" ]] && _changed="${_changed}${_changed:+$'\n'}$(git -C "$_root" diff --name-only "${_base}...HEAD" 2>/dev/null || true)"
      ;;
  esac
  case " ${_faces} " in
    *" staged "*) _changed="${_changed}${_changed:+$'\n'}$(git -C "$_root" diff --cached --name-only 2>/dev/null || true)" ;;
  esac
  case " ${_faces} " in
    *" untracked "*) _changed="${_changed}${_changed:+$'\n'}$(git -C "$_root" ls-files --others --exclude-standard 2>/dev/null || true)" ;;
  esac
  [[ -n "$_changed" ]] && printf '%s\n' "$_changed"
  return 0
}

# 设计文档影响声明核验主体。
# $1=项目根 $2=conf 路径 $3=spec 路径（绝对或相对均可，index 视图须可规范化为仓库相对）
# $4=关联面（staged/branch/untracked 组合）$5=正文视图（worktree/index，L2 传 index）
# → stdout 违规描述（空=通过/fail-open）；恒 rc=0。
spf_design_sync_check() {
  local _root="$1" _conf="$2" _spec="$3" _faces="$4" _view="${5:-worktree}"
  local _req _docs _content _decl _mode _d _changed _specrel _missing
  _req="$(spf_conf_val "$_conf" DESIGN_SYNC_REQUIRED)"
  [[ "$_req" != "1" ]] && return 0
  _docs="$(spf_design_docs "$_conf")"
  [[ -z "$_docs" ]] && return 0
  [[ -z "$_spec" ]] && return 0
  _specrel="$_spec"
  case "$_specrel" in
    "${_root}/"*) _specrel="${_specrel#"${_root}/"}" ;;
  esac
  [[ -z "$_specrel" ]] && return 0
  if [[ "$_view" == "index" ]]; then
    _content="$(git -C "$_root" show ":${_specrel}" 2>/dev/null || true)"
  elif [[ -f "${_root}/${_specrel}" ]]; then
    _content="$(cat "${_root}/${_specrel}" 2>/dev/null || true)"
  else
    return 0
  fi
  [[ -z "$_content" ]] && return 0
  # 「设计文档影响」段抽取：标题行（# 系列含关键字）到「同级或更高级」标题之间。
  # 2026-11-05 修复：原实现遇任意 ^# 即结束，作者用 ### 组织小节时声明会被截断
  # （DESIGN_SYNC 写在 ### 之后就抽不到）。改为记录标题层级，只在遇到 <= 层级时结束。
  _decl="$(printf '%s\n' "$_content" | LC_ALL=C awk '
    /^#+[[:space:]].*设计文档影响/ { match($0, /^#+/); level=RLENGTH; inseg=1; next }
    inseg && /^#+/ { match($0, /^#+/); if (RLENGTH <= level) { inseg=0; next } }
    inseg { print }
  ')"
  _mode="$(printf '%s\n' "$_decl" | grep -oE 'DESIGN_SYNC:[[:space:]]*(touched|none)' | head -1 | sed 's/.*:[[:space:]]*//' || true)"
  if [[ -z "$_mode" ]]; then
    printf '%s' "missing-declaration: spec(${_specrel}) 缺「设计文档影响」声明——须含 DESIGN_SYNC: touched（逐行列出 DESIGN_DOCS 路径与修订点）或 none（无需更新+理由）"
    return 0
  fi
  [[ "$_mode" == "none" ]] && return 0
  # touched：必须至少列一个 DESIGN_DOCS 路径（2026-11-05 修复：原实现 touched 不列任何路径
  # 时循环体不进入、_missing 为空 → 静默通过；声明 touched 却不点名 = 空头承诺）。
  _touched_any=0
  for _d in $_docs; do
    if grep -qF -- "$_d" <<< "$_decl"; then _touched_any=1; break; fi
  done
  if [[ "$_touched_any" -eq 0 ]]; then
    printf '%s' "missing-declaration: spec(${_specrel}) 声明 touched 但未列任何 DESIGN_DOCS 路径——touched 必须至少列一个路径并同批修订（否则改 none 附理由）"
    return 0
  fi
  # touched：声明段内提及的 DESIGN_DOCS 路径逐个核验变更集（未提及的路径不在本批声明面内）
  _changed="$(spf_changed_files "$_root" "$_faces" "$_conf")"
  _missing=""
  for _d in $_docs; do
    # 2026-10-31 zcode 同步批根治：printf｜grep -q 在大变更集（>管道缓冲）下，grep -q
    # 命中即退出 → printf 收 SIGPIPE → pipefail 把管线判非零 → `!` 反转成「未包含」
    # （5232 文件变更集实锤；同型坑见 spf_approved_stream 注释）。改 here-string 零管道。
    if grep -qF -- "$_d" <<< "$_decl"; then
      if [[ -z "$_changed" ]] || ! grep -qxF -- "$_d" <<< "$_changed"; then
        _missing="${_missing}${_missing:+、}${_d}"
      fi
    fi
  done
  if [[ -n "$_missing" ]]; then
    printf '%s' "unfulfilled: ${_missing} 声明 touched 但变更集未含其修订（声明与兑现须同一批——把设计文档修订并入本批或改声明 none 附理由）"
  fi
  return 0
}

# ===== 四段机检（2026-10-30 HelixHarness 吸收轮）=====
# 动机：AGENTS.md 要求 spec 含「变更 / 决策记录 / 验证 / 设计文档影响」四段，但机械层此前
# 只判「决策记录」（spf_approved_stream）与「设计文档影响」（spf_design_sync_check）；
# 「变更」「验证」无判据 → 制度强于数据（2026-10-30 实测 406 份 spec 四段齐全 60 份）。
# 判据：四段标题齐备；每段至少一行非空正文；全文不含占位符。
# 存量豁免：.swarm-yuan/spec-sections-baseline.txt（只许减——条目一旦达标必须删除，
# 守门测试断言「基线内条目全部仍不达标」，防基线变成永久豁免墙）。
spf_sections_check() {  # stdin=spec 正文 → stdout 违规描述（空=通过）
  LC_ALL=C awk '
    function trim(s) { sub(/^[ \t\r]+/, "", s); sub(/[ \t\r]+$/, "", s); return s }
    /^#+[ \t]/ {
      h = $0
      sub(/^#+[ \t]+/, "", h)
      h = trim(h)
      seg = ""
      if (h ~ /^变更/) seg = "变更"
      else if (h ~ /^决策记录/) seg = "决策记录"
      else if (h ~ /^验证/) seg = "验证"
      else if (h ~ /^设计文档影响/) seg = "设计文档影响"
      # 只有命中四段名的标题才切换游标；其余层级（### 子标题等）继承父段——
      # 否则「## 变更」下用 ### 组织小节时正文被算到空段，误判 empty（2026-10-30
      # 提交告警实证；标题前缀匹配须锚定段名开头，含"设计文档影响"这类长名的
      # 小节标题如"设计文档影响分析"不会误命中——^已锚定）。
      if (seg != "") { cur = seg; seen[seg] = 1 }
      next
    }
    {
      if ($0 ~ /待填充|<占位符>/) placeholder = 1
      if (cur != "" && trim($0) != "") body[cur] = 1
    }
    END {
      split("变更 决策记录 验证 设计文档影响", want, " ")
      miss = ""; empty = ""
      for (i = 1; i <= 4; i++) {
        k = want[i]
        if (!(k in seen)) miss = miss (miss == "" ? "" : "、") k
        else if (!(k in body)) empty = empty (empty == "" ? "" : "、") k
      }
      if (placeholder) printf "placeholder"
      if (miss != "") printf "%smissing:%s", (placeholder ? "；" : ""), miss
      if (empty != "") printf "%sempty:%s", (placeholder || miss != "" ? "；" : ""), empty
    }
  '
}

# ===== 任务卡审查七项（2026-11-04 W3 吸收轮；vivo Harness 10 章任务卡模板）=====
# 七项=业务完成条件/输入与来源/工作流边界/工具与副作用/结果与证据/异常与恢复/
# 验收反例。检查形态=标题行锚定（^#{1,6} 标题含锚词即算），存量 spec 全量基线
# 豁免（.swarm-yuan/spec-taskcard-baseline.txt，只许减——棘轮与四段基线同范式），
# 只拦基线外（新增）spec；档位 SPEC_TASKCARD_ENFORCE=warn|block（默认 warn）。
spf_taskcard_check() {  # stdin=spec 正文 → stdout 违规描述（空=通过）
  LC_ALL=C awk '
    /^#+[ \t]/ {
      h = $0
      sub(/^#+[ \t]+/, "", h)
      if (h ~ /完成条件/) has["完成条件"] = 1
      if (h ~ /输入/)    has["输入与来源"] = 1
      if (h ~ /工作流/)  has["工作流边界"] = 1
      if (h ~ /工具/)    has["工具与副作用"] = 1
      if (h ~ /结果/)    has["结果与证据"] = 1
      if (h ~ /异常/)    has["异常与恢复"] = 1
      if (h ~ /验收反例/) has["验收反例"] = 1
    }
    END {
      split("完成条件 输入与来源 工作流边界 工具与副作用 结果与证据 异常与恢复 验收反例", want, " ")
      miss = ""
      for (i = 1; i <= 7; i++) {
        k = want[i]
        if (!(k in has)) miss = miss (miss == "" ? "" : "、") k
      }
      if (miss != "") printf "taskcard-missing:%s", miss
    }
  '
}

spf_taskcard_baseline() {  # $1=项目根 → stdout 基线条目（缺席=空）
  local _f="$1/.swarm-yuan/spec-taskcard-baseline.txt"
  [[ -f "$_f" ]] || return 0
  grep -v '^[[:space:]]*#' "$_f" 2>/dev/null | grep -v '^[[:space:]]*$' | sed 's/[[:space:]]*$//'
  return 0
}

# 单 spec 的七项违规（基线内直接放行）。参数同 spf_sections_violation。
spf_taskcard_violation() {
  local _root="$1" _spec="$2" _view="${3:-worktree}"
  local _rel _content
  _rel="$_spec"
  case "$_rel" in
    "${_root}/"*) _rel="${_rel#"${_root}/"}" ;;
  esac
  [[ -z "$_rel" ]] && return 0
  if spf_taskcard_baseline "$_root" | grep -qxF -- "$_rel"; then return 0; fi
  if [[ "$_view" == "index" ]]; then
    _content="$(git -C "$_root" show ":${_rel}" 2>/dev/null || true)"
  else
    _content="$(cat "${_root}/${_rel}" 2>/dev/null || true)"
  fi
  [[ -z "$_content" ]] && return 0
  printf '%s' "$_content" | spf_taskcard_check
  return 0
}

# 基线清单读取（每行一个仓库相对路径；# 注释与空行忽略）。
spf_sections_baseline() {  # $1=项目根 → stdout 基线路径
  local _f="$1/.swarm-yuan/spec-sections-baseline.txt"
  [[ -f "$_f" ]] || return 0
  grep -v '^[[:space:]]*#' "$_f" 2>/dev/null | grep -v '^[[:space:]]*$' | sed 's/[[:space:]]*$//'
  return 0
}

# 单 spec 的四段违规（基线内直接放行）。
# $1=项目根 $2=spec 路径（绝对或仓库相对）$3=正文视图（index|worktree）
spf_sections_violation() {
  local _root="$1" _spec="$2" _view="${3:-worktree}"
  local _rel _content
  _rel="$_spec"
  case "$_rel" in
    "${_root}/"*) _rel="${_rel#"${_root}/"}" ;;
  esac
  [[ -z "$_rel" ]] && return 0
  if spf_sections_baseline "$_root" | grep -qxF -- "$_rel"; then return 0; fi
  if [[ "$_view" == "index" ]]; then
    _content="$(git -C "$_root" show ":${_rel}" 2>/dev/null || true)"
  else
    _content="$(cat "${_root}/${_rel}" 2>/dev/null || true)"
  fi
  [[ -z "$_content" ]] && return 0
  printf '%s' "$_content" | spf_sections_check
  return 0
}

# ===== spec 内容收据（2026-10-30 HelixHarness 吸收轮；吸收其 workflow.py spec_receipt）=====
# 解决问题：spec 一旦合入 main 即成为决策事实源，但「评审/合入时的内容」与「之后有人悄悄
# 改写的内容」此前无法区分——git 只看得到差异，看不到"这次改动是否被授权"。
# 口径：正文去行尾空白 + 去尾部空行 + CRLF 归一后取 git blob sha1（与
# custom/server/eval/fingerprint.ts 同算法，不自造哈希、不用 shasum 跨平台分歧口径）。
# 绑定时机：spec 通过检查时写 .swarm-yuan/spec-receipts.jsonl（入库账本，L2 随提交落盘）。
# 判定：
#   未合入基分支的草稿（base 上无此文件）→ 自由迭代，每次重绑；
#   已合入基分支且无收据（本轮机制首启用）→ 首次绑定，不判漂移；
#   已合入且收据不符 → drift（SPEC_RECEIPT_ENFORCE=warn|block；SPEC_REBIND=1 显式重绑）。
spf_spec_receipt_hash() {  # stdin=spec 正文 → stdout sha1（空=不可算，调用方按无收据处理）
  LC_ALL=C awk '
    { sub(/[ \t\r]+$/, ""); a[n++] = $0 }
    END { while (n > 0 && a[n-1] == "") n--; for (i = 0; i < n; i++) printf "%s\n", a[i] }
  ' | git hash-object --stdin 2>/dev/null
}

spf_receipt_ledger() { printf '%s' "$1/.swarm-yuan/spec-receipts.jsonl"; }

# 最近一条收据（同 spec 多次绑定以最后一条有效行为准；无账本/无记录=空）。
# 账本由不同序列化器写入，紧凑 JSON 与冒号带空白 JSON 混排、键序不固定：
# 逐行解析顶层 JSON 字段（跳过字符串值与嵌套对象内的同名字样），解码后按字符串 == 精确比较。
# target 经 ENVIRON 传入避免 awk -v 反斜杠转义；仅用 POSIX/BSD awk 语法（禁 gawk 三参 match/gensub）。
spf_receipt_lookup() {  # $1=项目根 $2=spec 仓库相对路径
  local _l
  _l="$(spf_receipt_ledger "$1")"
  [[ -f "$_l" ]] || return 0
  TARGET_SPEC="$2" LC_ALL=C awk '
    function hex_num(s,   i, c, n) {
      n = 0
      for (i = 1; i <= length(s); i++) {
        c = index("0123456789abcdef", tolower(substr(s, i, 1)))
        if (c == 0) return -1
        n = n * 16 + c - 1
      }
      return n
    }
    # 从 s 的 start 位置（双引号）解析字符串字面量，下一字符位置写全局 _spf_pos（未闭合为 0）
    function json_str(s, start,   i, n, c, e, val, cp) {
      n = length(s)
      val = ""
      for (i = start + 1; i <= n; i++) {
        c = substr(s, i, 1)
        if (c == "\"") { _spf_pos = i + 1; return val }
        if (c == "\\") {
          i++
          if (i > n) break
          e = substr(s, i, 1)
          if (e == "n") val = val "\n"
          else if (e == "r") val = val "\r"
          else if (e == "t") val = val "\t"
          else if (e == "b") val = val "\b"
          else if (e == "f") val = val "\f"
          else if (e == "u" && i + 4 <= n) {
            cp = hex_num(substr(s, i + 1, 4))
            if (cp < 0) { val = val "\\u"; continue }
            i += 4
            if (cp < 128) val = val sprintf("%c", cp)
            else if (cp < 2048) val = val sprintf("%c%c", 192 + int(cp / 64), 128 + cp % 64)
            else val = val sprintf("%c%c%c", 224 + int(cp / 4096), 128 + int(cp / 64) % 64, 128 + cp % 64)
          } else {
            val = val e
          }
        } else {
          val = val c
        }
      }
      _spf_pos = 0
      return val
    }
    function skip_ws(s, i,   n, cw) {
      n = length(s)
      while (i <= n) {
        cw = substr(s, i, 1)
        if (cw != " " && cw != "\t" && cw != "\r" && cw != "\n") break
        i++
      }
      return i
    }
    BEGIN {
      target = ENVIRON["TARGET_SPEC"]
      # 不含反斜杠/引号的路径若在行内连原样子串都不出现，必不相等，先用 index 快筛避免逐字符解析全表
      raw_ok = (index(target, "\\") == 0 && index(target, "\"") == 0)
      lastReceipt = ""
    }
    {
      if (index($0, "\"spec\"") == 0) next
      if (raw_ok && index($0, target) == 0) next
      line = $0
      len = length(line)
      pos = skip_ws(line, 1)
      if (substr(line, pos, 1) != "{") next
      pos++
      specVal = ""; recVal = ""; hasSpec = 0; hasRec = 0
      ok = 1
      while (pos <= len) {
        pos = skip_ws(line, pos)
        ch = substr(line, pos, 1)
        if (ch == "}") { pos++; break }
        if (ch != "\"") { ok = 0; break }
        key = json_str(line, pos); pos = _spf_pos
        if (pos == 0) { ok = 0; break }
        pos = skip_ws(line, pos)
        if (substr(line, pos, 1) != ":") { ok = 0; break }
        pos = skip_ws(line, pos + 1)
        ch = substr(line, pos, 1)
        if (ch == "\"") {
          val = json_str(line, pos); pos = _spf_pos
          if (pos == 0) { ok = 0; break }
          if (key == "spec") { specVal = val; hasSpec = 1 }
          else if (key == "receipt") { recVal = val; hasRec = 1 }
        } else {
          # 非字符串值（含嵌套对象/数组）整体跳过，嵌套 "spec" 不充当顶层字段
          depth = 0
          while (pos <= len) {
            ch = substr(line, pos, 1)
            if (ch == "\"") {
              json_str(line, pos)
              if (_spf_pos == 0) { ok = 0; break }
              pos = _spf_pos
              continue
            }
            if (ch == "{" || ch == "[") { depth++; pos++; continue }
            if (ch == "}" || ch == "]") {
              if (depth == 0) break
              depth--
              pos++
              if (depth == 0) break
              continue
            }
            if (ch == "," && depth == 0) break
            pos++
          }
          if (!ok) break
        }
        pos = skip_ws(line, pos)
        ch = substr(line, pos, 1)
        if (ch == ",") { pos++; continue }
        if (ch == "}") { pos++; break }
        ok = 0
        break
      }
      if (ok && hasSpec && hasRec && specVal == target && recVal != "") lastReceipt = recVal
    }
    END { if (lastReceipt != "") print lastReceipt }
  ' "$_l"
  return 0
}

spf_receipt_append() {  # $1=项目根 $2=spec 仓库相对路径 $3=receipt
  local _l
  _l="$(spf_receipt_ledger "$1")"
  mkdir -p "$(dirname "$_l")" 2>/dev/null || true
  printf '{"at":"%s","spec":"%s","receipt":"%s","commit":"%s"}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$2" "$3" \
    "$(git -C "$1" rev-parse --short HEAD 2>/dev/null || echo -)" >> "$_l" 2>/dev/null || true
  return 0
}

# 收据核验主体。
# $1=项目根 $2=spec 路径 $3=正文视图（index|worktree）$4=conf 路径（可空——BASE_BRANCH 来源）
# → stdout: 空=通过/无变化；bound=本次写入收据（调用方据此把账本随提交落盘）；
#           drift:<prev>=内容与上次绑定不符
spf_receipt_check() {
  local _root="$1" _spec="$2" _view="${3:-worktree}" _conf="${4:-}"
  local _rel _content _hash _prev _base _onbase=1
  _rel="$_spec"
  case "$_rel" in
    "${_root}/"*) _rel="${_rel#"${_root}/"}" ;;
  esac
  [[ -z "$_rel" ]] && return 0
  if [[ "$_view" == "index" ]]; then
    _content="$(git -C "$_root" show ":${_rel}" 2>/dev/null || true)"
  else
    _content="$(cat "${_root}/${_rel}" 2>/dev/null || true)"
  fi
  [[ -z "$_content" ]] && return 0
  _hash="$(printf '%s' "$_content" | spf_spec_receipt_hash)"
  [[ -z "$_hash" ]] && return 0
  _base="$(spf_conf_val "$_conf" BASE_BRANCH)"
  _base="${_base:-main}"
  git -C "$_root" cat-file -e "${_base}:${_rel}" 2>/dev/null || _onbase=0
  _prev="$(spf_receipt_lookup "$_root" "$_rel")"
  [[ "$_prev" == "$_hash" ]] && return 0
  if [[ "$_onbase" -eq 0 || -z "$_prev" || "${SPEC_REBIND:-0}" == "1" ]]; then
    spf_receipt_append "$_root" "$_rel" "$_hash"
    printf 'bound'
    return 0
  fi
  printf 'drift:%s' "$_prev"
  return 0
}

# ===== 规格保真度四维检查（2026-11-05 AI Native 吸收批 T1；spec 2026-11-05-ainative-absorption）=====
# 判据（《AI Native 工程体系（二）》Spec Fidelity 四维的可机械化子集；模糊税→返工）：
#   ① 无歧义：正文模糊词 0 命中——词表单一源 config/fuzzy-words.json 的 extended 表
#      （node 缺席/文件损坏时内嵌同表兜底，判定不因工具缺席放宽）；
#   ② 一致性：「决策记录」段至少 1 条决策行（列表行或表格数据行；表头/分隔行不算）；
#   ③ 可验证：「变更」段至少 1 条可验证验收（GIVEN/WHEN/THEN、当…那么…、或含「验收」的行）；
#   ④ 无占位：全文不含 TBD/待定（「待填充/<占位符>」由四段机检管，不重复）。
# 扫描范围排除：标题行、``` 围栏内、行内 `code` 片段——规则引用自身不算模糊（自指误报）。
# 输出契约与 spf_sections_check 一致：stdout 违规描述（空=通过）。
# 档位 SPEC_FIDELITY_ENFORCE=warn|block（默认 warn）；存量基线
# .swarm-yuan/spec-fidelity-baseline.txt 只许减（棘轮与四段/任务卡基线同范式）。
spf_fuzzy_words() {  # $1=项目根（可空）→ stdout 空格分隔的扩展模糊词表
  local _root="${1:-}" _json="${1:+${1}/config/fuzzy-words.json}" _out=""
  if [[ -n "$_json" && -f "$_json" ]] && command -v node >/dev/null 2>&1; then
    _out="$(node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(Array.isArray(j.extended)&&j.extended.length&&j.extended.every(w=>typeof w==="string"&&w&&!/[\t\r\n|\\`$]/.test(w)))process.stdout.write(j.extended.join(" "))}catch{}' "$_json" 2>/dev/null || true)"
  fi
  if [[ -n "$_out" ]]; then printf '%s' "$_out"; return 0; fi
  # 兜底表与 config/fuzzy-words.json 的 extended 保持同值（单一事实源的离线镜像）
  printf '%s' '性能良好 体验优秀 快速 稳定 适当 合理 尽量 必要时 等等 诸如 大概 若干 左右'
}

spf_spec_fidelity_check() {  # $1=项目根（可空）；stdin=spec 正文 → stdout 违规描述（空=通过）
  local _root="${1:-}" _words _w _pattern=""
  _words="$(spf_fuzzy_words "$_root")"
  for _w in $_words; do
    _pattern="${_pattern}${_pattern:+|}${_w}"
  done
  # 词表整体缺席（空表）时模糊词维度跳过——防兜底失效把全部 spec 误判
  [[ -z "$_pattern" ]] && _pattern='__fuzzy_words_unavailable__'
  LC_ALL=C awk -v pat="$_pattern" '
    function trim(s) { sub(/^[ \t\r]+/, "", s); sub(/[ \t\r]+$/, "", s); return s }
    /^#+[ \t]/ {
      h = $0
      sub(/^#+[ \t]+/, "", h); h = trim(h)
      seg = ""
      if (h ~ /^变更/) seg = "变更"
      else if (h ~ /^决策记录/) seg = "决策记录"
      if (seg != "") cur = seg
      next
    }
    {
      line = $0
      if (line ~ /^```/) { fence = !fence; next }
      if (fence) next
      # 行内 code 片段剔除后再扫（规则引用自身不算模糊）
      scan = line; gsub(/`[^`]*`/, "", scan)
      if (scan ~ pat) { fuzzy++; if (fuzzy == 1) fuzzySample = substr(trim(line), 1, 30) }
      if (scan ~ /TBD|待定/) tbd++
      if (cur == "决策记录") {
        if (scan ~ /^[[:space:]]*[-*][[:space:]]+[^[:space:]#-]/) dec++
        else if (scan ~ /^\|/) {
          c0 = scan; sub(/^\|[[:space:]]*/, "", c0); sub(/[[:space:]]*\|.*$/, "", c0)
          if (c0 != "" && c0 != "#" && c0 != "编号" && c0 != "序号" && c0 !~ /^[-:]+$/) dec++
        }
      }
      if (cur == "变更" && (scan ~ /GIVEN|WHEN|THEN|当.*那么|验收/)) acc++
    }
    END {
      out = ""
      if (fuzzy > 0) out = out (out == "" ? "" : "；") "fuzzy:" fuzzy "处（首例: " fuzzySample "）"
      if (dec == 0)   out = out (out == "" ? "" : "；") "decisions:0"
      if (acc == 0)   out = out (out == "" ? "" : "；") "acceptance:0"
      if (tbd > 0)    out = out (out == "" ? "" : "；") "tbd:" tbd "处"
      printf "%s", out
    }
  '
}

spf_spec_fidelity_baseline() {  # $1=项目根 → stdout 基线条目（缺席=空）
  local _f="$1/.swarm-yuan/spec-fidelity-baseline.txt"
  [[ -f "$_f" ]] || return 0
  grep -v '^[[:space:]]*#' "$_f" 2>/dev/null | grep -v '^[[:space:]]*$' | sed 's/[[:space:]]*$//'
  return 0
}

# 单 spec 的保真度违规（基线内直接放行）。参数同 spf_sections_violation。
spf_spec_fidelity_violation() {
  local _root="$1" _spec="$2" _view="${3:-worktree}"
  local _rel _content
  _rel="$_spec"
  case "$_rel" in
    "${_root}/"*) _rel="${_rel#"${_root}/"}" ;;
  esac
  [[ -z "$_rel" ]] && return 0
  if spf_spec_fidelity_baseline "$_root" | grep -qxF -- "$_rel"; then return 0; fi
  if [[ "$_view" == "index" ]]; then
    _content="$(git -C "$_root" show ":${_rel}" 2>/dev/null || true)"
  else
    _content="$(cat "${_root}/${_rel}" 2>/dev/null || true)"
  fi
  [[ -z "$_content" ]] && return 0
  printf '%s' "$_content" | spf_spec_fidelity_check "$_root"
  return 0
}
