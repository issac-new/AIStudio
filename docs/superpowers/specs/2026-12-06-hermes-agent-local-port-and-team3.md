# 2026-12-06 宿主独有补丁回植与导出通道漏件修复（hermes-agent v0.23.6）

> 状态：回植段已收口（实测零枚可回植）；team.3 段待后续会话补写。本规格是台账批规格 `2026-12-06-tech-ledger-refresh-studio-v0839.md`「变更」第 2 条预告的回植正本。
> 写给谁看：本仓 AI 会话与后续接手者——判断「宿主独有补丁回植」这一段为什么没有产出 832+ 新补丁、宿主管线当日处于什么状态、导出通道修了什么、哪些宿主内容留在了宿主管线不动。

## 变更

1. **宿主独有补丁回植：实测结论为零枚新补丁，patches/series 未追加 832+ 条目。** 按任务口径重derive：把宿主树 `~/.hermes/hermes-agent` 工作区内容与「仓内 vendor/hermes-agent 基线 v0.23.6（`a6d60eda2a`）＋patches/series 全部 513 条补丁应用后的状态」逐文件 diff（scratch 工作树 `/tmp/release-v1026/port-scratch`，detached 于发版工作树 HEAD `54596ec0c`，state.mjs 全量注入 513/513 零失败）。实测全集与分类见「验证」第 1 条。**路由内（仓内部署路由 216 文件覆盖面）不存在语义级宿主新增内容**：99 个路由内差异文件全部是「仓比宿主新」方向，用三源判别（宿主行 ∉ 注入态 且 ∉ pristine 基线才算真宿主新增行）扫描后仅 10 个文件有「新增行」，且全是 import 位置、异常子句风格、行折叠等非语义差异（`/tmp/release-v1026/studio/novel_lines.txt`）。路由内唯一的实质缺口是 `hermes-skills/coding-delegate/` 两条 manifest 目标（SKILL.md＋zcode-acp-delegate.py），属导出通道漏件，由变更 2 修复承载，不需要内容补丁。若在此处强行产出 832+ 补丁，会把宿主滞后态（如 kanban_db_workspace.py/kanban_swarm.py 的 `workspace_kind` 旧默认 `"worktree"`，仓内 824 已明确撤销）回灌进仓，构成回归，故不产。
2. **导出脚本漏件修复（`scripts/deploy-agent-runtime.mjs`）**：`--export-host-patch` 通道拼合覆盖面后用 `git add -A` 收编改动，上游 `.gitignore:48` 的 `hermes-*/` 规则把未跟踪的 `hermes-skills/coding-delegate/` 两条 manifest 目标挡在暂存外，`diff --cached` 出的载体补丁静默丢件（实测宿主树有此二文件而 2026-12-03 现役载体 `rederived-20261203/hermes-aistudio-agent-overlay.patch` 无创建面，仅 739 的路径引用代码）。修法＝C 阶段 `add -A` 之后对 deployMap 全部目标逐条 `git add -f -- <dest>`（只加本批部署目标，不扩成全树 `-f`；已入 H0 树的目标为 no-op 幂等）。上游 HEAD 对 `hermes-*/`、`examples/` 等被忽略路径零跟踪文件（`git ls-files` 实测 0 条），`-f` 无误收风险；宿主管线 42 枚活跃补丁无一创建 `hermes-skills` 文件，洁净室验证无撞件风险。
3. **宿主管线当日状态登记（不属本批处置，如实入档）**：宿主 `apply-source-patches.sh` 于 2026-12-06 01:26–01:27 跑的那一轮里，`hermes-gateway-followup-dreaming-deferred.patch` 与载体 `rederived-20261203/hermes-aistudio-agent-overlay.patch` 双双 CONFLICT 未落（日志 `~/.hermes/logs/apply-source-patches.log` 341104/341192/341307 行），`STAMP-SKIPPED (conflicts present)`。后果：宿主树缺失 82 个仓侧文件（66 个载体创建件＋16 个 dreaming 族文件，`/tmp/release-v1026/studio/host_diff.json` repoOnly 面），manifest 通道 72 目标中 60 个宿主缺失或与模板不一致（其中 27 缺席均与载体 CONFLICT 同源）。该状态由宿主管线自行收口（重放载体补丁），本批铁律只读宿主、不动。
4. **新发现：宿主 HEAD 漂移撞停导出通道（fail-closed，未处置，须后续会话/宿主管线收口）**。宿主 HEAD `bf33dc5d125`（今日 01:06 lint 提交）把仓内补丁 741 的创建件 `tests/hermes_skills/test_zcode_acp_delegate.py` 收编为宿主已跟踪文件，导出通道 aiDir（宿主 HEAD archive 展开）再回放仓内 series 时 741 创建面撞 `already exists in working directory`，`--export-host-patch` 全程 fail-closed 退出 1（实测日志 `/tmp/release-v1026/studio/export_dryrun.log`）。同批收编的 10 个 studio-skills 脚本无仓内补丁创建面（grep 证实），**741 的这个测试文件是唯一撞件**；两侧内容仅 1 行差＝unused 变量改 `_`（lint 修正，零语义；仓内 runtime/ 模板同位置仍是旧写法）。可选收口：把 741（含 runtime 模板镜像）对齐宿主已提交版即可解锁导出通道，属补丁重推导工作，本段不动。此阻断只影响导出通道（仓内 vendor 基线 `a6d60eda2a` 无此文件，741 在仓内注入链不受影响）。
5. **新发现：仓内 788 与宿主 dreaming 补丁所有权相争（洁净室复现宿主 CONFLICT 机制，未处置）**。受控导出的洁净室反向校验失败在 `hermes-gateway-followup-dreaming-deferred.patch`（宿主 SPECS 第 31 条）：载体携带的仓内 788 内容改写了该补丁的创建件 `agent/memory_dreaming.py` 与 `tests/agent/test_memory_dreaming.py`（实测宿主版 181 行、仓 788 版 240 行，仓侧多出 2026-12-05 N38-19 失败退避章），导致宿主管线对该补丁的幂等反向校验恒失败→重放恒 CONFLICT——这正是当日 01:26 宿主管线 dreaming CONFLICT 的机制性解释（此前每轮 CONFLICT 并非树漂移偶发）。收口方向＝宿主管线把 dreaming 补丁退役/刷新为载体承载，或导出器对「仓新于宿主同名补丁」的创建件做出让位策略；属补丁重推导工作，本段不动。
6. **team.3 段**：本规格文件名含 team3，该部分（teams profile 与工具面的宿主同步）不在本会话任务内，留待后续会话在本文件续写。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 路由内零枚回植，不产 832+ 内容补丁 | 三源判别实测：路由内 99 差异文件全部仓新；10 个文件的非语义「新增行」逐行核对无热修语义；路由内唯一实质缺口（coding-delegate 两条）由导出修复承载 | 照预期产出 30 文件补丁（否决：实测无内容可植，硬凑＝把宿主滞后态回灌仓内，违反「不拼凑」红线；典型反例 kanban_swarm/kanban_db_workspace 的 `worktree` 旧默认，仓内 824 已撤销） |
| D2 | 导出修复取「deployMap 目标逐条 `add -f`」而非全树 `-f` 或改 pathspec 收集 | 最小改动；上游被忽略路径零跟踪文件（实测），只加部署目标无误收；与脚本既有 runGit 风格一致 | 全树 `add -A -f`（否决：会把 H0 抽取自 tarball 的全部上游忽略路径文件收进暂存，污染载体 diff）；给收集循环换 `git ls-files -o` 类收集（否决：改动面大，且 H0 段同样问题只需目标级修） |
| D3 | 更新流程家族 4 补丁、路由外 36 差异文件、有主宿主独有模块 10 个、无主技能包内容全部不动 | 任务边界「留在宿主管线」；宿主 SPECS 是部署层单一事实源（宿主登记脚本 2026-12-03 注记），仓内回植只收「宿主热修移植」语义 | 把 studio-skills/skills 无主包一并回植（否决：路由外＋无认领，且与 team.3 段职责相邻，留后续会话裁决） |
| D4 | 与预期 30/16/4 的数字差以实测为准入档 | 任务口径允许；预期数字不可复现的直接原因＝当日 01:26 宿主 update 把载体与 dreaming 两补丁打进 CONFLICT，宿主树退到载体前状态，路由内差异被仓新增量淹没 | 沿用预期数字（否决：与本轮全部实测输出矛盾，见「验证」第 1 条） |

