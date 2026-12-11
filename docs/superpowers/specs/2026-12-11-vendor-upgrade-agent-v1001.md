# 2026-12-11 vendor 升级批：hermes-agent v1.0.0 → v1.0.1

> 吸收总账：L046
>
> 上游身份：v1.0.0 = `2e0157dd930767521e3f9ed1a7f61a7b59a0576d` → v1.0.1 = `1432f26bd6df5474ce36fb3c77acf4555de283c7`（提交哈希口径 `v1.0.1^{commit}`；tag 对象 `64b4feacbb6c3f1ac31b9cd271cbb09d2ba46f48`，`git cat-file -t` 分别为 commit / tag）。上游 2026-12-11T00:41:13Z 发布，是 releases 列表的 Latest（非预发布、非草稿）；v1.0.0 是 v1.0.1 的祖先（`merge-base --is-ancestor` 通过）。**差量 1545 提交 / 3044 文件 / +143,078 −41,776 行**（新增 389、删除 49、修改 1830、改名 776）。按顶层目录：apps 1509、tests 648、hermes_cli 222、gateway 122、agent 70、scripts 51、tools 37、locales 35、plugins 33、tui_gateway 30。改名几乎全是文档站从 `website/` 挪进 `apps/`（website/docs 447、website/i18n 264、website/static 44）。上游新增或移除的顶层条目：无。Python 版本面不变（`.python-version` 与 `pyproject.toml` 的 requires-python 零改动）。
>
> **上游没有给完整的变更说明**：发布说明写明「Full curated release notes for this window ship with v1.1.0」，本版只列了一小段「未写入文档」的功能清单。所以本批没有「升级说明」可逐条对账，把关手段换成本仓自己的回归矩阵，加对发布说明点名功能的逐项取证（决策 D7，结果见「发布说明点名功能的逐项取证」）。一手材料（发布说明原文、上游差量清单）存档在 `/Users/cuishi/lab-migration-20261211/`。

写给谁看：本仓 AI 会话与维护者——判断这轮换血改了什么、凭什么算完成、哪些口径还要人裁决。

## 变更

1. **vendor/hermes-agent 基线换血**：`npm run vendor:sync` 显式通道整树替换（工作树 `chore-vendor-agent-v1001`，起点本地 `main`＝`0e8e619ab`），`upstream/hermes-agent` 缓存树同批 checkout 到 v1.0.1（保持干净）。入库树对象等于 `v1.0.1^{tree}`（`c314521f1`）。
2. **agent 面补丁 121 枚在新基线落位**：119 枚直接落位，2 枚三方差分移植（595、707，见下表）。路由前缀表不扩（决策 D6）。
3. **runtime 覆盖层**：按仓内对账工具逐件定性（禁整体重镜像，决策 D9）。提交后首跑报 8 条未定性差异，逐件三方比对后 5 条滞后重镜像、3 条外科合并，读数见「验证」。
4. **载体链进位**（17 个文件）：`vendor/VENDOR.md`（表行＋新条目）、`AGENTS.md`、`README.md`、`docs/DESIGN.md` 基线段、`team/VERSION`→`v1.0.1-team.1`、`team/version.json`、`team/README.md`、`team/README_zh.md`、`team/WINDOWS-OFFLINE-INSTALL.md`、`team/requirements.txt`（仅注释）、`RELEASE-MANIFEST.json`、`scripts/offline-template/install/README-windows.md`、`simharness/README.md`、设计导读、数字总账、技术组件台账、吸收总账。
5. **三处既有文档漂移随批订正**：
   - 团队技能 `hermes-desktop-plugins` 1.0.0 → 1.0.1，它指向上游插件 SDK 指南的路径从 `website/docs/` 改为 `apps/docs/content/en/`（上游文档站迁址）。
   - 运维参考写「已发布的 1.0.30-overlay 资产带 v0.23.6-team.6」。v1.0.30 标签上的 `team/VERSION` 实为 v1.0.0-team.1（`git show v1.0.30-overlay^{commit}:team/VERSION` 实测），订正为 v1.0.0-team.1。
   - 设计导读 §3.1 的上游基线句仍写 hermes-studio v0.8.39、`f37a6d94e`，而台账点名刷新批已换到 v0.8.40、`3dcc06c07f`（`vendor/VENDOR.md` 表行为准），订正。
