# 2026-11-29 ARL-Next 静态接口提取、DeepInfer 五条落点与决策分层规则提案

> 状态：已推送（2026-11-29，合并提交 fabab9cd2，任务卡已归还）；提案卡 t_24608696 由维护角色执行中。
> 吸收总账：L028
> 依据：用户对三项建议答复「按建议完成」（2026-11-29）。本批承接规格 `2026-11-29-ledger-delta-closeout` 留下的三件待裁决事项：ARL-Next 可选项 S3 做不做、DeepInfer 必吸收 M1–M5 写到哪里、OpenExecutive M4 的规则落点怎么递到维护方。

## 变更

1. **ARL-Next S3 静态 API 接口候选提取**（调研报告 `~/.hermes/shared/research/arl-next-delta-20261129/REPORT.md` 可选项 S3；上游提交 f05d14dc）。
   - 新文件 `team/skills/hack-team/wih-secret-hunter/scripts/api_extractor.py`：上游 `backend/app/services/wih/api_extractor.py` 原样移植（355 行）。只做词法分析，从 `fetch`、`window.fetch`、`axios(config)`、`axios.request`、`axios.get` 这类调用里读出静态字符串；不执行 JavaScript，不请求任何候选接口。
   - `wih_engine.py` 接线：规则 `api_endpoint` 启用时才工作；抓取页面时保留重定向后的页面地址，用它和首个 `<base href>` 解析相对路径（不用 CDN 脚本目录补全）；内联脚本与外链脚本各扫一遍；每站上限 200 条；记录对象新增 `api_request` 字段（方法、原始路径、解析后的地址、客户端、行号、`verified` 恒为 false），风险级固定为 LOW；接口候选的去重身份是「类型＋站点＋方法＋原始路径＋解析地址」；提取过程出错只记告警，原有规则与脚本抓取照常进行。
   - `scripts/wih_rules.yml` 新增规则条目 `api_endpoint`，默认关闭。
   - 技能说明书升到 1.2.0：补记 11-29 已同步的内置四规则（上一批只改了引擎，说明书没跟上），新增「接口候选提取」一节。
   - 测试 `team/tests/test_wih_api_extractor.py`：提取器用例按上游 `test_wih_api_discovery.py` 移植，另加引擎开关、去重、容错与本机端到端用例。
2. **DeepInfer M1–M5 落点**（调研报告 `~/.hermes/shared/research/deepinfer-delta-20261129/REPORT.md` 必吸收 M1–M5）：补进归档技能 `deepseek-production-inference`（宿主 `~/.hermes/skills-archive/aiteam-architecture/deepseek-production-inference/SKILL.md`）的对应小节，改前整目录备份。不恢复技能，理由见决策 D1。M1、M2、M3、M5 分别进第 1、2、5、3 节，M4 进第 4 节工程判例。
3. **决策分层规则提案**：正文见本规格「提案」一节；递卡到 platform 看板，执行人 platform-ontology-curator（卡号见「验证」）。
4. **账本联动**：吸收总账新开接续轮 L028（无新材料；裁决计数 吸收 6，成色 语义 5、效力 1；默认行为变更为无，因为新规则默认关闭、归档技能只是补内容），L027 的计数保持收口时的原样。待定行 P036–P040（DeepInfer 五条）与 ARL-Next S3 行（提出处仍是 L027）的处置由「记档待定」改为「吸收」并注明由 L028 执行；OpenExecutive M4 规则落点行仍为「记档待定」，事项里记下提案已递交。技术组件台账 ARL-Next、DeepInfer 两行与勘误第 15 条同步。

## 决策记录

