# 2026-12-03 技术组件台账点名刷新、studio v0.8.36 换血与五条 delta 线吸收

> 吸收总账：L035
> 状态：已收口（本地 main 待合并；不推送）——规格与 pristine 基线、补丁适配、版本载体传播、运行时注册表刷新（R153）、本机工具升级、五条 delta 线的调研吸收与台账回填全部分批入库，合并档回归 16 面全过。依据用户指令「更新升级组件台账到最新版，分析期间的差异并吸收完善」＋追加「包括 swarm-yuan skill 吸收借鉴和依赖的各种第三方运行时及 skill」。同型先例：`2026-12-02-tech-ledger-latest-compat.md`（点名刷新与换血）、`2026-11-29-ledger-delta-closeout.md`（delta 收口与吸收，吸收总账 L027）。

## 变更

1. **技术组件台账按当日实测增量刷新**：以台账 §一.2 点名触发程序为准，🔴🟡 两档全量复测＋RETIRED 线复活检查（gh api compare/pushed_at 精确口径，2026-12-03 20:38–20:50 CST，实测原文存 `~/.hermes/shared/research/20261203-tech-ledger-refresh/upstream-check-a.txt`、`upstream-check-c.txt`）。相对 12-02 批的移动：**ekko-studio 发 v0.8.36**（12-03T02:16Z）；**pi-harness 发 v1.8.0**（12-03T12:41Z；v1.7.0…main 1249→1369c）；**addyosmani/agent-skills 发 0.6.19**（12-03T05:46Z，0.6.18…0.6.19＝52c，tag 即 main 头）；x402 报告头后 75→80c；mattpocock/skills 今日有新 push（v1.3.2…main 25→27c，tag 顶仍 v1.3.2）；DeepInfer main +1→+3c（集成分支 nv-dev 29c 持平）；element-web develop 144→161c（stable v1.12.36 持平）；AgentENV v0.2.6…main 33c；SkillOpt 459→461c。持平：semantica 290c、OpenExecutive v0.8.1…main 57c（85e2fd78…main 99c）、better-harness 361c、Sage 95c、Autopt 43c、Cybermes 3c／2c、ARL-Next v1.5.2 后 4c、OpenSecurity 200c、lh-harness 12c、HelixHarness 17c、harness2 18c、A2A 108c、os-taxonomy 220c。RETIRED 六线零复活（AP2 169／ACP 138／openclaw-sec 161／HexStrikeAI 122／sia 99 天；openagentontology 11-17 后零新 push）；HarnessEval-W 静默 87 天，12-06 到线；CyberStrikeAI 上游仓仍 404。
2. **hermes-studio 基线 v0.8.35 → v0.8.36**：升到 releases/latest（2026-12-03T02:16Z 发布）对应的 `aa99fd8ca`（`v0.8.36^{commit}`），谱系前进 4 提交、70 文件、+1705/−237。主题：全局模式下会话中途切换模型（coding-agents 的 zcode／dsh 对话回合与审批回合）、Person 的 BOT 编写器加「关联执行 Agent 选择器」、文档截图与移动端下载页刷新。v0.8.36 在 main 祖先链上，main 仅再领先 3 提交（不追）。整树替换 pristine 基线后按 `patches/series` 全量重放；失配补丁逐件重锚或退役（结果见「验证」第 2 条）。
3. **hermes-agent 维持 v0.23.6（`a6d60eda2a`）**：releases/latest 仍 v0.23.6（2026-12-02T05:35Z）；main 头 `403e21026` 领先属 canary 流（日更 `canary.*-v0.23.6` tag），不追。宿主 `~/.hermes/hermes-agent` 同为 v0.23.6。
4. **zcode 维持 4.0.0（`a4b44451`）**：上游 main 与钉版同一提交（12-03 fetch 实测）；本机安装版 4.1.2 属另账快照（公开源码未发布），词条快照 zcode-412 已在上批重建，本批不动。
5. **五条 delta 线做源码级增量调研**（上半日派出的四张 swarm 调研卡因宿主负载尖峰整波崩溃、零产出，本批由编排会话的子代理接手，卡面条款与冻结验收不变）：pi-harness（tag v1.7.0 → main，1369c，含 v1.8.0 发版）、OpenExecutive（85e2fd78 → v0.8.1 → main，42c＋57c＝99c）、Sage（33c48de502 → main，30c；上下文 v2.2.0…main 95c）、x402（e35bf884 → main，80c；npm @x402/core 2.33.0／PyPI 2.30.0）、addyosmani/agent-skills（0.6.18 → 0.6.19，52c；本批新增触发线）。报告落 `~/.hermes/shared/research/<组件>-delta-20261203/REPORT.md`。
6. **逐条裁决与必吸收落地**：五份报告的机制项按跨对象总规程逐条判「吸收／收缩吸收／等效印证／记档待定／不吸收」，必吸收项落仓内正本（`team/skills/`、`skills/swarm-yuan/`、`docs/superpowers/specs/` 或宿主域知识正本），裁决矩阵与落地清单见「验证」第 6 条；吸收总账写 L035 轮次行，记档待定项逐条进表二。
7. **swarm-yuan 运行时注册表刷新轮（R153）**：`skills/swarm-yuan/assets/registry/runtimes.tsv` 逐行对上游核对（探针 `scripts/upstream-probe.sh --json` 初判＋手工核对 git/materialized 通道），移动行进位、重渲 `docs/upstream-baseline.md`、写 `docs/research/R153-runtime-refresh.md`、技能版本进位；读数见「验证」第 4 条。
8. **版本与设计投影同批更新**：`vendor/VENDOR.md` 钉版行、`docs/DESIGN.md` §5.4 基线表（行内改写，文件行数不变——白皮书证据行号锚点依赖行数稳定）、设计总账 §C、驾驶舱 0.8.36-studio.1（扩展序随底座换血归 1）、README／AGENTS 基线行、培训与手册载体的当前值。整体源码包版本不动（本批无发版指令）。
9. **本机常驻工具升级**（升级前备份到 `~/.backup/zcode-tools-20261203/`）：按当日实测，落后三件——openspec（/usr/local 实装 1.16.0、/opt/homebrew 实装 2.2.0，12-02 读数取自后者；两副本同升）→2.3.0、codex-security 0.11.0→0.12.1、ocr（`@alibaba-group/open-code-review`；/opt/homebrew 实装 1.14.7，/usr/local 副本本就缺平台包二进制）→1.14.8；rea-agents 7.0.0、ruflo 3.82.0、comet 0.5.8、codex 0.173.0、graphify 0.9.125、gitnexus 1.6.12、DSH 0.2.2-rc.5、Ghidra 12.2 均持平；claude-code 本机已是 2.1.335（npm latest）；exa-mcp-server 钉 3.5.1＝npm latest。
10. **明确不做**：不发版（本轮指令不含发版与发布，打包与双通道上传另立规格）；不动宿主 `~/.hermes` 部署面（studio 换血不触及 `runtime/` 覆盖层，部署对账走检出内影子目录）；不批量升级 vendor 三树内 npm 库依赖（依赖审计关口另批）；不推送远端（推送等用户指令）；mattpocock-skills 镜像按「跟 tag」纪律不动；codegraph 保持登记不整合。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | studio 跟 releases/latest＝v0.8.36，不追 main 头 `7f1b22844` | 既有纪律：桌面稳定线以 releases/latest 为准（v1.0.x／v1.1.x 是 Android 线 tag）；v0.8.36 在 main 祖先链上有明确提交锚 | 追 main（否决：未发布态）；停 v0.8.35（否决：已发布的后继稳定版） |
| D2 | hermes-agent、zcode 两树维持 | agent 只有 canary 流无新稳定 tag；zcode 公开 main 与钉版同提交，安装版 4.1.2 的源码未发布 | 追 canary（否决：未发版流不追）；拿安装版冒充基线（否决：无源码锚） |
| D3 | 四张崩溃的 delta 调研卡改由本会话子代理并行执行，不重派 swarm worker | 上半日四卡同因 `managed_worker_failed` 死于 loadavg 161–180；编排时宿主 load 仍 14–31（他会话在跑）；用户级规则「子代理并行优先」；卡面条款、报告落点、冻结验收全部不变，四卡带报告路径关单 | unblock 重放（否决：高负载下再次整波死亡的风险实存，且占用他会话正在用的宿主资源）；放弃调研（否决：违背「分析期间的差异并吸收」指令） |
| D4 | 五条线的调研放行依据＝本轮指令「分析期间的差异并吸收完善」 | 台账契约 §一.4 要求派卡前有用户放行；本轮指令点名「分析差异并吸收」，上半日四卡的窗口仍在；addyosmani 新触发线（tag 顶超过 0.6.18 且 52c）同属「期间的差异」 | 只做原四卡（否决：会漏掉当日新发版的一条借鉴线）；记档不派（否决：与指令相悖） |
| D5 | pi-harness 以 v1.8.0 发版切分已发版面与未发版面 | 上游在卡面派发后发了 v1.8.0；台账判级以稳定 tag 为口径，swarm-yuan 注册表 git 通道跟 tag | 仍只按 v1.7.0→main 单段（否决：已发版内容与游离提交混在一起无法判级） |
| D6 | 本机工具升级以「有新稳定版且无在途进程占用」为前提，先备份 | 升级替换正在被调用的可执行文件会打断在途任务（11-29、12-02 两轮先例） | 无条件升级（否决：可能打断他会话在途任务） |
| D7 | R153 按各通道纪律进位：npm 跟 latest、git 跟最新稳定 tag、物化通道看实质差异 | 注册表既有通道纪律（upstream-baseline §三） | 一律跟 main（否决：会把未发版流写进基线） |
| D8 | 设计总账 §C 表内两行存量滞后（yuan skill、整体源码包）随本批对齐载体真值 | 表头自述「只做汇总，不替代载体」；两行的表下核对段已是新值而表行未改 | 留待下轮（否决：本批正在改这张表，顺手留下已知错值没有理由） |
| D9 | 复用 vendor-sync／inject／干跑链／既有测试链，不新增治理机制 | 现有机制可承载本轮 | 新增守门（否决：无必要，且触发机制预算） |
| D10 | 上游 v0.8.36 新增的非 ask app-server 分支用「排除法」适配：四挡非 yolo 的会话不进该分支，继续走直连路径 | 该分支档位取 `approvalRequired ? 'plan' : 'yolo'` 且不接审批钩子，而本仓 zcode 启动对象不设 `approvalRequired`——四挡（build／guarded／plan）会话第二轮起会被降成 yolo，属安全边界削弱；排除法让既有行为由构造保证不变 | 进该分支并接审批钩子（记档待定：是改进项，要先在隔离环境走查审批投递，不在换血批里夹带）；只重锚不适配（否决：留下已知的权限降级） |