6. **版本消费面补齐**：载体链首版漏了 7 个文件的 12 处当前值语句——`docs/windows-x64-setup.md` 当前版本表两行、运维参考「四个模块分别为」句、技术白皮书「当前发布模块版本为」句、培训手册三处及其守门测试一处、`team/WINDOWS-OFFLINE-INSTALL.md` 两处、`team/requirements.txt` 注释两处。版本当前值守门在根测试里拦下两处后逐面全量搜出，一并补齐。
7. **补丁自带测试集的 31 条存量红逐条定性并清偿**：12 枚补丁重生成，其中两处是真实缺口（严格输出合同在校验库缺席时静默放行、记忆沉淀的外部漂移守门失效）。定性与读数见规格 `2026-12-11-agent-patch-tests-red-closeout.md`。
8. **一处回归基建缺陷随批根治**：变异探针守门（`scripts/__tests__/mutation-probe.test.ts`）起真实的门禁子进程，依赖未入库的构建产物 `custom/qgate/dist/cli.js`。主检出里它常驻（迁移后在指回外置盘的链接后面），新建的工作树与全新克隆里没有；回归里 qgate 测试面的第一步就是这个构建，而根测试面启动更早，探针必红。现在该测试在产物缺席时先构建（决策 D10）。本批合并档回归首跑的 16 面 15 过 1 失败就是它。

### 移植的 2 枚补丁

| 补丁 | 处置 | 依据 |
|---|---|---|
| 595 | 三方差分移植，零冲突；增删行 +52/−0 与原补丁逐字节相同 | 上游改了 `agent/conversation_loop.py` 两个区块的上下文行，补丁自身的增删未变 |
| 707 | 一处加法型冲突：上游在 `agent/codex_runtime.py` 导入块末尾新增 `from persistence.workers.vocabulary import CODEX_THREAD_ID_MODEL_CONFIG_KEY`，补丁在同一位置新增 `from agent.errors import EmptyStreamError`；两行都保留，上游的在前 | 两行都是新增导入，互不替代；第二个区块（terminal status=incomplete 的重试逻辑）自动合并成功。增删行 +25/−1 与原补丁逐字节相同 |

## 决策记录

| # | 决策 | 依据 |
|---|---|---|
| D1 | 升级目标 = 正式 tag v1.0.1（releases/latest），不追 canary | 仓规惯例（v0230 至 v1000 批同口径）；用户 2026-12-11 指令「升级 hermes agent 到 1.0.1 版本」 |
| D2 | worktree 内迭代；补丁移植在系统临时目录的一次性快照仓里做（base＝v1.0.0＋按序补丁、theirs＝base＋目标补丁、ours＝v1.0.1＋同样的前序补丁），不碰项目仓。搭旧基线树一律取分支上**原始**版本的补丁，只有新基线树取当前版本 | v0233 起先例；vendor 子目录里手工 `git apply` 结果不可信。首版脚本用当前版本补丁搭旧基线树，已移植的补丁贴不回去，实测踩坑后改正 |
| D3 | 重锚方法 = 三方差分移植，不手改上下文行。四道对账全部执行：①零冲突合并的，增删行多重集与原补丁逐字节相同；②有冲突的逐个人工解并记依据；③全部 agent 补丁在上游干净树从零串行重放并与工作树比对；④ruff 静态扫描对比上游干净树 | v1000 批 D3 原样沿用 |
| D4 | 宿主 `~/.hermes/hermes-agent` 部署面不在本批处置：宿主升级、覆盖层与宿主补丁在新基线上的重放走独立的宿主升级批，须用户点头 | v0232 至 v1000 批 D4 先例；写宿主安装树、重启网关须单独点头 |
| D5 | SIM 重盖章不随批做 | v0233 批 N-2 终态；下次 run 由 mx-setup 重建 |
| D6 | 路由前缀表（`scripts/inject.mjs` 与 `simharness/aipay-agent-sync.sh` 镜像）不扩：上游新增与移除的顶层条目都是零；121 枚补丁首路径全部命中现有前缀（干净基线干跑 514 条零失败即实证） | 上游新增顶层包时必须同批扩表的教训；本轮核实无新增 |
| D7 | 上游没有完整变更说明，「升级说明对账」一项改为对发布说明点名的功能逐项在本仓取证，并以本仓回归矩阵为准 | 发布说明原文「Full curated release notes … ship with v1.1.0」 |
| D8 | merge 时带 `VENDOR_SYNC=1`，合并提交用 `git merge-tree --write-tree` 的结果对账 | v1000 批 D10；2026-12-08 合并提交丢 vendor 内容的事故 |
| D9 | runtime 覆盖层禁整体重镜像，逐件定性 | v0234 批铁律 |
| D10 | 变异探针守门改为「构建产物缺席即自行构建」，修在测试文件里；不新增预处理脚本，也不改 `scripts/mutation-probe.mjs` 命令行入口「未构建即返回 2 并指出补救命令」的既有契约 | 新增脚本或 npm 脚本要在机制预算登记并配对退役项，为一次构建引入一套机制不相称；命令行入口的契约另有测试锁定（`qgate CLI 未构建 → 返回 2`），保持不动 |

