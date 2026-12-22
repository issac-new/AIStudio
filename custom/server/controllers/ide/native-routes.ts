/**
 * IDE 原生中间件路由（404 缺陷修复，2026-09-28 实弹验收轮）。
 *
 * 背景：custom 新增的**非 GET** koa-router 路由在真进程 404（指纹日志证模块加载+
 * 路由注册均执行；独立文件化亦复现——疑 ts-node FILES 对 custom 新文件编译时序）。
 * 修复：绕开 koa-router 注册路径，在 bootstrap 层用**原生 koa 中间件**（app.use
 * 直挂）匹配方法+路径——koa 洋葱层与 router 无关，不经过该失效面。
 *
 * 覆盖两个端点（逻辑与 controller 同源复用纯函数）：
 *   PUT  /api/ide/engine-models     独立模型配置写穿入口
 *   POST /api/ide/video-frames      视频抽帧入口
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import type { Context, Next } from 'koa'
import { writeThroughToEngine } from './engine-models'
import { remoteList, remoteStatus, type RemoteDeps } from './remote-workspace'
// 电脑操作接通轮：engine-bridge 静态导入（模块无副作用，连接按需发起）——
// 动态 import 在 vitest 下不进 mock 注册表（实测握手超时真连引擎），kanban
// 先例（column-automation.test.ts）静态导入+vi.mock 才拦得住。
import { connectZCodeEngine } from '../../zcode/engine-bridge'
// 编程工具启动 + zcode CLI 会话兼容展示（2026-10-19 用户需求批）：
// 逻辑与纯函数全部在 devtools.ts（依赖可注入），此处只挂原生中间件分支。
import { handleCliSessions, handleDevtoolsLaunch, handleDevtoolsList } from './devtools'
// 本机 zcode 用量账本与全链路追踪（2026-10-21 dsh-context 数据面吸收轮）：
// 只读消费 ~/.zcode/cli/db 三张用量表，逻辑全在 zcode-usage.ts，此处只挂分支。
import { handleUsageContext, handleUsageRounds, handleUsageSessions, handleUsageSummary, handleUsageTools, matchZcodeUsageRoute } from './zcode-usage'
import { atomicWriteJson } from '../../lib/fs-store'
import { underHermes } from '../../lib/paths'
import { loadUpstreamModule } from '../../lib/upstream'
import { fail, ok } from '../../lib/http'
import { cuaBrokerHost, cuaBrokerHostFor } from '../../cua/broker'
import { ControlStateUnreadableError, getControl, release, takeOver } from '../../cua/control'
import { cuaAvailability, isSessionCuaEnabled, readPolicy, sessionBroker, setSessionBroker, setSessionCua } from '../../cua/policy'
import { captureFrame, readDisplay, readPermissions, recentActions } from '../../cua/scene'
import { requireAuthenticatedActor } from '../../approval-inbox/human-gate'
import { handleSessionEffects } from '../../sessioneffects/controller'

interface EngineModelEntry { modelId: string; reasoningLevels?: string[] }
interface EngineProviderEntry { providerId: string; baseURL: string; apiKeyEnv?: string; models: EngineModelEntry[] }
interface EngineModelConfig { providers: EngineProviderEntry[]; defaultModel: { providerId: string; modelId: string } | null }

/** 原生 koa 中间件：精确匹配方法+路径（非匹配直接 next 放行）。 */
export function ideNativeRoutes(): (ctx: Context, next: Next) => Promise<void> {
  return async (ctx: Context, next: Next): Promise<void> => {
    const path = String(ctx.path ?? '')
    const method = String(ctx.method ?? '').toUpperCase()

    if (method === 'PUT' && path === '/api/ide/engine-models') {
      await handleEngineModelsPut(ctx)
      return
    }
    if (method === 'POST' && path === '/api/ide/video-frames') {
      await handleVideoFrames(ctx)
      return
    }
    if (method === 'GET' && path === '/api/ide/devtools') {
      handleDevtoolsList(ctx)
      return
    }
    if (method === 'GET' && path === '/api/ide/zcode-cli/sessions') {
      handleCliSessions(ctx)
      return
    }
    if (method === 'POST' && path === '/api/ide/devtools/launch') {
      await handleDevtoolsLaunch(ctx)
      return
    }
    // ── 本机 zcode 用量账本（只读 ~/.zcode/cli/db 用量表）──
    {
      const route = matchZcodeUsageRoute(method, path)
      if (route) {
        if (route.kind === 'summary') handleUsageSummary(ctx)
        else if (route.kind === 'sessions') handleUsageSessions(ctx)
        else if (route.kind === 'rounds') handleUsageRounds(ctx, route.sessionId)
        else if (route.kind === 'context') handleUsageContext(ctx, route.sessionId)
        else handleUsageTools(ctx, route.sessionId)
        return
      }
    }
    // ── R2：semantica 知识库状态（hermes agent 层配置，非 studio MCP 层）──
    if (method === 'GET' && path === '/api/ide/semantica-status') {
      await handleSemanticaStatus(ctx)
      return
    }
    // ── 遗留清单 L6：缓存 miss 归因（cc-switch.db 只读聚合）──
    if (method === 'GET' && path === '/api/ide/cache-attribution') {
      await handleCacheAttribution(ctx)
      return
    }
    // ── P5 编辑时间轴回放（Replay Theater，2026-10-04 九源轮）──
    if (method === 'GET' && /^\/api\/ide\/replay\/[^/]+$/.test(path)) {
      await handleReplayGet(ctx, decodeURIComponent(path.slice('/api/ide/replay/'.length)))
      return
    }
    // ── B7：自定义斜杠命令（zcode CommandsSection 对照）──
    if (method === 'GET' && path === '/api/ide/slash-commands') {
      await handleSlashCommandsGet(ctx)
      return
    }
    if (method === 'POST' && path === '/api/ide/slash-commands/save') {
      await handleSlashCommandsSave(ctx)
      return
    }
    // ── G6 远程工作区诊断（复用 Hermes FileProvider；只读）──
    if (method === 'GET' && path === '/api/ide/remote/status') {
      await handleRemoteStatus(ctx)
      return
    }
    if (method === 'GET' && path === '/api/ide/remote/list') {
      await handleRemoteList(ctx)
      return
    }
    // ── G7 zcode 插件目录（只读清单）──
    if (method === 'GET' && path === '/api/ide/plugins/zcode') {
      await handleZcodePlugins(ctx)
      return
    }
    // ── 电脑操作（2026-10-18 接通轮）：zcode 引擎插件真接线，状态/切换均以引擎为
    //    单一事实源（listPlugins/setPluginEnabled，插件启停热更新运行态）。──
    if (method === 'GET' && path === '/api/ide/computer-use') {
      await handleComputerUseGet(ctx)
      return
    }
    if (method === 'PUT' && path === '/api/ide/computer-use') {
      await handleComputerUsePut(ctx)
      return
    }
    // ── Cua 完整回路：会话级电脑操作闸（查/写，fail-closed 默认）──
    if (method === 'GET' && path === '/api/ide/cua/status') {
      await handleCuaStatus(ctx)
      return
    }
    if (method === 'GET' && /^\/api\/ide\/cua\/session\/[^/]+$/.test(path)) {
      await handleCuaSessionGet(ctx, decodeURIComponent(path.slice('/api/ide/cua/session/'.length)))
      return
    }
    if (method === 'PUT' && /^\/api\/ide\/cua\/session\/[^/]+$/.test(path)) {
      await handleCuaSessionPut(ctx, decodeURIComponent(path.slice('/api/ide/cua/session/'.length)))
      return
    }
    // ── CUA 现场/接管（批一）：scene 只读现场；takeover/release 真写控制权 ──
    const cuaSceneMatch = path.match(/^\/api\/ide\/cua\/session\/([^/]+)\/(scene|takeover|release)$/)
    if (cuaSceneMatch) {
      const id = decodeURIComponent(cuaSceneMatch[1]!)
      const action = cuaSceneMatch[2]
      if (method === 'GET' && action === 'scene') { await handleCuaSceneGet(ctx, id); return }
      if (method === 'POST' && action === 'takeover') { await handleCuaTakeover(ctx, id); return }
      if (method === 'POST' && action === 'release') { await handleCuaRelease(ctx, id); return }
    }
    // ── 效果摘要（批三）：git 改动/进程树/端点/打开文件/风险线索，只读采样 ──
    const effectsMatch = path.match(/^\/api\/ide\/session\/([^/]+)\/effects$/)
    if (method === 'GET' && effectsMatch) {
      await handleSessionEffects(ctx, decodeURIComponent(effectsMatch[1]!))
      return
    }
    await next()
  }
}

