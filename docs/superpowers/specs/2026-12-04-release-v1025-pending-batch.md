# 2026-12-04 v1.0.25 发版批挂账台账（N38）

> 状态：四项已清偿（N38-1、N38-2、N38-4、N38-5，2026-12-05，规格 2026-12-04-n38-pending-closeout，读数在该规格「验证」段）；N38-3 网关重启待用户定时。背景：2026-12-04 v1.0.25 发版批在全量回归与发版核验中留下的未做项，收敛到本台账；发版规格 2026-12-04-release-v1.0.25-overlay 与 RELEASE-NOTES 已知问题只引用编号。编号续 N37（2026-12-03 依赖通告清单扩容批）。

### N38-1 Ycode 面 6 条新通告：登记不等于修复，升级优先做

- 2026-12-04 全量回归 `dependency-audit` 面报 Ycode 清单外高危 2 条（`node scripts/dependency-audit.mjs --json` 11:25 实跑，blocking=2）。六条都是 2026-12-03 晚到 12-04 晨新发布的通告；`vendor/zcode` 钉 a4b44451 未动，本批没有改过它的依赖与锁文件。
- 高危两条：**dompurify GHSA-hrxw-jjj6-2g2j**（3.4.17，经 `@streamdown/mermaid > mermaid 11.16.1` 引入，修复线 ≥3.5.0）——触发要调用方开启 `SAFE_FOR_TEMPLATES`，mermaid 11.16.1 的 dist 里没有开启该选项的配置调用，本树内触发条件不成立；**cross-spawn GHSA-m6qr-m48x-3xhh**（7.0.6，经 `@modelcontextprotocol/client 2.3.0` 的 stdio 传输引入，`dist/stdio.mjs:74` 直接 `spawn(command, args)`，修复线 ≥7.1.0）——只在 Windows 经 cmd.exe 起进程时成立（`npx.cmd` 一类命令），而工作区文件声明的 MCP 服务器参数会流到这里（`apps/zcode-cli/packages/adapters/src/mcp/config-loader.ts:81-106` 把它们标为 workspace 来源），**可达性成立**。
- 中危三条：dompurify GHSA-qm7q-q8h9-jg8q（同包，修复线 ≥3.4.18）；tar GHSA-p96f-8xj2-g85p（7.5.21，desktop 直接依赖，修复线 ≥8.0.0，跨大版本）；minimatch GHSA-c859-jr93-m5j4（10.2.5，只在代码生成工具 shadcn 的 ts-morph 子树里，修复线 ≥11.0.8，跨大版本）。低危一条：node-forge GHSA-w73w-hhm4-q25p（1.4.3，desktop 直接依赖，修复线 ≥1.4.4，补丁级）。
- 本批处置：六条写进 `config/accepted-vulnerabilities.json`（tracking 指向本编号），审计面回到只在案环境红；这是登记，不是修复。
- 验收判据：在 `vendor/zcode` 用受控的依赖安装把 cross-spawn 升到 ≥7.1.0、dompurify 升到 ≥3.5.0、node-forge 升到 ≥1.4.4（都在同一大版本内）；tar 与 minimatch 跨大版本，挂到下次 Ycode 基线换血。做完后 `node scripts/dependency-audit.mjs` 复扫，对应条目从清单删除，Ycode 构建面与桌面冒烟走查通过。升级前 Windows 机不要打开带有 MCP 服务器声明的工作区，除非确认来源可信。
- 状态：已清偿（2026-12-04，zcode 补丁 016）。tar 与 minimatch 两条仍随下次 Ycode 基线换血；宿主已部署的 Ycode 引擎本批没动，是否重装待用户定。

### N38-2 team 分发副本与宿主已装副本的同步批

