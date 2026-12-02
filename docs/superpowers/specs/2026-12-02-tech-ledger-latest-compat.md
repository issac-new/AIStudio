# 2026-12-02 技术组件台账最新版与双底座换血

> 状态：实施中——规格与 pristine 基线先行入库，补丁适配、台账回填、运行时刷新与版本投影随后分批提交（发版另立规格）。依据用户指令「更新台账中的所有清单组件到最新版，然后完成全功能回归测试，最后发版及发布」。同型先例：`2026-11-29-tech-ledger-latest-compat.md`、`2026-11-28-vendor-upgrade-agent-v0235.md`。

## 变更

1. **技术组件台账按当日实测增量刷新**：以台账 §一.2 点名触发程序为准，🔴🟡 两档全量复测 + RETIRED 线复活检查（gh api compare/pushed_at 精确口径，2026-12-02）。增量要点：OpenExecutive 发 v0.8.1（12-01，v0.8.0…v0.8.1=81c）；pi-harness v1.7.0 后 main +1034c（11-29 记 28c，apps/ 整树高速演进）；Sage v2.2.0 后 65→95c；x402 报告头后 61→75c；os-taxonomy 215→220c；element-web develop 106→144c（stable v1.12.36 持平）；mattpocock v1.3.2 后 19→25c；SkillOpt 456→459c；lh-harness 11→12c。RETIRED 六线零复活（AP2/ACP/openclaw-sec/HexStrikeAI/sia 静默 98–168 天，openagentontology 11-17 后零新 push）；HarnessEval-W 静默 86 天（观察至 12-06）。**4 条新🔴候选记档交用户裁决、本批不派卡**（pi-harness／OpenExecutive／Sage／x402）——派卡按台账契约 §一.4 须用户放行，本轮点名指令未覆盖。
2. **hermes-studio 基线 v0.8.32 → v0.8.35**：升到 releases/latest（2026-12-02T12:19Z 发布）对应的 `1692c0a1d`（`v0.8.35^{commit}`），谱系前进 16 提交、164 文件、+12,931/−865，含 v0.8.33（12-01 前）与 v0.8.34 两中间版。主题：Agent Manager 重构为分组列表（账号与配额槽）、账号登录与订阅配额弹窗与插件 SDK 遥测、移动端交互式智能体管理、账号与配额读数五分钟缓存、空 xAI/ElevenLabs transcript 接受、历史搜索含归档会话、延迟生成会话标题同步、MiniMax H3 首帧视频生成、replay 与原生 Chat 派发隔离无效工具调用参数、智能体权限模式统一（full_access/ask）、Grok Build CLI 进 Cursor 集成、历史本地 GitHub Star 邀请。依赖零变化（`package.json` 与 lock 均只动版本行），主检出 `node_modules` 免重装。整树替换 pristine 基线后按 `patches/series` 全量重放；失配补丁逐件重锚或退役（结果见「验证」第 2 条）。
3. **hermes-agent 基线 v0.23.5 → v0.23.6**：升到 releases/latest（2026-12-02T05:35Z 发布）对应的 `a6d60eda2a`（`v0.23.6^{commit}`），v0.23.5→v0.23.6 为 **2545 提交/4998 文件 +165,466/−103,936，本仓换血史上最大单版差量**（上 record 为 v0.23.2 的 8154c/5211f 与 v0.23.5 的 1277c/1146f）。agent 面 119 枚补丁新基线落位：探查交集、致死交集与重锚/退役清单见「验证」第 2 条。main 领先 v0.23.6 618 提交属 canary 流，不追。
4. **zcode 维持 4.0.0（`a4b44451`）**：上游 main 与钉版同一提交（12-02 fetch 实测）。
5. **swarm-yuan 运行时注册表刷新轮（R152）**：`skills/swarm-yuan/assets/registry/runtimes.tsv` 逐行对上游核对（npm/PyPI 跟 latest，git 跟最新稳定 tag，物化通道看实质差异）；rea-agents 跨 major（6.10.1→7.0.0）读发布说明后进位并做能力差异盘点（§4.6 续）；其余行按通道纪律处置；同步 `upstream-changelog.md` 与渲染产物，技能版本相应进位。
6. **运行时依赖钉版核对**：exa-mcp-server 钉 3.5.1＝npm latest（持平）；semantica 钉 v0.7.0（上游仍 290c 未发版）；pua 钉 `e6e6cd2`（上游 main 头，持平）。
7. **版本与设计投影同批更新**：`vendor/VENDOR.md` 钉版行、`docs/DESIGN.md` §5.4 基线表、设计总账 §C 四行、`team/VERSION`＋`team/version.json`＋`team/README.md`（agent teams 进 v0.23.6-team.1，扩展序归 1）、驾驶舱 0.8.35-studio.1（扩展序随底座换血归 1）、README/AGENTS 基线行、培训与手册载体当前值。整体源码包版本随发版批进位。
8. **本机常驻工具升级**（升级前备份 `~/.backup/zcode-tools-20261202/`）：rea-agents 6.10.1→**7.0.0**（npm major，先读发布说明再升，能力差异入台账 §4.6）；ruflo 3.80.12→3.82.0；graphify 0.9.123→0.9.125（uv 工具，随包技能副本同步刷新）；claude-mem 插件 17.0.2→17.2.0（市场副本增量刷新后更新；插件缓存目录曾再次缺失，按 11-29 配方修复）。openspec/comet/codex-security/DSH/Ghidra 实测持平或通道异常记档（openspec 的 npm `latest` 显示 0.0.0，占位包，真源通道另记）。
9. **明确不做**：不自动派 delta 调研卡（4 条🔴候选记档待裁决）；不动宿主 `~/.hermes` 部署面（H-1 挂账已在上批清偿，本轮换血后部署对账走检出内 shadow）；不批量升级 vendor 三树内 npm 库依赖（依赖审计关口另批）；发布动作（打包/推送/双通道上传）由发版规格承载。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | studio 跟 releases/latest=v0.8.35，不跟 tag 字面最大的 v1.1.x | 与既有纪律一致（v1.0.x/v1.1.x 是 Android 线 tag，桌面稳定线以 releases/latest 为准）；v0.8.35 在 main 祖先链上有明确提交锚 | 追 main（否决：未发布态）；停 v0.8.32（否决：v0.8.35 是已发布后继稳定版） |
| D2 | hermes-agent 升 v0.23.6 稳定版 | releases/latest 2026-12-02 发布，`v0.23.6^{commit}` 明确；台账口径「稳定 tag 才升级」 | 停 v0.23.5（否决：稳定后继已发布）；追 canary main（否决：未发版流不追） |
| D3 | 双树换血在同一批完成，一次回归 | 两树差量互不重叠（studio/agent 前缀路由），合并回归一次覆盖；分开两批要多付一次全量回归 | 分批（否决：回归成本翻倍且无隔离收益） |
| D4 | 4 条🔴候选只记档不派卡 | 台账契约 §一.4「放行前交用户裁决」；本轮点名指令未含派卡授权；已问询未获答复，按保守侧执行 | 直接派卡（否决：未获放行） |
| D5 | rea-agents 跨 major 先读发布说明、盘点能力差异再升级，wrapper/profile 接线面核实后回读版本 | major 版本可能带 breaking（6.10 的 Evidence rev2 先例）；本机 4 个 hack profile 依赖 wrapper | 不升（否决：违背「更新到最新版」指令）；盲升不读说明（否决：可能破坏在役接线） |
| D6 | claude-mem 走「市场副本增量 fetch→reset→插件更新」通道，不走完整克隆 | 完整克隆约 1GB、120 秒超时必败（11-29 实测配方）；升级前备份 `~/.claude-mem` 与插件登记 | 重装插件（否决：丢本地状态） |
| D7 | 复用 vendor-sync/inject/干跑链/既有测试链，不新增治理机制 | 现有机制可承载本轮；避免触发机制预算 | 新增守门（否决：无必要） |
| D8 | 本机工具升级以「有新稳定版且无在途进程占用」为前提，先备份 | 升级替换正在被调用的可执行文件会打断在途任务（D8 11-29 先例沿用） | 无条件升级（否决：可能打断他会在途任务） |

