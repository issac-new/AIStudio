// 守门：回合凭证的写面默认拒绝判定（2026-12-27 吸收 L063 的接续，规格 2026-12-27-l063-pending-absorb-landing；
// 前一轮 Orca 调研 M14）。交互登录不受影响由 run-credential-middleware.test.ts 的对照组证明，这里只测纯函数。
// 坏样本：聊天运行里的 agent 经通用接口工具带回合凭证调 PUT /api/hermes/config 的 proxy 分支，把全局出网
// 代理改到自定地址并重启网关；或覆盖平台凭据、新增 MCP 服务、导入技能、改账号口令；或把地址写成混合大小写
// （/API/hermes/config）——路由对大小写不敏感；或按前缀匹配把 /api/studio/surfaces/request/actions 这类
// 同族的用户侧地址一并放开。前一轮的定向拒绝清单只封了已知写面，清单外的写面回合凭证仍继承角色。
import { describe, it, expect } from 'vitest'
import {
  RUN_CREDENTIAL_FORBIDDEN_CODE,
  RUN_CREDENTIAL_WRITE_ALLOW_PATHS,
  rejectRunCredentialWrite,
  runCredentialWriteAllowed,
} from '../run-credential-policy'

/** 放行清单的钉死副本：事实源多放一项、少放一项、换一种写法都在这里转红。 */
const EXPECTED_ALLOW_PATHS = [
  '/api/studio/clarifications/request',
  '/api/studio/task-plans/update',
  '/api/studio/session-tasks/list',
  '/api/studio/session-tasks/update',
  '/api/studio/surfaces/request',
  '/api/studio/surfaces/create',
  '/api/studio/surfaces/update',
  '/api/studio/surfaces/inspect',
  '/api/studio/surfaces/close',
  '/api/desktop/device-sessions',
  '/api/studio/desktop-browser/request',
]

