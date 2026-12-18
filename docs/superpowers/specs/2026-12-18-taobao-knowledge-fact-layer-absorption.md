# 淘宝 AI 原生研发续轮：代码知识事实层与知识中间层渐进注入（2026-12-18）

> 吸收总账：L053
> 状态：已实施（2026-12-18，工作树 `.claude/worktrees/knowledge-fact-layer`）
> 来源：用户再次以微信公众号「千问AI平台」转载版链接 `https://mp.weixin.qq.com/s/GIFC1_xZw5BvIQF6l5-lVg`（发布 2026-12-18 17:55，mid 2247563032，sn 3e2e27550f737276d7b0819f5512e78d）发起；正文与 L052 正本（大淘宝技术原文 `https://mp.weixin.qq.com/s/Wr5QCVk4nkDFNTEvPUcBMg`，发布 2026-12-18 12:32）逐段比对一致，属同文转载，无新材料。
> 采集深度：不适用（无新材料；沿用 L052 全文级存档 `~/.hermes/shared/research/20261218-taobao-ai-native-rd/`）。
> 前轮落点核验：L052 落地件在位——`custom/server/eval/stability-dispersion.ts`、`custom/server/eval/judge.ts` 终审仲裁、吸收总账 L052 行与 P221–P236 十六行、规格 `docs/superpowers/specs/2026-12-18-taobao-ai-native-rd-absorption.md`、收据账本 3 条。本轮只补 L052 记档待定的缺口，不重裁已收机制。
> 写给谁看：决定知识工程能力往哪落的人、后续接 P223/P236 或知识中间层消费面的人，以及审查本批改动的人。

结论先说：L052 只落了评测判官两件（多裁判终审、复测分数波动），文章第 6 章「知识工程」对应的 M30/M31/M32 仍挂在 P234/P235。知识工程是文章自述杠杆最大的一项（上下文知识平均 +43.39pp），而本仓现状是：只有生成期的 `skills/swarm-yuan/scripts/relations-extract.sh` 与本方法论文档，服务端没有可查询的代码事实层，也没有按需展开的知识中间层与以代码为准的核验器。本批按**收缩吸收**落两件：确定性代码事实层（静态拓扑、符号、导入边、环境变量→符号映射）与知识中间层（可选专家骨架＋算法提取树、预算内渐进展开、以代码事实为准的双轨核验），全部只读、不新增门与默认行为变化。

## 变更

1. **代码事实层（新增 `custom/server/knowledge/code-facts.ts`）**
   - 纯函数 `extractCodeFacts(files, opts)`：对 `{ path, content }` 清单做确定性抽取，输出 `files / symbols / imports / envRefs / configMaps / problems / stats`。每条事实带 `path` 与行号锚点（`line`），不猜语义。
   - 支持语言：TS/JS/TSX/JSX/MJS/CJS/Vue（正则行级扫描静态 `import` / `export ... from` / `require`、导出与非导出声明的 function/class/interface/type/enum/const 箭头函数、`process.env.X` 与 `import.meta.env.X`）与 Python（`def`/`class`、`import` / `from ... import`、`os.environ*` / `os.getenv`）。导入说明符按相对路径解析（扩展名与 `/index` 候选），解析不到仓内文件记 `external: true` 保留说明符；`envRefs` 记录最近声明符号作为 `symbol` 近似归属。
   - `scanRepoFacts(root, opts)`：有界目录扫描（默认跳过 `.git`、`node_modules`、`.claude`、`dist`、`coverage`、`build`、`.next`、`.turbo`、`.cache`、`.venv`、`__pycache__`、`.runtime-deploy-shadow`、`vendor`），只读代码扩展名文件；`maxFiles` 默认 4000、`maxBytesPerFile` 默认 512 KiB，超限在 `problems` 与 `stats.truncated` 显式披露，不静默截断；scope 只接受根内相对路径（拒绝绝对路径、`..` 与 NUL），非法返回 `available:false` 与问题清单。
