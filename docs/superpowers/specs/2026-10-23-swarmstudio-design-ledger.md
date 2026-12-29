# AIStudio 设计事实与容量基线

> 本文是《AIStudio 终态设计文档》的数字附录，不是独立设计正本。
> 核实日：2026-12-29（v1.0.39 发版批——§C 整体源码包行进 1.0.39-overlay、teams 行进 v1.1.1-team.3（宿主 12-27 之后变化回灌：770 技能文件、11 档位、4 共享、14 新文件、插件镜像刷新）、ycode 行补丁序列进到 023（node-forge 覆盖钉值 1.5.0，依赖审计面转绿）、yuan 行维持 v2.107.12；spec `2026-12-29-release-v1.0.39-overlay.md`）。上一轮 2026-12-28（v1.0.38 发版批——§C 整体源码包行进 1.0.38-overlay、teams 行进 v1.1.1-team.2（内容更新：主干隐私面清偿与守门扩面）、yuan 行进 v2.107.12（吸收轮 L064 的技能侧落地）；spec `2026-12-27-release-v1.0.38-overlay.md`）。上一轮 2026-12-26（主干隐私面清偿与守门扩面批——§A 补 12 行，收入 2026-12-07 至 2026-12-26 窗口内规格新引入、此前未入账的稳定阈值，清偿挂账 N9（规格 `2026-12-24-design-sim-plan-program-sync.md` 挂账清单）；spec `2026-12-26-main-privacy-surface-closeout.md`）。上一轮 2026-12-25（v1.0.37 发版批——§C 整体源码包行进 1.0.37-overlay、teams 行进 v1.1.0-team.2（团队包回灌内容更新，规格 `2026-12-24-team-profile-refresh.md`）、yuan 行随 R164 进 v2.107.11，其余各行持平；spec `2026-12-25-release-v1.0.37-overlay.md`）。上一轮 2026-12-24（hermes-agent v1.0.8→v1.1.0 升级批——§C hermes-agent 基线行进 v1.1.0（`064c0c9df2d`，2187 提交（95 合并）/6054 文件）、teams 行进 v1.1.0-team.1（底座升级后扩展序归 1）；spec `2026-12-24-vendor-upgrade-agent-v1100.md`；同日设计正本与推演方案程序同步批——§C 三棵基线行对照载体一致、表值未动，§A 阈值表未补窗口内新增阈值（挂账 N9）；spec `2026-12-24-design-sim-plan-program-sync.md`）。上一轮 2026-12-12 凌晨（同步升级批——§C hermes-agent 基线行进 v1.0.2（750c82d8c6）、hermes-studio 基线行进 v0.8.41（8e05bf03e）、teams 行进 v1.0.2-team.1（底座升级后扩展序归 1）、驾驶舱行进 0.8.41-studio.1，并订正 hermes-studio、yuan、整体源码包三行此前未随载体进位的表值，spec `2026-12-12-vendor-upgrade-agent-v1002-studio-v0841.md`）；上一轮 2026-12-11 午后（hermes-agent v1.0.0→v1.0.1 换血批——§C hermes-agent 基线行进 v1.0.1（1432f26bd6）、teams 行进 v1.0.1-team.1（底座升级后扩展序归 1），spec `2026-12-11-vendor-upgrade-agent-v1001.md`，其余各行持平）；同日早（台账点名刷新批——§C hermes-studio 基线行随 studio v0.8.40 换血进位（3dcc06c07f）、驾驶舱模块行随批归 0.8.40-studio.1、yuan skill 模块行随 R158 进 v2.107.4（十一行进位），spec `2026-12-11-tech-ledger-refresh-studio-v0840.md`，其余各行持平）；上一轮 2026-12-08 晚（hermes-agent v0.23.6→v1.0.0 换血批——hermes-agent 基线行进 v1.0.0、teams 行进 v1.0.0-team.1（底座升级后扩展序归 1），spec `2026-12-08-vendor-upgrade-agent-v1000.md`，其余各行持平）；同日早些时候（v1.0.29-overlay 发版批，同日 16:59 已发布——整体源码包行进 1.0.29-overlay、teams 行进 v0.23.6-team.6（spec `2026-12-08-release-v1.0.29-overlay.md`），Ycode 模块行随同日 zcode 4.2.0 同步批进 4.2.0，其余各行复核持平）；2026-12-07（v1.0.28-overlay 发版批，2026-12-08 已发布——整体源码包行进 1.0.28-overlay、teams 行进 v0.23.6-team.5（spec `2026-12-07-release-v1.0.28-overlay.md`），其余各行复核持平；同日早些时候 v1.0.27-overlay 发布，发版回归读数补入 §C 核对段，该批各行版本值仍是 12-06 核实的）；2026-12-06（v1.0.27-overlay 发版批——整体源码包行进 1.0.27-overlay、teams 行进 v0.23.6-team.4（spec `2026-12-06-n39-closeout-policies-team4.md`、`2026-12-06-release-v1.0.27-overlay.md`），其余各行复核持平；同日技术组件台账点名刷新批——§C hermes-studio 基线行与驾驶舱模块行随 studio v0.8.39 换血进位、yuan skill 模块行随 R157 进 v2.107.2（五行进位＋claude-mem 写入回执吸收，spec `2026-12-06-tech-ledger-refresh-studio-v0839.md`；台账同批新增 §3.9 Ycode 借鉴的编码工具域 14 行）；teams 行随 team.3 进位（L038 吸收四技能升版＋security-tool 缺件补入＋安装文档源码树路线订正＋宿主管线脚本同步，spec `2026-12-06-hermes-agent-local-port-and-team3.md`）；整体源码包行随发版批进 1.0.26-overlay（spec `2026-12-06-release-v1.0.26-overlay.md`））；上一轮 2026-12-04（v1.0.25-overlay 发版批——整体源码包行进位 1.0.25-overlay、teams 行进位 v0.23.6-team.2，spec `2026-12-04-release-v1.0.25-overlay`；上一轮 2026-12-03（v1.0.24-overlay 发版批——整体源码包行进位 1.0.24-overlay，发布推送 3514d9f63＋tag v1.0.24-overlay→d91942ea2，spec `2026-12-03-release-v1.0.24-overlay`）；再上一轮 2026-12-03（v1.0.23-overlay 发版批——整体源码包行进位 1.0.23-overlay，spec `2026-12-03-release-v1.0.23-overlay`）；再上一轮 2026-12-02（台账最新版与双底座换血批——§C studio/agent/驾驶舱/teams 四行随批进位，spec `2026-12-02-tech-ledger-latest-compat.md`）；上一轮 2026-11-30（文档同步批——§A 增派单器卡死告警、网关循环看门狗两行，spec `2026-11-30-docs-manual-sync-simguard-hostfix.md`；§C 各行随 2026-11-29 v1.0.22 发版批核对进位）；再上一轮 2026-11-28（谷歌 SIM 与 GUARD 吸收批——§A 增评测前预测、起草器逐题诊断与逐题读数两行，spec `2026-11-28-sim-guard-rsi-absorption.md`）；§A 跨域契约条数与团队档数是 2026-11-27 文档刷新批订正的值（`2026-11-26-docs-manual-refresh.md`）。
> 口径：区分稳定设计参数、参考部署和版本快照。
> 用途：防止同一数字在多处定义，不滚动记录开发轮次。

## A、稳定设计参数

以下数字来自已冻结的需求或现行架构契约。
变更这些数字需要先变更对应设计依据。

