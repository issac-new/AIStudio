<!-- 本文件为 2026-11-30 独立审查子代理（干净上下文冷读）的审查记录原文，由主会话按其输出落盘；审查对象=规格 2026-11-28-sim-guard-rsi-absorption（合并 48993ca95）。 -->

# 独立审查记录：规格 2026-11-28-sim-guard-rsi-absorption

评审上下文：fresh（无此前会话历史，仅按任务书白名单输入审查）。审查范围：`git diff 56e3fe32e^ a7ac89286` 的净变化；被审文件在工作树中无未提交改动，且自 a7ac89286 之后未被后续提交触碰（`git diff --stat a7ac89286 HEAD -- <被审路径>` 为空）。

## S1 全局审视

这批改动解决一个问题：改进环路的「假设」此前不可证伪、起草器看不到逐题成败、审阅结论缺逐题读数、经验条目不带评估条件。落在五层：服务端数据与接口（`types.ts`/`evidence.ts`/`service.ts`/`service-shared.ts`/`controller.ts`）、审阅结论（`loop-review.ts`）、客户端展示（`api/workbench.ts`/`improve-i18n.ts`/`harness-improve-panel.ts`/`HarnessImprovePanel.vue`）、走查脚本（`governance-rsi-walkthrough.mjs`）、设计正本与规格（`docs/DESIGN.md` §4.8、spec 本体）。

各层自洽性：规格声明的 A–E 五项在代码中均能定位到对应实现；DESIGN.md:1557-1566 的六句新表述与代码行为逐句对得上（逐句核对见 S3）；客户端请求体、服务端校验、探针落账、审阅结论、面板渲染五处的字段名与口径一致。一处任务书层面的偏差：任务书给的预测接口测试路径（`custom/server/harness/workbench/__tests__/workbench-prediction-api.test.ts`）不存在，实际在 `custom/client/governance/__tests__/workbench-prediction-api.test.ts`，与规格「验证」一节自述的位置一致。

读过的文件：协议与方法清单 2 份；规格 1 份；`docs/DESIGN.md` 1515-1574 行；服务端 6 个源码文件（evidence.ts 与 loop-review.ts 全文，service.ts/service-shared.ts/controller.ts/types.ts 的相关区段与全部改动 hunks）；客户端 4 个文件（改动 hunks + 面板 ts 205-304 行、submit 函数上下文、.vue 408-467 行）；走查脚本改动 hunks；4 个测试文件（sim-guard-absorption 全文 547 行、其余 3 个的改动 hunks/全文）。另按引用最小片段读了 `loop-joint-evidence.ts:250-266`（evaluatorDiff）与 `loop-report.ts:496-522`（reviewAssessment 调用点）。

## S2 理解度

结论：可复述。

(a) 提交时写预测记录的字段：`taskIds`（trim、去空串、去重后的题号数组，须在基线评测集内）、`note`（trim 后 ≤500 字）、`actor`（服务端 `actorOf` 覆盖，客户端传入的被忽略）、`at`（提交时刻）。写入点只有 `service.ts:714-715` 与 `777-782`，存于 `Proposal.prediction`（`types.ts:467`）。

(b) 逐题核对的分组：唯一口径是「每题首样本（sampleIdx=1）过没过」(`evidence.ts:78-88`)。遍历候选运行的每题：基线没过且候选过 → 在预测中记 `hit`、不在预测中记 `unexpected`；基线没过且候选也没过且在预测中 → `missed`；基线本来就过、或基线没跑该题 → 不进任何一组（`evidence.ts:170-176`）。三组互不重叠由构造保证（每题只走一个分支）。

(c) 「弄坏／仍没解决」两张清单：记录探测时 `failureClustersOf` 多接基线运行，逐题判候选失败题——基线过记 `hurtCount`、基线也没过记 `unresolvedCount`、基线没跑两边都不算（`evidence.ts:104-123`）；起草时按根因跨探测累加（`service.ts:529-534`）。本批之前的旧探测没有这两个数：没弄坏过的按「全是没解决」计入；弄坏过的、或没有逐题对比的，分不出来就不进清单，次数与失败根因总数写进提示词（`service.ts:522-528`、`611-613`）。

