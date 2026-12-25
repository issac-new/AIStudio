import type { PlatformRoutePolicy } from '../../custom/server/platform/authz/route-guard'

/**
 * 平台统一授权清单。路径与 @koa/router stack 中的实际 path 逐字对应；
 * 禁止通配，新增/删除路由必须同步修改本清单并运行 route-policy 真实枚举测试。
 *
 * 边界声明（P1 Task 1 立法；2026-12-10 批二全量纳管改写）：
 * 默认拒绝（写路由未登记即 403）覆盖全部自写域——公开面 health/auth、批一的 userenv、
 * autonomy-ladder、permmodes、approvals、orgloop、runtime-verify、skillgov 生成面与
 * 存储面（含技能供给），以及 2026-12-10 批二新纳管的 80 个路由器（全部写面逐条登记；
 * 批二收官时 58 条 super-admin＝执行/授权/平台机制/身份管理类、276 条 authenticated＝产品与遥测面，
 * 其后各批续有增补，各档条数以本清单为准；
 * 规格与分级规则见 docs/superpowers/specs/2026-12-10-retro-batch2-default-deny.md）。
 * 已知缺口（如实留痕，不在保护范围内）：identityChatNativeRoutes、commandPost.fleetRouter、
 * graphAssembly.router、loopRouter、graphRouter 五个 bootstrap 上下文工厂；clusterinspector
 * （子路由运行期 require，无法参与真实枚举）；matrix 回环四闸、cron-bridge、ontology-bridge
 * 三族公开挂载（自带闸）；上游 vendor 域（钉版基线自身的授权模型）。
 * 读面不强制登记（守卫既定口径）：登记了就必须真实（悬垂检查），缺登记的读面至少要登录。
 * Outcome 写面按合同归属在域内授权（authz 照旧），登记为登录档保持现行语义。
 */