| 项 | 数值 | 权威依据 |
|---|---:|---|
| 功能需求 / 非功能需求 | 14 / 8 | `2026-10-16-swarmstudio-requirements-analysis.md` |
| 工作模式 | 3 | 日常、IDE、全流程推演 |
| 日常工作阶段 | 6 | 搭台、需求、设计、开发、验收、治理 |
| 推演主链步骤 / 质量门 | 26 / 6 | `2026-10-05-mux-v8-fullflow-plan.md` |
| 人工介入点 | 14 | 冻结需求与推演责任契约 |
| 运行时组件 | 5 | 驾驶舱、Matrix、hermes agent、Ycode、swarm-yuan |
| 跨域契约 | 7 | 技能供给、能力发现与委托、能力供需、任务与证据、治理与审批、推演验证、命令行与自动化（与正本 §3.9 表七行一致；此前记 5 是漏计能力供需与命令行两项） |
| 发布形态 | 4 个模块包＋1 份整体源码包 | `RELEASE-MANIFEST.json` |
| spec 强制层数 | 4 | L1 写时 / L2 提交 / L3 门禁 / L4 准入（`spec-first-lib.sh`） |
| spec 机检段落 | 4 | 变更、决策记录、验证、设计文档影响 |
| spec 校准样本下限 | 1 条 F2P | 本批 spec 决策 6（证据级校准，非执行级） |
| 命令验收器超时上限 | 30 s | 本批 spec 决策 7（默认关闭） |
| 模型波动交付防线 | 4 层 | A 完成契约（门在 complete_task 内核边界，2026-11-01 下沉）/ B 判定网 / C 能力路由 / D 补偿止损（`2026-10-31-model-resilience-hardening.md`＋`2026-11-01-dod-kernel-gate-lineage-reclaim.md`） |
| 改进实验目标数 | 2 或 3 | 质量/成本恒在，安全读数由评测 risk 断言聚合（`riskRate` → `safetyRate`）后升三目标；无 risk 断言即缺席不猜（`2026-11-03-harmony-multiobjective.md`） |
| 增益保留率阈值 | 30% | 留出增益/演化增益低于该值告警（`HARNESS2_RSI_REQUIRE_RETENTION=1` 升硬闸）；缺留出基线不给数 |
| 改进实验验证信号层级 | 5 档 | 命令验收 > 密封留出 > 历史回归 > 仅裁判判分 > 无；连续 3 轮停在裁判层即告警（`2026-10-19-harness2-improvement-workbench.md` §14.2） |
| 改进实验独立证据 | 3 类 | 噪声 δ（半极差）／等预算基线／语义等价反事实；均须真实运行，禁手填（同上 §14.1） |
| 介入决策档 | 7 | 投递／延后／合并／抑制／升级／澄清／优雅不动；四门顺序＝置信→价值成本→时机→风险，critical 必达，安全告警不接该层（`2026-11-03-proactive-intervention-governance.md`） |
| 组件库身份 | 面 key＋文件名 | `id=<kind>:<name>@<digest8>`；同 digest 幂等，同组件版本递增且旧版保留；空内容不入库（`2026-11-03-component-library.md`） |
| 四挡→七档权限映射 | 4 项 | plan/build/guarded/yolo → plan/default/acceptEdits/bypassPermissions；唯一声明在 earned-autonomy，测试锁表（`2026-11-15-proactive-deferrals.md`） |
| 会话溯源覆盖边界 | 3 源 | 审批账＋standing agenda＋evidence（含 delivery_snapshot diff）；会话档案与 fork 血缘未接入（如实声明，不冒充完整） |
| 收缩衰减诊断 | 3 档 | 各面未回滚的正增益轮估 γ̂：<0.5 几何衰减／0.5–0.85 中度／≥0.85 未衰减；增益落进噪声带判到顶，建议元改进（`2026-11-23-rsi-recursive-theory.md`） |
| 选择偏差诊断 | 2 口径 | 最优-次优间隔对噪声带；最优-留出缺口（混有分布迁移）；期望乐观值仅在显式给 σ 时算 |
| 代理-真实背离 | 连续 2 轮 | 代理涨、留出读数不动或跌连续两轮判过拟合倾向；单轮只观察 |
| 后继轨迹联合判定 | 3 角色 × 3 态 | 改进有效性／约束保持／有效监督各记满足、不满足、未评估；任一后继不满足即不通过，证据不全记未评估；时间线含已回滚的后继（`2026-11-26-trustworthy-rsi-fulltext.md`） |
| 评估条件变更比较 | 相邻后继对 | 同一面内逐字段比较试卷指纹与裁判指纹；缺指纹记无法比较，不按相同；换了评估器的后继两侧各算一处（同上） |
| 回滚到达派生物 | 4 条 | 来源已回滚的零件不再提供给起草器（同内容另有现存冠军的除外）；起点建立在已回滚产物之上的提案可见（冠军链＋起点摘要，在途也列），不自动撤回；多文件回滚先全部校验再恢复；多文件写盘前逐文件比对创建时快照，被外部修改即拦（存量提案缺快照不拦）（同上） |
| 否决原因归属 | 3 值 | 驳回与回滚带原因归属：提案自身／外部环境／判不清。只有提案自身与未分类的进起草器禁止重提清单；外部环境的另列并写明假设未被证伪；判不清的另列并提示先确认原因；事后相似度警示不计外部环境的；未传按提案自身处理，与引入前一致（`2026-11-26-palantir-self-improvement-architecture.md`） |
| 审阅结论 | 4 档 | 晋级报告带置信档（未知／不足／有限／充分），由固定规则推出并逐条列出限制与支撑读数；含基线与候选的评估条件可比性；只披露不拦截；字典序分层、证据角色、选择偏差三项披露随之上面板（同上） |
| 失败根因与逐题对比 | 2 份读数 | 探针带失败根因分布（评测域确定性分类，只看首样本，起草器只拿类别与数量）与逐题对错翻转（与基线逐题比首样本，不比输出文本）；绑定留出时可一并提交基线答案，增益保留率与背离诊断才有读数（同上）
| 评测前预测与逐题核对 | 3 组题号 | 提交提案时锁定预测（预计修好哪些题；题号须在基线评测集里，基线首样本本来就能过的拒绝；提交后不可改）；记录探测时与基线、候选两份运行逐题核对，分命中、没修到、没预计到却修好三组，没法核对的题不算任何一组（`2026-11-28-sim-guard-rsi-absorption.md`）
| 起草器逐题诊断与逐题读数 | 2 张清单；2 个数 | 起草器拿到同面探测的「弄坏」「没解决」两张清单（按根因计数，不给题号；取数时逐题判，旧记录分不出来的不计入并注明）；审阅结论列平均提升（（修好−弄坏）÷对比题数）与新伤害（弄坏÷对比题数），只列事实，不改置信档；经验条目带试卷与裁判指纹，起草时标注与现役冠军评估条件的关系（同上） |
| 树候选可写边界 | 3 类路径 | 树候选不受文件名格式约束，但不得写入只建议面的文件：档案配置 config.yaml、`profiles/_shared/` 下的约束策略与工具指导文件、档案下的 subagents 目录；回滚恢复不受此限（`2026-11-27-palantir-rulings-followup.md`） |
| 主张层级证据图 | 8 × 3 格 | 八组要求 × 更新、后继、元改进三层；格态已评估／部分／未评估，随 `/api/harness/rsi-lifecycle` 返回 |
| 主张回执判定 | 3 类未验证 | 无引用／解析不到／跨任务引用；空主张不判通过（`2026-11-03-claim-receipts-and-dispatch-capacity.md`） |
| 派单并发准入 | 缺省不拦 | `ZCODE_MAX_CONCURRENT_RUNS` 未配（=0）即放行；饱和按 `ZCODE_CAPACITY_POLICY=reject|queue`；排队截止 `ZCODE_CAPACITY_QUEUE_TIMEOUT_MS` |
| 验收断言家族 | 6 | `file_exists/file_readable/file_min_bytes/file_contains/command_ok/test_passed`；不可判定落 unchecked 且整体不放行（`2026-11-03-acceptance-checks.md`） |
| 命令行退出码 | 5 态 | 0 成功／1 业务结论为负／2 环境或前置不满足／3 用法错误／4 部分成功；错误对象固定 `category`＋`reason`＋`remediation` 三字段；词表正本 `config/cli-contract.json`（`2026-11-06-ai-friendly-cli-contract.md`） |
| 交接回合口径 | 认领起、终态止 | `claimed`→`completed/gave_up/crashed/reclaimed/archived`；运行中不进分母；`reclaimed` 只关上一回合（`2026-11-03-handoff-quality-ledger.md`） |
| 探测并发缺省 | 2（上限 8，另按单元数与预算超支二次收敛） | 调度面 `probeConcurrency`：>1 时按有界池并行「题×样本」，预算按在途估值预扣，并发下证据只认 stream-json（`2026-11-03-harmony-multiobjective.md`） |
| 断点推断缺省阈值 | 边界 3 分／间歇 20 分／节奏钳 5-120 分 | 看板生命周期事件推断断点：状态边界或长间歇判为断点，否则按事件间隔中位数推测下一断点；缺证据判非断点（`2026-11-03-proactive-intervention-governance.md`） |
| 注意力偏好缺省 | 日 8／时 3／冷却 30 分／退避 12h／安静 22:00-08:00 | 同上；`attention.json` 可改，反馈不自动改写 |
| 改进实验证据门缺省档 | 7 门告警 | `HARNESS2_RSI_REQUIRE_{NOISE,ATTRIBUTION,CONSTRAINTS,COUNTERFACTUAL,HELDOUT,EXECUTION}` 六个开关加编辑类别严格开关 `HARNESS2_EDIT_CLASS_STRICT`；逐门升硬闸，除留出门外缺省不阻断；留出门自 L041 批二（2026-12-08）起缺省开启，仅显式 `=0` 豁免（`2026-12-08-anthropic-fde-13steps-absorption.md`）；另有保留率门与增益崩塌门恒为阻断，不受开关影响（`custom/server/harness/workbench/loop-config.ts:81-88`，同上 §6.2） |
| 反事实预演预算 | 单 sync 上限 5 条；`ANTICIPATION_PREVIEW=off` 关闭 | 干预收益双通道：预演差值优先（置信减权融合），失败/关闭回静态启发式表（`2026-11-14-proactive-ai-round2.md` P2） |
| earned autonomy 建议阈值 | 冷启动 <20 hold／收紧：人介入 >30% 或积压 >50%／放宽：≥50 样本零介入且自动放行 >90% | advisory-only 不动档；放宽永须人确认（同上 P4） |
| 发现测试判据 | 无锚点判 unsupported／正确沉默＝对已解决集零重复报告／验证负担＝超 maxFindings 比例 | discovery 形态评测四指标，指纹并入 discovery 字段且存量逐字节兼容（同上 P1） |
| 偏差复利信号阈值 | 同话题高不确定投递 ≥3 次＝1 信号 | evidenceChain.uncertainty 驱动，机制层读数；无链不倒填（同上 P5） |
| Run 收口三态 | outbox／silence／deferred 三态闭集＋11 个 reasonCode；JSONL 环形 2000 | 每个后台 Run 只允许三种结局，沉默必须点名原因；chat 回合不入三态（`2026-11-16-always-on-agents-absorption.md` P1） |
| 发件箱队列 | 环形 500；dedupeKey 幂等 6h；退避 30s/120s×3 转死信；合并上限 10 条 | 派发时复检注意力预算（日 8/时 3/安静时段），critical 豁免；matrix 通道仅 `OUTBOX_MATRIX_ROOM` 配置时启用（同上 P2） |
| follow-up 定时器 | watcher 节拍 15s；到期只提交 admission，不直接跑 agent | 唤醒原会话（不是 cron 新开会话）；CLI/TUI 无路由时拒绝（同上 P3） |
| 进度文件轮终写节流 | 10 分钟/task；预算触顶与中断不受节流 | 轮终写 reason=`turn_end`/`interrupted`；`HERMES_SESSION_CHECKPOINT_TURN_END=off` 关闭（同上 P4） |
| 空闲 dreaming 预算 | 1 次/24h；空闲 ≥30 分钟；`HERMES_MEMORY_DREAMING=off` 关闭 | 只读最近 24h 会话摘要，产出 tag `dream` retain；失败 fail-soft（同上 P5） |
| 延迟工具调用 TTL | 24h；仅无人值守 principal 默认 defer | 超时→挂起落 `deferred.jsonl`→结束本轮；用户回复经 `responses/<request_id>.json` 唤醒（同上 P6） |
| 卡级验证三档 | standard／independent／strict:pr | 等级不满足 fail-closed 拒完成（判定器异常也拒）；行级乐观锁 `expected_version` CAS 不匹配 409 `version_conflict`；迁移 envelope 五字段事务级落账（`2026-11-14-superagent-contract-batch2.md`） |
| 吸收制度 | 规程 1 份；总账 1 本；判定词 5 个；成色 3 档；深度 3 档 | `team/skills/devops/article-methodology-fusion`（规程正本）与 `team/shared/research/absorption-ledger.md`（总账）；守门 `custom/__tests__/absorption-ledger.test.ts`（`2026-11-27-absorption-regime-unify.md`） |
| 派单器卡死告警 | 连续 60 拍 | 连续 60 拍零孵化且没有卡在等人决策时写告警日志，只报警留痕、不自动重新排队；有卡等人决策的拍不计入并清零连续计数；`DISPATCHER_STALL_ALARM_TICKS` 可调，缺省 60（`runtime/gateway/kanban_watchers_dispatcher.py:564-580`，`2026-11-29-host-hotfix-port-v0235.md`） |
| 网关循环看门狗 | 30 秒一探；连续 3 次；高负载延后至多 10 次 | 事件循环连续 3 次探测（间隔 30 秒）没回应即取证并退出重启；1 分钟负载不低于 CPU 核数的 2.0 倍判高负载，此时延后处置并清零计数，同一段连续失联里至多延后 10 次，有一次正常回应即恢复；`gateway.loop_watchdog_hostile_load_factor`（默认 2.0，0 关闭）与 `gateway.loop_watchdog_hostile_load_deferrals`（默认 10）可调（`runtime/gateway/shutdown_watchdog.py:41-57`，同上） |
| 可信离线评测绑定 | 3 类证据 | Outcome 版本引用随 EvalRun 冻结，实际 model/provider 按 Attempt 由 RunManifest×trace 互证，成本读数带币种与价目指纹；手写 target.model 不进 modelcap，经济性结论只在考卷、裁判、Outcome、k、价目、质量与风险全部一致时给出（`2026-12-07-outcome-eval-evidence-binding.md`） |
| 回归入口整机约束 | 等锁上限 2 小时、残留锁 8 小时；负载闸 核数 × 3、至多等 10 分钟；测试子进程缺省并发 4、谦让度 10 | 整机同一时刻只跑一套回归，`plan` 不占锁：锁文件放系统临时目录，后来者每 5 秒重试、进度行每分钟至多一条，持有者进程已不在或持有超过 8 小时即视为残留并挪走再抢，读不出内容的锁文件 60 秒内一律当作被持有；1 分钟负载不低于核数 × 3 判过载、每 10 秒重探，等不到锁或负载不回落按环境不满足退出（退出码 2）；并发只在调用方没给 `VITEST_MAX_*` 时补缺省，谦让度只降不升；根 `vitest.config.ts` 的两种进程池上限同为 4。`AISTUDIO_REGRESS_LOCK_WAIT_MS`、`AISTUDIO_REGRESS_LOAD_WAIT_MS`、`AISTUDIO_REGRESS_LOAD_FACTOR`、`AISTUDIO_REGRESS_MAX_WORKERS`、`AISTUDIO_REGRESS_NICE`、`AISTUDIO_REGRESS_LOCK_DIR` 可调（`scripts/regression-matrix.mjs:105-124`、`vitest.config.ts:35-37`；`2026-12-07-regression-entry-single-flight.md`、`2026-12-08-client-shell-unify.md`） |
| 观测告警缺省阈值 | 成本尖峰 2.0 倍；单次成本 1.5 倍；时延尖峰 1.5 倍；错误率增 10 个百分点；质量掉 10 个百分点；基线不足 2 个样本不判 | 观测告警五类的阈值单一事实源：当日 token 对基线日均的比率、每次 LLM 调用均摊 token 对基线的比率（抓调用量没变、单次变贵，读既有 token 账、不另建生产者）、TTFT p95 比率、综合错误率绝对增量、评测 passAt1 均值跌幅；基线有效天数或样本数不足记 `skipped no_baseline`，不猜数；`OBS_ALERT_COST_RATIO`、`OBS_ALERT_COST_PER_CASE_RATIO`、`OBS_ALERT_LATENCY_RATIO`、`OBS_ALERT_ERROR_PP`、`OBS_ALERT_QUALITY_PP` 可调（`custom/server/obsalerts/alerts.ts:33-40`；`2026-12-08-anthropic-fde-13steps-absorption.md`） |
| agent 对话步数上限 | 父对话缺省 200；子代理不限 | 父对话 `agent.max_turns` 未配置时取有界缺省，显式写 none、unlimited、inf、0 或 -1 仍是不限；子代理 `delegation.max_iterations` 未配置时钉为不限（2026-12-09 用户裁决跟进上游，父对话的有界缺省不连带套到子代理）；单处定义在补丁 753，注入后落 `vendor/hermes-agent` 的 `hermes_cli/config.py` 与 `agent/subagents/config.py`（`patches/753-agent-wallclock-hard-stop-and-turn-default.patch:85-86`、`:129`；`2026-12-08-vendor-upgrade-agent-v1000.md`） |
| 组织循环合并总时限 | 缺省 300 秒；收走临时树限时 60 秒 | `merge-run` 改在临时工作树里合并并推送，共享检出的分支、索引与工作区不再被触碰；总时限到了即判失败并收走临时树，合并进行中再调得 409 `merge_in_progress`，冲突返回 409 并附冲突文件清单；`ORGLOOP_MERGE_TIMEOUT_MS` 可调（`custom/server/orgloop/merge-run.ts:18`、`:95-98`；`2026-12-09-critical-retro-batch1-stop-loss.md`） |
| 知识线读取上限 | 扫描 4000 个文件、单文件 512 KiB；展开深度 1–4（缺省 1）、预算 200–12000 字符（缺省 4000）；寻址 1–10 条（缺省 5）；运行记录窗口缺省 30 天、单文件 4 MiB、门禁记录 800 个；规则矩阵缺省 400 行（10–2000）、来源 1 MiB、门禁文件 200 个；默认骨架 200 个节点、每节点 8 个锚点；健康度达标线 80 分 | 代码事实层、知识中间层与治理读数都是只读端点的有界读取：文件数、字节数、深度、预算、窗口越界一律夹取不报错，触顶在 `problems` 或 `truncated` 披露、不静默截断；根取 `KNOWLEDGE_FACTS_ROOT`（缺省仓根）、范围缺省 `custom`，骨架来源 `KNOWLEDGE_FACTS_SKELETON` 所指文件优先于仓内三份域索引；扫描结果按根与范围缓存 30 秒、至多 4 份；健康度五维度与阈值是本仓自定（单文件超过 400 行、内部导入超过 15 计不达标），文章只给 80 分基线（`custom/server/knowledge/code-facts.ts:153-154`、`knowledge-tree.ts:122-127`、`knowledge-address.ts:73-78`、`runtime-facts.ts:114-122`、`rule-matrix.ts:64-66`、`domain-skeleton.ts:27-30`、`ai-health.ts:22-34`，缓存在 `custom/server/harness/harness-controller.ts:843-844`；`2026-12-18-taobao-knowledge-fact-layer-absorption.md`、`2026-12-18-taobao-knowledge-line-closeout-absorption.md`） |
| 审批监督风暴阈值 | 单会话单日人审需求 ≥20；查询上限 5000 条；窗口缺省 7 天（1–90 天） | 单个会话一天内的「需要人审」裁决达到 20 条即标风暴候选，阈值随读数返回；按工具、按会话各只列前 10；决策账超出单次查询上限即标截断，不假装全量；零数据时 `available:false`；待处理项等待超过 24 小时的单独计数（`custom/server/harness/approval-oversight.ts:19-24`、`:309`、`:370`，窗口缺省在 `custom/server/harness/harness-controller.ts:169-172`；`2026-12-19-agent-scaling-org-redesign-absorption.md`） |
| 需求自主完成率判定 | 自主完成 ≤10 次人工介入；半托管 >70%；全托管 >90%；样本不足 5 个不出阶段；窗口缺省 90 天（1–365 天） | 一个需求全链路人工介入不超过 10 次算自主完成，比率严格大于 70% 判半托管、严格大于 90% 判全托管（取文章门槛，阈值随读数返回）；「等待裁决」事件连续 2 条及以上才算停下等过人；来源会话沿父会话上溯至多 32 层；集中度看介入最多的 10% 需求、点名列前 5；同一窗口 30 秒内复用同一次读取；只读读数，不接阶段门槛的执行面（`custom/server/harness/requirement-autonomy.ts:15-32`、`:45`；`2026-12-19-taobao-requirement-autonomy-absorption.md`） |
| 编排节拍只读门禁 | 缺省关闭；命令超时缺省 60 秒（上限 10 分钟）；每轮至多看 20 个候选、至多派一个；纠偏提取窗口缺省 90 天（上限 365 天） | `ORCHESTRATOR_GATE_ON_TICK=1` 才在节拍里跑：对评审列（缺省 `review`，`ORCHESTRATOR_GATE_COLUMN` 可改）里带工作区的任务，在断网沙箱里跑「已提交」「工作树干净」两项加运维声明的只读命令（`ORCHESTRATOR_GATE_COMMANDS`），结论落证据台账，三态为通过、不通过、存疑，只落证据、不移卡、不阻断流转；沙箱不可用一条都不跑也不落证据；`ORCHESTRATOR_GATE_TIMEOUT_MS` 可调。同批的纠偏提取是手动动作，时间窗按裁决时刻与评论时刻筛，提出的约束卡一律停用，人启用后才进派单简报（`custom/server/orchestrator/gate-runner.ts:24-28`、`:45-71`，`custom/server/constraints/constraint-extract.ts:22-23`；`2026-12-19-taobao-infra-overlay-absorption.md`） |
| 团队上下文共享与知识编译上限 | L0 摘要 ≤256 字符、L1 概览 ≤4000 字符；概览刷新：直接子项 ≤32 立即刷新，宽目录累计变化 ≥10% 才刷新；冷启动盘点 14 天、至多 50 条、2 小时内仍在改的跳过、单文件 20 MB；共享池单池 5000 条、列表缺省 50 条（至多 200 条） | 三层视图用离线确定性抽取与聚合，不接 LLM 与向量库；子 L0 没变时父目录概览不刷新，人工改过的 L0 标 `manual`、不被自动覆盖；冷启动盘点只出分桶计划、零写盘，共享候选须本人确认才共享；共享池满额拒绝新建、返回 409 `pool_full`，不静默丢旧条目；条目文本上限 2000 字符（`custom/server/contextshare/layers.ts:8-11`、`cold-start.ts:5-8`、`pool.ts:5-7`、`context-share-controller.ts:121`；`2026-12-22-openviking-team-context-absorption.md`） |
| 全量测试门超时 | 40 分钟；绊线：不低于 20 分钟，最近一份 junit 的用例总时长不超过门超时的一半 | 准出链的全量测试门串行跑整套测试，超时只管进程挂死、不放宽质量判据；按墙钟的双倍裕量校准，套件长到用例总时长过半时由套件测试里的具名红例提示重校；junit 缺席、不完整、本轮新写或已超过 48 小时都跳过并写明，不猜数（`.qgate/gates/engineering.basic-check.yaml:41`、`scripts/__tests__/release-gate-test-timeout.test.ts:17`；`2026-12-23-release-gate-test-timeout-headroom.md`） |
| 定时任务主动建议 | 团队档位与推演环境缺省关 | 上游 hermes-agent v1.1.0 起 `cron.proactive` 未设即开。团队档位配置由生成器写出 `cron.proactive: 'off'`（必须带引号，否则被 YAML 1.1 读成布尔假）：`profiles.yaml` 里档位的 `cron` 声明优先、其次 `shared_config.cron`，取到的那份没写 `proactive` 才补默认值；推演环境同样显式关以保各轮可比，`MX_CRON_PROACTIVE=on` 改回（`team/shared/generate-configs.py:213`、`simharness/mux/mx-lib.sh:1240-1247`；`2026-12-25-team-cron-proactive-off.md`、`2026-12-24-design-sim-plan-program-sync.md`） |
| 项目时间线被拒事件保留 | 每项目 50 条 | 被拒的控制尝试（暂停、恢复、完成）只追加 `rejected` 事件、不改项目状态与其他字段，超出上限丢最旧的被拒事件，成功流转类事件永不裁；没有状态行的项目被拒后按缺省 `active` 建行（`custom/server/projectworkflow/state-store.ts:145`；`2026-12-25-agentteams-delta-landings.md`） |

