# 2026-12-08 引擎构建指纹纳入注入态

> 状态：已完成实现与验证（2026-12-08）。工作树 `.claude/worktrees/engine-fingerprint-injection`（分支 `feat/engine-fingerprint-injection`，自远端主干 ceab1af32 起），22:22 主干对方批次推送后变基到 bc0fe90cf，随批复三批顺序合并。依据用户 2026-12-08 对收口汇报后七项待裁决的逐项答复「1、修好」：把构建戳记的输入指纹修好，让它自己分得出「没注入」与「已注入」的树。前一份规格：`2026-12-08-main-reds-and-stamp-guard.md`（D6 记了这道拒绝的残余盲区与退役条件）。

写给谁看：本仓 AI 会话与后续接手者，用来判断戳记指纹现在由哪三样东西构成、为什么注入态必须进指纹、入口拒绝层还留不留。

## 变更

1. **构建指纹加第三样输入：zcode 通道的注入态摘要**。`scripts/zcode-engine.mjs` 的 `sourceFingerprint({ treeOid, patches })` 增加可选入参 `injection`（字符串，缺席按 `'absent'` 计）：注入清单缺席、不是 v2、或 zcode 通道无记录时为 `'absent'`；否则为恒定字段的 sha256——`baseline.treeOids.zcode` 加 zcode 通道逐项补丁的 `name/sha256/status`（**排除** `generatedAt` 等随每次注入重写的字段）。`currentFingerprint()` 从 `statePaths.manifest`（与注入脚本同一 env seam，`OVERLAY_STATE_OUT` 可重定向）读清单算摘要。戳记仍是两行格式，第一行指纹现在覆盖「基线＋补丁序列＋注入态」三样。
2. **注入态变化即触发重建的实测闭环**（验收见「验证」第 1 条事故重放用例）。没注入的树上构建（清单缺席）：指纹带 `'absent'`；随后 `npm run inject` 清单在位：指纹变，戳记判 `source-changed`，下一次 `ensure`/`install-cli` 重建。这正是 2026-12-08 事故（clean 撤注入态后构建并部署没打补丁产物、注入后因戳记「就绪」跳过重建）在指纹层的根绝。
3. **入口拒绝层保留，职责收窄为部署策略**。`zcodeInjectState` 与 `ensure`/`install-cli` 的两道入口检查不动：它把守「不把没打补丁的产物装上部署位」，与指纹层的缓存正确性是两层。预算册里 `zcode-engine-inject-guard` 的退役条件相应改写（决策 D3）。
4. **文档与预算同步**。`docs/DESIGN.md` 部署一段的戳记说明补上第三样输入；`docs/manuals/aistudio-operations-reference.md` 同一句话同步并核对指向脚本的行号锚；`config/mechanism-budget.json` 登记一条变更（+0 计数，配对说明旧「只看基线＋补丁」口径退役），改写 `zcode-engine-inject-guard` 的 `retireWhen`。
5. **本批不做的事**。不改戳记的两行格式、不改 `buildStatus` 判定、不动哨兵与清单对账逻辑、不重建主检出依赖（同批复第 2 项另行执行）、不覆盖引擎部署位。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 注入态摘要用「清单恒定字段的 sha256」，不逐文件哈希盘上内容 | 恒定字段（树对象＋逐项 name/sha256/status）已经唯一确定「哪枚补丁以哪份内容处于哪种状态」；盘上内容哈希要把 37 个已跟踪文件加新增文件每次全读，约贵一个数量级且无额外判别力——状态对了内容必然对（哨兵与 ensure-injected 管状态真实性） | 逐文件盘上哈希（否决：贵且无额外判别力）；把 `generatedAt` 也算进去（否决：每次注入都重写，会无缘无故判 `source-changed` 频繁重建） |
| D2 | 清单缺席/非 v2/zcode 通道无记录都按 `'absent'` | 三种形态对构建者等价：都不能证明树已注入；`'absent'` 与注入态摘要不相同即可触发重建，语义安全 | 清单缺席直接拒建（否决：那是入口拒绝层的职责；指纹层只保证「状态变则重建」，越层会把两个机制焊死） |
| D3 | 入口拒绝层保留，退役条件改写为「部署校验责任移交」 | 指纹修好只能保证「注入后必重建」，不能保证「未注入时不部署」——12-08 事故里坏产物在注入完成前就已上部署位，这层保护只有入口拒绝能提供 | 指纹修好即删入口拒绝（否决：会重新打开「未注入时安装坏产物」的窗口；预算册 sunset 的原有写法「由指纹判定取代这道拒绝」正是这个错，本批一并订正） |
| D4 | 回归矩阵 `yc-cli-build` 面与构建命令的比对不动 | 指纹口径只影响戳记输入，不影响 `CLI_BUILD` 命令本身；矩阵引用的是命令对象不是指纹 | 同步改矩阵（否决：无涉） |

