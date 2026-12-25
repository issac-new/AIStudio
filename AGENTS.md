# AIStudio 单仓 — AI 工作入口

一句话：AIStudio 是单一完整项目仓（原 ncwk 多仓于 2026-10-24 整合）：AIStudio 桌面应用（Electron + Koa + Vue 3）的二次开发层 + `vendor/` 钉版上游基线 + `simharness/` 推演 harness + `skills/swarm-yuan/` 技能本体。所有改动经 `patches/` 与 `custom/` 在构建期注入 `vendor/` 基线（`npm run inject`）。

## 工作规则

1. 只改本仓；`vendor/**` 是钉版基线（台账 `vendor/VENDOR.md`），注入后的脏态是预期工作态、不入提交（pre-commit 自动撤出）；基线替换只走 `npm run vendor:sync` + `VENDOR_SYNC=1` 显式通道。合并、拣选、回退进行中提交钩子不撤出 `vendor/`（基线变更随合并保留）；丢内容的兜底是推送前核对合并提交（`merge-vendor-guard`）。`vendor/**` 内禁建 `.git`。
2. 代码改动先写 `docs/superpowers/specs/YYYY-MM-DD-<slug>.md`，至少含「变更 / 决策记录 / 验证 / 设计文档影响」四段（设计文档影响=DESIGN_SYNC 声明：触及整合正本/数字总账须 touched 并同批修订，L2 钩子核验；纯内部变更 none 附理由）；spec 是决策事实源，不是事后补记。四段由 L2/L3 机检（`spf_sections_check`）；存量债豁免清单 `.swarm-yuan/spec-sections-baseline.txt` 只许减（达标即删，守门测试断言基线内条目仍不达标）。已合入主干的 spec 有内容收据（`.swarm-yuan/spec-receipts.jsonl`）：改写会判 drift，授权修订须 `SPEC_REBIND=1` 显式重绑。
3. 分支 `feat|fix|refactor/<slug>`，从 `origin/main` 起；并行会话用 worktree；清理只走 `git worktree remove/prune`，禁止 `rm -rf`。worktree 开工三步：`git worktree add .claude/worktrees/<name> -b <type>/<slug> origin/main` → 根目录写 `IN-FLIGHT`（session＋created）→ 直接 `npm run regress -- --axis vitest`（与 `npm test` 同一件事，但走回归入口的整机约束，见规则 4）。fresh worktree 无需手工建链：`pretest` 的 `ensure-injected` 会全量注入（实测 20s）并把 `node_modules` 自动链到主检出共享实例（N-4 已于 `a8002fd55` 根治）。注意 `inject` 会顺带跑两次运行时部署预检：自 `1dcd277d3` 起无论主检出还是 linked worktree，默认都只写检出内 `.runtime-deploy-shadow/`，不碰宿主安装树；应急直写宿主要显式 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1`（linked worktree 另加 `RUNTIME_DEPLOY_ALLOW_WORKTREE=1`），演练用 `--runtime <目录>` 或 `RUNTIME_DEPLOY_TARGET`。
4. 提交前跑目标测试 `npx vitest run <path>`；合并前 `npm run regress -- --scope merge`（按 `config/regression-matrix.json` 执行根 vitest、类型检查、构建与推送前各测试面；`npm test` 只覆盖 `custom/` 与 `scripts/`，不是全量）。新增测试面必须在 `config/regression-matrix.json` 登记，守门 `scripts/__tests__/regression-matrix.test.ts` 会拦下未登记的测试文件；新增服务端模块跑 `npm run typecheck:harness`。
回归入口自 2026-12-07 起带整机约束（`scripts/regression-matrix.mjs` 的 `enterGate`）：run 先取整机单飞锁（锁文件在系统临时目录的 `aistudio-regression-matrix.lock`，同一时刻整机只跑一套回归，后来者排队，进度行每分钟一条）、再过负载闸（1 分钟负载超过核数 ×3 就等，上限 10 分钟），测试子进程默认并发 4、谦让度 10（调用方已给 `VITEST_MAX_*` 时不覆盖）；`plan` 不占锁。等不到锁或负载不回落时按环境不满足退出 2：等对方跑完再重试，**不要改走全量 `npm test` 或 `npx vitest run` 绕过入口**——本机线上网关与回归同机，2026-12-06 两套并行回归曾把网关事件循环饿住（`loop stalled >10.0s` 至少 12 次、TUI 掉线）。直接跑目标测试不受锁约束，但只许单个文件或目录；推送前档同样排队。数值可调：`AISTUDIO_REGRESS_LOCK_WAIT_MS`、`AISTUDIO_REGRESS_LOAD_WAIT_MS`、`AISTUDIO_REGRESS_LOAD_FACTOR`、`AISTUDIO_REGRESS_MAX_WORKERS`、`AISTUDIO_REGRESS_NICE`，测试隔离用 `AISTUDIO_REGRESS_LOCK_DIR`。守门 `scripts/__tests__/regression-gate.test.ts`，设计见 docs/DESIGN.md 的 6.3 节。
5. 失败不隐瞒：测试红、步骤跳过、未验证项必须写进交付说明。
6. 安全纪律：审计不落敏感原值；密钥只存 env 名；不削弱既有安全边界。
7. 注释用中文，标识符用英文；注释只写约束与来源，不复述代码。
8. 本仓只存源码/脚本/文档/依赖清单；中间产物（node_modules、dist、runs、截图、离线包、evidence 二进制）不入库（.gitignore 立法，2026-10-24 用户指示）。`evidence/` 内 2026-10-28 之前的历史截图按冻结白名单保留、禁新增（守门 `custom/__tests__/evidence-binary-freeze.test.ts`）。
9. 访问上游树用统一解析序：显式 env（`OVERLAY_UPSTREAM_ROOT`）→ 仓内 `vendor/` → 旧兄弟 `upstream/`（先例 `scripts/build.mjs`、`scripts/serve-server.mjs`）。不要写死 `../upstream` 的层级假设——单仓检出没有兄弟 upstream，写死必坏。
10. 运行时部署（`scripts/deploy-agent-runtime.mjs`）：宿主安装树 `~/.hermes/hermes-agent` 只由宿主补丁流水线（登记脚本 `~/.hermes/patches/apply-source-patches.sh`）维护，部署脚本默认写检出内 `.runtime-deploy-shadow/`，不直写宿主（自 `1dcd277d3`，规格 `docs/superpowers/specs/2026-12-03-host-single-carrier-overlay-patch.md`）。覆盖层到达宿主的常规通道：`node scripts/deploy-agent-runtime.mjs --export-host-patch --write` 导出一枚覆盖补丁，再由管理员跑宿主登记脚本。应急直写须 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1`（linked worktree 另加 `RUNTIME_DEPLOY_ALLOW_WORKTREE=1`）加 `--apply`；直写时默认**保留安装树里与模板不同的文件**并报告，确需以模板覆盖时显式 `--force`，且直写留下的文件会被宿主看门狗当外来内容回收。模板落后于宿主时应把宿主已知良好态回灌 `runtime/`，不要强推覆盖。 宿主自 2026-12-06 起是**认证镜像宿主**：`~/.hermes/patches/overlay.py` 按发行版加补丁清单在树外构建镜像、逐字节维护安装树，看门狗每 5 分钟校验并还原。因此在本仓任何会话里：不得在 `~/.hermes/hermes-agent` 内改文件、`git commit`、`ruff --fix` 或做任何就地改写——提交被宿主提交围栏拒绝，文件改动 5 分钟内被还原并归档，期间启动的进程会导入外来内容；部署脚本对认证宿主的 `--apply` 一律拒绝，`RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1`、`--runtime`、`RUNTIME_DEPLOY_TARGET` 都绕不过，也没有别的开关；宿主热修（含 lint 修复）只走一条路：在认证树文件的副本上把改动做成宿主补丁，登记到 `~/.hermes/patches/apply-source-patches.sh` 末尾的 SPECS，再跑宿主管线，规程见 `team/skills/devops/hermes-source-patch-persistence/SKILL.md`。
11. 强制面分三处、都随仓入库：L2 提交强拦的判定库与钩子在 `.swarm-yuan/hooks/`（由 `npm run skill:build` 从 `skills/swarm-yuan/assets/` 渲染——该命令需生成态技能目录，只在主检出生效；worktree/新克隆直接使用已入库副本，字节一致性由 `custom/__tests__/l2-kit-parity.test.ts` 锁）；推送前 `pre-push` 执行 qgate L0 门集（默认强制拦截，`QGATE_PREPUSH_ENFORCE=0` 降级为告警，`QGATE_PREPUSH_SKIP=1` 关闭；CONDITIONAL 不再视为通过，`DEGRADED/STALE` 由 `scripts/qgate-health.mjs` 拦下），随后执行回归矩阵的推送前档（`config/regression-matrix.json`：快速测试面每次推送都跑，路径触发面按变更命中；失败与未执行都默认拦截）。钩子的端到端验证只在一次性克隆里做（对象共享、远端指向临时裸仓库），不得在真实仓库上试推——钩子环境带 git 内部变量，含 git 夹具的测试会因此波及调用方仓库与远端（2026-11-24 事故）；四层上下文读取计量由 `custom/qgate/plugin/hooks/post-tool-read.mjs` 落 `.qgate/reads.jsonl`，端点 `/api/harness/obs-signals` 的 `contextReads` 面消费。
12. 多会话 merge 冲突属主解（2026-11-04 用户裁决）：双活会话下在 main 上发起的 merge 报冲突时，**只有分支属主会话有权解冲突并完成 merge**（唯一例外=属主明确让渡）；非属主发现他人 merge 冲突只通报不动手。依据 v0.22.7 轮实录：代解即使结果优质，同轮 VENDOR.md 台账在 merge 环节被静默回退旧版且无人对 merge 全量内容负责（75af34ee7 回植才闭环）——决策链见 `.swarm-yuan/decisions.jsonl` 同日 UserChallenge 条。
13. 机制预算与退役条件（2026-11-05 治理可信度修复）：新增门/钩子/脚本/账本必须在 `config/mechanism-budget.json` 登记 `sunset`（owner、reviewBy、retireWhen），并配对一项删除或降级；`node scripts/governance-lint.mjs --budget` 超限即失败。门、脚本、账本、npm 脚本四类的上限须等于在册数：退役机制后同批下调 `limits`，上限高于在册数同样报 problem（2026-11-23 复盘：scripts 上限 139 对在册 74，预算约束空转两日）。禁止只加不减——上一轮复盘的 D3（治理通胀）就是新增机制没有退役条件。合并后静态不变量（manifest/docs/L2/收据）由 `scripts/merge-invariants.mjs --check` 在 `pre-push` 与 `scripts/maintenance/merge-to-main.mjs` 双点拦截。

