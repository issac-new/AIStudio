# 2026-12-11 台账点名刷新、studio v0.8.40 换血与 R158 运行时刷新

> 吸收总账：L045（本批）
> 状态：进行中（验证读数分批回填）。
> 依据：用户 2026-12-11 指令「更新台账中的所有清单组件及运行时、skill、上游调研物等到最新版」；范围按项目规则记忆 update-round-scope-all-baselines-latest（2026-12-06 立法）：全部调研基线＋运行时依赖到最新并消化差异，delta 调研视为已放行。同型先例：`2026-12-06-tech-ledger-refresh-studio-v0839.md`（L038）。

写给谁看：本仓 AI 会话与后续接手者，用来判断这一批把哪些组件升到了哪一版、哪些只记账不动、凭什么这样判。

## 变更

1. **hermes-studio 基线 v0.8.39 → v0.8.40**：releases/latest（2026-12-09T02:34Z 发布）对应 `3dcc06c07f`（轻量 tag＝发布准备提交，v0.8.40^{commit}）。谱系前进 4 提交、52 文件、+713/−723。主题（四提交）：star 邀请面整体重构（#3976，删除 useStarInvitation.ts 与 star-interactions.ts，清全部挂点）；ekko-agent 技能发现改逐轮生效（#3981，新增 profile-skill-discovery.test.ts）；Hermes 1.0 MCP 管理与桌面 runtime 打包（#3983，bridge_mcp.py 双态抽象、bridge_server 端点改走 runtime 对象）；版本收口（#3984，manifest+openapi 版本串与 11 locale changelog 四条）。依赖 lock 零实质变化（4 行版本串）、无测试删除、与 custom/ 扩展点（路由/CSP/插件 catalog）零交叉。
2. **补丁重锚（预判 4 枚高危，来自三口径反查）**：042（desktop package.json 版本串上下文——把版本行从 hunk 上下文摘除）、539/541/551（deadnav 修复族——上游拆了 star-visit 门控；「路径化 history 链接」意图仍有效，合并改写剥掉 star-visit 行保留 path 化；541 的 useStarInvitation.ts 段随上游整删消亡）。其余 93 对碰撞逐一验证 hunk 不交叠，低风险。
3. **hermes-agent 维持 v1.0.0（`2e0157dd93`）**：上游无 v1.0.0 之后的新版本 tag（最新 tag 仍 waived-rc.3-v1.0.0-1）；main 领先属 canary 流不追。
4. **zcode 维持 4.2.0（`82a618d4`）**：上游 main HEAD 与钉版同提交（ls-remote 实测）。
5. **技术组件台账按当日实测刷新**：58 条活跃线复测（采集窗 2026-12-10T16:30Z 起，通道 gh api/npm/PyPI/三家闭源 changelog），31 行移动（发版 9 行、主干前进 22 行）、27 行零变化；7 条 RETIRED 线零复活；Qwen-Planner-Agent 进入临线窗（12-25 到 90 天线）。判级升 🔴 9 条同轮派 delta 调研（分三波每波 ≤3）：semantica、OpenExecutive、LoopForge（第一波）；HelixHarness、x402、shirudo（第二波）；pi-harness、Sage、MiniMax Code（第三波）。报告存仓外 `/Volumes/nvme2230/home-lab/aistudio-delta-evidence-20261211/<线名>/REPORT.md`。
6. **swarm-yuan 运行时注册表刷新轮（R158）**：`skills/swarm-yuan/assets/registry/runtimes.tsv` 22 行用 `scripts/upstream-probe.sh --json` 探针复测，移动行进位，重渲 `docs/upstream-baseline.md`，写 `docs/research/R158-runtime-refresh.md`；技能版本进位（有无吸收落地定修订/次版本号）。
7. **本机面**：rea 7.0.0→7.1.0、Kuna wrapper v1.1015→v1.1017、agent-desktop 1.4.0→1.4.1 三件落后按台账只登记，实际升级属宿主操作（update-round-scope 记忆口径：在产工具升级属宿主操作），列宿主待办交用户。swarm-yuan 注册表行内本机已装工具（claude-mem/ruflo/graphify 等）按 R 轮惯例备份后升级。
8. **依赖审计复扫**：换血后复扫 studio、Ycode 两面，读数入验证段。
9. **版本载体传播**：驾驶舱 0.8.39-studio.1→0.8.40-studio.1（RELEASE-NOTES.md、RELEASE-MANIFEST.json modules.cockpit、设计正本 §5.4 基线表、设计总账 §C、README 与 AGENTS 基线行、vendor/VENDOR.md 钉版行与升级批注、手册驾驶舱版本句）；agent-teams=y1.0.0-team.1、ycode=4.2.0、yuan-skill 随 R158 进位后同步。
10. **验收口径**：换血看入库子树对象等于上游标签树（`HEAD:vendor/hermes-studio` == `v0.8.40^{tree}`）、净重放零失败、二次注入幂等；台账看逐行实测读数；注册表看渲染一致性与技能自检；版本载体看 `npm run release:check`；整批看合并档回归。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | studio 跟 releases/latest＝v0.8.40，不追 main 头之外的 2 提交（#3994 App token 自动刷新、#3986 /v1/models 上下文长度通告） | 既有纪律：桌面发布线以 releases/latest 为准（L038 D1、L035 D1 同型）；领先 2 提交属发布后主干流 | 追 main 头 3fec2a68b（否决：未发版流不追，两提交随下版进来） |
| D2 | hermes-agent、zcode 两树维持 | agent 无新发布 tag；zcode main 与钉版同点（ls-remote 实测） | 追 canary（否决：未发版流不追） |
| D3 | 9 条 🔴 全部同轮派 delta 调研，分三波每波 ≤3 | 用户 2026-12-06 立法：跨判级阈值的调研线同轮做源码级 delta、不留待放行；台账派卡分波纪律（≤3） | 只做有仓内消费面的行（否决：用户指令对象是「所有调研基线」） |
| D4 | rea/Kuna/agent-desktop 三件落后只登记不升级 | update-round-scope-all-baselines-latest 记忆：在产工具（Kuna 等本机部署件）只登记版本，升级属宿主操作 | 本会话直接升级（否决：宿主面另有在途收口纪律，且 12-06 Kuna 升级由 N39-5 专项批做） |
| D5 | semantica 升级门重裁并入第一波 delta 卡 | 12-03 裁决「0.8.0 升级门回停」的前提（无 0.8.0 版本）已被上游发版打破；v0.8.0 是安全版（补 7 个 GHSA），门必须重裁 | 维持回停（否决：安全通告积压不裁=盲区） |
| D6 | 复用 vendor-sync/inject/探针/既有测试链，不新增治理机制 | 现有机制可承载（L038 D8 同型） | 新增守门（否决：触发机制预算） |
| D7 | R158 版本进位规则：移动行有吸收落地→次版本号，仅基线进位→修订号 | R157 先例（D4：四行基线进位→v2.107.2 修订号） | 恒进次版本（否决：无吸收时名不副实） |

