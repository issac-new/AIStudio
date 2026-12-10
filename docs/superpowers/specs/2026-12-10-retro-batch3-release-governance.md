# 2026-12-10 批三·发布门收紧与治理对账：打包树与验收树一致、发布门面不静默缩水、治理脚本可自救、生成器生命周期闭合

## 背景

批一收口后对本批两面的开工调研（两路只读调研＋主会话锚点复核）：

**发布面**。发布主链 `release:packages`＝`release:check → release:preflight → make-release-packages.mjs`（内含严格门 release-gate），三条缺口经代码与历史清单实证：

- **验收树与打包树可不同**。打包用 `git archive HEAD`（make-release-packages.mjs:80-81），而门（release-gate 全步、qgate、npm test、build）全部跑在工作树上；全链没有工作树清洁度检查（四个发布脚本 grep `porcelain|dirty` 零命中）。RELEASE-MANIFEST 自己记着三点分裂先例：v1.0.29「版本进位提交 12c7f3d76 上全量 26 面通过…实际打包 commit 9023b338f」。vendor 注入态（几百项）是预期工作态，清洁度检查必须排除 vendor。
- **发布门面静默缩水**。release-gate 的门池从 `qgate status --json` 枚举（release-gate.mjs:174-185）——即项目钉死的 vibe-fast 档（.qgate/qgate.yaml:9），解析出 10 门；release 档（gate-packs/_profiles/release.yaml）解析出 21 门，差 13 门（3 个 delivery.*、4 个 api.* 契约、architecture.fitness、data.persistence-integrity、schema.migration-safety、security.sast-audit、L5.technical-debt、L0.intent-drift）。任何人改档位/禁用门，发布门面跟着缩，无栅栏。此外 verify-release-manifest 在浅克隆/非 git 仓只警告仍 exit 0（verify-release-manifest.mjs:246-250，批一 D6 的口径），绑定核验可整体静默跳过。
- **重复执行**。release:packages 一次调用里：全量 npm test 跑两遍（preflight 的 basic-check 一遍＋gate 内再一遍，各约 14 分钟）、release-report 两遍、qgate:build 两遍。

**治理面**。

- `qgate intent --revise` 的哈希重绑只扫项目侧 `.qgate/gates`（扁平 readdir，cli.ts:371-379），而引用 taskIntent 登记的两个真门（L0.scope-check、L0.intent-drift）都在 built-in gate-packs（47 个门 YAML）里——重绑机制对它们失效，登记变更后只能手工同步 pin。
- swarm-yuan 生成器生命周期四项（均已按 file:line 复核）：`--refresh --commit-fp` 在建议链「①升级 ②更新清单 ③inventory-verify ④commit-fp」的 ④ 被提前到 ①②③ 之前执行（generator/subcommands.sh:957-968），漂移证据当场抹掉；refresh 路径根本不跑 inventory-verify（它只在 mark-active 里串）。active 态重跑 `--mark-active` 直接 exit 0（subcommands.sh:814-816），无任何复验。同档 `--upgrade` 保留 active 且全程不跑核验（generate-skill.sh:1746-1749 只在升档时翻 draft）。L1/L2/L4 读配置各自只认单文件 `scripts/precheck.conf`（spec-first-lib.sh:65-73、state-machine.sh:27、fail-gate-hook.sh:255-257），而 L3 的 conf.sh 读五层链（含 precheck.patch.conf 用户覆盖层，conf.sh:46-52）——升级自建的覆盖层对 L3 生效对 L1/L2/L4 不生效，四层同判据的承诺在配置面分裂。升级不刷新 pre-commit 垫片（`_fg_install_precommit` 显式只在 create 生效，generate-skill.sh:2264-2267），垫片模板演进后存量项目停在旧垫片。另有三处生成器代码 raw source 单文件读 PROJECT_DIR（subcommands.sh:875,929、generate-skill.sh:2171），与 mark-active 主路径的五层读法可分裂。

## 变更

### 1. 打包前一致性闸（make-release-packages.mjs）

正式打包（非 `--dry-run`）前两项检查，任一不过即拒绝打包：
- 工作树清洁：`git status --porcelain -- . ':(exclude)vendor'` 为空（vendor 注入态豁免；路径限定排除法，不解析 porcelain 输出做过滤）。
- 准出回执：`.qgate/release-gate.json` 存在、`status=complete`、`commit` 等于当前 `HEAD`——门跑在别的提交上时拒绝。
`--dry-run` 维持既有明示豁免，跳过两项检查时打印一行说明。测试：临时 git 仓夹具三态（干净＋回执匹配 → 通过；脏树 → 拒绝且回执未写；回执 commit 过期 → 拒绝）。

