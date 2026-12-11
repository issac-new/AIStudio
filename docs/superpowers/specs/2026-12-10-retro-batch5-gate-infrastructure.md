# 2026-12-10 批五·七门基础设施建设：架构适应度检查器、迁移安全检查器、API 面观察管线、技术债登记簿；验证器读配置不执行

## 背景

批三变更 3 把 release 档多出的 13 个缺口门逐门实测，只有 security.sast-audit 入了发布固定步序；批四变更 1 对其余十二门逐门定谳：七门（architecture.fitness、schema.migration-safety、api.contract-alignment / surface-register / consumer-matrix / contract-breaking、L5.technical-debt）的检查器本身没坏，坏在检查器依赖的基础设施从未建设——执行器指向的 `npm run arch:check` 与 `npm run db:migrate:check` 两个脚本在 package.json 不存在，四个契约门要读的 `.qgate/observations/` 观察文件没有生产管线，债务登记簿 `.qgate/registers/debt.json` 不存在。本批把这七门的基础设施逐项建起来，按批三 D3「实测 PASS 一个收一个」的口径复活入发布门池；另收批四 D3 留下的验证器读配置问题。

开工前读码确认的接入事实（custom/qgate/src）：

- command 执行器只认退出码，声明 `rawOutput` 后内核独立重解析测试报告与退出码交叉核验（exit 0 但报告含失败、测试点总数低于 `minTotal`、报告缺失或畸形，一律转 INCONCLUSIVE，command.ts:149-201）；原始报告支持 TAP 与 JUnit 两种格式（raw-evidence.ts:18）。
- contract 执行器四种模式的输入契约（contract.ts）：diff＝期望契约与观察文件的 JSON Pointer 深比较；surface＝OpenAPI 文档的端点枚举加可选内容哈希绑定；matrix＝逐消费者期望对观察到的提供方面；breaking＝消费外部差异报告 `{checked, breaking[]}`，`checked` 不为 true 即 INCONCLUSIVE。文件缺失一律 INCONCLUSIVE，不是 PASS。
- 门内多个执行器按声明顺序依次执行、互不短路（run.ts:127-155）——契约门可以在 contract 执行器之前放一个 command 执行器生产观察文件。
- 项目门 `.qgate/gates/<id>.yaml` 按 id 整体替换内置门（loader.ts:153-157），不是字段合并。
- 发布门的门池从 `qgate status --json` 枚举当前档位启用的门并逐门 `--require-pass --no-cache`（release-gate.mjs:182-200）。当前档位 vibe-fast 整域禁用 L2/L4/L5，七门要进发布门池须经 `.qgate/qgate.yaml` 的 `enableGates` 逐门复活；复活即强制——门不是 PASS 就拦发布。
- `.qgate/observations/` 在 `.qgate/.gitignore` 内（运行态），`.qgate/registers/` 入库。期望契约、消费者声明、登记簿这些需要评审的产物必须落在入库路径。

开工前实测的四项现状（决定了四个检查器各是什么形态）：

- **架构约定没有任何可执行的规则检查**。仓内没有 eslint、dependency-cruiser 一类工具（引入要经 `patches/` 入册），文档里的约定只有三条被守门测试机械化（K19 响应出口计数、K21 客户端分层隔离、store-kit 的三条存储棘轮）。K21 的扫描只认单引号的 `from '@/custom/…` 前缀，漏双引号、`@custom/`、相对路径、副作用导入与动态导入；按导入目标解析后实测，`custom/client/ia2/index.ts:19` 以副作用导入 `@/custom/cockpit/styles/theme-bridge`，是 K21 的一条盲区命中。
- **本仓没有迁移框架，也没有任何迁移文件**。门定义的触发路径（`db/**`、`**/migrations/**`、`*.sql`、`*.prisma`）在这个仓里不存在。结构演进的真实方式是：五个自有 SQLite 库（orchestrator、loop/graph 事件库、change-governance、ekko-ui surface、harness workbench）靠代码里的 `CREATE TABLE IF NOT EXISTS` 加 `try/catch` 的 `ALTER TABLE ADD COLUMN`；约 110 个 JSON/JSONL 文件存储里约 27 个带版本字段；没有任何「旧版本数据升级」测试。
- **服务端 API 面没有清单**。唯一挂载点是 `bootstrap/routes.ts` 的 `registerRoutes`（181 处 `app.use`），批二的路由政策测试靠手抄导入 88 个路由器读栈对账；上游自带的 `docs/openapi.json` 501 个路径不含任何 overlay 域。
- **挂账的事实源是按批编号的 Markdown 台账**（现行 N39，`docs/superpowers/specs/2026-12-08-systemic-retro-pending-batch.md`，17 条开口），改口径须用户明示；L5.technical-debt 门的移植规格只规定了查什么，没规定登记簿由谁维护、何时登记。

