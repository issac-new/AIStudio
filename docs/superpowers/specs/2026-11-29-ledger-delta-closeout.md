# 2026-11-29 调研卡补派与增量调研收口

> 状态：已收口（10/10，pi-harness 报告 2026-11-29 15:08 落盘、15:10 卡终态；推送状态见验证第 12 条）。
> 吸收总账：L027
> 依据用户指令「一起，完成所有」，针对上一轮交付说明里的三项遗留：OpenExecutive 与 pi-harness 一并派增量调研卡；全部增量调研卡跑完后完成收口；上一批规格补任务卡段落。

## 变更

1. **补派 2 张 delta 调研卡**：OpenExecutive（11-22 报告头 e22e9b23 → v0.8.0，44 提交；v0.8.0 之后到 main 另有 39 提交）、pi-harness（v1.5.0 → v1.7.0，1659 提交）。程序正本是 `team/skills/devops/delta-research-dispatch/SKILL.md`，字段与既往卡 t_70aec5c4 一致：swarm 看板、执行人 worker-researcher、落盘路径 `~/.hermes/shared/research/<组件>-delta-20261129/REPORT.md`。
2. **收口全部 10 张卡**：按程序第 6、7 步逐卡独立核验四件——报告存在且超过 100 行、头部含 compare 接口的精确提交总数、三档吸收建议节存在、基线过期结论清单引用了真实基线报告的节编号。核验通过的，台账对应行改「delta 已完成」并把判级降为 🟡（吸收决策期）；报告对台账的勘误（仓库名混记、封顶近似、基线日期错）回写台账勘误节。核验不过的卡不写「已完成」，如实记为未收口。
3. **吸收闭环**：报告的「必吸收」项按落点分三类处置（程序第 8 步）。仓内有正本的落点（`team/skills/devops/` 的技能、仓内规格文档）由本会话直接落，先改正本、宿主副本等安装通道（仓规第 15 条对 hermes 智能体团队对象的要求）；只在宿主的落点按落点域派卡，卡面逐项抄报告原节与 sha 锚点，验收用冻结的 grep 关键词；落点技能已归档的记档待定，交用户裁决。没有必吸收项的以结论性收口，不硬造吸收卡。
4. **上一批规格补任务卡七项**：`2026-11-29-tech-ledger-latest-compat.md` 提交时钩子给出的警告级提示在本批清偿。
5. **环境事实与应对**：派卡后主机负载在 29–36（10 核，网关「敌对负载」线为 20），模型供应商同时报账户级限速（错误码 1302）。worker 的表现为限速重排队（不计失败）与「属主无响应」崩溃（计失败，两次后被置为 blocked）。本批不改动主机与 fleet 配置，只约束自己的足迹：自有卡并发压到 2 张以内，卡在跑期间不跑重型回归，用自终止的后台守护按完成情况逐张放卡。
6. **第二批的仓内正本落地**（用户令「完成所有」，按决策 D4 的第一类处置）：
   - ARL-Next 必吸收 2 项：`team/skills/hack-team/wih-secret-hunter/scripts/wih_engine.py` 同步上游 v1.5.2 的 wih 差量（内置四规则补齐、会话恒不信任环境代理），测试 `team/tests/test_wih_engine_builtin.py`。
   - SkillOpt 必吸收 6 项：机制级 3 项落 `docs/superpowers/specs/2026-10-31-rsi-improvement-plan.md` 第七节作外部锚；密钥后缀脱敏补进 CLI 契约库的两份实现（`scripts/lib/cli-contract.mjs`、`simharness/mux/mx_cli_contract.py`）并在 `custom/__tests__/cli-contract.test.ts` 增守门；另两小件记档待定（决策 D5）。
   - OpenExecutive 必吸收 4 项：`ccswitch-codex-provider-management` 1.0.0→1.1.0（凭证卫生判据六条）、`devops-worker/claim-check` 1.2.0→1.3.0（第 5 层）、`worker-completion-independence-verification` 1.11.1→1.12.0（回看评级）、`cybernetics-dual-lens` 1.4.0→1.5.0（判例节四）。
   - pi-harness 必吸收 3 项：`team/profiles/_shared/02-org-orchestration/permission-semantics.md` 与 `team/profiles/_shared/defensive-patterns.md` 两个新文件、`kanban-crash-recovery` 1.0.0→1.1.0（归档不变量）；`shared-rules-reference.md` 索引同步登记；邀请链接五件套（N2）落点只在宿主 k12edu 技能，派卡 t_1fd54a71。
   - **正本回灌**：上一轮（11-22）吸收卡 t_474098c7 把五个技能直接改在宿主，仓内 `team/` 正本没有跟上（仓 1.0.0／宿主 1.2.0 等）。本批先把宿主版本复制回仓内正本再落新内容（决策 D6）。
