# 2026-11-29 调研卡补派与增量调研收口

> 状态：进行中（实施与核验结果随后回填）。依据用户指令「一起，完成所有」，针对上一轮交付说明里的三项遗留：OpenExecutive 与 pi-harness 一并派增量调研卡；全部增量调研卡跑完后完成收口；上一批规格补任务卡段落。

## 变更

1. **补派 2 张 delta 调研卡**：OpenExecutive（11-22 报告头 e22e9b23 → v0.8.0，44 提交；v0.8.0 之后到 main 另有 39 提交）、pi-harness（v1.5.0 → v1.7.0，1659 提交）。程序正本是 `team/skills/devops/delta-research-dispatch/SKILL.md`，字段与既往卡 t_70aec5c4 一致：swarm 看板、执行人 worker-researcher、落盘路径 `~/.hermes/shared/research/<组件>-delta-20261129/REPORT.md`。
2. **收口全部 10 张卡**：按程序第 6、7 步逐卡独立核验四件——报告存在且超过 100 行、头部含 compare 接口的精确提交总数、三档吸收建议节存在、基线过期结论清单引用了真实基线报告的节编号。核验通过的，台账对应行改「delta 已完成」并把判级降为 🟡（吸收决策期）；报告对台账的勘误（仓库名混记、封顶近似、基线日期错）回写台账勘误节。核验不过的卡不写「已完成」，如实记为未收口。
3. **吸收闭环**：报告的「必吸收」项按落点分三类处置（程序第 8 步）。仓内有正本的落点（`team/skills/devops/` 的技能、仓内规格文档）由本会话直接落，先改正本、宿主副本等安装通道（仓规第 15 条对 hermes 智能体团队对象的要求）；只在宿主的落点按落点域派卡，卡面逐项抄报告原节与 sha 锚点，验收用冻结的 grep 关键词；落点技能已归档的记档待定，交用户裁决。没有必吸收项的以结论性收口，不硬造吸收卡。
4. **上一批规格补任务卡七项**：`2026-11-29-tech-ledger-latest-compat.md` 提交时钩子给出的警告级提示在本批清偿。
5. **环境事实与应对**：派卡后主机负载在 29–36（10 核，网关「敌对负载」线为 20），模型供应商同时报账户级限速（错误码 1302）。worker 的表现为限速重排队（不计失败）与「属主无响应」崩溃（计失败，两次后被置为 blocked）。本批不改动主机与 fleet 配置，只约束自己的足迹：自有卡并发压到 2 张以内，卡在跑期间不跑重型回归，用自终止的后台守护按完成情况逐张放卡。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | OpenExecutive、pi-harness 补派 | 用户明示「一起」 | 维持只派 9 条候选（否决：用户已把这两条纳入） |
| D2 | 自有卡并发上限 2，不改 dispatcher 与 profile 配置 | 限速与主机负载是外部容量，不在整改范围；只调自己的足迹 | 调低 worker-researcher 的并行位（否决：动宿主配置，波及别的会话） |
| D3 | 收口标准不降：四件核验逐卡执行，不过不记完成 | 程序第 6 步；「宣告不等于生效」 | 以卡状态 done 代替核验（否决：done 只说明 worker 自报完成） |
| D4 | 必吸收项按落点分三类：仓内正本直接落、宿主侧派卡、落点已归档记档待定 | 仓规第 15 条要求 hermes 团队对象先改仓内 `team/` 正本；仓内改动受门禁与审查约束，增补文本由报告给出、每处一到十行。宿主中央库技能有跨 profile 写入路由，交给对应执行人 | 一律派卡（否决：仓内正本的改动也要再走一遍任务卡登记与归还，绕远）；本会话直接改宿主中央库（否决：绕过 profile 路由）；给归档技能打补丁（否决：归档是否复活不归本批裁） |

## 任务卡七项

### 业务完成条件

两张补派卡建成并进入调度；10 张卡全部到达终态（done，或经三次重放后仍 blocked 并如实记档）；每张 done 的卡完成四件核验；台账对应行按核验结果改写；必吸收项（若有）已派吸收卡；上一批规格的任务卡警告清偿；本批改动按仓规第 14 条登记任务卡后推送并归还他人登记。

### 输入与来源

- 程序正本：`team/skills/devops/delta-research-dispatch/SKILL.md`；上游实测方法：`team/skills/devops/tech-component-ledger-refresh-orch/SKILL.md`。
- 基线报告：OpenExecutive `~/.hermes/shared/research/openexec-delta-20261122/REPORT.md`；pi-harness 外置盘 `/Volumes/nvme2230/lab/hermes-docker-sandbox/workspace/research/` 下的 pi-deep-dive.md、pi-fusion-blue-team-review.md、hermes-pi-fusion-plan.md。
- 看板：`hermes kanban --board swarm`（卡号见 `2026-11-29-tech-ledger-latest-compat.md` 与本规格「验证」一节）。
- 用户指令：2026-11-29「一起，完成所有」。

### 工作流边界

只读调研与台账文档回写；不改 `custom/`、`patches/`、`runtime/`、`skills/swarm-yuan/` 的源码与脚本；不动主机与 fleet 配置；吸收工作另派卡，不在本批实施。推送遵守仓规第 14 条（单槽位登记与归还）。

### 工具与副作用