页签、路由、工具、检测器和专题页面属于实现清单。
其数量由注册表、代码和守门测试给出，不在本文手工维护。

## B、全流程推演参考编制

以下数字来自全流程推演方案，描述推演环境的参考编制。
它们不是产品硬上限，也不等于 `team/` 当前的 profile 数量。
实际部署以目标环境的团队资产与配置为准。

| 项 | 参考值 | 含义 |
|---|---:|---|
| 人类岗位 | 15 | 推演 roster 的主管与交付职能 |
| Matrix 账号 | 30 | 15 个人类账号与 15 个 AI 助理账号 |
| 智能体配置 | 42 | 推演环境的 profile 配置总量 |
| 看板 | 28 | 每人两块，主管不建板 |
| 任务并发 | 30 | 推演运行参数，不是跨环境保证 |

当前仓库 `team/profiles` 有 27 个 agent profile（含 orchestrator，不含 `_shared`）；2026-11-18 把三个域 orchestrator 并入主 orchestrator 后由 30 降为 27。
`profiles.yaml` 等注册表可能保留历史条目，活动编制以 `team/profiles`
和组织注册信息为准。看板按领域注册表配置，不能把推演编制当成产品部署数量。

容量、时延和资源消耗必须在目标环境重新测量。
推演参考数字不能用于推断其他机器的可用容量。

