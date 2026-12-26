#!/bin/bash
# dist 判据实现说明（2026-11-07 run28 批）：⑲⑳㉑㉕ 的生效 dist 标记扫描由 BSD grep -r
#   --exclude-dir 换 rg——studio 0.8.17 批 vite 产物为 22MB 级 minified 单行文件，本机
#   BSD grep（GNU compatible 2.6.0-FreeBSD）-r+--exclude-dir 组合对其静默失明（单文件
#   直查可中、递归+排除目录形态必漏，bash -c 隔离复现定谳），四项恒红即此。rg 15.x 无
#   长行限制；rg 缺席环境判据报红=装 ripgrep（fail-closed 方向，不误绿）。
# mx-prelaunch-check.sh — 开跑前三十七项核验（一条命令收口；run15 前置 P3-8 起，⑩/⑪=run15 复盘补；⑭=2026-10-13 评测门禁三方同步；⑮=2026-10-13 run19 write_file 蛇足行守门；⑲=2026-10-17 V8.37 产品 IA 版本检查，2026-10-18 V8.44 扩为左栏/阶段页签/全流程推演/检索四组；⑳=2026-10-18 V8.42 Harness 运行底座编入检查；㉑=2026-10-18 V8.44 IDE 任务工作区端点；㉒=阶段页签与重定向矩阵；㉓=2026-10-19 V8.45 评测接线（隔离库/G4 子门/报告消费）；㉔-㉚=2026-10-19 V8.46 治理闭环（G6 键统一/闭环端点/证据九/评测处置链/发布门与 UAT 台账/R18 修正/阶段页签 31）；⑩d=2026-11-02 run24 复盘驱动面批⑤ 工作区 origin 单一性；㉛=2026-11-02 机制治理批 烧机测试在位与自检；㉝=2026-11-06 执行单元责任台账四面在位。37=ck 断言实数：主编号 ①-㉝ 共 32 项＋子项 ⑩b/⑩c/⑩d/⑪b/⑯b 共 5 项，2026-12-06 方案基面同步批校准，此前头注 36 漏计子项）。
# 全绿才建议开跑；任一 FAIL 给出修复指引。幂等可重跑。
set -u
LC_ALL=C
HERE="$(cd "$(dirname "$0")/.." && pwd)"
SR="${AIPAY_SIM_ROOT:-/Users/cuishi/lab/ncwk-sim-mux}"
# overlay 根：worktree 场景由 MX_OVERLAY_ROOT 显式指定（memory: worktree 跑守门须设它）；
# 缺省=主仓同级，再回落绝对路径（防 worktree 的 ../overlay 解析到 .claude/worktrees/overlay）。
OV="${MX_OVERLAY_ROOT:-$HERE/..}"
[ -d "$OV" ] || OV="$HERE/.."
source "$HERE/mux/mx-platform.sh"   # 独立进程：pgrep/sqlite 走平台层（Git Bash 兼容）
PASS=0; FAIL=0
ck() { # <名> <命令串> <失败指引>
  local name="$1" cmd="$2" hint="$3" out
  if out=$(eval "$cmd" 2>&1); then
    echo "✓ ${name}"; PASS=$((PASS+1))
  else
    echo "✗ ${name}——${hint}"; echo "  输出: $(printf '%s' "$out" | head -3)"; FAIL=$((FAIL+1))
  fi
}

echo "=== 下一轮开跑前核验（$(date '+%F %T')）==="

# ① 守门测试全绿（jargon/门禁/隔离三件套）
ck "① 门禁测试套件" "bash '$HERE/tests/run-gates.sh' >/dev/null 2>&1" "跑 bash tests/run-gates.sh 看 FAIL 明细"

# ② 主脚本 bash 语法
ck "② 驱动主脚本语法" "bash -n '$HERE/aipay-scenario.sh'" "定位最近改动（bash -n 只查语法）"

# ③ 新接线静态断言（三段卡/缺陷环/预检/安全前置/采集告警在驱动源内）
ck "③ V8.8/V8.9 新接线在位" "grep -q 'uc_dispatched' '$HERE/aipay-scenario.sh' && grep -q 'int_dispatched' '$HERE/aipay-scenario.sh' && grep -q 'quality_dispatched' '$HERE/aipay-scenario.sh' && grep -q 'defect_cards_assignee_check' '$HERE/aipay-scenario.sh' && grep -q 'capture_preflight_ok' '$HERE/aipay-scenario.sh' && grep -q 'security_review_done' '$HERE/aipay-scenario.sh' && grep -q 'domains/run' '$HERE/aipay-scenario.sh' && grep -q 'npm audit --omit=dev' '$HERE/aipay-scenario.sh'" "grep 对应符号确认接线在 aipay-scenario.sh"

