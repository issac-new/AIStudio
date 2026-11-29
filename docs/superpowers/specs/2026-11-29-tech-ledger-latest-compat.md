# 2026-11-29 技术组件台账最新版与兼容升级

> 状态：实施完成，验证见下（规格与 pristine 基线先行入库，补丁适配、台账回填与版本投影随后分批提交；合并档回归结果见「验证」第 6 条）。依据用户指令「更新台账中的组件版本到最新版」与追加指令「AIStudio 及 swarm-yuan skill 等依赖或调研的第三方组件或技能、工具的版本也同步更新」。未获得范围外动作授权（不推送远端、不构建或发布安装包、不写宿主 `~/.hermes` 热修目录）。

## 变更

1. **技术组件台账按当日实测刷新**：以 `team/skills/devops/tech-component-ledger-refresh-orch/SKILL.md` 为程序正本，覆盖分域总表全部 41 行、RETIRED 线复活检查、三棵 vendor 树与本机常驻工具。每行记录精确版本、提交差量（compare 接口，不写封顶值）、默认分支与集成分支、判级和证据命令。上游有新稳定版但增量未读的线只登记「增量待读」，不在本批吸收上游功能。
2. **Ekko Studio 基线 v0.8.30 → v0.8.32**：从 `8a51d1bcf` 升到 releases/latest 对应的 `f57b784f7`（2026-11-26 发布），谱系前进 13 提交、62 文件、+1070/−569，含 v0.8.31（11-24）全部变更。主题：移除群聊退役公告（上游删 4 文件）、远程设备对话框尺寸与主题、桌面端服务恢复按钮可点击、从智能体列表打开 CLI 安装指引、回合结束后刷新插件智能体会话用量、后台浏览器截图保留可用视口、跨协议保留提示词缓存与缓存用量、提示词里的本地文件链接说明、broker 启动不受继承的 worker 环境影响。依赖零变化（`package.json` 只动版本行，lock 只动版本行），主检出 `node_modules` 免重装。整树替换 pristine 基线后按 `patches/series` 全量重放；与差量有文件交集的 38 枚补丁按实际应用结果逐件处置——上游已吸收的退役归档，本仓语义仍需保留的重锚或重建。
3. **其余 vendor 基线按真实来源处置**：hermes-agent 维持 v0.23.5——上游 v0.23.6 只有 `rc.1-v0.23.6` 与 `abandoned-rc.1-v0.23.6` 两个预发布 tag，没有新的稳定版，main 领先 402 提交属每日 canary 流；zcode 维持 4.0.0（`a4b44451`）——上游 main 与钉版同一提交。
4. **swarm-yuan 运行时注册表刷新轮（R151）**：`skills/swarm-yuan/assets/registry/runtimes.tsv` 22 行逐行对上游核对，基线按各通道纪律进位：npm 与 PyPI 通道跟 latest，git 通道跟最新稳定 tag，物化通道（mattpocock-skills、diagram-design）只在上游有实质差异时重做镜像。探针初判 14 行漂移（含未接线的 codegraph）、5 行持平、3 行需人工复核；人工复核后的定论是 15 行升基线、6 行零移动、1 行未接线只记档。每行的新版本读一遍发布说明，按「必吸收／可选／不吸收」三档给出结论，同步 `upstream-changelog.md` 与渲染产物 `upstream-baseline.md`。
5. **运行时依赖钉版同步**：`runtime/exa` 的 exa-mcp-server 由 3.4.3 升到 npm latest 3.5.1（manifest、注释与配套补丁一起改，启动时实跑核对版本）；`runtime/semantica`（钉 v0.7.0）与 `runtime/pua`（钉 `e6e6cd2`）核对上游最新稳定 tag，有新版则按各自同步 SOP 升级，只有未发版 main 漂移则只记档不升。
6. **版本与设计投影同批更新**：`vendor/VENDOR.md`、`RELEASE-MANIFEST.json`、`RELEASE-NOTES.md`、`README.md`、`AGENTS.md`、`docs/DESIGN.md`、设计总账、现行手册与培训载体的当前值跟随实际基线；驾驶舱按底座换血规则进位为 **0.8.32-studio.1**（扩展序随底座换血归 1），培训手册版本断言随批更新。带日期的历史记录不机械替换；文档索引由仓内生成器重建。`docs/DESIGN.md` 基线表的 hermes-agent 行停在上轮换血前的 v0.23.4，本批按实测订正为 v0.23.5。
7. **明确不做**：不推送远端；不写宿主 `~/.hermes/hermes-agent` 热修目录；不构建或发布安装包；不把新出现的调研线自动转成本仓功能吸收；不批量升级 vendor 三树内的 npm 库依赖（那属于依赖审计关口，另批处理）。本机常驻工具（REA、DSH、Ghidra、claude-code、codex-cli）只做实测记档；有新稳定版且本机无在途进程占用时才升级并回读版本，否则列为待执行项。本批只有 codex-cli 满足条件（0.170.0→0.172.0）；swarm-yuan 的其余本机安装工具（openspec、comet、codex-security、claude-mem、ruflo、graphify）不在宿主接线面，只记档不升级。交付后用户同日裁决升级，这六件随后升级到位（见「验证」第 8 条）。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | Studio 跟 releases/latest=v0.8.32，不跟 canary 或字面最大的营销 tag | 与既有 vendor 钉版纪律一致；v0.8.32 有明确发布与提交锚，且在 main 祖先链上 | 追 main（否决：引入未发布态）；停在 v0.8.31（否决：v0.8.32 是已发布的后继稳定版） |
| D2 | hermes-agent 维持 v0.23.5 | v0.23.6 只有预发布 tag，其中一支已被上游标记 abandoned；台账口径「未发版的 main/canary 不算稳定升级」 | 升到 rc.1（否决：预发布且被弃用，无稳定锚） |
| D3 | zcode 维持 `a4b44451` | 「跟 main」政策下上游 main 与钉版同一提交 | 无备选 |
| D4 | 台账刷新与功能吸收分离；判级升档只记档交用户裁决 | 台账契约 §一.4：判级即派卡依据，放行前交用户裁决 | 查到什么就吸收什么（否决：范围与回归面不可控） |
| D5 | swarm-yuan 运行时基线按通道纪律进位；跨 major 的行（claude-mem 16→17）读发布说明后再定 | 注册表的通道纪律是既有单一事实源；跨 major 可能有行为变化 | 一律升到 latest 不读说明（否决：可能带入未评估的行为变化） |
| D6 | 运行时钉版只跟稳定 tag；exa-mcp-server 跟 npm latest 并锁版本 | 未发版不算稳定升级；exa 的锁版本理由是供应链面（不锁则启动时执行任意新代码），11-03 批先例 | 跟 main（否决：无稳定锚） |
| D7 | 复用 vendor-sync、inject、release-check、upstream-probe、registry-render 与既有测试链，不新增治理机制 | 本轮是版本与兼容修复，现有机制可承载；避免触发机制预算 | 新增守门脚本（否决：无必要） |
| D8 | 本机工具升级以「有新稳定版且无在途进程占用」为前提 | 升级会替换正在被其他会话调用的可执行文件 | 无条件升级（否决：可能打断在途任务） |

