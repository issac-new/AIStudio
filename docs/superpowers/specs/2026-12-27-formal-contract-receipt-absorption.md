# 吸收轮 L064：形式化验证与契约回执闭环落地（修复去重、晋级、守恒与收据断点，引入回放、属性测试与 Z3 反证）

> 吸收总账：L064
> 状态：分支实现、合并档回归与 Lean 4 离线小试完成（merge 档 16 面 16 通过，根 vitest 13,151 条通过；Lean 内核核验 347 行证明退出码 0），提交于分支 `feat/formal-receipt-absorption`。用户 2026-12-28 对交付汇报回复「按建议继续」，按仓规第 14 条借卡、合入并推送，推送与归还读数记入借卡规格 `2026-12-28-taskcard-borrow-return-absorb-l064-push.md`
> 来源：用户 2026-12-27 令「深入广泛的调研 https://mp.weixin.qq.com/s/VDYbAoVUzcz_fkMOB34ZMA、https://mp.weixin.qq.com/s/sdz6n1VOcZLIiUZWrTt3jQ 系列文章及 lean 等形式化验证内容，寻求一种方式显著提升 AIStudio、swarm yuan skill 及 hermes agent teams 的协作能力及产出质量，与 RSI 技术结合使用」，调研交付后用户追问「说人话 有哪些我可以吸收的方案思路和能力、工具？」，对通俗版四步建议回复「按建议完成」。
> 采集深度：源码级与全文级。两系列共 10 篇全文与配图、四个前沿项目（Rattle、formal、code-proof、anneal）与 Quint、pstack、Cedar 钉版源码、35 篇完整 PDF 一手核查；存档与 90 条裁决矩阵在 `~/.hermes/shared/research/20261227-formal-verification-rsi/`（`REPORT.md`、`ARCHIVE.md`、`verdict/verdict-matrix.json`）。
> 写给谁看：审查本批改动的人、维护看板派发/经验试用期/预算租约/swarm-yuan 钩子的开发者，以及决定下一批是否把外部属性测试库和 TLC 穷举接入持续集成的人。

这份规格回答一个问题：把形式化验证与两系列文章照出的协作、验收与自我改进断点，在 AIStudio、swarm-yuan 与 agent 运行时里修哪些、用什么工具守住、其余为什么缓做或不做。结论是：本轮不重造验证平台，也不给普通业务代码套数学证明；先修五处已被代码与实测证实的真缺陷（列流转同 provider 第二步被吞、试用期零成功误转正、规格收据 291 份漏查、预算租约子撤销/过期漏退父额度与父子双算、验收 `0 passed`/`NOT APPROVED` 假通过），再用状态机轨迹回放、自带缩减的属性测试和 Z3 约束反证守住修好的规则，并把锁定测试与题库只读接进已有的 PreToolUse 防作弊门。

## 同源查重、到期挂账与前置事实

### 同源查重的结论是什么

吸收总账中无 `Quint`、`VDYbAoVUzcz_fkMOB34ZMA`、`sdz6n1VOcZLIiUZWrTt3jQ`、`架构余念`、`AntzUhl`、`code-proof`、`契约回执` 的既有轮次行。pstack 在 L008、L034、L039 出现；本轮只吸收其「验证代码与业务修 bug 分开、测试先故意改坏验证」的思路增量，不重做前轮技能吸收。L058 的 `contextshare` 已落共享池与可见性过滤，本轮在其真实纯函数上补性质验证，不改其架构。仓外存档目录 `~/.hermes/shared/research/20261227-formal-verification-rsi/` 为本会话前轮只读调研产物，未改仓内文件，本轮是其首次落地。

### 总规程要求读出的到期记档待定行有哪些

按 `team/shared/research/absorption-ledger.md` 表二逐行解析（列「回看日」不晚于 2026-12-27），**到期未回看行数为 0**。最近一个历史批次最大编号为表一 `L063`、表二 `P363`，本轮接续使用 `L064`、待定项从 `P364` 起编。

### 五处断点的代码核实读数是什么

- **列流转第二步被吞**：`runtime/roster/columns.yaml` 中 `review` 列配两步 `qa` 与 `approve`，`provider` 同为 `zcode`。`custom/server/kanban/column-dispatch.ts` 循环里 `idemKey = taskId::column::provider`，`hasRecentDispatch` 只按 `taskId + kind + column + target(provider)` 查 30 分钟台账；第 1 步 `qa` 同步执行完并 `appendDispatchOutcome` 后，第 2 步 `approve` 立即查到同键台账进入 `deduped` 跳过。既有 `dispatch-idempotency.test.ts` 只测了不同 target，没测同列同 provider 不同步骤。
- **试用期零成功误转正**：`custom/server/expcandidates/probation.ts` 的 `twoProportionZ` 在合并比例 `pooled<=0 || pooled>=1` 时返回 `null`，结算处 `if (z !== null && z <= -Z && p1 < p0) retired else promoted` 把 `z=null` 全吞进 `promoted`；处置组 `success=0` 而基线有少量成功但未达 z 显著时同样落入 `promoted`。
- **291 份收据查不到**：`.swarm-yuan/spec-receipts.jsonl` 共 1,002 行、471 份唯一规格，其中 476 行是无空格紧凑 JSON（`"spec":"..."`），其余为带空格 JSON（`"spec": "..."`）。`spf_receipt_lookup` 用固定子串 `"spec":"$2"` 做 `index` 匹配，实测 **291 份**唯一规格的最新收据查不到；同一规格若新旧行格式不一，还会只命中旧紧凑行取到过期 receipt 造成假 drift。
- **预算租约守恒破口**：`custom/server/tokenbudget/budget-lease.ts` 派生子租约时把子 `limitUsd` 累加进父 `reservedUsd`，但 `revoke` 只把子的 `reservedUsd` 清零，不退回父账上的代管额度；子过期同理永久占着父额度。`reservedUsdFor` 直接累加所有活跃租约的 `reservedUsd`，父子同 `userId`（或子未设 `userId`）时同一笔预留被算两遍。`settle` 不检查 `lease.revoked`，已撤销租约还能继续累加 `spentUsd`。
- **验收假通过与写前防自批缺口**：`custom/server/handoff/acceptance.ts` 的 `looksLikePassingTestSummary` 正则 `\d+\s+passed` 把 `0 passed` 判成通过。`runtime/hermes_cli/kanban_gates.py` 的 `requiredHumanApproval` 用 `APPROVED in text` 子串匹配（`NOT APPROVED` 可通过），`validatorCommand` 只要命令字符串出现在证据里就算过。写前防改测试/题库方面，技能已有 PreToolUse 钩子 `skills/swarm-yuan/assets/hooks/integrity-guard.sh`（带自锁 deny 清单），本轮扩充其保护面而不新建并行门禁。

### 工具链实测前提（2026-12-27 本机）

- Z3：本机 `/opt/homebrew/bin/z3` 为 5.5.0。注意 Python 绑定 `z3` 只装在 Homebrew Python 3.15 下，3.14 无包；为跨解释器稳定，测试统一经子进程调 `z3 -smt2 -in` 传 SMT-LIB 文本，超时或输出 `unknown` 一律判不通过。
- Quint：CLI v0.35.1（npm 包 `@informalsystems/quint`）装在外置盘 `/Volumes/nvme2230/home-lab/fv-rsi-toolchain/qenv/`（2026-12-28 从系统临时目录 `/tmp/agent-b-run/qenv` 复制迁入，43MB，`cli.js` 哈希与原位置一致；测试默认取外置盘路径，临时目录旧位置只作兼容回退，可用环境变量 `QUINT_CLI_JS` 覆盖）。`--backend rust` 配合 `QUINT_HOME`（`/Volumes/nvme2230/home-lab/fv-rsi-toolchain/quint-home`）内已缓存的 `rust-evaluator-v0.8.0` 离线实跑通过；`--backend typescript` 离线无需下载。TLC 穷举（`--backend tlc`）经 Apalache 调 `apalache.jar`，本机 `apalache-dist-0.62.4` 目录为空、在线拉 `https://github.com/apalache-mc/apalache/releases/download/v0.62.4/apalache.tgz` 报 `TypeError: fetch failed`，故 TLC 本轮未跑通，如实记入未验证项与表二待定，绝不把 `quint run` 抽样绿灯称作证明。
- Lean：v4.37.1（2026-12-27 GitHub `releases/latest` 实测，发布于 2026-12-17）装在外置盘 `/Volumes/nvme2230/home-lab/fv-rsi-toolchain/lean/toolchain/lean-4.37.1-darwin_aarch64/`（3.3GB，不进系统 PATH，不占内置盘）。官方包 690,173,677 字节，经第三方加速镜像取回后 SHA256 与 GitHub 官方接口给出的值一致（`0df6123af7fc756bd9f5688afebf700f1bf6412d997e581b27e341afb45c8a75`）。证明文件在 `/Volumes/nvme2230/home-lab/fv-rsi-toolchain/lean/trial/L064.lean`，只用内置前奏、无 `import`，离线可查；编译在清空环境变量的无凭据环境下进行，只编译本批自写的这一个文件。
- 依赖借用契约：根 `package.json` 的 `//deps-borrow` 明确根清单不声明测试依赖（依赖单一事实源在 `vendor/hermes-studio/package.json`，新增依赖走 `patches/` 补丁）。为避开并行发版批补丁号撞号与共享 `node_modules` 污染，属性测试采用仓内零依赖自包含内核（带固定种子 PRNG、可重放与最小反例缩减），外部 `fast-check` 包记入待定项。

