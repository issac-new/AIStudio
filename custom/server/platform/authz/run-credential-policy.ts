// overlay/platform/authz：回合凭证的写面默认拒绝（2026-12-27 吸收 L063 的接续，吸收总账 P283；
// 规格 2026-12-27-l063-pending-absorb-landing）。
//
// 回合凭证是 agent 运行期的临时令牌（studio_run_ 前缀，另有旧式 purpose=model_run 的访问令牌）。
// 上游鉴权中间件对带发起用户 id 的回合凭证，会把 ctx.state.user 设成该用户并放行非交互端点——
// 凭证因此继承了发起用户的角色（含超级管理员）。按角色判的管理员检查（requireAdmin、
// requireSuperAdmin、平台授权政策的 super-admin 档）都拦不住它；而托管接口工具
// （ekko_studio_api_request）会把这枚凭证附到任意 /api/ 路径上（vendor/hermes-studio/bin/ekko-studio-mcp.mjs:242-306）。
// 前一轮的定向拒绝清单只封了已核实的管理写面，清单之外的写面回合凭证照旧能写。
//
// 口径：
//   · 判定看凭证种类不看用户角色：只在鉴权中间件已认定「这是回合凭证」的两个分支调用。
//     交互登录、桌面本地证明登录、服务令牌、模型网关凭证不走这里，行为不变。
//   · 写方法（POST、PUT、PATCH、DELETE）默认拒绝，只有 RUN_CREDENTIAL_WRITE_ALLOW_PATHS 里的地址放行；
//     读方法不收紧。放行须三条同时成立：托管工具集的实现代码直接调用它；端点自身按本轮上下文或
//     发起用户做了归属绑定；上游或本仓的设计就接受回合凭证调它。拿不准的地址不放行——
//     L063 落地时的盘点表与未放行清单见上述规格。
//   · 按整条路径相等来比，不做前缀匹配：/api/studio/surfaces 下除工具用的五个固定地址，还有用户侧的
//     /:surfaceId/state 与 /:surfaceId/actions（记录用户提交并触发新一轮，是同意通道），按前缀放行会一并放开。
//   · 放行只认原样精确相等（不转小写、不认尾斜杠）：@koa/router 对路径大小写不敏感、尾斜杠算同一地址，
//     /API/… 照样路由到同一条处理函数；而上游对四个本轮交互地址的归属检查（请求体 context_id 须等于
//     凭证绑定的上下文）按原样精确比较路径，放行变体等于放行了跳过归属检查的请求（2026-12-28 独立
//     审查发现）。合法调用方只用小写、无尾斜杠的字面量，变体一律拒绝。方法名仍转大写后判：小写 post 同样是写。
//   · 插件宿主回头调 Studio 接口时带的也是旧式令牌（services/plugins/host.ts:62-77），同样受本判定约束。
//   · 接线：patches/839-studio-run-credential-management-write-deny.patch 把本模块接进
//     vendor packages/server/src/modules/studio/middleware/auth.ts 的 requireUserJwt
//     （import 路径 ../../../custom/…，经 packages/server/src/custom 符号链接解析）。
//     守门：custom/server/platform/authz/__tests__/run-credential-policy.test.ts（判定）、
//     custom/__tests__/studio-run-credential-deny-839.test.ts（接线）。

import type { Context } from 'koa'
import { fail } from '../../lib/http'

/**
 * 回合凭证可写的地址清单：整条路径原样精确相等（不转小写、不认尾斜杠，理由见文件头）。
 * 加一项等于扩大回合凭证的写面，须按文件头的三条放行标准逐条核实；改清单须同批更新
 * patches/series 的 839 注释块与 vendor/VENDOR.md 的 839 条目两处文字副本
 * （守门 custom/__tests__/studio-run-credential-deny-839.test.ts）。
 * 下文的调用处都在 vendor/hermes-studio/bin/ekko-studio-mcp.mjs；控制器路径相对
 * vendor/hermes-studio/packages/server/src/modules/studio/。
 */
