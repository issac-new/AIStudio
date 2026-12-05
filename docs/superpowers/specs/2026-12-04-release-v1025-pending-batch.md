# 2026-12-04 v1.0.25 发版批挂账台账（N38）

> 状态：五项已清偿（N38-1 至 N38-5，2026-12-05；N38-3 的读数在该条，其余读数在规格 2026-12-04-n38-pending-closeout「验证」段）；余量清偿批（规格 2026-12-05-n38-remainder-closeout）新记 N38-6 至 N38-18，后续批（规格 2026-12-05-n38-host-hotfix-port、2026-12-05-n38-closeout-followups）清偿 N38-9、N38-11、N38-12、N38-17、N38-18 与 N38-8 的源头段，并新记 N38-19 至 N38-22。第二轮（规格 2026-12-05-n38-round2-decisions，用户 2026-12-05 八项答复）清偿 N38-10、N38-11、N38-20、N38-21 与 N38-22 的可做部分，N38-19 定因并在仓内根治。截至 2026-12-05 晚余：待做三项（N38-6、N38-7、N38-15），随下次 studio 升级一项（N38-13），待上游一项（N38-14），待定谳一项（N38-16），待用户裁决五项（N38-2 的 21 个文件、N38-8 的产品文件明文与其它落点、N38-10 的两条提法与 K12 雷达记载、N38-19 的宿主部署与 24 小时观察、N38-22 的七天使读数）。背景：2026-12-04 v1.0.25 发版批在全量回归与发版核验中留下的未做项，收敛到本台账；发版规格 2026-12-04-release-v1.0.25-overlay 与 RELEASE-NOTES 已知问题只引用编号。编号续 N37（2026-12-03 依赖通告清单扩容批）。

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
- 状态：已清偿（2026-12-05），中间返工一次。用户令「按建议完成，推送并重启」后 13:40:15 第一次重启；13:41 按本条验收命令跑 `--apply`，它把宿主上三个带独有热修的文件同步成了仓里的版本（见 N38-17），13:42:03 第二次重启装载的因此是仓版，等对方先说话的补投递没有生效；15:08 复跑验收命令时发现三个文件已被宿主的更新流程写回，15:20:38 第三次重启装载宿主版，15:25:18 就绪（进程 4384）。按验收判据逐条：`RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1 node scripts/deploy-agent-runtime.mjs --apply` 的导入冒烟与命令表探针通过（`import smoke: gateway.run imports + command table resolves`）；15:20 另用宿主解释器对当时的宿主树单跑同一探针，退出码 0，命令表 22 项。`gateway.error.log` 在三次启动窗口（13:40:20 到 13:41:20、13:42:30 到 13:43:10、15:22:10 到 15:25:30）内导入类条目（ImportError、ModuleNotFoundError、SyntaxError、Traceback）0 条，ERROR 级条目全是工具模式门拦截 `rea` 与 `taskguard` 工具的记录。五平台连接（api_server、webhook、weixin 的两个 profile、matrix），53 个 profile 的 cron 调度恢复，home 频道启动通知已发。会话：前两次重启排空时进行中的回合是 0；第三次是 1，排空 50 秒超时后被中断，启动恢复报 `not_found`，没有自动续跑（见 N38-18）。第三次重启后宿主树没有被再改写（15:20:38 之后修改的 .py 是 0），装载与盘上一致。规格 2026-12-05-n38-remainder-closeout 的验证第 7 项仍写「未做」：该规格声明触及设计正本，按提交检查的规矩须与设计正本同批改，留到下一批触及设计正本时一并更新，以本条为准。验收判据订正（2026-12-05）：判据里的 `--apply` 与单载体设计相悖，正是 N38-17 现象的起因；此后验收用只读预检，重启前先读进行中的回合数（N38-18）。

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
- 验收判据（若做）：宿主 `profiles.yaml` 里供应商密钥只有 `${VAR}` 形态（本机路由键是否保留由用户定）；改后各档位网关能起。
- 状态：部分清偿（2026-12-05，源头段；用户按建议批准迁成 `${VAR}` 引用）。余段：平台凭据一项已结；产品文件明文一项待用户点头；其它落点与轮换仍待用户裁决。
- 改动前多查到的事实（2026-12-05 16:05 逐文件解析，只统计形态不读值）：宿主 56 个档位目录的 `config.yaml` 里密钥类键清一色明文，合计 352 处，没有任何一份用 `${VAR}`；`.env.common`（40 个变量）与各档位 `.env` 里都没有这 8 个变量名。生成器只读 `shared_config`（`team/shared/generate-configs.py:537-538,575`），不读顶层 `shared` 节点；仓里没有别的读取点；宿主上直接读明文值的只有一次性脚本 `~/.hermes/shared/recreate-matrix-home-room.py`（读 orchestrator 的 `MATRIX_PASSWORD` 等四个键）。
- 本批改动（只动两个宿主文件）：`~/.hermes/shared/profiles.yaml` 第 6、16、24、34、45、56、67 行（顶层 `shared` 节点）与第 1692、1702、1710、1720、1731、1742、1753、1764 行（`shared_config` 节点）共 15 处 `api_key` 改成 `${VAR}`，变量名取自仓里同一供应商的写法（8 个：MOA_MGLM_API_KEY、MOA_MK256_API_KEY、MOA_MIMO_API_KEY、MOA_STEPFUN_API_KEY、MOA_MINIMAX_API_KEY、MOA_DEEPSEEK_API_KEY、CC_SWITCH_ROUTE_API_KEY、CC_SWITCH_API_KEY）；值写进 `~/.hermes/shared/.env.common` 末尾（40 个变量变 48 个）。两个文件权限保持 600；改前备份 `profiles.yaml.bak-20261205-n38-8-pre`、`.env.common.bak-20261205-n38-8-pre`。
- 验证：①独立脚本从盘上复核 10 项全过——把引用换回 `.env.common` 的值后与改前文档逐项相等、文本上只有这 15 行不同、两个节点之外没有别的 `api_key` 行、`.env.common` 原内容是新内容的前缀且新增部分恰为 8 行赋值；②用生成器的纯函数内存渲染 48 个档位，前后差别恰好是每个档位 `.env` 多 8 个变量名、`config.yaml` 有 8 行 `api_key` 由明文变引用（合计 384 行）；③5 个故意做错的探针（少一个变量、一行留明文、多余改动、值对不上）都被校验拦下；④56 个档位的 113 个 `config.yaml` 与 `.env` 大小、修改时间未变；⑤用宿主运行时代码在隔离目录（`HERMES_HOME`、`HOME` 都指向 /tmp）实跑：`${VAR}` 写在 `custom_providers[].api_key` 里，单档位命令行（先载入档位 `.env`，同 `hermes_cli/main.py:550` 的顺序）与多档位网关（档位密钥作用域，`agent/secret_scope.py`）两条路径都能展开，没定义的变量原样保留；实跑前后宿主安装树的变更哨兵日志没有新事件。
- 没动的部分：产品文件（明文仍在 56 个 `config.yaml` 里）；3 处平台凭据（k12edu-orchestrator 的 `WEIXIN_TOKEN`、orchestrator 的 `WEIXIN_TOKEN` 与 `MATRIX_PASSWORD`，第 801、966、967 行）；历史值没有轮换。本机路由键一并改成了引用（可逆）。
- 余下由用户定：①产品文件怎么脱明文——重跑生成器会冲掉 2026-12-04 22:08 的手改（见 N38-11），就地替换要动 112 个在用文件；②平台凭据按仓的写法迁，值要进 `.env.common`，而生成器把 `.env.common` 拼进每个档位的 `.env`（`team/shared/generate-configs.py:230-248`），可读面从 2 个档位变成 48 个；③明文的其它落点清不清——`~/.hermes/shared` 本地 git 仓已跟踪的 `profiles.yaml` 及其三个历史提交（ae9d73f、d92fc51、6e7c658，明文密钥行分别是 8、8、15）、同目录 14 份 `profiles.yaml.bak-*`（全部带明文密钥，其中 7 份各带 3 行平台凭据）、根 `~/.hermes/config.yaml` 的 `providers.cc-switch-route.api_key` 与 custom_providers、`~/.hermes/shared/sync-xglm-keys.py:36` 往对话里打印密钥末 6 位；`.env.common` 在该 git 仓里未被忽略，`git add -A` 会把它带进提交；④轮不轮换历史值。
- 留意：此后任何一次生成器写入模式运行（orchestrator 12-03、12-04 各跑过一次，k12 入职流程 `~/.hermes/bin/k12-onboard-worker.py:290-294` 也会触发）都会让全部产品改用变量引用。展开机制已隔离实跑，但整舰队切过去的那一下没有实跑过，第一次写入前先在隔离环境整跑一遍。
- 平台凭据（用户 2026-12-05 裁决「微信与 matrix 凭据只保留在两个 orchestrator」）：现状已满足，没有改动。56 个档位的 `.env` 与 `profiles.yaml` 的 `env_extra` 里，`WEIXIN_TOKEN`、`MATRIX_PASSWORD` 只出现在 orchestrator（两项）与 k12edu-orchestrator（一项），按键名核对，不读值。
- 产品文件明文（用户 2026-12-05 问「密钥不是都被 cc-switch 托管了么」；取证只比对是否同一把，不读值）：cc-switch 的库里只有 4 个供应商（CGLM、CK256、cc-switch、sglm）。宿主 8 个供应商变量里，MOA_MGLM_API_KEY 与 CGLM 是同一把，CC_SWITCH_ROUTE_API_KEY、CC_SWITCH_API_KEY 与 cc-switch 是同一把；MOA_MK256、MOA_MIMO、MOA_STEPFUN、MOA_MINIMAX、MOA_DEEPSEEK 五个厂商的键不在 cc-switch 库里。也就是 cc-switch 只托管两家，另五家厂商的键是各档位直连厂商时用的。56 个 `config.yaml` 里这 7 个键仍是明文（48 个档位各 6 个厂商键，56 个档位各 1 个本机路由键，合计 344 处）。建议（未执行，等用户点头）：不重跑生成器，就地把这 7 行改成 `${VAR}`、把 8 个变量追加到每个档位的 `.env`，12-04 的手改原样保留。

