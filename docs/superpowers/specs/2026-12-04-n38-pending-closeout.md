# 挂账 N38 清偿批：Ycode 依赖升级、部署脚本自然退出、门禁用例抖动、team 仓宿主同步（2026-12-04）

> 状态：N38-1、N38-2、N38-4、N38-5 本批清偿，读数见「验证」；N38-3 网关重启的时机由用户定，本批不执行。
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
- 守门三条：放宽熔断后睡 2 秒的桥不被杀、同步照常完成并落快照；熔断到点仍会杀桥，同步降级返回、不落快照；不设环境变量时缺省熔断仍是 8 秒（睡 1 秒的桥不被杀，睡 20 秒的桥在 8 秒被杀）。
- 只睡不起 Python 的桥由壳脚本 `exec sleep` 实现：被杀的就是 sleep 本身。第一版用「`sleep 9` 再 `exec python3`」，壳进程在 8 秒被杀后它派生的 `sleep` 还握着输出管道，同步要到 9 秒才返回，断言因此误红。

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
- 两个方向都做：仓到宿主把 L035 吸收批写进仓、没落到宿主的规则文档补过去（`permission-semantics.md` 六条六用例等）；宿主到仓把活体上更新的内容回灌，逐段做脱敏判断，有意不出的写明。
- 插件副本（第三方代码）单独一类：仓里的副本落后于宿主实际部署的插件目录修订版，按宿主到仓整体镜像。
  - hindsight（27 个档位）：仓 1.0.1 → 宿主 1.2.4（上游 vectorize-io/hindsight，修订 f14cc1eb…）。每个档位 16 个文件更新，新增 5 个测试与锁文件；仓独有的旧测试 `tests/test_local_runtime_install.py` 随旧版退役（1.2.4 的 `tests/test_local_runtime.py` 已覆盖安装守卫）。
  - langfuse（24 个档位）：两边都标 2.0.0。宿主 38 份里 37 份逐字节一致（官方插件仓，修订 e7a218f2…），仓取这一版：每个档位 9 个文件更新，新增 4 个。
  - homeassistant、spotify（各在 orchestrator 一个档位）：宿主副本来自官方插件仓的新修订，分别 17 个与 25 个文件更新或新增。
  - 安装回执 `.hermes-catalog.json` 与安装元数据 `.install-metadata.json` 里的同名插件条目随代码同步到宿主值（内容是公开目录地址、修订号与安装时间；宿主多装的 qqbot、weixin、yuanbao 不进仓）。
  - 镜像前对 79 个宿主源文件做了敏感信息扫描（密钥样式、口令赋值、内网地址与主机名、邮箱、用户名与卷名、个人路径）：命中的都是文档示例地址、`Path.home()` 这类被误匹配的写法、测试夹具里的占位令牌；落盘后自检 689 个复制文件不含用户名、卷名与个人路径。
- 人格文件与档位内其他（198 个路径逐段审查）：
  - 宿主到仓 19 份 SOUL.md：完成交接一行由「至少含」改为「三键必在、空列表不可缺席」；orchestrator 另取收尾契约一行与文末「输出契约」节，派单守门、查新锚点与真实路径三段有意不出。
  - 宿主到仓的安全修复两处：orchestrator 的 `hindsight/start.sh` 把记忆库服务从全网卡绑定改为只绑本机并开访问日志（注释改写成不带内部事故信息的说法）；ops-devops 的协议违规消费者发看板评论时显式带 `--board ops`。
  - 27 份 `hindsight/config.json` 补 `observation_scopes: shared`（仓里缺这个键，装上会退回无范围）。
  - `_shared` 下 12 份规则文档取宿主 11 月增补的通用章节；6 份被脱敏误伤的文件（带 `REDACTED` 记号）按宿主原文恢复；data 三档的版本锁定与升级评估取版本进位；10 个看门狗与巡检脚本取宿主的修复。
  - 仓到宿主 10 个文件：`permission-semantics.md` 六条六用例、`action-contracts.yaml` 四个 MCP 服务的 289 行动作契约、`defensive-patterns.md` 第二节、负责人登记表头注、台账索引归档说明、两个巡检脚本（仓版含 11-21 至 11-26 的修复）、夜间雷达守护脚本的挂载守卫、完整设计文档及其缺口台账。另把 27 份 `hindsight/config.json` 里无人读取的 `recall_method` 改名为插件 1.2.4 实际读取的 `recall_prefetch_method`（值不变，行为不变）。
