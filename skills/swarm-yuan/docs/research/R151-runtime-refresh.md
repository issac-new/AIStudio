# R151 运行时刷新轮（2026-11-29）

> 触发：用户指令——更新 AIStudio 台账组件版本到最新版，并追加「AIStudio 及 swarm-yuan skill 等依赖或调研的第三方组件或技能、工具的版本也同步更新」。第十一轮同型例行轮（R124/R132/R140/R141/R142/R143/R144/R150 谱系），R150 后 9 天，属点名刷新型。vendor studio v0.8.32 换血与技术组件台账批见 AIStudio 仓 spec `2026-11-29-tech-ledger-latest-compat.md`，本档只记运行时面。

## 一、移动面（22 行多通道查新，2026-11-29 实测：15 移动 / 6 零移动 / 1 未接线记档）

探针 `scripts/upstream-probe.sh --json` 初判 14 行漂移（含未接线的 codegraph）、5 行持平、3 行需人工复核；下表是人工复核后的定论。npm 与 PyPI 通道的版本都与 GitHub 同名 tag 逐一对上。

| 运行时 | R150 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|
| diagram-design | v2.6.148 | **v2.6.181**（物化刷新） | **移动·物化**。6a7f19fcc→795eec47f，66 提交、取用范围 49 文件：新增类型参考七档（event-modeling/git-graph/requirement-traceability/sbgn/schedule-network/steps/unit-grid），类型数 45→52；PlantUML 导入（时序图、类图重绘）；脚本三件（export_pdf/plantuml_extract/verify_geometry）；示例 21 件；SKILL.md、references 12 档与 scripts 两件更新。几何校验器随技能包分发，自检新增「盒内文字超出宽度预算」 |
| claude-mem | v16.0.1 | **v17.0.2**（212 提交） | **移动·跨 major**（watch 席不动）。观察席支持 Codex 作配额回退；chroma-mcp 在取消读之后等写入落定再重启，重建前对账歧义的集合删除；Agent SDK 查询与语料路由加空闲与绝对期限；剪枝时为仍在运行的 Claude 进程保留缓存版本；未认证的 `/v1/info` 不再带出通道失败原因；内部投影凭据改常量时间比较 |
| graphify | v0.9.105 | **v0.9.123**（PyPI＝GitHub；409 提交） | **移动**。解析修复群：Ruby/Swift/Kotlin/VB.NET/C++、Python 参数化基类的 inherits 与继承调用、Lombok @Getter 成员、PL/pgSQL 部分解析体；tsconfig extends 与精确路径指向被扫描文件；抽取/构建/更新管线提速，输出逐字节不变 |
| gstack | v1.98.0.0 tip 350d4196 | **v1.104.2.0**（415 提交；tag 提交 778934c0，tip a299100e） | **移动**。读取被截断输出的命令一律失败、不评判半截（GST-3086/3104）；辅助钩子默认开启，破坏性命令检查改为钩子并连续补齐解析缺口（GST-3110/3169/3190/3207）；第二模型审查保留已有结果并报告中止原因（GST-3181/3188）；提交前的 `/verify` 只跑快检（GST-3150） |
| codex-security | npm-v0.10.1 | **npm-v0.11.0**（55 提交） | **移动**。依赖调查面：供给依赖栈的调查、仓库证据采集、独立复核的依赖检查、增量可利用性调查（提交标记 breaking）、可利用性报告的 Markdown 与交互 HTML 渲染、Continuum 校验从已存扫描续跑 |
| openspec | v2.1.0 | **v2.2.0**（16 提交） | **移动**。新增 `/openspec` 路由器，各技能保留为 Tab 补全快捷方式；技能改从 npm 包安装而非克隆；MODIFIED 需求超 500 字符告警；归档前先检查归档目标 |
| gsd-core | v1.22.0 | **v1.23.0**（114 提交） | **移动**。声明 executor_runtime 的计划可跨运行时派发；gsd-tools 可进程内调用（runCli）；默认关闭的 deep-verify 在 verify:pre 枚举并运行行为；执行器无条件禁止 `git reset --hard`；秘密读取守卫覆盖 find/xargs/watch 会再解释的字符串 |
| ocr | v1.13.13 | **v1.14.4**（38 提交） | **移动**。新增 CUDA/HIP 审查与 Ruby/Dhall/SQL 规则；可选的行为与影响分析；发现项按严重度排序；从钉定快照评审 GitHub PR |
| impeccable | cli-v4.8.1 | **cli-v4.12.0**（1303 提交） | **移动**。design-lookup 按需单查令牌/组件/DESIGN.md 节；design-compact 先给出长 DESIGN.md 的地图、经同意才写；font-fetch 一步自托管 Google 字体；行为测试工具把图片按图像交给模型 |
| pi | v1.5.2 | **v1.7.0**（1264 提交；中间另有 v1.6.1） | **移动**。会话即工作区：只读者端到端可读、归档即停止且恢复不自动续跑、人员管理器的邀请链接与群组 |
| claude-code | v2.1.328 | **v2.1.332**（83 提交） | **移动**。fork 仓库的 PR 不触发 @claude 提及（#111198）；本机实测同版 |
| codex-cli | rust-v0.170.0 | **rust-v0.172.0** | **移动**。Guardian V3 专责整理推理客户端与采样器；回合元数据按回合 ID 隔离；转向时保留聚合回合差分；被中断的回合关闭迟到的命令审批项；TUI 只读文档预览与源码链接的行列定位 |
| comet | 0.5.5 | **0.5.7** | **移动**。0.5.6、0.5.7 两连发，patch 跟进版 |
| ruflo | v3.78.0 | **v3.80.12**（156 提交） | **移动**。主体为产品页与 README 动画；机制面一条——balanced 模式下 SONA 返回当前精确匹配（#5044） |
| semantica | main 39cf7216 | **main a71639c3** | **移动（tip 记档）**。钉 v0.7.0 tag 口径不变；main 自 v0.7.0 后 290 提交，仍未发版 |

