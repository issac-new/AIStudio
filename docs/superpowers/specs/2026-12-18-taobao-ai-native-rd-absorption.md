# 淘宝 AI 原生研发系统吸收：评测判官的两路初审/争议终审与稳定性波动（2026-12-18）

> 吸收总账：L052
> 状态：已实施（2026-12-18，批一；工作树 `.claude/worktrees/eval-judge-panel`）；同日走查修正批订正 chip 文案两处缺陷（工作树 `.claude/worktrees/fix-eval-stab-chip-text`，见「变更」第 7 项）。
> 来源：《从辅助编码到 Agent 主导交付：“懂淘宝技术”的 AI 原生研发系统实战》（微信公众号「大淘宝技术」，AICon 2026 北京场 Keynote 实录，2026-12-18 12:32，`https://mp.weixin.qq.com/s/Wr5QCVk4nkDFNTEvPUcBMg`）。
> 采集深度：全文级（正文 22,146 字符全文通读，27 张图下载，17 张内容图逐张读）。原文与报告存档：`~/.hermes/shared/research/20261218-taobao-ai-native-rd/`（`ARCHIVE.md`、`REPORT.md`）。
> 同源查重：吸收总账、`docs/superpowers/specs/`、`skills/swarm-yuan/docs/`、`~/.hermes/shared/research/` 按 URL、标题、主题词检索零命中；同账号前轮 L032（《授人以鱼不如授人以渔》，2026-12-02）已收机制清单见 REPORT 第一节，本批只裁增量。
> 写给谁看：维护 Eval Studio 判分管线与报告面板的人，以及后续做同源续轮、回看 P221–P236 的人。

结论先说：文章把「工业级离线评测」的做法拆成三层——原子评分点与反例校准本仓已有等效物，评测资产（PRD-方案-代码三元组 GT）与 Agent-as-Judge 主动取证是资产/工具缺口只能挂账；唯一这一轮能低风险落进现有产品的缺口是**判官可靠性**：本仓已有「多模型多数决 + 冲突转人工 + 复测翻转率」，但没有文章写的「两路独立初审遇争议交终审仲裁」与「同输入多轮评分的波动幅度统计」。本批只补这两件，全部默认关闭、不改存量判词与门禁。

## 变更

1. **终审裁判配置**（`custom/server/eval/types.ts`）：`EvalConfig` 增加可选字段 `judgeArbiterModel?: string`，`loadEvalConfig()` 从 env `EVAL_JUDGE_ARBITER_MODEL` 读（trim 后空串不设置）。缺省无字段 = 与今天行为逐字相同。
2. **终审接入判官**（`custom/server/eval/judge.ts`）：
   - 初始 `judgeModels` 跑完后，若配置了 `judgeArbiterModel` 且有断言未决（平票、三模型平票、灰区、无答案），把未决断言的问句子集交终审模型判一次；终审 p 按同一 τ 三段映射出 yes/no/unknown，只有 yes/no 才写入已决；终审失败或返回灰区时保持原未决（保守 unknown），不影响 `online` 的既有语义。
   - `judgeMeta` 增可选 `arbitration?: { model: string; asked: number; decided: number; failed?: boolean }`，配置终审后每次判定都记录（初始无未决断言记 `asked: 0`，用于分辨「终审已配但未触发」与「未配终审」）；被判官仲裁的断言理由写作 `S1 <判词> p=<p>（终审仲裁 model=<model>；τyes=<τyes>, τno=<τno>）`，`p` 记终审值；`judgeMeta.models` 仍只列初始裁判模型，不改变既有断言。
   - 终审调用走与初始裁判同一缓存/熔断纪律（缓存键含模型名与盐，复测轮不命中旧缓存）。
