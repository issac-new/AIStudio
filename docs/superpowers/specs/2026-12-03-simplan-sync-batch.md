# 2026-12-03 推演方案程序同步与 mx CLI 输出根治批

写给谁看：本仓 AI 会话与后续接手者，用来判断本批改了什么、为什么、凭什么可以合入。

## 变更

1. **推演方案与程序基面同步**（用户指令「全流程推演方案及程序也要同步调整修改」）：方案正本 `docs/superpowers/specs/2026-10-05-mux-v8-fullflow-plan.md` 运行基面 callout 进位 v0.23.6／v0.8.35、H-1 判收口；§5.11 扩至十九组；新增 §5.20（L034 批吸收与部署冒烟条款四条）；§2.5 评测面行补摩擦候选发现。`simharness/README.md` 运行基面 callout 同步。
2. **探测组 19（l034-faces）**：`simharness/mux/mx-capability-probes.mjs` 扩至十九组——sim-launch status 只读面（enabled/lastStopAudit 在位）、/stop 拒止负例（403/409）、摩擦候选发现可用性语义（available 如实、降级带 note 不伪造）、source 越界 400 负例；dispatch-origin 属服务层（origin 必填），验证归单测守门，不设探针。`simharness/tests/capability-probes.test.ts` 组名数组与用例名同步。
3. **mx CLI 静默丢输出根治**（合并档回归 sim-gates 面 9 连败的真因）：`scripts/lib/cli-contract.mjs` 新增 `writeOut/writeErr`（writeSync 落 fd，管道慢消费不丢缓冲）并接入 emitResult/emitEvent/fail；`mx-dup-ratio.mjs`／`mx-mutation-score.mjs` 输出改走同步写，入口判定改 realpath 比对（符号链接检出下 import.meta.url 与 argv[1] 链接形态分歧会静默跳过 main）。
4. **手册与清单同步**：`aistudio-operations-reference.md` 四处锚点重算（sim-launch start/stop/SIM_HARNESS_LAUNCH 行、deploy 脚本主循环与冒烟探针区）＋stop/stop-audit 新语义＋部署冒烟命令表探针描述＋§13.2 摩擦候选发现只读探针；`aistudio-feature-inventory.md` friction 行补「找出可疑会话」候选发现并重算锚点。
5. **合并档回归两红修复**：白皮书 `kanban_db.py` 锚点 3753-3790→3712-3761（覆盖层模板重放致函数位移，守门 `aistudio-technical-whitepaper.test.ts` 落点表同步）；架构棘轮 K19 上限 1072→1073（L034 批 discovery.test.ts 夹具字面量 +1，归因注记随批）。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | mx CLI 输出改 writeSync 而非改测试的 JSON 解析容错 | 测试原样暴露了真实缺陷（CLI exit 0 零输出）；容错解析会把静默丢输出洗成通过，违背「探针零匹配等于没检查」 | 测试侧放宽解析（否决：掩盖缺陷） |
| D2 | dispatch-origin 不设探针 | §5.11 立条背景是「只有 HTTP 面没有 UI 承载」；origin 强制在服务层函数签名（编译期三派发方声明），已有 12/12 单测守门，探针只会重复单测 | 硬造 HTTP 面（否决：为凑组数造无意义探测） |
| D3 | 棘轮按既定口径进位 +1 并落归因注记 | 批四/批五先例：断言与夹具字面量计数入棘轮、归因随批；L034 新增为测试夹具形状字面量，非 HTTP 失败体 | 改写 discovery.test.ts 避开字面量（否决：为计数游戏改写测试语义） |
| D4 | 白皮书锚点整段重算而非行内追加保行数 | 漂移源是 kanban_db.py 模板位移（覆盖层重放），不在 DESIGN.md；守门断言的是落点表与文档引用的双向一致 | 行内追加保持行数（否决：漂移不在该文件，无从保） |

## 验证

1. sim-gates 面（`bash simharness/tests/run-gates.sh`）worktree 实测：修复前 9 败（mutation-dup-tools 全文件，CLI exit 0 零输出），修复后 **379/379 全过**（exit 0）。
2. capability-probes 单面：**2/2 过**（含组 19 四探针正负例）。
3. 白皮书守门＋棘轮单面：**13/13 过**。
4. 合并档回归 16 面：随批重跑（结果回填本节）。
5. `npm run docs:check` 与 gen-doc-indexes：随批执行（结果回填本节）。

## 设计文档影响

DESIGN_SYNC: none——本批为推演方案/手册/清单同步与 CLI 工具缺陷根治，不触及 docs/DESIGN.md 与数字总账（swarmstudio-design-ledger）；白皮书仅锚点重算无语义变更。