### 2. verify-release-manifest 浅克隆 fail-closed

浅克隆或非 git 仓时 exit 1（打印「发布核对须在完整历史上执行」与当前缺口原因）；显式逃生门 `AISTUDIO_RELEASE_CHECK_ALLOW_INCOMPLETE_GIT=1` 维持批一口径（警告＋未核验标注）。完整历史仓行为不变。测试：夹具浅克隆 → exit 1；带逃生门 → exit 0 且警告在；完整仓 → 不变。此条变更批一 D6 的「浅克隆只警告」口径，决策记录见本规格 D2。

### 3. 发布门面不静默缩水：13 个缺口门实测后择优入步序

先在工作树逐个实测 release 档多出的 13 个门（`qgate run <id> --trigger release --require-pass --no-cache`），按实测结果处置：
- 当前 PASS 的门直接加入 release-gate 的步序（`builtinSteps` 固定追加，不再依赖档位枚举的运气）；
- 当前 FAIL 的门如实记录失败维度，不入步序，规格挂账（修复后批次再收）。
同时 release-gate 把本次生效门池清单写入 `.qgate/release-gate.json`（`gatePool` 字段），verify-release-manifest 校验清单非空且与步序自洽。tests：release-gate 步序测试扩到新清单；verify 测试扩回执校验。

### 4. release:packages 去重

把 `release:packages` 链改为 `release:check → make-release-packages.mjs`（gate 内建步已含 basic-check 严格档），preflight 的其余步骤（qgate-health、release-evidence、capability-matrix、audit-sample）并入 release-gate 步序，全链每步只跑一次。`release:preflight` 保留给 offline:package 与 release:incremental（它们不走 gate，preflight 是它们的准出）。package.json 值改动不增减 npm 脚本数；机制预算不受影响。测试：release-gate 步序单测扩四步；dry-run 烟测一次全链（不产出正式包产物）。

### 5. qgate intent --revise 覆盖 built-in 门

rebind 的扫描面从「`.qgate/gates` 扁平一层」扩为「项目侧 `.qgate/gates` ∪ built-in `gate-packs/*/gates/`」，两侧同一重绑逻辑（锚定 file: 行的块边界替换 pin）。测试：v03-l0 夹具补「pin 在 built-in pack」场景（临时内置根），断言 rebind 后 built-in 门的 acknowledgedSha256 更新、多绑定块不串位。

### 6. swarm-yuan 生成器生命周期四件

