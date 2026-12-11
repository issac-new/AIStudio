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
3. **runtime 覆盖层**：按仓内对账工具逐件定性（禁整体重镜像，决策 D9），读数见「验证」。
4. **载体链进位**（17 个文件）：`vendor/VENDOR.md`（表行＋新条目）、`AGENTS.md`、`README.md`、`docs/DESIGN.md` 基线段、`team/VERSION`→`v1.0.1-team.1`、`team/version.json`、`team/README.md`、`team/README_zh.md`、`team/WINDOWS-OFFLINE-INSTALL.md`、`team/requirements.txt`（仅注释）、`RELEASE-MANIFEST.json`、`scripts/offline-template/install/README-windows.md`、`simharness/README.md`、设计导读、数字总账、技术组件台账、吸收总账。
5. **一处文档漂移随批订正**：团队技能 `hermes-desktop-plugins` 1.0.0 → 1.0.1，它指向上游插件 SDK 指南的路径从 `website/docs/` 改为 `apps/docs/content/en/`（上游文档站迁址）。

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
- [ ] runtime 覆盖层三方比对（`scripts/maintenance/runtime-manifest-reconcile.mjs --check`）：该工具从已提交的 HEAD 导出干净基线，须在本批提交之后跑；读数随后回填。
- [ ] 拼合树 pytest：补丁自带测试集逐文件隔离跑，与换血前主检出同红集。
- [ ] `npm test` 全量与守门测试；`release:check`；文档索引。
- [ ] 合并档回归 `npm run regress -- --scope merge`。

## 设计文档影响

DESIGN_SYNC: touched —— `vendor/VENDOR.md`（台账正本：表行＋新条目）、`AGENTS.md`（vendor 行版本）、`README.md`（组件表版本行）、`docs/DESIGN.md`（基线段）、`team/README.md`／`team/README_zh.md`（版本与变化说明）、`team/VERSION`／`team/version.json`、`RELEASE-MANIFEST.json`（agent-teams 版本＋vendorBaseline）、`team/requirements.txt`（注释里的基线版本，上界不动）、`docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md`（数字总账 hermes-agent 基线行与 teams 行）、`docs/manuals/aistudio-design-document-guide.md`（现行版本语句与台账行号锚）、`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md`（基线三树与变更日志）、`team/shared/research/absorption-ledger.md`（轮次行 L046 与记档待定 P189）、`simharness/README.md`（运行基面行）。

## 挂账（不处置清单）

| # | 项 | 终态 |
|---|---|---|
| H-1 | 宿主部署面 | 本批不处置（决策 D4）。宿主 `~/.hermes/hermes-agent` 仍在 v1.0.0，升级走独立的宿主升级批，须用户点头 |
| P-1 | `gateway.api_port` 在推演环境的采用 | 吸收总账 P189，回看日 2027-03-12 |