## 变更

### 1. 架构适应度检查器（`npm run arch:check` → architecture.fitness）

`scripts/arch-check.mjs`：规则表＋基线＋提示指标，规则只收「文档里有依据、现状在基线内」的四条。

| 规则 id | 判定 | 依据 | 现状 |
|---|---|---|---|
| `feature-flag-single-source` | `import.meta.env.VITE_CUSTOM_` 只出现在 `config/features.ts` | AGENTS.md 目录导航 config/ 行「特性开关单一读取点」 | 0 |
| `client-domain-isolation` | 解析导入目标后判定：`custom/client/shared` 不导入 ia2/cockpit 的代码模块，ia2 不导入 cockpit，cockpit 不导入 ia2 | architecture-ratchet.test.ts K21 头注「双向 import 只许减少」 | 基线 1（ia2/index.ts:19 的副作用导入） |
| `extension-no-bootstrap-import` | custom/server 生产代码不导入上游装配层 `bootstrap/` | 装配层导入并挂载扩展层，反向导入成环 | 0 |
| `domain-dir-naming` | custom/server 一级域目录名匹配 `^[a-z0-9]+(-[a-z0-9]+)*$` | custom/server/AGENTS.md K22 | 0 |

`client-domain-isolation` 覆盖 K21 漏掉的形态：双引号、`@custom/`、相对路径、副作用导入、动态 `import()`、`export … from`；样式资源（`.scss`/`.css`）不计。提示指标只报告不判红，立不立规另行裁决：客户端相对导入服务端目录 28 处、服务端导入客户端目录 1 处（ekko-ui/protocol-bridge.ts）、非开关类 `VITE_` 读取点 4 处。

基线 `config/arch-baseline.json`：规则 id → 允许存量。违例数不超过基线即通过，逐条列 file:line；低于基线提示可下调。基线里有而规则表里没有的条目、规则的扫描面为空，都按检查器自身错误处理（退出码 2）——检查器失效不得当通过。输出：人读摘要，`--tap <文件>` 每规则一个测试点（带 plan 与摘要注释，供 qgate 内核交叉核验），`--json`。退出码 0 全过、1 有规则超基线、2 检查器自身错误。

### 2. 迁移安全检查器（`npm run db:migrate:check` → schema.migration-safety）

`config/db-stores.json` 一份文件承载三样东西：自有库登记（五条：id、模块、打开方式）、`node:sqlite` 使用面分类（凡取用 `node:sqlite` 的 custom/server 非测试文件逐个登记为 owned / external-readonly / external-writer）、已发布库表基线（每库每表的列名、类型、非空、默认值、主键）。

基线的来历：五个库文件自 v1.0.30-overlay 起没有改动，所以「用当前代码建空库得到的库表」就是 v1.0.30 发出去的库表形状。发版时用 `--capture-baseline` 重录，两次重录之间积累的全部库表变化都受升级复演保护。

