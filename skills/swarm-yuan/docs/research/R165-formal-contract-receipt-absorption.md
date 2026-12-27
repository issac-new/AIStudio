# R165 形式化验证与契约回执吸收轮（L064）swarm-yuan 侧轮档

- **轮次编号**：R165
- **日期**：2026-12-27
- **对应规格**：`docs/superpowers/specs/2026-12-27-formal-contract-receipt-absorption.md`（决策事实源）
- **吸收总账**：L064
- **技能版本**：v2.107.11 → v2.107.12（补丁版本；门禁数 59 不变，无新增 `check_*`，`FACT_*` 计数不变）
- **证据分级口径与本轮级别**：
  - **A 级**：本仓源码逐行复核＋本机真实账本与实跑测试实证（命令与输出可在本机复跑）。本轮 swarm-yuan 落地的 A3 收据查找容错、L2 字节同步、测试守门与版本载体核对全部为 **A 级**。
  - **B 级**：外部上游源码/官方文档锚点（已核到具体 commit 与文件行，但外部工具未在本轮重新全量实跑）。两系列文章的源码核查结论、`code-proof` 许可证文本为 A/B 交界的一手源码核对（存档在仓外只读目录，锚点给到文件:行），跨仓外 archive 内文件的核对按存档实录采信。
  - **C 级**：文章或上游自述但未经源码/实测核到的数字与统计口径（总报告已逐条标出）。本轮裁决与实现不以 C 级数字为依据。
  - **诚实边界（S5）**：S5 的钩子本体 `integrity-guard.sh` 与其测试 `test-integrity-guard.sh` 由同轮并行子包 D2 独占实施。本档对 S5 的两问与注册链按本仓源码逐行复核（A 级链路事实）＋规格设计落点登记，不冒充已在本子包跑过 D2 的载荷测试；D2 实测读数以主会话集成验收为准。

## 一、来源与采集深度

本轮来源为用户指定的两个微信系列共 **10 篇**文章及其引用的形式化验证/RSI 工具链，采集深度为**源码级＋全文级**：

- 两系列 10 篇全文与配图（`s01`–`s10`，含种子文 `VDYbAoVUzcz_fkMOB34ZMA`、`sdz6n1VOcZLIiUZWrTt3jQ` 及各自合集篇目），不止于摘要或标题归纳。
- 钉版源码一手核查：`facebookresearch/code-proof`（`a9855841`）、Anthropic Rattle、yamafaktory/formal、Google anneal 四个前沿项目快照，以及 Quint、Veil、pstack、Cedar 的钉版源码与官方文档；另核 35 篇完整 PDF。
- 仓外只读存档位置（未改动宿主认证镜像安装树）：`~/.hermes/shared/research/20261227-formal-verification-rsi/`
  - `articles/`（10 篇全文）与 `images/`（配图）；
  - `REPORT.md`（总核查报告与源码纠偏表）、`ARCHIVE.md`（存档索引）、`manifest.json`、`notes/`；
  - `verdict/verdict-matrix.json`（90 条调研裁决矩阵；本仓规格收敛为本批 16 条五判定 `4/5/1/3/3`、成色 `1/0/9`）；
  - `primary-sources/`（钉版源码快照）与 `probes/`（Quint 0.35.1 实跑探针）。

**许可证红线（决定只净室重写思想、不抄代码）**：`code-proof` 根 `LICENSE:1` 在 Apache-2.0 文本前附加限制条款——不得将其用于训练、微调、蒸馏、评估或开发机器学习（ML）模型（`compcert-port` 部分另为 LGPL-2.1+）。AIStudio 与 swarm-yuan 本身是驱动大模型编码与质量判定的系统，直接搬入其 Python/Lean/shell 前端、检查脚本或报告前端存在许可证合规风险。因此本批对其只吸收思想层规则并自行实现（如结论分桶守恒、独立核验证书、防虚荣指标分离等），**严禁复制其任何代码、前端或检查脚本进仓**（对应规格裁决 N2 不吸收项）。

## 二、决策 46 两问逐条回答

判据原文（`skills/swarm-yuan/docs/design-evolution.md` 决策 46 与 `references/capability-map.md:136`）：
① **哪个环节缺这个**（生成流程 Step X / 开发工作流节点 X / 门禁 X / 反馈回路）；
② **谁在什么场景消费它**——须给**真实触达证据**（消费方正文引用 / 分发行+任务分派注入 / 门禁依据 / 按需加载机制 / 机制代码化；capability-map 登记行本身不算证据）。

### 2.1 A3 规格收据查找容错与 L2 字节同步（吸收，效力落地，本子包实施）