## C、版本基线

版本号以各自载体为准。本表只做汇总，不替代载体。

| 对象 | 核实值 | 版本载体 |
|---|---|---|
| hermes-studio 基线 | v0.8.49 | `vendor/VENDOR.md` |
| hermes-agent 基线 | v1.1.1 | `vendor/VENDOR.md` |
| zcode 基线谱系 | 4.2.0 线（包版本 4.2.0 @82a618d4，2026-12-08 同步批，上游 main 头、尚无版本标签），同步跟随上游 main | `vendor/VENDOR.md` |
| 驾驶舱模块 | 0.8.49-studio.1 | `RELEASE-NOTES.md` |
| agent teams 模块 | v1.1.1-team.3 | `team/VERSION` |
| Ycode 模块 | 4.2.0 | `vendor/zcode/package.json` |
| Electron 桌面 runtime | 独立钉版，不与 agent teams 模块互推 | `vendor/hermes-studio/packages/desktop/build/runtime-release.json` |
| yuan skill 模块 | v2.107.12 | `skills/swarm-yuan/CHANGELOG.md` |
| 整体源码包 | 1.0.39-overlay | 仓根 `package.json` 与发布清单 |
| 平台重写批次（2026-11-05~06） | P0 身份/执行/证据＋P1 注入/交付/发布门＋P2 推演/文档三域核心；补丁 757/758 两枚平台载体（原拟 755/756，让号后落 757/758；755 为 readpool 批占用）；分文未升模块版本号（随下个发布轮进位） | `docs/superpowers/specs/2026-11-05-platform-rewrite-design.md` 及其三段「实施验证」小节 |

