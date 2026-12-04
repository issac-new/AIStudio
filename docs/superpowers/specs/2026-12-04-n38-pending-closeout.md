# 挂账 N38 清偿批：Ycode 依赖升级、部署脚本自然退出、门禁用例抖动、team 仓宿主同步（2026-12-04）

> 状态：实施中（N38-1、N38-2、N38-4、N38-5 本批清偿；N38-3 网关重启的时机由用户定，本批不执行）。
> 来源：挂账台账 2026-12-04-release-v1025-pending-batch。用户 2026-12-04 令「完成挂账」。

## 变更

### N38-4 部署脚本改自然退出

- `scripts/deploy-agent-runtime.mjs` 全文是顶层同步代码，靠六处 `process.exit()` 结束进程（找不到覆盖层根、导出补丁成功与失败、源目录缺失、`--explain-worktree`、末行状态码）。Node v24.22.1 在高负载下约 2% 的进程做完工作后卡在退出路径，等 V8 后台编译线程。
- 改法：脚本主体收进 `main()`，六处提前退出改为 `return` 退出码，末尾 `process.exitCode = main()`，进程自然退出。退出码语义逐处不变（0 成功、1 失败、2 部分完成）。
- 两处规避同步撤掉：`scripts/inject.mjs` 的 `runDeployAgentRuntime` 与 `scripts/__tests__/deploy-agent-runtime.test.ts` 三处 `spawnSync` 不再带 `--single-threaded`。测试因此回到真实路径：脚本若再引入 `process.exit()`，测试会以超时暴露，而不是被旗标盖住。
- 防复发：测试里加一条静态断言，脚本源码不得出现 `process.exit(`。

### N38-5 质量门禁用例的满载抖动

- 根因订正。台账原文写的是「测试自己的清理与断言之间的竞态」。第六轮回归日志显示该用例耗时 8078 毫秒，与桥接子进程的 8 秒强杀熔断吻合（`custom/server/knowledge/board-graph.ts:66`）。满载时 Python 起得慢，首轮同步的 `entity-batch` 被杀，同步降级返回、正式快照没有落盘，用例第一次扫快照目录就报 `ENOENT`。只把断言改成容忍目录不存在，报错会变成列表不等，用例照样红。
- 改法三处：
  1. `board-graph.ts` 的熔断时长可由环境变量 `KG_BRIDGE_TIMEOUT_MS` 放宽，生产缺省值仍是 8000 毫秒。
  2. 用例在 `beforeEach` 里把熔断放宽到 60 秒，三条端到端用例的超时从 30 秒提到 90 秒，保证熔断先于用例超时触发，失败信息可诊断。
  3. `snapLabels` 在快照目录不存在时返回空列表，与 `listBoardSnapshots` 的既有语义一致（目录不存在等于没有快照）。
- 守门两条：熔断放宽后慢桥不被杀；缺省熔断仍然生效。

### N38-1 Ycode 依赖升级（zcode 补丁 016）

- 新增 `zcode-patches/016-deps-security-overrides-20261204.patch`，登记进 `zcode-patches/series`。它在根 `package.json` 的 `pnpm.overrides` 里改两条、加一条，锁文件随之重新解析（pnpm 10.33.2，`--lockfile-only`）：
  - `dompurify@3`：3.4.17 → 3.5.1（清掉 GHSA-hrxw-jjj6-2g2j 高危与 GHSA-qm7q-q8h9-jg8q 中危）
  - `cross-spawn@7`：新增，钉 7.1.2（清掉 GHSA-m6qr-m48x-3xhh 高危）
  - `node-forge@1`：1.4.3 → 1.4.4（清掉 GHSA-w73w-hhm4-q25p 低危）
- tar（修复线 ≥8.0.0）与 minimatch（≥11.0.8）跨大版本，留在在案清单，挂到下次 Ycode 基线换血。
- `config/accepted-vulnerabilities.json` 删掉已修复的四条，40 → 36；`scripts/__tests__/dependency-audit.test.ts` 的写死条数同步。
- 守门 `custom/__tests__/zcode-patches-guard.test.ts` 改成「同一选择器后序依赖类补丁覆盖前序」：016 改写了 013 钉的两个值，原断言逐补丁核对精确版本会把 013 判红。
- `RELEASE-MANIFEST.json` 的 `modules.ycode.activePatchCount` 14 → 15；`config/mechanism-budget.json` 的 `limits.zcodePatches` 14 → 15 并登记变更与退役条件。

### N38-2 team 分发副本与宿主已装副本同步