## 变更

### 本轮落地的十件事分别改在哪里

1. **步骤级派发幂等与 Quint 轨迹回放（A1，吸收，效力落地）**：`DispatchLedgerEntry` 增加可选 `stepId`；`hasRecentDispatch` 增加可选 `stepId` 匹配（传入 `stepId` 时要求台账行同 `stepId`，旧无 `stepId` 行只对未指定 `stepId` 的调用方判重，避免误吞同 provider 不同步骤）；`column-dispatch.ts` 写台账带 `step.id`，`inflight` 键改用结构化元组编码（`JSON.stringify([taskId, column, step.id])`）防分隔符拼接碰撞，30 分钟窗口查询传入 `step.id`。同一步骤窗口重放仍去重，`qa` 与 `approve` 各自派发。新增纯 TS 薄 ITF 解码与回放模块（支持 `#bigint`、`#int`、`#map` 转键值字典、`#set`、`#tup`、`Some/None` 解包、实例化变量名后缀匹配、`var call` 优先于 `mbt::actionTaken`），把 Quint 实跑产出的 `.itf.json` 轨迹固化进测试夹具做恒跑回放，并在本机有 Quint 时现场生成轨迹加跑；附自写小状态空间 BFS 穷举（队列清空校验）核对派发去重状态机。模型不变量先用旧逻辑抓反例，再在修后逻辑全过。
2. **试用期晋级保守判定修复（A2，吸收，效力落地）**：在 `probation.ts` 抽出纯函数（输入 `success, n1, baselineSuccess, n0` 等判定量，输出 verdict），结算主流程调用同一函数（保证测试测的就是线上跑的判定）。样本不足仍走首延/二次 `effect_unknown`；样本充足时：处置组 `success===0` 且基线 `baselineSuccess===0` 判 `effect_unknown`（全败无有效证据，挂人工）；处置组 `success===0` 且基线 `baselineSuccess>0` 判 `probation_regression`（明显劣化退役）；其余沿用 z 检验显著劣化判据与未劣化转正语义。同步核对并更新与该保守语义冲突的旧断言（若有）并写明理由。
3. **Z3 对晋级规则与权限规则反证（S2，收缩吸收，效力落地）**：新增测试用子进程调 `z3 -smt2 -in`（探测顺序：`AISTUDIO_Z3_BIN` 环境变量、`PATH` 中 `z3`、`/opt/homebrew/bin/z3`；显式给超时秒数，`unknown`、非预期输出或超时一律判测试失败；仅当机器确实无任何 z3 二进制时打印明确未执行原因并 skip）。对修复后的晋级规则编码 SMT-LIB 实数约束，证明「判 `promoted` 却存在零成功或显著劣化」为 `unsat`，并对旧规则跑出 `sat` 反例（先见红后见绿）。配纯 TypeScript 整数全域穷举对拍（有界小网格全枚举，任何机器恒跑、不依赖外部二进制）。权限侧对 `canUseTeamKey`/`canAccessProfile` 的策略编码同样做越权反证与旧变异反例复现。
4. **预算租约金额守恒修复与模型差分属性测试（A4＋S1，吸收，效力落地）**：`BudgetLease` 增加可选 `parentShareUsd`（父账为该子代管的预留额度，旧数据缺省兼容）。派生子时父 `reservedUsd` 累加该份额；撤销或到期惰性结清时，按「子先父后」顺序把子的 `parentShareUsd` 从父 `reservedUsd` 释放、把子实际花费 `spentUsd` 计入父 `spentUsd`（父 `reservedUsd` 不小于 0，份额只结清一次），使零消费子撤销后父 `available` 精确回到派生前、部分消费后差额精确释放；`reservedUsdFor` 改为只累加「自身活跃且父未在同一用户维度代管」的租约 `reservedUsd`，消除父子双算；`reserve` 与 `settle` 对已撤销或已过期租约一律拒绝且不改动账本（结清过期子份额的只读触发不改变返回给调用方的拒绝语义）。自研零依赖属性测试内核（纯 TS 模块，非测试文件，不被游离测试守门误扫）支持固定种子可复现、输入生成器组合与失败自动缩减，在真实 `BudgetLeaseStore`（临时文件路径）上跑数千随机操作序列与独立参考账本逐步对拍。
5. **权限/可见性性质测试与策略差异核对（S3，收缩吸收，效力落地）**：对 `custom/server/contextshare/pool.ts` 的 `filterByVisibility`/`canUseTeamKey` 与 `custom/server/platform/authz/policy.ts` 的 `canAccessProfile` 写属性测试：跨团队未授权条目在任何 scope/查询串/乱序/重复输入下绝不出现；`private` 条目仅属主可见；非属主 `text` 永远映射自 `sharedText`（含 `sharedText` 为 `null` 时为空串，不回退私有原文）；权限或过滤条件收窄时可见集不扩大；非 active 登录用户拒绝访问。核对 `canAccessProfile` 当前「`super_admin` 直接 return true 先于 `status==='active'` 检查」与 `canUseTeamKey`「非 active 先拒」的差异：读上游 `toAuthenticatedUser` 与现有测试确认非 active 超管是否应拒，若属缺陷则同修并配测试；若上游刻意允许则保持代码不变并在规格记录核实依据。
6. **规格收据查找容错与字节同步（A3，吸收，效力落地）**：改 `skills/swarm-yuan/assets/spec-first-lib.sh` 的 `spf_receipt_lookup`：用 POSIX/BSD awk 兼容方式解析每行 `"spec"` 与 `"receipt"` 字段（允许冒号前后空白，字段值完整解析后按字符串精确等于 `$2` 比较，不把 `$2` 拼成正则或裸子串），同一 spec 取文件中最后一条有效收据。同步字节复制到 `.swarm-yuan/hooks/spec-first-lib.sh`（`l2-kit-parity` 与 `merge-invariants` 锁定两者逐字节一致）。在真实账本上跑全量核对：471 份唯一规格 lookup 结果与 Python `json.loads` 最后一行 receipt 100% 一致；在 `skills/swarm-yuan/tests/` 既有 spec-first 测试脚本内补紧凑/空格/多绑定/特殊字符路径用例，并新增 `custom/__tests__/` 下 vitest 守门测试。
7. **验收假通过收紧（S4，收缩吸收，效力落地）**：`acceptance.ts` 的 `looksLikePassingTestSummary` 使 `0 passed` 判 false（存在 `N passed` 摘要时要求至少一个 `N>0` 且无全败失败标记；保留既有非数字 PASS/ok 摘要兼容行为，核对其余 10 条既有测试）。`runtime/hermes_cli/kanban_gates.py`：`requiredHumanApproval` 改为词边界匹配且排除紧邻否定（`NOT APPROVED`、`NOT_APPROVED` 等）；`validatorCommand` 与 `validatorExec` 的收紧先看 `runtime/tests/hermes_cli/` 现有断言与 `kanban_db.py` 调用方式，避免误伤刻意保留的兼容契约，任何默认收紧写入规格决策记录并配测试；改完 `runtime/` 正本后在 worktree 重跑 `npm run inject` 同步到 `vendor/` 注入态（`py-runtime` 的 `PYTHONPATH` 中 `vendor/hermes-agent` 排在 `runtime` 前，不同步会测到旧副本）。
8. **锁定测试、题库与验收契约写前只读（S5，收缩吸收，效力落地）**：扩充 `skills/swarm-yuan/assets/hooks/integrity-guard.sh`（先核实其经 `hooks.json` 与生成器进入激活 PreToolUse 链路的链路）：在 `PROTECTED_DENY_PATTERNS` 增加本仓门禁规则与评分/题库/锁定契约清单路径（如 `.qgate/gates/`、`custom/qgate/gate-packs/` 中判据配置、评分器与题库路径、`.swarm-yuan/locked-contracts.json` 本身），并让钩子额外读取 `.swarm-yuan/locked-contracts.json`（若存在且为合法 JSON）中的 `lockedPaths`（仓相对路径前缀/精确路径列表）对 Write/Edit/MultiEdit 及 Bash 变更命令执行 deny；清单文件自身列入 deny 模式，使编码 agent 无法自行删改清单解锁，而人（不经 AI 工具钩子）可直接维护。普通业务代码与普通测试文件不入默认 deny 清单，保证正常开发不被卡死。用例补进既有 `skills/swarm-yuan/tests/test-integrity-guard.sh`（被 `run-sweep.sh` 自动收编），并在 worktree 内实测 PreToolUse JSON 输入输出的 deny 协议。本批对 `skills/swarm-yuan/` 的改动按技能规约升级补丁版本号（`2.107.11` 升至 `2.107.12` 或实际最新后继版本）、同步全部版本载体、`CHANGELOG.md`、新建轮档 `skills/swarm-yuan/docs/research/R165-*.md`（含决策 46 两问与证据 A/B/C 分级）。
9. **2027-01-05 到期机制预算 sunset 复核（E1，等效印证，语义落地）**：对 `config/mechanism-budget.json` 中 8 条 `reviewBy: "2027-01-05"` 的条目（`qgate-health`、`governance-lint`、`recurrence-report`、`merge-invariants`、`audit-sample`、`mutation-probe`、`coverage-changed`、`gen-doc-indexes`）逐条核实脚本在位、在回归矩阵或钩子中有真实调用、退役条件是否达成。未达成退役条件且仍在产的，复核顺延 `reviewBy` 至 `2027-04-05`，在 `changes` 追加一条复核记录（注明本轮规格与逐条复核证据，`delta` 写明 `+0` 不增任何预算计数）；已满足条件的按预算规则处理并下调 `limits`（预期均在产，不强行退役凑数）。不新增任何 `npmScripts`、`gates`、`scripts/` 下 `.mjs` 或账本，四类棘轮在册数与上限保持相等。
10. **Lean 4 纯函数离线小试（D3 前置小试，不入库常驻门禁）**：独立 Lean 工具链装到外置盘 `/Volumes/nvme2230/home-lab/fv-rsi-toolchain/lean/`（不污染系统 PATH），对预算租约份额结清与试用期零成功保护各写一个与实现逐条同构的 Lean 4 模型，共 347 行，直接用 `lean` 让内核核验并用 `#print axioms` 查公理依赖；另做三个变异探针确认内核会抓改坏的模型。产物存外置盘与规格验证段读数，不在仓库中新增 `.lean` 编译门（编译宏可执行任意代码）。2026-12-27 首次尝试因官方直连限速未落位，2026-12-28 经加速镜像取回并校验通过后补做完成，读数见验证段第 9 小节。