### N38-9 宿主 `scripts/ontology-metadata-watchdog.sh` 是指向自己的垫片

- 现象：该文件第 3 行 `exec bash` 的是它自己的路径（头注释写「收敛到主份」，主份就是它自己），真被调起会不断派生自己。现在没有定时任务引用它；唯一的引用者是 orchestrator 档位下同名的三行垫片，那个垫片又指回这个文件，所以处于休眠。仓里保留的是完整实现（`team/profiles/orchestrator/scripts/ontology-metadata-watchdog.sh`）。
- 处置：不动宿主。修法是把仓里的完整实现写回宿主的这个路径，原件先备份。
- 状态：已清偿（2026-12-05）。宿主 `~/.hermes/scripts/ontology-metadata-watchdog.sh` 原是指向 `~/.hermes/profiles/orchestrator/scripts/ontology-metadata-watchdog.sh` 的符号链接，后者是三行垫片、`exec` 的又是主路径，形成自指。处置：符号链接改名留存为 `ontology-metadata-watchdog.sh.selfshim.bak-20261205`，主路径写入仓里的完整实现（`team/profiles/orchestrator/scripts/ontology-metadata-watchdog.sh`，用户路径按本机替换，70 行，权限 755）。验证：经 orchestrator 的垫片调用，在临时 HOME 下四象限——数据齐全退出 0、有缺口退出 1、被调脚本崩溃退出 2、已有锁则跳过；真实日志 `~/.hermes/logs/ontology-metadata-watchdog.log` 未被触碰（末次写入仍是 2026-09-14）。仍没有定时任务引用它。