- 技能（178 个差异文件逐段审查）：
  - 整文件取宿主版 122 个：28 个只是上游把 `browser_vision` 等分立工具改名为 `browser_exec`；12 个网页设计模板取上游 12-03 版本；google-workspace 三个脚本取 11-17 的安全加固版（令牌文件以 0600 权限原子写入）；p5js 导出脚本取保留 Chrome 沙箱的重写版；Docker 挂载排障取宿主改回四档修复阶梯的结论。
  - 逐段合并 29 个：宿主新增的通用规则并入；暂缓 96 行（实时入口状态、内部事故留痕与时刻读数、cron 作业号、内部调研存档路径、本机一次性对象哈希），泛化改写 88 行（规则本体保留，内部卡号、批次标签、本机组件名换成公开写法）。改写稿由三个子智能体分头起草，主会话逐条按句内差异验收。
  - 带入回灌内容所引用、仓里没有的宿主独有文件 40 个：google-workspace 的 `_secure_storage.py`、daily-intel-brief 的双通道抓取配方、cold-archive-before-delete 的归档校验脚本，以及 research-methodology 1.4.0 的配套（信源地图、三份专题参照、16 张模式卡、文献检索与查新脚本）。
  - 仓到宿主 8 个：L035 吸收批写进仓的 cybernetics-dual-lens 1.6.0、kanban-crash-recovery 1.3.0、kanban-worker-crash-triage-orch 补充段；article-methodology-fusion 2.0.1 与依赖它的 fusion-governance-patterns、harness-fusion-patterns；acp-provider-selection、readjudication-orch。三件依赖吸收总账的技能落宿主时，把 `shared/research/absorption-ledger.md` 一并落过去（宿主此前没有）。
  - 两边各缺对方一节的 3 个按差异块逐块合并，两边写同一份：security-tool-landscape-tracking（仓的时态修正与 11-07 刷新段，加宿主的 AntiFox 小节）、evidence-governed-execution（并入宿主 2.4 节，1.2.0）、security-domain-delegation（Scope Guard 规则合为七条，1.7.0）。