## 任务卡七项

### 业务完成条件

台账 41 行按当日实测刷新；studio v0.8.36 净重放零失败、二次注入幂等、入库子树对象标识等于上游 tag 树；驾驶舱进 0.8.36-studio.1 且 `release:check` 对账绿；R153 注册表与渲染产物一致；五条 delta 线报告过四件核验，必吸收项落地并机械验收，吸收总账有 L035 行；合并档回归通过。

### 输入与来源

用户 2026-12-03 晚指令与追加；上游 releases/compare/npm/PyPI 当日实测；`vendor/VENDOR.md`、技术组件台账、`skills/swarm-yuan/assets/registry/runtimes.tsv`；四张 swarm 调研卡的卡面（t_f8ca77cf／t_b735004b／t_61b3aaa8／t_67a65379，原文存 `~/.hermes/shared/research/20261203-tech-ledger-refresh/card-bodies/`）；先例规格 `2026-12-02-tech-ledger-latest-compat.md` 与 `2026-11-29-ledger-delta-closeout.md`。

### 工作流边界

vendor 换树只走上游归档整树替换（`vendor-sync.sh`＋`VENDOR_SYNC=1`）；补丁只做上下文重锚、保持 fork 既有语义的适配或退役，不借补丁改 fork 语义；上游功能的吸收走 delta 报告的裁决矩阵，不借换血夹带；不动宿主热修目录；不批量升级 vendor 内 npm 依赖；本机工具升级先备份；delta 调研子代理只读仓内文件。