### 本轮裁决表与五判定、成色计数

| 编号 | 条目 | 裁决 | 落点与成色 | 默认行为变更 |
|---|---|---|---|---|
| A1 | 列流转步骤级幂等＋Quint 轨迹回放 | 吸收 | 效力落地：`column-dispatch.ts`、`dispatch-ledger.ts`、ITF 回放器与 `.qnt`/ITF 夹具 | 有（`review` 列 `approve` 不再被误吞） |
| A2 | 试用期晋级零成功不误转正 | 吸收 | 效力落地：`probation.ts` 纯判定函数与结算共用 | 有（全败不再自动转正） |
| A3 | 规格收据查找容错与 L2 字节同步 | 吸收 | 效力落地：`spec-first-lib.sh` 两处＋测试 | 有（修复 291 份漏查与假 drift） |
| A4 | 预算租约父子预留守恒 | 吸收 | 效力落地：`budget-lease.ts` 与守恒测试 | 有（修复撤销/过期额度泄漏与双算） |
| S1 | 零依赖属性测试内核与预算/幂等性质 | 收缩吸收 | 效力落地：自包含生成＋缩减内核＋测试 | 无（测试与验证面） |
| S2 | Z3 反证晋级规则与权限规则 | 收缩吸收 | 效力落地：SMT-LIB 测试＋纯 TS 全域对拍 | 无（测试与验证面） |
| S3 | 权限/可见性性质测试与策略核对及同源超管放行根治 | 收缩吸收 | 效力落地：`policy.ts`、`friction/source.ts` 修复与 `pool.ts`/`policy.ts` 性质测试 | 有（非 active 超管不再直通） |
| S4 | 验收假通过收紧 | 收缩吸收 | 效力落地：`acceptance.ts`、`kanban_gates.py`＋测试 | 有（假通过样本被拒） |
| S5 | 锁定测试/题库/契约写前只读并入既有门 | 收缩吸收 | 效力落地：`integrity-guard.sh` 保护面与自锁清单＋测试 | 有（锁定清单内 AI 写入被拒） |
| E1 | 8 条到期 sunset 真实复核与顺延 | 等效印证 | 语义落地：`mechanism-budget.json` 复核记录 | 无 |
| T1 | 外部 `fast-check` 包经补丁入册替换自研内核 | 记档待定 | 表二 `P364`（触发：非发版窗口且用户批准走 `patches/` 增 devDep） | 无 |
| T2 | TLC 穷举（Apalache 离线包）与 Veil/Lean 归纳桥常规化 | 记档待定 | 表二 `P365`（触发：Apalache 发行包与 Lean 工具链可离线稳定获取） | 无 |
| T3 | Lean 4 纯核证明作为入库门禁的成本与审计规程 | 记档待定 | 表二 `P366`（外置盘离线小试已完成，读数见验证段第 9 小节；是否入库为门禁仍待裁决） | 无 |
| N1 | Rattle/AnTT 未维护内核与 `pstack /statechart` 直用 | 不吸收 | 仅留裁决理由，无落点 | 无 |
| N2 | 复制 `code-proof` 代码/前端、Cedar 引擎直替权限 | 不吸收 | 许可证限制 ML 用途与工具链缺陷，仅留理由 | 无 |
| N3 | 默认 CI 上传代码至云 Aristotle、以思维链/自报日志作唯一防作弊监控 | 不吸收 | 隐私外发、SKIP 放过与 28% 思维链漏检风险，仅留理由 | 无 |

五判定计数：吸收 4、收缩吸收 5、等效印证 1、记档待定 3、不吸收 3（合计 16），写成 `4/5/1/3/3`。成色计数只统计本轮有落地物的 10 项（4 吸收＋5 收缩吸收＋1 等效印证）：语义落地 1（E1）、机制落地 0、效力落地 9（A1–A4 与 S1–S5），写成 `1/0/9`。整轮默认行为变更记「有」。

### 不碰的范围

不改 `vendor/**` 基线文件（`vendor/` 只接受 `npm run inject` 的预期注入脏态，不提交）；不改 `patches/` 与 `zcode-patches/`；不直写宿主 `~/.hermes/hermes-agent/`（认证镜像宿主红线，`runtime/` 变更只落仓内正本，宿主部署走 `--export-host-patch` 正规登记通道，本轮不代跑宿主登记脚本）；不触碰主检出其他会话未提交的 `team/` 文件与未推送提交；不新建常驻大屏、不新增 `npmScripts`/`gates`/`scripts` 下 `.mjs`/账本；不冻结 `.swarm-yuan/decisions.jsonl` 再写入。

## 决策记录

1. **D1 为什么本轮用自研零依赖属性测试内核而不是直接装 `fast-check`/`Hypothesis`**：根 `package.json` 的 `//deps-borrow` 明确依赖声明单一事实源在 `vendor/hermes-studio/package.json`、overlay 新依赖走 `patches/` 补丁，由 `symbol-grounding` 门核验。当前有并行发版 worktree（`chore/release-v1038-overlay`）在途，本批加补丁入 `patches/` 会撞补丁编号与 `limits.patches` 预算，往共享 `vendor` 的 `node_modules` 装包会跨会话污染；Python `py-runtime` 面默认使用宿主 `.venv` 解释器，按认证宿主纪律不能往该目录装 `Hypothesis`。自研约百余行纯 TS 内核提供确定性 PRNG、组合生成器、固定种子重放与迭代缩减（缩减到最小反例），所有性质测试在 `vitest` 面 100% 真实执行、无环境性 skip。代价是没有 `fast-check` 的高阶类型生成器生态，故把官方包入册记入 `P364` 带明确触发条件。
2. **D2 为什么并发验证同时用 Quint 模拟轨迹和自写 BFS 穷举，且不把 Quint 绿灯写成「已证明」**：本机实测 `quint run --backend rust` 可离线跑（配缓存 evaluator），但 `quint run` 本质是随机抽样（不设 `--seed` 多轮或指定 `--seed` 时默认 `--max-samples` 为 1），绿灯只代表 `tested`；`--backend tlc` 因缺 `apalache.jar` 且在线下载失败不可用。因此：Quint 模型负责给出独立于代码的协议表述并产出真实 ITF 轨迹夹具，回放器把轨迹逐步打到真实 TS 实现上核状态；TS 侧同构小模型用 BFS 穷举全部可达状态（校验探索队列清空、防截断假完备）覆盖交错顺序。规格与测试命名只使用「模拟」「抽样」「穷举参考模型」，禁用「已证明」形容抽样结果。
3. **D3 试用期零成功的保守收紧为什么不等到 z 显著**：小样本下 `0/5` 对 `1/5` 的 z 值约为 `-1.05`（未达 `-1.6449`），但处置组零成功而基线有成功时自动转正缺乏最低事实依据。样本充足前提下把「处置零成功」单独分流：基线也零成功说明评估环境或任务本身异常，判 `effect_unknown` 挂人工；基线有成功判 `probation_regression`。两侧全成功（`pooled>=1`）保持原设计「未劣化即可转正」语义，不误伤全成场景。Z3 形式化核对的不变量即此保守契约（promoted 蕴含处置非零成功且未达显著劣化），而非更强但不符合原设计意图的「promoted 必须 p1>=p0」。
4. **D4 预算租约父子记账采用「代管份额单点结清」而非改 `settle` 的现有测试口径**：现有测试明确断言 `reserve(3)` 后 `settle(1.5)` 得 `reservedUsd=1.5, spentUsd=1.5`，该行为保持不动。父子双算与漏退的根因是父 `reservedUsd` 里包含子 `limitUsd` 份额、子撤销/过期时不结清且 `reservedUsdFor` 又加了一遍子 `reservedUsd`。修法是子记录 `parentShareUsd` 并在关闭（撤销/到期）时只结清一次：父 `reservedUsd` 减份额、父 `spentUsd` 加子已花额；`reservedUsdFor` 跳过「父活跃且父与子同用户维度（父 userId 等于子 userId 或子 userId 未设）」的子租约，避免同一额度计两次。已撤销/过期租约拒绝新的 `reserve` 与 `settle`，防僵尸租约改账。
5. **D5 锁定只读不做「全仓 `.test.ts` 一刀切禁改」，也不靠命令行自带环境变量自解锁**：若把所有测试文件列入 PreToolUse deny，正常修复测试与写新测试全被卡死，还会诱导绕过；若靠 `ALLOW_EDIT=1` 环境变量解锁，被防的编码 agent 自己就能在 Bash 里加上这个变量。因此只默认锁定治理门禁规则目录、题库/评分资产与人维护的 `.swarm-yuan/locked-contracts.json` 清单（清单自身也在 deny 列表中，人对文件的手工编辑不经过 AI PreToolUse 钩子），普通源码与测试保持可写；本仓测试文件层的防退化由「哈希/内容漂移门＋独立 CI 重跑＋验收判定器拒假通过」承担。
6. **D6 `validatorExec` 与 `validatorCommand` 的收紧以不破坏既有明确契约测试为前提**：先读 `runtime/tests/` 与 `kanban_db.py` 的 `gate_transition` 调用约定。明确的假阳性（`NOT APPROVED` 含 `APPROVED`、`0 passed` 算过）直接修；涉及运维 fail-open 约定的项若现有测试写死了故意契约，优先加显式环境开关收紧 blocking 路径或只修正子串误判，并在验证段如实写明哪一项收紧了默认行为、哪一项保持原默认仅记录风险。
7. **D7 规则冲突与决策留痕**：按用户指令优先与仓规执行；`.swarm-yuan/decisions.jsonl` 已退役冻结，本批全部决策只写在本段，绝不写 `decisions.jsonl`，不跑任何会截断它的命令。吸收总账 `L064`、表二 `P364`–`P366` 与技术组件台账 §3.6 跟踪行同批入库。