### 发布说明点名功能的逐项取证（决策 D7）

取证方法：取上游 v1.0.0→v1.0.1 的改动文件清单，按每项功能圈出相关文件，与本仓 121 枚 agent 补丁的目标文件求交集，再在 `patches/`、`runtime/`、`custom/`、`simharness/`、`team/` 五面 grep 关键词。

| # | 上游点名项 | 取证 | 裁决 |
|---|---|---|---|
| U1 | MCP 安装的统一状态与卸载 | 上游只改了 `hermes_cli/mcp_config.py`；本仓补丁目标零命中；本仓 exa/semantica 安装口径写的 `hermes mcp add` 在新基线仍在（`mcp_config.py:1626` 的命令表） | 等效印证：本仓文档的安装路径不受影响 |
| U2 | 更新通道选择器、桌面源码安装就地迁移、统一的设置›模型页、ChatGPT 连接页、侧栏外观、等待状态 | 都在 `apps/desktop`、`apps/web` 一类目录；本仓不经上游安装器、更新通道与桌面壳部署（team 包走 profile install，运行时走 deploy-agent-runtime）；补丁目标零命中 | 不吸收：语境不适用 |
| U3 | 插件安装器的能力同意审查 | 上游改 14 个文件；本仓 agent 补丁目标零命中；team 插件随 profile 安装，不经上游插件安装器 | 不吸收：语境不适用 |
| U4 | 认领预启动的托管实例无需重启 | 上游改 `hosted_rooms` 等 23 个文件；本仓补丁 470 是其中目标，直接落位 | 吸收：随基线取得 |
| U5 | `gateway.api_port` 钉住私有监听端口 | 新增配置项，默认 0＝临时端口，默认行为不变（`gateway/run_runtime_listener.py:52-73`）；本仓补丁目标零命中；推演多实例目前不钉该端口 | 记档待定：吸收总账 P189 |
| U6 | TUI 网关会话列表与恢复读取提速 | 上游改 `tui_gateway/` 30 个文件；本仓 agent 补丁目标零命中 | 吸收：随基线取得 |
| U7 | llama.cpp 引擎按需安装 | 桌面捆绑策略，本仓不分发桌面捆绑 | 不吸收：语境不适用 |
| U8 | 文档站重建、文档应用 dompurify 安全升级 | 只动 `website/`→`apps/docs`；本仓分发面不含文档应用。唯一交集是团队技能 `hermes-desktop-plugins` 里一处指向旧路径的引用，已随批订正 | 不吸收（文档应用本身）＋漂移订正 |

