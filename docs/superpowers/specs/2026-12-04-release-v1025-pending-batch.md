# 2026-12-04 v1.0.25 发版批挂账台账（N38）

> 状态：五项已清偿（N38-1 至 N38-5，2026-12-05；N38-3 的读数在该条，其余读数在规格 2026-12-04-n38-pending-closeout「验证」段）；余量清偿批（规格 2026-12-05-n38-remainder-closeout）新记 N38-6 至 N38-18，其中六项待做（N38-6、N38-7、N38-13、N38-15、N38-17、N38-18）、一项待上游（N38-14）、一项待定谳（N38-16）、五项待用户裁决或确认。背景：2026-12-04 v1.0.25 发版批在全量回归与发版核验中留下的未做项，收敛到本台账；发版规格 2026-12-04-release-v1.0.25-overlay 与 RELEASE-NOTES 已知问题只引用编号。编号续 N37（2026-12-03 依赖通告清单扩容批）。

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
- 状态：已清偿（2026-12-05），中间返工一次。用户令「按建议完成，推送并重启」后 13:40:15 第一次重启；13:41 按本条验收命令跑 `--apply`，它把宿主上三个带独有热修的文件同步成了仓里的版本（见 N38-17），13:42:03 第二次重启装载的因此是仓版，等对方先说话的补投递没有生效；15:08 复跑验收命令时发现三个文件已被宿主的更新流程写回，15:20:38 第三次重启装载宿主版，15:25:18 就绪（进程 4384）。按验收判据逐条：`RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1 node scripts/deploy-agent-runtime.mjs --apply` 的导入冒烟与命令表探针通过（`import smoke: gateway.run imports + command table resolves`）；15:20 另用宿主解释器对当时的宿主树单跑同一探针，退出码 0，命令表 22 项。`gateway.error.log` 在三次启动窗口（13:40:20 到 13:41:20、13:42:30 到 13:43:10、15:22:10 到 15:25:30）内导入类条目（ImportError、ModuleNotFoundError、SyntaxError、Traceback）0 条，ERROR 级条目全是工具模式门拦截 `rea` 与 `taskguard` 工具的记录。五平台连接（api_server、webhook、weixin 的两个 profile、matrix），53 个 profile 的 cron 调度恢复，home 频道启动通知已发。会话：前两次重启排空时进行中的回合是 0；第三次是 1，排空 50 秒超时后被中断，启动恢复报 `not_found`，没有自动续跑（见 N38-18）。第三次重启后宿主树没有被再改写（15:20:38 之后修改的 .py 是 0），装载与盘上一致。规格 2026-12-05-n38-remainder-closeout 的验证第 7 项仍写「未做」：该规格声明触及设计正本，按提交检查的规矩须与设计正本同批改，留到下一批触及设计正本时一并更新，以本条为准。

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

### N38-6 注入自愈对缺失的 Ycode 新增文件是空转

- 现象：把 `vendor/zcode/packages/zcode-cua/tool-map.js`（补丁 003 声明的新增文件）移走后跑 `node scripts/ensure-injected.mjs`，输出「restored packages/zcode-cua/tool-map.js」并报「注入态与 series 前缀精确一致」，退出码 0，文件没有回来（2026-12-05 08:47 实验，做完已把文件恢复）。
- 根因：`scripts/ensure-injected.mjs:64` 按文件补放时，包含串传的是相对 `vendor/zcode` 的短路径；`scripts/inject.mjs:146` 的 `applyPatchAtRoot` 在仓内布局下带 `--directory=vendor/zcode`，git 按带目录前缀的全路径匹配，没有文件命中，而 `git apply` 对「没有文件命中」按成功退出。同一个坑在本批给补丁 017 做变异对照时又遇到一次（`git -C vendor/zcode apply` 报 Skipped patch、退出码 0）。
- 影响：Ycode 新增文件被外部删掉后自愈不生效，也没有报错。2026-10-19 那次（`node-backend.js` 被删后 CUA 测试长期红）在仓内布局下会复发。
- 验收判据：移走一个 Ycode 新增文件后跑 `ensure-injected`，文件恢复；补放后核对文件存在，不在就非零退出；守门测试带一个「包含串写错」的变异对照，必须红。
- 状态：待做（2026-12-05 发现，记在余量清偿规格）。本批只记账，没有改注入链。

### N38-7 `config/mechanism-budget.json` 的 2026-11-28 条目有重复键