# ④ 工作区干净（单仓整合 2026-10-24 起：simharness/overlay 已并入 AIStudio 单仓。
#    vendor/** 是钉版基线的注入脏态=预期工作态、不入提交（AGENTS.md/VENDOR.md 立法，
#    pre-commit 自动撤出），从判据排除；其余已跟踪面须零未提交改动。
#    pathspec 用 top 魔术前缀锚仓库根，$HERE 子目录下相对解析不失位；
#    旧布局（simharness 独立仓）无顶层 vendor，豁免面自然为空、语义不变。）
# ④ 豁免面追加 .swarm-yuan/merge-invariants.jsonl（2026-11-07 run28 批）：merge-invariants.mjs
#    每次 merge 后自动追加检查记录（post-merge 台账），豁免性质同 vendor 注入态——自动化
#    持续写入面，不豁免则 merge 后本项恒红死循环。其余已跟踪面仍须零未提交改动。
ck "④ 工作区干净（单仓；vendor 注入态＋merge 台账豁免）" "[ -z \"\$(git -C '$HERE' status --porcelain --untracked-files=no -- ':(top,exclude)vendor' ':(top,exclude).swarm-yuan/merge-invariants.jsonl' | head -1)\" ]" "提交或暂存未提交改动（vendor/** 注入态与 merge 自动台账除外）"

# ⑤ 网关+studio 健康
ck "⑤ 服务健康（8801+8802，studio 带 OBS_SIM_ROOT）" "curl -sf -m 5 http://127.0.0.1:8801/health >/dev/null && curl -sf -m 5 http://127.0.0.1:8802/health/ready >/dev/null && _pid=\$(lsof -nP -tiTCP:8802 -sTCP:LISTEN | head -1) && ps eww -p \"\$_pid\" | grep -q 'OBS_SIM_ROOT='" "bash mux/mx-up.sh 拉起；若 studio 已在跑但无 OBS_SIM_ROOT（推演端点会 503），先 bash mux/mx-down.sh 再 mx-up"

# ⑥ 中央仓谱系（本地=远端或线性领先）
ck "⑥ 中央仓 main 谱系" "git -C '$SR/central/aipaydev' fetch -q origin 2>/dev/null; _lb=\$(git -C '$SR/central/aipaydev' rev-list --count main..origin/main 2>/dev/null || echo 0); [ \"\$_lb\" = \"0\" ]" "中央仓本地 main 落后 origin N 提交：git -C central/aipaydev merge --ff-only origin/main 收敛"

# ⑦ 采集链就绪（playwright 依赖在 devDependencies+模块可解析）
ck "⑦ 采集链依赖（playwright）" "cd '$HERE' && node -e \"require.resolve('playwright')\"" "cd simharness && npm install（playwright 已在 devDependencies）"