升级复演（`custom/server/lib/__tests__/db-upgrade-replay.test.ts`）每库三步：空库走开库路径得全新库表；按基线造「已发布形状」的旧库，每表种一行；用新代码开旧库得升级后库表。断言两条：全新库的每张表每一列在升级后库里都在（缺列即新增列没有升级路径），种下的行还在。复演不碰用户目录——每库的开库入口都接受临时路径或环境变量。

`scripts/db-migrate-check.mjs` 三步：登记完备性静态扫描（未登记的 `node:sqlite` 使用文件、分类与规则推导不一致，退出 1 并点名 file:line）；跑升级复演（TAP 报告落 `.qgate/observations/db-migrate-check.tap`，门的内核用 `minTotal` 核对测试点数，防复演被掏空）；透传退出码。

边界：JSON/JSONL 文件存储没有迁移框架，不入本门，登记为技术债（变更 4）。

### 3. API 面观察管线（四个契约门共用）

**枚举器** `custom/server/platform/api-surface-enumeration.ts`。静态解析装配文件 `bootstrap/routes.ts`（以及其中的 `register*(app)` 注册助手所在的模块）的全部 `app.use(…)` 挂载点；对「标识符.routes()」形态按 import 语句定位模块，用生产同款加载器（ts-node，HOME、HERMES_HOME、HERMES_WEB_UI_HOME 指向临时目录）加载模块、取 Router 实例读 stack。端点路径直接取路由层路径——`@koa/router` 在注册时已把路由器前缀并入层路径（`register` 末尾执行 `setPrefix(opts.prefix)`），枚举器不再拼接前缀。`@koa/router` 15 的嵌套路由在 `use()` 时已拍平进父路由栈，读顶层栈即得全路径。不执行 `registerRoutes` 本身——它夹带启动巡检环、Loop 子系统等后台任务。

**覆盖账**：每个挂载点必须归入三类之一——已枚举；补充登记（模块导出里取不到实例的五个：bootstrap 上下文工厂创建的 `loopRouter`、`graphRouter`、`commandPost.fleetRouter`、`graphAssembly.router`，加 matrix 注册函数内的本地 `router`；按静态正则从工厂源码抽路由并标注来源）；非 Router 中间件（手写匹配，逐个列出）。三类之并必须等于挂载点全集；出现未归类的新挂载点，检查失败并点名行号——覆盖缺口只能显式增长，不能静默。

**观察面的性质如实声明**：加载模块读注册栈，不是对运行中服务的探测。契约不设 `requireLive`，观察文件不声明 `mode`。

**驱动** `scripts/api-contract.mjs`：`observe` 产四份观察文件到 `.qgate/observations/`；`check` 把观察面对账入库登记，有差异即退出 1 并逐条列出；`write` 在确认变更后重写登记；`diff-released` 取上个发布 tag 的登记做破坏性差异（端点被删、方法被删、访问档收紧）。

**入库登记** `registries/server/api-contract.json`：已确认的端点面（方法、路径、平台访问档）、覆盖账、消费者声明。

**消费者**（matrix 门的输入）：按源码扫描四类真实消费者的端点调用——web-client（custom/client）、scripts、sim-harness、agent-runtime（runtime/ 里调本服务端的那一处）。`team/` 与 `skills/` 里的 `/api/` 字面量是第三方接口与测试夹具，不是本服务端的消费者。方法从调用写法推断（只看包住该字面量的那次调用的原文：`request`/`authFetch`/`fetch` 的选项、紧挨在路径之前的方法字面量、`curl -X`、`studio <method> <path>`），推断不出的计入未解析数、期望按提供面该路径的实际方法落定（端点级语义）；未解析数进登记做棘轮，只许减。请求字段期望本批不做，消费者期望落在端点级。

**四门接线**（项目覆盖 `.qgate/gates/`，整份替换内置模板）：对齐门＝observe 后比较入库登记的投影与观察面；面登记门＝观察面导出的 OpenAPI 文档对入库登记声明的哈希；消费者矩阵门＝消费者期望对观察到的提供方面；破坏性变更门＝对上个发布 tag 的差异报告。

