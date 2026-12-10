# 2026-12-10 批二·默认拒绝收口：其余自写域全部纳管、矩阵无参凭据按归属、两处界面真话

## 背景

批一（2026-12-09-critical-retro-batch1-stop-loss）把四个高风险域纳管进平台路由政策后，登记表头注仍声明其余写面未纳管、不因清单存在而获得保护。本批开工时按真实路由栈全量枚举（临时脚本，未入库）实证了缺口边界：

- custom/server 共 80 个可静态枚举的自写路由器，挂载在认证之后，路由 697 条，其中**写路由 334 条全部未登记、无默认拒绝**；涉及写面的域 55 个。跨路由器方法＋路径零冲突、正则写面零条——逐条登记在机械上可行。
- 有五个路由器是 bootstrap 上下文里装配的工厂产物（identityChatNativeRoutes 带参、commandPost.fleetRouter、graphAssembly.router、loopRouter、graphRouter），clusterinspector 的子路由在控制器内部用运行期 `require` 懒加载（cluster-inspector-controller.ts:92,126），vitest 下无法静态加载——这两类本批纳管不了，如实记为缺口。
- 矩阵 `GET /api/matrix/gateway-credentials` 无参分支（routes.ts:192-198）仍把网关活动档位的三元组下发给任何已登录用户（批一 D8 悬账）。活动档位名可推导（gateway-env.ts:63 `resolveGatewayProfile`：LOOP_MATRIX_PROFILE → active_profile 文件 → orchestrator）。客户端两处消费方（matrix-client.ts:35-46 自动登录桥、account-switcher.ts）对非 2xx 都有回落处理，收紧不炸界面。
- 批一走查留证时看到两处既有界面缺陷：技能治理页生成器表单的两个输入框白底白字（输入内容不可见；组件样式没给 input 背景，UA 默认白底叠加主题白字），质量门修复单面板成功后随即刷新并把成功提示清空（GateRepairsPanel.vue 的 refresh() 无条件清 actionMsg），成功提示从不显示。

## 变更

### 1. 其余自写域全部纳管（补丁 833 ＋登记表扩容）

改动：
- 补丁 `patches/833-studio-platform-route-manage-rest.patch`（series 登记在 832 之后）：把 78 个自写 Router 加进 vendor bootstrap 的 `platformProtectedRouters`（受管合计 86=原 8+新 78；注册路由器合计 88=公开 2+受保护 86）；kanban 催办路由器（nudgeRouter）新增一行 import 后入册。调研时把 workflowNativeRoutes/ideNativeRoutes 误当 Router 工厂，枚举证明它们是手写路径匹配的中间件函数（无 Router 栈，controllers/ia2/workflow.ts:137、controllers/ide/native-routes.ts:43），不能入册——改列 D5 缺口，其中 DELETE /api/ia2/workflow/runs/:id 一条写面不在任何受管 Router 栈上，是本批不覆盖的已知残余。
- 登记表 `registries/server/platform-route-policy.ts` 新增 334 条写路由登记：**58 条 super-admin（13 个域）**、276 条 authenticated。
- 测试 `custom/server/platform/__tests__/route-policy.test.ts` 的受管清单同步扩到全部纳管路由器；断言语义从「全量 parity」改为「写面双向 parity」——与守卫的运行期语义（只强制写面、读面缺政策时至少要登录）和登记表头注（读面无强制登记）对齐；悬垂检查照旧覆盖读面。

超管分级规则（沿批一 D2：进程执行、合并推送、授权表改写、权限授予、平台机制状态、身份管理），58 条按域：governanceRoutes 25（人员建号启停、agent-identity 全家族、matrix 用户与邀请与离场、紧急停止、熔断、注册表写、org 双签、工具授权策略）、harnessRoutes 7（推演启动停止、沙箱租约与清扫、调用门规则、预算策略）、approvalRoutes 4（审批规则与裁决）、orchestratorRoutes 4（mandates 与 admissions）、kgEvolutionRoutes 4（tick/arm/disarm/rollback）、escalationRoutes 3、mcpConfigRoutes 2、runtimeCapsRoutes 2（网关蓝图实例化与会话 fork）、simRunSupervisorRoutes 2、autonomyGovRoutes 2（自治刻度写）、humansimRouter 1（受控发送）、govBusRoutes 1（账本 compact）、outboxRouter 1（手动触发派发）、earnedAutonomyRouter 1（自治档应用）、modelcapRoutes 1（高风险路由决定）。

