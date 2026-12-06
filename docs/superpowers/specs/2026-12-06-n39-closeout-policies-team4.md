# 2026-12-06 N39 收口小批：Kuna 1.1015、团队包 team.4、两条政策落账与复发读数定调度

写给谁看：本仓 AI 会话、发版执行者与后续接手者，用来判断四件小改动各自改了什么、凭什么这样定、怎么验证，以及发版前要多做哪一步。

主旨：读完本规格，发版执行者应当知道发版前必须先有一次 7 天内的复发读数，否则发布证据脚本会拦下预检；接手者应当能在 Kuna 1.1015 或团队包 team.4 出问题时按「回滚怎么做」一节原路退回。

三项决定性发现，其余细节各节自述：

1. 团队版本不止 `team/` 下的版本文件。发布清单的 agent-teams 版本必须等于 `team/VERSION` 首行，两个守门测试又把手册与说明里的当前值语句钉在发布清单上。团队版本一进位，这些语句必须同批跟着改，否则 `npm run release:check` 与全量回归当场红。
2. 复发账本已经 31 天没有新读数，发布证据脚本此前不读这本账，发版链对「复发报告一个月没跑」无感。本批把「最近读数不超过 7 天」做成发布证据的一项检查，并用一笔真实读数证明它拦得住。
3. 两条政策落账不需要新机制：改吸收总账表二的处置列即可，轮次小计不回写。

本批收口两条挂账：N39-4（复发报告机制没有调度）与 N39-5（Kuna 落后一版）。N39-1 至 N39-3 属宿主侧事项，本批不动。

## 变更

### Kuna 怎样从 1.1014 升到 1.1015，仓里记什么？

Kuna 是逆向引擎 REA 的反编译器，本机由包装脚本 `/Users/cuishi/lab/tools/rea-mcp-wrapper.sh` 第 4 行的 `REA_KUNA_COMMAND` 绑定。升级分机外三步与仓内两处。

机外三步，全部在本机工具目录，不入库：

1. 发布包落 `/Users/cuishi/lab/tools/kuna-v1.1015-macos-arm64.tar.gz`，实测 SHA256 与发布页给出的资产 digest 比对。
2. 解包到 `/Users/cuishi/lab/tools/kuna-v1.1015/`，目录布局与旧版相同（`kuna-v1.1015-macos-arm64/kuna`）。`kuna-v1.1014/` 目录原样保留。
3. 包装脚本先复制出同目录备份 `rea-mcp-wrapper.sh.bak.<时间戳>`，再只改第 4 行，指向新二进制。

仓内两处：

- `team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md` 的 §二-14：在「本机面机械比对第六次执行」条目后追加「本机面机械比对第七次执行（2026-12-06）」，只记 Kuna 一件。其余本机组件本批不重测，也不写新读数。
- `team/skills/devops/rea-reverse-engineering/SKILL.md`：Provider 矩阵的 Kuna 行、「Kuna 语义要点」的末句、`metadata.source` 的沿革注记改到 1.1015，并保留 1.997、1.1004、1.1014 的沿革；frontmatter 的 `version` 从 1.7.0 升到 1.7.1。

验收：新路径下 `kuna --version` 的读数含 1.1015；在包装脚本的等价环境里 `rea doctor` 除 ida 类条目外全部通过，kuna-installation 与 kuna-version 两项 healthy；`rea decompile` 对一个本机小二进制冒烟，产出 `evidence_format: 2`。

### 团队包哪些载体进位到 team.4，哪些记述不动？

团队包版本从 v0.23.6-team.3 进到 v0.23.6-team.4。逐处判定结果分三类。

现行载体，同批进位：

