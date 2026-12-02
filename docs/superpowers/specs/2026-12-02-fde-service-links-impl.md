# FDE 批二增量规格：跨团队服务责任

> 状态：实施规格（设计已批准，用户 2026-12-02 指令「继续剩余批次」）。上游设计：`docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md` §3 批二。上游吸收轮：L030（来源档为设计规格，本文件不另立轮次）。
> 读者：批二实现、审查与验收会话。

## 变更

- 新增 `custom/server/outcome/service-link.ts`：服务链接类型、输入校验与事件投影（`linkId` 聚合，状态 `pending_review|reviewed|accepted|cancelled`，`stale` 按 runId，`overdue` 只读）。
- `custom/server/outcome/outcome-store.ts` 事件类型追加 `service_link_created`、`service_link_delivery_reviewed`、`service_link_business_accepted`、`service_link_cancelled`；存储布局不变。
- 新增 `custom/server/outcome/service-link-resolution.ts`：从 `domain-registry.yaml`、身份册责任卡、看板 SQLite（tasks/task_runs）解析发起域、执行单元、最新 run 与任务状态；读失败返回缺口，不猜。
- `custom/server/outcome/outcome-controller.ts` 增加服务链接端点：候选、创建、列表、专业复核、业务接受、取消（候选为只读补充，见决策 D6）。新增错误码：`board_unavailable`、`link_accepted`、`unit_changed`、`internal_inconsistent`、`not_independent_signer`、`no_delivery_evidence`。列表按 `readScopeOf` 返回 `readScope`，metadata 档脱 `acceptanceStatements` 与取消理由。
- 看板根统一按 `HERMES_KANBAN_HOME || HERMES_HOME` 解析（`lib/paths.kanbanHome()`），合同激活绑定、结果解析与服务链接共用；未设置该变量时行为不变。
- 客户端新增 `custom/client/kanban/api/service-links.ts` 与 `OutcomeServiceLinksSection.vue`，接入 `OutcomeSection.vue` 合同态。
- 不新增数据库、补丁、门、脚本、环境开关或顶层页面；不改任务状态机与完成语义。

## 决策记录

| 编号 | 决策 | 备选 | 理由 |
|---|---|---|---|
| D1 | 服务链接只用结果事件承载，视图由 `linkId` 投影 | 新建服务链接表/状态机 | 结果事件账已有哈希链与幂等面；第二状态机会与原看板漂移 |
| D2 | 发起域由根任务所属看板解析；执行单元按 `domain-registry.yaml` 的 `profiles` 与身份名匹配 | 客户端填域/单元，或新增域字段 | 注册表是现有单一事实源；客户端可冒填，必须服务端解析 |
| D3 | 复核绑定服务端解析的最新 `runId`；新 run 出现使签署 `stale` | 只按任务终态判断 | 交付变化后旧复核不能继续支撑接受；终态无法区分“交付哪一版” |
| D4 | 业务接受要求 owner 本人、复核齐备且任务终态 | owner 可越过复核直接接受 | 结果责任与专业责任分开，谁也不能替对方签 |
| D5 | 服务链接不阻断任务完成、不自动催办；逾期只做只读标记 | 服务链接成为完成硬门/新增调度器 | 批一已定「不设激活硬门」同源；避免机制扩张 |
| D6 | 增加 `GET .../service-links/candidates` 只读端点 | 表单自由填写域与单元 | 自由填写只能靠服务端报错试错；候选端点在现有控制器内，只读且无新存储 |
| D7 | 取消必须写理由，仅终止服务关系，且已接受不可取消（409 `link_accepted`） | 取消同时取消任务；接受后仍可取消 | 任务真值属原看板；接受是双方签署的承诺，单方取消会覆盖对方签署 |
| D8 | 存量 Outcome/任务零迁移 | 批量补链接/状态 | 无真实样本，补数据等于造假 |
| D9 | 顶岗双签要求主责任人与复核人为不同自然人；同人跨角色签署 409 `not_independent_signer` | 只按角色各一条签名 | 责任卡换人可让同一人先后以两个角色签署，绕过分离控制 |
| D10 | 责任卡单元类型变化要求重建链接（422 `unit_changed`） | 按当前卡重算所需签名 | 两个快照混用会绕过升级后的双签或让链接卡死 |
| D11 | 看板源不可读/缺 `outcome_id` 列时创建与列表 503 `board_unavailable`，候选 200 + `sources.board:false` + `boardProblem` | 把不可读当作任务不存在 | 缺源分别可见，不能把「无法证明」写成「任务不属于」或「签署过期」 |
| D12 | 专业复核要求任务当前 run 已有交付证据（409 `no_delivery_evidence`）；列表按 `readScopeOf` 返回，metadata 档脱验收陈述与取消理由 | 只要求有 run；列表任意登录用户全量 | 设计正本要求证据支撑；批一对同类人写文本已脱敏，服务链接不能成为旁路 |