## 任务卡七项

### 业务完成条件

技术组件台账 41 行按当日实测刷新；hermes-studio 基线升 v0.8.32 且净基线重放 519/519、二次注入幂等；swarm-yuan R151 完成 15 行运行时基线升位、diagram-design 镜像刷到 2.6.181、技能进位 v2.104.0；exa-mcp-server 升 3.5.1；驾驶舱进位 0.8.32-studio.1；全部版本载体对齐并通过发布核对；按仓规第 14 条推送并归还他人的任务卡登记。

### 输入与来源

用户 2026-11-29 的三条指令（更新台账组件版本、第三方组件与技能工具同步、推送与升级与派卡）；上游 tag、compare 接口、npm、PyPI 的当日实测；`vendor/VENDOR.md`、技术组件台账、swarm-yuan 注册表 `assets/registry/runtimes.tsv`；同型先例规格 `2026-11-23-tech-ledger-latest-compat.md`。

### 工作流边界

vendor 换树只走上游归档整树替换，补丁只做上下文重锚、不改语义；不吸收上游功能；不动宿主 `~/.hermes` 的热修目录；不批量升级 vendor 三树内的 npm 库依赖；本机工具升级以「有新稳定版且无在途进程」为前提并先备份。

### 工具与副作用

git（worktree、`VENDOR_SYNC=1` 提交、`--no-ff` 合并、从干净工作区推送）、`npm run inject`／`clean`、`node scripts/inject.mjs --check` 干跑链、vitest、`npm run regress`、`npm run release:check`、`gh api`、npm 与 uv（本机工具升级）、Claude 插件命令行、`hermes kanban`（派卡）。副作用：`vendor/hermes-studio` 62 个文件换血；4 枚补丁文件改写；驾驶舱与技能版本号前进；本机七件工具升级（升级前备份在 `~/.backup/zcode-tools-20261129/`）；任务卡槽位借用后归还。