7. **吸收总账**：加轮次行 L027，记档待定项自 P036 起逐条入表二（决策 D8）。
8. **宿主侧吸收的独立验收**：k12edu 吸收卡 t_d4effed4（os-taxonomy 数据面刷新）按七项验收条件在磁盘复跑，结果见「验证」第 7 条。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | OpenExecutive、pi-harness 补派 | 用户明示「一起」 | 维持只派 9 条候选（否决：用户已把这两条纳入） |
| D2 | 自有卡并发上限 2，不改 dispatcher 与 profile 配置 | 限速与主机负载是外部容量，不在整改范围；只调自己的足迹 | 调低 worker-researcher 的并行位（否决：动宿主配置，波及别的会话） |
| D3 | 收口标准不降：四件核验逐卡执行，不过不记完成 | 程序第 6 步；「宣告不等于生效」 | 以卡状态 done 代替核验（否决：done 只说明 worker 自报完成） |
| D4 | 必吸收项按落点分三类：仓内正本直接落、宿主侧派卡、落点已归档记档待定 | 仓规第 15 条要求 hermes 团队对象先改仓内 `team/` 正本；仓内改动受门禁与审查约束，增补文本由报告给出、每处一到十行。宿主中央库技能有跨 profile 写入路由，交给对应执行人 | 一律派卡（否决：仓内正本的改动也要再走一遍任务卡登记与归还，绕远）；本会话直接改宿主中央库（否决：绕过 profile 路由）；给归档技能打补丁（否决：归档是否复活不归本批裁） |
| D5 | SkillOpt 三小件分别处置：密钥后缀脱敏落 CLI 契约库；取首个可解码 JSON、反馈整词匹配记档待定 | 脱敏是实测坐实的真缺口（`github_token` 等四个后缀式键名原样输出），仓内纯库函数，两份实现同步改并带对账测试；JSON 解析只有一处近似等效（`runtime/hermes_cli/goals.py:824-846`），差别在首段截断的边角，改它要动宿主运行时部署；反馈整词匹配在本仓代码里没有对应通道 | 三小件合并派一张尾批卡（否决：执行人仍要自己找落点，且主机负载 100 以上时派卡只会被限速）；改 `runtime/` 的 JSON 解析（否决：超出本批对宿主运行时的触碰范围） |
| D6 | 仓内正本落后宿主时，先回灌再落新内容 | 仓规第 15 条「先改正本」；若把新内容落在旧正本上，仓与宿主会变成两份互相缺失的版本 | 只派卡落宿主（否决：继续加深漂移）；直接用仓内旧版覆盖宿主（否决：会抹掉 11-09 到 11-22 四轮已生效的追加节） |
| D7 | `team/shared/decision-tiers.yaml` 不直接改，记档待定 | 文件头写明只由 platform 域 profile 以提案修改；理由冲突消解属于分层规则的产品行为，不是文档增补 | 本会话直接增补（否决：越过维护方与提案制） |
| D8 | 吸收总账轮次编号用 L027，跳过 L026；待定项自 P036 起 | 并行推进的 sim-guard 吸收批先已预定 L026 与 P030–P035，两批同时写一本账，留号防撞；守门只查编号在表一、不查连续 | 用 L026（否决：与并行批撞号） |

## 任务卡七项

### 业务完成条件

两张补派卡建成并进入调度；10 张卡全部到达终态（done，或经三次重放后仍 blocked 并如实记档）；每张 done 的卡完成四件核验；台账对应行按核验结果改写；必吸收项（若有）已派吸收卡；上一批规格的任务卡警告清偿；本批改动按仓规第 14 条登记任务卡后推送并归还他人登记。

### 输入与来源

- 程序正本：`team/skills/devops/delta-research-dispatch/SKILL.md`；上游实测方法：`team/skills/devops/tech-component-ledger-refresh-orch/SKILL.md`。
- 基线报告：OpenExecutive `~/.hermes/shared/research/openexec-delta-20261122/REPORT.md`；pi-harness 外置盘 `/Volumes/nvme2230/lab/hermes-docker-sandbox/workspace/research/` 下的 pi-deep-dive.md、pi-fusion-blue-team-review.md、hermes-pi-fusion-plan.md。
- 看板：`hermes kanban --board swarm`（卡号见 `2026-11-29-tech-ledger-latest-compat.md` 与本规格「验证」一节）。
- 用户指令：2026-11-29「一起，完成所有」。

### 工作流边界