## 验证

### 实施验证（2026-12-02）

- **目标测试面**：批二相关 14 个测试面 326 例通过（服务链接投影/解析/路由、outcome 控制器、kanban-resolution/bind、evidence、客户端组件与接线、架构棘轮）。`npm run typecheck:harness` 与 `npm run typecheck:client:ratchet`（17 ≤ 19）通过。
- **变异探针**：4/4 按预期变红并逐字节还原（stale 判定、非 owner 接受、复核未齐接受、取消无理由）；另在终审修复波后补跑相关套件全绿。
- **隔离浏览器走查**：修复波前 22/22；修复波后 24/24 通过（新增交付证据写入与「任务重开使旧接受失效」两项）。覆盖激活绑定、创建链接（发起域服务端解析 ops、伪造域被忽略）、证据前置后专业复核、业务接受、已接受取消 409、取消不改任务状态、任务重开后面板显示「业务接受已失效，需重新接受」、坏档候选来源缺口与列表 503、页面无未捕获异常。修复波后走查因主机负载 292（其他会话 30 个 vitest 进程）导致包装器 150s 冷启动超时两次，按「外部阻塞两次即换策略」改用手动隔离环境（宿主 `HERMES_HOME` 只读运行面 + 隔离 `HERMES_WEB_UI_HOME`/`HERMES_KANBAN_HOME`，后端最长等待 15 分钟），证据落 `/tmp/fde-b2-manual-1796199707/fde-batch2-walk.json`。
- **合并档回归**：12 面通过；根 vitest 首轮 3 红——吸收总账声明与架构棘轮已在 `2eb104a08` 修复，CUA 单测在主检出通过、在 linked worktree 因共享 `.claude/worktrees/upstream` 与 worktree `custom/cua` 模块双实例失败（worktree 环境红，合并后复核）；依赖审计与 ZCode 4.1.2 快照缺失为已登记存量环境红。
- **独立审查**：每任务独立子代理双审；整支终审结论 With fixes，修复波（双签独立性、写路径快照重读、看板坏档严格化、任务重开语义、证据前置、列表脱敏、失效接受展示）经限定复审确认后合并。
- **未做**：批三未实施；未推送/未部署；合并后 CUA 复核待执行。

- 目标测试：`service-link`（投影与校验）、`service-link-resolution`（隔离 HOME + sqlite）、`outcome-service-link-routes`（创建/列表/复核/接受/取消）、客户端组件与 `OutcomeSection` 接线。
- 至少四个变异探针：删 runId 绑定、允许非 owner 接受、复核未齐仍接受、取消不校验理由；每个必须让对应用例变红并逐字节还原。
- 隔离走查：种第二领域与执行单元，创建链接 → 复核 → 任务终结 → owner 接受 → 取消另一链接；证据落隔离目录。
- `npm run regress -- --scope merge`：除已登记的依赖通告与 ZCode 4.1.2 快照两项环境红外全绿。
- 独立审查：每任务子代理双审 + 整支终审；结论与修复记录回填本规格。

## 设计文档影响

DESIGN_SYNC: touched

- `docs/DESIGN.md` §2.6「跨团队服务责任」去除「批二设计，未实施」标注，按实现结果重述。
- 上游设计 `2026-12-02-fde-ai-native-organization-design.md` §3 接口表补候选端点与新错误码；批二由 `OUTCOME_WORKBENCH` 承接，不新增 `OUTCOME_SERVICE_LINKS` 开关。
- `team/shared/research/absorption-ledger.md` L030 成色沿用 1/1/1，不新增轮次。