3. **评分波动统计**（新增 `custom/server/eval/stability-dispersion.ts`）：
   - 纯函数 `dispersionOf(scores: number[]): StabilityDispersion | null`：输入每轮 0–1 分数（已检验断言命中 `expect` 的比例），输出 `{ rounds, scores, median, medianAbsDeviation, p90AbsDeviation, maxAbsDeviation }`；`deviation = |score - median|`，`p90AbsDeviation` 用最近秩；空输入返回 `null`（不猜 0）。
   - `judgeAttempt` 的 `stabilityRetest` 路径在原有 `outputStability` 之外新增 `judgeMeta.stabilityDispersion`：逐轮保留 `decideFrom` 的已决映射，按 `checkedIds`（首轮与首轮 retest 均有结论的断言）计算每轮分数并求离散度。**不改** `outputStability` 的字段与口径（既有严格相等断言不回归）。
   - `RunAggregates` 增加 `stabilityDispersion?: StabilityDispersionSummary`（`{ attempts, worstMedianAbsDeviation, worstP90AbsDeviation, worstMaxAbsDeviation }`），由 `aggregateRun` 汇总各 attempt 的最坏值；未开 retest 或全离线时缺省，不产噪。
4. **客户端展示**（`custom/client/eval/api.ts`、`components/EvalReportPanel.vue`、`i18n.ts`）：`RunAggregates` DTO 增 `stabilityDispersion`；稳定性段在 `outputStability` chip 后增 `eval-stab-dispersion` chip 显示中位/P90/最大绝对偏差（百分比），无读数不渲染；中英双语文案（`stabDispersion` / `stabDispersionVal` / `stabDispersionScope`）。
5. **守门测试**：新增 `custom/server/eval/__tests__/eval-stability-panel.test.ts` 与客户端用例（放既有 eval report 测试文件或新文件），覆盖 §验证 的用例清单。
6. **入账与文档**：吸收总账表一加 L052 行、表二加 P221–P236 十六行；`team/shared/research/absorption-ledger.md` 抬头无需改；`docs/DESIGN.md` 4.8 节补一段判官公平性与波动读数说明；`docs/manuals/aistudio-technical-whitepaper.md` 5 处 DESIGN.md 行号引用与 `custom/__tests__/aistudio-technical-whitepaper.test.ts` 落点映射随 DESIGN 增 2 行偏移同步更新；重跑 `node scripts/maintenance/gen-doc-indexes.mjs --write` 更新机械索引；不改 `custom/server/AGENTS.md`（未新增服务端域）；不新增门/脚本/账本/npm script，机制预算不变。
7. **走查修正**（2026-12-18 追加，工作树 `.claude/worktrees/fix-eval-stab-chip-text`）：批一合入后在隔离环境用真实浏览器走查报告面板，发现波动 chip 两处缺陷——百分比显示成 `12.5%%`（文案模板在占位符后多写了一个 `%`，而格式化函数 `pct1()` 已自带 `%`），以及末尾的尝试次数只显示裸数字 `(2)`，读者不知道它是什么。修正：
   - `custom/client/eval/i18n.ts`：`stabDispersionVal` 模板去掉占位符后的 `%`；新增词条 `stabDispersionScope`（中文「{n} 次尝试取最坏值」、英文「worst of {n} attempts」），替换裸数字。
   - `custom/client/eval/components/EvalReportPanel.vue`：chip 的尝试次数改用新词条。
   - `custom/client/eval/__tests__/eval-baidu-report.test.ts`：用例从「包含某百分比」升级为断言完整 chip 文案，并显式断言不含 `%%`、含尝试次数说明——批一的用例只断言包含 `12.5%`，双百分号也能判绿。
   - `custom/server/eval/judge.ts`：`arbitration` 的留痕注释与实现对齐（配置即记录、无未决断言记 `asked: 0`），不改行为。
   - 同批订正本规格「变更」第 2、4 项里与实现不一致的措辞（判词理由的字面、词条键名）。
8. **终审须与初始裁判不同**（2026-12-18 追加，工作树 `.claude/worktrees/fix-eval-arbiter-distinct`；来自对真实判定日志的核验，读数见「验证」）：`judgeArbiterModel` 与任一初始裁判同名时按未配置处理——不发起终审调用，`judgeMeta.arbitration` 记 `{ model, asked: 0, decided: 0, ignored: 'same_as_judge' }`。`types.ts` 的 `arbitration` 类型随之加可选字段 `ignored?: 'same_as_judge'`。理由：终审发出去的是同一批问句与同一份证据，确定性后端原样返回，随机性后端只是重采样，都不是「第二意见」，却要多付一次判定调用。

## 决策记录