### 4. 技术债登记簿（L5.technical-debt）

`.qgate/registers/debt.json`：条目引用挂账台账编号（N39-x 等），不另起一套编号——台账仍是事实源，登记簿是其中「已接受、有偿还办法」的那部分的可机检投影。每条带 description、owner、impact、repayment、severity、status；高危与逾期由门判失败（门在发布门池里是 `--require-pass`，等于高危债不能静默进发布）。清偿时删除条目，历史在 git。

守门 `custom/__tests__/debt-register.test.ts`：结构（id 唯一且形如台账编号或本仓前缀、必填字段、枚举值、日期格式、不保留 resolved 条目）与台账引用不悬空（引用的台账条目仍存在且状态不是已处理）。

登记流程：接受技术债（缓办的结构性缺陷、明知缺口先放行）时同批登记；severity 取 high 或 critical 的必须带 dueDate。流程写进本规格与本会话的长期记忆；是否升格进仓规 AGENTS.md 留待裁决。

### 5. 验证器读配置改为文本读取，不执行配置内容

批四 D3 留下的事实：`inventory-verify.sh` 为了读 `PROJECT_FORM` 一个键，把目标技能的 `scripts/precheck.conf` 整份 `source` 进来（inventory-verify.sh:51）；`inventory-update.sh` 落痕前为了读 `PROJECT_DIR` 同样 `source` 整份 conf（inventory-update.sh:145）。 conf 里的任何内容都会被当脚本执行，而且只读得到基础层——批三 6d 已把 L1/L2/L4 统一成五层链文本读取，这两处是漏网的同族分裂。

改动：两处改用 `spec-first-lib.sh` 的 `spf_conf_val`（五层链、引号感知剪注释、剥引号），与 L1/L2/L4 同一读法。`inventory-verify.sh` 从宿主 `assets/` 取库（与它本来就依赖的 `assets/inventory-dimensions.conf` 同目录，生成物成套分发）；库缺席的非常规布局下不读 conf、退全维并提示（核验面只宽不窄）。`inventory-update.sh` 按部署布局就近找库——conf 同目录（生成物 scripts/ 并置）→ 宿主 assets → 本脚本同目录——都缺则保守文本回退，不执行。骨架占位符（`<…>`）两处都视为未配置。

文本读取带来一个旧写法没有的形态：拼错或占位符的形态值会被当真实值，形态专属维度逐个不适用、只剩通用维度，核验面静默变窄却照常 exit 0（旧 `source` 语义下这类值是 bash 语法错误，读不到即退全维）。为此加一条回退：形态值命中零维度（判据＝某维度的 FORMS 含任一声明形态；通用维度对任何形态都适用，不算命中）时提示并退全维。显式 `--form` 同样适用——它此前就有「拼错即静默只跑通用维度」的同类问题。

### 6. 发布门回执的门池清单订正