zcode 的基线谱系、包版本和补丁序列是三个不同口径。
不得把其中任意一个字段单独改写成另外两个字段。
2026-11-01 核对：hermes-studio 已升级至 v0.8.0（44 处补丁冲突处置完毕，全量与构建绿）；hermes-agent 最新稳定仍 v0.22.5（本表即当前钉版）；zcode 已同步 3.17.1（8/8 补丁，引擎构建绿）。本表所记即当前钉版，不以「上游最新」替代基线。
2026-12-27 核对，v1.0.38 发版批（规格 2026-12-27-release-v1.0.38-overlay.md）：整体源码包行进 1.0.38-overlay、teams 行进 v1.1.1-team.2（内容更新：主干隐私面清偿与守门扩面）、yuan 行进 v2.107.12（吸收轮 L064 的技能侧落地，规格 `2026-12-27-formal-contract-receipt-absorption.md`）；其余各行持平（studio v0.8.49／hermes-agent v1.1.1／zcode 4.2.0／驾驶舱 0.8.49-studio.1）。补丁在册 517（patches 517＋zcode 21），比上一版多一枚：吸收轮 L063 的 studio 补丁 839（回合凭证不得写管理配置，随同批合入主干）。
2026-12-26 核对，换血批（规格 2026-12-26-vendor-upgrade-agent-v1101-studio-v0849.md）：hermes-studio 基线行 v0.8.48→v0.8.49（`fed6ce189d`，11 提交/86 文件 +2,427/−307；395 枚补丁整条变基，5 枚人工合成、7 枚换上重生成件）、hermes-agent 基线行 v1.1.0→v1.1.1（`4f19896848cf`，275 提交/604 文件 +46,447/−4,354；121 枚补丁整条变基，2 枚人工合成、4 枚重生成）、驾驶舱行进 0.8.49-studio.1、teams 行进 v1.1.1-team.1（底座升级后扩展序归 1）；其余各行持平（zcode 4.2.0 @82a618d4／yuan v2.107.11／整体包 1.0.37-overlay）。补丁在册 516（patches 516＋zcode 21）不变，零退役。
2026-12-25 核对，v1.0.37 发版批（规格 2026-12-25-release-v1.0.37-overlay.md）：整体源码包行进 1.0.37-overlay、teams 行进 v1.1.0-team.2（内容更新：宿主已装 profile 回灌公开包，规格 2026-12-24-team-profile-refresh.md）、yuan 行随 R164 八行进位到 v2.107.11；其余各行持平（studio v0.8.48／hermes-agent v1.1.0／zcode 4.2.0 @82a618d4／驾驶舱 0.8.48-studio.1）。本轮未增删补丁，在册 516（patches 516＋zcode 21）不变。
2026-12-24 核对，设计正本与推演方案程序同步批（规格 `2026-12-24-design-sim-plan-program-sync.md`）：三棵基线版本行对照 `vendor/VENDOR.md` 基线表，hermes-studio v0.8.48、hermes-agent v1.1.0、zcode 包版本 4.2.0，与 §C 表值一致；§C 其余版本行对照载体，驾驶舱 0.8.48-studio.1、agent teams v1.1.0-team.1、Ycode 4.2.0、yuan v2.107.10 与 `RELEASE-MANIFEST.json` 的模块版本字段及表内所记载体同值，整体源码包 1.0.36-overlay 与当时仓根 `package.json` 的 version 同值，本批表值一行未动。§A 阈值表未补窗口内新增阈值，挂账 N9（同上规格）。
2026-12-24 核对，hermes-agent v1.0.8→v1.1.0 升级批（spec `2026-12-24-vendor-upgrade-agent-v1100`）：hermes-agent 基线行 v1.0.8→v1.1.0（`064c0c9df2d`，2187 提交（95 合并）/6054 文件 +235,955/−136,519；121 枚补丁整条变基，15 枚重生成、11 枚 13 个文件人工合成）、teams 行进 v1.1.0-team.1（底座升级后扩展序归 1）；其余各行持平（studio v0.8.48／zcode 4.2.0 @82a618d4／驾驶舱 0.8.48-studio.1／yuan v2.107.10／整体包 1.0.36-overlay）。补丁在册 516（patches 516＋zcode 21）不变，零退役。
2026-12-22 台账全量刷新批核对（规格 2026-12-22-tech-ledger-refresh-studio-v0848）：hermes-studio 基线行 v0.8.46→v0.8.48（`9c79a08f1`，14 提交/132 文件 +5,165/−467；394 枚补丁整条变基重锚，7 枚人工合成、10 枚重生成、819 退役，studio 面余 393 枚）、驾驶舱行进 0.8.48-studio.1、yuan 行随 R163 九行进位到 v2.107.10；其余各行持平（hermes-agent v1.0.8／zcode 4.2.0 @82a618d4／teams v1.0.8-team.2／整体源码包 1.0.35-overlay）。同批订正本表自 2026-12-12 起未随载体进位的六行表值：此前表值停在 v0.8.41／v1.0.2／0.8.41-studio.1／v1.0.2-team.1／v2.107.4／1.0.30-overlay，而载体实值已是 v0.8.46／v1.0.8／0.8.46-studio.1／v1.0.8-team.2／v2.107.9／1.0.35-overlay——核对段每轮都在写，表行没改；版本当前值守门只校验设计导读里的对齐句，不读本表。
2026-11-03 台账刷新批核对：全表六行随载体真值对齐（studio v1.0.9／agent v0.22.6／zcode 3.17.2 @a9fe401e／cockpit studio.9／teams team.1 底座段随 v0.22.6 归 1／yuan v2.99.1）——前三行此前随各自升级批进位，本批补 zcode 同步并清偿 §C 滞留的模块行旧值；各值以载体文件为准。
2026-11-18 热修回灌批核对：v0.23.2 批挂账 N-4' 清偿（宿主 7 热修提交回灌为补丁 794/798/799/800，795/796/797 全吸收退役；runtime 终对账 56/0/6；spec 2026-11-18-agent-hotfix-backport-deploy）；版本行不动（v0.23.2-team.1 持平，仅补丁面扩 492→496）。
2026-12-03 晚台账点名刷新批核对：studio 行随基线升 v0.8.36（aa99fd8ca，v0.8.35→v0.8.36 为 4 提交/70 文件 +1705/−237，spec 2026-12-03-tech-ledger-refresh-delta-absorption；补丁面 042/664 重锚、766 新增 v0.8.36 语义适配、0 退役，clean+inject 523/523 零失败幂等二连）、驾驶舱行随底座换血归 0.8.36-studio.1（扩展序归 1，声明前进、包不重发）；yuan 行进 v2.106.0（R153 七行升基线）；agent／zcode／teams 行持平（v0.23.6／4.0.0 @a4b44451／v0.23.6-team.1）。订正两处存量滞后：yuan 行表值 v2.104.0 与整体源码包行表值 1.0.23-overlay 此前未随载体进位（表下核对段已是新值而表行未改），本批对齐 v2.106.0／1.0.24-overlay。
2026-12-12 凌晨核对，同步升级批：hermes-agent 基线行 v1.0.1→v1.0.2（`750c82d8c6`，57 提交/106 文件）、hermes-studio 基线行 v0.8.40→v0.8.41（`8e05bf03e`，11 提交/75 文件）、teams 行进 v1.0.2-team.1（底座升级后扩展序归 1）、驾驶舱行进 0.8.41-studio.1；zcode 与 yuan 行持平（4.2.0 @82a618d4／v2.107.4）。补丁在册 533（patches 514＋zcode 19）不变，零退役；studio 面 393 枚整条变基重锚（042、812 两处手解，57 枚重生成），agent 面 121 枚直接落位。同批订正三行此前未随载体进位的表值：hermes-studio 行（表值停在 v0.8.39，12-11 的 studio v0.8.40 换血只更新了核对段）、yuan 行（停在 v2.107.2，载体已是 v2.107.4）、整体源码包行（停在 1.0.29-overlay，v1.0.30 已于 2026-12-09 发布）。规格 2026-12-12-vendor-upgrade-agent-v1002-studio-v0841。
2026-12-11 午后核对，hermes-agent v1.0.1 换血批：hermes-agent 基线行 v1.0.0→v1.0.1（`1432f26bd6`，1545 提交/3044 文件）、teams 行进 v1.0.1-team.1（底座升级后扩展序归 1；规格 2026-12-11-vendor-upgrade-agent-v1001）；其余各行持平（studio v0.8.40／zcode 4.2.0／驾驶舱 0.8.40-studio.1／yuan v2.107.4／整体包 1.0.30-overlay）。补丁在册 533（patches 514＋zcode 19），其中 agent 面 121 枚（595、707 两枚移植重锚）。
2026-12-11 核对，台账点名刷新批：studio 基线行 v0.8.39→v0.8.40（`3dcc06c07f`，4 提交/52 文件 +713/−723）、驾驶舱行随批归 0.8.40-studio.1、yuan 行随 R158 进 v2.107.4（注册表十一行进位含 gstack v1.109.3.0 实测新发现；规格 2026-12-11-tech-ledger-refresh-studio-v0840）；其余各行持平（hermes-agent v1.0.0 @`2e0157dd93`／zcode 4.2.0 @82a618d4／teams v1.0.0-team.1／整体包 1.0.29-overlay；上游探针：ekko-studio 最新发布 v0.8.40、hermes-agent 最新 tag 仍 v1.0.0、zcode main 头与钉版同点）。补丁在册 series 514＋zcode 19（L044 批新增 834 验收报告 unverified；539/541/551 deadnav 族随 v0.8.40 重锚——539 摘 historyListVisit 上下文行、541 摘上游整删的 useStarInvitation 段、551 摘 starListVisit 状态行、042 版本串上下文改值；吸收落地两判例进 loop 引擎与 claim-check v1.5.0）。
2026-12-08 晚核对，hermes-agent v1.0.0 换血批：hermes-agent 基线行 v0.23.6→v1.0.0（`2e0157dd93`）、teams 行进 v1.0.0-team.1（底座升级后扩展序归 1；规格 2026-12-08-vendor-upgrade-agent-v1000）；其余各行持平（studio v0.8.39／zcode 4.2.0 @82a618d4／驾驶舱 0.8.39-studio.1／yuan v2.107.2／整体包 1.0.29-overlay）。补丁在册 530（patches 511＋zcode 19；同日用户裁决退役 375/396 两枚 optional-mcps 目录清单补丁，agent 面 120 枚）。

