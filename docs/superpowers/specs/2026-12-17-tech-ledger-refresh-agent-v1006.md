# 台账全量刷新批·二（2026-12-17 夜）：hermes-agent v1.0.6 换血＋R161＋四线新窗

## 变更

用户 2026-12-17 夜指令「更新台账清单到最新版」（更新轮默认范围立法 2026-12-06：全部调研基线与运行时依赖到最新并消化差异，delta 调研视为已放行）。距上一刷新批（规格 `2026-12-17-tech-ledger-refresh-studio-v0846.md`，采集窗 00:09–00:16）23 小时，全网查新（23:05–23:20，主会话实测，逐项独立重试）：

1. **hermes-agent v1.0.5 → v1.0.6 换血**（本轮主菜）：上游 2026-12-16T23:03Z 发版，releases/latest；窗口 278 提交（32 merge）/511 文件 +20,158/−2,549，类型 fix 200／feat 11，热区 apps/desktop（121 文件）、ui-tui（28）、tests（约 100）、hermes_cli/web_routers（17）。入库子树钉 `v1.0.6^{commit}`＝`bfc3c81caa2`（upstream 缓存树同批 checkout 到该提交）。121 枚 agent 面补丁按整条变基法重锚（清单复用上轮 `agent-v1005-port/chainedit/repo-names.json`），冲突在链仓内逐枚解，重生成件只换实质内容。
2. **R161 运行时注册表刷新**：4 行移动——claude-mem v17.11.0→**17.13.0**、claude-code v2.1.348→**2.1.351**、codex-security v0.13.0→**0.14.1**、gstack v1.112.0.0→**v1.112.1.0**（新 tag，钉值随标签）；impeccable 4.13.16、graphify 0.9.130、dsh rc.3、ocr 1.14.14、openspec 2.4.1、codex-cli 0.178.0 等持平。技能版本随吸收裁决进位。
3. **四线新窗 delta**（L051）：pi-harness `67bc0815`→届时 main（今晚又积一大窗）、shirudo `8502f17a`→`fbb9a24577`、x402 `b56fe0f980`→`fd6bd7d4b1`、ARL-Next `bb7f969`→`6dbfa96f`；窗口读数主会话实测，源码级调研按线分配（小窗主会话直做，大窗等子代理配额 00:37 重置后派）。
4. **技术组件台账行内读数追加**：studio（v0.8.46→main +1 提交/23 文件，无新发版，基线维持）、zcode（零移动）、agent（v1.0.6）、四线 tips、gstack（v1.112.1.0）。
5. **本机工具**：昨夜已全部升级（P201 已收口），今夜查新无新差异，不重复动作。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | agent 基线直接进 v1.0.6（releases/latest 口径，与 v1.0.5 换血同型） | 上游发版节奏 12-15→12-16 一天一发，停在上一个 tag 只会积压；更新轮默认范围含基线换血 | v1.0.6 窗口只有 278 提交，比 v1.0.5 的 1498 提交小得多；备选「只登记不发」违反更新轮立法 |
| D2 | studio 基线维持 v0.8.46 不追 main | VENDOR.md 口径：studio 版本谱系以 releases/latest 与 git ancestry 为准；releases/latest 仍是 v0.8.46，main 只前移 1 提交/23 文件（右键下载预览图片） | 备选「追 main」违反钉版口径；main 前移记入台账行 |
| D3 | 121 枚 agent 补丁整条变基（复用上轮清单与链仓配方），冲突链仓内解 | [[vendor-patch-chain-rebase-recipe]] 立为默认做法；v1.0.5 轮 121 枚只 1 处冲突实录 | 备选「逐枚 3way 试贴」在换血时已实测会假绿（vendor 子目录裸跑 git apply 静默跳过） |
| D4 | 先落基线提交再变基、变基完成才正式注入 | 同上配方；注入态不进提交（pre-commit 撤出） | 无 |
| D5 | 四线新窗的源码级调研：x402／ARL-Next 小窗主会话直做；shirudo 中窗与 pi-harness 大窗派子代理（子代理配额 2026-12-18 00:37 重置，重置前先做主会话侧） | 任务可拆分默认并行；配额是硬约束 | 配额不足时按「未采集（配额）」定稿，下轮补 |
| D6 | R161 与 L051 记账同轮做；技能版本按吸收落地数进位 | R160 先例（吸收 0 进修订号） | 无 |

