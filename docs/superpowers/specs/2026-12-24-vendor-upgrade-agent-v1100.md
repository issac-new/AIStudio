# hermes-agent 基线升级 v1.0.8→v1.1.0（2026-12-24）

> 吸收总账：L060

日期：2026-12-24。写给谁看：维护 agent 基线、补丁链、团队部署包与宿主覆盖层的人。

用户 2026-12-24 令「升级 Hermes agent 到 1.1.0 版本」。本批把仓里钉版的 hermes-agent 基线从 v1.0.8 换到 **v1.1.0**（提交 `064c0c9df2d1df27a813b5978bcd11fd757dcb2d`＝`v1.1.0^{commit}`，注解标签 `da0bc9ce…`，2026-12-23T20:36Z 发版），121 枚 agent 面补丁整条变基重锚。宿主安装树 `~/.hermes/hermes-agent` 本批不动（D1）。读完本规格应能判断三件事：这次升级带进了哪些默认行为变化、补丁链有没有丢块、宿主什么时候可以跟着升。

## 变更

| # | 位置 | 改了什么 |
|---|---|---|
| 1 | `vendor/hermes-agent`（基线，单独一笔 `VENDOR_SYNC=1` 提交） | 整树替换为 `v1.1.0^{tree}` |
| 2 | `patches/` agent 面 121 枚 | 整条在新基线上重锚：重生成 15 枚（其中 11 枚是冲突处人工合成后的产物，另 4 枚只是上下文平移），保留 106 枚；`patches/series` 条目顺序不变。另有 3 枚（417、604、826）的自带测试随上游补修，见 D10 |
| 3 | `runtime/` 覆盖层镜像 16 个文件 | 按对账结果同步到新的补丁链产出（D6） |
| 4 | `team/VERSION`、`team/version.json`、`team/README.md`、`team/README_zh.md`、`team/requirements.txt`、`RELEASE-MANIFEST.json` | 团队包版本进位 `v1.1.0-team.1`，基线提交号同步；框架依赖上界 `<1.1` 提到 `<1.2`（D9） |
| 5 | `vendor/VENDOR.md`、`docs/DESIGN.md` 当前基线段、技术组件台账的变更日志、运维参考、设计导读、Windows 安装文档、离线模板说明、完整培训手册网页 | 基线读数 v1.0.8→v1.1.0 |
| 6 | `custom/server/zcode/__tests__/zcode-patch-manifest.test.ts` | 补丁文件头段数守门 997→998（补丁 410 在上游新承载文件 `kanban_db_context.py` 多一段） |
| 7 | `docs/manuals/aistudio-training-and-user-guide.md`、`docs/manuals/aistudio-design-document-index.md` | 由 `npm run docs:sync` 与索引生成器重渲 |
| 8 | `team/shared/research/absorption-ledger.md` | 新增 L060 行与待定项 P265（D4） |
| 9 | `custom/server/orchestrator/__tests__/gate-runner.test.ts` | 真沙箱用例没判出通过时，把沙箱里 git 的报错原话带进断言消息（D8） |

## 上游窗口

v1.0.8（`a6a705983d7`）是 v1.1.0 的祖先。窗口 v1.0.8..v1.1.0＝2187 提交（95 合并）/6054 文件，+235,955/−136,519；大头是 tests（2903）与 apps（1826），agent 160、gateway 136、hermes_cli 238、tools 101、approval 16；这四个运行时目录下没有删除与改名；新增顶层目录 `hermes_sdk`。打标之后上游只有 canary 流（2026-12-24 实测 origin/main 领先 63 提交），没有 v1.1.x。

v1.1.0 的发布说明是覆盖整个 1.x 的累积版（250 条），v1.0.8 的只有 3 条。按窗口提交信息里的 PR 号匹配，250 条里 34 条落在窗口内；窗口里不带 PR 号的直接提交在发布说明里没有对应条目，所以下面这张表是下限，不是全集。

## 上游默认行为变更（窗口内，发布说明有点名的）

