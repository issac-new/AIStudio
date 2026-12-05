# 2026-12-06 技术组件台账点名刷新、studio v0.8.39 换血与 R157 运行时刷新

> 吸收总账：L038
> 状态：推进中（随 v1.0.26-overlay 发版批，读数随批回填）。依据用户 2026-12-06 指令「更新整体设计文档及手册、全流程推演方案及推演程序，更新组件台账，更新hermes agent（包含本地的变更修改内容） teams profile及工具，合入main 清理无用分析，发版并发布github及modelscope」；其中「更新组件台账」一项经四选一裁决定为「升级到 v0.8.39」。同型先例：`2026-12-03-tech-ledger-refresh-delta-absorption.md`（吸收总账 L035）。

写给谁看：本仓 AI 会话与后续接手者，用来判断这一批把哪些组件升到了哪一版、哪些只记账不动、凭什么这样判。

## 变更

1. **hermes-studio 基线 v0.8.36 → v0.8.39**：升到 releases/latest（2026-12-05T11:03:27Z 发布）对应的 `f37a6d94e`（`v0.8.39^{commit}`；该标签就是 main 头）。谱系前进 15 提交、155 文件、+5598/−1340，含 v0.8.37（9 提交、85 文件）、v0.8.38（4 提交、74 文件）、v0.8.39（2 提交、46 文件）。主题（取自三份发布说明）：全新安装的数据目录改为 `~/.ekko-studio`、升级沿用 `~/.hermes-web-ui`；Agent 账号列表显示分时段的剩余额度；记忆页标明「账号共享记忆」；插件可在消息发出前改写或阻止发送；对 Hermes 0.23.6 的 MCP 工具发现；新开关 `HERMES_WEB_UI_DISABLE_PROVIDER_PROJECTION`；Agents 列表随窗口宽度重排；输入框随长消息增高；可信插件可扩展单聊与历史详情；普通用户可在 Agent 管理里为内置 Agent 绑定共享账号；同一 Agent 并发登录时提示稍后再试。依赖声明只改了三处版本号字符串，共享 `node_modules` 不重装。整树替换 pristine 基线后按 `patches/series` 全量重放，失配补丁逐枚重锚（结果见「验证」第 2 条）。
2. **hermes-agent 维持 v0.23.6（`a6d60eda2a`）**：releases/latest 仍 v0.23.6（2026-12-02T05:35:59Z）；main 领先 2554 提交属 canary 流，不追。宿主独有补丁的回植另立规格 `2026-12-06-hermes-agent-local-port-and-team3.md`。
3. **zcode 维持 4.0.0（`a4b44451`）**：上游 main 与钉版同一提交。
4. **技术组件台账按当日实测增量刷新**：台账 51 条组件线里发版或前进的行按当日读数回填（OpenExecutive、ARL-Next、AgentENV、Kuna、LoopForge 发新版；pi-harness、mattpocock/skills、Sage、x402、A2A 的 main 继续前进；dsh 的 alpha 通道前进；LongHorizon-Harness 恢复推送）；HarnessEval-W 末次推送 2026-09-07，到 2026-12-06 静默满 90 天，按台账既有判据改判退役。逐行读数见「验证」第 4 条。
5. **swarm-yuan 运行时注册表刷新轮（R157）**：`skills/swarm-yuan/assets/registry/runtimes.tsv` 22 行逐行核对，移动 4 行进位（claude-mem v17.2.2→v17.2.4、ocr v1.14.8→v1.14.9、ruflo v3.82.0→v3.82.1、claude-code v2.1.336→v2.1.337），重渲 `docs/upstream-baseline.md`，写 `docs/research/R157-runtime-refresh.md`，技能版本进修订号 v2.107.2；裁决与逐项读数在该研究档。技能事实层（`assets/facts.conf` 与其生成物）随 studio 换血、补丁进册同批刷新。
6. **工具依赖钉版**：`team/requirements-tools.txt` 钉版区按宿主环境实装重测后对齐；`team/requirements.txt` 头注的基线说法订正为 v0.23.6；公网 pip 装不到 0.22 以上 `hermes-agent` 的事实写进安装说明，安装路线以源码树为准。
7. **依赖审计复扫**：换血后复扫两个面（studio、Ycode）；挂账 N38-13（studio 面 cross-spawn 7.0.6 的三条 Windows 通告）按复扫读数处置；已接受清单里退役条件已达成而未移除的条目同批订正，守门测试的条数断言同步。
8. **版本载体传播**：驾驶舱 0.8.36-studio.1→**0.8.39-studio.1**（`RELEASE-NOTES.md` 版本节首行、`RELEASE-MANIFEST.json` 的 `modules.cockpit`、设计正本 §5.4 基线表、设计总账 §C、README 与 AGENTS 基线行、`vendor/VENDOR.md` 钉版行与升级批注、手册各处的驾驶舱版本句）；整体源码包、teams、Ycode 的版本本批不动，随发版规格进位。
9. **本机常驻工具升级**：R157 四行里本机已装的命令按「有新发布版且无在途进程占用」逐件升级，升级前把版本记录与回滚命令备份到 `~/.backup/zcode-tools-20261206/`。验收＝升级后 `--version` 读数等于注册表基线，门禁脚本同参数冒烟通过。
10. **验收口径**：本批每一项都以命令读数验收——换血看入库子树对象等于上游标签树、净重放零失败、二次注入幂等；台账看逐行实测输出；注册表看渲染一致性与技能自检；版本载体看 `npm run release:check`；整批看合并档回归。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | studio 跟 releases/latest＝v0.8.39，不追 main 头之外的提交 | 既有纪律：桌面发布线以 releases/latest 为准（L035 规格 D1、2026-12-02 规格 D1）；用户 2026-12-06 四选一裁决选「升级到 v0.8.39」；v0.8.39 就是 main 头，无游离提交 | 维持 v0.8.36 直接发版（否决：落后三个已发布版本，要在规格里写例外，N38-13 继续挂账） |
| D2 | hermes-agent、zcode 两树维持 | agent 只有 canary 流没有新发布标签；zcode 公开 main 与钉版同提交 | 追 canary（否决：未发版流不追） |
| D3 | 技术组件台账里跨线的调研线只回填实测版本，不派 delta 调研卡 | 台账契约要求派卡前有用户放行；本次指令只点名「更新组件台账」，没有「分析期间的差异并吸收」的放行 | 当轮派卡（否决：无放行，且每条线的源码级调研是独立工作量） |
| D4 | R157 进修订号 v2.107.2 | 四行只有基线进位；有无吸收落地以研究档裁决为准，有则改记次版本号并在本条回填 | 进次版本号（无吸收落地时不成立，先例 v2.100.2、v2.107.1） |
| D5 | 不批量升级 vendor 内的 npm 库依赖 | 既有边界（L035 规格第 10 条、2026-12-02 规格）；studio 根包 106 个直接依赖里 70 个落后、30 个跨大版本，批量升级不在换血批的验证面内 | 随换血批量升级（否决：与基线替换混在一处，回归无法归因） |
| D6 | 本机工具升级先备份、有在途进程占用的跳过 | L035 规格 D6：替换正在被调用的可执行文件会打断在途任务 | 无条件升级（否决：可能打断其他会话） |
| D7 | `team/requirements-tools.txt` 钉版以宿主环境实装为准 | 该区自述「宿主 venv 实测」；公开包里的钉版应当是有人跑过的版本 | 直接改成 PyPI 最新（否决：未经验证的版本进公开包） |
| D8 | 复用 vendor-sync／inject／干跑链／既有测试链，不新增治理机制 | 现有机制可承载本轮（L035 规格 D9） | 新增守门（否决：无必要，且触发机制预算） |