| 文件 | 位置（本批开始时） | 怎么改 |
|---|---|---|
| `team/VERSION` | 第 4 行 | 版本真源，改为 v0.23.6-team.4 |
| `team/version.json` | `version`、`extN`、`note` | 扩展序 3 改 4，`note` 改记四代沿革 |
| `team/README.md` | 第 15、17、63 行 | Current 行；新增本轮变化节，原 team.3 节改为历史节；distribution carries 句 |
| `team/README_zh.md` | 第 161、165、167 行 | 中文说明同上 |
| `RELEASE-MANIFEST.json` | `modules.agent-teams.version` | 改为 v0.23.6-team.4，`scripts/verify-release-manifest.mjs` 要求它等于 `team/VERSION` 首行 |
| `docs/manuals/aistudio-training-and-user-guide.md` | 投影块的模块版本行 | 由 `npm run docs:sync` 重生成，不手改 |
| `docs/manuals/aistudio-complete-training-manual.html` | 第 162、294 行 | 页首 meta 的 teams 值与总览图「组织控制」标签 |
| `custom/__tests__/aistudio-complete-training-manual.test.ts` | 第 82 行 | 版本事实表同步到 team.4 |
| `docs/manuals/aistudio-design-document-guide.md` | 第 184、235 行 | §3.1 当前值表的 agent teams 行；§4.5 第 1 句里的 teams 值 |
| `docs/manuals/aistudio-operations-reference.md` | 第 488 行 | 「四个模块分别为」句里的 agent-teams 值 |
| `docs/windows-x64-setup.md` | 第 8 行 | 当前版本表的 agent teams 行 |
| `scripts/offline-template/install/README-windows.md` | 第 3 行 | 「当前配套版本」行里的 teams 值 |

历史记述，保持不动：`RELEASE-NOTES.md` 第 3、9、15 行记的是 v1.0.26 发版批，那一批随包的就是 team.3；两个 README 里已发布资产的沿革（「1.0.26 带 v0.23.6-team.3」）与旧底座线上的 team.1 至 team.3；`docs/superpowers/specs/` 下的全部规格。

不在本批范围：整体包版本（`package.json`、`package-lock.json`、发布清单的 `fullPackage`、`RELEASE-NOTES.md`、各手册里的 1.0.26-overlay）与 yuan 技能版本，由发版批统一进位。数字总账 §C 的 teams 行同样留给发版批，理由见决策 D9。

两个 README 的「本轮变化」只写 team.4 相对 team.3 的实质变化：Kuna 行更新到 1.1015、技术组件台账补第七次执行、吸收总账两条政策的处置。其余随批合入的变化（安全更新技能）由主会话在合并时补写，本批只留一句「另见发版说明」。

验收：`npm run release:check` 退出码为 0，四模块对账输出里 agent-teams 的读数是 v0.23.6-team.4；`python3 -m pytest team/tests -q` 全部通过，通过数不少于改动前的基线。

### 两条政策怎样落账？

吸收总账 `team/shared/research/absorption-ledger.md` 表二的 P112、P115 两行，处置列从 `记档待定` 改为「不吸收」，事项栏各补一句带日期的裁决依据，注明「用户令全做后由执行会话裁定，可推翻」。行不删、不挪表，回看日照旧。

- P112（OpenExecutive 新依赖发布后冷却 5 天再升级）不吸收。依据：与用户 2026-12-06 明令「所有调研基线及运行时依赖都更新到最新版」直接相抵；防刚发布的恶意版本这一意图，由每轮更新轮既有的依赖审计与锁文件校验承担。
- P115（x402 多收款方拆分是否登记 EVENTS 并出 48 小时评估）不登记。依据：本仓未接入 x402，没有在役暴露面；EVENTS 的登记门槛是安全公告类；该功能差异已记入矩阵，接入 x402 时再按 P114 的触发条件评估。

L035 轮次行的裁决计数不改（决策 D4）。

验收：`npx vitest run custom/__tests__/absorption-ledger.test.ts` 全部通过。

### 发版前的复发读数由谁把关？

由发布证据脚本把关。`scripts/release-evidence.mjs` 是 `npm run release:preflight` 六段链里的第五段，本批给它加一项检查，不新增脚本，不新增 npm script。