2. **知识中间层与双轨核验（新增 `custom/server/knowledge/knowledge-tree.ts`）**
   - `buildKnowledgeTree(facts, { skeleton? })`：无骨架时按目录层级生成算法树（根→目录→文件→符号/环境变量叶）；给出 `KnowledgeSkeletonNode[]` 时按 `match.pathPrefix` 把文件挂到最深匹配的专家骨架节点下，未匹配文件进「未归类」桶（对应文章 10% 专家骨架＋90% 算法提取）。每个节点带 `id / title / summary / stats / anchors / children`；锚点含 `path`，符号与环境变量锚点另带 `symbol` / `envKey`。
   - `expandKnowledgeTree(tree, { nodeId?, depth?, budgetChars?, includeDetail? })`：渐进式按需展开——缺省根骨架视图（depth=1），`depth` 夹在 1..4、`budgetChars` 夹在 200..12000（缺省 4000）；预算按条目文本长度累计，超预算即停并标 `truncated` 与 `stopReason:'budget'`；`includeDetail` 只为本次请求的目标节点附 `detail` 与锚点清单，超预算同样截断——对应「骨架→索引→内容，最小可执行知识即刻停止」。目标节点不存在返回 `null`，由路由 404。
   - `verifyKnowledgeNode(claim, facts)` 与 `verifyKnowledgeTree(tree, facts)`：以代码事实为准核验锚点——路径存在、`symbol` 在该文件符号表、`envKey` 在环境变量引用里、行号不越过文件行数；行号漂移但符号仍在记 `lineDrift` 注记不判 stale（锚点应靠 path+symbol 容忍行移动）；任一项缺失判 `stale`，无锚点判 `unverifiable`。返回逐项缺失原因与汇总计数。
3. **只读 HTTP 面（`custom/server/harness/harness-controller.ts`）**
   - `GET /api/harness/knowledge-facts?scope=<相对路径>`：默认 scope `custom`；根取 `KNOWLEDGE_FACTS_ROOT` 环境变量，缺省 `repoRoot()`；可选 `KNOWLEDGE_FACTS_SKELETON` 指向专家骨架 JSON（坏档记 problem 并回落算法树）。回包含 `available / root / scope / generatedAt / stats / skeleton（顶层骨架节点头）/ verification 汇总 / problems`。扫描结果按「根＋scope」内存缓存 30 秒，避免点开面板重复全量扫描。
   - `GET /api/harness/knowledge-facts/expand?scope=&node=&depth=&budget=&detail=1`：调用 `expandKnowledgeTree`，节点不存在 404，参数越界夹取；回包含 `view`（节点列表、`truncated`、`stopReason`、`chars`、`budgetChars`）。
   - 全部走 `custom/server/lib/http.ts` 的 `ok()` / `fail()`；仅读，不写盘、不落事实快照（避免制造第二事实源）。
4. **客户端只读区块（`custom/client/governance/components/KnowledgeFactsSection.vue`，挂在 `GovOrgKnowledgeView.vue`）**
   - 自取数 `/api/harness/knowledge-facts`；展示规模读数（文件、符号、内部导入、环境变量引用）、核验汇总（节点数、verified/stale/unverifiable）、顶层骨架节点列表；单击骨架节点调用 `/expand` 展开一级子节点并显示摘要，再点收起；失败与 `available:false` 如实显示，不渲染假数；中英双语文案进 `custom/client/governance/i18n.ts`，DTO 与请求函数进 `custom/client/governance/api/harness.ts`。