(d) 审阅结论逐题读数：对比题数 n=`caseFlips.compared`、修好=`fixed.length`、弄坏=`broken.length`；平均提升＝（修好−弄坏）÷n，新伤害＝弄坏÷n（`loop-review.ts:38-41`）。预测核对行另算：预计＝`prediction.taskIds.length`、命中、没修到、没预计到却修好、没法核对＝预计−命中−没修到（`loop-review.ts:46-54`）。n=0 不可达——`caseFlipsOf` 在 `compared===0` 时返回 null（`evidence.ts:146`），无除零。

(e) 经验带评估来源的条件：晋级时人提供了完整 reflection（cue/lesson/evidence 均非空）才生成经验条目；此时从选中候选的已记录探针复制 `evidence.evaluator`，但探针指纹三项（setHash/setRevision/judge）全空则不带（`service.ts:1246-1264`、`741-744`）。

## 测试实跑结果

| 测试文件 | 通过 | 失败 | 耗时 | 备注 |
|---|---|---|---|---|
| `custom/server/harness/workbench/__tests__/sim-guard-absorption.test.ts` | 27 | 0 | 4.73s | 与规格自述 27 例一致 |
| `custom/server/harness/workbench/__tests__/workbench-http.test.ts` | 37 | 0 | 4.60s | |
| `custom/client/governance/__tests__/workbench-prediction-api.test.ts` | 2 | 0 | 0.50s | 任务书给的路径不存在，按实际路径跑 |
| `custom/client/ia2/__tests__/harness-improve-panel.test.ts` | 40 | 0 | 3.21s | |

四次运行均为断言级通过，无环境性失败。

## S3 设计批判 — findings 表

无 must-fix。

| # | 严重度 | file:line | 证据（读到的内容） | 为什么是问题 | 建议修复 | 不修的后果 |
|---|---|---|---|---|---|---|
| 1 | should-fix | `custom/server/harness/workbench/service.ts:340-345`（对照 `:762-770`） | `attachBaseline` 允许 `draft`/`submitted` 状态换基线，无条件执行 `p.baselineRunId = metrics.evalRunId; p.baseline = {...}`，不校验新基线的评测集；而预测题号的集合校验只发生在 `normalizePrediction`（提交瞬间） | 预测在提交时锁定后，仍可经 `/baseline` 端点把基线换成另一份评测集的运行。此后预测题号可能不在新基线集合里，规格 D2「题号必须在提案基线所用的评测集里」这一不变量只在提交瞬间成立 | `attachBaseline` 在 `p.prediction` 存在时校验：新基线集合与预测题号不符即 400（预测不可改，所以只能拒绝换基线，不能放行） | 不崩、不显示错数：`predictionOutcomeOf` 对新基线缺跑的题静默跳过（`evidence.ts:173`），审阅结论以「另 N 题没法核对」披露（`loop-review.ts:48,53`）。但预测事实上被架空，且无任何测试覆盖「提交后换基线」这条路径 |
| 2 | nice-to-have | `custom/server/harness/workbench/service.ts:531`（对照 `custom/server/harness/workbench/evidence.ts:113-115`） | 旧探测回退路径 `const gap = c.unresolvedCount ?? c.count`：旧记录没有两数、`flips.broken.length === 0` 时把聚类全部计数计入「仍没解决」；而新取数路径对「基线没跑过的题」hurt/gap 都不算 | 同一份数据形态（候选失败、基线缺跑该题、无弄坏），新探测不进任何清单、旧探测进「没解决」，两条路径口径不一；规格 55 行「失败题全是没解决」的表述在基线缺跑时不严格成立 | 回退路径用现有字段无法剔除基线缺题（旧记录没有逐题基线信息），可接受现状但在规格 D11 补一句口径说明，或在提示词注明旧记录计数含基线缺跑题 | 起草提示词里「仍没解决」计数对旧探测偏高；只影响提示词，不进任何门禁 |
| 3 | nice-to-have | `custom/client/ia2/views/gov/harness-improve-panel.ts:299` | `if (e.setHash != null) parts.push(试卷…版本…)`：只有 setHash 非空才显示版本；setHash 为空而 setRevision 有值时，该行只显示「裁判未记录」 | 服务端 `hasFingerprint`（`service.ts:743`）把 setRevision 算作独立指纹项（此时经验确实带上了指纹），客户端却把这个真值丢掉不显示，两处口径不齐 | setHash 为空而 setRevision 非空时也显示「版本 N」 | 该数据形态下面板少显示一个真实指纹项；不显示错信息 |
| 4 | nice-to-have | `custom/server/harness/workbench/service.ts:733`（对照 `docs/DESIGN.md:1565-1566`） | `if (diff.changed.length > 0) return ［条件已变…］` 早退，不再列出 `diff.unknown` 里的项目；DESIGN.md 写「只说真比过的项目——相同、哪一项已变、哪一项没有指纹没法比」 | 「有项目已变且有项目缺指纹」的组合情形下，标注只说已变、不提没法比项；DESIGN.md 的三分枚举暗示组合情形也应说出没法比项（规格验收判据第 90 行字面允许现状，两处文档口径有张力） | 已变时在标注后附「；某项没有指纹、没法比」，或在 DESIGN.md 明确组合情形只标已变 | 组合情形下起草提示词少一条信息；无错误信息 |
| 5 | nice-to-have | `custom/server/harness/workbench/types.ts:519`（对照 `:217`、`custom/client/governance/api/workbench.ts:106`） | `Experience.evaluator` 内联重复了 `ProbeMetrics['evaluator']`（types.ts:217）的形状，客户端 `EvaluatorFingerprintDto` 是第三处同形定义 | 同一形状三处定义，改一处忘改其余两处时类型层不报警（与仓规「单一事实源」有距离；属既有写法的延续，非本批新造） | 服务端改为 `evaluator?: ProbeMetrics['evaluator']`；客户端 DTO 保留（跨进程边界本就需独立声明） | 形状漂移时靠测试与运行时才发现 |

