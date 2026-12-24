# CI 与全路由走查遗留收口（2026-12-23）

> 吸收总账：不适用（v1.0.36 发版后回归遗留的修复，不是外来材料的吸收）

日期：2026-12-23。写给谁看：维护编排门禁沙箱、路由清单、登录落点与持续集成的开发者。

v1.0.36-overlay 发版后的回归留下五处遗留。本批逐条处置：其中两处是真实的产品缺陷（Linux 上编排门禁沙箱里的 git 起不来；登录默认落点与起始页落到 `/person`），三处是测试与工具的误判（走查工具四类误报、一处负载敏感断言、托管 macOS 运行机不接单）。读完本规格应能判断每处修复能否放行，以及哪一处是替用户做的产品决定。

## 变更

| # | 位置 | 改了什么 |
|---|---|---|
| 1 | `custom/server/sandbox/exec-sandbox.ts` | 可写白名单里的设备节点改发 `--dev-bind`（按 `stat` 判字符或块设备，不看路径前缀）；`SandboxDeps` 增 `platform`、`spawn` 两个测试缝 |
| 2 | `custom/server/orchestrator/gate-runner.ts` | 两条 git 探测都失败时，目录里有 `.git` 就写「工作区是 git 仓，但 git 在沙箱里起不来（探测退出码 N）」，不再一律写「工作区不是 git 仓」 |
| 3 | `patches/838-studio-client-start-page-landing-app.patch`（新增） | `login-redirect.ts` 默认落点 `/home`→`/app`；`router/index.ts` 的 `/home` 记录由空渲染组件改 `redirect: '/app'` |
| 4 | `scripts/regression/route-manifest.ts` | 新增字段 `expectEmptyState`，声明插件三页（`studio.pluginPage`、`studio.pluginSettings`、`studio.pluginAgentSettings`） |
| 5 | `custom/client/ide/__tests__/landing-ide.test.ts` | 前两条由文本断言改为行为断言：真执行注入态的 `resolveLoginRedirect`；核对 `/home` 记录的形态 |
| 6 | `custom/server/sandbox/__tests__/exec-sandbox.test.ts` | 新增三条 Linux 用例（设备节点用 `--dev-bind`、非设备节点不用、没有 bwrap 不起子进程） |
| 7 | `custom/server/orchestrator/__tests__/gate-runner.test.ts` | 新增「仓在而 git 起不来」用例；真沙箱用例的断言消息带上证据依据 |
| 8 | `scripts/regression/route-manifest.test.ts` | 断言 `expectEmptyState` 的声明面恰好是插件三页；断言 `studio.start` 是重定向 |
| 9 | `custom/client/matrix-chat/__tests__/jump-to-event.test.ts` | 「到头立即放弃」的耗时上界 200 毫秒→600 毫秒 |
| 10 | `.github/workflows/swarm-yuan.yml` | macOS 作业的运行机 `macos-latest`→`macos-15-intel` |
| 11 | `patches/series`、`config/mechanism-budget.json`、`vendor/VENDOR.md`、`docs/DESIGN.md` | 登记 838；补丁上限 515→516；studio 面 395 枚；`docs/DESIGN.md` 2.1 表的日常工作台入口注明登录默认落点与起始页 |
| 12 | `docs/manuals/aistudio-feature-inventory.md`、`docs/manuals/aistudio-training-and-user-guide.md` | 页面 87→86、重定向 43→44；起始页改列第十一章；培训指南投影块由 `npm run docs:sync` 重写 |
| 13 | 仓外 `tools/walk-routes-thin.mjs`（不入库） | 四类误报修订：文件名不当文案键、事件流中止不当失败请求、两类设计内 404 记告警、说明性空态有文字即到达；另补裸键正则的 `g` 标志 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 登录默认落点与起始页恢复为 `/app`（**替用户做的产品决定，可否决**） | 2026-09-18 统一导航裁决「登录后默认落点由 `/ide` 改为 `/app` 总览」（`docs/superpowers/specs/2026-09-18-unified-navigation-design.md:73`）仍在册；偏离它的是 2026-11-19 换血到 v0.8.28 时带入的上游行为，台账没记 | 备选 B＝认上游、默认落 `/person`、删 297/298 的死分支：要推翻既有裁决，且 `/person` 在二开侧栏没有入口。备选 C＝把 `/app` 登记为导航目录首位：要改服务端共用校验并迁移存量数据。本决定的代价是用户保存的导航顺序只管导航栏，不再决定起始页 |
| D2 | `/home` 记录本身改成跳转，不只改默认值 | 桌面主窗口加载的也是 `/home`（`vendor/hermes-studio/packages/desktop/src/main/index.ts:333`），只改默认值时桌面启动仍落 `/person` | 守卫里按导航顺序启动的分支（`studio.start`）自此不再触达，成为上游侧的死代码 |
| D3 | 297/298 的改判分支（`=== '/hermes/chat' ? '/app'`）不删 | 已是死分支但无害；删要重锚两枚已合入的补丁 | 留作清理项，见交付说明的待裁决 |
| D4 | 沙箱只对点名的设备节点发 `--dev-bind`，不用 `--dev /dev` | `--dev /dev` 会连带放开 `/dev/zero`、`/dev/shm`，违背 `docs/DESIGN.md` 3.6 节「唯一例外 `/dev/null`」 | 无 |
| D5 | 探测失败的说明按目录里有没有 `.git` 区分，不把 git 的报错原文写进证据 | 证据台账长期保存，命令输出可能夹带秘密（`gate-runner.ts` 头注的既有纪律） | 看不到 git 的原始报错；需要时另行复现 |
| D6 | 说明性空态用新字段，不用既有的 `allowBlank` | `allowBlank` 下真白屏也放行，三条路由的白屏回归会被静默吞掉 | 清单多一个字段；声明面由守门两头卡住 |
| D7 | macOS 作业换 Intel 标签，不标 `continue-on-error` | 两次未接单的注释是 arm64 托管机容量受限；作业内容（Bash 3.2 语法、BSD 用户态夹具）与指令集无关；`continue-on-error` 会让真失败也被忽略 | Intel 标签若日后退役，回迁 arm64。换标签后是否被接单，以合入后的运行为准 |
| D8 | `skills/swarm-yuan/docs/design-evolution.md`、`design-compendium-full.md` 里的 `macos-latest` 不改 | 前者自述为施工档案、不构成对现状的描述；后者由 `build-compendium.sh` 生成并逐字节校验，手改会破校验 | 两份档案里的 CI 矩阵表停在写作当时的标签 |
| D9 | 只放宽 `jump-to-event` 一处，其余负载敏感断言不改 | 它的上界 200 毫秒离慢路径（20 次 × 100 毫秒＝2 秒）最近，且是纯等空转，本机高负载下最容易被调度停顿顶破；其余各处见验证节的审计表 | 上界 600 毫秒仍是慢路径的三分之一，判别力不变 |