| 编号 | 决策 | 备选 | 理由 |
|---|---|---|---|
| D1 | 只落地 M27（终审 + 波动统计），M21/M24/M25/M28 等 16 项知识/度量/评测资产类缺口挂 P 项，不做本批 | 一次批落地双轨评测、Agent-as-Judge 主动取证 | 本批改动需在现有 eval 管线内闭环且可验证；双轨评测缺方案产物模型与数据集，主动取证缺判官工具/沙盒边界，硬做会造空壳；需求级自主率因五套介入计数不一致造出来就是第六套口径 |
| D2 | 终审用独立配置字段 `judgeArbiterModel`（env `EVAL_JUDGE_ARBITER_MODEL`），默认不配置=行为不变 | 复用 `judgeModels` 第三个模型当终审 | 初始裁判与终审职责不同（终审只在争议时调用，不应影响初始多数决的票数）；默认关闭保证既有运行、校准与测试零影响 |
| D3 | 终审只对「初始无已决结论」的断言问一次，终审灰区/失败保持 unknown | 终审再判不出时循环或自动放行 | 保守不放行是判官既有语义；循环重问制造成本与不确定性；失败不翻 online（初始裁判仍在线，与 fail-soft 一致） |
| D4 | 波动统计只算已检验断言集的每轮通过比例（0–1），不复用文章 0–100 分制；中位、P90、最大都取相对中位的绝对偏差 | 用标准差或首轮差；改 `outputStability` 结构承载 | 断言是二元判据，通过比例是唯一可机械定义的分数；相对中位绝对偏差与文章「中位/P90/最大波动」同形且对离群稳健；另起 `stabilityDispersion` 字段避免破坏既有 `outputStability` 严格相等断言 |
| D5 | 聚合层取各 attempt 最坏值（worst*），不做跨 attempt 合并分布 | 跨 attempt 混合池化 | 不同任务/样本的分数分布不可直接混池；最坏值是保守且可解释的读法，字段名直说 worst |
| D6 | 客户端只加一个只读 chip，不新增面板/动作；不新增 API 路由与契约登记 | 做独立波动图表页 | 数据已随 `GET /api/hermes/eval/runs/:id` 返回，chip 足以上报读数；避免为展示新增路由与 bundle 体积 |
| D7 | 成色记「机制落地」；不宣称效力落地；默认行为变更记「无」 | 以合成测试宣称效力落地 | 测试证明接线与算法正确，不等于在真实坏样本上改变过判定；默认配置下判词与门禁完全不变 |
| D8 | 走查发现的 chip 文案缺陷按本规格追加修正，用例升级为完整文案断言 | 另立规格；或只改文案不动用例 | 缺陷出在批一自己的交付物上，追加修正保持一份决策事实源；只改文案不动用例，下次改模板还会放过 `%%`。用例升级后用变异探针验证：把模板的 `%` 加回去，用例必须判红 |
| D9 | 在线端到端用协议一致的本地判官桩，不用真实模型 | 加载本机判定模型跑真模型端到端 | 本机判官后端未运行，为一次验证专门加载它的代价（内存与机器余量）不划算。桩验证的是「真实后端 → 真实判官 HTTP 客户端 → 终审与复测 → 聚合 → 接口 → 真实浏览器」这条链，不验证模型判定质量；模型判定质量不在本轮验证范围 |
| D10 | 终审与任一初始裁判同名时按未配置处理，并在留痕里标 `ignored: 'same_as_judge'` | 照常调用；或在配置加载时报错 | 照常调用等于把同一问句原样再问一遍：确定性后端答案不变，随机性后端只是多一次抽样，还多付一次慢调用。配置加载时报错会让只有一个判定模型的部署连评测都起不来；留痕比报错稳妥，读运行数据的人能看到终审为什么没生效 |

## 验证

目标测试（在 worktree 内）：

```sh
npx vitest run \
  custom/server/eval/__tests__/eval-stability-panel.test.ts \
  custom/server/eval/__tests__/eval-jd-absorption.test.ts \
  custom/server/eval/__tests__/eval-gaps.test.ts \
  custom/client/eval/__tests__/
npm run typecheck:harness
```

用例清单：