/** 清单外的写请求：一律拒绝，不看路由是否存在、不看是不是前一轮核实过的管理写面。 */
const DENIED_WRITES: Array<[string, string]> = [
  // —— 前一轮核实过的管理写面：由定向清单改默认拒绝后仍全部被拒 ——
  ['PUT', '/api/hermes/config'],                        // proxy 分支写 .env 并重启网关
  ['PUT', '/api/hermes/config/credentials'],            // 覆盖平台密钥
  ['DELETE', '/api/hermes/config/credentials/openai'],
  ['POST', '/api/hermes/config/providers'],             // 供应商指到自定地址
  ['PUT', '/api/hermes/config/providers/default'],
  ['POST', '/api/hermes/config/providers/default/editor/test'],
  ['PUT', '/api/hermes/config/fallback-providers'],
  ['PUT', '/api/hermes/config/model'],
  ['POST', '/api/hermes/mcp/servers'],                  // 新增 MCP 服务＝下一次会话执行其启动命令
  ['PATCH', '/api/hermes/mcp/servers/default'],
  ['DELETE', '/api/hermes/mcp/servers/default'],
  ['POST', '/api/hermes/mcp/reload'],
  ['POST', '/api/mcp-config'],                          // 平台政策只看角色
  ['PUT', '/api/hermes/skills/external-dirs'],
  ['POST', '/api/hermes/skills/import'],
  ['DELETE', '/api/hermes/skills/coding-agents/foo'],
  ['POST', '/api/hermes/plugins/example/install'],
  ['PUT', '/api/hermes/model-context'],                 // 模型上下文配置
  ['PUT', '/api/hermes/model-context/openai/gpt-5'],
  ['POST', '/api/studio/models/api-keys'],               // 模型接口密钥签发
  ['DELETE', '/api/studio/models/api-keys/17'],
  ['PUT', '/api/social-messages/credentials/telegram'],  // 社交平台凭据
  ['DELETE', '/api/social-messages/credentials/discord'],
  ['POST', '/api/social-messages/weixin/credentials'],
  ['PUT', '/api/studio/tts/settings/active'],            // 语音供应商设置（含密钥）
  ['PUT', '/api/studio/stt/settings/openai'],
  ['DELETE', '/api/studio/tts/settings/openai/secret/apiKey'],
  ['PUT', '/api/ide/engine-models'],                     // 引擎模型写穿
  ['POST', '/api/ekko/mcp/servers'],                     // ekko 侧 MCP 服务面
  ['PATCH', '/api/ekko/mcp/servers/default'],
  ['POST', '/api/ekko/mcp/servers/default/test'],        // 「测试连接」会执行启动命令
  ['PUT', '/api/ekko/skills/external-directories'],
  ['PUT', '/api/ekko/skills/foo/toggle'],
  ['POST', '/api/hermes/profiles'],                      // 档位管理
  ['DELETE', '/api/hermes/profiles/default'],
  ['POST', '/api/hermes/profiles/default/rename'],
  ['PUT', '/api/hermes/profiles/active'],
  ['POST', '/api/hermes/profiles/import'],
  ['POST', '/api/hermes/profiles/default/restart'],
  ['POST', '/api/hermes/profiles/default/gateway/restart'],
  ['POST', '/api/hermes/profiles/default/export'],       // POST 形式的导出：包里带档位环境变量
  ['PUT', '/api/userenv/profiles/default/env'],          // 档位环境变量写入与回滚
  ['POST', '/api/userenv/profiles/default/env/rollback'],
  ['POST', '/api/hermes/runtime-versions/restart-webui'],
  ['POST', '/api/hermes/runtime-versions/runtime/download'],
  ['POST', '/api/auth/change-password'],                 // 账号
  ['POST', '/api/auth/users'],
  ['DELETE', '/api/auth/users/9'],
  ['POST', '/api/app-connections/authorization-codes/lan'],  // 配对授权码
  ['POST', '/api/app-connections/authorization-codes/cloud'],
  // —— 前一轮清单之外、当时回合凭证能写的地址：现在一并被拒 ——
  ['POST', '/api/studio/chat-run/start'],               // 起一轮运行
  ['POST', '/api/studio/chat-run/runs'],                // 接口桥起运行（ekko_studio_use_chat_run）
  ['PUT', '/api/hermes/config-models'],
  ['POST', '/api/hermes/configurator'],
  ['POST', '/api/mcp-configurations'],
  ['DELETE', '/api/studio/sessions/s1'],                // ekko_studio_use_session_delete
  ['POST', '/api/studio/sessions/s1/rename'],            // ekko_studio_use_session_rename
  ['POST', '/api/studio/mobile-location/request'],       // 手机端请求
  ['POST', '/api/studio/mobile-calendar/request'],
  ['POST', '/api/studio/mobile-health/request'],
  ['POST', '/api/studio/workflows'],                    // 工作流定义的增删改
  ['PATCH', '/api/studio/workflows/w1'],
  ['DELETE', '/api/studio/workflows/w1'],
  ['POST', '/api/studio/workflows/w1/run'],
  ['POST', '/api/studio/plugins/p1/invoke'],             // 插件工具：地址带动态段，清单表达不了，未放行
  ['POST', '/api/studio/plugins/install'],               // 旧式令牌下上游的管理闸不拦，更不能放
  ['PATCH', '/api/studio/plugins/p1'],
  ['POST', '/api/studio/surfaces/srf:s1:card/actions'],   // 用户提交并触发新一轮的同意通道
  ['PUT', '/api/studio/surfaces/srf:s1:card/state'],
  ['POST', '/api/studio/surfaces/request/actions'],       // 前缀匹配会误放的同族地址
  ['PUT', '/api/studio/surfaces/close/state'],
  ['POST', '/api/ide/worktree/create'],                   // 本仓自有写路由同样默认拒绝
  ['POST', '/api/graph/runs'],
  ['POST', '/api/does-not-exist'],                        // 默认拒绝不看路由在不在
]

const READS: Array<[string, string]> = [
  ['GET', '/api/hermes/config'],
  ['GET', '/api/hermes/config/credentials'],
  ['HEAD', '/api/hermes/mcp/servers'],
  ['GET', '/api/auth/users'],
  ['GET', '/api/studio/surfaces/srf:s1:card/actions'],
  ['GET', '/api/studio/sessions'],
  ['OPTIONS', '/api/hermes/config'],
  ['GET', '/api/does-not-exist'],
]