**问 1：哪个环节缺这个？**
开发工作流「分支开发 → 合入」链路上的 **L2 提交时强拦门禁**（`git commit` → `.swarm-yuan/hooks/pre-commit` 垫片 → `spec-first-pre-commit.sh` → `spf_receipt_check` → `spf_receipt_lookup`）在「已合入基分支规格的内容收据比对」环节，缺一个不受 JSON 序列化格式（空格、tab、键序、转义）影响的收据读取器。
旧 `spf_receipt_lookup` 只用固定子串 `"spec":"$2"` 做 `index` 匹配，再用贪婪 `sed` 抽 `"receipt":"..."`。账本 `.swarm-yuan/spec-receipts.jsonl` 实测 1002 行中 476 行为紧凑 JSON、526 行为带空格 JSON，导致：
- 全部带空格行被漏配（471 份唯一规格中 291 份查不到）；
- 同一规格若先写紧凑行、后写带空格重绑行，会命中旧的紧凑行返回过期 receipt；
- 漏配的下游后果经临时 git 仓实证：`spf_receipt_check` 取 `_prev` 为空时走 `if [[ "$_onbase" -eq 0 || -z "$_prev" ... ]]` 分支**静默重绑（`bound`）并追加新收据**，而不是进入 `drift:*` 分支——已合入决策记录被悄悄改写时 L2 门形同虚设。

**问 2：谁在什么场景消费它？（真实触达证据）**
- **机制代码化直接调用方**：同文件 `spf_receipt_check` 第 785 行 `_prev="$(spf_receipt_lookup "$_root" "$_rel")"`（`skills/swarm-yuan/assets/spec-first-lib.sh:626` 定义、`:785` 消费），`_prev` 与当前正文哈希 `_hash` 比较决定通过（`return 0`）、重绑（`bound`）或漂移（`drift:<prev>`）。
- **门禁外壳调用方**：`skills/swarm-yuan/assets/hooks/spec-first-pre-commit.sh:160` 对每个暂存 spec 调 `spf_receipt_check "$ROOT" "$_l2_spec" index "$CONF"`；`:163-175` 消费 `drift:*`（`SPEC_RECEIPT_ENFORCE=block` 时写 `gate-deny.jsonl` 审计并 `exit 1` 阻断提交，默认 warn 打印告警），`:181-183` 在出现 `bound` 时 `git add` 收据账本随提交入库。
- **消费者与场景**：本仓所有执行 `git commit` 且暂存了 `docs/superpowers/specs/*.md` 规格的开发者与编码 agent 会话（`.swarm-yuan/hooks/pre-commit` 每次提交触发一次）；入库副本 `.swarm-yuan/hooks/spec-first-lib.sh` 由垫片回退链直接 source，与 `skills/swarm-yuan/assets/spec-first-lib.sh` 逐字节一致。触发频率＝每次涉及规格的提交逐规格 1 次，属每次提交必经的真实消费点。

### 2.2 S5 锁定测试/题库与验收契约写前只读（收缩吸收，由同轮 D2 子包实施本体）

**问 1：哪个环节缺这个？**
**L1 写时拦截环节**的宿主 PreToolUse 防作弊门（`skills/swarm-yuan/assets/hooks/integrity-guard.sh`）在「防 AI 自批/防改判据」保护面上有缺口：原 `PROTECTED_DENY_PATTERNS` 主要护技能自身的账本、门禁脚本与 verifier 资产（见 `integrity-guard.sh:81` 一带自锁正则），未覆盖 AIStudio 本仓的门禁判据配置目录（`.qgate/gates/`、`custom/qgate/gate-packs/` 判据配置）、评分器与题库清单，也没有读取人维护的锁定契约清单 `.swarm-yuan/locked-contracts.json`（`lockedPaths`）对写操作与 Bash 变更命令动态拒写的能力。AI 会话在实现受阻时可改评分口径、改判据 YAML 或改锁定清单自我放行（对应外部调研的 reward hacking / 自改验收面风险）。