### 结果与证据

分支提交 7e5022de3、8f5bea69d、09e1d2360、c419a15b4、8d248b7fb、a737d45d5、f8bb87841，合并提交 d1fefe261，归还提交 9d2f7a1da；各项读数见「验证」一节；8 张调研卡的卡号见技术组件台账「裁决执行批注」。

### 异常与恢复

补丁上下文失配：用干跑链定位，按行精确重锚，先在隔离点以上游 pristine 为底座校验再进正本通道。注入后补丁内容变更：clean 后全量重放，并用部署脚本的 `--apply --force` 对账检出内的影子部署目录。版本守门出红：补齐载体后复跑对应测试。推送被范围门拦下：按仓规第 14 条登记本批任务卡，推送后归还他人登记，不走 waive 或 `--no-verify`。回滚方式：还原对应提交；基线回退同样要带 `VENDOR_SYNC=1`。

### 验收反例

- 重放有失败或跳过却写「519/519 零失败」。
- 入库的 vendor 树对象标识与上游 tag 的树不同，却写「逐字节一致」。
- 版本载体仍有旧值而发布核对没有跑。
- 把工作区滞后造成的测试红当作代码回归，或反过来把真回归说成环境问题而不复跑。
- 没有登记任务卡就推送，或者登记后不归还他人的卡。

## 验证

以下为实测回填（2026-11-29）：