裁决计数 2/0/1/1/4（吸收/收缩吸收/等效印证/记档待定/不吸收，U2 与 U8 各自归并为一项）；成色 0/2/0（两项吸收都是机制落地——经基线替换、注入重放与回归门取得，没有坏样本证明）；默认行为变更记「有」（基线升级带入上游 1545 个提交的默认行为变化）。

## 验证

- [x] 上游身份核验：`1432f26bd6…` 经 `git cat-file -t` 为 commit，`v1.0.1` 为 tag；祖先关系通过；`gh release list` 显示 v1.0.1 为 Latest、非预发布。
- [x] 交集分析（121 枚 agent 补丁 × 上游改动文件）：46 枚补丁至少有一个目标文件上游改过（热点 `approval/gate.py` 5 枚、`gateway/run.py` 5 枚、`agent/conversation_loop.py` 4 枚）；致死交集 0——没有补丁目标被上游删除或改名。
- [x] 基线换血对账：暂存面 3044 个文件（新增 389、删除 49、修改 1830、改名 776，+143,078/−41,776），与上游 `git diff --shortstat` / `--name-status` 逐项相同；入库子树对象 `c314521f1` = `v1.0.1^{tree}`；用 `git add -A -f` 整目录暂存，「仅上游有」一栏为零（树对象全等即实证）。
- [x] 补丁落位：干净基线 `node scripts/inject.mjs --check` 干跑 514 条（studio 393 / agent 121）**失败 0、跳过 0**。真实移植 2 枚（见上表）；119 枚直接落位。
- [x] 工作树 `inject`：全通道 **533 applied 零失败**（hermes 514＝studio 393＋agent 121，zcode 19），`RESULT status=complete`；幂等二连命中 noop 哨兵（「manifest v2 与 series 前缀精确一致」）。
- [x] 隔离点全量重放：121 枚 agent 补丁在上游 v1.0.1 干净树上从零串行应用 **121/121**；结果树与工作树 `diff -rq` 只差一个 `.git` 目录（重放树自身是 git 仓），文件内容零差异。
- [x] 静态扫描（ruff 0.17.6，`--select F821`）：补丁触及的 197 个 Python 文件，工作树未定义名 0 条，上游干净树 0 条，新增 0 条。
- [x] runtime 覆盖层三方比对（`scripts/maintenance/runtime-manifest-reconcile.mjs --check`）：提交后首跑 exit=1，8 条未定性差异。逐件做三方比对（旧基线重放态为底、runtime 副本为一方、新基线重放态为另一方）：
  - 5 条是纯滞后：`gateway/hosted_rooms.py`、`gateway/platforms/base.py`、`gateway/run_busy.py`、`locales/en.yaml`、`locales/zh.yaml` 的 runtime 副本与旧基线重放态逐行相同，直接取新重放态（滞后重镜像）。
  - 3 条带 runtime 独有内容：`gateway/run_inbound.py` 与 `gateway/session_kanban.py` 各 2 行溯源注释，`tools/file_tools.py` 38 行陈旧会话拒写守卫。三方合并零冲突，合并结果相对新重放态只多出 runtime 独有行且数量逐一相等（外科合并）。
  - 复跑 `--check` 通过：一致 52、runtime 领先 4、vendor 里没有 11、双向差异 3，全部在定性表内。定性表里其余 4 个领先或双向差异的文件，上游 v1.0.1 没有改过；runtime 独有的 11 件与上游无撞名。
  - 守卫行为探针：把合并后的 `file_tools.py` 按真实模块在新基线上加载，无戳记放行、仓库内拒写、仓库外放行、装载晚于认证放行、坏戳记放行、预检包装接线共 4 组断言通过。py-runtime 面 297/297。
  - 清偿批回植验收等级测试后复读：一致 53、runtime 领先 4、vendor 里没有 11、双向差异 2，`--check` 通过。
