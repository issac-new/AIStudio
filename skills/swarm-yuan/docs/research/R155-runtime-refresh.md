# R155 运行时刷新轮（2026-12-04）

> 触发：用户 2026-12-04 发版指令点名「swarm yuan skills 及其依赖」，并追问各面是否都是最新版。R154 取读数（00:28）之后上游继续前进：gstack 于 2026-12-03T21:05Z（北京时间 12-04 05:05）发布 v1.107.0.0，另有三行补丁号进位。同型例行轮（R124/R132/R140–R144/R150–R154 谱系），紧接 R154 约 8 小时，属发版前的补查。裁决矩阵与吸收规格见 AIStudio 仓 `docs/superpowers/specs/2026-12-04-swarm-yuan-r155-runtime-refresh.md`（吸收总账 L036）。

## 一、移动面（22 行多通道查新，2026-12-04 08:45–09:55 CST 实测：5 移动 / 14 零移动 / 2 物化不动 / 1 未接线记档）

探针 `scripts/upstream-probe.sh --json`（08:45 写出）初判 13 行「漂移」，逐行比对后 9 行是「版本＝基线、比对格式假象」（基线串带 `v`／`npm `／`rust-v`／`cli-v` 前缀，或 semantica 记 `main a71639c3`、codegraph 记「未定」），真移动 4 行；gstack 探针 git 通道再次回空（回 `unknown`），经 GitHub tags、releases 与 compare 接口复核为第 5 行移动。

| 通道 | 行 | R154 基线 | 远端最新（2026-12-04） | 判定与要点 |
|---|---|---|---|---|
| git | gstack | v1.106.5.0 tip 01c3a805 | **v1.107.0.0**（tag 提交 `3acc02fe3`，2026-12-03T21:05Z 发；v1.106.5.0…v1.107.0.0 共 19 提交、295 文件 +13607/−10281；main 比 tag 多 2 个提交，头 `322312e5`） | **移动**。发布说明列 33 条用户可见变化。两条安全项：#5045 `/landing-report` 改用每次运行私有的 `mktemp -d` 目录（`landing-report/SKILL.md:99-124`）；#5048 评审规划、差异扫描、补丁哈希的临时差异不再写进被读仓库的 `.git/`（`lib/diff-parts.ts:22-79`，TMPDIR 下 0700 私有目录，落在检出内的候选目录跳过，`finally` 清理） |
| PyPI | graphify | v0.9.125 | **v0.9.126**（2026-12-03T21:35Z 上载；标签 `v0.9.126`） | **移动**。AST 缓存 schema 61→62（`graphify/cache.py:44`），升级后首次构建会重抽；增量构建里「因邻居变化而重抽」的未变文件此前命中缓存、回放旧的导入解析，现强制重解析（`graphify/extract.py:12988-12994`） |
| npm | claude-mem | v17.2.0 | **17.2.1**（2026-12-03T18:24Z） | **移动**。列出任务时未知的 `status`／`source_type` 由「当作不过滤、列出全部」改为返回 400（`src/server/routes/v1/ServerV1PostgresRoutes.ts:2241-2243`） |
| npm | impeccable | cli-v4.13.1 | **cli-v4.13.2**（2026-12-03T19:56Z；标签 `cli-v4.13.2`） | **移动**。`install` 在无终端且无更多输入时，由无限重复提问改为报错退出并提示 `install -y` 或 `--providers=`（`crates/skills/src/commands.rs:311-316`） |
| npm | claude-code | v2.1.335 | **2.1.336**（2026-12-03T18:09Z；本机 `~/.local/bin/claude` 2.1.336 自动更新同版） | **移动**。修复 2.1.335 引入的「会话不再应答且无报错」（`CHANGELOG.md:55`）、worktree 会话退出卡 10 分钟（`:20`）、子代理首请求多等 30 秒（`:21`）；新增 `CLAUDE_CODE_RETRY_WATCHDOG_MAX_SUBAGENT_MODEL_LIMIT_WAIT_MS`，让无人值守重试在用量限制处结束子代理等待（`:16`） |

零移动 14 行：GitNexus 1.6.12（license-risk 不追）／ocr 1.14.8／openspec 2.3.0（npm 已发、GitHub 仍无同名 tag）／comet 0.5.8／gsd-core 1.24.0／codex-security 0.12.1／ruflo 3.82.0／superpowers v7.0.2／ECC v2.2.3／dsh dsh-v0.2.2-rc.5／pua v3.5.1／semantica tag 顶仍 v0.7.0（钉 tag 口径不变）／pi tag 顶 v1.8.0／codex-cli 0.173.0。物化两行不动：mattpocock-skills v1.3.2、diagram-design v2.6.181（探针回 `materialized`，镜像跟 tag 纪律不刷）。codegraph 未接线，记档不进位。

## 二、吸收

**吸收 1 项（语义、机制、效力三层落地；默认行为变更：有）。**

