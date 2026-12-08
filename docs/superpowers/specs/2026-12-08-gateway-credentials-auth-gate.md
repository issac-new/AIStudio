# 2026-12-08 gateway-credentials 信任域收窄（登录会话闸）

> 状态：已完成实现与验证（2026-12-08）。工作树 `.claude/worktrees/gateway-auth-gate`（分支 `feat/gateway-credentials-auth-gate`，自远端主干 ceab1af32 起），22:22 主干对方批次推送后变基到 bc0fe90cf，随批复三批顺序合并。**本批属安全边界变更**（鉴权语义变化），依据用户 2026-12-08 对收口汇报待裁决第 5 项的答复「要改」。问题记录：清偿批规格 `2026-12-08-main-reds-and-stamp-guard.md` 未做节与发版规格 2026-12-08-release-v1.0.29-overlay 变更第 8 条（`gateway-credentials` 信任域待裁决）。

写给谁看：本仓 AI 会话与后续接手者，用来判断这个端点现在向谁下发凭据、降级形态长什么样、为什么回环四闸不够。

## 变更

1. **gateway-credentials 加「登录会话软闸」**（验收见「验证」第 1 条）。`custom/server/matrix/routes.ts` 路由体在回环四闸之后增加一步：取请求 token（与 `requireUserJwt` 同一来源）→ `verifyUserJwt` 验签 → `findUserById` 且账号 active。链上任一步失败不返回 401，而是进入降级形态：只回非敏感元数据 `{ configured, homeserverUrl, userId, kind, limited: true }`，**不下发 accessToken/password**，HTTP 状态仍 200（前端按 `limited` 字段识别降级，200 避免触发全局错误处理）。链全通：维持现行为全量下发。
2. **前端 fail-soft 适配**。`custom/client/matrix-chat/stores/matrix-client.ts` 与 `account-switcher.ts`：响应带 `limited: true` 时视为「无凭据」走既有手动登录/空态路径（与现 404 降级同语义，不弹错误）。
3. **profile-accounts 与 server-info 不动**。profile-accounts 本来只回元数据（profile/userId/homeserverUrl，无 token）；server-info 只暴露部署地址、注释已写明不设闸的决策（D4 先例）。两者的回环四闸维持。
4. **回环四闸本身不动**。它挡的是同网段其他主机与 DNS rebinding/跨源浏览器——与本次收窄（同机其他账号进程、未登录本机进程）正交，两层叠加。
5. **本批不做的事**。不改 requireUserJwt/鉴权中间件本身（复用其函数、不焊进矩阵路由）；不给端点加配置开关（单一行为，行为变化写进手册）；不动 Electron 侧（前端改动对 Electron 与纯浏览器同效）。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 用「软闸」而非硬 401：校验失败回 200＋`limited:true` 元数据 | 端点消费者是前端 store，已有 404/configured:false 的降级语义，limited 与之同轨不新增错误面；硬 401 会触发全局错误弹窗、且把「会话过期」渲染成故障 | 硬 401（否决：会话过期是常态不是故障）；无差别全量（否决：等于没改） |
| D2 | 复用 requireUserJwt 的函数链（requestToken/verifyUserJwt/getJwtSecret/findUserById），不在矩阵路由里另造一套验签 | 单一事实源：token 来源、验签口径、账号状态判定与全站鉴权完全同一条链，上游改鉴权时这里自动跟随；另造一套必然漂移 | 自写轻量验签（否决：漂移无人察觉，安全代码最忌双份）；把整个端点移到鉴权中间件之后（否决：登录页/自动登录在认证前的设计约束仍在，D10 先例） |
| D3 | 信任域收窄到「持有有效 web 登录会话的本机浏览器」 | 同机其他 OS 账号的进程没有本账号浏览器 cookie，过不了验签链；本机恶意进程与同账号同信任域（读 .env 本来就能拿凭据，0600 是同账号边界），不新增能力 | secret 文件＋请求头（否决：纯浏览器形态拿不到 0600 文件里的 secret，前端无 preload 桥，会把 Electron 与浏览器形态劈成两套行为且浏览器自动登录全断）；内嵌令牌进登录页 HTML（否决：其他账号进程同样能 GET / 拿令牌，零防护） |
| D4 | 无配置开关，行为单一 | 开关会让安全姿态取决于用户配置，默认值的争议本身说明不该有开关；多用户机本来就是 Electron 单用户产品形态，手册写明会话过期时手动登录一次即可 | 加 legacy 开关（否决：机制通胀，且「开着 legacy 的多用户机」正是要防的场景） |

## 验证