其余 276 条写路由登记为 authenticated＝现行语义（产品面与遥测面；域内归属照旧，本批不改产品功能的行为语义）。

已知缺口（头注与登记表双处留痕，不装作全覆盖）：五个 bootstrap 上下文工厂、clusterinspector、公开挂载且自带闸的三族（matrix 回环四闸、cron-bridge token 闸、ontology-bridge 回环闸）、上游 vendor 域（钉版基线自身的授权模型，不在本仓登记范围）。

验收：真实枚举测试在 88 个注册路由器上双向对账通过；任一纳管域新增未登记写路由时启动对账失败、请求期 403；普通角色调 58 条超管端点每条 403 且超管放行（抽样实测＋真实浏览器走查抽查）。

### 2. 矩阵无参凭据分支按活动档位归属收紧

改动：`custom/server/matrix/routes.ts` 无参分支在登录会话判定后、下发三元组前，按 `resolveGatewayProfile()` 解析活动档位名并走与 `?profile=` 分支相同的 `canAccessProfile` 归属判定：无归属 → 403 `{configured:false, reason:'profile_forbidden'}`；未登录维持 200＋`limited`（会话过期是常态，不渲染成错误）。客户端零改动：自动登录桥对非 2xx 回落 null 走手动登录。

验收：routes.test.ts 新增用例——普通角色无活动档位归属 → 403 且响应里没有该档位任何信息；普通角色对活动档位有授权 → 200 下发；未登录 → 200 limited；超管 → 200。设计正本 4.9 节同步改写（见设计文档影响）。

### 3. 两处界面缺陷修复

改动：
- `SkillgovSection.vue` 生成器表单的 input/select 补 `background: var(--bg-input); color: var(--text-primary);`（主题双档变量，variables.scss:22/109）。
- `GateRepairsPanel.vue` 的 `refresh()` 不再清 `actionMsg`（成功提示保留到下一次动作）；组件测试新建，锁「流转成功后提示可见、再次刷新仍在」。

验收：组件测试＋隔离环境真实浏览器截图（输入的文字可读、成功提示在刷新后仍在）。

### 4. 架构棘轮收紧

