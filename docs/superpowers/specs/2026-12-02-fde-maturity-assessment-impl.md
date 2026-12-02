# FDE 批三增量规格：能力证据与内部自评

> 状态：实施规格（设计已批准，用户 2026-12-02 指令「继续剩余批次」）。上游设计：`docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md` §4 批三。上游吸收轮：L030（来源档为设计规格，本文件不另立轮次）。
> 读者：批三实现、审查与验收会话。

## 变更

- 新增 `custom/server/harness/fde-maturity.ts`：公告版 5 域、18 项与公开 L1–L5 定义的唯一静态事实源（`sourceRevision='announcement-2026-12-01'`）；证据引用解析与可用性校验纯函数。
- 新增 `custom/server/harness/fde-maturity-store.ts`：自评记录适配层，物理历史写既有 `agent-identity/judgments.jsonl`（`kind='fde_self_assessment'`），不新建账本。
- `custom/server/agentidentity/judgments.ts` 新增导出 `judgmentFilePath()`；`listJudgments` 增加已知 kind 白名单（旧六 kind 与 `contribution_review`），FDE 自评行（`kind='fde_self_assessment'`）不进旧读面。
- `custom/server/harness/harness-controller.ts` 增加三个端点：`GET /api/harness/fde-maturity`、`GET /api/harness/fde-maturity/assessments`、`POST /api/harness/fde-maturity/assessments`；门 `FDE_SELF_ASSESSMENT=1`（关闭时 404 `fde_self_assessment_disabled`）。
- `POST` 的 `assessmentId` 为可选幂等键：出现时必须是 trim 后匹配 `^[A-Za-z0-9._-]{1,128}$` 的字符串，否则 422 `invalid_input` 并点名；合法 id 落库前统一 trim，未提供才生成。同 id 再次提交在幂等键语法通过后、结构校验与证据重算之前命中既有记录，返回 200 `replayed:true` 与原记录（不重校验、不重算、不覆盖）；append 后命中的分支保留为并发竞态兜底。
- 201 响应不签发 `Location` 头（本批没有 GET-by-id 路由）。写入路径异常与两个 GET 的账本读取异常均回固定文案，不透传异常原文或服务器路径。
- 自评记录 `itemEvidence[]` 元素携带可选 `detail`（原因码 `read_failed` / `unparsable`，由服务端重算产出）：不可读项记录首个原因码，可读与常规缺失项不带；读侧判别不强制该字段（兼容既有记录）。
- 客户端新增 `custom/client/governance/api/fde-maturity.ts` 与 `FdeMaturitySection.vue`，接入治理成熟度区域。客户端 DTO 与服务端 wire shape 一一对应（domains 对象数组、item.domain=key、levels 含 name）；客户端不维护双形态兼容，形状非法抛 `ApiError('目录结构非法')`，不静默降级成 0 项。
- 不新增数据库、补丁、门、脚本或环境开关（除既有功能门）。

## 决策记录

