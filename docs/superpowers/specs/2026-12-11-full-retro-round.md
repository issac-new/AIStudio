# AIStudio 全面复盘批（2026-12-11）：断链可见化、守门实数、证据三态与缺陷模式落地

## 变更

本轮是 /goal 全量轮的复盘段：对摸底与调研核证定谳的「成立待修」清单逐项落地。共八件：

1. **runtime-doctor 375 残检摘除**（`scripts/runtime/runtime-doctor.mjs`）：补丁 375 已于 2026-12-09 退役（P-1 裁决），本脚本第 4 项硬检查仍引用 `patches/375-*.patch`，`npm run runtime:doctor` 恒红（rc=1）。摘除该检查体与其专用常量/导入，头注释记退役说明；纯函数导出（extractNewFileContent/seriesListsPatch 等）保留——`custom/server/runtime/__tests__/base-runtimes.test.ts:18` 仍消费，且一致性对账职责已由该测试对 `.archived-patches/2026-12-09-agent-v1000/` 存量承担。
2. **DESIGN.md 机制预算叙述行滞后订正**（`docs/DESIGN.md:1519`）：patches 513／513→514／514（834 随 L044 接续轮入册）、zcodePatches 17／17→19／19（019/020 随 zcode 4.2.0 同步批入册）；`config/mechanism-budget.json` 本就已是 514/19，只有叙述行滞后。行数保持（白皮书锚点不受扰）。
3. **gstack tag_regex 修正**（`skills/swarm-yuan/assets/registry/runtimes.tsv:14`）：`^v?[0-9]+\.[0-9]+\.[0-9]+$`→`^v?[0-9]+(\.[0-9]+){2,3}$`。R158 记档 4 收口：四段版本号 v1.109.3.0 对旧三段 regex 恒失配，探针 git 通道连续四轮（R154/R155/R157/R158）回空的根因。`skills/swarm-yuan/CHANGELOG.md` v2.107.4 条目补「复盘批补遗」。
4. **semantica 桥断链修复**（P185-③，`custom/server/decisiongraph/semantica-client.ts`）：旧实现单探 `~/.hermes/hermes-agent/venv`，agent v1.0.0 换血后该路径不存在，`semanticaPython()` 恒 null 且无日志，9 个调用方静默降级，决策图谱自 2026-10-12 零写入。改为：`semanticaPythonIn(bases)` 探测链（每基座依序 venv→venv.py311→mcp-installs/semantica/.venv，POSIX/Windows 双布局）×`probeBaseHomes()` 双基座（HERMES_HOME 优先＋根 `~/.hermes` 兜底——venv.py311 是机器级共享基建不随 profile 迁移）；探测链全空一次性 WARN（`warnPythonMissing`，进程级一次）后降级；`kgStatus()` 增 `evidenceStatus/reasonCode`（`BRIDGE_REASONS` 白名单 ok/bridge_python_missing/bridge_unavailable/kg_absent）；`HERMES_DECISION_GRAPH=0` 显式关闭不告警（deliberate opt-out 与故障区分）。测试缝 `setProbeBasesForTests` 与 `setBridgeRunnerForTests` 同族。
5. **P174 证据三态落地**（obs-signals/eval fail-soft 面，纯增量不引新机制）：新增 `custom/server/lib/evidence.ts`（`EvidenceStatus` 三态共享类型）；`context-reads.ts` 增 `CONTEXT_READS_REASONS` 五码白名单＋`evidenceStatus/reasonCode` 字段，账本缺席→not_collected/ledger_missing、不可读→not_collected/ledger_unreadable、可读零事件→measured_zero/empty_window、全坏行→not_collected/all_rows_bad（`skipped` 传参判据）；`signals.ts` 增 `OBS_SIGNALS_REASONS` 四码＋`buildObsSignals` 的 `evidence` 覆盖参数（采集层传入）；`collect.ts` 的 `TraceRowsResult` 增三态字段（目录缺席/不可读在采集层即判）；`eval/types.ts` 的 `reason?: string` 收紧为 `EVAL_EXECUTION_REASONS` 五码闭集（与 execution-evidence 产出一一对应）。
6. **P180 defensive-patterns 落地**（分发面连锁全链）：新建 `skills/swarm-yuan/references/defensive-patterns.md`（pi-harness e10c475fd/ERNDL-1588 路径包含性检查缺陷模式蒸馏：按分量判断＋守卫合一＋负测试三纪律）；`references.tsv`/`dist.tsv` 各登记一行；`generate-skill.sh` 的 UNIVERSAL_FILES 生成块经 `registry-render.sh --dist` 重生成；`facts.conf` 三键进位（FACT_REFERENCES 63→64、FACT_UNIVERSAL_FILES 113→114、FACT_ARTIFACT_BYTES_BUDGET 628736→632832 第 39 次逐例登记，实测 628994B 超 258B，理由链 `docs/budget-exception-ledger.md`）；`registry-render.sh` 两处棘轮（references 64、dist 114）；`facts.generated.conf`/`design-compendium-full.md` 重生成；测试消费面四处（test-registry/test-inspection-ledger/test-ops-readonly-guard/test-doc-numbers）与手册一处（developer-guide 分发面正本行）。
7. **守门测试新增两文件**：`custom/server/obssignals/__tests__/evidence-tri-state.test.ts`（11 用例：四态分列断言＋两白名单变异探针＋eval trace_missing 双断言）与 `custom/server/decisiongraph/__tests__/semantica-python-probe.test.ts`（9 用例：三布局命中＋多基座回退＋probeBaseHomes 兜底去重＋WARN 一次性＋kgStatus 三态与白名单）。
8. **吸收总账对账**：P174/P180 处置 记档待定→吸收（记落地锚点）；P185 记 ③ 已收口（①② 维持门内）。