// ── 电脑操作（computer-use 引擎插件）：ZCode 桌面同款语义——插件启停=user 级
// 全局态（pluginManagementService 头注：事实源在 zcode-cli 进程，读写 ~/.zcode
// 插件目录并热更新运行态）；会话忙时引擎拒绝切换，如实透出。插件 id 锚=
// upstream/zcode packages/shared/src/mcp.ts:10。
const CUA_PLUGIN_ID = 'computer-use@zcode-plugins-official'

interface ComputerUseState {
  ok: boolean
  supported: boolean
  enabled: boolean
  pluginId: string
  detail?: string
}

async function readComputerUseState(workspacePath: string): Promise<ComputerUseState> {
  try {
    const bridge = await connectZCodeEngine(process.env.ZCODE_HOME ?? process.env.HOME ?? '~')
    try {
      const result = await bridge.agent.listPlugins({ workspacePath }) as { plugins?: Array<{ id: string; enabled: boolean }> }
      const plugin = (result.plugins ?? []).find(p => p.id === CUA_PLUGIN_ID)
      return { ok: true, supported: !!plugin, enabled: plugin?.enabled === true, pluginId: CUA_PLUGIN_ID }
    } finally {
      bridge.close()
    }
  } catch (e) {
    return { ok: false, supported: false, enabled: false, pluginId: CUA_PLUGIN_ID, detail: e instanceof Error ? e.message.slice(0, 200) : String(e) }
  }
}

