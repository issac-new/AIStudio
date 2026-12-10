#!/usr/bin/env bash
# inventory-verify.sh — 维度计数核验 + 维度错配 lint（WP-P2/M1）
# 把 Step 13 / exploration-guide §D 的手工枚举计数核验脚本化：
#   对目标仓库按维度注册表跑 find/grep 枚举 → 数 reference-manual.md 对应表行数 → 去重 → 算比率（≥0.95 PASS）
#   顺带维度错配 lint：声明纯后端却有 UI 组件文件 / 纯前端却有 controller → DIM_MISMATCH
# WP-Q1A（2026-08-19，三能力实操性复盘）新增两模式，堵"计数核验防漏不防伪"的洞：
#   --path-check       抽 §4/§6/§9 表格数据行内反引号路径，逐行 test -f——不存在即 HALLUCINATION 行
#                      （杀死"AI 幻觉组件凑数过 0.95"的最大漏洞；路径本就是五维必填字段）
#                      R21-A 扩展：recipes.md（任务配方）表格行的组件路径同样核验（§A 功能编目/§B 复用件）
#   --stability-audit  对 §4/§6/§9 标注"稳定|禁止改"的行算三机械信号：近 90 天 git churn /
#                      fan-in 被引用数 / 同名测试文件存在性；与标注冲突 → STABILITY_WARN（advisory 不 fail）。
#                      R33-D7：入口层文件（controller/消费者/定时任务，由路由引用非 import）豁免 fan-in=0 warn；
#                      forbid 标注 churn 阈值 >1（greenfield 出生提交不算变更）。
# 用法:
#   bash inventory-verify.sh <PROJECT_DIR> [--skill-dir <dir>] [--form <形态>] [--tsv] [--path-check] [--stability-audit]
#     --skill-dir  目标 skill 根（含 references/reference-manual.md）；不给则只做枚举不核验清单
#     --form       项目形态（backend/frontend/async/desktop/mobile/lib/common）；不给读 skill conf PROJECT_FORM，再不给退化为全维度
#     --tsv        只输出 TSV 明细（默认人读摘要 + TSV）
#     --path-check 幻觉路径校验（mark-active 状态门调用时开启）
#     --stability-audit 稳定性标注机械信号审计（advisory，可与 --tsv 同用）
# 输出: stdout TSV「维度	枚举计数	清单计数	比率	状态」按维度排序 + 末行 DIM_MISMATCH（如有）
#       + HALLUCINATION / STABILITY_WARN 行（对应模式开启时）
# 退出码: 0 正常（含 FAIL 维度，fail-open 核验）；1 arg 错误 / PROJECT_DIR 不存在。
# 红线：本脚本只做计数 + 错配 lint + 路径存在性 + 机械信号，不替模型判断维度是否适用（适用判断由 §D.0 形态判定驱动）。
set -uo pipefail
BASE=$(cd "$(dirname "${0}")/.." && pwd)

PROJ=""; SKILL_DIR=""; FORM=""; TSV=0; PATH_CHECK=0; STAB_AUDIT=0; STRICT=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --skill-dir) SKILL_DIR="${2:?--skill-dir 需要路径}"; shift 2 ;;
    --form)      FORM="${2:?--form 需要形态}"; shift 2 ;;
    --tsv)       TSV=1; shift ;;
    --path-check) PATH_CHECK=1; shift ;;
    --stability-audit) STAB_AUDIT=1; shift ;;
    --strict) STRICT=1; shift ;;
    -h|--help)   sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) [[ -z "$PROJ" ]] && PROJ="$1" || { echo "未知参数: $1" >&2; exit 1; }; shift ;;
  esac
done
[[ -n "$PROJ" && -d "$PROJ" ]] || { echo "✗ PROJECT_DIR 缺失或不存在: ${PROJ:-（空）}" >&2; exit 1; }
PROJ=$(cd "$PROJ" && pwd)
if [[ "$STRICT" -eq 1 && -n "$SKILL_DIR" && ! -f "$SKILL_DIR/references/reference-manual.md" ]]; then
  echo "✗ strict 清单核验缺少 references/reference-manual.md——不能把无对象可查当合格" >&2
  exit 2
fi

