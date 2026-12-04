# 2026-12-04 swarm-yuan R156 运行时刷新轮

> 吸收总账：L037
> 状态：已实施（发版打包前第二次补查轮；随 v1.0.25-overlay 发版批提交，验证读数见「验证」段）。触发：用户 2026-12-04 两次指令「合入main 清理无用分支，更新并发版」（第二次在 11:25 前后，去掉括注重申），点名更新 swarm-yuan skills 及其依赖；R155 取读数（08:45）2 小时 45 分钟后的打包前复测发现又有两行前进。前序：R155（规格 2026-12-04-swarm-yuan-r155-runtime-refresh，吸收总账 L036）、R154 与发版主线（规格 2026-12-04-release-v1.0.25-overlay）。裁决矩阵与逐项读数在 `skills/swarm-yuan/docs/research/R156-runtime-refresh.md`。

写给谁看：本仓 AI 会话与后续接手者，用来判断这一轮查到了什么、为什么没有吸收项、版本为什么只进修订号、发版的依赖截止口径是什么。

## 变更

1. **移动面 2 行进位**（2026-12-04 11:30–11:50 CST 实测）：claude-mem 17.2.1→**17.2.2**（npm 2026-12-04T02:44:38Z，与 GitHub 标签 `v17.2.2` 同版；v17.2.1…v17.2.2 共 16 提交、86 文件 +2846/−1628，多数是编译产物）、codex-cli rust-v0.173.0→**rust-v0.174.0**（GitHub release 2026-12-04T02:05:06Z，非预发布；npm `@openai/codex` latest 同版；两标签间 484 提交）。载体：`assets/registry/runtimes.tsv` 2 行、`scripts/offline-manifest.conf` claude-mem 行与 R156 记档行（含离线清单的 codex-host 行 `@openai/codex@0.174.0`，npm 2026-12-04T02:12:08Z；本机 codex CLI 仍是 0.173.0，不升级宿主上的命令）、`docs/upstream-baseline.md` 重渲、`assets/registry/dist.tsv` 重渲、`docs/design-compendium-full.md` 重渲、`docs/research/upstream-changelog.md` 轮注、`docs/research/R156-runtime-refresh.md` 新建。
2. **吸收 0 项；等效印证 5、记档待定 2、不吸收 27；默认行为变更：无**。两条上游变化里没有需要在本技能新增规则或机制的内容。同向五条只加引用：沙箱对经符号链接或目录联接到达的同一目录照样设限（codex #64415、#64416，对 `vendor/hermes-agent/agent/file_safety.py:75-79,110-117,143-147`）、只读限制跨续接保留（#64829，对 `patches/766-server-coding-launch-fourmode.patch:17-19,30-31`）、非交互入口遵守已配置的审批（#63515，对 `patches/763-agent-unified-approval-ledger.patch:12-15` 与 `patches/765-server-coding-launch-approval-ledger.patch:10-13,31`）、归档解包前先验摘要（#63487、#63489，对 `skills/swarm-yuan/scripts/make-offline-bundle.sh:285-286,312,651-653`）、摘要取不到时保留已存结果（claude-mem #6727，对 `AGENTS.md:63` 的 fail-soft 不造假）。记档待定进吸收总账 P123（CI 动作钉到提交哈希）、P124（第三方包的签名验证），回看日 2027-01-04。
3. **版本传播**：技能 v2.107.0→**v2.107.1**（修订号；`CHANGELOG.md` 新条目仍占第 3–7 行，`README.md` 徽章）；AIStudio 侧 14 个文件 21 处「当前版本」字面量随进（`RELEASE-MANIFEST.json`、九份手册、Windows 说明与离线模板说明、团队说明中英双语、版本守门测试的事实数组）；数字总账 yuan 行与 2026-12-04 核对段、`RELEASE-NOTES.md` 顶部节（R156 条目、第三轮回归读数、版本行）、集群设计正文载体链两处、技术组件台账批注与变更日志同批修订；研发指南与完整培训稿的研究档案计数 111→112 篇、R1–R155→R1–R156、运行时刷新与整合轮 57→58、纯刷新档 55→56。
4. **任务卡**：发版卡陈述与验收补 R156，两份 L0 门的 `acknowledgedSha256` 重绑（发版规格变更第 6 条的延续）。
5. **订正一次漏改**：首个 R156 提交（`8bcbfb918`）把 codex-cli 当成「宿主接线行、不进离线清单」，离线清单的 `codex-host` 行仍是 `@openai/codex@0.173.0`；第四轮全量回归的 yuan-sweep 面因此失败（`tests/test-r118-release-hardening.sh` 第 6 段「清单与 upstream-baseline 对账」判「版本失配: codex-host 清单=0.173.0 基线=0.174.0」）。补改清单行并订正四处说法（研究档、CHANGELOG 条目、清单记档行、本规格）。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 打包前复测发现的移动当轮补齐，并给本次发版定一个依赖截止口径：以打包前最后一次探针为准 | R155 读数后 2 小时 45 分钟又有两行移动；用户当天两次指令都点名更新依赖 | 留到下一版（否决：带着已知落后的依赖发布）；不设截止一直追（否决：上游同一天已三次发版，每追一轮要重做传播面并重跑约 40 分钟全量回归，不收敛）。截止口径记在发版规格 D15 |
| D2 | 技能进修订号 v2.107.1，不进次版本号，也不并入 v2.107.0 条目 | 两行只有基线进位、没有吸收落地；先例 v2.100.2（R144：无吸收档的刷新轮进修订号）。R155 的 v2.107.0 虽未单独发布，但它的条目记录的是那一轮的读数 | 进次版本号 v2.108.0（否决：没有新规则或新机制，与 R155 规格 D2「有吸收落地才进次版本号」不一致）；并入 v2.107.0 条目（否决：改写已有条目，两轮读数混在一处） |
| D3 | 吸收 0 项，两条候选进记档待定 | CI 动作钉提交哈希要改三个工作流六处并等 CI 验证；签名验证要先定分发通道。两项都不在发版批的验证面内 | 当轮落地 CI 钉哈希（否决：CI 验证不在本批发版面内，改了等于未验证） |
| D4 | 调研由主会话直取一手数据，不派子代理 | 两个上游各用 compare、release、PR 标题与合并时间几次接口调用即可拿全；R155 轮两路子代理各停摆约 20 分钟 | 派只读调研子代理（否决：拆分成本高于收益） |

