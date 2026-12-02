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
| D11 | 客户端表单控件与状态底色显式取主题 token（前景/背景成对） | 只依赖全局 `color` 或固定浅色底 | 全局只设 `color`，深色主题原生控件呈白底浅字（走查实测 1.35:1，修复后 rgb(224,224,224)/rgb(37,37,37) ≥11:1）；边界声明条固定浅底配 `text-muted` 约 2.5:1，改为 `color-mix` 主题底＋`text-primary` |
| D12 | 等级前置问题同时存在时，`external_adoption_required` 优先于 `evidence_incomplete`，problems 全量回传 | 按首个问题决定 code | 客户端按 code 分支时外部采用是 L5 独有强门槛，优先暴露；缺项清单仍在 problems 中逐条可见 |

已记档限制：证据引用语法不支持含冒号 id，属已知限制，记档待定。

## 任务卡

### 完成条件

三个端点可用且受 `FDE_SELF_ASSESSMENT=1` 门控；18 项证据引用由服务端逐条核验并重算三态；等级申报需全项可核验证据、L5 另需被本自评引用的外部采用证据；自评写入既有 `judgments.jsonl` 并可由治理页保存、重开、复核；页面明示「内部自评，不是官方认证」，不输出总分/排名/徽章。

### 输入与来源

公告框架图的 5 域、18 项与 L1–L5 定义（`sourceRevision='announcement-2026-12-01'`）；四类证据引用（`task:`/`outcome:`/`eval:`/`evidence:`）分别读既有看板、结果合同、评测运行与证据账；外部采用证据读证据账 `artifactType='external-adoption'`；签署人取登录身份（`ctx.state.user` 或 `AISTUDIO_LOCAL_OPERATOR`）。

### 工作流边界

只做内部自评与证据核验：不做官方认证、不生成总分/排名/徽章、不设按级评分线；不新建数据库/字典/账本/门/脚本；不改上游基线（`vendor/**`）与其他治理面板；客户端不 import 服务端模块。

### 工具与副作用

写面副作用限于向 `agent-identity/judgments.jsonl` 追加一行 `kind='fde_self_assessment'`；读面只读四类既有账本。不发起外部网络请求；门关闭时三端点 404 且不暴露鉴权要求。写入/读取异常回固定文案，不透传异常原文与服务器路径。

### 结果与证据

成功 201 返回服务端重算后的完整记录（18 项 availability 与可选 `detail`）；重放 200 返回原记录；422 返回 `invalid_input`/`evidence_incomplete`/`external_adoption_required` 与 problems。验证证据：纯函数、适配层、路由、客户端四组测试；7 条变异探针全红并逐字节还原；隔离环境 HTTP 与浏览器走查；合并档回归读数。

### 异常与恢复

账本坏行跳过并告警；坏档按各账本既有 fail-soft 语义归 missing，读源抛错归 unavailable；POST 写盘或读账异常回 500 `write_failed` 固定文案；客户端网络异常回中文兜底、2xx 非 JSON 报错；门关时面板整段隐藏，非门关错误照常展示。重复提交同 `assessmentId` 幂等重放，不产生重复自评。

### 验收反例

只改客户端 availability 而不改服务端重算：伪造可用性的请求必须仍被服务端判为缺失；删除 18 项覆盖或 L5 外部采用前置：对应 422 用例必须变红；把 unavailable 并入 missing：三态区分用例必须变红；绕过在岗校验或把重放置于鉴权之前：401/400 用例必须变红；页面出现总分/排名/徽章或「官方认证」字样：反目标断言必须失败。

## 验证

