# 沙箱模块的入库编译产物与源码对齐（2026-12-25）

> 吸收总账：不适用（本仓缺陷根治，不是外来材料吸收）

日期：2026-12-25。写给谁看：维护执行沙箱模块与门禁运行器的人——持续集成上那条真沙箱用例为什么连红三次、根因在哪、怎么防复发、怎么复跑验证。

## 变更

**现象**。产品测试的持续集成（工作流 `product-tests`）在 a0ac72eb6c、f40bf32317、ca9338c8c8 三次主干推送后都是红的。取 ca9338c8c8 那次的测试报告：12931 例、失败 1 例，是 `custom/server/orchestrator/__tests__/gate-runner.test.ts` 的「真沙箱、真 git > 干净且已提交的仓 → pass；加了未跟踪文件 → fail 并列出路径」，报错原话是 `fatal: could not open '/dev/null' for reading and writing: Permission denied`。

**根因有三层**：

1. `custom/server/sandbox/exec-sandbox.js`（连同 `exec-sandbox.d.ts`）是 2026-10-22 手维护的编译副本，入库供门禁框架的命令执行器经 `createRequire` 加载。源码 `exec-sandbox.ts` 在 11-16（输出截断标志、进程边界可注入）与 12-23（设备节点改走 `--dev-bind`）两次修改后，这两份副本没有跟。逐行比对：副本缺 12-23 的 `--dev-bind` 分支、缺 11-16 的 `stdoutTruncated`／`stderrTruncated` 两个字段与注入参数。
2. 测试框架与 ts-node 对不带扩展名的导入都先解析 `.js`。`orchestrator/gate-runner.ts`、`orchestrator/controller.ts`、`redteam/exec-probe.ts` 与三份测试不带扩展名导入这个模块，跑的一直是旧副本。探针实测（判据取新实现独有的注入参数分支 `deps.platform`）：把 `.js` 换回旧副本，不带扩展名导入到的 `detectSandboxSupport` 不含该分支；按生成器重生成后含。所以 12-23 那次修复只落在源码上，持续集成与产品运行时都没用上。
3. 没有任何守门把这份副本和源码绑在一起；12-23 与 12-24 两批在没有取到持续集成读数的情况下写了「已修复」。

**Linux 上的对照实测**（一次性容器、非特权用户、bubblewrap 0.13.1）：只读根加普通 `--bind /dev/null /dev/null` 时，挂载属性带 `nodev`，git 报同一句错、退出码 128；换成 `--dev-bind`，挂载属性是 `rw,nosuid`，git 正常取到提交号，`git status --porcelain` 列出未跟踪路径。源码里的修法本身是对的。

**本批改动**：

1. 新增生成器 `scripts/build-sandbox-cjs.mjs`：从 `exec-sandbox.ts` 生成 `exec-sandbox.js`（CommonJS）与 `exec-sandbox.d.ts`，文件头注明是生成物；`--check` 只比对不写盘，漂移退出 1。
2. `npm run qgate:build` 前置一步生成。
3. 两份产物按生成器重生成，带上 11-16 与 12-23 两次修改。
4. 守门 `custom/__tests__/sandbox-cjs-parity.test.ts` 锁三件事：两份产物逐字节等于生成器输出；产物经 CommonJS 加载后导出的函数与源码入口一致；`custom/` 与 `scripts/` 下不许再出现 `.js` 带 `.ts` 同名兄弟（生成器产物清单除外）。
5. 机制预算：脚本在册 82→83、上限同批上调并登记退役条件；`scripts/README.md` 根目录入口表加一行；门禁框架命令执行器里的加载注释改指生成器。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 两份产物保留并入库，改为由生成器生成 | 命令执行器在源码态经 `createRequire` 加载它；vitest 与 ts-node 的 CommonJS 加载器读不了 `.ts`。不入库则全新检出的沙箱档直接判不可用 | 备选「删产物、执行器改动态导入 `.ts`」在 `createRequire` 下不可行 |
| D2 | 各处不带扩展名的导入不改 | 产物与源码等价后，两种导入拿到同一实现；产品运行时（ts-node）本来就走 `.js`，测试走同一份 | 备选「全部改成显式 `.ts`」要动 7 个文件，且让测试与运行时走不同入口 |
| D3 | 守门加一条「不许再有 `.js`／`.ts` 同名兄弟」 | 只锁这一对，下次别处再手放一份副本照样遮蔽源码 | 例外清单就是生成器产物 |
| D4 | 新增脚本按机制预算登记（仓规 13） | 上限须等于在册数 | 配对降级＝这份副本从可独立编辑的第二份源码降级为生成物 |

