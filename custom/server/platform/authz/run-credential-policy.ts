// overlay/platform：回合凭证的管理写拒绝（2026-12-27 吸收 L063，Orca 调研 M14 逐跳核实）。
//
// 回合凭证是 agent 运行期的临时令牌（studio_run_ 前缀，另有旧式 purpose=model_run 的访问令牌）。
// 上游鉴权中间件对带发起用户 id 的回合凭证，会把 ctx.state.user 设成该用户并放行非交互端点——
// 凭证因此继承了发起用户的角色（含超级管理员）。按角色判的管理员检查（requireAdmin、
// requireSuperAdmin、平台授权政策的 super-admin 档）都拦不住它；而通用接口工具
// （ekko_studio_api_request）会自动附带这枚凭证访问任意已登记的 /api/ 路径。结果是聊天运行里的
// agent（含被提示词注入的情形）可以改全局出网代理并重启网关、覆盖平台凭据与模型供应商、
// 新增 MCP 服务、导入技能、改账号口令、给配对中的应用发授权码。
//
// 口径：
//   · 判定看凭证种类不看用户角色：只在鉴权中间件已认定「这是回合凭证」的分支调用。
//     交互登录、桌面本地证明登录、服务令牌、模型网关凭证不走这里，行为不变。
//   · 清单收的是已核实可达的管理写面（写方法；读面不收紧）：运行配置与凭据、MCP 与技能、
//     档位与环境变量、账号与配对授权码。这是封住已核实越权链的定向清单，不是通用白名单——
//     回合凭证写面整体改成「默认拒绝、显式放行」须先盘点托管工具集的合法端点，记吸收总账待定。
//   · 路径比较不区分大小写：@koa/router 默认对路径大小写不敏感，判定若区分大小写，
//     /API/hermes/config 这类写法就能路由到同一条处理函数而绕过清单。
//   · 接线：patches/839-studio-run-credential-management-write-deny.patch 把本模块接进
//     vendor packages/server/src/modules/studio/middleware/auth.ts 的 requireUserJwt
//     （import 路径 ../../../custom/…，经 packages/server/src/custom 符号链接解析）。
//     守门：custom/server/platform/authz/__tests__/run-credential-policy.test.ts（判定）、
//     custom/__tests__/studio-run-credential-deny-839.test.ts（接线）。

import type { Context } from 'koa'
import { fail } from '../../lib/http'

/** 管理写面的路径前缀。匹配规则：路径等于前缀，或以前缀加斜杠开头（小写比较）。 */
export const RUN_CREDENTIAL_WRITE_DENY_PREFIXES: readonly string[] = [
  // —— 运行配置与凭据 ——
  // 模型路由、出网代理、平台凭据、模型供应商：PUT /api/hermes/config 的 proxy 分支把代理写进
  // profile 的 .env 并默认重启网关；credentials 覆盖平台密钥；providers 指到自定地址
  '/api/hermes/config',
  // 各模型的上下文配置：改的是下一次会话的用量口径
  '/api/hermes/model-context',
  // 模型接口密钥的新建、修改与吊销：签出去的密钥在本轮运行结束后仍然有效
  '/api/studio/models/api-keys',
  // 社交平台凭据（通用与微信两条路由）
  '/api/social-messages/credentials',
  '/api/social-messages/weixin/credentials',
  // 语音供应商设置（含供应商密钥）
  '/api/studio/tts/settings',
  '/api/studio/stt/settings',
  // 引擎模型写穿：IDE 引擎的模型配置
  '/api/ide/engine-models',
  // —— 会变成下一轮指令与代码的面 ——
  // MCP 服务增删改与重载：下一次会话就会执行新服务的启动命令
  '/api/hermes/mcp',
  // 本仓的 MCP 配置面（平台政策 super-admin 档只看角色，回合凭证带管理员角色时能过）
  '/api/mcp-config',
  // ekko 侧的 MCP 服务面（含「测试连接」——它会执行被测服务的启动命令）
  '/api/ekko/mcp',
  // 技能导入、改写、启停：装进来的技能就是下一轮的指令与代码
  '/api/hermes/skills',
  '/api/ekko/skills',
  // 插件管理：上游已自行拒绝回合凭证，这里兜底
  '/api/hermes/plugins',
  // —— 档位、环境变量与运行时版本 ——
  // 档位的新建、删除、改名、导入、切换、重启运行时与网关；导出走的是 POST，一并拒绝
  // （导出包带档位环境变量）。按 POST 路由的写法判，不做语义区分。
  '/api/hermes/profiles',
  // 档位环境变量的写入与回滚：凭据与代理都落在这里
  '/api/userenv/profiles',
  // 运行时与网页服务的版本切换、下载、重启
  '/api/hermes/runtime-versions',
  // —— 账号与配对 ——
  // 改口令、改用户名、建管用户：回合凭证带着发起用户的角色，能改掉本人的口令。
  // 登录、刷新令牌这些公开路由不经过回合凭证分支，不受影响。
  '/api/auth',
  // 给配对中的应用发授权码：授权码换到的令牌在本轮运行结束后仍然有效
  '/api/app-connections/authorization-codes',
]

export const RUN_CREDENTIAL_FORBIDDEN_CODE = 'RUN_CREDENTIAL_FORBIDDEN_PATH'

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * 回合凭证对该请求是否属于被拒的管理写。被拒时返回清单里的前缀（小写原样），否则 null。
 * 纯函数，不读请求上下文。「前缀加斜杠」的规则同时覆盖了带尾斜杠的同一地址。
 */
export function runCredentialWriteDenied(method: string, path: string): string | null {
  if (!WRITE_METHODS.has(String(method ?? '').toUpperCase())) return null
  const target = String(path ?? '').toLowerCase()
  return RUN_CREDENTIAL_WRITE_DENY_PREFIXES.find((prefix) => target === prefix || target.startsWith(`${prefix}/`)) ?? null
}

/**
 * 鉴权中间件的接线点：命中被拒的管理写时写 403（统一失败体：ok 为假、一句话 error、code、命中的路径）
 * 并返回 true，调用方直接 return。调用前提是请求已按回合凭证认证通过（见文件头口径）。
 */
export function rejectRunCredentialWrite(ctx: Pick<Context, 'method' | 'path'>): boolean {
  const denied = runCredentialWriteDenied(ctx.method, ctx.path)
  if (!denied) return false
  fail(ctx as Context, 403, 'This run credential cannot modify Studio management configuration', {
    code: RUN_CREDENTIAL_FORBIDDEN_CODE,
    extra: { path: denied },
  })
  return true
}