export const platformRoutePolicies: PlatformRoutePolicy[] = [
  // 公开健康检查与登录入口（认证前挂载）。
  { method: 'GET', pathPattern: '/livez', access: 'public' },
  { method: 'GET', pathPattern: '/health', access: 'public' },
  { method: 'GET', pathPattern: '/api/auth/status', access: 'public' },
  { method: 'POST', pathPattern: '/api/auth/login', access: 'public' },
  { method: 'POST', pathPattern: '/api/auth/app-login', access: 'public' },
  { method: 'POST', pathPattern: '/api/auth/mcu-login', access: 'public' },
  { method: 'POST', pathPattern: '/api/auth/matrix-login', access: 'public' },
  // 上游 v0.8.41 新增：手机 App 连接令牌续期。与登录入口同类——不带会话，自带凭据校验
  // （验签、只认 app 连接令牌、连接被撤销即拒）。凭据有效期语义记吸收总账 P190。
  { method: 'POST', pathPattern: '/api/auth/app-token/refresh', access: 'public' },

  // userenv 读写均按 :name 授权，授权先于目录存在性与文件读写。
  { method: 'GET', pathPattern: '/api/userenv/profiles/:name/env', access: 'profile', profileParam: 'name' },
  { method: 'PUT', pathPattern: '/api/userenv/profiles/:name/env', access: 'profile', profileParam: 'name' },
  // 回滚与整表写同档；备份名取自请求体，只认该档案目录内的 .env.bak-* 普通文件，越界即 400。
  { method: 'POST', pathPattern: '/api/userenv/profiles/:name/env/rollback', access: 'profile', profileParam: 'name' },

  // 自治阶梯读面保留登录语义，配置写面限平台超级管理员。
  { method: 'GET', pathPattern: '/api/hermes/autonomy-ladder', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/hermes/autonomy-ladder/:target', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/autonomy-ladder/:target', access: 'super-admin' },
  { method: 'DELETE', pathPattern: '/api/hermes/autonomy-ladder/:target', access: 'super-admin' },

  // 会话权限档读按 profile 授权，切换/清除及引擎调用限平台超级管理员。
  { method: 'GET', pathPattern: '/api/hermes/permmodes/session-mode/:profileId', access: 'profile', profileParam: 'profileId' },
  { method: 'PUT', pathPattern: '/api/hermes/permmodes/session-mode/:profileId', access: 'super-admin' },
  { method: 'DELETE', pathPattern: '/api/hermes/permmodes/session-mode/:profileId', access: 'super-admin' },

  // 审批六源尚无统一归属协议，收件箱与嵌套 human-gate 整体限平台超级管理员。
  { method: 'GET', pathPattern: '/api/approvals/pending', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/approvals/pending-summary', access: 'super-admin' },
  // P0 Task 4（2026-11-05）：自动放行迁入显式写命令——写端点（会放行审批、写响应与台账），access=super-admin。
  { method: 'POST', pathPattern: '/api/approvals/autopass/scan', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/approvals/:id/decide', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/approvals/history', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/approvals/history/chain', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/approvals/impact-preview', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/approvals/spotcheck', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/approvals/spotcheck/:id/resolve', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/approvals/human-gate', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/approvals/human-gate/task', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/approvals/human-gate', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/approvals/human-gate/:id/decide', access: 'super-admin' },
  // 2026-12-05 N38：等授权的看板卡「登记并裁决」——登记是系统身份，裁决必须是认证的操作者。
  { method: 'POST', pathPattern: '/api/approvals/human-gate/kanban/task/decide', access: 'super-admin' },

  // 高风险域（2026-12-09 批一，规格 2026-12-09-critical-retro-batch1-stop-loss 变更 1）。
  // 这些端点此前挂在认证之后但不在受管清单里，任何登录用户都能调用。口径：进程执行、
  // 合并推送、授权表改写与台账整表替换限平台超管；只读面与不改授权对象的留痕面保持登录即可。
  // orgloop：闸修复登记与迁移、受控合并、清障裁定与豁免、密钥台账整表替换。
  { method: 'POST', pathPattern: '/api/hermes/orgloop/gate-repair', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/hermes/orgloop/gate-repair/:id/transition', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/hermes/orgloop/gate-repairs', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/orgloop/merge-run', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/hermes/orgloop/ledger', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/orgloop/clearance/resolve', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/hermes/orgloop/clearance/waive', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/hermes/orgloop/clearance/check-clearance', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/hermes/orgloop/interventions/pending', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/hermes/orgloop/key-ledger', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/orgloop/key-ledger', access: 'super-admin' },

  // runtime-verify：四个端点按请求体给出的命令、参数、工作目录与输出目录起进程。
  { method: 'POST', pathPattern: '/api/hermes/runtime-verify/miniprogram', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/hermes/runtime-verify/browser', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/hermes/runtime-verify/service', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/hermes/runtime-verify/evidence-check', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/hermes/runtime-verify/health', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/hermes/runtime-verify/verifiers', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/hermes/runtime-verify/browser/health', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/hermes/runtime-verify/service/health', access: 'authenticated' },

  // skillgov 生成面：对任意目录跑生成器、按请求体给的目录扫描。
  { method: 'POST', pathPattern: '/api/skillgov/generator/run', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/skillgov/scan', access: 'super-admin' },
  // 失败归因只回建议、不落盘不改授权对象。
  { method: 'POST', pathPattern: '/api/skillgov/failure-attribution', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/skillgov/scan/latest', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/skillgov/generator/status', access: 'authenticated' },

  // skillgov 存储面：角色映射表本身是授权表，改写限超管。
  { method: 'PUT', pathPattern: '/api/skillgov/role-mappings', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/skillgov/role-mappings', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/skillgov/lessons', access: 'authenticated' },

  // skillgov 供给面：按清单把技能铺到各档位（apply）、回滚与清单整表写入限超管。
  { method: 'POST', pathPattern: '/api/skillgov/provision/apply', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/skillgov/provision/rollback', access: 'super-admin' },
  { method: 'PUT', pathPattern: '/api/skillgov/provision/manifest', access: 'super-admin' },
  { method: 'GET', pathPattern: '/api/skillgov/provision/fleet', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/skillgov/provision/manifest', access: 'authenticated' },
  { method: 'GET', pathPattern: '/api/skillgov/provision/report', access: 'authenticated' },
  // ── 2026-12-10 批二纳管（规格 2026-12-10-retro-batch2-default-deny 变更 1）：其余自写域全部入册 ──
  // 分级规则（沿批一 D2）：进程执行、合并推送、授权表改写、权限授予、平台机制状态、身份管理 → super-admin；
  // 产品面与遥测面写路由 → authenticated（保持现行语义，域内归属照旧）。读面不强制登记（守卫的既定口径）。
  // nudgeRouter（kanban 催办派发；经 registerKanbanRoutes 挂载）
  { method: 'POST', pathPattern: '/api/kanban/nudge/route', access: 'authenticated' },
  // approvalRoutes（4 条超管）
  { method: 'POST', pathPattern: '/api/approval/candidates', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/approval/decide', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/approval/evaluate', access: 'super-admin' },
  { method: 'DELETE', pathPattern: '/api/approval/rules/:index', access: 'super-admin' },
  // askRoutes
  { method: 'POST', pathPattern: '/api/ask', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/ask/:id/answer', access: 'authenticated' },
  // autonomyGovRoutes（2 条超管）
  { method: 'POST', pathPattern: '/api/autonomygov/dual-sign/check', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/autonomygov/scale/:target', access: 'super-admin' },
  { method: 'PUT', pathPattern: '/api/autonomygov/scale/:target', access: 'super-admin' },
  // autoschedRouter
  { method: 'POST', pathPattern: '/api/hermes/autosched/schedule', access: 'authenticated' },
  // bpaRoutes
  { method: 'PUT', pathPattern: '/api/bpa/admission/:nodeId/readiness', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/bpa/admission/:nodeId/sign', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/bpa/config', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/bpa/maturity', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/bpa/node', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/bpa/node/:id', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/bpa/seed', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/bpa/task-link', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/bpa/task-link', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/bpa/validate', access: 'authenticated' },
  // changeGovRoutes
  { method: 'POST', pathPattern: '/api/change-gov/freeze-windows', access: 'authenticated' },
  { method: 'PATCH', pathPattern: '/api/change-gov/freeze-windows/:id', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/change-gov/requests', access: 'authenticated' },
  { method: 'PATCH', pathPattern: '/api/change-gov/requests/:id', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/change-gov/requests/:id/decide', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/change-gov/requests/:id/implement', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/change-gov/requests/:id/resubmit', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/change-gov/requests/:id/submit', access: 'authenticated' },
  // columnAutomationRoutes
  { method: 'POST', pathPattern: '/api/column-automation/dispatch', access: 'authenticated' },
  // constraintsRoutes
  { method: 'POST', pathPattern: '/api/constraints', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/constraints/:id', access: 'authenticated' },
  { method: 'PATCH', pathPattern: '/api/constraints/:id', access: 'authenticated' },
  // 纠偏提取把人工裁决说明原文返回给调用方，且会写注册表：限超管（2026-12-19 L057）
  { method: 'POST', pathPattern: '/api/constraints/extract', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/constraints/preview', access: 'authenticated' },
  // contextArchiveRoutes
  { method: 'POST', pathPattern: '/api/context-archive/advance', access: 'authenticated' },
  // ctxNotesRoutes
  { method: 'POST', pathPattern: '/api/ctx-notes', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/ctx-notes/:id', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/ctx-notes/:id', access: 'authenticated' },
  // diagramRoutes
  { method: 'POST', pathPattern: '/api/hermes/diagram/check', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/diagram/export-png', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/diagram/mermaid-brand', access: 'authenticated' },
  // earnedAutonomyRouter
  { method: 'POST', pathPattern: '/api/hermes/execution/earned-autonomy/apply', access: 'authenticated' },
  // escalationRoutes（3 条超管）
  { method: 'POST', pathPattern: '/api/escalation', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/escalation/:id/attribution', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/escalation/:id/decide', access: 'super-admin' },
  // evalRoutes
  { method: 'POST', pathPattern: '/api/hermes/eval/badcase/distill', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/badcase/variants', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/blind-reviews/trimmed-mean', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/e2e-verdict', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/flywheel/merge-gate', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/gate-check', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/oracle/cases', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/oracle/cases/:id/run', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/redteam/exec-runs', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/redteam/runs', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/redteam/runs/:id/s1', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/reflow-from-trace', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/remediations/:id/verify', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/runs', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/runs/:id/attributions', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/runs/:id/live-evidence', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/runs/:id/reflow', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/runs/:id/remediations', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/runs/:id/rerun', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/runs/:id/verdicts', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/runs/discovery', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sample-from-trace', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sample-span-from-trace', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sensitive-policy', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/:id/calibrate', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/:id/clarifications', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/:id/dimensions', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/:id/seal', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/:id/tasks/:taskId/rubric', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/:id/tasks/:taskId/synthesize', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/enterprise-seed', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/fault-seed', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/redteam-seed', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/sets/redteam-variants', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/eval/skill-grade', access: 'authenticated' },
  // evidenceRoutes
  { method: 'POST', pathPattern: '/api/evidence/:taskId', access: 'authenticated' },
  // expCandidatesRoutes
  { method: 'POST', pathPattern: '/api/expcandidates/:id/curate', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/expcandidates/extract', access: 'authenticated' },
  // expDualRoutes
  { method: 'POST', pathPattern: '/api/expdual/blame', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/expdual/chunk/close', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/expdual/classify', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/expdual/induce', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/expdual/prompts/:kind', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/expdual/retire', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/expdual/synthesize/commit', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/expdual/synthesize/detect', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/expdual/synthesize/dismiss', access: 'authenticated' },
  // failerouteRoutes
  { method: 'POST', pathPattern: '/api/faileroute/resolve', access: 'authenticated' },
  // govBusRoutes（1 条超管）
  { method: 'POST', pathPattern: '/api/hermes/governance-events/compact', access: 'super-admin' },
  // governanceRoutes（25 条超管）
  { method: 'PUT', pathPattern: '/api/governance/agent-identity/:id/card', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/agent-identity/:id/card/sign', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/agent-identity/:id/credential', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/agent-identity/:id/credential/revoke', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/agent-identity/:id/delegate', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/agent-identity/:id/delegation/:did/revoke', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/agent-identity/:id/judgments', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/agent-identity/:id/transition', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/agent-identity/:id/update', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/agent-identity/register', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/decision-graph/sync-gates', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/governance/doc', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/domains/run', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/emergency-stop', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/heldout/sets', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/heldout/sets/:id/score', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/invites', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/knowledge-graph/conflicts/resolve', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/knowledge-graph/sync', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/lifecycle/ac-trace', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/lifecycle/breaker/check', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/lifecycle/breaker/trip', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/lifecycle/gate-verdict', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/lifecycle/requirement-judge', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/lifecycle/stage-keys', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/lifecycle/stage-keys/verify', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/lifecycle/uat-coverage', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/lifecycle/uat-verdict', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/matrix-avatars/backfill', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/matrix-offboard', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/matrix-offboard/precheck', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/matrix-users', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/people', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/people/:id/activate', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/people/:id/deactivate', access: 'super-admin' },
  { method: 'PUT', pathPattern: '/api/governance/registry/:kind', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/registry/org/cosign', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/registry/org/cosign/approve', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/registry/org/cosign/reject', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/run/:run/work-report', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/secaudit/projects', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/secaudit/projects/:id/candidates', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/secaudit/projects/:id/findings/:fid/record-review', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/secaudit/projects/:id/findings/:fid/verify', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/secaudit/projects/:id/runs', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/governance/secaudit/projects/:id/runs/:runId/finalize', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/governance/tool-policies', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/governance/tool-policies/lint', access: 'authenticated' },
  // harnessRoutes（7 条超管）
  { method: 'POST', pathPattern: '/api/harness/budget-policy', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/harness/budget-policy/remove', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/harness/callgate/rule', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/harness/fde-maturity/assessments', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/friction/analyses', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/handoff/acceptance/check', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/handoff/claims/verify', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/handoff/rules/conformance', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/handoff/rules/select', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/mcp-drift/snapshot', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/obs-issues', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/obs-issues/:id/close', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/sandbox/lease', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/harness/sandbox/sweep', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/harness/sim-launch/start', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/harness/sim-launch/stop', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/harness/task-router', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/taskledger', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/team-library/select', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/trust/cases', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/trust/cases/:id/admit', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/trust/cases/:id/audits', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/trust/cases/:id/begin-audit', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/trust/cases/:id/checkpoint', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/trust/cases/:id/claims', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/experiences', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/experiences/:id/status', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/experiences/import', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/gap-suggestions/import', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/harness/workbench/proposals/:id', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/baseline', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/compose', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/constraints', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/decide', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/heldout', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/noise', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/probes', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/probes/:probeId/record', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/probes/auto-run', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/promote', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/rollback', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/submit', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/:id/surface-applied', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/proposals/suggest', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/schedule/bootstrap', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/workbench/schedule/validate', access: 'authenticated' },
  // contextShareRoutes（挂于 harnessRoutes /context-share，2026-12-22 L058）：7 条写面（5 authenticated、2 super-admin）
  { method: 'POST', pathPattern: '/api/harness/context-share/pool', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/context-share/pool/:id/share', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/context-share/pool/:id/unshare', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/context-share/compile', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/harness/context-share/conventions/install', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/harness/context-share/conventions/dismiss', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/harness/context-share/onboarding/preview', access: 'authenticated' },
  // humansimRouter（1 条超管）
  { method: 'POST', pathPattern: '/api/hermes/humansim/send', access: 'super-admin' },
  // ideAutomationsRouter
  { method: 'POST', pathPattern: '/api/ide/automations/events', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/ide/automations/rules', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/ide/automations/rules/:id', access: 'authenticated' },
  { method: 'PATCH', pathPattern: '/api/ide/automations/rules/:id', access: 'authenticated' },
  // ideEngineModelsRouter
  { method: 'PUT', pathPattern: '/api/ide/engine-models', access: 'authenticated' },
  // ideGitRoutes
  { method: 'POST', pathPattern: '/api/ide/git/checkout', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/ide/git/commit', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/ide/git/push', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/ide/git/stage', access: 'authenticated' },
  // ideRunUndoRouter
  { method: 'POST', pathPattern: '/api/ide/run-undo', access: 'authenticated' },
  // ideSessionShareRouter
  { method: 'POST', pathPattern: '/api/ide/session-share/:token/prompt', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/ide/session-share/create', access: 'authenticated' },
  // ideStorageRoutes
  { method: 'POST', pathPattern: '/api/ide/storage/clean', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/ide/storage/reveal', access: 'authenticated' },
  // ideVideoFramesRouter
  { method: 'POST', pathPattern: '/api/ide/engine-models-put', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/ide/video-frames', access: 'authenticated' },
  // ideWorktreeRouter
  { method: 'POST', pathPattern: '/api/ide/worktree/create', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/ide/worktree/remove', access: 'authenticated' },
  // impactRoutes
  { method: 'POST', pathPattern: '/api/hermes/impact/requirement', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/impact/suggest-modules', access: 'authenticated' },
  // inboxRoutes
  { method: 'POST', pathPattern: '/api/inbox', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/inbox/:kind/:recipient/mark', access: 'authenticated' },
  // kgEvolutionRoutes（4 条超管）
  { method: 'POST', pathPattern: '/api/kg-evolution/arm', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/kg-evolution/disarm', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/kg-evolution/rollback', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/kg-evolution/tick', access: 'super-admin' },
  // mapAnnotationsRoutes
  { method: 'DELETE', pathPattern: '/api/hermes/map-annotations', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/map-annotations', access: 'authenticated' },
  // mcpConfigRoutes（2 条超管）
  { method: 'POST', pathPattern: '/api/mcp-config', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/mcp-config/:name/auth', access: 'super-admin' },
  // metricPolicyRoutes
  { method: 'POST', pathPattern: '/api/metricpolicy/key-check', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/metricpolicy/metrics/:key', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/metricpolicy/metrics/:key', access: 'authenticated' },
  // modelcapRoutes
  { method: 'POST', pathPattern: '/api/hermes/modelcap/route', access: 'authenticated' },
  // ontologyRoutes
  { method: 'POST', pathPattern: '/api/hermes/ontology/fibo/import', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/ontology/fibo/ingest-demo', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/ontology/ingest', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/ontology/instances', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/hermes/ontology/instances/:id', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/ontology/instances/:id', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/ontology/rollback', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/ontology/seed', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/ontology/spec', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/ontology/validate', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/ontology/validate-task', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/ontology/watch/tick', access: 'authenticated' },
  // orchestratorRoutes（4 条超管）
  { method: 'PUT', pathPattern: '/api/orchestrator/admissions/:sourceId', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/orchestrator/deliver', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/orchestrator/digests', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/orchestrator/digests/:id/delivered', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/orchestrator/evaluate', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/orchestrator/kanban-bridge/tick', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/orchestrator/mandates', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/orchestrator/mandates/:id/revalidate', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/orchestrator/mandates/:id/revoke', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/orchestrator/threads/:id/read', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/orchestrator/threads/:id/subscriptions', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/orchestrator/tick', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/orchestrator/triggers', access: 'authenticated' },
  // outboxRouter（1 条超管）
  { method: 'POST', pathPattern: '/api/hermes/outbox', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outbox/dispatch', access: 'super-admin' },
  // outcomeRoutes
  { method: 'POST', pathPattern: '/api/hermes/outcomes', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/outcomes/:id', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/co-sign', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/context-snapshots', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/contribution-reviews', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/measurements', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/service-links', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/service-links/:linkId/business-acceptance', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/service-links/:linkId/cancellation', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/service-links/:linkId/delivery-review', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/settlement', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/outcomes/:id/team', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/outcomes/:id/transitions', access: 'authenticated' },
  // persistentSurfaceRoutes
  { method: 'POST', pathPattern: '/api/studio/surfaces/:surfaceId/actions', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/studio/surfaces/:surfaceId/state', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/studio/surfaces/close', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/studio/surfaces/create', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/studio/surfaces/inspect', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/studio/surfaces/update', access: 'authenticated' },
  // premiseLogRoutes
  { method: 'POST', pathPattern: '/api/premiselog/expire', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/premiselog/premises', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/premiselog/premises/:id', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/premiselog/premises/:id', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/premiselog/premises/:id/refute', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/premiselog/reeval/:id/resolve', access: 'authenticated' },
  // proactivityRouter
  { method: 'POST', pathPattern: '/api/hermes/proactivity/alignment', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/hermes/proactivity/alignment/:goalId', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/proactivity/alignment/:goalId/confirm', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/proactivity/assess', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/proactivity/attention', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/proactivity/interventions/:id/feedback', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/proactivity/interventions/sync', access: 'authenticated' },
  { method: 'DELETE', pathPattern: '/api/hermes/proactivity/policy/:profile', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/proactivity/policy/:profile', access: 'authenticated' },
  // projectworkflowRoutes
  { method: 'POST', pathPattern: '/api/projectworkflow/projects/:id/complete', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/projectworkflow/projects/:id/pause', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/projectworkflow/projects/:id/resume', access: 'authenticated' },
  // reportRoutes
  { method: 'POST', pathPattern: '/api/hermes/report/acceptance', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/report/part1-skeleton', access: 'authenticated' },
  // reviewRoutes
  { method: 'POST', pathPattern: '/api/review', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/:id/comments', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/:id/comments/:cid/resolve', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/:id/verdict', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/:id/approvals', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/:id/checks', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/:id/findings', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/:id/findings/:fid/answer', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/:id/findings/:fid/promote', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/:id/findings/:fid/verify', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/:id/rollback', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/:id/rounds', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/:id/state', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/cases/from-pr', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/eval/run', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/nightly/run', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/review/gov/signals', access: 'authenticated' },
  // runOutcomeRouter
  { method: 'POST', pathPattern: '/api/hermes/run-outcome', access: 'authenticated' },
  // runtimeCapsRoutes（2 条超管）
  { method: 'POST', pathPattern: '/api/runtime-caps/gateway/blueprints/instantiate', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/runtime-caps/gateway/sessions/:id/fork', access: 'super-admin' },
  // simRunSupervisorRoutes（2 条超管）
  { method: 'POST', pathPattern: '/api/simrun/supervisor/start', access: 'super-admin' },
  { method: 'POST', pathPattern: '/api/simrun/supervisor/stop', access: 'super-admin' },
  // simcenterRouter
  { method: 'POST', pathPattern: '/api/hermes/sim/evidence/mark', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/sim/release-gate', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/sim/settings', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/sim/uat-verdict', access: 'authenticated' },
  // standingAgendaRouter
  { method: 'POST', pathPattern: '/api/hermes/standing-agenda', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/hermes/standing-agenda/:id/match', access: 'authenticated' },
  { method: 'PUT', pathPattern: '/api/hermes/standing-agenda/:id/status', access: 'authenticated' },
  // tokenMeterRoutes
  { method: 'POST', pathPattern: '/api/token-meter/cost', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/token-meter/project', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/token-meter/zcode', access: 'authenticated' },
  // zcodeEngineRoutes
  { method: 'POST', pathPattern: '/api/zcode-engine/checkpoint/recover', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/zcode-engine/fork', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/zcode-engine/import/history', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/zcode-engine/mention', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/zcode-engine/mention/preview', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/zcode-engine/projection/unwatch', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/zcode-engine/projection/watch', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/zcode-engine/queue/drain', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/zcode-engine/queue/enqueue', access: 'authenticated' },
  { method: 'POST', pathPattern: '/api/zcode-engine/queue/yield', access: 'authenticated' },
]