决策只记在本节。

## 验证

读数均采自本批工作树 `.claude/worktrees/ci-leftovers`（2026-12-23 22:40 起）。

**目标测试**

| 文件 | 结果 |
|---|---|
| `scripts/regression/route-manifest.test.ts` | 4 例通过（含 `studio.start` 为重定向、`expectEmptyState` 声明面恰为插件三页） |
| `custom/client/ide/__tests__/landing-ide.test.ts` | 6 例通过（含真执行 `resolveLoginRedirect`：无参、空串、协议相对地址都回落 `/app`，站内路径原样保留） |
| `custom/client/matrix-chat/__tests__/jump-to-event.test.ts` | 3 例通过 |
| `custom/server/sandbox/__tests__/exec-sandbox.test.ts` | 11 例通过 |
| `custom/server/orchestrator/__tests__/gate-runner.test.ts` | 26 例通过（含真沙箱、真 git 一例；本机为 macOS） |
| 连通守门 | `patches-series-guard` 2、`aistudio-technical-whitepaper` 6、`verify-release-manifest` 33、`studio-deps-security-837` 4（跳过 1）、`win-regression-patches-guard` 7、`ekko-skill-store-unification` 16、`version-current-values-guard` 17、`budget-retirement` 11、`sync-training-docs` 9、`regression-matrix` 50、`interactive-training-manual` 51，全部通过 |
| `node scripts/governance-lint.mjs --budget` | 0 个问题；补丁在册 516＝上限 516 |

**补丁 838 的落位**：工作树 `npm run clean` 后 `npm run inject`，结果 `status=complete`；注入态的两个文件与补丁一致。补丁由脚本从 pristine 基线文件生成（仓外 `tools/gen-patch-838.py`，每个锚点要求恰好命中 1 次）。反向核对：把注入态的两个文件退回 pristine（等于补丁缺席）后，`landing-ide.test.ts` 的两条行为断言变红，`route-manifest.test.ts` 2 例变红；重新 clean→inject 后分别回到 6 例、4 例全绿。