- 知识库：宿主比仓多 8 份公开威胁情报条目（来源是厂商博客与公开报道），去掉派生它们的卡号与工作区指针后进仓。索引双向合并：仓补 8 条，宿主补回仓独有的 Chrome XML UAF 条目（宿主的知识文件在、索引条目丢了）。
- 做法与逐类处置见「决策记录」D7 起，实施读数与待裁决清单见「验证」第 10 项。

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
- **D10（N38-2）插件副本按宿主修订版整体镜像，不逐文件挑。** 宿主副本是插件目录安装出来的完整修订版，逐文件挑会拼出一个并不存在的版本。代价是这一步的提交有 797 个文件变更，审阅时要按插件而不是按文件看。
- **D11（N38-2）宿主上的两个孤例不动。** orchestrator 档位的 langfuse 是 12-01 的更新版本（另外 37 份都是 11-17 的版本），teamai-instructions 的宿主副本 12-04 17:26 被别的会话改过。它们是宿主上尚未定型的改动，仓里不跟，留给用户裁决是否推广。
- **D12（N38-2）`unattended` 标注随文件回灌。** 宿主 19 个技能的 frontmatter 里有 `metadata.hermes.unattended: ok|confirm`，11-22 批量写入。上游加载器只读这个节点下的 `tags`、`upstream`、`related_skills`，宿主安装树与工具里也没有读取点。它是无害的描述性元数据，回灌后仓与宿主一致；不想要的话一条命令可以剥掉。
- **D13（N38-2）gongwen-suite 正名不回灌。** 宿主把 7 个技能里的写作质量门从 `document-writing-craft` 改指 `gongwen-suite`；后者自标内部许可、仓里没有，前者宿主没有。仓保留 `document-writing-craft`，改名行不出，留用户裁决是否把 gongwen-suite 脱敏进包并替代旧技能。
- **D14（N38-2）逐段合并按行而不按块。** 审查给的暂缓行往往只是差异块里的一两行，按块暂缓会把同块的通用规则一起跳过（试跑时 `nightly-loop-ops` 宿主第 222–456 行整块没进来）。改法：块内逐行；替换块先二次比对细分，细分不了才整块保留仓的原样；暂缓的半句用泛化表补全。代价是改写稿要逐条验收。
- **D15（N38-2）仓独有的句子不能被宿主版本顶掉。** 逐段合并对「两边各改了同一行」的块默认取宿主。落盘后对 29 个文件逐个排查仓里消失的行：中一处（`cron-job-management` 的「cronjob action=update 不暴露 pin 参数」），已补回；其余 30 行逐个核过，是宿主新写法取代的旧句。
- **D16（N38-2）宿主独有文件只带入被回灌内容引用的。** 宿主 `skills/`、`shared/`、`profiles/_shared/` 下有 8 万多个仓里没有的文件，按类定性：运行态、密钥与备份（`.env*`、知识库令牌文件、`*.bak*`、curator 状态）不出；内部调研归档（`shared/research/` 6.5 万个文件、arsenal、domain-knowledge）不出；个人与家庭内容（k12edu 及 k12 系列技能）不出；自标内部许可的技能（gongwen-suite、exposure-priority-engine 等）不出；上游安装的技能副本（swarm-yuan 安装件、teamai、diagram-design）不出。devops 下宿主多出的 52 个内部运维编排技能没有逐个审，待裁决。
- **D17（N38-2）team 扩展序不进位。** 版本仍是 `v0.23.6-team.2`。本批不发版，进位却不出包会对不上已发布的包；下次发版批进到 team.3 并承载本批。
- **D18（N38-2）知识库新条目去掉卡号，公开威胁情报的 IOC 保留。** 新带入的内容按较严的口径：派生它的看板卡号与工作区指针去掉。防守方用来检测的恶意 C2 地址、后门公钥指纹来自公开报道，原样保留。仓里存量条目仍带卡号与本机读数，两种口径并存，是否回头清理存量待裁决。
- **D19（N38-2）公开包里存量的真实记号不在本批修。** `origin/main` 的 `team/` 里有 42 个文件、112 处真实用户名或卷名（`skills/` 16 个、orchestrator 13 个）。本批没有新增，9 个文件反而减少。修它要逐处判断是否影响脚本运行，另批做。

## 任务卡七项

### 业务完成条件

挂账台账 N38 的五项里四项清偿并有读数：Ycode 三条依赖升到修复线之上且在案清单相应条目删除；team 仓与宿主复比对后仍不同的文件全部归到四类之一，未解释的差异为零；部署脚本不再经 `process.exit()` 退出；质量门禁用例满载整面连跑 3 轮 0 红。N38-3 网关重启单列为待用户定时。

### 输入与来源

挂账台账 2026-12-04-release-v1025-pending-batch；第六轮全量回归日志（`kg-quality-gate` 用例耗时 8078 毫秒）；发版规格 2026-12-04-release-v1.0.25-overlay D9、D16；2026-11-24 Ycode 依赖安全刷新规格（补丁 013 的做法）；2026-12-04 08:15 的 team 仓宿主比对读数（记忆 team-repo-host-drift-20261204）。

### 工作流边界

动 `scripts/deploy-agent-runtime.mjs`、`scripts/inject.mjs`、两份守门测试、`custom/server/knowledge/board-graph.ts` 与其用例、`zcode-patches/`、`config/` 三份清单、`team/` 与宿主 `~/.hermes` 的 profile 规则文档与技能、`docs/DESIGN.md`。不动 Ycode 源码基线，不动 `patches/`，不动宿主安装树 `~/.hermes/hermes-agent`，不重启网关，不发版。

### 工具与副作用

Ycode 依赖升级要重新解析锁文件并在工作树里独立安装 `vendor/zcode/node_modules`（pnpm 仓在外置盘，硬链接，不占系统盘）。部署脚本的路径验证一律指向临时目录与假 HOME，导出预演不带 `--write`。team 同步的宿主侧写入只落在规则文档与技能文件，运行中会话读到的仍是同一份路径。