原定「只读调研与台账文档回写」，实际范围按决策 D4 扩到仓内正本的必吸收落地：`team/skills/` 下的技能文本与 wih 引擎脚本、CLI 契约库两份实现（`scripts/lib/cli-contract.mjs`、`simharness/mux/mx_cli_contract.py`）及其测试文件 `custom/__tests__/cli-contract.test.ts`、仓内规格文档、两本账。`custom/` 只动了这一个测试文件，未改 `custom/` 源码；不改 `patches/`、`runtime/`、`vendor/`、`skills/swarm-yuan/`；不动主机与 fleet 配置；只在宿主的落点（os-taxonomy 数据面、skill-packaging）派卡。推送遵守仓规第 14 条（单槽位登记与归还）。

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
2. **仓内正本落地**：`docs/superpowers/specs/2026-10-31-rsi-improvement-plan.md` 第六节（Sage 四项外部锚，SPEC_REBIND 授权修订）；`security-tool-acceptance-testing` 1.2.0→1.3.0（报告形态门；推送后发现宿主 v1.3.0/v1.4.0 独立增量未回灌，正本合并改配方八、版本 1.5.0）；`cot-leakage-audit` 1.0.0→1.0.1（坑 5）；`fleet-artifact-sync` 1.0.0→1.1.0（铁律 6 与验收清单第 7 项）。三个技能的 frontmatter 解析通过；团队包测试 `python3.14 -m pytest team/tests` 32 过。
3. **宿主侧吸收卡**：t_d4effed4（k12edu 看板，执行人 orchestrator，os-taxonomy 数据面刷新 A1–A7）；t_d70ec25a（swarm 看板，执行人 worker-researcher，skill-packaging 第四查与 style-charter 生成标记）。完成状态与独立验收：t_d70ec25a 已 done，编排侧按冻结四项独立复跑全过（grep 各 1、三个技能版本 1.0.0→1.1.0、上游锚行带 sha 3ed9f696、frontmatter 可解析），验收表已留言到卡上；t_d4effed4 状态见第 7 条。
4. **记档待定**：DeepInfer 必吸收 5 项的落点技能已归档；五份报告的可选项共 17 条。入账情况：吸收总账 `team/shared/research/absorption-ledger.md` 加轮次行 L027，表二自 P036 起逐条入账，守门 `custom/__tests__/absorption-ledger.test.ts` 14 项全过。10 张卡全部收口后，L027 的裁决计数是 吸收 27／收缩吸收 0／等效印证 1／记档待定 50／不吸收 53，成色 语义 17／机制 7／效力 3，默认行为变更有。
5. **环境与值守**：主机负载一度 29–36（10 核），叠加模型账户级限速（错误码 1302）。第一批卡累计多次限速重排队，3 张因「属主无响应」耗尽重试被置 blocked，负载回落到 12–16 后重放；worker 沙箱读不了外置盘（三通道 EPERM），已给两张基线在外置盘的卡补兜底评论。放卡守护是自终止脚本（全部终态或满 50 分钟退出），第一次随会话中断退出，13:58 重启。
6. **ARL-Next（第二批第一张，卡 t_07fd0511）**：报告 190 行，四件核验通过（D 项的「§7」是报告内部交叉引用，人工复核通过）。报告定出移植基线是上游 v1.3.0（4cd25ee3），wih 目录基线→v1.5.2 共 4 提交，解析器、去重、排除规则三个面语义零变化。必吸收 2 项落仓内正本 `team/skills/hack-team/wih-secret-hunter/scripts/wih_engine.py`：内置四规则补齐（源 v1.5.2 rule_engine.py:60-138、374）与会话恒不信任环境（源 hunter.py:87）。先写测试再实现：`team/tests/test_wih_engine_builtin.py` 5 例，实现前 3 败 2 过，实现后全过；团队包测试 37 过；默认规则文件下新旧引擎对 300 个样本文本输出零差异；端到端用本机临时页面打开 ip 规则跑 `--sites`，产出 1.2.3.4 与 10.20.30.40 两条 ip 记录，形似地址 192.168.1.256 未误报。可选 2 项（静态 API 接口候选提取、同源可达性探测）记档待定，后者会把工具从只读变成有限主动发包，须用户裁决。宿主安装副本的双写在合并后执行并核对 md5。
7. **k12edu 吸收卡 t_d4effed4 的独立验收**（卡 14:38 自报七项全过；编排侧逐项在磁盘复跑，不采信卡附的 TAP，验收记录已留言到卡上）：
   - 第一项：用 `gh api` 取回上游 `main@32ac0219` 的 manifest，本机 5 个随附数据文件（topics、dependencies、clusters、teaching-research、archived-teaching-research）sha256 逐条一致；`topicFileSha256`＝`3d8ba384f0de…` 等于 topics.json 的哈希。课标对照两个文件按「不随附」决策没有带，对应总账可选项。
   - 第二项：`taxo_query.py stats` 报 1845／3895／177，show、chain、clusters、research 各跑通一例。
   - 第三项：空集成立。k12edu 面 1212 个 Markdown 文件里 `os-taxonomy:` 锚点与裸话题 ID 引用都是 0 处，没有可迁移对象。
   - 第四、五项：SKILL.md 有 `1,845` 两处、`3,895` 一处，红线句在第 82 行与第 134 行；PROVENANCE.md 有教学研究发布条款节与来源提交全哈希。
   - 第六项：自写检查器算得 3895 条边端点全在话题表内、全边无环、assessmentPrompt 1845/1845；变异探针塞入一条回边后检查器判出有环。
   - 第七项：备份目录含改前 4 个数据文件。附带改动是四位教师 `rules.md` 的数据源行。结论：验收通过。