| # | 变更 | 开关 | 对本仓的影响与处置 |
|---|---|---|---|
| 1 | 智能体听到行程、截止日、要盯的价格时，会主动建议定时任务；建议以一张卡出现，用户批准后才保存 | `cron.proactive`，未设＝开（`cron/suggestions.py::suggestion_policy`） | 团队智能体升到 v1.1.0 后在群里也会这样。**保持上游默认，记为待裁决**（D4） |
| 2 | 看板卡片完成、后台进程与子代理的结束结果，不再显示成用户发的消息，改为通知；归档会话里留作笔记 | 无 | 与本仓的看板监听、外发通知守卫（补丁 410、604 等）同一通路，列入运行期核对 |
| 3 | 压缩上下文期间到达的消息会保留；`/compress` 会报告结果是否已保存 | 无 | 压缩器是本仓补丁触碰面，列入运行期核对 |
| 4 | 会话存储损坏时的修复更保守：只有索引损坏时后台重建；Python 3.11 下关机不再覆写损坏的库 | 无 | 宿主面行为，随宿主升级生效 |
| 5 | `hermes update` 在新版本读不了旧会话时拒绝升级；`--check-state-compat` 只做检查 | 无 | 宿主是认证镜像宿主，不走 `hermes update`，不适用 |
| 6 | `hermes dashboard` 改为一次性链接打开；代理改写主机名时设 `dashboard.public_url` | 无 | 宿主面行为，随宿主升级生效 |
| 7 | 审批：`approvals.tools` 可对任意工具设允许、询问、拒绝；`/approvals preapproved` 让一次会话只执行已批准过的动作；共享会话的三项可选收紧 | 默认不设规则，全部可选 | 与本仓审批闸门补丁 806 同一文件，已逐块合成（D3） |
| 8 | 审批卡会标明命令在哪台机器上执行、沙箱能触及什么 | 无 | 同上 |
| 9 | 网关：`gateway.api_port` 钉端口、`hermes gateway run --listen` 覆盖监听地址；Linux 可选项 `webapp.isolate_listener`、`gateway.detached_workers` | 全部可选 | 不改默认 |
| 10 | NeMo Relay 升到 1.x，旧插件与配置要迁移 | 无 | 本仓部署资产不用 NeMo Relay（`team/`、`runtime/`、`config/` 无引用），不适用 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 本批只换仓里的基线、补丁链与载体；宿主安装树不动 | 项目规则第 10 条：宿主由补丁流水线按发行版维护，写宿主要用户单独点头 | 换血后宿主（v1.0.8）与仓内基线（v1.1.0）差一个小版本，覆盖补丁导出在宿主升级前不可用。备选＝同批升宿主：越权 |
| D2 | 钉标签 v1.1.0，不跟 canary | 既有口径：只跟正式标签 | 无 |
| D3 | 补丁链按整条变基法重锚，11 枚 13 个文件的冲突逐处按语义合成，不取整侧 | 上游把审批闸门、发送台账、看板工人上下文、回合开始的干预标记都改了，补丁挂靠处跟着变；整侧取舍会丢掉一侧的语义 | 合成点逐条见下节，都是人工判断 |
| D4 | 主动建议定时任务保持上游默认（开），不替用户在团队包里关掉；记入吸收总账待定项 P265 | 上游默认行为变更的既有做法是先保持、记档、交裁决；宿主未升级，暂无实际影响 | 团队智能体在群里的建议卡是新增的打扰源。建议在宿主升级前裁决：团队各档位的 `config.yaml` 加 `cron.proactive: "off"` |
| D5 | 806 的双签条目在上游两条新路径（`approve_gateway_text_requests`、带 `include` 的 `resolve_gateway_approval_card`）上没有操作者身份，按设计仍不放行 | 双签要求两个不同的操作者，缺身份就不满足 | 上游新路径上的网关审批卡不会因双签而放行，符合补丁本意 |
| D6 | 覆盖层镜像按「上次入库那一刻的重放态」为底做三方对账，不一律取新产出 | 部署面优先取 `runtime/` 副本，副本落后会把旧内容推到宿主；副本里若有独有行，直接覆盖会丢 | 逐件试算后写回 |
| D7 | 观察项：补丁 813 的 Action 契约门禁段，返回仍用 `tool_error` | 上游对插件钩子文案改用截断处理，没有扩到这一段 | 上游若统一返回形态，这一段要跟着改 |
| D8 | 沙箱里 git 的报错原话只进测试断言消息，不进证据台账 | 证据台账长期保存，命令输出可能夹带秘密（`gate-runner.ts` 头注的纪律，上一批 D5）；测试里的仓库是临时夹具，路径换成占位符 | 产品侧在持续集成上仍然看不到原因；要看原因只能靠这条测试的消息 |
| D9 | 团队包框架依赖上界随底座 minor 上移到 `<1.2`，下界 `0.22.4` 不动 | `team/requirements.txt` 的口径：上界锁 minor，防下一个 minor 的行为漂移无声进入团队部署；提下界属部署行为变化，须单独裁定 | 无 |
| D10 | 三枚补丁的测试修在引入该测试的补丁上，改法是函数内本地导入或改读新的承载文件 | 上游 v1.1.0 删了两个测试模块文件头里不再用到的导入（`os`、`GatewayConfig`），把看板工人上下文挪进 `kanban_db_context.py`；测试依赖文件头导入就跟着断 | 比改模块文件头多两行，换来不依赖上游的导入清理 |

