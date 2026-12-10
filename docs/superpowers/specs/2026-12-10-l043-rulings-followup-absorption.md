# L043 两项裁决落地：验收报告拆开「不适用」与「未能核验」、未完成用例审计（2026-12-10）

吸收总账：L044。对象：AIStudio。深度：不适用（没有新材料，是 L043 的接续轮）。本规格决定两件事怎么落地：独立验收报告里「没能核验」今后怎么表达、能不能完成任务；测试文件里的未完成用例由谁拦。两件事都是 L043 记档后经用户 2026-12-10 裁决的默认行为变更（总账 P167、P164）。L043 的调研依据与裁决矩阵见 `docs/superpowers/specs/2026-12-10-formalgen-deepagent-absorption.md`。读者：写验收报告的审查者，维护看板完成门与测试守卫的开发者。

## 变更

### 1 两个缺口

1. **验收报告把「没法判」记成「不适用」，照样能完成任务。** `runtime/hermes_cli/acceptance_report.py` 的逐条判定只有 `pass`、`fail`、`na` 三种，模块说明写的是「`na` 同样要说明为什么无法判定」（第 25 行），`kanban_complete` 的工具说明教智能体写「note: required for fail/na」（`runtime/tools/kanban_tools_schemas.py:142-143`）。审查者核验不了某条验收条件时，照说明写 `na` 加一句理由，总体结论就能是 `pass`，卡片完成。对照来源是 Deep Agents 的评分中间件：确证不了的判据一律判未过，并写明缺什么证据（`middleware/rubric.py:156`）。
2. **被跳过、被独跑、没写完的测试用例没有机械审计。** 断言在位守卫明写「不计入：.skip 与 .todo 的用例」（`custom/__tests__/test-assertion-presence.test.ts:10`），`.only` 没有任何检查。2026-12-10 实测（基线 8db7254f7）：扫描面内 1411 个测试文件，`.only`、`.skip`、`.todo` 的直接写法 0 处。现状干净，但今后有人提交一个 `it.only` 或 `it.skip`，没有检查会红。

### 2 落地 A：验收报告新增「未能核验」判定

- `runtime/hermes_cli/acceptance_report.py`
  - 合法判定增加 `unverified`，含义是「这条验收条件适用，但没能核验」。
  - `unverified` 与 `fail`、`na` 一样必须写 `note`，内容是缺什么证据、怎样才能核验。
  - 总体结论一致性：有 `unverified` 项时 `verdict` 必须是 `changes_requested`，写成 `pass` 拦 `report_inconsistent`。完成路径（`require_pass=True`）照旧只接受 `pass`，带 `unverified` 项的报告落 `verdict_not_pass`。
  - `na` 的 `note` 过词表 `NA_UNVERIFIED_HINTS`：命中「无法判定」「无法验证」「未核验」「缺证据」「环境不具备」「cannot verify」这类说法即拒，拦截码 `na_is_unverified`，处理办法指向 `unverified`。确属不适用的，`note` 写「这条验收条件为何不适用于本次交付」。
- `runtime/tools/kanban_tools_schemas.py`：`kanban_complete` 的 `metadata.acceptance_report` 说明由三态改四态，写明四种判定各在什么时候用、核验不了不得写 `na`、有 `fail` 或 `unverified` 项不能完成。
- 补丁链：新增 `patches/834-agent-acceptance-report-unverified.patch`，排在 814 与 823 之后，内容是上述两个文件相对现行注入态的差量。回归的 Python 面导入序是 `vendor/hermes-agent` 先于 `runtime`（`config/regression-matrix.json` 的 `py-runtime` 面），只改模板时测试测的是补丁链产出的旧副本。
- 文档：`docs/DESIGN.md` 4.4 节、`docs/manuals/aistudio-training-and-user-guide.md` 独立验收一节，由三态改四态并写明未能核验不能完成。两处都原行改写，不增删行，白皮书证据表钉着的行号（培训指南 711-720）不动。

验收：当报告里有一条 `unverified` 且 `verdict` 是 `pass`，`validate_report` 拒绝，拦截码含 `report_inconsistent`；当 `verdict` 是 `changes_requested`，`require_pass=True` 时拒绝，拦截码含 `verdict_not_pass`。当某条 `na` 的 `note` 含「无法验证」，`validate_report` 拒绝，拦截码含 `na_is_unverified`。当 `kanban_complete` 带一份含 `unverified` 项的报告，完成被拒且任务状态不变。

### 3 落地 B：未完成用例审计