7. **D8 `kanban_gates.py` 的 `runtime/` 正本与补丁链双源同步方式**：核查发现本仓 `py-runtime` 的 `PYTHONPATH=vendor/hermes-agent:runtime` 中 `vendor` 的 `hermes_cli` 带 `__init__.py`（常规包优先于 `runtime` 的命名空间目录），因此 `py-runtime` 实际加载的是补丁链打入 `vendor` 的副本，而 `deploy-agent-runtime` 默认只写 `.runtime-deploy-shadow/` 与宿主目标、不写 `vendor/`。若只改 `runtime/` 而不同步补丁，测试会测旧代码且触发 `runtime-manifest-reconcile.mjs --check` 新增未定性 `mixed` 漂移（违反仓规「新增漂移即红」）。因此将 `runtime/hermes_cli/kanban_gates.py` 的最终内容回写进**最后一枚实际 diff 该文件的补丁 `592-agent-ontology-validator-exec.patch`**（用临时 git 仓重放到 592 前的真实树生成标准 `git diff` 段替换该文件旧段，不手算 hunk 行数，399 不动、592 之后无补丁再改该文件，对其它 500 余枚补丁零上下文影响）。同步后全链 121 枚 agent 补丁在 pristine 基线上 121/121 干净重放且与 `runtime/` 逐字节一致，`npm run clean && npm run inject` 后 worktree 的 `vendor/` 与 `runtime/` 字节一致，`runtime-manifest-reconcile` 该文件分类回到 `ok`（未定性项只剩原挂账 P195 的 `tools/file_tools.py`，与本轮无关）。补丁总数仍为 517，`config/mechanism-budget.json` 的 `limits` 不变。
8. **D9 S5 执行面补齐 ZCode 插件桥挂载，并如实标定宿主生效边界**：D2 自测发现 `integrity-guard.sh` 原本只挂在 Claude Code 插件 `hooks.json` 与 `generate-skill.sh` 模板，而 ZCode 硬拦截只认 `zcode-plugin/hooks/hooks.json`（`config.json` 的 `hooks.events` 直挂在 ZCode 实证里会降级为建议），`zcode.sh` 原先只挂了 `fail-gate-hook.sh`。主会话修改 `assets/tool-adapters/zcode.sh`：探测到源技能含 `integrity-guard.sh` 时以嵌套 schema 与绝对路径追加一条 `Write|Edit|MultiEdit|Bash` PreToolUse command（缺脚本布局不写死命令并披露），并在 `test-zcode-adapter.sh` 补态 8f–8h（其中态 8g 直接执行生成的 command 跑 ZCode 载荷实测返回 `permissionDecision:"deny"`）。本机当前生效的是已安装副本（如 `~/.cc-switch/skills/swarm-yuan` 对应注册目录）且插件 hooks 在会话启动时加载，故**本机既有会话须待技能重渲染/重装刷新安装副本并重启 ZCode 会话后才受这道新钩子保护**；本轮遵守「只改本仓」未擅改宿主安装目录与全局 `config.json` 注册。
9. **D10 验收门的保留契约与显式收紧开关**：`validatorCommand` 经上游测试（`test_all_pass`、`test_complete_task_blocked_without_approval_then_passes`）核实为刻意「证据字面量门」，保持默认判定不变，仅修正注释与失败 detail 提示它不证明执行通过。`validatorExec` 在异常/不可达时的默认 fail-open 被上游测试 `test_unavailable_validator_fails_open`（blocking 模式下指向 `127.0.0.1:1` 仍预期流转完成）锁死，按决策 D6 保留默认不变；新增显式环境开关 `KANBAN_GATE_VALIDATOR_FAIL_OPEN=0` 或 `KANBAN_GATE_VALIDATOR_STRICT=1` 可切换为 fail-closed（`reason` 沿用冻结词表 `validator_failed`，detail 前缀 `validator_unavailable:`），已在真实临时 DB 的 blocking 与 warning 两条路径端到端测试。S4 默认行为变更仅来自两处假阳性修复：`looksLikePassingTestSummary` 拒 `0 passed` 与 `requiredHumanApproval` 拒 `NOT APPROVED`/`NOT_APPROVED`/中文紧邻否定及词内子串。
10. **D11 非 active `super_admin` 同源放行按修复回归面一并根治**：C2 修 `canAccessProfile` 时发现上游认证链 `auth.ts:355` 对所有角色（含超管）要求 `status === 'active'`，而本仓另有 `requirePlatformSuperAdmin` 与 `friction/source.ts` 的 `profileAllowed` 存在同源「超管短路先于 status 检查」残留（后者头注自述「单一口径走 `canAccessProfile`」却另写短路）。为防「修好一处、隔壁仍漏」，主会话把这两处一并改为显式非 active 先拒（`status` 缺省保留 N29-17 在役语义），均按先见红后见绿验证。另核出 `custom/server/services/hermes/profile-access.ts` 的 `ProfileAccessUser` 接口本身不含 `status` 字段，改它需连带改接口与全部调用方，超出本批最小修复面，列入末节「遗留边界与待裁决项」交用户拍板。
11. **D12 Lean 官方包为什么经第三方加速镜像下载、又不把证明接成仓库门禁**：官方直连 690MB 只有 6KB/s，本机没有可用代理。经第三方通道取二进制存在被替换的风险，所以完整性不信任通道本身，只认 GitHub 官方接口给出的 SHA256：拼接后逐位相等才解压，对不上就不解压不运行。编译只在清空环境变量的无凭据环境下进行，且只编译本批自写的一个文件（Lean 编译可执行任意宏代码）。Lean 证明没有接成仓库常驻门禁，原因不变：入门前要先落地无凭据沙箱编译与公理、`implemented_by` 审计规程，留在表二 `P366`。
12. **D13 内核给出的「父结算吃掉子份额」为什么不在这批直接改实现**：这条隐患要成立，需要有人对带着未结清子份额的父租约调用结算。生产代码里预算租约的写入接口目前没有任何调用方，只有测试在用，本批已修复的撤销、过期、双算三条行为不经过这条路径。在没有调用方的时候改 `settle` 的封顶规则，会让既有测试写死的「预留 3 美元后结算 1.5 美元」口径和将来的调用约定一起变动，缺乏真实场景校验。所以本批只把带数字的反例和加强条件记档，交用户裁决是否另立小批处理。

## 验证

### 当前已采集的基线与前置实测