1. `dispersionOf`：空数组 → `null`；单点 → 中位=该值、偏差全 0；常量分数 → 偏差全 0；抖动序列（如 `[1, 0.5, 1, 0.5, 1]`）→ 中位、中位绝对偏差、P90、最大与手算一致。
2. `judgeAttempt stabilityRetest`：两轮/三轮在 `judgeMeta.stabilityDispersion` 给出 `scores` 长度=轮数、`rounds` 计数正确；翻转场景中位/最大偏差非零；`outputStability` 仍等于旧值（`{rounds:2, checked:1, flips:1}`）。
3. `aggregateRun`：多 attempt 的 `stabilityDispersion` 汇总 `attempts` 与三个 worst 值；无读数时 `aggregates.stabilityDispersion` 缺省。
4. 终审：两初始模型 1:1 分歧 + `judgeArbiterModel` → 终审 p 定案，`judgeMeta.arbitration` 记 `{model, asked, decided}`，判词理由含「仲裁」；未配终审 → 仍 unknown（旧行为）；初始两模型一致 → 不调终审；终审抛错或灰区 → 仍 unknown 且 `online` 仍为 true；终审缓存键含模型名，不串初始模型答案。
5. 客户端：渲染带 `stabilityDispersion` 的 run → chip 出现并显示百分比；缺省 → 不渲染该 chip。

实施后回填读数（2026-12-18，分支 `feat/eval-judge-panel` 基本地 main `6e8aedc942`；本地 main 领先 origin/main `7582733c6a` 35 个未推提交，故从本地 main 起分支）：

- 目标测试：`custom/server/eval/__tests__/eval-stability-panel.test.ts` 14 例、`eval-jd-absorption.test.ts` 15 例、`eval-gaps.test.ts` 11 例、`custom/client/eval/__tests__/eval-baidu-report.test.ts` 8 例、`eval-client.test.ts` 2 例、`custom/__tests__/absorption-ledger.test.ts` 17 例全过；`custom/server/eval/__tests__` 49 文件 481 例全过，`custom/client/eval/__tests__` 13 文件 73 例全过。
- 类型检查：`npm run typecheck:harness` 通过（退出 0）；`npm run typecheck:client:ratchet` 17 ≤ 基线 17。
- 变异探针：把 `stability-dispersion.ts` 的 `p90AbsDeviation` 改为 0 → 新测 2 例判红；把 `judge.ts` 的 `unresolved` 置空 → 新测 3 例判红；均恢复原值并复跑全绿。
- 合并档回归第 1 轮（`/tmp/taobao-eval-regress-1.log`）：16 面 15 通过 1 失败（vitest 1 例：`aistudio-technical-whitepaper.test.ts` 因 DESIGN 增 2 行导致 5 处引用行号偏移）；同步白皮书与守门映射后该测试 6 例通过。第 2 轮（`/tmp/taobao-eval-regress-2.log`）：16 面 15 通过 1 失败，失败面为 dependency-audit（审计源不可达，`共 0`＋19 条失效＝已知 P210 假读数，且第 1 轮同面 10 秒通过，非本批改动面）；同轮 `vitest` 面 1384 文件通过、6 文件跳过，12183 用例通过、15 跳过（376 秒）。
- 文档：`gen-doc-indexes --check` 报 930 份规格 0 problem；`governance-lint --budget` 0 problem（51 warning 既有）。
- 依赖审计面补记（13:44，批一合入后单独复跑 `node scripts/dependency-audit.mjs --json`）：通过，退出码 0——studio 10 条（清单内 7、新出现 3、其中高危/严重 0），ycode 22 条（清单内 15、新出现 7、其中高危/严重 0），清单元数据 19/19，无失效条目。该面在审计源不可达时会报假读数（已知 P210）；这一条是单独复跑所得，与第 2 轮其余 15 面不是同一次运行。

在线端到端与真实浏览器走查（2026-12-18 追加，批一合入 `bdf9377a7c` 之后；隔离环境 `scripts/regression/run-ide-smoke-face.mjs --isolated`，后端 8647 与前端 8649 自起，判官端点是协议一致的本地桩而非真实模型，见 D9）：