# ⑧ 上轮报告四查（最近轮 evidence 在位且审计零 FAIL）
LAST_RUN=$(ls -1d "$SR"/runs/*/ 2>/dev/null | grep -E '/[0-9]{8}-v[0-9]+-run[0-9]+/$' | sort | tail -1)
# runs/ 已清场（mx-clean 后首跑）=无上轮在位，跳过该项判绿（首个新轮自身就是被检对象）
if [ -n "${LAST_RUN:-}" ]; then
  ck "⑧ 上轮报告审计零 FAIL" "python3 '$HERE/mux/mx-report-audit.py' --run \"\$(basename '${LAST_RUN}')\" 2>/dev/null | grep -q '四查全过'" "重跑 mx-report-audit --run <上轮> 看 FAIL"
else
  echo "✓ ⑧ 上轮报告审计零 FAIL（runs/ 已清场——无上轮在位，新轮首跑）"; PASS=$((PASS+1))
fi

# ⑰ 监督器健康（run20 教训：监督器 15:31 静默死亡 5h+ 无察觉=run20 末段"全员静默"真因；
#     run21 起跑前清单新增）——脚本在位+语法过+可执行；上轮 supervisor 日志若有"unarmed"残留提示 re-arm。
ck "⑰ 监督器健康" "[ -f '$HERE/mux/run-driver-supervisor.sh' ] && bash -n '$HERE/mux/run-driver-supervisor.sh'" "监督器脚本缺失或语法坏——修复后再跑（run20 5h 静默死亡教训件；启动走 nohup bash 形态，x 位非必需）"

# ⑨ run 间干净（无在途驱动/监督器/陈锁）
ck "⑨ 无在途推演进程" "! mxp_pgrep_f 'aipay-scenario.sh' | grep -q . && ! mxp_pgrep_f 'run-driver-supervisor' | grep -q ." "有残留驱动/监督器：确认后 touch stop 文件+kill（见独立监控手册）"

# ⑩ 推演域分支无上轮残留（run15 根治：run13 遗留 feat/DEV-PAYCORE-S 使 branch_fresh 恒假，
#    devimpl 等待环盲转 150min——锚读数也把陈旧提交当本路进展）。feat/DEV-* 是每轮开发
#    交付域分支，上轮未清=本轮真值锚必踩同坑；integration/* 是设计内跨轮续建不在清理面。
# ⑩b 中央仓推演工件无跨轮残留（run24 污染根治 2026-10-31：run23 遗留 docs/analysis 等
#     AN-*/RFD-* 文件令 run24 假真值——驱动「仓库出现 AN-XX ✓」命中旧文件、系分段被跳过、
#     概设稿真值锚失效，用户裁定停跑清场重开。run15 ⑩ 只清分支面，工件面同类坑本检查补位
#     （一个问题进来，一类问题出去）。清场通道=mx-clean --apply --reset-central；同轮续跑
#     跑本检查时显式 PRELAUNCH_ALLOW_CROSSRUN_RESIDUE=1 豁免（声明式优于猜测式）。判定面=轮次
#     工件七目录（requirements/analysis/design/plan/test/delivery/acceptance）；admin/architecture
#     等九个跨轮基础目录为 mx-clean 设计内保留，不在判定面。）
ck "⑩b 中央仓轮次工件无跨轮残留（七目录）" "[ -n \"\${PRELAUNCH_ALLOW_CROSSRUN_RESIDUE:-}\" ] || [ -z \"\$(git -C '$SR/central/aipaydev' ls-tree -r --name-only origin/main -- docs/requirements/ docs/analysis/ docs/design/ docs/plan/ docs/test/ docs/delivery/ docs/acceptance/ 2>/dev/null | head -1)\" ]" "上轮轮次工件残留（requirements/analysis/design/plan/test/delivery/acceptance 七目录）——bash mux/mx-clean.sh --apply --reset-central 清场后重跑（run24 污染实录：AN-*/RFD-* 假真值跳系分）；admin/architecture/governance 等跨轮基础目录 mx-clean 设计内保留不在判定面；同轮续跑显式 PRELAUNCH_ALLOW_CROSSRUN_RESIDUE=1 豁免"

# ⑩c 帧内容 OCR 通道在位（run24 实锤 2026-11-01：tesseract chi_sim 语言包被环境变迁洗掉
#     （tessdata 只剩 eng/osd），frame-verify 全量误报「未命中」——依赖「已装」宣告失效，
#     开跑前硬检 tesseract 可执行＋chi_sim 在语言清单；缺席即红，装回=官方 tessdata 包。）
ck "⑩c 帧内容 OCR 通道（tesseract+chi_sim 在位）" "command -v tesseract >/dev/null 2>&1 && tesseract --list-langs 2>/dev/null | grep -q '^chi_sim$'" "brew 装 tesseract 后放 chi_sim.traineddata 到 /opt/homebrew/share/tessdata/（官方 tessdata_fast）——run24 实录：缺席致 frame-verify 全量误报"

# ⑩d 各工作区 origin 单一性（run24 双仓分裂根治，2026-11-02）：agent 工作区 origin
#    =GitHub 真远端旧根、驱动真值锚=本机 bare → 四路系分推 GitHub，驱动一条都认不到
#    （agent 自认已交付、gate 判未交付各说各话）。立法=导演/单机下所有工作区 origin
#    一律指本机 bare（$SR/central-origin.git，GitHub 只作 bare 的具名同步上游）；
#    任一不等即红，指引=mx-setup 重跑（第 5b 段幂等归一）。多机 agent 节点以 GitHub
#    为跨节点中枢（本机 bare 只有导演机那份），按 MX_ROLE 显式跳过并如实标注。
if [[ "${MX_ROLE:-director}" == "agent" ]]; then
  echo "✓ ⑩d 各工作区 origin 单一性（MX_ROLE=agent 跳过：多机 agent 节点 origin 中枢=GitHub，本机 bare 立法只在导演/单机生效）"; PASS=$((PASS+1))
else
ck "⑩d 各工作区 origin 单一性（统一指本机 bare）" "_bad=0; _bare='$SR/central-origin.git'; for _w in '$SR'/workspaces/*/aipaydev; do [ -d \"\$_w/.git\" ] || continue; _cur=\$(git -C \"\$_w\" remote get-url origin 2>/dev/null); if [ \"\$_cur\" != \"\$_bare\" ]; then _bad=\$((_bad+1)); echo \"\$_w origin=\${_cur:-空}\"; fi; done; [ \"\$_bad\" = 0 ]" "有工作区 origin 不是本机 bare（run24 实录：推 GitHub 的分支驱动真值锚认不到）——bash mux/mx-setup.sh 重跑归一（幂等，第 5b 段）；bare 缺失时 mx-setup 会自动建并种子化"
fi

ck "⑩ 推演域分支无上轮残留" "[ -z \"\$(git -C '$SR/central/aipaydev' for-each-ref --format='%(refname:short)' refs/remotes/origin/feat/DEV-* 2>/dev/null | head -1)\" ]" "git -C central/aipaydev push origin --delete <分支>（或并入 mx-clean 清理面）"

# ⑪ 按轮叙事注册与骨架兜底在位（run15 复盘：连续两轮漏预写注册的机制化收口——
#    ①上一完成轮已注册进合并器（每轮收官后推进键位，漏注册此处即红）②生成器 R17
#    骨架兜底在位（未注册轮不再一票否决，防报告步失败循环）③骨架工具语法可用）。
# ⑪（2026-11-18 报告对账批修订）：键动态化——取 run-metrics 收官行的最新 RUN_ID（此前钉死
#    run16，run27-31 五轮漏注册零拦截实锤）；检查=该轮在 PART1_BY_RUN 在册＋生成器注册表在册。
_prev_run=$(grep -oE '"run_id": "[0-9]{8}-v[0-9]+-run[0-9]+"' "$OV/docs/governance/run-metrics.jsonl" 2>/dev/null | grep -oE '[0-9]{8}-v[0-9]+-run[0-9]+' | tail -1)
ck "⑪ 叙事注册与骨架兜底（最新收官轮 ${_prev_run:-缺席}）" "[ -z '\$_prev_run' ] && echo 'WARN: run-metrics 无收官行（首跑豁免）' || { python3 -c 'import re,sys; s=open("$HERE/mux/final-report-merge.py").read(); sys.exit(0 if re.search(r"'\$_prev_run'\":\\s*PART1_RUN", s) else 1)' && python3 -c 'import re,sys; s=open("$HERE/mux/mx-report-gen.py").read(); sys.exit(0 if re.search(r"_NARR\\['\$_prev_run'\\]", s) else 1)'; } && grep -q '骨架占位·待补注册' '$HERE/mux/mx-report-gen.py' && python3 -m py_compile '$HERE/mux/mx-narrative-skeleton.py'" "最新收官轮 PART1（final-report-merge.py 的 PART1_BY_RUN）或逐歩叙事（mx-report-gen.py 的 _NARR）未注册——骨架兜底只防拒出不防欠账；按轮补注册后再跑（R17 起草→润色→注册正道）"
# ⑪b（2026-11-18 新立）：上一收官轮报告不得残留骨架占位（叙事债不可滚动）——
#    run31 实锤 28 处占位出厂、五轮欠账无人拦。
ck "⑪b 上轮报告零骨架占位（双 HTML）" "[ -z '\$_prev_run' ] || ! [ -d "\$SR/runs/\$_prev_run/evidence" ] || { _ok=1; for _f in final-report.html simulation-report.html; do _p=\$SR/runs/\$_prev_run/evidence/\$_f; [ -f "\$_p" ] && { grep -q '骨架占位·待补注册' "\$_p" || grep -q '自动起草·待人工润色' "\$_p"; } && _ok=0; done; [ "\$_ok" = 1 ]; }" "上轮终局报告含骨架占位或自动起草标记（逐歩叙事未注册即出厂）——mx-narrative-skeleton.py 起稿→润色→注册 _NARR 后重跑 mx-report-gen＋final-report-merge，再回来重跑预检"
echo "  ↳ 起跑后第一收获窗内用 mx-narrative-skeleton.py 起稿本轮注册（R17 骨架兜底只防拒出报告，不替代真实叙事）"