async function handleComputerUseGet(ctx: Context): Promise<void> {
  const ws = String((ctx.query as Record<string, unknown>)?.workspacePath ?? '/tmp')
  ctx.body = await readComputerUseState(ws)
}

async function handleComputerUsePut(ctx: Context): Promise<void> {
  const body = (ctx.request as { body?: Record<string, unknown> }).body ?? {}
  const enabled = body.enabled === true
  const workspacePath = typeof body.workspacePath === 'string' && body.workspacePath.trim() ? body.workspacePath : '/tmp'
  try {
    const bridge = await connectZCodeEngine(process.env.ZCODE_HOME ?? process.env.HOME ?? '~')
    try {
      // scope:user=ZCode 同款全局态；引擎忙时（运行中会话工具集不可变）会拒绝——如实透出
      await bridge.agent.setPluginEnabled({ workspacePath, pluginId: CUA_PLUGIN_ID, enabled, scope: 'user' })
    } finally {
      bridge.close()
    }
    // 回读引擎真值作为应答（不 echo 请求值——写失败/被引擎改判都能照实返回）
    ctx.body = await readComputerUseState(workspacePath)
  } catch (e) {
    const detail = e instanceof Error ? e.message.slice(0, 200) : String(e)
    fail(ctx, 503, detail, {
      extra: { supported: false, enabled: false, pluginId: CUA_PLUGIN_ID, detail },
    })
  }
}