补充说明（规格声明 vs 实现的一致性核对，均无 finding）：规格 A–E 声明逐条在代码中落实，包括「格式不对返回 400 不悄悄丢掉」（`service.ts:753-759`）、「空数组算没有预测」（`:761`）、「再提交 409 且原预测不变」（`:700`，测试 `sim-guard-absorption.test.ts:369-377`）、「指纹三项全空不带」（`service.ts:1250` + 测试 `:504-518`）、「逐题读数不改置信档与晋级判定」（`loop-review.ts:175-183`，测试 `:422-431` 对 ok/blockers/warnings/lexOrder/confidence 逐项相等断言）、「提示词不出现题号」（测试 `:446` 对全部 8 个题号逐一断言不出现）。

## S4 实现就绪

- 遗留标记：被审 11 个文件中无 TODO/FIXME/HACK/待接线（已 grep 核对）。
- 疑似死代码一处：`service.ts:722` 的 `EVALUATOR_FIELD_ZH.evaluator`（'评估条件'）在 `evaluatorTag` 路径不可达——`unknown` 含 'evaluator' 仅当一侧整体为 null，此时 `diff.compared=false` 早已返回空串（`service.ts:732`）。属防御性保留，不阻塞。
- 风格不一致一处（测试内）：`custom/client/ia2/__tests__/harness-improve-panel.test.ts:913` 的注释「英文模式下预测核对那一行不带单位」挂在 912 行「经验库的评估来源」用例头上，实际描述的是 932 行的英文用例，注释错位。
- 其余与既有风格一致：fail-soft（取不到运行返回 null 不猜数）、中文注释只写约束与来源、`data-testid` 命名、i18n 中英成对（`improve-i18n.ts:657-671` 与 `:999-1013`）。
- 无未接线：新字段从服务端产出（`service-shared.ts:292`）→ DTO（`api/workbench.ts`）→ 面板渲染（`.vue:262,310,440-445,797`）链路完整；走查脚本对每一行都有对应断言（`governance-rsi-walkthrough.mjs:511-535,609-612`）。

## 读代码推演

构造输入：基线 5 题首样本 t1=过、t2=不过、t3=不过、t4=过、t5=不过；候选 5 题 t1=过、t2=过、t3=过、t4=不过、t5=不过；提交时预测 `taskIds=['t2','t3']`（预计修好 A/B 两题）。手工推算：