# ⑫ 账号板供给在位（run16 首跑实锤：mx-clean --apply 归档清走全部账号板，板供给在
#     mx-setup 第 5 段——「clean 后首跑」路径缺供给即驱动步 5 必炸「板元数据缺失」）。
#     判据/供给循环见 mux/mx-board-supply-check.sh 头注释。
ck "⑫ 账号板供给在位" "bash '$HERE/mux/mx-board-supply-check.sh' | grep -q '账号板供给齐'" "缺板/缺围栏——按 mux/mx-board-supply-check.sh 头注释的供给循环补建（mx-setup 第 5 段同款幂等）"

# ⑬ 独立审批环在位（run16 实证：审批臂内嵌驱动，熔断证据等待期修复链审批饿死——
#     两笔 execute_code 被拒实锤。常驻件 mx-approval-proxy.sh 随监督器同刻起：
#     nohup bash mux/mx-approval-proxy.sh --run <RUN_ID> >/dev/null 2>&1 &）
ck "⑬ 独立审批环可启动" "bash -n '$HERE/mux/mx-approval-proxy.sh' && grep -q 'needs your OK' '$HERE/mux/mx-approval-proxy.sh'" "mx-approval-proxy.sh 缺席或语法坏——审批臂独立化的常驻件（run16 事故固化；路径勘误 2026-10-13：grep 面与 bash -n 同为 mux/ 下）"

# ⑭ 评测门禁三方同步在位（2026-10-13 腾讯评测体系轮：test-report 模板评测节 /
#     spec-params 阈值组 / 生成器步 19 核对正则——只修一处=下次生成复发，
#     步 20 模板↔产物双向同步纪律的评测面落地；守门=tests/eval-metrics-template-sync.test.ts）
ck "⑭ 评测门禁三方同步" "grep -q '评测与运行时指标' '$HERE/mux/templates-pending/test-report.md' && grep -q 'EVAL_GATE_TOOL_SUCCESS_MIN' '$HERE/mux/spec-params.env' && grep -q '评测节在场' '$HERE/mux/mx-report-gen.py'" "test-report 模板/spec-params.env/mx-report-gen.py 三处评测面漂移——按 templates-pending/README.md「评测指标节」四同步位对齐（锚勘误 2026-10-13：生成器锚=评测节在场，与 eval-metrics-template-sync.test.ts 同源）"