### N38-10 公开包里的内部代号与任务卡号

- 现象（2026-12-05 扫描 `team/` 4854 个文本文件）：任务卡号在 187 个文件里出现 1107 处（其中 57 个 `SKILL.md`）、缺口编号 98 个文件 723 处、内部项目代号 life-workbench 84 个文件 232 处、tupang 21 个文件 80 处、clef-flash 25 个文件 47 处、k12edu 20 个文件 69 处、「hack 板」11 个文件 33 处；用户昵称 13 个文件 22 处。它们不是密钥也不是真实姓名，现有的脱敏扫描不拦。
- 处置：本批不动。清不清、清到什么程度是政策判断：卡号在公开包里指向读者查不到的对象；代号与昵称算不算要保护的内部信息，由用户定。
- 验收判据（若做）：定下清单后在 `public-repo-release` 技能的敏感模式里加对应条目，全库扫描零命中。
- 状态：第一段已清（2026-12-05，规格 2026-12-05-n38-closeout-followups）；第二段已清（2026-12-05 晚，规格 2026-12-05-n38-round2-decisions），余两项提法与一处记载待用户裁决。
- 第一段做了什么：`team/` 下现行 Markdown 2321 个里改动 165 个——看板卡号 628 处、缺口登记编号 259 处、私有仓名 72 处换成 `<card-id>`、`<gap-id>`、`<nightly-loop-repo>`。守门 `team/tests/test_internal_process_ids.py`：现行文档与微信用户标识零命中，其余类别的残留按登记值只许减（四个变异探针逐一验证）。发布技能加「内部过程标识模式表」；宿主到仓的同步技能第 3 步加同一规则——只清存量不改同步，下轮会回潮。台账原记的「任务卡号」是看板卡号（`t_` 加 8 位十六进制），不是本台账的编号。
- 一并修掉的个人标识：`weixin-multi-account-delivery/SKILL.md:35` 的微信用户标识全值与 `daily-intel-brief/SKILL.md:57` 的省略形，换成 `<weixin-user-id>`（同表上一行早已是占位符）。核对时该标识的 12 个字符前缀在本会话的命令输出里出现过一次，没有写入任何文件。
- 残留（登记在守门，只许减）：卡号在历史件 339、代码 64、配置与数据 44 处；缺口编号在历史件 366、配置与数据 68、代码 30 处；私有仓名在历史件 98、代码 57、配置与数据 5 处。
- 余段待裁决：①8 份历史设计文档（`hermes-complete-design-doc.md.stale-pre-*` 七份与 `_archive/design-doc-legacy/` 一份）占残留的四成——删除、不随公开包分发，还是保留；②46 个脚本把私有仓库路径写成字面量，改了即坏、在别的机器上本来也跑不通——剔除出分发面还是参数化；③13 个脚本把卡号写成常量或文件名（`wakeup_t_*.sh` 四个被 `jobs.json` 引用）；④k12edu 整块是否从公开包移除——登记表写「在整体设计文档中不体现」，自述文件与守门测试却把它当公开内容；⑤hack 团队口径冲突——发布技能规则写「永不公开」，自述文件把它列为公开内容；⑥家庭称呼残留（爸爸 5 个文件 11 处、妈妈 11 个文件 15 处、孩子 19 个文件 57 处、家长 10 个文件 19 处）；⑦用户昵称——第一轮扫描记的是 13 个文件 22 处，没有留下匹配式，本轮没能复核与清理；⑧`team/skills/hack-team/wih-secret-hunter/scripts/gh_threat_radar.py:62` 把卡号写进对外请求的 User-Agent；⑨clef-flash 是模型名、tupang 出现在公开发布地址与功能名里，按功能契约保留。
- 第二段做了什么（用户 2026-12-05 令「清理内部标识，k12edu 移出公开包」）：上条 ①②③⑥⑧ 全部处理。8 份历史件与配置数据里的卡号、缺口编号换成占位符；代码与数据里的私有仓路径段换成 `YOURWORKBENCH`（沿用既有 `YOURNAME`、`YOURVOLUME` 的写法，文档仍用 `<nightly-loop-repo>`）；四个 `wakeup_t_*.sh` 改名为 `wakeup-card-01` 至 `04`，`jobs.json` 同步；对外请求的 User-Agent 去掉卡号；家庭称呼逐句改成角色泛称（账户持有人、第二账户持有人、使用者、服务对象），通用的心理学与育儿举例不动。合计改动 147 个文件：卡号 442 处、缺口编号 464 处、私有仓名 160 处、k12edu 提法 48 处、逐句改写 56 处。守门 `team/tests/test_internal_process_ids.py` 改成内容与路径零容忍，新增家庭域与家庭称呼两类，四个变异探针（卡号、家庭域、家庭称呼、带卡号的路径）逐一变红。发布技能的模式表与复算命令、同步技能的第 3 步规则同步更新。复核：202 个 yaml、222 个 json 与 jsonl 全部可解析，92 个 shell 脚本过 `bash -n`，1356 个 python 文件可编译，`jobs.json` 的脚本引用零缺失，team 面 76 条测试通过。
- 第二段后仍待裁决：上条 ⑤（hack 团队是否公开）与 ⑨（clef-flash、tupang 保留）没有动；⑦ 用户昵称仍没有定位到字面量（宿主配置里没有称呼类的键，公开包里只查到一处孩子昵称的目录名，已换成 `<child-id>`）；夜间循环技能 `nightly-loop-ops` 里 11 处「K12 雷达」步骤的记载没有动（它是内容管线的名字，不是域声明），要不要一并移出请裁决；早先脱敏留下的 `[已移除]` 标记（代表已移出的域名）没有统一成占位符。