- 现象：`changes` 里 2026-11-28 那条先后写了两遍 `delta`、`reason`、`pairedRemovals`。JSON 解析器只认后一遍，前一遍记的机制退役对任何按 JSON 读这个文件的检查都不可见；`node scripts/governance-lint.mjs --budget` 只读 `limits` 与在册数，所以没有报。本批登记补丁 017、018 时先做了整文件重新序列化，前一遍被静默丢掉，回退后改成按文本插入。
- 验收判据：两遍合成一条、字段一个不丢；加一条守门测试，用能看见重复键的解析方式读这个文件，发现重复键即红；`governance-lint --budget` 的在册数不变。
- 状态：待做。

### N38-8 宿主 `shared/profiles.yaml` 里有 18 处明文密钥

- 现象：宿主 `~/.hermes/shared/profiles.yaml` 凭据键下直接写了值的有 18 处：3 个档位环境变量（k12edu-orchestrator 的 `WEIXIN_TOKEN`、orchestrator 的 `MATRIX_PASSWORD` 与 `WEIXIN_TOKEN`），15 处供应商 `api_key`（6 个模型供应商的键值在 `shared.custom_providers` 与 `shared_config.custom_providers` 两个节点里各出现一次，另有 cc-switch-route 的本机路由键 1 处）；去重后 10 个不同的值（2026-12-05 逐键核对，值没有写进任何记录）。仓里同一文件这些位置都是 `${VAR}` 引用，值放 `.env.common`，`team/shared/README.md` 写明旧明文要由各账号所有者吊销重发。
- 处置：不动宿主文件。改成 `${VAR}` 引用后，宿主上没配 `.env.common` 的档位会起不来；改不改、改完轮不轮换历史值，由用户定。
- 验收判据（若做）：宿主 `profiles.yaml` 里凭据键只有 `${VAR}` 形态（本机路由键是否保留由用户定）；改后各档位网关能起。
- 状态：待用户裁决。

### N38-9 宿主 `scripts/ontology-metadata-watchdog.sh` 是指向自己的垫片

- 现象：该文件第 3 行 `exec bash` 的是它自己的路径（头注释写「收敛到主份」，主份就是它自己），真被调起会不断派生自己。现在没有定时任务引用它；唯一的引用者是 orchestrator 档位下同名的三行垫片，那个垫片又指回这个文件，所以处于休眠。仓里保留的是完整实现（`team/profiles/orchestrator/scripts/ontology-metadata-watchdog.sh`）。
- 处置：不动宿主。修法是把仓里的完整实现写回宿主的这个路径，原件先备份。
- 状态：待用户裁决（要写宿主）。

### N38-10 公开包里的内部代号与任务卡号

- 现象（2026-12-05 扫描 `team/` 4854 个文本文件）：任务卡号在 187 个文件里出现 1107 处（其中 57 个 `SKILL.md`）、缺口编号 98 个文件 723 处、内部项目代号 life-workbench 84 个文件 232 处、tupang 21 个文件 80 处、clef-flash 25 个文件 47 处、k12edu 20 个文件 69 处、「hack 板」11 个文件 33 处；用户昵称 13 个文件 22 处。它们不是密钥也不是真实姓名，现有的脱敏扫描不拦。
- 处置：本批不动。清不清、清到什么程度是政策判断：卡号在公开包里指向读者查不到的对象；代号与昵称算不算要保护的内部信息，由用户定。
- 验收判据（若做）：定下清单后在 `public-repo-release` 技能的敏感模式里加对应条目，全库扫描零命中。
- 状态：待用户裁决。

### N38-11 宿主 `profiles.yaml` 的两处来历不明的改动

- 现象：宿主 `shared/profiles.yaml` 顶层有一个 `shared:` 节点（仓里没有），生成器与仓内其他读取点都不读它，来历没有查到；orchestrator 的缺省模型 12-04 被改成 glm-5.3-flash，仓里保留 glm-5.3，没有找到对应的规格或决策记录。
- 处置：仓不跟，只在余量清偿规格里记下。
- 状态：待用户确认是不是有意的改动；是则补规格并写明 `shared:` 节点的用途。

### N38-12 一条闭源产品取证技能是否随公开包分发