- 工作树：`.claude/worktrees/formal-receipt-absorb`，分支 `feat/formal-receipt-absorption`，从 `origin/main`（`9d1b3d6cd9d24bcb466fe41aaa16afcd0e95f338`）起，根目录 `IN-FLIGHT` 已写。`npm run inject` 实测输出 `RESULT status=complete`、`[inject] done（status=complete）`（写入重定向在 worktree 自身与 `.runtime-deploy-shadow/`，未写宿主安装树），并确认 `cmp runtime/hermes_cli/kanban_gates.py vendor/hermes-agent/hermes_cli/kanban_gates.py` 一致。
- 基线目标测试（注入后未改代码前）：`npx vitest run custom/server/kanban/__tests__/dispatch-idempotency.test.ts custom/server/expcandidates/__tests__/probation.test.ts custom/server/tokenbudget/__tests__/budget-lease.test.ts custom/server/handoff/__tests__/acceptance.test.ts custom/__tests__/l2-kit-parity.test.ts custom/__tests__/absorption-ledger.test.ts`，实测 6 个文件、64 条测试全部通过（用时约 7.4 秒）。
- 收据 bug 复现读数：Python `json.loads` 解析 `.swarm-yuan/spec-receipts.jsonl` 得 471 份唯一规格；按现行钩子 `"spec":"<path>"` 无空格子串模拟查找，291 份唯一规格查不到（其中示例 `2026-10-30-helixharness-absorption.md` 实际账本行为 `{"at": ..., "spec": "...", "receipt": ...}` 带空格格式）；1002 行中紧凑行仅 476 行。
- Quint 工具实测：`QUINT_HOME` 指向外置盘 `/Volumes/nvme2230/home-lab/fv-rsi-toolchain/quint-home`（内含缓存的 `rust-evaluator-v0.8.0/quint_evaluator`），`quint run wallet.qnt --backend rust --max-samples 50 --seed 7` 离线跑通（457ms 级，输出模拟轨迹统计）。未加 `--invariant` 时 Quint 只模拟不检查不变量（输出中出现 `balance: -60` 仍打 `No violation found`），印证本批模型测试必须显式指定不变量并先做坏模型必报 violation 的正对照。TLC 后端实测报 `Downloading Apalache distribution 0.62.4... done. error: ... fetch failed`，本机 `apalache-dist-0.62.4` 目录无 `apalache.jar`，TLC 穷举未执行。
- 预算租约缺陷代码复核：`budget-lease.ts` 中 `derive` 加 `parent.reservedUsd` 而 `revoke` 只清子自身 `reservedUsd`、`settle` 无 `lease.revoked` 检查、`reservedUsdFor` 对所有活跃租约直接求和，均经主会话逐行核对属实。

### 各批实施与集成实测结果（主会话独立复跑核对后的真实读数）

以下读数均在本 worktree 真实执行取得；子代理自报的测试均由主会话独立复跑确认后才记入。

#### 1. 列流转步骤级幂等与 Quint 回放（A1＋S1 幂等部分）

- 先见红：在未改 `column-dispatch.ts`/`dispatch-ledger.ts` 前运行新测试，实测 `6 failed | 4 passed`（核心集成断言 `service.dispatch` 调用次数 `expected [ Array(1) ] to have a length of 2 but got 1`，即进入 `review` 只派了 `qa`、`approve` 被吞）。既有 `dispatch-idempotency.test.ts` 4 条当时已全过。
- 修复后：`column-step-idempotency.test.ts`（6 条）＋`column-dispatch-itf.test.ts`（10 条）＋`dispatch-idempotency.test.ts`（4 条）共 20 条全过；主会话加跑相邻 4 个文件（`dispatch-lane`、`handoff-observability`、`column-dispatch-brief`、`governance-dispatch-qgate`）合计 7 文件 45 条全过。
- Quint 现场实跑（`quint run --backend rust --invariant=SpecNoSwallowed`，`QUINT_HOME` 指外置盘缓存目录，离线）：
  - 正确模型 `seed=1,2,3` 各 `--max-samples=200 --n-traces=4` 三次退出码均 0、输出 `No violation found`；共产出 12 条新轨迹、回放 96 个状态迁移步全部 `matched=true`（测试内实测用时约 2.6–3.4 秒，非跳过）。
  - buggy 临时副本（把模型去重键从 `stepId` 改成同 provider 合并）跑出退出码 1、不变量 `SpecNoSwallowed` violation，反例 ITF 共 2 帧（第 1 帧 `windowDone={"qa"}` 而 `specDone={"qa","approve"}`，经独立解码逐帧核对确为真违规非假反例）。三角对账通过：该 buggy 轨迹在旧按 provider 去重桥回放 `matched=true`（证明模型与旧实现逐步等价），在修后步骤级桥回放 `matched=false` 且 `firstDiffStep=1`。
  - 12 条固定 `.itf.json` 夹具（全部为 Quint 实跑 `#meta.status="ok"` 的正常轨迹）在无 Quint 环境下恒跑回放全部 `matched=true`；换回旧 provider 桥回放 12 条全部在第 1 步分歧（`expected windowDone=['approve','qa'], totalDispatched=2` vs `actual ['qa'], totalDispatched=1`）。
- BFS 全状态穷举核对（队列正常清空、无截断）：步骤级桥理论状态 `2^2 × 2 = 8` 个，BFS `queueRemaining=0`、`visitedCount=8`、边 `32`、吞步坏边 `0`；旧 provider 去重桥同一 BFS `queueRemaining=0`、可达状态仅 `6` 个、边 `24`、吞步坏边 `10` 条，其中 `mask=3`（`qa` 与 `approve` 双步均派发）在旧规则下**不可达**，最小反例路径仅 1 次 `enterColumn`。

#### 2. 试用期晋级修复与 Z3 反证（A2＋S2 晋级部分）

- 测试与既有兼容：`probation.test.ts`＋`probation-settle-hook.test.ts`＋`probation-z3.test.ts` 3 文件 27 条全过（主会话复跑确认）；原 16 条 `probation.test.ts` 断言与 2 条挂线测试**零修改全过**，无「全败应转正」旧测试冲突。
- 纯 TS 全域穷举对拍（不依赖 z3 二进制恒跑）：`n1∈[5,20], n0∈[5,20]` 样本充足共 **46,656 组**全枚举（约 20ms）。旧规则判 `promoted` 共 33,849 组，其中**处置零成功被误转正 823 组**（含全败 `0/5 vs 0/5` 类 256 组、`0/5 vs 1/5`（`z≈-1.054`）等非显著零成功 567 组）；新规则将这 823 组全部改为非 `promoted`（基线同零成功判 `effect_unknown`/`probation`，基线有成功判 `probation_regression`/`retired`），新规则判 `promoted` 共 33,026 组且非零成功判定与旧规则 0 偏差。
- Z3 5.5.0 实跑（`QF_NIRA` 处理 Int 计数＋Real 比例混合约束，显著劣化以精确平方分数 `270569601/100000000` 表达，无 `(error`、无 `unknown`）：
  - 修复后定理「`promoted` 且（零成功或显著劣化）」`check-sat` 为 `unsat`；
  - 旧规则同一命题 `check-sat` 为 `sat`，给出反例 `s1=0, n1=6, x0=2, n0=7`（`z≈-1.423` 未显著），代回真实 TS 确认旧规则返回 `promoted`、新规则返回 `probation_regression`；全败 `(0,5,0,5)`（`z=null`）与 `(0,8,2,8)`（`z≈-1.512`）反例亦均经真实 TS 复现确认。
  - 模型—代码差分对拍：12 组边界＋28 组固定种子样本共 **40 组**在 Z3 与 TS `decideProbationOutcome` 间一致 **40/40**。

#### 3. 预算租约守恒与属性测试（A4＋S1）

- 先见红（未改 `budget-lease.ts` 时跑新 PBT）：7 条测试 **6 红 1 绿**（性质 1–5 与旧账本兼容用例红，元自证用例绿）。典型最小反例：根 `limit=20` 派生子 `limit=1` 后旧 `reservedUsdFor('u1')=1.25`（父子重复计算 0.25）；根 `limit=12` 派生多子后非级联撤销一个子，`c1` 的 1 美元份额仍压在父 `reservedUsd` 上；过期租约 `reserve`/`settle` 与撤销后 `settle` 仍写入成功；子撤销后 `revoke` 漏退导致父可用额不恢复。
- 修复后：`custom/server/tokenbudget` 单目录测试 **3 文件 21 条全过**（`budget-lease.test.ts` 4/4 原断言未改、`budget-policy.test.ts` 10/10 未改、`budget-lease-pbt.test.ts` 7/7），主会话复跑确认。性质 1–5 各 `runs=160` 全跑满，另用 `PROPERTY_TEST_SEED` 换 5 个种子复跑额外 4,000 组随机操作序列零失败；与独立纯内存参考模型逐步对拍（金额、份额、撤销态、`reservedUsdFor`）一致。
- 主会话按 C1 反馈修正 `property-check.ts` 报错文案：缩减结束后对最小反例重跑取其对应错误详情，避免「首次失败详情」与「最小反例 JSON」不对应；内核自测 5 条全过（整数反例精确缩到 `50`、数组反例缩到 `[1]`）。

#### 4. 权限/可见性属性测试、Z3 权限反证与同源超管根治（S3＋S2 权限部分）

- 策略差异核实与修复：`PlatformPrincipal.status` 为可选 `'active' | 'disabled'`；上游 `auth.ts:355,328` 对所有角色要求 `status==='active'`，而 `canAccessProfile` 原先对 `super_admin` 先于 status 放行，导致中间件传入显式 `disabled` 超管仍直接调用 `next`。修复为显式非 active 先拒（`status` 缺省保留在役语义），普通用户 `status==='active' && profiles.includes` 分支不变；`pool.ts` 的 10 条属性测试全部通过、源码未改。
- 先见红：未修 `policy.ts` 前 `authz-properties.test.ts` 有 **5 条变红**（含中间件对 `disabled` 超管未返回 403、PBT 最小反例在缩减 6/14/21 步后给出）。
- 主会话补修两处同源相邻短路（均先红后绿）：
  - `requirePlatformSuperAdmin` 增加显式非 active 拒绝；`policy.test.ts` 新增 `disabled` 超管用例在旧代码报 `expected undefined to be 403`（红），修后过。
  - `friction/source.ts` 的 `profileAllowed` 删除第 93 行超管短路统一走 `canAccessProfile`；`source.test.ts` 新增 `disabled` 超管调用 `listAccessibleSessions`/`readSelectedMessages` 抛 `403 profile_forbidden` 用例，修后通过。