| 编号 | 决策 | 备选 | 理由 |
|---|---|---|---|
| D1 | 18 项名称与 5 域逐字取公告框架图，L1–L5 只保留公告定义 | 按正文缩写或自拟评分线 | 公告不含 210 条要求；自拟评分线等于编造标准 |
| D2 | 等级申报在官方 210 条要求取得前要求 18 项全部有可核验证据 | 按域或按级自拟映射 | 没有条款级映射时按级拆分会造第二套标准；P087 取得全文后再建版本 |
| D3 | 证据引用只认 `task:<id>`、`outcome:<id>`、`eval:<id>`、`evidence:<taskId>:<evidenceId>`；外部采用证据须先以 `artifact` 证据归档（`artifactType='external-adoption'`） | 接受裸 URL | 裸 URL 无法核验；证据账是既有单一事实源 |
| D4 | 服务端重算每项 `availability`，客户端自报忽略 | 信任客户端状态 | 自评可被伪造；缺失与不可读必须分开 |
| D5 | 自评写既有 judgments.jsonl，不新建物理账本 | 新建 fde-assessments.jsonl | 复用已有人署名账与其追加纪律；机制预算不增 |
| D6 | 申报等级由在岗自然人签署，服务端取登录身份 | 请求体传 signedBy | 与批一/批二署名同纪律 |
| D7 | L5 另需外部组织持续采用证据（`external-adoption` 证据） | 用本仓测试或本机使用替代 | 公告定义要求外部组织持续采用 |
| D8 | 页面标注「内部自评，不是官方认证」，不输出总分/排名/徽章 | 成熟度总分与等级徽章 | 全文未取得，认证口径不存在 |
| D9 | 缺失/不可读口径：outcome/evidence/task 三源坏档由各账本既有 fail-soft 语义隔离回空，FDE 层按 missing 回报；unavailable 仅覆盖读源抛错（当前可稳定构造的是 eval 账损坏） | FDE 层重读原始文件区分坏档 | 重读会复制各账本内部格式；「缺失/不可读」以各账本自身语义为准，避免第二套解析 |
| D10 | 同 assessmentId 无条件返回原记录（幂等键语义）：语法通过后先于结构校验与证据重算查既有记录，命中即 200 `replayed:true`，不重新校验、不重算、不覆盖；append 后命中保留为并发竞态兜底 | 重放前重新校验并允许覆盖更新 | 幂等键表示「同一次提交」；重算会因证据后续消失把已成功提交变成 422，覆盖则毁掉人署名历史 |

已记档限制：证据引用语法不支持含冒号 id，属已知限制，记档待定。

## 验证

- 纯函数：18 项/5 域/等级定义快照与来源版本锁定；证据引用解析、可用性三态、等级前置（全项证据、L5 外部采用）与 rationale 下限。
- 适配层：追加式写入 judgments.jsonl、读回过滤 `kind`、坏行跳过、同 assessmentId 幂等。
- 路由：门关闭 404；未登录 401；非在岗 400；缺失证据与读源抛错分别回报（坏档按各账本 fail-soft 语义归 missing，见 D9）；L5 缺外部证据 422；成功 201 并返回服务端重算的可用性。
- 路由（Task 3 修复回填）：畸形 `assessmentId`（非字符串、空白、超长、控制字符/中文）422 `invalid_input`；合法 id trim 后原样落库并可重放；201 无 `Location` 头；同 id 不同 body 重放 200 原记录；首次成功后证据源消失（或 eval 账损坏）再同 id 仍 200 原记录；读源抛错项 availability=`unavailable` 仍可保存；空账 latest 为 null；limit 100/101 边界按契约取值。
- 路由（Task 3 契约缺口回填）：写坏 `eval-store.json` 后以 `claimedLevel=null` 提交，201 记录中该项 availability=`unavailable` 且 `detail='read_failed'`，可读项不带 `detail`；不可解析引用在结构校验阶段 422，不进入重算。
- 客户端：18 项勾选与证据输入、服务端错误展示、L5 提示、无总分/徽章。
- 客户端（审查修复回填）：目录按真实 wire shape 解析（domains 对象数组、item.domain=域 key、levels 含 name），旧字符串域数组判形状非法；门关 404 抛专用错；非门关 404 与 422 problems 走 ApiError（message 不拼 problems）；POST 载荷只含 assessmentId/itemEvidence/claimedLevel/rationale 且 itemEvidence 18 项；2xx 非 JSON 与 fetch reject（网络异常中文兜底）分别报错；证据输入带 aria-label；切分支持全角逗号/分号；理由不足 50 字前端拦截；提交成功换新 assessmentId；重放不报错；不可读项展示服务端 `read_failed`；目录与历史错误分列展示、刷新成功清目录错误。
- 隔离走查：保存一份全项证据自评并重开可见；删一条证据后该项显示缺失；L5 无外部证据被拒。
- 合并档回归：除已登记两项环境红外全绿；独立审查与修复记录回填。

## 设计文档影响

DESIGN_SYNC: none

理由：本提交只入库规格与计划，没有改变产品行为；设计正本与成色回填随批三实施收口提交同批完成（届时本文件改为 touched）。