- 现象：宿主独有技能 `closed-webapp-bundle-recon`（对闭源产品的发行包做静态取证的七步程序）审查结论是可以按行改写后带入：内容已无内部标识，判例里的第三方产品改成中性写法。它做的是对第三方闭源产品的逆向取证，随公开包分发是否合适是政策判断。
- 状态：待用户裁决。本批没有带入。

### N38-13 studio 依赖树的 cross-spawn 有三条 Windows 命令注入通告

- 现象：2026-12-05 合并档回归的依赖漏洞审计面出红：studio 面 7 条里 3 条新出现，都是 cross-spawn 7.0.6（经 `@modelcontextprotocol/client 2.3.1` 引入）。三条都只在 Windows 成立：GHSA-ghv9-86vm-4v8m 批处理文件命令注入（严重，CVE-2026-137199，12-01 发布，修复线 ≥7.1.0）、GHSA-m6qr-m48x-3xhh 双引号前反斜杠参数注入（高，CVE-2026-137198，12-04 发布，≥7.1.0）、GHSA-w3gc-668g-rf8f 命令名不是纯程序名或路径时的命令注入（高，CVE-2026-137197，12-04 发布，≥7.1.1）。本地主干 ed1d00d95 单跑同红，不是余量清偿批引入。Ycode 面已随 zcode 补丁 016 钉到 7.1.2，不受影响。
- 可达性：与 N38-1 的 Ycode 面是同一条路，MCP 客户端的 stdio 传输直接 `spawn(command, args)`，工作区文件声明的 MCP 服务器参数会流到这里。v1.0.25 的 Windows 离线包带的是 7.0.6。
- 本批处置：`config/accepted-vulnerabilities.json` 里 studio 面的 cross-spawn 条目（原 N37-1，回退串 `cross-spawn@7.0.0 - 7.0.6`）改成新的聚合范围 `cross-spawn@7.0.0 - 7.1.0`，tracking 指向本编号；守门测试加一条断言。这是登记，不是修复。
- 验收判据：studio 依赖树把 cross-spawn 升到 ≥7.1.1（做法同 zcode 补丁 016：根 `package.json` 加覆盖并重锁），`node scripts/dependency-audit.mjs` 的 studio 面不再报 cross-spawn，清单条目删除、守门测试的条数同步减一；构建面与桌面冒烟走查通过；Windows 离线包复测。
- 状态：待做。修复要动 `patches/` 与 Windows 发版通道，等用户批准。修复发版前，Windows 机不要打开带 MCP 服务器声明的工作区，除非确认来源可信。

### N38-14 上游第三方技能自带一个读不进来的脚本

- 现象：`team/skills/cybersecurity-defense/building-vulnerability-dashboard-with-defectdojo/scripts/process.py` 第 207 行起把 `DD_URL` 先用后声明全局，解释器读不进来。这是上游技能自带的脚本，本批没有改动它。2026-12-05 新增的 team 脚本语法守门测试（`team/tests/test_script_syntax.py`）把它登记为已知项。
- 验收判据：上游更新该技能后脚本能读进来，守门测试会提示把这一条从已知项里删掉；或者本仓决定不再分发该技能。
- 状态：待上游。

### N38-15 清偿期间宿主上别的会话改了一个技能，仓没有跟

- 现象：宿主 `skills/devops/nightly-loop-ops/SKILL.md` 在 2026-12-05 09:14 被别的会话改动（现 673 行，仓里是 596 行）。终比对把它归为「宿主新漂移」，本批没有带回：带回要先审查新增内容并做脱敏判断，不在本批范围。同一时段宿主的 orchestrator `SOUL.md`（09:11）与 teamai-instructions 插件（09:11）也被改过，差异类别没有变。
- 验收判据：下次 team 同步批逐段审查这个技能的新增内容，带回并做脱敏判断；复比对后它归到「一致」或「有意不出」。
- 状态：待做（随下次同步批）。

### N38-16 满载 vitest 面 runner 红（onTaskUpdate 超时，测试零失败）