| # | 决策 | 依据 | 否决的备选 |
|---|---|---|---|
| D1 | DeepInfer 五条补进归档技能副本，不恢复技能 | 两个落点技能是 2026-11-21 23:28 被批量归档的，同一时刻归档 479 个技能，属于全队「技能清单收敛」治理：低频技能放归档区，角色经 skill-recall 按需查阅或恢复。三个相关角色（aiteam-architecture、aiteam-training、aiteam-multimodal）都在运行，角色说明书仍指向该技能，经 skill-recall 能读到归档内容。此前建议「角色在干活就恢复」是在不知道这条治理的情况下给的，按新事实改走不恢复的路 | 恢复到中央库（否决：推翻 11-21 的收敛治理，扩大在役技能面，不归本批裁）；存到 10-26 调研资料旁（否决：角色按说明书查技能时查不到，一处内容两处存放） |
| D2 | 新模块按上游文件原样移植成独立文件，不并入引擎单文件 | 以后同步上游只需比对同名文件；该技能的脚本目录本来就是多文件 | 并入 `wih_engine.py`（否决：每次同步都要手工切分） |
| D3 | 规则默认关闭；本批只做静态提取，不请求候选接口 | 上游默认即关闭；可达性探测（S4）会把工具从只读变成主动发包，用户没有放行 | 默认开启（否决：默认行为变化，输出量随之增加） |
| D4 | 提案以看板卡递给维护角色，正文留在本规格 | `team/shared/decision-tiers.yaml` 的 change_rule 写明只由 platform 域 profile 修改；该角色在 platform 看板接活，当初建立这份文件的也是它的一张卡（t_dd27ac01） | 本会话直接改 yaml（否决：越过维护方与提案制）；只留文档不递卡（否决：维护方没有入口） |
| D5 | 提案卡现在就建，分支等推送授权后再合并 | 建卡就是「交给维护角色」这个动作本身，用户已同意；卡面自足，不依赖分支上的文件 | 等推送后再建卡（否决：把一个已获同意的动作挂在另一个授权上） |
| D6 | 顺手补记上一批漏掉的说明书更新 | 上一批把内置四规则同步进了引擎，技能说明书仍写「39 条规则」、版本停在 1.1.0；本批动同一个技能，一次补齐 | 另开一批（否决：同一文件改两遍） |

## 任务卡七项

### 业务完成条件

接口候选提取可用且有测试证明它不向候选接口发请求；DeepInfer 五条写进归档技能副本并留备份；提案卡建成并进入 platform 看板；两本账与规格同步；本批按仓规第 14 条登记任务卡。

### 输入与来源

- 上游：ARL-Next 提交 f05d14dc 的 `backend/app/services/wih/api_extractor.py` 与 `backend/test/test_wih_api_discovery.py`。
- 调研报告：`~/.hermes/shared/research/arl-next-delta-20261129/REPORT.md`、`~/.hermes/shared/research/deepinfer-delta-20261129/REPORT.md`、`~/.hermes/shared/research/openexec-delta-20261129/REPORT.md`。
- 归档技能：`~/.hermes/skills-archive/aiteam-architecture/deepseek-production-inference/SKILL.md`；归档记录 `~/.hermes/skills-archive/MANIFEST.md`。
- 规则文件：`team/shared/decision-tiers.yaml`（提案对象）。
- 用户指令：2026-11-29「按建议完成」。

### 工作流边界

只动 `team/skills/hack-team/wih-secret-hunter/` 下的脚本、规则与说明书，`team/tests/`，两本账，本规格。不改 `custom/`、`patches/`、`runtime/`、`vendor/`、`skills/swarm-yuan/`；不改 `decision-tiers.yaml`；不恢复任何归档技能；不动主机与 fleet 配置。宿主侧只做两件事：备份并补写归档技能副本，建提案卡。引擎的宿主副本在推送授权后同步并核对 md5。

### 工具与副作用

git、pytest、本机回环 HTTP 假站点（端到端用例自起自停）、`hermes kanban`（建提案卡）。副作用：归档技能副本内容变化（有备份）；platform 看板新增一张卡。

### 结果与证据

测试输出、端到端用例里服务端收到的请求路径清单、归档技能的备份路径与改后节标题、提案卡号、推送提交号，均写入「验证」一节。

### 异常与恢复

提取器用例移植后与上游行为不一致：以本批测试为准逐条定位，不默认上游正确，差异写进「验证」。归档技能改坏：从备份整目录复制回去。提案卡被拒或执行人不可派生：改派 platform 看板的编排执行人，卡面不变。推送被范围门拦下：按仓规第 14 条登记本批任务卡，不走豁免或跳过检查。