# ⑮ 运行时树 write_file 链路健康（run19 实锤：宿主树手工部署 Action Fusion 时
#     画蛇添足加 local_config= 实参，撞 _create_configured_env 签名 TypeError——
#     chen/fanfan/hu/xiao 全员 write_file 报错被迫 execute_code 绕行，SIM 树 15:52
#     快照宿主 dirty 态被带入。正本=overlay patches/613 无此行；本检查钉「运行时
#     树无蛇足行」——手工部署再抄歪即起跑前红，不靠人眼）。
#     判据面改指真实写入位（2026-12-24 基面同步批）：上游 v1.0.3 起把 tools/file_tools.py
#     拆进 tools/builtin/files/ 包（write_file_tool 在其 tool.py），旧判据盯已不存在的
#     路径，树越新越恒红。rg 退出码 1 才判绿：0=有命中、2=目录缺席或不可读均红——
#     不用 ! 反转，防 rc=2 被反转成绿的空真放行。
ck "⑮ 运行时树 write_file 无蛇足参数" "test -d '$SR/hermes-agent-src/tools/builtin/files' && { rg -q 'local_config=' '$SR/hermes-agent-src/tools/builtin/files'; [ \"\$?\" = 1 ]; }" "SIM 树 tools/builtin/files/ 下仍有 local_config= 实参，或该目录缺席——删 local_config= 实参行（正本=补丁 613-agent-action-fusion-then-run.patch 无此行；含语义差异：该行默认 persistent=False，lifecycle 内部默认 True，删行即恢复正本语义）。目录缺席=树未部署或版本早于 v1.0.3，属更严重配置错误，必须红"

# ⑯ 代偿清偿门（V8.29 §2.6.5，用户裁定 2026-10-15：代偿在下一轮推演开跑前必须
#     根治后合入 AIStudio 产品能力）。机械执法：读当前锚定轮（var/current-state.env
#     指向的最近一轮）的代偿台账 check-clearance——open 笔存在且未 waive 即红。
#     豁免通道=resolve（对应 PR 落码合入 main，带 commit 锚）或 waive（用户批准理由）。
ck "⑯ 代偿清偿门（上一轮台账 open=0）" "AIPAY_SIM_ROOT='$SR' bash '$HERE/mux/mx-compensation-ledger.sh' check-clearance >/dev/null 2>&1" "上一轮存在未清偿代偿：bash mux/mx-compensation-ledger.sh list open 看明细（list 吃位置参数，--status 形态无效——2026-10-31 清账批订正）；根治合入产品（对应 PR 编号落码）后逐笔 resolve，或经用户批准 waive（带理由）"

# ⑯b 问题单延后清账（run23 收官批；方案 §5.9 清偿门线扩展＝纪律 56 的机械执法面：
#     「prelaunch 断言上轮结构性延后 key 消失」此前只有条款没有检查）。DISP 处置首词
#     =延后的唯一键非零即红——结构性延后须人工带锚回写 DISP 行，或经用户裁定豁免。
ck "⑯b 问题单延后清账（上一轮延后桶=0）" "AIPAY_SIM_ROOT='$SR' bash '$HERE/mux/mx-compensation-ledger.sh' check-issue-clearance >/dev/null 2>&1" "上一轮问题单延后桶非零：bash mux/mx-compensation-ledger.sh check-issue-clearance 列键；逐键人工处置（带 file:line 锚回写 DISP 行=已修，或经用户批准豁免）后方可开跑（纪律 56）"

# ⑱ 报告真值三件套在位（run20 复盘 fix/run20-report-truth-trio：4 件往轮产物冒充
#     交付物+13 件死锚+逐步问题单 27 处空渲染，审计四查全过照放）。判据源
#     report_truth.py 三处共用（生成器渲染/审计器查14/驱动 G3 闸证），守门=模块
#     可编译+三侧符号在位+守门测试绿——「修复只落一边」=下次生成复发（模板↔产物
#     双向同步纪律的真值面落地）。
ck "⑱ 报告真值三件套（判据源+三侧接线+守门测试）" "python3 -m py_compile '$HERE/mux/report_truth.py' && grep -q 'import report_truth' '$HERE/mux/mx-report-gen.py' && grep -q 'report-truth-findings.json' '$HERE/mux/mx-report-audit.py' && grep -q 'repo_branch_runtag' '$HERE/aipay-scenario.sh' && bash '$HERE/tests/report-truth-anchor.test.sh' >/dev/null 2>&1" "报告真值件缺位：report_truth.py 不可编译/生成器未接判据/审计器未读侧柜/驱动未接闸证轮次检查/守门测试红——按 docs/specs/2026-10-16-run20-report-truth-trio.md 接线后重跑"

# ⑲ 产品 IA 版本（生效 studio dist 必须含日常三组+页脚系统设置、阶段页签、
#     全流程推演与检索标记，防 V8.44 前旧 dist 上轮——旧 UI 拍出的帧与方案 §2.5 新锚
#     全部错位。生效面判定与 mx-lib _mx_upstream_studio 同序：product-dist 有 server 目录用之，
#     其次仓内 vendor/hermes-studio/dist，最后回落旧兄弟 upstream dist（2026-12-24 补中间一级：
#     单仓检出的构建产物落 vendor 树，只认旧兄弟会读到升级源缓存里的旧 dist）。
#     本条原挂「纪律 75」，该号在方案 §4.3 缺号，2026-12-24 起不再挂编号。）
ck "⑲ 产品 IA 版本（左栏+阶段页签+全流程推演+检索在生效 dist）" "_d='$SR/product-dist'; [ -d \"\$_d/server\" ] || _d='$HERE/../vendor/hermes-studio/dist'; [ -d \"\$_d/server\" ] || _d='$HERE/../upstream/hermes-studio/dist'; rg -q --glob '!node_modules/**' --glob '!.git/**' 'stage/setup' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'ia2.journey' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'ia-side-nav' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' '五步进度' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' '全流程推演' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'global-search-dialog' \"\$_d\" 2>/dev/null" "生效 dist 不含左侧栏/阶段页签/全流程推演/检索标记——是 V8.44 前旧构建：cd overlay && npm run inject && npm run build 后刷新 SIM 快照（mux/mx-setup.sh 供给），再重跑本检查"