零移动 6 行：GitNexus 1.6.12（license-risk 不追）、superpowers v7.0.2、ECC v2.2.3、dsh dsh-v0.2.2-rc.5、pua v3.5.1、mattpocock-skills v1.3.2（tag 顶未动；v1.3.2 后 main 19 提交，按 tag 纪律不刷镜像）。未接线 1 行：codegraph 基线仍为「未定」，上游 tag 已到 v1.6.5，记档不进位。

本轮主题观察：「半截输出不算证据」在 gstack 从惯例落成硬规则（读截断输出的命令直接失败）；「审查被中止要说出原因」由 gstack 的第二模型审查落实到提示词保留；图表类型面一次扩容七档（diagram-design），其中需求追溯与进度网络两类直接对应研发文档场景。

## 二、吸收

**必吸收 0。** 对照本仓现有纪律逐条判断：

- gstack「读截断输出的命令一律失败」「第二模型审查报告中止原因」——与本仓 `not run` 不计为通过（`references/subagent-orchestration.md`）、折叠不等于删除（`references/context-engineering-layering.md`）、缺口不等于通过（`references/pstack-methodology.md`）同构，**同构不吸收**。
- gsd-core「执行器无条件禁止 `git reset --hard`」——与本仓 L1 破坏性命令门同构，不吸收。
- claude-mem 观察席与 chroma 细节、graphify 语言解析修复、impeccable 查询命令、pi 会话工作区、ruflo 产品页、comet patch、claude-code 与 codex-cli 的宿主行为——工具内部或宿主面，经适配层隔离，**不适用**。

**可选 3 项，各挂触发条件（未落）：**

1. gsd-core 的 deep-verify（verify:pre 枚举并运行行为）——触发条件：verify 门扩展行为级验收时对照。
2. codex-security 的增量可利用性调查（提交标记 breaking）——触发条件：升级本机 codex-security 之前，先回归安全扫描门的命令行调用。
3. ocr 的行为与影响分析、发现项按严重度排序——触发条件：测试验证第 5 维规则下次修订时对照。

## 三、随批

- `assets/registry/runtimes.tsv` 15 行进位；`docs/upstream-baseline.md` 重渲；`registry-render.sh --check` 33 项通过，`tests/test-registry.sh` 通过。
- `scripts/src-pins.conf` gstack 随 tag 778934c0 同步；`scripts/offline-manifest.conf` 九行进位并加 R151 记档行。
- `runtime/diagram-design/` 物化刷新，与上游 `skills/diagram-design/` 逐文件一致（326 文件）；七锚面同步，`tests/test-r122-diagram-capability.sh` 36 过 0 败。
- 技能版本进位 v2.104.0（`CHANGELOG.md`）。
- 宿主克隆面（`upstream/`，仓外不入库）：6 棵切到最新稳定 tag——claude-code v2.1.332、codex rust-v0.172.0、dsh-context v0.88.0、element-web v1.12.36、kimi-code 2.8.1、multica v0.13.0；5 棵本就在稳定版未动（deepseek-harness dsh-v0.2.2-rc.5、dsh-TUI v0.20.2、fibo master_2026Q3、routa、minimax-code）；3 棵 vendor 钉版树未动。切换前逐棵确认工作树干净。
- 本机安装面（用户同日裁决升级，已执行）：openspec 1.16.0→**2.2.0**（本机 `~/lab` 下无 OpenSpec 项目，无需逐项目 `openspec update`）、comet 0.5.1→**0.5.7**、codex-security 0.8.3→**0.11.0**（`assets/gates/security/sast-deep.sh` 用的 scan 参数在新版干跑通过）、ruflo 3.72.2→**3.80.12**、graphify 0.9.92→**0.9.123**（uv 工具；`graphify install --platform claude` 同步刷新随包技能副本，旧版由工具自存为 SKILL.md.bak）；claude-mem 的 Claude Code 插件此前登记 16.0.0 但安装目录缺失（自动更新器 11-24 升级失败留下的半成品），本日更新到 **17.0.2**（依赖 70 个包与安装标记在位；worker 随下次 Claude Code 会话启动），npm 全局的 15.11.0 是未被使用的残留。claude-code 2.1.332、gitnexus 1.6.12 与基线同版。升级前的数据与配置备份在 `~/.backup/zcode-tools-20261129/`。
- 宿主接线工具（M3）本机升级：codex 0.170.0→0.172.0，升级前确认无 codex 进程在跑，升级后 `codex --version` 回读 `codex-cli 0.172.0`；claude-code 2.1.332 本机已同版，dsh 0.2.2-rc.5 持平。