// B7 存储：runtime/ide-slash-commands.json（原子写；SLASH_COMMAND_STORE 守门注入）。
function slashCommandStorePath(): string {
  return process.env.SLASH_COMMAND_STORE?.trim()
    ? resolve(process.env.SLASH_COMMAND_STORE)
    // 层级勘误（2026-09-29 隔离走查实录）：controllers/ide 到 overlay 根需 4 级——
    // 3 级指向 custom/（无 runtime/，写盘 ENOENT 被错误链吞成 404；同根因即历史
    // 「PUT /api/ide/engine-models 真进程 404 学理未解」悬案病灶）。
    : resolve(__dirname, '../../../../runtime/ide-slash-commands.json')
}

async function handleReplayGet(ctx: Context, sessionId: string): Promise<void> {
  const { listTurnSnapshots, buildReplayTimeline } = await import('../../filehistory/replay-theater')
  try {
    if (!sessionId.trim()) { fail(ctx, 400, 'sessionId 必填', { extra: { detail: 'sessionId 必填' } }); return }
    ctx.body = { ok: true, ...buildReplayTimeline(sessionId, listTurnSnapshots(sessionId)) }
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e)
    fail(ctx, 500, detail, { extra: { detail } })
  }
}

async function handleSlashCommandsGet(ctx: Context): Promise<void> {
  // P11：GET 合并内置命令（/skill-draft 等内置在前；同名用户版本优先）
  const { normalizeSlashCommands } = await import('../../slashcmd/slash-commands')
  const { mergeBuiltins } = await import('../../slashcmd/builtins')
  let userCommands: ReturnType<typeof normalizeSlashCommands> = []
  const store = slashCommandStorePath()
  if (existsSync(store)) {
    try {
      const raw = JSON.parse(readFileSync(store, 'utf8')) as { commands?: unknown }
      userCommands = normalizeSlashCommands(raw.commands)
    } catch { /* 存储坏档按空表处理（既有行为） */ }
  }
  ctx.body = { ok: true, commands: mergeBuiltins(userCommands) }
}

async function handleSlashCommandsSave(ctx: Context): Promise<void> {
  const { validateSlashCommands, normalizeSlashCommands } = await import('../../slashcmd/slash-commands')
  const { stripBuiltins } = await import('../../slashcmd/builtins')
  const body = (ctx.request as { body?: Record<string, unknown> }).body ?? {}
  // P11：先剥内置条目（面板回传全量表时内置项不落用户存储）
  const commands = normalizeSlashCommands(stripBuiltins(Array.isArray(body.commands) ? body.commands : []))
  const problems = validateSlashCommands(commands)
  if (problems.length) {
    fail(ctx, 400, 'slash 命令校验失败', { problems })
    return
  }
  const store = slashCommandStorePath()
  // pid+时间戳限定 tmp（对齐 handleEngineModelsPut）：dev 与打包版双进程并发保存时固定名互相截断
  atomicWriteJson(store, { commands })
  ctx.body = { ok: true, commands }
}

async function handleEngineModelsPut(ctx: Context): Promise<void> {
  // 动态引用 controller 模块的校验纯函数（同源单一事实源）。
  const { validateEngineModelConfig } = await import('../../enginemodels/engine-model-config')
  const body = (ctx.request as { body?: Partial<EngineModelConfig> }).body ?? {}
  const config: EngineModelConfig = {
    providers: Array.isArray(body.providers) ? body.providers! : [],
    defaultModel: body.defaultModel ?? null,
  }
  const validation = validateEngineModelConfig(config)
  if (!validation.ok) {
    fail(ctx, 400, '引擎模型配置不合法', { problems: validation.problems })
    return
  }
  // overlay 独立存储（物理路径锚=本文件 overlay 侧——与 controller 同型）。
  const store = resolve(__dirname, '../../../../runtime/ide-engine-models.json')
  atomicWriteJson(store, config)
  // 层 2 写穿 ~/.zcode/v2/config.json（ide-engine: 前缀隔离）——复用 engine-models
  // 的 writeThroughToEngine（此前本地手抄副本已现漂移面，单一事实源收敛）。
  const passthrough = writeThroughToEngine(config)
  ctx.body = { ok: true, config, enginePassthrough: passthrough }
}