- 在线端到端：探针 31 项全过，面耗时 123 秒（后端冷编译 93 秒）。核对到的读数——T1（两路初审对 4 条断言全部对立）终审留痕 `{model:"arb", asked:4, decided:4}`，四条判词理由都写「终审仲裁 model=arb」；T2（两路一致）终审 `asked: 0`，判词理由不含终审字样；T1 分数波动 `{scores:[1,1,0.75,0.5], median:0.875, medianAbsDeviation:0.125, p90AbsDeviation:0.375, maxAbsDeviation:0.375}`；聚合 `{attempts:2, worstMedianAbsDeviation:0.125, worstP90AbsDeviation:0.375, worstMaxAbsDeviation:0.375}`；判官桩共收到 22 次请求，终审 4 次全部只带 T1 的 4 条未决断言。
- 真实浏览器（Edge 无头，1440×1000）：运行 A 报告里波动 chip 恰 1 个、在视口内且文字无溢出，同段保留既有翻转率 chip；运行 B（无复测）报告面板已渲染但不渲染波动 chip 与稳定性段；页面无未捕获脚本错误。截图与读数存仓外 `/Volumes/nvme2230/home-lab/walk-20261218-eval-stab/out/`。
- 走查抓到的缺陷：chip 文案显示 `12.5%%`，末尾尝试次数是裸数字 `(2)`（见「变更」第 7 项）。探针当时只断言「包含 12.5%」所以判过，这正是组件测试漏掉双百分号的同一个原因。
- 修正后复验读数（工作树 `.claude/worktrees/fix-eval-stab-chip-text`，基线本地 `main` `bdf9377a7c`）：
  - 目标测试：`custom/client/eval/__tests__` 13 文件 73 例全过；`custom/server/eval/__tests__/eval-stability-panel.test.ts` 14 例全过；`npm run typecheck:client:ratchet` 17 ≤ 基线 17。
  - 变异探针两道：模板占位符后保留 `%` → 用例判红（实际收到 `12.5%%`）；尝试次数还原为裸数字 → 用例判红（实际收到 `(2)`）；两处恢复后 73 例全绿。
  - 复跑走查（探针同步改为整句断言）：31 项全过，面耗时 82 秒（后端冷编译 57 秒）。真实浏览器里 chip 文案为「分数波动（相对中位的绝对偏差）： 中位 12.5% / P90 37.5% / 最大 37.5% (2 次尝试取最坏值)」，chip 520×25 像素、文字无溢出，稳定性段折成两行。截图存 `/Volumes/nvme2230/home-lab/walk-20261218-eval-stab/out2/`。
  - 合并档回归（`npm run regress -- --scope merge`，14:04–14:10，日志 `/Volumes/nvme2230/home-lab/walk-20261218-eval-stab/regress-merge-1.log`）：16 面 16 通过、0 失败、0 未执行——`vitest` 面 1384 文件通过、6 文件跳过，12183 用例通过、15 跳过（336 秒）；sim-gates 31 文件 383 例、qgate 25 文件 249 例、friction-evolution 15 文件 233 例；dependency-audit 6 秒通过。

真实判定后端核验（2026-12-18 追加；不加载模型，读本机判定服务的请求日志 `~/.hermes/logs/startlux27-autothink-requests/`（2026-11-10 至 12-09 共 8 个文件）与生产评测库的条数；只出统计，不读证据原文）：