- 新增常量 `RECURRENCE_MAX_AGE_DAYS = 7` 与纯函数 `latestRecurrenceTs`：读 `.swarm-yuan/recurrence.jsonl`，取全部合法行里 `ts` 的最大值。合法行指能解析成对象且 `ts` 能解析成时间的行。
- `buildEvidence` 多收一个入参 `recurrenceText`，多产出一个字段 `recurrence: { latestTs, ageDays, maxAgeDays }`，写进 `RELEASE-EVIDENCE.json`。最近读数距今超过 7 天、账本缺失、没有合法行，三种情况都记为问题，证据判为不通过。
- 陈旧与缺失两种问题行都写明修法：发版前跑 `node scripts/recurrence-report.mjs`，并把账本新增行带进发版回填提交。
- 退出码沿用脚本头部的约定：证据齐全退 0，缺失或陈旧退 1，环境错误退 2。账本存在但读取抛错按环境错误退 2。
- 守门测试 `scripts/__tests__/release-evidence.test.ts` 补三种情形：读数新鲜则通过、读数陈旧则失败且问题行含修法、账本缺失则失败；另补边界（7 天整算新鲜，多 1 毫秒算陈旧）与残行回退（末行写坏时取前一条合法行）。
- 文档在 `docs/manuals/aistudio-operations-reference.md` 的发版步骤里补一句：发版前须有一次复发读数（7 天内），由 release-evidence 把关。

发版步骤另有一处提到预检链：`docs/DESIGN.md` §5.5 写了「`npm run release:preflight` 是六段链」。该文件是整合正本，本批不触及（见「设计文档影响」），所以这句话补在运维参考里。

真实读数：在工作树里跑一次 `node scripts/recurrence-report.mjs`，账本新增行随本批提交，本批自己的预检因此能过。

验收：先只加测试不加实现，新用例转红；加实现后转绿；把常量临时改成很大的数，陈旧用例转红，改回后转绿。

### 回滚怎么做？