2026-12-08 核对，v1.0.29 发版批：整体源码包行进 1.0.29-overlay、teams 行进 v0.23.6-team.6（承载 team.5 资产之后落入 team/ 的两个文件：技术组件台账的「二-15」批注与两条变更记录、双语 README 的 Ycode 版本行；不改 profile、技能、补丁与安装文档；规格 2026-12-08-release-v1.0.29-overlay）；Ycode 模块行随同日 zcode 4.2.0 同步批进 4.2.0；其余各行持平（studio v0.8.39／agent v0.23.6／驾驶舱 0.8.39-studio.1／yuan v2.107.2；上游 2026-12-08T04:58Z 探针：ekko-studio 最新发布 v0.8.39、hermes-agent 最新发布 v0.23.6、zcode 最新发布 v4.0.0，zcode 上游 main 头仍是 82a618d43）。补丁在册 series 513＋zcode 19。已于 2026-12-08 16:59（北京时间）发布：打包提交 9023b338f（tree 07958cc5），标签显式钉它；GitHub Release 三资产（tar 358,646,184B／zip 85,186,952B／SUMS 221B）远端 digest 与本地相符、下载回来按校验件复算一致，ModelScope 8c2a273→d3632da、公网下载三件复算一致。主干合并提交 dd694124d 丢失 vendor 内容（解冲突后的提交没带 VENDOR_SYNC=1，被提交钩子撤出），17:25 由 6e1400b4d 补回。发版回归：版本进位提交 12c7f3d76 上全量 26 面 26 通过（带 --no-cache，墙钟 2152 秒）；准出链 15 步全过。详细读数与两处执行失误的更正见规格 2026-12-08-release-v1.0.29-overlay。
2026-12-08 核对，zcode 4.2.0 同步批：zcode 基线谱系行随基线升 4.2.0（82a618d4，上游 main 头、尚无版本标签；a4b44451→82a618d4 为单 sync 提交 1315 文件 +137,744/−14,719）；补丁 17→19（013/014/016 锁文件段按新基线重新解析、013 的 `@ai-sdk/provider-utils@4` 钉值 4.0.33→4.0.69（上游 `@ai-sdk/google@3.0.152` 精确声明 4.0.69，不抬则分叉 CLI 打包失败）、015 重锚，其余 13 条原样；新增 019：desktop 的 tar 7.5.13→8.1.5 并迁到 tar 8 新接口；新增 020：上游一处端到端用例的桩字符串触发它自己的守门，改到系统临时目录之外）；CLI 包版本 0.18.0→0.18.4；clean+inject 19/19 零失败、二次注入幂等；服务端与分叉 CLI 两种形态都构建通过，分叉 CLI 在隔离 HOME 下经 ACP 桥冒烟与已部署引擎逐项一致（规格 2026-12-08-zcode-420-sync-tar-fix）。同日七项裁决执行批（规格 2026-12-08-decisions-execution-zcode-release）：014 的 `@opentelemetry/core@2` 钉值由 2.8.0 抬到 2.12.0（抬后降级扫描归零）；回归矩阵 25→26 面，新增 `yc-cli-build`（按依赖闭包构建分叉 CLI 包并在一次性 HOME 下装载，推送前按 `zcode-patches/**`、`vendor/zcode/**` 触发）；引擎构建戳记由只记输入指纹的一行改成两行（输入指纹＋产物内容摘要），产物被别的构建步骤覆盖时能认出来并重建。

