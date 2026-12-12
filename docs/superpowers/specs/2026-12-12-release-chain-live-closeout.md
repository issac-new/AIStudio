# 发版链实测清偿（二）：离线档钉值、抽查账本豁免与覆盖层服务端的跨目录导入（2026-12-12）

## 变更

**来源**：v1.0.31-overlay 发版链第一次真跑——everything 离线档构建、准出链逐步试跑——查出三处。三处都是批判式复盘各批合入之后，没有在真实发版里走到过的路径。

| 编号 | 现象 | 根因 | 引入 |
|---|---|---|---|
| A | everything 离线档构建中止：`gstack 无法检出钉定 SHA 19929adf…（实得 7eecfa5d…）` | `skills/swarm-yuan/scripts/src-pins.conf` 的 gstack 行记的是附注标签 v1.109.3.0 的**标签对象**哈希（从 GitHub 标签引用接口抄来的值）；脚本检出后比对的是**提交**哈希，也就是标签指向的提交 `7eecfa5d…`。两者永远不等。台账点名刷新轮改钉之后没有真跑过完整构建，锁测试用的是本地夹具仓 | `69a264bc8`（2026-12-11） |
| B | 打包前一致性闸会拒绝准出链自己写的另一份入库文件 | 准出链的「抽查审计记录」一步（`node scripts/audit-sample.mjs --record`）往入库账本 `.swarm-yuan/audit-samples.jsonl` 追加一行；上一笔只豁免了回执。逐步试跑确认链内被改写的入库文件就这两份 | 批三 `3be9c17b7` 之后没有人在真实链上跑过 |
| C | 准出链「完整构建」一步失败：`api-surface-enumeration.ts(21,39): error TS2307: Cannot find module '../../../registries/server/platform-route-policy'` | 覆盖层服务端目录 `custom/server` 经符号链接进入上游服务端代码树（`packages/server/src/custom`），上游类型检查按符号链接路径解析相对导入，从那里往上三层到不了仓根的 `registries/`。覆盖层里其它跨目录导入能过，是因为服务端 tsconfig 的 `rootDirs` 恰好把它们映射回 `custom/` 之内；到仓根的导入映射不到。回归矩阵里没有任何一面跑这条上游服务端类型检查，只有准出链的完整构建才跑 | 批五 `2c944231b`（2026-12-11） |

**修复**：