## 验证

- 查新读数存 `/Volumes/nvme2230/home-lab/ledger-refresh-20261217/nightly-survey/`（逐项独立重试的 gh api/npm/PyPI 输出）。
- - **补丁链变基（链仓 `/Volumes/nvme2230/home-lab/agent-v1006-port/chain-repo`，双基线 v1.0.5/v1.0.6 各落一提交）**：121 枚补丁按上轮清单铺链（首建漏 `git add -A` 漏新建文件——kanban_gates.py 等建文件块全丢，592 注入假红暴露后重建链，教训记「链仓铺链必须 add -A 再 commit」）；整条 rebase 到 v1.0.6 只在 772 一处冲突（上游把批构建重排进 try/except＋children 先注册，两侧合成）。从零重放与变基链终态一致。
- **重生成 109 枚**（内容随变基位移），118/404 两枚随上游 PyYAML→hermes_yaml 迁移改 import（`import hermes_yaml as yaml`／profiles.py 改 safe_dump），11 枚变基后空贴保留原文件；补丁段数守门随批核对。
- **注入**：`npm run clean && npm run inject` RESULT status=complete（534 枚全过，运行时部署影子同步 145/145、差异 0）；二次注入幂等 complete。
- **补丁自带测试红集**（补丁触碰的 72 个测试文件，上游 CI 一致性跑法 `vendor/hermes-agent/scripts/run_tests.sh`，隔离环境自建）：首跑 2 红（test_agent_roster 两例），根因＝上游 v1.0.6 移除 PyYAML 改带 hermes_yaml 兼容层、我方补丁 `import yaml` 失效——修 118/404 后终跑 **72 文件 971 例 0 失败 3 跳过**。
- **三个包类型检查**（P211 教训口径，vendor/hermes-studio 注入树）：server 0 错、ekko-agent 0 错、desktop 2 错＝P212 存量语法错（813/1973 两行，换血前同在，非本批引入）。
- **注册表一致性**：`registry-render.sh --check` 全绿（upstream-baseline 状态表块重渲两次——进位后与 dsh 订正后各一次）。
- **release:check**：四模块对账全绿（cockpit 0.8.46-studio.1、agent-teams v1.0.6-team.1、ycode 4.2.0、yuan-skill v2.107.7）；`docs:sync` 投影块重写（routes=130）。
- **R161 轮记档** `skills/swarm-yuan/docs/research/R161-runtime-refresh.md`：5 行进位、17 行零移动、吸收落地 0；src-pins gstack 钉值 6bcda130→552dd40f（轻标签直指提交）；RELEASE-MANIFEST yuan-skill v2.107.7。
- **四线新窗读数**（`nightly-survey/`）：x402 25c/106f（读数窗至 967776b0）、ARL-Next 2c（wih 引擎未触，移植件不需同步维持）、pi-harness 484c、shirudo 98c/279f——后两线源码级未采（子代理配额），锚不推进，P219 挂账。
- **P219 补采收口（2026-12-18，子代理两路＋主会话补顶）**：pi-harness 增量窗 67bc0815→77f2d85e0（575c 双路对账、聚类 18 组、锚零语义漂移、p4 npm 仍 404 未发布、必吸收 0／可选 2＋1 扩充登记级）；shirudo 六轮窗 8502f17a→ee42a513（251c/481 文件 +57,429/−8,308、docs 146 占六成、威胁模型 +R30 −U7、必吸收⑤挂卡 P220）；x402 锚补顶 967776b0→b2028c6a（3c 文档级）。三线下次锚分别推进到 77f2d85e0／ee42a513／b2028c6a；报告与逐提交裁决存仓外 delta-pi-harness/（REPORT 增量节）、delta-shirudo/（REPORT 六轮窗节）。上行保留 12-17 夜口径作来历，现行以本条为准。
- **合并档回归（最终树，`--no-cache`，经回归入口）**：首轮 16 面 13 过 3 红；三红逐一修复后按轴复跑全绿——merge-invariants（设计索引 928→929 漏登记新规格，重渲即过）、sim-gates（integration-retention.test.sh 三断言红为满负载环境抖动，复跑全绿）、vitest（根因两个：手册当前值标签停在 v1.0.5-team.1/v2.107.6、研究档案计数 116→117，七处载体进位＋manual 守门事实清单随载体更新＋zcode 段数守门 989→990 后，12183 例中仅剩的 l2-kit-parity 收据夹具一例为满套件并发下抖动——单跑 12/12 绿、vitest 面复跑 222 秒全绿两次取证）。最终读数：16 面 16 通过。
- 期间所有当前值语境残留由 P4 守门逐句点名清零（离线模板/团队双语三处/运维参考/研发指南两处/设计导读表/Windows 指引两行），教训：载体进位要用 P4 守门反向扫残留，不能只跑 release:check。