# ⑳ Harness 运行底座编入生效 dist（V8.42）：九层体检/过程质量/恢复判定/执法决策/
#    运行清单/预算六个新端点必须出现在生效构建里——旧 dist 起跑会让证据面整段缺席，
#    报告第 9 章「Harness 运行面」无数据可引。判据与⑲同源：product-dist 优先，回落 vendor dist、再旧兄弟 upstream dist。
ck "⑳ Harness 运行底座编入生效 dist" "_d='$SR/product-dist'; [ -d \"\$_d/server\" ] || _d='$HERE/../vendor/hermes-studio/dist'; [ -d \"\$_d/server\" ] || _d='$HERE/../upstream/hermes-studio/dist'; rg -q --glob '!node_modules/**' --glob '!.git/**' 'nine-layers' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'process-quality' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'resume-plan' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'policy-decisions' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'run-manifests' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'budget-status' \"\$_d\" 2>/dev/null" "生效 dist 不含 Harness 运行底座端点（nine-layers/process-quality/resume-plan/policy-decisions/run-manifests/budget-status）——是旧构建：cd overlay && npm run inject && npm run build 后刷新 SIM 快照（mux/mx-setup.sh 供给），再重跑本检查"

# ㉑ IDE 任务工作区端点编入生效 dist（V8.44）：步 18/25 的任务简报依赖
#     GET /api/ide/task-workspace?task=&board=；旧 dist 会让「任务工作区/任务会话」
#     两块整段缺席，报告图注与操作路径对不上。判据与⑲同源。
ck "㉑ IDE 任务工作区端点编入生效 dist" "_d='$SR/product-dist'; [ -d \"\$_d/server\" ] || _d='$HERE/../vendor/hermes-studio/dist'; [ -d \"\$_d/server\" ] || _d='$HERE/../upstream/hermes-studio/dist'; rg -q --glob '!node_modules/**' --glob '!.git/**' 'task-workspace' \"\$_d\" 2>/dev/null" "生效 dist 不含 /api/ide/task-workspace——是任务工作区批前旧构建：cd overlay && npm run inject && npm run build 后刷新 SIM 快照，再重跑本检查"

# ㉒ 阶段页签与重定向矩阵在位（V8.44）：六阶段页签化后，旧 /app/gov/* 深链必须
#     redirect 到阶段页（书签/通知零断链）；页签注册表缺位会让 ?tab= 全部回落默认签。
#     /app/gov/* 重定向矩阵真身在 stage-attribution.ts（22e98bdef 直接链接阶段归属）；
#     routes.ts 自 92a01abd9 升格后只有嵌套 path 形态，勿再指错文件（2026-11-02 run25 前置实锤）。
ck "㉒ 阶段页签与重定向矩阵在位" "grep -q \"key: 'clearance'\" '$OV/custom/client/ia2/stage-tabs.ts' && grep -q '/app/stage/accept' '$OV/custom/client/ia2/routes.ts' && grep -q '/app/gov/org-assets' '$OV/custom/client/ia2/stage-attribution.ts'" "阶段页签注册表缺 clearance，或 /app/gov/* 重定向矩阵缺位——按 custom/client/ia2/{stage-tabs.ts,stage-attribution.ts,routes.ts} 修复"

# ㉓ 评测接线（V8.45）：评测库/红队/留出库必须隔离到 SIM_ROOT；G4 必须挂评测子门；
#    报告生成器必须消费 eval-summary；驱动必须 source 评测库。任何一环缺席=旧轮
#    评测接线不完整（跑起来会退化成「评测未发起」或污染宿主 home）。
ck "㉓ 评测接线（隔离库+G4 子门+报告消费+技能评估面板/端点）" "grep -q 'mx-eval-lib.sh' '$HERE/aipay-scenario.sh' && grep -q 'EVAL_STORE=' '$HERE/mux/mx-lib.sh' && grep -q 'eval_flow' '$HERE/aipay-scenario.sh' && grep -q 'eval-summary.json' '$HERE/mux/mx-report-gen.py' && grep -q 'skill-grade' '$OV/custom/client/eval/views/EvalView.vue' && grep -q '/skill-grade' '$OV/custom/server/eval/controller.ts' && bash -n '$HERE/mux/mx-eval-lib.sh' && python3 -m py_compile '$HERE/mux/mx-eval-summary.py'" "评测接线不完整：驱动未 source mx-eval-lib / mx-lib 未隔离 EVAL_STORE / G4 未挂 eval_flow / 报告未消费 eval-summary / 技能评估面板或端点缺位 / 脚本语法错——按 specs/2026-10-19-fullflow-v845-eval-integration.md 与 2026-11-02-skill-grader.md 接线"

