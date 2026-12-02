# 2026-12-03 合并档回归修复批（v0.8.35/v0.23.6 换血后对账）

> 状态：已落地（九个败例文件 100/100 过；docs:check、release:check、dependency-audit、catalog-check 四面复绿）。触发：合并档回归 16 面 4 败（vitest 内 12 例／dependency-audit／release-check／catalog-check）。本批不触 vendor 基线与补丁。

写给谁看：本仓 AI 会话与接手者，判断四红面各自的根因、修复落点与复验读数。

## 变更

1. **vitest 12 例（9 文件）分类修复**：
   - **v0.23.6 tools→agent 迁移引用面（3 处）**：`simharness/aipay-agent-sync.sh` 的 `AGENT_PREFIXES` 补齐 inject.mjs 路由表同批新增的三前缀（`approval/`、`tests/approval/`、`completion_contract.py`，双向相等守门抓住的镜像漏同步）；`runtime/governance/action-contracts.yaml` 的 delegate 契约 owner/upstream 锚点 `tools/delegate_tool.py`→`tools/delegate_task_tool.py`；`config/coding-backend-absorption.json` 14 处证据锚 `tools/subagent_worktree.py`→`agent/subagents/worktree.py`（新家经 v0.23.6 树 ls-tree 与消费方 child_run.py 双证）。
   - **断言适配（3 文件，语义不变）**：`coding-launch-fourmode.test.ts` 四处断言随 766 的撞名改名字段（`nativePermissionMode`，避让上游 v0.8.35 permissionMode，见 spec 2026-12-02-tech-ledger-latest-compat 验证段第 2 条）同步；`s3-feature-gates.test.ts` 的 ekko 卡片断言改多行属性形态（v0.8.35 AgentManagerView 分组列表重构，门条件 `features.ekko && ekkoMatches` 语义=原开关门＋分组匹配收窄）；`history-dangling-links.test.ts` 的 541 断言改对象式 push（v0.8.35 调用点带 state 载荷，路径式导航语义不变）；`governance-contracts.test.ts` 验证器锚点随契约新家。
   - **手册版本投影残留（4 文件 9 处）**：完整培训手册 HTML（yuan v2.105.0、基线行 0.8.35/0.23.6）、交互培训页（swarm-yuan v2.105.0）、swarm-yuan 技术指南 HTML（v2.104→v2.105 ×5）、研发指南 md（当前版本行 v2.105.0）——均系台账批进位时漏改的当前值声明。
2. **release-check／路由投影（131→130）**：根因是 docs:sync 首跑在合并后未注入的 pristine 树上执行（v0.8.35 pristine 含 `hermes.history` 两路由，注入后 539 的路由删除 hunk 落位即消失，另加 catch-all 重定向）——`docs/manuals/aistudio-training-and-user-guide.md` 投影块按注入终态重写为 routes=130（与 v1.0.22 时代投影一致），`route-manifest` 对账同口径转绿。
3. **dependency-audit（19 条 blocking→0）**：npm 通告库漂移（cross-spawn ReDoS、ws DoS、tar GHSA 批次），两 vendor 树依赖面零变化非本轮引入；`config/accepted-vulnerabilities.json` 14→32 条（ycode 15 条挂 N35-10 同类、studio 3 条开新挂账 N37-1），元数据完整度 32/32。挂账台账 `2026-12-03-deps-advisory-pending-batch.md`（N37-1：studio 3 条随下次基线换血逐条退役）。
4. **catalog-check**：本机 ZCode.app 自动更新到 4.1.2（超出钉版 4.0.0，机器面漂移），按检查器指引 `catalog-check --refresh` 重建快照 `docs/superpowers/notes/zcode-412`（7977 键/111 命名空间）。
5. **文档索引**：新增两份 spec（本批与 N37 台账）后 `gen-doc-indexes --write`，设计索引 826 份全链接。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 断言随重锚适配而非回改补丁 | 三处断言锚定的 fork 语义（ekko 开关门／路径式导航／四挡字段）在 v0.8.35 新形态下全部存续，变的是调用形状与字段名（撞名避让是既录决策） | 回改补丁凑字面（否决：语义已对，改字面是假修复） |
| D2 | dependency-audit 走已接受清单扩容而非升依赖 | 两 vendor 树依赖零变化（本批核实），红因是通告库漂移；机制设计即为此场景（清单外新通告须显式裁决入库） | 升级依赖（否决：钉版纪律禁止批量升 vendor 内依赖） |
| D3 | catalog 快照按本机 4.1.2 重建 | 检查器语义是「本机安装版对快照」；本机 app 自动更新非本批可控 | 忽略该面（否决：fail 门不允许跳过） |

## 验证

1. 九个败例文件单跑：100/100 过（2026-12-03，vitest 2.6s）。
2. `npm run release:check`：四模块全绿（cockpit=0.8.35-studio.1 agent-teams=v0.23.6-team.1 ycode=4.0.0 yuan-skill=v2.105.0）；docs:check routes=130 一致。
3. `node scripts/dependency-audit.mjs`：studio 清单内 4／新出现 0；ycode 清单内 28／新出现 3（高危/严重 0）；完整度 32/32。
4. `npm run catalog-check`：OK 4.1.2 与快照一致。
5. 合并档整档复跑读数随回归批回填。

## 设计文档影响

DESIGN_SYNC: none —— 本批全部为回归对账修复（引用路径、断言形态、清单扩容、投影块、快照），无设计语义变更；已接受清单与 catalog 快照属运维载体，不触设计正本与总账。