- **6a** `--refresh --commit-fp` 前置 `inventory-verify --strict`：校验不过不落新基线（subcommands.sh:957-968）；`test-project-fingerprint.sh` 改两态（先 verify 后落；verify 失败不落且非零退出）。
- **6b** active 态重跑 `--mark-active` 改为复验：跑 `verify_completeness --strict`＋`inventory-verify --strict`，失败 exit 1 带原因，成功打 info（不再无脑 exit 0）；`test-activation-contract.sh` 补两态。
- **6c** 同档升级前置复验：`--upgrade` 在任何变更落地前对当前安装跑 `inventory-verify --strict`，失败拒绝升级（fail-closed before mutation）；升档路径不变（本来就翻 draft 重走激活三关）。测试补同档升级两态。
- **6d** L1/L2/L4 配置读取统一五层链：`spec-first-lib.sh` 的 `spf_conf_val` 自含五层文件序（与 conf.sh `conf_files` 同序同语义，保持可拷贝无依赖），fail-gate-hook.sh 与 state-machine.sh 换用；`test-effective-conf.sh` 扩「L2 读法＝L3 读法」对照断言（含 patch 层覆盖生效）。本仓 `.swarm-yuan/hooks/` 副本随改同步（`l2-kit-parity` 锁字节一致）。
- **6e** 升级刷新 pre-commit 垫片：垫片模板尾注 `# swarm-yuan: shim-template-hash:<sha>`；create 写入；upgrade 时现垫片 hash 等于其记录值且不等于当前模板 → 旧模板生成、刷新；无 hash 或不匹配 → 视为用户手改，不动并警告。`test-generator-reliability.sh` 补三态（旧模板刷新、手改不动、新装带 hash）。
- **6f** 三处 raw source（subcommands.sh:875,929、generate-skill.sh:2171）统一走 `conf_value` 五层读法。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 清洁度检查用路径限定排除 vendor，不解析 porcelain 输出过滤 | vendor 注入态是预期工作态；排除法一行命令，输出过滤容易漏 `??`/改名等形态 | 打包者须先把非 vendor 改动提交干净——「边改边发」习惯作废（这正是目的）。备选「只警告」被否：那等于没有闸 |
| D2 | 浅克隆/非 git 从「警告＋未核验」改 fail-closed＋显式逃生门 env | 批一 D6 当时的顾虑是浅克隆里其他对账被连带带红；逃生门 env 保住了这个出口，而默认态不再允许静默跳过绑定核验 | CI 浅克隆场景要 fetch 完整历史或显式置 env。变更批一 D6 口径，已在批一规格的决策链上留痕 |
| D3 | 13 个缺口门「实测后择优入步序」，不盲目录入 | 门面扩大必须以实测 PASS 为前提，否则发布链堵死在没人跑过的门上；FAIL 的门挂账比假装纳管诚实 | 步序里固定清单＋档位枚举并集；以后修复一个收一个 |
| D4 | preflight 保留给 offline/incremental，release:packages 全走 gate | offline/incremental 不经过 gate，preflight 是它们唯一准出；主链去重只动主链 | release:packages 单次耗时显著下降（少一遍 14 分钟 npm test）；offline/incremental 保持原样 |
| D5 | intent rebind 两侧同扫同逻辑，不改 pin 存放位置 | 缺口是扫描面不是机制；把 pin 迁到项目侧要迁移存量绑定且引入第二份事实源 | built-in 门的 pin 从此可自救。备选「迁移 pin 到项目侧」被否 |
| D6 | mark-active 复验与升级前置复验用既有 inventory-verify --strict，不新造核验 | 激活三关本来就串这两个核验，复验是重放不是新机制；机制预算零新增 | active 重跑从秒级空转变秒级核验；同档升级失败即拒，不产生半升级态（校验在变更落地之前） |
| D7 | spf_conf_val 自含五层序而不是 source conf.sh | L2 kit 以「可拷贝无依赖」为设计约束（spec-first-lib.sh 头注），拷贝进项目的文件不能引用宿主 assets | 五层文件序在两处各写一份，用一致性测试锁同序。备选「拷 conf.sh 进 kit」被否：kit 体积与维护面扩大 |
| D8 | 垫片刷新用模板 hash 标记判手改 | 存量垫片无标记（视为手改，不动＋警告），新垫片带标记可安全刷新；不引入「覆盖用户改动」的风险 | 存量项目升级仍不自动刷新，打印警告指引用户手动重建。备选「无标记直接覆盖」被否：会毁用户手改 |

## 验证

读数采集于 2026-12-10，工作树 `fix-retro-batch3-release-governance`（基线 76f409365）。变异探针的做法是把关键判定改坏、跑对应测试、再原样恢复并逐字节比对。