# ㉔ G6 闸键统一（V8.46）：产品六闸 G6 必须取 retro_done（步 24），不得再取报告步
#    完成键 report_done。口径分裂会让「复盘已过、报告未出」时 G6 灯不亮。
ck "㉔ G6 闸键统一（retro_done@步24）" "grep -q \"id: 'G6', key: 'retro_done', step: 24\" '$OV/custom/client/ia2/views/sim/steps-registry.ts' && ! grep -q \"id: 'G6', key: 'report_done'\" '$OV/custom/client/ia2/views/sim/steps-registry.ts'" "改 custom/client/ia2/views/sim/steps-registry.ts：G6 键=retro_done、步=24，并同步 sim-overview-panel 测试"

# ㉕ 治理结果端点编入生效 dist（V8.46）：评审治理/观测信号/告警/改进实验/发布门/UAT
#    台账六类端点必须在生效构建里——旧 dist 会让证据九整段缺席。
ck "㉕ 治理结果端点编入生效 dist" "_d='$SR/product-dist'; [ -d \"\$_d/server\" ] || _d='$HERE/../vendor/hermes-studio/dist'; [ -d \"\$_d/server\" ] || _d='$HERE/../upstream/hermes-studio/dist'; rg -q --glob '!node_modules/**' --glob '!.git/**' 'release-gate' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'uat-verdict' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'obs-signals' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'obs-alerts' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'reviewgov' \"\$_d\" 2>/dev/null && rg -q --glob '!node_modules/**' --glob '!.git/**' 'workbench' \"\$_d\" 2>/dev/null" "生效 dist 不含治理结果端点：cd overlay && npm run inject && npm run build 后刷新 SIM 快照，再重跑"

# ㉖ 治理结果快照与证据九接线（V8.46）：采集脚本在位+驱动调用+报告消费+审计查16。
ck "㉖ 治理结果快照与证据九接线" "bash -n '$HERE/mux/mx-closure-snapshot.sh' && grep -q 'mx-closure-snapshot.sh' '$HERE/aipay-scenario.sh' && grep -q '证据九：治理结果可反查' '$HERE/mux/mx-report-gen.py' && grep -q '查 16：治理结果证据九' '$HERE/mux/mx-report-audit.py'" "治理结果快照件不齐：检查 mx-closure-snapshot.sh/驱动步24/报告生成器/审计器四处"

# ㉗ 评测处置链与线上证据接线（V8.46）：失败样本→处置单→同卷复评→机械关闭；
#    线上证据回填走 /runs/:id/live-evidence（只回填不采集）。
ck "㉗ 评测处置链与线上证据接线" "grep -q 'eval_remediation_flow' '$HERE/mux/mx-eval-lib.sh' && grep -q 'eval_live_evidence' '$HERE/mux/mx-eval-lib.sh' && grep -q 'remediations.json' '$HERE/mux/mx-report-gen.py'" "评测处置链不齐：mx-eval-lib 缺 remediation/live-evidence 或报告未消费 remediations.json"

# ㉘ G5/UAT append-only 台账写入接线（V8.46）：驱动 G5 收口写 release-gate，UAT 逐条写
#    uat-verdict；报告证据九与审计查16 按台账如实呈现。
ck "㉘ G5/UAT 台账写入接线" "grep -q '/api/hermes/sim/release-gate' '$HERE/aipay-scenario.sh' && grep -q '/api/hermes/sim/uat-verdict' '$HERE/aipay-scenario.sh' && grep -q 'release-gate.jsonl' '$HERE/mux/mx-report-audit.py' && grep -q 'uat-verdicts.jsonl' '$HERE/mux/mx-report-audit.py'" "驱动未接发布门/UAT 台账端点，或审计未查台账"

# ㉙ R18 修正（V8.46）：step23 必须按 delivery 载荷登记（run21 错登 op 致矩阵恒缺）；
#    step13 skill 过程帧无产品拍摄位，已如实登记降级。
ck "㉙ R18 交付灯帧与 skill 降级登记" "grep -q 'deliver --step 23' '$HERE/aipay-scenario.sh' && grep -q 'skill 过程帧采集位未建' '$HERE/aipay-scenario.sh'" "aipay 步23 未改 deliver 登记，或步13 未登记 skill 降级"

# ㉚ 阶段页签 37 与六个治理签（⑥治理 12 签）：页签注册表合计 37（①6/②4/③4/④5/⑤6/⑥12）；
#    方案正本若仍写 29/31 属口径漂移。
ck "㉚ 阶段页签 37（reviewGov/improve/proactivity/posture/secAudit/trust）" "grep -q \"key: 'reviewGov'\" '$OV/custom/client/ia2/stage-tabs.ts' && grep -q \"key: 'improve'\" '$OV/custom/client/ia2/stage-tabs.ts' && grep -q \"key: 'proactivity'\" '$OV/custom/client/ia2/stage-tabs.ts' && grep -q \"key: 'posture'\" '$OV/custom/client/ia2/stage-tabs.ts' && grep -q \"key: 'secAudit'\" '$OV/custom/client/ia2/stage-tabs.ts' && grep -q \"key: 'trust'\" '$OV/custom/client/ia2/stage-tabs.ts' && ! grep -Eq '(29|31) 个页签' '$OV/docs/superpowers/specs/2026-10-05-mux-v8-fullflow-plan.md'" "阶段页签缺治理签，或方案正本仍写 29/31 签"