## 验证

1. **宿主独有文件全集与分类（2026-12-06 实测，工具 `/tmp/release-v1026/studio/host_diff.py`，结果 `host_diff.json`）**：
   - 宿主侧扫描 73294 文件（排除 .git/.write-lock/venv/node_modules/__pycache__/.pytest_cache 等），注入态 28500 文件；逐文件 blake2b 内容比对。
   - **hostOnly 44876**：其中 44769 为构建/运行垃圾（.worktrees 18607、.venv 10036、apps 构建产物 7137、.hermes-runtime 2107、.venv.bak-* 6453、web_dist/fonts/字体图片、`*.bak.<millis>` 看门狗备份等）；内容文件 107 个，细分：路由内 3（coding-delegate 两条 manifest 目标＝导出修复承载；`agent/action_gate.py`＝仓内 runtime/ 模板承载、经 manifest 送达，非宿主独有）；宿主补丁有主 10（`agent/context_compressor_retry.py`、`pm/verdict_builds.py`、`tools/tool_schema_gate.py`、`tools/skill_contract_bridge.py`、`tests/agent/test_api_mode_ladder_route_declared.py`、`tests/agent/test_provider_wire_agent_identity.py`、`tests/fixtures/outcome/decision-vectors.json`、`tests/pm/test_member_replay_excludes_legacy_venv.py`、`tests/pm/test_plugin_trials_leave_no_generation.py`、`tests/test_apply_subprocess_home_env_override.py`）；与仓内等价 2（`tests/test_handoff_normalize.py` 与仓 823 的 `tests/hermes_cli/test_handoff_normalize.py` 内容逐字节相同、仅路径不同；`tests/tools/test_subagent_source_marks.py` 为仓内 `tests/agent/subagents/test_subagent_source_marks.py` 换址前旧版）；无主散件 92（skills 13＋studio-skills 78＋1 个 `.injected.<millis>` 看门狗伪迹）。
   - **diffFiles 135**：路由内 99——全部仓新方向（载体 CONFLICT 滞后噪声＋仓侧 deliberate 演进如 755 的 `_FD_USAGE_CACHE_SECONDS` 0.25→30.0）；路由外 36——其中更新流程家族 8 文件（恰好 4 枚宿主补丁：fleet-foreign-unmapped/stash-idempotent-restore/tests-retarget-neutralize/tree-quiesce-hook）、其余宿主补丁独占 28 文件。
   - **repoOnly 82**：66 个载体创建件＋16 个 dreaming 族，宿主缺失原因＝变更 3 的 CONFLICT。
   - 对照预期 30/16/4：更新流程家族「4 枚」按补丁计实测吻合（4 补丁 8 文件）；「路由外 16」与实测 36 差 20——预期口径疑按「纯宿主新增」diffFiles（实测恰 16 个）计，未含混合方向文件；「路由内 30」在今日宿主状态下不可复现，路由内可回植语义内容实测为零（判据见 D1）。预期数字产生时的宿主树态无从复核（宿主无 stash、update 备份引用止于 10-10），按任务约定以实测为准。