**问 2：谁在什么场景消费它？（真实触达证据）**
- **分发行与注册链（源码级锚点）**：`skills/swarm-yuan/scripts/generate-skill.sh:104` 把 `"scripts/integrity-guard.sh|hook|lite"` 登记入 `UNIVERSAL_FILES` 随技能分发；`:2190-2195` 生成插件 `$SKILL_DIR/hooks/hooks.json`（`:2184-2186` 注释记录了 R102 实证：扁平 schema 下 PreToolUse deny 不生效，须用嵌套 `{"matcher":...,"hooks":[...]}`），其中 matcher `"Write|Edit|MultiEdit|Bash|WebSearch|WebFetch"` 的 command 调起 `bash "${CLAUDE_PLUGIN_ROOT:-.}/scripts/integrity-guard.sh"`。
- **消费协议与场景**：已接入该 PreToolUse 钩子的编码宿主（Claude Code 及兼容 `hookSpecificOutput.permissionDecision` 协议的宿主）在 AI 每次调用 Write / Edit / MultiEdit / Bash 等工具前执行 `integrity-guard.sh`；命中 deny 时脚本向 stdout 输出 `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":...}}`（`integrity-guard.sh:359`），宿主消费该 JSON 拒绝本次工具调用。人直接编辑文件不经过 AI 工具钩子，不受影响；普通业务代码与普通测试不入默认 deny（规格决策 D5），避免锁死正常开发。
- **本子包边界**：按分工本子包不修改 `integrity-guard.sh` 与 `tests/test-integrity-guard.sh`；两文件由 D2 落地后，其 PreToolUse 载荷测试与全量回归由主会话集成复跑验证。
- **主会话集成补全 ZCode 插件桥执行链（A 级本机实测）**：D2 自测发现 `integrity-guard.sh` 原只挂 Claude Code 插件 `hooks.json`，而 ZCode 插件桥 `zcode.sh` 生成的 `zcode-plugin/hooks/hooks.json` 只挂 `fail-gate-hook.sh`，ZCode 宿主不会调起它。主会话已改 `assets/tool-adapters/zcode.sh` 同步挂载 `integrity-guard.sh`（嵌套 schema、绝对路径、缺脚本布局不写死命令），并在 `tests/test-zcode-adapter.sh` 补态 8f–8h（含直接执行生成的 hook command 实测返回 ZCode deny JSON）。生效边界如实说明：ZCode 插件 hooks 列表在会话启动时加载，且本机当前挂载的是安装副本目录，因此本机既有会话须待该安装副本重跑渲染/安装并重启 ZCode 会话后才受这道新 PreToolUse 保护；本轮未擅自改写宿主已安装技能目录。

## 三、本子包实现与版本载体同步方式

### 3.1 `spf_receipt_lookup` 修复要点（POSIX / macOS BSD awk 兼容）

- **传参**：`TARGET_SPEC="$2" LC_ALL=C awk '...' "$_l"`，经 `ENVIRON["TARGET_SPEC"]` 读取，彻底规避 `awk -v` 对 `\` 的转义解释；全程不把 `$2` 拼进正则或裸子串，最后按 awk 字符串 `==` 精确判等。
- **解析**：每行先跳过非对象行与无 `"spec"` 键名的行（`index` C 级快筛），再对候选行做顶层 JSON 对象逐字段扫描：
  - `json_str` 逐字符解码字符串字面量（处理 `\"`、`\\`、`\/`、`\n`、`\r`、`\t`、`\b`、`\f` 与 `\uXXXX` BMP 转 UTF-8），用额外形参声明局部变量（POSIX awk 惯例），结束位置经 `_spf_pos` 返回；
  - 非字符串值（数字、布尔、`null`、嵌套 `{}`/`[]`）整体跳过并跟踪嵌套深度，嵌套对象里的 `"spec"` 不会冒充顶层键，字符串值里的 `\"spec\"` 字样同样被当作普通字符串内容跳过；
  - 冒号前后容忍 `[ \t]` 等空白，任意键序均可；同一行重复键以后出现者覆盖（与 `JSON.parse` 语义一致）；
  - 仅当该行解析完整闭合、`spec` 与 `receipt` 均为顶层字符串字段、`specVal == target` 且 `recVal != ""` 时更新 `lastReceipt`，`END` 输出最后一条有效收据；无账本/无匹配 stdout 为空，函数恒 `return 0`。
- **兼容性**：bash 3.2 可用（无 `${var^^}`、`declare -A`、`mapfile`），awk 仅 POSIX 内建（`index`/`substr`/`length`/`tolower`/`sprintf`/`ENVIRON`），未用 gawk 专属 `match(s, re, arr)` 或 `gensub`。
- **L2 同步**：`cp skills/swarm-yuan/assets/spec-first-lib.sh .swarm-yuan/hooks/spec-first-lib.sh && chmod 644 ... && cmp` 逐字节验证一致。

### 3.2 版本与生成文件同步明细（版本 `2.107.11` → `2.107.12`）