# 形态：--form > skill conf PROJECT_FORM > 全维度（all）
# 批五变更 5（规格 2026-12-10-retro-batch5-gate-infrastructure）：PROJECT_FORM 改文本读取
# （spec-first-lib 的 spf_conf_val，与 L1/L2/L4 五层链同读）。此前以 `.` source 整份 conf 只为读
# 这一个键——conf 内容被当脚本执行，且覆盖层（precheck.patch.conf）读不到。库缺席的非常规布局
# 下不读 conf（退全维，核验面只宽不窄）。骨架占位符（<…>）视为未配置。
if [[ -z "$FORM" && -n "$SKILL_DIR" ]]; then
  _conf="$SKILL_DIR/scripts/precheck.conf"
  if [[ -f "$_conf" && -f "$BASE/assets/spec-first-lib.sh" ]]; then
    FORM="$( (set +u; . "$BASE/assets/spec-first-lib.sh" >/dev/null 2>&1; spf_conf_val "$_conf" PROJECT_FORM) 2>/dev/null || true)"
    case "$FORM" in "<"*">") FORM="" ;; esac
  elif [[ -f "$_conf" ]]; then
    echo "提示: 缺 assets/spec-first-lib.sh，未读 skill conf 的 PROJECT_FORM → 按全维度核验" >&2
  fi
fi
FORM="${FORM:-all}"

# 多形态支持：--form "frontend,backend"（§D.0 形态判定的自然产物是多维清单——全栈项目
# 必然多形态）。此前逐 token 精确匹配使 "frontend,backend" 整串不中任何维度的 FORMS，
# 前端/后端维度静默跳过、只剩 common 维度空转，核验形同虚设（task-forge 全栈样例实证）。
# 归一化为空格分隔多 token；"all" 语义不变。
_forms_multi=""
if [[ "$FORM" != "all" ]]; then
  _forms_multi=$(printf '%s' "$FORM" | tr ',' ' ' | tr -s ' ')
  FORM=$(printf '%s' "$_forms_multi" | cut -d' ' -f1)
fi

# source 维度注册表
# shellcheck disable=SC1091
. "$BASE/assets/inventory-dimensions.conf" 2>/dev/null || { echo "✗ 维度注册表缺失: assets/inventory-dimensions.conf" >&2; exit 1; }

# 收集所有维度 ID（DIM_<ID>_TITLE 去前缀）
_dims=$(set | LC_ALL=C sed -n 's/^DIM_\([A-Z0-9_]*\)_TITLE=.*/\1/p' | sort -u)

# 形态适用判定：FORM=all 或维度 FORMS 命中任一声明形态（多形态逐 token 比对）
# 或维度 FORMS 含 common 且声明形态不含 lib
_form_applicable() { # $1=维度FORMS
  local dfs="$1" f
  [[ "$FORM" == "all" ]] && return 0
  case " $dfs " in
    *" all "*) return 0 ;;
  esac
  for f in $_forms_multi; do
    case " $dfs " in
      *" $f "*) return 0 ;;
    esac
  done
  if [[ " $dfs " == *" common "* ]]; then
    case " $_forms_multi " in
      *" lib "*) return 1 ;;
      *) return 0 ;;
    esac
  fi
  return 1
}

# 形态值命中零维度 → 提示并回退全维。文本读取会把拼错的形态当真实值；若静默放行，形态专属
# 维度逐个不适用、只剩通用维度，核验面静默变窄却 exit 0。命中判据=某维度的 FORMS 含任一声明
# 形态（通用维度对任何形态都适用，不能算命中）。核验面只宽不窄。
_form_hit=0
if [[ "$FORM" != "all" ]]; then
  for d in $_dims; do
    eval "dfs=\${DIM_${d}_FORMS:-}"
    for f in $_forms_multi; do
      case " $dfs " in *" $f "*) _form_hit=1; break ;; esac
    done
    [[ "$_form_hit" -eq 1 ]] && break
  done
fi
if [[ "$FORM" != "all" && "$_form_hit" -eq 0 ]]; then
  echo "提示: 形态「${_forms_multi}」未命中任何维度 → 按全维度核验" >&2
  FORM="all"; _forms_multi=""
fi