2. **导出通道修复验证（三段）**：①对真实宿主 HEAD 的影子干跑被变更 4 的 741 撞件阻断（`export_dryrun.log`，fail-closed 如设计）；②对受控仿真宿主仓 `/tmp/release-v1026/host-sim`（v0.23.6 纯净树 `a6d60eda2a` 内容，只读宿主 archive 造出）跑到收集步：H0 40 补丁干净落位、仓内 agent 面 122 补丁重放零失败、`diff H0->C: 183 files`；洁净室反向校验撞变更 5 的 dreaming 相争 fail-closed（`export_dryrun2.log`）；③仿真 specs（`/tmp/release-v1026/patchsim`，仅 SIM-OFF 注释掉 dreaming 一条、补丁文件全为只读符号链接）跑通全程：洁净室 `40/40 FORWARD + REVERSE OK`，`--write --out /tmp/release-v1026/studio/carrier_dryrun.patch` 仅落 /tmp（199 文件、1,288,131 字节），载体文本第 6588/6624 行实证 `hermes-skills/coding-delegate/` 两条 `new file mode` 创建面入补丁（`export_dryrun3.log`）。机制正反对照（`/tmp/release-v1026/port-build/tree`，自带上游 `.gitignore`）：复制两条目标后 `git add -A` 暂存区为空（复现丢件），`git add -f -- <dest>` 后两条全入暂存（修复行为）。未设 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE`，全程无宿主写入。
3. **series 全量重放零失败（干净临时树）**：state.mjs 对 scratch 两 vendor 树 reset→pristine 后按 series 逐枚真实应用，`applied=513 failed=0 partial=0`（首轮 `/tmp/release-v1026/port-inject.log`，终态复跑 `/tmp/release-v1026/studio/final_seq_apply.log`）。本批未新增补丁，该结果同时证明 series 终态（含 831）在净基线上逐枚可应用。
4. **宿主只读声明**：本段对宿主的全部操作＝`git status/ls-files/show/archive/log/stash list/for-each-ref` 只读查询与文件读取；未写宿主任何路径、未跑宿主脚本、未重启服务。导出干跑的临时产物在 `/tmp` mkdtemp 内由脚本 finally 自清。

## 设计文档影响

DESIGN_SYNC: touched——`vendor/VENDOR.md` 无基线变更（hermes-agent 维持 v0.23.6，本批不动 vendor）；补丁总数不变（series 止于 831），台账批规格 `2026-12-06-tech-ledger-refresh-studio-v0839.md`「变更」第 2 条对本文件的预告由本文件兑现。导出通道行为变更（coding-delegate 入载体）属 `scripts/deploy-agent-runtime.mjs` 头注既有职责描述范围，规格 2026-12-03-host-single-carrier-overlay-patch 的单载体机制不变；该规格无需回改。

## N39 挂账（宿主侧收口项，全部待批——裁决「不碰宿主」边界内只登记不动手）

- **N39-1 导出通道解锁：补丁 741 对齐宿主已提交版。** 宿主 HEAD 2026-12-06T01:06 lint 提交把 741 的创建件 `tests/hermes_skills/test_zcode_acp_delegate.py` 收编为已跟踪文件（两侧仅 1 行 lint 差：unused 变量改 `_`，零语义），`--export-host-patch` 在 ai 重放步撞 `already exists` fail-closed；已证唯一撞件。收口＝把 741（含 runtime 模板）重推导对齐宿主已提交版。验收＝真实宿主 HEAD 上 `--export-host-patch` 干跑全链通、洁净室 40/40＋coding-delegate 两条入载体。
- **N39-2 788↔宿主 dreaming 补丁所有权收口。** 仓 788（240 行，含 12-05 N38-19 失败退避章）与宿主 dreaming 补丁（181 行）改写同一创建件，洁净室复现：载体应用后宿主 dreaming 补丁幂等反向校验恒败→重放恒 CONFLICT。收口方向＝宿主退役/刷新 dreaming 补丁（采纳 788 为正本）或导出器让位策略；须宿主管线会话或用户裁决。
- **N39-3 宿主管线当日 CONFLICT 自收口。** 01:26–01:27 一轮回放里 `hermes-gateway-followup-dreaming-deferred` 与载体 `hermes-aistudio-agent-overlay` 双双 CONFLICT 未落（apply-source-patches 日志 341104/341192/341307 行）；宿主树现缺失 82 个仓侧文件（66 载体创建件＋16 dreaming 族）、manifest 72 目标中 60 个缺失或漂移。与 N39-2 同根，收口后按宿主管线常规验收（42 补丁 PRESENT 反查）。