决策只记在本节。

### 补丁链的 11 处合成

| 补丁 | 冲突原因 | 合成 |
|---|---|---|
| 410、604 | 上游把看板工人上下文的拼装挪进 `hermes_cli/kanban_db_context.py::render_worker_context` | 上次进展与交接检查点两段挪进去（604 另补 `import contextlib`）；410 在 `kanban_db.py` 仍留一段，604 的 `kanban_db.py` 段整个换成该文件 |
| 595 | 上游用 `begin_turn_steering(agent)` 取代回合开始的两行 | 保留上游调用，用量预警五行接在其后 |
| 599 | `finally` 开头两侧各插一段 | 都保留，上游在前 |
| 738 | 上游把 `_registry_from_identifier` 挪进 `tools/skills_hub_search.py` 并与搜索面共用 | 在 `hermes_cli/skills_hub.py` 原位置放同名私有包装（先 `parse_skill_uri`，解析不出回落上游共用函数），上游共用函数不动 |
| 753 | 上游删了两条测试 | 取上游侧 |
| 789 | `_fill_missing_call_ids` 被上游挪到 `agent/turn_tool_validation.py` | 补丁新增的 `_detect_deferred_tool_call` 直接放在 `run_tool_round` 之前 |
| 806 | `approval/gate.py` 九块 | 签名与文档合并两个参数；双签留队与释放挂在上游新的目标选择之后；结算只对 released 用上游的 `_settled_choice`；结果类询问并入上游的 one_shot；双签拒绝在上游 effect 失效检查之前；审批条目数据用上游的 `_gateway_command_prompt` 再补 request_id 与合同引用 |
| 813 | 插件拦截的返回 | 用上游四行（截断＋JSON 错误体），Action 契约门禁段接在其后 |
| 826 | 上游删了两条旧测试 | 旋钮断言另立 `test_gateway_config_loop_watchdog_hostile_load_knobs_round_trip`，三条敌意负载测试留在文件末尾 |
| 828 | 上游 v1.1.0 把平台明确拒绝的发送改记 `mark_refused`，不再重投 | 「等对方先发言」分支保留（记 failed 并停驻），其余失败走上游的 `mark_refused` |

## 验证

读数采自 2026-12-24；链仓、树副本与日志在仓外 `/Volumes/nvme2230/home-lab/agent-v1100-port-20261224/`。

**补丁链变基（一次性仓）**：121 枚在 v1.0.8 上全部原样落位；变基停在 11 枚（13 个文件）；重生成 15 枚（395、410、416、595、599、604、696、725、738、753、789、806、813、826、828），保留 106 枚，没有补丁变空；从零重放 121 枚全贴上，终态树与变基链终态树相等。重生成的 15 枚逐枚比增删行多重集：与原件不同的只有 7 枚人工合成过的（410、604、738、753、806、826、828），差异逐条对应上节的合成口径；其余 8 枚只是上下文平移。

**仓内基线与注入**：

- 暂存的入库子树对象 `cafe8345752c572fa74e948fd2df5e61d61eed22` 等于上游 `v1.1.0^{tree}`（内容寻址相等，比逐文件比对更硬）。
- `npm run inject`：status=complete，agent 121、studio 395、zcode 21 全部应用，0 失败 0 跳过；清单 537 项全为 applied。
- 幂等：注入态经 `npm run clean` 回到与索引零差异、零未跟踪，再注入后差异哈希不变（`54fa3a77ee1487ad`）。
- 注入态的 agent 树与链仓「从零重放」的终态树逐文件比对，0 处不同（修正测试后的树 `28a343edbed4`）。