- 现象：2026-12-05 余量清偿批的合并档回归里，根 vitest 面连跑两次同型红：`Unhandled Error: [vitest-worker]: Timeout calling "onTaskUpdate"`（一次 433 秒、一次 354 秒），两次测试本体都是 1340 文件 11490 例全过、0 失败——红在 worker→主进程的 RPC 超时，不在任何用例。第二次复跑时机器上没有并发重活，负载 163 全部来自 vitest 自身的全并行。上一批（12-04）同一面在同一台机器通过。
- 与既有记录的关系：记忆 spawnsync-node-exit-deadlock-20261204 的「子进程 Node 退出死锁」同族——vitest 3.2.7 的 RPC 定时器在高 CPU 争抢下超时。当时只根治了 deploy-agent-runtime 测试的调用面（--single-threaded），根 vitest 全并行面没有动。
- 处置：按「外部阻塞复现两次即换策略」，第三次改 `--maxWorkers=4` 半并行跑。读数（2026-12-05 10:08）：**exit=0**，1340 文件 11490 例全过，onTaskUpdate 超时未再出现，用时 4 分 21 秒（负载 51-85）。定谳：环境面——满 CPU 全并行下 vitest 3.2.7 的 worker RPC 超时，测试本体三轮零失败。合并档整跑期间不并发其它重活；根治候选进 N38-16 待办。
- 验收判据：定谳是环境红还是真回归——半并行跑测试本体仍全过且 runner 不再超时，即定性为满载 RPC 超时（环境面），根因修法候选：vitest 升级、rpc.timeout 调大、或全量档固定半并行；此后合并档整跑不再与其它重活并发。
- 状态：待定谳（第三次跑法已换，读数随批回填）。

### N38-17 宿主三个补丁触碰文件带着仓里没有的热修：仓的部署会盖掉，宿主的更新流程再写回

- 现象：2026-12-05 13:41 与 15:08 两次 `scripts/deploy-agent-runtime.mjs --apply` 都把宿主的 `gateway/run_startup.py`、`persistence/sqlite/_state/readpool.py`、`tests/hermes_cli/test_kanban_db.py` 同步成仓里的注入态。这三个文件在宿主上带着仓里没有的改动：`~/.hermes/patches/hermes-weixin-peer-wait-redelivery-20261204.patch` 的等对方先说话补投递（`run_startup.py` 多 117 行，另带 `gateway/delivery_ledger.py` 与 `tests/gateway/test_delivery_ledger_peer_wait.py` 等仓里没有的文件）、读池上限 16（仓里是 8）、看板库测试 7 行。两三分钟后宿主自己的完成源码更新流程（`hermes_cli/source_completion.py --finish-update --desktop`，由 `pm/worker.py` 执行）把覆盖层写回：哨兵日志 `~/.hermes/logs/tree-strike-sentinel.log` 在 13:43:52 到 13:44:13 记 3 次树变更、15:08:38 到 15:13:34 记 11 次；15:11 到 15:13 三波回写的 237 个 .py 里，与仓注入态不同 46 个、仓里没有 15 个（三波合计，未去重）。在仓里的补丁目录、运行时模板、配置与脚本中搜 `is_peer_wait_error`、`_redeliver_peer_waiting_obligations`、`_READ_POOL_MAX = 16`，命中都是 0。
- 影响：13:42 的重启装载的是仓版，补投递没有生效；15:20 第三次重启才装载宿主版（见 N38-3）。这期间任何一次网关重启，装载到的版本取决于上一次写树的是谁。
- 验收判据：宿主独有的改动逐个定性并回植进仓（补丁或运行时模板）；对真宿主跑只读预检得 `触碰待收口 0`、`RESULT status=complete`；回植后跑一次 `--apply`，其后 30 分钟哨兵日志零树变更事件。
- 状态：待做，回植范围等用户裁决。在此之前不从仓里对宿主跑带写入的部署。

### N38-18 重启网关前没有可靠的办法查进行中的回合

- 现象：2026-12-05 15:20 第三次重启前，按「日志最近 2 分钟没有会话类条目、回写进程为零」判定空闲。实际排空读数是 `active_at_start=1`，排空 50 秒超时后被中断的是 orchestrator 的本地会话（15:12 与 15:16 各有一次记忆服务调用超时，之后没有日志）；新进程启动恢复报 `not_found`，没有自动续跑。前两次重启的排空读数是 `active_at_start=0`。
- 原因：一轮回合可以几分钟不写日志（等模型或工具返回），日志静默不等于空闲；进行中的回合数只在排空时打印，事前没有读数来源。
- 验收判据：找到能在重启前读到进行中回合数的通道（控制套接字 `~/.hermes/gateway.sock` 或本机 API），把命令与判据写进重启规程，读数为 0 才动手；用一次真实重启对照事前读数与排空读数一致。
- 状态：待做。