### N38-11 宿主 `profiles.yaml` 的两处来历不明的改动

- 现象：宿主 `shared/profiles.yaml` 顶层有一个 `shared:` 节点（仓里没有），生成器与仓内其他读取点都不读它，来历没有查到；orchestrator 的缺省模型 12-04 被改成 glm-5.3-flash，仓里保留 glm-5.3，没有找到对应的规格或决策记录。
- 处置：仓不跟，只在余量清偿规格里记下。
- 状态：已清偿（2026-12-05 晚）。两处都是有记录的有意改动；用户裁决「全面分析后再删」「仓统一为 glm-5.3-flash」，均已执行。
- 缺省模型：用户 2026-12-03 17:06:57 在 orchestrator 的终端会话里下令「将默认模型全部改成 glm-5.3-flash」（`~/.hermes/profiles/orchestrator/state.db` 表 `messages` 第 222465 条）；orchestrator 18:39:25 改 `profiles.yaml` 三处并以写入模式重跑生成器（变更记录 `~/.hermes/shared/research/20261203-reflex-learning-behavior/ops-1203-model-unification.md:3-14`；改前备份 `profiles.yaml.bak-1203` 里仍是 glm-5.3）。12-04 用户重申（11:40:54），orchestrator 摘除回退链里一个上游已下线的档位，并把文件提交进 `~/.hermes/shared` 的本地 git 仓（6e7c658）。本条原记「12-04」不准，改动完成于 12-03。
- 顶层 `shared:` 节点：Claude Code 会话 2026-11-19 15:01:29 用一次性脚本写入，`~/.hermes/CLAUDE.md:31` 有记录（备份 `profiles.yaml.bak-20261119-reconcile` 顶层只有 profiles、shared_config、updated 三个键，改后多出 shared）。当时目的是「模板对账」，依据的前提不成立：生成器读的是 `shared_config`，从不读 `shared`。该节点的 7 个供应商与 `shared_config.custom_providers` 前 7 项逐项相等，是一份重复副本（其中的明文密钥已随 N38-8 改成引用）。
- 没查到的：12-04 11:45 到 11:56 给两个档位加插件、13:05:58 改 `MATRIX_HOME_ROOM` 的操作者，来历调研在 Hermes、zcode、Claude Code 三处会话记录里都没有找到对应调用。
- 建议（待批）：删除顶层 `shared` 节点（死配置，135 行）并更正 `~/.hermes/CLAUDE.md:31` 的说法；仓里 `team/shared/profiles.yaml` 的 `shared_config.model.default` 仍是 glm-5.3，是否跟宿主改成 glm-5.3-flash 需用户定。
- 执行（2026-12-05 晚）：顶层 `shared` 节点已删（第 1 到 135 行），文件 1812 行变 1677 行，顶层只剩 profiles、shared_config、updated 三个键，权限 600；改前备份 `profiles.yaml.bak-20261205-n38-11-pre`。删前证明三条：该节点与 `shared_config` 逐叶对照，只多出 `display.in_app_tips: false` 与 `display.in_app_tours: false` 两叶，线上 orchestrator 的 `config.yaml` 里仍有这两项；宿主脚本里没有读 `shared` 节点的；用生成器的纯函数内存渲染 48 个档位，删除前后逐字节相同。删后从盘上重读复验通过。`~/.hermes/CLAUDE.md:31` 的说法已更正，原件备份在外置盘归档目录。仓里 `team/shared/profiles.yaml` 的 `shared_config.model.default` 与 cc-switch-route 的 `model` 改成 glm-5.3-flash，27 个档位产品、`_shared/config.yaml` 与模型快照同步（规格 2026-12-05-n38-round2-decisions）；宿主已有的回退链没有带进仓。

### N38-12 一条闭源产品取证技能是否随公开包分发

- 现象：宿主独有技能 `closed-webapp-bundle-recon`（对闭源产品的发行包做静态取证的七步程序）审查结论是可以按行改写后带入：内容已无内部标识，判例里的第三方产品改成中性写法。它做的是对第三方闭源产品的逆向取证，随公开包分发是否合适是政策判断。
- 状态：已裁决（2026-12-05，按建议：不随公开包分发）并做成持久排除。落点：`team/skills/devops/public-repo-release/SKILL.md` 常驻规则第 2 条点名它永不公开，第②步加本体确认命令；`references/secret-scan-patterns.md` 新增「不分发的技能」一节与扫描命令；守门 `team/tests/test_distribution_exclusions.py` 三例断言仓内 `team/` 不出现它的本体、两份发布文档的规则小节点名它、扫描清单带本体确认命令（四个变异探针逐一验证会被拦下；第一版检查只看「名字在文件里出现过」，删掉规则里的点名仍通过，已收窄到规则小节）。宿主上该技能在 data-arch、data-flink、data-infra、eda-ai、eda-ams 等档位的技能树里都有副本，发布时靠上述规则排除。