`hermes kanban`（建卡、看状态、unblock、放卡）、`gh api`（核验时复跑 compare 取精确提交数）、git 与仓内既有推送流程。副作用：看板新增 2 张卡与若干吸收卡；`~/.hermes/shared/research/` 下新增报告目录（worker 写）；本会话的后台守护只对本批卡号执行 unblock，终态或超时即退出。

### 结果与证据

台账对应行与判级汇总、每张卡的核验记录（写入本规格「验证」一节）、看板卡号与状态、报告路径与行数、推送提交号。

### 异常与恢复

卡被限速重排队：等待，不干预。卡因「属主无响应」被置 blocked：由后台守护在上次放卡 10 分钟后重放，最多三次；三次仍 blocked 的记为未收口并写明原因。主机负载持续高于 20：不追加放卡，等待回落。磁盘可用低于 3GB：停止一切写入性操作并报告。推送被范围门拦下：按仓规第 14 条登记本批任务卡，不走 waive 或 `--no-verify`。

### 验收反例

- 卡状态为 done 但报告不足 100 行、或头部没有精确提交总数——判核验不过，不得把台账行写成「delta 已完成」。
- 基线过期清单引用的节编号在基线报告里不存在——判核验不过。
- 报告有必吸收项但没有派吸收卡、也没有写明不派的理由——判吸收闭环未完成。
- 后台守护在全部卡到终态后仍在运行——判守护未自终止，须手动停止。
- 为了让卡跑完而调高 fleet 并行位、或在卡运行期间跑全量回归——违反 D2 与「工作流边界」。

## 验证

以下为实测回填（2026-11-29）：

1. **第一批 5 张卡**：t_ffc87059（addyosmani/agent-skills）、t_1b159ce7（Sage）、t_1febe051（os-taxonomy）、t_343d7f92（DeepInfer）、t_adaaf5b3（element-web）均 done。四件核验逐卡通过——报告 208／174／216／203／180 行；头部提交数与 compare 复跑值一致（Sage 的 main 头在派卡后由 64 走到 65，报告两个值都写了）；三档建议节齐；基线过期清单引用的节经人工对照真实存在（脚本的 D 项对三张报了假阴性，原因是报告内部的交叉引用与中文节号，人工复核后通过）。DeepInfer 卡附带产出 `VERDICT.md`，「调研未收口」欠账清偿。
2. **仓内正本落地**：`docs/superpowers/specs/2026-10-31-rsi-improvement-plan.md` 第六节（Sage 四项外部锚，SPEC_REBIND 授权修订）；`security-tool-acceptance-testing` 1.2.0→1.3.0（配方六：报告形态门）；`cot-leakage-audit` 1.0.0→1.0.1（坑 5）；`fleet-artifact-sync` 1.0.0→1.1.0（铁律 6 与验收清单第 7 项）。三个技能的 frontmatter 解析通过；团队包测试 `python3.14 -m pytest team/tests` 32 过。
3. **宿主侧吸收卡**：t_d4effed4（k12edu 看板，执行人 orchestrator，os-taxonomy 数据面刷新 A1–A7）；t_d70ec25a（swarm 看板，执行人 worker-researcher，skill-packaging 第四查与 style-charter 生成标记）。完成状态与独立验收：ABSORB_CARDS_STATUS
4. **记档待定**：DeepInfer 必吸收 5 项的落点技能已归档；五份报告的可选项共 17 条。入账情况：ABSORB_LEDGER_STATUS
5. **环境与值守**：主机负载一度 29–36（10 核），叠加模型账户级限速（错误码 1302）。第一批卡累计多次限速重排队，3 张因「属主无响应」耗尽重试被置 blocked，负载回落到 12–16 后重放；worker 沙箱读不了外置盘（三通道 EPERM），已给两张基线在外置盘的卡补兜底评论。放卡守护是自终止脚本（全部终态或满 50 分钟退出），第一次随会话中断退出，13:58 重启。
6. **ARL-Next（第二批第一张，卡 t_07fd0511）**：报告 190 行，四件核验通过（D 项的「§7」是报告内部交叉引用，人工复核通过）。报告定出移植基线是上游 v1.3.0（4cd25ee3），wih 目录基线→v1.5.2 共 4 提交，解析器、去重、排除规则三个面语义零变化。必吸收 2 项落仓内正本 `team/skills/hack-team/wih-secret-hunter/scripts/wih_engine.py`：内置四规则补齐（源 v1.5.2 rule_engine.py:60-138、374）与会话恒不信任环境（源 hunter.py:87）。先写测试再实现：`team/tests/test_wih_engine_builtin.py` 5 例，实现前 3 败 2 过，实现后全过；团队包测试 37 过；默认规则文件下新旧引擎对 300 个样本文本输出零差异；端到端用本机临时页面打开 ip 规则跑 `--sites`，产出 1.2.3.4 与 10.20.30.40 两条 ip 记录，形似地址 192.168.1.256 未误报。可选 2 项（静态 API 接口候选提取、同源可达性探测）记档待定，后者会把工具从只读变成有限主动发包，须用户裁决。宿主安装副本的双写在合并后执行并核对 md5。
7. **第二批其余与推送**：CLOSEOUT_WAVE2_PLACEHOLDER

## 设计文档影响

DESIGN_SYNC: none —— 只动技术组件台账（调研线的事实源）、swarm-yuan 的研究档与规格文档，不改产品设计；`config/mechanism-budget.json` 的四类别（门、脚本、账本、npm 脚本）均无增减。