- `caseFlipsOf`：t1 都过、 t2/t3 修好、 t4 弄坏、 t5 都没过 → `{compared:5, fixed:[t2,t3], broken:[t4], bothPassed:1, bothFailed:1}`。
- `predictionOutcomeOf`：遍历候选——t1 基线过跳过；t2 基线不过候选过且在预测 → hit=[t2]；t3 → hit=[t2,t3]；t4 基线过跳过；t5 候选不过且不在预测 → 不入组。结果 `{hit:[t2,t3], missed:[], unexpected:[]}`。
- `perTaskReadings`：逐题行「逐题对比 5 题（只看首样本）：修好 2 题，弄坏 1 题；平均提升 20.0 个百分点，新伤害 20.0 个百分点」（(2−1)/5=0.2、1/5=0.2），broken>0 → 进限制；预测行 预计 2−命中 2−没修到 0−没法核对 0 → 全按预测 → 进支撑「预测核对：预计修好 2 题，命中 2 题」。
- `failureClustersOf`（设 t4/t5 同根因 result_defect）：`{count:2, hurtCount:1, unresolvedCount:1}`；hurt 总数 1=broken.length、unresolved 总数 1=bothFailed，与测试 `sim-guard-absorption.test.ts:247-252` 的同口径断言同形。
- 变体一：预测改为 `['t2','t5']` → t5 仍不过 → missed=[t5]，预测行进限制「预计修好 2 题，命中 1 题，没修到 1 题」。
- 变体二：预测 `['t2','t3']` 但候选缺 t3 首样本 → hit=[t2]，unverified=2−1−0=1 → 进限制并带「另 1 题没法核对」，与 `loop-review.ts:48,53` 一致。

手工推算与代码逐分支核对一致，与既有测试期望（`sim-guard-absorption.test.ts:383-384,404-405` 的 7 题版同构）同形。

## 残余风险

- finding 1（提交后换基线）只经代码推演确认，未实际发请求复现；该路径无任何测试。
- `attemptPassed`（`eval/aggregate`）未读，逐题口径的正确性建立在「它与既有逐题对比同源」上——三处消费方确实都经 `firstSamplePassOf` 单点调用（`evidence.ts:101,133-134,163-164`），但 `attemptPassed` 本身与 `attempt.passed` 是否可能分歧未核实（见附录）。
- 走查脚本未实跑（需隔离后端与浏览器）；其断言与面板 testid 已逐条静态对得上。
- 新增测试文件在 `config/regression-matrix.json` 的登记未核对（不在允许读取清单内）；规格验证段称合并档 15 面全过，间接表明登记无碍。
- 变异探针结果（规格自述 34 个全判红）未独立复跑。
- `currentChampionOf`、晋级门本体（`loop-report.ts` 除调用点外）未读，「逐题读数不进晋级判定」的结论依据是 `loop-report.ts:508-517` 调用点与测试 422-431 的逐项相等断言。

## 附录：未证实疑点

1. 评测集 `tasks` 若含重复题号，`failureClustersOf` 按 `set.tasks` 迭代会重复计数（`evidence.ts:105`），`firstSamplePassOf` 的 tasks Map 会后者覆盖前者（`:81`）。未证实：`eval/store` 的 `createSet` 是否拒绝重复题号（该文件不在允许读取范围）。
2. `readRegressionEvidence` 用 `attempt.passed`（`evidence.ts:230`）而三处逐题比较用 `attemptPassed(task, attempt)`（`:85`），两份「过没过」定义并存。未证实：两者是否可能分歧（`attemptPassed` 实现未读；回归证据不在规格声明的「三处用单一定义」范围内，故不算规格违背）。
3. 起草器取冠军探针用 `find` 取首个匹配（`service.ts:493`），若同一冠军变体有多个已记录探针，参照指纹可能取自较早一次。未证实：业务上是否允许同变体多次记录探测（`recordProbe` 未见禁止重录）；该写法与既有调用点（`loop-review.ts:96`、`service.ts:1247`）同形，属既有模式。

## 未运行项

- 走查脚本 `governance-rsi-walkthrough.mjs` 未实跑（需 `--isolated` 后端与浏览器通道，只读审查不启动服务）。
- 未做变异测试、未复跑规格自述的 34 个变异探针。
- 未读 `eval/store`、`eval/aggregate`、`loop-joint-evidence.ts` 全文、`loop-report.ts` 门逻辑全文、`config/regression-matrix.json`（均不在允许读取清单或超出必要范围）。
- 未核对 `.swarm-yuan/spec-receipts.jsonl` 收据与总账改号（任务书明确禁读台账类文档）。

总体结论（按语言契约在 S1–S4 完成后给出）：四个测试文件实跑全过（106 例），规格声明与实现逐条对得上，无 must-fix；一条 should-fix（预测锁定后仍可换基线，finding 1）建议在下批处理，四条 nice-to-have 可择期。残余风险与未运行项如上所列，不因测试全绿而免除。