改动：`custom/__tests__/architecture-ratchet.test.ts` 手写 `ctx.body` 上限 1193 收到本批实测值（批一末实测 1179；本批矩阵 403 分支按 D14 信封再 +1，实施后按实测定并归因）；`ok: false` 上限按本批实测重新归因调整（测试断言字面量随新增用例变化）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 本批只补默认拒绝结构，不重新分级既有产品写面（IDE git/工作树/撤销/会话共享等保持登录档，已知残余在规格点名） | 审计点名的执行/授权域批一已收；把产品功能改判超管会改变多用户部署下普通角色的产品行为，属产品裁决不是授权结构修正 | IDE git push、会话共享邀请、自动化规则这类「登录即可执行 git/触发调度」的残余面如实挂账，留待用户逐项裁决。备选「IDE 家族全部超管」被否：单用户无感但多用户直接锁死产品 |
| D2 | 登记表测试从全量 parity 改为写面双向 parity | 守卫运行期本来就只强制写面、头注声明读面无强制登记；90+ 路由器下全量 parity 意味着任何域加一个读路由都要同步登记表，维护成本高且守卫语义不变 | 读面回归为「登记了就必须真实」（悬垂检查）＋「缺登记至少要登录」（运行期）。备选「维持全量 parity」被否：698 条里 364 条读条目只增加维护面不增加强制力 |
| D3 | 超管清单按端点逐条判（58 条），不整域一刀切 | governanceRoutes 48 条写面里混着文档写、安全审计项目、评测集等普通产品面，整域超管会锁死普通流程角色 | 按 D2 规则逐条判，登记表内逐域注释；governance 拆 25/23。备选「整域一刀切省事」被否 |
| D4 | 矩阵无参分支＝按活动档位名走与 `?profile=` 同一归属判定；未登录保持 200 limited | 活动档位名可推导（resolveGatewayProfile）；两分支同判据才不会有「带参被拒、无参放行」的绕行；会话过期是常态不该弹错 | 普通角色在活动档位非本人档位时自动登录桥回落手动登录。备选「整支限超管」被否：会把持有活动档位授权的普通角色也挡掉 |
| D5 | 五个 bootstrap 上下文工厂、两个手写匹配中间件与 clusterinspector 本批不纳管，如实记缺口 | 工厂需要 bootstrap 装配参数（强行复制装配=双实例副作用风险）；中间件无 Router 栈，受管数组只收 Router 实例；clusterinspector 内部运行期 require 在 vitest 下不可加载，进不了真实枚举守门 | 缺口在登记表头注与规格双处留痕；中间件的 DELETE /api/ia2/workflow/runs/:id 写面点名。备选「改造加载形态」被否：懒加载是有意设计（可选子路由），改造超出授权批范围 |
| D6 | 枚举先行、以真实 Router 栈为事实源 | 立项枚举发现两条「看似 Router」的装配是手写匹配中间件（无栈），靠真实栈枚举才免于把中间件写进受管数组制造启动崩溃 | 登记表与测试都以枚举产物为原料生成，不手抄路径 |

## 验证

（实施后回填；每项要么有读数要么明写未做；变异探针的做法是把关键判定改坏、跑对应测试、再原样恢复。）

- [ ] 变更 1：真实枚举测试在全部纳管路由器上双向对账；变异探针：登记表去掉一条超管登记 → 红；登记表去掉一条登录档写登记 → 红；补丁数组去掉一个路由器 → 源锚点测试红；守卫的写 403 分支改放行 → 红。
- [ ] 变更 2：routes.test.ts 新增 4 例；变异探针：无参分支去掉归属判定 → 红。设计正本 4.9 同步。
- [ ] 变更 3：组件测试（闸修复面板新建、技能治理面板配色源锚点）；隔离环境真实浏览器走查：普通角色与超管两身份，档位切换器 403 显示（批一遗留走查项）、生成器表单输入可见、闸修复成功提示保留；截图留证。
- [ ] 变更 4：棘轮两计数按实测归因调整，实测读数回填。
- [ ] 整机：`npm run regress -- --scope merge` 全档；`npm run typecheck:harness`；客户端类型棘轮。

## 设计文档影响

DESIGN_SYNC: touched（docs/DESIGN.md）

- docs/DESIGN.md 2320 行（6.3 节平台身份核心行）：受管路由器 10 个改为全量自写域纳管（91 个注册路由器；已知缺口五工厂＋clusterinspector），数字与缺口描述随实施核对行号。
- docs/DESIGN.md 4.9 节本机凭据端点段：无参分支补「按活动档位名走同一归属判定；未登录维持 limited 元数据」。
- 登记表头注边界声明同步改写（不再是「其余写面未纳管」，改为全量纳管＋缺口清单）。

## 任务卡

- 范围：patches/series＋833、registries/server/platform-route-policy.ts、custom/server/platform/**、custom/server/matrix/routes.ts、custom/client/kanban/components/SkillgovSection.vue、custom/client/ia2/views/gov/GateRepairsPanel.vue 及其测试、docs/DESIGN.md、本规格。
- 验收条目：变更 1-4 的验收句；全档回归绿。
- 异常与恢复：补丁冲突回退 series 尾；登记表对账红按报错逐条补登记，禁 waive。