- 纯函数与适配层：`fde-maturity.test.ts` 33 例、`fde-evidence.test.ts` 19 例、`fde-maturity-store.test.ts` 19 例全绿；覆盖 18 项/5 域/等级定义快照与来源版本、证据引用解析、可用性三态、等级前置（全项证据、L5 外部采用）、rationale 下限、追加式写入 judgments.jsonl、坏行跳过、元素级 schema 与同 assessmentId 幂等。
- 路由与客户端契约：`fde-maturity-routes.test.ts` 24 例、`fde-maturity-api.test.ts` 13 例全绿；覆盖门关 404、未登录 401、非在岗 400、畸形 `assessmentId`（非字符串、空白、超长、控制字符/中文）422 `invalid_input`、缺证据 422 `evidence_incomplete`、L5 缺外部证据 422 `external_adoption_required`、坏档按各账本 fail-soft 语义归 missing（见 D9）、读源抛错 `unavailable` 且 `detail='read_failed'`、201 无 `Location`、同 id 不同 body 重放 200 原记录、首次成功后证据源消失再同 id 仍 200、空账 latest=null 与 limit 100/101 边界；目录/记录形状非法与空目录、网络异常、2xx 非 JSON 均报错不静默降级，空历史数组正常返回。
- 客户端：`fde-maturity-section.test.ts` 15 例全绿；覆盖 18 项勾选与证据输入、服务端 problems 逐条展示、L5 提示、门关不渲染、无总分/徽章、目录 wire shape 与门关专用错、POST 载荷 18 项、网络异常中文兜底、证据输入 aria-label、全角逗号/分号切分、理由不足 50 字前端拦截、不可读项展示 `read_failed`。
- 邻居回归：`harness-controller.test.ts` 14 例、`autonomygov/__tests__` 65 例与 `judgments.test.ts` 相关回归全绿。
- 类型检查：`npm run typecheck:harness` 0 错；`npm run typecheck:client:ratchet` 17≤19。
- 变异探针 7/7 按预期变红并逐字节还原（sha256 一致）：P1 删 18 项覆盖（4 红）、P2 删 L5 外部前置（4 红）、P3 采信客户端 availability（1 红）、P4 三态合并（2 红；`fde-evidence` 单项测试不经聚合故不红属预期）、P5 删在岗校验（2 红）、P6 删早重放（2 红）、P7 放宽 L5 交集（1 红）。
- 隔离 HTTP 走查 16/16 PASS（脚本 `/tmp/fde-batch3-walk.mjs`，现场 `/tmp/fde-b3-walk-IQBYW1`）：目录 5 域 18 项且 latest=null；L2 自评 201 且 18 项全 available；同 id 重放 200 原记录；缺证据 422 `evidence_incomplete` 点名；L5 无外部证据 422 `external_adoption_required`；补 `evidence:walk-t1:ext1` 后 201；证据账改名后新提交该项 `missing`（非 unavailable）；门关三端点 404。
- 隔离浏览器走查 W1–W8 全 PASS（Edge 无头、三 HOME 隔离、1600×1000、zh-CN、深色主题）：渲染 5 域/18 项/6 档；L2 提交成功且 latest/history 更新（history 首测采样早于刷新 GET 返回得到 0→0，聚焦复检 3→4，属采样时序非缺陷）；422 problems 逐条；L5 两态；删证据后显示缺失；门关面板消失而其他治理区保留；前端 50 字拦截与 aria-label。
- 走查发现并修复 2 个缺陷（`fe28f5776`）：深色主题表单控件白底浅字（修复后计算样式前景 rgb(224,224,224)/背景 rgb(37,37,37)）；L5 错误同句重复（base 改固定「等级申报证据不完整」，公告口径只在 problems 一次）。终审复核发现边界声明条与状态行仍用固定浅底（约 2.5:1），已改为 `color-mix` 主题 token 底＋`text-primary` 前景。
- 等级前置优先级：L5 外部采用缺失与 18 项缺项同时存在时，端点返回 `external_adoption_required`，problems 仍列全部缺失项（D12）。
- 吸收成色：L030 由 1/1/1 回填为 3/6/3（语义 +2：公告 5 域 18 项与 L1–L5 逐字、210 条未取得不补评分线；机制 +5：三端点、门、服务端重算、幂等键、共享人署名账；效力 +2：自评可保存/重开/复核、L5 仅在有外部采用证据时通过），限隔离环境实测，非官方认证。
- 合并档回归（commit `1720be9`，独立 worktree）：16 面 14 通过；仅 `dependency-audit` 与 `catalog-check` 两项已登记环境红（与 main 单跑同红）；全量 vitest、类型检查、构建、qgate、治理预算、合并不变量等 14 面全绿。

## 设计文档影响

DESIGN_SYNC: touched

理由：批三实施收口（2026-12-02），设计正本与规格同批回填。

- `docs/DESIGN.md` §2.6「FDE 能力证据」：删去「批三设计，未实施」，按实现结果重述三端点、`FDE_SELF_ASSESSMENT=1` 门、18 项证据自评、L5 外部采用前置与「内部自评，不是官方认证」边界。
- `docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md`：状态行改为批一至批三均已实施并回填验证；验证节把批二、批三验收记录指向各自增量规格；§4 批三补实施状态行，并统一公告原文「安全合规与AI治理」。
- `team/shared/research/absorption-ledger.md`：L030 成色按批三证据回填为 3/6/3，P087 保持记档待定。文档改动后运行 `node scripts/maintenance/gen-doc-indexes.mjs --write` 重生成索引，不手改数量。