### 验收反例

- 开启 `api_endpoint` 后，端到端用例的服务端收到了对候选接口的请求——判「静态提取」不成立，不得合并。
- 规则关闭时，扫描结果里出现 `api_endpoint` 记录——判开关失效。
- 提取器抛错导致原有规则的结果消失——判容错失效。
- 归档技能被移动到归档目录之外——判越权恢复，须移回。
- 本会话直接修改了 `decision-tiers.yaml`——判越过维护方。

## 提案：决策分层规则增补（理由冲突消解）

递给 platform-ontology-curator。上游依据是 OpenExecutive `orchestrator/levels.py`（#982@7c504ec1；调研报告 §4.3 与 §8 M4′），本地落点是 `team/shared/decision-tiers.yaml`。

**现状**：该文件有分层判据（三轴打分、T1 到 T3 三档）、派工映射和两个按「单父键收拢、整节可独立回退」模式挂载的增补节（`org_governance_20261105`、`progressive_delegation_20261114`）。它没有规定一张卡同时有多个阻塞理由时怎么办，也没有「中间档只为哪些理由等待」的显式清单。

**拟增三条规则**（语义如下，字段名由维护角色定）：

1. **中间信任档只对显式白名单里的理由等待。** 白名单写成代码或配置里的一张清单（上游 `BALANCED_WAITS` frozenset，levels.py:101）。清单之外的理由在中间档放行、在严格档等待。等待面从「隐式枚举」变成可核对的一张表。
2. **多个理由命中同一步骤，取等待面更宽的。** 处处等待的理由（陌生人、非属主、只读）大于白名单理由，大于其余（上游 `stronger()`，levels.py:343-358）。带白名单理由的步骤不会因为同时带另一个理由而在中间档放行。对应到本侧：kanban 卡阻塞理由多因并存时，需要人答复的理由宽于等环境恢复的理由，卡保持阻塞直到人答复。
3. **回合级「先问后读」次序跟踪。** 记录上一轮遗留的未检项，以及本轮步骤是否在它被读之前提出；每个回合结束无条件收尾，失败或中止的回合也收尾（上游 `mark_round`／`end_round`，levels.py:226-273）。

**建议形态**：沿用既有的单父键模式新增一节（例如 `reason_strength_20261129:`），带 `meta`（版本、日期、owner_profile、upstream_anchor、change_rule），三条规则各一个子键，整节可独立回退。

**验收标准（冻结）**：

- yaml 可解析，新增节是单一父键，带 meta。
- 三条规则各有落点，白名单是一张显式清单。
- 给出一个「多理由并存」的示例（真实或构造的 kanban 卡），写出按新规则的判定结果与按旧规则的差异。
- `meta.updated` 与迁移说明按文件头的 change_rule 写全。
- 消费方（orchestrator 的 SOUL）只引用不复制规则正文。

**不在本提案范围**：是否把「需要人答复」的理由扩进白名单；是否让 dispatcher 机械执行取宽规则。这两项是产品行为变更，另行裁决。

## 验证

以下为 2026-11-29 实测回填。