- A：钉值改记标签指向的提交 `7eecfa5dfe5b2fddbaa80a4407961c34f5a92fc7`（`git ls-remote` 的 `refs/tags/v1.109.3.0^{}`，提交说明「v1.109.3.0 release (#5230)」）。`skills/swarm-yuan/scripts/release-src-packages.sh` 在「检出结果与钉值不等」的失败分支加一句诊断：钉值若是附注标签对象、且它指向的提交正是实得值，直接点名。脚本对钉值的要求不变，仍须是提交哈希。锁测试 `test-r118-release-hardening.sh` 补一态。
- B：`scripts/make-release-packages.mjs` 的一致性闸豁免面从回执一份扩到两份（准出回执、抽查审计账本），仍按文件名逐个列出；守门测试补「入库的抽查账本被追加则放行」一态；设计正本一句同步。
- C：枚举器 `custom/server/platform/api-surface-enumeration.ts` 不再自己跨目录引路由政策登记表，改由调用方传入：`enumerateApiSurface` 的 `routePolicies` 必填，缺则抛错。不给「默认空表」——空表会让每个端点的访问档悄悄缺失。唯一调用方是 `scripts/api-contract.mjs`，由它加载登记表并传入。新增守门 `custom/__tests__/server-overlay-import-boundary.test.ts`：`custom/server/` 下的非测试源文件，相对导入不得落到 `custom/` 之外。

## 决策记录

- **D1 钉值改记提交，不让脚本接受标签对象**。脚本以提交为锚，源码包内容由提交确定；接受标签对象要在脚本里再做一次剥离，「钉的是哪个提交」在钉值文件里也看不出来。诊断语句让下一次同类差错在一行输出里现形。
- **D2 豁免面按文件名逐个列出，不豁免整个目录**。准出链在运行中改写的入库文件是回执与抽查账本两份，其余产物（测试报告、证据流水、运行账本）都在忽略清单里。`.swarm-yuan/` 下还有规格收据台账、复发账本等入库文件，按目录豁免会把它们的未提交改动一并放过。
- **D3 登记表由调用方传入，不把枚举器挪出 `custom/server`**。挪动会改掉另一会话在途分支（`fix/api-surface-prefix-doubling`）正在改的那个文件的位置，合并时变成改名冲突；传入参数只动函数签名一处，那个分支里的调用点补一个参数即可。也不采用「在函数里按仓根路径动态加载」：它绕开类型检查，而且在非 CommonJS 环境下调用会直接报未定义。
- **D4 守门先做静态规则，不把上游服务端类型检查加进回归矩阵**。加成回归面才是根治——合并时就跑同一条检查；但它要动回归矩阵、矩阵的守门与设计正本，每次合并多等约半分钟，列入待裁决。静态规则守的是这次出事的那条约束本身，成本是一次文本扫描。

## 验证

- 离线档：`SWARM_YUAN_OFFLINE_VER=1.0.31-overlay bash skills/swarm-yuan/scripts/make-offline-bundle.sh --everything dist/release` 构建成功，退出码 0；npm 失败 0 个、pip 失败 0 个、`--no-vendor` 跳过 10 个；三份上游源码包内嵌并在 `vendor/vendor-status.tsv` 记为已内嵌。这是提交前在修复后的工作树上跑的验证；正式产物在最终提交上重建，字节数与哈希记发版规格。
- 源码包脚本：`release-src-packages.sh --no-upload` 对真实上游跑通，退出码 0——gstack `7eecfa5d…`（34M）、superpowers `22f0b463…`、ECC `c05b2d66…` 三份按钉定提交产出，`SRC-PINS.txt` 三行与钉值文件逐字相同。锁测试 `test-r118-release-hardening.sh`（含新增 5k 态）、`test-r104-offline-bundle.sh`、`test-r134-everything-bundle.sh`、`test-r133-offline-complete.sh`、`test-doc-numbers.sh` 全部通过。
- 一致性闸守门：`npx vitest run scripts/__tests__/release-packages-consistency.test.ts` 11 用例通过（九态加抽查账本两态）。
- 覆盖层服务端类型检查与新守门：上游服务端类型检查 `tsc --noEmit -p packages/server/tsconfig.json` 零错误（修复前 1 处 TS2307，解析追踪见 `--traceResolution`：其它跨目录导入经 `rootDirs` 映射回 `custom/`，到仓根的映射不到）；`npm run typecheck:harness` 通过；枚举器单测 10 例、驱动脚本与直跑守卫 23 例通过；`custom/__tests__/server-overlay-import-boundary.test.ts` 3 例通过（扫到 `custom/server` 下 890 个非测试源文件、2632 处相对导入，越界 0）。API 契约 `observe` 与 `check` 读数与修复前相同（端点 1434、挂载点 184、消费者未解析 373/未匹配 339；带访问档端点 14），四道契约门 PASS。
- 完整构建：`npm run build:full` 退出码 0（openapi、客户端构建、服务端类型检查、服务端打包、运行时资源、产物完整性门禁全过）。
- 准出链逐步试跑（2026-12-12 07:56–07:59，不含全量测试门与依赖它的严格报告，也没有带 `--record`）：评测门、安全审计门、能力矩阵、门池 14 道（含读发版批任务卡的 `L0.scope-check`）、两道类型门全部通过；`qgate-health` 与 `release-evidence` 两步在试跑里不过，原因是试跑没有先跑全量测试门，属试跑方式所致；完整构建一步红即 C 项。逐步比对工作树，入库文件零改动——链内会改写入库文件的只有带 `--record` 的抽查审计一步与回执落盘。
- 变异探针（改坏后单跑，再还原复跑）：① 把枚举器改回跨目录导入 → 新守门 1 例红并点名该文件，同一条改坏在上游服务端类型检查里复现原报错；还原后守门 3 例通过、类型检查零错误。② 去掉抽查账本豁免 → 一致性闸守门「入库的抽查审计账本被准出链追加」1 例红，其余 10 例过。③ `.swarm-yuan` 按整目录豁免 →「抽查账本之外的 .swarm-yuan 入库文件有未提交改动」1 例红，其余 10 例过；还原后 11 例通过。④ 源码包脚本的诊断由 5k 态钉住：钉值为标签对象时非零退出并点名它指向的提交。
- 整机全量回归：读数记发版规格 `2026-12-11-release-v1.0.31-overlay.md`。

## 设计文档影响

DESIGN_SYNC: touched —— `docs/DESIGN.md` 6.4 节准出链一句：豁免面由回执一份改为准出回执与抽查审计账本两份，与同提交里 `scripts/make-release-packages.mjs` 的改动对应。其余两项不触设计正本：钉值是数据订正；枚举器的参数化不改变任何对外接口与设计正本描述的观察管线口径。
## 任务卡

### 完成条件

everything 离线档构建成功，gstack、superpowers、ECC 三份源码包都按钉定提交产出；源码包脚本在钉值为附注标签对象时非零退出并点名它指向的提交；准出链跑完、回执与抽查账本都处于未提交状态时打包器的一致性闸放行；覆盖层的上游服务端类型检查零错误；`custom/server/` 下出现落到 `custom/` 之外的相对导入时守门变红。

### 输入与来源

everything 离线档构建日志（`✗ gstack 无法检出钉定 SHA 19929adf…（实得 7eecfa5d…）`）；`git ls-remote` 对 `refs/tags/v1.109.3.0` 与 `^{}` 的读数；准出链逐步试跑的逐步退出码与工作树改动记录；完整构建一步的类型检查输出与模块解析追踪；`scripts/inject.mjs` 里 `packages/server/src/custom` 的符号链接逻辑。

### 工作流边界

只改钉值文件一行、源码包脚本失败分支的诊断、打包器脏树判定的豁免清单、枚举器的参数与一处调用、对应守门测试，以及设计正本一句与发布说明。不改源码包脚本的钉值要求；不改准出链步序；不改注入脚本的链接方式与服务端 tsconfig；不改回归矩阵。

### 工具与副作用

`skills/swarm-yuan/scripts/make-offline-bundle.sh --everything dist/release`（访问 GitHub 取三份上游源码，产物落在被忽略的 `dist/`）；准出链逐步试跑脚本（在发版工作树里跑各道门，只写被忽略的运行态文件）；`npm run build:full` 的服务端类型检查一步。试跑里「抽查审计记录」一步不带 `--record`，没有往入库账本追加。

### 结果与证据

本规格「验证」节的各项读数；整机读数记在发版规格。

### 异常与恢复

离线档再次构建失败时先看源码包脚本对每个上游的输出行：钉值与实得值并列出现、诊断没有点名标签对象，说明上游标签被移动或仓库不可达，核对 `git ls-remote` 后再定。守门误红时先看被点名的文件与导入：`custom/server/` 下的文件需要仓根登记表，由调用方传入或把数据挪进 `custom/`，不要恢复跨目录的相对导入。

### 验收反例

钉值文件里的 gstack 行不是提交哈希 → 红例。源码包脚本对标签对象钉值静默通过 → 红例。`.swarm-yuan/spec-receipts.jsonl` 有未提交改动时打包器放行 → 红例。`custom/server/` 下非测试文件出现 `../../../registries/…` 这类落到 `custom/` 之外的相对导入 → 红例。调用方不传 `routePolicies` 时枚举器返回一份访问档全空的观察结果 → 红例。