| 载体 | 真实位置 | 改法 / 生成方式 |
|---|---|---|
| README 版本徽章 | `skills/swarm-yuan/README.md:5` | 手改第 5 行徽章 label 与链接中的 `v2.107.11` → `v2.107.12`（仅第 5 行） |
| 变更日志 | `skills/swarm-yuan/CHANGELOG.md` | 顶部 `# Changelog` 后插入 `## [v2.107.12] - 2026-12-27` 条目；历史条目中的 `2.107.11` 等字样一律未动 |
| 发布清单模块版本 | **仓根** `RELEASE-MANIFEST.json`（`find skills/swarm-yuan` 下无此文件，全仓 find 定位于仓根）`modules["yuan-skill"].version` | `v2.107.11` → `v2.107.12`（带 `v` 前缀，与 `verify-release-manifest.mjs` 严格口径一致） |
| 设计汇编卷一（内嵌 README 快照） | `skills/swarm-yuan/docs/design-compendium-full.md` | 跑官方脚本 `bash skills/swarm-yuan/scripts/build-compendium.sh --regen` 重灌；`git diff` 核实仅第 187 行徽章变化，六卷 `--check` 逐字节一致（`run-sweep.sh` 第 ⑦ 步强制该项） |
| `SKILL.md` frontmatter | `skills/swarm-yuan/SKILL.md` | 已读全文头核实只有 `name` 与 `description`，无 `version:` 字段，未加 |
| `facts.conf` / `facts.generated.conf` | `skills/swarm-yuan/assets/` | 已 grep 核实无技能版本字段（`2.107.11` 零命中）；`facts.generated.conf` 由 `scripts/registry-render.sh --facts` 生成，内容仅 `FACT_GATES_*` 等计数，无需重生成；`FACT_GATES_TOTAL=59`、`FACT_GATES_BUDGET=59` 未动 |
| `facts.conf` / 历史 CHANGELOG | — | 未做任何全局替换；`grep 2.107.11 --exclude=CHANGELOG.md` 复核：除历史调研档案 `docs/research/R164-*` 与 `upstream-changelog.md`（属历史记录不改）外，当前版本载体已全部到 `v2.107.12` |

## 四、验证读数（本轮实测采集，未跑项如实注明）

### 4.1 先红后绿与真实账本全量核对

- **修前基线（旧 `spf_receipt_lookup` 实测）**：账本 `.swarm-yuan/spec-receipts.jsonl` 共 1002 行、471 份唯一规格（紧凑 476 行、带空格 526 行）。以 Node `JSON.parse` 逐行解析取每份 spec 最后一行 `receipt` 为真值，与旧函数输出逐份比对：
  - **纯查不到（返回空字符串）N1 = 291 份**；
  - **返回值与真值不一致总数 N2 = 291 份**（其中「返回非空但取到旧 receipt」在当前快照为 **0 份**：凡含紧凑行的 180 份其最后一条恰为紧凑行；而「先紧凑后带空格取到旧值」的合成场景与变异探针均复现了非空错值）。
- **变异探针（临时把库文件换回旧 lookup，不碰仓内文件）**：合成三行账本（紧凑 `OLD_REC` → 带空格 `NEW_SPACED_REC`）：
  - `docs/mixed.md` 旧 lookup 返回 `OLD_REC`（期望 `NEW_SPACED_REC`，错取旧值）；
  - `docs/only-spaced.md` 旧 lookup 返回空（期望 `ONLY_SPACED_REC`，漏查）。
  两例在新 lookup 下均返回期望新值，证明新测试对旧缺陷敏感（非 vacuous pass）。
- **修后全量核对（真实账本、L2 入库副本）**：单次 bash 进程 source `.swarm-yuan/hooks/spec-first-lib.sh` 循环调用 `spf_receipt_lookup` 471 次，stdout 逐行收集与 Node `JSON.parse` 真值比对：
  - 471/471 返回非空 **40 位 sha1**（`^[0-9a-f]{40}$` 全匹配）；
  - 与真值不一致数 = **0**；
  - 循环耗时约 5.0 秒（vitest 进程内三次实测该用例分别为 6.36s、6.35s、7.15s，均低于项目 `testTimeout=30000` 与本批 15 秒全量预算）；
  - 核对全程只读账本，账本仍为 **1002 行**（`merge-invariants` 输出 `receipts: pass — 1002 rows` 交叉印证未被测试追加污染）。