# ㉛ 烧机收据 digest 绑定（P2 Task 2 收紧：2026-11-02 机制治理批·方案 D 起，但旧判据
#     只查「工具在位且自检可跑」——机制改了、旧 pass 收据照样认账）。新判据三件：
#     ① 工具自检（burn 脚本语法+收据件可编译+机制清单在位）；
#     ② 当前 digest 的最新收据 status=pass（旧 digest 的 pass 不认账、后 fail 覆盖前
#       pass、坏 JSON fail-closed）；
#     ③ coverage 达 archgate（短场景 triage 不算覆盖；dry-run 不落件天然被②拦）。
ck "㉛ 烧机收据（当前 digest 最新 pass+coverage 达 archgate）" \
  "bash -n '$HERE/mux/mx-burn-test.sh' && python3 -I -m py_compile '$HERE/mux/mx-mechanism-receipt.py' && python3 -I '$HERE/mux/mx-mechanism-receipt.py' selfcheck --root '$HERE/..' && python3 -I '$HERE/mux/mx-mechanism-receipt.py' verify-latest --root '$HERE/..' --receipts '$HERE/../.qgate/burn/burn-receipts.jsonl'" \
  "当前机制 digest 无 pass 收据：bash mux/mx-burn-test.sh 真跑一次（smoke..archgate 短场景，约 40 分钟）——机制文件改动后旧 pass 不认账；后 fail 覆盖前 pass 须修复重烧；dry-run 不落件"

# ㉜ runtime-verify 探针（run26 N10 接线 2026-11-03，fail-soft 不计数）：18b 目标运行时
#    验证面的可用性预告——微信开发者工具+automator SDK 缺席只黄字告警不阻断开跑
#    （缺席轮 G3⑦ 前端工程判据走声明态降级；工具在位轮 runtime-proof 产出走 DEV-MP
#    技能纪律 8＝员工 miniprogram-automator 直跑；产品端点 POST /api/hermes/runtime-verify/
#    miniprogram 仅导演（超管）可用，不是员工通道）。
_RTV_CLI="/Applications/wechatwebdevtools.app/Contents/MacOS/cli"
_RTV_HTTP=$(curl -s -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:8802/api/hermes/runtime-verify/health 2>/dev/null || true)
# 端点带鉴权（实测 Unauthorized=面在）：HTTP 401/200 均判「runtime-verify 面在」；
# CLI 文件在位=18b 必要条件（SDK 解析在中央仓 app 目录，devimpl 段核验兜底）。
if [[ -x "$_RTV_CLI" ]] && [[ "$_RTV_HTTP" == "200" || "$_RTV_HTTP" == "401" ]]; then
  echo "  ✅ ㉜ runtime-verify 探针：开发者工具 CLI 在位+产品端点可达（HTTP ${_RTV_HTTP}）——18b 面可用"
else
  echo "  ⚠️ ㉜ runtime-verify 探针（不阻断）：CLI=$([[ -x "$_RTV_CLI" ]] && echo 在位 || echo 缺席)、端点 HTTP=${_RTV_HTTP:-不可达}；本轮 18b 走声明态降级"
fi

# ㉝ 执行单元责任台账接线（2026-11-06 第一增量，spec 2026-11-06-workunit-responsibility-ledger）：
#    四面在位=域判定面（responsibility/lifecycle/judgments/people）+ 治理路由 + 六问端点 +
#    推演接线（mx-workunit-lib.sh 与场景脚本 G1/G2/G5/报告四处调用）。缺任一即拦截——
#    台账件缺席会让六问报表静默回退，run 中途才发现已晚。
ck "㉝ 执行单元责任台账四面在位" \
  "test -f '$OV/custom/server/agentidentity/responsibility.ts' && test -f '$OV/custom/server/agentidentity/lifecycle.ts' && test -f '$OV/custom/server/agentidentity/judgments.ts' && test -f '$OV/custom/server/agentidentity/people.ts' && grep -q \"agent-identity/:id/card\" '$OV/custom/server/governance/governance-controller.ts' && grep -q 'six-questions' '$OV/custom/server/autonomygov/controller.ts' && test -f '$HERE/mux/mx-workunit-lib.sh' && grep -q 'mx-workunit-lib.sh' '$HERE/aipay-scenario.sh' && grep -q 'workunit_six_snapshot' '$HERE/aipay-scenario.sh' && grep -q 'workunit_evidence_html' '$HERE/mux/mx-report-gen.py' && grep -q '查21' '$HERE/mux/mx-report-audit.py'" \
  "责任台账接线不全：域文件/路由/六问端点/推演库/场景调用/报告节/审计查21 至少缺一——署名与六问会静默缺席，修复后再跑"

echo "=== 结果：${PASS} 过 / ${FAIL} 败 ==="
[ "$FAIL" -eq 0 ] && echo "全绿——可开跑（prelaunch 三十七项）" || { echo "有红项——修复后再跑"; exit 1; }