14. 任务卡单槽位与并发推送（2026-11-27 用户裁决，按执行会话推荐）：推送前门的 `L0.scope-check` 与 `L0.intent-drift` 按 `.qgate/registers/task-intent.json` 里登记的任务卡收窄改动范围，卡只有一个槽位。槽位里是别的会话在途任务的卡时，本批推送会被判「范围外」：先撤回本地主干上的合并（`git reset --keep <origin/main>`；共用主干上的未推送合并会连带阻塞他人推送），再在自己的分支上经 `node custom/qgate/dist/cli.js intent …` 登记本批任务卡（范围写实际变更集，验收条目取自规格），并把 `custom/qgate/gate-packs/l0/gates/scope-check.yaml` 与 `intent-drift.yaml` 里的 `acknowledgedSha256` 同步成命令打印的哈希，随批推送；推送成功后把对方在先的登记与两处绑定按字节归还（带一份 `DESIGN_SYNC: none` 的治理规格）。不得用 `qgate waive` 或 `git commit --no-verify` 代替。先例见规格 2026-11-27-task-card-single-slot-return。

15. 吸收轮入口（2026-11-28 用户批准，规格 2026-11-27-absorption-regime-unify）：外来材料（文章、论文、报告、代码仓、技能包、上游版本差量）用于改进本仓、hermes 智能体团队或 swarm-yuan 之前，先查吸收总账 `team/shared/research/absorption-ledger.md` 的同源行，再按 `team/skills/devops/article-methodology-fusion/SKILL.md` 的「跨对象总规程」执行。收口时在总账写轮次行，记档待定项逐条入账；新写的吸收规格在抬头写「吸收总账：编号」。守门是 `custom/__tests__/absorption-ledger.test.ts`。吸收对象是代码仓或上游版本时，同一批必须在技术组件台账 §三（`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md`）建跟踪行或刷新既有行——台账的历次全量复测只扫在册行，只立规格不建行的线此后一次都扫不到（2026-12-24 AgentTeams 漏建行实录，该表勘误 #35）。