- [x] 变更 1：`release-packages-consistency.test.ts` 七态夹具（一次性 git 仓把脚本复制进 `<fx>/scripts` 使 ROOT 指向夹具）：脏树拒绝且不进 gate、vendor 侧脏豁免（走到 gate 才失败）、回执缺席/commit 落后/缺 gatePool 三负例、干净树＋新鲜回执放行（失败落在 gate 环节）、dry-run 明示跳过。变异探针：脏树判定恒假化，1 例红。
- [x] 变更 2：`verify-release-manifest.test.ts` 26 例（新增浅克隆两态：origin 单提交仓→`--depth 1` 克隆→脚本复制进克隆；载体文件按校验器读取清单照单补齐）。浅克隆默认非零且报「无法核验…绑定（浅克隆）」；逃生门显示警告且不再出绑定拒绝行。变异探针：`bindingEnforced` 恒真化，2 例红。
- [x] 变更 3：13 门逐门实测（`qgate run <id> --trigger release --require-pass --no-cache --include-disabled`，读数=退出码+末行）——security.sast-audit 全绿；api.contract-alignment/surface-register/consumer-matrix/contract-breaking 与 delivery.operational-readiness/release-evidence、L5.technical-debt 八门 CONDITIONAL；delivery.runtime-evidence、architecture.fitness、schema.migration-safety、L0.intent-drift 四门 FAIL（intent-drift 需任务登记，本工作树无登记属预期形态）；data.persistence-integrity 依赖活体服务（server not ready）。处置：仅 sast-audit 入固定步序（`gate-security-sast-audit`），十二门逐门挂账待各自修复后批次再收；release 档启用门实数=21（api.* 真名是 contract-alignment/surface-register/consumer-matrix/contract-breaking，调研初稿的 api.contract/api.schema/api.pagination/api.errors 四名不存在）。gatePool 断言挂进 release-gate 编排测试（receipt.gatePool 数组形状＋builtinSteps 含 sast-audit 步）。变异探针：receipt gatePool 恒空，1 例红；打包端 gatePool 判定去掉，1 例红。
- [x] 变更 4：release:packages 主链去重（`release:check → make-release-packages`，gate 内含原 preflight 四步＋全量测试一次）；`release-gate.test.ts` 编排测试 57 例全过；步序单测锚定四步与 sast-audit 在列。dry-run 全链烟测由变更 1 的 dry-run 夹具态覆盖。
- [x] 变更 5：rebindScanDirs 抽成 loader 纯函数＋`rebind-scan-dirs.test.ts` 三例（项目侧第一项、l0 pack 在列且含两真门、项目侧缺席仍含 built-in）。变异探针：扫描面退回项目侧，2 例红。约束：测试不得对真 dist 包跑重绑（会把夹具哈希写进仓库内置门），故以纯函数断言扫描面而非行为重放。
- [x] 变更 6：shell 测试四文件扩展——指纹测试态 7 改拒绝态＋新增态 7c 通过态（6a）；激活契约加 active 重跑复验两态（6b）；可靠性加同档升级拒绝/放行两态（6c）；有效配置加 L2==L3 跨层一致三键＋单文件回归（6d）。变异探针：commit-fp 拒绝分支去 exit、mark-active 复验改 no-op、spf_conf_val 退回单文件，各 1 例红。swarm-yuan 0-2 级全量第一遍 117/2（两红为本批新短语触发 doc-numbers 泛化计数扫描的 'strict 2' 相邻误配及其传导）——调用断行消除相邻后第二遍 119/0。`.swarm-yuan/hooks/spec-first-lib.sh` 副本已随 6d 同步（l2-kit-parity 在合并不变量里全过）。
- [x] 实施中发现并顺带修的自身差错：六处 `set -e` 下 `$(失败命令)` 赋值静默退出（改 `|| _rc=$?`）；bash 3.2 变量名吞噬多字节首字节两例（`$_k（`、`$_shim_hash）`——全部花括号化）；一次变异探针用了只改文案不打行为的伪变异（重做为行为级）；spf_conf_val 分层版曾丢单引号剥壳的反斜杠（逐字还原）。又一处既有产品缺陷顺带定谳：inventory-verify 的「测试文件」维度在升档形态/空格路径下 SCAN_ERROR（本轮以夹具绕行并挂账，不在本批修）。
- [x] 整机（2026-12-10）：`npm run regress -- --scope merge` 16 面全部通过、0 失败、0 未执行；vitest 面 1377 个文件（1370 过、6 跳过）、11998 例（11990 过、14 跳过）。回归共跑四遍，前三遍的红全部为环境件或本批测试自身差错，逐条定谳：①fresh worktree 未预注入导致 vitest 首轴的 ensure-injected 与其余轴竞态（typecheck-client 伪 12 错、py 符号缺失、release-check 模块加载崩——直跑同文件即绿，预注入后消失）；②worktree 的 node_modules 被隔离走查的 vite 缓存目录占位成残缺真实目录，共享链建不起来（release-check 缺 vite-node 模块——移走残缺目录重链后消失）；③本批新断言自身两处差错（gatePool 断言误插进不写回执的用例＋与既有局部变量撞名；修后 16 例全过）。④为可执行性追加的事实修正：垫片产物按 6e 新形态重装（模板体+hash 标记），precommit-vendor-guard 的提取正则与断言同步；修正复跑都折进提交链。

## 设计文档影响

DESIGN_SYNC: touched（docs/DESIGN.md）

- docs/DESIGN.md「平台交付核心」行（6.3 节，约 2325 行）：release:gate 准出链描述随步序变化同步（步数、门池固定清单、回执 gatePool）；发布核对在浅克隆 fail-closed 一句入行。
- 其余无。

## 任务卡

- 范围：scripts/make-release-packages.mjs、scripts/verify-release-manifest.mjs、scripts/platform/release/release-gate.mjs、package.json（release:packages 值）、custom/qgate/src/cli.ts、skills/swarm-yuan/**（generate-skill.sh、generator/subcommands.sh、assets/spec-first-lib.sh、assets/hooks/、assets/state-machine.sh、tests/）、.swarm-yuan/hooks/、docs/DESIGN.md、本规格。
- 验收条目：变更 1-6 各自验收句；`test-project-fingerprint/activation-contract/generator-reliability/effective-conf/upgrade-dryrun-zero-write` 与 qgate v03-l0 全过；swarm-yuan 0-2 级全过；全档回归绿。
- 异常与恢复：13 门实测出现 FAIL 不入步序并挂账；release:packages 去重若破坏 dry-run 烟测则回退该变更单独立项。
