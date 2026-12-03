# R153 运行时刷新轮（2026-12-03）

> 触发：用户指令——更新升级组件台账到最新版，分析期间的差异并吸收完善；追加「包括 swarm-yuan skill 吸收借鉴和依赖的各种第三方运行时及 skill」。第十三轮同型例行轮（R124/R132/R140/R141/R142/R143/R144/R150/R151/R152 谱系），R152 后 1 天，属点名刷新型。vendor 换血（studio v0.8.35→v0.8.36）与技术组件台账批见 AIStudio 仓 spec `2026-12-03-tech-ledger-refresh-delta-absorption.md`（吸收总账 L035），本档只记运行时面。

## 一、移动面（22 行多通道查新，2026-12-03 20:43–21:20 CST 实测：7 移动 / 14 零移动 / 1 未接线记档）

探针 `scripts/upstream-probe.sh --json` 初判 13 行漂移；人工复核后其中 6 行（graphify、GitNexus、claude-mem、gsd-core、ruflo、semantica）是「版本＝基线、探针比对格式假象」的持平，真移动 7 行。npm 通道的版本与 GitHub 同名 tag 逐一对上，唯一例外是 openspec（npm 已发 2.3.0，GitHub 没有 v2.3.0 tag）。

| 运行时 | R152 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|
| ocr | v1.14.7 | **v1.14.8** | **移动**（12-03T03:54Z）。`code_search` 无匹配时报告所用搜索模式；`file_read` 区分「目录」与「文件不存在」；报告标题改用 H3／H4；去掉会拉入 tar 的 SDK 依赖 |
| openspec | v2.2.0 | **v2.3.0** | **移动**。npm 2.3.0（Version Packages #2309，12-02）；**GitHub 无 v2.3.0 tag**（git tag 面停在 v2.2.0，main 头 `7413e4142` 的 package.json 已是 2.3.0；v2.2.0…main 19c）。生命周期动作：在变更创建、应用、归档的前后挂自定义检查（`openspec/config.yaml` 的 `lifecycle:` 块，`openspec lifecycle actions` 可查）；缺技能时明确报错而不换别的方式硬做；`openspec update` 不再改动项目自有技能之外的全局技能；cross-spawn 7.1.2（Windows 命令注入通告 GHSA-ghv9-86vm-4v8m）；engines 抬到 node>=22.20.0（本机 v24.22.1 满足） |
| codex-security | npm-v0.11.0 | **npm-v0.12.1** | **移动**。0.12.0（12-03T00:52Z）：修复 diff 扫描在 Git 列出变更文件前就停止的问题、扫描默认模型改 gpt-6.1-sol／high、实验性依赖调查工作流、hosted scan 的 `baseRevision` 与 `scope.excludePaths`、`cs scans show` 区分范围内文件与已完成任务、请求 JSON／JSONL 输出时结构化参数错误走 stdout（含扫描开始前的失败）、扫描清单改读 `completedAt`、`cheaperinference` 预设移除；0.12.1（12-03T06:46Z）：默认模型回到 gpt-5.6-sol／xhigh，hosted 扫描绑定执行线程后再存草稿。本技能调用面（`scan --output-dir … --format json --fail-on-severity`，`assets/gates/security/sast-deep.sh:75`）不在变更项内 |
| impeccable | cli-v4.13.0 | **cli-v4.13.1** | **移动**（12-02T21:58Z）。MCP 服务端不再挂起：对 agent 的启动请求 5 秒内应答，各调用并行执行且各有期限；CLI 接受 Loop 的 `loop.*` 工具名 |
| pi | v1.7.0 | **v1.8.0** | **移动**（12-03T12:41Z，`867444aa6`）。git 通道跟 tag；v1.8.0 之后 main 仍高速推进（v1.7.0…main 1369c）。源码级增量调研见 `~/.hermes/shared/research/pi-harness-delta-20261203/REPORT.md`（技术组件台账 §3.2 行） |
| claude-code | v2.1.334 | **v2.1.335** | **移动**。本机已是 2.1.335（自动更新），宿主接线不变 |
| gstack | v1.106.1.0 tip 7be97d1 | **v1.106.5.0**（tag `6749a1b8`，tip `01c3a805`） | **移动**。v1.106.2.0–4.0 没有发 tag（跳号）。v1.106.5.0（12-02T20:36Z）：模型族加入 Google neon／carbon 与 `auto_escalate` 升档策略（默认开，`bin/gstack-models classify`）；AskUserQuestion 决策简报标记（`ELI10:`、`Recommendation: X because <why>`、`Pros / cons:`、`Net:`）回到精简前言；Browse 的 `cookies` 输出归入不可信页面内容边界；`/setup-gbrain` 不再把 MCP 与 Supabase 的 bearer 令牌放上 curl 命令行（改走 `0600` 的 `--config` 临时文件）；`/office-hours` 加冷读者清晰度检查（设计文档须脱离聊天历史自立，评审标出悬空的对话引用与未解释的缩写）；`/autoplan`、`/gstack-ship`、`/office-hours`、`/plan-*-review`、`/qa` 压到 2000 核心词元以内（细节移入按需章节文件） |