- Kuna：用备份文件覆盖包装脚本，或把第 4 行改回 `/Users/cuishi/lab/tools/kuna-v1.1014/kuna-v1.1014-macos-arm64/kuna`。旧目录没有动过。
- team.4：回退本批团队包进位那一笔提交，四个团队载体、发布清单与手册语句一起退回 team.3。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | P112 不吸收 | 与用户 2026-12-06 明令「所有调研基线及运行时依赖都更新到最新版」直接相抵；防刚发布的恶意版本这一意图，由每轮更新轮既有的依赖审计与锁文件校验承担 | 吸收并给更新轮加 5 天冷却（否决：冷却期与「更新到最新版」的明令冲突，用户令优先） |
| D2 | P115 不登记 EVENTS、不出 48 小时评估 | 本仓未接入 x402，没有在役暴露面；EVENTS 的登记门槛是安全公告类；功能差异已记入矩阵 | 登记并出评估（否决：为没有暴露面的功能差异破登记门槛，会稀释 EVENTS 的信号） |
| D3 | 两条都留在表二，只改处置列 | `custom/__tests__/absorption-ledger.test.ts` 的处置词表允许「不吸收」；先例是 P036 至 P040、P060 后改吸收与 P110 改等效印证，都留在原表改处置 | 删行或另立一轮（否决：删行丢审计轨迹；本批没有外来材料，不构成吸收轮） |
| D4 | L035 轮次行的裁决计数不回写 | 守门只钉五段计数的格式，不钉数值；先例是 L027 的 6 条后改吸收而 L027 计数未动，执行轮 L028 另记 6/0/0/0/0 | 把 L035 的 `记档待定` 段减 2、`不吸收` 段加 2（否决：那是轮次收口时的快照，且 37 条记档项并不等于表二 L035 的 14 行，按行数回推会算错） |
| D5 | 复发读数的调度定为「发版前必有读数，发布证据脚本把关」 | 读数的使用点是发版判断，把关点与使用点放在一起；机制预算约束不新增脚本与 npm script | 并入每晚巡检（否决：要新增调度点并另配验收，调度与使用脱节）；在预检链里加 npm script（否决：链内已有发布证据这一处失败出口，再加一个是重复机制）；按域退役并删账本（否决：退役条件「连续两轮下降」因没有读数无从判定，2026-12-06 的到期复核刚顺延到 2027-01-05） |
| D6 | 合法行只看 `ts` 能否解析成时间 | 字段齐全与否的单一事实源是 `config/governance-schema.json`，由 `scripts/governance-lint.mjs` 执行；发布证据只判新鲜度 | 在本脚本里重复校验 ts、category、count 三件（否决：同一份规则写两处，改一处漏一处） |
| D7 | 最近读数取全部合法行里 `ts` 的最大值 | 账本按行追加，末行可能是写了一半的残行 | 只读末行（否决：一次残写就会让新鲜账本被判成没有读数） |
| D8 | 账本读不动退 2，缺失、无合法行、陈旧退 1 | 脚本头部的退出码约定：0 齐全、1 缺失或陈旧、2 环境错误 | 缺失也退 2（否决：账本缺失是要靠跑一次报告来修的欠缺，不是环境坏了） |
| D9 | 数字总账 §C 的 teams 行本批不动；设计导读 §4.5 核对句随载体改到 team.4，并在该句后写明总账行待下次发版批对齐 | 任务口径：版本载体链与设计总账里的 teams 行随发版批统一进位，本批不触及整合正本；该核对句被 `custom/__tests__/version-current-values-guard.test.ts` 钉在发布清单上，不改则守门红 | 同批把总账 teams 行改到 team.4 并声明 `DESIGN_SYNC: touched`（不采用：超出本批授权；主会话若采纳，只需改总账表行一行并删去核对句后的说明） |
| D10 | 团队包进位面是三个版本载体加十二处当前值语句 | `scripts/verify-release-manifest.mjs` 要求清单版本等于 `team/VERSION` 首行与 `team/version.json`；`version-current-values-guard.test.ts` 与 `aistudio-complete-training-manual.test.ts` 把手册语句钉在清单上 | 只改 `team/` 下四件（否决：`npm run release:check` 与两个守门测试当场红，红面留到发版批才修等于把问题转嫁给下一次发版） |
| D11 | 整体包版本与 yuan 技能版本不动 | 任务口径：发版批统一进位；先例是 N38 批的 D17「进位却不出包会对不上已发布的包」 | 本批一并进到 1.0.27-overlay（否决：没有出包就没有这个版本的资产） |
| D12 | README 的「本轮变化」只写 team.4 相对 team.3 的实质变化，其余留一句「另见发版说明」 | 任务口径；安全更新技能由主会话在合并时补写，本批不臆造内容 | 替主会话预写（否决：内容尚未合入，写出来就是编造） |
| D13 | Kuna 包的记锚口径改为「发布页 digest 已核对」 | GitHub API 为 v1.1015 的每个资产给出 sha256 digest，macos-arm64 包的实测值与它一致；此前三次记「release body 无官方 checksum」是旧口径下的写法 | 沿用「只记本地实测锚」（否决：有官方 digest 可比而不比，等于放弃一次供应链核对） |
| D14 | Kuna 升级保留 `kuna-v1.1014/` 目录并先备份包装脚本 | 任务口径；回滚只差一行 | 删旧目录（否决：回滚要重新下载） |
| D15 | REA 技能版本号从 1.7.0 升到 1.7.1 | 任务口径「升一个 patch」；技能内容只动 Kuna 相关三处 | 升次版本（否决：没有新章节、没有新用法） |

## 任务卡七项

### 业务完成条件

四件事各自验收通过：Kuna 1.1015 在位且 doctor 与反编译冒烟读数合格；团队包读数为 v0.23.6-team.4 且 `npm run release:check` 退出码为 0；吸收总账守门测试全过；发布证据的新检查先红后绿并经变异探针验证，账本有一笔 7 天内的真实读数。

### 输入与来源

上游发布页 `Noelo-Lab/kuna` v1.1015；本机包装脚本第 4 行；吸收总账表二 P112、P115 两行；主会话给定的两条裁决文字与调度方案；守门测试 `custom/__tests__/absorption-ledger.test.ts`、`custom/__tests__/version-current-values-guard.test.ts`、`scripts/__tests__/release-evidence.test.ts`。

### 工作流边界

