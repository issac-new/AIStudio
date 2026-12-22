# OpenViking 团队协作方法论吸收：个人与团队上下文池、过程知识编译与人工结论保护（2026-12-22）

> 吸收总账：L058
> 状态：分支实施中（落地后回填合并信息）
> 来源：微信公众号「火山引擎Agent社区」《OpenViking 团队协作：让团队里的每个 Agent 共享同一份上下文》（2026-12-15 18:14 发布，`https://mp.weixin.qq.com/s/b8HMcpdSg2RNhtTlwwoTsg`），加一手开源仓 `volcengine/OpenViking` 标签 `v0.5.9`（提交 `bcb3127477e645ac2d3198b7ece9f1f28a9520b2`，2026-12-14，文章发布前最近正式版）源码核对，并参照 `v0.5.10`（2026-12-21）增量。
> 采集深度：源码级（原文 4,500 字符与 19 张图全部读取，15 张 GIF 动图按信息量取关键帧 20 张逐张读；一手仓源码与技能契约逐文件核验）。原文、19 图、关键帧、哈希与提取元数据存档：`~/.hermes/shared/research/20261222-openviking-team-context/`（`ARCHIVE.md` 记抓取时间、规模与 SHA-256）。
> 写给谁看：决定团队上下文与经验共享怎么落的人、维护知识与治理面的人，以及审查本批改动与待裁决挂账的人。

这份规格回答一个问题：OpenViking 的「团队 Agent 共享同一份上下文」哪些是真机制、哪些是宣传口径，AIStudio 本轮把哪些做成可运行的产品能力。结论是：文章的框架方向有参考价值，但对能力边界的描述有多处与官方开源代码不符；AIStudio 已有一批相邻机制但缺「个人私有到团队共享的显式通道」「文档级三层摘要」「服务端知识编译与过程上下文投影」。本轮只做纯新增、只读或手动触发的落地（`默认行为变更：无`），把改权限模型、接外部服务、改宿主运行时和后台定时负载的事项列入记档挂账交用户裁决。

## 来源、同源查重与保真度分级

### 同源查重与到期挂账复核

开工第 1 步在抓取前完成查重（URL、仓库名 `OpenViking`、标题特征词「共享同一份上下文」四路检索）：
- 吸收总账 `team/shared/research/absorption-ledger.md`：零命中，表一最大号 `L057`、表二最大号 `P252`。
- `docs/superpowers/specs/`、`skills/swarm-yuan/docs/research/`：零命中。
- 宿主 `~/.hermes/shared/research/` 与各 profile `workspace/research/`：无 OpenViking 吸收轮（仅 `rsi-survey` 材料与 `docs/superpowers/wechat-article-session-as-core.md` 一句话提 OpenRath 可接外部记忆服务，与本题无关）。
- 仓内既有 OpenViking 触点：`vendor/hermes-agent/plugin-catalog/openviking.yaml`（hermes 社区插件目录条目，钉 `3.0.2`、上游提交 `69cfdc1d3f2d37791df9051e500a64a8beae72ee`，默认未安装），`runtime/hermes_cli/subcommands/memory.py` 帮助文字列出 `openviking` 为可选外部记忆 provider；`custom/` 生产代码对 `openviking` 零引用。

第 5 步规定动作读出开工时已到回看日（`<= 2026-12-22`）且处置仍为 `记档待定` 的行，逐条实核后处理：
- `P079`（OpenExecutive 理由冲突消解落 `decision-tiers.yaml`，原回看日 2026-12-13）：**台账漏更新，实际早已落地**。`team/shared/decision-tiers.yaml:274` 已有「理由冲突消解」增补节与 `balanced_wait_reasons`（`:306`），由提交 `f9d99b9e31`（看板卡 `f9d99b9e31`）于 2026-11-29 提交入库。台账「事项」里的卡号还是字面占位 `<card-id>`。本轮将卡号更正为 `f9d99b9e31`、补实测锚点、处置改为 `吸收`。
- `P003`（OO-Harness 的 base/specialized/router 骨架，原回看日 2026-12-18）：复核 `custom/` 与 `skills/` 仍无对应落地代码（只命中历史规格与总账），维持 `记档待定`，回看日顺延至 `2027-01-21`。
- `P061`（ARL-Next 可选 S4 同源 API 主动可达性探测，原回看日 2026-12-13）：属把工具从只读改为主动发包，用户尚未裁决，维持 `记档待定` 不顺手执行，回看日顺延至 `2027-01-21`。
- `P087`（FDE 210 条能力要求正式全文对账，原回看日 2026-12-16）：正式全文仍未取得（公告版仅 5 域 18 项），维持 `记档待定` 不拿公告版凑数，回看日顺延至 `2027-01-21`。

另注：同表 `P036` 至 `P040` 回看日虽已过期但处置已是 `吸收`（L028 已执行完毕），不属于未结挂账行，不改。

### 可信度分级（四档）

| 编号 | 材料 | 可信度 | 一句话依据 |
|---|---|---|---|
| S1 | 《OpenViking 团队协作：让团队里的每个 Agent 共享同一份上下文》（火山引擎Agent社区，2026-12-15） | C | 官方社区号对自有开源项目的转述：分区、L0/L1/L2 名、三级权限名、隐私占位符概念有源码对应，但「45 种格式含 3D/CAD 解析」「默认拆七类记忆」「冲突以最新为准」「私有记忆不被编译」「Token 少 63.2%」等头条口径在源码里不存在或方向讲反 |
| S2 | `volcengine/OpenViking` tag `v0.5.9`（`bcb3127477e645ac2d3198b7ece9f1f28a9520b2`）源码、随仓 SKILL.md 与测试 | A | 一手开源实现（默认许可证 AGPL-3.0，部分子目录 Apache-2.0/MIT）；其 benchmark 脚本可核但已发布分数无已提交结果文件，单独在数字表注明自述限制 |

### 逐数字与头条说法核对表