async function handleVideoFrames(ctx: Context): Promise<void> {
  const body = (ctx.request as { body?: Record<string, unknown> }).body ?? {}
  const videoPath = String(body.videoPath ?? '')
  const frames = Number(body.frames ?? 8)
  const widthPx = Number(body.widthPx ?? 1280)
  if (!videoPath || !Number.isFinite(frames) || frames <= 0 || frames > 32) {
    fail(ctx, 400, 'videoPath 必填；frames 1-32', { extra: { detail: 'videoPath 必填；frames 1-32' } })
    return
  }
  if (!existsSync(videoPath)) {
    fail(ctx, 404, '视频文件不存在', { extra: { detail: '视频文件不存在' } })
    return
  }
  try {
    const { extractFramesBase64 } = await import('../../videoref/frame-extract')
    const out = await extractFramesBase64(videoPath, { frames, widthPx })
    ctx.body = { ok: true, count: out.length, frames: out }
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 300) : String(err)
    fail(ctx, 422, detail, { extra: { detail } })
  }
}

// ── 缓存 miss 归因（L6，cc 语义）：cc-switch.db 只读（proxy_request_logs，
// 28 万行真实缓存字段——cache_read/creation_tokens）；聚合窗口近 200 条请求的
// 命中率+按 (model) 断档归因（模型切换=缓存跨模型不共享）+建议。
async function handleCacheAttribution(ctx: Context): Promise<void> {
  const { DatabaseSync } = await import('node:sqlite')
  const { join } = await import('path')
  const { homedir } = await import('os')
  const dbPath = join(homedir(), '.cc-switch', 'cc-switch.db')
  let db: import('node:sqlite').DatabaseSync | null = null
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const rows = db.prepare(
      'SELECT model, input_tokens, cache_read_tokens, cache_creation_tokens FROM proxy_request_logs ORDER BY created_at DESC LIMIT 200',
    ).all() as Array<{ model: string; input_tokens: number; cache_read_tokens: number; cache_creation_tokens: number }>
    db.close(); db = null
    const { attributeCacheMiss } = await import('../../cacheattr/cache-attribution')
    let input = 0, cacheRead = 0, cacheCreate = 0
    const models = new Set<string>()
    for (const r of rows) {
      input += Number(r.input_tokens ?? 0)
      cacheRead += Number(r.cache_read_tokens ?? 0)
      cacheCreate += Number(r.cache_creation_tokens ?? 0)
      models.add(String(r.model ?? ''))
    }
    const denom = input + cacheRead || 1
    const hitRate = cacheRead / denom
    // 归因启发式：窗口内多模型混用=model-switched；余 unknown（上下文差异面在引擎侧）。
    const causes = models.size > 1 ? ['model-switched' as const] : ['unknown' as const]
    const attribution = attributeCacheMiss({ hitRate, causes })
    ctx.body = {
      ok: true,
      window: rows.length,
      hitRate: Math.round(hitRate * 1000) / 10,
      cacheReadTokens: cacheRead,
      cacheCreationTokens: cacheCreate,
      inputTokens: input,
      models: [...models].slice(0, 6),
      attribution,
    }
  } catch (err) {
    try { db?.close() } catch { /* 已闭 */ }
    const detail = err instanceof Error ? err.message.slice(0, 200) : String(err)
    fail(ctx, 503, detail, { extra: { detail } })
  }
}