- 全量权限相关回归：主会话跑 8 个相关测试文件（含 `policy.test.ts`、`source.test.ts`、`controller.test.ts`、3 个新属性/Z3 文件、`run-credential` 两文件）**92 条全过**。
- Z3 反证（`QF_UF` 承载纯 Bool 公式——实测 Z3 5.5.0 对 `(set-logic QF_BOOL)` 会输出 `unsupported` 且退出码仍为 0，测试已严格过滤 `unsupported`/`unknown`/`(error` 文本与 stderr 非空）：9 组真实越权查询全部 `unsat`，9 组对应删 guard 变异体/旧规则查询全部 `sat`；Z3 与真实 TS 函数单次 session `push/assert/check-sat/pop` 差分对拍 **192/192**（`canUseTeamKey` 128 组、`canAccessProfile` 新 32 组、旧规则 32 组）一致。

#### 5. 规格收据查找容错（A3）

- 真实账本全量核对（`.swarm-yuan/spec-receipts.jsonl` 1002 行、471 份唯一规格）：修前纯查不到 **291 份**（返回空），总错配 **291 份**（与 `JSON.parse` 最后一行 `receipt` 不一致；当前快照中「非空但取旧值」为 0 份，合成夹具已证明「先紧凑后带空格」场景旧函数会误取旧 receipt）。修后 **471 份全部命中且不一致数 = 0**。
- 下游安全后果实证：旧 lookup 返回空使 `spf_receipt_check` 对「已绑定但带空格格式存储的规格被改写」误走 `bound` 分支**静默重绑放行**；修后在临时 git 仓实测未改正文返回 `""`、改正文返回 `drift:<原哈希>`、`SPEC_REBIND=1` 授权重绑后再次通过。
- 守门测试与脚本：`custom/__tests__/spec-receipt-lookup.test.ts`（5 条，含单 bash 批量核对账本全部唯一 spec 与 `JSON.parse` 一致，动态兼容后续提交追加行）＋`l2-kit-parity.test.ts` 共 **18 条全过**（主会话独立复跑确认，两处 lib 字节一致）；`test-r101-spec-first-universal.sh`（`SECURITY_TOOL=builtin` 避开联网 semgrep 卡死，详见未验证节）与 `test-r128-spec-first.sh` 均 PASS；`test-registry.sh` **16 ok / 0 fail**；`node scripts/merge-invariants.mjs --check` pass。

#### 6. 验收假通过与写前锁定门（S4＋S5）

- `acceptance.ts` 拒 `0 passed`：旧代码跑新增用例 **2 红 / 29 过**；修后 `acceptance.test.ts`＋`acceptance-dsl-w3.test.ts`＋`qgate-acceptance-registry.test.ts` 3 文件 **31 条全过**（主会话独立复跑确认）。
- `kanban_gates.py`：新 `test_kanban_gates_strict.py` 在旧代码上 **26 红 / 12 绿**（12 条绿为刻意锁默认 fail-open 等原契约）；修后 7 个相关 Python 测试文件（含上游 `vendor/hermes-agent/tests/hermes_cli/test_kanban_gates.py` 18 条）**127 条全过**（Python 3.14.7 / pytest 9.1.1，全程 `PYTHONDONTWRITEBYTECODE=1` 未写宿主目录）。同步补丁 `592` 并 `clean + inject` 后，主会话按矩阵默认 `PYTHONPATH=vendor/hermes-agent:runtime` 直接跑 pytest 4 个关键文件 **84 条全过**（无 importlib 特殊预加载），`py-runtime` 面在合并档回归中亦通过。
- `integrity-guard.sh`：`test-integrity-guard.sh` **PASS 49 / FAIL 0**（`/bin/bash` 3.2 与 PATH bash 双跑均 49/49），`test-hook-contracts.sh` **34/34** 通过（主会话复跑确认）。D2 在 `/tmp` 沙箱副本做变异探针：M0 原样对照 0 红；M1 关掉动态清单检查杀出 14 红；M2 删内置 `.qgate/gates` 正则杀出 4 红；M3 去掉路径 `normpath` 规范化杀出 4 红（`..` 穿越绕过全部被拦）。
- ZCode 插件桥真挂载（主会话集成补全）：`test-zcode-adapter.sh` 全部状态（含新增态 8f/8g/8h）PASS——验证生成的 `zcode-plugin/hooks/hooks.json` 含嵌套格式的两条 PreToolUse command 且指向存在脚本，**直接执行其中 `integrity-guard` 的 command 喂 ZCode 格式载荷实测输出 `permissionDecision:"deny"`**，缺 `integrity-guard.sh` 布局不写死命令且 JSON 合法。装配后复跑 `test-registry.sh` 仍 **16 ok / 0 fail**，`build-compendium.sh --check` 汇编六卷逐字节一致。

#### 7. 机制预算、类型、文档与交叉变异探针

- 预算与清单：`node scripts/governance-lint.mjs --budget` → `0 problem(s)`（44 条 WARN 均为存量 `decisions.jsonl` legacy 提示）；四类棘轮 `limits` 与在册数相等且未变化，`patches` 在册数未变（仍为 517）。
- 设计正本与索引：`docs/DESIGN.md` 已同步列流转步骤级幂等与写前锁定、预算租约父子份额结清、试用期零成功保护、非 active 超管同拒四段机制说明；`node scripts/maintenance/gen-doc-indexes.mjs --write` 重渲后 `--check` 为 `0 problem(s)`（987 specs），`docs-ssot-guard.test.ts`、`gen-doc-indexes.test.ts`、`mechanism-budget-duplicate-keys.test.ts` 共 22 条全过；`npm run docs:sync` 与 `npm run docs:check` 通过（`routes=130`，手册 `yuan-skill` 版本投影已同步 `v2.107.12`）。
- 类型检查与测试登记：`npm run typecheck:harness` 退出码 `0`；`scripts/__tests__/regression-matrix.test.ts` **50 条全过**（全部新增测试文件归属既有测试面，无游离测试文件，未改 `config/regression-matrix.json`）。
- 主会话 3 个独立交叉变异探针（脚本在 `finally` 中恢复原始字节并断言字节相等）：关掉 `probation` 零成功保护变异杀出 **6 红**；预算租约撤销不退父 `reservedUsd` 变异杀出 **5 红**；恢复 `canAccessProfile` 超管在 status 前直通变异杀出 **5 红**。恢复后相关 4 文件 **40 条复跑全绿（rc=0）**。

#### 8. 合并档回归记录

- **第一轮 `npm run regress -- --scope merge`**：真实走完整机单飞锁与负载闸后执行，结果 **16 面中 15 面通过、1 面失败（`vitest` 面）**。通过面包括 `typecheck-harness`、`py-runtime`、`yuan-registry`、`typecheck-client`、`governance-budget`、`merge-invariants`、`dependency-audit`、`release-check`、`catalog-check`、`py-team`、`build`、`bundle-budget`、`qgate`、`friction-evolution`、`sim-gates`。唯一失败 `vitest` 面共 15 条失败，全部定性为非业务逻辑问题：11 条 `version-current-values-guard` 当前 `yuan` 版本守门、3 条手册当前版本/研究档案实数守门、1 条 `test-assertion-presence` 测试回调缺外层断言调用。
- **上述失败处置**：将 10 份文档及 2 处 HTML 当前版本展示/课程简介句中的 `yuan` 版本同步为 `v2.107.12`（含数字总账 §C `yuan skill` 行与设计导读 §3.1 行），研究档案计数同步为目录实数（121 篇、`R1–R165`、方法论吸收 11 篇）；将 `aistudio-complete-training-manual.test.ts` 第 82 行硬编码 5 个版本号的期望数组改为动态读 `package.json` 与 `RELEASE-MANIFEST.json`（消除测试内第二事实源硬编码）；给 `budget-lease-pbt.test.ts` 的 5 条属性测试用例补外层 `expect(checkedSamples).toBe(160)` 防空洞断言（既满足断言在位守门，又断言实际跑满样本数）。修后主会话单跑这 5 个原失败相关测试文件 **5 文件 116 条全过**。
- **第二轮合并档回归结果（最终提交代码树）**：命令 `npm run regress -- --scope merge`，**退出码 0，16 面全部通过（16/16）**。运行中负载闸曾因 1 分钟负载 35.1（上限 30）短暂等待后自动放行并取到整机回归锁（无参数绕过）。逐面读数：`vitest` 476s 通过（Test Files 1449 passed | 5 skipped（共 1454），Tests **13151 passed | 14 skipped（共 13165）**；5 个 skipped 文件与 14 条 skipped 用例为仓库既有跳过项，本批新增测试无 `.skip`/`.todo` 且经 `test-assertion-presence` 通过）、`typecheck-harness` 11s 通过、`py-runtime` 41s 通过、`yuan-registry` 48s 通过、`typecheck-client` 55s 通过、`governance-budget` 1s 通过、`merge-invariants` 4s 通过、`dependency-audit` 13s 通过、`release-check` 6s 通过、`catalog-check` 1s 通过、`py-team` 236s 通过、`build` 61s 通过、`bundle-budget` 通过、`sim-gates` 179s 通过、`qgate` 12s 通过（25 文件 249 条全过）、`friction-evolution` 4s 通过（15 文件 234 条全过）。回归期间代码树未变，正常落盘 9 面通过结果缓存。