- `custom/__tests__/test-assertion-presence.test.ts`，扩既有守卫，不新建文件
  - 扫描器新增 `unfinishedOf`：在抹掉字符串与注释后的源码上找 `it`、`test`、`describe`、`bench` 用例头，沿修饰链（`.each(…)`、`.concurrent`、`.sequential`、`.fails`、`.skipIf(…)`、`.runIf(…)`）走到 `.only`、`.skip`、`.todo`。
  - 新增全仓用例「测试文件里没有未完成用例」：`.only` 一律红，被调用与被当成值引用都算；`.skip`、`.todo` 只许出现在基线 `UNFINISHED_BASELINE` 里。基线初始为空，键是「仓内相对路径::修饰符::用例标题」，条目对应的用例消失后必须删掉该条目。
  - 扫描面与断言在位守卫相同：`custom/`、`scripts/`、`simharness/`、`team/` 下的 `*.test.*` 与 `*.spec.*`。
- 不设 `allowOnly`。它只管运行器当次遇到的文件，管不到没被选中的测试文件；守卫每次都扫全部文件。

验收：当在扫描面内任一测试文件写入 `it.only(`、`describe.skip(`、`it.each(…).skip(…)(`、`test.todo(`，全仓用例变红并点名文件与行号。当写入的是 `it.skipIf(条件)(` 或 `cond ? it : it.skip`，全仓用例保持通过。当基线里有一条对应的用例已不存在的条目，全仓用例变红并要求删除该条目。

### 4 明确不做

- 不追溯改写已落账的历史报告。校验只发生在提交报告时，旧事件里的 `na` 原样保留。
- 不把条件跳过纳入审计。2026-12-10 实测扫描面内有 62 处：`skipIf` 53 处（`describe.skipIf` 28、`it.skipIf` 25），别名写法 `cond ? it : it.skip` 9 处；Python 测试另有 8 处 `skipif`。它们都是环境不具备时才跳过，纳入会一次性判红这批环境门控用例。记总账 P170。
- 不改规格收据漂移的默认档位，总账 P163 继续记档。
- 不在本批执行宿主部署。宿主部署分两步：`node scripts/deploy-agent-runtime.mjs --export-host-patch --write` 重导宿主载体补丁，再在宿主执行 `bash ~/.hermes/patches/apply-source-patches.sh`。第二步会重启网关，打断在跑的智能体会话。本批只做不带 `--write` 的导出演练，正式导出与宿主管线经用户点头后单独执行。
- 不清理设计索引里更早的旧计数行。只解批四合并留下的冲突标记与另一侧的两行旧计数，单独一个提交。

### 5 现状读数（2026-12-10，基线 8db7254f7）

| 读数 | 值 | 取数方式 |
|---|---|---|
| 扫描面内测试文件 | 1411 个 | `git ls-files` 列出四个扫描根下的 `*.test.*`、`*.spec.*` |
| `.only`、`.skip`、`.todo` 的直接写法 | 0 处 | 同一文件集上的 ripgrep |
| 条件跳过 | 62 处 | `skipIf` 53 处、别名写法 9 处 |
| Python 测试的 `skipif` | 8 处 | `runtime/`、`simharness/`、`team/` 三个目录 |
| 运行时模板与注入态 | 逐字节相同 | `cmp` 比对 `acceptance_report.py`、`kanban_tools_schemas.py`、`kanban_db.py` |
| 补丁链里改过这两个文件的补丁 | `acceptance_report.py` 只有 814；`kanban_tools_schemas.py` 有 417、741、775、799、800、823 | `patches/*.patch` 的 `diff --git` 头 |
| 现有最大补丁号 | 833 | 本地与远端主干的 `patches/` 目录 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 新增判定值 `unverified`，不新增总体结论值 | 完成门已有「逐条结果与总体结论一致」检查和 `verdict_not_pass` 拦截；`unverified` 并入未通过一侧，`kanban_db.py` 不用改 | 审查者核验不了时只能打回。备选「新增第三种 verdict」被否：返修栅栏只认两种结论，第三种要改事件读取方 |
| D2 | `na` 的 `note` 按词表拦「写的是没能核验」 | 工具说明与文档此前教的写法就是「说明无法判定的理由」；不拦这一层，照旧习惯写 `na` 的报告仍能完成，新判定值等于没加 | 词法判定，换个说法就漏，漏网的靠审查者；误伤方向是被要求改写成 `unverified`，落在保守一侧。词表放在模块顶部，扩充只改一处 |
| D3 | 报告版本号不升 | 新增枚举值不影响旧报告可读；旧运行时收到 `unverified` 会以「result 非法」拒绝，方向是拒绝完成 | 版本号升到 2 会让全部在途报告失效 |
| D4 | 运行时模板、补丁链、文档同批对齐 | 三个面此前逐字节相同；只改模板时 Python 面测的是旧副本，产品里的行为不变 | 多一枚补丁，注入面由 530 增到 531。备选「只改模板并在对账脚本里定性为 runtime 领先」被否：产品与宿主的行为会分叉 |
| D5 | 审计扩在既有断言在位守卫里 | 扫描器已经会抹掉字符串、注释、正则字面量，守卫文件里的示例写法不会被误判；不新增测试文件，回归矩阵与机制预算不变 | 守卫文件变长。备选「新建测试文件并设 allowOnly」被否：多一个测试面，且 allowOnly 管不到没被选中的文件 |
| D6 | `.only` 不设基线；`.skip`、`.todo` 的基线放在守卫文件内，初始为空 | 用户裁决「.only 一律红，.skip 与 .todo 进只许减的基线」；现状 0 处，没有要豁免的存量 | 今后要留一个 skip，须在 `UNFINISHED_BASELINE` 写路径、修饰符、标题与理由，评审时可见 |
| D7 | 基线键带修饰符 | 同一条用例从 `.skip` 改成 `.only` 时，不能凭 `.skip` 的基线条目放行 | 键比断言在位守卫的基线多一段 |
| D8 | 条件跳过不纳入 | 62 处都是环境门控（注入树在位才跑、真机标记才跑）；纳入等于一次判红 62 处 | 这一面留有盲区：环境长期不具备时用例长期不跑，无人察觉。记 P170，回看日 2027-01-09 |
| D9 | 冲突标记的修复只动批四合并的残留 | 用户裁决「修主干那例红」，范围是批四合并留下的标记与另一侧的旧计数 | 更早的残留行与行尾粘连的片段仍在，另列待批（见「未覆盖」） |