# 跑枚举命令，计数（输出每行一匹配 → 数非空行）。
# 注意：CMD 模板含字面 ${PROJECT_DIR} 占位，必须先替换为真实路径再 eval。
# 不做 sort -u 去重——文件类 CMD（grep -rl / find）每文件只出一行，而出现次数类 CMD（grep -rhoE）
# 同一方法名可能多次出现，去重会压扁真实计数。计数与顺序无关，确定性由 grep -c 保证。
_enum_count() { # $1=CMD模板
  local cmd="$1"
  [[ -n "$cmd" ]] || { echo 0; return; }
  local _cmd
  # 批四：项目路径改经环境变量传递——R118 的 %q 插入在模板自带的双引号内会把空格转义
  # 成字面反斜杠（路径含空格即全维 SCAN_ERROR，批四实测复现）。eval 展开环境变量时
  # 值只是数据不是语法，注入防线与 %q 同级且不破坏模板引号语义；13 处模板全部是
  # "${PROJECT_DIR}" 双引号形态（inventory-dimensions.conf 全量核对）。
  export PROJECT_DIR="$PROJ"
  _cmd="$cmd"
  local _out _rc _n
  _out=$(eval "$_cmd" 2>/dev/null); _rc=$?
  # grep 无匹配返回 1，属于真实零枚举而非执行失败；grep 语法/路径错误为 2，仍须 SCAN_ERROR。
  if [[ "$cmd" == grep\ * && "$_rc" -eq 1 ]]; then _rc=0; fi
  _n=$(printf '%s\n' "$_out" | LC_ALL=C grep -c . || true)
  [[ -n "$_n" ]] || _n=0
  # 输出计数与执行状态两列，调用方不得把扫描失败折叠成真实零枚举。
  printf '%s|%s\n' "$_n" "$_rc"
}