- 2026-12-04 08:15 逐文件比对：仓 `team/` 4531 个文件里 856 个与宿主内容不同、154 个是仓独有的分发文件。按类别：按设计脱敏 88 个、第三方插件副本 470 个（hindsight 宿主 1.2.4、仓 1.0.1）、SOUL.md 27 个、skills 180 个、`_shared` 24 个、`team/shared` 11 个、档位内其他 56 个。
- 仓到宿主方向：L035 吸收批写进仓的规则没有落到宿主——`permission-semantics.md` 第 4–6 条与用例四至六、`defensive-patterns.md` 第二节、cybernetics-dual-lens 1.6.0、kanban-crash-recovery 1.3.0 第 4–7 条、kanban-worker-crash-triage-orch 补充段。宿主到仓方向：27 份 SOUL.md（完成交接契约「三键必在」等）、56 个 `creative/*` 技能、hindsight 插件副本、多份 `_shared` 规则文档。本批只把 L035 涉及且两边各改过的三件技能在仓内对齐到宿主正文（发版规格 D9）。
- 验收判据：宿主上 `permission-semantics.md` 为六条六用例；再比对时内容不同的文件只剩按设计脱敏与运行态两类；宿主到仓的回灌逐段做过脱敏判断（内部过程信息有意不出的写明）。
- 状态：已清偿（2026-12-05），余 21 个文件待用户裁决（清单在清偿规格验证第 10 项）。

### N38-3 宿主网关重启

- 宿主覆盖补丁 2026-12-04 00:05 落盘，网关主进程仍是 2026-12-03 14:43 启动的那一代，长驻模块跑的是落盘前加载的代码，新起的子进程读新代码。weixin 噪声过滤插件同样待重启生效。
- 验收判据：重启后 `scripts/deploy-agent-runtime.mjs --apply` 的导入冒烟与命令表探针通过，网关日志无导入错误，各 profile 会话恢复。
- 状态：待做。重启会打断用户的活体 profile 会话，时机由用户定。

### N38-4 部署脚本在 Node 退出路径挂死：根治

- 现象：`scripts/deploy-agent-runtime.mjs` 以 `process.exit()` 收尾，Node v24.22.1 在高负载下有一部分进程做完工作后卡在退出路径（等 V8 后台编译线程；栈见记忆与规格 2026-12-04-merge-regression-fixes D2）。2026-12-04 13:28–13:30 实测（1 分钟负载 30–50，并发 10）：缺省起法 900 次里 17 次存活超过 5 秒。直接在命令行跑它、或经没有超时的同步调用起它，都可能停摆。
- 本批处置（发版规格变更第 13 条、D16）：两处同步调用方加 `--single-threaded`——`scripts/__tests__/deploy-agent-runtime.test.ts` 三处 `spawnSync`、`scripts/inject.mjs` 的 `runDeployAgentRuntime`（加旗标后 300 次 0 次挂住）。生产脚本本身没有改；直接在命令行跑它仍可能挂住（工作已完成，可中断后重跑，或 `node --single-threaded scripts/deploy-agent-runtime.mjs …`）。
- 根治候选（都有实测支撑）：①脚本末行与四处提前退出由 `process.exit()` 改为置 `process.exitCode` 后自然退出——临时实验 600 次 0 次挂住；②升级 Node 到修掉该退出路径问题的版本。
- 验收判据：五处 `process.exit` 全部改成自然退出后，压测 900 次 0 次挂住；该测试 13 例全过；`--apply`、`--force`、`--runtime`、`--export-host-patch` 四条路径各实跑一次且退出码不变；注入链 `npm test` 预检不依赖旗标。
- 状态：已清偿（2026-12-04）。六处提前退出全部改成自然退出，两处规避旗标撤掉；压测 900 次 0 次挂住，九条路径退出码不变。

### N38-5 kg-quality-gate 回滚用例满载时序抖动

- 现象：2026-12-04 第六轮全量回归（挂载满载 vitest，1346 文件并发）里 `custom/server/knowledge/__tests__/kg-quality-gate.test.ts`「别名率超上限 → 回滚到 pre 态」1 例红——`ENOENT: scandir …/versions/board-qg1`（`kg-quality-gate.test.ts:103` 的 `snapLabels` 在回滚清理把 versions 目录删掉之后扫它）。收尾单面复跑通过（11484 例全过），发版树单跑 4 次全绿；2026-10-03 全量回归有同类记录（满载时相关面 flake）。本批没有改 knowledge 面。
- 处置：定性为时序抖动（测试自己的清理与断言之间的竞态），不在发版轮内修。
- 验收判据：断言改为容忍「versions 目录不存在＝没有废态快照」的语义（或断言前重读目录存在性），满载整面连跑 3 轮 0 例红。
- 状态：已清偿（2026-12-05）。根因订正为桥接子进程 8 秒强杀熔断误杀慢桥，不是清理竞态；熔断时长可经 `KG_BRIDGE_TIMEOUT_MS` 放宽、生产缺省 8000 不变；满载整面连跑 3 轮该用例全过。
