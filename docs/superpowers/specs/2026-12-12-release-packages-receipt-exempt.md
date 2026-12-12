# 打包前一致性闸对准出回执的豁免（2026-12-12）

## 变更

**现象**：v1.0.31-overlay 是批判式复盘批三合入后的第一次真实发版。批三给打包器加了两道检查：打包前工作树必须干净（只豁免 vendor 注入态），准出回执 `.qgate/release-gate.json` 的 `commit` 必须等于当前 `HEAD`。这两道检查在真实仓库里无法同时满足：

- 回执是入库文件。它自 2026-11-05（`a156ed391`）起受 git 跟踪，v1.0.27 至 v1.0.30 每次发版后都随「发版后回填」提交入库，留档「被发布的提交过了准出链」。
- 准出链在当前 `HEAD` 上跑完，必然改写回执（`commit` 字段写入当前提交号）。于是工作树变脏，被第一道检查拒绝。
- 把改写后的回执提交，`HEAD` 就换了，回执里的 `commit` 落后于 `HEAD`，被第二道检查拒绝。

**为什么测试没有发现**：守门测试 `scripts/__tests__/release-packages-consistency.test.ts` 的一次性夹具把回执建模成被忽略的运行态文件（夹具的 `.gitignore` 写了这条，注释写「生产形态：回执是运行态文件」），七态全绿；仓库实况是入库文件，夹具与实况不符。

**修复**：

- `scripts/make-release-packages.mjs` 的脏树判定对回执这一个文件按路径豁免：`git status --porcelain -- . ':(exclude)vendor' ':(exclude).qgate/release-gate.json'`。回执不是产物源码，打包只取提交树，它的未提交改动不会让包与被验收的树不同。
- 回执自身的新鲜度不放松：紧随其后的回执校验（`status` 为 `complete`、`commit` 等于 `HEAD`、门池清单非空）照旧，打包器随后在当前树上再跑一遍准出链也照旧。
- 守门测试补两态：入库的回执被准出链改写时放行（生产形态）；回执之外的 `.qgate` 文件有未提交改动时仍然拒绝（钉住豁免面的宽度）。原有「非 vendor 改动未提交则拒绝」的断言不改。
- `docs/DESIGN.md` 6.4 节准出链一句同步写明回执豁免。

**同日扩展（规格 `2026-12-12-release-chain-live-closeout` 的 B 项）**：准出链逐步试跑查出链内还有一步会改写入库文件——「抽查审计记录」（`node scripts/audit-sample.mjs --record`）往入库账本 `.swarm-yuan/audit-samples.jsonl` 追加一行。豁免面因此从回执一份扩到两份，仍按文件名逐个列出：`git status --porcelain -- . ':(exclude)vendor' ':(exclude).qgate/release-gate.json' ':(exclude).swarm-yuan/audit-samples.jsonl'`。守门测试再补两态：入库的抽查账本被追加则放行；抽查账本之外的 `.swarm-yuan` 入库文件（如规格收据台账）有未提交改动则仍然拒绝。设计正本那一句同步改成「准出链自写的两份入库账」。

**本批不做**：不把回执改成不入库。`.qgate/.gitignore` 列了它，`AGENTS.md` 写「`.qgate/` 入库仅 `qgate.yaml` 与 `gates/*.yaml`」，与它入库并按版回填的事实不一致。入库副本兼作发版证据，去留是取舍，列入待裁决。

## 决策记录

- **D1 豁免回执，不取消它的入库状态**。取消入库同样能让链走通（回执变成被忽略的运行态文件，夹具与实况也就一致了），但它改变两件事：源码包不再带上一版的准出回执，新克隆里没有这份文件；四个版本的「发版后回填」先例也要改口径。发版前夜取影响面小的改法，入库与否留给用户裁决。
- **D2 豁免面按文件名逐个列出，不到整目录**。写下这条时认为准出链在运行中改写的入库文件只有回执一份（其余产物如 JUnit 报告、证据流水都在忽略清单里）；同日逐步试跑后扩为回执与抽查审计账本两份（见「变更」末段）。按文件名而不是按 `.qgate/`、`.swarm-yuan/` 整目录豁免，登记表、任务卡、规格收据台账、复发账本这类入库文件有未提交改动时照样拒绝。
- **D3 不在打包前把回执「预先提交好」来绕开**。回执的 `commit` 字段是它所在提交的哈希，不可能预先写对；把 `status` 或 `commit` 校验放宽则回到批三要堵的「验收在 A 提交、打包在 B 提交」。豁免只拿掉一个不可能满足的条件。

