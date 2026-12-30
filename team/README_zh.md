# SwarmTeam — Hermes Agent 多 Agent Profile 分发仓库

> 基于 [Hermes Agent](https://hermes-agent.nousresearch.com) 的生产级多智能体系统。
> **本仓 27 个 profile** 分布在 8 个团队（swarm/product/ops/platform/aiteam/pay/data/hack），由 orchestrator 统一路由，基于 Kanban 进行任务分解。
> 口径：本仓实况=27 profile / 8 团队 / 8 看板（2026-11-26 清点 `team/profiles/`，不含 `_shared`；三个领域网关档位已于 2026-11-18 并入顶层 `orchestrator`）；41 是 2026-10 公开分发包口径（含已退役 IC 设计团队 11 个），下文明册保留作历史记录。

## 概览

本仓库分发 Hermes Agent 多智能体团队配置。每个 profile 有独立的 SOUL.md 人格、config.yaml 配置和角色专属规则。Orchestrator 是所有 Gateway 消息（Matrix/Weixin/API Server/Email）的唯一入口，通过看板将任务路由到专家 profile。

**27 个 profile** · **8 个团队** · **8 个看板** · 全量 skills + 六层 _shared 共享规则

## Profile 名册

### Swarm 团队（4 个 profile）— 软件工程

| Profile | 角色 |
|---------|------|
| `orchestrator` | 顶层调度路由器（轻/中/重三级路由） |
| `worker-coder` | 编码实现 |
| `worker-researcher` | 调研分析 |
| `worker-tester` | 独立验证 |

### Product 团队（2 个 profile）— 产品管理

| Profile | 角色 |
|---------|------|
| `product-manager` | 需求优先级裁决 |
| `product-researcher` | 需求分析与调研 |

### Ops 团队（4 个 profile）— 运维与 SRE

| Profile | 角色 |
|---------|------|
| `ops-devops` | DevOps 工程 |
| `ops-sre` | SRE 运维 |
| `ops-incident-commander` | 事故指挥 |
| `ops-eval` | 工作流评估（六维周评） |

### Platform 团队（2 个 profile）— 自我改进系统

| Profile | 角色 |
|---------|------|
| `platform-skill-miner` | 技能挖掘 |
| `platform-ontology-curator` | 本体治理 |

### AI Team（5 个 profile）— AI 研究

| Profile | 角色 |
|---------|------|
| `aiteam-architecture` | 模型架构 |
| `aiteam-multimodal` | 多模态 |
| `aiteam-embodied` | 具身智能 |
| `aiteam-training` | 训练对齐 |
| `aiteam-scout` | 情报侦察 |

> 原 `aiteam-orchestrator`（领域网关）已于 2026-11-18 并入顶层 `orchestrator`，目录已删（提交 `36df007ea`）。

### Pay 团队（3 个 profile）— 支付清算

| Profile | 角色 |
|---------|------|
| `pay-clearing` | 清算结算 |
| `pay-fintech` | 金融科技 |
| `pay-infra` | 支付基础设施 |

> 原 `pay-orchestrator`（领域网关）已于 2026-11-18 并入顶层 `orchestrator`，目录已删（提交 `36df007ea`）。

### Data 团队（3 个 profile）— 实时数据栈

| Profile | 角色 |
|---------|------|
| `data-arch` | 数仓架构 |
| `data-flink` | Flink 流计算 |
| `data-infra` | 存储基础设施 |

> 原 `data-orchestrator`（领域网关）已于 2026-11-18 并入顶层 `orchestrator`，目录已删（提交 `36df007ea`）。

### [已移除] 团队（11 个 profile）— IC 设计自动化

| Profile | 角色 |
|---------|------|
| `[已移除]` | [已移除] 算法架构师 |
| `[已移除]` | 器件物理/寄生提取 |
| `[已移除]` | 工艺设计套件 |
| `[已移除]` | 工具链/流程集成 |
| `[已移除]` | 后端/签核/DFM |
| `[已移除]` | 设计验证 |
| `[已移除]` | IP 核集成 |
| `[已移除]` | 封装测试 |
| `[已移除]` | 模拟混合信号 |
| `[已移除]` | AI for [已移除] |
| `[已移除]` | [已移除] 软件逆向（仅静态分析，禁执行未授权二进制） |

### Hack 团队（4 个 profile）— 安全审计与红队（授权测试）

| Profile | 角色 |
|---------|------|
| `hack-recon` | 被动侦察/资产测绘/OSINT |
| `hack-auditor` | 代码审计/白盒分析 |
| `hack-exploit` | PoC 验证/受控利用（仅授权范围） |
| `hack-forensics` | 取证分析/逆向/证据固定 |

> Hack 团队仅用于授权测试场景；所有派卡须过授权门判定（SOUL 红线）。
> [已移除] 家庭团队因家庭隐私不在此仓库。

## 领域网关原则

（2026-11-18 起）`aiteam` / `pay` / `data` 三个领域不再各设 orchestrator：三个领域网关档位已并入顶层 `orchestrator`，由顶层直接把任务派给各领域的执行档位（提交 `36df007ea`）。派单约定保存在技能 `skills/devops/domain-team-dispatch/SKILL.md`。

## 架构

```
Gateway 消息 (Matrix/Weixin/API Server/Email)
    ↓
┌─────────────────────────────────────────────────┐
│  Orchestrator（路由器 + 分解器）                  │
│  智能路由：按复杂度轻/中/重三级判定               │
└──────────────────┬──────────────────────────────┘
                   ↓
  swarm · product · ops · platform · aiteam
  pay · data · hack （8 看板）
```

## 核心特性

- **智能路由**：Gateway 消息按复杂度路由——轻量（≤2 次工具调用）直接执行，中等（3-5 次）轻量留痕，重型（≥6 次）走完整看板流程。
- **持久工作区**：任务工作区按板型默认——普通板默认共享目录（`workspace_kind="dir"`），project-scoped 板默认 worktree（`<repo>/.worktrees/<task-id>`，输出以 commit 持久化，多任务并行不冲突）；建卡时可显式改 `scratch|worktree|dir`。
- **Loop Engineering 验证门**：每次 `kanban_complete` 前必须通过验证门（从任务 body 提取验收条件，用工具验证非自述）。
- **ACP 编码委托**：编码工作通过 ACP 委托外部编码 agent（claude / codex / zcode——zcode 即本体系编码引擎 Ycode，经 `zcode-acp-server` 桥调用），worker 不直接写代码；默认 provider 由各 profile 配置决定。
- **隐私加固**：真实邮箱 → `your-bot@example.com`，用户名路径 → `/Users/YOURNAME`，密钥 → `${ENV_VAR}` 占位符。
- **单一事实源**：共享规则收敛在 `_shared/` 六层目录（调度总线/组织编排/进化记忆/专业能力/工程执行/观测治理）。
- **列门禁（opt-in）**：done 列人工审批闸可选启用——把 [`gates.template.json`](gates.template.json) 拷为 `<boards_root>/<slug>/gates.json`（与该板 `kanban.db` 同目录）。`requiredHumanApproval` 要求任务标题/正文携带人写的 `APPROVED` 判词（审批是人类产物，不是 UI 开关）；文件缺席=无门禁，存量板零行为变化。语义单一事实源=`hermes_cli/kanban_gates.py`。

## 快速开始

```bash
git clone https://github.com/issac-new/SwarmTeam.git
cd SwarmTeam

# 安装全部 profile（macOS/Linux，按 distribution.yaml 逐个导入）
for d in profiles/*/; do
  [ -f "$d/distribution.yaml" ] && hermes profile install "$d" --alias -y
done

# 或安装单个 profile（Hermes 原生导入）
hermes profile install profiles/orchestrator --alias -y
```

Windows 见 [WINDOWS-INSTALL.md](WINDOWS-INSTALL.md) / [WINDOWS-OFFLINE-INSTALL.md](WINDOWS-OFFLINE-INSTALL.md)。

### 前置条件

- 已安装 [Hermes Agent](https://hermes-agent.nousresearch.com)
  - 安装路线订正（2026-12-06）：PyPI 公网的 `hermes-agent` 最高 **0.19.0**，低于本包要求的 ≥0.22.4 基线——`pip install hermes-agent` 装不出来。请改从 hermes-agent 源码树安装：clone 上游仓 → `git checkout v1.0.2` → `pip install -e ".[all]"`。`requirements.txt` 同理（只覆盖依赖面，框架本体来自源码树）。
- `~/hermes-docker-sandbox/workspace/` 有 git 仓库（worktree 基座）
- API key 放 `~/.hermes/.env`（必填变量见 `shared/profiles.yaml` 与各 profile `distribution.yaml` 的 `env_requires`）

## 版本

当前版本：**v1.1.2-team.1**；上一条版本线：**v1.1.1-team.3**（2026-12-29 的宿主回灌内容更新，同一底座 v1.1.1；本版底座升级 v1.1.1→v1.1.2、扩展序归 1，快照内容本轮未回灌——宿主已手动升 v1.1.2（d8778557d32）但覆盖层未部署，回灌随追平部署轮）.完整三位底座版本跟随上游基线，每次底座升级后扩展序归 1。版本真源为 [VERSION](VERSION)。

完整三位底座版本跟随 `vendor/VENDOR.md` 的 hermes-agent 基线，`-team.N` 是 AIStudio 团队扩展发布序。例如历史版本 v0.23.0-team.2：**0.23.0 是上游底座版本**，**team.2 是该底座上的第二次团队扩展发布**，不是上游的 `team.2` 版本。

当前 AIStudio **1.0.40-overlay** 配套 agent teams **v1.1.2-team.1**（仓头；仓头此前为 v1.1.1-team.3，未随任何一版发布；1.0.38 资产带 v1.1.1-team.2，v1.1.1-team.1 没有随任何一版发布；1.0.37 带 v1.1.0-team.2；1.0.36 带 v1.1.0-team.1；1.0.36 带 v1.0.8-team.3；1.0.35 带 v1.0.8-team.2；已发布的 1.0.32-overlay 资产带 v1.0.4-team.1；1.0.30 带 v1.0.0-team.1，1.0.18～1.0.20 带 v0.23.3-team.2，1.0.21 带 v0.23.4-team.1，1.0.22 带 v0.23.5-team.2，1.0.23 与 1.0.24 带 v0.23.6-team.1，1.0.25 带 v0.23.6-team.2，1.0.26 带 v0.23.6-team.3，1.0.27 带 v0.23.6-team.4，1.0.28 带 v0.23.6-team.5，1.0.29 带 v0.23.6-team.6）、hermes-agent 上游底座 **1.1.2**（仓头）、yuan **v2.107.12**、Ycode **4.2.0**（仓头；已发布的 1.0.18 与 1.0.19 资产为 3.18.2，1.0.20 至 1.0.28 为 4.0.0）。各模块版本独立，yuan 与 Ycode 的版本不计入 team 扩展序。

### 本轮变化（v1.1.2-team.1，2026-12-29）

底座 v1.1.1→v1.1.2（剥皮提交 `d8778557d325`，窗口 1139 提交（11 合并）/2583 文件 +144,361/−38,416），扩展序归 1；快照内容未回灌（宿主仍 v1.1.1，追平随宿主部署另轮）；依赖面 minor 上界维持 <1.2（v1.1.0 批已提界），安装路线改 `git checkout v1.1.2`；三枚覆盖层补丁退役（上游吸收）。规格 `docs/superpowers/specs/2026-12-29-vendor-upgrade-agent-v1112.md`。

### 上一轮变化（v1.1.1-team.3，2026-12-29）

同一底座（hermes-agent v1.1.1）上的内容更新：把宿主 2026-12-27 刷新之后的已装变化回灌公开包（规格 `docs/superpowers/specs/2026-12-29-team-profile-refresh-team3.md`）。

- **技能与档位跟宿主对齐。** 770 个技能文件、11 个档位文件、4 份共享文件更新；14 个宿主新增文件带入（架构化产出工具 archify 的四个脚本、态势拓扑图取数脚本、网络门控脚本、六份安全知识条目、冷归档与看门狗参考、台账计数核验脚本）；每档第三方插件副本按宿主现行版本镜像（更新 497、新增 109，元数据 27 份）。
- **运维脚本带宿主 12 月的两处演进，密钥与家庭语境不带。** 档位运维脚本补入空壳技能自愈段（带每轮 400 个、每档 25 个的上限）；已停用的微信告警腿换成「代码保留备查、不再外发」的说明。带家庭语境与不分发团队看板名字的宿主新行 12 处不带，登记表与能力图整份不取（里面是该团队的条目）。
- **两处公开包专有的脱敏改写行锚回原位。** 增量同步与微信排障两份技能里，仓里按公开口径改写的行不被宿主原文盖掉。

同一底座（hermes-agent v1.1.1）上的内容更新；规格 `docs/superpowers/specs/2026-12-26-main-privacy-surface-closeout.md` 与 `docs/superpowers/specs/2026-12-27-post-release-followups.md`。

- **团队包里不再有本机路径。** 两份研究台账与两份技能文档带着维护者的本机用户名与卷名，现已换成 `YOURNAME`、`YOURVOLUME`；一份转换脚本与一份第三方参考件里写死的别人家目录同样换成占位符。
- **分发守门加了三道。** 已知私密取值按摘要核对、守门文件里不写字面量；家庭域标识只许出现在钉数清单里，清单现为空；不分发团队的名字只许出现在项目自己的治理记录里。守门文件也可以被仓外工具单独装载。
- **测试里的样本名换成中性名。** 两个夹具原来拿不分发团队的名字当档位名与经手人名的样本，现改为 `sample_toolchain`、`sample-arch`。

### 本轮变化（v1.1.1-team.1，2026-12-26）

上游底座由 hermes-agent **v1.1.0**（`064c0c9df2d`）升到 **v1.1.1**（`4f19896848cf`），底座升级后扩展序归 1（规格 `docs/superpowers/specs/2026-12-26-vendor-upgrade-agent-v1101-studio-v0849.md`）。窗口内 275 个提交（零合并）、604 个文件。

- **随底座进位的上游默认行为（不替你改值）：** `config.yaml` 读不出来又没有最近一次可读副本时，新的子代理派发被拒绝；压缩上下文时摘要的令牌上界从一万降到四千，未设 `auxiliary.compression.reasoning_effort` 时摘要按「低」推理强度。后一条保持上游默认（吸收总账 P279，2026-12-26 已裁决不改值）。
- **大批派发可以排队。** 新增两个可选键：`delegation.max_tasks_per_call`（0＝与并发上限相同，行为同前）与 `delegation.max_cost_usd_per_call`（0＝不设上限），默认都关。
- **本版不升级宿主安装树。** 宿主已是 v1.1.1，仓内基线本版追平。

### 本轮变化（v1.1.0-team.2，2026-12-25）

内容更新，底座维持 hermes-agent **v1.1.0**。规格：`docs/superpowers/specs/2026-12-24-team-profile-refresh.md`（团队包回灌）、`docs/superpowers/specs/2026-12-24-tech-ledger-refresh-agentteams-l061.md`（台账刷新与吸收轮）。

- **档位、技能与共享文件按宿主已装内容刷新。** 公开包上一次带入宿主变化是 2026-12-05，本版带回此后三周的演进：已有文件更新 234 个（档位 70、技能 157、共享 7），新增 71 个，另有 351 处随包的第三方插件副本镜像到宿主现行版本。与此前一致，不带宿主的 `profiles.yaml`、定时任务定义与运行态文件；各档位的 `config.yaml` 也没有按宿主刷新（包里仍是 2026-12-05 取下的脱敏副本）。
- **补上一处隐私缺口。** 自十月底首次导出起，13 个文件 22 行带着账户持有人的家庭称呼式昵称，现统一为角色泛称「账户持有人」；标识守门补了「单字加父称或母称」一类，入库文件逐个扫。
- **私有域登记条目不带。** 宿主在四个登记表里新增的私有域条目整块去掉（共 58 行）；宿主新写的 4 条通用规则改成角色泛称后保留。
- **台账复测。** 技术组件台账 65 行全量复测，并补建阿里 AgentTeams 一行（锚 v1.2.5，现行 v1.3.0）；吸收总账记 L061。
- **eda 团队不再随包分发。** 按账户持有人 2026-12-25 的指令，eda 团队退出公开包：四个登记表里的 11 个档位条目与领域条目、它的部署技能、团队章程与领域文档，以及把它当看板或团队的引用。行业选题里的提法（情报雷达、调研台账、情报数据）保留，并由守门逐文件钉死（`tests/test_distribution_exclusions.py`，规格 `docs/superpowers/specs/2026-12-25-team-package-exclude-eda.md`）。
- **各档位的主动建议定时任务统一写成关。** 上游 hermes-agent v1.1.0 起 `cron.proactive` 未设即开：智能体听到行程、截止日、要盯的价格会主动建议定时任务（批准后才保存）。配置生成器现在给每个档位的 `config.yaml` 写出 `cron.proactive: 'off'`，包里 27 份 `config.yaml` 都带这一行，两处守门钉住（`tests/test_generate_configs_guards.py`、`tests/test_cron_proactive_off.py`；规格 `docs/superpowers/specs/2026-12-25-team-cron-proactive-off.md`）。要给某个档位开，在 `profiles.yaml` 该档位下声明 `cron: {proactive: 'on'}`。
- **本版不升级宿主安装树。**

### 上一版线的变化（v1.0.2-team.1，2026-12-12）

上游底座由 hermes-agent **v1.0.1**（`1432f26bd6`）升到 **v1.0.2**（`750c82d8c6`），底座升级后扩展序归 1（规格 `docs/superpowers/specs/2026-12-12-vendor-upgrade-agent-v1002-studio-v0841.md`）。窗口内有 57 个提交、106 个文件变更：补齐 v1.0.1 缺发的全平台桌面安装包、桌面端四处修复、备份与导入、Nix 容器模式，另有 CLI 回答换行的新默认值 `answer_wrap: word`。上游完整发布说明仍要等 1.1.0，本批以本仓自己的回归矩阵为准。

- **121 枚 agent 面补丁在新基线上全部原样落位。** 目标文件被上游改过的只有 753 一枚，上游改的是那两个文件里另外两段（容器模式、CLI 回答换行默认值）。
- **除版本号外，profile、技能与依赖都没有变化。** 安装文档的检出标签改为 v1.0.2。`requirements.txt` 的上界 `<1.1` 不动，已覆盖 1.0.2。本版不动宿主安装树。

### v1.0.1-team.1 的变化（2026-12-11）

上游底座由 hermes-agent **v1.0.0**（`2e0157dd93`）升到 **v1.0.1**（`1432f26bd6`），底座升级后扩展序归 1（规格 `docs/superpowers/specs/2026-12-11-vendor-upgrade-agent-v1001.md`）。上游称其为补丁版，但窗口内有 1545 个提交、3044 个文件变更，完整发布说明要等 1.1.0 才给，本批以本仓自己的回归矩阵为准。

- **agent 基线整树替换，121 枚 agent 面补丁在新基线上重锚**：119 枚原样落位，595 与 707 两枚移植（707 在「上游与补丁在同一处各加一行导入」处两行都保留）。没有补丁目标被上游删除或改名，补丁路由表不变。
- **`hermes-desktop-plugins` 技能升到 1.0.1**：它指向上游插件 SDK 指南的路径跟着文档站从 `website/docs/` 挪到 `apps/docs/content/en/`。
- **安装文档的检出标签改为 v1.0.1。** `requirements.txt` 的上界 `<1.1` 不动，已覆盖 1.0.1。不改 profile 与宿主补丁。本版不更新宿主安装树。
- **`jsonschema` 进依赖声明。** `requirements.txt` 明确列出它：`delegate_task` 用它对 `strict_output_schema` 的产出做真校验；运行时缺它时，严格任务在任何子代理启动前就被拒绝，不再把任何能解析的 JSON 判合格。宿主网关环境本就带着 4.26.0。

### v1.0.0-team.1 的变化（2026-12-08）

上游底座由 hermes-agent **v0.23.6**（`a6d60eda2a`）升到 **v1.0.0**（`2e0157dd93`），底座升级后扩展序归 1（规格 `docs/superpowers/specs/2026-12-08-vendor-upgrade-agent-v1000.md`）：

- **智能体基线换血，agent 面补丁 122 枚在新基线上重锚**：105 枚原样落位，17 枚移植。两处默认值维持本仓现状，尽管上游 1.0.0 都改成了「不限」：一轮对话的默认步数上限仍是 200，子代理的默认步数上限仍是 250。上游新增的 `scheduled_until` 列在看板任务表里排在最后。
- **两枚补丁写入的目录上游已不再读取**：375、396 把 exa 与 semantica 的 MCP 目录清单放进 `optional-mcps/`，上游 1.0.0 删掉了这个目录。文件仍会落位，但没有代码读它；这两枚补丁退役还是改道，待裁决。
- **安装文档的检出标签改到 v1.0.0**，`requirements.txt` 的上界提到 `<1.1`。profile、技能与宿主补丁不变。本版不更新宿主安装树。

### v0.23.6-team.6 的变化（2026-12-08）

上游底座维持 hermes-agent **v0.23.6**（`a6d60eda2a`）。本次扩展发布承载 v0.23.6-team.5 资产之后落进 team/ 的内容（规格 `docs/superpowers/specs/2026-12-08-zcode-420-sync-tar-fix.md`、`2026-12-08-decisions-execution-zcode-release.md`）：

- **技术组件台账新增 ZCode 4.2.0 同步批注**（`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md`）：「二-15」一节记下基线由 4.0.0 进到 4.2.0（上游 main 头 `82a618d4`，尚无版本标签）、补丁 17 → 19（019 把桌面端的 `tar` 依赖从 7.5.13 升到 8.1.5，020 修上游一处端到端桩）、遥测 `@opentelemetry/core` 钉值抬到 2.12.0、回归矩阵新增 `yc-cli-build` 一面；变更日志加两行，同步批与同日裁决批各一行。
- **双语 README 的 Ycode 版本行改到 4.2.0。**
- 本次扩展发布不改 profile、技能、补丁与安装文档；随 AIStudio **1.0.30-overlay** 发版随包发布（规格 `docs/superpowers/specs/2026-12-08-release-v1.0.30-overlay.md`）。

### 上一轮变化（v0.23.6-team.5，2026-12-07）

上游底座维持 hermes-agent **v0.23.6**（`a6d60eda2a`）。本次扩展发布承载 v0.23.6-team.4 资产之后落进 team/ 的内容（规格 `docs/superpowers/specs/2026-12-06-host-certified-image-source-fence.md`、`2026-12-07-ten-article-absorption.md`、`2026-12-07-p143-p150-landing.md`、`2026-12-07-outcome-eval-evidence-binding.md`）：

- **`hermes-source-patch-persistence` 技能按认证镜像流程重写**（技能版本 1.2.0 → 2.0.0）：宿主安装树 `~/.hermes/hermes-agent` 自 2026-12-06 起由宿主管线按认证镜像逐补丁维护，看门狗会把树还原成镜像；旧文要求在安装树里提交、就地重打补丁，与现行规则相反。新文按认证镜像流程讲清在哪儿改、怎样登记、验收看什么、功能丢了先查哪一步，并用一张对照表把八种旧做法对应到现在的做法。
- **四个技能并入已退役宿主技能 `agent-teams-fusion` 的四个模式**：`delegation-brief-format` 1.13.0 → 1.14.0（委派前决策三问与原子 delta 执行条款）、`kanban-heavy-fusion-playbook` 1.0.0 → 1.1.0（能力变更接纳三关）、`article-methodology-fusion` 2.0.2 → 2.1.1（第 2 步补来源鉴伪与可信度四档，并补「事实与推断分离」）、`rules-effectiveness-audit` 1.0.0 → 1.1.0（防御层逐件消融纪律）。每处都写明来源与改写理由；一句与核实结论相反的话和四条总账已有对应行的 gap 没有并入。
- **吸收总账入账 L039 与 L040 两轮**（`team/shared/research/absorption-ledger.md`）：表一加两条轮次行；表二加十二行（L039 的 P143 到 P151、L040 的 P152 到 P154），并把六条与更早条目撞号的行改号（P007 到 P012 改为 P137 到 P142）。总账抬头补写取号规则（表内唯一，新号接本表最大号），守门测试在出现重复编号时判红。
- 本次扩展发布不改 profile、补丁与安装文档；随 AIStudio **1.0.28-overlay** 发版随包发布（规格 `docs/superpowers/specs/2026-12-07-release-v1.0.28-overlay.md`）。

### 上一轮变化（v0.23.6-team.4，2026-12-06）

上游底座维持 hermes-agent **v0.23.6**（`a6d60eda2a`）。本次扩展发布承载 v0.23.6-team.3 资产之后落进 team/ 的内容（规格 `docs/superpowers/specs/2026-12-06-n39-closeout-policies-team4.md`）：

- **rea-reverse-engineering 技能的 Kuna 行更新到 1.1015**（技能版本 1.7.0 → 1.7.1）：Provider 矩阵的 Kuna 行、Kuna 语义要点与 `metadata.source` 沿革改记 1.997 → 1.1004 → 1.1014 → 1.1015，保留 1.1014 可回退的说明。
- **技术组件台账补本机面机械比对第七次执行**（`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md` §二-14）：记 Kuna 1.1014 → 1.1015 升级的发布页 digest 核对与 doctor、反编译冒烟读数，其余本机组件未重测。
- **吸收总账两条政策落账**（`team/shared/research/absorption-ledger.md` 表二）：P112（OpenExecutive 新依赖发布后冷却 5 天）与 P115（x402 多收款方拆分登记 EVENTS）都记为不吸收，各附带日期的裁决依据；L035 轮次行的裁决计数不变。
- **新增 hermes 安全更新包装脚本**（`skills/devops/hermes-gateway-operations/scripts/host-safe-update.sh`；`hermes-gateway-operations` 技能文档新增「安全更新（上游发版后）」一节，技能版本 1.1.0 → 1.2.0）：检出树带着认证镜像的覆盖层时直接跑 `hermes update`，更新器会储藏并三方合并恢复，恢复出来的树与认证镜像不一致。脚本把一次更新关进可回滚的事务——停看门狗、取树写锁、还原成发行版纯净态、更新、重放认证管线、验证、等回合归零后重启网关；入口默认是预演，带 `--apply` 才动宿主，任一步不达标就回到回滚点并写回执。契约测试 52 例在临时目录里搭假宿主跑完整流程（规格 `docs/superpowers/specs/2026-12-06-host-safe-update-wrapper.md`）。**脚本尚未在真实宿主上实跑过。**
- 本次扩展发布不改 profile、补丁与安装文档；随 AIStudio **1.0.27-overlay** 发版随包发布（规格 `docs/superpowers/specs/2026-12-06-release-v1.0.27-overlay.md`）。

### 上一轮变化（v0.23.6-team.3，2026-12-06）

上游底座维持 hermes-agent **v0.23.6**（`a6d60eda2a`）。本次扩展发布承载 v0.23.6-team.2 资产发布之后落进 team/ 的内容，主体是 L038 吸收批（规格 `docs/superpowers/specs/2026-12-06-hermes-agent-local-port-and-team3.md` 的 team.3 段）：

- **四个技能文本升版**（L038 吸收）：claim-check 1.3.0 → 1.4.0（新增第 6 层三判——通话/会话类声明需一条接通佐证、既往工作声明需本回合证据（转述豁免）、重试回查以 `MAX_CHECKS = 2` 封顶，OpenExecutive #1200）；worker-completion-independence-verification 1.12.0 → 1.13.0（§10 两判——运行自述完成≠送达，写给设定者的消息由 runner 以设定者身份补送一次，OpenExecutive #1154/#1213）；prompt-injection-guard 1.5.0 → 1.7.0（v1.6 §13 短读不占检查预算、§14 read_web_page 按页开过同一道门；v1.7 §15 保存过的 URL 是连接时判据——每次连接前重校验并拒绝跟随重定向，OpenExecutive #1212/#1161、rakazo #7604）；security-tool-acceptance-testing 1.5.0 → 1.6.0（配方九：威胁模型条目按稳定编号演进记账；配方十：密码敏捷性诚实披露——算法假设显式编号、无回退明说无回退，shirudo threat-model delta）。
- **吸收总账 L038 轮次行与技术组件台账 §3.9（编码工具域 14 行）随包更新**（`team/shared/research/absorption-ledger.md`、`team/shared/research/tech-components-ledger.md`）。
- **security-tool-acceptance-testing 补齐 SKILL.md 一直引用而包里缺失的文件**：`references/quality-gate-template.py`（MIT，证据可用性门的 Python 参考实现；取宿主 2026-11-14 落地副本，卡号按本包口径脱敏）。
- **同时随包携带 team.2 资产发布后落地的 N38 清偿批与第二轮内容**（规格 `2026-12-04-n38-pending-closeout`、`2026-12-05-n38-closeout-followups`、`2026-12-05-n38-round2-decisions`）：第三方插件副本刷到宿主实际部署的修订版（hindsight 1.0.1 → 1.2.4 等约 800 文件）、人格文件/共享规则/技能/知识库仓宿主对齐（约 500 文件，含 24 个宿主独有技能带入与 8 条公开威胁情报条目）、包内存量内部标识换占位符、家庭相邻教育域整域移出公开包、各档位缺省模型统一为 glm-5.3-flash。
- **安装文档订正**：PyPI 公网的 hermes-agent 最高 **0.19.0**（2026-12-06 实测），本包各 pip 路线装不出 ≥0.22.4 基线；安装一律走 hermes-agent 源码树（clone 上游仓 → 检出 v0.23.6 → `pip install -e ".[all]"`）；`requirements.txt` 头注的基线说法订正为 v0.23.6。
- **工具钉版按宿主基线 venv 实测重对齐**（2026-12-06 `pip list`）：aiohttp 3.14.5 → 3.14.3、cryptography 50.0.1 → 50.0.0；参考区 10 个工具（defusedxml、faster-whisper、matplotlib、mcp、modelscope、pandas、pymupdf、pytest、torch、youtube-transcript-api）实测已装，回填版本号移入钉版区。
- **`patches/apply-source-patches.sh` 同步宿主管线正本**（2.0 KB 旧 stub → 宿主登记脚本全文：42 条活跃补丁清单＋树写门/技能守卫/语法门/依赖门；工作区根按本包既定裁决保持 `$HOME`，不跟宿主机器专属路径；注释里的内部卡号按包口径脱敏）。
- 随 AIStudio **1.0.26-overlay** 发版轮随包发布（规格 `docs/superpowers/specs/2026-12-06-hermes-agent-local-port-and-team3.md`）。

### 上一轮变化（v0.23.6-team.2，2026-12-04）

上游底座维持 hermes-agent **v0.23.6**（`a6d60eda2a`）。本次扩展发布承载 v0.23.6-team.1 之后落地的 profile 内容变化，全部来自 L035 吸收批（规格 `docs/superpowers/specs/2026-12-03-tech-ledger-refresh-delta-absorption.md`）：

- **权限语义**（`team/profiles/_shared/02-org-orchestration/permission-semantics.md`）：三条扩为六条——默认拒绝、类级扣减、判定写入同一决定，并补用例四至六。
- **防御模式**（`team/profiles/_shared/defensive-patterns.md`）：新增第二节——吊销关掉在途链路、恢复不提权，补三条。
- **六个技能正本升版**（OpenExecutive 线）：prompt-injection-guard 1.5.0、ccswitch-codex-provider-management 1.2.0、cybernetics-dual-lens 1.6.0、kanban-crash-recovery 1.2.0→1.3.0、kanban-worker-crash-triage-orch（失败标志补充）、delta-research-dispatch 1.2.0；另 decision-tiers 升 v1.3（`team/shared/decision-tiers.yaml`）。
- **其中三个技能与活体副本对齐**（2026-12-04，发版核验时发现）：宿主上实际安装的副本与本包在同一版本号下正文不同，本包改取宿主正文——prompt-injection-guard 1.5.0 补入 §12「自写句排除出注入检查」与更精确的 §11 判据；ccswitch-codex-provider-management 1.2.0 取带属主与 app_type 校验的四条敏感数据规则；kanban-crash-recovery 取宿主的 v1.2.0 一节，其上保留 1.3.0 的第 4–7 条。本包与宿主副本之间更大的漂移（27 份 SOUL.md、56 个 `creative/*` 技能、hindsight 插件副本、多份 `_shared` 规则文档）已列入 AIStudio 发版说明的已知问题，留给专门的同步批处理。
- 本次扩展发布不改 overlay 补丁；随 AIStudio **1.0.25-overlay** 发版轮随包发布（规格 `docs/superpowers/specs/2026-12-04-release-v1.0.25-overlay.md`）。

### 上一轮变化（v0.23.6-team.1，2026-12-02）

上游底座 hermes-agent **v0.23.5 → v0.23.6**（`a6d60eda2a`，2026-12-02 发布；2545 提交／4998 文件，本仓换血史上最大单版差量）。profile 内容零变化；overlay 补丁随新基线重锚与改道（逐件处置见 AIStudio 台账规格 `docs/superpowers/specs/2026-12-02-tech-ledger-latest-compat.md`），净基线重放 522/522 零失败幂等二连。扩展序随底座换血归 1。

### 上一轮变化（v0.23.5-team.2，2026-11-29）

上游底座维持 hermes-agent **v0.23.5**（提交 `a428f5344f`）。本次扩展发布在 agent 侧补入五份覆盖补丁：**822** 交付版本过期校验——送审后卡片被改动，照抄旧版本号与校验和的验收报告不能再让卡片完成；**823** 完成交接三支柱归一——`complete_task` 把别名 `artifacts`／`decision` 映射到 `artifacts_produced`／`decisions`，三个键缺哪个补空列表，补写了什么记在 `metadata.handoff_autofilled`（契约为本体 v1.5）；**824** 建卡默认工作区——不指定工作区类型建卡时得到按任务管理的目录，不再是没有路径的强制工作区；工作区内的声明产物按引用登记；**825** 人工审批存储全 profile 共享一份，派单健康度把「等人决策」与卡死分开计；**826** 看门狗高负载容忍，改为补丁承载并补齐配置字段与测试。重放结果为 523 枚补丁全部应用（agent 119＋studio 390＋zcode 14）。本体文件升到 v1.5。规格：`docs/superpowers/specs/2026-11-27-delivery-version-stale-guard.md`、`2026-11-29-host-hotfix-port-v0235.md`。团队目录同时承载 2026-11-29 调研卡收口批（九个技能文本升版、wih 引擎同步上游 v1.5.2 差量、六个技能正本自宿主回灌；规格 `docs/superpowers/specs/2026-11-29-ledger-delta-closeout.md`）。

### v0.23.3-team.1（2026-11-20）

上游底座 **v0.23.2 → v0.23.3**（提交 `caafe5389a`，1675 个提交、3948 个文件）。上游主要变化是会话存储层合并：根目录下 60 多个 `hermes_state_*.py` 模块并入 `persistence/` 包。覆盖补丁相应重锚：前缀链表（485）与读池存活时间（755）迁入新包，补丁路由表扩展了 `persistence/`；后续存储适配新的 `state_meta` 接口。重放结果为 489 枚补丁全部应用；运行时覆盖层 194 件全部一致。

### v0.23.2-team.1（2026-11-18）

- **升级底座并重新镜像运行时**：hermes-agent 底座 v0.23.1 → v0.23.2（规格 `docs/superpowers/specs/2026-11-17-vendor-upgrade-agent-v0232.md`），扩展序归 1。档位内容无变化；运行时覆盖层按新的注入基线重新镜像 20 个文件。16 枚补丁在新基线上手工重锚；全量重放 491 枚全部应用。
- 0.23.1 底座线上的历史版本为 v0.23.1-team.1 至 team.3。

### v0.23.1-team.1（2026-11-10）

- **升级底座并重新镜像运行时**：hermes-agent 底座 v0.23.0 → v0.23.1（规格 `docs/superpowers/specs/2026-11-10-vendor-upgrade-agent-v0231.md`），扩展序归 1。档位内容无变化；运行时覆盖层重新镜像 12 个文件。
- 0.23.0 底座线上的历史版本为 v0.23.0-team.1 至 team.2（下节）。

### v0.23.0-team.2

- **新增共享团队库与交接规则**：增加 `team/shared/team-library.yaml` 和 `team/shared/handoff-rules.yaml`，定义可复用团队族以及明确的列/角色交接契约。
- **仅前进扩展序**：hermes-agent 底座保持 **0.23.0**，只有团队扩展序从 `team.1` 进到 `team.2`；本轮没有升级上游底座。

### v0.23.0-team.1（2026-11-06）

- **仅升级底座**：hermes-agent 从 v0.22.7 升到 v0.23.0（spec `docs/superpowers/specs/2026-11-06-vendor-upgrade-agent-v0230.md`），扩展序归 1；profile 内容无变化。
- 0.22.7 底座线上的历史版本为 v0.22.7-team.1..team.3。

### 历史版本

**v0.22.5-team.1** — 2026-10-27 版本方案切换（完整底座版本 0.22.5 与当时的 hermes-agent 对齐，`-team.1` 为本仓扩展发布序；下述 v3.3.0 为旧方案最后一版）

**v3.3.0** — 2026-10-14 增量更新

- 同步 2026-10-14 融合批次：skillguard v1.2.0 供应链规则（SG-013/014/015 + 回环 fixtures）、`llm-redteam` 多轮对抗策略、`_shared` 四文件（hack-tool-registry AIG 登记、hack-knowledge-index 事实库节、output-contract Checklist 核对面、platform-skill-miner 准入门）
- 17 个根 skills 刷新到 live 状态（cost-ledger、weixin 运维系列、public-repo-release v1.2.0 等）
- 隐私复审：修复 5 处微信账号 ID 泄露（含 v3.2 起就在 `shared/profiles.yaml` 的 1 个真实 token）

**v3.2.0** — 2026-10-14 更新

- 全量刷新 40 个 profile 到 2026-10 live 状态（模型路由统一 cc-switch 本地代理）
- 新增 `[已移除]`（第 41 个 profile）：[已移除] 商业软件安装树静态逆向（REA/Ghidra；仅静态分析红线）
- root skills 库刷新；`shared/profiles.yaml` 同步为 48 profile 差异清单
- 隐私脱敏：微信/Matrix ID → 占位符，用户名主目录路径 → `/Users/YOURNAME`，卷名 → `YOURVOLUME`，私人 cron 剔除（家庭/[已移除] 类 job）

**v3.1.0** — 2026-10-12：40 profile 全量刷新，新增 hack 团队 4 profile。
**v3.0.0** — 2026-10：36 profile 跨 9 团队 + Windows 安装器适配六层 _shared 结构。
**v2.4.0** — 2026-08-01：移除禁发团队历史（git-filter-repo）。

详见 [MIGRATION-GUIDE.md](MIGRATION-GUIDE.md)。

## 许可证

个人使用分发。Skills 保留原始许可证（见 `skills/`）。

---

> English documentation: [README.md](README.md)
