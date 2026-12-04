# 2026-12-04 swarm-yuan R155 运行时刷新轮

> 吸收总账：L036
> 状态：已实施（发版前补查轮；随 v1.0.25-overlay 发版批提交，验证读数见「验证」段）。触发：用户 2026-12-04 指令「合入main 清理无用分支，更新并发版（更新hermes agent 及 teams的profile，swarm yuan skills 及其依赖）」点名 swarm-yuan skills 及其依赖，并追问各面是否都是最新版。前序：R154 轮（同日 00:28，22 行零移动）记在发版规格 2026-12-04-release-v1.0.25-overlay；上一轮有移动的刷新是 R153（规格 2026-12-03-tech-ledger-refresh-delta-absorption）。裁决矩阵与逐提交读数在 `skills/swarm-yuan/docs/research/R155-runtime-refresh.md`。

写给谁看：本仓 AI 会话与后续接手者，用来判断这一轮查到了什么、吸收了什么、凭什么、还有什么挂着。

## 变更

1. **移动面 5 行进位**（2026-12-04 08:45–09:55 CST 实测）：gstack v1.106.5.0→**v1.107.0.0**（tag 提交 `3acc02fe3`，2026-12-03T21:05Z 发，19 提交／295 文件；`scripts/src-pins.conf` 随 tag 进位）、graphify 0.9.125→**0.9.126**、claude-mem 17.2.0→**17.2.1**、impeccable cli-v4.13.1→**cli-v4.13.2**、claude-code 2.1.335→**2.1.336**（本机自动更新同版）。载体：`assets/registry/runtimes.tsv` 5 行、`scripts/offline-manifest.conf` 3 行与 R155 记档行、`docs/upstream-baseline.md` 重渲、`assets/registry/dist.tsv` 的 security-spec 字节数、`docs/design-compendium-full.md` 重渲、`docs/research/upstream-changelog.md` 轮注、`docs/research/R155-runtime-refresh.md` 新建。
2. **吸收 1 项（语义、机制、效力三层；默认行为变更：有）**：gstack v1.107.0.0 #5045 与 #5048「临时文件取唯一路径、不落被读仓库」。`references/security-spec.md` 新增 §2.8；六处脚本由 `$$` 拼路径改为 `mktemp`（`scripts/gate-report.sh`、`scripts/ontology-verify.sh`、`scripts/framework-evidence.sh`、`scripts/self-check.sh`、`assets/precheck.sh` advisory 归并、`assets/memory-backends.sh` stderr 捕获）；`tests/test-r118-gate-hardening.sh` 新增第 17 条断言。
3. **裁决其余各项**：等效印证 6（impeccable 输入耗尽即报错、claude-mem 未知入参返回 400、gstack 评审完成检查看结构、回执不信自报、结果码带文档锚点、外部内容包不可信标记）；记档待定 4（吸收总账 P119–P122，回看日 2027-01-07）；不吸收 9（升级即得的内部修复与上游文档组织）。
4. **版本传播**：技能 v2.106.0→**v2.107.0**（`CHANGELOG.md`、README badge）；AIStudio 侧 21 处「当前版本」字面量随进（`RELEASE-MANIFEST.json`、九份手册、Windows 说明与离线模板说明、团队说明中英双语、版本守门测试的事实数组）；数字总账 yuan 行、`RELEASE-NOTES.md` 顶部节（R154／R155 条目、版本行、已知问题第 10 条）、技术组件台账批注与变更日志同批修订。
5. **两路只读调研子代理的产出经主会话复核后入档**：gstack 19 个提交逐条表与四个补丁号的版本差异由子代理采集，主会话对入档的每个锚点在 gstack v1.107.0.0 克隆或对应标签上复跑核对（见验证第 1 条）。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 发布前补做一轮，不留给下一版 | R154 读数 8 小时后 gstack 发布小版本；用户点名「swarm yuan skills 及其依赖」并追问是否最新 | 留到下一版（否决：带着已知落后的依赖与「22 行零移动」的过期表述发布） |
| D2 | 技能版本进位 v2.107.0 | R152（10 行）、R153（7 行）先例：有基线移动且有吸收落地的轮次进次版本号；R154 零移动不进位 | 维持 v2.106.0（否决：与先例不一致） |
| D3 | 吸收只落「临时文件纪律」一项 | 本技能六处脚本确有 `$$` 拼路径的写法，正对上游两条安全项指向的问题；其余候选缺条件或缺裁决人 | 连带落地生成器改写守卫与大 diff 流式处理（否决：动生成器与门禁核心，超出本轮验证面，进记档待定） |
| D4 | 守门断言加进既有测试文件 | 新建测试文件会改变 yuan-sweep 的锁测试计数与多处事实数字 | 新建 test-r155（否决：传播面大、收益小） |
| D5 | 子代理读数逐锚点复核后才入档 | 两路子代理各自运行 3 到 5 分钟后停摆约 20 分钟，恢复后才交结果 | 直接采信（否决：仓规要求子代理报告经主会话复跑核验） |
| D6 | 预算例外不新增 | UNIVERSAL_FILES 上下文预算体积实测 626043B，低于预算 628736B | 上调预算（否决：没有超标） |