5. **守门测试**
   - `custom/server/knowledge/__tests__/code-facts.test.ts`：纯函数抽取（TS/JS/Python/Vue 符号、导入解析、外部依赖标记、环境变量→符号映射、行号锚点、去重）；`scanRepoFacts` 的 tmpdir 目录扫描、scope 逃逸拒绝、文件上限截断披露、跳过目录。
   - `custom/server/knowledge/__tests__/knowledge-tree.test.ts`：算法树与专家骨架挂载（含未归类桶）、渐进展开（depth／budget／detail／截断、缺节点返回 null）、核验四态（verified/stale 三类缺失/lineDrift/unverifiable）与树级汇总。
   - `custom/server/harness/__tests__/knowledge-facts-routes.test.ts`：真 Koa＋fetch 走三条只读端点（tmp fixture 根＋scope），断言 200 结构、scope 逃逸 400、节点不存在 404、expand 预算截断、缓存命中不改变结果。
   - `custom/client/governance/__tests__/knowledge-facts-section.test.ts`：区块渲染读数与骨架节点、点击展开调用 expand、失败态与 unavailable 态。
6. **入账与文档**
   - 吸收总账表一加 L053 行（`0/2/0/0/0`，成色 `0/2/0`，默认行为变更「无」）；表二 P234、P235 行「处置」改为「吸收」并在事项末尾记本轮落地与边界（P223/P236 等其余 P 项保持记档待定）。
   - `docs/DESIGN.md` 4.7 节补知识事实层与知识中间层两句；`custom/server/AGENTS.md` 关键域索引登记 `knowledge/` 行；重跑 `node scripts/maintenance/gen-doc-indexes.mjs --write`；同步 `docs/manuals/aistudio-technical-whitepaper.md` 行号引用与 `custom/__tests__/aistudio-technical-whitepaper.test.ts` 映射（因 DESIGN 增行偏移）。
   - 不改 `vendor/`、`patches/`、`runtime/`、宿主 `~/.hermes/` 安装树；不新增门/脚本/账本/npm script/路由挂载补丁（只往已挂载的 harness 控制器加读路由）。

## 决策记录

| 编号 | 决策 | 备选 | 理由 |
|---|---|---|---|
| D1 | 本批收缩为「静态代码事实＋中间层树与核验」，不抽运行日志、不抽业务规则矩阵、不做模型参数内化 | 全量落 M30/M31/M32，或继续挂账 | 静态源码与配置可从本仓真实文件确定性抽取、可测试；日志与业务规则缺统一来源与格式，模型内化不在本仓能力边界；收缩比在规格与总账写明，不留空壳 |
| D2 | 事实层读时实时抽取、不落盘快照；控制器按「根＋scope」缓存 30 秒 | 落 JSON 事实库并加同步任务 | 落盘会造第二事实源（与 `specs-index.ts` 不落盘同纪律），且同步任务要新增定时机制；读时抽取对单仓规模足够，缓存只挡面板连续请求 |
| D3 | 只提供只读端点与只读区块，不改默认行为、不新增门 | 把核验失败接入执行门或自动改知识节点 | 核验结果依赖锚点质量，先作为治理读数暴露；按吸收规程只读诊断「默认行为变更」记无、成色最高机制 |
| D4 | 导入与符号抽取用零依赖行级正则，不用 TypeScript 编译器 API | 引入 `typescript` 做 AST 解析 | 服务端运行包不保证带 TS 编译器（devDependency）；行级规则确定性好、锚点行精确、可单测；局限（跨行复杂导出、动态 require）写入模块头注，不宣称完整语义图 |
| D5 | 双轨核验以代码事实为准：缺路径/符号/环境变量判 stale，行号漂移只注记 | 行号不一致即判 stale | 文章明确「以代码事实校准细节」且锚点应容忍行移动；否则每次插行都制造 stale 噪声 |
| D6 | 专家骨架走可选 JSON（环境变量指定路径），未配置时退回算法树 | 在 API 接受任意路径或写面 | 骨架是知识中间层 10% 人工输入，放环境变量指定文件不增写路由；坏档记 problem 回落，不阻断读面 |
| D7 | 扫描范围默认 `custom`，根可由 `KNOWLEDGE_FACTS_ROOT` 指定；scope 只许根内相对路径，文件上限与截断披露 | 允许请求传任意绝对路径 | 主机本地任意目录读取属安全风险；默认 `custom` 覆盖本仓服务端与客户端约 2,900 文件，单次扫描可控 |
| D8 | 客户端只加一个只读区块，不改动已有知识图谱区块 | 复用 KnowledgeGraphSection 加标签页 | 板级 KG 是看板任务事实，语义不同（先例 domain-readiness 单独区块）；单区块不新增面板路由与依赖 |
| D9 | 本批成色记「机制落地」，不宣称效力落地；P223（轨迹回流校准）与 P236（代码库 AI 健康度评分）继续挂账 | 顺带做健康度评分 | 本批核验器尚未接在线轨迹观察；健康度评分需先定维度与基线，不与本批混做；成色按实情记 |
| D10 | 事实层与 `skills/swarm-yuan/scripts/relations-extract.sh` 各自服务对象不同，不合并实现，但共享关系边 JSON 形状（`from/to/kind/evidence`）并以本模块头注互指 | 复用生成期脚本输出作为唯一事实源 | 生成期脚本产出在目标技能目录且只覆盖生成时刻；服务端事实层要读实时源码、含符号与 env 映射；两者用途不同，合并会把生成器耦合进服务端，故只在形状和边界上对齐 |

