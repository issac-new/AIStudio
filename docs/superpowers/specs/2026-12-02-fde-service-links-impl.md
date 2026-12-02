# FDE 批二增量规格：跨团队服务责任

> 状态：实施规格（设计已批准，用户 2026-12-02 指令「继续剩余批次」）。上游设计：`docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md` §3 批二。上游吸收轮：L030（来源档为设计规格，本文件不另立轮次）。
> 读者：批二实现、审查与验收会话。

## 变更

- 新增 `custom/server/outcome/service-link.ts`：服务链接类型、输入校验与事件投影（`linkId` 聚合，状态 `pending_review|reviewed|accepted|cancelled`，`stale` 按 runId，`overdue` 只读）。
- `custom/server/outcome/outcome-store.ts` 事件类型追加 `service_link_created`、`service_link_delivery_reviewed`、`service_link_business_accepted`、`service_link_cancelled`；存储布局不变。
- 新增 `custom/server/outcome/service-link-resolution.ts`：从 `domain-registry.yaml`、身份册责任卡、看板 SQLite（tasks/task_runs）解析发起域、执行单元、最新 run 与任务状态；读失败返回缺口，不猜。
- `custom/server/outcome/outcome-controller.ts` 增加服务链接端点：候选、创建、列表、专业复核、业务接受、取消（候选为只读补充，见决策 D6）。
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
| D7 | 取消必须写理由，仅终止服务关系 | 取消同时取消任务 | 任务真值属原看板；越权取消会破坏派单责任 |
| D8 | 存量 Outcome/任务零迁移 | 批量补链接/状态 | 无真实样本，补数据等于造假 |

## 验证

- 目标测试：`service-link`（投影与校验）、`service-link-resolution`（隔离 HOME + sqlite）、`outcome-service-link-routes`（创建/列表/复核/接受/取消）、客户端组件与 `OutcomeSection` 接线。
- 至少四个变异探针：删 runId 绑定、允许非 owner 接受、复核未齐仍接受、取消不校验理由；每个必须让对应用例变红并逐字节还原。
- 隔离走查：种第二领域与执行单元，创建链接 → 复核 → 任务终结 → owner 接受 → 取消另一链接；证据落隔离目录。
- `npm run regress -- --scope merge`：除已登记的依赖通告与 ZCode 4.1.2 快照两项环境红外全绿。
- 独立审查：每任务子代理双审 + 整支终审；结论与修复记录回填本规格。

## 设计文档影响

DESIGN_SYNC: none

理由：本提交只入库规格与计划，没有改变产品行为；设计正本 §2.6 的重述与 L030 成色回填，随批二实施收口提交同批完成（届时本文件改为 touched）。