## 验证

以下为实测回填（2026-12-06，分批补齐；工作树 `.claude/worktrees/release-v1026`）。

1. **来源与基线**：v0.8.39 发布于 2026-12-05T11:03:27Z，标签提交 `f37a6d94e211`（`v0.8.39^{commit}`），标签树 `f7b7c8936daa`；`gh api compare/v0.8.36...v0.8.39` 读数 ahead_by=15、files=155；本地 `git diff --shortstat` 为 155 文件 +5598/−1340。依赖声明差异只有三处版本号字符串。hermes-agent releases/latest＝v0.23.6（2026-12-02T05:35:59Z）；zcode main 与钉版同点。
2. **补丁重放**：随批回填。
3. **版本载体**：随批回填。
4. **技术组件台账**：随批回填。
5. **运行时注册表（R157）**：随批回填。
6. **依赖审计**：随批回填。
7. **回归**：随批回填。

## 任务卡七项

### 业务完成条件

studio v0.8.39 净重放零失败、二次注入幂等、入库子树对象等于上游标签树；驾驶舱进 0.8.39-studio.1 且 `release:check` 对账绿；技术组件台账移动行按当日实测回填；R157 注册表与渲染产物一致；合并档回归通过。

### 输入与来源

用户 2026-12-06 指令与四项裁决；上游 releases/compare 当日实测；`vendor/VENDOR.md`、技术组件台账、`skills/swarm-yuan/assets/registry/runtimes.tsv`；先例规格 `2026-12-03-tech-ledger-refresh-delta-absorption.md` 与 `2026-12-04-swarm-yuan-r156-runtime-refresh.md`。

### 工作流边界

vendor 换树只走上游归档整树替换（`vendor-sync.sh`＋`VENDOR_SYNC=1`），且只在发版工作树里做，不动主检出的 `vendor/`（那里有共享依赖实例）；补丁只做上下文重锚、保持本仓既有语义的适配或退役，不借补丁改语义；上游新功能的吸收不借换血夹带；不写宿主；不批量升级 vendor 内 npm 依赖；本机工具升级先备份。

### 工具与副作用

git（worktree、`VENDOR_SYNC=1` 提交）、`npm run inject`／`clean`、`node scripts/inject.mjs --check` 干跑链、vitest、`npm run regress`、`npm run release:check`、`gh api`、npm 命令行。副作用：工作树内 `vendor/hermes-studio` 155 文件换血；补丁重锚；驾驶舱与技能版本号前进；本机已装的四件工具升级。

### 结果与证据

各项读数见「验证」一节。

### 异常与恢复

补丁上下文失配：干跑链定位根失败，在 /tmp 隔离点以上游 pristine 为底座逐行精确重锚后再进正本通道；改补丁文件按行精确写回。回滚方式：还原对应提交；基线回退同样带 `VENDOR_SYNC=1`。

### 验收反例

- 重放有失败或跳过却写「零失败」。
- 入库 vendor 子树对象与上游标签树不同却写「一致」。
- 台账行写着未实测的版本号。
- 版本载体仍有旧值而 `release:check` 没有跑。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/DESIGN.md, docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md

- `docs/DESIGN.md` §5.4 基线核实行与基线表：hermes-studio 行进 v0.8.39，核实事由随本批更新（行内改写，文件行数不变）。
- `docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md` §C：hermes-studio 基线行与驾驶舱模块行进位，补一条本批核对段。
- 无设计语义变更。