## 验证

目标测试（worktree 内）：

```sh
npx vitest run \
  custom/server/knowledge/__tests__/code-facts.test.ts \
  custom/server/knowledge/__tests__/knowledge-tree.test.ts \
  custom/server/harness/__tests__/knowledge-facts-routes.test.ts \
  custom/client/governance/__tests__/knowledge-facts-section.test.ts \
  custom/server/harness/__tests__/harness-controller.test.ts \
  custom/__tests__/absorption-ledger.test.ts \
  custom/__tests__/aistudio-technical-whitepaper.test.ts
npm run typecheck:harness
npm run typecheck:client:ratchet
```

用例清单：

1. `extractCodeFacts`：TS 文件导出函数/const 箭头/interface/type 与内部相对导入解析（含 `.ts` 补全与 `/index`）；外部包导入标 `external:true`；Python `def/class` 与相对导入解析；Vue 文件中的脚本符号识别；`process.env.X` 与 `import.meta.env.VITE_X` 归到最近声明符号；同一事实不重复；证据行号与本行一致。
2. `scanRepoFacts`：tmpdir 中写多文件（含跳过的 `node_modules` 文件与二进制式路径），断言扫描文件数与跳过数；scope 为 `../x`、绝对路径、NUL 时 `available:false` 且问题清单点名；`maxFiles` 触发时 `stats.truncated=true` 并记 problem。
3. `buildKnowledgeTree`：无骨架树按目录组织、根与文件节点带锚点；给专家骨架时 `match.pathPrefix` 挂载最深匹配节点、未匹配文件进未归类而不是丢弃；骨架节点无匹配文件也保留。
4. `expandKnowledgeTree`：根骨架 depth=1 只回一层；`depth=2` 回两层；budget=200 截断并标 `stopReason:'budget'`；`includeDetail` 仅目标节点带 detail 且超预算截断；不存在节点返回 null。
5. `verifyKnowledgeNode` / `verifyKnowledgeTree`：路径/符号/环境变量全部命中 → verified；路径缺失、符号缺失、envKey 缺失分别判 stale 且 reasons 点名；行号变化但符号仍在 → verified + lineDrift 注记；无锚点 → unverifiable；树级汇总计数与逐节点一致。
6. 路由：`GET /api/harness/knowledge-facts` 200 `ok:true` 且 stats/skeleton/verification 结构齐；scope 逃逸 400；`expand` 节点不存在 404、budget 生效；两次请求结果一致（缓存不污染）。
7. 客户端：区块渲染 summary 数字与骨架节点标题；点击展开按钮调用 expand API 并渲染子节点；错误态与 `available:false` 文案可见；i18n 中英词条成对。
8. 变异探针：把导入解析改为始终 external → 用例判红；把 verify 的缺失路径分支改成 verified → 用例判红；把 expand 的 budget 比较去掉 → 用例判红；恢复后全绿。
9. 真实读数：对 AIStudio 仓 `custom` scope 实跑扫描与展开一次，记录文件/符号/导入/env 映射数与耗时。
10. 安全与边界（独立审查后补）：scope 命中跳过目录（`vendor`/`node_modules`/`.claude/...`）被拒、scope 为符号链接或解析后越出根被拒、`custom/server` 骨架前缀不吞 `custom/server2`、预算超限立即停止遍历（不再追加兄弟）、注释内声明/导入/env 不误抽、`import.meta`/`import(` 不触发跨行误配、嵌套骨架总数上限、缓存对 scope 归一化且骨架 mtime 变更即换键。