零移动 14 行：graphify 0.9.125（PyPI 12-02 上载）／GitNexus 1.6.12（license-risk 不追）／claude-mem 17.2.0（GitHub tag 顶同版）／comet 0.5.8／gsd-core 1.24.0／ruflo 3.82.0／superpowers v7.0.2／ECC v2.2.3／dsh dsh-v0.2.2-rc.5（npm alpha 通道 0.2.3-alpha.3 不追）／pua v3.5.1／semantica main a71639c3（钉 v0.7.0 tag 口径不变；main 290c 未发版）／mattpocock-skills v1.3.2（main 27c，tag 顶未动，镜像跟 tag 纪律不刷）／codex-cli rust-v0.173.0／diagram-design v2.6.181（上游 tags 接口连续两轮返回空，物化不动）。未接线 1 行：codegraph 基线仍为「未定」，上游 tag v1.6.7 持平，记档不进位。

## 二、吸收

**必吸收 1 项（语义落地，默认行为变更：无）。**

1. gstack v1.106.5.0 #5006「令牌不上 curl 命令行」——命令行参数对本机其他进程可见，也会进 shell 历史与命令回显。落 `references/security-spec.md` 新增 §2.7「凭据不进命令行参数」：给出 `--config <(printf 'header = …')` 与 `-H @0600 临时文件` 两种替代写法，并要求本技能的示例代码遵守同一条。两种写法 2026-12-03 在 curl 8.7.1 实测：头确实发出（httpbin 回显核对通过）。对照本仓现状：`team/skills/cybersecurity/testing-api-security-with-owasp-top-10/SKILL.md` 三处示例、三个 profile 的 SOUL.md 示例、`simharness/aipay-scenario.sh` 三处本机回环调用仍是令牌上命令行的写法——这些属于 hermes 智能体团队与推演设施的正本，按落点域另走（见记档待定 1）。本技能 `rules.d` 的 `prompt` 档会落回白名单、标志红时拦截，给所有会话加一条 curl 鉴权头规则等于改变门禁行为，本批不加。

**等效印证 6 项**（只加引用，不新增机制）：

- ocr 1.14.8「搜索无匹配时报告搜索模式」「区分目录与文件不存在」——与本仓 fail-soft 不造假、探针零匹配等于没检查是同一条纪律（AIStudio 仓规三条不变量第二条）。
- impeccable 4.13.1「MCP 服务端不挂起」——与本仓 birpc 60 秒超时根治、MCP 动作契约登记同向；属工具内部行为。
- gstack 冷读者清晰度检查——与本仓产出规范「无背景者一眼看懂」、黑话门同构。
- gstack 核心技能压到 2000 核心词元——与本技能「SKILL.md＋按需 references」是同一设计族。
- gstack AskUserQuestion 决策简报标记——与用户级规则「推荐项放首位并写明理由」同构，本技能 `references/decision-governance.md` 已载。
- openspec 2.3.0 生命周期动作——与本技能 spec-first 四层拦截（L1 宿主 hook／L2 pre-commit／L3 门禁／L4 状态机）同构，都是把自定义检查挂在生命周期节点上。

**记档待定 3 项**（进吸收总账表二，随 L035）：

1. 令牌不上命令行在 hermes 智能体团队与推演设施正本的清理（上列三处）——触发条件：下次修订这些文件时带入，或单派一张轻卡。
2. gstack `auto_escalate` 模型升档策略——触发条件：本仓模型路由与版本登记面收敛后（吸收总账 P093）再评估是否引入同形的分级升档。
3. openspec 2.3.0 生命周期动作的接线——触发条件：本仓出现以 openspec change 流程驱动的项目时。

**不吸收 2 项**：codex-security 0.12.x 的扫描默认模型与 hosted scan 协议变更（本技能只做本地 `scan` 子进程调用）；pi v1.8.0 的机制面（归技术组件台账 §3.2 行的 delta 调研，不在运行时面重复裁决）。

## 三、随批

- `assets/registry/runtimes.tsv` 7 行进位；`docs/upstream-baseline.md` 重渲；`registry-render.sh --check`、`upstream-probe.sh --offline --check` 与 `tests/test-registry.sh` 结果见 AIStudio 仓 spec 验证段。
- `scripts/src-pins.conf` gstack 随 tag 进位（`6885ba1e0` 是 annotated tag 对象，剥离后记 commit `6749a1b8`）；`scripts/offline-manifest.conf` 四行进位并加 R153 记档行。
- `references/security-spec.md` 新增 §2.7（本轮唯一的吸收落地）。
- 技能版本进位 **v2.106.0**（`CHANGELOG.md`）。