1. **提取器与引擎用例**：`python3.14 -m pytest team/tests/test_wih_api_extractor.py` 共 26 例。实现前 8 败、16 错、2 过——16 个错是新模块文件还不存在，8 个败是引擎缺新能力；2 个过里，一个只测既有行为（留作回归守卫），另一个（排除规则）当时是空成立，已补一条非空断言。实现后 26 例全过，端到端用例确认真跑、未被跳过。团队包 `python3.14 -m pytest team/tests` 63 过（原 37 加新增 26）。
2. **本机端到端**：回环假站点的页面内联 `fetch("/api/inline")`，外链脚本含 `axios.post("/v1/users", …)`、`axios.get("/items", {baseURL: "/api-gw"})`、`fetch("./me")`。真实命令行进程扫完后，结果 JSON 里有四条 `api_endpoint` 记录：`GET /api/inline`、`POST`（地址留空，原始路径 `/v1/users`）、`GET /api-gw/items`、`GET /me`，风险级全为 LOW、`verified` 全为 false。服务端收到的请求路径只有 `/` 与 `/static/app.js`。期望值第一版写错了（以为 axios 不写 baseURL 也会解析出地址），按上游的保守语义改正；这是用例作者的失误，不是与上游的差异。
3. **变异探针**：四个，全部被对口的用例抓住——上限写死，被配额用例抓住；风险级不固定，被主扫描用例抓住；去重身份去掉请求方法，被同路径多方法用例抓住；提取时顺手请求候选接口，被「从不请求候选接口」用例抓住。探针脚本本身出过三次错（参数不识别、括号漏写、解释器选错）；第一次崩溃发生在恢复之前，引擎曾短暂停在改坏状态，下一条命令首先恢复并核对 md5，之后脚本改为无论成败都恢复。
4. **规则关闭时的回归**：合并前的引擎（a43ca3abb）与新引擎在默认规则文件下，规则引擎层 300 个样本乘 3 种来源零差异，整站扫描层零差异，结果里没有 `api_endpoint`。
5. **归档技能**：备份在 `~/.hermes/shared/research/20261026-deepseek-infer-recipe/backup-deepseek-production-inference-pre-20261129/SKILL.md`。改后 frontmatter 可解析，版本 1.1.0，6 个编号节，7 处「〔11-29 增补〕」标记（抬头 1 处，五条中 M2 占两条）；文件仍在归档目录，没有恢复。
6. **提案卡**：t_24608696，platform 看板，状态 ready，执行人 platform-ontology-curator。建卡前核对的事实：在役副本在 `~/.hermes/shared/decision-tiers.yaml`，`~/.hermes/profiles/_shared/` 下没有这份文件（此前一次比对把「文件不存在」误读成「内容不同」）；在役副本与仓内 `team/shared/decision-tiers.yaml` 逐字节一致；该角色近三天有已完成的卡，说明能被派生。
7. **账本**：吸收总账守门 `custom/__tests__/absorption-ledger.test.ts` 14 项全过。L028 为 L027 的接续轮，裁决计数 6/0/0/0/0、成色 5/0/1；L027 计数保持收口时的 27/0/1/50/53。第一次写法是把六条直接记进 L027 并改它的计数，守门以「一份轮次只能对应一份来源档」拦下，改为接续轮。技术组件台账里变更日志一处旧数字（49，订正时漏改）一并改正。

8. **合并档回归与推送**：`npm run regress -- --scope merge` 15 面 15 通过（23:23 至 23:31，全量测试面 256 秒）。任务卡 `arl-s3-deepinfer-landing-20261129` 已登记并绑定两道门，以 13 个变更文件模拟双过。分支停在提交 a455b2fa0，未合并、未推送：推送须用户明示。获准后按仓规第 14 条合并、推送、归还另一会话的任务卡，再把引擎、新模块、规则文件与说明书同步到宿主并核对 md5。结果（同日补记）：用户 23:40 答复「推送」后，合并提交 fabab9cd2 推送成功（a43ca3abb→fabab9cd2；合并后不变量检查通过，推送前 qgate L0 门全过、回归矩阵推送前档 5 面 5 通过）。任务卡按仓规第 14 条归还：三份文件与 a43ca3abb 逐字节一致，卡片哈希 25601f97… 与两处绑定一致，治理规格 2026-11-27-task-card-single-slot-return 补记。宿主同步 4 个文件（wih_engine.py、api_extractor.py、wih_rules.yml、SKILL.md），md5 全部一致；覆盖前核对宿主旧版等于仓内上一已提交版本，备份在 `~/.hermes/shared/research/sync-backup-arl-s3-20261129/`；宿主副本冒烟：命令行可启动、引擎可加载、`api_enabled` 默认为 False。推送期间维护角色正在主检出里改 `team/shared/decision-tiers.yaml`（未提交），本批未触及、未携带。

## 设计文档影响

DESIGN_SYNC: none —— 接口候选提取是技能脚本的新增能力，规则默认关闭，不改产品设计；`config/mechanism-budget.json` 的四类别（门、脚本、账本、npm 脚本）均无增减；`decision-tiers.yaml` 本批不改，只递提案。