实施后回填读数（2026-12-18，分支 `feat/knowledge-fact-layer`，基线本地 main `ef3513226c`；本地 main 领先 origin/main `7582733c6a` 41 个未推提交，故从本地 main 起分支）：

- 目标测试：新增 4 文件 34 例全过——`code-facts.test.ts` 10、`knowledge-tree.test.ts` 12、`knowledge-facts-routes.test.ts` 7、`knowledge-facts-section.test.ts` 5；回归面 `custom/server/knowledge/__tests__/`（含新增 2 文件）全过、`harness-controller.test.ts` 15 例、`absorption-ledger.test.ts` 17 例、`aistudio-technical-whitepaper.test.ts` 6 例全过。
- 类型检查：`npm run typecheck:harness` 通过（退出 0）；`npm run typecheck:client:ratchet` 通过（合并档回归同面读数）。
- 变异探针三道（改源跑对应测试后恢复，恢复后全绿）：导入解析强制走 external → `code-facts.test.ts` 3 失败/7 通过；核验缺路径不再判 stale → `knowledge-tree.test.ts` 2 失败/10 通过；展开预算判断禁用 → `knowledge-tree.test.ts` 2 失败/10 通过。
- 独立审查：提交前过一轮只读审查，报出并已修复四类 P1（scope 符号链接越界与跳过目录可被 scope 绕过、骨架前缀无路径边界、缓存无上限且骨架 mtime 变化仍命中旧项、scope 归一化缺口）与 P2（预算截断后继续追加兄弟、`import.meta`/注释误抽、嵌套骨架总数无上限、客户端问题清单截断项被挤出、`available` 语义不一致）；对应测试见用例清单第 10 项。
- 真实读数（worktree 内 `npx tsx` 实跑 AIStudio `custom` scope，2026-12-18，主机负载约 100 时测得）：扫描 3051 文件（跳过 165，未截断；ts 2619／vue 396／js 32／py 4），符号 17,227（导出 9,514），导入 13,333（内部 5,826／外部 7,507），环境变量引用 2,912（440 个键）；扫描 1,798 ms、建树 20 ms、树级核验 20 ms、根骨架展开 <1 ms；树级核验 23,773 节点（verified 23,190、stale 0、unverifiable 583 为无锚点的根/目录节点；锚点 23,190、missing 0、lineDrift 0）；根骨架 9 个顶层节点。
- 隔离环境真实浏览器走查（`scripts/regression/run-ide-smoke-face.mjs --face knowledge-facts-walkthrough --probe /tmp/knowledge-facts-walk/probe.mjs --isolated`，Edge 无头 1440×1000，2026-12-18，总耗时 85 秒、后端冷编译 71 秒）：16 项探针全过。读数与 API 一致（范围 custom、文件 3051、符号 17227、内部导入 5826、环境变量引用 2912、已核验 23190、过期 0、未核验 583）；骨架 9 个节点；点开 `__tests__` 后 detail 显示子节点清单、子节点 7 项（预算 2000 截断并显示提示）；再次点击收起；区块 586.5×869.8 像素、scrollWidth 585 = clientWidth 585 无横向溢出；页面无未捕获脚本错误。截图与探针台账在 `/tmp/knowledge-facts-walk/`（`expanded.png`、`ledger.json`）。
- 文档/门禁：`gen-doc-indexes --check` 0 problem（931 份规格）；`governance-lint --budget` 0 problem（51 既有 warning）；`api-contract.mjs write --yes` 重登记端点 1440（新增两条 GET，access null）。
- 合并档回归（`npm run regress -- --scope merge`，2026-12-18 19:50 起，日志 `/tmp/knowledge-facts-walk/regress-merge-2.log`）：16 面 15 通过 1 失败 0 未执行——`vitest` 面 1388 文件通过、6 跳过，12217 用例通过、15 跳过（385.76 秒；用例数较上轮 12183 多 34＝本批新增 34 例），`typecheck-harness` 9 秒、`typecheck-client` 52 秒、`py-runtime` 28 秒、`py-team` 212 秒、`yuan-registry` 34 秒、`governance-budget` 2 秒、`merge-invariants` 4 秒、`build` 26 秒、`bundle-budget` 0 秒、`release-check` 6 秒、`catalog-check` 1 秒、`qgate` 13 秒、`friction-evolution` 4 秒、`sim-gates` 132 秒（31 文件 383 例）均通过；唯一失败面 `dependency-audit`（223 秒）报「studio／ycode 共 0 ＋ 19 条清单失效」＝已知 P210 审计源不可达假读数，非本批改动面。随后单独复跑 `node scripts/dependency-audit.mjs --json` 通过（退出 0：studio 10 条＝清单内 7＋新出现 3、ycode 22 条＝清单内 15＋新出现 7，高危/严重均 0，元数据 19/19，stale 0）；该单独复跑与其余 15 面不是同一次运行。