## 验证

1. 查新：`bash skills/swarm-yuan/scripts/upstream-probe.sh --json`（08:45 写出，初判 13 行漂移，9 行为格式假象）；npm registry 与 PyPI 的发布时间四个逐一核对（claude-mem 2026-12-03T18:24:22Z、impeccable 19:56:46Z、claude-code 18:09:26Z、graphifyy 21:35:04Z）；GitHub tags、releases、compare 与 contents 接口复核 gstack（tag 提交 `3acc02fe3`，main 比它多 2 个提交）、pi（main 比 v1.8.0 多 319 个提交）、openspec（19 个）。入档锚点在 `/tmp/r155-gstack-src`（tip `3acc02f`）与各标签上逐个复跑核对：`landing-report/SKILL.md:99-124`、`lib/diff-parts.ts:22-79`、`lib/checks.ts:55`、`lib/outside-review-result.ts:206-211`、`browse/src/commands.ts:115-120`、`lib/result-codes.ts:20`、`docs/test-value-bar.md:71`、`ship/sections/tests.md:175`；impeccable `crates/skills/src/commands.rs:311-316`（标签 `cli-v4.13.2`）；claude-mem `ServerV1PostgresRoutes.ts:2241-2243`（标签 `v17.2.1`）；graphify `graphify/cache.py:44`（标签 `v0.9.126`）；claude-code `CHANGELOG.md:16,20,21,55`（main）。【已过】
2. 技能自检与注册表：`bash scripts/self-check.sh` 退出码 0（UNIVERSAL_FILES 上下文预算体积 626043B ≤ 628736B；门禁数 59、变量数 205、脚本行数 10083 三项与事实层一致）；`registry-render.sh --check`、`upstream-probe.sh --offline --check`（22 行结构通过）、`build-compendium.sh --check`（六卷与正本逐字节一致）。【已过】
3. 覆盖改动脚本的测试：`tests/test-gate-report.sh`、`tests/test-ontology-verify.sh`、`tests/test-framework-evidence.sh`、`tests/test-r118-gate-hardening.sh`（36 过 0 败）。【已过】
4. 变异探针：把 `gate-report.sh` 的中转变量改回 `/tmp/.gate-report.$$.tmp`，`test-r118-gate-hardening.sh` 变为 35 过 1 败、退出码 1；还原后 36 过 0 败。首两次探针无效——`sed` 与 JS 字符串替换串都把 `$$` 吃成了 `$`，改用函数形式替换并以 `od -c` 核对字节后才成立。【已过】
5. 回归：`npm run regress -- --axis yuan-self-gates --axis yuan-registry` 2 面 2 通过。【已过】合并档与全量回归读数在发版规格回填。
6. 版本载体一致性：`npm run release:check` 与 `npm run docs:check`。【随批发版提交回填】

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md

- 数字总账 §C：yuan skill 模块行进 v2.107.0；2026-12-04 核对段补 R155 进位与发版前复核读数（hermes-agent main 领先 1470 提交）。
- 无设计语义变更：本轮只动 swarm-yuan 技能内的注册表、脚本与安全规格，以及版本字面量传播面。
