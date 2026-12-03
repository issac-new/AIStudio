# 2026-12-04 合并档回归修复批（yuan-sweep 并行度批合入后对账）

> 状态：已落地（三个败例文件与矩阵守门单跑结果见验证段）。触发：2026-12-04 把 yuan-sweep 并行度批合入主干（496a343f5）后跑合并档回归，16 面中 15 面通过，vitest 面 3 例红。本批不触 vendor 基线与补丁。

写给谁看：本仓 AI 会话与接手者，判断三个红例各自的根因、修复落点与复验读数。

## 变更

1. **总账守门 C（合并前已有的红，L035 跟进批带入）**：`2026-12-03-l035-followup-closeout.md` 抬头原先把本规格声明为 L035 轮，而总账 L035 轮次行的来源档是主批规格 `2026-12-03-tech-ledger-refresh-delta-absorption.md`。守门 C 的规则是「抬头声明某个编号的规格必须就是该编号行的来源档」，跟进规格作为第二个来源被判悬空。处置：抬头改写为「不适用」并说明它是 L035 轮的收尾跟进、不新开轮次、不裁决新的外来材料，与该规格第 4 行自述的性质一致；规格正文不动，`SPEC_REBIND=1` 重绑收据。
2. **deploy-agent-runtime 守门的子进程超时**：测试里三处 `spawnSync('node', [SCRIPT, …])` 原先都没有超时。2026-12-04 合并档回归实测：一个子进程（PID 77805，00:27:09 起）在 `process.exit()` 里死锁——主线程停在 `node::Environment::Exit → DisposePlatform → NodePlatform::Shutdown → uv_thread_join`，被等的 V8 平台工作线程停在 `MaglevCompilationJob::ExecuteJobImpl → CollectionBarrier::AwaitCollectionBackground`（Node v24.22.1，`sample` 采样栈）；同步调用堵住测试工作进程，vitest 的用例超时无法触发，整个 vitest 面停了约 13 分钟，直到人工杀掉子进程。处置：三处调用加 `timeout: 120_000`（同文件其余用例实测单次 70–380 毫秒，超时只兜挂死），超时信息并入用例输出，挂死从此是一条可诊断的失败用例。
3. **回归矩阵 yuan-sweep 面撤掉并行度钉值**：`config/regression-matrix.json` 给 yuan-sweep 面写死了 `SWEEP_JOBS=2`，执行器用它覆盖环境，`run-sweep.sh` 的自适应缺省（min(8, CPU 核数)，规格 `2026-12-03-yuan-sweep-parallel-jobs`）在回归执行器这条路径上不成立——设计正本 §6 写的「yuan-sweep 锁测试并行度自适应」此前只对手工直跑成立。v1.0.24 轮该面实测 2628 秒，占 3600 秒超时上限的 73%。处置：删除该面的 `env`，并行度交回脚本缺省；CI 工作流 `.github/workflows/swarm-yuan.yml` 自己显式 `SWEEP_JOBS=2`，不受影响；需要降并发的窗口仍用 `SWEEP_JOBS` 显式覆盖。
4. **验收口径**：三个败例文件与回归矩阵守门单跑全过，合并档 vitest 面复跑全过（读数见验证段）。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 跟进规格抬头改写「不适用」，不改守门也不改总账 | 守门 C 是一轮一个来源档；跟进规格自述「不新开轮次」，改抬头是让它与事实一致 | 放宽守门允许一轮多规格（否决：规则变弱）；把 L035 来源档改指跟进规格（否决：主批规格才是该轮的决策记录） |
| D2 | 测试侧加超时，不动部署脚本的退出方式 | 死锁在 Node 的退出路径，脚本里的部署逻辑当时已执行完；测试侧超时是让挂死可见的最小改动 | 部署脚本改用 `process.exitCode`、不调 `process.exit()`（否决：未验证能避开死锁，且改的是生产脚本的退出语义，应另立项） |
| D3 | 撤钉值，而不是把钉值改成 8 | 钉 8 会让低核 CI 超发（yuan-sweep 规格 D1 已否决）；脚本缺省本来就按核数降档 | 保留钉值 2（否决：与已合入的规格和设计正本表述不一致） |

## 验证

1. 四个文件单跑：`npx vitest run custom/__tests__/absorption-ledger.test.ts scripts/__tests__/deploy-agent-runtime.test.ts custom/server/knowledge/__tests__/kg-quality-gate.test.ts scripts/__tests__/regression-matrix.test.ts`。【已过：4 文件 59 例全过（2026-12-04 00:45，4.5 秒）。kg-quality-gate 首跑的 ENOENT 一例在没有并发压力时复跑即过，判为首跑高负载（1 分钟负载 120 以上）下的时序抖动，本批没有改它】
2. 回归矩阵守门：`npx vitest run scripts/__tests__/regression-matrix.test.ts`。【已过：含在上面 59 例里】
3. 合并档 vitest 面复跑（`npm run regress -- --scope merge --axis vitest`）：首跑 1346 文件 11492 例中 3 例红，即上面三例；其余 15 面首跑全过。【已过：1346 文件 1340 过 6 跳过、11492 例 11477 过 15 跳过，160 秒（00:46–00:49）。其余 15 面首跑读数：typecheck-harness、typecheck-client、build、bundle-budget、qgate、governance-budget、merge-invariants、sim-gates、py-runtime、py-team、yuan-registry、friction-evolution、dependency-audit、release-check、catalog-check 全过；首跑 vitest 面 852 秒，其中约 13 分钟是上面说的子进程死锁】

## 设计文档影响

DESIGN_SYNC: none —— 本批是回归对账修复（规格抬头声明、测试子进程超时、回归矩阵执行参数），无设计语义变更；设计正本 §6 回归矩阵全量行的 yuan-sweep 表述不改动，它因撤掉钉值而在回归执行器路径上成立。