### 结果与证据

规格「验证」段逐条记读数；变异探针（部署脚本 1 个、熔断 3 个）与改前改后路径对照的输出留在本机 `/tmp/n38/`。

### 异常与恢复

补丁 016 在干净基线上放不上时，按既有做法先 `npm run clean` 再 `npm run inject`，不在注入态上手改锁文件。team 同步的每一笔宿主写入前，原文件按相对路径备份到本机临时目录，出错按备份逐文件还原。部署脚本改坏时回退 `5b451149f`，规避做法（两处加 `--single-threaded`）在那笔提交之前。

### 验收反例

部署脚本里再出现 `process.exit(`：静态守门必红。桥接熔断的缺省值改成 60000、收紧到 500、或忽略环境变量：三条守门各自必红（已实测）。只把 `snapLabels` 改成容忍目录不存在而不放宽熔断：慢桥包装下用例仍红（已实测，报错从 `ENOENT` 变成断言不等）。`zcode-patches-guard` 改回逐补丁核对精确版本：登记 016 后 013 必红。在案清单条数与写死值不一致：`dependency-audit` 守门必红。

## 验证

1. N38-4：改后的脚本压测 900 次（并发 10、不带旗标、1 分钟负载 27），挂住 0 次、非零退出 0 次、最长单次 1015 毫秒。对照：同一条件下起改前的脚本 900 次，19 次存活超过 5 秒被杀。
2. N38-4：`scripts/__tests__/deploy-agent-runtime.test.ts` 14 例全过（原 13 例加静态守门 1 例）。变异探针：末行改回 `process.exit(main())`，静态守门转红，脚本按 sha256 还原。
3. N38-4：九条路径改前改后退出码与 RESULT 末行逐项一致——dry-run 0、`--apply` 0、保留目标 2、保留目标下 `--apply` 2、`--force` 冲突 2（旧文件已备份）、`--explain-worktree` 0、`--export-host-patch` 只读预演 0（41 枚补丁洁净室正放与反查通过）、影子目录预演 0、找不到覆盖层根 1。源缺失 1 与导入冒烟失败 1 由守门用例覆盖。
4. N38-5：确定性复现——临时用例让桥接包装脚本先睡 9 秒，未改的用例报 `ENOENT … scandir …/versions/board-qg1`、耗时 10334 毫秒，与第六轮回归同一报错；改后 8 例全过。
5. N38-5：变异探针 3 个全红并按 sha256 还原——缺省熔断改 60000（缺省用例红）、忽略环境变量（放宽用例红）、缺省改 500（缺省用例红）。知识图谱目录 8 文件 41 例全过。
6. N38-5：满载整面（根 vitest 全量并发，开跑 100 秒后叠加部署脚本 900 次压测）连跑 3 轮，该用例 8 例全过——三轮耗时分别是 19.3、17.4、17.3 秒，压测开始时的一分钟负载是 79、118、117。三轮整面读数相同：1340 个测试文件通过、6 个跳过，11489 例通过、15 例跳过，0 失败；三轮耗时 149、149、143 秒。同一三轮里部署脚本压测各 900 次，存活超过 5 秒的都是 0 次，最长单次 515、518、440 毫秒。
7. N38-1：`pnpm audit --prod` 复扫 Ycode 生产依赖 31 条（高危 22、中危 7、低危 2）。dompurify、cross-spawn、node-forge 三个包已无任何通告，四条目标通告消失；tar 与 minimatch 两条仍在（跨大版本，留在清单）。`node scripts/dependency-audit.mjs`：通过，清单外拦截 0，清单 36 条元数据完整。
8. N38-1：Ycode 类型检查（345 秒）、库表契约（4 秒）、静态检查（6 秒）三面通过。工程测试面 1189 例：1163 过、25 跳过、1 红——在案的环境性存量红 `e2eSharedStageCache`「只保留最近几份快照」（期望 k3、k4，实得 k1、k2、k4），与 v1.0.24、v1.0.25 两轮记录一致，升级前后同为这一条。
9. N38-1：隔离引擎冒烟。先按依赖闭包构建 `@zcode/server`（只建服务端自己的产物时缺 `packages/shared` 的产物，起不来，与 11-24 记录相同）；隔离 HOME、数据目录、凭据密钥文件与端口下 611 毫秒监听，`/ws` 握手返回 101，数据落在隔离目录，停止后无残留监听。已安装的三个包各只有一份：cross-spawn 7.1.2、dompurify 3.5.1、node-forge 1.4.4。
10. N38-2：宿主上 `permission-semantics.md` 六条六用例，与仓逐字节一致。同步后复比对：仓 `team/` 4807 个文件，4471 个与宿主一致（含只差占位符的），176 个是仓独有的公开分发件；仍不同的 160 个全部归类——按设计脱敏与运行态 80（配置与定时任务实例 34、运行态 5、插件安装回执 28、自动生成物 2、占位符写法差异 11），有意不出 50（差异行全落在暂缓或泛化行上），插件孤例 9（D11），待裁决 21。读取 team 内容的 16 个测试文件 227 例全过。宿主侧本批共写入 45 个文件，原件备份在仓外 `.claude/n38-host-backup-20261204/`。
    - 待裁决 21 个：两边各写各的、需人工合并的 7 个（`shared/README.md`、`generate-configs.py`、`profiles.yaml`、`tech-components-ledger.md`、`context-layers.yaml`、`committee-review.md`、`cron-list-card-disposition.md`）；宿主为垫片、仓为旧完整实现的脚本 6 个（`cron_paused_watchdog.sh`、`ontology-metadata-watchdog.sh`、`weixin_backlog_deliver.py`、`weixin_backlog_tick.sh`、`schema-gate-drift-check.sh`、`ontology-cq-regression.py`）；依赖仓内没有的微信直发脚本的 `egress-audit-watchdog.sh`；gongwen-suite 正名 6 个（D13）；装机基线取哪份的 `tool-inventory-baseline`。
    - 两处事实没有核验，发布前要查原文：KEV 技能里 BOD 26-04 换代与锚例 CVE-2024-27834 入 KEV 的说法；供应链技能里 Cursor 扩展市场缓存投毒事件的细节。