### 工具与副作用

git（worktree、`VENDOR_SYNC=1` 提交、`--no-ff` 合并）、`npm run inject`／`clean`、`node scripts/inject.mjs --check` 干跑链、vitest、`npm run regress`、`npm run release:check`、`gh api`、npm 命令行、ZCode 子代理。副作用：vendor/hermes-studio 70 文件换血；补丁若干枚重锚或退役；驾驶舱／技能版本号前进；本机三件工具升级；四张 swarm 调研卡关单。

### 结果与证据

各项读数见「验证」一节（回填于各分批提交）。

### 异常与恢复

补丁上下文失配：干跑链定位根失败，/tmp 隔离点以上游 pristine 为底座逐行精确重锚后再进正本通道；改补丁文件按行精确写回（编辑工具的宽松空白匹配会吃掉上下文行行首空格）。delta 报告不合格：退回该线补做，不以摘要充数。回滚方式：还原对应提交；基线回退同样带 `VENDOR_SYNC=1`。

### 验收反例

- 重放有失败或跳过却写「零失败」。
- 入库 vendor 子树对象标识与上游 tag 树不同却写「逐字节一致」。
- 版本载体仍有旧值而 `release:check` 没有跑。
- delta 报告只有提交计数没有逐项锚点，却按「源码级」入账。
- 把上游未发版的 main 游离提交写成已发版能力。
- 把工作区滞后造成的测试红当成代码回归，或反之。