1. **来源与基线**：v0.8.32 的 releases/latest 发布于 2026-11-26T04:12Z，tag 提交 `f57b784f7`，desktop `package.json`=0.8.32；vendor 换树后暂存面与上游 `git diff --shortstat v0.8.30..v0.8.32` 精确吻合（**62 文件 +1070/−569**），逐文件内容标识 58 个相同、4 个为上游删除；入库的 `vendor/hermes-studio` 树对象标识与上游 `v0.8.32^{tree}` 相同（`ce75cce3d`）。暂存前剔除了首轮注入遗留的 15 个补丁产物文件（它们不在上游树内，属未跟踪文件被误扫进暂存区）。pristine 基线以 `VENDOR_SYNC=1` 先行提交后才注入。
2. **真实重放**：首轮 inject 的根失败只有 042（同通道其后 314 条跳过均为级联阻塞）；改用干跑链 `node scripts/inject.mjs --check`（前缀二分）依次暴露 146、473、507 三个根失败，逐枚修到 505 条零失败；再走真实通道 clean+inject，**519/519 applied、零失败、零跳过**（studio 390＋agent 115＋zcode 14）。补丁处置 4 枚，全部是上下文重锚、无语义改写：042 版本锚 0.8.30→0.8.32；146 尾随上下文行随上游改为 `--worker-profile` 默认值 None；473 en/zh 两个 hunk 的尾随上下文换成上游删除 `migrationNotice*` 词条之后的下两行；507 模板 hunk 剔除上游已删的 `<GroupChatMigrationNotice />` 上下文行。0 退役。
3. **幂等与 pristine 重放守门**：第二次 inject 命中 noop 哨兵（清单与序列前缀一致）；`overlay-pristine-replay` 与 `patches-series-guard` 两个测试文件 4 用例通过（205.8 秒）。exa 补丁 396 变更后再做一次 clean+inject：519/519，部署对账 197 相同／0 差异／0 待收口。
4. **运行时依赖**：exa-mcp-server 3.5.1 与 3.4.3 的启动入口、Node 门槛、依赖清单、`mcp.json`、打包文件清单全部相同；stdio 初始化握手实测返回 `serverInfo.version` 为 3.5.1；`runtime/exa/manifest.yaml` 与补丁 396 的新增行逐字节一致（脚本断言）。semantica 的 GitHub release 与 PyPI 都是 0.7.0（2026-09-22），main 自 v0.7.0 后 290 提交未发版，钉版不动；pua 的钉版 `e6e6cd2` 就是上游 main 头（领先 0 提交），不动。
5. **台账与注册表**：技术组件台账 41 行全部回填，分域表行数不变（10＋15＋4＋4＋3＋5＝41）。swarm-yuan 注册表 15 行进位，结构仍是 22 行；`registry-render.sh --check` 33 项通过，`tests/test-registry.sh` 通过，`tests/test-r122-diagram-capability.sh` 36 过 0 败；触及注册表、清单与镜像的守门测试已跑完的 12 个全部 0 败。diagram-design 镜像与上游 `skills/diagram-design/` 逐文件一致（326 文件）。`npm run release:check` 四模块对账全绿（驾驶舱 0.8.32-studio.1／agent teams v0.23.5-team.1／Ycode 4.0.0／yuan v2.104.0）；`docs:check` 一致（routes=130）。
6. **回归**：全量 vitest 首跑 **10640 过／3 败／11 跳过**。3 个失败的定性：1 个是本批漏改——《设计文档导读》里的驾驶舱与 yuan 版本两行，由交互培训课件的守门抓出；2 个是工作区状态滞后——改完 exa 补丁后没有重新注入，检出内影子部署目录的 exa 清单仍是 3.4.3，部署预检据此报差异。补齐导读两行并用部署脚本的 `--apply --force` 把影子目录与模板对账（旧文件先备份）、重新注入后，三个测试文件复跑 **51/51 通过**。合并档回归矩阵 `npm run regress -- --scope merge` 的结果：**15 面 15 通过、0 失败、0 未执行**——根 vitest 1281 个测试文件通过／6 跳过、10643 过／0 败／11 跳过（用时 320 秒），类型双门、构建、包体积预算、qgate 自测、治理预算、合并不变量、推演门、Python 两面、swarm-yuan 注册表锁测试、依赖审计、发布一致性、配置目录快照各面全过。回归跑在 R151 提交（8d248b7fb）的工作树上；之后只改了文档并重灌了设计汇编，改后复跑 `release:check`、`merge-invariants --check`、`registry-render --check`、`build-compendium --check` 与 test-r141／test-registry／test-r122，全部通过。
7. **未做与未验证**：没有做浏览器实物走查（本批不改界面行为，4 枚补丁都是上下文重锚）；没有构建或发布安装包；宿主 `~/.hermes` 部署面未动（H-1 混合态继续挂账）；vendor 三树内的 npm 库依赖未批量升级；RedEvoAgent 与 Dream-RSI 两条调研线未复核（仓名未登记或正主未锚定）；CyberStrikeAI 上游仓不可达的原因未知。提交 R151 时钩子给了一条警告级提示：本规格缺任务卡段落，未补。
8. **同日裁决执行**（用户对三个待裁决问题答复「推送，要升级，要」）：
   - 本机六个落后工具升级并回读——openspec 2.2.0、comet 0.5.7、codex-security 0.11.0、ruflo 3.80.12、graphify 0.9.123（uv 工具，随包技能副本同步刷新）、claude-mem 插件 17.0.2。claude-mem 此前在 Claude Code 里只有登记没有文件（登记 16.0.0，安装目录缺失，是自动更新器 11-24 升级失败的半成品）；Claude 的市场刷新要完整克隆约 1GB 的上游仓，120 秒超时，改为在既有市场副本上取增量后快进到上游头，再由 Claude 从本地副本更新；依赖与安装标记在位，worker 进程随下次 Claude Code 会话启动，未在真实会话里验证钩子。npm 全局的 claude-mem 15.11.0 是未被使用的残留，未动。codex-security 0.11.0 对 swarm-yuan 用的 scan 参数干跑通过；memory-backends 适配层对 claude-mem 检测可用。升级前的数据与配置备份在 `~/.backup/zcode-tools-20261129/`（claude-mem 数据目录 178MB、Claude 设置与插件登记、graphify 旧技能）。
   - 升档候选 8 条已派 delta 调研卡（swarm 看板、执行人 worker-researcher，卡号见技术组件台账 §二 裁决执行批注）；CyberStrikeAI 因上游仓不可达不派。派卡时发现 addyosmani 行的基线停在 0.6.13，而 11-17、11-22 两轮 delta 已做到 0.6.17 且未回写台账，本批订正。
   - 推送按仓规第 14 条执行：在分支上登记本批任务卡并同步两道门的哈希绑定，合入 main 后推送，再把槽位里别人的卡按字节归还。

## 设计文档影响

DESIGN_SYNC: touched —— 本批改变 `vendor/VENDOR.md` 钉版基线、`RELEASE-MANIFEST.json` 的驾驶舱版本与 vendorBaseline、README/AGENTS 当前版本行、`docs/DESIGN.md` §5.4 当前基线表（hermes-studio 行升 v0.8.32，hermes-agent 行订正为 v0.23.5）与设计总账 §C 的 hermes-studio 基线行和驾驶舱模块行；两份设计文档须同批修订。A.1/文档索引随新 spec 登记。本批不新增产品能力域，不改变升级规则。