## 验证

1. **事故重放闭环**：在已注入夹具树上跑 `install-cli` 得戳记 A；撤掉清单（`npm run clean` 等价形态）后单独构建并写戳记得指纹 B（带 `'absent'`）；补回清单后再跑 `ensure`，断言报 `source-changed` 且重建发生、部署位拿到新构建件。以上用既有测试夹具表达为新用例。
2. **指纹函数单测**：同样基线与补丁下，`injection` 为 `'absent'`／清单摘要／另一枚补丁状态的摘要不相同；`generatedAt` 不同的两份等价清单摘要相同；`sourceFingerprint` 的旧两参调用结果不变（向后兼容）。
3. **既有测试全绿**：`zcode-engine-ensure.test.ts` 27 例（夹具带清单，指纹天然带摘要）、`zcode-engine-fingerprint.test.ts` 全部通过；变异探针照上批六株复跑仍全被抓住。
4. **真实树闭环**：本工作树（已注入）跑 `node scripts/zcode-engine.mjs ensure` 秒回「已就绪」；`npm run clean` 后同一命令在入口拒绝层即被拦（部署策略层先拦），指纹层行为用夹具用例证明。
5. 文档检查：`docs:check`、`gen-doc-indexes --check`（新规格登记 881 份）、`merge-invariants --check`、`governance-lint --budget`（0 问题）。并入主干对方批次后索引重算为 891 份、收据账本两侧并集 762 行，`gen-doc-indexes` 0 问题。

**未做与未验证**

- 主检出依赖重装（同批复第 2 项）不在本批，其读数另报。
- 本批树上的合并档回归（并入主干对方批次之前）：16 面 15 通过 1 失败。失败面 vitest 的红是 `kanban-title-edit` 报 `dependency lock still held after 10.0s`（宿主安装锁被宿主进程持有），与本批无关，该文件单跑通过。
- 叠合树合并档回归（2026-12-08 22:30–22:36，三批并到 bc0fe90cf 之后的树，`npm run regress -- --scope merge`）：16 面 16 通过，0 失败，0 未执行。

## 任务卡七项

### 业务完成条件

戳记输入指纹含注入态摘要；注入→未注入→再注入的形态变化能让戳记判 `source-changed` 并触发重建（夹具用例证明）；既有引擎测试与六株变异探针全绿；文档与预算同步且预算 0 问题。

### 输入与来源

用户 2026-12-08 答复「1、修好」；发版规格 2026-12-08-release-v1.0.29-overlay「变更」第 11 条（戳记盲区）与清偿批规格 D6（残余盲区）；`scripts/zcode-engine.mjs`、`scripts/platform/inject/manifest.mjs`、两份引擎测试的现行代码。

### 工作流边界

只在独立工作树改；不覆盖引擎部署位、不对真实 HOME 起引擎；不动注入侧脚本（inject.mjs/ensure-injected.mjs）；不推送，合并与推送按仓规另走借卡与归还。

### 工具与副作用

vitest、变异探针（备份→改坏→跑→还原→cmp）、`npm run docs:check`、`gen-doc-indexes.mjs --write`、`governance-lint.mjs --budget`。副作用：文档行锚变化需同批改运维参考；预算册一条变更与一条改写。

### 结果与证据

见「验证」。

### 异常与恢复

变异探针与清单摘要的等价性（D1）用构造夹具验证；回滚方式：还原对应提交。

### 验收反例

- 指纹含了 `generatedAt`，每次注入后无缘无故重建。
- 清单缺席时指纹照常，注入后不重建。
- 为修指纹删了入口拒绝层，未注入又能装上部署位。
- 用真实树「验证」时其实被入口拒绝拦下却宣称指纹层闭环（指纹层闭环只能用夹具表达）。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/DESIGN.md

- `docs/DESIGN.md` 部署一段（2026-12-08 补写的戳记说明）：指纹说明从「基线＋补丁」改为「基线＋补丁＋注入态」三样，写明注入态摘要的恒定字段口径与 `'absent'` 语义。
- `docs/manuals/aistudio-operations-reference.md` 同句同步并重算行号锚。
- 无设计语义变更：戳记两行格式、重建判据、`buildStatus` 各值语义不变。