// ── semantica 状态（R2）：配置于 ~/.hermes/config.yaml mcp_servers.semantica——
// 装载在 agent 会话启动时（studio MCP 面板列的是另一层，判不到它）。
async function handleSemanticaStatus(ctx: Context): Promise<void> {
  const { readFileSync } = await import('fs')
  try {
    const cfg = readFileSync(underHermes('config.yaml'), 'utf8')
    const configured = /mcp_servers:[\s\S]*?\n\s{2,}semantica:/.test(cfg)
    const kgPath = cfg.match(/SEMANTICA_KG_PATH:\s*(\S+)/)?.[1] ?? null
    // venv 布局平台差异：win32 是 Scripts\（含 python.exe），POSIX 是 lib/——固定探测 lib 在 Windows 恒 false
    const venvOk = existsSync(underHermes('hermes-agent', 'venv', process.platform === 'win32' ? 'Scripts' : 'lib'))
    ctx.body = { ok: true, configured, kgPath, venvOk, note: configured ? '工具在 agent 会话启动时装载（15 只知识工具）' : '未配置（hermes mcp install semantica）' }
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 200) : String(err)
    fail(ctx, 503, detail, { extra: { detail } })
  }
}

// ── G6 远程工作区：复用 Hermes FileProvider（local|docker|ssh|singularity）。
// 上游模块走 lib/upstream 的统一加载器：字面量供构建期打包，开发态按解析序取当前检出的
// vendor。2026-12-23 复盘批变更 6 之前是两处裸 require——干净检出上开发态必抛找不到模块，
// 被调用方的 catch 吞成 backend_error。惰性装载：单测/未配置环境下不加载 file-provider 的重依赖。
function remoteProfile(ctx: Context): string | undefined {
  const q = ctx.query?.profile
  return typeof q === 'string' && q.trim() ? q.trim() : undefined
}

function realRemoteDeps(): RemoteDeps {
  const fp = loadUpstreamModule(
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    () => require('../../../../../upstream/hermes-studio/packages/server/src/modules/studio/services/files/file-provider') as {
      getTerminalConfig: RemoteDeps['getTerminalConfig']
      createFileProvider: (p?: string) => Promise<{
        listDir: (d: string) => Promise<Array<{ name: string; path: string; isDir: boolean; size: number }>>
      }>
    },
    'hermes-studio', 'packages/server/src/modules/studio/services/files/file-provider',
  )
  const pc = loadUpstreamModule(
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    () => require('../../../../../upstream/hermes-studio/packages/server/src/modules/studio/public/profile-config') as {
      getActiveProfileDir: () => string
      getProfileDir: (p: string) => string
    },
    'hermes-studio', 'packages/server/src/modules/studio/public/profile-config',
  )
  return {
    getTerminalConfig: (p) => fp.getTerminalConfig(p),
    createProvider: (p) => fp.createFileProvider(p),
    profileHome: (p) => (p ? pc.getProfileDir(p) : pc.getActiveProfileDir()),
  }
}

async function handleRemoteStatus(ctx: Context): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  try {
    ctx.body = await remoteStatus(realRemoteDeps(), remoteProfile(ctx))
  } catch (err) {
    ctx.status = 200
    ctx.body = {
      ok: false, profile: remoteProfile(ctx) ?? null, backend: 'unknown', cwd: null,
      docker: { image: false, container: false }, ssh: { host: false, user: false, key: false, port: null },
      probe: { ok: false, ms: 0, code: 'backend_error', detail: err instanceof Error ? err.message.slice(0, 200) : String(err) },
    }
  }
}

async function handleRemoteList(ctx: Context): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  const raw = ctx.query?.path
  const path = typeof raw === 'string' && raw.trim() ? raw.trim() : null
  try {
    ctx.body = await remoteList(realRemoteDeps(), { profile: remoteProfile(ctx), path })
  } catch (err) {
    ctx.status = 200
    ctx.body = {
      ok: false, backend: 'unknown', path: path ?? '', entries: [], truncated: false,
      code: 'backend_error', detail: err instanceof Error ? err.message.slice(0, 200) : String(err),
    }
  }
}