批三变更 3 给回执加的 `gatePool` 取「id 以 `gate-` 开头的步骤」再截掉前缀，内建步的 id 是 `gate-basic-check` 这类简名，截出来不是门 id（应为 `engineering.basic-check`）。池内步的 id 才是 `gate-<门 id>`。订正为按步骤携带的门 id 取值，回执里只出现真实门 id。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 架构规则只收四条有文档依据的，其余耦合只作提示指标 | 规则判红等于立规，立规是用户的决定；把没有文档依据的耦合（客户端相对导入服务端目录 28 处）直接判红是替用户立法 | 四条规则面窄。提示指标让这些耦合第一次有了读数，用户可据此裁决是否升格为规则 |
| D2 | 检查器输出 TAP 并让 qgate 内核交叉核验，不只信退出码 | command 执行器声明 `rawOutput` 后，exit 0 但报告含失败、测试点数低于 `minTotal` 都转 INCONCLUSIVE——检查器被掏空（规则被删、扫描面为空）时不会假绿 | 每个检查器多一份报告文件（运行态，不入库）。备选「只认退出码」被否：那正是本批要消灭的假绿形态 |
| D3 | 迁移安全按「已发布形状的旧库→新代码」复演，而不是建迁移框架 | 仓里没有迁移文件，门定义的触发路径不存在；真实的升级手段就是开库路径里的 CREATE IF NOT EXISTS 加 ALTER。复演直接验这条路径，不新造机制 | 只覆盖五个自有 SQLite 库；JSON 存储不入门，登记为债。备选「引入迁移框架」被否：为过门新造一套迁移体系是手段压倒目的 |
| D4 | 基线取自当前代码的空库，并写明其来历 | 五个库文件自 v1.0.30-overlay 未改动（`git diff` 为空），当前空库即已发布形状 | 发版时须 `--capture-baseline` 重录；不重录则两次发版间的变化累积受检，只多不少 |
| D5 | 验证器读配置走文本读取，不给 L3 的整份 `source` 加语法白名单 | 两处验证器只需要一个键，文本读取既去掉执行又补上五层链，没有新增机制。precheck.sh 的三处 `source`（precheck.sh:416/1090/1116）是 L3 把 conf 当整份 shell 配置消费（数组、默认值都可能合法出现），白名单对分布式技能的存量项目是破坏性变更，且 conf 是项目自己写的配置 | L3 的 `source` 语义本批不动，是否收紧留待裁决（见交付说明）。备选「读取前做语法白名单」被否：白名单只能拒绝不能读取，读一个键不需要执行任何内容 |
| D6 | API 面枚举「静态解析挂载点＋加载模块读栈」，不执行 `registerRoutes` | `registerRoutes` 夹带 `startInspectorIfEnabled()`、`initLoopSubsystem()` 等后台任务（routes.ts:674-728），门里执行它等于在准出链里起巡检环；只加载路由模块、HOME 指向临时目录，不碰用户目录 | 工厂或注册函数内创建的五个路由器取不到实例，走补充登记（静态抽取，标注来源）。备选「进程内起完整 Koa app」被否：副作用与隔离成本都高，且没有现成夹具 |
| D7 | 覆盖缺口显式登记且机检，不追求枚举器「全覆盖」 | 手写匹配中间件没有路由栈可读，工厂路由器取不到实例——硬凑全覆盖只能靠猜。三类之并必须等于挂载点全集，新缺口出现即失败，缺口只能显式增长 | 登记文件里有一个人工维护的覆盖账。备选「只报已枚举部分」被否：那正是「扫描面小于分发面」的同类缺陷 |
| D8 | 消费者期望从源码扫描得出，不手写第二份清单 | 端点在调用处是内联字面量，没有中央常量表；手写清单必然与代码漂移 | 方法靠推断；推断不出的按提供面该路径的实际方法落期望（端点级语义）并进未解析数棘轮——这类期望出自提供面自身，没有核验力，如实计入读数；请求字段期望本批不做 |
| D9 | 债务登记簿引用台账编号，不取代 Markdown 台账 | 台账是用户 2026-11-03 立的口径，改它要用户明示；登记簿只做可机检投影，引用悬空由守门测试拦 | 两条记录并存，靠守门测试保证不脱节 |
| D10 | 登记端点面必须对平台路由政策清单逐条交叉核对（守门 `custom/__tests__/api-contract-policy-crosscheck.test.ts`） | 观察面与登记面出自同一份枚举代码，对账恒一致，证明不了路径正确。2026-12-12 独立验收实测：枚举器读栈时把路由器前缀又拼了一遍（层路径已含前缀），1431 个端点里 739 个路径叠写，路由政策 397 条里 384 条指向不存在的端点，而七门全部 PASS。路由政策清单是批二逐条对真实 Router 栈验证过的独立事实源 | 多一道只读守门：每条政策恰对一个端点且访问档一致、带访问档的端点数等于政策条数、登记里没有叠写路径。备选「只修读栈、不加守门」被否：同类错误换个形态还会静默复发 |

## 验证