## 目录导航

| 路径 | 作用 |
|---|---|
| `custom/server/` | Koa 服务端扩展；域索引见 `custom/server/AGENTS.md` |
| `custom/client/` | Vue 客户端扩展；组件约定见 `custom/client/AGENTS.md` |
| `custom/qgate/` | 质量门禁框架（L0-L5 gate packs） |
| `patches/` | 上游注入补丁（编号 series）；改上游行为必须走这里 |
| `vendor/` | 上游钉版基线（hermes-studio v0.8.49 / hermes-agent v1.1.1 / zcode 4.2.0）；只读，台账见 `vendor/VENDOR.md` |
| `simharness/` | 全流程推演 harness——其中的**组织/治理/串联类功能＝研发治理和协作的能力**（2026-11-21 立法，产品正身；判读正本已在 custom/server/governance，能力面按 P1-P4 路线图逐批产品化）；其余（环境供给/采集/场景）为推演设施；SIM_ROOT 等运行态在仓外 |
| `skills/swarm-yuan/` | swarm-yuan 技能本体源码（六段目录；dist 离线包不入库） |
| `runtime/` | agent 运行时扩展（Python/TS 工具与检查器；部署到 ~/.hermes/hermes-agent） |
| `scripts/` | 构建/注入/验证入口（根只放被 package.json、CI、qgate、源码或测试调用的脚本与共享库；归位规则见 `scripts/README.md`）；`regression/` 走查探针、`maintenance/` 迁移对账 |
| `docs/` | 文档入口见 `docs/README.md`（现行入口、目录职责、命名与归档规则）；历史报告在 `docs/reports/` |
| `docs/superpowers/specs/` | 设计规格与决策记录（单一事实源；新增 spec 一律落此） |
| `registries/` | 客户端/服务端路由与功能注册表 |
| `team/` | SwarmTeam 多 profile 部署包（脱敏正本；安装指南见目录内 README） |
| `zcode-patches/` | Ycode（zcode 分叉，编码引擎）补丁 series：ACP/RPC/CUA/技能根兼容，不是编辑器专属面 |
| `evidence/` | 验证证据留档；2026-10-28 前 34 张历史截图为冻结白名单（禁新增二进制，守门 `custom/__tests__/evidence-binary-freeze.test.ts`） |
| `assets/` | 静态资产与技能品牌配置 |
| `config/` | 特性开关单一读取点（`config/features.ts`，`import.meta.env.VITE_*`）；`features.cockpit/eval/...` 等门控在此 |