## 验证

- 守门测试 `npx vitest run scripts/__tests__/release-packages-consistency.test.ts`：9 用例通过（原七态加本批两态）。新加的入库态用例先断言夹具前提成立（`git status --porcelain` 对回执导出「 M」），再断言打包器既不以脏树拒绝、也不以回执不可用拒绝。
- 变异探针（改坏打包脚本后单跑本文件，再还原复跑）：① 去掉回执豁免（批三原样的判定）→「入库的回执被准出链改写」1 例红，其余 8 例过；② 豁免面放宽到整个 `.qgate` 目录 →「回执之外的 .qgate 入库文件有未提交改动」1 例红，其余 8 例过。还原后 9 例通过。探针①做过两次：第一次的改法把脚本改出了语法错误，九例全红，不算数；按「只去掉那一段路径排除」重做后读数如上。
- 相邻面（设计正本一句改动、设计文档索引重生成之后）：`docs-ssot-guard`、`interactive-training-manual`、`gen-doc-indexes`、`version-current-values-guard`、`aistudio-technical-whitepaper` 五个文件 88 用例通过；`node scripts/maintenance/gen-doc-indexes.mjs` 0 项问题。
- 真实链路：回填读数记发版规格 `2026-12-11-release-v1.0.31-overlay.md`（准出链跑完后回执为未提交改动时打包器放行）。
- 同日扩展后：守门测试 11 用例通过（九态加抽查账本两态）。变异探针：去掉抽查账本豁免 →「入库的抽查审计账本被准出链追加」1 例红，其余 10 例过；`.swarm-yuan` 按整目录豁免 →「抽查账本之外的 .swarm-yuan 入库文件有未提交改动」1 例红，其余 10 例过。还原后 11 例通过。

## 设计文档影响

DESIGN_SYNC: touched —— `docs/DESIGN.md` 6.4 节准出链一句（「正式打包前须工作树干净〔vendor 注入态豁免〕且回执 commit==HEAD」）补回执豁免，与本批实现同提交。
## 任务卡

### 完成条件

准出链在当前提交上跑完、回执带着该提交号处于未提交状态时，打包器的一致性闸放行并进入回执校验；回执之外任何非 vendor 文件有未提交改动时仍然拒绝打包；回执过期、缺席或缺门池清单时仍然拒绝。

### 输入与来源

v1.0.31-overlay 发版轮对发版链的逐步核对；`scripts/make-release-packages.mjs` 的两道检查；`scripts/platform/release/release-gate.mjs` 的回执落盘；`git ls-files .qgate/release-gate.json` 与该文件的提交史（自 `a156ed391` 入库，v1.0.27 至 v1.0.30 四次发版后回填）；守门测试夹具第 25 行与第 41 行注释。

### 工作流边界

只改打包器的脏树判定一处、守门测试两态、设计正本一句，外加发版说明一条。不改回执校验的三个条件；不改准出链本身；不改回执的入库状态；不改 `.qgate/.gitignore`。

### 工具与副作用

`npx vitest run scripts/__tests__/release-packages-consistency.test.ts`（一次性 git 夹具，不碰真实仓库）。真实链路由发版轮的 `npm run release:gate` 与 `npm run release:packages` 走到，读数记发版规格。

### 结果与证据

本规格「验证」节的守门测试读数与变异探针变红数；真实链路读数记在发版规格。

### 异常与恢复

守门测试误红时先看夹具里回执是否被 `git add` 进了索引之外的状态：入库回执被改写后 `git status --porcelain` 的形态是「 M」，豁免按路径匹配，不按状态列匹配。发版后照旧把回执随证据回填提交入库。

### 验收反例

准出链刚跑完、回执未提交，打包器以「工作树存在未提交改动」拒绝 → 红例（修复前的形态）。`.qgate/registers/task-intent.json` 有未提交改动，打包器放行 → 红例。回执的 `commit` 落后于 `HEAD`，打包器放行 → 红例。