- [x] 变更 5（读数采集于 2026-12-10，工作树 `fix-retro-batch5-gate-infrastructure`）：`test-inventory-verify.sh` 新增态 25（conf 含命令替换 → marker 不出现，输出与显式 `--form backend` 逐字节一致）、态 26（覆盖层 `precheck.patch.conf` 的 PROJECT_FORM 胜出）、态 27/27b/27c（占位符与拼错形态退全维且形态专属维度有核验行、回退有提示；多形态部分命中不误回退）；`test-inventory-update.sh` 新增态 10a（库缺席走保守回退）、10b（生成物布局走库）、10c（覆盖层胜出——10a/10b 的值在回退下也能读对，区分不了走库与走回退，10c 只有走库才读得到）。两测试文件全绿，`/bin/bash` 3.2.57 下同样全绿。swarm-yuan 0-2 级全量 119 通过 / 0 失败。
- [x] 变更 5 变异探针 4/4 被逮住（逐字节还原并核对）：验证器退回 `source` → 态 25/26 红；去掉零命中回退 → 态 27b 红；更新器退回 `source` → 态 10a/10b/10c 红；更新器永不走库 → 态 10c 红。首版态 27 断言拿通用维度当判据，对回退不敏感（探针 M2 逮不住），改写为形态专属维度后才成立。
- [x] 变更 1（读数采集于 2026-12-10，主会话独立复跑）：`node scripts/arch-check.mjs` 真树退出码 0，四规则违例 0/1/0/0（唯一违例=规格所写 `custom/client/ia2/index.ts:19` 副作用导入），提示指标 28/1/4 与规格一致；`--tap` 输出经 qgate 内核 `parseTAP` 实解析（total 4/pass 4）；目标测试 16/16；变异探针 4/4 被逮住（漏副作用导入形态、基线比较反转、自身错误退出码改 0、样式豁免删除），还原逐字节一致。
- [x] 变更 2（主会话独立复跑）：`node scripts/db-migrate-check.mjs` 真树退出码 0，登记完备性扫描 43 个 node:sqlite 取用文件（owned 5/external-readonly 33/external-writer 5），升级复演 19 测试点=5 库×19 表全绿，TAP 经内核 `parseTAP` 解析通过；`--capture-baseline` 两次实录逐字节一致；复演测试 25/25；变异探针 4/4（行丢失负例、require 引用形态、分类一致性旁路、capture 漏 dflt）。vitest 3.2.7 的嵌套 TAP 报告经折平为单层 plan 后落盘（内核解析器只认单层 plan）。
- [x] 变更 3（主会话实施）：`node scripts/api-contract.mjs observe`——挂载点 184（枚举 159＋补充 5＋中间件 20，未归类 0）、端点 1431（补充登记静态 44）、路由模块加载错误 0；消费者扫描基线：未解析方法 373、未匹配字面量 339（只许减棘轮，入登记）；`registries/server/api-contract.json` 建账（含 contentSha256 绑定、覆盖账签名、releasedTag=v1.0.30-overlay）；`check` 对账一致；四门逐门 PASS。实施中修复三处扫描缺陷（均由测试暴露）：`slice(4)` 键切分对五字符方法名（POST/DELETE/PATCH）切出前导空格永不命中；字面量捕获不按引号对走漏模板插值判定；归一按「方法+路径」致非 GET 消费者永不命中，改按路径归一＋未解析方法的期望按提供面实际方法落（端点级语义）。变异探针 5/5（收紧方向反转、棘轮 `>`→`>=`、归一去前缀回退、枚举器 `/router` 误报复活、extraModules 合并被砍），还原逐字节一致；测试 15/15（枚举器 10＋驱动 5）。
- [x] 变更 4：`.qgate/registers/debt.json` 初始 19 条（批四定谳 12 门＋N39 留待立项 8 条中的开口项，全部 medium/open）；七门实测 PASS 后按登记簿清偿纪律删除 7 条 retro-batch4-gate/* 条目（12 条在册：语境门 4＋N39 8）；守门 7/7（结构＋引用不悬空）；status 枚举与执行器源码锚死（open|in-progress|resolved，写 accepted 会判 malformed）。
- [x] 变更 6：gatePool 改按步骤携带的门 id 取值（内建步不进池、池内步产出真实门 id）；测试 18/18（修复前新两例红）；变异探针 3/3（截前缀复活、内建步按形态收池、内建门步混池）。
- [x] 七门逐门实测：`qgate run <id> --require-pass --no-cache` 七门全 PASS（architecture.fitness、schema.migration-safety、api.contract-alignment、api.surface-register、api.consumer-matrix、api.contract-breaking、L5.technical-debt），`.qgate/qgate.yaml` enableGates 复活（gates 49、enabled 17）；机制预算 +3 scripts（56 npmScripts/82 scripts 上限随批），回归矩阵无新面（三个新测试文件均落已登记面）。
- [x] 变更 3 订正（读数采集于 2026-12-12，分支 `fix-api-surface-prefix-doubling`，起因是独立验收）：合入版本的登记里 1431 个端点有 739 个路径叠写——枚举器读栈时把路由器前缀又拼了一遍，而 `@koa/router` 15.5.0 的 `register` 末尾执行 `setPrefix(opts.prefix)`，层路径已含前缀。连带后果：带访问档的端点只有 13 个，路由政策 397 条里 384 条指向不存在的端点，消费者矩阵门通过时只核对了 63 条调用。七门全 PASS 证明的是自洽，不是正确（观察面与登记面出自同一份代码）。订正四处：`routerEndpoints` 直接取层路径；方法推断只在包住该字面量的那次调用的原文里找标记（旧实现取本行加上一行，紧邻两行的标记互相污染），并认位置参数形态 `call('POST', 路径, 请求体)`；字面量归一改按路径段匹配（旧实现的字符串前缀会把更长的字面量错归到较短的接口）；新增守门 `custom/__tests__/api-contract-policy-crosscheck.test.ts`。订正后读数：`observe` 挂载点 184、端点 1431、叠写 0，带访问档 397（公开 7、登录 295、档位 3、超管 92，与路由政策清单逐档相等），消费者未匹配字面量 339 降到 24、未解析方法 373 降到 238，四类消费者的期望在提供面里缺失 0 条。守门在旧登记上三条全红（384 条政策悬空、13 个带访问档端点、739 条叠写路径），订正后全绿；`custom/server/platform/__tests__/api-surface-enumeration.test.ts` 11 条、`scripts/__tests__/api-contract.test.ts` 5 条、`scripts/__tests__/api-contract-consumer-scan.test.ts` 10 条、守门 3 条全绿；服务端类型检查 0 错；`custom/__tests__` 369 条、`scripts/__tests__` 603 条全过；四个契约门逐门 PASS；变异探针 7/7 被逮住（读栈退回叠拼、登记访问档被改、端点路径被改、路径被叠写、推断退回看上一行、归一去掉段数检查、位置参数规则失效），还原逐字节一致。

## 设计文档影响

DESIGN_SYNC: touched（docs/DESIGN.md）

- 6.3 节验证分层里的发布准出描述随门池变化同步（新增入池的门、迁移与架构检查器、API 面登记）。行数不变——该文件行数被白皮书锚点引用。
- 其余无。

## 任务卡

### 完成条件

十二个缺口门里因基础设施未建而无法通过的七个门，各自依赖的检查器、观察管线与登记簿建成，逐门实测为 PASS，并经 `.qgate/qgate.yaml` 的 `enableGates` 复活进发布门池：`npm run arch:check`、`npm run db:migrate:check`、API 面观察管线（枚举器、入库登记、四个契约门）、债务登记簿。同批收掉三项：两个验证器读配置不再执行配置内容；发布门回执的门池清单只出现真实门 id；登记端点面对平台路由政策清单逐条交叉核对。

### 输入与来源

本规格「背景」节记录的接入事实（`custom/qgate/src` 的执行器契约）与四项现状实测；规则依据取自 `AGENTS.md` 目录导航 config/ 行、`architecture-ratchet.test.ts` 的 K21 头注、`custom/server/AGENTS.md` 的 K22；平台路由政策清单 `registries/server/platform-route-policy.ts`（批二已逐条对真实路由栈验证）；挂账台账 `docs/superpowers/specs/2026-12-08-systemic-retro-pending-batch.md`；订正的输入是 2026-12-12 的独立验收读数（「验证」节的变更 3 订正条）。

### 工作流边界

改动面是三份检查器脚本 `scripts/arch-check.mjs`、`scripts/db-migrate-check.mjs`、`scripts/api-contract.mjs`，枚举器 `custom/server/platform/api-surface-enumeration.ts`，两份基线 `config/arch-baseline.json` 与 `config/db-stores.json`，入库登记 `registries/server/api-contract.json`，债务登记簿 `.qgate/registers/debt.json`，六个项目覆盖门 `.qgate/gates/`，`package.json` 的两个脚本，`config/mechanism-budget.json`，`skills/swarm-yuan/scripts/` 的 `inventory-verify.sh` 与 `inventory-update.sh` 及其测试，`scripts/platform/release/release-gate.mjs`，以及各自的测试与本规格、`docs/DESIGN.md`。枚举器只读 `vendor/` 里的装配文件，不改 `vendor/**`；不执行 `registerRoutes`；不建迁移框架（D3）；不改挂账台账的口径（D9）。

### 工具与副作用

枚举器在子进程里用 ts-node 加载路由模块，加载前把 HOME、HERMES_HOME、HERMES_WEB_UI_HOME 指向临时目录，结束后恢复并删除临时目录；被加载模块留下的定时器与句柄由子进程显式退出回收。升级复演只在临时路径上建库，不碰用户目录。`node scripts/api-contract.mjs write --yes` 会整份重写入库登记，只能在差异评审之后执行。机制预算里 npmScripts 与 scripts 各加 3，上限随在册数上调；三个检查器脚本与债务登记簿在预算的退役登记里各有一条（判定器为文件是否仍在）。本批给发版流程留下两个要人做的动作：打完发布标签后把登记里的 `releasedTag` 改成新标签；发版时用 `--capture-baseline` 重录库表基线。

### 结果与证据

本规格「验证」节记录各变更的真树读数、变异探针（变更 1 四条、变更 2 四条、变更 3 五条与订正七条、变更 5 四条、变更 6 三条）、七门逐门实测与合并档回归。

### 异常与恢复

检查器自身出错时退出码是 2（基线里有规则表没有的条目、扫描面为空、路由模块加载失败、补充登记抽取不完整），门禁内核按未定处理，不当作通过；先看点名的文件与行号。观察面对不上入库登记时 `observe --check` 退出 1 并逐条列出差异：端点有增删就先评审（新路由是否登记了路由政策、有没有消费者调用），确认后再 `write --yes`。交叉核对守门变红说明登记与路由政策清单对不上，修枚举器或政策清单，不改守门。架构规则违例数超过基线时，修违例或经用户裁决后上调基线，检查器自己不放宽。

### 验收反例

枚举器读栈时把路由器前缀再拼一遍，登记里出现 `/api/x/api/x/y` 形态的路径，守门与门仍通过，判红例：交叉核对守门须点名叠写路径与悬空的政策条目。架构检查器的规则表被删空或扫描面为空却退出 0，判红例：须退出 2。升级复演被掏空、测试点数低于 `minTotal`，判红例：门须转为未定。债务登记簿里出现 high 或 critical 而没有 `dueDate`，或引用的台账条目不存在，判红例：守门与门须拦。`precheck.conf` 里带命令替换，验证器读配置时执行了它，判红例。发布门回执的 `gatePool` 里出现内建步的简名（如 `basic-check`），判红例。