### N38-13 studio 依赖树的 cross-spawn 有三条 Windows 命令注入通告

- 现象：2026-12-05 合并档回归的依赖漏洞审计面出红：studio 面 7 条里 3 条新出现，都是 cross-spawn 7.0.6（经 `@modelcontextprotocol/client 2.3.1` 引入）。三条都只在 Windows 成立：GHSA-ghv9-86vm-4v8m 批处理文件命令注入（严重，CVE-2026-137199，12-01 发布，修复线 ≥7.1.0）、GHSA-m6qr-m48x-3xhh 双引号前反斜杠参数注入（高，CVE-2026-137198，12-04 发布，≥7.1.0）、GHSA-w3gc-668g-rf8f 命令名不是纯程序名或路径时的命令注入（高，CVE-2026-137197，12-04 发布，≥7.1.1）。本地主干 ed1d00d95 单跑同红，不是余量清偿批引入。Ycode 面已随 zcode 补丁 016 钉到 7.1.2，不受影响。
- 可达性：与 N38-1 的 Ycode 面是同一条路，MCP 客户端的 stdio 传输直接 `spawn(command, args)`，工作区文件声明的 MCP 服务器参数会流到这里。v1.0.25 的 Windows 离线包带的是 7.0.6。
- 本批处置：`config/accepted-vulnerabilities.json` 里 studio 面的 cross-spawn 条目（原 N37-1，回退串 `cross-spawn@7.0.0 - 7.0.6`）改成新的聚合范围 `cross-spawn@7.0.0 - 7.1.0`，tracking 指向本编号；守门测试加一条断言。这是登记，不是修复。
- 验收判据：studio 依赖树把 cross-spawn 升到 ≥7.1.1（做法同 zcode 补丁 016：根 `package.json` 加覆盖并重锁），`node scripts/dependency-audit.mjs` 的 studio 面不再报 cross-spawn，清单条目删除、守门测试的条数同步减一；构建面与桌面冒烟走查通过；Windows 离线包复测。
- 状态：修复随下次 studio 升级带上，不单独发版（2026-12-05，按建议）。提醒已落到随包手册与安装指南：`scripts/offline-template/install/README-windows.md`「已知限制」、`docs/windows-x64-setup.md` 第 3.3 节。修复发版时把这两处说明与本条一并清掉。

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
- 验收判据：宿主独有的改动逐个定性并回植进仓（补丁或运行时模板）；对真宿主跑只读预检得 `触碰待收口 0`、`RESULT status=complete`。原第三句「回植后跑一次 `--apply`，其后 30 分钟哨兵日志零树变更事件」于 2026-12-05 订正删除：带写入的 `--apply` 与单载体设计相悖，它正是本条现象的起因；仓不再对宿主跑带写入的部署。
- 状态：已清偿（2026-12-05，规格 2026-12-05-n38-host-hotfix-port）。三条改动移成补丁 828（微信等对方先说话补投递，宿主清单第 42 条原样移入）、829（读池多路复用预算，第 38 条）、830（看板库测试断言），运行时模板 `runtime/gateway/run_inbound.py` 换成宿主版；对真宿主只读预检由 partial 回到 complete（清单 72＋补丁触碰 144，相同 216，差异 0，触碰待收口 0，`RESULT status=complete`），预检前后哨兵日志没有新的树变更事件。遗留：宿主载体补丁（清单第 41 条）没有重导，下次导出时 828 至 830 会与宿主第 42、38 条重复，届时按签名检查跳过或退役那两条。

### N38-18 重启网关前没有可靠的办法查进行中的回合

- 现象：2026-12-05 15:20 第三次重启前，按「日志最近 2 分钟没有会话类条目、回写进程为零」判定空闲。实际排空读数是 `active_at_start=1`，排空 50 秒超时后被中断的是 orchestrator 的本地会话（15:12 与 15:16 各有一次记忆服务调用超时，之后没有日志）；新进程启动恢复报 `not_found`，没有自动续跑。前两次重启的排空读数是 `active_at_start=0`。
- 原因：一轮回合可以几分钟不写日志（等模型或工具返回），日志静默不等于空闲；进行中的回合数只在排空时打印，事前没有读数来源。
- 验收判据：找到能在重启前读到进行中回合数的通道（控制套接字 `~/.hermes/gateway.sock` 或本机 API），把命令与判据写进重启规程，读数为 0 才动手；用一次真实重启对照事前读数与排空读数一致。
- 状态：已清偿（2026-12-05）。通道是控制套接字 `~/.hermes/gateway.sock` 的只读动作 `active-work`（动作表 `gateway/control_socket.py`，读数实现 `gateway/run_active_work_verb.py`，排空时打印 `active_at_start` 的位置在 `gateway/run_shutdown.py:1790`）：2026-12-05 16:00:00 与 16:24:19 两次实读，进行中的回合都是 0。命令与判据（读数为 0 才动手；读不到不等于 0；日志静默不等于空闲）写进 `team/skills/devops/hermes-gateway-operations/SKILL.md`「重启前先读进行中的回合数」小节，写进文档的命令对真网关实跑过（退出码 0）。验收第二句（用一次真实重启对照事前读数与排空读数）没有做——本批不再重启网关，留到下次重启时对照。