1. **路由测试**（`custom/server/matrix/__tests__/routes.test.ts` 增补）：未带 token 的请求 → 200、`limited: true`、body 不含 accessToken/password 字段（断言字段缺席而非值空）；带有效登录 token 的请求（复用现有测试的鉴权构造法）→ 全量下发、无 limited；无效/过期 token → 降级形态；`?profile=` 分支同样降级（limited 时连 kind 都回但不下发密码/token）；回环四闸的既有用例全绿（四闸先于软闸）。
2. **前端 store 测试**：limited 响应走既有降级路径的两处适配用例。
3. **变异自检**：临时把「校验失败也全量下发」改回去，路由测试转红。
4. **守门**：routes.test.ts 全文件、matrix-client/account-switcher 相关测试、合并档回归 16 面。

**实现读数（2026-12-08 回填）**

- 软闸复用 `requireUserJwt` 同源三函数（verifyUserJwt/getToken/findUserById），经 `loadUpstreamModule` 按 env→vendor→upstream 解析加载（与 zcode/engine-controller 同形态，规格 D2 的落地形态）；链上失败不 401，回 200＋`limited:true` 元数据（accessToken/password 字段缺席）。
- 测试接缝 `setStudioSessionProbeForTests`（与 engine-controller 先例同形态）。路由测试 10 例全过：既有 6 例（四闸专测，探针放行）＋新增 4 例（未登录降级、真链无 Bearer 降级、profile 分支降级、已登录全量）；变异探针（降级改回全量）1 例转红、还原后复绿。前端 bridge 3 例、account-switcher 10 例全过；`typecheck:harness` 通过。
- 前端两处 store 显式识别 `limited` 走既有手动登录路径（vendor 的 autoLoginFromGateway 因 accessToken 缺席自然回落，未改 vendor）。

**未做与未验证**

- LAN 部署多机形态：四闸本就禁止 LAN 取凭据（Host/Origin 非回环即 403），本批不改变该形态，手册句子未动（该句在四闸注释内，仍准确）。
- 真链端到端（有效 JWT 全量下发）只在单测里以探针表达；带真 token 的实请求等合并后在本机活服务上抽验（列合并后动作）。
- 本批树上的合并档回归（并入主干对方批次之前）：16 面 15 通过 1 失败。失败面 vitest 的三处红（新规格没登记索引、profile-accounts 缺测试接缝、白皮书锚点）当场修掉后逐文件单跑通过；qgate 的 W5 用例闪红过一次，重跑通过。
- 并入主干对方批次后，设计正本在 6.1 节内多 1 行、维护表多 2 行，白皮书两条锚点重算为 6.1 节 `2129-2171`、6.3 节 `2173-2356`（测试落点表与正文同步改），白皮书守门 6 例全过。
- 叠合树合并档回归（2026-12-08 22:30–22:36，三批并到 bc0fe90cf 之后的树，`npm run regress -- --scope merge`）：16 面 16 通过，0 失败，0 未执行。

## 任务卡七项

### 业务完成条件

未登录请求拿到的是元数据（无 accessToken/password 字段）；已登录请求维持全量下发；四闸与既有降级语义不破；路由与前端测试全绿。

### 输入与来源

用户 2026-12-08 答复「要改」；发版规格变更第 8 条与清偿批规格的待裁决记录；`custom/server/matrix/routes.ts`（回环四闸与路由体）、`vendor/.../modules/studio/middleware/auth.ts`（验签链函数）、前端两个 store。

### 工作流边界

只在独立工作树改；不改 vendor 鉴权中间件本体；不打印任何凭据值（测试断言字段缺席）；不推送，合并与推送按仓规另走借卡与归还。

### 工具与副作用

vitest、合并档回归。副作用：端点响应新增 `limited` 字段（向后兼容：旧前端不认该字段时按 configured:true 全量解析——但旧前端拿不到 limited 响应除非未登录，未登录时旧前端会把元数据当全量用然后登录失败走既有重试，风险面记录在此）。

### 结果与证据

见「验证」。

### 异常与恢复

回滚方式：还原对应提交。

### 验收反例

- 写「已收窄」却在未登录响应里还能找到 accessToken/password 字段。
- 软闸自写验签而不是复用 requireUserJwt 的函数链。
- 会话过期的已登录用户看到错误弹窗而不是降级空态。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/DESIGN.md

- `docs/DESIGN.md` 安全边界一节补一句：gateway-credentials 的信任域＝回环四闸＋有效 web 登录会话，凭据只在两层都过时下发。
- 无契约格式变更：响应为既有字段子集加 `limited` 标记。