export const RUN_CREDENTIAL_WRITE_ALLOW_PATHS: readonly string[] = [
  // —— 交互工具集（ekko-studio-interaction，以 toolset=plan 启动）——
  // 澄清请求：ekko_studio_clarify 向用户提一个必要问题并等回答（ekko-studio-mcp.mjs:2226），
  // 本轮指令指定调用（services/clarification-runs.ts:114）；控制器按 context_id 与档位定位本轮
  // （controllers/clarifications.ts:17-19）
  '/api/studio/clarifications/request',
  // 任务卡：ekko_studio_update_plan 维护本轮的步骤（ekko-studio-mcp.mjs:2254；
  // services/task-plan-runs.ts:139；controllers/task-plans.ts:14-16）
  '/api/studio/task-plans/update',
  // 会话目标台账的读与写都走 POST：ekko_studio_list_session_tasks、ekko_studio_update_session_tasks
  // （ekko-studio-mcp.mjs:2258、2262；services/task-plan-runs.ts:143；controllers/session-tasks.ts:15-18）
  '/api/studio/session-tasks/list',
  '/api/studio/session-tasks/update',
  // —— 界面卡片（同一工具集；/api/studio/surfaces 下只放行这五个固定地址）——
  // 阻塞式表单 ekko_studio_show_surface：等用户提交、取消或超时（ekko-studio-mcp.mjs:2230；
  // routes/chat-run.ts:22-45）
  '/api/studio/surfaces/request',
  // 持久界面：ekko_studio_surface_create / update / inspect / close（ekko-studio-mcp.mjs:2234-2246），
  // 归属按发起用户与档位校验（custom/server/ekko-ui/persistent-controller.ts:93-109）
  '/api/studio/surfaces/create',
  '/api/studio/surfaces/update',
  '/api/studio/surfaces/inspect',
  '/api/studio/surfaces/close',
  // —— 设备工具集（ekko-studio-devices）——
  // 七个设备工具共用这一个地址（ekko-studio-mcp.mjs:2310），动作在请求体的 action 字段里。
  // 控制器只认本机回环上的超级管理员，终端动作还要求凭证绑定到当前聊天（controllers/device-sessions.ts:6-27）
  '/api/desktop/device-sessions',
  // —— 浏览器工具集（ekko-studio-browser）的回环回退 ——
  // 只有读不到桌面浏览器中介的描述文件时才走 Studio 接口，平时直连中介（ekko-studio-mcp.mjs:691-697）；
  // 控制器按令牌、运行上下文与客户端标识绑定本次运行（controllers/desktop-browser.ts:5-16）
  '/api/studio/desktop-browser/request',
]

export const RUN_CREDENTIAL_FORBIDDEN_CODE = 'RUN_CREDENTIAL_FORBIDDEN_PATH'

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const DENIED_MESSAGE = 'This run credential cannot use write methods outside the allowed interaction endpoints'

/**
 * 回合凭证的这次请求是否放行：读方法一律放行，写方法只放行清单里的地址。
 * 纯函数，不读请求上下文。放行按原样精确相等比较：不转小写、不认尾斜杠（理由见文件头）。
 */
export function runCredentialWriteAllowed(method: string, path: string): boolean {
  if (!WRITE_METHODS.has(String(method ?? '').toUpperCase())) return true
  return RUN_CREDENTIAL_WRITE_ALLOW_PATHS.includes(String(path ?? ''))
}

/**
 * 鉴权中间件的接线点：被拒的写请求写 403（统一失败体：ok 为假、一句话 error、code、被拒的方法与
 * 原样路径）并返回 true，调用方直接 return。调用前提是请求已按回合凭证认证通过（见文件头口径）。
 */
export function rejectRunCredentialWrite(ctx: Pick<Context, 'method' | 'path'>): boolean {
  const method = String(ctx.method ?? '').toUpperCase()
  const path = String(ctx.path ?? '')
  if (runCredentialWriteAllowed(method, path)) return false
  fail(ctx as Context, 403, DENIED_MESSAGE, {
    code: RUN_CREDENTIAL_FORBIDDEN_CODE,
    extra: { method, path },
  })
  return true
}