**Linux 沙箱（一次性容器，Alpine 3.25.1、bubblewrap 0.13.1、git 2.56.1）**：逐字复刻 `bwrapArgv` 对 `writableRoots=['/dev/null']` 生成的参数。

| 参数 | 结果 |
|---|---|
| 旧 `--bind /dev/null /dev/null` | `git rev-parse --verify HEAD` 报 `fatal: could not open '/dev/null' for reading and writing: Permission denied`，退出 128 |
| 新 `--dev-bind /dev/null /dev/null` | `rev-parse` 退出 0；`status --porcelain` 退出 0 并列出 `?? scratch.txt` |
| 新参数下仓内写文件 | 被拒（`Read-only file system`） |
| 新参数下读 `/dev/zero` | 被拒（`Permission denied`） |
| 新参数下写 `/dev/shm` | 被拒（`Read-only file system`） |
| 新参数下写 `/dev/null` | 成功 |

**没验证到的**：容器里验的是参数，不是 CI 本体；GitHub 运行机上的 bubblewrap 版本与当时的原始报错没有采集（退出 128 与报错原文来自容器复现，与持续集成工件里「证据号 `gate-T-1-nogit`、结论 conditional」的读数相符）。

**变异探针**（仓外 `tools/mutate-run.py`，六个全部被杀，原树复跑通过）

| 变异 | 被哪条用例抓住 |
|---|---|
| 到头不再放弃（改走等待重试 2 秒） | 「到头：立即放弃」用例，耗时 2045 毫秒 > 600 毫秒 |
| 清单去掉 `studio.pluginPage` 的说明性空态声明 | 路由清单生成器用例 |
| 清单多声明一条无关路由 | 路由清单生成器用例 |
| 设备节点退回普通 `--bind` | 「设备节点用 `--dev-bind`」用例 |
| 仓在而 git 起不来时仍写「不是 git 仓」 | 新增的「git 起不来」用例 |
| 反向：不是 git 仓也写成「git 起不来」 | 既有的「工作区不是 git 仓」用例 |

**负载敏感断言审计**（「耗时小于 N 毫秒」类，全仓十处）

| 位置 | 上界 | 结论 |
|---|---|---|
| `custom/client/matrix-chat/__tests__/jump-to-event.test.ts` | 200→600 毫秒 | 放宽（D9）：对照的慢路径是 20 次 × 100 毫秒＝2 秒，上界只有慢路径的十分之一，且这段是纯等空转 |
| `custom/client/loop/runcenter/__tests__/run-graph.test.ts` | 500 毫秒 | 不改：用例注释自述「纯函数性能上界，防意外 O(n²) 回归，慢机余量 50 倍」 |
| `scripts/__tests__/regression-dsl.test.ts` | 1000 毫秒 | 不改：对照的是 5000 毫秒的轮询间隔，余量 5 倍 |
| `scripts/__tests__/regression-matrix.test.ts` | 下界 900、上界 4000 毫秒 | 不改：应等约 1 秒，上界是应等时长的 4 倍 |
| `custom/server/toolpipeline/__tests__/enforce-approval-bridge.test.ts` | 2000 毫秒 | 不改：对照的是 5000 毫秒的轮询拍，余量 2.5 倍 |
| `custom/client/chat/ekko-ui/__tests__/protocol-v2.test.ts`、`protocol-patches.test.ts` | 2000 毫秒 | 不改：拒绝指数级展开的规格，修复前会挂死数小时 |
| `custom/qgate/__tests__/qgate-v131-deferred.test.ts` | 5000 毫秒 | 不改：对照的是门自身的恢复预算（演示进程的 `maxRecoveryMs: 5000`），是产品阈值不是测试余量 |
| `custom/server/knowledge/__tests__/kg-quality-gate.test.ts` | 4500、15000 毫秒 | 不改：对照的是桥睡 5 秒、20 秒不被等完；熔断分别是 300 毫秒与 8 秒 |
| `simharness/tests/harness-gate-integrity.test.ts` | 12000 毫秒 | 不改：无效令牌的请求应在 3 秒内返回（客户端超时 2 秒），余量 4 倍 |

当天本机与持续集成都没有红过这些断言。