## 任务卡七项

### 业务完成条件

- 只读端点 `GET /api/harness/knowledge-facts` 与 `/knowledge-facts/expand` 可用；可对根内选定 scope 产出确定性代码事实（文件、符号、内部导入边、环境变量→符号映射）与骨架/渐进展开视图。
- 专家骨架可选输入生效（坏档回落并披露）；双轨核验能区分 verified/stale/unverifiable 并报告行号漂移。
- 治理工作台「组织与知识」页签出现只读区块，显示真实读数并可展开骨架节点；无读数或失败不造假。
- 吸收总账 L053 与 P234/P235 落地记录在位，`absorption-ledger.test.ts` 全过；DESIGN 4.7、AGENTS 域索引、机械索引与白皮书行号同步。

### 输入与来源

用户 2026-12-18 指令「深入调研 https://mp.weixin.qq.com/s/GIFC1_xZw5BvIQF6l5-lVg 完善AIStudio」；同文转载核对基于 L052 存档 `~/.hermes/shared/research/20261218-taobao-ai-native-rd/`（`ARCHIVE.md`、`REPORT.md`、`raw/`）与本轮抓取页面（mid 2247563032）；仓内既有实现：`custom/server/knowledge/*`、`custom/server/harness/harness-controller.ts`、`custom/client/governance/*`、`skills/swarm-yuan/scripts/relations-extract.sh`（形状参照）、`docs/DESIGN.md` 4.7、`docs/superpowers/specs/2026-12-18-taobao-ai-native-rd-absorption.md`、`team/shared/research/absorption-ledger.md`。

### 工作流边界