1. gstack #5045＋#5048「临时文件取唯一路径、不落被读仓库」。落 `references/security-spec.md` 新增 §2.8：临时文件一律 `mktemp` 取唯一路径并落在 `${TMPDIR:-/tmp}`，不用「固定前缀＋`$$`」拼路径；只读类命令不向被读仓库的 `.git/` 写文件。同轮把本技能六处由 `$$` 拼路径的写法改为 `mktemp`：`scripts/gate-report.sh`（聚合中转文件，改后退出即清）、`scripts/ontology-verify.sh`（digest 链两份中转文件）、`scripts/framework-evidence.sh`（NO_SCOPE 标记文件）、`scripts/self-check.sh`（净化体积计量中转）、`assets/precheck.sh`（advisory 归并两份文件）、`assets/memory-backends.sh`（claude-mem stderr 捕获）。守门：`tests/test-r118-gate-hardening.sh` 第 17 条断言脚本里没有「带斜杠的路径记号含 `$$`」（豁免项目 `.swarm-yuan/` 内与目标同目录的原子写临时文件）；变异探针 2026-12-04 实测——把 `gate-report.sh` 的中转变量改回 `/tmp/.gate-report.$$.tmp`，该测试 35 过 1 败、退出码 1，还原后 36 过 0 败。

**等效印证 6 项**（只加引用，不新增机制）：

- impeccable 4.13.2「无终端且输入耗尽时报错退出」——与本技能 `assets/state-machine.sh:126-130` 同向：非交互环境不覆盖状态文件，必须显式 `--force`。
- claude-mem 17.2.1「未知入参返回 400，不再当作不过滤」——与本仓 fail-soft 不造假同向：源缺席返回 `null`／`available:false`，入参非法同样不静默放宽。
- gstack #5049「评审完成检查看结构，不绑定英文因果词」（`lib/outside-review-result.ts:206-272`）——与本技能机读契约只用字段名同构（生成器只认「证据：」字段）。
- gstack #5021／#5040「回执不信自报、未覆盖明说、`--advisory` 退出码 0 不算通过」——与本仓规格内容收据、烧机收据三态同构。
- gstack #5034「每个结果码带 `doc` 字段，测试扫全部发出点要求锚点可解析」（`lib/result-codes.ts:20`）——与本仓产出规范「删编号必扫悬空引用」同向，上游把它做成了机械测试。
- gstack #5046「外部工具输出进模型前包不可信标记，正文里的结束标记转义」（`browse/src/commands.ts:115-120`）——与 `references/security-spec.md` §4.4「第三方内容视为不可信」同向；本技能没有浏览器工具面。

**记档待定 4 项**（进吸收总账表二 P119–P122，回看日 2027-01-07）：

1. 生成器改写守卫升级为「干净且已跟踪才自动改写」（gstack #5015 `ship/sections/tests.md:175`：文件存在、非符号链接、`git ls-files --error-unmatch` 通过、`git status --porcelain` 为空，四项全真才自动改写）。本技能 `_validate_generator_writes`（`scripts/generate-skill.sh:1456-1482`）现只拒符号链接。触发＝下次动 `--upgrade` 改写路径时。
2. 大 diff 正文不进内存（gstack #5038 `lib/diff-parts.ts:81-167`：输出直指私有文件描述符，按 1 MiB 定长块回调）。本技能门禁只捕获路径名与过滤后的行（`assets/gates-warn.sh:1221`、`assets/gates/architecture/adr.sh:32`），预防性规则。触发＝本技能脚本需要整份 `git diff` 正文时。
3. graphify 0.9.126「因邻居变化而重抽」——本技能指纹局部更新只按文件自身内容判变化。触发＝指纹机制下次修订时评估依赖邻居失效。
4. gstack #5013 与 #5015 的两件文本：JS 正则的 `.` 不匹配 `\r`，行切分须用 `\r?\n`（`lib/checks.ts:55`）；行为优先测试四条（`docs/test-value-bar.md:71-95`）可补进 `references/template-spec.md` 测试节。触发＝下次修订 template-spec 或建立语言陷阱清单时。

**不吸收 9 项**：graphify 缓存 schema 变更与 macOS 标准输入调用的进程池修复（升级即得）；claude-code 2.1.336 的四项修复与组织托管设置（宿主自动更新同版，接线不变）；claude-mem 遥测退出即时生效与排除目录尾斜杠修复（CLI 内部）；impeccable 登录报错改说人话（CLI 文案）；gstack Windows 专项 #5014、#5047（本技能无 Windows 原生进程面）；gstack 路由钩子 #5016（本技能无提示词路由钩子面）；gstack 文档重组 #5027、#5029、#5031、#5034（上游文档组织，无规则）；gstack 模型 overlay 报错建议 #5030（上游内部）；gstack `/digital-twin` 技能本体 #5021（不引入新技能，回执纪律已列印证）。

## 三、main 分支超出 tag 的增量（不进位，只记档）

- **gstack**：main 比 v1.107.0.0 多 2 个提交（头 `322312e5`，2026-12-04T00:09Z）。
- **pi**：main 比 v1.8.0 多 319 个提交（头 `64456b789`；R154 记 58 个，8 小时内又增 261 个），归 delta 调研卡通道。
- **openspec**：main 比 v2.2.0 tag 多 19 个提交（npm 已发 2.3.0 而无同名 tag），与 R154 相同。

## 四、随批

- `assets/registry/runtimes.tsv` 5 行进位；`docs/upstream-baseline.md` 重渲；`assets/registry/dist.tsv` 重渲。
- `scripts/src-pins.conf` gstack 随 tag 进位（`3acc02fe3`，annotated tag 对象 `27e9177915` 剥离后的提交）；`scripts/offline-manifest.conf` 三行进位并加 R155 记档行。
- `references/security-spec.md` 新增 §2.8；六处脚本改造；`tests/test-r118-gate-hardening.sh` 新增第 17 条断言。UNIVERSAL_FILES 上下文预算体积 626043B ≤ 预算 628736B，不新增预算例外。
- 技能版本进位 **v2.107.0**（`CHANGELOG.md`）。