## 设计文档影响

DESIGN_SYNC: none——原批次的 touched（`docs/DESIGN.md` 当前基线段 hermes-agent 行进 v1.0.6）已在基线提交 `5cb8859f8a` 与声明同批兑现；本笔及后续 P219 收口笔为台账/规格记录面，不改产品能力与基线事实，无对账点。

## 任务卡

### 完成条件

`vendor/hermes-agent` 入库子树等于 `v1.0.6^{tree}`；121 枚 agent 面补丁在新基线上零失败零跳过落位（链仓重放与真实注入各核一次）；运行时覆盖层对齐读数在案；注册表 4 行进位且技能自带检查全绿；四线新窗读数与裁决入账（L051）；技术组件台账行内读数追加；合并档回归通过后合入本地主干。

### 输入与来源

上轮台账批规格与本规格查新；`vendor/VENDOR.md` 升级流程；[[vendor-patch-chain-rebase-recipe]]；上轮链编辑机器（`agent-v1005-port/chainedit/`）；用户 2026-12-17 夜指令。

### 工作流边界

工作树 `.claude/worktrees/ledger-refresh-v1006`，分支 `chore/ledger-refresh-agent-v1006`。只动 agent 基线与 agent 面补丁、注册表与轮记档、技术台账与吸收总账、载体链；不动 studio/zcode 基线；不动宿主安装树；不推送远端。四线 delta 只读上游仓，本仓零写入（证据在仓外）。

### 工具与副作用

`scripts/vendor-sync.sh`（显式传主检出的 upstream 根）、链仓一次性仓在 `/Volumes/nvme2230/home-lab/agent-v1006-port/`、`npm run inject`、`registry-render.sh`、`bash scripts/upstream-probe.sh --json`。副作用：上游缓存树 checkout 到 v1.0.6；链仓与探针输出落外置盘。

### 结果与证据

本规格「验证」节随轮推进补记；证据目录 `/Volumes/nvme2230/home-lab/agent-v1006-port/` 与 `ledger-refresh-20261217/nightly-survey/`。

### 异常与恢复

补丁贴不上：链仓内解冲突，解完逐枚核对增删行；变基中途失败回退到链仓内重放，不在工作树改冲突。测试红逐条定性。回退：基线提交未合入主干前直接弃分支。

### 验收反例

入库子树对象不等于 `v1.0.6^{tree}` → 红例。任一枚 agent 补丁被跳过或静默缺件 → 红例。注册表行读数不是当日实测 → 红例。吸收总账守门报 L051 悬空 → 红例。