## 验证

### 验收判据

1. 当报告含一条 `unverified` 且 `verdict` 是 `pass`，`validate_report` 拒绝，拦截码含 `report_inconsistent`。
2. 当报告含一条 `unverified` 且 `verdict` 是 `changes_requested`，`require_pass=True` 时拒绝，拦截码含 `verdict_not_pass`。
3. 当某条 `na` 的 `note` 命中词表，`validate_report` 拒绝，拦截码含 `na_is_unverified`；`note` 写的是不适用的理由时通过。
4. 当 `kanban_complete` 带一份含 `unverified` 项的报告，完成被拒，任务状态不变。
5. 当在扫描面内写入 `.only`、`.skip`、`.todo` 用例，全仓用例变红并点名文件与行号；写入条件跳过时保持通过。
6. 当基线含一条已失效的条目，全仓用例变红。
7. 当把实现改坏，对应测试变红。改坏的方式七种：从目标修饰符里去掉 `only`；让 `.only` 也查基线；去掉失效基线检查；从用例头里去掉 `describe`；把 `unverified` 并入通过一侧；去掉 `na` 的词表检查；从合法判定里去掉 `unverified`。

### 实测结果

读数采集于 2026-12-10，工作树 `absorb-formalgen-deepagent-20261210`（分支 `fix/absorb-formalgen-deepagent-20261210`）。

- 新增测试 8 例（`test_acceptance_report.py` 6 例、`test_acceptance_gate.py` 1 例、断言在位守卫内联用例随实现已在）；红先于绿坐实：新测试在补丁链旧副本（三态实现）上首跑 `2 failed, 40 passed`——`test_unverified_consistent_with_changes_requested_normalizes`（result 非法）与 `test_na_note_hitting_unverified_hints_is_rejected`（词表不存在），其余新例在旧副本上因「unverified 被判非法」同走拒绝路径而绿，牙口由下述探针补证。补丁 834 注入后两文件全绿：pytest 42 passed（26 报告＋16 完成门）、守卫 31 passed（31）。
- 注入对账：`cmp` 逐字节比对 `runtime/hermes_cli/acceptance_report.py`、`runtime/tools/kanban_tools_schemas.py` 与 `vendor/hermes-agent` 注入态副本，两份一致；`npm run ensure-injected` v2 noop 哨兵「注入态与 series 前缀精确一致（status=complete）」。
- 变异探针 7/7 被逮住，每次还原后逐字节一致（cmp）：①修饰符判定去掉 `only` → 守卫 3 红；②去掉 `.only` 不查基线特例 → 3 红；③失效基线检查改为空输入 → 3 红；④用例头集合去掉 `describe` → 3 红；⑤`unverified` 并入通过一侧 → 报告测试 2 红（一致性正反两例）；⑥`na` 词表检查短路 → 1 红；⑦合法判定去掉 `unverified` → 1 红。
- 过程缺陷（已修，防复发要点）：补丁 834 首版只把 `---/+++` 头改成 lane 相对路径，`diff --git` 行仍是仓相对（`a/vendor/hermes-agent/… b/runtime/…`）。noop 哨兵的已跟踪证据面取自 `diff --git` 行（`trackedFilesFromPatch`），仓相对路径与哨兵从通道根取的 lane 相对 `git status` 永不匹配，`ensure-injected` 判混合态（缺 2）。修正为 `diff --git a/<lane 相对> b/<lane 相对>` 后哨兵精确一致。手写补丁须三处同改：`diff --git` 行、`---` 头、`+++` 头。

