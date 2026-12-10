import type { PlatformRoutePolicy } from '../../custom/server/platform/authz/route-guard'

/**
 * 平台统一授权清单。路径与 @koa/router stack 中的实际 path 逐字对应；
 * 禁止通配，新增/删除路由必须同步修改本清单并运行 route-policy 真实枚举测试。
 *
 * 边界声明（P1 Task 1，处置 P0 终审前置⑤的书面化）：
 * 当前默认拒绝（写路由未登记即 403）覆盖 10 个受管 router——health、auth（公开
 * 登录面）、userenv、autonomy-ladder、permmodes session-mode、approvals，以及
 * 2026-12-09 批一纳入的 orgloop、runtime-verify、skillgov 生成面与存储面（含技能供给）（规格
 * 2026-12-09-critical-retro-batch1-stop-loss 变更 1：进程执行、合并推送、任意目录
 * 生成与授权表改写限平台超管）。server 树内其余写面（harness、eval、orchestrator、
 * simcenter、delivery 等域的路由）尚未纳入本清单与 enforcePlatformRoutePolicy 守卫
 * 范围——它们按后续节奏逐域登记进本清单（登记时同步扩 platformProtectedRouters 与
 * 启动对账 union），不在本清单里的路由不因本文件存在而获得任何默认拒绝保护。
 * Outcome 写面按合同归属在域内授权（authz），政策四档表达不了归属，不在此登记。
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

  // userenv 读写均按 :name 授权，授权先于目录存在性与文件读写。
  { method: 'GET', pathPattern: '/api/userenv/profiles/:name/env', access: 'profile', profileParam: 'name' },
  { method: 'PUT', pathPattern: '/api/userenv/profiles/:name/env', access: 'profile', profileParam: 'name' },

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
]

