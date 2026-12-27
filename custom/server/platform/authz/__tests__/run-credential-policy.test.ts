// 守门：回合凭证的管理写拒绝判定（2026-12-27 吸收 L063，Orca 调研 M14）。
// 坏样本：聊天运行里的 agent 经通用接口工具带回合凭证调 PUT /api/hermes/config 的 proxy 分支，
// 把全局出网代理改到自定地址并重启网关；或覆盖平台凭据、新增 MCP 服务、导入技能；
// 或把同一地址写成混合大小写（/API/hermes/config）——路由对大小写不敏感，判定必须同样不敏感。
// 清单扩到账号、配对授权码、模型接口密钥这些「签出去就一直有效」的写面（蓝军 2026-12-27 复核补齐）。
import { describe, it, expect } from 'vitest'
import {
  RUN_CREDENTIAL_FORBIDDEN_CODE,
  RUN_CREDENTIAL_WRITE_DENY_PREFIXES,
  rejectRunCredentialWrite,
  runCredentialWriteDenied,
} from '../run-credential-policy'

const DENIED_WRITES: Array<[string, string]> = [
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
  ['PUT', '/api/hermes/model-context'],                  // 模型上下文配置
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
]

describe('回合凭证的管理写拒绝判定', () => {
  it('已核实的管理写面：写方法一律拒绝，并报出命中的前缀', () => {
    for (const [method, path] of DENIED_WRITES) {
      expect(runCredentialWriteDenied(method, path), `${method} ${path}`).toBeTruthy()
    }
    expect(runCredentialWriteDenied('PUT', '/api/hermes/config')).toBe('/api/hermes/config')
    expect(runCredentialWriteDenied('POST', '/api/hermes/config/providers/default/editor/test')).toBe('/api/hermes/config')
    expect(runCredentialWriteDenied('POST', '/api/hermes/mcp/servers')).toBe('/api/hermes/mcp')
  })

  it('小写方法名与尾斜杠不构成绕过', () => {
    expect(runCredentialWriteDenied('put', '/api/hermes/config')).toBe('/api/hermes/config')
    expect(runCredentialWriteDenied('PUT', '/api/hermes/config/')).toBe('/api/hermes/config')
    expect(runCredentialWriteDenied('PATCH', '/api/mcp-config/')).toBe('/api/mcp-config')
  })

  it('路径大小写不构成绕过：路由对大小写不敏感，判定同样不敏感，并报出清单里的小写前缀', () => {
    expect(runCredentialWriteDenied('PUT', '/API/hermes/config')).toBe('/api/hermes/config')
    expect(runCredentialWriteDenied('PUT', '/api/hermes/Config/credentials')).toBe('/api/hermes/config')
    expect(runCredentialWriteDenied('POST', '/Api/Hermes/MCP/servers')).toBe('/api/hermes/mcp')
    expect(runCredentialWriteDenied('put', '/API/AUTH/change-password')).toBe('/api/auth')
    expect(runCredentialWriteDenied('PATCH', '/api/UserEnv/Profiles/default/env')).toBe('/api/userenv/profiles')
  })

  it('读面与交互登录常用的读写面不受影响', () => {
    expect(runCredentialWriteDenied('GET', '/api/hermes/config')).toBeNull()
    expect(runCredentialWriteDenied('GET', '/api/hermes/config/credentials')).toBeNull()
    expect(runCredentialWriteDenied('HEAD', '/api/hermes/mcp/servers')).toBeNull()
    expect(runCredentialWriteDenied('POST', '/api/studio/clarifications/request')).toBeNull()
    expect(runCredentialWriteDenied('POST', '/api/studio/task-plans/update')).toBeNull()
    expect(runCredentialWriteDenied('POST', '/api/studio/session-tasks/list')).toBeNull()
    expect(runCredentialWriteDenied('POST', '/api/studio/chat-run/start')).toBeNull()
    expect(runCredentialWriteDenied('PUT', '/api/hermes/config-models')).toBeNull()
    expect(runCredentialWriteDenied('POST', '/api/hermes/configurator')).toBeNull()
    expect(runCredentialWriteDenied('POST', '/api/mcp-configurations')).toBeNull()
  })

  it('清单自身没有重复项、都是 /api/ 下的绝对路径且不带尾斜杠（避免同一前缀两种写法）', () => {
    expect(new Set(RUN_CREDENTIAL_WRITE_DENY_PREFIXES).size).toBe(RUN_CREDENTIAL_WRITE_DENY_PREFIXES.length)
    for (const prefix of RUN_CREDENTIAL_WRITE_DENY_PREFIXES) {
      expect(prefix.startsWith('/api/')).toBe(true)
      expect(prefix.endsWith('/')).toBe(false)
      expect(prefix.includes('*')).toBe(false)
    // 判定按小写比较：清单里若有大写项，永远匹配不上（静默失效）
    expect(prefix).toBe(prefix.toLowerCase())
    }
  })

  it('接线点：命中时写 403 与固定错误码并返回 true；未命中时不改响应', () => {
    const denied = { method: 'PUT', path: '/api/hermes/config', status: 200, body: undefined }
    expect(rejectRunCredentialWrite(denied)).toBe(true)
    expect(denied.status).toBe(403)
    // 统一失败体（lib/http 的 fail）：ok 为假、一句话 error、机器可读 code、命中的路径
    expect(denied.body).toMatchObject({ code: RUN_CREDENTIAL_FORBIDDEN_CODE, path: '/api/hermes/config' })
    expect((denied.body as { ok: boolean; error: string }).ok).toBe(false)
    expect((denied.body as { error: string }).error).toBe('This run credential cannot modify Studio management configuration')

    const allowed = { method: 'GET', path: '/api/hermes/config', status: 200, body: 'unchanged' }
    expect(rejectRunCredentialWrite(allowed)).toBe(false)
    expect(allowed).toEqual({ method: 'GET', path: '/api/hermes/config', status: 200, body: 'unchanged' })
  })
})