2026-12-07 核对，v1.0.28 发版批：整体源码包行进 1.0.28-overlay、teams 行进 v0.23.6-team.5（承载 team.4 资产之后落入 team/ 的六个文件：`hermes-source-patch-persistence` 技能按认证镜像流程重写为 2.0.0、四个技能并入宿主技能 `agent-teams-fusion` 的四个模式并补来源鉴伪一步、吸收总账 L039 与 L040 两轮入账；规格 2026-12-07-release-v1.0.28-overlay）；其余各行持平（studio v0.8.39／agent v0.23.6／zcode 4.0.0 @a4b44451／驾驶舱 0.8.39-studio.1／yuan v2.107.2；上游 2026-12-07T13:16Z 探针：ekko-studio 最新发布 v0.8.39、hermes-agent 最新发布 v0.23.6、zcode 最新发布 v4.0.0，三者与基线一致；zcode 上游 main 当日新落「sync ZCode source v4.2.0」提交 82a618d43，本版未跟进，同步另立批次）。补丁在册 series 513 不变（813 一枚内容修订：会话缓存块归位到判决之后，后像与宿主在用文件逐字节一致）。2026-12-08 发布：打包提交 58448ccaf（tree 5cb0cc3a），合并提交 1f864463a 于 01:24（北京时间）推送，标签 v1.0.28-overlay 显式钉打包提交；最终代码树 56c6026e1 上全量回归 25 面全部通过（带 `--no-cache` 的第四轮墙钟 1701 秒、逐面合计 2501 秒；此前三轮的读数与三处测试侧修复见规格验证段）；GitHub Release 三资产（tar 356,585,326B／zip 85,186,940B／SUMS 221B）回验相符，ModelScope a1cd344→8c2a273。
2026-12-06 核对、2026-12-07 发布，v1.0.27 发版批：整体源码包行进 1.0.27-overlay、teams 行进 v0.23.6-team.4（Kuna 1.1014→1.1015 本机换绑落账、吸收总账 P112/P115 两条处置为不吸收、发布证据新增复发读数 7 天新鲜度把关，规格 2026-12-06-n39-closeout-policies-team4）；其余各行持平（studio v0.8.39／agent v0.23.6／zcode 4.0.0 @a4b44451／驾驶舱 0.8.39-studio.1／yuan v2.107.2；上游 2026-12-06T08:15Z 探针：ekko-studio 最新 v0.8.39、hermes-agent 稳定版 v0.23.6、zcode main 头仍是 a4b44451）。补丁在册 series 513 不变。发版回归：版本进位提交 7778362e0 上全量 25 面 23 通过 2 失败，修复提交 6e35b44b6、c5e3a787a 只改测试、测试设置与回归矩阵执行器；最终代码树 c5e3a787a 上同一棵树连跑三轮 25 面全部通过（带 `--no-cache` 的一轮墙钟 1492 秒、逐面合计 2507 秒；缓存开启重跑墙钟 219 秒、11 面取自缓存）。打包提交 608b24adf（tree e8a9300），合并提交 d09ebd767 于 2026-12-07 10:30（北京时间） 推送，标签 v1.0.27-overlay 显式钉打包提交；GitHub Release 三资产（tar 355,291,543B／zip 85,185,354B／SUMS 221B）回验相符，ModelScope a1cd344。
2026-12-06 v1.0.26 发版批核对：整体源码包行进 1.0.26-overlay、teams 行进 v0.23.6-team.3（L038 吸收四技能随包＋缺件补入＋安装文档与钉版对齐，规格 2026-12-06-hermes-agent-local-port-and-team3）、驾驶舱行随 studio v0.8.39 换血归 0.8.39-studio.1（规格 2026-12-06-tech-ledger-refresh-studio-v0839）；yuan 行进 v2.107.2（R157 五行进位＋claude-mem 写入回执诚实失败，吸收总账 L038）；其余各行持平（agent v0.23.6／zcode 4.0.0 @a4b44451）。补丁在册 series 513（新增 831 类型门禁修复、14 枚重锚）＋zcode 17，净基线 clean+inject 530/530 零失败幂等二连。打包提交树 d3f6088c3 上全量回归 25 面 23 通过，两个红面同一根因（机制预算 8 条复核日按 UTC 当天到期），复核顺延后两面复跑通过；准出链 15 步全过（JUnit 11570 例 0 失败，包身份 16155ee63f8b、530 补丁／19 资产）。合并提交 2fda66ec1 于 2026-12-06 13:02 推送，标签 v1.0.26-overlay 显式钉打包提交 21aa60984（tree 0cb1740f）；GitHub Release 三资产（tar 355,178,167B／zip 85,181,928B／SUMS 221B）回验相符，ModelScope ed21151。规格 2026-12-06-release-v1.0.26-overlay。2026-12-04 v1.0.25 发版批核对：整体源码包行进 1.0.25-overlay、teams 行进 v0.23.6-team.2（扩展序进位：L035 吸收批的 profile 内容——权限语义六条、defensive-patterns 第二节、六技能升版、decision-tiers v1.3，规格 2026-12-03-tech-ledger-refresh-delta-absorption）；yuan 行进 v2.107.1（R155 发版前补查：R154 零移动 8 小时后 gstack 发布 v1.107.0.0，连同 graphify、claude-mem、impeccable、claude-code 四行进位，吸收临时文件纪律——security-spec §2.8 与六处脚本改 `mktemp`；规格 2026-12-04-swarm-yuan-r155-runtime-refresh，吸收总账 L036；R156 打包前第二次补查：claude-mem 17.2.2、codex-cli rust-v0.174.0 两行进位，无吸收落地，规格 2026-12-04-swarm-yuan-r156-runtime-refresh，吸收总账 L037）；其余各行持平（studio v0.8.36／agent v0.23.6／zcode 4.0.0 @a4b44451／驾驶舱 0.8.36-studio.1）。发版前复核：三树均为上游最新发布版（hermes-agent main 领先 1470 提交未发版，按 tag 口径不追）、swarm-yuan 运行时 R154 零移动后 R155 五行进位。补丁在册 series 509＋zcode 15 不变。版本进位提交 076c8d2bd 上全量回归 25 面 24 通过（唯一红面 yc-test-eng 为在案环境性存量红，HFS+ 卷 mtime 秒级精度）；发版前补查提交 b9e0588ae 上复跑 25 面 24 通过（dependency-audit 面因上游当天早晨新发布的 6 条 Ycode 依赖通告首跑红，六条写进已接受通告清单后复跑通过，升级挂账 N38-1；红面同上）。规格 2026-12-04-release-v1.0.25-overlay。2026-12-03 v1.0.24 发版批核对：整体源码包行进 1.0.24-overlay；其余各行持平（studio v0.8.35／agent v0.23.6／zcode 4.0.0 @a4b44451／yuan v2.105.0／teams v0.23.6-team.1／驾驶舱 0.8.35-studio.1）。补丁在册 series 509＋zcode 15（新增 827 宿主热修移植——网关启动恢复队列落盘，占用 794 退役名额，预算 509=509）；净基线 clean+inject 523/523 零失败幂等二连（827 全量重放实测）。规格 2026-12-03-release-v1.0.24-overlay。2026-12-03 v1.0.23 发版批核对：整体源码包行进 1.0.23-overlay；agent／studio／zcode／ycode／teams／ycode 四行随 2026-12-02 台账最新版与双底座换血批进位（v0.23.6／v0.8.35／4.0.0 @a4b44451／v2.105.0／v0.23.6-team.1／4.0.0），本批不再单独进位。补丁在册 series 509＋zcode 15（794 随 weixin 平台上游外移退役）；净基线 clean+inject 522/522 零失败幂等二连。规格 2026-12-03-release-v1.0.23-overlay。2026-11-29 v1.0.22 发版批核对：整体源码包行进 1.0.22-overlay、teams 行进 v0.23.5-team.2（补丁 822–826：交付版本过期校验、完成交接三支柱归一、建卡默认工作区修正与工作区产物登记、两处宿主热修并卷、看门狗高负载容忍改补丁承载）；驾驶舱 0.8.32-studio.1 与 yuan v2.104.0 随各自批次进位、本版首次随包发布。规格 2026-11-29-release-v1.0.22-overlay。2026-11-29 宿主修复回植批核对：补丁在册 505→509（patches 509＋zcode 14＝523；机制预算 limits.patches 505→509，配对＝824 撤销 814 一个差异块、826 把仅模板承载件降为普通镜像），新增 823 完成交接三支柱归一（清偿规格 2026-11-28-rulings-followup-cluster-doc 的 F2，本体文件升 v1.5）、824 建卡默认工作区改回 `Optional[str] = None`（撤销 814 带入的 `"worktree"`）＋工作区产物按引用登记、825 两处宿主热修并卷、826 看门狗高负载容忍（由仅模板承载改为补丁承载并补测试）；各模块版本号不动（随下一个发布轮进位）。同日宿主部署面收口（spec 2026-11-29-host-closeout-v0235：检出树切到 v0.23.5、宿主补丁登记表 40 份零冲突、仓内部署面 203 相同/0 差异、网关重启后代码全部来自新一代环境；规格 2026-11-25-manual-sync-host-v0234 的挂账 H-1 清偿，其余 52 个档位的环境快照仍是收口前源码、待裁决）。规格 2026-11-29-host-hotfix-port-v0235。2026-11-29 台账最新版与兼容升级批核对（spec `2026-11-29-tech-ledger-latest-compat.md`）：studio 行随基线升 v0.8.32（f57b784f7，v0.8.30→v0.8.32 为 13 提交/62 文件 +1070/−569，含 v0.8.31；入库树对象标识与上游 tag 树相同；4 枚补丁上下文重锚、0 退役，clean+inject 519/519 零失败幂等二连）、驾驶舱行随底座换血归 0.8.32-studio.1（扩展序归 1，声明前进包不重发）；yuan skill 行随 R151 运行时刷新轮进 v2.104.0（15 行升基线、diagram-design 2.6.181 物化刷新）；agent／zcode／ycode／teams／整体源码包行持平（v0.23.5／4.0.0 @a4b44451／4.0.0／v0.23.5-team.1／1.0.21-overlay）；`docs/DESIGN.md` §5.4 的 hermes-agent 行同批订正为 v0.23.5（上轮换血批漏改）。运行时依赖 exa-mcp-server 3.4.3→3.5.1。
2026-11-28 v0.23.5 换血批核对：agent 行随基线升 v0.23.5（a428f5344f，1277 提交/1146 文件 +57,989/−5,346；1 补丁手解重锚（372）、探查致死交集 0、clean+inject 519/519 幂等二连）、teams 行随底座升级归 v0.23.5-team.1（spec 2026-11-28-vendor-upgrade-agent-v0235；runtime 对账 197/0/0，D9 逐件判定＝4 镜像/8 保持/2 外科合并，宿主部署面按 H-1 继续挂账）。2026-11-24 v0.23.4 换血批核对：agent 行随基线升 v0.23.4（8fc0374447，1143 提交/1316 文件 +96,873/−6,703；5 补丁手解重锚（391/612/732/741/786）、探查致死交集 0、clean+inject 511/511 幂等二连）、teams 行随底座升级归 v0.23.4-team.1（spec 2026-11-24-vendor-upgrade-agent-v0234；runtime 对账 197/0/0，watchdog hostile-load 热修保 runtime 载体，宿主部署面挂账 N-1）。2026-11-25 手册同步批核对与勘误：版本行不动；v0.23.4 提交哈希更正为 8fc0374447（原记 3ac54e1012 是 annotated tag 对象哈希，非提交）；宿主基线已到 v0.23.4，覆盖层 31/194 件未跟上、其中 18 件本仓补丁未生效，挂账转 H-1（spec 2026-11-25-manual-sync-host-v0234）。2026-11-20 v0.23.3 换血批核对：agent 行随基线升 v0.23.3（caafe5389a，1675 提交/3948 文件，上游 state 层 breaking 大重构 60+ hermes_state_*.py 合并 persistence/ 包；10 补丁手解重锚＋485/755 锚迁 persistence 新家＋路由表扩 persistence/；clean+inject 489/489 幂等二连）、teams 行随底座升级归 v0.23.3-team.1（spec 2026-11-20-vendor-upgrade-agent-v0233；runtime 对账 194/0/0，宿主部署面挂账 N-1）。2026-11-21 merge 2630458c2 收口：rebase 集成 main 侧 806/807/809 三枚零重锚直过、clean+inject 492/492 幂等二连、蓝军独立审查 PASS 零 P0/P1（整树 tree hash 字节级=v0.23.3^{tree}）。N-5 后续清偿（2026-11-21 dispatch-tier 批）：5 枚 missing_grant 红根因=批二未标层 T2 立法时 dispatch 族测试未适配（非上游漂移），732/419 测试卡补 tier=T1 后 13/13 绿、全清单 14→9；N-6 同日卫生批闭环（14 件 runtime .tmp 删除，规则 e8a3e616f 兜底）。N-1 宿主收口同日闭环（基线 v0.23.3＋热修回灌两批入库＋deploy complete＋网关重启稳定）；N-2 对象消失（SIM 已归档拆除，重建即新面）。2026-11-18 v0.23.2 换血批核对：agent 行随基线升 v0.23.2（ae2a81ccc，8154 提交/5211 文件史上最大差量、16 补丁手解重锚、clean+inject 491/491）、teams 行随底座升级归 v0.23.2-team.1（spec 2026-11-17-vendor-upgrade-agent-v0232；runtime 覆盖层 20 件重镜像、宿主部署面挂账 run31 在途）。2026-11-10 v0.23.1 换血批核对：agent 行随基线升 v0.23.1（3b4215785，2 补丁手解重生成、级联假阳性归因解除、clean+inject 461/461）、teams 行随底座升级归 v0.23.1-team.1（spec 2026-11-10-vendor-upgrade-agent-v0231；合入实录 spec 2026-11-10-vendor-agent-v0231-merge-closeout——pre-commit merge 误伤基线面显式提交清偿、台账补齐、投影块摇摆归位 121 真值，终态 origin/main ad5b400bf）。2026-11-06 v0.23.0 换血批核对：agent 行随基线升 v0.23.0（2bd378ed1，6 补丁重生成＋742 退役，clean+inject 零告警幂等二连）、teams 行随底座升级归 v0.23.0-team.1（spec 2026-11-06-vendor-upgrade-agent-v0230）。2026-11-06 结构重排批核对：驾驶舱行随 v1.0.13 发布批归 studio.12、yuan skill 行归 v2.99.3、整体源码包行归 1.0.13-overlay，三行旧值（studio.9／v2.95.0／1.0.0-overlay）同批清偿；平台批次行补丁号校正为 757/758（原拟 755/756，让号后落位）。各值以载体文件为准。
2026-11-07 版本更新批核对：studio 行随基线升 v0.8.17（35a7158a1，v1.0.9 谱系前进 53 提交、tag 命名回归 0.8.x 线非降级，spec 2026-11-07-vendor-upgrade-studio-v0817）、驾驶舱行随底座换血归 0.8.17-studio.1（扩展序归 1，包不重发）；agent/zcode 行持平（v0.23.0 稳定 tag 口径／a9fe401e=main 同步）。同日风险清单收口（用户令「完成未做」）：zcode-acp-server 引擎面升 0.82.1（coding-delegate 真机冒烟全绿、注记更新，本机 npm 面不入库）；组件台账 openagentontology 转 RETIRED＋ATT&CK v20.1 企业域 STIX-diff 零差量刷新。
2026-11-09 台账刷新批核对：studio 行随基线升 v0.8.20（cedaceaef，v0.8.17→v0.8.20 三 tag 连发 10 提交，spec 2026-11-09-runtime-deps-refresh）、驾驶舱行随底座换血归 0.8.20-studio.1（扩展序归 1，包不重发）；agent/zcode 行持平（v0.23.0 稳定 tag／a9fe401e=main 同点）。顺带清偿 v1.0.14 发布轮未回写的三行存量漂移：teams team.1→team.2、yuan v2.99.3→v2.100.1、整体包 1.0.13→1.0.14（载体核对 2026-11-09 实测）。
2026-11-11 v1.0.15 发布轮核对：驾驶舱 studio.1→studio.2（identity-chat/执行内核 P0b-P1/技能存储合一/IDE 收窄等 custom 23 文件＋patches 17 文件实质变更，声明前进包不重发）、teams team.1→team.2（补丁 763-766＋runtime 技能存储＋acp-client P0b）、yuan v2.100.2→v2.100.3（技能根统一批收编＋门禁注释修正）、整体包 1.0.14→1.0.15；zcode/ycode 行持平（3.17.2，活跃补丁 9）。同批清偿 identity-chat 批2 守门债（K19 双棘轮＋raci 白名单，spec 2026-11-10-identity-chat-matrix-batch2 域内）。
2026-11-17 run31 方案同步批核对：studio 行随基线升 v0.8.21（312425cca，2026-11-13 双升级批）、zcode/ycode 行随同步升 3.18.2（fec97590，同批；**VENDOR.md zcode 表行当批被 merge 撤出漏入**——b8b6202c0 第三次清偿只救回 studio 行，本批随 VENDOR_SYNC=1 第四次清偿补 zcode 行）、驾驶舱/teams/yuan/整体包四行随 v1.0.16 发布轮进位（0.8.20-studio.3／v0.23.1-team.3／v2.100.4／1.0.16-overlay，载体 RELEASE-NOTES/team/VERSION/CHANGELOG/package.json 实测）；agent 行持平 v0.23.1。此前核实日停在 2026-11-09，本批清偿设计导读先行于总账本体的漂移。
2026-11-23 台账最新版与兼容升级批核对：studio 行随基线升 v0.8.30（8a51d1bcf，v0.8.28→v0.8.30 为 16 提交/117 文件，5 枚补丁适配、clean+inject 510/510 零失败幂等二连）、驾驶舱行随底座换血归 0.8.30-studio.1（扩展序归 1，声明前进包不重发）；agent/zcode/ycode/teams 行持平（v0.23.3／3.18.2 @fec97590／v2.103.0／v0.23.3-team.2）。Ycode 宿主 RPC 复制面同批同步 fec97590（旧 pin 872ad96 清偿，守门废除全文件豁免）。安装版快照 ZCode.app 3.19.1 属另账事实源，公开源码未发布，不入基线行。spec 2026-11-23-tech-ledger-latest-compat。
2026-11-26 全面复盘与发版批核对（spec `2026-11-26-release-v1.0.21-overlay.md`）：驾驶舱行同底座进 0.8.30-studio.3、整体源码包行进 1.0.21-overlay；hermes-agent 行已于 v0.23.4 换血批升 v0.23.4（agent teams 载体 v0.23.4-team.1）；studio／zcode／yuan 行持平（v0.8.30／4.0.0 @a4b44451／v2.103.0）。补丁在册由 510 增至 518（patches 504＋zcode 14）。回归矩阵全量档 23 面在 199a18ad1 首跑、标签提交 806ddd183 独立检出复跑同过（发版后加固与文档清偿见挂账台账 N36）；发版后可信 RSI 后续批新增 `governance-rsi-walkthrough`，矩阵现为 24 个测试面（推送前 10、合并前 15、全量 24）。ModelScope 通道自本版起每版加发整体源码包（双通道同件，2026-11-26 用户裁决）。本表只汇总当前载体值，此前核对段保留其成文时点，不回写历史。
2026-11-23 ZCode 4.0.0 同步发版批核对：zcode/ycode 行随基线升 4.0.0（a4b44451＝tag v4.0.0＝上游 main 头，差量 2209 文件含未发布源码的 3.19.x 全部变更；补丁 11 条零退役，004/006/009/011 重做、其余原样应用；clean+inject 510/510 零失败幂等二连）、驾驶舱行同底座进 0.8.30-studio.2、整体源码包行进 1.0.20-overlay；studio/agent/teams 行持平（v0.8.30／v0.23.3／v0.23.3-team.2）。上一段「安装版另账」的口径自本批作废：上游源码已公开，本机安装版 4.0.0 与源码基线合一。Ycode 宿主 RPC 复制面同批同步 a4b44451。spec 2026-11-23-zcode-400-upgrade-release。
2026-11-09 培训刷新批核对（成文时点在同日台账刷新批之前，所记载体值为当时快照）：hermes-studio 基线维持 v0.8.17；v1.0.14 发布载体已将驾驶舱、agent teams、yuan skill 与整体源码包分别进位到 0.8.17-studio.2、v0.23.0-team.2、v2.100.1、1.0.14-overlay，Ycode 维持 3.17.2。本表只汇总当前载体值，此前核对段保留其成文时点，不回写历史。
Electron 桌面 runtime 另有独立钉版，不与 agent teams 模块版本互推。
桌面安装身份与产物名中的 SwarmStudio 属于兼容标识，
不改变主产品 AIStudio 的命名。