## 决策记录

- **D1 semantica 修法＝可见降级（B）＋探测链恢复通路（A-lite）一卡出，完整重开（C）不做**：P185 升级门三重开条件仅 ③ 可由本批完成，①（独立 clone+venv 消 pillow 红线）②（等 0.8.1+）未满足且门裁决维持停，现在重开＝绕门。探测链以链形态落地而非硬编码单路径，①日后落地只需改链末项或设 `SEMANTICA_PYTHON`（恒为首选逃生门）。根 `~/.hermes` 兜底的依据：本机实测 HERMES_HOME 指向 profile 基座时全空，而根基座 `/Users/cuishi/.hermes/hermes-agent/venv.py311/bin/python` `import semantica` OK（2026-12-11 实测）。
- **D2 P174 落地边界＝纯增量字段＋既有面，白名单只收真实产出值域**：台账明文「不引新机制」；白名单形态照 `notify/run-outcome.ts` 的 `as const`＋守卫函数先例，不引 zod（custom/server 零依赖先例）。`CONTEXT_READS_REASONS` 不收调研建议中的 config_parse_failed——分层表解析失败不改变证据态（采集照常走默认表），该事实留在 notes；白名单成员必须可产出，不设死枚举位。eval 面本轮只做类型收紧（五码闭集），运行时判据已满足 P174 前半不动。
- **D3 P180 落地走全额分发面连锁，预算走逐例登记**：原定落点文件不存在是 L045 已定谳事实，新建档即触发 references.tsv/UNIVERSAL_FILES/预算三键连锁；按预算恒等式（新增须等额删除或逐例登记）走第 39 次登记（+4KiB 余量形态沿决策 38 决定二）。不新增技能版本轮：v2.107.4 未发布，registry/references 变更随版并入（同 D5）。
- **D4 runtime-doctor 摘检查而非改写**：retired 补丁的完整性对账已在测试面对存量归档承担；CLI 硬检查对已退役面做「存在/series/manifest 一致/可应用」四连检属职责错位，摘除并在头注释留退役说明与对账去向。
- **D5 gstack regex 随本批收口**：R158 记档「随下轮一并处置」，本轮复盘批即其「下轮」；v2.107.4 未发布随版并入，不新增版本轮（先例 v2.107.1 修订号进位口径的反向运用：同版补遗）。

## 验证

- `npm run runtime:doctor`：3 过 / 0 败（修复前 rc=1 必红）。
- `bash skills/swarm-yuan/scripts/registry-render.sh --check`：✓（棘轮 references 64、dist 114、facts.generated 与注册表一致）。
- 技能四测：test-registry 13 ok/0 fail；test-inspection-ledger 70/0（含 mark-active 预算关——第 39 次登记前该关红：628994B>628736B 超 258B，登记后过）；test-ops-readonly-guard 89/0；test-doc-numbers 257 项断言 0 失败。
- gstack 探针实测（2026-12-11，`git ls-remote --tags`）：旧 regex 0 命中、新 regex 33 命中、首个命中＝登记基线 v1.109.3.0。
- 本机活体：`~/.hermes/hermes-agent/venv.py311/bin/python -c "import semantica"` OK（symlink→legacy/venv.py311）；profile 基座（HERMES_HOME=$HOME/.hermes/profiles/orchestrator）下探测链全空——根兜底必要性实证。
- 新增守门 20 用例＋相邻回归面（context-reads/signals/collect/decisiongraph/eval-evidence-binding）共 7 文件 76 测试全绿；`typecheck:harness` exit 0。
- 变异探针自检：三态判据塌缩（缺席也算实测零）、reasonCode 放宽为自由 string、探测链退回单路径旧实现——三形态分别由 evidence-tri-state 与 semantica-python-probe 的断言拦下（测试头注释声明变异面）。
- 合并档回归第一轮 15/16，vitest 面 4 红定谳为本批消费面漏改（非回归缺陷）：研发指南分组表缺 defensive-patterns 行（逐行对账测试要求登记表全覆盖）、随发档数句与 references.tsv distributed 列推导（standard 36＋lite 2＋compliance 7＝45）不符、operations-reference 的 runtime-doctor 段仍写 375 四连检且行号锚超出 161 行新树。三处修复后复跑 interactive-training/mutation-probe/guide 三面 68 测试全绿（提交 725d905）。
- 合并档回归第二轮（725d905 树）：16/16 全绿（EXIT=0，零失败面），读数记本节。

## 设计文档影响

DESIGN_SYNC: touched — `docs/DESIGN.md` §机制预算叙述行（:1519）滞后值订正（514/514、19/19，随批标注复盘批来源），行数保持。无其他设计正本触及：P174/P180 落点均为既有 fail-soft 面的增量字段与技能分发面，机制预算台账（config/mechanism-budget.json）无新增机制。