在独立 worktree `.claude/worktrees/knowledge-fact-layer` 做；只改 `custom/server/knowledge/`、`custom/server/harness/harness-controller.ts`、`custom/server/harness/__tests__/knowledge-facts-routes.test.ts`、`custom/client/governance/api/harness.ts`、`custom/client/governance/i18n.ts`、`custom/client/governance/components/KnowledgeFactsSection.vue`、`custom/client/governance/__tests__/knowledge-facts-section.test.ts`、`custom/client/ia2/views/gov/GovOrgKnowledgeView.vue`、`custom/server/AGENTS.md`、`docs/DESIGN.md`、`docs/manuals/aistudio-technical-whitepaper.md`、`docs/manuals/aistudio-design-document-index.md`、`custom/__tests__/aistudio-technical-whitepaper.test.ts`、`docs/superpowers/specs/2026-12-18-taobao-knowledge-fact-layer-absorption.md`、`team/shared/research/absorption-ledger.md`、`registries/server/api-contract.json`（新增读端点随 `api-contract.mjs` 重登记）；不碰 `vendor/`、`patches/`、`runtime/`、宿主 `~/.hermes/` 安装树；不改 `team/version.json`、不新增门/脚本/账本/npm script。

### 工具与副作用

git worktree、vitest（目标测试）、`npm run typecheck:harness`、`npm run typecheck:client:ratchet`、`node scripts/maintenance/gen-doc-indexes.mjs --write`、`node scripts/api-contract.mjs write --yes`（如端点登记有变化）、`npm run regress -- --scope merge`、隔离环境真实浏览器走查。副作用：读请求做有界目录扫描并有 30 秒内存缓存；无写盘、无外部调用、不改既有默认行为；提交钩子写规格内容收据。

### 结果与证据

见「验证」段回填的目标测试、类型检查、变异探针、真实读数、浏览器走查与合并档回归。

### 异常与恢复

- 扫描目录不存在、scope 非法或文件读失败：返回 `available:false` 或 problem 清单，不抛未捕获异常；测试覆盖 scope 逃逸与截断。
- `KNOWLEDGE_FACTS_SKELETON` 文件缺失或 JSON 非法：记 problem 并回落算法树，不阻断读面。
- `expand` 节点不存在：404，不返回空 200 假装成功；预算/depth 参数越界夹取而非报错。
- 缓存与测试隔离：不同根/scope 用不同键；测试清缓存，避免跨用例假命中。
- 若 DESIGN 增行导致白皮书守门偏移：同步白皮书引用与测试映射后再提交；不合入带病改动。

### 验收反例

- 导入说明符解析失败时把所有相对导入都标成 external 仍判绿——不通过。
- `verifyKnowledgeNode` 在路径缺失或符号缺失时返回 verified——不通过。
- `expandKnowledgeTree` 超出 budget 仍把全部节点吐出且 `truncated` 为 false——不通过。
- 扫描上限截断但 `problems` 无任何披露——不通过。
- scope 传 `../` 仍能读到根外文件——不通过。
- 客户端无读数或失败时仍渲染 0 计数或空骨架当正常——不通过。
- 新增路由手写 `ctx.body = { ok: false ... }` 或写入磁盘——不通过。
- 只改代码不改吸收总账/P 行/设计文档/索引/白皮书——不通过。

## 设计文档影响

DESIGN_SYNC: touched

- `docs/DESIGN.md` 4.7 节：补知识事实层与知识中间层的运行期能力描述（实时确定性抽取、骨架与渐进展开、以代码事实为准的双轨核验、只读不落盘），并指向 `custom/server/knowledge/code-facts.ts` 与 `knowledge-tree.ts`。
- 因 `docs/DESIGN.md` 增行，`docs/manuals/aistudio-technical-whitepaper.md` 中指向 DESIGN 的行号引用与 `custom/__tests__/aistudio-technical-whitepaper.test.ts` 的落点映射同批更新。
- `custom/server/AGENTS.md` 关键域索引登记 `knowledge/` 行；`docs/manuals/aistudio-design-document-index.md` 由生成器重写。
- `team/shared/research/absorption-ledger.md` 表一 L053、表二 P234/P235 处置改为吸收并记落地边界；不改 L052 历史裁决行。