## 任务卡七项

### 业务完成条件

台账 41 行按当日实测刷新且🔴候选记档；studio v0.8.35 与 hermes-agent v0.23.6 双基线净重放零失败、二次注入幂等；agent teams 进 v0.23.6-team.1、驾驶舱进 0.8.35-studio.1 且 `release:check` 四模块对账绿；R152 注册表刷新与渲染产物一致；全功能回归（regress --scope full）通过；随后按发版规格完成 v1.0.23-overlay 发版发布与双通道回验。

### 输入与来源

用户 2026-12-02 指令；上游 releases/compare/npm/PyPI/uv 当日实测；`vendor/VENDOR.md`、技术组件台账、`skills/swarm-yuan/assets/registry/runtimes.tsv`；先例规格 `2026-11-29-tech-ledger-latest-compat.md` 与 `2026-11-28-vendor-upgrade-agent-v0235.md`。

### 工作流边界

vendor 换树只走上游归档整树替换（`vendor-sync.sh` + `VENDOR_SYNC=1`）；补丁只做上下文重锚或退役，不改语义；不吸收上游功能；不动宿主热修目录；不批量升级 vendor 内 npm 依赖；本机工具升级先备份。

### 工具与副作用

git（worktree、`VENDOR_SYNC=1` 提交、`--no-ff` 合并）、`npm run inject`/`clean`、`node scripts/inject.mjs --check` 干跑链、vitest、`npm run regress`、`npm run release:check`、`gh api`、npm/uv/Claude 插件命令行。副作用：vendor 两树 5162 文件换血；补丁若干枚重锚或退役；驾驶舱/teams/技能版本号前进；本机四件工具升级（备份在 `~/.backup/zcode-tools-20261202/`）；8802 挂死进程按配方清除（run32 已停、无驱动进程）。