### 隐藏目录（入库但易漏）

| 路径 | 作用 |
|---|---|
| `.swarm-yuan/` | 本仓自身的 swarm-yuan 项目状态：`hooks/pre-commit`（`core.hooksPath` 指向的 L2 钩子）+ decisions/trace 台账——**有意入库**，fresh clone 即得钩子与留痕 |
| `.qgate/` | 入库仅 `qgate.yaml` 与 `gates/*.yaml`（项目覆盖门）；`cache/ evidence/ runs/ junit-report.xml hooks.log` 等运行态由目录内 `.gitignore` 排除、不入库 |
| `.archived-patches/` | 退役补丁族档案（旧 matrix 系列 018-061 等） |
| `.github/` | CI 五个工作流：`qgate.yml`（门禁框架自测）、`product-tests.yml`（产品测试）、`regression-axes.yml`（推演/Python/Ycode 分轴）、`swarm-yuan.yml`（技能本体回归）、`governance.yml`（治理检查） |

### 本地基建（不入库；.gitignore / info/exclude / 自忽略兜底）

`upstream/`（升级源缓存，pristine 规则见 `vendor/VENDOR.md`）、`archive/`（旧仓归档+bundle）、`sim-mux/`（SIM 运行数据）、`governance/`（治理生产仓，嵌套 git）、`.claude/`（worktrees）、`.zcode/`、`.gstack/`、`.superpowers/`、`node_modules`（符号链 → `vendor/hermes-studio/node_modules` 借用）。新增本地目录须同步加忽略规则（通用产物进 `.gitignore`、机器特定进 `info/exclude`），禁裸放污染 git status。

## 三条不变量

- **单一事实源**：契约、阈值、格式只定义一处；改一端必须同步消费者与守门测试。
- **fail-soft 不造假**：源缺席返回 `null` / `available:false`，不猜数；审计失败可见但不阻断业务。
- **执行层强制**：权限与沙箱不能只靠提示词，边界上的确定性检查优先。

## 输出格式

结论先行 → 改动清单（文件:行）→ 验证命令与结果 → 未做/未验证项。