## 验证

- [x] 变更 1/2（读数采集于 2026-12-11，worktree feat-ledger-refresh-v0840）：整树替换后入库子树对象 `HEAD:vendor/hermes-studio`＝`9f1b3b8d7b247431e17a77e3a0fe68fcb658f7cf`＝上游 `v0.8.40^{tree}`（逐字节相等）；staged 差量 52 文件 +713/−723 与上游 diff 精确吻合。补丁重锚 4 枚（042 版本串上下文改值保留行、539 摘 `historyListVisit.value = 0` 上下文行、541 摘已删文件 useStarInvitation.ts 段、551 摘 `state: { starListVisit: … }` 上下文行——path 化意图全保留，541 由双段缩为单段）；三口径反查其余 93 对碰撞逐一验证 hunk 不交叠零失配。验证通道：/tmp 隔离点逐枚 `git apply --check`＋三枚串行实apply（模拟注入序）；clean 后全量 inject **533/533 applied 零失败**，二次注入幂等（noop complete）；`typecheck-client` 面棘轮 17≤17。
- [x] 变更 5（读数采集于 2026-12-11）：58 线复测落账（§二-16 批注＋§三 31 行改写＋§六命令块＋勘误 #30）；守门 `absorption-ledger.test.ts` 17/17。delta 九线全部完成（报告仓外 `aistudio-delta-evidence-20261211/`）：落地三件——push 前脏文件检测（LoopForge c601400→`verifyCleanWorktree`＋verifier 接线，负例 6 例＋探针自验）、审批指定确认人服务端强制（LoopForge 4405099→`isDesignatedApprover` 对照，负例 3 例＋探针自验）、claim-check 判例 v1.5.0（OpenExecutive #1248/#1237 正身落点）；目标测试 24/24 过（提交 bdb551b、0971f63）。OpenExecutive #1255/#1226+#1258 无干净本地对应物诚实记档（P172/P173）。必吸收级挂卡 11 条＋收缩吸收 1 条进 L045 表二 P172-P188。semantica 升级门重裁＝维持停，新理由＝pillow 共享载体红线（venv.py311 现 12.3.0 < v0.8.0 要求 13.0）＋桥接解释器断链（`semantica-client.ts:46` 解析已不存在的 venv 路径，studio-decisions 自 2026-10-12 零写入无人发现）——断链修复列复盘批候选（P185）。
- [x] 变更 6/7（2026-12-11 R158 收口）：22 行注册表 11 行进位（graphify 0.9.129、claude-mem 17.3.2、ocr 1.14.11、comet 0.5.9、codex-security 0.13.0、ruflo 3.85.6、impeccable cli-v4.13.7、claude-code 2.1.341、codex-cli rust-v0.175.0、pi v1.9.0、gstack v1.109.3.0 tip c5ac3d0d——gstack 为探针四段版本 regex 失配下的实测新发现，regex 修正记档待定）；semantica 停升如实记档；吸收落地 0、等效印证 3（claude-mem #6844 租户隔离、ruflo #5277 传输策略绕行、impeccable #1984 沙箱边界）；本机 5 件升级回读绿（claude-mem/ruflo/comet/codex-security/graphify，备份 `~/.backup/zcode-tools-20261211/`）；技能版本 v2.107.3→v2.107.4（吸收落地 0→修订号）；验证全绿：registry-render --check、探针复测 11 行归一 OK、self-check rc=0、test-registry 13/0、test-doc-numbers 256 断言 0 失败。team 钉版第三次复测 14/14 零变更（d4ff923）。
- [x] 变更 8/9/10：`release:check` 四模块对账全绿（cockpit=0.8.40-studio.1、agent-teams=v1.0.0-team.1、ycode=4.2.0、yuan-skill=v2.107.4；手册投影块 docs:sync 重写）；合并档回归读数见合并提交说明。

## 设计文档影响

DESIGN_SYNC: touched（docs/DESIGN.md）

- §5.4 基线表驾驶舱行 0.8.39-studio.1→0.8.40-studio.1；设计总账 §C 同步。行数不变（白皮书锚点引用行数）。
- 其余无。