### 结果与证据

各项读数见「验证」一节（回填于各分批提交）。

### 异常与恢复

补丁上下文失配：干跑链定位根失败，/tmp 隔离点以上游 pristine 为底座逐行精确重锚后再进正本通道；注入后补丁内容变更须 clean+inject 全量重放并用部署脚本 `--apply --force` 对账影子目录。版本守门出红：补齐载体后复跑。回滚方式：还原对应提交；基线回退同样带 `VENDOR_SYNC=1`。

### 验收反例

- 重放有失败或跳过却写「零失败」。
- 入库 vendor 树对象标识与上游 tag 树不同却写「逐字节一致」。
- 版本载体仍有旧值而 `release:check` 没有跑。
- 判级候选未经用户放行就派卡。
- 把工作区滞后造成的测试红当成代码回归，或反之。

## 验证

以下为实测回填（2026-12-02，分批补齐）：

1. **来源与基线**：v0.8.35 releases/latest 发布于 2026-12-02T12:19:30Z，tag 提交 `1692c0a1d`；v0.23.6 releases/latest 发布于 2026-12-02T05:35:59Z，tag 提交 `a6d60eda2a`。暂存面与上游 diff 逐字节吻合：studio 164 文件 +12,931/−865；agent 4998 文件 +165,466/−103,936（含上游正当改名 tools/→agent/ 等）。入库树对象标识与上游 tag 树的同异性见分批回填。
2. **真实重放**：干跑链根失败清单与逐件处置、clean+inject 终值与幂等二连——随补丁适配提交回填。
3. **运行时依赖**：exa-mcp-server 3.5.1＝npm latest（持平）；semantica release/PyPI 0.7.0、main 290c 未发版；pua `e6e6cd2`＝main 头。
4. **台账与注册表**：41 行回填与行数机械核对、R152 进位清单与 `registry-render.sh --check`/`tests/test-registry.sh`——随 R152 提交回填。
5. **版本载体**：`npm run release:check` 四模块对账与 `docs:check`——随载体提交回填。
6. **本机工具**：rea-agents 7.0.0 升级与能力盘点（§4.6）、ruflo/graphify/claude-mem 回读——随升级执行回填。
7. **回归**：合并档与全功能回归读数——随回归批回填。
8. **未做与未验证**：4 条🔴候选未派卡（未获用户放行）；claude-mem 17.2.0 的依赖安装（bun install 超时）与真实会话钩子验证未完成；RedEvoAgent/Dream-RSI 两条调研线仍未复核（仓名未登记或正主未锚定）；CyberStrikeAI 上游仓持续不可达。

## 设计文档影响

DESIGN_SYNC: touched —— 本批改变 `vendor/VENDOR.md` 钉版基线、`docs/DESIGN.md` §5.4 当前基线表（studio v0.8.35、hermes-agent v0.23.6）、设计总账 §C 的 hermes-studio/hermes-agent/驾驶舱/teams 四行与核实日行；两份设计文档已随本批修订。README/AGENTS/培训载体的版本投影随批。A.1/文档索引随新 spec 登记。本批不新增产品能力域，不改变升级规则。