决策只记在本节。

## 验证

- **持续集成读数**：运行 51559903624 的测试报告 12931 例、失败 1 例（即上面的真沙箱用例），报错原话与 Linux 对照里普通绑定一侧一字不差。
- **Linux 对照**（一次性容器、非特权用户、bubblewrap 0.13.1）：普通 `--bind /dev/null /dev/null` 的挂载属性 `rw,nosuid,nodev`，git 退出 128；`--dev-bind` 的挂载属性 `rw,nosuid`，git 取到提交号、写入 `/dev/null` 成功、`git status --porcelain` 列出未跟踪路径。
- **生成器**：对旧副本跑 `--check` 退出 1 并点名两份产物；生成后再查两份都是 ✓。产物按 CommonJS 直接加载，导出 `detectSandboxSupport`、`runSandboxed` 两个函数。
- **守门** `custom/__tests__/sandbox-cjs-parity.test.ts` 三例全过。变异探针两条都被杀：往 `exec-sandbox.js` 末尾加一行注释，第一例红；在 `custom/server/` 下放一对同名的 `.ts` 与 `.js`，第三例红；复原后三例绿。
- **受影响的测试逐个直跑**：`custom/server/sandbox/` 2 文件 15 例、`gate-runner.test.ts` 26 例、`exec-probe.test.ts` 6 例、`qgate-command-sandbox.test.ts` 3 例、`gate-executor.test.ts` 57 例，全过（本机是 macOS，走 seatbelt 分支；Linux 分支由持续集成验证）。
- **类型检查** `npm run typecheck:harness` 通过；**门禁框架构建** `npm run qgate:build`（含新生成步骤）退出 0、产出 `custom/qgate/dist/cli.js`；**机制预算** `node scripts/governance-lint.mjs --budget` 0 个问题。
- **脚本直跑守门** `scripts/__tests__/direct-run-guard.test.ts` 10 例全过。首版生成器手写了入口路径比较，被这条守门点名（仓规：根目录脚本的直跑判定一律走 `scripts/lib/cli-contract.mjs` 的 `isDirectRun`），已改用；改后 `--check` 仍退出 0。

未采集：修复后的持续集成读数要等本批推送后才有；持续集成机的 bubblewrap 版本与内核和对照容器不同，`--dev-bind` 在那边是否同样放行设备访问以那次读数为准。

## 设计文档影响

DESIGN_SYNC: none——不改产品能力与设计参数。设计正本 2026-11-16「图执行可信地板」写明门禁复用 `runSandboxed` 并保留脱敏有界证据，本批恢复的正是这次已入库变更在门禁运行器与红队探测两处的本意（此前两处因跑旧副本而缺截断标志）。

## 任务卡

### 完成条件

两份产物逐字节等于生成器输出；不带扩展名导入到的实现含 `--dev-bind` 分支；守门三件事全绿且三条变异探针都被杀；沙箱、门禁运行器、红队探测、门禁框架沙箱档四组测试全绿；类型检查与机制预算检查通过。

### 输入与来源

持续集成运行 51559903624 的失败作业日志与测试报告产物（仓外留存 `/Volumes/nvme2230/home-lab/release-v1037/ci-ca9338c8c8-junit/` 与 `ci-product-tests-ca9338c8c8.log`）；一次性 Linux 容器对照实测；仓内 `custom/server/sandbox/`、`custom/qgate/src/executors/command.ts`、`config/mechanism-budget.json`。

### 工作流边界

在发版工作树 `.claude/worktrees/release-v1037` 上做；只写仓内。一次性容器只做对照，不碰在跑的服务与容器。

### 工具与副作用

生成器、vitest 直跑单文件、`npm run typecheck:harness`、`node scripts/governance-lint.mjs --budget`。副作用：两份入库产物内容变化；`npm run qgate:build` 多一步生成。

### 结果与证据

本规格「验证」节的读数。

### 异常与恢复

守门红：按提示重跑 `node scripts/build-sandbox-cjs.mjs`，不在守门上放宽。回退：本批整体回退即回到旧副本状态（持续集成那条红随之回来）。

### 验收反例

手改 `exec-sandbox.js` 一个字节 → 守门红。改了 `exec-sandbox.ts` 没重跑生成器 → 守门红。在 `custom/server/` 下放一对同名的 `.ts` 与 `.js` → 守门红。