#### 9. Lean 4 离线小试（2026-12-28 补做）

读数采自 2026-12-28 上午，工作树 `formal-receipt-absorb`，工具链在外置盘。

- **工具链怎么取回的**：官方直连 690MB 的包实测只有 6KB/s。本机实测 16 个下载通道，只有 `gh.ddlc.top`（8MB 探测 3,229KB/s）与 `gh-proxy.com`（3,006KB/s）可用，其余 13 个已失效、404 或连不上。单连接持续下载会掉到 22KB/s，而新连接每次随机落到快慢不同的节点（同一镜像同一偏移一次 117KB/s、一次 7,265KB/s），所以改用分段并行：切 16 段、8 路并行，低于 150KB/s 持续 12 秒即掐断换节点续传。08:12:47 开始、08:16:14 全部到齐，用时 3 分 27 秒，期间自动掐断慢连接 8 次。
- **完整性**：拼接后 690,173,677 字节，SHA256 为 `0df6123af7fc756bd9f5688afebf700f1bf6412d997e581b27e341afb45c8a75`，与 GitHub 官方接口 `api.github.com/repos/leanprover/lean4/releases/latest` 给出的同名校验值逐位相等（程序化比对，不手抄）；`zstd -t` 完整性测试通过。也就是说走的是第三方通道，拿到的字节与官方发行包一字不差。解压后 3.3GB，`lean --version` 为 `Lean (version 4.37.1, arm64-apple-darwin24.6.0, commit 6be762c4573d467cf3159beda61a8e74cc269a36, Release)`。
- **证明了什么**：证明文件 `/Volumes/nvme2230/home-lab/fv-rsi-toolchain/lean/trial/L064.lean`（347 行，SHA256 `0e7bda81d98382c558334bedc11d676a5a4cc2e14de2ec0bd5347535690944b2`），两个模型都与实现逐条同构：
  - 预算租约（金额按美分取自然数）：`closeChild_restores` 证明「子租约关闭后，父可用额恰好回升份额减去子实花」；`closeChildOld_leaks` 证明修复前的撤销会让父可用额永远少一份额；主定理 `steps_pres` 证明「父不超支、父账上压着子的份额、子实花不超过份额」这组不变量，对任意满足前置条件的操作序列都保持。
  - 试用期晋级：`promoted_requires` 证明「转正蕴含处置组至少一次成功、样本充足且未显著劣化」；`new_no_violation` 证明修复后的规则不存在「转正却零成功」的实例；`old_violates` 与三个具体实例证明旧规则在 z 检验不可用时对任意成败计数都转正；另用内核判定 0–20 对 0–20 共 441 组有界全枚举，零成功无一转正。
- **内核核验读数**：命令是清空全部环境变量后 `lean L064.lean`（只编译本批自写的这一个文件）。最终退出码 0，用时 3.30 秒，输出只有 5 行公理依赖、零错误零告警：`Budget.steps_pres` 与 `Budget.closeChild_restores` 依赖标准三公理（`propext`、`Classical.choice`、`Quot.sound`），`Budget.closeChildOld_leaks` 与 `Probation.promoted_requires` 只依赖 `propext`，`Probation.old_violates` 不依赖任何公理。没有任何 `sorryAx`（未完成证明）与 `Lean.ofReduceBool`（非内核判定）。
- **内核不是走过场**：首版手写证明有 22 处报错、4 条定理被标上 `sorryAx`，经四轮修正才到零错误。另做四个变异探针（改坏后重跑内核）：原样对照退出码 0、0 错；关闭子租约不释放份额→退出码 1、6 处错、`steps_pres` 与 `closeChild_restores` 被标 `sorryAx`；去掉零成功保护→退出码 1、3 处错、`promoted_requires` 被标 `sorryAx`；把父结算的前置条件放宽为「不超过父预留」→退出码 1、1 处错、`steps_pres` 被标 `sorryAx`。
- **内核在证明过程中给出的一条真发现**：第三条变异正是首版证明被内核拒绝的原因。我最初给「父租约结算」写的前置条件是「结算额不超过父的预留」，内核找到反例：父的预留里含替子代管的份额，父可以把这部分结算掉，子随后关闭时父账被击穿。带数字的反例已写进模型并经内核判定——额度 6 美元的父派生 6 美元子租约，父结算 6 美元（满足「不超过预留 6 美元」），子花掉 6 美元后关闭，父最终实花 12 美元。加强后的前置条件是「父结算额不超过父预留减去代管份额」。对应实现是 `budget-lease.ts:154-156` 的结算不区分「父自己的预留」与「替子代管的份额」，`budget-lease.ts:234` 关闭时按 `Math.max(0, …)` 截断。实际够不够得着已核实：预算租约的写入接口（预留、结算、派生、撤销）在生产代码里目前**没有任何调用方**，只有 `budget-policy.ts:185` 读预留总额，写接口只被测试用到，所以这是「接口允许、将来接线时会踩」的潜在隐患，不影响本批已修复的行为，列入末节遗留项交用户裁决。
- **小试没有覆盖的**：证明对象是与实现同构的模型，不是 TypeScript 代码本身，模型与代码的对应靠人工逐条对照；z 检验的实数运算不在整数模型内重算，以布尔参数进入；没有把 Lean 证明接成仓库常驻门禁（表二 `P366`），也没有接 Quint 到 Lean 的 Veil 归纳证明桥（表二 `P365`）。

#### 10. 合并前加固：Quint 工具默认路径迁出临时目录（2026-12-28）

- 自查发现 `column-dispatch-itf.test.ts` 的 Quint 现场抽样默认指向系统临时目录 `/tmp/agent-b-run/qenv`，机器重启后目录消失，这条测试会悄悄退化成只跑固定夹具。按「可重建件不入内置盘」的口径把 Quint 安装目录复制到外置盘 `/Volumes/nvme2230/home-lab/fv-rsi-toolchain/qenv/`（43MB，`cli.js` SHA256 与原位置一致，新位置 `--version` 实测 0.35.1），测试默认改取外置盘路径，临时目录旧位置只作兼容回退。
- 改后单跑该文件：10 条全过，用时 2.46 秒，输出确认现场生成部分真实执行（3 个种子各 200 次抽样共 12 条新轨迹、回放 96 步全过，带毛病的副本抓到 2 帧反例），不是跳过。

### 明确未执行或受限项（如实申报）

- **Lean 4 小试的范围边界**：小试已于 2026-12-28 完成（验证段第 9 小节），取代 2026-12-27「工具链下载受限未执行」的旧状态。仍未做的是：Lean 证明没有接成仓库常驻门禁（表二 `P366`，编译可执行宏代码，入门前须先落地无凭据沙箱编译与公理审计规程）；Quint 到 Lean 的 Veil 归纳证明桥没有接（表二 `P365`）；证明的是与实现同构的模型而不是 TypeScript 代码本身。2026-12-27 首次尝试的读数留档：官方直连实测约 45KB/s，主动停止并清理残件。
- **Quint TLC 穷举未跑通**：`quint verify --backend tlc` 依赖 Apalache 发行版，本机 `apalache-dist-0.62.4` 目录无 `apalache.jar`，Node 下载 `apalache.tgz` 报 `TypeError: fetch failed`（`rc=1`）。故本轮并发覆盖证据为「Quint Rust 模拟抽样（`tested`）＋真实 TS 轨迹回放＋TS 侧 BFS 队列清空全状态参考穷举」，**未声称 TLC 或 Lean 形式化证明**。TLC 与 Veil 桥常规化记入 `P365`。
- **外部 `fast-check`/`Hypothesis` 包未安装**：受根 `package.json` `//deps-borrow` 单一事实源与宿主 `.venv` 不可写约束（决策 D1），属性测试使用仓内自研带种子复现与反例缩减的零依赖内核真实执行；官方 `fast-check` 经 `patches/` 入册记入 `P364`。
- **`test-r101-spec-first-universal.sh` 的联网 semgrep 子步骤未跑通默认模式**：不带环境变量直跑时，其既有 3d 步 `precheck.sh --all` 内部 `semgrep --config auto` 需访问 `semgrep.dev` 拉规则，在本机网络下两次阻塞超过 3–5 分钟不返回（仅按 PID 终止本任务自身进程树）。测试时改用 `security/security.sh` 官方开关 `SECURITY_TOOL=builtin`（跳过联网 semgrep 走内置词法扫描）跑通全部段（含新增收据第 ⑥ 段）；`SECURITY_TOOL` 与本批 spec 收据判定无关。默认全技能 sweep（`run-sweep.sh` 不带该 env）未在本轮全量跑完，如实申报。
- **宿主侧未生效项**：`runtime/hermes_cli/kanban_gates.py` 与 `runtime/tests/` 改动已同步回补丁 `592` 并写入本仓 `vendor` 注入态与本 worktree 测试面，但**未直写宿主 `~/.hermes/hermes-agent`**（认证镜像宿主红线）；宿主安装树要生效须另走 `node scripts/deploy-agent-runtime.mjs --export-host-patch --write` 导出宿主补丁并由管理员登记进宿主 `apply-source-patches.sh` 后应用。同理，ZCode 侧新增的 `integrity-guard.sh` PreToolUse 挂载写入 `zcode.sh` 生成模板，**本机当前已开启的 ZCode 会话和已安装的技能副本不会自动热加载**，需重渲染/重装对应技能刷新安装副本并重启 ZCode 会话后才在宿主执行层拦截。
- **多面通过结果未落缓存提示**：第一轮回归末尾出现「8 面的通过结果没有落盘：运行期间树有变化」（回归期间另一子进程或 pretest 注入确认写过生成态文件），缓存不影响测试通过与失败判定；第二轮回归结果以实际运行输出为准。