// ── G7 zcode 插件目录（只读）：列已知插件根的子目录 + manifest 名称/版本。──
async function handleZcodePlugins(ctx: Context): Promise<void> {
  const { readdirSync, statSync } = await import('fs')
  const { homedir } = await import('os')
  const zcodeHome = process.env.ZCODE_HOME?.trim() || join(homedir(), '.zcode')
  const roots = [join(zcodeHome, 'v2', 'plugins'), join(zcodeHome, 'plugins')]
  const plugins: Array<{ name: string; version: string | null; root: string; path: string }> = []
  for (const root of roots) {
    if (!existsSync(root)) continue
    let names: string[] = []
    try { names = readdirSync(root) } catch { continue }
    for (const name of names.slice(0, 200)) {
      const dir = join(root, name)
      try { if (!statSync(dir).isDirectory()) continue } catch { continue }
      let version: string | null = null
      for (const manifest of ['plugin.json', 'package.json']) {
        try {
          const parsed = JSON.parse(readFileSync(join(dir, manifest), 'utf8')) as { version?: string }
          if (parsed?.version) { version = String(parsed.version); break }
        } catch { /* manifest 缺席是常态 */ }
      }
      plugins.push({ name, version, root, path: dir })
    }
  }
  ctx.body = { ok: true, zcodeHome, roots, count: plugins.length, plugins }
}

// ── Cua 完整回路（2026-10-18）：会话级电脑操作闸。策略=custom/cua/policy；
// fail-closed 默认（未开启的 zcode 会话 spawn 时带 ZCODE_CUA_DISABLE=1，patch 664）。
async function handleCuaStatus(ctx: Context): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  const availability = cuaAvailability()
  const policy = readPolicy()
  const legacy = policy.broker ?? null
  const sessionIds = Object.keys(policy.brokers)
  let brokerHealthy = false
  let brokerDetail = 'not started'
  if (sessionIds.length > 0) {
    const h = await cuaBrokerHostFor(sessionIds[0]!).health()
    brokerHealthy = h.ok
    brokerDetail = h.ok ? 'ok' : (h.detail ?? 'unhealthy')
  } else if (legacy) {
    try {
      const h = await cuaBrokerHost().health()
      brokerHealthy = h.ok
      brokerDetail = h.ok ? 'ok' : (h.detail ?? 'unhealthy')
    } catch (e) {
      brokerDetail = e instanceof Error ? e.message : String(e)
    }
  }
  ctx.body = {
    ok: true,
    ...availability,
    broker: legacy ? { authority: legacy.authority, healthy: brokerHealthy, detail: brokerDetail } : null,
    sessionsWithBroker: sessionIds.length,
    note: availability.available
      ? '官方 computer-use 插件已 seed；开启会话时自动拉起该会话的 broker（Node 后端，003/006 协议对齐）'
      : '插件缓存未 seed：跑一次 zcode plugins list（或桌面端装一次插件）后可用',
  }
}

async function handleCuaSessionGet(ctx: Context, sessionId: string): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  ctx.body = {
    ok: true,
    sessionId,
    enabled: isSessionCuaEnabled(sessionId),
    brokerReady: Boolean(sessionBroker(sessionId)),
  }
}