- **`spf_receipt_check` 下游消费核对（临时 git 仓，`main` 提交 spec 后切 `feat`）**：
  - 账本写入带空格行 `{ "spec": "docs/specs/a.md", "receipt": "<h>" }`：正文未改时 `spf_receipt_check` 输出空（`""`）且账本保持 1 行（无误判首绑）；改写正文后输出 `drift:<h>`（旧逻辑因 `_prev` 为空会输出 `bound` 并重写账本）。
  - `SPEC_REBIND=1` 重绑后以紧凑 JSON 追加新行到带空格行之后，lookup 返回新哈希，再次 check 通过（混排追加场景闭环）。

### 4.2 测试与静态检查命令读数

| 命令 | 结果 | 退出码 |
|---|---|---|
| `npx vitest run custom/__tests__/spec-receipt-lookup.test.ts custom/__tests__/l2-kit-parity.test.ts` | 2 个文件 **18 passed**（`spec-receipt-lookup` 5 例、`l2-kit-parity` 13 例） | 0 |
| `SECURITY_TOOL=builtin bash skills/swarm-yuan/tests/test-r101-spec-first-universal.sh` | `test-r101-spec-first-universal: PASS`（原有 1–5 段与新增 6a–6i 全部 ✓） | 0 |
| 默认环境直跑 `bash skills/swarm-yuan/tests/test-r101-spec-first-universal.sh`（不带 `SECURITY_TOOL`） | 3d 段 `precheck.sh --all` 内部的 `semgrep --config auto` 联网从 semgrep.dev 拉取云端规则集在本机网络下两次阻塞超过 3–5 分钟（已按 PID 精确终止本任务自身子进程，未碰其他会话进程）；`SECURITY_TOOL=builtin` 是 `assets/gates/security/security.sh:5-9` 的官方工具链开关，仅跳过联网 semgrep 走内置词法扫描，与 spec-first 判定无关。默认直跑第一次在改前/初次编辑后曾跑通 3d 并到达 6a–6h（当时仅 6i 因测试脚本漏 `mkdir .swarm-yuan` 夹具失败，补 `mkdir` 后绿） | 默认直跑受外部网络阻塞未完成（如实申报） |
| `bash skills/swarm-yuan/tests/test-r128-spec-first.sh` | `test-r128-spec-first: PASS` | 0 |
| `bash skills/swarm-yuan/tests/test-registry.sh` | `test-registry: 16 ok / 0 fail`（`--check`、三组变异必红、counts、离线清单与注册表对账及变异全过；未因 D2 半途修改 `integrity-guard.sh` 而受影响） | 0 |
| `node scripts/governance-lint.mjs --budget` | `governance-lint: 0 problem(s), 44 warning(s)`（44 条 WARN 全是存量 `decisions.jsonl` legacy 字段提示，未新增问题） | 0 |
| `bash skills/swarm-yuan/scripts/build-compendium.sh --check` | `✓ 汇编六卷与正本逐字节一致` | 0 |
| `node scripts/verify-release-manifest.mjs` | `✓ release:check — 四模块对账全绿（... yuan-skill=v2.107.12 ...）` | 0 |
| `node scripts/merge-invariants.mjs --check` | `merge-invariants: pass`（release-manifest / l2-parity / receipts 等 pass；qgate-health 因 dist 未建 skip） | 0 |
| `npx vitest run scripts/__tests__/verify-release-manifest.test.ts` | `Test Files 1 passed (1)`，`Tests 33 passed (33)`（含「真实仓态全绿 exit 0」） | 0 |

## 五、移交主会话的收口事项

1. **培训手册投影块需在集成后统一重生成**：`npm run release:check` 前置的 `npm run docs:check` 会比对 `docs/manuals/aistudio-training-and-user-guide.md` 内 `docs-projection` 标记块，其中 `:1610` 目前仍是由 `RELEASE-MANIFEST.json` 投影的 `yuan-skill v2.107.11`。该文件不在本子包写入白名单内，且投影块同时含实时路由与特性开关状态（多子包并行改动期间抢跑会混入其他子包半途态），故本子包未改。请主会话在全部子包落地后统一执行 `npm run docs:sync`，再跑 `npm run docs:check` 与 `npm run release:check`。
2. **D2 与合并回归复跑**：D2 完成 `integrity-guard.sh` 与 `test-integrity-guard.sh` 后，主会话复跑 `test-integrity-guard.sh`、`test-registry.sh`（本次已绿，防后续变动）及合并档回归（走 `npm run regress -- --scope merge` 整机单飞锁入口）。合并提交落 L2 钩子时会按 `SPEC_RECEIPT_ENFORCE` 对本规格新写紧凑行收据（`.swarm-yuan/spec-receipts.jsonl` 追加行数增长属预期；新 vitest 守门断言动态全部唯一 spec，已兼容 471 份以上的账本增长）。