**四道运行期核对**（新旧两棵拼合树各跑一遍：旧＝主干 `f40bf32317` 的 v1.0.8 注入态，新＝本批注入态；都在外置盘的副本上跑，隔离家放外置盘）：

| 核对 | 旧树（v1.0.8） | 新树（v1.1.0）首跑 | 新树补修三枚测试后 |
|---|---|---|---|
| 补丁自带测试红集（72 个文件逐个起 pytest） | 0 条红 | 3 条红：`tests/agent/test_handoff_checkpoint.py::test_wiring_worker_context_and_fork_reference_module`（604 的测试仍读 `kanban_db.py`）、`tests/gateway/test_loop_liveness_watchdog.py::test_gateway_config_loop_watchdog_hostile_load_knobs_round_trip`（826 新立的测试用到 `GatewayConfig`，上游删旧测试时连导入一起删了）、`tests/hermes_cli/test_kanban_db.py::test_atomic_write_text_is_replace_based`（417 的测试用到 `os`，同理） | 0 条红 |
| 运行期导入扫描（补丁触碰的 126 个非测试模块逐个起子进程导入） | 0 失败 | 0 失败 | 0 失败 |
| 静态导入名核对（同一批源文件里所有「从树内模块导入某某」语句对照目标模块顶层定义） | 18 处 | 18 处，与旧树同一批 | 同左 |
| 补丁逐文件增删行对账 | — | 15 枚见上；三枚测试补修相对补修前只多出预期的行（417 加 2 行、604 换 3 行去 2 行、826 加 2 行） | 同左 |

红集两侧各有 3 个文件退出码 5（没有收集到用例）：一个是供契约测试引用的参考模块，一个只有 1 条跳过的用例，一个是辅助脚本；它们在补丁触碰的测试清单里但本身不是测试模块，与上一轮相同。静态导入名的 18 处两侧相同，都在带 `__getattr__` 惰性导出的两个模块上（`tools.skills_hub` 的 `SKILLS_DIR`、`HUB_DIR`，`tools.connectors` 的四个名字），是工具的已知误报。826 预先担心的三条敌意负载测试在新树上全部通过。

**覆盖层对账**（`runtime-merge-v1005.py`，底＝上次入库那一刻的重放态）：16 件有差异。15 件三方合并通过，其中 `gateway/run_inbound.py` 与 `gateway/session_kanban.py` 各有 2 行覆盖层独有、合并后仍在，新重放态一行没丢；`tools/kanban_tools.py` 是纯滞后，直接取新产出。合并冲突 0 处。对齐后的 16 件里 14 件与新注入态逐字节相同，只有 `gateway/run_inbound.py` 与 `gateway/session_kanban.py` 各多 2 行注释（一段审查修复的来历说明）；叠到新树副本上只差这 4 行，两个文件可编译，所以红集与导入扫描沿用新树的读数。整目录直接叠加试跑过一次：覆盖层自带的测试副本盖到树的测试上，26 个文件收集即炸，那不是有效验证，没有采用。`runtime/hermes_cli/kanban_db.py` 平移 13 行，技术白皮书引用它的出处与守门落点同步改为 `3702-3751`。

**载体与守门**：`release:check` 四模块对账全绿（agent-teams=v1.1.0-team.1）；`docs:sync` 与 `docs:check` 通过；设计文档索引重渲 965 份规格、0 个问题；目标守门测试：吸收总账 17、补丁段数 7、完整培训手册 8、技术白皮书 6、交互培训页 51、发布清单 33、门禁运行器 26，全部通过。

**合并档回归**：第一轮（分支尖 `43816ea659`，外置盘临时检出、带看门狗、入口并发 1，17:17–17:31）：16 面 14 过 2 红，两条红都已定性为载体漏改与本批测试桩滞后，不是产品缺陷——①vitest 面 3 例＝版本当前值守门：团队包自述双语的「上游底座」句（`team/README.md:123`、`team/README_zh.md:165`）与数字总账 §C 的两行（hermes-agent 基线行、agent teams 模块行）没随载体进位，本轮漏网的根因是自检清单没把 `version-current-values-guard.test.ts` 列进目标守门清单；②py-runtime 面 1 例＝覆盖层自带测试 `test_outcome_policy.py` 的 `_await_gateway_decision` 桩没跟上上游 v1.1.0 的关键字-only 签名（新增 `coalesce`，补丁 806 的合成调用点随之传参）。修复提交 `31d06d8ecb`，两红面按轴复跑读数见下。