## D、不纳入总账的数字

以下数字随代码或运行变化，不再由本文维护：

- 补丁、路由、页签、端点、组件和 spec 数量。
- 测试文件、测试用例、通过与失败数量。
- 调研轮次、吸收批次和挂账数量。
- 单次推演的耗时、问题单和证据数量。

补丁数量从 `patches/series` 与 `zcode-patches/series` 计算。
文档数量从 `docs/superpowers/specs/` 计算。
测试结果以当次命令输出为准。
推演结果以对应 run 的证据和复盘档案为准。

## 维护规则

1. 同一数字只在权威载体定义，本表保留必要引用和口径说明。
2. 稳定参数变化时，同批变更设计依据、本文和守门测试。
3. 版本变化时，先更新版本载体，再更新本表核实值与核实日。
4. 动态实现计数不写入设计正文，也不追加到本表。
5. 缺少可靠来源时删除数字或标明未核实，不用旧值冒充现状。

2026-11-11 zcode 同步批核对：zcode 基线谱系行与 Ycode 模块行随基线升 3.18.0（b95ebaff，单 sync 提交 5099 文件，spec 2026-11-11-zcode-3180-sync-and-qwen-absorb）；补丁 002/006 重生成、010 直放、新增 011（Qwen Code 1.0 吸收：MCP inputSchema 参数名消毒＋调用回译），活跃补丁 9→10。studio/agent/驾驶舱/teams/yuan 行持平。

2026-11-11 同日收口修正（「完成未做」批）：bootstrap plugins.test **56/56 全绿**——同步批验证段初判「documents 两失败=上游存量债」系误判，真因=直跑 vitest 绕过 turbo 构建前置（test dependsOn build；office 族四插件＋node-repl-host/browser-use/zcode-site 产物缺位时 seed 完整性检查按设计拒发插件），补建后全绿；主检出引擎重建完成（pnpm install 刷新＋server 3.18.0 构建＋闭包补建）。基线行与版本值不受影响。