### 未覆盖

- 词表是词法判定：换了说法的「没法判」仍可能写成 `na` 通过。
- 条件跳过 62 处与 Python 测试的 `skipif` 8 处不在审计内（总账 P170）。
- 别名导入的用例头（`import { it as spec }`）与经变量转调的写法（`const s = it.skip; s(…)`）扫描器认不出。断言在位守卫有同样的边界。
- 成色到「机制」为止：两处行为都有测试证明，仓里还没有出现过真实的「未能核验被拦下」或「未完成用例被拦下」的样本。
- 宿主部署未执行（见「明确不做」第四条）。宿主上的运行时在部署前仍是三态。
- 设计索引里更早的旧计数行与行尾粘连的片段没有清理。生成脚本只改写第一处计数行，这是残留不断堆积的原因；提交钩子与推送前检查都不查入库文件里的冲突标记，批四的标记因此进了主干。这两处另列待批。

## 设计文档影响

DESIGN_SYNC: touched

- `docs/DESIGN.md` 4.4 节「独立验收与交付版本」：逐条判定由三态改四态，补「未能核验不得完成」与「不适用要说明为何不适用」。

## 任务卡

### 完成条件

带 `unverified` 项的验收报告不能让卡片完成；`na` 的说明写着没能核验时被拒并指向 `unverified`。扫描面内出现 `.only`、`.skip`、`.todo` 用例时守卫变红并点名文件与行号。三个面（运行时模板、补丁链注入态、文档）口径一致。

### 输入与来源

L043 的调研与裁决（`docs/superpowers/specs/2026-12-10-formalgen-deepagent-absorption.md`，存档 `~/.hermes/shared/research/20261210-formalgen-deepagent-absorption/REPORT.md`）；Deep Agents `middleware/rubric.py` 第 156 行与 739-772 行；FormalGen 基准 `benchmark/mutation_benchmark.py` 第 237-247 行；现行实现 `runtime/hermes_cli/acceptance_report.py`、`runtime/tools/kanban_tools_schemas.py`、`custom/__tests__/test-assertion-presence.test.ts`；用户 2026-12-10 的裁决（四项里选了修主干红、合并推送、落地 P167 与 P164，P163 继续记档）。

### 工作流边界

只改 `runtime/hermes_cli/acceptance_report.py`、`runtime/tools/kanban_tools_schemas.py`、`runtime/tests/hermes_cli/` 下的验收测试、`patches/834-agent-acceptance-report-unverified.patch`、`patches/series`、`custom/__tests__/test-assertion-presence.test.ts`、`docs/DESIGN.md`、`docs/manuals/aistudio-training-and-user-guide.md`、`docs/manuals/aistudio-design-document-index.md`（冲突标记与计数）、吸收总账、本规格。不改 `kanban_db.py`，不改回归矩阵，不设 `allowOnly`，不对宿主执行带写入的部署。

### 工具与副作用

pytest 面多十余个用例；根 vitest 面的断言在位守卫多一次全仓扫描（同一批文件读两遍）。注入面多一枚补丁，`npm run inject` 的时间增加不到一秒。

### 结果与证据

本规格「验证」节记录目标测试、守门测试、变异探针与注入对账的读数。

### 异常与恢复

`unverified` 被旧运行时拒绝时，报告者收到「result 非法」的拒绝，不会误完成；部署新运行时后重提。守卫误红时，先看被点名的用例是不是条件跳过的别名写法，是则改成 `skipIf`；确要保留的 skip 写进 `UNFINISHED_BASELINE` 并写明理由。补丁 834 套不上时，按对账脚本的分类查是哪一枚在先的补丁改了同一处，把 834 排到它之后。

### 验收反例

`na` 的说明写「无法验证」仍被接受 → 红例，须拒。含 `unverified` 项的报告让卡片完成 → 红例，须拒。`.only` 出现在基线里就被放行 → 红例，须拒。基线里留着一条用例已删除的条目而守卫仍绿 → 红例，须拒。模板改了而补丁链注入态仍是旧副本 → 红例，须拒（对账脚本 `--check` 退出码非 0）。