**按轴复跑（修复提交 `31d06d8ecb` 之后，17:36–17:44）**：vitest 面 1427 个文件通过、5 个跳过，12918 例通过、13 例跳过，0 失败（488 秒）；py-runtime 面 297 例全过（23 秒）。两红面清零，其余 14 面的读数对修复提交仍有效（两轮之间只改了四处载体、一处测试桩与两份规格）。

**没验证到的**：

- 宿主运行期没有跑：宿主仍在 v1.0.8，本批的注入态没有部署到任何真实网关。
- 窗口里不带 PR 号的直接提交没有逐条读，上表的默认行为变更只是发布说明点名的部分。
- 持续集成上的真沙箱用例仍红，原因未明（见下一节）。

## 持续集成上的真沙箱用例（随批记录）

上一批把门禁沙箱里的 `/dev/null` 改走 `--dev-bind` 后，持续集成 `product-tests`（提交 `a0ac72eb6c`）12931 例里仍有 1 例红：`gate-runner.test.ts` 的「真沙箱、真 git」——沙箱里的 git 探测仍是退出码 128，门禁判成 conditional。运行机镜像是 Ubuntu 26.04、git 2.56.1。

同参复刻在三个一次性容器里（都不挂卷、以 uid 1001 跑）：Alpine 3.20（bubblewrap 0.10.0）、Alpine 3.25（0.13.1）、Ubuntu 24.04（0.9.0、git 2.43.0）。三处一致：旧的 `--bind /dev/null /dev/null` 报 `could not open '/dev/null' … Permission denied`、退出 128；新的 `--dev-bind` 退出 0，仓内写入、读 `/dev/zero`、写 `/dev/shm` 仍被拒。也就是说 `--dev-bind` 这一处修正在容器里成立，运行机上却另有一个原因。

本批不改沙箱实现，只让这条测试在没判出通过时用同一组参数再探一次，把沙箱里 git 的报错原话（仓库路径换成占位符）带进断言消息（D8）。下一次持续集成运行会直接报出原因。

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` 当前基线段的 hermes-agent 行改为 v1.1.0，并写入主动建议定时任务这一条默认行为变更；`team/shared/research/absorption-ledger.md` 新增 L060 行与 P265。与基线同批修订。

## 任务卡

### 完成条件

`vendor/hermes-agent` 入库子树等于 `v1.1.0^{tree}`；121 枚 agent 面补丁零失败零跳过落位（链仓重放与仓内注入各核一次）；四道运行期核对有读数，红集新旧两侧都是 0 条；载体链进位后 `release:check` 全绿；合并档回归通过后合入主干。

### 输入与来源

上游标签 v1.1.0 与发布页原文；`vendor/VENDOR.md` 升级流程；整条变基法（`chain-port.py`）；用户 2026-12-24 指令。

### 工作流边界

工作树 `.claude/worktrees/vendor-agent-v1100`，分支 `chore/vendor-upgrade-agent-v1100`。只动 agent 基线、agent 面补丁、覆盖层镜像与载体，外加一条测试的诊断消息；不动 studio 与 zcode 基线；不动宿主安装树与网关；一次性容器不挂卷。

### 工具与副作用

`scripts/vendor-sync.sh hermes-agent <源根>`；`npm run inject`（工作树的 `vendor/` 起初是未注入的纯净态，不跑 `npm run clean`；改了补丁文件之后用索引复位 `vendor/` 再全量注入）；一次性隔离家跑测试（放外置盘）；一次性 Docker 容器；合并档回归。

### 结果与证据

本规格「验证」节；链仓日志与读数存仓外 `agent-v1100-port-20261224/`。

### 异常与恢复

补丁贴不上或运行期核对出真缺口：在链仓内改引入该变化的补丁并重生成，不带病合入。回退＝分支未合入主干前直接弃分支；合入后回退整批合并提交。

### 验收反例

- 入库子树对象不等于 `v1.1.0^{tree}` → 红例。
- 任一枚 agent 补丁被跳过，或重锚后某文件相对首次入库的增删行数大幅缩水 → 红例。
- 上游缓存树没切到 v1.1.0 就跑 `vendor-sync` → 红例。
- 把三枚测试补修撤掉，新树红集应回到 3 条红。