11. 合并档回归 `npm run regress -- --scope merge`：16 面 16 通过，0 失败，0 未执行。根 vitest 1340 个文件、11489 例通过；团队包 Python 契约测试 63 例通过；服务端类型检查、客户端类型棘轮、前端构建与出厂口令扫描、包体积预算、qgate 自测、治理 lint 与机制预算、合并不变量、推演门、runtime 扩展测试、swarm-yuan 锁测试、会话摩擦面、依赖审计（studio 5 条、Ycode 31 条都在清单内，新出现 0）、发布清单对账、编码引擎配置快照各面通过。
12. N38-1：补丁 016 经 `npm run clean`（旧序列）与 `npm run inject`（新序列，zcode 通道 15 枚）重放后，注入态的 `package.json` 与 `pnpm-lock.yaml` 与补丁生成态逐字节一致，反向校验通过。守门 `zcode-patches-guard` 6 例全过；探针：换回逐补丁核对精确版本的旧写法，013 的 `node-forge@1` 转红。`dependency-audit` 守门 11 例全过。`release:check` 四模块对账通过；`governance-lint --budget` 0 个问题。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/DESIGN.md

- 设计正本「Ycode 依赖安全刷新（2026-11-24）」行后补一行「Ycode 生产依赖二次刷新（2026-12-04）」：补丁 016 的三条覆盖项、cross-spawn 的可达条件、在案清单 40 → 36、tar 与 minimatch 仍待基线换血，以及对应的守门与验证面。
- N38-4（部署脚本改自然退出）与 N38-5（熔断可放宽）是实现层改动，退出码契约与 RESULT 状态面不变，设计正本没有相应表述需要修订；这两项随 5b451149f、832acc345 入库时本声明为 none。
- N38-2：team 版本载体不进位（D17），数字总账与载体清单不动。设计正本「机制预算」段里补丁两类的在册数订正一句：原文写上限尚未同批上调、属待清偿差额，核对现状是两类上限与在册数相等（patches 509／509、zcodePatches 15／15）。