## 验证

以下为实测回填（2026-12-03，分批补齐）：

1. **来源与基线**：v0.8.36 releases/latest 发布于 2026-12-03T02:16:00Z，tag 提交 `aa99fd8ca`（`v0.8.36^{commit}`）。暂存面与上游差量逐项吻合：70 文件 +1705/−237，文件清单与 `git diff --name-status v0.8.35 v0.8.36` 逐项一致；暂存 index 的 vendor/hermes-studio 子树 `3312d3a01903…`＝`v0.8.36^{tree}`。hermes-agent releases/latest＝v0.23.6、zcode origin/main＝a4b44451（fetch 后落后数 0）。
2. **补丁重放**：净基线 `node scripts/inject.mjs --check` 干跑链定位 2 枚失配（042 版本锚；664 在 `zcode/chat-turn.ts` 的 hunk），agent 组 119 条一次通过。逐枚处置：**042** 版本上下文行 0.8.35→0.8.36。**664**（zcode Cua 闸门）——上游在 import 块与函数体之间插入 20 行新函数 `readZcodeGlobalModelSelection`，原单 hunk 的上下文跨度被撑断，重切为两个 hunk（import 插入位 `@@ -7,4 +7,8 @@`、函数体插入位 `@@ -32,8 +36,11 @@`），尾部上下文换成上游新写的三行，插入位与语义不变。**766**（四挡启动贯通）新增一枚语义适配 hunk `@@ -43,8 +43,14 @@`：上游 v0.8.36 新增「全局模式＋已续接＋带模型/推理档」的非 ask 会话也走 app-server 的分支，其档位取 `approvalRequired ? 'plan' : 'yolo'` 且不接审批钩子；coding-agents 模块内 `approvalRequired` 只有接口声明与读取、没有赋值，该分支对非 ask 会话恒为 yolo，四挡（build／guarded／plan）会话第二轮起会被降成 yolo；适配为 `nativeModeNeedsApproval` 守卫——四挡非 yolo 的会话不进该分支，仍走直连路径按档位执行，ask 分支与 yolo／未配置档保持上游原样（决策 D10）。hunk 用「766 应用前的链后态对目标态做 `git diff --no-index`」生成，不手算行数；注入终态与目标态全文件逐字一致（7856 字节），TypeScript 转译零诊断。同批核对上游对 `dsh/chat-turn.ts`、`dsh/acp-turn.ts` 的改动只有模型值解析、不涉及权限路径。终态 clean+inject **523/523 applied 零失败**（studio 390＋agent 119＋zcode 14），二次注入命中 noop 哨兵，runtime 对账 208 相同／0 差异（worktree 影子目录，`status=complete`）。内容锁 `coding-launch-fourmode.test.ts` 新增「v0.8.36 适配锁」一例：真实补丁 8/8 通过；去掉守卫使用、守卫改恒假两种变异各红 1 例；补丁按字节还原。相关面测试（四挡、审批账本、Cua 闸门 8 个文件）49/49 通过。
3. **运行时依赖**：exa-mcp-server 3.5.1＝npm latest（持平）；semantica releases/latest＝v0.7.0、main 290c 未发版（main 头 `a71639c3b` 持平）；pua 钉 `e6e6cd2` 不动。
4. **运行时注册表（R153）**：22 行逐行核对，移动 7 行（ocr v1.14.8／openspec v2.3.0／codex-security npm-v0.12.1／impeccable cli-v4.13.1／pi v1.8.0／claude-code v2.1.335／gstack v1.106.5.0）、零移动 14 行、未接线 1 行（codegraph）。`registry-render.sh --check` 通过（upstream-baseline 状态表面积 5557B，facts.generated.conf 与注册表一致）；`tests/test-registry.sh` 13 ok／0 fail；`tests/test-doc-numbers.sh` 256 项断言 0 失败；`self-check.sh --check-only` exit 0。存量告警 1 条非本批引入：本体类型对账 `FACT_SCRIPT_LOC 10080` 与四脚本实测 10083 不等（main 同值，warn-only）。`references/security-spec.md` 新增 §2.7「凭据不进命令行参数」后 UNIVERSAL_FILES 预算 625089B 超旧上限 624640B，登记预算例外台账第 38 行并上调至 628736（README、四理论参考、`test-doc-numbers.sh` 三处同步）。`docs/research/R153-runtime-refresh.md` 裁决：必吸收 1（gstack v1.106.5.0 #5006 令牌不上 curl 命令行，落 §2.7，两种替代写法 curl 8.7.1 实测回显通过）、等效印证 6、记档待定 3、不吸收 2。技术组件台账的行刷新与 12-03 晚批注与 delta 裁决同批入账，见第 6 条。
5. **版本载体**：`npm run release:check` 通过——`docs:check` 手册投影一致（routes=130，version=1.0.24-overlay），四模块对账 cockpit=0.8.36-studio.1／agent-teams=v0.23.6-team.1／ycode=4.0.0／yuan-skill=v2.106.0。传播面 14 个文件，逐处先断言命中次数再替换，只动当前值语境：`RELEASE-MANIFEST.json`、`RELEASE-NOTES.md` 版本节首行、培训手册测试事实数组、Windows 指引、技术白皮书、研发指南、yuan 技术指南 HTML（5 处）、培训手册 HTML（meta／SVG 行 290／基线表）、交互培训页、运维参考、设计文档导读（§3.1 表与核对句）、team 双 README、离线模板说明、设计总账 §C（含 yuan 行与整体源码包行两处存量滞后订正）。守门：`version-current-values-guard` 14/14、`aistudio-complete-training-manual` 7/7、`aistudio-technical-whitepaper` 6/6、`aistudio-interactive-training-manual` 44/44、`whitepaper-motion` 12/12、`docs-ssot-guard` 7/7。orchestrator 设计正本同步：`hermes-complete-design-doc.md` 四处（:11 头部核实链、:1184 §3.8 底座三件套句、:2754 §4.40 终态台账行、:3344 附录 B 索引行），`### 4.N` 标题序列 53 条与改前逐条一致、代码围栏偶数、畸形行 0；归档卷卷首新增 `gap-20261203b-design-doc-sync` 条目；改前快照 `hermes-complete-design-doc.md.stale-pre-20261203b-sync-2136` 随卷。`gen-doc-indexes --write` 842/842、0 问题。旧值终扫（`git grep`，排除 vendor）：`0.8.35-studio.1` 与 `v2.105.0` 只剩历史叙述（1.0.24-overlay 发版记录的随包版本、旧规格、CHANGELOG、归档卷、设计正本前批括注），现值语境 0 处。
6. **delta 调研与吸收**：五线全部收口，报告落 `~/.hermes/shared/research/{pi-harness,openexec,sage,x402}-delta-20261203/REPORT.md` 与 `addyosmani-agent-skills-delta-20261203/REPORT.md`（486/410/368/497/224 行）。**四件核验复跑（主会话机械复跑，非采信自报）五线全过**：报告存在且行数、头部精确 commit 数（pi v1.7.0..e992b7fa3＝1370c 于报告自带克隆 `rev-list --count` 复现，OpenExec 42/57/99、Sage 30c/95c 精确但报告落盘后上游各 +1（21d2356916/d9d7138c5f）不入窗口、x402 80c 零漂移 tip 一致、addyosmani 91c/52c/tip 三数零漂移）、三档建议节齐备、基线过期清单引用真实基线报告节。**落地面锚点抽检**（替被配额 1308 打断的子代理收尾自检）：pi 必吸收①-⑤ 的 rules.ts:488-494（`union.size===0` 默认拒绝）/links.ts:1-6（record-then-check 注释原文）/archive.ts/RecoveryBudget.cs/sign-ins.ts:290-296（symbol 不可枚举标记）与 addyosmani B1 的 performance-optimization description、agent-first-clis.md、evals/plugin/perf-* 逐个在位。**裁决**：21 吸收／0 收缩吸收／13 等效印证／37 记档待定／36 不吸收（成色 语义 8/机制 9/效力 4），吸收总账 L035 行＋表二 P105–P118（14 行）；**必吸收 21 项全落地并机械 grep 验收**（27 组验收词全命中）：Sage 4→RSI 规格第八节（SPEC_REBIND=1 重绑）、OpenExec 5→六技能正本＋decision-tiers v1.3（提交 fe5ad3ac8）、x402 5→宿主 STANDARDS-MATRIX B1-B5（宿主无仓内正本，改前快照 `~/.backup/host-pay-agentpay-20261203/`）、pi 5→permission-semantics 三条→六条＋defensive-patterns 第二节＋提权补三条＋kanban-crash-recovery 1.3.0 第 4-7 条（提交 5874f45df）、addyosmani 1→宿主 skill-frontmatter-batch-editing 1.1.0 第七节；R153 gstack §2.7→swarm-yuan security-spec（e26437ed0）。**待用户裁决两条**（记 P112/P115）：OpenExec O7'' 新依赖发布冷却 5 天、x402 exact 拆分登记 EVENTS。**报告勘误一条**：addyosmani 报告头卡号 t_0147bf49 与「调研员 worker-researcher」不实——该线无板卡、系编排会话直派子代理；其报告实质内容经四件核验与锚点抽检成立。四张 swarm 卡带报告路径关单 done（t_24608696 原已 done，OpenExec 报告的「卡面与现状不符」疑点解清）。
7. **本机工具**：本机是双 npm prefix 并存（/usr/local 与 /opt/homebrew，PATH 前者优先），升级对两副本分别执行、先备份版本记录与回滚命令到 `~/.backup/zcode-tools-20261203/`。实测订正：12-02 批的读数取的是 /opt/homebrew 副本（openspec 2.2.0／ocr 1.14.7），而 PATH 实际解析的 /usr/local 副本更旧（openspec 1.16.0）或更新（ocr 1.14.8）——**「落后三件」的起点与台账记录不符，本批按实装现值对齐**。终态：openspec 两副本 1.16.0/2.2.0→**2.3.0**（engines ≥22.20.0 满足；`--version`/`--help` 通过）；codex-security /opt/homebrew 0.11.0→**0.12.1**（本批唯一安装通道；注意裸名 `codex-security` 在 npm 上是 0.0.2 抢注包，真身是 `@openai/codex-security`；门禁脚本同参数冒烟通过——`scan --output-dir … --format json --fail-on-severity` 的 flag 面在 0.12.1 全部在位，`--format` 选项 toon/json/yaml/jsonl 保留 json；真扫描须 API key，不在冒烟面）；ocr 两副本→**1.14.8**＋平台包 `@alibaba-group/ocr-darwin-arm64` 1.14.8——主包装后原缺平台包（慢网下 npm 静默跳过 optionalDependencies），主包自带 bin/opencodereview 是损坏占位（SIGKILL/codesign strict validation 失败），装上平台包后 `resolveNativeBinary` 走平台包二进制，`--help` 双副本通过；该平台包的 registry 元数据端点 404 而 tarball 在位，安装走 tarball URL 直装。rea-agents 7.0.0、ruflo 3.82.0、comet 0.5.8、codex 0.173.0、graphify 0.9.125、gitnexus 1.6.12、DSH 0.2.2-rc.5、Ghidra 12.2 持平；claude-code 本机已是 2.1.335（npm latest）；exa-mcp-server 钉 3.5.1＝npm latest。
8. **回归**：`npm run regress -- --scope merge` **16 面全过、0 失败、0 未执行**（2026-12-03 22:35–22:40 实测，日志 `~/.hermes/shared/research/20261203-tech-ledger-refresh/regress-merge.log`）：vitest 187s／typecheck-harness／typecheck-client／build／bundle-budget／qgate／governance-budget／**merge-invariants**（合并后静态不变量预检已过）／sim-gates／py-runtime／py-team／yuan-registry／friction-evolution／dependency-audit（studio 4 全清单内、ycode 33 清单内 30＋新出现 3 均非高危严重、清单元数据 34/34）／release-check（四模块对账 cockpit=0.8.36-studio.1／teams=v0.23.6-team.1／ycode=4.0.0／yuan=v2.106.0）／catalog-check（4.1.2，7977 键与快照一致）。
9. **未做与未验证**：①不推送（等用户指令；v1.0.24 GitHub 源码包补传仍挂上一轮发版线）；②两条政策项待用户裁决（P112 发布冷却 5 天、P115 x402 EVENTS 破例），裁决前维持现状；③子代理被打断的全量逐锚自检**已于当晚补做**：五报告 303 个 file:line 锚点在各自钉住提交上 100% 行界内、0 失败 0 未解析（basename 索引解析短路径，脚本 `~/.hermes/shared/research/20261203-tech-ledger-refresh/verify-anchors.py` 可重跑；边界说明：行界＋解析级核验，非逐锚语义比对，落地面 21 锚另行做过关键词级核验）；④pi 语义 6 的本侧执行层现状未核查（P110，须派核查卡）；⑤本机 codex-security 只做 flag 面与输入校验冒烟，未跑真扫描——核查过本会话 env 与 `~/.hermes/.env` 均 zero API key 命中，属环境不具备非步骤跳过（门禁运行时面持有 key 时可在任一小目标上补一次端到端验证）；⑥ocr 平台包 registry 元数据 404 属上游发版不一致，已用 tarball 直装绕过——下次 ocr 升级注意改走 tarball 或等上游修复元数据；⑦存量告警 `FACT_SCRIPT_LOC 10080≠10083`（main 同值，warn-only）非本批引入、未处理；⑧addyosmani 报告头卡号 t_0147bf49 不实（该线无板卡），报告实质内容经核验成立，勘误已入台账批注。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/DESIGN.md, docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md

- `docs/DESIGN.md` §5.4 基线表与基线叙述行：hermes-studio 行进 v0.8.36（行内改写，文件行数不变）。
- 设计总账 §C：hermes-studio 基线行与驾驶舱模块行进位，补一条本批核对段。