async function handleCuaSessionPut(ctx: Context, sessionId: string): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  const body = ctx.request.body as { enabled?: unknown } | undefined
  if (typeof body?.enabled !== 'boolean') {
    fail(ctx, 400, 'enabled (boolean) is required', { extra: { detail: 'enabled (boolean) is required' } })
    return
  }
  let brokerError: string | undefined
  if (body.enabled) {
    // 开启即拉起本会话 broker 并把凭据对写入策略文件（chat-turn 补丁 664 同步读取注入）
    try {
      const t = await cuaBrokerHostFor(sessionId).start()
      setSessionBroker(sessionId, { socket: t.socket, authority: t.authority })
    } catch (e) {
      brokerError = e instanceof Error ? e.message : String(e)
    }
  } else {
    try {
      await cuaBrokerHostFor(sessionId).stop()
    } catch { /* 停止失败不阻断关闭；env 注入已关闭 */ }
    setSessionBroker(sessionId, null)
  }
  const enabled = setSessionCua(sessionId, body.enabled && !brokerError)
  ctx.body = { ok: true, sessionId, enabled, ...(brokerError ? { brokerError } : {}) }
}

async function handleCuaSceneGet(ctx: Context, sessionId: string): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  const wantFrame = String((ctx.query as Record<string, unknown>)?.frame ?? '1') !== '0'
  const socket = sessionBroker(sessionId)?.socket ?? null
  if (!isSessionCuaEnabled(sessionId)) {
    ok(ctx, {
      sessionId, available: false, reason: 'cua-disabled', actions: [],
      control: getControl(sessionId), permissions: null, display: null,
      notes: ['先开启本会话的电脑操作'],
    })
    return
  }
  const [frame, permissions, display] = await Promise.all([
    wantFrame ? captureFrame(sessionId, { socket }) : Promise.resolve(null),
    readPermissions(sessionId, { socket }),
    readDisplay(sessionId, { socket }),
  ])
  ok(ctx, {
    sessionId,
    available: frame?.available ?? false,
    ...(frame?.available ? {
      frame: {
        dataUrl: frame.dataUrl, bytes: frame.bytes, capturedAt: frame.capturedAt,
        cached: frame.cached === true,
      },
    } : {}),
    ...(frame?.reason ? { reason: frame.reason } : (!wantFrame ? { reason: 'frame-not-requested' } : {})),
    actions: recentActions(sessionId, 20),
    control: getControl(sessionId),
    permissions,
    display,
    notes: [
      '全屏截图，可能包含 AIStudio 自身窗口',
      '动作点是最近动作位置，不是实时系统光标',
    ],
  })
}

async function handleCuaTakeover(ctx: Context, sessionId: string): Promise<void> {
  await handleCuaControlChange(ctx, sessionId, 'takeover')
}

async function handleCuaRelease(ctx: Context, sessionId: string): Promise<void> {
  await handleCuaControlChange(ctx, sessionId, 'release')
}

async function handleCuaControlChange(
  ctx: Context,
  sessionId: string,
  kind: 'takeover' | 'release',
): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  if (!isSessionCuaEnabled(sessionId)) {
    fail(ctx, 409, 'CUA 未开启，不能接管或交还', { code: 'cua-disabled' })
    return
  }
  let actor: { username: string }
  try {
    actor = requireAuthenticatedActor(ctx)
  } catch (e) {
    fail(ctx, 401, e instanceof Error ? e.message : String(e), { code: 'authenticated_actor_required' })
    return
  }
  const body = (ctx.request.body ?? {}) as { reason?: unknown }
  const reason = typeof body.reason === 'string' && body.reason.trim()
    ? body.reason.trim().slice(0, 200)
    : (kind === 'takeover' ? 'manual takeover' : 'hand back')
  try {
    const result = kind === 'takeover'
      ? takeOver(sessionId, actor.username, reason)
      : release(sessionId, actor.username, reason)
    ok(ctx, {
      sessionId,
      control: result.entry,
      already: result.already,
      ...(result.warning ? { warnings: [result.warning] } : {}),
    })
  } catch (e) {
    if (e instanceof ControlStateUnreadableError) {
      fail(ctx, 409, '控制态不可读，已保持阻断', { code: 'control-state-unreadable' })
      return
    }
    fail(ctx, 500, e instanceof Error ? e.message : String(e), { code: 'control-transition-failed' })
  }
}
