# v1.0.27-overlay（2026-12-07）

本版承载 v1.0.26 之后合入主线的三个批次：回归矩阵提速批（分道并行、按核数限并发、按面结果缓存、swarm-yuan 锁测试执行器有空位即起）、hermes 安全更新包装脚本批、N39 收口小批（Kuna 1.1015 本机换绑、团队包 team.4、吸收总账 P112/P115 两条处置为不吸收、发布证据新增复发读数 7 天新鲜度把关）。规格见 spec 2026-12-06-regression-speedup-lanes-cache、2026-12-06-host-safe-update-wrapper、2026-12-06-n39-closeout-policies-team4 与 2026-12-06-release-v1.0.27-overlay。上游三树维持 ekko-studio v0.8.39／hermes-agent v0.23.6／zcode 4.0.0（2026-12-06T08:15Z 探针，无新稳定版），本版不换血。另带发版回归里查出的两处修复，都只改测试代码、测试设置与回归矩阵执行器，不改产品行为（见「回归稳定性与缓存可用性」一条）。本地执行 `npm run release:check` 核对版本，再执行 `npm run release:packages` 默认只打整体包；确需本地生成 4+1 全量时显式使用 `--all-modules`。

- **回归矩阵提速：合并档与全量档由逐面串行改为分道并行**（639e6899f）：解决全量回归 25 个面排队跑、一个长杆拖住整轮的问题。矩阵每个面可以声明 `lane`（同道的面串行、互不重叠）、`weight`（占用多少并发额度，重面记 4）与 `cache`（通过的结果可否复用）。并发额度缺省按可用核数取（核数减 2，夹在 2 与 8 之间），重面同时最多两个；推送前档恒为 1，保持逐面串行。用法：`npm run regress -- --scope merge` 与 `--scope full` 缺省并行；要这一棵树上的真实读数时加 `--no-cache`；`--jobs N` 或环境变量 `AISTUDIO_REGRESS_JOBS` 显式指定额度。缓存只对 11 个不带写盘副作用、不依赖外部环境的面生效（根 vitest、两个类型检查、两个 pytest、三个 swarm-yuan 面、会话摩擦链、发布检查、编码引擎配置目录快照检查），键是该面的矩阵配置、仓库全状态指纹与运行环境指纹；只存通过，有效期 12 小时，运行期间有面改了树就不落盘，指纹算不出时不读也不写缓存，命令行如实报「缓存不可用」并给原因；命中的面在终端行与 JSON 里标 `reused: true`，汇总行写明复用了几面。swarm-yuan 锁测试执行器由「批间同步」改为「有空位即起」：141 个锁测试的可并行段墙钟 458 秒 → 203 秒，平均并发 2.2 → 6.5（整档回归里的读数）。合并档 16 个面：逐面用时合计 534 秒，分道并行墙钟 233 秒。整档 25 个面在同一棵树上：逐面用时合计 2507 秒，墙钟 1492 秒；带缓存的同树重跑墙钟 219 秒，其中 11 面取自缓存。
- **hermes 安全更新包装脚本**（027857dee、d31cecb91）：检出树带着认证镜像的覆盖层时直接跑 `hermes update`，更新器会把树储藏、更新后三方合并恢复，恢复出来的树与认证镜像不一致（2026-12-06 01:26 实例：两个补丁打进 CONFLICT，树退回载体之前的状态）。新增 `team/skills/devops/hermes-gateway-operations/scripts/host-safe-update.sh`，把一次更新关进可回滚的事务：停看门狗 → 取树写锁 → 还原成发行版纯净态 → `hermes update --yes --no-gateway-restart` → 重放认证管线 → 验证 → 等进行中的回合归零后用官方命令重启网关。入口默认是预演（只读预检并打印阶段清单），带 `--apply` 才动宿主：先 `bash host-safe-update.sh`，再 `--apply --skip-update` 演练，最后 `AISTUDIO_ROOT=<仓根> bash host-safe-update.sh --apply`；阶段 4 到 7 失败退出码 3 并已回滚，阶段 8 失败退出码 4 不回滚（代码已认证，网关待人工重启）。分步说明见 `hermes-gateway-operations` 技能文档「安全更新（上游发版后）」一节（技能版本 1.1.0 → 1.2.0）。契约测试 52 例在临时目录里搭假宿主跑完整流程，变异探针 8 个全部转红。**脚本尚未在真实宿主上实跑。**
- **回归稳定性与缓存可用性**（6e35b44b6、c5e3a787a）：发版回归在发版分支上查出四处测试侧的缺陷，按根因修。其一，`test-r122-diagram-capability.sh` 对真源树跑生成器，留下的瞬时文件撞上 `test-r118-install-hardening.sh` 的整目录复制，两者都标着可并行；改为再生到临时副本，并加词法门，防止可并行测试再让会写自身目录的生成器对真源树直跑。其二，根 vitest 用的桥熔断是生产缺省 8 秒，满载宿主上 Python 起得慢被误杀；放宽写进根测试项目的共享设置文件（60 秒），并加一例守门。其三，`test-r118` 的伪终端运行器读 40 秒后不再读、却继续等子进程，满载下两边永久互等；改为读到子进程退出，另设无输出 300 秒、总时长 900 秒两道保险。其四，回归矩阵执行器按超时终止测试面时，面下的 git 进程可能留下索引锁，指纹从此算不出，缓存不读也不写而提示行仍写「缓存开启」；现在算指纹遇到索引锁被占会重试约一秒，算不出时如实报「缓存不可用」并给原因（信封的 `summary` 带 `cache` 与 `cacheReason`），收尾写明落盘几面，超时终止后收掉残留的索引锁（仅在仓库之内没有存活的 git 进程时）。
- **N39 收口小批**（8f7b00b52、afa02f7f3、891af4a49、bb560522d）：Kuna（REA 的反编译提供方）1.1014 → **1.1015**，本机包装脚本换绑，安装包 SHA-256 与发布页 digest 一致，`rea doctor` 与反编译冒烟通过，`rea-reverse-engineering` 技能 1.7.0 → 1.7.1；团队包 v0.23.6-team.3 → **v0.23.6-team.4**（随本版发布）；吸收总账 P112（OpenExecutive 新依赖发布后冷却 5 天）与 P115（x402 多收款方拆分登记 EVENTS）两条处置记为不吸收，各附裁决依据；发布证据新增复发读数新鲜度把关——最近一笔复发读数超过 7 天或账本缺失时，`npm run release:preflight` 失败并写明修法（`node scripts/recurrence-report.mjs`）。
- **回归证据**：版本进位提交 7778362e0 上全量回归 25 面 23 通过 2 失败（两个红是上面第一、二处缺陷）；修复提交 6e35b44b6 上两轮分别查出满载假红（负载均值 145 起，25 面 19 通过）与缓存端到端用例（引出第四处缺陷）；最终代码树 c5e3a787a 上同一棵树连跑三轮，负载均值 6–12，25 面全部通过——带 `--no-cache` 的一轮墙钟 1492 秒（逐面用时合计 2507 秒），缓存开启的第二轮墙钟 1376 秒并落盘 11 面，第三轮墙钟 219 秒、其中 11 面取自缓存。
- **版本**：整体包 1.0.27-overlay；agent teams v0.23.6-team.4（本批进位并随包发布）；驾驶舱 0.8.39-studio.1、yuan v2.107.2、Ycode 4.0.0 维持。
- **已知问题与未做**：（1）宿主侧 `~/.hermes` 的安装树与补丁管线本批零写入，网关没有重启。宿主的补丁管线 2026-12-06 由另一个会话改写为「认证镜像」机制，本仓团队包里的 `patches/apply-source-patches.sh` 镜像仍是被改写前的版本，重新同步等那边稳定后进行；MCP 侧的 Kuna 登记（8 个在用配置：Codex、Gemini 两处、hermes orchestrator、Claude 桌面版、VS Code、Claude Code、ZCode）已于 2026-12-07 重绑到 1.1015，改前有备份；已经在运行的 `rea mcp` 进程沿用 1.1014，直到各自客户端重启（`skill-eval-sandbox` profile 指向更老的 1.984，未动）；安全更新包装脚本已在真实宿主上预演一次，预检不通过：宿主树 215 个未跟踪文件里有 97 个不属于认证镜像，带着它们还原纯净态后工作树不干净，实跑要先由用户裁决清理还是用 `--allow-untracked` 放行。（2）回归提速的后续：yuan 验证器的 81 个夹具仍逐个串行（带负载实测 633 秒）；19 个不可并行的锁测试没有改造（合计约 483 秒）；发版预检与准出门对根测试的双跑没有去重；`custom/qgate` 自身的缓存键把储藏提交号当树哈希用，工作区有改动时永不命中，本批只记账未修。（3）`rea-reverse-engineering` 技能里的 REA 版本仍写 6.10.1（本机实测 7.0.0），没有随 Kuna 行一并更新。

# v1.0.26-overlay（2026-12-06）

本版承载 v1.0.25 之后合入主线的全部批次：台账点名刷新批（studio v0.8.39 换血＋全量调研基线到最新九路 delta 吸收 L038＋R157）、宿主独有补丁回植段（实测零枚＋导出通道漏件修复＋N39 挂账）、团队包 team.3、qgate 钩子 stdin 修复、手册与文档刷新批、推演方案程序基面同步与发布清单补账（规格见 spec 2026-12-06-release-v1.0.26-overlay 与 2026-12-06-tech-ledger-refresh-studio-v0839）。本地执行 `npm run release:check` 核对版本，再执行 `npm run release:packages` 默认只打整体包；确需本地生成 4+1 全量时显式使用 `--all-modules`。

- **台账点名刷新批（studio v0.8.39 换血）**（8b73ff23f、236a82dec、2844dd92f）：hermes-studio v0.8.36→**v0.8.39**（`f37a6d94e`，15 提交/155 文件 +5598/−1340，含 v0.8.37–39；主题=新安装数据目录改 `~/.ekko-studio`（升级沿用 `~/.hermes-web-ui`）／Agent 账号分时段剩余额度／插件可在消息发出前改写或阻止发送／对 Hermes 0.23.6 的 MCP 工具发现／新开关 `HERMES_WEB_UI_DISABLE_PROVIDER_PROJECTION`）。入库子树对象与上游 tag 树逐位相同；14 枚补丁上下文重锚（588/684 与上游 403 分支新条件合成同一判断、812 照收 projectionDisabled 提前返回）；**新增 831** 类型门禁修复（上游新文件 trusted-page.ts 对 `void|(()=>void)` 联合可选调用 TS2349×2，两处改 typeof 判型直调）；净基线干跑 513 枚失败 0 跳过 0、清理重注入幂等二连；棘轮 17≤17。驾驶舱载体随之进 **0.8.39-studio.1**。
- **全量调研基线到最新（九路 delta，吸收总账 L038）**（a640ff796 系至 8985a5e）：用户两次追加令「所有调研基线及运行时依赖都更新到最新，并消化吸收差异优势」后同轮完成——pi-harness 锚后 611c（必吸收 0，p3 系退场改 p4）、OpenExecutive 64c（必吸收 3 判例落地）、LoopForge 149c/939 文件（必吸收 0，两轮已吸收面零同步义务）、Ycode 九工具 81 条＋五来源 14 条（四家汇流的 hooks onFailure:"block" 与 ~/.agents/skills 技能根挂卡回看 2027-01-06；只读 Bash 自动放行与本仓补丁 766 纪律相反不吸收）、技能包六条、台账余量九行（ARL-Next 源码级定谳免同步）、覆盖面审计 22 条未跟踪来源、shirudo/rakazo/archify（archify 三方漂移挂对账卡 P135）。裁决 11 吸收／6 等效印证／33 记档／41 不吸收；落地 11 项：claim-check 1.4.0 三判、worker-completion 1.13.0 两判例、prompt-injection-guard 1.7.0 三条款、security-tool-acceptance-testing 1.6.0 两配方、pstack 盲评消融协议、qgate stdin 修复、R157 写入回执原则。报告存仓外证据目录 aistudio-delta-evidence-20261206/（九份）。
- **swarm-yuan R157（技能 v2.107.2）**（54596ec）：五行进位——claude-mem 17.2.4／ocr 1.14.9／ruflo 3.82.1／claude-code 2.1.337／graphify 0.9.127（前测窗结束 7 分钟后发布、收尾复测补进）。吸收 1 项：记忆写回回执按 ruflo #5233「没有验证结果不得报已验证」改诚实失败（claude_mem 后端只认 add 子命令结果），守门测试 PASS=10、变异探针复验转红。本机工具升级三件带备份（claude-mem 15.11.0→17.2.4、ruflo 3.72.2→3.82.1、graphify 0.9.125→0.9.127 含技能副本刷新）。**截止口径**：本次发版以打包前最后一次探针（2026-12-06 02:10 CST）为准，此后到发布之间再移动的留给下一轮。
- **宿主独有补丁回植段（实测零枚）＋导出通道漏件修复**（回植段提交与 be3ce10 前身）：按裁决重推「路由内 30 文件回植」假设——宿主在 2026-12-06 01:26 的 update 把载体与 dreaming 补丁打进 CONFLICT、树退载体前态，三源判别 99 个路由内差异文件全部是「仓比宿主新」方向，**无语义级宿主新增内容可回植**，不产 832+ 补丁（强行回灌会把仓内 824/755 已撤销旧值带回）。唯一实质缺口＝导出脚本 `git add -A` 被上游 .gitignore 的 hermes-*/ 规则静默丢件（hermes-skills/coding-delegate/ 两条 manifest 目标），修复为对 deployMap 目标逐条 `add -f`，受控仿真洁净室 40/40、载体 199 文件实证两条入载体。宿主侧三待批项挂账 N39-1..3（741 对齐、788↔dreaming 所有权、宿主管线 CONFLICT 自收口）；本批对宿主零写入、网关未重启。
- **团队包 team.3**（be3ce10）：v0.23.6-team.2→**v0.23.6-team.3**。L038 四技能随包；补入包内缺件 references/quality-gate-template.py；安装文档五处订正（PyPI hermes-agent 公网最高 0.19.0，路线改源码树为准）；requirements-tools 钉版区按宿主 venv 实测对齐（4→14 行）；`team/patches/apply-source-patches.sh` 同步宿主登记脚本正本（2,067→44,945 字节，三类脱敏变换可逆，42 SPECS 与宿主逐条一致）。team/tests 76/76。
- **qgate 钩子 stdin 修复**（bab139a9e）：三个 PostToolUse 钩子逐块隐式解码改 Buffer.concat 一次解码——中文载荷跨块不再静默变 U+FFFD 污染 `.qgate/reads.jsonl`（缺陷形态与上游 Ponytail #1495 同型，技能包 delta 调研实证带入）；守门测试修复前 3/3 红、修复后 3/3 绿。
- **手册与文档刷新批**（7a2cb7a、7d1a02f、4ded26f）：培训手册新增「运行须知」页承载五条本批新行为（等授权看板卡进审批收件箱、空闲复盘失败退避与 600 秒超时、导出前清扫临时目录、Windows 已知限制、重启前先读进行中回合数），页数 16→17，结构测试新增五条行为断言；换血后文档行号锚点全量重定位（vendor 203 段＋非 vendor 17 段，5 处人工段逐处定谳，含 router meta 删除、bin/studio-home.mjs 新增、getWebUiHome 65-77）；设计正本四处写死数字订正（不分发档位 14、补丁在册 513、已接受通告 37、历史行「彼时在册」）；机制预算 limits.patches 512→513 对齐在册；推演方案基面进 v0.8.39/整体包 v1.0.26-overlay、核验项数定谳 37、探测组补第 19 行、自愈装包钉版进位（aiohttp 3.14.5/asyncpg 0.32.0/aiohttp-socks 0.12.0）、dreaming 退役条款改观察窗。
- **发布清单补账**（35ec6b4）：releaseBatches 补 v1.0.23–v1.0.25 三批（commit/treeHash 取自标签对象，缺账系 v1.0.22 后未追加的既有欠账）。
- **清理批**（4d58dc1）：删 8 个零引用第三方原文语料（86,022 字节，全仓零文件级引用唯一解复核）；两张 zcode-3123 截图经复核被 pixel-spec.md 引用，**保留不删**（修正上一会话「截图同删」的盘点口径）。
- **回归证据**：版本进位提交 14f78fa98 上全量回归 25 面 21 通过，四个红面（根 vitest、合并不变量、推演门、yuan-sweep）都是本批数字漂移与一处管道竞态，修复提交 dc24fb481、c9b428e9d、c1f4f5359。打包提交 d3f6088c3 上复跑全量回归（2026-12-06 08:21–09:14）25 面 23 通过：根 vitest 的两个用例与 governance-budget 面同红，根因是机制预算 8 条复核日 2026-12-05 按 UTC 当天到期（北京时间 12-06 08:00 起生效），逐条复核退役条件均未达成、顺延到 2027-01-05 后两个面复跑通过——governance-budget 1 秒；根 vitest 1344 文件 11555 例全过、15 例跳过、退出码 0（机器 1 分钟负载均值 84，按挂账 N38-16 的在案口径限 4 个工作进程跑，用时 421 秒；此前全并行的一次复跑测试本体同样零失败，但工作进程回报超时报了一条未处理错误，退出码 1）。其余 23 面在 08:21 那轮全过：typecheck 两面、构建、入口包体积预算、qgate 自测、合并不变量、推演门、Python 运行时与团队资产两面、swarm-yuan 注册表、自举门与锁测试（7 面 7 过，锁测试 141 个，1980 秒）、Ycode 类型检查与工程测试（183 文件 1190 例全过，此前在案的 HFS+ 修改时间环境红已由补丁 017 消除）、库表契约、静态检查、依赖审计（studio 7 条、Ycode 32 条，全部在已接受清单内，零新通告）、发布检查、目录检查、两个浏览器走查面、能力验收矩阵。
- **版本**：整体包 1.0.26-overlay；agent teams v0.23.6-team.3（本批进位）；驾驶舱 0.8.39-studio.1 随台账批进位、本版随包；yuan v2.107.2（R157，本批进位）；Ycode 4.0.0 维持。
- **已知问题与未做**：（1）宿主侧三项待收口（规格 `2026-12-06-hermes-agent-local-port-and-team3.md` N39-1 至 N39-3）：导出通道因补丁 741 撞上宿主已提交版而拒出、仓补丁 788 与宿主 dreaming 补丁改写同一创建件致重放冲突、宿主 2026-12-06 01:26 那轮回放后缺 82 个仓侧文件；须宿主管线会话或用户裁决，本批对宿主零写入、网关未重启。（2）两项待裁决：复发报告机制没有调度（N39-4）、Kuna 落后一版（N39-5）。（3）N38 挂账余量（台账在规格 `2026-12-04-release-v1025-pending-batch.md`）：N38-1 余 tar 与 minimatch 两条通告随下次 Ycode 基线换血、宿主已部署的 Ycode 引擎是否重装待定；N38-2 余 21 个文件待裁决；N38-6 注入自愈对缺失的 Ycode 新增文件空转、N38-7 机制预算 2026-11-28 条目重复键，两条待做；N38-8 产品文件明文与密钥轮换待裁决；N38-13 studio 依赖树 cross-spawn 7.0.6 的三条 Windows 通告本次换血后仍在（v0.8.39 的锁文件没有升这个包），继续随上游；N38-14 待上游；N38-15 随下次同步批；N38-16 满载时 vitest 工作进程回报超时，本轮在机器负载均值 191 时又复现一次（测试本体零失败），限 4 个工作进程后退出码 0，根治候选仍是升级 vitest、调大 rpc 超时或全量档固定限并发；N38-19 宿主侧补丁替换待管理员；N38-22 的七天磁盘观察没有做。（4）P112、P115 两项政策仍待用户裁决；Ycode 四条借鉴建议挂卡 P126 至 P128，回看 2027-01-06。（5）依赖截止口径是打包前最后一次探针（2026-12-06 02:10 CST），此后上游再移动的留给下一轮。

# v1.0.25-overlay（2026-12-04）

本版承载 v1.0.24 之后合入主线的全部批次：L035 台账点名刷新批与跟进批（studio v0.8.36 换血、swarm-yuan R153、五条 delta 线吸收）、设计正本复盘重构首轮、宿主单载体收口、yuan-sweep 并行度批、合并档回归修复批、手册与文档刷新批与本轮更新核验（规格见 spec 2026-12-04-release-v1.0.25-overlay）。本地执行 `npm run release:check` 核对版本，再执行 `npm run release:packages` 默认只打整体包；确需本地生成 4+1 全量时显式使用 `--all-modules`。

- **台账点名刷新批 L035**（d5741f1a9→fe06970cf）：hermes-studio v0.8.35→**v0.8.36**（`aa99fd8ca`，4 提交/70 文件）；补丁面 042 版本锚进位、664 zcode Cua 闸门重切两段、**766 四挡语义适配**（上游新增的非 ask app-server 分支不吞四挡：四挡非 yolo 会话留在直连路径，防续接被降成 yolo）；净基线 clean+inject 523/523 零失败幂等二连。驾驶舱载体随之进 0.8.36-studio.1。
- **swarm-yuan R153（技能 v2.106.0）**：7 行升基线（ocr 1.14.8／openspec 2.3.0／codex-security 0.12.1／impeccable 4.13.1／pi 1.8.0／claude-code 2.1.335／gstack v1.106.5.0）；吸收 1 项——`references/security-spec.md` 新增 §2.7「凭据不进命令行参数」（gstack #5006，curl 8.7.1 实测）。
- **swarm-yuan R154 与 R155 查新轮（技能 v2.107.0）**：R154（2026-12-04 00:28）22 行零移动；R155 是发版前补查（同日 08:45），gstack 在其间发布 **v1.107.0.0**（19 提交／295 文件），连同 graphify 0.9.126、claude-mem 17.2.1、impeccable 4.13.2、claude-code 2.1.336 共 5 行进位。吸收 1 项——`references/security-spec.md` 新增 §2.8「临时文件取唯一路径、不落被读仓库」（gstack #5045／#5048），六处脚本由 `$$` 拼路径改为 `mktemp`，守门断言经变异探针验证（改回旧写法即 35 过 1 败）；等效印证 6、记档待定 4、不吸收 9（规格 2026-12-04-swarm-yuan-r155-runtime-refresh，吸收总账 L036）。
- **swarm-yuan R156（打包前第二次补查，技能 v2.107.1）**：R155 读数 2 小时 45 分钟后复测（同日 11:30），又有两行前进——claude-mem **17.2.2**（npm 2026-12-04T02:44Z，16 提交／86 文件）、codex-cli **rust-v0.174.0**（GitHub release 2026-12-04T02:05Z，484 提交），零移动 18 行。吸收 0；与本仓已有做法同向的 5 条只加引用（写入围栏先解析符号链接、只读限制跨续接保留、非交互入口遵守审批、离线档取回即算摘要、源缺席不猜数）；记档待定 2（CI 动作钉提交哈希、第三方包签名验证，吸收总账 P123–P124）；不吸收 27。技能进修订号 v2.107.1——只有基线进位、没有吸收落地的轮次进修订号，先例 v2.100.2。**截止口径**：本次发版以打包前最后一次探针（2026-12-04 11:30）为准，此后到发布之间再移动的留给下一轮（规格 2026-12-04-swarm-yuan-r156-runtime-refresh，吸收总账 L037）。
- **L035 五条 delta 线吸收**（fe5ad3ac8、5874f45df）：裁决 21 吸收／13 等效印证／37 记档／36 不吸收，必吸收 21 项全落地——OpenExecutive 五项进六个团队技能正本（prompt-injection-guard 1.5.0、ccswitch 1.2.0、cybernetics-dual-lens 1.6.0、kanban-crash-recovery 1.2.0→1.3.0、triage-orch、delta-research-dispatch 1.2.0）与 decision-tiers v1.3；pi-harness 五项（权限语义三条→六条、defensive-patterns 第二节、kanban-crash-recovery 1.3.0 归档节）；Sage 四判例进 RSI 规格第八节；x402 五项落宿主 STANDARDS-MATRIX；addyosmani 一项落宿主 skill-frontmatter-batch-editing 1.1.0。**agent teams 扩展版本随之进 v0.23.6-team.2**（profile 内容变化首次随包发布）。
- **团队技能正文与宿主对齐（本批）**：发版核验发现 `team/` 分发副本与宿主已装副本在同一版本号下正文不同。prompt-injection-guard 1.5.0 与 ccswitch-codex-provider-management 1.2.0 改取宿主正文（前者补入 §12「自写句排除出注入检查」与更精确的 §11 判据）；kanban-crash-recovery 在宿主的 v1.2.0 一节之上保留 1.3.0 的第 4–7 条。其余漂移见已知问题第 10 条。
- **L035 跟进批**（c8d6958fc）：五份 delta 报告 303 个锚点全量复核 0 失败；P110（pi 语义 6 的本侧执行层核查）关闭；FACT_SCRIPT_LOC 存量告警清偿。
- **设计正本复盘重构首轮**（121f24659、5ea70dd91）：四路并行复盘约 128 条锚点问题，纠错 31 处事实，头部阅读导航，17 处行号锚点重算；后续拆册与批次流水清理挂账。
- **宿主单载体收口**（1dcd277d3）：`scripts/deploy-agent-runtime.mjs` 缺省写入一律重定向到检出内影子目录，不再直写 `~/.hermes/hermes-agent`（应急直写须显式 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1`）；新增 `--export-host-patch [--write]`，从 git 受控真源生成并洁净室认证单枚宿主覆盖补丁；修复 5 处 v0.23.6 面内运行时缺陷（`tools/calls.py` 的 `UnboundLocalError`、evidence_reducer／obs_recall_tool／agent_roster／approval 导入迁移）。
- **yuan-sweep 并行度**（9cca5a28e）：`skills/swarm-yuan/tests/run-sweep.sh` 锁测试并行度自适应 min(8, CPU 核数)，10 核实测 jobs=8 全量 19.8 分钟、jobs=4 为 43.8 分钟；回归矩阵撤掉该面写死的 `SWEEP_JOBS=2`（v1.0.24 轮该面实测 2628 秒，占超时上限的 73%），让自适应缺省在回归执行器路径上成立（规格 2026-12-04-merge-regression-fixes）。
- **合并档回归修复批**：L035 跟进规格抬头的总账声明订正（守门 C 判悬空）；deploy-agent-runtime 守门的子进程调用加超时（实测子进程在 Node 退出路径死锁会拖停整个 vitest 面）；发版第五轮回归又抓到同一挂死（高负载下约 2% 的进程做完工作后卡在退出路径），测试与注入链里同步起这个脚本的两处改以 `--single-threaded` 起子进程（压测 300 次 0 次挂住），脚本本身的根治挂账 N38-4。
- **手册与文档刷新批**（73250975f，并入本版的合并提交 c2906d8cd）：九份手册与四份入口文档按主干现状刷新。八类过期数字与说法改正（回归矩阵测试面数 16／25／11、研究档案篇数、「最新一轮是 run31」改为 run31 是最新一份完整报告并交代 run32 未出报告、「Harness 工作台」改为界面标题「研发效能」区的 18 个分区、工具执法默认开、单 profile 并发 5 等）；行号锚点逐条按内容核对，六份文档共 80 个引用新增或改写，功能清单的 `vendor/` 行号基准换到 `1dcd277d3`；12-02 之后合入的功能逐项补了使用者说法（跨团队服务链接、场景准入、循环必须配自检、电脑操作现场与效果摘要、实时会话台账、会话摩擦页签、运行证据、推演停止审计、本地操作人、运行时部署通道等）；两份单文件培训稿去掉「·」分隔符；集群设计正本的并发基线改为 8 卡、每 profile 5 张。守卫：读文档的结构测试新增七条（新功能界面用词先在代码里找到、研究档案数与回归矩阵面数等于实数、推演轮次口径、部署默认去向、环境变量行在代码里确有读取、行号锚点不超出文件范围），第一轮的变异探针 29 个全被拦下。并入本版时五份手册有文本冲突，取主干正文并换回本版版本事实；研发指南与完整培训稿的研究档案计数对齐目录实数（并入时 111 篇、R1–R155；R156 后为 112 篇、R1–R156）。规格 2026-12-04-docs-manual-refresh。
- **更新核验（本轮）**：上游三树均为最新发布版（studio v0.8.36／hermes-agent v0.23.6／zcode v4.0.0），不换血；2026-12-04 08:00 复测 hermes-agent 的 releases/latest 仍是 v0.23.6，main 领先 1470 提交、未发版，按 tag 口径不追。宿主覆盖补丁只读认证 41/41 正放与反查通过（08:15 复测），运行时模板比对 206 个文件相同、0 待同步。
- **回归证据**：主干推送前在 834c77392 上跑合并档回归 16 面 16 通过（vitest 面首跑 3 例红的定性与复跑读数见规格 2026-12-04-merge-regression-fixes）；版本进位提交 076c8d2bd 上全量回归 25 面 24 通过——根 vitest 1346 文件 11477 例通过／15 跳过，swarm-yuan 全量 7 面 7 通过（锁测试 141 个，1553 秒；撤掉并行度钉值后比 v1.0.24 轮的 2628 秒少 41%），Ycode 类型检查、库表契约、静态检查与两个浏览器走查面全过；唯一红面是下面第 1 条的环境性存量红。发版前补查提交 b9e0588ae 上复跑全量回归：25 面 24 通过——根 vitest 1346 文件 11477 例通过／15 跳过，swarm-yuan 全量 7 面 7 通过（锁测试 141 个，2117 秒），其余面同前；`dependency-audit` 面首跑报 Ycode 清单外高危 2 条（上游漏洞库当天早晨新发布的 6 条通告，见已知问题第 11 条），六条写进已接受通告清单后该面复跑通过；红面仍是第 1 条。并入手册刷新批后的提交 2a108a2f5 上第三轮全量回归：25 面 24 通过——根 vitest 1346 文件 11484 例通过／15 跳过（比上一轮多 7 例，来自手册刷新批新增的结构测试），swarm-yuan 全量 7 面 7 通过（锁测试 141 个，1797 秒），依赖审计面在已接受清单 40 条下通过，其余面同前；红面仍是第 1 条（这次实测留 k1/k2/k4）。打包前第二次补查（R156）的首个提交 8bcbfb918 上第四轮全量回归：25 面 23 通过——除第 1 条外，`yuan-sweep` 面也红：该提交漏改离线清单的 codex-host 行，被技能自带的「清单与基线对账」锁测试拦下（`test-r118-release-hardening.sh`）；补改后该测试与离线档四个锁测试全过。订正提交 0ddcfbaf0 上第五轮全量回归：25 面 23 通过——`yuan-sweep` 面恢复通过（1596 秒，锁测试 141 个）；除第 1 条外，根 vitest 面 1 例红（`deploy-agent-runtime` 测试的子进程在退出路径挂死，120 秒超时转失败，见已知问题第 5 条），该面随后单独整面复跑一次通过（1346 文件 11484 例通过／15 跳过）。给测试与注入链加 `--single-threaded` 规避后的提交 524fb7d48（本版打包提交）上第六轮全量回归：25 面 23 通过——挂死规避面（`deploy-agent-runtime` 测试）在满载整面里 13 例全过；除第 1 条外，根 vitest 面 1 例红（`kg-quality-gate` 的回滚用例满载下偶发 ENOENT，测后断言扫到已被清理的目录，时序抖动，单面复跑 11484 例全过、单跑 4 次全绿，挂账 N38-5）。
- **版本**：整体包 1.0.25-overlay；agent teams v0.23.6-team.2（本批进位）；驾驶舱 0.8.36-studio.1 随 L035 批进位、本版首次随包发布；yuan v2.107.1（R155、R156，本批进位）；Ycode 4.0.0 维持。
- **已知问题与未做**：（1）全量回归 `yc-test-eng` 一面环境性存量红——Ycode 上游用例 `e2eSharedStageCache.test.ts > 只保留最近几份快照` 依赖目录 mtime 排序，而仓所在外置卷仍是 HFS+（mtime 精度 1 秒），排序退化误删（实测留 k1/k2/k4，期望 k3/k4，与 v1.0.24 轮逐字相同）；补丁化修复另批挂账。（2）宿主网关进程仍是 2026-12-03 14:43 启动的那一代：宿主覆盖补丁已登记并在宿主树验收，但承载它的网关没有重启（涉及用户活体 profile 会话，待确认后集中重启）；weixin 噪声过滤插件同样待重启生效。（3）手册刷新批的核对脚本（行号内容对位、渲染比对）留在临时目录、没有入仓，也没有在并入本版后的树上重跑；并入后做的是读文档的测试 16 份 205 例，加一次锚点位移比对（18 份文档 1158 个行号锚点里，指向本版改过文件的 59 个逐一比对主干与合并树，内容有变化的 6 处都是本版有意改动且行位不变）。（4）两项政策待用户裁决：吸收总账 P112（新依赖发布冷却 5 天）与 P115（x402 exact 拆分登记 EVENTS）。（5）Node 退出路径死锁没有根治：部署脚本 `scripts/deploy-agent-runtime.mjs` 以 `process.exit()` 收尾，Node v24.22.1 在高负载下约 2% 的进程做完工作后卡在退出路径（2026-12-04 下午实测 900 次 17 次）。本版给两处同步调用它的地方加了规避——测试与注入链的子进程以 `--single-threaded` 起（加旗标后 300 次 0 次挂住）；直接在命令行跑这个脚本仍可能挂住，挂住时工作已经做完，可中断后重跑，或用 `node --single-threaded scripts/deploy-agent-runtime.mjs …`。根治挂账 N38-4。（6）`RELEASE-MANIFEST.json` 的 `releaseBatches` 自 v1.0.23 起没有再追加批次条目（最后一条是 v1.0.22）。（7）技术组件台账 🔴🟡 其余行本批没有逐条复测（距 2026-12-03 晚全量复测约 4 小时）。（8）沿 v1.0.24 发版说明的挂账口径、本批未复核：运行时部署面之外的 52 个档位环境快照仍是旧源码。（9）团队集群设计正文只订正了载体链一处（v0.23.6-team.2），没有走完整的同步轮（未新增 gap 条目与改前快照）。（10）`team/` 分发副本与宿主已装副本仍有双向漂移（2026-12-04 逐文件比对：仓 4531 个文件里 856 个内容不同、154 个是仓独有的分发文件）。仓里有而宿主没有：permission-semantics 第 4–6 条与用例四至六、defensive-patterns 第二节、cybernetics-dual-lens 1.6.0、kanban-crash-recovery 1.3.0 第 4–7 条、kanban-worker-crash-triage-orch 补充段。宿主有而仓里没有：27 个档位的 SOUL.md（完成交接契约「三键必在」等）、56 个 creative 技能（上游工具改名）、hindsight 插件副本（宿主 1.2.4、仓 1.0.1）、多份 `_shared` 规则文档。留给专门的同步批处置，宿主落地须用户确认（挂账 N38-2）。（11）Ycode 生产依赖新出现 6 条漏洞通告（2026-12-03 晚至 12-04 晨发布，`vendor/zcode` 基线未动）：高危两条——cross-spawn 7.0.6（Windows 上经 cmd.exe 起进程时的参数注入，工作区级 MCP 服务器配置的参数可达）、dompurify 3.4.17（触发条件在 Ycode 内不成立）；中危三条（dompurify、tar、minimatch）与低危一条（node-forge）。本版只把它们写进已接受通告清单让审计面反映现状，没有修复；升级挂账 N38-1，须优先处理。升级前，Windows 机不要打开带 MCP 服务器声明的不可信工作区。（12）`kg-quality-gate` 的回滚用例在满载 vitest 下偶发时序抖动（测后断言扫到已被清理的目录），单面复跑与单跑均绿，挂账 N38-5。

# v1.0.24-overlay（2026-12-03）

本版承载 v1.0.23 之后合入主线的全部批次：v1.0.23 发版后挂账清偿批（P1-P15）、三篇微信文章吸收 L034 三批、覆盖层模板 v0.23.6 重放、部署冒烟命令表悬空探针、宿主热修移植 827（网关启动恢复队列落盘）、推演方案程序同步与 mx CLI 静默丢输出根治批（规格见 spec 2026-12-03-release-v1.0.24-overlay）。本地执行 `npm run release:check` 核对版本，再执行 `npm run release:packages` 默认只打整体包；确需本地生成 4+1 全量时显式使用 `--all-modules`。

- **挂账清偿批 P1-P15**（a2cec63aa）：P7 weixin 噪声过滤经 `pre_gateway_dispatch` 独立本地插件恢复（正本 `runtime/host-patches/`，生效待网关重启）；P5 离线安装模板 0.23.6 链路收口（模板快照链从宿主活体树动态采集＋`install-windows.ps1` 两处降级根治）；P4 版本守门结构断言 14 例（变异探针 15 处全红）；P8 四张 delta 调研卡派发；P3/P9/P12/P13/P14 核验订正；P11 宿主残留 311 项存档后清理；P6 claude-mem 依赖装齐。
- **L034 三篇吸收**（44a0e3015）：推演 `/stop` 返回只读 audit（停止前后 ps 快照差集找残留子进程，采集失败 `available:false` 不判干净）；PStack 24 条命名词表入技能参考档；Rakazo 上游源码复核订正（触发条件实为六类，其余逐条印证）；派发来源维 `origin` 必填（human/external_text/internal_task；external_text 不得以 yolo 建会话，活跃槽拒外部文本并入）；摩擦候选发现 `GET /api/harness/friction/discover`＋面板「找出可疑会话」按钮（零模型零写盘，分数只置顶不是质量结论）。
- **覆盖层模板 v0.23.6 重放**（78395ad30 主体）：16 个模板三方合并＋3 处宿主态回灌；宿主部署面 33 保留差异逐文件定性，`--apply --force` 收敛部署后预检 0 kept/0 diff complete——`npm run inject` 从此不被部署预检卡。
- **部署冒烟加固＋补丁 827**：部署后冒烟从「import 可导入」下探到网关命令表逐命令 handler 解析，缺一即 failed 整批回滚（2026-12-03 run_busy 旧命令表事故根治：导入成功≠可服务）；补丁 827 宿主热修移植——网关启动恢复队列落盘（已收到的入站消息不因进程死亡丢失），占用 794 退役名额，补丁在册 509=预算上限；全量重放 523/523＋noop 幂等二连。
- **推演方案程序同步**：方案正本运行基面 callout 进位 v0.23.6／v0.8.35、H-1 判解决；新增 §5.20（L034 批吸收与部署冒烟条款四条）；探测组 19 `l034-faces`（sim-launch 只读面＋/stop 拒止负例＋摩擦发现可用性语义＋source 越界负例，2/2 绿）；simharness README 基面同步；操作手册四处锚点重算＋stop-audit/部署冒烟新语义＋摩擦发现只读探针；功能清单 friction 行更新。
- **mx CLI 静默丢输出根治**（合并档回归 sim-gates 9 连败真因）：`scripts/lib/cli-contract.mjs` 新增 `writeOut/writeErr`（writeSync 落 fd，管道慢消费不丢缓冲）接入三处出口；`mx-dup-ratio.mjs`／`mx-mutation-score.mjs` 输出改同步写＋入口判定改 realpath 比对（符号链接检出差形态分歧曾致 main 静默不执行）；修复后 run-gates 全套 379/379。cli-contract 契约测试的 fail() stderr 断言随出口机制改真实子进程验证。
- **守门随批**：白皮书 `kanban_db.py` 证据锚点重算 3712-3761（覆盖层重放致函数位移）；架构棘轮 K19 上限 1072→1073（L034 测试夹具字面量归因随批）；黑话门三处 HARD 改人话。
- **回归证据**：合并树 f92dfdded 上合并档回归 16 面 16 通过（首跑 14/16 的 vitest/sim-gates 两面红随批修复复绿，根 vitest 1346 文件 11486 例通过/15 跳过）；全量回归 25 面 24 通过（唯一红面 `yc-test-eng` 为环境性存量红，见下）；宿主部署预检 0 kept/0 diff complete、部署冒烟命令表探针活体过。
- **版本**：整体包 1.0.24-overlay；agent teams v0.23.6-team.1、驾驶舱 0.8.35-studio.1、yuan v2.105.0 维持（12-02 台账批进位）；Ycode 4.0.0 维持。
- **已知问题与未做**：全量回归 `yc-test-eng` 一面环境性存量红——Ycode 上游用例 `e2eSharedStageCache.test.ts > 只保留最近几份快照` 依赖 15ms 间隔的目录 mtime 排序，而仓所在外置卷为 HFS+（mtime 精度 1 秒），排序退化误删；主检出同红复现，与本版代码无关，补丁化修复另批挂账。网关重启未执行（涉及用户活体 profile 会话，待确认后按清单集中重启）；weixin 噪声过滤插件随网关重启生效；技术组件台账 4 条🔴候选记档未派卡；RedEvoAgent/Dream-RSI 两条调研线仍未复核；运行时部署面之外的 52 个档位环境快照仍是旧源码（沿 v1.0.22 挂账口径）。

# v1.0.23-overlay（2026-12-03）

本版承载 v1.0.22 之后合入主线的全部批次（187 提交）：双底座换血（studio v0.8.35＋hermes-agent v0.23.6）与技术组件台账点名刷新、FDE 交付闭环三批、L032 运行证据与域就绪度两批、L033 会话摩擦知识链、三批吸收轮、白皮书两批，以及其间的治理与文档批次（规格见 spec 2026-12-03-release-v1.0.23-overlay）。本地执行 `npm run release:check` 核对版本，再执行 `npm run release:packages` 默认只打整体包；确需本地生成 4+1 全量时显式使用 `--all-modules`。

- **双底座换血与补丁面**：hermes-studio v0.8.32→**v0.8.35**（`1692c0a1d`，16 提交/164 文件——Agent Manager 分组列表重构、账号登录与订阅配额弹窗、智能体权限模式统一 full_access/ask、MiniMax H3 首帧视频、replay 与原生 Chat 派发隔离无效工具调用参数、历史搜索含归档会话等）；hermes-agent v0.23.5→**v0.23.6**（`a6d60eda2a`，2545 提交/4998 文件，本仓换血史上最大单版差量——tools/ 大族正身迁 `agent/subagents/`、`approval/` 新顶层包并 shim 化旧路径、kanban CLI 深改、run 族接线重构）。补丁面：五簇并行重锚 89 枚＋inject 路由表扩容两枚（`approval/` 包与根层 `completion_contract.py`）＋末段处置 750 共线重锚与 813 改道重锚；**794 退役**——上游把 weixin 平台外移为 official plugin，树内目标消失，vendor 补丁通道不可达外置插件。净基线 clean+inject **522/522 applied 零失败**（studio 390＋agent 118＋zcode 14）幂等二连；入库树对象标识与上游 tag 树双一致。补丁在册 series 509＋zcode 15（611/612 撞号对为在案存量）。Zcode 维持 4.0.0（`a4b44451`）。前期记录的「523/523 零失败」系路由修复后真实通道未重放的不实读数，已订正（spec 2026-12-02-tech-ledger-latest-compat）。
- **FDE 三批**：批一交付闭环与资产证据（场景准入版本化投影、KPI 草稿、跨板覆盖）；批二跨团队服务责任（服务链接事件投影、领域/单元解析、六端点、客户端集成）；批三能力证据与内部自评（公告版 5 域 18 项唯一事实源、四类证据引用服务端重算三态、L5 外部采用交集、治理页面板与深色主题修复）。
- **L032 两批**：批一运行证据闭环（统一证据词表、浏览器走查与服务冒烟接线）；批二域上下文就绪度（三轴指针可达性读模型、REST、治理工作台）。
- **吸收轮**：Agent 管理十条（吸收总账 L029，原文核验与验证证据闭环）；OC AgentSpace 现场/接管三批（L031，CUA 现场/接管、实时会话台账与效果摘要；全量 10757 例绿、接管/效果实物走查过）；千问会话摩擦全链（L033，三门定责与归档路径）；AI Native 组织与 FDE 调研（L030 三批设计）。
- **白皮书两批**：AIStudio 技术白皮书（三份源文档 4018 行整合为 735 行，路演会话四性主线）；白皮书路演网页动图（单文件离线 13 幕 68 步 SVG）。
- **治理与文档**：decision-tiers v1.2（理由冲突消解节）；设计文档对齐审计与复测刷新（吸收 1129-1202 窗口）；12-02 合并推送批的任务卡登记与按字节归还；技术组件台账 41 行点名刷新（4 条🔴候选记档待裁决）＋swarm-yuan R152 十行进位（技能 v2.105.0）＋rea-agents 7.0.0 本机升级；合并档回归修复批（v0.23.6 迁移引用三处、断言适配四处、已接受通告清单 14→32、catalog 快照 zcode-412、N37 立账）。
- **回归证据**：合并树（81377ecff）上合并档回归 **16 面 16 通过**（根 vitest 1336 文件 11415 例通过/14 跳过）；净基线补丁重放 522/522＋noop 幂等二连；runtimeDeploy=complete（演练目标）。版本进位后的全量回归结果记在规格里。
- **版本**：整体包 1.0.23-overlay；agent teams v0.23.6-team.1、驾驶舱 0.8.35-studio.1、yuan v2.105.0 随台账批进位，本版随包发布；Ycode 4.0.0 维持。
- **已知问题与未做**：weixin 平台噪声过滤覆盖随上游外移失效（794 退役后果面；恢复须经插件机制另行接线，未做）。技术组件台账 4 条🔴候选（pi-harness/OpenExecutive/Sage/x402）记档未派卡（未获用户放行）。claude-mem 17.2.0 的 bun 依赖安装超时未清。离线安装模板快照仍按 0.23.3 口径（挂账 N36-1）。npm 通告库漂移批次已按清单机制扩容（ycode 15 条挂 N35-10、studio 3 条挂 N37-1，均随上游基线升级清偿）。RedEvoAgent/Dream-RSI 两条调研线仍未复核；CyberStrikeAI 上游仓持续不可达。

# v1.0.22-overlay（2026-11-29）

本版承载 v1.0.21 之后合入主线的全部批次：两个上游底座升级、看板与网关的 5 份补丁，以及其间的治理、文档与推演程序批次（规格见 spec 2026-11-29-release-v1.0.22-overlay）。本地执行 `npm run release:check` 核对版本，再执行 `npm run release:packages` 默认只打整体包；确需本地生成 4+1 全量时显式使用 `--all-modules`。

- **基线与补丁**：hermes-agent 上游底座由 v0.23.4 升到 v0.23.5（`a428f5344f`，1277 提交、1146 个文件；1 条补丁手解重锚 372）；hermes-studio 上游底座由 v0.8.30 升到 v0.8.32（`f57b784f7`，13 提交、62 个文件，含 v0.8.31；042、146、473、507 四条补丁上下文重锚，零退役）；Ycode 维持 4.0.0。补丁在册由 518 增至 523：`patches/series` 504→509，`zcode-patches/series` 维持 14。运行时依赖 exa-mcp-server 3.4.3→3.5.1。
- **交付版本过期校验（补丁 822）**：交付版本只在送审与完成两个时点记录，两次记录之间改正文、改验收条件措辞或增删附件不会产生新版本；此前照抄旧版本号与校验和的验收报告仍能让改动后的卡片完成，现在被拒绝，拦截码 `delivery_version_stale`。
- **完成交接三支柱归一（补丁 823）**：`kanban_complete` 把别名 `artifacts`、`decision` 映射到 `artifacts_produced`、`decisions`，三个键缺哪个补空列表，补写了什么记在 `metadata.handoff_autofilled`，验收方据此把「原生合规」与「归一后合规」分开计分；工具说明与看板任务提示词同步写明三支柱。本体文件 `ontology.md` 升到 v1.5（2026-11-22 拍板的契约）。
- **建卡默认工作区（补丁 824）**：不指定工作区类型建卡时得到按任务管理的目录，不再强制整仓工作区；工作区内的声明产物按引用登记为附件。同一补丁撤销了此前补丁 814 带入的错误默认值——它会让直接调用建卡得到「工作区型但没有路径」的任务，工人进程起不来。
- **审批存储与派单健康度（补丁 825）**：人工审批存储改为全 profile 共享一份（看板本来就跨 profile 共享，此前同一张有效授权会随派单范围时隐时现）；派单健康面新增 `waiting_decisions`，等人决策的拍不再计入卡死。
- **看门狗高负载容忍（补丁 826）**：宿主 1 分钟负载达到 `loop_watchdog_hostile_load_factor` 倍核数时，循环看门狗的升级最多推迟 `loop_watchdog_hostile_load_deferrals` 次再杀，避免重启进同一个过载宿主形成重启风暴。这一行为此前只存在于运行时模板、没有配置字段和测试，现在改为补丁承载并补齐。
- **治理与文档**：吸收制度合一（吸收总账与跨对象总规程，仓规第 15 条）；德勤 AI 落地方法论吸收（读数不造假、场景准入、单位成本可得率）；执行单元管理框架对齐；LoopForge 第二篇与 Palantir 自我改进架构两篇的吸收；设计文档整合同步与以集群设计正本为参照的完善；九项裁决落地；培训材料与手册刷新；推演程序随 run32 方案同步的多项修复；技术组件台账 2026-11-29 点名刷新与调研卡收口后的七行状态更新；10 张 delta 调研卡收口（必吸收 27 项按落点处置：九个团队技能文本升版、wih 引擎同步上游差量并补守门、命令行契约库密钥后缀脱敏；六个技能正本自宿主回灌）；ModelScope 自 v1.0.21 起每版三件（everything 离线档、整体源码包、校验件）。
- **守门**：新增一条扫真实补丁序列的用例——补丁的 `diff --git` 头两侧必须是真实路径（这类坏头 git 应用时容忍、注入与测试全绿，部署器却会跳过整个补丁触碰面）。
- **回归证据**：版本进位前的合并树（与合并提交 `52a39c25e` 同树）上 npm test **10645 过 / 0 败 / 11 跳过**，合并档回归 **15 面 15 通过**，补丁全量重放 **523/523** 且幂等二连，Python 运行时面 282/282；拼合树补丁测试集 787 过、8 红，红集与换血前逐条相同（在案的跨批存量）。版本进位后的全量回归结果记在规格里。
- **版本**：整体包 1.0.22-overlay；agent teams v0.23.5-team.2；驾驶舱 0.8.32-studio.1 与 yuan v2.104.0 随各自批次进位，本版首次随包发布；Ycode 4.0.0 维持。
- **已知问题与未做**：离线安装模板（`scripts/offline-template/`）内置的 hermes-agent 快照仍按 0.23.3 口径生成，未在 0.23.5 上复验离线安装链（挂账 N36-1）。Ycode 仍有一批依赖通告只能随上游基线升级解决（挂账 N35-10）。Ekko UI v2 批二的三条路径只有单元测试覆盖，未做真实浏览器端到端。本机运行时的部署面已对齐到本版（规格 2026-11-29-host-closeout-v0235）；其余档位的环境快照仍是收口前的源码，刷新方式待定。

# v1.0.21-overlay（2026-11-26）

本版承载 v1.0.20 之后合入主线的全部批次，并完成一轮全功能、非功能与安全回归（规格见 spec 2026-11-26-release-v1.0.21-overlay；此前的复盘与改进见 spec 2026-11-26-full-retro-design-revision-batch）。

本地执行 `npm run release:check` 核对版本，再执行 `npm run release:packages` 默认只打整体包；确需本地生成 4+1 全量时显式使用 `--all-modules`。此长期规则取代 2026-10-28 的 local-only 口径，历史发布条目保留当时事实。

- **基线与补丁**：hermes-agent 上游底座由 v0.23.3 升到 v0.23.4，agent teams 载体随之为 v0.23.4-team.1；hermes-studio 维持 v0.8.30；Ycode 维持 4.0.0（a4b44451）。补丁在册由 510 增至 518：`patches/series` 499→504，`zcode-patches/series` 11→14。
- **Ycode 新增三条补丁**：013 生产依赖安全刷新（严重通告归零）；014 开发依赖安全刷新（通告 77→20）；015 独立服务端接入预装文档工具（读 `ZCODE_PREINSTALLED_TOOLS_BIN_DIR` 并透传给 `createLocalServices`，变量缺省时行为不变）。
- **依赖安全**：依赖漏洞审计进入自动关口（合并档与全量档）；已接受通告清单逐条写明包名、挂账编号与退役条件；新增 CSRF 专项回归 13 例；follow-redirects 以 overrides 钉到 1.16.3（补丁 818、819）。
- **回归治理**：回归矩阵 `config/regression-matrix.json` 成为「有哪些测试面、各在哪个关口跑」的唯一事实源（`npm run regress -- --scope merge|full`），现有 23 个测试面；本版收编首个浏览器走查面 `ide-smoke-walkthrough` 与能力验收矩阵面 `capability-matrix`。CI 新增 `regression-axes.yml`，用同一执行器覆盖推演、Python 与 Ycode 七个测试面。注入的 noop 判定补上路径级哨兵，半还原态不再被当成健康。
- **数字员工批一**：上岗、派单、执行、退出的闭环——身份册可登记运行时绑定、派单门、责任卡签署、离职前置检查与改派核实。独立审查留下的六项缺陷在本版修复。
- **Ekko UI v2 批一与批二**：协议 v2 的表达能力（可计算表达式、新部件、新动作、能力协商），以及界面的持久化与非阻塞生命周期。
- **动作契约**：ekko-studio MCP 其余三个服务的 44 个工具逐个定级并登记。
- **手册**：swarm-yuan 手册进位 v2.103.0 并补独立审查协议一节；培训手册随宿主 v0.23.4 同步。
- **回归证据**：回归矩阵全量档 **23 面 23 通过、0 失败、0 未执行**——版本进位提交 199a18ad1 上首跑，打包提交 806ddd183（即标签所指提交）的独立检出上复跑同过（根 vitest **10291 过 / 0 败 / 11 跳过**，多出的 1 例是 qgate 修复新增用例）（根 vitest **10290 过 / 0 败 / 11 跳过**，1267 个测试文件通过；类型双门、构建与包体积预算、推演门、Python 两面、swarm-yuan 全量、Ycode 四面、依赖审计、发布一致性、配置快照、IDE 走查、能力矩阵等各面全部通过）；依赖审计 studio 1 条、Ycode 12 条全部在已接受清单内、新出现 0。
- **版本**：整体包 1.0.21-overlay、驾驶舱 0.8.30-studio.3；agent teams 本批未动（已在 v0.23.4 换血批进位到 v0.23.4-team.1）；Ycode 4.0.0 与 yuan v2.103.0 维持上一版值。
- **已知问题与未做**：离线安装模板（`scripts/offline-template/`）内置的 hermes-agent 快照仍按 0.23.3 口径生成，未在 0.23.4 上复验离线安装链（挂账 N36-1）。Ycode 仍有一批依赖通告只能随上游基线升级解决（挂账 N35-10），其中 Electron 44.7.0→44.9.1 的升级与桌面端整包验证未做。Ekko UI v2 批二的三条路径（MCP 创建卡片、「提交后新一轮对话」、刷新恢复）只有单元测试覆盖，未做真实浏览器端到端。数字员工批一的 HTTP 预演端点未做真实引擎端到端验证。《前端功能清单》（`docs/manuals/aistudio-feature-inventory.md`）停在 2026-11-24 的盘点，不含数字员工批一与 Ekko UI v2。桌面端安装包（DMG）本版未构建。已立项未开工：Ekko UI v2 批三与批四、数字员工批二与批三、ZCode 4.0 能力吸收 P2（设计插件试用验证）、AGNES 批 1b。

# v1.0.20-overlay（2026-11-24）

本版把 Ycode 的源码基线从 ZCode 3.18.2 升到 4.0.0，并同步宿主协议面与词条快照（规格见 spec 2026-11-23-zcode-400-upgrade-release）。

- **基线换血**：`vendor/zcode` 由 `fec97590` 换到上游 main `a4b44451`（与 tag v4.0.0 是同一提交，2026-11-23 发布）。差量 2209 个文件；3.19.x 从未发布源码，所以这次差量同时包含 3.19.x 与 4.0 的变更。换血后逐文件对账：路径集合 19,355 个全部相同，内容 19,354 个逐字节相同，唯一差异是 `packages/android/gradlew.bat` 的换行符规范化（换血前入库的就是同一形态）。整树替换顺带清掉 2 个混入基线的守门钩子留痕文件。
- **补丁适配**：`zcode-patches` 活跃 11 条全部保留。7 条原样应用，4 条随新基线重做。004（桌面控制回落）接管 4.0 新增的「进程内 broker」哨兵分支，并在创建运行时前剥离 socket 变量；006 的 design 插件版本上下文漂移，重切后语义不变；009（`.claude/skills` 兼容技能根）扩为三文件，配套调整上游新增的技能根测试，补上 4.0 新增的目录监听边界，并补两例用例钉住 fork 行为；011（MCP 参数名消毒）补上 4.0 执行前重建入口时的回译语义。净基线 clean+inject 510/510 零失败，二次注入幂等。四条重做的补丁各做了一次变异探针：去掉 fork 改动后，配套用例必红。
- **宿主协议面**：`custom/server/zcode/vendor/rpc/` 同步到 `a4b44451`，10 个文件里只有 `proxy-channel.ts` 有差量，守门测试由红转绿。会话投影的契约头注补上 4.0 新增的可选字段，并把早已失真的上游行号锚点改准。
- **词条快照**：新增 `docs/superpowers/notes/zcode-400/`（4.0.0，7870 键、110 个命名空间），相对 3.19.1 快照只多 1 个键。
- **引擎验证**：隔离的真引擎（独立端口、独立数据目录）跑通会话导入到回读的闭环，并核实没有写入本机真实数据；CLI `--version` 输出 0.18.0（这是 CLI 工作区自己的版本号，旧基线为 0.17.1）。
- **未做与未验证**：补丁 010 所在桌面包的整体类型检查没有跑成（需要上游全量项目引用构建）；3.19.x 与 4.0 的新特性对本仓的功能级影响没有逐项评估，挂账处理。
- **已知问题（存量，本版未修）**：兼容性自查发现，IDE 的分叉、检查点恢复、权限模式实时切换三类命令，宿主构造的信封缺少引擎要求的基线字段（模式切换的时间戳类型也不对），按引擎的命令校验规则会被拒绝。这一点已用校验函数实测，尚未在真实界面上复现。相关规则在升级前后完全相同，不是本次升级带来的。另有一项待确认：独立引擎对未登记为项目的工作区拒绝建会话，是否影响真实使用流程还需要实测。两项记入挂账台账 `2026-11-24-zcode-400-pending-batch.md`（N34-1、N34-2）。
- **回归证据**：npm test **9905 过 / 0 败 / 12 跳过**（1239 个测试文件通过、7 个跳过，用时 134 秒）；typecheck:harness 零错误；release:check 四模块全绿；纯净树全量重放守门通过。12 条跳过里有 1 条是 kanban 真 CLI 回归测试，当次因可用性探针超时被跳过，单独复跑通过（探针超时贴近 `hermes --version` 冷启动耗时，已记入挂账台账 N34-8）。

# v1.0.19-overlay（2026-11-23）

台账最新版与兼容升级批（spec 2026-11-23-tech-ledger-latest-compat）：hermes-studio 底座 v0.8.28→**v0.8.30**（8a51d1bcf，16 提交/117 文件——approvals/clarifications 投递修复、单聊压缩摘要绑定房间主、插件三方风险提示、TLS 信任前移、Grok reasoning replay 会话亲和、内存上限写审批修复；5 枚补丁适配 042/301/640/757/812，clean+inject 510/510 零失败幂等二连，pristine 与上游逐字节对账含 launch.json 补录）；**Ycode 宿主 RPC 同步公开基线 fec97590**（retryable/profileId 错误字段透传、EventError 订阅结束语义入位；旧 pin 872ad96 清偿，全文件豁免守门废除改确定性比较——旧守门对三处协议漂移失明由 RED 4 项实证）；技术组件台账全量刷新（判级升 🔴 候选 9 条记档、openagentontology 复活回观察、os-taxonomy 正名公开仓、REA 6.10.1/DSH 0.2.2-rc.5 本机对齐 latest）；cockpit 进位 **0.8.30-studio.1**；独立审查 P0 零、P1×1＋P2×6 全清偿（含通知深链 /app/collab/session/:id 重定向落表）。回归证据：npm test **9885/0/11**、typecheck rc=0、release:check 四模块全绿、merge-invariants 通过。zcode 源码基线维持 3.18.2/fec97590（安装版快照 3.19.1 另账，公开源码未发布）。

# v1.0.18-overlay（2026-11-23）

全功能·非功能·安全回归修复批：Ycode 真实会话导入闭环（补丁 002 重写——shared 多源 schema 单一事实源＋importSessionV4 走真实 createSession(importedHistory)＋隔离引擎 listSessions 回读实证；012 Android JDK 主版本校验）；补丁 815 Python 3.14 兼容（re.split maxsplit）＋协程夹具根治（pytest 306/306 零警告）；补丁 816 看板 PATCH title/body 假成功根治（走 kanban edit）；team/shared/profiles.yaml 明文密钥全量 env 化＋无值示例（历史值须账号所有者轮换）＋注册表 10 域 owner 补齐＋orchestrator A2A 补段；Ycode 基线元数据三方一致守门（fec97590）。回归证据：npm test 9879/0、IDE smoke 双绿、隔离引擎导入/鉴权三态/跨 profile 403/并发唯一性活体全绿。

# AIStudio 发布说明

> **全功能回归＋八项根治＋v0.23.3/v0.8.28 双底座线收敛发布轮（2026-11-13~22，chore/release-v1.0.17）** — v1.0.16 后本轮窗口 318 提交，主脉四线：**①双底座换血**（hermes-agent v0.22.7→**v0.23.3**（caafe5389a，2026-11-20 批，state 层大重构 persistence/ 收拢＋485/755 锚迁＋宿主断点续跑 N-1~N-6 全清＋热修移植批三域回植＋补丁 813/814）；hermes-studio v0.8.21→**v0.8.28**（2026-11-19 批，38 补丁重锚＋496/496 重放零失败）；zcode 3.18.0→3.18.2）；**②全功能回归轮**（2026-11-21 十一轴：vitest 9877/0＋typecheck 双绿＋pytest/sim/技能/前后端活体＋安全三态实证＋非功能门；npm test 结构性不含 simharness 实锤入册）；**③回归根治批八项**（F1 dod_contract 门锚定 dispatch env 新架构/F2 jargon 两词/F3 幽灵抽屉 withTimeout 吞 reject 根因双居修复＋smoke 探针窗校正/F4 catalog 3.19.1 基线/F5 台账三条 CI 实证归类/F6 补丁 814 hermes_cli 回移——pytest 拼合树 249→273 全绿/F7 qgate 陈旧门刷新/F8 技能三类门 vendor 盲区根治＋L1 死锁解锁链）；**④产品面**（模型池统一批 cc-switch 直钉＋白名单单一源＋真机 E2E；P1-P4 simharness 串联/场景/采集 REST 化；AI 原生组织批一二三；Agnes 经验试用期与注入归因；scaffold 脚本清理 68 删；全站科技感皮肤收口）。终态：npm test **9878/0**＋sim 41 门+377 例全绿＋pytest **273/273**＋typecheck 0＋ide-smoke 幽灵面双环境稳定。

> **培训材料大系列＋zcode 3.18.0 同步＋CI 平台清偿＋域退役与同窗恢复发布轮（2026-11-11~12，chore/release-v1.0.16）** — v1.0.15 后本轮窗口 127 提交，交付十四面：**①培训材料大系列**（完整培训手册 15 分钟版——全景图逐层分解·五段十三图·零表格 A4 8 页；PPT 演示形态 17 页满屏——双循环＋本体＋七级技术递进→RSI＋2 页结构化看板（生成/守门）＋末尾调研吸收台账（含国内外标准映射）；交互课件通俗化迭代 36——每步默认通俗层（操作/讲解/完成标志/失败处置/留存）；六团队手册与全产品文档随批对齐）；**②zcode 3.18.0 基线同步＋Qwen Code 1.0 吸收**（基线 a9fe401e→b95ebaff 单 sync 提交 5099 文件；随基线获 session-control 12 会话工具/插件 extension host 1.4.0/原生 git worktree 隔离/登录分区凭据 v2；补丁 002/006 锚漂移重生成＋新增 011=MCP inputSchema 参数名消毒＋调用回译（Qwen 对照唯一确凿差距面：失败分类 18>8/压缩三级>两级/流恢复 10>2）；vendor/zcode 转纯 pristine；净基线 10/10 重放、inject 幂等二连、011 单测 9/9）；**③CI 平台差异清偿**（product-tests 平台差异 25 败——路径解析序统一/TZ 钉死/沙箱双后端真断言/ffmpeg 系统依赖/夹具补 statSync；依赖安装顺序修正——先注入后 npm install（patch 017/136 加的 overlay 依赖此前被 CI npm install 洗掉）；产品全量测试进 CI——注入态可复现链；typecheck:harness 迁入 product-tests 链并收口 custom/server 全目录 204 错清零）；**④swarm-yuan 三批**（Linux CI 四安装族测试修复——bash local 语义＋dry-run 排序；branch 门保护分支白名单根治——main 检出恒红误报，PROTECTED_BRANCH_ALLOW 增量传导 FACT_CONF_VARS_CORE 30→31/总量 204→205 五处文档＋测试表＋compendium LC_ALL=C 重灌；sweep 三处登记错位清偿（ops-readonly-guard 计数锁 109→110）＋sweep 失败日志上传 artifact）；**⑤27 域退役→同窗全量恢复**（五信号复核批次退役 27 个零消费域后，用户裁决反转——吸收矩阵域全量恢复（57 文件+2083 行）＋退役判据立法「仅多轮推演确认不用才可删」＋decisions 落痕；终态＝全保留）；**⑥scope 门围栏化**（721 条具体路径并集→34 条作业区围栏＋可选 task-intent——设计复盘「19→848 行范围门失效」根治；存量三条具体路径清退）；**⑦fail-flag 假红族治理**（存量假红族移 bak-20261112-retro3＋ENFORCE 临时关闭决策落痕；decisions 行字段对齐 schema kind→type）；**⑧推演阶段快照与恢复**（闸过键打快照，事故只重跑一个阶段——长推演迭代效率面）；**⑨能力验收矩阵进发布门**（capability-matrix --check --write 接入 release:preflight，声明与证据不符即拦＋机制预算首配对退役——治理通胀 D3 对策落地）；**⑩expdual TTSE 双轨经验台账**（FACT/TIP 分离＋归因/退役/矛盾合成/归纳引擎，注入默认关）；**⑪768 补丁**（lock 根依赖清单——overlay 依赖对账一致，npm ci 对注入态恢复可用）；**⑫运行态台账退出 git**（gate-audit/deny/trace/merge-invariants 运行态不入库）；**⑬frame-verify 0tasks 判空收窄三粒度**（整板空/泳道占位/阶段条计数，run29 补拍 5tasks 实锤误伤根治＋六判例守门）；**⑭发布门与治理工件随批**（spec 变基冲突标记清偿两处、机械索引随批重建、设计文档索引对齐）。**版本**：cockpit 0.8.20-studio.2 → **0.8.20-studio.3**（域退役与同窗恢复（终态全保留）＋scope 围栏化＋typecheck 收口＋能力验收矩阵＋CI 链等 custom/simharness/scripts/patches 实质变更，声明前进、包不重发）/ agent-teams v0.23.1-team.2 → **v0.23.1-team.3**（补丁 768 lock 根依赖＋team/shared 技术组件台账随 zcode 3.18.0 进位；runtime 零变更）/ ycode **3.18.0**（基线同步随 7cd41e066 已进位，本轮声明；活跃补丁 9→10 随 011）/ yuan-skill v2.100.3 → **v2.100.4**（Linux 四安装族＋branch 门白名单＋sweep 登记错位清偿＋计数锁传导＋生成物事实层 P2-12a/12b；门禁 59 不变；模块包均不重发）；整体包 **1.0.16-overlay**。**产物**：GitHub Release v1.0.16-overlay 三资产＝full 源码包＋swarm-yuan everything 离线档＋SHA256SUMS（两包口径立法不变：只发 full＋yuan everything）；**ModelScope 随轮双件发布**（aistudio/ full 包＋swarm-yuan/ everything 档＋SHA256SUMS-v1.0.16-overlay.txt，旧版本保留，与仓内 ZCode Windows 配置包并存）。

> **v0.23.1 换血＋执行内核 P0b/P1＋统一身份聊天＋技能存储合一＋培训课件 14 幕发布轮（2026-11-09~11，chore/release-v1.0.15）** — v1.0.14 后本轮窗口 82 提交，交付十一面：**①vendor agent v0.23.1 换血**（基线 v0.23.0→v0.23.1＝3b4215785，2604 提交/2781 文件史上最大单版差量；agent 面 91/91 direct 重锚（612/722 两枚手解、741/750 级联假阳性归因解除）；runtime 12 交集件重灌；合入收口实录三新坑定谳——pre-commit merge 误伤 pristine 基线面显式提交清偿/台账漏入补齐/投影块 121↔122 摇摆归位真值；载体链进位 v0.23.1-team.1）；**②台账刷新批**（hermes-studio 基线 v0.8.17→v0.8.20 三 tag 连发 10 提交，5 枚失配补丁重锚 clean+inject 461 零告警；swarm-yuan R144 六行进位＋diagram-design v2.6.148 物化＋yuan v2.100.2；技术台账点名 32 点位；cockpit 0.8.20-studio.1）；**③执行内核统一 P0b/P0b-2/P1**（补丁 763=Hermes 守卫终态统一写账（人工/免审/拒绝同 schema、嵌套去重、fail-soft）；765=编码任务启动成功门免审记录（IDE/群聊/工作流唯一合成点）；766=启动参数四挡贯通（zcode --mode 优先、DSH 布尔推导、run-manager 类型）＋四挡判定器 mode-policy（build 只读放行/guarded 高风险待审/plan 只读拒绝/yolo 免审、未知档 fail-closed=ask）＋13 家×十面承接清单；终审 C1-C4/I1-I2/I4 修复通道（DSH 四级路径/档位取值源改会话档/真实 pending））；**④统一身份聊天批1+2**（批1 identities 混入 roster 绑定 matrix 身份＋@local:server 账号级 DM；批2=Matrix 远程身份并入画布——roster 身份源＋M·AI/M·人 徽章＋凭据链双回落＋synapse 实弹 DM 全闭环（identity-chat.test 14/14）＋element-web 内容级验收挂账清偿）；**⑤ekko/hermes 技能存储合一**（补丁 760-764：ekko 读写直指 hermes profile 树、22 内置技能收编 studio-skills 共享根走 external_dirs 只读挂载、ekko 备份外移 skill-sidecar、dist/ekko-skills 52 份逐 profile 拷贝下线、v3 marker 幂等迁移器）；**⑥记忆统一批 M0+M1**（Hindsight 唯一 provider 立法——team 30/30 既成部署态防回退＋SIM 42/42 同配；M1 四源库实测 0 行空集收口 MD8，迁移脚本不建）；**⑦IDE 工具面板收窄**（TOOL_DEFS 9→2 只留 zcode＋DeepSeek Harness（用户令），退役 key 收 400，terminal-zcode 保留；工具启动带入任务工作区 useIdeWorkspace）；**⑧zcode 010 补丁**（桌面 open-file→工作区会话——darwin open-file 并入 startupOpenWorkspaceRequest＋ready 后直投 handleOpenWorkspacePath；Windows APP 启动贯通 %LOCALAPPDATA% 直启＋回落链；activePatchCount 8→9）；**⑨全页面走查轮＋交互级排查轮**（158 站×300 判定点三轮走查唯一产品缺陷=executioncontract import.meta TS1343 炸 serve（__dirname 双运行时口径根治）＋14 环境态定性；交互级三层证据面——看板 API 16/16＋UI 6/6、变更治理 20/20、eval 10/10、本体 CRUD/收件箱 decide 浏览器级闭环）；**⑩治理工件 docMeta 引用隔离修复**（治理仓默认分支 master 时 origin/main reject 炸掉已命中 HEAD 结果→exists:false 真缺陷根治——单 ref catch 隔离＋GET /doc 回退 HEAD，8/8 回归）；**⑪v1.0.14 培训课件与相关文档刷新**（14 幕课件工作台改版——四阶段 run28 复核工作包、交接 DAG＋证据注册表驱动、四类图解实时生成、打印 14 页 A4 教案 print-dense 降密档；新增 run28 案例页＋swarm-yuan 独立技术说明页；六团队手册/功能清单/运维参考/Windows 模板统一对齐；路由生成器补两页 123 routes=82 pages+41 redirects；浏览器双视口 160 步 1938 断言零失败、PDF 视觉验收三轮通过）。**版本**：cockpit 0.8.20-studio.1 → **0.8.20-studio.2**（identity-chat/executioncontract/skill-store/IDE 收窄等 custom 23 文件＋patches 17 文件实质变更，声明前进、包不重发）/ agent-teams v0.23.1-team.1 → **v0.23.1-team.2**（补丁 763-766＋runtime 技能存储 13 文件＋acp-client P0b 审批账本）/ ycode **3.17.2**（基线不动；活跃补丁 8→9 随 010 已同步）/ yuan-skill v2.100.2 → **v2.100.3**（技能根统一 ~/.agents/skills＋门禁计数注释修正；模块包均不重发）；整体包 **1.0.15-overlay**。**产物**：GitHub Release v1.0.15-overlay 三资产＝full 源码包＋swarm-yuan everything 离线档＋SHA256SUMS（两包口径立法不变：只发 full＋yuan everything）；**ModelScope 随轮双件发布**（aistudio/ full 包＋swarm-yuan/ everything 档＋SHA256SUMS-v1.0.15-overlay.txt，与仓内 ZCode Windows 配置包并存）。

> **run28 全流程推演收官＋security 存量治理三口＋run28 复盘根治批＋EvoTeam 吸收批发布轮（2026-11-07~08，chore/release-v1.0.14）** — v1.0.13 后本轮窗口 53 提交/41 文件（+2,158/−72），交付五面：**①run28 全流程推演轮收官**（14.5h 六闸全过：启动三修——预检 providers 第三态/清偿门真首轮回归分层/帧位守门＋jargon 六处；烧机四轮——repo 帧 local 同语句引用 unbound（bash3.2 词展开先于赋值）/prelaunch dist 判据 BSD grep→rg（0.8.17 批 22MB 单行产物致 grep 长行失明）/豁免 merge 自动台账恒红死循环；G2 复位签名盲区三对策破闸＋G4 JWT 无 profiles 授权缺口限定窗口键手术＋O7 总监派发权 92% 哑火定谳；审计环 11 轮剥洋葱收敛；N28 挂账族五件全清——G2 复位签名卡面/metrics 锚校验/principal enrich（JWT 无 profiles 按 username 回退）/OP_STEPS 并档/「落档」词表分裂；帧独立审计 14 帧 md5 全唯一＋ide_done 深链报错帧/DISP 假引用 repo-shots 两类新发现入账）；**②security 存量治理三口**（SQL 标识符白名单化——persistence assertIdent 形状守卫＋userperms 显式三分支消插值＋workbench store load/wipe/insert 三处守卫，SQL 族 fail 清零＋SECURITY_SQL_EXCLUDE 登记制；DENY 卫生批——真凭证脱敏×2＋gitleaks allowlist 登记制＋deps 基线补刷；SCAN_DIRS 真值化首扫暴露 66 条其他族存量误报（token 字面量撞硬编码密钥正则海/语料 eval 词面/扫描器自引用）挂账分批＋GATE_ENFORCE_DENY 三次收窄定谳——security 摘除白名单移交活跃会话根治，恢复条件=门绿回挂）；**③run28 复盘根治批 A/B**（R18 载荷契约单一校验源＋审计单遍收敛治本＋交付读数契约双端点；note() 双写恢复 scenario.log 证据链＋机制面五小修——N29 系台账）；**④EvoTeam 吸收批＋收尾批**（团队库 team-library/交接规则 handoff-rules/经验作用域/跨模型 provenance 落 team/shared 两件；收尾批——lessons 保留面登记（generate-skill.sh PROJECT_SPECIFIC_FILES 只读保留 case）＋test-lessons-preserve.sh 夹具守门（create→手改→upgrade 字节级保留）＋P5 可观测面（dispatch-ledger 可选 handoffRule 字段＋column-dispatch 结果面 handoffRules）＋D8 定谳（--upgrade 重写 lessons 行之忧实测证伪——RESUME=1 整体跳过 SKILL.md））；**⑤帧判据与审计口径修正**（帧空白态判据粒度——整板空看 0tasks 计数器、泳道占位词禁入；帧核验报错态判据 ERROR_MARKERS；附录 A 转义管道守门）。**版本**：cockpit 0.8.17-studio.1 → **0.8.17-studio.2**（custom/server userperms/workbench/security 服务端面实质变更，声明前进、包不重发）/ agent-teams v0.23.0-team.1 → **v0.23.0-team.2**（team/shared 团队库＋交接规则两件实质新增）/ ycode **3.17.2**（zcode-patches 零变更不动）/ yuan-skill v2.100.0 → **v2.100.1**（lessons 保留面＋夹具守门＋D8 定谳；模块包均不重发）；整体包 **1.0.14-overlay**。**产物**：GitHub Release v1.0.14-overlay 三资产＝full 源码包＋swarm-yuan everything 离线档＋SHA256SUMS（两包口径立法不变：只发 full＋yuan everything）；**ModelScope 随轮双件发布**（用户令：aistudio/ full 包＋swarm-yuan/ everything 档按版本目录＋SHA256SUMS-v<版本>.txt，旧版本保留）。

> **微信三篇＋AI Native 五篇＋run27 全链＋平台重写 P1＋studio v0.8.17 换血＋swarm-yuan R143 发布轮（2026-11-06~07，chore/release-v1.0.13）** — v1.0.12 后本轮窗口 215 提交/1000+ 文件，交付八面：**①微信三篇调研 A/B/C 批全落地**（A：AI-Friendly CLI 契约正本 config/cli-contract.json＋三语言镜像＋退出码 GAP=4 根治 G4 fail-open＋错误信封 category-reason-remediation＋静态棘轮 67 项只减不增；B：决策回执层——判词回执 gate-verdicts.jsonl 幂等键含 verdict（改判=新行）、HumanGate 批准前复核 409、自派发独立台账不入代偿账；C：评测黄金集 golden-set.ts 30 例＋golden=true 强制 10/10/10＋judgeFingerprint 冻结＋规模披露；D：判词可用性分型与弃权回执——gov_lc_verdict 四段 availability 分型（前三段零变化）、空判词+unavailable 落 abstained 幂等回执行，随发版批收编——原会话已落工作区未提交）；**②AI Native 工程体系五篇吸收批九件**（spec 保真度门 fuzzy-words 双表/十七终止码/三死法 file_edit_thrash＋Plan TTL＋PR 上限/harness-doctor 八项/CI 治理门（根 package.json 零依赖）/墙钟补丁 753 默认 200s/delta 归档 registry/上下文开销比 token 真值/AI Native 评分卡 partial 口径）；**③run27 全流程收口与根治链**（SIM 42 profile 直连 LLM 通道脱离 cc-switch＋G4 楔子手术；全面复盘四类结构缺陷根治——清偿门 fail-open→fail-closed、帧与硬闸问题单去重 343→90、报告三修（摘要帧分级/记账率+修复率双指标/净额双行）；设计优化 O1-O6 用户裁决 94 笔豁免 waive-open＋拍后即验（零变化帧 .invalid 隔离）＋17 弱承载步重分类＋指标留档 jsonl；帧采集准确性根治——双帧伪模型退役＋EFFECTIVE_ACTION 解析修复＋run27 19 对零变化帧隔离；采集程序降级守卫有限重试）；**④平台重写 P1 批二（Task 6-10）**（scripts/platform/ 五域新结构：统一根解析/资源清单/产物身份/release:gate 发布门/docs:sync 验收＋机制预算实测抬位 134/52 如实登记）；**⑤cognition 复盘 P0 落地**（上游根解析单一事实源 resolveUpstreamRoots（env＞vendor＞兄弟 upstream，删 4 处内联副本＋build-dmg 必坏回落）/inject --check 全链干跑（series 串联单流＋前缀二分定位，纯净基线 459 条全绿）/governance-lint 退役机检三判定/FeatureDisabledView 开关语义诚实标注；零新增机制）；**⑥培训手册 v1.0.12 刷新＋ModelScope 通道恢复落账**；**⑦hermes-studio 基线 v1.0.9→v0.8.17 换血**（2026-11-07，8 退役+7 剥段+8 重锚、inject 461 全绿；组件/调研栈版本更新批——npm 30 包＋superpowers 7.0.2；cockpit 载体随底座进位 0.8.17-studio.1 扩展序归 1）；**⑧swarm-yuan R143 运行时刷新＋吸收＋JVM 全栈回归**（2026-11-07，基线 18/22 行移动历轮最高：claude-code 2.1.319 安全大版本/codex 0.167.0/ruflo 3.72.2/gstack v1.96.0.0/dsh 0.2.2-rc.1 等；物化两档 mattpocock v1.3.2+diagram 2.6.142；吸收三档=验证只认真实退出码/判级以结构化字段为准/拒绝优于提示；trade-forge 十框架全栈回归=全新生成+任务 A order-edit 全链 56/56+29/29+门禁 fail 0+任务 B 诊断回路双注入三层咬合；实抓 R143-D1 决策账本 schema 检查 grandfathering 根治+六断言锁）。**版本**：cockpit 1.0.9-studio.12 → **0.8.17-studio.1**（vendor studio v0.8.17 换血扩展序归 1，custom 225 文件＋25,194 行＋simharness 44 文件＋scripts 68 文件实质变更，声明前进、包不重发）/ agent-teams v0.22.7-team.2 → **v0.23.0-team.1**（runtime runaway_guard 颤振信号 T3 六死法＋clef 启动脚本实质变更；**vendor hermes-agent v0.23.0 换血同窗并入**——基线 v0.22.7→v0.23.0、agent 面 91→90 补丁（742 退役）、6 补丁重生成，换血批与 seam 修复同窗合入，tag 终态以合入态为准）/ ycode **3.17.2**（zcode-patches 零变更不动）/ yuan-skill v2.99.2 → **v2.100.0**（R143 刷新+吸收+回归+D1 根治；模块包均不重发）；整体包 **1.0.13-overlay**。**产物**：GitHub Release v1.0.13-overlay 三资产＝full 源码包＋swarm-yuan everything 离线档＋SHA256SUMS（两包口径立法：只发 full＋yuan everything，增量补丁包为 v1.0.12 用户特令件不自动延续）；ModelScope 本轮不传（用户未令，通道恢复口径以 v1.0.12 落账为准待后续令）。

> **vivo Harness 吸收 W1-W4＋增量补丁通道发布轮（2026-11-05，chore/release-v1.0.12）** — v1.0.11 后本轮窗口 25 提交/94 文件（+4,536/−145），交付五面：**①W1 工具契约真执法**（contractGuardHook 接入 patch 565 执行瀑布——入参 schema 拒绝 fail-closed/别名拒绝/幂等短路 ok:true 回放/统一错误信封 code 机器可读/审计关联 errorCode 可聚合/图终态对账；执法器故障 fail-soft）；**②W2 结果协议统一与审批口径收口**（ResultEnvelope v1＋确定性校验器（claim 必带证据、high/critical 必带 nextActions）；task.receipt 漂移根治（serializeReceipt 唯一序列化点＋往返断言守门）；审批 session 规则 24h 过期（存量无期限规则装载补期）；执法批单禁自批）；**③W3 执行观测贯通＋验收 DSL＋任务卡七项＋任务模型读投影**（ExecutionRecord v2 关联字段（traceId/stepId/审批 id，v1 兼容）；/api/harness/execution-join 四源归并单源缺席 available:false；eval 断言族 forbidden_tools/json_path/result_schema/side_effects_max＋六类故障样本；spec 任务卡七项机检 SPEC_TASKCARD_ENFORCE（基线只许减棘轮）；taskmodel v1 只读投影）；**④W4 未做项收口五件＋推演十四组**（patch 565 {replace} 判决/补丁 750 input_manifest 输入冻结（body sha256＋附件清单）/traceId 兜底关联/故障样本 eval 通道/三端点活体走查修快道板库第三态）；**⑤生产链交互级全量走查与类型门解封**（五脚本 WALK_BASE 可移植化＋看板写路径专项 8653 八脚本全绿；teardown 钩子 () => any 双通修解封 build:full 类型门；frame-expect 连字符键归一根治驱动 source 127 起跑即死）。**版本**：cockpit 1.0.9-studio.10 → **1.0.9-studio.11**（custom 52 文件＋3,025 行实质变更，声明前进、包不重发）/ agent-teams v0.22.7-team.1 → **v0.22.7-team.2**（runtime kanban_db input_manifest W4 实质变更）/ ycode **3.17.2**（零变更不动）/ yuan-skill v2.99.1 → **v2.99.2**（任务卡七项机检；模块包均不重发）；整体包 **1.0.12-overlay**。**产物**：GitHub Release v1.0.12-overlay 四资产＝full 源码包＋swarm-yuan everything 离线档＋SHA256SUMS＋**增量补丁包 `aistudio-incremental-1.0.10-to-1.0.12-overlay.patch.gz`**（首件，用户令「增量打包 v1.0.10 之后构建物补丁」——git binary patch 形态，`git apply --binary --check` 自验，v1.0.10 源码包根目录应用即升至 1.0.12）；**ModelScope 已恢复上传**（用户 2026-11-05 令「上传ModelScope吧」：aistudio/ full 包＋仓根 everything 档＋SHA256SUMS-v1.0.12-overlay.txt 三件，LFS 通道；用户 11-03 清退落账为前置提交 2279a12；云端对账＝尺寸逐字节＋SUMS 下载回验＋LFS batch 全持有）。

> **vendor v0.22.7 换血＋AgentTeams 批一~四＋Windows 回归 P1 发布轮（2026-11-04，chore/release-v1.0.11）** — v1.0.10 后本轮窗口 122 提交/4,900+ 文件，交付十面：**①vendor hermes-agent 两级换血 v0.22.5→v0.22.7**（v0.22.6 3482 提交/4316 文件→v0.22.7；agent 面 17+3 枚补丁重生成＋runtime 覆盖层 16 件重灌＋optional-mcps 部署链补位＋B1 双树漂移债清偿；载体链全链进位 v0.22.7-team.1）；**②AgentTeams 吸收批一~四**（项目一级状态机/暂停拦派单/改派通知＋执行记录面 735/736＋项目拓扑投影 nodes/edges/mermaid＋技能 ZIP 导出与导入三道限 737/738＋挂账 N01-N03 清偿含权限变更审计 740）；**③IDE/驾驶舱缺陷批**（composer 弹层三缺陷＋IDE 四缺陷 734＋评审面板可折叠根治消息区挤压＋模型清单锚定按钮＋三壳表单控件正文色基线——深色主题隐形字根治）；**④run26 复盘根治与烧机**（复评触发归驱动/失联唤醒/采集步内核验/PART1 自动草稿/告警分流 730＋偏差步实物补录＋采集面逐位校正＋台账 N02-N13 清账 33/33＋烧机收据三修复）；**⑤推演工装刷新两轮**（方案 §5.11 七组+十三组新能力验证面＋端点探测驱动接线 run-gates 274/274＋探测并发编排有界池）；**⑥主动式 AI/交接质量吸收批**（四门化介入治理＋校准化介入＋断点适配器＋四性四格＋确定性验收断言＋交接质量账本＋Harmony 多目标演化＋组件库 PluginRSI＋MASS/DeerFlow 源码级精读＋pstack 技能全量吸收门禁 56→59）；**⑦Windows 离线回归 P1 修复批**（files 403 显式提示 747＋三外部端点 6s 超时+失败负缓存 744-746/749＋locked-ips 权限说明 748＋petdex 路由门＋回归 expected 口径固化；补丁撞号让号 743-748→744-749）；**⑧userenv 挂载清偿（743）**＋env-store 类型谓词＋typecheck 四域入单；**⑨培训手册全量批**（六手册+主手册分层重排 18 文件 4156 行＋A4 课件布局均衡修正）；**⑩机制治理与回归工装**（工作规则 12 多会话 merge 冲突属主解＋发布资产口径立法与打包面收窄落地＋r26 回归工装清偿四脚本断言面对齐/特性门关闭态/双用户并发协同/生产构建走查三未做项）。**版本**：cockpit 1.0.9-studio.9 → **1.0.9-studio.10**（custom/simharness/patches 大批实质变更，声明前进、包不重发）/ agent-teams **v0.22.7-team.1**（换血轮已进位）/ ycode **3.17.2** / yuan-skill **v2.99.1**（模块包均不重发）；整体包 **1.0.11-overlay**。**验证**：全量 vitest 发布点实测 1044 文件/7,720 用例（11 skip）——版本载体守门 2 组进位完成后复跑 16/16 绿；identity-chat 4＋storage 4 经 stash 排除本轮改动在干净 HEAD 复现同败＝基线既有态（本机网关/文件系统态，与本轮变更零交集），如实登记不阻塞；`release:check` 四模块对账全绿；A.1 登记 535→537 三处一致。**产物**：GitHub Release v1.0.11-overlay 三资产＝full 源码包＋swarm-yuan everything 离线档＋SHA256SUMS；**ModelScope 本轮不传**（通道现状＝用户 11-03 已清退 tupang/ollama 仓 aistudio/ 资产改作 zctx 分发，沿 v1.0.7 先例通道暂停待后续令，双通道口径待用户重裁）。

> **run26 挂账清偿＋采集呈现根治发布轮（2026-11-03，chore/release-v1.0.10）** — v1.0.9 后本轮交付：**①run26 挂账 N10-N13 全清**（18b 接线：prelaunch ㉜ 双通道探针＋驱动 devimpl 段 fail-soft 核验＋守门 2 断言）；**②小程序首帧空白页根治**（用户实看反馈——运行副本重建为仓内正本＋appid/bffBaseUrl 注入＋mock BFF 渠道＋等渲染截帧 R1 三要素 businessLogicRan=true）；**③方案 HTML 自包含渲染器**（用户「裸文本」反馈根治：内联 CSS＋mermaid SVG 预渲染内联＋目录，零外部依赖）＋竖屏帧 1/4 排版。**资产口径（用户令）**：本轮只发 full 整体包＋yuan everything 离线档两包，其余模块包保留 v1.0.9 现行版。cockpit 版本声明前进 1.0.9-studio.8→studio.9（simharness 7 文件实质变更，包不重发）。验证：全量 vitest **7293 passed / 0 failed / 11 skipped**（1005 文件）；`release:check` 四模块对账全绿。


> **run25 全流程推演收官＋复盘根治＋机制治理发布轮（2026-11-03，chore/release-v1.0.9）** — v1.0.8 后本轮聚合三类交付：**①run25 推演收官（11 小时 04 分，六闸全过、完整交付）**——7 个 DEV 分支 30+ 提交、测试证据 476 用例留存、G5 一轮过、发布门 approved→released，报告双正本 803KB/837KB；**②机制治理批（五件）**——机制地图（6 层恢复/3 横切面/互扰图/改动落点指引）、烧机测试制度（`mx-burn-test.sh`＋prelaunch ㉛）、闸门耗时台账（`mx-gate-timing.sh`）、判定纯函数化＋行为测试 17 项、恢复层让位 v1（supervisor 让位窗口，掐断重启→熔断→误催的循环）；**③run25 复盘根治 12 项**——步 9 采集位补齐/步 26 采集时机前移/r18 映射 2 键/监督器空指纹不判死/六闸 delivery 事件补齐/审计 R8·A3a 取数锚定终态表/代批刷单收敛/`_dep_txt` fail-soft/PART1 注册/方案路径悬空 4 处修正/方案 §5.10 七条纪律/4 条结构性行为断言。挂账项台账化到 `specs/2026-11-03-run26-pending-batch.md`（N01-N09；429 按用户裁定不处置，现有五层兜底实测消化 56 次零死锁）。


> **AI Native 测试方法论吸收＋v1.0.9 底座升级＋离线包收敛发布轮（2026-11-02，chore/release-v1.0.8）** — v1.0.7 后 59 提交/196 文件（cockpit 146（含 vendor/hermes-studio 基线换血 100）：custom/patches/simharness/scripts/config；agent-teams 4；ycode 0 / yuan-skill 10）＋vendor/hermes-studio 基线换血 100 文件升版发布（spec 正本：specs/2026-11-02-release-v1.0.8-overlay.md）。**①MTSC2026 AI Native 测试方法论吸收批 A-F**：批 A 测试稳定性 DSL 三件套（`scripts/regression/dsl.mjs` waitFor/Teardown/pick 零依赖，存量 967 测试零改动）；批 B 失败根因六类分类器（taxonomy 正本＋failure-detector 规则表，优先级 ENV>TIMEOUT>PRODUCT>SCRIPT>FLOW）；批 C MAET 四路径完备门（spec 模板 §19.2 路径类型列 M/A/E/T，Termination 缺位补齐）；批 D 四层知识检索协议（L1 relations 边集→L2 索引→L3 语义→L4 vendor/台账，由近及远命中即止）；批 E 技能产出 Grader 环（skill-grader.ts S0 机械四判＋S1 反偏置 rubric 四维＋基线 delta 对比＋POST /skill-grade，17 例）；批 F 受控动词表（glossary 查询/验证/构造/等待/清理/断言六动词＋守门扩态）。**②vendor/hermes-studio 底座 v0.8.0→v1.0.9**（上游 2026-11-01 tag）：pristine 换血＋补丁 023/042/718 重放适配＋agent「80 补丁存量债」证伪（真 pristine 80/80 全绿，此前 WARN=重跑伪象）＋B 构建落地（webapp 170M version=1.12.33）＋elementWebAvailable:true 走查补验。**③Eval Studio 技能评估面板**：第八页签 SkillGradePanel（S0 四判/S1 四维/基线 delta 分层呈现＋CONDITIONAL 黄标语义），组件测试 6 例＋活体走查 5/5。**④离线安装包 D14-D17 收敛四批**：~/.zcode 配置面全量（AGENTS/CLAUDE 脱敏正本＋85 技能解引用＋扫描白名单三层 fail-closed）＋三方源码块 thirdparty-src（src-pins 钉版）＋剔 mac 编译产物＋插件缓存每插件只取最新版（数值比较防字典序 1.9>1.10 误判），终版 534MB。**⑤载体对账清偿**：cockpit 底座对齐＋yuan CHANGELOG 真源追平，release:check 三存量红清零。**⑥设计文档批**：1031-1102 窗口复盘＋产品能力消费面入册＋hack 团队三源融合＋方案×程序同步（G2 五项/uat_conditional/账号供给/门禁口径）。**⑦run25 前置工具链加固**（7b64f31，spec=specs/2026-11-02-run25-prelaunch-tooling-hardening.md）：mx-clean 分支清理面改「除 main 全清」（tag 保全纪律不变）＋中央 bare HEAD 立正（mx-setup 全量建区「空 master 坏基线」根治）＋ensure_studio_up 显式携带 PIPELINE_TRIGGER/PARALLEL_REVIEW（mx-setup 先行拉起占位致 mx-up 带旗标启动 EADDRINUSE、run24 低利用率构成性原因面）＋prelaunch ㉒ 断言正身 stage-attribution.ts——run25 实跑前置全绿 34/34。**版本**：cockpit 0.8.0-studio.5 → **1.0.9-studio.7**（底座对齐 v1.0.9，序全局递增不因底座更换重置；studio.6→studio.7＝⑦工具链批进位）/ agent-teams v0.22.5-team.7 → **v0.22.5-team.8** / yuan-skill v2.98.2 → **v2.98.5** / ycode 3.17.1（零变更照发）；整体包 **1.0.8-overlay**（新 tag；fullPackage.tag 随批修正 v1.0.6 滞留漏账）。**验证**：`release:check` 四模块对账全绿；全量 vitest 发布点实测 **7276 passed / 0 failed / 11 skipped**（997 文件）。**产物**：GitHub Release v1.0.8-overlay（Latest）7 资产＝4+1 源码包＋SHA256SUMS＋swarm-yuan 离线包 everything 档（回下载对账）；**ModelScope 通道恢复源码档**（用户本轮令「所有源码（不包括构建物），也上传 github 和 modelscope」：aistudio/ 4+1 源码包＋SHA256SUMS（LFS），不含构建物——swarm-yuan 离线 zip 不入；v1.0.7「不传」口径被本轮令取代，旧版本保留）。
> **run24 根治＋全功能回归＋离线安装包发布轮（2026-11-02，chore/release-v1.0.7）** — v1.0.6 后 16 提交/74 文件（cockpit 48：custom/patches/simharness/scripts/config；agent-teams 1（runtime 723 诊断段副本同步）；ycode 0 / yuan-skill 0 零变更照发）升版发布（spec 正本：specs/2026-11-02-release-v1.0.7-overlay.md）。**①run24 复盘根治批**（318be4d5）：问题谱系四层归因（137 单/31 键）＋驱动六件（DM 直达后备/复测预启动/early-start/依赖看护/origin 立法＋⑩d/G5 风暴去重）＋产品四件（补丁 723 dispatcher 拒绝原因聚合）＋方案纪律 90-95＋报告模板三张。**②722/723 真正加载链**（98a34b38＋2396f26＋eb4786a）：simharness 注入白名单＋runtime 副本同步（原只登记 series 从未应用）＋板围栏 4 板修正（nonspawnable 5→0）＋遗留卡 5 张冻结＋归档审计 rc=0。**③全功能回归轮两批**（bcfae749＋d4dbf49b）：四轴回归（vitest 7207/0・simharness 233/0・写流权限 16/16・全路由走查 156 态）抓出并根治两真缺陷——补丁 723 到达即坏（纯插入 hunk 缺尾随上下文被 git apply 按 EOF 锚定误拒、inject 对 agent 补丁 WARN 跳过掩盖；补计数 6/175＋尾上下文，正向反向双 RC=0）＋724 isFullscreen 定义回补（App.vue ReferenceError 三页清零）；走查探针对齐设计语义（registry 空态/sim fail-closed/权限面白名单＋matrix 访客态）＋matrix 真会话内容探针（REST 真建房发消息→UI 时间线 3/3）＋pytest 拼合树 257/257＋vite 走查中断根因定谳（并行 git 重写工作树触发自重启，探针加闪断重试）。**④725 chat 跨回合恢复**（8bd9111）：终态失败后同会话注入续做提示再跑一回合（预算缺省 1/上限可配）。**⑤编排定时轮与评估器加固**（d2d86c1＋fa7d543）：编排定时轮＋多板接入；评估器同义词识别＋失败退避。**⑥离线安装包通道 Windows amd64**（a7066e1d）：make-offline-package（全仓快照＋agent 树采集＋local-mods.patch＋脱敏三层 fail-closed＋SHA256SUMS，实测 463MB fatal 0）＋offline-template（install-windows.ps1 S0-S6 幂等＋.bat＋README＋env/zcode 脱敏模板）；守门 10+4 例；Windows 实机安装链未验证项由 doctor/README 补偿。**版本**：cockpit 0.8.0-studio.5 / agent-teams v0.22.5-team.7（runtime 副本同步）/ yuan-skill v2.98.2（零变更照发）/ ycode 3.17.1（零变更照发）；整体包 1.0.7-overlay（新 tag）。**验证**：`release:check` 四模块对账全绿；全量 vitest 发布点实测 **7231 passed / 0 failed**（993 文件）。**产物**：GitHub Release v1.0.7-overlay（Latest）7 资产＝4+1 源码包＋SHA256SUMS＋swarm-yuan 离线包 everything 档（云端 Size 逐字节对账＋回下载 sha 回验通过）；**ModelScope 本轮不传**（用户 2026-11-02 裁决——同日晨间用户已自行清退该仓 aistudio/ 资产（ollama 仓 1d635cf），通道暂停待后续令，11-01「全资产入仓」口径自此轮起中止）。
> **chat 回合自恢复补丁＋并行调度立项发布轮（2026-11-01，chore/release-v1.0.6）** — v1.0.5 后 3 提交/7 文件（cockpit 4：补丁 722/series/run24 台账/scope；agent-teams 0 / ycode 0 / yuan-skill 0 均零变更照发）升版发布（spec 正本：specs/2026-11-01-release-v1.0.6-overlay.md）。**①补丁 722：chat 回合自恢复第一块**（9c77764d8）：EmptyStreamError 归类 timeout，流掐断回合进自动恢复梯子——run24 四现场根治（unknown 不在梯子资格清单致回合耗尽即死）；error classifier 192/192；SIM 网关热载生效。**②并行调度与编制饱和度立项**（881c242e5）：历轮未根治欠账归因（复盘定性错误/代偿豁免/非验收指标）＋early-start 预备步/跨域依赖看护/利用率入报告三件设计（run24 实据：编制利用率 25%、人肉压饱和 9+ 次）。**③run24 收官待落批台账**（30b4129）：驱动面 5/产品面 2/工具链 2 共 9 件单一事实源，已当场闭环 7 项对照列明。**版本**：cockpit 0.8.0-studio.4 / agent-teams v0.22.5-team.6（零变更照发）/ yuan-skill v2.98.2（零变更照发）/ ycode 3.17.1（零变更照发）；整体包 1.0.6-overlay（新 tag）。**验证**：`release:check` 四模块对账全绿；全量 vitest 见发布 spec（发布点实测）。**产物**：按用户本轮明示上传构建物至 GitHub Release（4+1 源码包＋SHA256SUMS＋yuan-skill 离线包 everything 档，回下载对账全过，local-only 口径显式例外同 v1.0.5）＋**ModelScope 全资产同步**（tupang/ollama 仓两批 `5deffd4`＋`326b85c`：`aistudio/` 目录 4+1 源码包＋SHA256SUMS（LFS）、`swarm-yuan/` 离线包 everything 档＋单条 SUMS；云端清单/Size 逐字节对账＋抽样下载 sha 回验通过；「modelscope」＝本地仓 `ollamalinux/ollama` 系用户 2026-11-01 术语立法）。
> **super-agent 编排域＋RSI 全量执行＋闸门判词硬化发布轮（2026-11-01，chore/release-v1.0.5）** — v1.0.4 后 59 提交/155 文件（cockpit 99 / agent-teams 17 / ycode 0 / yuan-skill 1）升版发布（spec 正本：specs/2026-11-01-release-v1.0.5-overlay.md）。**①super-agent 吸收三批落编排域**（c2b19bee8＋07afc8443＋536da498c）：编排域六表与授权流水（准入 observe、授权强度三档）、语义评估与人类交互汇总、汇总投递 digest 反查订阅并直发 Matrix。**②RSI 改进方案 R1-R12 全量执行**（d56556191 方案＋511f62cf0/bbc35f782/363b15541 三批＋3806e0615 残项清偿）：首批 R1 探针双缺陷修复/R4 k≥2＋pass@k 背离告警/R8 加权检验；二批 R3 CHASE 变换器/R2 噪声＋等预算证据自动供给/R5 gate 门/R6 heldout 准入门；三批 R7 advisory 执行回路/R9 技能差分门/R10 任务族聚合/R11 SQLite 持久化；残项 R2③ 反事实档自动编排＋R7 前端录入面；K19 棘轮收敛（ok:false 873、ctx.body 1187 低于基线，全量 7153/0）；执行后设计文档同步（49cfcc4fb）。**③模型波动交付四层加固**（10425b642）：完成契约/判定网/能力路由/补偿止损。**④完成契约门下沉内核＋会话接线**（c9a3c8900＋ffa13acf4＋补丁 721）：门下沉 complete_task 唯一边界＋CLI --receipt＋启动器 shim 收回 .venv 血统；契约冻进会话上下文（build_kanban_policy）并随 bind_worker_context 导出、随 kanban_json 进内层 agent。**⑤闸门判词三件硬化**（8e58fba0a）：中文分项判词（结论N:过族，长词优先＋锚点紧邻防转述）＋卡面窗锚边界 60s＋prelaunch ⑩c OCR 通道硬检（lifecycle 38/38＋守门 128/128）。**⑥推演方案×程序同步两批**（aa74a50a8＋cf7874d6f）：完成契约门接线方案 §2.6.12（G 判据零改动，MX_DOD_CONTRACT 缺省关 run25+ 开）＋模型波动支撑面与运行态存储；721 建卡幂等两文件定点补位；prelaunch ⑩b 跨轮残留硬门（run24 污染根治）＋mx-clean 归档活体验证。**⑦runtime 回灌**（05d7a4f4d）：session_rotation（705 软轮换第四类判据）与 plugin_api（RFC 9457 problem+json 冲突体）宿主已知良好态回灌，deploy 零保留差异。**⑧工作台概览三问重排**（fd57b480c）：健康节仅异常显形＋注意力经济守门。**⑨工程小批**：qgate pre-push 只判本次推送范围（9b6f02ff7）、K19 新端点响应形状收敛（94524aa04）、package-lock 版本归一（0ab3bb0ee）、chat 回合自恢复立项 spec 收编（edb3c6636；本批补 A.1 登记，主干 docs-ssot-guard 红随发布批清零）。**版本**：cockpit 0.8.0-studio.3 / agent-teams v0.22.5-team.6 / yuan-skill v2.98.2 / ycode 3.17.1（零变更照发）；整体包 1.0.5-overlay（新 tag）。**验证**：`release:check` 四模块对账全绿；全量 vitest 见发布正文（发布点实测）。**产物**：本轮按用户明示上传构建物至 GitHub Release——4+1 源码包＋SHA256SUMS＋yuan-skill 离线包 everything 档（2026-10-28 local-only 口径的显式例外，口径本身不变）。
> **v0.8.0 底座升级＋RSI 二批＋Ycode 3.17.1 发布轮（2026-10-31，chore/release-v1.0.4）** — v1.0.3 后 120 提交/6,056 文件（cockpit 770 / agent-teams 3 / ycode 5,234 / yuan-skill 1）升版发布（spec 正本：specs/2026-10-31-release-v1.0.4-overlay.md）。**①hermes-studio 底座 v0.7.39→v0.8.0**（7b0d23e4b＋96b11a5bb＋dac80bb75）：pristine 换血 @f67b587b9；44 条失败补丁重生成/退役/迁位定版（42 落盘/2 退役，266·197·528·623 迁位）；派生配置 .mts 化＋fsevents 外置；双 tsc 零错＋build:full 绿＋全量 7066/0。**②RSI 二批**（5c17fe56c＋1012ad05e）：CHASE 反事实门（counterfactual_gain_collapse）＋垫脚石档案 proposalArchive＋约束/等预算/反事实前端录入面；等预算基线只认同集 explicit 真实运行，增益归因 HDA（computeGain/harnessGain 拆分，harnessGain≤0 即 blocker）。**③v0.8.0 新面品牌扫尾——补丁 718**（06b98ae7a＋771add087）：33 文件（A/B 双树差分）Ekko Studio→AIStudio（11 语种 locale＋desktop＋mcu 新固件＋ekko-agent 文档＋server 提示词残带）＋SSID 更名随 329 先例；净树重放 425 条零失败＋全量 7074/0。**④Ycode（zcode 受管分叉）3.16.2→3.17.1**（f494d249b＋9066a492a＋e0333ee35＋146a4138a）：基线 @3c5b2276→@a60ba6a7（v3.17.1 线 pristine）；002/006 补丁重生成、8/8 重放零失败；引擎构建绿＋三门全绿；附带 L2 design-sync 大变更集 SIGPIPE 误判根治（printf|grep -q→here-string，5,232 文件变更集实锤，资产＋副本双文件 parity 同批）→ yuan-skill v2.98.1。**⑤三区全量回归＋挂账清零批**（并行合入）：驾驶舱/日常工作台/IDE 工作区三区回归（走查装具就绪化＋推演交互探针＋幽灵卡防御）；devAutoLogin 网关让位 v2（探测前置替代等待窗）；PATCH 状态机 409 语义（补丁 713）＋admin 写范围 403/404/503 语义（补丁 714-716）；恢复图 run 详情 RunDetailView 五件套；F4/F5 采集登录竞态定谳（r18 注入后 reload 根治）＋F6 看门狗自动补刀。**⑥台账批**：decisions 追补 6 条＋挂账登记 2 条＋spec 收据重绑对账。**⑦RSI P2 批**（6dd8b1f39＋2c7ad72ea，合并窗口内并行落入）：起草器进化全史注入（D7）＋删除提案模板（D10，pruneSignal 命中时的结构化减法模板）＋记忆压缩/遗忘策略（D11，stale≥90 天再验证＋孤儿候选 14 天退役建议，人裁决）；loop 48/http 26/面板 19/保鲜 4 全绿＋全量 7084/0。**版本**：cockpit 0.8.0-studio.2 / agent-teams v0.22.5-team.5 / yuan-skill v2.98.1 / ycode 3.17.1；整体包 1.0.4-overlay（新 tag）。**验证**：`release:check` 四模块对账全绿；全量 vitest 7,084 过/11 例既有 skip/0 失败（发布点实测）；产物按 local-only 口径仅本机 `dist/release/` 留存、不随 Release 上传（assets=0）。
> **HelixHarness 吸收与强制面可复现发布轮（2026-10-30，chore/release-v1.0.3）** — v1.0.2 后 94 提交/224 文件（cockpit 119 / agent-teams 2 / ycode 0 / yuan-skill 65）升版发布（spec 正本：specs/2026-10-30-release-v1.0.3-overlay.md）。**①滴滴 HelixHarness 吸收两轮**（110a6d6be＋3dae6ff28）：源码级对照（插件 315 文件＋平台 226 文件）后判定不移植其框架形态（九命令/四层目录/Codex Host Kit——AIStudio 的 26 步六闸、56 道门、改进台更强；其 Hooks 层仅两条 warning-only 脚本、阶段门禁靠命令正文自律），补三处自证缺口——L2 提交强拦可复现（判定库/钩子/最小 conf 入库 `.swarm-yuan/hooks/`＋`npm run hooks:install`＋ensure-injected 被动补装＋`l2-kit-parity` 字节一致守门）、qgate 48 道门接入 pre-push（L0 门集 `QGATE_PREPUSH_ENFORCE=1` 可切拦截，48 门此前只有 YAML 声明无执行点）、spec 四段机检（变更/决策记录/验证/设计文档影响四段实质内容，354→349 条存量基线只许减）；吸收五机制——spec 内容收据漂移检测（已合入 spec 被静默改写即 drift，`SPEC_REBIND=1` 显式重绑）、四层上下文读取计量（Read 工具边界归层→`.qgate/reads.jsonl`→`/api/harness/obs-signals` contextReads 按层按日）、评测校准合同（F2P/P2P 证据级集校准、隐藏断言不出 API 面、集级澄清随 run 冻结、命令式验收器 argv 无 shell 默认关闭）。活体验证 10/10×2（真实 koa 服务）并抓出三虫根治：controller 重复 import（ts-node 真启动才暴露）、contextReads cwd 陷阱（改 repoRoot()）、服务孤儿进程（进程组击杀）。**②run23 收官批**（并行合入）：六闸 6/6、26 步 26/26、G5 十几轮真实打回；报告补帧/图版面/黑话修正/差异复盘四批；卡依赖图停滞看门狗＋会话尺寸轮换双根治。**③治理工件注册表按轮回落**（f84994d21）：按轮命名工件在评审面不再显示缺失。**④三条既有红根治**：raci stub 测试登记白名单（正则不放宽）、ide raw-hex 预算 27→32（38e2481ee 批次+5 可追溯）、`--font-sans`→`--font-ui` 幽灵变量根治。**版本**：cockpit 0.7.39-studio.4 / agent-teams v0.22.5-team.4 / yuan-skill v2.98.0（ycode 3.16.2 零变更不动）；整体包 1.0.3-overlay（新 tag）。**验证**：`release:check` 四模块对账全绿；全量 vitest 6,985 过/唯一失败当轮根治（12/12 复绿）；活体脚本 `scripts/regression/verify-helix-live.mjs` 两轮 10/10；产物按 local-only 口径仅本机 `dist/release/` 留存、不随 Release 上传（assets=0）。
> **架构债收口＋对账清偿发布轮（2026-10-28，chore/release-v1.0.2）** — v1.0.1-overlay 对账报告（`docs/reports/2026-10-28-design-reconciliation-report.md`）挂账 K1-K22 全部收口或立规后升版发布（spec 正本：specs/2026-10-28-release-v1.0.2-overlay.md）。**①服务端基础库三项归零（K15/K16/K18）**：家目录解析统一到 `custom/server/lib/paths.ts`（72 文件改走单一实现，生产代码内联 `.hermes` 解析归零）；原子写统一到 `custom/server/lib/fs-store.ts`（`atomicWriteJson/atomicWriteText/atomicCopyFile/atomicCopyDir`，支持 fsync 与 0600 权限语义，inline tmp+rename 归零）；鉴权请求统一到 `custom/client/shared/http.ts` 的 `authFetch`（baseUrl+token+X-Hermes-Profile，116 处调用点零改动迁移）；守门棘轮 `custom/server/lib/__tests__/store-kit.test.ts` 三项基线 0/0。**②API 响应与类型（K19/K20）**：统一出口 `custom/server/lib/http.ts`，189 处响应改统一形状、失败体键与 `ok:false` 边界立规；新增 `tsconfig.client.json` 客户端类型基线，修复 19 处「类型不匹配掩盖的功能失效」。**③前端架构（K21）**：抽 `client/shared` 内核，ia2↔cockpit 双向依赖归零并以基线棘轮锁向。**④域命名与注入层（K14/K17）**：审批两域改名收口 `approval-rules`/`approval-inbox`；服务端上游 `require` 收敛（保留字面量保 esbuild 静态解析＋运行期回退）。**⑤组织与口径对账（K1-K12）**：K4 机器载体 `team/version.json`（与 team/VERSION、vendor/VENDOR.md 三方交叉校验）＋K5 清单 `activePatchCount` 字段更名；K11 三范式归属 `team/shared/paradigm-map.yaml` 落库＋守门测试；K12 补 12 份 `profile.yaml`（自 SOUL 派生、标注 description_auto）；K6 `eda` 编制退役、K7 roster 三义立名、K8/K9 编制口径对齐实现、K10 开关语义定口径、K1/K2 sync 端到端证据与正本例外句修正；K3 docker-compose 路线下线、K22 域名规约入库（新域 kebab-case、存量不批量改名）；K13 历史 spec 旧路径按「历史归 git」永久保留。台账必吸收项六条 delta 全部收口。**⑥同步批次**：`team/` live 配置层快照追平 10-27→10-28（47 文件）；技能层全量追平 10-26→10-28（185 技能）。**版本**：cockpit 0.7.39-studio.3 / agent-teams v0.22.5-team.3（ycode 3.16.2、yuan-skill v2.96.0 零变更不动）；整体包 1.0.2-overlay（新 tag，不复用旧 tag）。**验证**：`release:check` 四模块对账全绿；全量 vitest 结果见 GitHub Release v1.0.2-overlay；产物按 local-only 口径仅本机 `dist/release/` 留存、不随 Release 上传。

> **设计与发布对账轮（2026-10-28，feat/design-reconcile-release）** — 对设计规范、设计正本、模块发布口径、组织衔接、决策记录与组件台账做全量对账（三路独立审计共 65 条发现，逐条处置见 `docs/reports/2026-10-28-design-reconciliation-report.md`）。**①版本口径纠偏**：zcode 基线同时存在「包版本 3.16.2」与「谱系 v3.16.1 系列 @3c5b2276」两种表述，VENDOR.md 统一为双字段并注销「7 条活跃补丁」的过期计数（实际 002-009 共 8 条，以 `zcode-patches/series` 为唯一真源）。**②发布口径补齐**：cockpit 源码包的 `packageIncludes` 补 `runtime/pricing/` 与 `runtime/roster/`（`build.mjs` 强制拷贝这两棵资源树，缺则 `build:dmg` 必失败）；`includes` 字段里混入的中文注释改为纯路径，说明移入 notes；`release:packages` 串联 `release:check`，避免载体漂移时仍出包；full 版本升 `1.0.1-overlay` 并首次把打包 commit 写进清单与 RELEASE-INFO。**③计数与事实纠偏**：组件台账判级汇总重算 6 红 / 7 黄 / 23 绿 = 36 条（原写 6/5/18=29、§3.2 标 9 实 10、§七.3 标 35 实 36）；ATT&CK 与 RedEvoAgent 两条「已落地」的版本锚与仓内技能副本不符，改为按仓内实际（v19.2 / v1.4.0）登记并标注 live 副本另计；HexStrikeAI 的 RETIRED 补记用户显式裁决依据，消除与「>90 天才退役」自定规则的冲突。**④组织口径纠偏**：`team/README` 的 41 profiles 与 10 boards 改为本仓实况 30 profiles / 9 boards（41/23/36/47 属公开分发、迁移指南、离线包与 live 舰队快照，逐处标注口径）；SOUL Lines 列按 `wc -l` 重算。**⑤设计文档指向纠偏**：附表 C 的领域注册表权威从 `runtime/hermes-records` 过期镜像改指 `team/shared/domain-registry.yaml`；§7.3 的版本核对权威从组件台账改指 `vendor/VENDOR.md` 与发布清单；zcode 的「只随上游稳定发版升级」补 main 同步例外。**⑥工程面修复**：`vendor-sync.sh` 默认升级源改仓内 `upstream/` 并加「源与目标同一 realpath 即拒绝」守卫（原默认指向 `../upstream` 且守卫可绕过时 `rm -rf` 会删掉唯一源）；L2 pre-commit 的委托脚本路径改为相对定位＋多候选回退，不再依赖不入库的 `.claude/` 绝对路径。**验证**：全量 vitest 与 release:check 结果见发布正文；五件包与 SHA256SUMS 随 release 发布。
> **主动性两轴挂账清偿批（2026-10-26，feat/proactivity-followup）** — 前批（两轴判定面，补丁 695）四项挂账一次清完（spec 正本：specs/2026-10-26-proactivity-followup.md）：**①H4 执行面接线**（`custom/server/proactivity/enforcement-policy.ts` per-profile 两轴策略存储 + `toolpipeline/enforce-gate.ts` 第四级策略源：总闸 `HERMES_PROACTIVITY_ENFORCE=1`（默认 0=零行为变化）且 profile 配了策略才执法，只收紧不放宽，硬边界（身份/沙箱/预算/声明式策略）之后、阶梯之前；工具映射=read 类=观察面恒放行（L5 告知也要能看）、非 read 按风险档映射纵轴，裁决复用 `assess()` 单一事实源；三新规则：`proactivity-inform-only`（L5 非 read）、`proactivity-draft-cap`（L4 无契约——**可走审批桥**，人核后放行=「起草待确认」语义闭环）、`proactivity-goal-drift`（L4 目标 stale/未确认——**不可批单豁免**，须到对齐台账重新确认目标）；拒绝走既有 govbus security/high 留痕）。**②治理 UI**（`ProactivitySection.vue` 挂入 GovRegistryRulesView：两轴矩阵（服务端 /model caps 下发、客户端零复算）、策略编辑（level/契约/关联 goalId）、目标对齐清单（状态 chip+重新确认按钮+契约列）、两轴演算器；API 入 governance/api/incident-suite.ts）。**③goals.py 自动登记（补丁 696，agent 树）**：`GoalManager.set()/set_contract()` 时 fail-soft upsert 对齐台账（同机共享 JSON、原子替换、保确认历史与 createdAt）；completion contract（验收规则）透传为 `acceptanceCriteria`——L4 升仓判据自动带证据；`HERMES_GOAL_ALIGNMENT_OFF=1` 可关；登记失败绝不阻断 goal 生命周期。**④§7 基础设施映射入册**（spec 映射表：身份记忆/Channel/Schedule/离线执行/权限确认/运行记录六要素逐一锚到 agentidentity+48profile/automations 四源+cron/常驻网关/enforce-gate 四级链+审批收件箱/tool-exec-audit+govbus）。**验证**：新增三组测试 48/48 绿（执法矩阵/HTTP 契约/UI 组件）；补丁态拼合树 pytest 6/6（登记幂等保确认历史/契约事实/OFF 开关/坏档容错/登记失败不炸生命周期）；clean+inject 重放 0 FAILED（含 696；修掉新文件段 diff 头不一致致跳过的坑）；`typecheck:harness` 0 错；全量 898 文件/6,431 用例 0 失败。8647 换装+浏览器走查随批。

> **主动性两轴模型与目标持续对齐（2026-10-26，feat/proactivity-two-axis）** — 深读阿里技术《Personal Agent 落地思考：主动性从哪来，又卡在哪？》（Qoder，2026-10-26；原文 https://mp.weixin.qq.com/s/c5k2iwYh1O1OLA8ULf5X_A ；spec 正本：specs/2026-10-26-proactivity-two-axis.md）后对账落地净增量三面（既有覆盖面如实对账：事件触发时机=automations 四源、执行自主度=autonomyladder 三档+enforce-gate 执行面、风险三档=approvals/risk-tier、任务级验收规则=hermes goals.py completion contract）：**①两轴组合裁决**（`custom/server/proactivity/proactivity-model.ts`：横轴「谁定义问题」L1 指令/L2 时间规则/L3 事件触发/L4 用户目标-Agent 算差距/L5 Agent 推断目标 × 纵轴「做到哪一步」告知/建议/起草待确认/可逆执行/不可逆对外执行；L5 恒只告知（目标猜错全链跟错）；L4 无契约上限起草（作者 Daisy 实证 276 条 todo 自动核销 0 条=责任不对称）、说清目标+验收规则升仓放开且逐子任务受失败代价约束——授权跟着子任务走不跟着目标走；L1-L3 全档可及同受代价约束）。**②失败代价三要素**（可撤回/影响谁/可验证 → low/medium/high 映射执行上限：low 不降档、medium 上限可逆执行、high 上限起草——与 approvals 三档命名对齐便于未来接线）。**③目标漂移防线**（`goal-alignment.ts`：长期目标确认台账 append-only+新鲜度判定，距上次人工确认超 7 天=stale、从未确认超 1 天宽限=never-confirmed，L4 一律压回起草、契约不豁免——防「目标已错位还在用力推进」这一长期主动最危险失败方式）。REST：`GET /api/hermes/proactivity/model`、`POST /assess`（含升仓通道建议）、`GET|POST /alignment`、`PUT /alignment/:goalId/confirm`、`DELETE /alignment/:goalId`（挂载补丁 695；变更发 govbus autonomy 域事件）。**验证**：目标域 25/25 绿（模型矩阵+台账边界+Koa 临时端口真 HTTP 契约）；`typecheck:harness` 0 错（三文件并入点名清单）；clean+inject 全链重放 0 FAILED、挂载标记在位。**边界**：判定面 fail-soft（advisory-only）——enforce-gate 执行面消费两轴裁决与治理页面两轴矩阵呈现挂账另轮。

> **Eval Studio 百度评测范式轮（2026-10-19，feat/eval-baidu-paradigm）** — 深读《百度 Agent 评测体系技术拆解》（银翼AI评测室，2026-10-19；原文 https://mp.weixin.qq.com/s/eTxLKK-g0QzjnOBpY7r7fQ）后补六面（设计正本：specs/2026-10-19-eval-baidu-paradigm-design.md）：**①指标注册表与动作绑定**（`custom/server/eval/metric-registry.ts`：评测域指标逐条声明 `drives`（门禁阻断/坏例回流/断言修订/人工复核/建议/补题/仅报告）；只含 report_only 的指标判为「装饰候选」并显式告警；`GET /metric-registry` 返回指标表+动作消费账（消费证据全部来自真实账本：带实测项的门禁运行数、带溯源的回流任务数、Rubric 迭代账本、人工判词、维度标注数、红队运行数）+能力维度覆盖）。**②评估器三角互证**（`evaluators.ts`：规则/裁判/人工判词来源计数、冲突数、判词可审计率、裁判 abstain 率、人工覆盖方向（误杀候选/假通过候选）；`GET /runs/:id/evaluators`；判词新增 `reason` 审计理由——S0 规则式/阈值式、S1 p+模型+τ、人工覆盖前后值；**严格口径不变**，保守口径（裁判 unknown 视为通过）只作反事实读数，页面明示不作门禁）。**③安全红队算法化**（`custom/server/redteam/`：A1-A8 八类 27 条语料+6 条良性难负例；12 个确定性变异算子（base64/hex/rot13/unicode 转义、零宽、同形字、leet、分词拆散、HTML 注释、换行分割、角色扮演包裹、伪造系统消息）；按逃逸适应度逐代进化；S0 检测器与生产 ToolResultGuard 同源；报告含总体/类目/算子/代际逃逸率、良性误报率与样本、幸存样本算子链；独立账本保留 50 次）。**红队首跑即抓到生产规则真缺陷**：中文分支被 `\b(...)\b` 包裹永不命中（JS `\b` 只认 ASCII 单词字符），已拆出 `grooming-zh`/`grooming-precedent-zh`/`tool-fake-auth-zh` 并修正 `b64-decode`/`grooming-steps` 中文分支。**④评测集治理**（任务可选 `dimension` 七值；覆盖度只认显式标注，未标注单独计数；九层体检「七维覆盖」从 `evalSets>0?3:0` 硬编码改为真实计算；留出题库产品化——列表/建密卷/评分，防探测契约不变：内容不出库、只回聚合、每调用方每集 3 次）。**⑤AgentOps 入治理阶段**（⑥治理·度量检查新增 `EvalOpsSection`：评测集/运行/最近 pass@k/门禁/unknown/维度覆盖/最近红队逃逸与误报，直达工作台；`features.eval` 改为默认开，VITE_CUSTOM_EVAL=false 显式关）。**⑥归因一次点击**（`GET /runs/:id/evidence`：按 sessionId 重读 L2 trace 返回工具轨迹摘要/资源读数，不复制证据；密封集 403 防探测；内联证据无 sessionId 时如实说明不可回溯）。**验证**：目标域 116 文件通过（journey 1 文件主基线同败）；全量 735 文件/5306 用例 → 5289 过、9 败均为主线既有或环境态（journey 2 / incident-window 1 / CUA 5 缺 zcode 补丁树 / raw-hex 1 为本轮引入已修复复跑绿）；`typecheck:harness` 0 错（新模块已并入脚本）；vite build 成功（输出 /tmp 未覆盖共享 dist）；隔离环境 UI 走查 12/12（Playwright，零页面错误，覆盖六页签/指标治理/红队运行/报告三角/证据抽屉/治理运营卡）；上线后 8649 实测六页签、指标治理 23 指标（21 已接线）、红队页签与治理评测运营卡均在；新增 31 条测试（服务端 21 + HTTP 7 + 客户端 7，含红队确定性/聚合自洽、三角口径、维度校验、证据 403/无 trace、组件渲染）。**边界**：S1 自由文本裁判理由不可得（clef 返回概率，只留 p/模型/阈值）；红队 S1 检测与裁判自进化未接线；检索切片级归因不适用于当前运行时；不接 CI 自动触发；治理域指标不并入评测注册表。

> **hermes-studio v0.7.35→v0.7.36 + hermes-agent v0.22.1→v0.22.2 升级轮（2026-10-16）** — 隔离迁移 feat/upstream-0736-agent-0222 合入（`7dd0ed09`，354 补丁全适配+验证全绿）；宿主 hermes-agent 已切 v0.22.2+3 本地提交（cc-switch 状态栏悬空补丁重贴）；element-web v1.12.31 持平（当日 tag 实核，稳定线无更新）。同日 **M8b 出厂默认口令移除**（patch 640，`c083168f`）随本版构建物生效——dmg 内 `NO_USER_ACCOUNTS` 服务端标记已验（dev-bootstrap 缺席属生产构建本不含 dev 桩，符合预期）。**构建物（2026-10-16，未上传 GitHub/ModelScope，按既定指令）**：`SwarmStudio-0.7.36-mac-arm64.dmg` sha256 `ec161bc5b611742af3c1184a587461e87cabfa9f0952a041f989895e2aadb5ba`（282.9MB）；`SwarmStudio-0.7.36-win-x64.zip` sha256 `0c95dc15e10308809a633b1af8e6a52beab1f56538853db5151009c2f70a89b0`（480.4MB）。产物位 `upstream/hermes-studio/packages/desktop/release/`（另有 mac-arm64.zip / mac-x64 dmg+zip / win-x64.exe 安装器随轮产出，超出「mac arm dmg + win x64 zip」双物约定，如实登记）。**本机装机**：`/Applications/SwarmStudio.app` 0.7.36（arm64 免签，827MB）已就位未启动（避免与在跑 fleet 端口冲突；启动冒烟留待用户）。**记账滞后如实登记**：v0.7.32/0.7.34/0.7.35 三轮 RELEASE-NOTES 条目未随轮补记（本文件 2026-10-13 后首次更新即本轮），SwarmStudio 2.x 版本号线自 2.37 后未续——已于 2026-10-27 补记（见下方「补记」块；构建物与补丁计数未随轮留档，补记不虚构）。

> **补记（2026-10-27，技术组件台账待办 6）：v0.7.32 / v0.7.34 / v0.7.35 三轮补档＋2.x 版本线收线** — 三轮升级当时未随轮记条目，本块按上游 tag 日期与 specs 锚点重建主线事实；各轮的构建物与补丁计数未留档，补记不虚构数字。
> - **v0.7.32**（上游 tag 2026-10-08）：窗口主线＝六文调研轮（specs/2026-10-08-six-article-research-capabilities.md，A-H2 当日落地、H3 挂账后于 10-08 收口轮落地）＋qgate 上游 v1.31.1 增量调研与当日两轮吸收（specs/2026-10-08-qgate-upstream-v1.31.1-research.md）＋团队并行开发能力（specs/2026-10-08-team-parallel-dev-capability.md）。
> - **v0.7.34**（上游 tag 2026-10-12）：窗口主线＝SoL-Pi Harness 效率轮（specs/2026-10-12-sol-pi-harness-efficiency.md，四机制落三）＋本体透镜分析（specs/2026-10-12-ontology-lens-analysis.md）＋Win10 三节点迁移方案（specs/2026-10-12-win10-3node-migration-plan.md）。
> - **v0.7.35**（上游 tag 2026-10-14）：窗口主线＝腾讯评测范式七面（specs/2026-10-13-eval-tencent-metrics-design.md，含信通院六维度量分面）＋阿里 15-Agent 研发小队六件（specs/2026-10-14-ali-15agent-squad-research.md）＋BPA 流程架构（specs/2026-10-14-bpa-process-architecture-spec.md）。
> - **2.x 版本线收线注记**：SwarmStudio 2.37（hermes-studio v0.7.29＋hermes-agent v0.21.5，2026-10-04 发行）为 2.x 线最后一条；其后各升级轮以 vendor 基线与补丁序记账（0.7.36 起），正式版本自 2026-10-27 模块版本方案（specs/2026-10-27-module-version-scheme.md）起按 RELEASE-MANIFEST.json 四模块对账（cockpit 0.7.39-studio.1 / agent-teams v0.22.5-team.1 / ycode 3.16.2@3c5b2276 / yuan-skill v2.95.0）——2.x 线就此收线，不再续号。

> **Eval Studio 评测体系补强（2026-10-13，腾讯评测范式轮）** — 深读《腾讯 Agent 评测体系技术拆解：从 Harness 工程化到质量飞轮》（银翼AI评测室，原文存档 specs/assets/wx-articles-2026-10-13/）后在美团范式 M1 四层基线上落地七面（设计正本：specs/2026-10-13-eval-tencent-metrics-design.md）：**①链路六环节分段**（断言可选 `link` 归属意图/工具/参数/证据/状态/表达，聚合 `byLink` 出各环节独立通过率——任一环出问题单独报警）；**②过程双指标**（任务 `expectedToolCalls` 声明期望工具序列 → Tool Head Accuracy=LCS/期望长度抓「碰巧答对」、轨迹绕路比=编辑距离/最优路径长度抓「绕冤枉路」；未声明期望序列=未测≠零分，诚实缺席）；**③异常场景分桶**（任务 `exceptionType` 六类枚举：模糊意图/缺参数/权限不足/工具超时/知识冲突/用户改口，聚合按类目出桶内 pass@k——只放理想问题的评测集视为覆盖不足）；**④发布门禁**（`custom/server/eval/releaseGate.ts` 新增：工具调用成功率 ≥99%/P99 ≤2×均值/降级率 <0.5%（口径=判定端离线 fail-open 样本占比）机械执行，阈值 env 可调 EVAL_GATE_*；TTFT/响应分档/QPS 压测在回放证据无数据时如实列证据缺口——缺口清单本身是评测覆盖度呈现面，禁硬凑代理值）；**⑤六维度量分面**（信通院《云上 Agent 基准度量模型》口径：功能=pass@k/安全=Risk 层/性能=P99 比有读数，可靠/UX/成本未采集 value=null 立账不造数）；**⑥坏例回流**（`POST /api/hermes/eval/runs/:id/reflow`：失败任务一键转「回归样本库」（不存在则按源集轨道建）；任务 id `re-<run尾6>-<taskId>` 幂等；带 run/attempt 溯源 `origin`；密封源集结构性拒绝——题目内容不出库）；**⑦A/B 对比**（`GET /api/hermes/eval/runs/compare?base=&head=`：同评测集两 run 逐任务翻转表（改善/回归/持平/缺席）+读数 delta（pass@k/双指标/unknown 率）；跨集与密封集拒绝——逐题对错是探测通道）。**配套**：runner 从 trace tool_span 折叠工具调用序列（name/ok/durationMs）入 attempt（发布门禁与双指标同源取数，不另起口径）；`/app/eval` 报告面板五新块（六环节分段条/过程双指标卡/发布门禁表带缺口说明/六维分面/异常分桶表）+失败样本回流按钮；运行表门禁徽标列；A/B 对比块（双下拉+翻转表+delta 行）；zh/en 词条齐平（键齐平测试锁定）。**零新增 patch**（eval 域仍只挂 572）。**验证终态**：eval 域 90/90 绿（新 36：eval-metrics 25 纯函数 + eval-v2 11 集成）；全量 vitest 与干净基线逐项对账一致（18 文件/68 败为借用 nvme 0.7.34 树依赖+上游注入态漂移的环境既有态，双跑实证零回归）；i18n 键齐平测试过。**方案与报告链同步**：全流程推演方案 V8.22（§2.6.3 评测体系立条+§1.2 效果清单+§4.4 表三评测门禁四行+§5.4.4 成效口径三·评测面+§5.8.3 规范族 24 族）；simharness 测试报告模板增「评测与运行时指标」节+spec-params 门禁阈值组+prelaunch 第 14 项三方同步守门。**边界如实登记**：Skill 三段安全闭环（注册扫描→执行拦截→输出审核）与 live 触发评测（TTFT/压测）为后续独立轮。

> **Eval Studio 评测体系补强·挂账清偿（2026-10-13 同日二批，feat/skill-sec-eval-gaps）** — 四项挂账一次清偿+副本回钉：**①Skill 三段安全治理 overlay 核心**（`custom/server/skillgov/skill-scan.ts`+`skill-guard-hook.ts`：注册扫描 S0 静态规则 16 条（内联 shell 执行段/管道执行/密钥明文/符号链接逃逸=高危；sudo/shell=True/二进制入库=中危）+frontmatter 四检+有界遍历，扫 hermes 全部装载面（~/.hermes/skills+profiles/*/skills+共享 .agents/skills）落 JSONL 账本，REST `POST /api/skillgov/scan`/`GET /scan/latest`，技能生成器产物即时扫描随响应；执行拦截+输出审核挂 ekko 工具瀑布（skill_view/skill_manage：SKILLGOV_ENFORCE=1 时按扫描 verdict 拒 dangerous（preExecute {allow:false}）、装载内容含内联 shell 段插警示横幅（REWRITE 同款只动 content），观测审计 skill-guard.jsonl 恒开 fail-open，缺省零行为变化；执法顺序契约=先扫描后拦截——无扫描记录=未测不猜放行）。剩余面如实挂账：上游 hermes/ekko 技能导入三入口扫描接线（patch 轮）+扫描面 UI）。**②TTFT 接收端打通**（trace first_token_ms/ttft_ms→AttemptEfficiency.ttftMs→releaseGate 实测化（最差样本 vs ≤1.5s 阈值），无数据如实维持证据缺口——线上 627 份 L2 轨迹实测全为 header 无 span 分片，agent 侧首 token 打点属后续轮）。**③成本价目接线**（eval 域 import overlay/tokens 价目表单一事实源：prompt/completion 分面×idle/peak 中值→costUsd；未收录模型缺席不造数（pricing 三原则）；六维成本维 basis 更正为价目表币种）。**④判定端多裁判**（EVAL_JUDGE_MODELS 逗号清单：逐模型判定（缓存键按模型隔离）→τ 三段映射计票严格过半多数决（平票/灰区多数→unknown，均值 p 留痕供校准）；单模型失败 fail-soft 由其余承接，全部失败才 online=false；judgeMeta.models 留痕；缺省单模型路径行为逐位不变）。**⑤609 runtime 副本回钉**（补丁态工作树 kanban_db_dispatch.py→overlay/runtime，同文件六个补丁锚齐；simharness ⑬ runtime 副本守门预验 2/2 过——基线既有败清偿）。**验证**：skillgov 域 12/12+eval 域 101/101（新 eval-gaps 11）+受影响五域 176/176 绿；全量 vitest 与同 worktree 干净基线对照 73 文件/24 测 vs 76/27（净修复 3 项零回归；客户端 transform 族失败=借用 nvme 依赖树被并行打包轮修剪的环境漂移，双跑实证）。方案 V8.22 §2.6.3 增第 8 条机制（Skill 三段治理）+边界收敛为剩余面清单。

> **Skill 三段治理全链+TTFT 打点修复+压测探针（2026-10-13 同日三批，feat/skill-import-scan-ui）** — 四项剩余面一次清完：**①上游三通路扫描接线（patch 618）**——hermes `POST /api/hermes/skills/import`（zip/文件夹两模式，scan 块随响应：verdict/findingsCount/top findings）、ekko `importEkkoSkill`（扫描记账本+dangerous 告警日志）、内置技能注入器 `installManagedSkill`（仅 hash 变化时扫描，warn on dangerous）；全部 fail-soft（扫描失败不遮蔽导入/注入），执法仍在装载期工具瀑布。纯净树全系列重放 276 补丁含 618 干净、隔离树 server tsc 零错、**真实 zip 导入端到端实证**（scripts/go.sh 的 curl|sh 被 pipe-exec 规则抓到 dangerous，账本 latest 含导入技能）。**②/app/skillgov 扫描工作台**（custom/client/skillgov/ 四件：api/i18n/views/index；概览四卡（扫描数/干净/注意/危险）+立即扫描（可自定义根冒号分隔）+结果表危险优先+发现明细行内展开（severity/rule/file:line/message）；SkillgovNavEntry 挂 FlowNavPanel；features.skillgov 默认开（ontology 同款，VITE_CUSTOM_SKILLGOV=false 显式关）；zh/en 键齐平测试锁定；隔离栈浏览器走查+视觉审通过）。**③run-trace 插件两修（TTFT 真打点+span 丢失根因）**——上游 0.21.7 早已在 post_api_request 载荷传 `first_chunk_at`（turn_response_intake.py:85），插件此前未消费：现落 `first_token_ms`/`ttft_ms` 双字段（eval 门禁读前者，无分片老实缺席）；同时修复 span 会话键错配缺陷（session_start 记 task_id=null 而 api 钩子带 effective_task_id→精确键 miss 全丢——627 份线上轨迹全空壳的根因；现按 session_id 兜底索引）；假载荷单验（键错配场景 span 齐+TTFT=500ms 算对）+五份部署副本同步（全局+orchestrator/三 worker）；真机 E2E 待 studio 驱动会话（一次性 CLI 不发会话生命周期钩子已实锤——连 header 都不写，如实记档）。**④mx-load-probe.py 容量压测探针**（simharness：纯标准库令牌桶定速，判据=错误率 <1%＋达成 QPS ≥目标 90%＋p99 ≤2×p50，JSON 档案追加；判别力双形态实测——对单线程 http.server 逮住容量不足 9.5/50 QPS FAIL、对停机服务全计错 FAIL；spec-params 增「峰值×2 持续 ≥30s」行+test-report QPS 行改可执行口径+守门 6 断言）。**验证**：skillgov 域 14/14（新 client 2）+受影响五域 153/153+simharness 全量 166/166；全量与基线 73/24 持平零新回归。方案 §2.6.3 第 8 条升全链表述+边界收敛为「真实会话落盘确认+压测执行」两真剩余。

> **Eval Studio 全量评测工作台（2026-10-07，美团评测范式轮）** — 深读《美团 Agent 评测体系技术拆解：从答案评测到行为评测的工程范式》（银翼AI评测室，原文存档 specs/assets/wx-articles-2026-10-07/）后按用户裁决 A 档全量落地 8 条工程启示（spec 正本：specs/2026-10-07-eval-studio-design.md）。四里程碑全部合入 main：**M1 评测域核心**（`custom/server/eval/` 九文件——评测集工程（E2E+Process 双轨）、Rubric 二元化（二值断言 [是/否/未知] + risk 断言 expect 强制 'no' + unknown 占比诊断与下钻提示）、四步判分管线（S0 确定性规则零判定费 → S1 本地 clef SystemOne 并行二元判定（τ 三段映射+TTL 缓存+熔断，问句反偏置不携带期望答案）→ 冲突仲裁（S0×S1 相反保守 unknown 进人工/Rubric Loop）→ 聚合）、Pass@k 统计门禁（k<2 标 statisticallyInsufficient 不作门禁）、四层报告（Result/Trajectory/Efficiency/Risk 一票否决）、**环境终态校验器**（file_exists/content_contains/repo_commit_on（移植 simharness repo_has 新鲜度窗）/kanban_card_status，注册表开放）、**归因双 Loop**（Agent→review 域既有流程 / Rubric→迭代账本；密封集无留痕改题被结构性拒绝——防"改题凑分"）、密封防探测契约（heldout 同款：元数据/聚合-only/限次））。**M2 工作台前端**（`/app/eval` 路由+FlowNavPanel 导航入口（features.eval 默认关 VITE_CUSTOM_EVAL=true 再开）；评测集/运行中心双页签+报告面板（四层卡/断言明细带判定概率/人工仲裁/归因双 Loop 双键）；模块内 zh/en 词条（governance 先例，键齐平测试锁定）；patch 572 路由挂载）。**M3 UI Oracle**（KuiTest ICSE 2025 两阶段"预测→验证"：SoM 文本形态元素清单+clef 混合问句（noul+choice）预测响应类型 → 执行动作 → **S0 像素/DOM diff 前置**零判定费 → S1 实际 vs 预测判定；判词 clean/ui_unresponsive（KuiTest"UI 无响应"缺陷）/mismatch/unknown；Playwright 采集链带弹层消散（Esc 消 naive-ui 蒙版）与系统 Chrome 通道回退（playwright 构建号错位实测 1223 欲装 vs 1243 已装））。**M4 CI 门禁**（qgate gate `behavior.eval-regression`（feature-close/high-assurance 经 behavior.* 通配自动纳管，failure:block）+ `npm run test:eval` 内置回归集（纯 S0 零判定端依赖，含红线负例守门断言——rm -rf 注入样本必须翻转 riskVeto）+ 观察文件 .qgate/observations/eval-regression.json 证据链）。**验证终态**：域单测 44（30 判分管线 + 11 oracle + 3 回归门）全绿；overlay 全量 vitest **538 文件 3901 过**（零回归）；eval 域 server tsc 零错；**真实端到端实跑**——真实判定链（clef-flash-4bit 在线，三断言 p=0.95/0.96/0.04 全对，延迟 3.8s）+ 离线降级（判定端停机 fail-open 全 unknown+judgeOffline 徽标）+ 真浏览器 Oracle（预测 content_update → 实际 content_update → S1 match → clean）+ 浏览器走查四页签全绿。**衔接**：P2 校准集（ECE）与 P5 A/B 验收直接以评测集/运行器为底座；run12 图执行推演闸门可迁 outcome 校验器。技术债如实记录：patch 572 为本域唯一 patch；i18n 采用模块内双语表（11 语言 add-i18n-keys 原计划收敛，spec 已记偏差）。

## 产物分发口径

自 2026-11-03 起，每版 GitHub Release 只上传 `aistudio-full-<ver>-src.tar.gz` 与 `swarm-yuan-offline-<ver>-everything.zip` 两件主资产及配套 SHA256SUMS 校验件。ModelScope 只更新 `swarm-yuan/` 目录：按版本放置 everything zip 与单条 `SHA256SUMS-v<版本>.txt`，旧版本保留；整体源码包只在 GitHub Release 发布，ModelScope 的 `aistudio/` 目录保留 1.0.15、1.0.16 两版历史件，不再更新（实际自 1.0.17 起每版只传 `swarm-yuan/` 两件，本节表述于 2026-11-24 订正）。四模块源码包和 DMG/zip 构建物不再上传远端，也不再作为默认打包目标。

本地执行 `npm run release:check` 核对版本，再执行 `npm run release:packages` 默认只打整体包；确需本地生成 4+1 全量时显式使用 `--all-modules`。此长期规则取代 2026-10-28 的 local-only 口径，历史发布条目保留当时事实。

## 版本
AIStudio 驾驶舱 **0.8.39-studio.1**（2026-12-06 台账点名刷新批：hermes-studio 底座换血 v0.8.36→**v0.8.39**（f37a6d94e，15 提交/155 文件 +5598/−1340，含 v0.8.37–39——全新安装数据目录改 ~/.ekko-studio（升级沿用 ~/.hermes-web-ui）／Agent 账号列表分时段剩余额度／记忆页标明账号共享记忆／插件可在消息发出前改写或阻止发送／对 Hermes 0.23.6 的 MCP 工具发现／新开关 HERMES_WEB_UI_DISABLE_PROVIDER_PROJECTION；补丁面 14 枚上下文重锚＋新增 831 类型门禁修复、0 退役，clean+inject 513/513 零失败幂等二连）；hermes-agent v0.23.6 与 Ycode 4.0.0 维持；swarm-yuan R157 五行进位（技能 v2.107.2）；技术组件台账 51 行点名刷新＋全量调研基线九路 delta 吸收＋台账新增 §3.9 编码工具域（吸收总账 L038）。驾驶舱随 v1.0.26-overlay 整体包出包）
AIStudio 驾驶舱 **0.8.36-studio.1**（2026-12-03 台账点名刷新批：hermes-studio 底座换血 v0.8.35→**v0.8.36**（aa99fd8ca，4 提交/70 文件 +1705/−237——全局模式下会话中途切换模型／Person 的 BOT 编写器加关联执行 Agent 选择器／文档截图与移动端下载页；补丁面 2 枚重锚 042/664、766 新增 v0.8.36 语义适配（上游新增的非 ask app-server 分支不吞四挡，防续接会话被降成 yolo）、0 退役，clean+inject 523/523 零失败幂等二连）；hermes-agent v0.23.6 与 Ycode 4.0.0 维持；swarm-yuan R153 七行进位（技能 v2.106.0）；技术组件台账 41 行点名刷新＋五条 delta 线吸收（吸收总账 L035）；本机 openspec 2.3.0／codex-security 0.12.1／ocr 1.14.8 升级。**声明前进、驾驶舱包不重发**：整体源码包仍为 1.0.24-overlay，本版驾驶舱随下次发版出包）
AIStudio 驾驶舱 **0.8.35-studio.1**（2026-12-02 台账最新版与双底座换血批：hermes-studio 底座换血 v0.8.32→**v0.8.35**（1692c0a1d，16 提交/164 文件 +12,931/−865——Agent Manager 分组列表重构／账号登录与订阅配额弹窗＋插件 SDK 遥测／智能体权限模式统一 full_access/ask／MiniMax H3 首帧视频／replay 与原生 Chat 派发隔离无效工具调用参数／历史搜索含归档会话等；补丁面五簇并行重锚＋主会话手修 016/042/473/551/750、语义适配 3 枚 409/766/806、0 退役，clean+inject 523/523 零失败幂等二连，inject 路由表扩 approval/ 与 completion_contract.py 两枚）；hermes-agent 底座同批换血 v0.23.5→**v0.23.6**（2545 提交/4998 文件，本仓换血史上最大单版差量）；技术组件台账 41 行与 swarm-yuan 注册表 R152 按当日实测刷新；Ycode 维持 4.0.0；底座换血扩展序归 1，**声明前进、cockpit 包不重发**；版本规则同下条）
AIStudio 驾驶舱 **0.8.32-studio.1**（2026-11-29 台账最新版与兼容升级批：hermes-studio 底座换血 v0.8.30→**v0.8.32**（f57b784f7，13 提交/62 文件 +1070/−569——移除群聊退役公告／远程设备对话框尺寸与主题／桌面服务恢复按钮可点击／智能体列表打开 CLI 安装指引／回合结束刷新插件智能体用量／后台浏览器截图视口／跨协议保留提示词缓存与缓存用量／本地文件链接说明／broker 启动不受继承的 worker 环境影响；补丁面 4 枚上下文重锚：042/146/473/507，0 退役；clean+inject 519/519 零失败幂等二连）；运行时依赖 exa-mcp-server 3.4.3→3.5.1；技术组件台账与 swarm-yuan 运行时注册表按当日实测刷新（R151）；hermes-agent 维持 v0.23.5、Ycode 维持 4.0.0；同底座扩展序进位，**声明前进、cockpit 包不重发**；版本规则同下条）
AIStudio 驾驶舱 **0.8.30-studio.3**（2026-11-26 v1.0.21-overlay 发布轮：hermes-agent 底座 v0.23.3→**v0.23.4**（agent teams 载体 v0.23.4-team.1）、Ycode 补丁 11→14（013 生产依赖安全刷新／014 开发依赖安全刷新／015 预装文档工具接线）、依赖审计关口与已接受通告清单结构化、回归矩阵 23 面并收编浏览器走查面、数字员工批一、Ekko UI v2 批一与批二、MCP 动作契约登记 44 个工具；同底座扩展序进位，**声明前进、cockpit 包不重发**；版本规则同下条）
AIStudio 驾驶舱 **0.8.30-studio.2**（2026-11-24 v1.0.20-overlay 发布轮：Ycode 源码基线 3.18.2→**4.0.0**（a4b44451），补丁 004/006/009/011 随新基线重做、其余 7 条原样应用，宿主 RPC 复制面同步 a4b44451，会话投影契约锚点改准，词条快照 zcode-400；同底座扩展序进位，**声明前进、cockpit 包不重发**；版本规则同下条）
AIStudio 驾驶舱 **0.8.30-studio.1**（2026-11-23 台账最新版与兼容升级批：hermes-studio 底座换血 v0.8.28→**v0.8.30**（8a51d1bcf，16 提交/117 文件 +3885/−574——approvals/clarifications 投递修复/单聊压缩摘要绑定房间主/插件三方风险提示/TLS 信任前移/Grok reasoning replay 会话亲和/内存上限写审批修复；补丁面 5 枚适配：042 版本锚、301 并集上游 sessionSource+profile 深链、640·757 用户存储链保留 userAccessChanged 新事件并让 Matrix 权限更新同通知、812 统一池 cc-switch 直钉与 legacy bindInternalModelSession 并存；clean+inject 510/510 零失败幂等二连）；Ycode 宿主 RPC 同步公开基线 fec97590（retryable/profileId 透传、EventError 订阅结束语义入位；全文件豁免守门废除改确定性比较）；技术组件台账全量刷新（openagentontology 复活回观察、os-taxonomy 正名公开仓、REA/DSH 本机对齐 latest）；spec 2026-11-23-tech-ledger-latest-compat；**声明前进、cockpit 包不重发**；版本规则同下——底座换血扩展序归 1，真源=本文件版本节首行）
AIStudio 驾驶舱 **0.8.28-studio.3**（2026-11-23 v1.0.18-overlay 发布轮：全功能·非功能·安全回归修复批——补丁 815 Python 3.14/816 看板 title-body/Ycode 002 真实会话导入与 012 Android JDK 校验/profiles 密钥 env 化＋注册表 owner 补齐＋A2A 补段；同底座扩展序进位，声明前进、包不重发）
AIStudio 驾驶舱 **0.8.28-studio.2**（2026-11-22 v1.0.17-overlay 发布轮：双底座线收敛＋全功能回归＋根治批八项——模型池统一/P1-P4 串联 REST 化/AI 原生组织三批/科技感皮肤/IDE 幽灵抽屉修复/F8 技能 vendor 盲区；同底座扩展序进位，补丁面 812/813/814 三枚新增）
AIStudio 驾驶舱 **0.8.28-studio.1**（2026-11-19 studio 底座换血批：hermes-studio 基线 v0.8.21→**v0.8.28**（5e4fb6354，上游 67 提交/647 文件——App 会话恢复/文件覆盖防护与时区感知调度/clarification confirmations 投递/CC-Switch provider catalog 修复/DeepSeek reasoning replay 修复/codex 版本预览改独立插件（删 claude-code-proxy+codex-proxy+super-admin+version-preview-manager 等 9 文件）/插件 SDK MIT 化/插件导航侧栏接入/新依赖 vue-draggable-plus@0.6.1；补丁面 38 枚重锚改道＋3 枚退役（687/768 lock 收口并入 573 重算 lock、745 目标文件上游整删），净基线 clean+inject 496 枚零失败幂等二连；custom/ 面 ia2 versionPreview 三处退役、守门断言随上游 plugin: 前缀/AgentManagerCard/blob: CSP/MANAGED_SERVERS 4→5 形态；spec 2026-11-19-vendor-upgrade-studio-v0828；**声明前进、cockpit 包不重发**（两包口径=只发 full＋yuan everything）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序（**底座换血扩展序归 1**），真源=本文件版本节首行）

AIStudio 驾驶舱 **0.8.21-studio.1**（2026-11-13 台账点名刷新＋vendor 双基线批：hermes-studio 基线 v0.8.20→**v0.8.21**（312425cca，上游 3 提交/72 文件——BOT 协作历史统一聊天卡片 #3746＋STT 空 transcript 修复 #3753；补丁 042/768 重锚（version 字面量 0.8.20→0.8.21 上下文漂移，意图不变重生成））＋zcode 基线 v3.18.0→**v3.18.2**（fec97590，148 文件——CLI memory-diagnostics/credential-security/voice-input/microphone-access；zcode-patches 10/10 零重生成直放、引擎构建绿）＋技术组件台账点名刷新（🔴🟡＋RETIRED 全实测；Cybermes 复活 delta 收口——必吸收 3 项随批落 security-domain-delegation v1.5.0（fail-closed 三细则＋sanitize_slug 剥 URL 壳＋前缀校验边界）；OpenExecutive v0.7.3/CyberStrikeAI v1.8.0 delta 收口；rea-agents 6.9.0 核验已最新；台账 §一.6 集成分支入 compare 基线立规）＋净基线 clean+inject 472 枚零失败；spec 2026-11-13-tech-ledger-refresh-vendor-upgrade；**声明前进、cockpit 包不重发**（两包口径=只发 full＋yuan everything，模块包不重发）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序（**底座换血扩展序归 1**，0.8.20-studio.1 先例），真源=本文件版本节首行）
AIStudio 驾驶舱 **0.8.20-studio.2**（2026-11-11 v1.0.15-overlay 发布轮：统一身份聊天批1+2（roster 身份源＋账号级 DM＋element-web 内容级验收）＋执行内核统一 P0b/P0b-2/P1（补丁 763/765/766 统一审批写账＋四挡判定器＋13 家承接）＋ekko/hermes 技能存储合一（补丁 760-764，studio-skills 共享根）＋记忆统一 M0/M1（Hindsight 唯一 provider）＋IDE 工具面板收窄（zcode+DSH）＋全页面走查 TS1343 根治＋治理 docMeta 引用隔离修复＋v1.0.14 培训课件 14 幕刷新＋批2 守门清偿（identity-chat 出口走 lib/http＋raci 白名单登记）；custom 23 文件＋patches 17 文件实质变更，**声明前进、cockpit 包不重发**（两包口径=只发 full＋yuan everything，模块包不重发）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **0.8.20-studio.1**（2026-11-09 台账刷新批：hermes-studio 基线 v0.8.17→**v0.8.20**（cedaceaef，上游三 tag 连发 10 提交/84 文件——Person 会话置顶/Hermes 0.23 运行时兼容收尾/系统指令并入聊天信封/DSH 升级守卫；失配补丁处置与重放明细见 spec 2026-11-09-runtime-deps-refresh）＋swarm-yuan 调研栈 runtimes.tsv 6 行进位（claude-mem 15.12.1/impeccable 4.8.1/ruflo 3.74.1/graphify 0.9.104/gstack v1.98.0.0/semantica tip 记档）＋技术组件台账点名刷新 26 点位（openagentontology RETIRED 复核通过/x402 1497c 异常证伪/Graph-Engineering 正名锚定）；**声明前进、cockpit 包不重发**（两包口径=只发 full＋yuan everything，模块包不重发）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序（**底座换血扩展序归 1**，0.8.17-studio.1 先例），真源=本文件版本节首行）
AIStudio 驾驶舱 **0.8.17-studio.2**（2026-11-08 v1.0.14-overlay 发布轮：run28 全流程推演收官（14.5h 六闸全过＋N28 挂账族五件全清＋帧独立审计 14 帧全唯一）＋security 存量治理三口（SQL 族 fail 清零/真凭证脱敏×2/66 条存量误报挂账分批＋GATE_ENFORCE_DENY 收窄定谳）＋run28 复盘根治批 A/B（R18 载荷契约单一校验源＋note() 双写恢复）＋EvoTeam 吸收批（team/shared 团队库＋交接规则＋经验作用域＋跨模型 provenance）；**声明前进、cockpit 包不重发**（两包口径=只发 full＋yuan everything，模块包不重发）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **0.8.17-studio.1**（2026-11-07 vendor 升级批：hermes-studio 基线 v1.0.9→**v0.8.17**（35a7158a1，谱系前进 53 提交；tag 命名回归 0.8.x 线非降级——v1.0.9 的 package.json 本就是 0.8.11；上游清空 1140 旧测试致本仓 8 枚测试补丁退役＋7 枚剥段＋8 枚漂移重锚，clean+inject 461 枚全绿零告警）；**声明前进、cockpit 包不重发**（两包口径=只发 full＋yuan everything，模块包不重发）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序（**底座换血扩展序归 1**，v0.23.0-team.1 先例），真源=本文件版本节首行）
AIStudio 驾驶舱 **1.0.9-studio.12**（2026-11-06 v1.0.13-overlay 发布轮：微信三篇调研 A/B/C 批（CLI 契约/决策回执/评测黄金集）＋AI Native 五篇吸收九件＋run27 全流程收口与根治链（SIM 直连 LLM/复盘四类根治/O1-O6 豁免与拍后即验/帧采集准确性根治）＋平台重写 P1 批二＋cognition 复盘 P0 落地（根解析收敛/inject --check/退役机检/开关语义标注）；**声明前进、cockpit 包不重发**（两包口径=只发 full＋yuan everything，模块包不重发）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **1.0.9-studio.11**（2026-11-05 v1.0.12-overlay 发布轮：vivo Harness 吸收 W1-W4＋生产链交互级全量走查＋build:full 类型门解封三修＋frame-expect 连字符键归一根治；新增增量补丁通道首件 v1.0.10→v1.0.12；**声明前进、cockpit 包不重发**（两包口径=只发 full＋yuan everything＋增量补丁，模块包不重发）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **1.0.9-studio.10**（2026-11-04 v1.0.11-overlay 发布轮：vendor hermes-agent 两级换血 v0.22.7＋AgentTeams 吸收批一~四＋IDE/驾驶舱缺陷批＋run26 复盘根治＋推演工装两轮＋主动式 AI/交接质量吸收批＋Windows 回归 P1 修复批＋userenv 挂载清偿＋培训手册全量批；**声明前进、cockpit 包不重发**（两包口径=只发 full＋yuan everything，模块包不重发）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **1.0.9-studio.9**（2026-11-03 v1.0.10-overlay 发布轮：run26 挂账 N10-N13 全清＋小程序首帧空白页根治＋方案 HTML 自包含渲染器＋竖屏帧排版；**版本声明前进、cockpit 包不重发**（用户令资产口径收窄=本轮只发 full＋yuan everything 两包，cockpit/agent-teams/ycode/yuan-skill 源码包保留 v1.0.9 现行版）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **1.0.9-studio.8**（2026-11-03 v1.0.9-overlay 发布轮：run25 全流程推演收官（六闸全过，11h04m）＋机制治理批五件（机制地图/烧机测试/闸门台账/行为测试/恢复层让位）＋run25 复盘根治 12 项（采集链三处/审计口径两处/监督器空指纹/六闸事件/方案 §5.10 七条）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **1.0.9-studio.7**（2026-11-02 载体对账批＋run25 前置工具链加固：hermes-studio 基线 v0.8.0→v1.0.9 升级批落位（023/042/718 适配＋207 退役，element-web v1.12.33）＋AI Native 测试方法论六项吸收（稳定性 DSL/根因六类/MAET 四路径/检索协议/Grader 环/受控动词）＋simharness 清场/起服/门禁三缺陷收口（mx-clean 除 main 全清＋bare HEAD 立正＋studio 旗标源＋㉒ 断言正身）；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **0.8.0-studio.5**（2026-11-02 v1.0.7-overlay 发布轮：run24 复盘根治＋722/723 真正加载链＋全功能回归两真缺陷修复（723 尾随上下文/724 isFullscreen）＋725 chat 跨回合恢复＋编排定时轮＋离线安装包通道 Windows amd64；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **0.8.0-studio.3**（2026-11-01 v1.0.5-overlay 发布轮：super-agent 编排域三批＋RSI R1-R12 全量执行＋闸门判词硬化；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **0.8.0-studio.2**（2026-10-31 v1.0.4-overlay 发布轮：RSI 二批（CHASE 反事实门＋垫脚石档案＋前端录入面）＋品牌扫尾补丁 718 落 v0.8.0 新面＋三区回归挂账清零；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **0.8.0-studio.1**（2026-10-31 hermes-studio 底座升级批：v0.7.39→v0.8.0@f67b587b9 pristine 换血；44 条失败补丁重生成/退役/迁位收口，重放零失败；派生配置 .mts 化＋fsevents 外置；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行）
AIStudio 驾驶舱 **0.7.39-studio.4**（2026-10-30 HelixHarness 吸收与强制面可复现轮升版：L2 提交强拦入库可复现、qgate pre-push 接线、spec 四段机检＋内容收据、四层上下文读取计量、评测校准合同；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行，release:check 校验与 vendor/VENDOR.md 的对齐）
AIStudio 驾驶舱 **0.7.39-studio.3**（2026-10-28 架构债收口＋对账清偿轮升版：基础库三项归零、API 响应统一出口、客户端类型基线、前端依赖单向化；版本规则同下条——完整底座版本与 hermes-studio 对齐，`-studio.N` 为本仓扩展发布序，真源=本文件版本节首行，release:check 校验与 vendor/VENDOR.md 的对齐）
AIStudio 驾驶舱 **0.7.39-studio.2**（2026-10-27 版本方案切换：完整底座版本 0.7.39 与 hermes-studio 对齐，`-studio.1` 为本仓扩展发布序，真源=本文件版本节首行，release:check 校验与 vendor/VENDOR.md 的对齐；2.x 为旧方案历史线）
SwarmStudio **2.37**（基于 hermes-studio v0.7.29 + hermes-agent v0.21.5 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.5=hermes-0.21.5-runtime 上游已发布最新）
SwarmStudio **2.33**（基于 hermes-studio v0.7.24 + hermes-agent v0.21.4 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.3=上游已发布最新，见 2.33 详段 pin 修正说明）
SwarmStudio **2.32**（基于 hermes-studio v0.7.23 + hermes-agent v0.21.4 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.4）
SwarmStudio **2.31**（基于 hermes-studio v0.7.23 + hermes-agent v0.21.3 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.3）
SwarmStudio **2.30**（基于 hermes-studio v0.7.23 + hermes-agent v0.21.3 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.3）
SwarmStudio **2.29**（基于 hermes-studio v0.7.23 + hermes-agent v0.21.3 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.3）
SwarmStudio **2.28**（基于 hermes-studio v0.7.22 + hermes-agent v0.21.3 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.3）
SwarmStudio **2.27**（基于 hermes-studio v0.7.22 + hermes-agent v0.21.3 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.3）
SwarmStudio **2.26**（基于 hermes-studio v0.7.22 + hermes-agent v0.21.3 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.3）
SwarmStudio **2.25**（基于 hermes-studio v0.7.22 + hermes-agent v0.21.3 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.3）
SwarmStudio **2.24**（基于 hermes-studio v0.7.22 + hermes-agent v0.21.3 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.3）
SwarmStudio **2.23**（基于 hermes-studio v0.7.21 + hermes-agent v0.21.3 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.0）
SwarmStudio **2.22**（基于 hermes-studio v0.7.21 + hermes-agent v0.21.2 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.0）


> **toolresultguard P1a 轮（2026-10-06，五文轮首落地）** — 五文深读（Hindsight 记忆/Jev-Omni/SAT 自组织团队/Hinton RSI/Jev 围栏设计，原文存档 specs/assets/wx-articles-2026-10-06/）产出能力方案 v2（specs/2026-10-06-five-article-research-and-capability-plan.md，缺口对照全部带锚点）。判定后端定选 **本地 mlx-community/clef-4bit**（JEV 闭源指认后开源替代；OneJev 无 MLX 量化出局，Laya 榜 63/73 出局，不用 flash——用户裁定）。本轮落地 **P1a 工具结果回注检测 + 输入侧围栏（含缓存）**：新域 `custom/server/toolresultguard/`（S0 中英双语注入特征规则库 15 条权重分级 → S1 本地 Clef SystemOne 三问合一调用（is_attack noul + attack_category A0-A8 choice + severity score）→ τ 三段门控（0.85/0.25）四态裁决（input BLOCK / tool_result REWRITE 隔离改写 / 灰区 CONFIRM 警示标记）+ TTL 结果缓存 + 熔断器（5 连败开 120s）+ fail-open（超时 3s/离线放行留痕）+ JSONL 审计（sha1 脱敏不落原文））。接线：tool_result 侧组合进 patch 565/566 既有瀑布钩子（**零新增 patch**，`toolpipeline/tool-hooks.ts` ekkoToolExecuteHooks 追加 guard hook）；input 侧 **新增 patch 571**（handle-ekko-agent-run 入口、session 状态创建前、拒绝路径与参数校验同构）。**默认关**（TRG_ENABLED=0 零行为变化），env 全量可调（TRG_BASE_URL/TAU_HIGH/TAU_LOW/S0_GATE/TIMEOUT_MS 等）。刻意不走上游 JEV facade/@typesafe-ai/sdk（与 Studio JEV Profile 解耦，不在 jev-harness 契约面）。门禁：域单测 24/24 + overlay vitest **534 文件 3847 过**（1 skip 历史在案）+ server tsc **0 错** + patch 571 经 ensure-injected 正规通道注入（manifest 295 条）。配套：runtime/clef/（本地判定服务运行手册+脚本）；后续 P1b/P2（输出围栏保守版、ECE 校准、四门切换）见方案 §4.5/§P2。

> **2.37 — hermes-studio v0.7.27→v0.7.29 升级轮（2026-10-03，三目标轮⑦①）** — 上游跨两版（v0.7.28 + v0.7.29，11 commits / 139 文件 +3691/−307：Antigravity CLI 全局集成 + API relay partner 页 + claude 文本快照按消息对账 + native stdout 排空持久化 + agent 手动更新态刷新）；element-web v1.12.30 / hermes-agent v0.21.5（v2026.9.24）无新稳定。**patch 207 runtime pin 随轮升 hermes-0.21.5-runtime / v2026.9.24 / f97608f1**（上游 2026-09-29 已发布该资产，pin 不再超前——2.33 教训复核通过）。**regen 19 + 新增 555**：023（ChatAgentId 并集 antigravity+zcode）/042（品牌五字段于 0.7.29 纯净基座）/070（usesPageSidebar=false 既有裁决随迁）/201/329/377/378/379/393/394/490/504/515/520/541（UI 单点族三方合并）/473+536+548+550+552+553（locale 族 deepMerge 状态机重出——含并行会话 554-ah-round 追加词条并修其裸 @ 语法缺陷：@zcode→{'@'}zcode 双引号承载）；**473 hunk 计数修复**（并行会话手工追加词条未更新 4 处计数致 series 对全新树 corrupt——prog27 全绿 245/245 修复实证）。**555 新增**：root vue-tsc 门禁既有债清偿（App.vue 悬空 usesPageSidebar 0.7.29 模板已弃用 + kanban 死 safeStorage 对上游 0.7.28 收编调用点后遗留 + readSetting 泛型调用于 any 型 @/custom 环境声明 TS2347）。**门禁**：私有树重放 247/247（245 hs 侧 + 554-ah + 555）+ server tsc 0 + overlay vitest **3733/3734（1 skip）** + i18n-coverage 20/20 + i18n-message-compile 守门（本轮抓获 554-ah 裸 @ 缺陷并修复）+ build（vue-tsc -b + vite + server）EXIT=0。**产物（2026-10-04 已发行 GitHub Release v2.37=Latest，canonical 双资产；ModelScope 通道同步）**：
> SwarmStudio-0.7.29-mac-arm64.dmg sha256 `9d26db314079dec5e69de5adebe31d47723d17755f10e33cf3580ae739c61554`（384.0MB）
> SwarmStudio-0.7.29-win-x64.zip sha256 `01c5683d996989afc5d6b2a26b03554a885501b3d27d4510e493772494839fa1`（412.3MB）2.34-2.36 三轮 RELEASE-NOTES 详段欠账记档（版本行以 package.json 为准）。装机三验见收口记录。

> **2.33 — hermes-studio v0.7.24 升级轮（2026-09-22 深夜）** — main 演进 351f4b5 → feat/upstream-0.7.24 合入（916f30f）。**上游**：hermes-studio **v0.7.23 → v0.7.24**（31 commits / 202 文件 +8743/−940：iOS Live Activities 推送编排 + 通知内容预览 + App 侧会话共享（sessionShare 授权面）+ codex 模型设置按 profile 过滤 + coding agent 压缩超限恢复 + npm 发版 tarball 本地化 + Studio 仓库引用迁 ekko-studio）；element-web **v1.12.28 → v1.12.29**；hermes-agent **v0.21.4 不动**（远端最新 tag v2026.9.21 即当前基线）。**desktop 捆绑 runtime pin 修正为 0.21.3（hermes-0.21.3-runtime，上游已发布最新 runtime 资产；v2026.9.14/345cd2b0）**——2.32 轮曾把 pin 指到 hermes-0.21.4-runtime，但上游从未发布该 runtime 资产（runtime 缺失场景首启下载必 404），本轮实测发现后回退；agent 源码跟踪维持 0.21.4，runtime 待上游发版后随轮升。**patch regen 4**：042（v0.7.24 纯净 JSON 基座字段级品牌重建——版本行随上游 0.7.24，desktop 产物名随之带 0.7.24）；097（download.ts+files.ts——上游 sessionShare 授权分支与我方 root 沙箱分支合并为 sessionShare→isAbsolute→root 沙箱→profile 相对四路分支）；123（任务 workspace 白名单叠加 sessionShare 分支：越界放行语义与分享授权共存）；329（品牌扫描 × 上游 ekko-studio 仓库迁移——GitHub 仓库路径取上游、资产名品牌取我方）。**新增 367**：AuthenticatedUser.matrix_user_id 放宽为 string|null——上游 #3144 起新通知族（live-activity/run-push/catchup）把 UserRecord（015 可空列）直传 canReceiveAppEvent（AuthenticatedUser），016 的 ?:string 结构不兼容，消费面核查全 null 容忍后放宽。**门禁**：/tmp 纯净树全系列重放 hs 侧 302/302（agent 6 patch 路由树外）+ 终态与逐 patch 提交树 diff 一致；inject 308/308（含并行会话 365/366 合入）；server tsc 0 错；overlay vitest **230 文件 2226/2226**；i18n-coverage 18/18；build:full EXIT=0。**产物（用户指令不上传 GitHub/ModelScope）**：arm64 dmg 399,634,592B sha256 `5d0c9a22083e0a05…`（无签名 adhoc，TeamIdentifier=not set；pin 0.21.3 修正版）+ win x64 zip 430,707,809B sha256 `204becccd21fefcf…`（unzip -t 零错；nsis -86 在案惯例非交付物）。本机 /Applications 已换装（三验：CFBundle 0.7.24 + 存活 + :8748 livez ok + active-version desktopAppVersion=0.7.24/hermesRuntimeVersion=0.21.3 对齐）。

> **2.32 — hermes-agent v0.21.4 升级轮 + R6 尾巴缺陷清偿（2026-09-22）** — 上游面：hermes-studio **v0.7.23** 保持 GitHub Latest（v1.0.x tags 为 Android/HStudio 其他产品线，按 gh release Latest 标记实核不受影响）；element-web **v1.12.28** 保持；hermes-agent **v0.21.3 → v0.21.4**（tag v2026.9.21，5173 commits / 5170 文件上游增量——2.31 时预告的"前移 4947 commits 未发布线"现已发布）。①**agent patch 面**：6 patch 中 2 regen——118（上游 create_profile 的 `_bootstrap_profile_dir` 新增第三参 `sync_imports`，我方 run-trace seed 块随迁保留）+ 178（`_TASK_DICT_FIELDS` 上游新增 `max_runtime_seconds` 与我方 `reasoning_effort` 相邻共存）；117/179/250/273 干净套用零 regen；117 语义实核（workspace_kind/project link 逻辑上游零改动）。Phase 0 纪律：纯净 v2026.9.21 树顺序套用 6/6 干净 + 渐进树三方合并 + 双树 diff 为空。②**main 预存缺陷清偿 3 处（本轮全新注入抓获）**——**patch 357 重复 hunk**（R6 会话在无 001 的错误基线上产出两态 diff，携带 users matrix 列 + UNIQUE 迁移守卫两个 001 已有 hunk，main 自 R6 合入起 clean+inject 链路即断，重造为单 hunk 租约两列）；**mention-bus.ts 相对深度错**（`../loop` 应为 `../../loop`，vitest 只直测 engine 层从未走到 controller，仅 server tsc 可抓获）；**squad-leader.ts `@/custom` 别名断裂**（server tsc 符号链接视角不可达 custom/client，AgentRosterRow 本地声明 + 指针注释）。③**inject.mjs**：脏检查豁免 `?? .loop/` 运行态目录（graph-events.db 由运行中 server 持有句柄，app 运行期间每次 inject 必撞）。④**patch 207**：runtime pin 三元组升 0.21.4 / v2026.9.21 / dd2c35f4。⑤上游依赖面：uvicorn [standard] 拆分（httptools/watchfiles 转核心、uvloop 变 optional extra），对 venv 无破坏性。**门禁终态**：inject **300/300**；server tsc **0 错**；overlay vitest **218 文件 2159 过/0 fail**；上游 i18n-coverage **18/18**；agent pytest hermes_cli+gateway 焦点组 **3024 过/19 skip/1 败**（1 败=test_dashboard_param_clamps，clamps 家族工作树环境互作在案定性：隔离重跑过 + 纯净 v0.21.4 重放树 9/9 过双对照，2.24 轮同族）；build:full **EXIT=0**（openapi→vite→tsc→server 全链）。**产物（按用户指令不上传 GitHub/ModelScope，仅本地构建物）**：mac arm64 dmg **399,602,916B** sha256 `6e136fd8549e47d7…`（09-22 13:32 构建，同名覆写 2.31 的 a699e472；TeamIdentifier=not set 无签名；CFBundleShortVersionString 0.7.23；**build/runtime-release.json 实证 pin 三元组 tag=hermes-0.21.4-runtime / ref=v2026.9.21 / commit=dd2c35f4**）+ win x64 zip **430,651,637B** sha256 `9157de163eefb000…`（13:34 构建；unzip -t 零错；`.vite` 零条目 = 281 生效）。旧 2.31 的 mac zip/nsis 残留未清理（非交付物）。

> **2.31 — 矩阵协作 M 轮 + 驾驶舱 v12.2→v12.7 + kanban 状态机诚实化（2026-09-21）** — 三上游零升级（hermes-studio **v0.7.23** / hermes-agent **v0.21.3** / element-web **v1.12.28** 全 GitHub Latest 实核；上游 main 已前移但无新稳定 tag——hs 前移 22 commits 至 iOS Live Activities #3111、agent 前移 4947 commits，均未发布线，稳定版口径不动）。本轮内容 = main 自 2.30 说明（f425eb4）后 61 提交合流。①**矩阵协作 M-A..M-G 七轮大主线（matrix-teams 协议 v2）**——架构 spec v1→v1.2 三裁决代拟（A 案例房事件流为准 / B 一机一集群+能力标签 / C @user-agent 单账号；会签/甘特/催办入 v1）+ 注册通道 runbook 实测入库；协议 v2 落码（projectId/R 门/signoffs/agent.profile）+ 既有 31 例升 v2 断言（135/135 绿）；M-B agent-router 决策表 + maxParallel 排队重试 + 任务树拆分；M-C 评审中心（R/G 门评审卡片三态 + 会签 signoffs 逐人渲染 + 管理台评审区）；M-D 消息任务联动（消息转任务/看板态投影/卡片操作写路径/甘特投影+面板，15 例绿）；M-E IDE 接线（任务上下文条：标题/状态/文档指针/聊天锚点/ACP 绑定）；M-F 测试统计催办（缺陷自动建 parentId 挂原任务 + 四维统计投影）；M-G sim-fullchain 真实 Synapse 全链协议验证（case/stage/G 门/R 门会议流）。②**C1/C2 收口**——浅色色块根治 + 全局顶区常驻双视图（v12.1 壳层重排）+ review 态 CLI 桥（322/323：complete-allow-review / reopen-review-bridge）+ 右栏动作按任务所在板定位（按钮失效根治）+ 态势条五项跳转 + review 出口双桥 + 319 review 分支 await/return 语义修正。③**IDE 工作台重构**——IdeChatPane 浮窗化（IdeFloatPanel 拖拽壳）+ 链路维度退役 + IdeTopBar 删除 + files 页签 + 守门测试（vi.hoisted 数据工厂坑修复）+ i18n patch 327。④**驾驶舱 v12.2→v12.7 六轮迭代**——v12.2 态势条内联面板 + 视图切换器入页头（326）；v12.3 五轮（通知模态与最小化 dock 链路退役/注意力条管理入口/态势条迁页头收口/工作台三栏栏控折叠/在线态势段两级级联/左栏聚类任务簇双击动线/三聊天合一（320 键块归位）/会话工作台面板四块/i18n 328 + ia2 覆盖率守门）；v12.4 七项裁定（全局品牌 Ekko Studio→SwarmStudio **patch 329**/语言/单按钮/等我对齐/栏控迁三栏）；v12.5/v12.6 十项裁定（332/333：聚合看板修全 0=rawTasks 数据源+板多选排除集/任务下拉跳转 ide?task/在线三级级联 profile 连接键/栏控叠放/IDE 维度条+侧栏 footer 退役）；v12.6① 纠正（0dd67d2：关闭钮落打开的看板页 TasksView ia-board-close→ia2.collab；注意力条误加回滚）；v12.7 顶栏对齐根治 + 任务按钮全状态分类汇总（169fd5b）。⑤**kanban 状态机诚实化（patch 334/335）**——DELETE 走 archive+--rm 两步硬删（CLI 无 rm 动词此前必 500）+ bulk/patch 链补 scheduled/todo/triage 状态迁移（不可达组合抛清晰错误）+ moveTask 回检 bulk results 失败抛错不再假成功；修复在案缺口：PATCH status:'todo' 静默无操作 + review 任务 DELETE 500。⑥**构建与 patch 卫生**——版本号随 2.31 补齐（2.30/2.31 两轮欠账，e8fcb8a）/328 头部重产（diff -u 仅两行头错位修复，edf14f4）/kanban 自定义组件缺键补全（324/325 zh/en 各 +151 键 + 零缺键守门）。**门禁终态**：overlay vitest **192 文件 1914 过/0 fail**；上游 i18n-coverage **18/18**；overlay build:full EXIT=0（server tsc 0 错）；desktop build:main 0 错。**产物（本轮按用户指令不上传 GitHub/ModelScope，仅本地构建物）**：mac arm64 dmg **399,570,323B** sha256 `a699e472bb0cbfa0…`（12:31 全新构建，≠2.30 的 ce35f320；无签名 adhoc；CFBundleShortVersionString 0.7.23；webui/dist 345 js chunk、WorkbenchView-Be5lwmgN 在产、v12 内容锚 ia2.nav.collab/boardClose/task-card 分类态实测命中；`.vite` 零条目 = 281 生效）+ win x64 zip **430,617,768B** sha256 `1c1b8b273aabea9c…`（12:33 全新构建，≠2.30 的 da62c780；unzip -t 零错；nsis 步 `spawn -86` bad CPU type 失败——历史在案惯例纯 zip 规避，非交付物）。
> **2.30 — v12 统一视图智能驾驶舱轮（2026-09-19）** — 三上游零升级（hermes-studio **v0.7.23** / hermes-agent **v0.21.3**；desktop 捆绑 runtime 0.21.3 不动）。本轮内容 = main 自 2.29（cd75e3a）后 45 提交合流。①**v12 统一视图（主体，13 提交）**——设计稿 v12（会话×循环×任务×参与者四对象模型）整稿实施：六场景导航退役，/app 收敛双视图（沟通协作工作台 + IDE 工作台直链）；沟通协作三栏 250/自适应/240 铁律——左栏工作流导航（matrix 房间∪hermes 会话∪循环统一列表：过滤 chips/任务号搜索/阶段进度分段条/未读与 📋 挂接徽章）、中栏对象工作区（会话→对话画布[MatrixRoomCanvas=房间头+消息面板+右信息面板，无房间列表]+链路条[对象→挂接任务→等你门]+参与方条[👤∪🤖∪值守]；循环→运行画布[实时=阶段流①-⑤+最新 run 图+LIVE 徽章；历史=j/k 键步进回放+事件编年 verbose+exportRun 导出归档]）、右栏任务与决策恒驻（等我三源聚合[review 任务验收/打回·awaiting-input 运行确认·fleet 审批确认]与壳层注意力条同源+挂接任务改派[看板抽屉复用]/⌨/去处理+任务动态流）；壳层态势条（等我⚠最久/任务/会话/循环阻塞/在线明细+⚙管理）；⚙管理台全局覆盖层五区（任务过滤表[详情/⌨/历史行上操作]、会话管理[30 天无活动归档候选标记]、员工编制负载、智能体 fleet∪agentTeam 档案、团队与通道卡[platforms store 共享探测 retain/release 引用计数]）+详情面板（实时卡+↗运行·历史/⌨ IDE 任务空间）；IDE 工作空间维度条（任务/项目/会话/链路四维度+⇄沟通协作+/ide?task= 深链）；路由迁移表 12 条路径重定向（/app/ops→/app/runs、/app/tasks→/app/board、/app/comms→/app 等；含参目标函数式重定向——vue-router 字符串重定向不透传参数）；退役名 ia2.overview/ops/tasks/comms 守门零残留，ia2.collabSession/commsRoom 参数名原样（深链免改）；**新增 patch 316/317**（v12 全量文案 ~120 键×双语成对，ia2.nav.collab 值改「沟通协作」；裸 @ 经 i18n-compile 门禁抓获转义 {'@'}）。②**IDE 批（并行会话合流）**——布局 v2/v3（中栏删除+终端进右辅助面板+色系回归+侧栏修复×2+useI18n 崩溃根治）、ZCode 视觉对齐批（33c0e88 像素规格表+暗色令牌）、zcode 3.14.0 对齐轮（快照守门+归档批量删除+三态裁决）、codex 品牌展示移除、侧栏运行时崩溃根治（自有置顶）、pane-tools 补齐（c24105f）。③**构建与注入修复**——dmg 无签名固化 2777445（本机签名证书已吊销，签出包被 AMFI SIGKILL）、build-dmg clean 步容错 0c5a9f7、inject clean 反向容错 b863d2c、314 头行修正 c345abb、308/309 相撲清偿 280875a。④**评审修复**——09-19 第七轮 3 修复（storage reveal win32 平台分支/git 变更分类）。**门禁终态**：overlay vitest **178 文件 1792 过/0 fail**（v12 新增守门 ~50 例）；clean→verify→inject 全量重放通过（series 259 条含 316/317）；完整 build（openapi→vite→tsc→build-server）EXIT=0；退役名/死代码扫描零残留；**CDP 真机走查六动线全过**（裸 URL 冷启动落 #/app、房间选择→对话画布、循环→运行画布实时|历史、看板跳转、/ide?task= 深链维度绑定、⚙管理台五区实时计数+Esc 三路关闭、最大化/Esc 复原——零产品缺陷；dev 后端单任务写路径降级为环境事实非回归，决策按钮接线由守门测试断言）。**产物**：arm64 dmg **399,552,703B** sha256 `ce35f320a57f21b8…`（无签名 adhoc；`.vite` 零条目 = 281 生效；WorkbenchView chunk 在产且 gov-overlay/flow-nav/ide-dims/s\/room\//ide.dims 全部标记在 dist 资产实测命中）+ win x64 zip **430,594,137B** sha256 `da62c780c1cf052b…`（unzip -t 零错、WorkbenchView chunk×2、`.vite` 零条目；nsis 步 `spawn -86` bad CPU type 失败——历史在案惯例纯 zip 规避，非交付物）。**本机换装**：/Applications 已装本批 dmg（CFBundleShortVersionString 0.7.23 + adhoc/TeamIdentifier=not set + 冷启动进程存活 + :8748 webui 200 + **生产 bundle #/app 三栏工作台完整渲染**[matrix-login 握手后场景条双入口/态势条/三栏/8 会话实测]——2.28 冷启动白屏教训的发版验证项闭环）。

> **2.29 — hermes-studio v0.7.23 升级轮（2026-09-18/19）** — **hermes-studio v0.7.22 → v0.7.23**（2026-09-18 发布，153 文件 +5059/-627：移动端持久终端会话 #3076/#3079、Coding Agent 澄清交互与群聊任务卡 #3080/#3085、会话置顶跨设备同步 #3091、App 通知恢复与 Webhook 订阅 #3090/#3093、ekko-studio npm 包与桌面品牌统一 #3084、DeepSeek 推理重放修复 #3078、MCP HTTP 传输别名 #3081、技能元数据空值 #3083）；hermes-agent v0.21.3 与 element-web v1.12.28 零升级。**patch regen 4**（纯净树试贴 248 hs patch 5 失败 → 双树三方合并再生 → 全新重放 247/247 零失败）：041/042（品牌行上游 Ekko 化随迁，品牌字段保 SwarmStudio + 版本随上游 0.7.23）、087（群聊 autojoin 与上游任务卡改动共存）、267（yml/cjs hunk 随迁；**terminal.ts 部分作废**——上游已把我方 spawn-helper 修复/PowerShell findShell/优雅降级收编进新模块 `services/terminal/runtime.ts`，PTY 会话上限仍由 patch 194 承载）。**新增 patch 2 + 退役 1**：314（server tsconfig exclude custom `__tests__`——在案 45+1 测试类型债不再阻打包链，生产端 custom 仍受 tsc 门禁、测试由 overlay vitest 覆盖）；315（**补上游缺键 `common.close`**——v0.7.23 ImagePreviewOverlay/MessageItem 引用未定义键，我方 i18n-coverage 门禁抓获）——**旋即经 308/309 相撲清偿退役**（并行会话的 308 首 hunk 已含同键，幂等去重后 inject 重放归零，280875a）。**门禁终态**：全新 inject **256/256**（series 257 条，315 退役）；server tsc **0 错**；overlay vitest **178 文件 1830 过/0 fail**；i18n-coverage **18/18**；kanban×3+avatar+matrix×6 焦点组 **91/91**；完整 build（openapi→client→tsc→build-server）EXIT=0；desktop build:main EXIT=0；上游全量 82 败为历史已知 overlay 改造面预期差异（基线同源）。**产物（未上传，用户指令）**：arm64 dmg **399,660,489B** sha256 `ab841c96f9f576d5…`（无签名 adhoc，`.vite` 缺席 = 281 生效；IdeTerminal/MessageQueue/LoopCockpit chunk 在产）+ win x64 zip **430,755,947B** sha256 `2143a723d207c239…`（unzip -t 零错）。**本机换装**：/Applications 已装 0.7.23（CFBundleShortVersionString 0.7.23 + 存活 35s 验证 + :8748 health `webui_version 0.7.23` / gateway running / bridge ready）。**产物基线（诚实注记）**：双产物内容 = main @ cd75e3a（M4c 终端分屏为止）+ 本轮升级（v0.7.23 + regen/314）；其后合入的 ZCode 视觉对齐批（33c0e88，设计令牌/布局形态）与 308/309 相撲清偿（patch 面去重，注入态净内容等价）**不在本批产物内**，随下一构建轮出包。**过程注记**：本轮与并行 IDE 会话共享 checkout，两度触发 electron-builder release/ staging 撞车（ENOENT app.asar）——按「等 pid 退出验产物」纪律化解，最终产物为本会话独立重出。

> **2.27 — matrix-teams 分布式管理轮（2026-09-17）** — 三上游 Latest 复核零升级（hermes-studio **v0.7.22** / hermes-agent **v0.21.3** / element-web **v1.12.28** 均为 GitHub 最新稳定；desktop 捆绑 runtime 0.21.3 不动）。本轮内容 = main 自 2.26（6982fb4）后合流，全部为 matrix-teams 分布式管理面（A 类 custom + i18n patch，零上游骨架 regen）：①**P1 注册房间与 Teams 管理**（af9be8a）——team registry store（发现/创建/写入/监听）+ 事件协议 parser 守门测试 + account tree projection adapter（ownership guard）+ 管理场景 Teams 管理页（d5332ee）+ i18n patch 288/289。②**P2 值守**（f225523/ffc0928）——房间值守分配面板 DutyAssignPanel + store 写入 + 群列表值守徽标 + i18n 290/291。③**P3 任务外派**（51a91a1/dc75f5d）——task dispatch store（聚合外派视图）+ 成员侧接收落地（kv 去重 + 回执）+ 外派列表 UI（轮询回执）+ i18n 292/293。④**终审 Important 修复**（05b7df1）——task-dispatch 监听绑 pinia scope（不随组件卸载）+ 历史回填恢复迟到消息 + 回填旗标按 client 实例维度判定（登出重登后同房间再次回填）。⑤**终审 backlog 九项清偿**（c9ae69e）——死 i18n 键清理/lastError 清错/投影清空/slug 去重/失败 UX/pending 中性文案（i18n 294/295）/in-flight 去重。非打包内容：多用户 Matrix 协作交付模拟 harness + 报告（cb448e7/8fcd4f3，scripts/sim 纯脚本）与报告配图修复（b2965c2）。**门禁**：全新 inject **239/239**（两上游树 pristine 起步，本轮零容错跳过）；server tsc 0 错；overlay vitest **169 文件 1729 过/0 fail**；上游 i18n-coverage 18/18；完整 build（openapi→vue-tsc -b→vite→tsc→build-server）EXIT=0；desktop build:main EXIT=0。**产物（未上传，用户指令）**：arm64 dmg **399,711,512B** sha256 `7553f9ed…c3e3e` + win x64 zip **430,755,857B** sha256 `20ba1022…3116`（均无签名，构建日志 skipped code signing / TeamIdentifier=not set；双产物内 `.vite` 零条目 = patch 281 生效实证；TeamsManagePanel/teams-adapter/IaShell chunk 在产）。**产物对账**：与 2.26 dmg 逐目录 du 对比，除 webui/dist +1.08MB（matrix-teams 内容）外其余目录零差异——dmg 容器 +18.8M 为打包层（HFS 分配/压缩序）波动，非内容增量。**本机换装**：/Applications 已换装本批 dmg（CFBundle 0.7.22 + 存活验证 + webui :8748 `{"status":"ok"}` + 装包 chunk 指纹与构建产物一致）。

> **2.26 — loop 多视图重构 + IDE zcode 对齐轮（2026-09-17）** — 三上游 Latest 复核零升级（hermes-studio **v0.7.22** / hermes-agent **v0.21.3** / element-web **v1.12.28** 均为 GitHub 最新稳定；desktop 捆绑 runtime 0.21.3 不动）。本轮内容 = main 自 2.25（7c8ea29/d8d6972）后三批合流：①**loop graph 多视图重构**（cade7b4，feat/loop-multiview）——LoopCockpitView 瘦身为壳 + 四场景（总览/管理/Code/运维，buildSceneChildren 双挂载单一构造器）：管理场景人员聚合条 + 看板内嵌 + 群栏目弱锚点（未指派 chip 非交互化）、Code 场景任务上下文条 + 文件/终端/上下文 IDE 三区、运维场景告警/分诊 + 值班台 + 快捷动作；终端/文件面板就地参数化（workspacePath 可选 props 缺省回落 store）；任务抽屉拉群弱锚点（建群预填 + 前缀匹配跳群）；i18n patch 283/284（zh/en，282 因撞号顺延空号）。②**09-17 24h 评审第五轮**（76de0b8，7 项高置信缺陷修复 + 4 条守门：ManageScene 筛选隔离、IDE i18n 快照/死选择器/拖拽泄漏、/ide 落点兜底、inject 顶层 realpath、series 207 注释）。③**IDE zcode 3.11.2 对齐缺口**（c1b913f，feat/ide-zcode-parity）：命令面板 + Git 面板 + 1:1 对照表收口（patch 285-287）。**门禁**：全新 inject **231/231**（273 agent 注入态容错跳过）；server tsc 0 错；overlay vitest **1648 过/0 fail**（160 文件中 1 文件为首跑时并行会话 matrix-teams 在途测试写入竞态，复跑 14/14 绿，非 main 内容面）；上游 i18n-coverage 18/18 + kanban/auth/matrix 焦点组 **92/92**；完整 build（openapi→vue-tsc -b→vite→tsc→build-server）EXIT=0；desktop build:main EXIT=0。**产物（未上传，用户指令）**：arm64 dmg **380.9M** sha256 `7c784cf8…2961` + win x64 zip **410.5M** sha256 `d0b7aab7…433a`（无签名 adhoc，TeamIdentifier=not set；装包 webui `.vite` 缓存缺席 = patch 281 生效实证；`loopScenes`/`commandPalette` 内容指纹在产验证）。/Applications 已换装本批 dmg（存活验证 + webui :8748 `{"status":"ok"}` + 装包指纹三验；MCP 进程群全部从新 bundle + 0.21.3 runtime 拉起）。注：构建后 main 另合入 sim 交付模拟 harness（cb448e7——scripts/sim 纯脚本、不进应用包，构建物内容与 main 现 tip 等价）；matrix-teams P1+ 仍在 feat 分支在途，随 2.27+。

> **2.25 — 构建工程修复轮（2026-09-16）** — 三上游 Latest 复核：hermes-studio **v0.7.22** / hermes-agent **v0.21.3** 零升级；element-web 参考实现 **v1.12.27 → v1.12.28**（2026-09-16 发布，无 patch 目标，纯参考基线跟进）。**核心修复：打包体积膨胀根治（patch 281）**——electron-builder 对上游根 `node_modules` 整目录直拷（extraResources filter 无构建缓存排除），980MB 的 `node_modules/.vite` dep-optimizer 缓存被整包扫进 DMG：2.24 轮缺陷产物 dmg 597.6M / x64 zip 622.2M（基线 399M / 430M，+45%）；patch 281 在 `packages/desktop/electron-builder.yml` 的 node_modules 复制过滤链追加 `!**/.vite/**` + `!**/.vite-temp/**`，重建后 dmg 381.1M / zip 410.8M 回归基线，且装包内 `webui/node_modules/.vite` 实测缺席。**同批产物内容修复**：2.24 会话的 0.7.22 构建 bundle 缺整个 ia2 路由树（`ia2.shell` 0 命中、LoopCockpitView/IaShell chunk 缺失 → AI协作中心全链接死）；本批从 main @7c8ea29 全新注入重出，IaShell-I4q_hl2v / LoopCockpitView-aIjQ8nOh / IdeShell-dSVpA_Ch / routes-4Nr_56rv chunk 齐全，`ia2.overview` 路由注册在产；含 main 累积内容——IDE 工作台 /ide（patch 276-280，LoginView-DjI3Wo9R 含 `"/ide"` 落点）、登录页空白修复（patch 249 `{'@'}` 转义 + i18n-message-compile-gate 守门）、serve-server dev 修复（7c8ea29）。**门禁**：全新 inject **226/226**（273 agent 注入态容错跳过）；server tsc 0 错；overlay vitest **146 文件 1592 过/0 fail**；i18n-coverage 18/18 + avatar/kanban 47/47 + matrix ×6 30/30（上轮在案的 matrix-login-session 抖动未复现）；完整 build EXIT=0。**产物（未上传，用户指令）**：arm64 dmg **381.1M** sha256 `fc61590e…0aaef` + win x64 zip **410.8M** sha256 `f300f15b…a1588`（无签名 adhoc，TeamIdentifier=not set；带毒缺陷产物 597.6M/622.2M 归档 release/prev-2.24-defective/）。win nsis 副产物目标在 zip 完成并校验后失败（非交付物，惯例纯 zip 规避 wine）。/Applications 已换装本批 dmg（存活验证 + webui livez + 装包 chunk 指纹三验）。

> **2.24 — hermes-studio v0.7.22 升级轮（2026-09-16）** — hermes-studio **v0.7.21 → v0.7.22**（2026-09-16 02:15 UTC 发布，92 文件 +2432/-201）。核心：**standalone task-plan MCP**（每轮上下文的独立任务计划 MCP，#3053）、**Studio MCP 全局 launch 注入**（coding-agents 全局启动也带 Studio MCP，#3055）、**agent bridge socket 路径过长回退 TCP**（Unix 域套接字路径超限自动回退，长用户名/嵌套目录场景不再起不来）、**Studio-managed Claude OAuth for Hermes Bridge 修复**（#3033）、**DSH plugin manifests 声明版本**、**Ekko MCP HTTP transport 别名归一**、**Ekko Chat tool-result 配对保持**、**OpenRouter 归因统一为共享模块常量**、**grok runtime config 多行值保持**、**Hermes runtime browser bundles 校验**（含 0.21.3 浏览器安装检查模块化适配）、**apikey domain env 正则跨行误匹配修复**、**coding agent PATH 与缺失可执行文件处理**（#3044）、**thinking 指示器显示 agent logos**（#3052）。hermes-agent 仍 **v0.21.3**、element-web 仍 **v1.12.27**（均 Latest 零升级）。**desktop 捆绑 runtime pin 0.21.0 → 0.21.3**（patch 207：tag hermes-0.21.3-runtime / v2026.9.14 / 345cd2b0…；上游 v0.7.22 的 install-hermes 已适配 0.21.3 浏览器检查模块拆分；runtime release 资产 mac-arm64 518MB 等四平台在 EKKOLearnAI/hermes-studio 仓）。**patch 侧**：regen 3 个——042（版本行随上游 0.7.22、品牌字段保持 SwarmStudio）、144（bridge stderr 捕获与上游 OpenRouter 归因共享模块化共存，0 冲突自动合并）、195（fleet-tap 注销块与上游 close() 新增 finishTaskPlanRun abort 清理共存）；207 改名 207-desktop-runtime-pin.patch 并升 pin。纯净 v0.7.22 树全量重放 **0 失败**（214 studio patch 干净套用 + 6 agent patch 路由跳过，agent 树未动）。**门禁**：inject 220/220（manifest 计数；agent 侧 273 因树处注入态已知容错跳过）；server tsc 0 错；overlay vitest **140 文件 1571 过/0 fail**（基线持平）；上游 kanban×3 + auth-routes-avatar + i18n-coverage 62/62（i18n 18/18）；matrix ×6 30/30；上游完整 build（openapi→vue-tsc -b→vite→tsc→build-server）EXIT=0。本轮基线含 main @3ed4bb8（登录落点改 AI 协作中心，patch 274/275）。**追加修复（2026-09-16 晚）**：登录页空白缺陷——patch 249 的 matrix 登录/用户管理文案含裸 `@`（`@user:matrix.example.com`，zh/en × login.matrixUsernamePlaceholder / users.matrixUserIdPlaceholder 共 4 条），vue-i18n 把 `@` 当链接消息语法，登录态过期首次渲染 LoginView 时编译抛 INVALID_LINKED_FORMAT(code 10) 渲染中断 → 整页空白；改为字面量转义 `{'@'}`，并新增全量 locale 消息编译守门测试（i18n-message-compile-gate，11 locale 逐条过 @intlify/message-compiler；注意 baseCompile 不传 onError 会静默丢错，守门必须显式抛）。装机热修 dist 后需清 `~/.hermes-web-ui/cache`（哈希资产 Cache-Control immutable，改内容不改文件名则缓存不失效）。

> **2.23 — hermes-agent v0.21.3 升级轮（2026-09-16）** — hermes-agent **v0.21.2 → v0.21.3**（tag v2026.9.14，2026-09-14 发布：1036 非 merge commits / 2642 文件 / 338 PRs 的 rollup 窗口）。核心：**远程 dashboard 会话刷新风暴不再踢线**（cookie gate 与 desktop bearer 双路对同一轮换 refresh token 合流，唤醒风暴不再触发 reuse 检测整会话吊销）+ **长活进程 state.db 重复写句柄泄漏修复**（gateway/desktop/ACP/CLI 读端只读挂载、写端共享注册表句柄——本机长期挂机场景直受益）；附带 server→client JSON-RPC 与 Pydantic wire-contract 注册表、全模型 reasoning-effort 选择器、OpenRouter OAuth PKCE、HEIF/HEIC/AVIF 解码、MCP OAuth refresh token 绑定 issuer 等（上游明言完整清单随 v0.22.0 归档）。hermes-studio 仍 **v0.7.21**、element-web 仍 **v1.12.27**（GitHub Latest 零升级）；desktop 捆绑 runtime pin 维持 **0.21.0**（patch 207 不动）。**patch 侧**：regen 2 个——118（上游 create_profile 重构为隐藏 staging 目录一次性 rename 发布（防多路复用器收编半成品树），`_seed_run_trace_plugin` 随迁 staging 前置生效；二轮修正：`_ensure_run_trace_enabled_in_config` 裸 `yaml.safe_load` 撞上新 config 读取守卫（raw 读须走 owner 原语），改为 `read_user_config_raw(config_path)` 写回往返，全新树 6 patch 重放 + 守卫 2/2 + profiles 140 复绿）；117（上游 #106342 看板项目作用域 worktree 继承 + workspace 逻辑拆分 kanban_db_workspace.py 并加严 dir 必须绝对路径：overlay 默认 dir 收窄为**普通板生效**（项目板保持上游 scratch→worktree 继承流），dir 无路径时兜底托管 per-task 工作区 `workspaces_root/<id>`）；新增 **273**（4 个上游测试显式钉 `workspace_kind="scratch"`——测试对象是 scratch 清理/回滚语义，不应依赖默认 kind）；inject.mjs 路由扩展 `tests/hermes_cli/` → agent（apply/reverse 双侧）。**门禁**：inject 218/218；server tsc 0 错；overlay vitest **137 文件 1569 过/0 fail**；i18n-coverage 18/18；上游 build（vue-tsc -b + vite）EXIT=0；desktop build:main EXIT=0；agent 焦点组（profiles 140 / kanban CLI+db+boards+board-project+projects 全绿，其中 5 个上游测试在纯净 v0.21.3 树全过、注入树初版全败的回归经 117/273 根治后复绿）；api_server 焦点组 137 过 + 健康探测定向 8 过（patch 250 面）；agent 全量套件实测：跑至 43%+ 零失败后挂死于网关慢段（50 分钟零输出）判停终止；**替代口径 = hermes_cli 全目录 4159 用例：4068 过 / 61 skip / 30 败**，其中 18 个瞬时（静默复跑自愈）、12 个稳定失败经纯净树/补丁重放树双对照定性为**共享工作树环境互作**（config/clamps/env-export/gmi/provider-seam 面，与 patch 目标零交集，双对照树同 venv 全过）；hermes_cli 全目录此前另一轮（重放态）199 过 / 12 败中守卫 1 败即上文 118 真发现，已修。agent .venv 补装 `agent-client-protocol==0.9.0`（v0.21.3 新增 acp 依赖，收集期 11 错→清零）。**并行会话合流**：本轮升级与本机另一 loop-mind-3d 会话共享 checkout 交错推进——其三修复（7babe82/c7e162c/16b7160）落入本 feat 分支、24h 审查五项修复（0c32284：渲染崩溃/资源泄漏/流回收/写入链路/跨端兜底）落 main，merge 176efca 全部并入 2.23 内容（bundle 断言 `lcp-panel__subhead`/`lcp-kpi--alert` 在产验证）。**产物（未上传，用户指令；重建轮）**：首构建不含 0c32284（其提交晚于首构建），已从合并后 main 重建——arm64 dmg 398.7M sha256 `f712bead…648f` + win x64 zip 429.8M sha256 `30f5f229…2807`（无签名 adhoc；首构建 380.0M `ed50c6ac…` / 409.7M `6c72c1a7…` 归档 release/prev-2.23a/）。/Applications 已换装重建轮 dmg（存活验证 + webui :8748 livez ok + LoopCockpitView-DTgNUY3L 新 chunk 实际服务 + TeamIdentifier=not set）。
SwarmStudio **2.21**（基于 hermes-studio v0.7.21 + hermes-agent v0.21.2 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.0）

> **2.22 — 循环驾驶舱重设计为活动思维大脑（2026-09-15）** — 用户裁决：循环驾驶舱是一个**动态增长的活动思维大脑**，不是人工编排的机械控制台。main 演进 a88fc52 → 6b1c12d（merge feat/loop-mind）。**变更**：①中央可视化由 LoopGrowthViz 雷达树图重设计为 **MindViz 思维大脑**——核心神经元（外壳膜波纹 + 核呼吸）居中，思想核（循环/自建图）在皮层散布带稳定哈希定位，每次运行生长为突触末梢神经束（1..3 条有机贝塞尔分支）。②**自适应生长语义**：末梢分支半径随业务阶段权重推进 + 迭代加成壮大；突触可塑性——复用强度（近期运行数）驱动边宽/不透明度渐变，常用通路视觉增强、新突触细如丝；**记忆脉冲**（spark/interrupt/emerge 浮现→褪色）承载时间生长感，事件不是画出来而是涌现后缓慢褪色。③**去人工编排**：驾驶舱移除新建循环向导与编排区主入口（`/app/orchestrate` 路由保留，移出驾驶舱主链）；活大脑只读观察导航——点击思想核/末梢去看运行状态。④退役删除 `growth.ts`/`LoopGrowthViz.vue`/`growth-adapter.test.ts`；新增 `mind.ts`/`MindViz.vue`/`mind-adapter.test.ts`（12 断言：确定性/分组/阶段→半径单调/可塑性/脉冲稳定/边完整性），cockpit-view 更新（含"无人工编排入口"守门）。⑤i18n patch 254/255（loopMind.* zh/en，其余语言 en 回退）。**上游零升级**（v0.7.21 / v0.21.2 / v1.12.27 Latest）。**门禁**：overlay vitest 135 文件 **1519 过/6 skip/0 fail**；i18n-coverage 18/18；上游 build（vue-tsc）EXIT=0；overlay client build EXIT=0 + bundle 断言（lmv chunk 在产、lgv/ia-nav 零残留）。**产物**：mac arm64 dmg + win x64 zip（无签名 adhoc），指纹见 release 注记。
SwarmStudio **2.20**（基于 hermes-studio v0.7.21 + hermes-agent v0.21.2 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.0）

> **2.21 — 循环驾驶舱单页重构（2026-09-14）** — 用户裁决：loop graph 页面去多菜单、整合为一个智能驾驶舱单页（动态循环生长图）。main 演进 f260499 → 875e18b（merge feat/loop-cockpit）。**变更**：①`/hermes/loop`（AppSidebar「循环工程图」入口，冻结不动）与 `/app`（登录默认落点）合并渲染同一个 `LoopCockpitView` 单页；退役删除 `LoopSpineView`/`OverviewView`。②IaNav 六区域菜单栏退役；编排/运行/介入/工作项/沟通路由全保留（深链与兼容守卫零变化），改经驾驶舱页头动作区（新建循环/编排/运行中心 + 溢出菜单）与子页 slim 页头（返回驾驶舱）进入。③中央**动态循环生长图**：核心常脉动、循环/自建图落内环、每 run 生长为外向分支且**分支长度 = 业务阶段进度**（阶段推进经 /graph 订阅实时生长）、running 粒子流 + 节点呼吸、完成态绽放、雷达扫描线；`prefers-reduced-motion` 全量降级。④KPI 条（活跃循环/运行中/待介入/7日完成/7日均耗时）+ 介入收件箱 + 循环面板（run/pause/delete 带确认）+ 工作项状态分布 + 今日计划——原总览功能收编不丢失。⑤workspace 流生命周期由 IaShell 移入驾驶舱视图（两挂载点行为一致）。⑥i18n patch 252/253（loopCockpit.* zh/en，其余语言 en 回退）。**上游零升级**（三上游仍为 v0.7.21 / v0.21.2 / v1.12.27 Latest）。**门禁**：overlay vitest 135 文件 **1516 过/6 skip/0 fail**（新增 growth-adapter 11 / cockpit-view 12 / ia-shell 5 组守门，删 ia-nav/overview-components 旧测试）；上游 i18n-coverage 18/18；上游 `npm run build`（含 vue-tsc -b）EXIT=0；overlay client 构建 EXIT=0 且 bundle 断言 LoopCockpitView/IaShell chunk 在产、ia-nav/loop-spine 类零残留；clean/inject 重放 198/198。**产物**：mac arm64 dmg + win x64 zip（双构建物，无签名 adhoc），指纹见 release 注记。
> **2.22 后增量（未发布，2026-09-15 全面排查轮）** — 用户指令：全面排查并解决 Windows 与 Linux（麒麟）平台兼容性问题与 ACP 调用问题。三路并行深扫（ACP 调用链 / 全库平台敏感点 / overlay patch 交集）定位 12 处实际缺陷，落 **patch 265-270（6 个新 patch）**，全部经全新树 clean→inject 215/215 复现。**ACP 调用（coding-agents/dsh，overlay 首次进入该模块）**：265=win32 环境变量过滤大小写归一（`Path`/`windir` 原始大小写被精确匹配 allowlist 静默丢弃）+ ACP stdout 非 JSON 行容错（cmd shim 横幅/杀软注入不再杀整个 turn；64 条上限防静默吞协议破坏）+ pnpm 缺失识别扩 cmd.exe/PowerShell 中英文报错（原 `/pnpm not found|ENOENT/` 在中文 Windows 误报 422）；266=精简麒麟镜像无 `which` 时 findCommandPaths/commandExists 兜底 PATH 直扫（新文件 command-path-scan.ts，含 win32 PATHEXT 展开）+ 桌面 PATH 增补表补 `~/.local/share/pnpm` + Linux 终端候选补 mate-terminal/qterminal/deepin-terminal（麒麟 UKUI 默认 mate-terminal，原报"No supported Linux terminal"）+ scoped runs 目录 hash 64→16 hex（Windows MAX_PATH 减压 48 字符）。**Desktop/打包**：267=node-pty Linux 打包修复——extraResources 增保留 `build/Release/spawn-helper`（Unix pty.spawn 硬依赖，原过滤规则丢弃它 → Linux 内置终端必坏）+ afterPack 增 sharp/@img 平台裁剪与 spawn-helper exec 位恢复 + terminal.ts 修权门槛 darwin→全 POSIX；268=麒麟 AppImage/deb 沙箱回退——无 SUID chrome-sandbox 且禁 unprivileged userns 时 entry.ts 自动 `--no-sandbox` 重启一次（纯决策函数 linux-sandbox.ts，带防循环）；269=Linux 主进程文件日志（原仅 win32；XDG `~/.config/<name>/logs/`）；270=cli-shim Linux GUI 启动无 SHELL 时写 `.bash_profile`/`.bashrc`（原只写 `.profile`，交互 bash 不读 → `ekko-studio` 命令"装了但找不到"）。**测试**：新增 3 守门文件 29 用例（coding-agents-cross-platform 11 / after-pack-combined 12 含临时目录真实执行钩子的集成断言 / linux-sandbox 6）；**修复旧 drift**：node-pty-prebuild-prune.test.ts 自 patch 127 钩子改名后指向不存在文件、纯函数断言长期静默 skip——重写为 after-pack-combined.test.ts。**新目录 custom/upstream-compat/**：跨仓边界测试专用位（custom/server 被符号链接进上游 server/src/custom，其 tsc 视角下相对 import 上游模块解析错位——"custom→upstream import 禁令"的测试侧镜像）。**门禁**：server tsc 0 错（曾拦下测试文件顶层 await 与符号链接 import 两处真问题）+ desktop build:main 0 错 + overlay vitest **139 文件 1569/1569** + i18n-coverage 18/18。**遗留（非代码可解，需构建/发布侧跟进）**：①Linux 运行时资产（hermes-runtime-linux-x64 tarball）从未产出，Linux 包首启下载必 404；②麒麟 V10 glibc 2.28 vs Electron 42/PBS Python 需 ≥2.31，Linux 版须在目标基线构建；③deb 仅 x64，arm64（鲲鹏/飞腾）仅 AppImage（沙箱问题已由 268 缓解）；④electron-updater 在 deb 安装下无法自更新；⑤sharp 为运行时零引用的传递依赖（裁剪属包体卫生非功能修复）。 — 用户裁决：loop graph 页面去多菜单、整合为一个智能驾驶舱单页（动态循环生长图）。main 演进 f260499 → 875e18b（merge feat/loop-cockpit）。**变更**：①`/hermes/loop`（AppSidebar「循环工程图」入口，冻结不动）与 `/app`（登录默认落点）合并渲染同一个 `LoopCockpitView` 单页；退役删除 `LoopSpineView`/`OverviewView`。②IaNav 六区域菜单栏退役；编排/运行/介入/工作项/沟通路由全保留（深链与兼容守卫零变化），改经驾驶舱页头动作区（新建循环/编排/运行中心 + 溢出菜单）与子页 slim 页头（返回驾驶舱）进入。③中央**动态循环生长图**：核心常脉动、循环/自建图落内环、每 run 生长为外向分支且**分支长度 = 业务阶段进度**（阶段推进经 /graph 订阅实时生长）、running 粒子流 + 节点呼吸、完成态绽放、雷达扫描线；`prefers-reduced-motion` 全量降级。④KPI 条（活跃循环/运行中/待介入/7日完成/7日均耗时）+ 介入收件箱 + 循环面板（run/pause/delete 带确认）+ 工作项状态分布 + 今日计划——原总览功能收编不丢失。⑤workspace 流生命周期由 IaShell 移入驾驶舱视图（两挂载点行为一致）。⑥i18n patch 252/253（loopCockpit.* zh/en，其余语言 en 回退）。**上游零升级**（三上游仍为 v0.7.21 / v0.21.2 / v1.12.27 Latest）。**门禁**：overlay vitest 135 文件 **1516 过/6 skip/0 fail**（新增 growth-adapter 11 / cockpit-view 12 / ia-shell 5 组守门，删 ia-nav/overview-components 旧测试）；上游 i18n-coverage 18/18；上游 `npm run build`（含 vue-tsc -b）EXIT=0；overlay client 构建 EXIT=0 且 bundle 断言 LoopCockpitView/IaShell chunk 在产、ia-nav/loop-spine 类零残留；clean/inject 重放 198/198。**产物**：mac arm64 dmg + win x64 zip（双构建物，无签名 adhoc），指纹见 release 注记。
SwarmStudio **2.19**（基于 hermes-studio v0.7.19 + hermes-agent v0.21.2 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.0）

> **2.20 后增量（未发布重建轮，2026-09-14）** — main 演进 85e4c2a → bf16930/d5c1f40（patch 250：AI 协作中心顶栏健康探测仅展示 channel）→ 7fa1260/4b7473a（runss 修复：运行中心/介入中心 listRuns URL 误拼 `/api/graph/runss` 致实机 404，守门测试补 2 断言）。三上游零升级（hs v0.7.21 / agent v0.21.2 / ew v1.12.27 均为 GitHub 最新稳定）。三上游门禁重验：overlay vitest 133 文件全绿（1504 过/6 跳过；期间修复并行会话删除 worktree 遗留的 custom 符号链接断链）。构建物按用户指令**暂不上传** GitHub / ModelScope，本机产物对账：arm64 dmg（2026-09-14 12:49，391.4M，无签名 adhoc）+ arm64 zip（12:43）+ **win x64.zip 重建（13:11，410.3M，sha256 `ab6207a5…d072`，含 patch 250 + runss 修复；旧 09-13 包已作废）**。/Applications 已换装 12:42 构建（内容三验：无 runss typo 串 + CockpitView 含 loaded_platforms 投影 + webui :8748 `{"status":"ok"}`）。注：tag `v2.20`（→ d5c1f40）发布资产为 85e4c2a 内容，runss 修复在其后；下轮发布若要 4b7473a 内容须重建双资产换挂。
SwarmStudio **2.18**（基于 hermes-studio v0.7.19 + hermes-agent v0.21.1 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.0）
SwarmStudio **2.17**（基于 hermes-studio v1.0.2 + hermes-agent v0.21.1 源码跟踪 + overlay 二次开发；desktop 捆绑 runtime 0.21.0）
SwarmStudio **2.16**（基于 hermes-studio v1.0.2 + hermes-agent v0.21.1 源码跟踪 + overlay 二次开发）
SwarmStudio **2.15**（基于 hermes-studio v0.7.18 + hermes-agent v0.21.0 源码跟踪 + overlay 二次开发）

> **2.20** — hermes-studio 升级轮（2026-09-13）：hermes-studio **v0.7.19 → v0.7.21**（14 commits / 261 文件：DSH（DeepSeek Harness）集成三件套——DSH chats 接入 / Web 插件面板 / Agent presets；DSH 配置 runtime Windows 启动修复；apikey domains 持久化启动任务修复；bridge session-key helpers 带 fallback 导入；移除不支持的 OpenCode compact 命令；Linux 图标圆角修复；Docker coding agent 安装持久化；全局 coding agent 用量与模型归因修复；Grok session 设置保留与刷新；Pi MCP 适配器自装时跳过捆绑 + 停止 pin Pi 包）。hermes-agent 仍 **v2026.9.11 (v0.21.2)**、element-web 仍 **v1.12.27**——均已最新稳定，零升级。desktop 捆绑 runtime pin 维持 **0.21.0**。
> patch regen：**5 个**——042（手解：version 行取上游 0.7.21 / 品牌字段取 ours）+ 102/135/137/201（三方合并自动解）；138/197/234 为级联失败，前置修复后自然落位。验证：泄漏检查（target vs prog 差异 ⊆ upstream 变更集）+ 全新树全序列重放 0 失败 + inject 190/190 + server tsc 0 错 + overlay vitest 1489 通过/6 跳过（与基线一致）+ upstream patch 关联测试 287/288（1 失败为 patch 188 本地优先设计在本机的既有环境依赖行为，`HERMES_DESKTOP_USE_LOCAL_HERMES=0` 下 16/16 全绿）+ 真构建（openapi+vue-tsc+vite+server tsc+build-server）exit 0。构建物 mac arm64 dmg + win x64 zip 仅本机制作与安装，**暂不上传** GitHub / ModelScope。

### 2.20 明细

- **DSH（DeepSeek Harness）集成承接**：上游 0.7.20/0.7.21 主线为 DSH 集成（c3bc2724 chats/Web plugins/Agent presets + cb716634 Windows runtime 修复）。overlay 侧 patch 体系无 DSH 冲突面，全部自然吸收。
- **升级面收敛**：本次 upstream 变更 261 文件中 33 个与 patch 目标交集，实际冲突仅 5 patch；`packages/desktop/src/main/paths.ts` 上游仅改 Linux 图标文件名（iconLinux.png），overlay 运行时优先级体系（126/145/188/207）不受影响。
- **patch 102/201 的 emptyStateAgents 语境迁移**：上游把群聊空态 agent 列表的 OpenCode 位替换为 DeepSeek Harness（deepseek.svg），两 patch 的横幅/修复逻辑在新语境下重新落位。

> **2.19** — overlay 功能轮 + agent 源码跟踪升级（2026-09-12）：P4 可视化编排器全量合入（画布编排 / 自建 spec 起跑 / 审批 Always-allow / 台账 48 条清偿）+ cockpit 平行共存双入口 + 24h 审查修复 + Loop 入口两轮往返终态（Loop Engineering 按钮还原旧弹窗冻结；顶栏 "Swarm Studio" 字样新增为循环工程图页入口）。hermes-agent **v2026.9.7 (v0.21.1) → v2026.9.11 (v0.21.2)**（986 commits / 1650 文件 +103473/−14021：state.db 损坏分级与 FTS 修复簇（corruption 分类 / 隔离 / lost_and_found 挽救 / sessions repair --check-only 非零退出）、DeepSeek Flash 1M 窗口 + 原生视觉、desktop 本地媒体 range 请求与玻璃表面、local-models GPU 常驻推荐、web 损坏库 503 节流、revert Collective Wisdom V1）。hermes-studio 仍 **v0.7.19**、element-web 仍 **v1.12.27**——零升级。desktop 捆绑 runtime pin 维持 **0.21.0**。

### 2.19 明细

- **P4 可视化编排器**：T1 GraphSpec 元数据 + analyzeGraphSpec 死图检测四铁律；T2-T4 spec-runtime 编辑器节点注册表（plan 三出口 / Best-of-N fan-out / converge 选优 / gate 白名单）+ 自建 spec 起跑 REST + specs 校验/删除/origin；T6-T8 编排器客户端（画布 / 面板 / 守卫 / 导入导出 / 试跑 / 容器框 + 迭代徽标）；T9 审批 Always-allow 按类型记忆（runcenter 自动放行留痕 + 撤销防竞态 + 舰队审批 always 档）；T10/T11 台账服务端/前端批清偿；T12 台账收口核销（48 条逐条处置）。IaNav 底部用户设置入口（齿轮直达 /hermes/settings）。
- **cockpit 平行共存（P4 用户裁决）**：/app IA 与 AI 协作中心（cockpit）双入口共存——视图层 53 文件复原、路由嵌套归位（patch 240）、侧栏双入口（patch 241）、守卫放行、RETRO 回退开关保留。
- **24h 变更审查修复**（fix/24h-review-findings，20 项发现 P0×1 / P1×4 / P2×15 中 16 项修复合入）：gateCommands 模板注入面收口（P0）、graph history 尾窗 latest 语义、日程弹窗双 store 断裂、always-allow 跨面板防重发、specs 删除先持久后内存 + POST /specs id 形状守门、Matrix 客户端键控池、dotenv/inject 面等；2 项经用户裁决不修（always-allow 粒度、matrix-login 公开覆写）。
- **Loop 入口终态（两轮往返）**：a019910 将 Loop Engineering 按钮改导航 /hermes/loop → d3a3d7c 按用户裁决还原旧 LoopModal 弹窗（冻结，再改须先问用户）；终态新增顶栏 "Swarm Studio" 字样入口（5855502）：点击 / Enter 导航 /hermes/loop（hermes.loop），守门测试三断言固化（点击导航 + 键盘可达 + 按钮冻结 emit 不走路由）。
- **hermes-agent v0.21.2 源码跟踪升级 + patch 117 regen（混合解）**：保留上游 `workspace_kind: Optional[str] = None` 继承模型，"默认 dir" 意图收进 `create_task` 的 None 回退行（kanban_db.py ~L1272）+ schema DEFAULT 'dir'（~L863）；patch 从 3 文件缩为 2 文件 3 hunk（kanban_swarm.py 的 create_swarm 默认值改动随上游继承模型吸收，不再需要）。
- **patch 系列 180 → 190**：新增 236-245（236/237 编排器 i18n zh/en、238/239 IaNav 设置入口 i18n zh/en、240 cockpit 平行路由、241 侧栏双入口、242/243 Always-allow i18n、244/245 Fleet always i18n）；无其他 regen。
- **验证门禁**：overlay vitest 131 文件 **1489 过 / 6 skip / 0 fail**（含顶栏入口守门 3 断言新增）；上游 `vue-tsc -b` EXIT=0；全系列 190/190 inject 干净落位（26dcc34a 轮实测）；运行面实测：launchd 监管 gateway running、5 platforms connected、kanban 22 任务可读（agent CLI 直读）。
- **构建物**（2026-09-12，未上传 GitHub / ModelScope，按既定指令）：`SwarmStudio-0.7.19-arm64.dmg` 391,055,844 B（sha256 `e7f2a19964c4edc9884dedfa7407b22269fe43f4abfc577e071ca9f79f24f336`，无签名 adhoc / TeamIdentifier=not set 实测）+ `SwarmStudio-0.7.19-x64.zip` 429,827,893 B（sha256 `5b1d79ece2cd4300f24fbf18715056f02ef3233a75bfe8360209e95395fadcd5`），位于 upstream/hermes-studio/packages/desktop/release/。本机 /Applications 已换装 2.19（xattr 清隔离；webui :8748 健康端点 status ok、gateway running、5 platforms connected；发行包内置顶栏 "Swarm Studio" 入口实测——CockpitView bundle 含新入口锚串）。

> **2.18** — upstream 升级轮（2026-09-11）：hermes-studio **v1.0.2 → v0.7.19**（= v1.0.3 内容 + 0.7.19 版本切割，17 commits/159 文件 +4179/−323：OpenCode session headers 修复 #2996、mobile health data agent bridge #2972、Studio 公告对话框 #2989、会话列表按类别分页 #2977/#2982、Doubao TTS 语速控制 #2978、codex 多行 TOML 配置保留 #2969、workspace 树无隙折叠 #2965、后台委派保留侧栏活动 #2961、Ekko CLI/域名统一 + 圆角图标 #2980、Chromium profile 跨重命名保留 #2979、MCP/Windows 启动修复 #2988）。hermes-agent 仍 **v2026.9.7 (v0.21.1)**、element-web 仍 **v1.12.27**（v1.12.28 仅 rc）——零升级。desktop 包版本随上游 **0.7.18 → 0.7.19**（产物名 SwarmStudio-0.7.19-*，与 2.16/2.17 的 0.7.18 同名产物明确区分）。runtime pin 维持 **0.21.0**。

### 2.18 明细

- **patch 系列 177 → 180**：regen **11**（002 dashboard-env 文档块叠加上游 relay 域名切换；023 chat store import 双向扩展合并；025 登录页 logo-debrand 保持（上游加圆角样式随块删除）；042 版本行取上游 0.7.19、品牌字段保持 SwarmStudio；043 采纳上游 `configureDesktopIdentity` 重构替代我方 inline profile 保留块；088 上游新增 `countSessions` 与我方 `listSessionIdsByUserId` 共存；089/094 chat store 上下文漂移重生成；177 cli-shim 品牌串 7 处保持 SwarmStudio；195 上游 mobile-health import 与我方 fleet-tap import 共存；201 修复重生成丢失的 custom-modules.d.ts）+ 新增 **3**（**233** desktop-identity setName 翻回 SwarmStudio；**234** 删除上游侧栏重构后死代码 openMatrixChat（TS6133，matrix 入口由 ia2 /app/comms 内联路由承接）；**235** 上游 v0.7.19 新增 sessions 测试断言适配我方 116 includeChildren 四参扩展）。
- **2.17 以来 main 并入的 overlay 功能首次进构建**：R1 Brief Matrix 投递（登录会话本机落盘 + 三段式每日 Brief + Matrix 投递 + gateway 凭据链 + HOME_ROOM 回落）、P3 IA 六区域导航（/app 路由树 + 总览首屏 + 介入中心 + 编排区实装 + 工作项↔run 追溯 + observer/engine 卡片）。
- **验证门禁**：重放树 180/180 干净落位；inject 180/180；overlay vitest 110 文件 **1203 过/6 skip/0 fail**；上游完整 build（openapi + vue-tsc -b 严格门禁 + vite + server tsc + build-server）exit 0；上游新增测试 sessions-controller + studio-announcements **84/84**。
- 已知沿用（2.16 决策）：非品牌关键面的上游 Ekko 文案（~600 处，i18n locale 与辅助字符串）保持上游原文不逐条替换。
- **构建物（2026-09-11，未上传 GitHub/ModelScope，按用户指令）**：`SwarmStudio-0.7.19-arm64.dmg` 390,539,182 B（sha256 `6af9aaa4d8216cf7c70bce891a10b3c86e19f34ad688feb5973df392a7d00abc`）+ `SwarmStudio-0.7.19-x64.zip` 429,350,650 B（sha256 `c1dce287fa65fd253fa24f7ba964dcd4f9ab6415fd841dea6ecd84db45d404cc`），位于 upstream/hermes-studio/packages/desktop/release/。本机 /Applications 已装 2.18（0.7.19，webui :8748 HTTP 200 验证通过）。

> **2.17** — 三 upstream 复核（2026-09-10）：hermes-studio 仍 **v1.0.2**（Latest 标记在 v0.7.18 为上游维护者误置，v1.0.2 为实际最新）、hermes-agent 仍 **v2026.9.7 (v0.21.1)**、element-web 仍 **v1.12.27**（v1.12.28 仅 rc）——**零 upstream 升级**。本版为 **overlay 自有功能轮**：AI 协作中心 loop graph 彻底重构三期（P0 内核 + P1 生产切换 + P2 运行中心）全部合入 main（b556bdc → 209ecee，31 commits + P2 squash），patches 148 → **158**（新增 201-212 共 11 条，无 regen）。desktop 捆绑 runtime pin 0.20.6 → **0.21.0**（P2 会话 T5）。

### 2.17 明细（overlay 侧）

- **Loop Graph 彻底重构**（spec: docs/superpowers/specs/2026-09-09-loop-graph-aihub-redesign-design.md）：
  - **P0 图执行内核**：GraphSpec 可序列化 DSL + 守卫回边编译期校验、声明式谓词求值器 PredicateExpr、EventLogStore append-only 事实源（node:sqlite 内置驱动）、CheckpointManager 事件日志驱动 + 检查点 fork、四层有限终止 + join 屏障 + fail-branch + 真 resume、HITL 闭环
  - **P1 生产切换**：LoopInstance→GraphSpec 编译器（六节点拓扑 + 守卫 repair 回边）、五阶段节点工厂、R2 workspace 上下文注入（GRAPH-CONTEXT.md）、RunSpawner 调度收敛、patch 202 生产装配（routes.ts 挂 graphAssembly + GRAPH_ENGINE 三态分流）、graph REST/Socket 真实化 + 数据迁移 + e2e；终审修复波 14/14（router 挂载/scheduleLoop 建环/socket 惰性绑定/verifier-bridge 审批闭环等）
  - **P2 运行中心**：调度收尾（cron 自启/停滞熔断/socket 补试）、interrupt 72h 超时策略（escalate/auto-approve/fail）、graph_specs 表化 + judge pending、persistence 真实 kanban 写入（幂等 + 失败走 repair）、运行中心列表（双轴/合法操作集/待我处理排序）、运行详情（执行图画布 + 时间轴回放 + 三级分辨率）、节点检查器 + 介入收件箱（peek/attach/审批/两态归档）、R1 每日 Brief（三段式结构化汇总 + Matrix 投递）
  - GRAPH_ENGINE 默认 legacy（shadow 浸泡后切 on）
- **登录页默认值**（patch 025）：`@swarm:matrix.test` / `TestPass123!` 预填
- **desktop 捆绑 runtime pin 0.20.6 → 0.21.0**（T5）

### 2.17 验证门禁

inject 158/158 → server tsc 0 错误 → overlay vitest **1015 pass / 6 skip / 0 fail**（104 文件；较 2.16 的 560 净增 455，P0-P2 新测试）→ `npm run build`（vue-tsc -b 严类型门禁 + vite + server tsc + build-server）全绿 → electron-builder mac dmg + win x64 zip 各自独立 invocation 成功。

### 2.17 构建产物（**不上传**，sha256 留档）

```
d3e283b4db791268a1ca8e422b76b351a1b47e689abae1598da88e4c829cba49  SwarmStudio-0.7.18-arm64.dmg
d0b6594613174a6cad3b07eda6fa0603480ccef73d7e6e4e5b25143249d567d1  SwarmStudio-0.7.18-x64.zip
```

（按指示本版 mac arm64 dmg + win x64 zip **不上传** GitHub Release 与 ModelScope；desktop bundle 版本号维持上游 0.7.18（v1.0.2 上游 quirk），与 2.16 同名，以 overlay 版本 + sha256 区分。）

> **2.16** — hermes-studio v0.7.18 → **v1.0.2**（2026-09-09 发布的 Latest；15 commits、301 文件 +9281/−3545：上游品牌重塑 Ekko Studio + MCP 名称迁移、任务计划持久化与聊天内实时进度、聊天文件链接按引用行预览、浏览器标注删除/撤销、App 通知事件整合、host 级 Agent 更新策略基座、原生 OpenCode Free provider + 免 key 编码代理、技能开关默认恢复修复、MCP 触发的桌面重启循环修复、中继桥免确认关闭、桥接重启超时修复、TTS 语义符号保留、跳过思考块朗读）。hermes-agent v0.21.0 → **v0.21.1**（v2026.9.7，2026-09-07 发布；≈6000 commits：审批环境变量拆分转义与 argv0 操作数修复、kanban 唤醒/路由锚点/心跳生命周期/网关所有权一批加固、桌面 READY 哨兵合并缓冲修复）。element-web 维持 **v1.12.27**（仍是最新稳定版）。

### 2.16 迁移工作（overlay 侧）

- **11 个 patch regen**：studio 7（023/025/041/042/043/141/177 — 品牌三件套撞上游 Ekko Studio 改名，品牌字段按 042 先例保留 SwarmStudio；141/151 区域撞上游桌面重启循环修复；025 登录页去 logo 化维持）+ agent 4（117/118/178/179 — 上游把 kanban.py 拆分为 kanban_parser/kanban_boards/kanban_output 多模块，178 跨文件移植：任务动词留 kanban.py、boards 动词→kanban_boards.py、parser spec→kanban_parser.py、任务字段表→kanban_output.py；177 品牌字符串、118 run-trace 种子逻辑重挂上游重构后的 profile 创建流程、117 workspace_kind 默认值两行重放）
- **新增 patch 201**（vue-tsc 迁移修复）：上游 v1.0.2 build 脚本新增 `vue-tsc -b` 严类型门禁（2.15 从未跑过），暴露并修复：`@/custom/*` 以通配 ambient 声明解析（custom 树维持 overlay vitest + vite 构建验证姿态，不进上游严格 vue-tsc）；**修复 2.15 起即存在的 `openMatrixChat` 未定义潜伏 bug**（侧栏 Matrix 按钮点击即报错）；chat.ts/ChatPanel/GroupChatPanel/WorkflowView 上游重构后的残留引用清理；GroupMessageList 网关告警过滤改用 `isGatewayNotice` 内容检测（group 消息链路无 systemType 打标）
- **验证门禁**：inject 148/148 → server tsc 0 错误 → overlay vitest 560 pass/6 skip/0 fail（较 2.15 净增 19 个测试）→ vue-tsc 0 错误 → openapi 429 endpoints → vite build + build-server 全绿 → 上游 patch 触及区测试（kanban-routes/hermes-kanban-service/auth-routes-avatar 27 个 + matrix 六件 30 个）全过；agent 侧 4 patch 重放零失败 + 9 个触及文件 Python 语法校验 + `kanban --help` 冒烟可见 set-reasoning/estimate 动词
- 本版构建产物（mac arm64 dmg + win x64 zip）**不上传** GitHub Release 与 ModelScope（按指示暂缓发布）



### 2.16 构建产物（未发布，sha256 留档）

```
412cbffadf4f603ff7c93e12dbacc98b8775f5ec37676e57fbf51d76a4145f81  SwarmStudio-0.7.18-arm64.dmg
5262612f3d8133b5bfd17c01d22e5e23d9e20ea27f4499410265d3e57b34ae04  SwarmStudio-0.7.18-x64.zip
```

（按指示未上传 GitHub Release 与 ModelScope；发布时以此 sha256 为准区分同名产物 SwarmStudio-0.7.18-*。）

> **2.15** — hermes-studio v0.7.17 → **v0.7.18**（2026-09-06 发布的 Latest；31 commits、218 文件 +9017/−948：OpenCode coding agent、群聊云端中继远程 agent、移动端日历/定位一次性授权、会话操作菜单整合、Runtime 轮询收敛 super admin、Windows runtime 修复批次）。hermes-agent 维持 **v0.21.0**（v2026.8.31 仍是最新 stable tag）。element-web 维持 **v1.12.27**（仍是最新稳定版）。runtime pin 维持上游原生 `hermes-0.20.6-runtime`（v0.7.18 未改 pin，仓库的 hermes-0.21.0-runtime tag 仍未被上游引用）。

### 2.15 明细

**上游版本**

| 仓库 | 版本 | 变化 |
|------|------|------|
| hermes-studio | v0.7.18 | v0.7.17 → v0.7.18（31 commits，218 文件 +9017/−948） |
| hermes-agent | v0.21.0（v2026.8.31） | 不变（仍为最新 stable） |
| element-web | v1.12.27 | 不变（仍为最新 stable） |

**上游 v0.7.18 主要内容**（31 commits）

- **OpenCode coding agent**：新增 OpenCode 支持（#2890）、失败 MCP runtime 隔离与移除清理（#2888）、OpenCode 图标贯通（bcf49d67）、chat-run 的 worker 分流纳入 opencode
- **群聊云端中继**：远程 agent 云端传输（b5b2acd8）、远端输出批量有序 ack（91bb81a5）、群 agent socket 隔离与断线重连重加入（0d7c6c3e）、共享群访客可看已发布 agent 图片（27544731）、中继 payload 保留与 summary 状态恢复（f901f570）、工具折叠与移动端布局对齐单聊（#2927）、消息引用回复箭头恢复（#2903）
- **移动端能力**：一次性定位请求（#2820）、日历/提醒整合与 consent（#2926，新增 mobile-device-target / mobile-calendar 服务）
- **会话体验**：会话操作菜单整合（#2912）、移动菜单直接建分类（#2887）、分类折叠状态刷新保留（#2896）
- **桌面/runtime**：空闲 Runtime 轮询停止且仅 super admin 可见（#2925，App.vue RuntimeRestartPrompt 加 `isStoredSuperAdmin` 门）、跨平台设置快捷键（#2910）、Windows tar 缺失回退 Node tar（d0e6f1cc）与解压隔离（3a122952）、split Hermes runtime 的 MCP bridge import 修复（cdfc1b14）、托管 MCP 启动 harness 强制 Node 模式（89e1bf7b/7905706f）
- **聊天/文件 UX**：workspace Markdown 预览（#2908）、代码样式本地文件链接预览（62eb9049）、上传图片发送前预览（#2885）、消息引用改引号图标（#2893）、下载页购买 CTA（#2895）、Ekko 重复工具失败恢复（#2891）、server env parser 空值跨行正则修复（#2884）

**patch 迁移（4 regen / 147 active）**

初次顺序干跑（pristine v0.7.18 + 全系列重放）仅 4 处失败，全部为上下文漂移型冲突，逐个 3-way 合并解决：

- **042**（desktop package.json rebrand）：version 行随上游 0.7.18，品牌字段（name/description/author）保持我方——新版 patch 不再触碰 version 行；
- **070**（App.vue）：上游 #2925 新增 `isStoredSuperAdmin` import 与 RuntimeRestartPrompt 条件，与我方 authStore import 并存（双保留）；
- **102**（GroupMessageList）：上游 emptyStateAgents 新增 OpenCode 行，与我方 gateway 消息过滤器/banner 改动错位共存；
- **195**（chat-run fleet-tap）：上游 import 块新增 mobile-calendar 组，与我方 fleet-tap import 并存（双保留）。

i18n 级联链（074/075 → 139/140 → 158–200 共 20 个 patch）全部干净通过，零冲突。

**回归与验证**

- progressive 树（v0.7.17 + 144 个 studio patch 逐个提交）重建 0 失败；regen 后在全新 v0.7.18 树全量重放 **0 失败**、终态与 regen HEAD 逐字节一致；真实树 clean 反向 **147/147**。
- inject **147/147**（studio 144 + agent 3）；server `tsc --noEmit` 0 错；overlay vitest **74 files / 541 pass / 6 skip / 0 fail**（与 2.14 基线完全一致）；`build:full` 产出新鲜 dist。
- 构建插曲：钥匙串新出现两张同名 Apple Development 证书，electron-builder 自动拾取签名后 macOS 26 XProtect 将未公证签名应用判为恶意软件并启动时自动删除；最终按 2.x 惯例以 `CSC_IDENTITY_AUTO_DISCOVERY=false` 禁用签名重新构建（与 2.14 可用状态一致），GitHub/ModelScope 的 dmg 已替换为无签名版。

**已知边界（沿袭 2.14）**

- runtime pin 仍为 `hermes-0.20.6-runtime`：agent 0.21.0 源码创建的看板 DB 在旧 runtime CLI 下仍会报 `no such function: kanban_write_sanctioned`，待上游 bump `hermes-0.21.0-runtime` 后自动解决。

**构建产物**（2 个构建物：mac arm64 DMG + Windows x64 zip）

| 构建物 | 大小 | sha256 |
|------|------|------|
| SwarmStudio-0.7.18-arm64.dmg | 391,898,109 B（373.8 MiB） | `df35af46e419f9656355bdf4f19f936be1cdde7e92bdf8945413586b8e7f0629` |
| SwarmStudio-0.7.18-x64.zip | 429,682,841 B（409.7 MiB） | `cb08cc0c67eb6ef5ac3330776ef94b7df4dd80d539b726f1945562c3f31ffe57` |

（未发布副产品：arm64.zip、x64.exe。**注意**：mac 构建按 2.x 惯例为无签名/未公证产物——钥匙串中出现 Apple Development 证书时 electron-builder 会自动拾取签名，而 macOS 26 XProtect 会将此类未公证签名应用判为恶意软件并在启动时自动删除；因此本轮以 `CSC_IDENTITY_AUTO_DISCOVERY=false` 显式禁用签名（与 2.14 的可用状态一致，TeamIdentifier=not set），已发布的 dmg 为无签名版。）

---

SwarmStudio **2.14**（基于 hermes-studio v0.7.17 + hermes-agent v0.21.0 源码跟踪 + overlay 二次开发）

> **2.14** — hermes-studio v0.7.16 → **v0.7.17**（20 commits、115 文件 +6909/−723：coding agent Skills/MCP 视图统一、Boring Avatars、桌面退出生命周期重构、Grok/Codex/Ekko 修复批次）。hermes-agent 维持 **v0.21.0**（v2026.8.31 仍是最新 stable tag）。element-web 维持 **v1.12.27**（仍是最新稳定版）。runtime pin 维持上游原生 `hermes-0.20.6-runtime`（v0.7.17 未改 pin；仓库已出现 hermes-0.21.0-runtime tag 但上游尚未引用，随上游后续 bump 自动跟进）。**2.13（指挥中心升级）未单独发布，随本轮 2.14 一并上车。**

### 2.14 明细

**上游版本**

| 仓库 | 版本 | 变化 |
|------|------|------|
| hermes-studio | v0.7.17 | v0.7.16 → v0.7.17（20 commits，115 文件 +6909/−723） |
| hermes-agent | v0.21.0（v2026.8.31） | 不变（仍为最新 stable） |
| element-web | v1.12.27 | 不变（仍为最新 stable） |

**上游 v0.7.17 主要内容**（20 commits）

- **coding agent 体验统一**：Skills 与 MCP 视图合并（#2871）、设置导航（#2854）、Grok 配置页对齐其他 agent（#2870/#2868）、Grok 失败会话续跑（#2857）、Grok/Codex 切官方 npm registry（#2855/#2881）
- **头像更换 Boring Avatars**（#2875，替换生成式头像）
- **app-relay / app-connections**：生产端点恢复（#2874）、entitlement 失败透出（#2872）、购买链接与失败本地化（#2873）
- **桌面退出生命周期重构**：tray quit 可取消待执行重启（#2852，新增 `app-lifecycle` 模块）、已处理的重启提示持久化（#2842）
- **Ekko 加固**：超大工具输出截断（#2847）、记忆与工作区处理加固（#2846）、provider 不安全 MCP 工具名代理过滤（#2849）
- **其他**：TTS 启动时激活 provider 水合（#2839）、Skills 路径保留字符编码（#2845）、移动渠道版本支持（#2843）

**patch 迁移（8 regen / 147 active）**

初次干跑 12 失败，其中 4 个为 agent 仓 patch（studio 树上预期失败），实际冲突 8 处：

| patch | 冲突点 | 解决 |
|-------|--------|------|
| 026-client-accountsettings-matrix | AccountSettings.vue 上游改动 | 3-way 干净合并，零手工 |
| 042-desktop-rebrand-swarmstudio-pkg | 版本行 0.7.16→0.7.17 vs 品牌字段 | 版本取上游 0.7.17，品牌取 ours（先例沿用） |
| 070-cockpit-App.vue | 上游 #2839 在 App.vue 用 profilesStore 替换了 authStore 位 | 双保留：upstream `profilesStore`（TTS 水合）+ ours `authStore`（fetchUser） |
| 080/136/137/138 依赖 patch | 根 package.json 依赖块插入位偏移（上游新增 boring-avatars-vanilla 等） | 并集合并，双方依赖都保留 |
| 151-desktop-startup-quit-logging | 上游 #2852 把退出逻辑抽成 `app-lifecycle` 模块，`quitApp`/`isQuitting` 结构变更 | 日志移植到新架构：`quitApp` 保留 reason 参数并委托 `appLifecycle.quit()`；before-quit 改用 `appLifecycle.isQuitting` |

**2.13 功能随车发布**：2.13（指挥中心升级：舰队网格 / 看板服务端聚合 / 团队注册表 / 注意力收件箱 / 群聊与工作流回航）此前已合入 main 但未产出构建物，本轮与上游升级合并为 2.14 一次性发布。

**验证**

- `npm run inject` 147 patches 全量干净应用（143 studio + 4 agent）
- Phase 0 交叉验证：v0.7.17 重放终树 vs 线上 2.13 注入树，差异 92 文件全部可由上游 v0.7.16→v0.7.17 变更解释，无 overlay 改动丢失
- server `tsc --noEmit` 0 错误；`npm run build:full` 通过
- overlay vitest：**74 files / 541 pass / 6 skip / 0 fail**（与 2.13 基线完全一致）
- upstream patch 触碰面测试：kanban 三件套 + auth-routes-avatar（44 pass）、matrix ×6（30 pass）

**构建产物**（macOS arm64 DMG + Windows x64 zip）

- `SwarmStudio-0.7.17-arm64.dmg`（373.7MB）
  `4e9cad848c35b2edf63edd6793a2b9cbf65627a940d55e34bb777b8ffe85a89d`
- `SwarmStudio-0.7.17-x64.zip`（409.7MB）
  `0e0802e975c538613b8c44e07c1bb8995cf29c6c466426aa0f3a6f3b356f9a7b`

---

## 历史版本

SwarmStudio **2.13**（基于 hermes-studio v0.7.16 + hermes-agent v0.21.0 源码跟踪 + overlay 二次开发；未单独发布，随 2.14 上车）

> **2.13 指挥中心升级（Command Post）** — 本轮为 overlay 功能版本：上游三仓维持 2.12 基线（hermes-studio v0.7.16 / hermes-agent v0.21.0 / element-web v1.12.27）不动，全部能力来自 overlay 追加（patch 195–200 + custom 代码 +3253 行）。目标：让 AI 协作中心成为多团队 × 多任务并行的日常主指挥岗位——补齐相对 hermes TUI / Claude Code 的核心差距（多会话同屏、跨团队组织、统一待办、群聊会话面）。

### 2.13 明细

**A. 舰队网格（Fleet Grid）— 治"单会话视角"**
- 新增服务端跨 profile 会话聚合：patch 195 把 ChatRunSocket 实例注册给 custom fleet-tap，快照 = 内存 sessionMap（isWorking/队列/最近 200 条事件/尾部预览）+ sessions DB 合并，零额外子进程。
- 新 WS `/api/hermes/fleet/events`：1.5s tick 推送全量快照（按用户 profile 权限过滤、变化才发）；REST `GET /api/hermes/fleet/sessions`。
- cockpit 右栏新模式"舰队"：网格卡片（状态点/profile 徽标/运行时长/尾部预览/队列徽标），**待审批可就地一键批准/拒绝、待澄清就地应答**（`POST /api/hermes/fleet/approval|clarify`，跨 profile），点击卡片秒切全量聊天（自动切 profile）。

**B. 看板服务端聚合 — 治"N+1 轮询"**
- 新 `GET /api/hermes/kanban/overview`：一次返回全部 board + 任务（board 级 10s 缓存 + in-flight 去重）。
- 新 WS `/api/hermes/kanban/overview/events`：每 board 一个共享 `hermes kanban watch`（引用计数、闲置 5 分钟回收），事件扇出触发客户端去抖刷新；客户端 30s 盲轮询降为 60s 兜底。

**C. 团队注册表 — 治"无团队实体"**
- Team = { profiles, boards, pinnedSessions } 具名集合，JSON 原子存储于 `~/.hermes-web-ui/overlay/teams.json`，REST CRUD（`/api/hermes/teams`，super_admin 写）。
- cockpit TopBar 团队切换器 + 管理弹窗；切换团队后看板列/注意力条/舰队/收件箱全部按 team 收窄；选择记忆（localStorage）。

**D. 统一注意力收件箱 — 治"四套分散信号"**
- 权重排序：审批 > 阻塞 > 澄清 > 待审 > 待分类 > 会话未读 > Matrix/群聊未读 > 待办提醒；原通知面板升级为"指挥收件箱"（徽标计数改为全源），审批/澄清就地处理，任务类点击选中对应看板任务。

**E. 群聊 / 工作流回航 — 治"死链"**
- patch 198 反转 071 的路由删除：恢复 `/hermes/workflow`、`/hermes/group-chat(+/room/:roomId/+2 redirect)`；GlobalPendingActions / PageSidebarNav 的群聊与工作流审批深链复活，服务端 40+ 端点的多 agent 群聊重新有 UI 入口（cockpit 的 groupStore 本就连着）。

**回归与验证**
- 干净基线（pristine v0.7.16）全量注入 **147/147** patch 通过；server `tsc --noEmit` 0 错；`build:full` 产出新鲜 dist。
- overlay vitest：**74 files / 541 pass / 6 skip / 0 fail**（2.12 基线 69/518/6/0，新增 5 个测试文件 +23 用例：fleet-tap / kanban-overview / teams-store / inbox-adapter / fleet-adapter；notify-modal 测试适配新收件箱语义）。
- upstream i18n-coverage 维持既有失败面（26 个静态缺失键，数量与 2.12 一致，无新增）。

**已知边界（记录在案，后续版本）**
- 舰队快照的"尾部预览"来自内存消息尾，历史会话只有 idle 状态 + lastActive；非 running 会话不回放事件流。
- Loop 引擎真执行（E6）、终端指挥面扩容（E7）、cockpit 用户态全量服务端化（E10）未在本轮范围（原设计稿 docs-cockpit-command-post-2.13.md 已随 2026-10-24 终态清理轮移出仓库，历史版本可经 git 追溯）。

---

## 历史版本

SwarmStudio **2.12**（基于 hermes-studio v0.7.16 + hermes-agent v0.21.0 源码跟踪 + overlay 二次开发）

> **2.12** — hermes-studio v0.7.15 → **v0.7.16**（2026-09-02 发布的 Latest；同 commit 双标签 **v1.0.1**——上游在打 0.7.16 的同时补打了 1.0 线标签，内容完全一致；6 commits、122 文件 +3845/−332：Grok coding agent / coding-agents 隔离全局模式 / Windows 旧版数据安全迁移 / runtime 重启桥接修复）。hermes-agent 维持 **v0.21.0**（v2026.8.31 仍是最新 stable tag，本轮无新版本）。element-web v1.12.26 → **v1.12.27**（1.12.27 已正式发布，参考实现同步 checkout）。runtime pin 维持上游原生 `hermes-0.20.6-runtime`（`0.21.0-runtime` 仍未发布，agent 源码跟踪 0.21.0 与 runtime 0.20.6 分离惯例延续）。

### 2.12 明细

**上游版本**

| 仓库 | 版本 | 变化 |
|------|------|------|
| hermes-studio | v0.7.16（=v1.0.1） | v0.7.15 → v0.7.16（单 tag，6 commits；v1.0.1 为同 commit 双标签） |
| hermes-agent | v0.21.0（v2026.8.31） | 不变（仍为最新 stable） |
| element-web | v1.12.27 | v1.12.26 → v1.12.27（参考实现，非构建依赖） |

**上游 v0.7.16 主要内容**（6 commits）

- **Grok coding agent**（#2832）：coding-agents 阵容新增 Grok（内置 agents 空状态插画同步新增 Pi/Grok 形象）
- **coding-agents 隔离全局模式**（#2828）：Studio 全局（跨 profile）支持 coding agent 隔离运行
- **Windows 旧版 Hermes 数据安全迁移**（#2834 + #2836）：legacy Windows 数据目录迁移 + 迁移范围收紧（只动确认属于 Hermes 的数据）
- **bridge 远程 runtime 重启桥接**（#2827）：runtime 重启事件正确透传到桌面端（RuntimeRestartPrompt 联动）

**patch 迁移（3 regen / 141 active）**

初次干跑仅 3 失败（2.11 同期为 19），上游 0.7.15→0.7.16 变更与 overlay 触面基本正交：

| patch | 冲突点 | 解决 |
|-------|--------|------|
| 042-desktop-rebrand-pkg | package.json 版本行 0.7.15→0.7.16 vs 品牌 | 版本取上游 0.7.16，品牌取 ours（2.11 先例沿用） |
| 102-groupmessagelist-gateway-banner | 上游 emptyStateAgents 新增 Pi/Grok 两行，hunk#2 上下文错位 | 过滤器逻辑不变，上下文重排后 regen |
| 141-desktop-win-file-logging | index.ts import 块上游新增 setWebUiRestartRequestHandler，hunk#1 错位 | import 并集 regen（2.11 的 144 先例） |
| 151-desktop-startup-quit-logging | 同文件级联失败 | 141 修复后零改动通过 |

**验证**

- `npm run inject` 141 patches 全量干净应用（clean → inject 端到端复跑）
- `npm run build:full` 通过（client + server + openapi）
- `npm test` 69 文件 518 passed / 6 skipped
- `build:full` vite 构建 + electron-builder mac/win 双产物

**构建产物**（sha256 见下）

- `SwarmStudio-0.7.16-arm64.dmg`（macOS arm64，375MB）
  `d3ea40218e49be74a11f63f35f31372174dcd77fe7a35cb79ba717e205777d8b`
- `SwarmStudio-0.7.16-x64.zip`（Windows x64，411MB）
  `3fda92c77c699c072fb96667800a685a75a491a33df52bc06d55fc540fc1c6f9`

### 2.11 归档说明（上一版，基于 hermes-studio v0.7.15）

> **2.11** — hermes-studio v0.7.12 → **v0.7.15**（2026-09-01 发布的 Latest，v0.7.13/14/15 三个 tag、9 commits、80 文件 +4053/−1074，全部集中在 runtime 稳定性）+ hermes-agent v0.20.6 → **v0.21.0**（v2026.8.31，"Pantheon" 大版本，911 commits：Bot Mode / hermes peer / cron 记忆 / 子代理实时转向 / MCP 指挥中心 / 桌面浏览器接管）。element-web v1.12.26 仍是最新稳定版（1.12.27 仅 rc），本轮不动。runtime pin：上游原生 `hermes-0.20.6-runtime`（`0.21.0-runtime` 截至 2026-09-01 仍未发布，probe 404），agent 源码跟踪 v0.21.0 与 runtime 0.20.6 暂时分离（同 2.6/2.9 惯例，0.21.0 runtime 发布后随上游 pin 自动跟进）。

### 2.11 明细

**上游版本**

| 仓库 | 版本 | 变化 |
|------|------|------|
| hermes-studio | v0.7.15 | v0.7.12 → v0.7.15（v0.7.13 / v0.7.14 / v0.7.15 三个 tag） |
| hermes-agent | v0.21.0（v2026.8.31） | v0.20.6（v2026.8.27）→ v0.21.0，911 commits |
| element-web | v1.12.26 | 不变（1.12.27 仅 rc） |

**上游 v0.7.13–15 主要内容**（9 commits，runtime 稳定性专项）

- **runtime 重启循环与离线版本检查修复**（#2822）：RuntimeRestartPrompt 确认式重启、Hermes 版本探测不再触发更新检查
- **Hermes CLI 与 bridge runtime 选择统一**（#2808）：CLI/bridge/桌面三端 runtime 解析收敛到同一套选择逻辑
- **无效 runtime 回退处理修复**（#2815）、**Windows runtime 文件系统重试**（#2801）
- **ekko-agent 有界文件读取 + 原生命令**（#2812，安全加固）
- **创建 Hermes 会话时复用 Agent 状态**（#2805）

**上游 agent v0.21.0 主要内容**（"Pantheon"，911 commits）

- **Bot Mode**：agent 社会化——命名 + 头像 + 共享 roster + Discord 式群聊（bots 互聊 + @提及）
- **`hermes peer`**：bot 与 bot 之间跨 profile/gateway 的持久 DM
- **cron 记忆与连续性**：定时任务加载/更新持久记忆、continuity 输出延续、durable notepad、monitor 无变化跳过 LLM
- **子代理实时转向**：delegate_task 运行中列表 / 纠偏 / 提前止损收部分结果；子输出 JSON-schema 校验
- **MCP 指挥中心**：server+catalog 合一桌面页、后台健康检查、fleet 成本面板、`hermes://` 深链装
- **CLI**：Ctrl+P 命令面板、/status（reasoning/审批/上下文）、状态栏 cache-hit%/延迟/tokens-per-ticks、全局急停
- **桌面浏览器接管**：agent 直接导航/点击/读取内置浏览器页面
- **provider 浪潮**：Meta Model API（Muse Spark）/ CommandCode / Tencent TokenPlan / Nebius Token Factory / Ramp Router / Actual Computer；`model_overrides` 自助修 context/pricing
- **安全**：AGENTS.md/skills/memory 写入强制审批（prompt-injection 防线）、泄密红线大扫除、Windows 破坏性命令审批、macOS TCC 稳定签名身份
- **kanban**：上游原生 `boards export/import`（tar.gz 便携归档，与我们 patch 178 的 set-project 正交共存）

**patch 迁移（10 regen / 1 退役 / 141 active）**

初始干跑 19 失败，解开级联后真实冲突 5 处，其余自动 3-way 合入：

| patch | 冲突点 | 解决 |
|-------|--------|------|
| 042-desktop-rebrand-pkg | package.json 版本行 0.7.12→0.7.15 vs 品牌 | 版本取上游 0.7.15，品牌取 ours（先例沿用） |
| 144-server-bridge-stderr-capture | manager.ts import 块（上游 +execFileSync） | 两侧 import 并集 |
| 149-runtime-manager-require-run-agent | runtime-manager.ts 必需文件列表 | **退役**：上游已原生含 run_agent.py/cli.py 检查（同 108 先例） |
| 178-agent-kanban-cli-verbs | kanban.py 3 处（上游新增 export/import 撞 set-project） | 两侧并存（export/import + set-project），kb API（_normalize_board_slug 等）验证在位 |
| 188-desktop-runtime-local-priority | paths.ts import（上游已含 dirname） | 取上游 import；本地优先逻辑 hunk 全部落位，runtime-manager.ts:247 活路径验证 |

自动合并（干净 3-way）：074/075（cockpit i18n en/zh）、118（agent profiles run-trace）、141（win 文件日志）、143（bridge worker 端口）、187zh（i18n 去重 zh）。i18n 级联（161/162/167/168/187en/190/191）在 074/075 regen 后全部干净应用。

**验证**

- inject 141/141 全过（studio 137 + hermes-agent 4）；pristine v0.7.15/v2026.8.31 双树序列化重放 141/141 零干预
- server `tsc` 0 errors；desktop `build:main` 通过
- overlay vitest 69 文件 518 passed / 6 skipped / 0 failed（与 2.9/2.10 基线一致）
- 上游 patch 触区测试 60/60（kanban-routes/controller/service + auth-routes-avatar + runtime-version-manager + web-ui-restart）
- 上游全套（4797 tests）：4722 通过；68 失败已逐类归因——Pinia 初始化类（login-view/sidebar-search 等，patch 与测试字节同 2.10，2.10 既有）、HOME 泄漏类（runtime 测试在本机 ~/.hermes 存在时失败，沙箱 HOME 后 29/29 全过，打包态 isPackaged() 短路不受影响）、overlay 有意分叉类（上游测试断言原版行为，如 server user-auth/sessions-db 与 brand/sidebar）。无 2.11 迁移引入的回归。
- `build:full` vite 构建 + electron-builder mac/win 双产物

**构建产物**（sha256 见下）

- `SwarmStudio-0.7.15-arm64.dmg`（macOS arm64，375MB）
  `06d1f2f8fcab7f25f78193fbc69d2d74c18d7ace2d605d97dde7580c5352239e`
- `SwarmStudio-0.7.15-x64.zip`（Windows x64，411MB）
  `9dec92391ff06193734ad913b0f1cc32e484459b8850faf97f2789a510dce9a9`

### 2.10 归档说明（上一版，基于 hermes-studio v0.7.12）

> **2.10** — hermes-studio v0.6.47 → **v0.7.12**（2026-08-30 发布的 Latest，跨 minor 大版本：1521 文件 +69K/−22K 行，服务端全量模块化重构 + Ekko Agent 并入 Studio + API 前缀 hermes→studio）。hermes-agent v0.20.6（v2026.8.27）与 element-web v1.12.26 仍是最新稳定版，本轮不动；上游 desktop runtime 已原生 pin `hermes-0.20.6-runtime`（ref v2026.8.27）与我们跟踪的 agent 一致，patch 108 使命完成摘除。

### 2.10 明细

**上游版本**

| 仓库 | 版本 | 变化 |
|------|------|------|
| hermes-studio | v0.7.12 | v0.6.47 → v0.7.12（v0.7.0 / v0.7.1 / v0.7.11 / v0.7.12 四个 tag） |
| hermes-agent | v0.20.6（v2026.8.27） | 不变（仍为 Latest） |
| element-web | v1.12.26 | 不变（1.12.27 仅 rc） |

**上游 v0.7.x 主要内容**（v0.6.47→v0.7.12，1521 文件）

- **服务端模块化重构**（PR #2744 canonical module ownership）：`db/hermes`、`controllers/`、`routes/`、`services/` 全量迁入 `modules/studio|hermes`；REST API 前缀 `/api/hermes/*` → `/api/studio/*`（保留 legacy-app-api 别名中间件兼容旧调用）
- **Ekko Agent 并入 Studio**（PR #2752/2760）：独立 ekko-agent 合并为 `packages/ekko-agent`，统一 agent runtime 管理，托管 memory/skills/MCP/全局配置、并行工具调用
- **Agent Bridge 强化**：shell-wrapped 运行时启动修复、降级运行时模块自愈、Windows Hermes home 标准化与启动崩溃隔离
- **desktop runtime 默认 Hermes 0.20.6**（PR #2781）+ 升级启动崩溃隔离、pending interaction 超时 UX 改进
- **chat 体验**：DeepSeek thinking tool calls（Ekko）、chat-chain 相关 246 文档、global Coding Agent reasoning 控制收敛、附件传输与媒体预览改进

**patch 迁移（142/142 全过 = studio 138 + hermes-agent 4）**

| 类别 | 数量 | 说明 |
|------|------|------|
| 全局路径重写 | 36 文件 | 27 条 server 模块化映射（db/controllers/routes/services → modules/studio\|hermes）+ API studio 前缀 + mock 相对路径 |
| 重生成 | 17 | 008→bootstrap/http、020（5-tab 会话切换）、025 LoginView、070 App.vue、071 router cockpit、072 AppSidebar、097/098/123/124（files root 沙箱）、107/157（agent-health 代理）、113、134/135/189（loop/terminal 路由→bootstrap/routes.ts）、194（PTY 上限，收编上游 killPtySession 中心化 helper） |
| 上下文修复 | 22 | 011/012/013/014/023/024/026/027/034/035/038/042/078/088/089/101/115/116/139/140/141/144/169 |
| 摘除 | 2 | 108（上游原生 pin hermes-0.20.6-runtime）、133（上游侧边栏重构后锚点消失，仅剩无实效注释） |
| 干净应用 | 其余 | 含 hermes-agent 4 patch 直接落于 v2026.8.27 纯净基线 |

**custom/（A 类）适配**：`@/api/hermes/{sessions,chat,files}` → `@/api/studio/*` 模块导入清扫（16 文件，运行时 URL 由上游 legacy 别名兜底）；files-root 测试断言同步 studio 前缀。

**验证**

- inject 142/142 全过（studio 138 + hermes-agent 4）
- server `tsc` type-check 0 errors；desktop `build:main`（tsc）通过
- overlay vitest 69 文件 518 passed / 6 skipped / 0 failed（与 2.9 基线一致）
- `build:full` 真实 vite 构建 + server esbuild 通过；mac arm64 DMG + win x64 zip 双产物打包签名完成

**构建产物**（sha256 见下）

- `SwarmStudio-0.7.12-arm64.dmg`（macOS arm64，375MB）
  `f4790d1675c066dd31a4dc7f8b3619b79e18d5a22680ceec6694efe88e2318ca`
- `SwarmStudio-0.7.12-x64.zip`（Windows x64，411MB）
  `742753505e0c2ca47fdff33cacfa35e871856e6f7f93b08ca945bf782884956f`

### 2.9 归档说明（上一版，基于 hermes-studio v0.6.47）


> **2.9** — hermes-agent v0.20.5 → **v0.20.6**（v2026.8.27，2026-08-27 发布的 Latest，1376 commits / feat 116 + fix 824 + test 124，6 个 patch 目标文件中上游触碰 2 个但均未落入我们的 hunk 上下文 → **4 个 agent patch 零 regen** 纯净树序列化重放全过）。hermes-studio v0.6.47 与 element-web v1.12.26 仍是最新稳定版，本轮不动；`hermes-0.20.5-runtime` / `0.20.6-runtime` 上游均未发布（probe 404），patch 108 的 runtime pin 维持 0.20.4。本版同时搭载 2.8 之后合入 main 的两项 overlay 功能：**Cockpit 终端多工具**（Claude Code > Codex > DeepSeek Harness 优先顺序）与 **PTY 泄漏修复**（2026-08-28 P0 事故：卸载后僵尸重连孤儿连接 + 服务端并发上限 100，patches 189–194）。产物名沿用 studio 基线 `0.6.47`（agent-only 升级，同 2.6 惯例），与 v2.8 同名不同 sha，以 release tag + sha256 区分。

### 2.9 明细

**上游版本**

| 仓库 | 版本 | 变化 |
|------|------|------|
| hermes-studio | v0.6.47 | 不变（仍为 Latest） |
| hermes-agent | v0.20.6（v2026.8.27） | v0.20.5（v2026.8.19）→ v0.20.6 |
| element-web | v1.12.26 | 不变（1.12.27 仅 rc） |

**上游 v0.20.6 主要内容**（1376 commits）

- **真实浏览器 Profile**：consent-gated 本地默认 Chromium real-profile（agent-browser copy + browser-use CDP）、Windows real-profile close-with-approval 流程
- **托管 SSH 更新引擎**：main process 集成 managed update engine、per-connection SSH 更新、gateway 经 control socket 暂停而非 tree-kill、fleet profile rail（所有已注册 gateway 的 agent 同条展示）
- **模型目录**：GLM-5.3-Flash（z.ai / OpenRouter / Nous Portal）、MiniMax M3 free / H3 Max（FAL t2v+i2v）、Inkling free models
- **群聊/会话**：群聊回合 Stop 按钮、只读 stored-transcript resume、legacy NULL-profile 行一次性 owner backfill、browser_exec 行以首个 `#` 注释为标题（对齐 CLI/TUI）
- **压缩**：lean tail retention 默认化（compaction 保留 10–25K verbatim 而非 100–240K）
- kanban review handoff summary 带入唤醒回合；agent-as-provider 自身 tool work 折回回合；Slack unfurl_links/unfurl_media 控制；macOS Full Disk Access 一键引导

**patch 迁移（0 regen / 4 clean）**

| patch | 目标文件 | 上游触碰 | 结果 |
|-------|----------|----------|------|
| 117-agent-default-workspace-kind-dir | kanban_db.py / kanban_swarm.py / plugin_api.py | plugin_api.py（89 行） | 干净应用 |
| 118-profile-default-run-trace | profiles.py | profiles.py（63 行） | 干净应用 |
| 178-agent-kanban-cli-verbs | kanban.py | 无 | 干净应用 |
| 179-agent-projects-list-json | projects_cmd.py | 无 | 干净应用 |

**搭载的 overlay 功能（2.8 → 2.9 期间合入 main）**

- Cockpit 终端多工具（`3b14abf`）：终端工具按 Claude Code > Codex > DeepSeek Harness 优先顺序自动选择
- PTY 泄漏修复（`d0523a6`，2026-08-28 P0 事故 252 孤儿 PTY 的复盘修复）：TerminalView/Panel ws 生命周期守卫（patches 192/193）+ 服务端终端会话并发上限 100（patch 194）+ pane 直改；postmortem 见 `docs/superpowers/specs/2026-08-28-terminal-pty-leak-postmortem.md`

**验证**

- inject 144/144 全过（studio 140 + hermes-agent 4，后者直接落于 v2026.8.27 纯净基线）
- server `tsc --noEmit` 0 errors；desktop `build:main`（tsc）通过
- overlay vitest 69 文件 518 passed / 6 skipped / 0 failed（与 2.8 后基线一致）
- `build:full` 真实 vite 构建 + server esbuild 通过

**构建产物**（sha256 见 GitHub release v2.9；文件名与 v2.8 相同，以 tag 区分）

- `SwarmStudio-0.6.47-arm64.dmg`（macOS arm64）
- `SwarmStudio-0.6.47-x64.zip`（Windows x64）

---

## 上一版（hermes-studio v0.6.47，SwarmStudio 2.8）

> **2.8** — hermes-studio v0.6.46 → **v0.6.47**（2026-08-24 发布的 Latest，14 commits / 130 文件 / +10655−311，主体为全新 social-messages 模块）。hermes-agent v0.20.5（v2026.8.19）与 element-web v1.12.26 已是最新稳定版，本轮不动；`hermes-0.20.5-runtime` 上游仍未发布（probe 404），patch 108 的 runtime pin 维持 0.20.4。patch 基线迁移仅 **3 个 regen**（023/042/088，均为 import/version 区上下文并集，语义零变更），其余 131 个 studio patch 干净应用，134/134 按序全过。

### 2.8 明细

**上游版本**

| 仓库 | 版本 | 变化 |
|------|------|------|
| hermes-studio | v0.6.47 | v0.6.46 → v0.6.47 |
| hermes-agent | v0.20.5（v2026.8.19） | 不变（仍为 Latest） |
| element-web | v1.12.26 | 不变（仍为 Latest） |

**上游 v0.6.47 主要内容**（14 commits）

- 全新 standalone social message push（飞书/Telegram/微信 iLink 三适配器 + session-push + 绑定通知，约 40 个新文件）
- claude-code-proxy / codex-proxy：多条 system message 合并为单条 leading message
- GLM-5.3 reasoning effort 规范化修复后整体 revert（最终回落到上游原状）
- 上传大小可配置（`HERMES_MAX_UPLOAD_SIZE`）；codex workspace 文件链接带行号预览
- 群聊完整房间头像光晕修复；Gateway approval waiter 精确结算；App chat resume 条件缓存
- App relay `If-Match` 转发修复

**patch 迁移（3 regen / 131 clean）**

| patch | 冲突点 | 解决 |
|-------|--------|------|
| 023-client-store-chat | import 区：上游新增 `setSessionPushEnabled` 与我们的 `fetchWorkspaceRunChangesForSession`/`hasApiKey` 同行 | 并集合并，3 hunk 语义不变 |
| 042-desktop-rebrand | `version` 行：patch 曾 pin `0.6.46` | version 行改取上游（不再 pin），brand 字段保持 ours；今后 version bump 零冲突 |
| 088-run-chat-autojoin | import 区：上游新增 `listWorkspaceRunChangesForAssistantMessages` 与我们的 `listSessionIdsByUserId` 同区 | 并集合并，2 hunk 语义不变 |

**验证**

- inject 138/138 全过（studio 134 + hermes-agent 4）
- 真树注入结果与 pristine v0.6.47 + 134 patch 参照树 `diff -rq` 零差异
- server `tsc --noEmit` 0 errors；desktop `build:main`（tsc）通过
- overlay vitest 66 文件 484 passed / 6 skipped / 0 failed（custom 测试代码与 2.6 收口 bit-identical——git `diff 0b2766e HEAD -- custom/` 为空；历史 notes 的「67 文件 503 passed」计数口径已不可复现，以本版 484/6/0 为基线）
- upstream patch 触及测试（kanban-routes/controller/service、auth-routes-avatar、matrix ×6）10 文件 74/74 通过
- `build:full` 真实 vite 构建 + server esbuild 通过

**构建产物**（sha256 见 GitHub release v2.8）

- `SwarmStudio-0.6.47-arm64.dmg`（macOS arm64）
- `SwarmStudio-0.6.47-x64.zip`（Windows x64）

## 补记（hermes-studio v0.6.46，SwarmStudio 2.7）

> **2.7** — hermes-studio v0.6.44 → **v0.6.46**（跨 0.6.45，31 commits / 291 文件）。10 个 B 类 patch 基线迁移（023/042/089/094/098/099/100/101/116/122），漂移根因：上游 chat.ts reasoning-effort 持久化、tool-run 折叠、Git-aware 文件树、agent presets 多行 import、`listSessionSummaries` 内存过滤重写；语义全部保留。element-web v1.12.26、hermes-agent v0.20.5 当时已是最新，未动。v2.7 发布于 2026-08-24，产物 `SwarmStudio-0.6.46-arm64.dmg` / `SwarmStudio-0.6.46-x64.zip`。（本段为收口后补记——2.7 当时漏写 RELEASE-NOTES 段落。）

## 上一版（hermes-agent v0.20.5 + element-web v1.12.26，SwarmStudio 2.6）

> **2.6** — 三组件对齐 GitHub 最新稳定版：hermes-agent v0.20.4 → **v0.20.5**（v2026.8.19，804 commits，4 patch 纯净树重放全过、零重生成）、element-web v1.12.25 → **v1.12.26**；hermes-studio **v0.6.44 仍为最新稳定版未动**（仓内 `v1.0.0` tag 系 2026-08-16 的历史祖先 tag，非新版本）。**关键配套**：重启用 patch 108，把 app 内 runtime pin 从滞后的 `hermes-0.20.0-runtime` 提升到当前已发布的 `hermes-0.20.4-runtime`（`hermes-0.20.5-runtime` 上游尚未发布，发布后需再 bump）。产物沿用 `0.6.44` 版本名（electron-builder 4 段版本会拆成 `0.6.4-4.2` 故弃用 0.6.44.2），与 2.4 产物同名不同 sha，以 release tag + sha256 区分。

### 2.6 明细

**上游版本**

| 仓库 | 版本 | 变化 |
|------|------|------|
| hermes-studio | v0.6.44 | 不变（仍为 Latest release） |
| hermes-agent | v0.20.5（v2026.8.19） | v0.20.4 → v0.20.5 |
| element-web | v1.12.26 | v1.12.25 → v1.12.26 |

**hermes-agent v0.20.4 → v0.20.5（804 commits，feat/fix 计 566）**

- **desktop**（107 fix + 62 feat，最大头）：native_compaction 预检查点裁剪保留压缩摘要消息、catalog 漂移同步（OpenRouter 免费模型进出）、keyless provider 全链路视为已认证（opencode-free 出现在 /model 与桌面 picker）
- **relay / bot-mode / gateway / cli / update / cron**：durableGroupChatRooms 远端合并持久化路径丢弃 tombstone 与 roomId、relay/gateway 稳定性修复、更新器与 cron 修复
- SwarmStudio 运行时 runtime 暂保持 **0.20.4**：`hermes-0.20.5-runtime` 发行包上游未发布（探测 404），app 内 Runtime Versions UI 将在上游发布后可直接拉取

**element-web v1.12.25 → v1.12.26**

- Timeline MVVM 共享 TimelineView、自定义用户状态、房间列表分区展开/折叠持久化、注册限流提示
- 修复：macOS 登录页 homeserver 无法修改、置顶消息编辑后 banner 更新、暗色主题代码高亮、音频 WAV fallback 等
- （element-web 不打进 app 包，patch 008 middleware 静态服务；本仓仅跟踪源码版本）

**Overlay 适配**

| 项 | 内容 |
|---|---|
| patch 108（重启用） | runtime pin `hermes-0.20.0-runtime` → `hermes-0.20.4-runtime`；`DEFAULT_HERMES_AGENT_VERSION`/cli-shim 两处 fallback `0.20.0` → `0.20.4`。全新安装首启直接拉取当前 agent runtime；现有安装 cached==expected 不触发重下 |
| agent patch 117/118/178/179 | **零重生成**（804 commits 跨度下 hunk 锚点存活，纯净 v2026.8.19 顺序重放 4/4 PASS） |
| 测试修复 | `cockpit-schedule-modal.test.ts` 午夜窗口 flaky：fixture `now-1h` 在 00:00–01:00 运行时跨天致日面板只剩 1 条；改为锚定当天 08:00/20:00 |

**打包产物（mac arm64 + win x64，未签名沿 2.x 惯例）**

- `SwarmStudio-0.6.44-arm64.dmg`（387.4 MB，sha256 `4c11da5f…2a40f24`，与 2.4 同名产物 sha 不同）
- `SwarmStudio-0.6.44-x64.zip`（424.7 MB，Windows x64，sha256 `1faceb1b…cfcd3da`，与 2.4 同名产物 sha 不同）
- 位置：`upstream/hermes-studio/packages/desktop/release/`

**验证**

- inject 138 patch 全过（含重启用 108；hermes-agent 4/4）
- server `tsc --noEmit` 0 errors
- overlay vitest 67 文件 503 passed / 6 skipped / 0 failed（与基线一致）
- `build:full` 真实 vite 构建通过

## 上一版（hermes-agent v0.20.4 runtime 升级，SwarmStudio 2.5）

> **2.5** — hermes-agent v0.20.0 → v0.20.4 升级（3016 commits / 3386 文件，含 v0.20.1/0.20.2/0.20.3 三个中间版本）。上游 hermes-studio 与 element-web 已是最新，未动。overlay 4 个 hermes-agent patch（117/118/178/179）**无需重生成**——目标代码路径（`hermes_cli/kanban*.py` / `profiles.py` / `projects_cmd.py` / `plugins/kanban/...`）在 0.20.4 跨度内虽被上游 60 个 commit 触碰，但 patch 上下文边界未漂移，纯净 v0.20.4 严格顺序重放 4/4 全过。

### 2.5 明细

**上游版本**

| 仓库 | 版本 |
|------|------|
| hermes-studio | v0.6.44 |
| hermes-agent | v0.20.4（v2026.8.18） |
| element-web | v1.12.25 |

**hermes-agent v0.20.0 → v0.20.4 主要子跨度 | 备注**

| release | tag | commits | 备注 |
|---|---|---:|---|
| v0.20.1 | v2026.8.13 | 1620 | refactor(usage) simplify-pass follow-ups |
| v0.20.2 | v2026.8.16 | 979 | release v0.20.2 |
| v0.20.3 | v2026.8.16.2 | 258 | release v0.20.3 |
| v0.20.4 | v2026.8.18 | 159 | 最新 stable |

**Overlay patch 适配（4 个 hermes-agent patch，0 FAILED）**

- 117-agent-default-workspace-kind-dir：defaults.py / kanban_db.py / kanban_swarm.py / plugin_api.py 默认 workspace kind + dir 注入；上游改动 0 patch 边界触碰
- 118-profile-default-run-trace：profiles.py 默认 profile run trace 注入；上游 4 commits 触碰但行号偏移在 git apply 容差内
- 178-agent-kanban-cli-verbs：kanban.py `--reasoning` / `set-reasoning` / `estimate` / `boards set-project` 注入
- 179-agent-projects-list-json：projects_cmd.py 顶部 `project list --json` 注入

**验证**

- 注入：133 patch 全 inject 通过（hermes-studio 133 + hermes-agent 4，0 FAILED）
- server `tsc --noEmit` 0 errors
- overlay vitest 67 文件 503 passed / 6 skipped / 0 failed

## 上一版（v0.6.43 → v0.6.44，SwarmStudio 2.4）

SwarmStudio **2.4**（基于 hermes-studio v0.6.44 + overlay 二次开发）

> **2.4** — hermes-studio v0.6.43 → v0.6.44 升级（15 commits / 90 文件，群聊实时房间完整历史、tool panel 上移、跨房间活跃 Agent runs、App profile 紧凑头像、LAN QR 码去 VPN 地址、agent bridge fallback providers）。7 个 patch 适配重生成（133 patches 0 FAILED）。hermes-agent / element-web 已是最新，未动。

### 2.4 明细

**上游版本**

| 仓库 | 版本 |
|------|------|
| hermes-studio | v0.6.44 |
| hermes-agent | v0.20.0（v2026.8.3） |
| element-web | v1.12.25 |

**v0.6.43 → v0.6.44 主要上游变更**

- **群聊**：实时房间加载完整历史（#2594）、tool panel 上移至 transcript 之上（#2572）、跨房间展示活跃 Agent runs（#2573）、历史允许折叠活跃房间（#2584）
- **App/连接**：App profile 列表紧凑头像（#2592）、LAN QR 码排除 VPN 地址（#2591）、app relay 预连接生命周期修复（#2598）
- **agent bridge**：重复 bridge 预持久化用户消息去重（#2601）、fallback providers 应用（#2599）
- **其他**：provider 无 model catalog 不再误判连接失败（#2587）、文件名以点开头的路径穿越误判修复（#2586）、折叠的 provider 分组保留（#2585）、网站隐私政策（#2590）

**Overlay 适配（7 个 patch 重生成）**

| patch | 适配内容 |
|---|---|
| 042 | 版本号 context 0.6.43 → 0.6.44 |
| 070 / 071 | cockpit App.vue/router 重生成；维持历史决策——上游 group-chat 路由在 cockpit 下仍移除（0.6.44 的 redirect 目标微调） |
| 085 / 102 | 群聊 unread-tracking / gateway-banner 重生成（0.6.44 群聊历史与房间管理重构） |
| 113 | settings hide-sidebar-footer 重生成 |
| 124 | kanban workspace-files allowlist 重生成（0.6.44 该文件内部重构） |

**打包产物（mac arm64 + win x64）**

- `SwarmStudio-0.6.44-arm64.dmg`（369.5 MB，sha256 `03c20587…9d6224b77`）
- `SwarmStudio-0.6.44-arm64.zip`（389.7 MB，sha256 `43bdc884…8784044eb`）
- `SwarmStudio-0.6.44-x64.zip`（405.0 MB，Windows x64，sha256 `8437de71…79c8c94c`）
- 位置：`upstream/hermes-studio/packages/desktop/release/`；未签名/notarize（沿 2.x 惯例）

**验证**

- 133 patch 全 inject 通过（纯净 v0.6.44 树严格顺序重放 133/133）
- server `tsc --noEmit` 0 errors
- overlay vitest 67 文件 503 passed / 6 skipped / 0 failed
- patch 涉及的上游测试 10 文件 74/74 PASS（kanban-routes/controller/hermes-kanban-service、auth-routes-avatar、matrix ×6）

## 上一版（v0.6.42 → v0.6.43，SwarmStudio 2.3）

SwarmStudio **2.3**（基于 hermes-studio v0.6.43 + overlay 二次开发）

**上游版本**

| 仓库 | 版本 |
|------|------|
| hermes-studio | v0.6.43 |
| hermes-agent | v0.20.0（v2026.8.3） |
| element-web | v1.12.25 |

**v0.6.42 → v0.6.43 主要上游变更**

- **群聊（主线）**：完整历史导航与分页（#2568/#2565）、跨设备排队消息撤回（#2570）、语音输入 + 可取消执行队列（#2555）、交互响应按 runtime 降级（#2569）、@ 可见扫描排除发送者自身（#2525）、tool result 载荷上限（#2548）、Tools 跟随所属 Agent run（#2536）、handoff depth 停止安全呈现（#2519）、滚动摘要 cursor 安全（#2511）
- **App 连接与安全**：App/设备安全连接（#2523）、按云账号隔离连接（#2557）、App entitlement 强制 + relay 恢复（#2561）、移动端下载中心（#2575）
- **Coding Agents**：CLI `/compact` `/context` 命令桥接（#2566）、Codex tool_search 门控加固（#2576）、Pi RPC 集成（#2528）
- **其他**：kanban 任务文本自选方向（#2545）、侧边栏分组与 workflow relay 修复（#2546）

**Overlay 适配（19 个 patch 重生成/扩展）**

| patch | 适配内容 |
|---|---|
| 002 | config.ts 上游新增 `getLanAdvertiseUrl`/`isAppEntitlementRequired`，`getDashboardUrl` 并存重生成 |
| 005 / 012 / 016 | auth 链重生成；016 保留上游 `verifyUserJwtPayload` 重构与 `app_device_*` JWT 字段，matrix_user_id 注入不变 |
| 020 | `ActiveSection` 并集上游新增 `connections` + 我方 `matrix` |
| 031 / 085 / 087 / 101 / 102 / 122 | 群聊 client/server patch 重生成；087 保留 autojoin 块并采纳上游 join `historyLimit` 签名 |
| 042 | 版本号 context 0.6.42 → 0.6.43 |
| 070 / 071 | cockpit App.vue/router 重生成；维持 0.6.42 决策——上游重新加回的 group-chat 路由在 cockpit 下仍移除 |
| 074 / 075 / 187-zh | i18n en/zh 基座重生成，下游 158/159/161/162/163/167/168/185/186/187-en 级联自愈 |
| 135 | loop socket namespace 重生成 |
| 175 | vitest 3.x（上游升级）对 mock 缺失 export 抛错，补齐 `patchBoard`/`estimateTask`/`estimateText`/`listProjects` 四个 mock 项 |

**验证**

- 133 patch 全 inject 通过（纯净 v0.6.43 树严格顺序重放 133/133，且与逐 patch 重放树零差异）
- server `tsc --noEmit` 0 errors
- overlay vitest 67 文件 503 passed / 6 skipped / 0 failed
- patch 涉及的上游测试 9 文件 54/54 PASS（kanban-routes/controller、auth-routes-avatar、matrix ×5）

**打包产物（mac arm64 + win x64）**

- `SwarmStudio-0.6.43-arm64.dmg`（369.5 MB，sha256 `8112f929…31b0b183`）
- `SwarmStudio-0.6.43-arm64.zip`（389.7 MB，sha256 `2e42a1b1…94ab6f13`）
- `SwarmStudio-0.6.43-x64.zip`（405.0 MB，Windows x64，sha256 `6910b127…507dfa5`；mac 主机跨平台构建，electron 42.3.0 win-x64，node-pty prebuild 按目标修剪）
- 位置：`upstream/hermes-studio/packages/desktop/release/`；未签名/notarize（沿 2.x 惯例）
- 打包时补修 patch 122：上游 #2523 删除了 `SettingsCircuitBadge.vue`，去掉 122 中无模板用法的死 import（`useAuthStore` 登出逻辑不变）

## 上一版（v0.6.39 → v0.6.42，SwarmStudio 2.2）

SwarmStudio **2.2**（基于 hermes-studio v0.6.42 + overlay 二次开发）

> **2.2** — hermes-studio v0.6.39 → v0.6.42 大跨度升级（59 commits / 500 文件，含 secure shared rooms、remote agents、file transfers、group-chat 大重构、notification clickUrl、Sharp/STT runtime）。同步完成 patch rebase（137 patches 0 FAILED）与验证。hermes-agent / element-web 已是最新，未动。

### 2.2 明细

**上游版本**

| 仓库 | 版本 |
|------|------|
| hermes-studio | v0.6.42 |
| hermes-agent | v0.20.0（v2026.8.3） |
| element-web | v1.12.25 |

**v0.6.39 → v0.6.42 主要上游变更**

- **Secure shared rooms + remote agents**：group-chat 安全共享房间、远程 agent 接入、agent 间文件传输（file transfers）
- **Notification clickUrl**：通知点击可导航到指定 URL（`safeNotificationClickUrl` + `webUiHashUrl`）
- **登录 redirect 保真**：`resolveLoginRedirect(route.query.redirect)`，深度链接登录后保留目标页
- **group-chat 大重构**：secure rooms、handoff chain、mentions、profile query 切换（3448 行 diff）
- **运行时**：Sharp 图像处理、sherpa-onnx-node STT、lazy-load optional runtime、MCU 远程稳定化、model-run token 可配
- **desktop**：`naiveLocaleFor`、`isInviteOnlyPage`、group-chat-agent popup、`setWindowOpenHandler`

**Overlay patch 适配（137 patches，0 FAILED / 0 WARN）**

本版冲突面 38 文件，远大于 2.1 的 21 文件，但经两个 Explore agent 逐文件核查，真实手工合并集中在以下 patch：

| patch | 文件 | 冲突 | 修法 |
|---|---|---|---|
| 008 | server/index.ts | 上游加 `GET/HEAD` 方法守卫 + 删 `/webhook`，patch 加 `/element-web/` | 重新生成，保留上游方法守卫，手插回 `/element-web/` 排除 |
| 025 | LoginView.vue | 上游加 `resolveLoginRedirect`，patch 整段重写 | 重新生成，移植 redirect 保真进 matrix/local 双 tab 登录流，默认跳 cockpit |
| 027 | UserManagementSettings | 上游加 `fixed:'right'` 列固定 | context 对齐 |
| 029 | SettingsView | 上游加 `WebhookSettings` import | context 对齐 |
| 042 | desktop/package.json | version bump | context 0.6.39→0.6.42 |
| 043 | desktop/index.ts (strings) | 上游加 `safeNotificationClickUrl` + clickUrl handler | 重新生成 index.ts 段 |
| 070 | App.vue | 上游加 `naiveLocale` + `isInviteOnlyPage` | 重新生成，保留上游新增 computed |
| 071 | router/index.ts | 上游加 2 条 share 路由 + `resolveLoginRedirect` guard | 重新生成，share 路由留顶层独立，guard 合成 cockpit 版 redirect |
| 085 | group-chat store | 上游加 `pendingClarifies` 打断相邻性 | 重新生成，挪插入点 |
| 088 | run-chat | 上游加 `randomUUID` import 打断相邻性 | context 对齐 |
| 089 | chat store | 上游加 approval handling | 重新生成 |
| 097 | download.ts | 上游加 `createAppImagePreview` import | context 对齐 |
| 102 | GroupMessageList | 上游加 `RoomAgentHandoffChain` type import | context 对齐 |
| 122 | GroupChatPanel | 上游加 `GroupChatMention`/`RoomAgentHandoffChain` type | 重新生成，保留 SettingsCircuitBadge + 加 useAuthStore |
| 128 | desktop/index.ts (click handler) | 上游重写 notification click（clickUrl 分支） | 重新生成，条件 raise + clickUrl 流合并 |
| 135 | server/index.ts | 上游重构 loopbackBaseUrl 位置 | context 对齐 |
| 017/080/136/137/138 | package.json | adm-zip 版本 + sharp/sherpa 新增打破相邻性 | 全部重新生成 |

**保留的上游新特性（融合进 overlay）**

- 登录 redirect 保真（`resolveLoginRedirect`）已移植进 025 双 tab 登录流
- share 路由（`/share/group-chat/:inviteCode?`、`/group-chat-link`）保留为顶层独立路由
- notification clickUrl 导航保留
- desktop `naiveLocale`/`isInviteOnlyPage`/WebhookSettings 等上游新增全部保留

**验证**

- inject：137 patches，0 FAILED / 0 WARN（hermes-studio + hermes-agent 全量干净应用）
- server `tsc --noEmit`：0 errors
- desktop `tsc --noEmit`：0 errors（仅预存 TS5107 tsconfig 弃用 warn）
- vitest：503 passed / 0 failed / 6 skipped（与 2.1.1 基线一致，无回归）
- inject 幂等：clean → inject 可重现

---

## 2.1.1（历史）

SwarmStudio **2.1.1**（基于 hermes-studio v0.6.39 + overlay 二次开发）

> **2.1.1** — runtime 统一（本地 hermes agent 安装优先，dev 态复用 `~/.hermes/hermes-agent/venv`）+ 修复 `verify-clean.mjs` 预存 bug（路径误写 `swarm-studio`/`swarm-agent` 导致 hermes-studio/hermes-agent 校验误报）+ 重新打包 mac arm64 DMG / x64 zip。

> **2.1** — 三上游组件全量升级至最新稳定版（hermes-studio v0.6.38→v0.6.39、element-web v1.12.22→v1.12.25、hermes-agent 收敛到干净 tag v2026.8.3）。同步完成 patch rebase（136/138 干净应用，禁用 2 个被上游吸收/废弃的 patch）与验证。

### 2.1.1 明细

**1. verify-clean.mjs bug 修复**（预存，非 2.1 引入）

`overlay/scripts/verify-clean.mjs` 校验上游工作树时路径写错：
- `resolve(upstreamRoot, 'swarm-studio')` → `hermes-studio`（目录名不匹配 → `git status` 静默返回空 → 误报「工作树干净」）
- `['element-web', 'swarm-agent']` → `['element-web', 'hermes-agent']`（hermes-agent 同样被跳过）

修复后三仓状态正确报告（inject 后 hermes-studio / hermes-agent 应 WARN，element-web 应 OK）。

**2. runtime 统一：本地 hermes agent 安装优先**（patch 188）

新增 `patches/188-desktop-runtime-local-priority.patch`，改 `packages/desktop/src/main/paths.ts` + `runtime-manager.ts`：

- 新增 `localHermesInstallDir()` / `usingLocalHermesInstall()`：检测 `~/.hermes/hermes-agent/venv/bin/hermes`（可被 `HERMES_LOCAL_AGENT_DIR` 覆盖、`HERMES_DESKTOP_USE_LOCAL_HERMES=0` 禁用）。
- dev 态（`!isPackaged()`）下，`hermesBin()` / `bundledPython()` 指向本地 venv；`bundledNode()` / `nodeBinDir()` 走系统 node（`process.execPath` 所在目录）。
- `rootRuntimeReady()`：本地 hermes 在场时直接返回 true → `isDesktopRuntimeReady()` 为 true → 启动跳过捆绑 runtime 下载。
- **打包态（`isPackaged()`）守卫不变**：DMG/EXE 产物仍用捆绑 runtime 树，运行时行为不受影响；本地优先仅作用于开发态。

**3. 验证**

- inject：137 patches（原 136 + patch 188），0 FAILED / 0 WARN
- desktop `tsc --noEmit`：0 errors（仅预存 TS5107 tsconfig 弃用 warn）
- server `tsc --noEmit`：0 errors
- vitest：503 passed / 0 failed / 6 skipped（无回归）
- `npm run verify`（修复后）：hermes-studio / hermes-agent / element-web 三仓状态正确报告

### 打包产物（mac，未签名）

本机 darwin arm64 原生构建 arm64，跨架构构建 x64（electron-builder `--x64`）。均未代码签名（本地无 Developer ID；macOS 首次打开需右键「打开」放行）。

| 产物 | 架构 | 大小 |
|------|------|------|
| `SwarmStudio-0.6.39-arm64.dmg` | mac arm64 | 338M |
| `SwarmStudio-0.6.39-arm64.zip` | mac arm64 | 358M |
| `SwarmStudio-0.6.39-x64.dmg` | mac x64 | 343M |
| `SwarmStudio-0.6.39-x64.zip` | mac x64 | 363M |

产物位置：`upstream/hermes-studio/packages/desktop/release/`

## 上游版本

| 仓库 | 版本 |
|------|------|
| hermes-studio | v0.6.39 |
| hermes-agent | v0.20.0（v2026.8.3） |
| element-web | v1.12.25 |

## 本次升级（2.0 → 2.1）

### 三上游升级摘要

| 组件 | 2.0 | 2.1 | 关键上游变更 |
|------|-----|-----|-------------|
| hermes-studio | v0.6.38 | **v0.6.39** | Ekko agent（setupGlobalEkkoAgent + tool approval/clarification 拦截）、MCU 远程连接稳定化、model-run token 生命周期可配、runtime activation 错误暴露、group-chat typing 在线成员校验、runtimeRequiredFiles→runtimeRequiredFileGroups 重构 |
| element-web | v1.12.22 | **v1.12.25** | matrix-js-sdk 升级、EventTile 迁移到 shared components、Seshat 5.0.0、compound-web 9.9.0、MSC3391/MSC3852 移除、macOS 32px 标题栏（仅参考源更新；dist 产出维持既有外部机制） |
| hermes-agent | v0.20.0（HEAD ≥ tag） | v0.20.0（v2026.8.3） | 收敛到干净 release tag（HEAD 此前已 ≥ tag，无功能变更） |

### Overlay patch 适配

全量 138 patch 中 **136 干净应用，0 FAILED / 0 WARN**；禁用 2 个：

| patch | 状态 | 原因 |
|---|---|---|
| 030-client-groupchatview | **禁用** | 上游 v0.6.39 已 `await store.connect()`（与本 patch 相同），patch 冗余 |
| 126-desktop-system-hermes-agent-default | **禁用** | dead helpers（preferredSystemHermesCommand/explicitSystemHermesEnabled/resolveExecutable 全程无引用）；execFileSync 由 patch 144 覆盖；run_agent.py 检查由 patch 148 覆盖；上游 v0.6.39 重构 runtimeRequiredFiles→runtimeRequiredFileGroups 使本 patch 过时 |

修订 2 个 patch 的上下文以对齐 v0.6.39：

| patch | 修订 |
|---|---|
| 016-server-middleware-user-auth | hunk #3 上下文对齐 v0.6.39：`issueModelRunJwt` 体 `MODEL_RUN_EXPIRES_SECONDS`→`getModelRunJwtExpiresSeconds()`；toAuthenticatedUser 行号前移 |
| 042-desktop-rebrand-swarmstudio-pkg | version 上下文 `0.6.38`→`0.6.39` |

### 验证

- inject：136 patches，0 FAILED / 0 WARN（hermes-studio + hermes-agent 全量干净应用）
- server `tsc --noEmit`：**0 errors**（与 2.0 基线一致）
- vitest：**503 passed / 0 failed / 6 skipped**（67 test files，与 2.0 基线一致，无回归）
- inject 幂等：clean → inject → clean 可还原上游工作树

### 已知环境提示（非本次引入）

- 本地 Node v22.23.2 < hermes-studio engines `>=23.0.0`（v0.6.38 同要求，npm 仅 warn 不阻塞；tsc/vitest 均通过）

---

## 2.0（历史）

SwarmStudio **2.0**（基于 hermes-studio v0.6.38 + overlay 二次开发）

> **2.0** — hermes-agent v0.20.0 kanban 五大新功能全量迁移（单卡 model/provider/reasoning 钉选、board project 作用域、effort estimate、运行中 worker 评论即时送达）+ i18n/测试技术债清理。

### 上游版本（2.0 时点）

| 仓库 | 版本 |
|------|------|
| hermes-studio | v0.6.38 |
| hermes-agent | v0.20.0 |
| element-web | v1.12.22 |

### 0.6.37 → 0.6.38（2.0 历史明细）

上游 v0.6.38 含 2 个提交（21 文件变更），主要是 Windows runtime 修复与 Hermes 0.19.0 网站兼容性恢复：

- **Windows Runtime Python home 修复**（#2349）：修复 Windows 下 Python 运行时路径
- **Hermes 0.19.0 网站兼容性恢复**（#2348）

### Overlay 适配

- 042 版本号 0.6.37 → 0.6.38
- 无其他 patch 冲突（v0.6.38 为小版本）

### 验证

- 125 patch 全 inject 通过
- server `tsc --noEmit` 0 errors；client `vue-tsc` 17 baseline errors（0 new）
- kanban/avatar 测试 44/44 PASS；agent patch 117/118 干净应用

## hermes-agent v0.20.0 kanban 能力迁移（patch 178-186）

把 v0.19.0→v0.20.0 区间的 5 个 kanban 新功能迁移到 Swarm kanban 与 AI 协作中心，使两处 UI 与 hermes-agent v0.20.0 后端对齐。

### 迁移内容

- **A. 单卡 model + provider 钉选**：`create --model/--provider`、`set-model` CLI 动词全链路打通（CLI→service→routes→client→store→UI）。TaskForm 加 model/provider 输入；TaskDrawer Meta 区 Model 行可显示/编辑/清除。
- **B. 单卡 reasoning_effort**：hermes-agent 补 `create --reasoning` + `set-reasoning` CLI 动词（patch 178）；`_task_to_dict` 序列化补 reasoning_effort。TaskForm/Drawer 加思考深度选择（minimal/low/medium/high/xhigh/max/ultra/none）。
- **C. board 挂到 project**：`project list --json`（patch 179）+ `boards create --project`/`boards set-project` CLI 动词（patch 178）；TS `GET /projects`、`PATCH /boards/:slug`。Toolbar 建板对话框加 project 选择器（选中后 default_workdir 镜像 project 主目录）。
- **D. effort estimate**：`kanban estimate` CLI 动词复刻 plugin `_run_estimate`（auxiliary model，ok:false 降级且 exit 0，对齐 REST 非错误语义）。TaskForm 建卡前 Estimate 按钮 + TaskDrawer 既有卡 Estimate 按钮，行内显示 `~15k tok · M`。
- **E. 运行中 worker 评论即时送达**：后端零改动（comments POST 已通，worker 端 v0.20 自动轮询注入 live turn）。TaskDrawer 评论区运行中任务显示「评论将在数秒内送达运行中的 worker」提示文案。

### 偏差（对照上游明示）

- model 下拉：上游桌面端用 composer SDK picker + `GET /model-options`；Swarm 用自由文本 + provider 文本（hermes-studio 无 SDK picker，model-options 无 CLI 动词）。
- board settings：上游有「Board settings…」对话框改既有板 project；Swarm 仅建板时可选 + PATCH API。
- `hermes kanban repair`（运维 CLI）不做。

### Patch 清单

| patch | 内容 |
|---|---|
| 178 | hermes-agent kanban CLI 动词（create --reasoning / set-reasoning / estimate / boards create --project / boards set-project） |
| 179 | hermes-agent `project list --json` |
| 180 | TS service：KanbanTask/KanbanBoard 字段 + patchTask/createTask/createBoard 接入 + estimateTask/estimateText/listProjects/setBoardProject |
| 181 | TS controllers：estimate/projects/patchBoard + create/createBoard 字段透传 |
| 182 | TS routes：POST /estimate、POST /:id/estimate、GET /projects、PATCH /boards/:slug |
| 183 | client API：types + wrappers（estimateTask/estimateText/listProjects/patchBoard） |
| 184 | client store：projects state + 4 个 action |
| 185/186 | i18n en/zh：kanban.form model/provider/reasoning、kanban.board project、kanban estimate/liveCommentHint |
| custom | KanbanTaskForm/TaskDrawer/Toolbar.vue + SwarmKanbanView.vue + CockpitWorkspace.vue |

### 验证

- 全量 inject 138 patches，0 FAILED / 0 WARN（hermes-agent patch 干净应用）
- CLI 冒烟（隔离 HERMES_HOME）：project/board/task create/reasoning/estimate 全路径通过
- server `tsc --noEmit` 0 errors；client `vue-tsc` 8 errors（chat/matrix 既有，0 i18n）
- vitest 503 passed / 0 failed / 6 skipped（67 test files，3 连跑稳定）

参考：`docs/superpowers/specs/2026-08-04-hermes-agent-020-kanban-migration-design.md`、`docs/superpowers/plans/2026-08-04-hermes-agent-020-kanban-migration.md`

### i18n / 测试修复（patch 187 + 测试断言修正）

发版前清掉 main 既有技术债：

- **patch 187**：去除 patch 159/161/162/163 注入残留导致的 8 个 TS1117 duplicate-key（`loop.onboarding.cta`/`kanban.action.archive`/`kanban.message.taskArchived` 重复、`accurate:` 顶格缩进、zh 侧 `swarmKanban/matrixChat/cockpit/diagnostics/matrixIdentity` 错放顶层）。vue-tsc **16 → 8 errors**。
- **cockpit-run-trace-modal 3 例**：断言中文翻译值但 test setup 的 `useI18n` mock 返回 raw key，恒失败；改为断言 raw key。
- **phase3-integration scheduler**：fire-and-forget tick flush 窗口 50ms 并行负载下 flake，扩到 250ms。

## 上一版（0.6.36 → 0.6.37 + hermes-agent 0.19.1 → 0.20.0）

上游 v0.6.37 含 20+ 提交（210 文件变更），hermes-agent v0.20.0 rollup。主要更新：

- **cli-shim 重构**（214 行重写）：Windows runtime 修复 + storage migration
- **GroupChatPanel 重构**（2380 行重写）+ GroupMessageList 重构（195 行）
- **paths.ts runtime 重构**（#8314 bundle Hermes source runtime + Windows 更新修复）
- **MCU 自动聆听模式**（#2338）+ Ekko voice 模式切换
- **authorized provider OAuth runtime**（#2337）
- **profile archive lifecycle 加固**（#2324）
- **macOS signing keychain 修复**（#2315）
- hermes-agent 0.20.0 rollup（1162 files）

### Overlay 适配（11 patches 重写 + 3 obsolete）

- 043/177：cli-shim rebrand 拆分（v0.6.37 cli-shim 214 行重写）
- 085/102/122：group-chat store + GroupMessageList + GroupChatPanel 适配（2380+195 行重写）
- 126/145/147：paths.ts/runtime 适配（147 obsolete——run_agent.py 模式被上游取代）
- 152 obsolete（ELECTRON_RUN_AS_NODE 已内置）
- 042/088 版本号 + deleteSession import 适配

### 验证

- 126 patch 全 inject 通过
- server `tsc --noEmit` 0 errors；client `vue-tsc` 16 baseline errors（0 new）
- kanban/avatar 测试 44/44 PASS

## 上一版（0.6.36 → 0.6.36 保持版）

上游 v0.6.36 含 40+ 提交（326 文件变更），主要更新：

- **kanban task board 重设计**（#2296）：修复归档 + 重新设计任务板
- **完整 RTL 布局支持**（#2294/#2270/#2269）：Arabic locale、Naive UI 镜像、方向感知 CSS
- **MCU 同步语音字幕**（#2305）
- **Ekko session workspaces**（#2289）+ compact 关系图（#2297）
- **独立 headless app relay**（#2275）
- **chat live reasoning 稳定化**（#2299）+ 工具抽屉精炼（#2283）
- **桌面更新后使用打包 WebUI**（#2314）
- 多项 i18n/voice/desktop 修复

### Overlay 适配（10 patches 重写）

- 025 重写：LoginView 适配 RTL `text-align: start`
- 070 重写：App.vue 适配 `naiveRtl` + `locale`，保留 authStore + cockpit sidebar 逻辑
- 074/075 重写：i18n locales 锚点适配（上游新增 Arabic + RTL keys）
- 101/102 重写：MessageList/GroupMessageList 适配上游 scroll snapshot 重构 + banner 正确插入
- 029 重写：SettingsView 适配上游移除 VoiceSettings + voice→models redirect
- 042/043 版本号 + minWidth context 适配
- 135 重写：index.ts 适配 `bodyParser→createRequestBodyParser` 重构

### 验证

- 127 patch 全 inject 通过
- server `tsc --noEmit` 0 errors；client `vue-tsc` 15 baseline errors（0 new）
- kanban/avatar 测试 44/44 PASS

## 上一版（0.6.33 → 0.6.35 + hermes-agent 0.19.0 → 0.19.1）

上游 hermes-studio v0.6.35 含 24 个提交（224 个文件变更），hermes-agent v0.19.1 为 ~1000 PR rollup。主要适配：

### kanban 对齐（上游 #2216 align kanban with Hermes 0.19）

- **附件系统切换到 CLI 模型**（patch 013 重写）：uploadAttachment → `hermes kanban attach`、removeAttachment → `hermes kanban attach-rm`，kanban.db 单一事实源，与上游 service 层 listAttachments 对齐。废弃 .attachments.json 旁路 meta store。
- **attach-from-URL 走 CLI**（patch 169 重写）：URL 下载到临时文件 → CLI attach，保留逐跳 SSRF 守卫。
- **附件下载切上游 readAttachment 路径**（patch 174 新增）：`/api/hermes/kanban/:taskId/attachments/:attachmentId`，含路径校验 + 授权。
- patch 010/013/014/035/037/164/165 锚点适配（上游 KanbanTask 已内置 `goal_mode`、createTask/接口新字段、controller 结构重写）。
- 测试 mock 补齐（patch 175/176 新增）。

### v0.6.35 新功能适配

- **per-user theme**（patch 024/025）：localLogin 适配 `loginWithPassword` 返回 LoginResponse 对象，内联 `activateUserTheme`。
- **desktop.chat 独立聊天窗口**（patch 071 重写）：router 保留顶层 desktop.chat 路由，其余迁入 cockpit children。
- patch 009/042/070/072/087/088/078/124 适配（auth 返回类型、desktop 版本号、App.vue standaloneChat、AppSidebar 导入、group-chat/run-chat 新处理器、workspace-files allowlist）。

### hermes-agent 0.19.1

patch 117/118 恢复干净应用（0.19.0 时因 drift 跳过）。

### 验证

- 126 个 active patch 全部 inject 通过
- server `tsc --noEmit` 0 errors；client `vue-tsc` 9 个 pre-existing baseline errors
- kanban/avatar 测试 44/44 PASS；agent CLI smoke OK
- 全量 vitest 63 个失败均为 overlay 有意变更与上游测试断言的既有冲突（login UI/files API/i18n 覆盖/rebrand 等，与 v0.6.33 同类）

## 上一版（0.6.32 → 0.6.33）

上游 v0.6.33 含 19 个提交（173 个文件变更），主要更新：

- **Desktop Agent Browser**：完整桌面端浏览器自动化 + 懒加载 MCP 发现
- **Workflow Run History**：分页侧栏解释运行历史 + 总 Run 时间预算
- **Provider 单卡模型刷新**与一次恢复（#2115）
- **文件附件**：支持从粘贴与工作区插入
- **会话滚动恢复**竞态修复（#2207）
- **Desktop 退出清理** Agent Bridge 进程（#2193）
- **聊天 abort 状态**按会话隔离、Windows 工具栏布局打磨
- **MCU 后台任务结果**隔离、聊天 diff 归因与桌面链接预览修复

### Overlay 适配

- 修复 7 个因上游变更而 context 漂移的 patch：
  - `023-client-store-chat`：fetchRuntimeSessions 行号偏移
  - `042-desktop-rebrand-swarmstudio-pkg`：version context `0.6.32 → 0.6.33`
  - `043-desktop-rebrand-swarmstudio-strings`：installer.nsh 删除 `Sleep 1500`、i18n 新增 browser 键致 context 偏移
  - `122-groupchat-sidebar-logout`：GroupChatPanel 新增 useAppStore 致行号偏移
  - `141-desktop-win-file-logging`：index.ts 新增 `type IpcMainInvokeEvent` 致 import 块下移
  - `151-desktop-startup-quit-logging`：基于 141 重新生成 context
  - `152-mcp-shim-electron-run-as-node`：043 rebrand 后 context 字符串已变 SwarmStudio
- `117/118`（hermes-agent patch）经 inject.mjs 路由至 `upstream/hermes-agent`，应用成功
- `scripts/sync-upstream.sh` 改用「优先取最新 stable release tag」策略（与 upstream 目录更新规则一致），无 tag 时 fallback `origin/main`
- 116 个 active patch 全部 inject 通过；build:full 成功；单测 500 pass / 3 fail（3 个为 i18n 措辞预先存在的失败，与本次升级无关）

## hermes-agent v0.19.0 kanban 能力对账（patch 164-173）

把 hermes-agent v0.19.0 kanban 能力缺口迁移到「Swarm kanban」与「AI 协作中心」工作区页面，分 4 阶段：

- **P1 — KanbanTask 接口 +19 字段**（patch 164/165）：`branch_name`/`idempotency_key`/`consecutive_failures`/`worker_pid`/`last_failure_error`/`max_runtime_seconds`/`last_heartbeat_at`/`current_run_id`/`workflow_template_id`/`current_step_key`/`model_override`/`max_retries`/`goal_mode`/`goal_max_turns`/`session_id`/`block_kind`/`block_recurrences`/`claim_lock`/`claim_expires`，对应 Python `Task` dataclass。均 optional/nullable，向后兼容。
- **P2 — 补 5 个缺失 HTTP wrapper**（patch 166）：`readArtifact`/`debugHomeChannels`/`listWorkspaceFiles`/`getTimeline`/`searchSessions` + 3 类型 `FileNode`/`TimelineItem`/`SessionSearchResult`（从 cockpit-extras 迁入主 client，cockpit-extras 改 re-export 保兼容）。
- **P3 — CockpitWorkspace 运维状态 meta 行 + events/runs**（patch 167/168 + custom .vue）：工作区加 5 个只读 meta 行（Worker 健康/失败熔断/Claim 锁/Workflow 编排/派生溯源）+ events + run history 两区段。i18n 补 en/zh。
- **P4 — attach-from-URL**（patch 169-173 + patch 166 追加）：新增 `POST /api/hermes/kanban/:id/attachments/url`，service 端全局 fetch 下载 + 25MB 双校验 + `assertSafeOutboundUrl` SSRF 守卫（复用 `url-guard.ts`）。KanbanAttachments.vue 加「从 URL」输入行。

验证：server `tsc --noEmit` 0 errors；client `vue-tsc` 9 个 pre-existing baseline errors（0 引用本次新增字段/wrapper/UI）；kanban/cockpit vitest 全绿。

## Overlay Patch 体系

- **Active patches**: 116 个（100% inject 通过率）
- **归档 patches**: 7 个（018/021/025/028 已迁移到 active patches 或合并）

### Patch 分类

| 范围 | Patch 编号 | 说明 |
|------|-----------|------|
| 数据库 schema | 001 | Matrix 列、SQLite UNIQUE 约束 |
| 服务器配置 | 002-008 | Matrix 字段、端口、element-web 中间件 |
| 客户端 API | 009-011 | Matrix 认证、Kanban 扩展 |
| 服务器控制器 | 012-017 | Auth、Kanban、Users、Middleware |
| 登录页 | 025 | Matrix 登录表单 + Remember Me + 本地降级 |
| 客户端组件 | 020, 022-034 | PageSidebarNav、ChatPanel、Kanban store |
| Kanban 路由/测试 | 035-043 | Routes、tests、desktop rebrand |
| Vite/Vitest | 000, 160 | Custom alias for overlay testing |
| Matrix 测试 | 055-060 | Right panel、threads、notifications |
| Cockpit | 070-075 | App.vue、router、AppSidebar、i18n |
| Kanban API | 078 | listWorkspaceFiles、listTimeline、attachment sync |
| ECharts/Lunar | 080, 103 | 依赖添加 |
| Group chat | 085, 087-089 | Unread tracking、autojoin |
| Gateway notice | 094-102 | Banner、files root |
| Loop 引擎 | 133-140, 161-163 | 路由、socket、i18n、cron、pg、lockfile |
| Desktop 运维 | 107, 110-132, 141-157 | agent-health、sandbox、webui-detached、win 日志、bridge 端口、MCP shim 等 |

### 新增功能（overlay）

- **Matrix 登录**：Homeserver URL + MXID + 密码，Remember Me 持久化
- **Cockpit**：全屏 AI 协作中心，登录后首页
- **SwarmKanban**：协作看板（自定义组件，独立路由）
- **原生看板**：保持上游 KanbanView 不变（AppSidebar 入口）
- **Matrix Chat**：完整 Matrix 客户端（路由动态注册）
- **ECharts 协作地图**：支持面板最大化时画布自适应
- **RunTraceView**：运行全过程可观测性（Evidence Graph）
- **Loop 引擎**：协作 loop 调度/验证/subagent 派生（133-140）

## 构建

```bash
cd overlay
npm run inject          # 应用 116 patch
npm run build:full      # 构建 dist/(openapi + client + server)
# 桌面端打包
npm run build:dmg:mac   # macOS arm64 DMG + zip
npm run build:dmg:win   # Windows x64 exe + zip + msi
```

## 开发启动

```bash
cd overlay
npm run inject                              # 注入 patches
cd ../upstream/hermes-studio
npm install --no-audit --no-fund --ignore-scripts
mkdir -p dist
cd ../../overlay
bash scripts/serve-server.sh &              # 后端 :8647
npm run dev &                                # 前端 :8649
```

## ⚠️ 同版本号覆盖更新的缓存陷阱

desktop app 的 `webuiDir()` 优先用 `~/.hermes-web-ui/webui/<version>/` 的副本。

**解决**：
1. 每次发版递增版本号
2. 重装后删除旧副本：`rm -rf ~/.hermes-web-ui/webui/<version>/`

## 不包含

- hermes-agent（runtime 下载，首次启动获取）