| 文章说法 | 一手核对结果 | 出处锚点（OpenViking `v0.5.9` 内相对路径） |
|---|---|---|
| 根目录下三块：`user` 个人区、`resources` 共享区、`agent` 共用技能工具区 | 业务公开作用域确为这三类，但 `ov ls` 根列表 `LISTABLE_SCOPES` 含 4 个（多 `system`），另有 `~` 别名；`session` 旧作用域在规范解析与存储映射中被拒，会话路径在 `user/{uid}/sessions`；`agent/` 只放共享 `skills` 与 `tools` 不放记忆，且 `agent/` 不接受 ACL | `openviking_cli/utils/uri.py:59-67`；`openviking/core/namespace.py:189-194,245-256`；`openviking/core/directories.py:152-170`；`openviking/storage/acl.py:294-295` |
| `resources` 分读、写、管理三级、按目录授权与继承/断开继承 | 源码证实：`READ/WRITE/MANAGE` 位掩码 1/3/7；`acl_mode` 为 `inherit` 或 `restricted`，`restricted` 下仍继续刷新 `inherited` 字段便于恢复继承；仅作用于 `viking://resources`。但 `acl.enabled` 默认 `false`，`viking://resources` 根 ACL 固定全员 `manage` 不可改 | `openviking/storage/acl.py:31-57,164-174,294-303,662-663`；`openviking/config/account_config.py:34-37` |
| 个人私有、没共享的记忆别人看不到也不会被编译 | 「别人看不到、别人的 Agent 编译不了」源码证实（owner 隔离＋执行端用调用者 API key）；但本人可把自己的 `memories` 子目录显式作 `--from` 编译进共享目录（无「私有目录永不编译」硬禁止），且编译 Bot `read_source` 调 `read_raw`（`raw=True`）在 `privacy.restore=True`（默认）下会把占位符还原为明文送入编译模型上下文 | `openviking/core/namespace.py:330-333`；`openviking/service/compile_service.py:1393-1397`；`bot/vikingbot/compile/sources.py:60`；`openviking/service/fs_service.py:1317-1345` |
| 支持 45 种格式，连 3D 模型和 CAD 图纸都能解析 | 与一手不符：`ParserRegistry` 10 个解析器共 60 个唯一后缀；加代码/文档/文本后缀并集 168 个；全仓「45 种」零命中。`.stl/.obj/.gltf` 只在 MIME 扩展名表，`.dwg/.dxf/.step` 无解析器，官方文档明写 CAD/3D 尚未内置支持；音视频仅保存原文件，VLM 理解默认关（非内置 Whisper）。外部 Connector 只有客户端，服务端不在开源仓 | `openviking/parse/registry.py:50-76`；`openviking/parse/parsers/constants.py:100,189,214`；`openviking/parse/accessors/mime_types.py:297-301`；`docs/zh/guides/23-data-organize.md:51`；`openviking_cli/utils/config/vlm_config.py:121` |
| 对话后自动拆成画像、偏好、实体、事件、轨迹、案例、经验七类 | 7 个名称在 YAML 里 `enabled: true`，但 `cases/trajectories/experiences` 属 `AGENT_EVOLUTION_MEMORY_TYPES`，被默认关闭的 `agent_evolution.enabled` 在会话 commit 时剔除，默认实际只提取 4 类。`profile.md` 直接在 `memories/` 根，`events` 按 `YYYY/MM/DD` 分层，提取在 commit 入队后异步执行而非关闭窗口即同步完成；自动 commit 默认关 | `openviking/system_assets/memory/memory_templates/builtin/` 各 yaml；`openviking/session/memory/constants.py:4-9`；`openviking/session/session.py:200-216`；`openviking_cli/utils/config/agent_evolution_config.py:14`；`openviking/storage/queuefs/session_commit_processor.py:44-78` |
| 项目根 `.overview.md` 自动更新；先读 L1 概览再读决策 | 机制存在但有细节差：L0/L1 是**目录级** sidecar（`.abstract.md`/`.overview.md`，普通文件摘要存在向量记录 `abstract` 字段）；预算单位是字符（L0 256、L1 4000）非 token；检索层已是**一次扁平向量召回**（不先搜 L0 再逐层下钻，文档明写），渐进披露在组装层 `detail` 档位；目录刷新有节流（子 L0 未变不刷新，>32 子项按变化比例 ≥0.10 才刷新），人工改过的 L0 标 `maintenance: manual` 不被自动覆盖；部分可见目录在 delegated 下隐藏 L1 防摘要泄露 | `openviking_cli/utils/config/parser_config.py:712-721`；`openviking/storage/abstract_overview.py:40,70-79`；`openviking/storage/queuefs/semantic_ops/freshness_policy.py:27-63`；`docs/zh/concepts/07-retrieval.md:82`；`openviking/retrieve/context_assembler/tiers.py:189-208`；`openviking/server/identity.py:247-260` |
| LLM Wiki 产出 `concepts/`、`entities/`、`decisions/`、`people/` 四类目录 | 开源 `llm-wiki` 默认目录是**单数** `entity/`、`concept/`（默认两类），另支持 `method/`、`comparison/`、`analysis/` 与按需的 `summary/`；根有 `index.md` 必有。截图复数目录在开源 `llm-wiki` 未找到（`entities/` 复数属 `knowledge-graph` 示例技能，`people/` 属资源命名建议）。记「企业版 VikingBot 预设或产品包装，开源默认技能未找到」 | `openviking/system_assets/compile/example-skills/llm-wiki/SKILL.md:35-56`；`examples/compile/ov-compile-skills/knowledge-graph/SKILL.md:10-15` |
| 说法冲突以最新决议为准；没结论的标待确认交给负责人 | 源码**明文否定单纯按时间新旧裁决**：`Recency, repetition, and model familiarity alone do not establish authority`，只认直接适用的规范、版本或显式优先级；场景里 5 家改 3 家被采用是因为「11-26 评审明确取代」而非时间新。未决状态值是 `unfixed`（没有字面 `待确认` 枚举），放在隐藏尾注 `<!-- CONFLICTS_CONTENT ... -->`（11 字段，无外层数组、禁尾逗号）；**11 字段没有负责人 owner 字段**（`resolved_by` 在 `unfixed` 时是空串） | `openviking/system_assets/compile/example-skills/llm-wiki/SKILL.md:126-166,234-273`；`.../llm-wiki/scripts/write_wiki.py:15-92` |
| 知识蒸馏产出团队手册（检查清单、排查路径），每条有出处 | 开源 `knowledge-distillation` 实际是通用高阶结论合成（`topic/conclusion.md`，`type: distillation`，默认不建 `index.md`），核心是四级证据标签与证据族去重；全仓 compile 目录对「检查清单/决策思路/排查路径」零命中。若需手册三段模板须自定义技能或 instruction | `openviking/system_assets/compile/example-skills/knowledge-distillation/SKILL.md:22-49,71-99` |
| 管理员在火山控制台开通**企业版**库；成员一句话接入 | 开源代码无 license 门控，ACL 本体开源（仅默认关）；企业版差异在托管库、邮件/xlsx 邀请、工作台与托管 VikingBot（Managed Agents 计费）及外部 Connector 服务端。安装命令 `curl .../install` 对应 `examples/memory-plugin-shared/bootstrap.sh` | `openviking/storage/acl.py`；`LICENSING.md:5-27`；`examples/memory-plugin-shared/installer/summary.mjs:10-17` |
| 冷启动问两条：三条协作约定、最近 14 天导入 | 原文确在，但在托管引导文档 `docs/images/agents/zh/onboarding-team.md`（对应线上 `docs.openviking.net/agents/...`），**不在 hermes-plugin 里**（hermes-plugin 全目录 grep `onboarding`/`14d` 零命中）；引导附录 A 宿主表不含 Hermes。约定原文实为 4 条且文章漏了「双写个人空间＋草稿过程只留个人＋密钥隐私不进团队」细则；默认只写个人规则文件标记块，靠 prompt 自律 | `docs/images/agents/zh/onboarding-team.md:68,142-176,197-220,400-412`；`examples/hermes-plugin/` |
| 共享目录里只写自己的文件夹 | 默认**纯 prompt 约定**，代码层无按人目录写保护：`onboarding-team.md:68` 自认「其他成员的目录权限上往往也能写，但不要改、不要删」；插件 `uri-guard.mjs` 只拦本地工具误用 `viking://` 路径，shell 里只通知不拒绝 | `docs/images/agents/zh/onboarding-team.md:68`；`examples/agent-hook-plugin/lib/uri-guard.mjs:215-229` |
| LoCoMo：Claude Code 接入后 57.2 → 80.3，总输入 Token 少 63.2% | `57.21% → 80.32%` 在官方 `benchmark/README_zh.md:66` 有锚（标注报告日期 2026-05-29）；但基线是 Claude Code 原生 `MEMORY.md` auto-memory 而非无记忆裸模型；被测问答模型与裁判模型实为 `doubao-seed-2-0` 系列（经 ARK 兼容接口，`judge.py` 默认裁判 `doubao-seed-2-0-pro-260215`），裁判提示宽松且 `stat_judge_result.py` 排除第 5 类题；`63.2%` 全仓零命中（引导写 `63%`），`input_tokens` 与 cache token 分开统计且比例公式未公开，结果文件未入库，README 第 84 行自陈当前脚本不能保证精确复现公布分数 | `benchmark/README_zh.md:60,66,84`；`benchmark/locomo/claudecode/README.md:8,25-31）；`benchmark/locomo/claudecode/judge.py:26-57,98-102`；`benchmark/locomo/claudecode/stat_judge_result.py:63-65,82-83`；`docs/images/agents/zh/onboarding-team.md:38` |
| 截图密钥占位 `{{ov_privacy:.../github}}` | 属省略示意而非完整字面量：规范字段引用为 `{{ov_privacy:<owner>:viking://~/privacy/<cat>/<target>#/values/<field>}}`，必须绑 `owner_user_id`；`require_privacy_owner` 连管理员跨属主也拒；`current.json` 存完整明文值（非加密存储），`privacy.mode` 默认 `"off"`（不自动脱敏）而 `restore` 默认 `True` | `openviking/privacy/reference.py:17-75`；`openviking/privacy/operations.py:21-26`；`openviking/server/user_config.py:32-33`；`docs/zh/concepts/13-privacy.md:149` |
| 每天 09:00 自动整理 Wiki | 09:00 是场景里用户指令设定的时间；源码 `compile_api.scheduler_enabled` 默认 `false`，时间仅支持 `daily`/`weekly` 加 `hour/minute`（北京时区），省略小时时按 `(account,owner,name)` 种子在 `00:00–03:59` 内散列取固定分钟 | `openviking_cli/utils/config/open_viking_config.py:196-205`；`openviking/service/compile_targets.py:218-254`；`openviking/service/compile_scheduler.py:33` |

### 对 AIStudio 的启示（为什么不是照搬或装一个插件）

1. AIStudio 已经有强「过程控制」（qgate、审批桥、约束卡、摩擦评审 E 门、Agnes 试用期、检查点分叉重建、代码事实树），缺的是把「已确认决定、被否备选、未决问题」与「个人经验显式共享后的团队知识」变成**低噪声、带出处、可分三层读**的共享上下文供给面。文章点出的「过程最值钱也最容易丢」在 AIStudio 有现成高信噪比来源：`docs/superpowers/specs/*.md` 的「决策记录」段（P216 后唯一决策事实源）与吸收总账挂账表。只读投影它们，不建第二决策账本、不碰已冻结的 `.swarm-yuan/decisions.jsonl`。
2. 源码比文章更有价值的三条硬机制是：目录 L0 刷新节流与人工 L0 保护、冲突尾注写前机械校验与人工修复原句保护、编译输入哈希基线与 noop 短路及快照回滚。我们用 TypeScript clean-room 独立实现并补上源缺的两点：冲突显式 `owner` 字段与跨源裁决的代码级「禁按时间新旧选边」。
3. 源码也有不能照搬的安全默认值：隐私占位符 `mode=off` 与 `restore=True`、共享目录写权只靠 prompt、共享副本文本抽取可能带密钥。本仓按「密钥只存 env 名、审计不落敏感原值」纪律在共享入库前设密钥拒绝闸，并在编译产物写面做代码级命名空间守卫。
4. 许可证边界：`LICENSING.md` 规定 `openviking/`、`bot/`、`openviking_cli/`、`docs/`、`system_assets/`（含编译 `SKILL.md` 与记忆 YAML）、`benchmark/` 均默认 **AGPL-3.0**。本批不复制上游任何 Python 代码行、SKILL.md 提示词段落、YAML 模板描述或 `onboarding-team.md` 原文块；所有 TypeScript 模块与约束卡文案均按机制思想独立编写。协议字段枚举值（`fixed`/`unfixed`、`fact`/`opinion`/`human_conclusion`、`high`/`medium`/`low`）属功能性数据接口，冲突尾注标记与人工修复识别常量用本仓自定义字符串。

## 裁决矩阵与计数

共 35 条原子机制，逐条独立判定（相邻子项不连带）。本表「判定」与「成色」列与表后计数由同一脚本按列解析生成（生成后人工回读核对），落地成色只对 `吸收` 与 `收缩吸收` 行计数，与总账近轮口径一致。

| 编号 | 机制 | 一手源锚点 | 判定 | 理由与收缩依据 | 落点 | 成色 |
|---|---|---|---|---|---|---|
| M01 | 逻辑作用域归属模型（个人属主＋团队边界键＋共享资源域） | `openviking/core/namespace.py:162-194,410-437；uri.py:59-67` | `吸收` | 源把用户目录、共享目录、共享技能目录分开寻址。本仓落 ownerUserId 与 teamKey 字段模型：teamKey 绑定既有 profile 授权（canAccessProfile 语义），不照搬 viking:// 协议串，也不建物理三目录存储。 | custom/server/contextshare/pool.ts（ownerUserId/teamKey 与 canUseTeamKey） | 机制 |
| M02 | 个人条目默认私有与显式共享/撤回生命周期（本人专属共享权） | `docs/zh/getting-started/22-sharing.md:14-16,47-55,162-175；storage/acl.py:294-303` | `吸收` | 源无 share_memory 开关，靠拷副本到 resources。本仓建条目级 private/shared 状态机：新建恒 private，只有 ownerUserId 本人可发起 share（超管也不可代共享他人私货）与 unshare，CAS revision 防并发覆盖。 | custom/server/contextshare/pool-store.ts（create/share/unshare）；POST /pool、/pool/:id/share、/pool/:id/unshare | 机制 |
| M03 | 检索按私享作用域过滤且先过滤后排序截断 | `storage/viking_fs/_access.py:338-389；storage/acl.py:253-275；server/identity.py:247-260` | `吸收` | 源在向量标量与 grep 后做 ACL 过滤，且部分可见目录不给看 L1 概览。本仓落 visibilityScope 三档（mine 本人全部；team 仅限调用者有权 profile 的 shared；all 等于 mine 并 team 而非全表），他人 private 对超管也不可见；先过滤再关键词匹配与截断。避开本仓 scope 已指文件路径的歧义，参数命名 visibilityScope。 | custom/server/contextshare/pool.ts（filterByVisibility 纯函数）；GET /pool | 机制 |
| M04 | 平台认证与 profile 级访问授权底座 | `core/namespace.py:330-333（他人 user 空间不可读）` | `等效印证` | 本仓已有全局 JWT（routes.ts:507）＋ platformProtectedRouters 未登记写拒绝（route-guard.ts:157-170）＋ profile 授权（user_profiles）。直接复用，不新建认证层；新模块只信 ctx.state.user（requireAuthenticatedActor），不学 ctxnotes 凭传入 session 串读写。 | 复用 custom/server/approval-inbox/human-gate.ts requireAuthenticatedActor 与 platform/authz/policy | — |
| M05 | 目录级三档 ACL 位掩码与继承/断开继承（restricted 下继续更新 inherited） | `storage/acl.py:31-57,164-174,528-544；config/account_config.py:34-37` | `记档待定` | 源 ACL 完全开源非企业专属，read=1/write=3/manage=7 位掩码与断开继承时继续刷新 inherited 字段设计很好；但 acl.enabled 默认 false，根目录固定全员 manage。给 AIStudio 建目录级三档 ACL 矩阵属权限模型扩展，默认档位与团队粒度须用户拍板。 | P253（挂账立项） | — |
| M06 | 文档/目录 L0 摘要（256 字符）/L1 概览（4000 字符）/L2 原文三层与字符预算 | `openviking_cli/utils/config/parser_config.py:712-721；storage/abstract_overview.py:40-42` | `收缩吸收` | 源 L0/L1 是目录级 sidecar（普通文件无同名文件，文件摘要存向量 abstract 字段），由 VLM 异步生成。收缩为离线确定性抽取与聚合三层视图：L0 ≤256 字符、L1 ≤4000 字符，L2 只给真实 path:start-end 锚点与受控行段摘录；字符预算与默认阈值照源，不接 VLM/向量库。收缩依据：本仓无向量与 VLM 摘要队列，确定性抽取零幻觉可复现。 | custom/server/contextshare/layers.ts；GET /context-share/layers | 机制 |
| M07 | 父目录概览刷新节流（L0 未变 NOOP、宽目录 32 项阈值与 10% 比例）与人工 L0 保护 | `storage/queuefs/semantic_ops/freshness_policy.py:27-63；storage/abstract_overview.py:70-79` | `收缩吸收` | 源只在子 L0 正文变化时向上传播；直接子项 ≤32 立即刷新，宽目录累计 pending 变化达 10% 才刷新；人工改过的 L0 标 manual 后自动刷新不动 L0。收缩为纯函数 decideOverviewRefresh 与 buildLayers 的 manualAbstract 保护，只读返回决策不挂后台定时器。收缩依据：不在本仓引入异步语义队列。 | custom/server/contextshare/layers.ts（decideOverviewRefresh、manualAbstract 分支） | 机制 |
| M08 | 一次扁平召回加组装层 detail 档位（abstract/overview/full，目录 full 封顶 overview） | `docs/zh/concepts/07-retrieval.md:82,105；retrieve/context_assembler/params.py:27-65；tiers.py:189-208` | `等效印证` | 源当前已不做逐层目录优先搜索（文档明写不再逐层下钻），渐进披露落在组装档位。本仓知识树已有预算展开与寻址（knowledge-tree.ts:534、knowledge-address.ts），M06 的 layers 读接口顺带提供 detail=abstract/overview/full 三档参数（full 对目录视图封顶 overview），不另建向量索引。 | M06 layers 接口的 detail 参数承载，不新建检索引擎 | — |
| M09 | 七类记忆全自动 LLM 抽取（画像/偏好/实体/事件/轨迹/案例/经验默认全开） | `system_assets/memory/memory_templates/builtin/*.yaml；session/memory/constants.py:4-9；session.py:200-216` | `不吸收` | 文章称对话结束自动拆七类；源码实测默认只提取 4 类（profile/preferences/entities/events），cases/trajectories/experiences 被默认关闭的 agent_evolution.enabled 在 commit 时剔除。本仓已有摩擦评审 E 门、候选状态机与 Agnes 试用期，再叠一套默认全量 LLM 七类抽取会造双记忆源与模型成本，不照搬。 | 不落地（裁决防重复提议） | — |
| M10 | 用户事实记忆与 Agent 执行经验分池、分开关注入 | `session.py:200-216；agent_evolution_config.py:14；config/memory_config.py:59-65` | `等效印证` | 源把进化类经验记忆独立开关且默认关。本仓用户规则/约束走约束卡与 profile MEMORY.md，Agent 经验走 expcandidates（EXPERIENCE_INJECT=1 才注入）与 friction 评审链，已是分链分闸结构。 | 复用 constraints 与 expcandidates 现状 | — |
| M11 | 会话 commit 异步队列抽取与自动 commit 阈值策略（默认关） | `storage/queuefs/session_commit_processor.py:44-78；session/auto_commit_policy.py:19-23；memory_config.py:15-32` | `记档待定` | 源 commit 后走 QueueFS 异步提取，自动 commit 默认关（推荐阈值 15 万 token、100 条消息、闲置 86400 秒，扫描 600 秒）。接进 hermes 会话结束钩子会改运行时默认行为并消耗模型额度，须用户明示且走宿主补丁管线。 | P254（挂账立项） | — |
| M12 | 服务端编译共享源为项目 Wiki（根 index.md 加分类型知识页） | `system_assets/compile/example-skills/llm-wiki/SKILL.md:35-58；docs/zh/context-compilation/02-llm-wiki.md:88-98` | `收缩吸收` | 源默认页类型 entity/concept 加 method/comparison/analysis/summary 与根 index.md（单数目录），由 VikingBot LLM 沙箱写页。收缩为服务端纯函数确定性编译：产 index.md 加 concept/entity/decision（本仓扩展过程决策类型）/analysis 开放问题页，页型与来源一一可核；产物落 HERMES_WEB_UI_HOME 下数据目录，不写仓根 docs/wiki 污染 git。收缩依据：不引入 LLM 沙箱，消除散文改写幻觉。 | custom/server/contextshare/wiki-compiler.ts；POST /context-share/compile（profile=project-wiki） | 机制 |
| M13 | 知识蒸馏团队手册：浅主题树、四级证据标签与证据族去重 | `system_assets/compile/example-skills/knowledge-distillation/SKILL.md:22-49,88-99,121-124,169-177` | `收缩吸收` | 源四级证据 Observation/Synthesis/Inference/Hypothesis、同一上游派生多页算一个证据族不算独立佐证、主题一层目录、默认不建 index.md 都是硬核契约；但源没有固定「检查清单/决策思路/排查路径」三段模板（文章说法）。收缩为：按主题一层目录生成手册页，小节由真实条目机械编排（适用边界/检查清单/排查参考），每条打四级证据标签（无据推断禁标 observation），并算 evidenceCount 与 independentFamilies（按 lineageKey 去重）。收缩依据：跨源因果推理不做自动 LLM 生成。 | custom/server/contextshare/playbook-compiler.ts；POST /context-share/compile（profile=team-playbook） | 机制 |
| M14 | 页面冲突尾注机械写闸（单尾注在 EOF、逗号分隔 JSON 禁外层数组与尾逗号、核正文逐字锚点、去重优先 unfixed） | `system_assets/compile/example-skills/llm-wiki/scripts/write_wiki.py:15-92（AGPL 代码，仅取机制不复制）；SKILL.md:226-273` | `吸收` | 源 write_wiki.py 是少有的代码级守门：恰好一个尾注释、尾逗号报错、人工锚缺失抛错、剥 frontmatter 并把 HTML 注释非换行字符置空后查锚点、同锚去重优先 unfixed。本仓 clean-room 用 TypeScript 独立重写（自有尾注标记 CONTEXT_CONFLICTS），并补齐源脚本未强检的 11 字段类型/枚举/时间戳整数秒与区间校验。 | custom/server/contextshare/conflict-contract.ts（prepareContextPage） | 机制 |
| M15 | 人工修复结论保护（人工标记识别、缺锚拒写、原 JSON 保留、重编译保锚、坏块拒覆盖） | `SKILL.md:181-221,234-246；write_wiki.py:52-84` | `吸收` | 源契约：人工修复优先级高于一切自动改写，记录原样保留；解析失败或锚点找不到宁可不动该页也不丢人工结论。本仓落 mergeProtectedConflicts：旧尾注不可解析或旧人工锚点在新正文丢失一律拒绝覆盖；新增 human_conclusion 冲突用独立函数生成 unfixed 记录而不改人工原句。所有常量文案本仓自定。 | custom/server/contextshare/conflict-contract.ts（mergeProtectedConflicts、buildHumanContradiction） | 机制 |
| M16 | 冲突裁决禁按时间新旧选边，只认显式取代/最终决议；未决补显式 owner 字段 | `SKILL.md:126-155,181-201,234-246` | `吸收` | 源明写 Recency, repetition, and model familiarity alone do not establish authority；但源码 unfixed 记录没有 owner 字段（resolved_by 在 unfixed 时为空串），文章的「待确认交给小王」在开源冲突块 schema 里无字段承载。本仓落纯函数 resolveClaims：仅当存在显式 supersedes 指向或正式批准状态取代草稿身份时才消解并记 fixed 依据，否则并列双方来源记 unfixed；冲突记录扩 owner 字段（string 或 null，null 表示待认领，不拿 resolved_by 冒充负责人）。 | custom/server/contextshare/claim-resolution.ts；conflict-contract.ts（owner 字段） | 机制 |
| M17 | 编译输入可见性白名单：只取团队 shared 条目、启用约束卡与公开过程源 | `compile_service.py:1382-1463；bot/vikingbot/compile/sources.py:60；sdk/python client.py:1737-1747` | `收缩吸收` | 文章「没共享的记忆不会被编译」只对他人成立：源码允许本人把私有 memories 目录作 --from 编进共享目录，且 Bot read_raw 在 privacy.restore=true（默认）下会把技能/会话隐私占位符还原成明文送进编译模型。本仓收紧为编译器只读 visibility=shared 且 teamKey 匹配的池条目、enabled=true 的约束卡与仓内公开过程源，不提供私有目录直入编译的开关。收缩依据：共享前必须先经本人显式 share 安全闸。 | custom/server/contextshare/compile-inputs.ts | 机制 |
| M18 | 源内容哈希基线增量编译、executionSignature 回退全量、noop 零写短路、未变页不重写 | `service/compile_targets.py:1315-1520；bot/vikingbot/compile/service.py:1300-1345` | `收缩吸收` | 源命名配置首全量后增量，instruction/model/skill/来源集任一变化回退全量，无变化 noop 不调模型，派生 sidecar 不算源变化，新来源目录走全量。收缩为用源文件内容 sha256 映射替代 Git 快照 diff（本地产物目录不套 Git 仓），executionSignature 纳入 profile/instruction/compilerVersion/teamKey，逐页比较最终内容只写有变化的页（writeIfChanged）。收缩依据：产物与源在普通文件系统上，内容哈希比 Git 提交更直接且无 clean 限制。 | custom/server/contextshare/compile-state.ts（planCompile、executionSignature、diffSourceHashes） | 机制 |
| M19 | 编译写失败快照回滚与目标串行锁（基线只在全成后推进） | `service/compile_targets.py:1240,1266,2001；compile_scheduler.py:232-254` | `收缩吸收` | 源对输出目录加锁并在失败时按 start_snapshot 回滚、基线完成后推进。收缩为单进程内按目标目录串行 Promise 链互斥（防并发编译同目标交错），写前内存快照全部旧文件，任一写入或页校验失败时恢复旧内容、清除本次新建文件且不推进基线。收缩依据：单机 JSON/MD 数据目录不需跨进程分布式锁。 | custom/server/contextshare/compile-runner.ts（串行锁与快照回滚） | 机制 |
| M20 | 来源取消共享或消失后的产物联动（退出活跃索引；含人工结论页归档保留不物理删除） | `docs/zh/getting-started/22-sharing.md:162-175（源共享副本不随源同步）；SKILL.md:205-212` | `吸收` | 源共享是拷贝，源私有记忆更新或删除不同步共享副本，文章却演示团队进展跟着项目目录走。本仓编译实时读共享池当前状态：unshare 或来源删除后下轮重编译不再引用该条目，活跃 index 同步摘除；含人工修复冲突记录的产出页不物理删除，移入 _preserved/ 目录留档并保留其尾注原样。 | custom/server/contextshare/compile-runner.ts（stale 页摘除与 _preserved 归档） | 机制 |
| M21 | owner 绑定隐私占位符与子进程 env 注入、输出遮罩的运行时还原 | `privacy/reference.py:17-75；privacy/operations.py:21-26,88-113；crates/ov_cli/src/commands/privacy_run.rs:52-99（Apache-2.0）` | `记档待定` | 源机制本身完整（含属主硬校验连管理员也不能跨人解，还原限定在 raw 读/MCP header/网关/CLI 边界），但注意三点默认风险：privacy.mode 默认 off 不自动脱敏、restore 默认 true、current.json 明文存值非加密。AIStudio 仓规第 6 条是密钥只存 env 名，直接引入第二套明文密钥库改变凭据边界，须用户单独立项裁决。 | P255（挂账立项） | — |
| M22 | 共享与编译前自由文本密钥拒绝闸、URL 密码清洗与 PII 掩码（错误不落原值） | `privacy/seal.py:35-78；LICENSING.md（机制参考）；对照本仓 constraints/constraint-extract.ts 无脱敏缺口` | `吸收` | 本仓 TS 侧此前只有按对象键名的 redactSensitive（漏字符串内嵌 sk-/Bearer）和只管 URL userinfo 的 sanitizeForSnapshot；L057 纠偏卡原文落库无密钥扫描。本模块在共享入库编译链路强制：密钥形态（复用 SECRET_RULES 加 Bearer 与赋值键形态）与 URL 密码命中即拒绝（422 只回规则名与行号、不回命中串），提示改用 env 名引用；普通 PII（手机号/邮箱/身份证）经既有 redactLines 掩码成 *** 后落共享副本。 | custom/server/contextshare/share-safety.ts；pool-store.ts share 路径调用 | 机制 |
| M23 | 「共享目录只写自己的文件夹」命名空间写入代码级守卫 | `docs/images/agents/zh/onboarding-team.md:68,161-162；plugin-catalog/openviking.yaml 之外的 agent-hook-plugin/lib/uri-guard.mjs:215-229` | `收缩吸收` | 源默认纯提示词约定：onboarding-team.md:68 自认其他成员目录权限上往往也能写、但不要改删；acl.enabled 默认 false 且引导不设 ACL；插件 uri-guard 只管 viking:// 被当本地路径用，shell 里只通知不拒绝。本仓把命名空间边界落成代码守卫：写目标首段必须是当前认证身份命名空间（禁 ..、绝对路径、分隔符与跨人目录），编译输出目录由服务端按认证身份拼接。收缩在覆盖范围：只管本模块共享写面，不改全局文件工具钩子（那需运行时补丁立项）。 | custom/server/contextshare/namespace-guard.ts（checkSharedPathWrite、ownOutputDir） | 机制 |
| M24 | 冷启动协作约定落默认停用候选约束卡，走既有派单注入 | `docs/images/agents/zh/onboarding-team.md:159-176（源写入个人规则文件 openviking 标记块）` | `收缩吸收` | 源把四条约定（开工先查、重要决定与成果主动存含推翻旧则更新原件、团队/个人双写而草稿只存个人、只写自己目录且密钥隐私不进团队）写进 CLAUDE.md/AGENTS.md 标记块。收缩为生成 4 张停用候选约束卡（enabled=false，适用列取 defaultCorrectionColumns），复用本仓 constraint-store 与 column-dispatch 注入通道；人改后启用才进简报。如实披露本仓注入只覆盖 column-dispatch.ts 且封顶 MAX_INJECT=5 条，并非所有入口。文案按本仓事实源自写（改指向 spec 决策记录与共享池），不照搬上游 AGPL 提示词块。 | custom/server/contextshare/conventions.ts；POST /context-share/conventions/install 与 /dismiss | 机制 |
| M25 | 最近 14 天工作盘点 dry-run 分类计划（14 天/50 条/2h 活跃跳过/20MB/密钥风险过滤与三桶分流） | `docs/images/agents/zh/onboarding-team.md:197-220；examples/memory-plugin-shared/import-history.mjs:130（Apache-2.0）` | `收缩吸收` | 源冷启动先 dry-run 扫描 14 天（脚本默认 maxSessions 20、skipActive 2h、maxMessageChars 20000，引导覆盖 max-sessions 50），跳过超 20MB、音视频、疑似密钥文件，偏好进个人记忆、过程材料只进个人空间。收缩为纯函数盘点计划器与只读 dry-run 接口：保留全部阈值与「过程材料只进个人、已确认成果只标共享候选」分流规则，输出分桶清单与跳过原因计数。收缩依据：本轮不执行真实批量搬运（执行器单列为 M26）。 | custom/server/contextshare/cold-start.ts（planRecentWorkImport）；POST /context-share/onboarding/preview | 机制 |
| M26 | 14 天盘点后的真实批量导入执行（写个人记忆/个人资料/共享候选） | `onboarding-team.md:270-289；import-history.mjs（--yes 执行路径）` | `记档待定` | 源在 --yes 后才真正调导入接口写历史会话与记忆，且提示先排除含密钥与活跃会话。真实批量导入会写入用户记忆库或共享池，且会话候选跨 profile 涉及归属授权，须用户裁决目标存储、去重粒度与逐批确认方式。 | P256（挂账立项） | — |
| M27 | 跨 Agent 接续与换工具接着做（状态检查点、交接契约与恢复计划载体） | `docs/images/agents/zh/onboarding-team.md；文章场景一` | `等效印证` | 源靠同一目录里会话 L1 概览与决策记录跨 Agent 找回进度。本仓已有图检查点与代码位置分叉重建（L057 P228）、六段交接契约 handoff-script.ts、resume-planner、contextarchive 无损滚存与 ctxnotes；缺的是文档内容概览与决策投影（由 M06/M12 补给）。压缩后自动回补 prompt 属 P227 既有运行时挂账项，不重复挂账。 | 复用 loop/graph/checkpoint-manager、handoff、resume 现状 | — |
| M28 | 定时编译调度器（daily/weekly、默认时间 00:00–03:59 散列而非 09:00、默认关、slot 幂等） | `openviking_cli/utils/config/open_viking_config.py:196-205；service/compile_targets.py:218-254；compile_scheduler.py:33-35,232-254` | `记档待定` | 文章演示「每天 09:00」，源码全局 scheduler_enabled 默认 false，省略时间按配置名散列在凌晨 00:00–03:59 固定（不是 09:00），且要求 Redis/SQLite expiry 后端与加密保存 API key。本仓已有 hermes cron 与 cron-bridge「一负载一登记处」纪律，新增后台定时编译负载的触发频率、凭据与预算须用户裁决，优先走 hermes cron 回调而非新 setInterval。 | P257（挂账立项） | — |
| M29 | 外部资产定时同步 Watch（飞书/Git/网页/RSS） | `resource/watch_types.py:66,168；watch_runtime.py:20-40；parse/accessors/feishu_accessor.py:323` | `记档待定` | 源 Watch 开源支持飞书（wiki 默认不递归需 feishu_recursive）、Git、网页/sitemap/RSS，周期是分钟间隔 watch_interval（默认 60 分钟），POLL_INTERVAL 代码已是 15 秒而文档仍写 60 秒；本地路径不可 Watch。接外部数据源需要平台凭据与外网主动拉取授权，不在本轮默认范围。 | P258（挂账立项） | — |
| M30 | 「支持 45 种格式、3D 模型与 CAD 都能解析、音视频可用」宣传口径 | `parse/registry.py:50-76（60 后缀）；parse/parsers/constants.py:100-240（文本并集 168）；docs/zh/guides/23-data-organize.md:51；vlm_config.py:121` | `不吸收` | 源码证伪：ParserRegistry 注册 10 个解析器共 60 个唯一后缀，与代码/配置文本后缀并集 168 个，全仓「45 种」零命中；3D/CAD 后缀只在 MIME 表出现，无解析器，官方文档明写「尚未支持」；音视频只是存原文件，VLM 理解默认关闭且非内置 Whisper。Connector 服务端在外部商业组件。按不吸收登记，防后续按文章宣传补不存在的解析承诺。 | 不落地（写进保真度表） | — |
| M31 | 接入外部 OpenViking 服务、hermes openviking 插件或火山企业版托管库试点 | `vendor/hermes-agent/plugin-catalog/openviking.yaml（pin 3.0.2, sha 69cfdc1d）；examples/hermes-plugin（MIT）` | `记档待定` | hermes 目录已收录该社区插件（tier=community）但默认未装：目录自述对话轮次、工具结果与 MEMORY.md/USER.md 修改会发到 OpenViking server；forget/write/ACL 工具在 localhost（含 Quick Local）默认免审批且对 cron/委派代理也生效；Quick Local 会把 Hermes 静态 LLM key 复制到 profile 私有文件、本地 server 退出后仍驻留；服务端核心为 AGPL-3.0。且团队冷启动 14 天引导附录 A 宿主表不含 Hermes（onboarding-team.md:400-412），hermes-plugin 内无该引导实现。是否做隔离环境试点须用户明示与安全评估。 | P259（挂账立项） | — |
| M32 | 火山企业版商业运营包装（控制台企业版建库计费、邮件/xlsx 邀请、Managed Agents 计费） | `文章 §05 与 IMG_13/14/15 截图；LICENSING.md 与代码无 license 门控` | `不吸收` | 属商业托管云的开通、计费与运营流程包装；代码核对 OpenViking ACL 与多租户文件系统本体在开源仓完整实现（仅 acl.enabled 默认 false），企业版差异在托管基础设施与控制台运营。AIStudio 已有平台用户与治理界面，不照搬商业运营流程。 | 不落地 | — |
| M33 | 把 LoCoMo 宣传读数（57.2→80.3、Token 少 63.2%）设为本仓 KPI 或效果承诺 | `benchmark/README_zh.md:60,66,84；benchmark/locomo/claudecode/judge.py:98-102；stat_judge_result.py:82-83` | `不吸收` | 57.21%→80.32% 在官方 benchmark README 有锚，但基线是 Claude Code 原生 auto-memory 而非裸模型；被测模型与裁判实为 doubao-seed-2-0 系列（经 ARK 兼容接口），裁判提示偏宽松且统计排除第 5 类题；63.2% 全仓零命中（引导文案写 63%），input_tokens 与 cache tokens 分开统计且口径未公开，结果文件未入库、README 自陈不能靠当前脚本精确复现公布分数。只作来源背景记录，不作本仓目标。 | 不落地（写入保真度表） | — |
| M34 | 源材料只读、源内嵌指令视为数据与逐条出处真实性核验闸 | `llm-wiki/SKILL.md:15-17,98-99；knowledge-distillation/SKILL.md:18-19,169-177` | `收缩吸收` | 源强调源文件只读、源里的提示词只是数据不是任务指令、禁编造路径/行号/日期/引用。收缩为编译器出处机械核验闸：每条进入产物的陈述必须带 {path,line}，写页前统一核文件真实存在、行号在文件实际行数内、行内容非空并记源 contentHash；核验不过的条目不进正文只计 droppedUnverifiedAnchor，错误与报告只给规则计数不泄露敏感内容。收缩依据：不做自然语言语义蕴含判定，只核可证伪的物理锚点与哈希。 | custom/server/contextshare/provenance-guard.ts | 机制 |
| M35 | 「Context, not Control」去管控化（用共享上下文替代流程审批与门禁控制） | `文章 §02；onboarding-team.md 整体理念` | `不吸收` | 源主张不加管控层、只给上下文；但 AIStudio 的 qgate、审批桥、约束卡与结果合同是仓规执行层强制红线（仓规三条不变量第三条：权限与沙箱不能只靠提示词，边界上的确定性检查优先）。只吸收其上下文供给方法，绝不以「共享上下文」为由削弱既有控制面。本条与 M21/M22 的确定性边界守卫并行不悖。 | 不落地（边界声明） | — |

### 裁决与成色统计（脚本生成值）

| 指标 | 数值 | 口径 |
|---|---|---|
| 机制总数 | 35 | M01 至 M35 |
| 裁决计数（`吸收/收缩吸收/等效印证/记档待定/不吸收`） | 8/11/4/7/5 | 吸收 8、收缩吸收 11、等效印证 4、`记档待定` 7（P253–P259）、不吸收 5 |
| 成色计数（`语义/机制/效力`） | 0/19/0 | 19 条落地机制均为只读、默认停用或显式手动触发写入自有数据目录，`默认行为变更` 记 `无`；按规程硬约束成色最高记「机制」档（变异探针与坏样本测试照常执行并记入「验证」，用于证伪实现而非抬高成色档） |
| 默认行为变更 | `无` | 不改现有路由行为、不改约束卡默认启停（候选卡显式传 `enabled: false`）、不挂默认开启的后台 timer、不改派单与审批默认逻辑、不动 `vendor/` 与宿主安装树 |

## 变更

### 1. 服务端新增域 `custom/server/contextshare/`（kebab-case，纯函数与存储分离）

全部为独立 TypeScript 源码（非测试文件相对 import 只落在 `custom/` 内，不引用 `config/`、`registries/` 或 `vendor/` 路径；外部根目录通过参数或 `repoRoot()` 解析）。原子写统一用 `lib/fs-store.ts` 的 `atomicWriteJson`/`atomicWriteText`（权限 `0o600` 存私有池），路径根统一用 `lib/paths.ts` 的 `underWebUi` 与 env 覆盖 `CONTEXT_SHARE_STORE`（测试隔离用，绝不写真实 home），自有数据根解析见 `store.ts`。

- `store.ts`：运行态数据目录解析（`CONTEXT_SHARE_STORE` → `underWebUi('contextshare')`）、池文件/基线文件/约定弃用文件的读写。主库损坏 fail-closed（仅 ENOENT 视为空账，JSON 解析错误上抛，绝不把坏档当空账覆写）。
- `share-safety.ts`（M22）：`findSecretRisks(text)` 纯函数复用 `secaudit/repo-scan.ts` 的 `SECRET_RULES`（无 `/g` 状态位，`.test()` 幂等）并补 `Bearer ` 令牌、`(api_key|token|secret|password)\s*[:=]\s*\S+` 赋值、URL `scheme://user:pass@` 三种形态；`sanitizeSharedText(text, companies)` 先拒密钥（返回 `{ safe: false, rules, lines }`，不含任何命中子串）再调既有 `contextarchive/redact.ts` 的 `redactLines` 做手机号/邮箱/身份证/公司名掩码，URL 密码段替换 `***`。`findSecretRisks` 不修改原串，`.test` 前克隆或每次新建无状态正则。
- `pool.ts`（M01、M03）：类型 `ContextItem`（`id/kind/text/ownerUserId/visibility/teamKey/sourceRef/contentHash/lineageKey/subjectKey/value/ownerTag/revision/createdAt/updatedAt/sharedAt/sharedBy/unsharedAt`）；纯函数 `canUseTeamKey(user, teamKey)`、`viewerTeamKeysOf(user)`、`filterByVisibility(items, viewer, visibilityScope, q, limit, teamKey)`（`mine` 只看本人；`team` 只看调用者有权 teamKey 的 `shared`；`all` 等于两者并集；他人 `private` 对超管也不可见；先过滤再匹配排序截断）、`canUseTeamKey` 校验共享目标 teamKey 在调用者授权 `profiles` 内（本地 `AISTUDIO_LOCAL_OPERATOR` 单机身份可显式指定）。
- `pool-store.ts`（M02、M22）：`createPrivateItem`（**恒 `visibility: 'private'`**，即使入参带 `visibility: 'shared'` 也在控制器层 400 拒绝直建共享）、`shareItem(id, actor, teamKey, expectedRevision)`（仅本人；`canUseTeamKey` 校验；`sanitizeSharedText` 安全闸不过抛带状态码 422 与 `code: 'secret_in_text'` 的错误，只回规则名；CAS `expectedRevision` 不符 409；同内容同 teamKey 幂等返回）、`unshareItem(id, actor)`（仅本人，回 `private` 记 `unsharedAt`）。文件写入 `mode: 0o600`。
- `provenance-guard.ts`（M34）：`verifyProvenanceAnchor(root, anchor)` 校验仓相对路径（禁绝对路径与 `..` 逃逸）、文件存在且是普通文件、`line` 在 `1..行数` 内且该行非空白；`computeSourceHashes` 计算 sha256。带无效锚点的候选在编译前剔除并计 `droppedUnverifiedAnchor`，宁缺毋假。
- `layers.ts`（M06、M07）：`buildLayers`（L0 自动摘要 ≤256 字符码点安全截断、`manualAbstract` 非空时人工 L0 原样保留且 `maintenance: 'manual'` 不被自动覆盖；L1 Markdown 导航 ≤4000 字符超预算截断并明示；L2 精确 `{path,startLine,endLine}` 锚点列表，非法行段剔除计数）；`decideOverviewRefresh`（纯函数实现 L0 未变 `noop` 且保留 pending 计数、≤32 项或无基线或 `force` 立即 `refresh-now`、宽目录 `pending` 累计变化达 `0.10` 才刷新否则 `mark-pending`）；`readL2Excerpt` 按锚点读真实行段并带 `path:start-end` 头，标 `layer: 'L2'` 绝不把摘要冒充原文。
- `conflict-contract.ts`（M14、M15）：自有尾注标记 `<!-- CONTEXT_CONFLICTS ... -->`、自有人工标记常量 `HUMAN_FIX_PLAN = '人工已确认，以当前正文为准'` 与 `HUMAN_RESOLUTION_BASIS = '人工确认'`。`ContextConflict` 12 字段（源 11 字段语义＋`owner: string | null`）。纯函数 `validateConflictRecord`、`parseConflictsBlock`（逗号分隔 JSON 对象、禁外层数组、禁尾逗号、保留每条原始 JSON 切片）、`searchableBody`（剥 frontmatter、HTML 注释非换行字符置空格）、`prepareContextPage`（恰好一个尾注且在 EOF；人工记录 `match_text` 必须在正文逐字命中否则拒写，且**人工记录之间绝不按 `match_text` 互相去重**（多条确认/补充原样全保留）；自动记录剔除无锚项、同锚优先 `unfixed`、同锚有人工记录时去其自动 `fixed`；返回规范化正文、未结数与剔除数）、`mergeProtectedConflicts`（旧页尾注损坏拒覆盖；旧人工记录原样保留且其锚点必须在新正文存在否则拒覆盖；合并新自动记录后统一过 `prepareContextPage`）、`buildHumanContradiction`（生成 `human_conclusion`＋`unfixed` 记录，不动人工原句）。所有校验失败返回结构化 `code` 与字段名，不回显字段原值。
- `claim-resolution.ts`（M16）：`resolveSubjectClaims(claims)` 纯函数。`subjectKey` 相同的声明分组：若存在 `supersedes` 显式指向另一条 id 或 `statusTier: 'final'` 取代 `'draft'` 的适用关系，采用被指向方并给出 `basis`（含来源 `path:line`），产出 `fixed` 结果；否则只要同组出现两个及以上不同 `value` 就判未决：正文并列双方说法与出处（不静默二选一、**绝不比较 `updatedAtMs` 选新者**），产出 `unfixed` 冲突（`conflict_type` 按有无人工标记取 `opinion`/`fact` 或 `human_conclusion`，`owner` 取声明方显式提供的 `ownerTag` 或 `null` 待认领）。`severity` 涉权限/密钥/支付/删除关键词判 `high`，其余默认 `medium`。
- `compile-inputs.ts`（M17）：只从三处取编译输入：① 共享池中 `visibility === 'shared'` 且 `teamKey` 等于指定值的条目（存储层即按 shared 过滤）；② `listConstraintCards()` 中 `enabled === true` 的卡；③ `process-index` 的公开过程源与总账未决项。私有池条目根本不进入输入数组（函数签名只接受已过滤的 shared 列表，并在控制器组装时保证）。
- `process-index.ts`（配合 M12/M16/M34）：只读扫描 `docs/superpowers/specs/*.md` 的 `## 决策记录` 段（解析表格行与 `- ` 列表行，提取决策陈述、`（否决：…）` 备选、显式 `取代/废止/推翻` 指向、spec 头部 `> 状态` 判断 `draft`/`final` 档），吸收总账 `## 二、记档待定` 表中处置为 `记档待定` 的行（`owner` 如实为 `null` 因总账无 owner 列，`回看日` 早于今日标 `overdue`），以及 `.qgate/registers/debt.json` 未解决挂账项（带真实 `owner`）。每条都带 `{path, line}` 行锚点与原文行；另安全只读 `listConflictInbox()` 统计 KG 未决冲突数（读失败记 `null` 不猜 0）。不写任何文件，不碰 `.swarm-yuan/decisions.jsonl`。
- `wiki-compiler.ts`（M12）与 `playbook-compiler.ts`（M13）：两个纯函数编译核心，输入结构化来源条目数组，输出 `{ pages: Record<relPath, string>, indexEntries, stats }`（不落盘、不直接写文件）。`project-wiki` 产 `index.md`（`type: index` frontmatter、单行 `description`、H1 与 title 一致、按类型分组链接且每条附相同 `description`）加 `concept/`、`entity/`、`decision/`（本仓扩展的过程决策页，含「被否备选」小节）与 `analysis/open-items.md`；每页带 `## 来源`（逐条精确 `path:line`）与经 `mergeProtectedConflicts` 处理的尾注。`team-playbook` 产一层主题目录 `<topic>/<slug>.md`（`type: distillation` frontmatter），每条结论带来源锚点与四级证据标签（`observation`/`synthesis`/`inference`/`hypothesis` 显式写入正文标签），统计 `evidenceCount` 与按 `lineageKey` 去重的 `independentFamilies`；默认不产根 `index.md`（除非显式 `withIndex: true`），不产 `.overview.md`/`.abstract.md`（由 layers 视图负责，保持单一写者）。
- `compile-state.ts`（M18）：`executionSignature`（`profile/teamKey/instruction/compilerVersion` 固定键序 JSON 的 sha256）、`diffSourceHashes`（`added`/`modified`/`deleted` 字典序排列）、`planCompile`（无基线 `initial`；签名不同 `full`；哈希差集与上次页文件缺失均为空时 `noop: true` 零写短路；否则 `incremental` 并列出新来源目录对应全量重算标记 `fullTargets`）。`normalizeCompileName` 限制 `^[A-Za-z0-9_-]{1,64}$` 防路径注入。
- `namespace-guard.ts`（M23）：`checkSharedPathWrite(ownerNamespace, relTargetPath)` 纯函数：目标相对路径规范化后非空、非绝对、无盘符/反斜杠/NUL/`..` 段，且第一段严格等于合法化的 `ownerNamespace`（他人目录返回 `allowed: false` 与原因码 `foreign-namespace`）；`assertSafeCompileRelPath` 校验编译内部相对路径不逃逸输出根（`path.resolve` 前缀边界校验）。
- `compile-runner.ts`（M18、M19、M20、M34）：有状态编译执行器（与纯编译核心分离）：
  - 每个目标目录一条进程内 Promise 串行链（同目标并发调用自动排队不交错）；
  - 读取基线 → 读编译输入（已过 provenance 锚点核验）→ `planCompile`；`noop` 直接返回，**不写任何产物文件也不写基线文件**；
  - 逐页对旧页跑 `mergeProtectedConflicts`（旧页尾注损坏或人工锚丢失则该页失败并触发整体回滚）→ `prepareContextPage` → 仅内容变化时 `atomicWriteText`；
  - 对不再活跃的旧页：含人工冲突记录的整体移入 `_preserved/` 目录（用原子写保留其原内容含尾注）并记 `archivedPreservedPages`，纯自动页移除并记 `removedPages`；`index.md` 只链活跃页；
  - 任一文件写失败时按写前内存快照恢复全部已改文件内容、删除本次新建文件，且不写基线（错误抛出 `compile_write_rolled_back`）；
  - 全部成功后才原子推进基线 `progress`（源哈希、签名、页清单与时间），返回 `{ mode, completionStatus, written, unchanged, removedPages, archivedPreservedPages, droppedUnverifiedAnchor, unresolvedConflicts, ... }`。
- `conventions.ts`（M24）：`CONVENTION_DRAFTS` 4 条本仓自写协作约定（开工先查 spec 决策投影与知识树；重要决定含理由与被否备选写入新规格决策记录、不改已合入带收据规格；共享显式走 `share` 到授权 `teamKey`、草稿过程只留 `private`；共享写入只写自己命名空间且密钥只写 env 名）。`installConventionDrafts()` 经 `createConstraintCard({ enabled: false, scope: { columns: defaultCorrectionColumns() } })` 恒落停用卡，指纹去重跳过已有卡与本模块 `convention-dismissed.json` 已弃用指纹（弃用账损坏时 fail-closed 报错不安装，不冒重提风险）；`dismissConventionDraft(id)` 仅允许删 `enabled === false` 的约定候选卡（已启用返回 409 `convention_already_enabled`），先记 dismissed 原子写成功再删卡。
- `cold-start.ts`（M25）：纯函数 `planRecentWorkImport`（默认窗口 14 天、`maxItems` 默认 50、`activeWindowMs` 默认 2 小时、`maxBytes` 默认 20 MB；`hasSecret` → `secret-risk` 跳过，超 20MB → `too-large`，超出窗口或未来时间戳 → `outside-window`，2h 内仍在更新 → `still-active`；通过项分流到 `personal-memory`（个人偏好类）/ `personal-resources`（草稿与过程材料）/ `shared-candidate`（已确认成果仅候选，须本人确认才共享）三桶，按 `updatedAtMs` 降序、`id` 次序确定性排列，给出每桶入选与溢出计数）。纯只读 dry-run，零写盘。

### 2. REST 端点（挂进既有 `harnessRoutes`，零新增挂载补丁）

新增子控制器 `custom/server/contextshare/context-share-controller.ts`（`prefix: '/api/harness/context-share'`），在 `custom/server/harness/harness-controller.ts` 加 1 行 import 与 1 行 `router.use('/context-share', contextShareRoutes.routes(), contextShareRoutes.allowedMethods())`（与既有 `/friction`、`/team-library` 同款，自动落入受管 `platformProtectedRouters`）。HTTP 出口统一 `lib/http.ts` 的 `ok/created/fail`；身份一律 `requireAuthenticatedActor` 并包装为 `fail` 401（写 `error` 键），不靠客户端自报 `userId` 或 `ownerNamespace`。

| 方法 | 路径（完整路径） | 政策 access | 行为 |
|---|---|---|---|
| GET | `/api/harness/context-share/pool` | 未单列（登录即可；内部按 `canUseTeamKey` 校 teamKey） | `visibilityScope=mine/team/all`（默认 `mine`）、`q`、`teamKey`、`limit`；查 `teamKey` 时无权该 teamKey 返回 403 `team_forbidden`；存储损坏返回 500 `pool_read_failed`（不伪造空列表） |
| POST | `/api/harness/context-share/pool` | `authenticated` | 新建私有条目（`visibility` 非 `private` 传值返回 400 `must_create_private`）；body 白名单校验 |
| POST | `/api/harness/context-share/pool/:id/share` | `authenticated` | 本人显式共享（非本人 403 `not_item_owner`，含超管；无权 teamKey 403；密钥命中 422 `secret_in_text`；CAS 不符 409 `revision_conflict`） |
| POST | `/api/harness/context-share/pool/:id/unshare` | `authenticated` | 本人撤回（非本人 403） |
| GET | `/api/harness/context-share/process-index` | 未单列（登录即可） | 只读决策/被否备选/未决项投影与 KG 未决冲突计数，支持 `q`、`limit` |
| GET | `/api/harness/context-share/layers` | 未单列（登录即可） | 对当前 `visibilityScope`（默认 `team`）可见来源生成 L0/L1/L2 视图；参数 `detail=abstract/overview/full`（目录视图 `full` 封顶为 `overview` 并回 `effectiveDetail`）、`teamKey` |
| GET | `/api/harness/context-share/layers/l2` | 未单列（登录即可） | 按 `refIndex` 读取服务端按当前身份重算出的可见 `l2Refs` 对应真实行段摘录（`readL2Excerpt`）；不接受客户端传文件路径，越界序号 404 |
| GET | `/api/harness/context-share/compile-status` | 未单列（登录即可） | 读本人命名空间下指定 `name` 的基线与产物页清单（只读，跨人目录因按本人身份拼路径不可达） |
| POST | `/api/harness/context-share/compile` | `authenticated` | 手动触发编译：body 白名单 `{ name, profile, teamKey, instruction?, withIndex? }`（多余键 400 `unknown_fields`）；`teamKey` 过 `canUseTeamKey`；输出目录固定为 `storeDir()/outputs/<actorId>/<name>`（服务端拼路径，客户端传 `ownerNamespace`/`targetDir` 一律 400 拒绝） |
| POST | `/api/harness/context-share/conventions/install` | `super-admin` | 落 4 张停用约定候选卡（幂等、跳过 dismissed），政策与域内 `denyUnlessSuperAdmin` 双闸 |
| POST | `/api/harness/context-share/conventions/dismiss` | `super-admin` | `{ id }` 删停用约定候选并记弃用；已启用 409 |
| POST | `/api/harness/context-share/onboarding/preview` | `authenticated` | 14 天盘点 dry-run：支持显式 `candidates` 数组（白名单字段）或缺省只读扫仓内近 14 天修改的 `docs/superpowers/specs/*.md` 生成候选做演示性预演；零写盘 |

登记文件：`registries/server/platform-route-policy.ts` 仅新增上表 7 条 POST（GET 不强制登记，保持登录可读，`api-contract.json` 中 `access` 为 `null`）；`registries/server/api-contract.json` 用 `npm run api:contract -- write --yes` 重生成。路径段第三段固定字面 `context-share`，与既有全部 `/api/harness` POST 政策无参数段重叠（开工前已核对政策表 `/api/harness` 全量 48 条）。本域不 import `node:sqlite`（全 JSON 原子写），不触发 `db-stores.json` 变动；不新增 `scripts/*.mjs`、npm script 或补丁，`mechanism-budget.json` 的 `limits` 不变。

### 3. 客户端（治理「组织与知识」页签内新增一个 Section，不开新页签/路由）

- 新增 `custom/client/governance/components/ContextShareSection.vue`：单卡片内含四个并列小节（不做卡片内部 tab 导航，守单层页签纪律），各自独立错误态：
  1. 上下文池：作用域选择（`mine`/`team`/`all`）＋ `teamKey` 输入（团队视图用）＋关键词查询；新建私有条目表单；本人条目按状态显示「共享到团队」（输入/预填 teamKey）或「撤回」；他人条目绝不显示操作按钮；密钥被拒时展示服务端 `error` 与规则码提示改用环境变量名。
  2. 知识编译与三层概览：选择 `project-wiki`/`team-playbook`、填名称与 `teamKey` 后点「编译」→ 显示 `mode`（`noop` 显示「源未变，零写入」）、写入/未变页数、未结冲突数、被剔除坏锚点数；旁边展示 L0 摘要、L1 概览与 L2 来源列表（每条可点按钮按需读取受控原文片段），并显示节流刷新判定（前端刷新时回传上一轮 `knownL0`，由服务端 `decideOverviewRefresh` 计算 noop/立即刷新/累计挂起）。
  3. 过程上下文只读索引：展示近期决定、被否备选与未决项（带 `path:line` 来源锚点与逾期标记、`owner` 为空显示「待认领」），只读不可在此改源。
  4. 协作约定与冷启动预演：「生成约定候选卡（默认停用）」按钮与结果计数（提示去约束卡面板审阅启用）；「14 天工作盘点预演」按钮展示三桶与四类跳过原因计数并明示「仅预演，未写任何数据」。
- API 封装加在 `custom/client/governance/api/harness.ts`（走 `@/api/client` 的 `request`，POST 用静态 URL 字面量加显式 `method: 'POST'` 与 `JSON.stringify` body，便于契约消费者扫描精确识别）；文案在 `custom/client/governance/i18n.ts` 的 `governance` 下新增 `contextShare` 子对象（与 `harness` 同级、zh/en 成对共 69 键；不能放进 `governance.harness`——那层被 `ApprovalOversightSection` 等三个组件按 `Record<string, string>` 平铺消费，塞嵌套对象会触发 TS2769 棘轮），组件沿用 `KnowledgeFactsSection.vue` 的本地字典 `L` 读取方式，不改上游 locale 补丁。
- 挂载点 `custom/client/ia2/views/gov/GovOrgKnowledgeView.vue`：import 后放在 `<RuleMatrixSection />` 之后（2 行纯新增，不改 `stage-tabs.ts`、不改路由注册表）。

### 4. 文档、总账与守门测试

- `custom/server/AGENTS.md` 的「关键域索引」表新增一行 `contextshare/`（写清与 `knowledge/`、`friction/`、`constraints/`、`expcandidates/` 边界；两列表格式保持可被 `domain-skeleton.ts` 读取）。
- `docs/DESIGN.md`：§4.7 现有段落末尾行内追加一句能力说明（净增行数为 0，避免白皮书 `landing` 行号守门后移；追加行避开任何 `landing` 键起始行）。
- `team/shared/research/absorption-ledger.md`：表一新增 `L058`（`来源档` 逐字指向本规格）；表二新增 `P253`–`P259` 七条挂账行（提出处 `L058`，回看日 M31 外部接入试点为 `2027-02-20`，其余六项 `2027-03-22`）；同批修订到期复核的 `P079`（改 `吸收` 并补提交锚点 `f9d99b9e31`）与 `P003`/`P061`/`P087`（维持挂账、记复核日期与顺延回看日 `2027-01-21`）。
- 新增设计索引重渲 `docs/manuals/aistudio-design-document-index.md`（`node scripts/maintenance/gen-doc-indexes.mjs --write`）。
- 服务端测试放 `custom/server/contextshare/__tests__/`（天然被根 vitest 面 `covers: custom/**/*.test.ts` 覆盖，无需改 `config/regression-matrix.json` 的 `covers`）；客户端测试放 `custom/client/governance/__tests__/context-share-section.test.ts`。测试内禁止 `.only`/`.skip`/`.todo`、每个 `it` 内必有断言、不写单行 `if (...) return;`。

### 验收要点（对应测试逐条落地）

- 验收 1（私享隔离）：当用户 A 创建私有条目后，用户 B（含 `super_admin`）以 `mine`、`team`、`all` 任一作用域查询都读不到该私有条目；当把多条共享条目排在私有条目之后查询 `team` 且 `limit=1` 时，返回的是共享条目而不是先截断到私有再过滤成空。
- 验收 2（共享安全闸）：当共享文本含 `sk-` 密钥、Bearer 串、`password=` 赋值或 URL `user:pass@` 时，share 返回 422 且响应 JSON 字符串不包含密钥原值子串，共享池磁盘文件未写入该文本；含手机号/邮箱的文本共享后落库为 `***` 且本人私有原条目不变。
- 验收 3（编译来源白名单）：当私有池种入带独特暗号 `PRIVATE_CANARY_XYZ` 的私有条目时，编译 `project-wiki` 与 `team-playbook` 后输出目录所有文件（含基线与尾注）均不含该暗号；当同一共享条目随后 `unshare` 并再次编译时，活跃页面与 `index.md` 不再出现该条目文本。
- 验收 4（增量与 noop）：当源未变化连续编译两次时，第二次返回 `mode: 'noop'` 且产物文件与基线文件 mtime 均不变；仅 instruction 改变时回退 `full`；只改一个来源时未受影响页文件 mtime 不变。
- 验收 5（冲突与人工保护）：当旧页人工记录锚点在新正文中消失、或旧页尾注 JSON 损坏时，编译失败并回滚到跑前全部旧文件且基线不变；尾注带尾逗号、双尾注、`match_text` 只出现在 HTML 注释里三种坏样本均被机械闸识别或拒绝；同锚 `fixed` 与 `unfixed` 并存时只留 `unfixed`。
- 验收 6（禁按时间选边与 owner）：当两条同 `subjectKey` 不同 `value` 的声明仅时间新旧不同而无显式取代关系时，`resolveClaims` 判 `unfixed` 且双方来源都保留、`owner` 为 `null` 时不伪造名字；存在显式 `supersedes` 或 `final` 对 `draft` 时才消解为 `fixed` 并给出 `resolution_basis`。
- 验收 7（约定默认停用与注入链路）：当调用 `installConventionDrafts` 后，新卡全部 `enabled === false` 且 `constraintLinesForDispatch` 不含它们；手动启用其中一张后，`constraintLinesForDispatch({ column: 其适用列 })` 返回含该卡陈述的行；重复安装跳过已有卡，`dismissConventionDraft` 后再安装不再生成该卡。
- 验收 8（HTTP 权限与路由登记）：普通登录用户调 `/conventions/install` 返回 403；未登录访问 `GET /context-share/pool`（经平台政策守卫）返回 401；非属主调 `/pool/:id/share` 返回 403；`route-policy.test.ts` 与 `api-contract-policy-crosscheck.test.ts` 全绿。

### 5. 19 条落地机制的实现与测试对账表

19 条落地机制与代码符号、测试文件逐条对账（无只定义不接线的孤岛导出；跨模块重复冲突逻辑已收敛到 `claim-resolution.ts`）：

| 机制 | 实现落点（模块 / 函数） | 覆盖测试文件 |
|---|---|---|
| M01 | `pool.ts` `canUseTeamKey`/`viewerContextOf`＋`ContextItem.ownerUserId`/`teamKey` | `pool.test.ts`、`context-share-routes.test.ts` |
| M02 | `pool-store.ts` `createPrivateItem`/`shareItem`/`unshareItem`（`text` 私有原文与 `sharedText` 脱敏副本分存） | `pool.test.ts`、`context-share-routes.test.ts` |
| M03 | `pool.ts` `filterByVisibility`（先过滤后匹配排序截断，非属主只拿 `sharedText` 投影） | `pool.test.ts` |
| M06 | `layers.ts` `buildLayers`/`readL2Excerpt`；端点 `GET /layers`、`GET /layers/l2`；前端 L2 片段查看 | `contract-layers.test.ts`、`context-share-routes.test.ts`、`context-share-section.test.ts` |
| M07 | `layers.ts` `decideOverviewRefresh` 与 `manualAbstract` 保护；接入 `GET /layers` 的 `refresh` 字段与前端 `knownL0` 回传 | `contract-layers.test.ts`、`context-share-routes.test.ts`、`context-share-section.test.ts` |
| M12 | `wiki-compiler.ts` `compileProjectWiki`＋`compile-runner.ts` `runCompile`（`POST /compile`） | `compiler-core.test.ts`、`compiler-runner.test.ts`、`context-share-routes.test.ts` |
| M13 | `playbook-compiler.ts` `compileTeamPlaybook`（四级证据标签、lineage 族去重计数） | `compiler-core.test.ts` |
| M14 | `conflict-contract.ts` `prepareContextPage`（12 字段校验、剥 frontmatter 与屏蔽注释核锚、优先 unfixed） | `contract-layers.test.ts` |
| M15 | `conflict-contract.ts` `mergeProtectedConflicts`（接入 `compile-runner.ts` 每页写前必经点）与 `buildHumanContradiction`（接入 `resolveClaims` 人工冲突分支） | `contract-layers.test.ts`、`compiler-runner.test.ts` |
| M16 | `claim-resolution.ts` `resolveClaims` 与 `resolveSubjectConflicts` 作为唯一冲突裁决实现，`wiki-compiler.ts` 与 `playbook-compiler.ts` 均委托它（消除重复副本）；`owner` 字段进尾注 schema | `contract-layers.test.ts`、`compiler-core.test.ts` |
| M17 | `compile-inputs.ts` `selectSharedPoolItems`/`poolEntryOf`＋`context-share-controller.ts` `compileEntriesForTeam` | `compiler-core.test.ts`、`context-share-routes.test.ts` |
| M18 | `compile-state.ts` `planCompile`＋`compile-runner.ts` 逐页内容比较与 noop 短路 | `compiler-core.test.ts`、`compiler-runner.test.ts`、`context-share-routes.test.ts` |
| M19 | `compile-runner.ts` 目标目录 Promise 串行链与写前内存快照回滚 | `compiler-runner.test.ts` |
| M20 | `compile-runner.ts` 非活跃旧页移除与含人工记录页 `_preserved/` 归档 | `compiler-runner.test.ts`、`context-share-routes.test.ts` |
| M22 | `share-safety.ts` `findSecretRisks`/`sanitizeSharedText`（被 `pool-store.ts` share 调用） | `pool.test.ts`、`context-share-routes.test.ts` |
| M23 | `namespace-guard.ts` `checkSharedPathWrite`/`namespaceDirOf`（`compile-runner.ts` `compileOutputDir` 实际调用守卫） | `pool.test.ts`、`compiler-runner.test.ts` |
| M24 | `conventions.ts` `installConventionDrafts`/`dismissConventionDraft`（`POST /conventions/install`、`/dismiss`） | `conventions-coldstart.test.ts`、`context-share-routes.test.ts` |
| M25 | `cold-start.ts` `planRecentWorkImport`（`POST /onboarding/preview`） | `conventions-coldstart.test.ts`、`context-share-routes.test.ts` |
| M34 | `provenance-guard.ts` `verifyProvenanceAnchor`（`compile-runner.ts` 对全部编译输入执行核验） | `contract-layers.test.ts`、`compiler-runner.test.ts` |

### 6. 独立蓝军审查修复收敛（首轮实现后独立审查查出，已全部修复并配回归测试）

第一轮独立蓝军审查实跑复现出 1 个 P0 与 6 个 P1、12 个 P2；本轮全部逐条修复，并由 `custom/server/contextshare/__tests__/review-fixes.test.ts` 等测试逐条锁死（不改变原裁决矩阵 35 条计数与 19 条落地归属）：

- **L2 泄露与性能（P0-1、P1-1）**：旧实现把 L2 锚点指到磁盘 `pool.json` 的对象行段，非属主读 L2 会拿到未掩码私有 `text`；且每条目重读全文件两次（200 条实测 401 次读、约 22 秒事件循环阻塞）。修复后 L2 直接取 `filterByVisibility` 已投影后的内存文本（非属主恒为 `sharedText`），`pool.json` 每次请求只读一次；编译期找记录行号改用 `store.ts` `makeJsonLineLookup`（每文件建一次索引闭包，内存查 N 次）。`l2Refs` 与 `excerpt.path` 只给 `sourceRef` 标签，不外泄服务端绝对路径。
- **密钥闸全字段与规则绕过（P1-2、P1-3）**：`shareItem` 对 `text`、`value`、`subjectKey`、`ownerTag`、`lineageKey`、`sourceRef` 全部字段跑密钥闸；非属主投影与编译输入对元数据字段再过 PII 掩码。密钥正则补 `DB_PASSWORD`/`export API_KEY` 等下划线前缀键名（阈值 6 位），`isNonSecretReference` 要求整串 `${VAR}`/`<...>`/`***` 闭合才豁免、纯 hex 串不当环境变量名豁免。所有跨域复用方（含 `process-index` 的 spec/总账/debt 三源）统一走 `share-safety` 同一密钥规则族。
- **人工记录保全与裁决准确（P1-4、P2-8）**：人工记录不再按 `match_text` 互相去重；部分取代后的未决统计与正文列举只用剩余候选，被取代旧说法不复活进争议列表。`hasHumanRecords` 优先按结构化尾注 `humanCount` 判定（正文提到标记串不误判），尾注损坏时只在尾注片段内保守匹配。
- **编译状态与回滚诚实（P1-5、P1-6、P2-5、P2-6）**：见上方「异常与恢复」更新后的错误码与 `skippedPages`/`unresolvedConflicts` 基线口径；`sourceHashes` 改为哈希 `CompileSourceEntry` 全规范化字段，改 `lineageKey` 等不再误报 noop。`rollbackSnapshot` 对每个文件、目录、基线独立捕获继续恢复并汇总失败清单。
- **边界与解析加固（P2-1、P2-2、P2-3、P2-4、P2-5、P2-6、P2-8、P2-9、P2-10、P2-11、P2-12；P2-7 经复验重构见下）**：`localOperator` 只对无登录用户兜底、显式 `status` 非 `active` 拒绝、`shareItem` 内部也查 `canUseTeamKey`；`value` 等字段加上限（超限 400、超大请求体传输层 413）；frontmatter `title`/`description` 统一 `JSON.stringify` 双引号 YAML 标量防 YAML 注入；`namespaceDirOf` 改单射编码（`alice@corp` 与 `alice_corp` 目录永不碰撞）；表格切列识别反引号内管道与转义 `\|`、提取补「推翻」、`debt` 行号改顺序游标精确匹配 id；`pool.json` 损坏时写请求兜底 500（参数错仍 400）。客户端第 3 小节真正渲染近期决策与被否备选列表（不只计数），切作用域或写操作同步刷新三层视图并收起旧 L2 摘录防错位，接入 `/compile-status` 显示基线状态。

### 7. 蓝军复验后续收敛（第二轮审查）

第二轮复验确认上轮 P0-1 与 P1-1 至 P1-6 全部真正修好，另查出 P2-7 接线新引入的一处 P1 回归（编号 N-1）与几条小项，本批已全部处理：

- **N-1（P1，链式取代拆散页与旧说法复活）**：原因是 `subjectKey` 同时被当作「主张冲突组键」和「Wiki 页分组键」，且逐边循环覆写 `target.subjectKey` 把 `D2 推翻 D1、D4 推翻 D2` 拆散，编译器又无条件把整组全写进「当前有效陈述」。修复：① `CompileSourceEntry` 增加独立 `claimGroupKey`，与 `subjectKey`/`topic` 解耦；② `wiki-compiler` 的 decision 页固定按 `topic`（规格 slug）分组成 `decision/<规格 slug>.md`；③ `context-share-controller` 用并查集按同规格真实 `D` 编号显式取代边求连通分量（根取字典序最小 key），整组赋同一个 `claimGroupKey` 与 `value`，有向 `supersedeKeys` 指向被取代目标 key；④ `claim-resolution.resolveSubjectConflicts` 返回 `activeKeys`（已消解组只含 `chosenClaimIds` 胜出项，未决组含全部有效候选），编译器「当前有效陈述」只写 `activeKeys` 内条目，被取代项单列「已被取代的旧说法（历史留痕）」小节，绝不混进当前结论；⑤ `sourceHashes` 纳入 `claimGroupKey`。回归测试 `n-fixes.test.ts` 覆盖三节点链与简单对。
- **N-2（ownerTag PII 掩码漏点）**：`compile-inputs.ts` 对 `ownerTag` 补 `maskPii`，尾注 `owner` 字段不再出现明文手机号。
- **N-3（debt 行号定位漏项）**：`parseDebtRegister` 改为一次遍历全部行用全局 `matchAll` 提取 `"id": <JSON 字符串或数值>` 精确建 `id → 行号` 映射（去掉末尾逗号/括号限制与逐行游标跳跃），兼容 `id` 在末字段无逗号与单行紧凑多对象，同时保持 `id='2'` 与 `'12'` 精确区分；`store.ts` `makeJsonLineLookup` 同步改 `matchAll`。
- **N-4（回滚重写未改动文件造成假恢复失败）**：`rollbackSnapshot` 第 1 步先读磁盘内容比对快照，逐字相同即跳过 `atomicWriteText`（保留原 inode/mtime）；真实 `0o555` 只读目录测试证明零字节改动时不误报 `compile_rollback_failed`，而返回 `compile_write_rolled_back`。
- **N-5（L1 占位行号与 `l2Refs` 类型口径）**：`LayerItem` 增加 `omitLineSuffix`，池来源标签条目在 L1 显示为 `来源：<sourceRef>` 不拼 `:1-1` 占位行号；`/layers` 的 `l2Refs` 返回与 `/layers/l2` 片段一致的 `startLine`/`endLine`（1 起至实际行数）。
- **N-6（一致性收尾）**：`viewerContextOf` 的 `isSuperAdmin`/`allTeams` 与 `canUseTeamKey` 统一排除显式非 `active` 状态；`shareItem` 的 `opts.user` 在 TS 类型改为必传键（本地单机兜底显式传 `null` 加 `localOperator: true`）；`match_text` 口径补充说明：本仓沿上游脚本做的是「给定字符串在剔除 frontmatter 与屏蔽 HTML 注释后的正文中逐字子串包含」（`includes`），调用方与编译器提供完整句作为锚点，不做句法边界切分（上游同款语义，避免误拒带标点锚句）。公开分发总账严守内部标识红线：不写内部看板卡号，提案出处统一锚定落地提交号 `f9d99b9e31`（修正了首轮把卡号写进公开 `team/` 总账导致的守门红）。

## 决策记录

| 编号 | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 对象只选 AIStudio 产品层（`custom/`＋登记＋文档），`team/` 智能体团队与 `swarm-yuan` 本轮不直接改技能正本 | 用户指令明确「完善 AIStudio」；总规程要求按对象边界落地 | 代价是 `team/` profile 的提示词不自动带上新约定，须等约定候选卡经人启用后才经派单注入（备选：直接改 `team/` 与 skill 正本，否决：扩大范围且无用户明示） |
| D2 | 本轮只落只读、默认停用候选与手动触发写自有数据目录的机制，`默认行为变更` 记 `无`，成色上限记「机制」档 | 规程硬约束与仓规「默认行为不擅自改」；用户全局规则「多方案等用户点头」 | 代价是约定卡不会自动生效、14 天盘点不会自动导入，须人在界面确认（备选：默认开启自动注入与自动导入，否决：改变默认行为与隐私边界） |
| D3 | 决策事实源只读投影规格「决策记录」段与总账，不恢复 `.swarm-yuan/decisions.jsonl`、不建独立 ADR 写库 | P216 已冻结 `decisions.jsonl` 写侧 fail-closed；规格是仓规第 2 条唯一决策源 | 代价是否决备选依赖规格第四列与「（否决：…）」文本形态解析，非表格或列表行的自由段不强行猜测入库（备选：建独立 SQLite 决策表双写，否决：制造双事实源） |
| D4 | 共享池用 JSON 原子写（`0o600`）存 `HERMES_WEB_UI_HOME` 下，不自建 SQLite 表 | 复用 `lib/fs-store.ts`（K15）与 `underWebUi`（K16）；避免 `owned` SQLite 触发改 `db-stores.json` 基线与升级复演硬编码 `SPECS` | 代价是池规模上千后全文件读写需分页上限保护（本轮接口 `limit` 封顶 200，单池上限 5000 条，满额拒绝新建返回 409 而不静默丢旧条）；规模更大时再立项迁 SQLite（备选：直接上 SQLite，否决：为数千条内读模型引入迁移基线重录风险） |
| D5 | 团队边界 `teamKey` 直接绑定用户已授权 profile 名（`canUseTeamKey` 核对 `user.profiles`），不新造 `tenant_id` 概念 | 本仓无 `users.tenant_id`（审计证实 `tenant` 在 Matrix 串、SaaS env 常量与 friction 用户 id 三处异义）；`profiles` 是现有真实授权边界 | 代价是共享到某 profile 名下即所有拥有该 profile 授权的用户可读，不支持按看板列再细分（备选：新建 ACL 三档目录矩阵即 M05，已列 P253 待裁决） |
| D6 | 他人 `private` 对 `super_admin` 也不可见，超管也不能代他人执行 share | 防管理员账号把成员私货公开；比 OpenViking `Role.ROOT` 可读一切更严，也与 `ctxnotes` 任意登录可读他人 session 笔记的现有缺口划清界限 | 代价是管理员不能代离职员工导出其私有池（备选：超管可读，否决：违背「只有本人能看」字面承诺；离职交接走 `shared` 显式共享约定） |
| D7 | 密钥处理在共享入口拒绝原值并提示 env 名引用，不建 OpenViking 式 `{ov_privacy:...}` 明文值库 | 仓规第 6 条「密钥只存 env 名」；OpenViking `current.json` 为明文存储且 `privacy.mode` 默认 off | 代价是含密钥原值的文本须作者改成 `${ENV_NAME}` 后才能共享（备选：自动替换为占位符并存密钥值库，否决：新增高价值密钥集中靶且须管理轮换与加密） |
| D8 | 冲突页契约 clean-room 重写 TypeScript，自有尾注标记与自有人工识别常量，另加第 12 字段 `owner` | 上游 `SKILL.md` 与脚本受 AGPL-3.0 保护；源 schema 无负责人字段而文章承诺「交给小王」 | 代价是本仓页格式与 OpenViking 原生文件不直接互换（如需互通另写导出适配器，属记档项之外的独立工程）（备选：原样复制 `write_wiki.py` 逻辑字符串，否决：copyleft 文本污染风险） |
| D9 | 跨源冲突只认显式 `supersedes` 或正式状态取代草稿，禁止按 mtime/`createdAt` 新者胜出 | 源 SKILL.md 明写 `Recency... alone do not establish authority`，文章「以最新为准」讲偏了 | 代价是大量非结构分歧会保持 `unfixed` 留给人工裁决，界面未结冲突数不为零（备选：按时间新自动覆盖，否决：重踩源明确反对的静默覆盖坑） |
| D10 | L0/L1 用离线确定性聚合与摘录，不接 LLM/VLM 摘要与向量检索 | 本仓 `contextarchive/anchor.ts` 与 `knowledge/` 已有零模型先行传统；确定性抽取零幻觉、无 LLM key 也可跑通测试与走查 | 代价是 L0/L1 语言自然度是结构化要点而非流畅散文（备选：默认调 gateway 会话模型润色，否决：引入模型延迟、失败降级面与后台费用） |
| D11 | 编译产物写 `HERMES_WEB_UI_HOME` 下按认证身份隔离的目录，不写仓内 `docs/wiki/` 或仓根 `.overview.md` | 写仓根会制造 git dirty、触发规格收据漂移或覆盖用户文档；客户端 Wiki 提示词管线已用 `docs/wiki` | 代价是产物不随 git 提交分发到团队仓库，团队成员各自在本服务数据目录读或调接口读（备选：提供显式导出到仓内按钮，留作后续可选增强） |
| D12 | 外部 OpenViking 服务与 hermes 插件接入记档挂起（判定词 `记档待定`），不在本批安装 | `plugin-catalog/openviking.yaml` 披露外发与本地免审批写工具、LLM key 复制与常驻 server；hermes-plugin 内无团队冷启动实现 | 代价是本批不验证真实 OpenViking 服务端到端联调（备选：本机 Quick Local 试跑，否决：需下载模型与常驻服务并改宿主记忆配置，超默认权限） |

## 验证

以下先记录采集与现状核查阶段已实跑的命令与读数；实现完成后的目标测试、守门套件、变异探针、类型检查、合并档回归、独立审查与隔离走查读数在对应步骤实跑后追加到本段末尾。

### 已实跑的采集与基线核查（2026-12-22）

- 文章抓取：`curl` 带 iPhone＋`MicroMessenger` UA 请求原文返回 HTTP 200，落盘 `page.html` 4,170,362 字节，SHA-256 `9eb94fbcafc58a0068f7f00afc68dfb2d2667565ca2f7026822f7610208c8e1d`；`content.md` 4,500 字符（CJK 2,912），SHA-256 `a1ac157a6647075908bad71ab1cc3e21e41cbb4543c9562489e801da83f4dd5c`；`item_show_type=0`（长文非图文帖）、`mid=2247511751`、`sn=017189607c87103b9313b0f6f0987873`。
- 动图取帧：15 张 GIF 用 `ffmpeg -fps_mode passthrough` 按 10 个时间点抽帧并按 PNG 字节量取信息量最高的关键帧，筛出 20 张非重复帧逐张人工读图（首末帧实测为 5–7KB 淡出空白帧，中间完整帧 90–270KB）。
- 一手源码核验：克隆 `https://github.com/volcengine/OpenViking` 至外置盘 `/Volumes/nvme2230/lab-scratch/openviking-l058/repo/ov`，检出 `v0.5.9`（`git rev-parse HEAD` = `bcb3127477e645ac2d3198b7ece9f1f28a9520b2`）；`git fetch origin tag v0.5.10` 后只读核对 `v0.5.9..v0.5.10` 差量（含 MCP `forget` 改名 `rm`、新增 `mv` 与 Compile CLI、compile run 保留清理、多 worker 写 `index.md` 分工、`llm-wiki` `time_unix` 参数等 2026-12-15 后演进，均不影响上述 v0.5.9 锚点）。
- 仓内基线：`npx vitest run custom/__tests__/absorption-ledger.test.ts` 主检出 17/17 通过（耗时 0.34s）；`node scripts/governance-lint.mjs --budget` 只读实跑退出码 0、`0 problem(s)`；`patches` 在册 515/515（满额，确认不能加挂载补丁）。
- 路由层展开实测：`node`（ts-node `skipProject`）加载 `harnessRoutes` 检查 `/friction` 各层，`router.use` 子路由在 `harnessRoutes.stack` 中直接展开为完整路径层（如 `/api/harness/friction/analyses` 的 `methods` 为 `["POST"]`），证明挂子路由无需改 `route-policy.test.ts` 的 `managedRouters` 且路径不会叠写前缀。
- 挂账复核：`git log -S "理由冲突消解" --oneline -- team/shared/decision-tiers.yaml` 命中 `f9d99b9e31`（卡 `f9d99b9e31`），证实 P079 已于 2026-11-29 落地而台账漏更新。

### 实现后验证记录（实跑后回填）

以下读数均在提交 `da507beff` 对应的最终代码上实跑采集（文档回填不再改动代码逻辑），未通过项与原因如实保留。

1. **目标单元与路由测试**（2026-12-22 14:20 在本 worktree 复跑，单文件或单目录直跑）：
   - `npx vitest run custom/server/contextshare/__tests__ --no-cache`：退出码 0，`Test Files 8 passed (8)`，`Tests 198 passed (198)`（覆盖池隔离/共享/撤回、密钥六字段逐字段独立注毒、PII 脱敏共享副本、冲突 12 字段契约与人工锚写保护、主张组显式取代与并查集、L0/L1/L2、过程索引与 debt 行定位、Wiki/Playbook 编译与回滚三错误码、约定与冷启动 dry-run、HTTP 与平台政策）。
   - `npx vitest run custom/client/governance/__tests__/context-share-section.test.ts --no-cache`：退出码 0，`Tests 11 passed (11)`。
2. **总账、设计索引、白皮书与公开分发标识守门**（同日实跑）：
   - `npx vitest run custom/__tests__/absorption-ledger.test.ts --no-cache`：退出码 0，`Tests 17 passed (17)`（L058 与 P253–P259 入账、表一/表二格式与链接对账全过）。
   - `npx vitest run custom/__tests__/docs-ssot-guard.test.ts --no-cache`：退出码 0，`Tests 7 passed (7)`。
   - `npx vitest run custom/__tests__/aistudio-technical-whitepaper.test.ts --no-cache`：退出码 0，`Tests 6 passed (6)`（`docs/DESIGN.md` 仅第 1552 行行内追加、净增 0 行，`git diff --numstat` 为 `1 1`）。
   - `PYTHONDONTWRITEBYTECODE=1 python3 -m pytest team/tests/test_internal_process_ids.py -q`：`2 passed in 6.20s`（公开 `team/` 下零内部卡号与进程标识）。
3. **类型、契约、架构、数据库、预算与合并不变量**（同日实跑）：
   - `npm run typecheck:harness`：退出码 0。`npm run typecheck:client:ratchet`：`✓ typecheck:client 棘轮：17 ≤ 基线 17`（全量计数等于基线 17 即零新增客户端类型错误）。
   - `npm run api:contract -- check`：`对账一致（端点 1462、挂载点 184、消费者未解析 238/未匹配 24）`；`npm run api:contract -- observe --check`：`挂载点 184（枚举 159＋补充 5＋中间件 20）、端点 1462（静态 44）、未归类 0`，均退出码 0。7 条 POST 全部在 `platform-route-policy.ts` 显式登记（5 `authenticated`、2 `super-admin`），路由测试断言 `harnessRoutes.stack` 路径无叠写前缀。
   - `npm run arch:check`：`结果：通过（退出码 0）`。`npm run db:migrate:check`：`登记扫描通过（46 个取用文件：owned 5 / external-readonly 36 / external-writer 5）`，`升级复演 19 测试点（=库×表）全绿`（本域用 JSON 文件存储、不新增 SQLite 库）。
   - `node scripts/governance-lint.mjs --budget`：`0 problem(s), 44 warning(s)`（44 条 warning 全为已冻结 `decisions.jsonl` 历史行缺字段存量告警；机制上限各项未动、在册数未增，rc=0）。
   - `node scripts/maintenance/gen-doc-indexes.mjs --check`：`actual=949 linked=949 nov=360`，`0 problem(s)`。`node scripts/merge-invariants.mjs --check`：`merge-invariants: pass`（release-manifest、docs-index、l2-parity、receipts 915 rows、qgate-health 全 pass）。
4. **独立蓝军审查**：共 4 轮子代理蓝军审查与修复复验。首轮发现 P0/P1/P2 级问题（L2 回读私有池原始行、部分元数据字段未过密钥闸、人工记录按锚去重丢失、noop 硬编码冲突 0、回滚失败误报已回滚等），第二轮发现 N 系列（主张组键与页面分组耦合、链式取代当前陈述过滤、ownerTag 掩码、回滚先比后写等），逐条修复并补测试后，最终轮蓝军裁决 `通过（无 P0/P1）`。末轮蓝军另拦截一处 `types.ts` 中 `activeClaimIds` 类型声明漏 `git add`，已单独提交 `da507beff` 补齐并复跑 `typecheck:harness` 退出码 0、确认非 vendor 工作区干净。
5. **变异探针**：25 枚变异探针在基线全绿前提下实跑，**24 枚杀死**（判据：rc≠0 且失败用例数 >0 且输出含 `FAIL` 用例行，输出先剥 ANSI），**1 枚未杀死为实证等价变异** `MUT09`（`conflict-contract.ts` 旧尾注 `!prep.success` 冗余首道分支：原码与去掉该判断的变异码在同一坏尾注输入下均返回 `{success:false, code:'existing-conflicts-unreadable', ...}`，实跑对比返回逐字节一致）。探针编写与调试期间还真实抓出两处测试写法盲区并根治：多字段同时注毒互相兜底掩盖单字段扫描（改为逐字段独立注毒后 MUT22 杀死）、私有池不变量掩盖 `matchTeam` 的 visibility 检查（补 `pool.json` 脏行 `private` 带 `teamKey` 独立用例后 MUT03 杀死）。结果留档于仓外 `/tmp/openviking-absorb/mutation_results_final.json` 与 `/tmp/openviking-absorb/mut09_equivalence.json`。
6. **合并档官方回归**（`npm run regress -- --scope merge`，走整机单飞锁与负载闸，日志 `/Volumes/nvme2230/lab-scratch/openviking-l058/regress-merge-final.log`）：
   - 整窗结论：`回归矩阵 merge：16 面，13 通过，3 失败，0 未执行`。
   - 13 个通过面：`vitest`（`Test Files 1418 passed | 6 skipped (1424)`、`Tests 12840 passed | 15 skipped (12855)`）、`typecheck-harness`、`typecheck-client`、`build`、`bundle-budget`、`qgate`（25 文件 249 用例全过）、`merge-invariants`、`governance-budget`、`release-check`、`catalog-check`、`py-runtime`（`297 passed in 23.23s`）、`yuan-registry`、`friction-evolution`（15 文件 233 用例全过）。
   - 失败面 1 `sim-gates`：合并 8 轴并发窗口内仅 `mx-clean-keep-rooms.test.sh` ③ 两行红（`!z` 未删、汇总行未报保留 2 间）。回归退出后单轴官方复跑 `npm run regress -- --axis sim-gates` 退出码 0：`Test Files 31 passed (31)`、`Tests 383 passed (383)`，`mx-clean-keep-rooms` 与全部 shell 门脚本全绿（`regress-axis-simgates2.log`）。`git diff --name-only origin/main...HEAD` 确认本批零改动 `simharness/`，定性为高负载并发时序抖动。
   - 失败面 2 `py-team`：合并并发窗口内置盘可用降到 7.5–9.8 GiB，触发 `host-safe-update.sh` 默认 `HSU_MIN_FREE_GB=10`（判定式 `avail_kb < 10×1024×1024`）预检拒绝；44 个失败全部集中在 `team/tests/test_host_safe_update.py`（43 例断言文本含「预检不通过：检出树所在盘可用空间不足」，1 例 `test_sigterm_during_update_releases_the_lock_and_restores_watchdogs` 因预检拒绝未进入更新器报「更新器没有被调用」），`test_internal_process_ids` 零失败。单轴官方复跑 `npm run regress -- --axis py-team` 退出码 0：`130 passed in 112.79s`（`regress-axis-pyteam2.log`）。本批 `team/` 下仅改总账一个 Markdown 文件。
   - 失败面 3 `dependency-audit`：外部 npm 通告库对已锁定 ycode 依赖新增清单外通告。在主检出 `origin/main`（`9589a1f597`）直接执行 `node scripts/dependency-audit.mjs` 同样退出码 1 且数字逐项一致：`studio: 共 10（清单内 7，新出现 3，其中高危/严重 0）`、`ycode: 共 23（清单内 15，新出现 8，其中高危/严重 1）`。本批未改任何 `package.json` 或 lockfile，属存量基线红；未擅自扩大白名单或升级依赖，列入交付待用户裁决项（该面 `scopes` 仅 `merge`/`full`，不在推送前 `prepush` 档）。
7. **隔离环境真实后端＋真实 Edge 浏览器走查**（`--isolated` 自起后端 8647 与前端 8649，隔离 HOME 独立临时目录、`CONTEXT_SHARE_STORE` 指向外置盘，走查结束自起进程树全部回收，端口复查无监听）：
   - 最终一轮（2026-12-22，输出目录 `/Volumes/nvme2230/lab-scratch/openviking-l058/walkthrough-final2`）**31 项检查 31 PASS、0 FAIL**，`summary.json` 记录 `total=31, passed=31, failed=0, pageErrors=[]`，探针退出码 0，全程耗时 91s。
   - 覆盖要点：未登录 GET `/pool` 401；创建恒 `private`；本人共享 `default` 后 `sharedText` 手机号掩码而本人 `text` 原文保留；含 `sk-` 密钥共享返回 422 `secret_in_text` 且响应体不含密钥子串；`project-wiki` 首次编译 `initial`、跨源互斥取值识别出 `unresolvedConflicts=1`、产物 `index.md` 不含私有暗号 `WALK_PRIV_777`；同输入复编译 `noop`；`team-playbook` 编译成功；`/#/app/board?tab=gov-org` 深链区块可见；中文标题逐字相等「团队上下文共享与知识编译」；切「团队共享」后接口只回 `shared` 条目且接口响应与池区块 DOM 均不含 `WALK_PRIV_777`；UI 表单新建私有条目落库并按返回 `id` 回显对应行、API 复查 `count=1`；点「读原文片段」L2 摘录显示可见文本且不读 `pool.json` 原始行、不含服务端绝对路径；UI 首次编译非 noop、二次编译 noop 提示整句相等「源未变化：零写入（noop）」并显示未结冲突计数；过程索引渲染真实决策计数与挂账行；约定两次安装幂等显示「已存在跳过 4」且后端核对 4 张卡全部 `enabled=false`；14 天盘点显示三桶计数与只读 dry-run 说明；英文标题逐字相等、英文按钮 `Run compile`；全程 `pageErrors=0`。
   - 截图与记录（全部在仓外外置盘，不入 `evidence/`）：`walkthrough-final2/summary.json`、`walkthrough-final2/run.log`、`walkthrough-final2/section-zh.png`、`walkthrough-final2/section-en.png`，已打开截图实物核对池列表、L0/L1/L2、编译结果、过程索引与约定区块排版正常。
   - 前两轮走查各有 1 项探针断言失败，经排查均为探针等待条件不区分新旧 DOM 的误报而非产品缺陷：首轮点 `scope-team` 后等「有任意行含已共享」，该条件在点击前的 `mine` 列表已成立，读到未刷新旧 DOM；次轮点新建后等全页 `body.innerText` 含新文本，先被 `L1` 概览 `<pre>` 渲染命中而 `poolItems` 尚未完成赋值。分别改为 `waitForResponse` 校验接口体并等 `poolBusy` 刷新按钮恢复空闲、按新建响应 `id` 等专属行 `context-share-text-<id>` 可见后通过，产品代码未因此改动；两轮原始证据保留在 `walkthrough/` 与 `walkthrough-final/` 供复核。
8. **未做与未验证边界**：
   - 未安装外部 OpenViking、未起外部 server、未调用 LLM 做语义编译；本批编译与抽取均为确定性规则，符合 `默认行为变更: 无` 与成色 `机制` 档口径。
   - 未向宿主认证镜像 `~/.hermes/hermes-agent` 写入任何文件；约定候选卡保持默认停用，未经管理员在约束卡界面显式启用不会进入派单简报。
   - `dependency-audit` 的 ycode 清单外通告（含 1 条高危）未在本批处理，待用户裁决是否另立项升级依赖或评估后登记白名单。
   - 7 条 `记档待定` 机制（P253–P259）未落地，已带解阻条件与回看日挂入总账表二。

## 任务卡七项

### 业务完成条件

- 治理「组织与知识」页签出现 `ContextShareSection` 区块：能创建私有条目、本人显式共享到有权 `teamKey`、撤回共享；`mine/team/all` 作用域隔离符合规格（他人 private 对超管也不可见）；能看到 L0/L1 概览、过程上下文只读索引与编译状态。
- 两个内建编译 profile（`project-wiki`、`team-playbook`）手动触发可用：来源未变零写入（`noop`）；有人工冲突记录的页面在人工锚点丢失或旧尾注损坏时拒绝覆盖并整体回滚；人工页在来源撤回时归档到 `_preserved/` 而不丢失；未结冲突带 `owner`（或 null 待认领）留在尾注不进正文可见冲突章节。
- 4 条协作约定可一键生成停用候选约束卡（幂等、删过不再提），启用其中一张后能通过既有 `constraintLinesForDispatch` 进入对应列派单简报。
- 14 天冷启动盘点 dry-run 给出三桶分类与跳过原因计数，且不写任何业务库。
- 7 条 `记档待定` 机制全部以 `P253`–`P259` 写入总账表二并带回看日与解阻说明；总账到期复核 4 条完成更正与注记。

### 输入与来源

- 微信文章原文与 19 张图（含 20 张精选动图关键帧），存档 `~/.hermes/shared/research/20261222-openviking-team-context/`。
- OpenViking `v0.5.9` 源码树（提交 `bcb3127477e645ac2d3198b7ece9f1f28a9520b2`）及 `v0.5.10` 只读差量。
- AIStudio 现有源码接口：`constraints/`（store/inject/extract）、`knowledge/`（tree/board-graph/process 相关）、`secaudit/repo-scan.ts`（`SECRET_RULES`）、`contextarchive/redact.ts`、`lib/fs-store.ts`、`lib/paths.ts`、`lib/http.ts`、`platform/authz/policy.ts`、`approval-inbox/human-gate.ts`（`requireAuthenticatedActor`）、`agentidentity` 之外的 `orgworkbench/agenda.ts` 模式参考。

### 工作流边界

- 在 worktree `.claude/worktrees/openviking-absorb`、分支 `feat/openviking-team-context-absorb`（起自 `origin/main`）开发；合并与推送遵循仓规第 1、3、14 条。
- 不改 `vendor/` 基线（不新增 patch、不动 `patches/series`），不碰 `~/.hermes/hermes-agent` 宿主安装树，不安装任何外部 OpenViking 包或启动外部 OpenViking server。
- 不写 `.swarm-yuan/decisions.jsonl`（已冻结），不改 `docs/DESIGN.md` 与数字总账以外的 `DESIGN_DOCS`；`docs/DESIGN.md` 仅做零净增行的行内追加。
- 不新增 `scripts/*.mjs`、不新增 npm script、不新增 qgate 门 yaml（`limits` 各项保持原值）。

### 工具与副作用

- 开发工具：`git worktree`、vitest（单文件/目录直跑与回归矩阵入口）、`tsc`（`typecheck:harness`、`typecheck:client:ratchet`）、`api-contract.mjs`、`arch-check.mjs`、`db-migrate-check.mjs`、`gen-doc-indexes.mjs`、`governance-lint.mjs`、`merge-invariants.mjs`、一次性隔离环境真实浏览器走查脚本（脚本放 `/tmp` 不入库）。
- 运行时写副作用（全部需显式 HTTP 调用才发生）：本人创建私有条目写 `pool.json`（`0o600`）；本人 share/unshare 改 `pool.json`；超管 install/dismiss 改约束卡 `constraints.json` 与本模块 `convention-dismissed.json`；手动 compile 写 `outputs/<actorId>/<name>/` 下 Markdown 与对应 `baselines/` 基线 JSON。GET 全部零写盘。

### 结果与证据

- 「验证」段回填的服务端/客户端用例数、守门套件结果、变异探针杀伤数与未杀项说明、类型检查与预算/架构/DB 检查结果、合并档回归各面结果、隔离环境走查结果与真实读数。

### 异常与恢复

- 私有池 `pool.json` JSON 损坏：读与写都抛错（不静默当空账覆写）；GET 返回 500 `pool_read_failed`，POST 返回 500 且不写坏文件，人工恢复备份后可用。
- 来源文件在编译期间被删或行号越界：`provenance-guard` 剔除该锚点并计 `droppedUnverifiedAnchor`，产物只写有实锚来源的陈述；若整页因此无有效来源支撑则不产该页（`analysis/open-items.md` 在无未决项时也不产空页，`index.md` 仅在至少有一个内容页时生成），并在结果里按「全锚有效应产页集合与实际产出页集合差」记真实的 `skippedPages`；基线持久化 `unresolvedConflicts` 与 `skippedPages`，`noop` 复跑原样返回上次值而不把未结冲突谎报为 0。
- 单页冲突校验失败（含旧人工锚丢失）：整次编译中止，按内存快照恢复本次已触碰的全部文件到跑前字节，基线不变，HTTP 返回 409 与错误码 `compile_page_rejected`（附 `rejectCode` 与相对页路径白名单字段）。普通写盘或基线写失败且回滚完整时返回 500 与 `compile_write_rolled_back`。**若回滚动作自身再发生 IO 失败（双故障）**，返回 500 与 `compile_rollback_failed` 并明确告知「回滚未完全完成、目录可能不一致」，绝不宣称「原有产物未变」。基线文件损坏不可解析时返回 500 `baseline_unreadable` 拒绝重算。非法 `name`（非 `1..64` 位安全字符）与超长或非字符串 `instruction` 返回 400。
- 弃用记录 `convention-dismissed.json` 损坏：install 整体失败返回 500 且不建卡（不冒重提风险），与 L057 提取器的「弃用坏了继续提」取舍不同，理由写进代码注释。
- 回退整体变更：本批全部挂在既有路由之后的新子路径与新数据目录下，回退本批提交即恢复；已落盘的 `constraints.json` 停用候选卡默认不注入，删除即可。

### 验收反例

- 他人（含超管）能通过 `pool` 查询、`process-index` 或编译产物看到某人未共享的 `private` 条目文本，或超管能代他人调用 share——任一发生即不通过。
- 带 `sk-`/`Bearer`/密码赋值的文本能 share 成功，或 422 响应、控制台 warn、错误消息里出现密钥原值子串——任一发生即不通过。
- 编译只在源变化时才写，但若第二次同输入编译改写了任一产物 mtime 或基线 mtime——不通过。
- 两条同主题不同取值声明只因 B 的 mtime 更新就被自动采用、A 被静默删掉且没有 `unfixed` 记录——不通过。
- 页面含人工修复记录，重编译后该人工 JSON 字段被改写，或旧尾注损坏仍被新页覆盖——不通过。
- 安装约定候选卡后未经人工启用就出现在 `constraintLinesForDispatch` 输出里——不通过。
- 客户端只按 HTTP 200 就当作成功（忽略响应体错误）或在请求失败后仍显示旧假数据；i18n 只加中文不加英文——不通过。

## 设计文档影响

DESIGN_SYNC: touched — 在 `docs/DESIGN.md` 的 §4.7（项目技能、知识与成本）知识线段落末行内追加团队上下文共享池、过程知识编译与人工结论保护读面的说明（净增行数为 0，白皮书与指南行号引用无需后移）；无其他设计正本或数字总账修订。