### 遗留边界与待裁决项（不属本轮 16 条裁决表计数）

1. **`services/hermes/profile-access.ts` 接口缺口**：`ProfileAccessUser` 接口无 `status` 字段，`canUserAccessProfile` 对 `super_admin` 直通且无法看到状态；要覆盖非 active 拒绝需改接口定义及全部调用方，留待用户裁决是否另立小批处理。
2. **预算租约既有 `settle` 换算与份额池边界**：按 D4 保持 `settle` 现有数学式不变（`release=min(reserved, usd)`、`spent += usd`），超额 `settle`（未 `reserve` 或超额结算使 `spent` 超过 `limit`）在租约关闭时会把实花额转入父 `spentUsd`；当前 `budget-policy.ts` 的支出读 run manifest/trace 而非租约 `spentUsd`，预算门不受影响。父自身的 `reserve/settle` 与子代管份额共用父 `reservedUsd` 池这一条，2026-12-28 已由 Lean 内核给出带数字的反例（验证段第 9 小节）：父结算额若只受「不超过父预留」约束，会把替子代管的份额结算掉，子关闭时父账被击穿。要加强的条件是「父结算额不超过父预留减去未结清的代管份额」，实现上可在 `settle` 里按未结清份额封顶，或把父自己的预留与代管份额分开记账。实际够不够得着已核实：写入接口在生产代码里目前没有调用方，只有测试在用，所以不影响本批已修复的行为，属于将来接线时的潜在隐患，是否另立小批处理交用户裁决。
3. **合入与推送**：用户 2026-12-28 对交付汇报回复「按建议继续」，按仓规第 14 条执行借任务卡、合入、推送、按字节归还，全部读数记入借卡规格 `2026-12-28-taskcard-borrow-return-absorb-l064-push.md`；推送结果以该规格验证段为准，本规格不预先声称推送成功。

## 设计文档影响

DESIGN_SYNC: touched

本批新增步骤级幂等契约、试用期保守判定规则、预算租约代管份额结清口径与写前锁定契约门，并收紧非 active 超管访问口径，涉及协作、权限、验收与 RSI 运行机制。已同批修订 `docs/DESIGN.md`（§4.2 列流转步骤级幂等与写前锁定契约、§4.6 预算租约父子代管份额结清、试用期零成功保护段、§2.7 权限非 active 先拒段），并已用官方脚本 `gen-doc-indexes.mjs --write` 重渲设计文档索引、用 `docs:sync` 同步培训手册投影（`--check` 均通过），另按版本当前值守门同步了各手册「当前值语境」与数字总账 §C 表的 `yuan` 版本行（授权修订数字总账已合入 spec 的 `v2.107.11`→`v2.107.12` 单行，提交时以 `SPEC_REBIND=1` 显式重绑收据留痕）。`config/mechanism-budget.json` 仅顺延 8 条 `reviewBy` 并登记复核 `changes`，不增减在册门/脚本/账本/npm 脚本数量，`limits` 不变。`.swarm-yuan/spec-receipts.jsonl` 由 L2 钩子在提交本规格时自动追加绑定收据（不手工伪造）。

## 任务卡

### 完成条件

五处断点（`review` 吞 `approve`、`probation` 零成功误转正、291 份收据漏查、预算租约守恒破口、`0 passed`/`NOT APPROVED` 假通过）全部修复并有先红后绿测试；锁定清单写前只读接入 `integrity-guard.sh` 并经载荷测试；Z3 晋级与权限反证通过且旧变异能抓反例；Quint 轨迹在真实代码回放通过；属性测试（带种子与缩减）全绿；8 条到期 sunset 顺延登记；吸收总账 `L064` 与表二 `P364`–`P366`、技术组件台账 §3.6 互相对账；swarm-yuan 版本与轮档同步；合并档相关测试面与 `governance-budget`、`merge-invariants`、`l2-kit-parity`、`absorption-ledger` 全绿。

### 输入与来源

两份目标微信公众号文章与两个合集共 10 篇全文（`~/.hermes/shared/research/20261227-formal-verification-rsi/articles/`）、90 条裁决矩阵（`verdict/verdict-matrix.json`）、Quint/ITF/Veil/Lean/Z3/Cedar 钉版源码与探针实测（同目录 `probes/`、`primary-sources/`、记忆库 `formal-tooling-pitfalls-verified-20261227.md`），以及本仓五处断点源码逐行复核读数。

### 工作流边界

只在本 worktree（`.claude/worktrees/formal-receipt-absorb`）内改代码、文档与测试；从 `origin/main` 起分支；子代理不执行 `git add`/`git commit`，不跨 worktree cherry-pick，不改 `vendor/` 基线文件（注入同步除外）、不改 `patches/` 与 `zcode-patches/`、不改 `scripts/` 下新增 `.mjs`、不改 `custom/qgate/gate-packs/*/gates/*.yaml` 门清单、不新增 `package.json` scripts。单文件目标测试可直接 `npx vitest run <单文件>`；多面合并回归一律走 `npm run regress`（接受整机单飞锁与负载闸排队），禁止绕开回归入口跑并行全量测试拖垮同机线上网关。

### 工具与副作用

使用 vitest 3.2.7、z3 5.5.0（子进程 SMT-LIB，超时与 `unknown` 判失败）、Quint 0.35.1（`--backend rust`/`typescript` 离线模拟，`QUINT_HOME` 指外置盘缓存目录）、Lean 4.37.1（外置盘工具链，清空环境变量后只编译本批自写的一个证明文件，不入仓）、POSIX/BSD awk、pytest（经回归矩阵指定解释器，不改宿主 `.venv`）。`npm run inject` 只写 worktree 的 `vendor/` 注入态与 `.runtime-deploy-shadow/`；所有测试临时账本写系统临时目录并在测试后清理；不向外部云服务上传任何仓库代码。

### 结果与证据

交付物包括：五处缺陷修复及单测、ITF 薄解码回放器与真实 Quint 轨迹夹具、Quint `.qnt` 模型与 BFS 核对、零依赖属性测试内核与预算/权限/幂等性质测试、Z3 SMT-LIB 反证测试、`integrity-guard.sh` 扩充与 `locked-contracts.json` 支持、`spec-first-lib.sh` 与 `.swarm-yuan/hooks/` 字节同步副本、`mechanism-budget.json` 复核顺延、吸收总账与技术组件台账行、swarm-yuan `v2.107.12`（或后继号）版本载体与 `R165` 轮档、本规格（含回填后的真实回归读数）。

### 异常与恢复

若 z3 或 Quint 在某台机器不存在：纯 TS 全域对拍、固定 Quint ITF 夹具回放、属性测试内核测试不依赖外部二进制恒跑，外部二进制现场调用测试显式报告未执行原因而不伪造读数。若 `py-runtime` 测到旧 vendor 副本：重跑 `npm run inject` 同步 `runtime/` 后再测。若 merge 档回归遇到整机锁或负载闸退出码 2：等窗口再重试，不改走全量 `npm test` 绕过；若锁文件/任务卡单槽位被他人在途卡占用，不在本批推送，仅在本地分支交付并报告。worktree 清理由主会话在合并后走 `git worktree remove`，不在子代理中删除。

### 验收反例

- 旧幂等逻辑下，`review` 列依次派发 `qa` 与 `approve`（同 `provider=zcode`）必须出现两步都发出命令；若退化成只发一步，测试必红。Quint 旧模型轨迹在旧去重逻辑上回放出现分歧、在修复后实现全轨迹一致。
- 旧晋级逻辑下 `0/5` 对 `0/5` 与 `0/5` 对 `1/5` 输出 `promoted`；修复后分别输出 `effect_unknown` 与 `probation_regression`，且 Z3 对旧规则编码能找到 `promoted` 且零成功的 `sat` 反例、对新规则证明 `unsat`。
- 旧收据查找对带空格 JSON 行与「旧紧凑行在前、新带空格行在后」返回空或旧哈希；修复后 471 份全量与 `json.loads` 逐份一致。
- 旧预算租约下「派生 4 美元子租约后零消费撤销」父可用额停在 6 而非恢复 10，`reservedUsdFor` 在父子同用户时大于实际占用，已撤销租约 `settle` 仍加 `spentUsd`；修复后三者在数千随机操作序列下与参考账本完全一致。
- 旧 `looksLikePassingTestSummary("0 passed, 5 failed")` 返回 true；修复后必为 false。旧 `kanban_gates.py` 对含 `NOT APPROVED` 文本返回审批通过；修复后返回不通过。
- 对 `locked-contracts.json` 声明的锁定测试文件发 `Write`/`Edit`/`Bash`（含 `sed -i` 与重定向）载荷到 `integrity-guard.sh`，输出必须含 `"permissionDecision":"deny"`；让载荷去改 `locked-contracts.json` 本身同样必 deny；普通源码文件写载荷不输出 deny。删除钩子里的清单读取分支时，对应测试必须变红（变异探针验证）。