8. **SkillOpt（卡 t_9932ff6a）**：报告 689 行，四件核验通过。必吸收 6 项的处置：留一编辑消融、采纳事务化、逐夜证据档案三项落 RSI 改进计划第七节（对到 R5、R7、R9、R12，方案设计不变）；密钥后缀脱敏先写测试后实现——`custom/__tests__/cli-contract.test.ts` 新增一例，实现前红（`github_token=ghp_…` 原样输出），改 `scripts/lib/cli-contract.mjs` 与 `simharness/mux/mx_cli_contract.py` 两行正则后该文件 15 例全过，Python 与 Node 输出逐字一致；变异探针只把 Python 改回旧写法，对账断言报红后恢复。取首个可解码 JSON 与反馈整词匹配两项记档待定（P041、P042）。基线勘误两条入台账：OpenSecurity 判级口径、SkillOpt「全自动」标签。
9. **OpenSecurity（卡 t_6308a89e）**：报告 182 行，四件核验通过。必吸收新增 0 项，必动作 1 项已落——协议层零漂移写进行内，标明不要再派同步卡。
10. **OpenExecutive（卡 t_7a377538）**：报告 334 行，四件核验通过（两段提交数 44 与 83 同 compare 复跑值一致，84 个提交锚点）。必吸收 4 项落仓内正本，四个技能各升一个次版本，验收 grep 各命中一处、frontmatter 可解析，团队包测试 `python3.14 -m pytest team/tests` 37 过。正本回灌 5 个技能后仓与宿主逐字一致（`diff` 零差异）。
11. **pi-harness（卡 t_ae1b1429）**：报告 198 行，四件核验通过（D 项对「A:3（§0 包清单）」报假阴性——「9 个 workspace」清单原文在基线 A 第 3 行头部块，行号引用非节号，人工复核通过）。窗口实测 1659c 与 compare 复跑一致；卡面三条已知增量全部源码级核实（会话即工作区只读端到端可读、归档即停止且恢复不自动续跑、邀请链接与群组）。必吸收 3 项处置见「变更」第 6 条；可选 5 项加一条观察记档待定（P080–P085）。前两次 run（1078/1079）死于网关属主环境，数据采集成果留盘并经 run 1081 复核复用。
12. **推送**：合并档回归 15 面 15 通过后合并进 main（bd154af01，合并提交含任务卡登记与两处绑定）；推送前 qgate L0 门全过、回归矩阵推送前档 5 面 5 通过，推送成功（e12f82557→bd154af01）。任务卡按仓规第 14 条归还（3fdd97ae3）：三份文件与 e12f82557 逐字节一致（远端 blob 哈希三项核对通过），卡片哈希 25601f97… 与两处绑定一致；治理规格补记本次登记与归还。回归过程如实记档：三轮环境红（worktree node_modules 空壳目录致 vite-node 解析失败、变基带入补丁 823–826 后影子目录过期差异致注入中止）各按既记配方根治；第三轮 vitest 进程池整体挂死（10 worker 全部零 CPU 仅挂 kqueue，20 分钟无进展），杀池时 `pkill -f vitest` **误伤 release-v1022 工作树另一会话的测试进程**（该会话需重跑）；改直跑后全量 3.3 分钟完成（10645 过／1 败／11 跳，唯一败项为测试窗口期 8647 端口临时 server 的确定性守卫拒绝，端口释放后单文件复跑绿），第四轮完整回归 15 面全绿。教训：清理进程按路径圈定，禁用宽匹配模式。

## 设计文档影响

DESIGN_SYNC: none —— 只动技术组件台账（调研线的事实源）、吸收总账、swarm-yuan 的研究档、规格文档与 `team/` 下的技能文本，不改产品设计；CLI 契约库的脱敏范围按「常见凭据形态」的原口径收进后缀式键名，契约规格 `2026-11-06-ai-friendly-cli-contract.md` 只点名函数、不枚举模式，无需同步；`config/mechanism-budget.json` 的四类别（门、脚本、账本、npm 脚本）均无增减。