- 样本性质：期间打到判官的 237 次 Eval 判官请求全是自动化测试夹具——只有 15 个不同请求，字段各几十个字，被重复 4 到 171 次，调用方全是 `node`；生产评测库有 14 个评测集、19 次运行、真人判词 0 条，运行时间都在 2026-10-07 至 10-23。结论：本机没有带真值标注的真实评测数据。
- 确定性：同一个请求被重复 171 次，每次都重新计算（延迟 3 到 759 秒不等），答案完全不变；15 个请求各自重复后 p 的最大漂移为 0。推论：对确定性后端，同输入复测的翻转率与分数波动恒为 0，同模型终审永远定不了案——终审与分数波动这两件机制只对随机性或多裁判后端有效。
- 延迟：237 次调用中位 46 秒、P90 141 秒，62.9% 超过默认判官超时 12 秒（`EVAL_JUDGE_TIMEOUT_MS`）。只记录，不改默认值。
- 「变更」第 8 项的读数（工作树 `.claude/worktrees/fix-eval-arbiter-distinct`，基线本地 `main` `ef3513226c`）：
  - 新增两例：终审与任一初始裁判同名 → 不发起终审调用、平票保持 unknown、留痕 `{model, asked:0, decided:0, ignored:'same_as_judge'}`；单裁判加同名终审 → 灰区不因重问而定案。`custom/server/eval/__tests__` 49 文件 483 例全过，`custom/client/eval/__tests__` 13 文件 73 例全过，白皮书守门 6 例与吸收总账守门 17 例全过，`npm run typecheck:harness` 通过，`npm run typecheck:client:ratchet` 17 ≤ 基线 17；`docs/DESIGN.md` 行数不变（2444）。
  - 变异探针：去掉同名判断 → 新增两例判红（实际调用序列多出一次同名模型的终审调用 `['m-a','m-b','m-a']`、`['m-solo','m-solo']`）；恢复后全绿。
  - 合并档回归（同一棵树 `08de56e29c` 跑了三轮，日志 `/Volumes/nvme2230/home-lab/walk-20261218-eval-stab/regress-merge-3.log`、`-4.log`、`-5.log`）：
    - 第 3 轮 15/16：`vitest` 面 1384 文件、12185 例通过（含新增两例）；推演门里 `simharness/tests/mx-clean-keep-rooms.test.sh` 第③步「名单外的房间照删」没有过（当时 1 分钟负载均值 184），该用例与本次改动无关，单独复跑 3 次全绿。
    - 第 4 轮 15/16：推演门通过（87 秒）；依赖审计面因审计源不通报假读数（已知 P210，两个面各报「共 0」）。
    - 第 5 轮：16 面 16 通过、0 失败、0 未执行（9 面取自同树既往通过）。
    - 变基后（分支变基到主干 `ba70c9bb5b`，其上已有另一会话合入的 L053；另带主干红清偿提交 `374db9e3b2`，见规格 2026-12-18-main-red-k19-knowledge-result-unions）：第 6 轮因外置盘掉线三面超时，无有效读数；第 7 轮（`regress-merge-7.log`）15/16——`vitest` 面 2 例失败均非本批改动（架构棘轮 `ok: false` 超限 20 处，全部来自 L053 的两个新文件；`kanban-title-edit.regression-1.test.ts` 报宿主命令行「更新后未重启网关」，单独复跑 2 例全过）；第 8 轮（`regress-merge-8.log`，23:43 起等负载闸约 9 分钟、23:58 结束，树 `374db9e3b2`）16 面 16 通过、0 失败、0 未执行，`vitest` 面 1388 文件通过、12219 用例通过、0 失败。
- 未做/未验证项：终审在真实争议样本上的准确率无法在本机测——没有带真值标注的真实评测数据，本机也只有一个确定性判定模型，产生不了两路分歧；要测它，需要第二个不同的判定后端和一批带标注的争议样本。成色仍是机制落地。双轨评测、Agent-as-Judge 主动取证等 16 项挂 P 行；批一与后续各批的提交都未推送远端（任务卡槽位被发版会话占用）。

## 任务卡七项

### 业务完成条件

- 配置 `EVAL_JUDGE_ARBITER_MODEL` 后，初始两路（或多数决）未决的断言可由终审模型定案并在 `judgeMeta.arbitration` 留痕；终审与任一初始裁判同名时不发起终审调用，留痕标 `ignored: 'same_as_judge'`；未配置时所有既有判分/校准/门禁行为逐字不变。
- `stabilityRetest` ≥2 时产出 `judgeMeta.stabilityDispersion` 与聚合层 `stabilityDispersion`，含中位、P90、最大绝对偏差；无读数时缺省。
- Eval 报告面板显示波动 chip；中英文案齐。
- 吸收总账有 L052 与 P221–P236 行，`custom/__tests__/absorption-ledger.test.ts` 全过；设计文档 4.8 节同步。

### 输入与来源

用户 2026-12-18 指令「深入调研 https://mp.weixin.qq.com/s/Wr5QCVk4nkDFNTEvPUcBMg 完善AIStudio」；文章存档 `~/.hermes/shared/research/20261218-taobao-ai-native-rd/`（`ARCHIVE.md`、`REPORT.md`、`raw/`、`meta.json`、`tools/extract.py`）；仓内既有实现：`custom/server/eval/judge.ts`、`types.ts`、`aggregate.ts`、`runner.ts`、`custom/client/eval/components/EvalReportPanel.vue`、`api.ts`、`i18n.ts`、`docs/superpowers/specs/2026-10-07-eval-studio-design.md`、`docs/superpowers/specs/2026-10-23-tmall-digital-worker-absorption.md`。