### N38-19 网关里记忆服务调用超时是天天发生的存量

- 现象：`~/.hermes/logs/gateway.error.log` 里的 `TimeoutError` 自 2026-11-18（日志起点）到 12-05 每天 144 到 382 次（12-05 至 16:18 共 166 次）。今天的主会话抽查全部来自各档位 hindsight 插件的反思调用（`plugins/hindsight/__init__.py` 的 `_reflect`，第 1754、1010、348 行），16:00 到 16:18 稳定每 2 分钟一次，涉及 aiteam、data、eda 等十余个档位；此前各天只数了异常名，没有逐条看来源。hindsight 服务进程在（14:47:51 起，监听 127.0.0.1:8888），所以不是服务没起。清偿 N38-3 时看到的「记忆服务调用超时」与重启无关，是这一条。
- 验收判据：定因（服务慢、某个库过大，还是某一类调用必然超时）并给出修法；修后该错误日志连续 24 小时 `TimeoutError` 为 0，或给出有依据的保留上限。
- 状态：定因完成，仓内根治已做；宿主待管理员替换已登记的补丁（2026-12-05 晚，规格 2026-12-05-n38-round2-decisions）。「修后连续 24 小时 TimeoutError 为 0」没有验证，补丁还没到宿主。
- 定因（只读调研，数据在 `/tmp/n38r/n19/`）：调用方是网关内置的空闲复盘监视器（`gateway/run_dreaming.py:21`，仓内补丁 788），节拍 1800 秒，无运行会话且空闲满 30 分钟时按字母序对全部 49 个档位各调一次 hindsight 的反思接口。服务端一次全库复盘是带工具的多步代理循环，跑完的 66 次中位耗时 106 秒（检索工具 70 秒，本机模型走 CPU；大模型 24 秒），插件超时默认 120 秒（`plugins/hindsight/settings.py:25`），所以多数被客户端掐断；12-03 起 847 次调用里 302 次被掐、476 次返回 500（模型代理 503 或数据库拒绝）。放大器是 `agent/memory_dreaming.py` 只在成功后盖 24 小时章，最后一次成功是 11-21 08:07:52，于是每天 2 到 18 轮、每轮 5 到 31 个档位反复重试，与日志逐日计数吻合。不是档位 cron，也不是插件定时器。
- 根治（仓内；改补丁 788，并重生成补丁 792 作用在同一文件上的差异段）：失败（反思失败、回写失败、空结果）也盖退避章，第 n 次失败后等 6 小时翻倍、72 小时封顶，成功清零；复盘调用只放宽本模块自己加载的 provider 实例的超时（默认 600 秒，可用 `HERMES_MEMORY_DREAMING_TIMEOUT` 调），真实会话的 120 秒不变。自带单测从 8 条加到 14 条。验证：全新检出里整条补丁链 512 枚干跑零失败；模块单测 14 条通过；7 枚变异探针（不盖章、不设退避门、不翻倍、不放宽超时、调用方的实例也放宽、成功不清零、空结果不退避）逐一变红。
- 顺带查到的新故障：2026-12-05 16:23:54 内置盘写满，Docker 引擎写日志失败后自停，记忆库随之下线，此后所有记忆调用返回 503，与上面的超时是两件事。19:39 内置盘腾出空间后重新拉起 Docker，引擎 10 秒就绪、19 个容器自愈，健康检查返回 200、数据库已连接。
- 补丁怎么到宿主（三次干跑导出对照，都不带 `--write`）：主检出上补丁未改时洁净室认证 41/41 通过；本批改了补丁 788 后认证在 `hermes-gateway-followup-dreaming-deferred.patch` 的反向校验上失败。原因是宿主登记脚本里已登记的这枚补丁（18 个文件，登记脚本第 326 行）本身就装着改前的 `agent/memory_dreaming.py` 与它的测试，而宿主登记脚本靠反向校验判断一枚补丁是否已应用——在它上面叠一层改动，下次运行会把旧补丁当成未应用再去正向应用而报错。所以不能走「再叠一枚覆盖补丁」，要用重生后的同名补丁原地替换。重生件已生成并通过导出脚本自带的洁净室认证（41/41 通过，候选覆盖补丁回到 179 个文件），只有两个梦境文件的段变了（187 行变 245 行、136 行变 210 行），其余 16 段逐字节相同；存档在外置盘 `disk-cleanup-20261205/tmp-n38-20261205/host-spec-20261205/`，带校验和与三份认证日志。
- 没做与须告知：替换步骤没有实跑，本会话没有写宿主安装树，宿主树上这两个文件仍是改前内容；替换后网关要重启才装载新模块。同一记忆库被约 4 个档位各复盘一次（49 个档位共用 12 个库）的重复负担没有改；调研子代理有一条中间命令把记忆库的数据库连接串连同口令回显进了它自己的工具输出（落盘文件已脱敏并复扫为零），口令是否轮换请裁决。

### N38-20 夜间演进任务建的卡每天卡在等人工授权，且没人会收到待办