- 仓 `team/` 是公开分发副本，宿主 `~/.hermes/profiles`、`~/.hermes/skills`、`~/.hermes/shared` 是活体。2026-12-04 08:15 比对：仓 4531 个文件里 856 个内容不同。
- 两个方向都做：仓到宿主把 L035 吸收批写进仓、没落到宿主的规则文档补过去（`permission-semantics.md` 六条六用例等）；宿主到仓把活体上 newer 的内容回灌，逐段做脱敏判断，有意不出的写明。
- 做法与逐类处置见「决策记录」D4，实施读数见「验证」。

## 决策记录

- **D1（N38-4）用 `main()` 包裹而不是把提前退出改成 `if/else` 嵌套。** 代价是整份文件缩进变化，`git diff -w` 才看得到真实改动。好处是六处退出点改动同构，退出码集中在一处可核对。
- **D2（N38-4）测试与注入链撤掉 `--single-threaded`。** 留着旗标，测试就验不到自然退出路径，重新引入 `process.exit()` 也不会红。撤掉后测试的 120 秒子进程超时是唯一兜底。
- **D3（N38-5）加生产侧的环境变量，而不是只改测试。** 熔断时长写死在 `board-graph.ts`，测试没有办法绕开。缺省值不动，生产行为不变。生产缺省 8 秒在高载宿主上是否过紧，本批不下结论，列入待裁决。
- **D4（N38-1）新增补丁 016，不改写 013。** 改 013 会变它的哈希：已注入的树做 `clean` 时拿新补丁反向应用会失败，增量注入也会拒绝。依赖类补丁按序列叠加，后序覆盖前序是既有设计。
- **D5（N38-1）版本取同大版本内的最新修订号。** 2026-12-04 查注册表：cross-spawn 7.x 最新 7.1.2、dompurify 3.x 最新 3.5.1、node-forge 1.x 最新 1.4.4。台账的修复下限分别是 7.1.0、3.5.0、1.4.4。
- **D6（N38-1）宿主已部署的引擎文件本批不动。** `~/.hermes/ycode/zcode.cjs` 是宿主写入。cross-spawn 的攻击面只在 Windows 经 cmd.exe 起进程时成立，本机不受影响。是否重装留给用户裁决。
- **D7（N38-2）逐文件三方合并，不用整文件覆盖。** 仓与宿主各自演进，整文件覆盖任一侧都会丢另一侧的内容。基线取仓历史里与宿主文件差异最小的版本，两侧不重叠的改动合并后同写两边。
- **D8（N38-2）按设计脱敏与运行态文件不同步。** `config.yaml`、`cron/jobs.json`、`hindsight/config.json`、插件安装元数据属于前者；`gh_radar_state.json`、`resolver-provenance.jsonl`、`skill_routing.json`、`.usage.json`、`.model-snapshot.json` 属于后者。
- **D9（N38-3）本批不重启网关。** 2026-12-04 17:07 宿主有 14:51 起的活体终端界面会话，重启会打断它。

## 验证

1. N38-4：改后的脚本压测 900 次，挂住 0 次（读数待回填）。
2. N38-4：`scripts/__tests__/deploy-agent-runtime.test.ts` 全过（读数待回填）。
3. N38-4：`--apply`、`--force`、`--runtime`、`--export-host-patch` 四条路径各实跑一次，退出码与改前一致（读数待回填）。
4. N38-5：确定性复现——包装脚本先睡 9 秒再起 Python，改前用例以 `ENOENT` 失败，改后通过（读数待回填）。
5. N38-5：满载整面（根 vitest 全量并发）连跑 3 轮，该用例 0 例红（读数待回填）。
6. N38-1：`node scripts/dependency-audit.mjs` 复扫，四条通告消失（读数待回填）。
7. N38-1：Ycode 类型检查、库表契约、静态检查三面通过，工程测试面读数（读数待回填）。
8. N38-1：隔离引擎冒烟（读数待回填）。
9. N38-2：宿主上 `permission-semantics.md` 六条六用例；复比对后内容不同的文件只剩按设计脱敏与运行态两类（读数待回填）。
10. 合并档回归 `npm run regress -- --scope merge`（读数待回填）。

## 设计文档影响

DESIGN_SYNC: none —— 本规格随 N38-4 的提交入库：部署脚本改自然退出、撤掉 `--single-threaded` 规避、加静态守门，都是实现层改动，退出码契约（0 成功、1 失败、2 部分完成）与 RESULT 状态面不变，设计正本没有相应表述需要修订。N38-5 同属实现层。Ycode 依赖行（N38-1）与 team 版本载体（N38-2，如进位）的设计文档修订随各自的提交并入，届时把本声明改为 touched 并点名路径。