## 验证

以下读数在发版分支工作树 `.claude/worktrees/release-v1025` 采集。

1. 查新：`bash skills/swarm-yuan/scripts/upstream-probe.sh --json`（11:30 写出，22 行；与 08:45 读数逐行比对 `latest`／`status`／`checked`，只有 claude-mem 与 codex-cli 两行变化）。npm registry 时间戳：claude-mem 17.2.1＝2026-12-03T18:24:22Z、17.2.2＝2026-12-04T02:44:38Z，其后无新版本；dist-tag latest＝17.2.2。GitHub：claude-mem `compare/v17.2.1...v17.2.2`（16 提交、86 文件），五个提交逐个取改动文件；codex release `rust-v0.174.0`（2026-12-04T02:05:06Z，非预发布，194 个资产）、`compare/rust-v0.173.0...rust-v0.174.0`（484 提交）、七个 PR 的标题与合并时间；npm `@openai/codex` latest＝0.174.0。入档锚点在标签 `v17.2.2` 的原文件上核对：`services/sync-hub/src/index.ts:219`、`.github/workflows/deploy-install-scripts.yml:24`。【已过】
2. 技能自检与注册表：`bash scripts/self-check.sh`、`registry-render.sh --check`、`upstream-probe.sh --offline --check`、`build-compendium.sh --check`。【已过：self-check 退出码 0（UNIVERSAL_FILES 上下文预算体积 626043B ≤ 628736B，与 R155 相同——研究档与轮注不在随发清单内；门禁数 59、变量数 205、脚本行数 10083 三项与事实层一致）；`registry-render.sh --check`（upstream-baseline 状态表与 runtimes.tsv 一致、facts.generated.conf 与注册表一致等全部通过）；`upstream-probe.sh --offline --check`（22 行结构通过）；`build-compendium.sh --check`（六卷与正本逐字节一致）】
3. 回归：`npm run regress -- --axis yuan-self-gates --axis yuan-registry`。【已过：2 面 2 通过（yuan-self-gates 96 秒、yuan-registry 20 秒）】合并档与全量回归读数在发版规格回填。
4. 版本载体与文档守门：`npm run release:check`、`npm run docs:check`、读文档与发布守门测试。【已过：`release:check` 四模块对账全绿（yuan-skill=v2.107.1）；`docs:check` routes=130、version=1.0.25-overlay；读文档与发布守门测试 16 个文件 205 例全过（含研究档案数等于目录实数、吸收总账五条断言）；`tests/test-registry.sh` 13 ok／0 fail、`tests/test-r68-jargon-free.sh` 17 ok／0 fail；设计索引重生成 852 份、0 problem】
5. 漏改订正后的定向复测（提交前）：`tests/test-r118-release-hardening.sh` 36 过 0 败（第 6 段对账覆盖 10 个版本化清单行，同步 10、显式豁免 0）、`tests/test-r140-runtime-refresh.sh` 23 过 0 败、`tests/test-r104-offline-bundle.sh` 33 过 0 败、`tests/test-r133-offline-complete.sh` 12 过 0 败、`tests/test-r134-everything-bundle.sh` 19 过 0 败（192 秒，按新清单实跑离线档）、`tests/test-r68-jargon-free.sh` 17 过 0 败、`scripts/self-check.sh` 退出码 0、`scripts/registry-render.sh --check` 通过。教训：改注册表基线后、提交前要跑清单对账所在的锁测试，不能只跑 `yuan-self-gates` 与 `yuan-registry` 两面。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md

- 数字总账 §C：yuan skill 模块行进 v2.107.1；2026-12-04 核对段补 R156 进位（两行、无吸收落地、吸收总账 L037）。
- 无设计语义变更：本轮只动 swarm-yuan 技能内的注册表、离线清单与文档，以及版本字面量传播面。