- 现象：swarm 看板就绪卡 `t_ce2fdc1c`（evo-synth-2026-12-04，责任人 platform-skill-miner，2026-12-05 02:39:36 由 `~/.hermes/evo/evo_nightly.py:316-323` 建卡）。卡正文没有 `tier=` 标记，按规则视同 T2（`tools/kanban_tools.py:81-97`），需要人工授权；授权库 `~/.hermes/approvals/human-gate.json` 没有这张卡的记录（库文件末次修改 12-02 17:41）。派发器每拍拒派并写一条 `needs_decision` 事件（至 16:22 共 758 条，`hermes_cli/kanban_db_dispatch.py:2178-2193`，没有去重）。25 块在用看板里只有这一张就绪卡；日志里的 `refusals={'unattributed': 5}` 是 300 秒窗口内的拍数，不是卡数——原因桶不含「等人工决策」，这类拍被记成 unattributed（`gateway/kanban_watchers.py:334`、`gateway/kanban_watchers_dispatcher.py:524-556`）。同类告警自 10-28 起常有（轮转日志里的行数：10-28 到 11-13 1967 行、11-13 到 11-21 637 行、11-21 到 12-03 2519 行，11-25 最多 58 张卡同时在等）。余量清偿规格第 9 项把它读成「5 张就绪卡没人接」，是以拍数当卡数的误读。
- 三个缺口：①没有程序替卡自动登记批准单，所以没人收到待办，卡静默滞留；②收件箱通用裁决端点调用裁决函数时不传 `choice`（`custom/server/approval-inbox/pending-controller.ts:811`），对 T2 卡点批准会得到 400（`human-gate.ts:338-344` 要求非空 choice）；③前端封装 `decideHumanGate` 同样不带 `choice`（`custom/client/ia2/api/gatekeeper.ts:155-163`，调用方是收件箱的 `GatekeeperSection.vue:131`）。
- 处置：本批只查未动。待用户裁决：这张卡批准还是归档；evo 今后建的卡标 T1（该任务只产出一个提案文件）还是保留 T2 每天批一次；三个缺口与告警措辞、事件去重是否修。
- 状态：已清偿可做部分（2026-12-05 晚，规格 2026-12-05-n38-round2-decisions）。用户裁决「批准以及修缺口」。
- 批准：经 HumanGate 模块的权威写入路径批准当前修订（登记人 `kanban-needs-decision-intake`，裁决人 `local_operator`，选择「批准当前修订并执行」，`strength: explicit`；批准库改前备份 `human-gate.json.bak-20261205-n38-20-pre`）。派发器 18:11:20 认领，18:19:53 收卡，卡状态 done，swarm 板就绪卡归零。
- 三个缺口（用户令「批准以及修缺口」）：①等人授权的卡不进收件箱——新增待办源 `custom/server/approval-inbox/kanban-decision-intake.ts`，收件箱聚合时只读扫各看板库，挑出停在派发车道、最新事件是 `needs_decision`、批准库里没有覆盖当前修订号的批准单的卡；读不到的板随响应带 `sourceIssues`，不把「读不到」当成「没有」。②收件箱通用裁决端点不透传 `choice`——`pending-controller.ts:832` 透传，T2 批准缺 `choice` 返回 400。③前端 `decideHumanGate` 不带 `choice`——`custom/client/ia2/api/gatekeeper.ts:176` 带上，「审批待办 › 前置批准」队列把看板卡与已登记批准单并成一个队列，T2 行有选择框（预填「批准当前修订并执行」）。另有端点 `POST /api/approvals/human-gate/kanban/task/decide`：重读卡、按修订号复核（409 `revision_changed`）、系统身份登记、认证操作者裁决。可见变化：`/pending-summary` 的评审数与高危数现在包含等授权的看板卡。验证：新测试 54 条（服务端 37、前端 17），主会话复跑相关 147 个测试文件 1312 条通过，类型检查无新增错误；子代理 33 枚变异探针、主会话抽复 4 枚全部变红。没做：界面没有在浏览器里走查；宿主端到端没有做（宿主当前没有停在等授权的卡，用临时夹具验证）。共享审批面板（`ApprovalPanel`）没有选择框，T2 卡在那里点批准得到 400，提示语指向有选择框的前置批准队列。

### N38-21 导出宿主覆盖补丁的临时目录在进程被杀时不清理

- 现象：系统临时目录里留着 7 个 `aistudio-export-patch-*` 目录（2026-12-03 23:46 到 12-04 17:22 创建，合计约 12G），没有进程在用。它们由 `scripts/deploy-agent-runtime.mjs --export-host-patch` 创建（第 98 行 `mkdtempSync`），清理写在 `finally`（第 216、217 行），进程被超时杀掉或强杀时不执行。
- 本批处置：七个目录归档搬移到外置盘 `/Volumes/nvme2230/lab/disk-cleanup-20261118/tmp-n38-20261205/var-folders-export-patch/`。脚本没有改。
- 验收判据：导出开始时清扫同名且超过 24 小时的旧目录；「被杀后不留目录」有一条测试；复跑一次导出，确认临时目录用完即删。
- 状态：已清偿（2026-12-05 晚，规格 2026-12-05-n38-round2-decisions）。
- 改动：`scripts/deploy-agent-runtime.mjs` 在导出开始前清扫系统临时目录里名字以 `aistudio-export-patch-` 开头、且目录修改时间超过 24 小时的目录；24 小时内的保留，符号链接与普通文件不碰，清扫出错只告警不阻断导出。测试 `scripts/__tests__/deploy-agent-runtime.test.ts` 新增 5 条（旧目录删、新目录留、名字不匹配不碰、非目录不碰、清扫失败不阻断），经 `TMPDIR` 指到夹具目录走真实导出入口，不碰真实临时目录；7 枚变异探针逐一变红；主会话复跑该文件与回归矩阵守门共 46 条通过。
- 真实入口验收（2026-12-05 晚）：工作树里干跑导出（不带 `--write`），开始先打印清扫结果一句，全程 1 分 27 秒，结束后系统临时目录里 `aistudio-export-patch-*` 残留 0 个。