- [x] 拼合树 pytest：补丁自带测试集 72 条路径逐文件隔离跑（70 个测试文件，另 2 个是补丁触及的非测试模块，收集不到用例属正常），每次运行独立 `HERMES_HOME`，首尾各做一次导入来源断言（五个顶层包都落在被测树内）。换血前主检出通过 923、红列 31；换血后通过 923、红列 31；12 个带红列的文件逐条相同，净红 0。31 条存量红的定性与清偿见规格 `2026-12-11-agent-patch-tests-red-closeout.md`。
- [x] `npm test` 全量与守门测试：合并档回归首跑 16 面 15 过 1 失败。失败面是根测试，12140 例里只有变异探针 1 例，14 个探针判定值全是 UNKNOWN（连对照组也是），整轮 722 毫秒。定因过程有实测：`custom/qgate/dist/` 目录 14:06、`cli.js` 14:08 才出现在该工作树里，都晚于根测试面的启动（14:03；至于是哪一步写出的没有查定），探针运行时产物不在；产物在位时单跑 17/17 通过、真实一轮 7.1 秒；把产物挪开再跑，原样重现 14 条 UNKNOWN（717 毫秒）。修复后验收：移除该构建文件再单跑，测试自行构建并通过 17/17。`release:check` 四模块全绿；`docs:check` 通过；文档索引重新生成 912 份、0 问题。
- [x] 合并档回归 `npm run regress -- --scope merge`（2026-12-12 00:18:59–00:26:17，分支尖端 `90a8aad2f` 的注入态）：16 面 16 通过、0 失败、0 未执行。9 面当轮真跑：根测试面 410 秒（1378 个文件通过、6 个跳过；12126 例通过、14 例跳过）、推演门 195 秒（vitest 部分 31 个文件 383 例全过，另有 shell 门）、前端构建 27 秒、依赖审计 17 秒（studio 与 Ycode 清单外的高危、严重均为 0）、门禁框架自测 246 例、会话摩擦 233 例、合并不变量、治理预算、入口包体积预算。另 7 面（两套类型检查、两套 Python 测试、yuan 锁测试、发布清单、引擎目录快照）取自同树缓存：2026-12-11 16:55 至 17:22 那轮在外置盘掉线之前跑完并通过的结果，缓存键（HEAD、状态树哈希、未跟踪摘要）与本树相同。此前三轮没有有效读数：14:03 那轮 16 面 15 过，唯一红是变异探针守门（已修，见变更第 8 条）；16:52 那轮在高负载下启动且外置盘中途掉线；21:08 那轮外置盘不在。

## 设计文档影响

DESIGN_SYNC: touched —— `vendor/VENDOR.md`（台账正本：表行＋新条目）、`AGENTS.md`（vendor 行版本）、`README.md`（组件表版本行）、`docs/DESIGN.md`（基线段）、`team/README.md`／`team/README_zh.md`（版本与变化说明）、`team/VERSION`／`team/version.json`、`RELEASE-MANIFEST.json`（agent-teams 版本＋vendorBaseline）、`team/requirements.txt`（注释里的基线版本，上界不动）、`docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md`（数字总账 hermes-agent 基线行与 teams 行）、`docs/manuals/aistudio-design-document-guide.md`（现行版本语句与台账行号锚）、`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md`（基线三树与变更日志）、`team/shared/research/absorption-ledger.md`（轮次行 L046 与记档待定 P189）、`simharness/README.md`（运行基面行）、`docs/windows-x64-setup.md`（当前版本表的团队包与底座两行）、`docs/manuals/aistudio-operations-reference.md`（当前版本句，及已发布 1.0.30 资产配套团队包版本的错句订正）、`docs/manuals/aistudio-technical-whitepaper.md`（当前发布模块版本句）、`docs/manuals/aistudio-complete-training-manual.html`（适用版本、组织图标签、上游基线格三处）。`docs/DESIGN.md` 另因清偿批修订交接合同闭环行（见该批规格）。

## 挂账（不处置清单）