describe('回合凭证的写面默认拒绝判定', () => {
  it('清单就是这十一项，顺序也与事实源一致', () => {
    expect(RUN_CREDENTIAL_WRITE_ALLOW_PATHS).toEqual(EXPECTED_ALLOW_PATHS)
  })

  it('清单自身没有重复项、都是 /api/ 下的整条小写地址、不带尾斜杠、不含通配符与路径参数', () => {
    const list = RUN_CREDENTIAL_WRITE_ALLOW_PATHS
    expect(list.length).toBeGreaterThan(0)
    expect(new Set(list).size).toBe(list.length)
    for (const path of list) {
      expect(path.startsWith('/api/'), path).toBe(true)
      expect(path.endsWith('/'), path).toBe(false)
      // 判定按小写比较：清单里若有大写项，永远匹配不上（静默失效）
      expect(path, path).toBe(path.toLowerCase())
      expect(path.trim(), path).toBe(path)
      // 通配符、路径参数、百分号编码都会让一条清单项覆盖多条路由，与「整条路径相等」的口径不符
      expect(/[*?+()[\]{}:$!%]/.test(path), path).toBe(false)
      expect(path.includes('//'), path).toBe(false)
    }
  })

  it('清单内的地址：四种写方法都放行；小写方法名同样算写方法并放行', () => {
    for (const path of RUN_CREDENTIAL_WRITE_ALLOW_PATHS) {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        expect(runCredentialWriteAllowed(method, path), `${method} ${path}`).toBe(true)
      }
      expect(runCredentialWriteAllowed('post', path), path).toBe(true)
    }
  })

  it('放行只认原样精确相等：清单内地址的大小写与尾斜杠变体一律拒绝（路由不敏感，上游的本轮归属检查却按原样比较）', () => {
    // 坏样本（修之前）：变体被放行，却不算上游的本轮交互地址，请求体里的 context_id 不再被核对
    for (const path of RUN_CREDENTIAL_WRITE_ALLOW_PATHS) {
      expect(runCredentialWriteAllowed('POST', `${path}/`), path).toBe(false)
      expect(runCredentialWriteAllowed('POST', path.toUpperCase()), path).toBe(false)
      expect(runCredentialWriteAllowed('POST', `/API${path.slice(4)}/`), path).toBe(false)
    }
    // 读方法的变体照旧放行（读面不收紧）
    expect(runCredentialWriteAllowed('GET', '/API/STUDIO/CLARIFICATIONS/REQUEST/')).toBe(true)
  })

  it('清单外的写方法一律拒绝：前一轮的管理写面与当时清单之外的写面不再有区别', () => {
    for (const [method, path] of DENIED_WRITES) {
      expect(runCredentialWriteAllowed(method, path), `${method} ${path}`).toBe(false)
    }
    // 同一地址的小写方法名、尾斜杠与大小写变体同样拒绝
    expect(runCredentialWriteAllowed('put', '/api/hermes/config')).toBe(false)
    expect(runCredentialWriteAllowed('PUT', '/api/hermes/config/')).toBe(false)
    expect(runCredentialWriteAllowed('PATCH', '/api/mcp-config/')).toBe(false)
    expect(runCredentialWriteAllowed('PUT', '/API/HERMES/CONFIG')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/Api/Auth/change-password')).toBe(false)
    expect(runCredentialWriteAllowed('PATCH', '/api/UserEnv/Profiles/default/env')).toBe(false)
    expect(runCredentialWriteAllowed('DELETE', '/API/STUDIO/SESSIONS/S1')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/API/STUDIO/SURFACES/SRF:S1:CARD/ACTIONS')).toBe(false)
  })

  it('清单边缘不会被前缀、子路径或相近写法带过去', () => {
    // 清单项加子路径是另一条地址
    for (const path of RUN_CREDENTIAL_WRITE_ALLOW_PATHS) {
      expect(runCredentialWriteAllowed('POST', `${path}/actions`), path).toBe(false)
    }
    // 只差一段、只差一个词、带查询串或编码斜杠的写法都不是清单项
    expect(runCredentialWriteAllowed('POST', '/api/studio/surfaces')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/api/studio/surfaces/catalog')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/api/studio/surfaces//request')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/api/studio/session-tasks')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/api/desktop/device-sessions/terminal_exec')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/api/studio/clarifications/request?x=1')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/api/studio/surfaces/request%2Factions')).toBe(false)
  })

  it('读方法不收紧：管理面、清单外地址与用户侧地址的 GET、HEAD、OPTIONS 照常放行', () => {
    for (const [method, path] of READS) {
      expect(runCredentialWriteAllowed(method, path), `${method} ${path}`).toBe(true)
    }
    for (const path of RUN_CREDENTIAL_WRITE_ALLOW_PATHS) {
      expect(runCredentialWriteAllowed('GET', path), path).toBe(true)
      expect(runCredentialWriteAllowed('HEAD', path), path).toBe(true)
    }
  })

  it('边界按拒绝处理：空路径、空方法、尾斜杠根路径与缺失字段的写请求不会漏过去', () => {
    expect(runCredentialWriteAllowed('POST', '')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '/')).toBe(false)
    expect(runCredentialWriteAllowed('POST', '//')).toBe(false)
    expect(runCredentialWriteAllowed('POST', 'api/studio/clarifications/request')).toBe(false)
    expect(runCredentialWriteAllowed('POST', undefined as unknown as string)).toBe(false)
    expect(runCredentialWriteAllowed('POST', null as unknown as string)).toBe(false)
    expect(rejectRunCredentialWrite({ method: 'POST', path: '' })).toBe(true)
  })

  it('接线点：被拒的写请求写 403 与固定错误码，带被拒的方法与原样路径，并返回 true', () => {
    // 错误码是对外契约（调用方按它匹配），字面量在这里钉死，不拿模块导出的常量自己比自己
    expect(RUN_CREDENTIAL_FORBIDDEN_CODE).toBe('RUN_CREDENTIAL_FORBIDDEN_PATH')
    const denied = { method: 'PUT', path: '/API/Hermes/Config', status: 200, body: 'unchanged' }
    expect(rejectRunCredentialWrite(denied)).toBe(true)
    expect(denied.status).toBe(403)
    // 统一失败体（lib/http 的 fail）：ok 为假、一句话 error、机器可读 code、被拒的方法与路径
    const body = denied.body as { ok: boolean; error: string; code: string; method: string; path: string }
    expect(body).toMatchObject({ code: RUN_CREDENTIAL_FORBIDDEN_CODE, method: 'PUT', path: '/API/Hermes/Config' })
    expect(body.ok).toBe(false)
    expect(body.error).toBe('This run credential cannot use write methods outside the allowed interaction endpoints')

    const unlisted = { method: 'post', path: '/Api/Studio/Chat-Run/Start', status: 200, body: 'unchanged' }
    expect(rejectRunCredentialWrite(unlisted)).toBe(true)
    expect(unlisted.status).toBe(403)
    expect(unlisted.body).toMatchObject({ code: RUN_CREDENTIAL_FORBIDDEN_CODE, method: 'POST', path: '/Api/Studio/Chat-Run/Start' })
  })

  it('接线点：读请求与清单内的写请求不改响应并返回 false', () => {
    const untouched: Array<[string, string]> = [
      ['GET', '/api/hermes/config'],
      ['HEAD', '/api/auth'],
      ...EXPECTED_ALLOW_PATHS.map((path): [string, string] => ['POST', path]),
    ]
    for (const [method, path] of untouched) {
      const ctx = { method, path, status: 200, body: 'unchanged' }
      expect(rejectRunCredentialWrite(ctx), `${method} ${path}`).toBe(false)
      expect(ctx, `${method} ${path}`).toEqual({ method, path, status: 200, body: 'unchanged' })
    }
  })
})