### N38-22 内置盘用到 97%，头名是系统临时区里的一个大目录

- 更正（2026-12-05 晚）：下面「头名是 `X` 目录」不成立。`X` 目录里 Edge 的 `code_sign_clone.*` 是写时复制副本，`du` 按逻辑体量重复计费：把其中 10 个克隆（`du` 读数 11.18G）搬到外置盘后，`df` 可用空间只变了 −0.03G。它们不占真实空间，不必清；搬走的 10 份留在外置盘归档目录 `tmp-n38-20261205/edge-code-sign-clones/`，是纯冗余副本。
- 现象：`/System/Volumes/Data` 460G，2026-12-05 16:28 读数已用 421G、剩 5.0G（99%）；搬走本批留下的临时目录后，16:47 读数已用 411G、剩 15G（97%，其中含系统自身的回收）。调研代理在此前十几分钟读到过只剩约 120MB。宿主 `~/.hermes`（各档位会话库与日志）在这块盘上，写满会损伤数据库。
- 占用排名（`du -x`，2026-12-05 16:30 前后，只读）：`/private/var/folders` 143.7G，其中用户目录下名为 `X` 的一个目录 133.0G、临时目录 `T` 1.1G（已搬走本批的七个导出目录）；Docker 58.6G；`~/.hermes` 45.2G；`/Applications` 34.5G；`~/Library/Application Support` 24.4G；`~/.zcode` 13.9G。11-18 清理轮时的大头（hermes 环境目录）这次只有 1 个，不是它。
- 头名查清：`X` 目录里只有一个 `com.microsoft.edgemac.code_sign_clone`，119 个 `code_sign_clone.*`，每个是一份 1.12G 的 `Microsoft Edge.app.bundle` 克隆（12-03 42 个、12-04 61 个、12-05 至 16:50 16 个）；Edge 主进程自 2026-12-03 10:54:20 起一直在运行，该目录建于其后 19 秒。这类克隆若与现行 Edge 应用共享数据块，实际占用远小于 `du` 读数；应用若在期间更新过，旧克隆会把旧版本的数据块占住。实际能回收多少，要等退出 Edge、清掉克隆后看 `df`。
- 本批只清了自己留下的产物（N38-21 的七个目录，以及 `/tmp/n38*` 里约 140MB 的测试夹具与日志，都搬到外置盘归档目录），其余一个没动。
- 真实占用（`du -x` 分层测量，18:07 到 18:27）：`~/Library` 99.9G（其中 Docker 磁盘映像 58.6G）、`~/.hermes` 45.3G（档位目录 11.1G、`shared/research` 6.8G、安装环境 8.0G 且只有登记在用的 1 套）、`~/lab.migrated-20261203` 27.3G、`~/Library/Application Support` 24.4G、`~/.zcode` 13.9G（会话库 `db.sqlite` 8.7G）、`~/hermes-data/workspace` 13.6G、`/opt/homebrew` 30.6G。各层相加约 484G，`df` 已用 410G，差的是写时复制副本的重复计费。
- 做了什么：①`~/lab.migrated-20261203`（12-03 迁到外置盘后留下的旧副本，28.3G）先逐目录对照外置盘现行目录——40 个顶层条目一个不缺，文件数与体量都不少于旧副本；再随机抽 1182 个文件做内容比对，1156 个逐字节相同，25 个只存在于旧副本的都在一个早已删除的工作树里，1 个是现行目录后来改过的——之后归档式搬到外置盘 `/Volumes/nvme2230/lab/disk-cleanup-20261205/lab-migrated-20261203/`（文件传完才删源，共 964515 个文件），内置盘腾出约 27G；源目录还剩 Docker 建的 3 个 root 属主空目录，要 sudo 才能删，未动。②`/private/tmp` 下 12-03、12-04 留下的 7 个临时目录（3.4G，无进程占用）搬到同一归档盘的 `tmp-leftovers/`。③Docker 自停后重新拉起（见 N38-19）。读数：18:57 已用 410G、可用 20G；搬完后 19:07 已用 405G、可用 41G；19:42 已用 390G、可用 34G——其间 iTerm 里有一次 `brew upgrade`（19:07:54 起，不是本会话发起）在跑，可用空间随它上下波动。
- 给用户的候选（没有动）：Docker 磁盘映像里约 16G 空洞只能在 Docker Desktop 界面回收（Troubleshoot 下的 Reclaim；11-18 实测命令行无效）；`~/.zcode/cli/db/db.sqlite` 8.7G 是会话史，归档换新要你点头；`~/.hermes/shared/kb-backups` 2.4G、`~/.hermes/legacy/venv.py311` 2.0G、`~/.hermes/cache/pnpm` 1.6G、`~/Library/Caches` 里微信缓存 1.9G；Docker 里 2 个三天前退出的容器（fluss-gateway、nacos-ard-lab）；brew 升级完成后跑 `brew cleanup -s`。
- 16:23:54 写满的原因没有定谳：没有找到单个大文件（当天 15:00 后修改过且大于 300MB 的只有 Docker 映像、会话库和三个档位状态库），系统日志在那个窗口没有空间类报错；Docker 映像的修改时间正好是 16:23，是否由它写满没有证实。
- 验收判据：用户定清什么；清后连续 7 天可用空间不低于 50G；`X` 目录的来源查清并写进磁盘清理技能。
- 状态：部分清偿（2026-12-05 晚，用户令「清理」）；「清后连续 7 天可用空间不低于 50G」的观察没有做。