| # | 项 | 终态 |
|---|---|---|
| H-1 | 宿主部署面 | 本批不处置（决策 D4）。订正（2026-12-11 晚实测）：宿主检出树已在 v1.0.1（HEAD `1432f26bd6`，约 12:02 由宿主自己的更新流程升上去，不是本批所为），运行中的网关租用的环境代际 `ef74eda3950f…` 也是 12:02 建的。宿主补丁是否已在新基线上重放、仓内部署面是否已送达宿主，本批没有核验，仍归宿主升级批。2026-12-12 订正：宿主已由用户升到 v1.0.2（只读核对：`git describe` 为 v1.0.2，提交 `750c82d8c6`，覆盖层抽查的五个文件在位）；仓内基线同日进到 v1.0.2（规格 `2026-12-12-vendor-upgrade-agent-v1002-studio-v0841`） |
| H-2 | 覆盖层送达宿主 | 覆盖层与宿主现在同为 v1.0.1 基底，初稿写的「基底差」已不成立；但部署脚本对「宿主基线与覆盖层不一致」仍然没有任何防护（`scripts/deploy-agent-runtime.mjs` 里没有基线比对），下次换血还会出现同样的窗口。本批之后的覆盖层尚未部署到宿主，送达与核验归宿主升级批。2026-12-12 订正：覆盖层与宿主现在同为 v1.0.2 基底（同步升级批的覆盖层对账读数不变，`runtime/` 零改动） |
| P-1 | `gateway.api_port` 在推演环境的采用 | 吸收总账 P189，回看日 2027-03-12 |
## 任务卡

### 完成条件

`vendor/hermes-agent` 的入库子树等于上游 `v1.0.1^{tree}`；121 枚 agent 面补丁在新基线上零失败、零跳过落位（干净基线干跑与真实注入各核一次）；runtime 覆盖层对账工具 `--check` 通过，且每条差异都在定性表内；载体链与版本消费面的当前值全部指到 v1.0.1 与 v1.0.1-team.1；合并档回归通过。

### 输入与来源

上游正式 tag v1.0.1（`1432f26bd6`，releases 列表的 Latest）；换血前主干 `0e8e619ab`；上一批换血规格 `2026-12-08-vendor-upgrade-agent-v1000` 的方法（三方差分移植与四道对账）；用户 2026-12-11 指令「升级 hermes agent 到 1.0.1 版本」。

### 工作流边界

只改 `vendor/hermes-agent` 基线、`patches/` 里的 agent 面补丁及其测试、`runtime/` 覆盖层里与新基线重放态不一致的文件、载体链与版本消费面文档。不动 studio 与 zcode 基线；不扩路由前缀表（上游没有新增顶层条目，决策 D6）；不动宿主安装树（决策 D4）；不重盖 SIM（决策 D5）。

### 工具与副作用

`npm run vendor:sync` 与带 `VENDOR_SYNC=1` 的提交是基线替换的唯一通道；`scripts/inject.mjs` 做全量重放（约 20 秒）；`scripts/maintenance/runtime-manifest-reconcile.mjs` 做覆盖层对账。补丁移植与重放在系统临时目录的一次性快照仓里做，不碰项目仓。副作用一处：主检出在 `npm run clean` 与重新 `inject` 之间短暂是未注入态。

### 结果与证据

本规格「验证」节的读数：基线换血对账、补丁落位 514 条零失败、隔离点全量重放 121/121、静态扫描、覆盖层三方比对、拼合树 pytest、合并档回归。上游一手材料与换血工具的读数存档在 `/Users/cuishi/lab-migration-20261211/`。

### 异常与恢复

补丁落不上：按三方差分移植处理，不手改上下文行，并记入「移植的补丁」表。覆盖层对账报出未定性差异：逐件三方比对后归入滞后重镜像或外科合并，不整体重镜像（决策 D9）。回退没有做过演练：合并后未推送时，把主干指回合并前的提交再重新注入；已推送时要撤回，须带 `VENDOR_SYNC=1` 并与 `git merge-tree --write-tree` 的结果对账（与决策 D8 同一套核对），动手前先在一次性克隆里演练。

### 验收反例

入库子树对象不等于 `v1.0.1^{tree}` → 红例。任一枚 agent 补丁被跳过，或手改上下文后落位 → 红例。覆盖层对账 `--check` 报出定性表之外的差异 → 红例。版本当前值守门点名任何仍写 v1.0.0 的当前值语句 → 红例。