**全路由走查**（修订后的仓外工具；`node scripts/regression/run-ide-smoke-face.mjs --face walk-routes --isolated`，自起隔离后端与前端，总耗时 273 秒）：130 条路由（86 页面、44 重定向）加 37 个阶段页签共 167 项全部到达，台账 281 行里 0 条缺陷（158 行通过、123 行告警）。与旧台账逐类对照：`/home` 现为重定向并落 `/app`（内容 540 字）；插件三页记为说明性空态（内容 26 字）；`6/posture` 不再报裸文案键；事件流中止 5 行、Matrix 凭据未配 2 行、FDE 自评门未开 2 行都记告警并点名地址；console 错误、横向溢出、错误态文案各 0 行。告警里出现过的失败地址只有事件流、注册表空态、sim fail-closed、Matrix 凭据、FDE 自评门与外部计数接口六类，全部是既有的设计内类别。**没验证到的**：表单登录后的落点没有在浏览器里实测（走查用的是开发链自动登录），依据是行为断言，以及登录页与路由守卫同用一个解析函数。台账与 168 张截图在仓外 `retro-20261223/leftovers-20261223/walk-routes-shots/`。

**合并档回归**（外置盘临时检出、带看门狗、入口并发 1，`node scripts/regression-matrix.mjs run --scope merge --no-cache --jobs 1`）：

| 轮次 | 被测提交 | 结果 |
|---|---|---|
| 第一轮（00:23–00:38，等负载窗口后起跑） | `0462836220` | 16 面 15 通过 1 失败。失败的是根测试面 1 例：`custom/server/zcode/__tests__/zcode-patch-manifest.test.ts` 把补丁系列在册数钉在 515、文件头段数钉在 995，补丁 838 入册后实数是 516、997——加补丁时漏同步的一处台账 |
| 修正后 | `cf2f881c16` | 守门改成在册 516、段数 997（提交 `cf2f881c16`，只改这一个测试文件）。从 `0462836220` 起只变了这一个文件，其余 15 面的读数对新分支尖仍有效，所以只按轴复跑根测试面（15:05–15:15）：1427 个文件通过、5 个跳过，12918 例通过、13 例跳过，0 失败 |

没验证到的：没有在最终分支尖上把 16 面一次跑完（依据是两轮之间只改了一个测试文件）。

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md`：2.1 表的日常工作台入口注明登录默认落点与起始页（不增行，行号锚点不偏移）；机制预算在册数 516；当前基线 studio 面 395 枚补丁。`vendor/VENDOR.md`：补丁台账新增 838 一行。

## 任务卡

### 完成条件

五处遗留逐条处置完毕并有读数；合并档回归通过；合入主干并推送；持续集成上 `product-tests` 不再固定红、`swarm-yuan` 的 macOS 作业被运行机接单。

### 输入与来源

v1.0.36 发版后的持续集成读数（`product-tests` 于 `53337416d7` 固定红一例；`swarm-yuan` 于 `e142bd4953` 的 macOS 作业排队 15 分钟后被取消、零步骤）；全路由走查旧台账 17 条红；2026-09-18 统一导航规格；两路只读调查的报告（登录落点、Linux 上门禁沙箱）。

### 工作流边界

在工作树 `.claude/worktrees/ci-leftovers`（分支 `fix/ci-and-walk-leftovers`）上改；不动宿主安装树与网关；一次性容器不挂任何卷、用完即弃。

### 工具与副作用

`npm run clean` 与 `npm run inject`（重放补丁链）；`npm run docs:sync`（重写培训指南投影块）；一次性 Docker 容器（`alpine:3`，`--rm`）；`node scripts/regression/run-ide-smoke-face.mjs --face walk-routes --isolated`（自起隔离后端与前端，8647/8649，跑完拆掉）；合并档回归。

### 结果与证据

验证节的读数；仓外探针定义与日志在 `/Volumes/nvme2230/home-lab/ledger-refresh-20261222/retro-20261223/leftovers-20261223/`。

### 异常与恢复

补丁重放失败：停在本分支，不带病合入。推送前门按任务卡范围拦下：先登记本批的卡再推，推完按字节归还。回退：整批合并提交回退即可，838 随 `patches/series` 一并退场。

### 验收反例

- 去掉补丁 838 后 `landing-ide.test.ts` 的行为断言应红（`resolveLoginRedirect()` 回 `/home`、`/home` 记录不是跳转）。
- Linux 上把 `--dev-bind` 改回 `--bind`，`exec-sandbox.test.ts` 应红，真沙箱用例应回到「证据号 nogit、结论 conditional」。
- `/home` 重新变成空渲染页时，路由清单守门的「`studio.start` 是重定向」应红。