只改工作树 `/Users/cuishi/lab/AIStudio/.claude/worktrees/n39-closeout` 里的仓内文件，外加本机工具目录下的 Kuna 与包装脚本。不推送，不写宿主 `~/.hermes`，不动 `vendor/`，不改 `docs/superpowers/specs/2026-12-06-hermes-agent-local-port-and-team3.md`，不新增脚本与 npm script。

### 工具与副作用

`gh` 下载发布包并读 digest；`shasum`、`tar`、`lipo` 做校验与解包；`rea` 做 doctor 与反编译冒烟；`npm run docs:sync` 重写培训手册的投影块；`node scripts/recurrence-report.mjs` 向复发账本追加行并随批提交。包装脚本被改一行，留同目录备份。

### 结果与证据

读数逐条记在「验证」一节，每条带命令与结果。数字总账 teams 行的处置是留给主会话的一项裁决（决策 D9）。

### 异常与恢复

Kuna 冒烟不过：用备份覆盖包装脚本，旧目录未动。团队包进位后守门红：按「变更」一节的载体表逐处对照补齐，或回退那一笔提交。发布证据新检查在本工作树里因为缺 junit 与 basic-check 记录而整体判不通过，属预期，只看 `recurrence` 一项的读数。

### 验收反例

发布清单改成 team.4 而手册语句没跟，`version-current-values-guard.test.ts` 应当报出每一处旧值。复发账本停在上月，`node scripts/release-evidence.mjs --json` 应当输出含修法的陈旧行。把 `RECURRENCE_MAX_AGE_DAYS` 改成 365，陈旧用例应当转红。

## 验证

1. 发布页读数：`gh release view v1.1015 --repo Noelo-Lab/kuna --json assets,tagName,publishedAt` 返回 tagName v1.1015、publishedAt 2026-12-05T15:32:18Z，资产 `kuna-v1.1015-macos-arm64.tar.gz` 的 digest 为 `sha256:32759d29…0d8e16`、size 33204651；`gh api repos/Noelo-Lab/kuna/releases/latest` 返回 v1.1015，非预发布、非草稿。
2. 包校验：`shasum -a 256 /Users/cuishi/lab/tools/kuna-v1.1015-macos-arm64.tar.gz` 读数 `32759d29559fb80c2565134d904c91990a3538c238c399efe12a06e9ef0d8e16`，与发布页 digest 一致；文件 33204651 字节；包内四项为目录本身加 LICENSE、NOTICE、kuna。
3. 版本读数：新二进制 `--version` 的读数随批回填。
4. 环境诊断：包装脚本等价环境下 `rea doctor` 的读数随批回填。
5. 反编译冒烟：`rea decompile` 的读数随批回填。
6. 团队包基线：改动前 `python3 -m pytest team/tests -q` 的读数随批回填。
7. 团队包对账：`npm run release:check` 的退出码与四模块读数随批回填；改动后 `python3 -m pytest team/tests -q` 的读数随批回填。
8. 政策落账：`npx vitest run custom/__tests__/absorption-ledger.test.ts` 的读数随批回填。
9. 发布证据：新用例在加实现前后的读数、变异探针的读数随批回填。
10. 真实读数：`node scripts/recurrence-report.mjs` 的输出与账本新增行数，以及运行前后 `node scripts/release-evidence.mjs --json` 里 `recurrence` 一项的读数随批回填。
11. 版本守门：`custom/__tests__/version-current-values-guard.test.ts` 与 `custom/__tests__/aistudio-complete-training-manual.test.ts` 的读数随批回填。

## 设计文档影响

理由：本批不触及整合正本与数字总账。Kuna 是本机工具，仓内只记台账与技能文档；两条政策改的是吸收总账的处置列；复发读数检查落在发布证据脚本与运维参考，`docs/DESIGN.md` §5.5 对预检链的描述（六段链及其末段）没有变化，只是其中一段多判一本账；团队包进位涉及的版本载体链与设计总账里的 teams 行按任务口径随发版批统一进位，本批不动。设计导读 §4.5 核对句因被守门钉在发布清单上而随载体改写，句后已写明总账行待发版批对齐（决策 D9）。

DESIGN_SYNC: none