### 工作流边界

在独立 worktree `.claude/worktrees/eval-judge-panel` 做（走查修正批在 `.claude/worktrees/fix-eval-stab-chip-text`，终审同名防线在 `.claude/worktrees/fix-eval-arbiter-distinct`）；只改 `custom/server/eval/`、`custom/client/eval/`、`docs/DESIGN.md`、`docs/superpowers/specs/2026-12-18-taobao-ai-native-rd-absorption.md`、`team/shared/research/absorption-ledger.md`、`docs/manuals/aistudio-design-document-index.md`（机械索引）；走查修正批只动其中 `custom/client/eval/`、`custom/server/eval/judge.ts` 的注释与本规格；不碰 `vendor/`、`patches/`、`runtime/`、宿主 `~/.hermes/` 安装树；不改 `team/version.json`；不新增门/脚本/账本/路由/npm script。走查探针与判官桩是仓外一次性件（`/Volumes/nvme2230/home-lab/walk-20261218-eval-stab/`），不入库。

### 工具与副作用

git worktree、vitest（目标测试）、`npm run typecheck:harness`、`node scripts/maintenance/gen-doc-indexes.mjs --write`、`npm run regress -- --scope merge`。副作用：判官新增可选终审调用（仅在显式配置 env 时产生外部判分调用）；复测开启时多算一份纯函数统计；提交钩子写规格内容收据（`.swarm-yuan/spec-receipts.jsonl`）。

### 结果与证据

见「验证」段回填的目标测试、类型检查、客户端测试与回归读数。

### 异常与恢复

- 终审调用失败/超时/返回灰区：保持原未决（unknown），`arbitration.failed=true`，`online` 不因此翻 false；若据此改判则测试判红。
- 离散度计算出现 NaN/负值/空输入：纯函数返回 `null` 或 0 偏差，不抛错；测试覆盖空数组与单点。
- 若改坏既有 `outputStability` 断言或旧测试不绿：回滚对应改动，保持字段原样另开新字段；不合入带病改动。
- 吸收总账守门若报无关 P 号冲突：以 `absorb-ledger.test.ts` 输出为准改号，不改既有行。

### 验收反例

- 配置了终审后初始两路一致仍调用终审（浪费成本）——应判不通过。
- 终审失败把 `online` 翻成 false 或把未决改判为 pass——应判不通过。
- 波动统计把空输入当 0 分输出 `{median:0,...}`——应判不通过。
- 为加新字段改坏 `outputStability` 旧断言或既有单测——应判不通过。
- 客户端无读数时仍渲染 0% chip——应判不通过。
- chip 文案出现双百分号（如 `12.5%%`），或尝试次数只显示裸数字没有说明——应判不通过。
- 终审与初始裁判同名时仍发起终审调用，或留痕里看不出终审被忽略——应判不通过。
- 只改代码不改吸收总账/设计文档/机械索引——应判不通过。

## 设计文档影响

DESIGN_SYNC: touched

- `docs/DESIGN.md` 4.8 节终审那一句原地补上「终审模型与任一初始裁判同名时按未配置处理并在留痕标明」，行数不变，白皮书的行号引用不受影响。
- 批一提交 `86149a827a`（合并 `bdf9377a7c`）已在 4.8 节「评测读数支持难度和角色分桶、同输入稳定性复测……」一段后补了两句——多轮重复评测增加分数波动读数（中位/P90/最大绝对偏差，见 `custom/server/eval/stability-dispersion.ts`）；初始多裁判未决断言可配独立终审模型（`EVAL_JUDGE_ARBITER_MODEL`，默认关闭），终审只定未决断言且失败保持 unknown。走查修正批曾把本声明改为 none；本批再动设计正本，改回 touched。
- `team/shared/research/absorption-ledger.md` 表一 L052 与表二 P221–P236 已在批一入账，后续各批不改账。
- `docs/manuals/aistudio-design-document-index.md` 由 `gen-doc-indexes.mjs --write` 重新生成。
- 数字总账不涉及；`custom/server/AGENTS.md` 不新增域，无需改。
