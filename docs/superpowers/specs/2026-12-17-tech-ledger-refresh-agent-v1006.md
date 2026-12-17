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
- （随轮推进补记：补丁链重放读数、注入读数、类型检查、注册表渲染校验、合并档回归。）

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` 当前基线段：hermes-agent 行 v1.0.5→v1.0.6，段首核实句更新；与基线提交同批修订。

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