# 数 reference-manual.md 对应表行数：定位 §<n> 标题到下一个同级/更高级 ## 之间，数表格数据行（| 开头非分隔/表头）
# R33-D5（2026-09-17 Java 栈执勤实证）：锚支持空格分隔多锚（'§8 §9'）——同维度在不同档位落不同节
# （ORM schema standard/compliance 在 §8 数据字典、lite 精简档自然落 §9 数据勾稽），合计行数。
# R118-D4：_anchor_row_paths 与 _list_count 同款节定位，但输出行内反引号路径（供 ZERO_HINT
# 维度形态特征匹配）——两处节匹配条件必须保持一致（同族漂移防线，改一处须同步另一处）。
_anchor_row_paths() { # $1=RM文件 $2=锚（空格分隔多锚）；stdout 每行一个路径
  local rm="$1" anchor="$2"
  [[ -f "$rm" ]] || return 0
  local _a sec
  for _a in $anchor; do
    sec=${_a%%.*}
    awk -v sec="$sec" '
      { h = $0
        if (index(h, "## " sec " ") == 1 || index(h, "## " sec ".") == 1 || index(h, "## " sec "（") == 1 || h == "## " sec) { insec=1; next }
        if (insec && $0 ~ "^## ") { insec=0 }
        if (insec && /^\|/) {
          rest=$0
          while (match(rest, /`[^`]+`/)) {
            tok=substr(rest, RSTART+1, RLENGTH-2)
            rest=substr(rest, RSTART+RLENGTH)
            if (tok ~ /\//) print tok
          }
        }
      }
    ' "$rm"
  done
}
_list_count() { # $1=RM文件 $2=锚（§<n>[.<sub>]，空格分隔多锚）
  local rm="$1" anchor="$2"
  [[ -f "$rm" ]] || { echo 0; return; }
  local _a sec _c _total=0
  for _a in $anchor; do
    sec=${_a%%.*}
    _c=$(awk -v sec="$sec" '
      { h = $0
        if (index(h, "## " sec " ") == 1 || index(h, "## " sec ".") == 1 || index(h, "## " sec "（") == 1 || h == "## " sec) { insec=1; next }
        if (insec && $0 ~ "^## ") { insec=0 }
        if (insec && /^\|/) {
          line=$0; gsub(/[ \t]/,"",line)
          # 表头行判定（R33-D1 重修）：关键词须为首格开头（^\|关键词）。旧式 /^\|[^|]*关键词[^|]*\|/
          # 把「关键词在任意格」都当表头（A7 前态）与「只在首格任意位置」（A7 后态）都会误判——
          # A7 后态漏排除模板自家两列表头「| 路径 | 说明与约束 |」（说明在第二格）→ 表头被计成
          # 数据行 → 清单计数虚高（每表 +1，实测 §6 双表 6 行计成 8）。
          # 数据行以反引号路径开头，不会以关键词开头——首格开头锚定是数据行/表头的可靠判别。
          if (line !~ /^\|[-:|]+\|$/ && line !~ /^\|[-]+/ && line !~ /^\|(维度|端点|构件|方法|说明|路径|业务名|单元名|文件)/ && !seen[line]++) c++
        }
      }
      END { print c+0 }
    ' "$rm")
    _c="${_c:-0}"
    _total=$((_total + _c))
  done
  echo "$_total"
}

# fail-open 提示：给了 --skill-dir 但缺 reference-manual.md（只提示一次，stderr，不影响 exit 0）
_rm_missing_noticed=0
_notice_rm_missing() {
  if [[ "$_rm_missing_noticed" -eq 0 ]]; then
    echo "提示: $SKILL_DIR/references/reference-manual.md 不存在 → 清单计数全为 0（fail-open，仅枚举不核验）" >&2
    _rm_missing_noticed=1
  fi
}

rows=""; mismatches=""; enum_zero=""; strict_bad=""
# shellcheck disable=SC2154  # title/ref/dfs/cmd 经 eval 间接赋值，shellcheck 静态分析识别不到
for d in $_dims; do
  eval "title=\${DIM_${d}_TITLE:-}"
  eval "dfs=\${DIM_${d}_FORMS:-all}"
  eval "cmd=\${DIM_${d}_CMD:-}"
  eval "ref=\${DIM_${d}_RM_REF:-}"
  [[ -n "$cmd" ]] || continue
  _form_applicable "$dfs" || continue
  enum=$(_enum_count "$cmd")
  _enum_rc="${enum##*|}"; enum="${enum%%|*}"
  list=0
  if [[ -n "$SKILL_DIR" ]]; then
    rm="$SKILL_DIR/references/reference-manual.md"
    if [[ -f "$rm" ]]; then
      list=$(_list_count "$rm" "$ref")
    else
      _notice_rm_missing
    fi
  fi
  if [[ "$_enum_rc" -ne 0 ]]; then
    ratio="-"; st="SCAN_ERROR"
  elif [[ "$list" -gt 0 ]]; then
    # 比率定义：清单覆盖枚举的比例 = min(1, list/enum)；spec 原意「清单计数 ≥ 枚举×0.95」
    ratio=$(awk -v e="$enum" -v l="$list" 'BEGIN{ if(e==0) print "1.00"; else { r=l/e; if(r>1) r=1; printf "%.2f", r } }')
    if awk -v r="$ratio" 'BEGIN{ exit !(r+0 >= 0.95) }'; then st="PASS"; else st="FAIL"; fi
  else
    ratio="-"; st="NO_LIST"
  fi
  if [[ "$_enum_rc" -ne 0 || "$st" == "FAIL" || ( "$st" == "NO_LIST" && "$enum" -gt 0 ) ]]; then
    strict_bad=1
  fi
  rows="${rows}${title}	${enum}	${list}	${ratio}	${st}
"
  # R30-D4（2026-09-16 Node/Prisma 栈执勤实证）：枚举 0 + 清单非空时比率防除零给 1.00 PASS，
  # 枚举器自身漏报（不认识该技术栈形态）完全静默假通过——Prisma schema 3 模型枚举 0 实证
  # （同 R28 缺 SQLAlchemy 的根因模式）。此处不改 PASS 判定（比率语义是清单覆盖枚举），
  # 独立披露行提示人工复核：维度真为空 or 枚举器漏报，两条路都该被看见。
  if [[ "$enum" -eq 0 && "$list" -gt 0 ]]; then
    # R118-D4：ZERO_HINT 分流——清单行（锚节反引号路径）无一命中该维度形态特征 → 维度真空
    # 确认（共享锚点行溢出，非枚举器漏报）；有命中或未配 hint → 保留原"可能漏报"警讯。
    eval "_zh=\${DIM_${d}_ZERO_HINT:-}"
    _ez_hit=1
    if [[ -n "$_zh" && -n "$SKILL_DIR" && -f "$rm" ]]; then
      _ez_paths=$(_anchor_row_paths "$rm" "$ref")
      if ! printf '%s\n' "$_ez_paths" | grep -Eq "$_zh"; then
        _ez_hit=0
      fi
    fi
    if [[ "$_ez_hit" -eq 0 ]]; then
      enum_zero="${enum_zero}ENUM_ZERO_CONFIRMED	${title}	枚举 0 且清单行（${list}）无一命中该维度形态特征——维度真空确认（清单行为共享锚点溢出），非枚举器漏报
"
    else
      enum_zero="${enum_zero}ENUM_ZERO_DIM	${title}	枚举 0 命中但清单 ${list} 行——枚举器可能漏报该技术栈形态（同 R28 SQLAlchemy 先例）或维度真为空，人工复核
"
    fi
  fi
done

# 维度错配 lint：声明 backend 但检出前端 UI 组件 / 声明 frontend 但检出后端 controller → DIM_MISMATCH
# 注意：错配 lint 必须枚举「对面形态」的维度，与上面适用性过滤无关（FRONTEND_UI 对 backend 不适用，但仍需检测错配）。
# 多形态声明（如 "frontend,backend"）不做错配探测——跨形态共存是声明本身的内容，探测必误报。
if [[ -z "$_forms_multi" || "$FORM" == "$_forms_multi" ]]; then
if [[ "$FORM" == "backend" ]]; then
  eval "fcmd=\${DIM_FRONTEND_UI_CMD:-}"
  if [[ -n "$fcmd" ]]; then
    fenum=$(_enum_count "$fcmd"); _fenum_rc="${fenum##*|}"; fenum="${fenum%%|*}"
    if [[ "${_fenum_rc:-0}" -ne 0 ]]; then
      mismatches="${mismatches}SCAN_ERROR	FRONTEND_UI 枚举命令失败（rc=${_fenum_rc}）
"
    elif [[ "${fenum:-0}" -gt 0 ]]; then
      mismatches="${mismatches}DIM_MISMATCH	声明形态=backend 但检出前端 UI 组件 ${fenum} 个（回 §D.0 重判形态）
"
    fi
  fi
elif [[ "$FORM" == "frontend" ]]; then
  eval "bcmd=\${DIM_BACKEND_CONTROLLER_CMD:-}"
  if [[ -n "$bcmd" ]]; then
    benum=$(_enum_count "$bcmd"); _benum_rc="${benum##*|}"; benum="${benum%%|*}"
    if [[ "${_benum_rc:-0}" -ne 0 ]]; then
      mismatches="${mismatches}SCAN_ERROR	BACKEND_CONTROLLER 枚举命令失败（rc=${_benum_rc}）
"
    elif [[ "${benum:-0}" -gt 0 ]]; then
      mismatches="${mismatches}DIM_MISMATCH	声明形态=frontend 但检出后端 controller ${benum} 个（回 §D.0 重判形态）
"
    fi
  fi
fi
fi

# ===== WP-Q1A：§4/§5/§6/§8/§9 表格行的 路径+稳定性标注 抽取（两模式共用）=====
# 输出每行 "<stab>\t<path>"：stab ∈ forbidden（行含"禁止改"）/ stable（含"稳定"且非"不稳定"）/ -（无标注）。
# 路径 = 行内反引号 token，含 "/" 且以已知源码扩展名结尾（五维字段的路径列惯用反引号包裹）。
_extract_rows_paths() { # $1=RM文件
  local rm="$1"
  [[ -f "$rm" ]] || return 0
  awk '
    BEGIN{ insec=0 }
    {
      # 仅匹配 §4/§5/§6/§8/§9（§是 UTF-8 三字节 §-multi-byte）。§10/§11 不进——避免错纳
      # §5 自数据映射三维度起承载调度/批处理任务表（DIM_SCHEDULE_JOB 锚）；
      # §8 自横向清剿轮起承载 ORM schema/迁移资产表（DIM_ORM_SCHEMA 锚）——路径同样核验
      if ($0 ~ "^## §[45689][ \\.]") { insec=1; next }
      if (insec==1 && $0 ~ "^## ") { insec=0; next }
        if (insec==1 && /^\|/) {
          line=$0; squashed=line; gsub(/[ \t]/,"",squashed)
          if (squashed ~ /^\|[-:|]+\|$/ || squashed ~ /^\|[-]+/) next
          # R33-D1 同族修复：表头判定与 _list_count 同款（关键词首格开头锚定）——旧式「关键词在
          # 首格任意位置」漏排除「| 路径 | 说明与约束 |」两列表头（说明在第二格）；表头行无反引号
          # 路径故对本函数无实害，但两处口径必须一致（同族漂移防线）。
          if (squashed ~ /^\|(维度|端点|构件|方法|说明|路径|业务名|单元名|文件)/) next
        stab="-"
        # R58-D3：说明性词"禁止改语义"（描述字段语义不可变）不是稳定性标注词——剔除后再判
        # （原 index 直查把说明词聚合为文件级 forbidden，与近 90 天变更信号对撞产生假告警）
        t=line; gsub(/禁止改语义/,"",t)
        if (index(t,"禁止改")>0) stab="forbidden"
        else if (index(line,"不稳定")>0 || index(line,"勿标稳定")>0 || index(line,"不再稳定")>0 || index(line,"无稳定性")>0) stab="-"
        else if (index(line,"稳定")>0) stab="stable"
        rest=line
        while (match(rest, /`[^`]+`/)) {
          tok=substr(rest, RSTART+1, RLENGTH-2)
          rest=substr(rest, RSTART+RLENGTH)
          if (tok ~ /\// && tok ~ /\.(vue|tsx?|jsx?|py|go|java|rs|sql|xml|ya?ml|json|kt|swift|cpp|cc|c|h|php|rb|sh|md)$/)
            print stab "\t" tok
        }
      }
    }
  ' "$rm" 2>/dev/null | LC_ALL=C sort -u
}

# --path-check：幻觉路径校验——表格登记的路径在仓库中必须真实存在
hallus=""
if [[ "$PATH_CHECK" -eq 1 && -n "$SKILL_DIR" && -f "$SKILL_DIR/references/reference-manual.md" ]]; then
  _paths=""
  while IFS=$'\t' read -r _stab _p; do
    [[ -n "${_p:-}" ]] || continue
    _p="${_p//\\//}"
    _paths="${_paths}${_p}
"
  done <<< "$(_extract_rows_paths "$SKILL_DIR/references/reference-manual.md")"
  while IFS= read -r _p; do
    [[ -n "$_p" ]] || continue
    if [[ ! -f "$PROJ/$_p" ]]; then
      hallus="${hallus}HALLUCINATION	清单登记路径不存在: ${_p}（reference-manual §4/§5/§6/§8/§9；疑似 AI 幻觉组件，回 Step 4 核实）
"
    fi
  done <<< "$_paths"
fi

# R21-A：recipes.md（任务配方）表格行内反引号路径同样核验存在性——
# 配方 §A 功能编目与 §B 复用件清单引用的组件必须是真实存在的（幻觉复用件在此被杀）。
# 只抽表格行（| 开头）：门禁序列等散文行里的 `bash scripts/...` 命令不进（防误报）。
if [[ "$PATH_CHECK" -eq 1 && -n "$SKILL_DIR" && -f "$SKILL_DIR/references/recipes.md" ]]; then
  _rcp_paths=$(LC_ALL=C awk '
    /^\|/ {
      line=$0; squashed=line; gsub(/[ \t]/,"",squashed)
      if (squashed ~ /^\|[-:|]+\|$/ || squashed ~ /^\|[-]+/) next
      rest=line
      while (match(rest, /`[^`]+`/)) {
        tok=substr(rest, RSTART+1, RLENGTH-2)
        rest=substr(rest, RSTART+RLENGTH)
        if (tok ~ /\// && tok ~ /\.(vue|tsx?|jsx?|py|go|java|rs|sql|xml|ya?ml|json|kt|swift|cpp|cc|c|h|php|rb|sh|md)$/)
          print tok
      }
    }
  ' "$SKILL_DIR/references/recipes.md" 2>/dev/null | LC_ALL=C sort -u)
  while IFS= read -r _p; do
    [[ -n "$_p" ]] || continue
    _p="${_p//\\//}"
    if [[ ! -f "$PROJ/$_p" ]]; then
      hallus="${hallus}HALLUCINATION	配方引用路径不存在: ${_p}（recipes.md §A/§B；疑似幻觉复用件，回 §D.6/§D.7 核实）
"
    fi
  done <<< "$_rcp_paths"
fi

# --stability-audit：稳定性标注机械信号审计（advisory，永不 fail）
# 三信号：近 90 天 git churn / fan-in 被引用数 / 同名测试文件存在性
stabwarns=""
if [[ "$STAB_AUDIT" -eq 1 && -n "$SKILL_DIR" && -f "$SKILL_DIR/references/reference-manual.md" ]]; then
  _in_git=0
  git -C "$PROJ" rev-parse --is-inside-work-tree >/dev/null 2>&1 && _in_git=1
  _aud_n=0
  while IFS=$'\t' read -r _stab _p; do
    [[ -n "$_p" && "$_stab" != "-" ]] || continue
    [[ -f "$PROJ/$_p" ]] || continue   # 路径不存在的由 --path-check 管，这里只审存在且被标注的
    _aud_n=$((_aud_n+1))
    [[ "$_aud_n" -gt 40 ]] && break    # 上限 40 条，advisory 模式防大仓库超时
    _base="${_p##*/}"; _base="${_base%.*}"
    _churn="-"
    if [[ "$_in_git" -eq 1 ]]; then
      _churn=$(git -C "$PROJ" log --since="90 days ago" --format=%H -- "$_p" 2>/dev/null | LC_ALL=C grep -c . || true)
      _churn="${_churn:-0}"
    fi
    # R56-D4（2026-09-25 React+TS 首执勤实证 r56-drill-kanban）：fan-in 两处 grep 原缺排除链（R23-D5
    # 纪律只落到了维度枚举面，同族漏修）——npm install 后扫进 node_modules 实测 id.ts fan-in 1758
    # （真实边集仅 32 条），信号完全失真。修：grep 类 --exclude-dir 六项对齐 DIM_* 族
    # （node_modules/dist/.git + 跨栈 target/bin/obj——.NET obj/ 复制 .cs 先例）。
    _fanin=$(grep -rlF --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.py' --include='*.go' --include='*.java' --include='*.vue' --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.git --exclude-dir=target --exclude-dir=bin --exclude-dir=obj --exclude-dir=.venv --exclude-dir=venv --exclude-dir=site-packages --exclude-dir=__pycache__ --exclude-dir=.tox "$_base" "$PROJ" 2>/dev/null | grep -vF "$_p" | LC_ALL=C grep -c . || true)
    _fanin="${_fanin:-0}"
    # R36-D7（2026-09-18 Go 栈执勤实证 r36-drill-order-api）：Go 导入的是包（目录）不是文件——
    # 引用方 import 路径串 ".../internal/repository" 不含文件基名 order_repo，基名信号恒 0 误报
    # （实测 internal/ 下全部文件 fan-in=0 warn）。对相对路径含斜杠的文件补父目录字符串信号
    # （包导入形态代理）；根目录单段路径保持原行为（目录名公共词误报面大）。
    if [[ "$_p" == */* ]]; then
      _fanin2=$(grep -rlF --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.py' --include='*.go' --include='*.java' --include='*.vue' --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.git --exclude-dir=target --exclude-dir=bin --exclude-dir=obj --exclude-dir=.venv --exclude-dir=venv --exclude-dir=site-packages --exclude-dir=__pycache__ --exclude-dir=.tox "${_p%/*}" "$PROJ" 2>/dev/null | grep -vF "$_p" | LC_ALL=C grep -c . || true)
      _fanin2="${_fanin2:-0}"
      [[ "$_fanin2" -gt "$_fanin" ]] && _fanin="$_fanin2"
    fi
    _has_test=0
    # R60-A10：同名测试匹配补 Python 惯例族（test_<base> 前缀/测试目录路径/<base>_test）——原式只认
    # "名字互含 + test|spec"，Python 的 tests/test_utils.py 靠目录承载测试语义时漏配 → 假告警
    [[ -n "$(find "$PROJ" -path '*/node_modules' -prune -o -path '*/.git' -prune -o -type f \( \( -ipath '*test*' -o -ipath '*spec*' \) -iname "*${_base}*" -o -iname "test_${_base}*" -o -iname "*${_base}*_test*" -o -iname "*${_base}*test*" -o -iname "*${_base}*spec*" \) -print -quit 2>/dev/null)" ]] && _has_test=1
    # R33-D7（2026-09-17 Java 栈执勤实证）：入口层文件（controller/route handler/定时任务/消费者）
    # 被 import 的 fan-in 恒 0 是框架常态（由路由/容器引用，非 import 引用）——对其豁免 fan-in=0 warn。
    # 信号清单跨语言有界集（Java 注解族 + Node router/app + Python route/celery + Go http）。
    _entry=0
    grep -qE '@(Rest)?Controller|@ControllerAdvice|@(Kafka|Rabbit)Listener|@Scheduled|@MessageMapping|@(Get|Post|Put|Delete|Patch)Mapping|router\.[a-z]+|app\.(get|post|use|listen)\(|@app\.route|APIRouter|@celery\.task|http\.HandleFunc|func main\(\)' "$PROJ/$_p" 2>/dev/null && _entry=1
    # R33-D7b：greenfield 仓库 forbid 标注文件的「出生提交」即 1 次变更——churn>1（出生后又被改）才 warn。
    if [[ "$_stab" == "forbidden" && "$_churn" != "-" && "${_churn:-0}" -gt 1 ]]; then
      stabwarns="${stabwarns}STABILITY_WARN	$_p 标注禁止改但近 90 天变更 ${_churn} 次（fan-in ${_fanin}，test $([[ $_has_test -eq 1 ]] && echo 有 || echo 无)）
"
    elif [[ "$_stab" == "stable" ]]; then
      [[ "$_churn" != "-" && "${_churn:-0}" -gt 5 ]] && \
        stabwarns="${stabwarns}STABILITY_WARN	$_p 标注稳定但近 90 天变更 ${_churn} 次（>5；fan-in ${_fanin}，test $([[ $_has_test -eq 1 ]] && echo 有 || echo 无)）
"
      [[ "${_fanin:-0}" -eq 0 && "$_entry" -eq 0 ]] && \
        stabwarns="${stabwarns}STABILITY_WARN	$_p 标注稳定但 fan-in=0（无被引用；churn ${_churn}，test $([[ $_has_test -eq 1 ]] && echo 有 || echo 无)）
"
      [[ "$_has_test" -eq 0 ]] && \
        stabwarns="${stabwarns}STABILITY_WARN	$_p 标注稳定但无同名测试文件（churn ${_churn}，fan-in ${_fanin}）
"
    fi
  done <<< "$(_extract_rows_paths "$SKILL_DIR/references/reference-manual.md")"
fi

if [[ "$TSV" -eq 1 ]]; then
  printf '%s' "$rows" | LC_ALL=C sort
else
  echo "## 维度计数核验（inventory-verify.sh，形态=${_forms_multi:-${FORM}}）"
  echo "维度	枚举计数	清单计数	比率	状态"
  printf '%s' "$rows" | LC_ALL=C sort
fi
if [[ -n "$mismatches" ]]; then
  printf '%s' "$mismatches" | LC_ALL=C sort
fi
if [[ -n "$hallus" ]]; then
  printf '%s' "$hallus" | LC_ALL=C sort
fi
if [[ -n "$stabwarns" ]]; then
  printf '%s' "$stabwarns" | LC_ALL=C sort
fi
if [[ -n "$enum_zero" ]]; then
  printf '%s' "$enum_zero" | LC_ALL=C sort
fi
if [[ "$STRICT" -eq 1 ]]; then
  # NO_LIST 仅在 enum>0 时阻断：零对象维度允许诚实的空清单披露，不强迫造行。
  if [[ -n "$strict_bad" || -n "$mismatches" || -n "$hallus" ]]; then
    exit 1
  fi
fi
exit 0
