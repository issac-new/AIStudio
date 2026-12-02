// custom/server/cua/broker.ts（AIStudio 仓）
// AIStudio 自有 CUA broker 宿主：每个会话一个 socket，共享 Node 后端
// （mac=JXA+screencapture），用代理后端在方法调用前做控制权硬判定。
// 不再使用 createProductCuaHelperHost 单例——它只给一个 socket，无法按会话区分。
import { existsSync } from 'fs'
import { cuaModulePath } from './source'
import { isHumanControl, isMethodAllowedDuringHuman, OBSERVE_METHODS, SAFE_METHODS } from './control'
import { loadBrokerCall, normalizePoint, recordAction } from './scene'

export interface CuaBrokerTransport { socket: string; authority: string; pid: number | null }

export interface CuaBrokerHandle {
  readonly transport: CuaBrokerTransport | null
  start(): Promise<CuaBrokerTransport>
  stop(): Promise<void>
  health(): Promise<{ ok: boolean; detail?: string }>
}

export type CuaBackend = Record<string, (params?: Record<string, unknown>) => Promise<unknown>>

interface BrokerServerHandle { socketPath: string; stop(): Promise<void> }
interface BrokerServerModule {
  startBrokerServer(opts: { socketPath: string; backend: CuaBackend }): Promise<BrokerServerHandle>
}
interface NodeBackendModule { createNodeAutomationBackend(): CuaBackend }
interface BrokerClientModule {
  mintBrokerSocketPath(): string
  callBrokerMethod: (args: { socketPath: string; method: string; params?: Record<string, unknown>; timeoutMs?: number }) => Promise<unknown>
}

interface SessionHost { socket: string; authority: string; stop(): Promise<void> }

const hosts = new Map<string, SessionHost>()
const starting = new Map<string, Promise<CuaBrokerTransport>>()
const handles = new Map<string, CuaBrokerHandle>()
let modules: Promise<{
  startBrokerServer: BrokerServerModule['startBrokerServer']
  createNodeAutomationBackend: NodeBackendModule['createNodeAutomationBackend']
  mintBrokerSocketPath: BrokerClientModule['mintBrokerSocketPath']
}> | null = null

async function loadModules(): Promise<{
  startBrokerServer: BrokerServerModule['startBrokerServer']
  createNodeAutomationBackend: NodeBackendModule['createNodeAutomationBackend']
  mintBrokerSocketPath: BrokerClientModule['mintBrokerSocketPath']
}> {
  if (modules) return modules
  modules = (async () => {
    for (const name of ['broker-server.js', 'node-backend.js', 'broker.js']) {
      if (!existsSync(cuaModulePath(name))) {
        throw Object.assign(new Error(`${name} 不存在（${cuaModulePath(name)}）——vendor/upstream 未注入 overlay 补丁`), { code: 'source_missing' })
      }
    }
    const server = await import(/* @vite-ignore */ cuaModulePath('broker-server.js')) as BrokerServerModule
    const backend = await import(/* @vite-ignore */ cuaModulePath('node-backend.js')) as NodeBackendModule
    const client = await import(/* @vite-ignore */ cuaModulePath('broker.js')) as BrokerClientModule
    return {
      startBrokerServer: server.startBrokerServer,
      createNodeAutomationBackend: backend.createNodeAutomationBackend,
      mintBrokerSocketPath: client.mintBrokerSocketPath,
    }
  })()
  modules.catch(() => { modules = null })
  return modules
}

/** 代理后端：人工接管时拦截输入；只记录有副作用的动作，不记录观察调用。 */
export function guardBackend(sessionId: string, backend: CuaBackend): CuaBackend {
  return new Proxy(backend, {
    get(target, prop, receiver) {
      if (typeof prop !== 'string') return Reflect.get(target, prop, receiver)
      const original = Reflect.get(target, prop, receiver)
      if (typeof original !== 'function') return original
      return async (params?: Record<string, unknown>) => {
        const at = Date.now()
        const point = normalizePoint(prop, params)
        const tracked = !OBSERVE_METHODS.has(prop) && !SAFE_METHODS.has(prop)
        if (!isMethodAllowedDuringHuman(prop) && isHumanControl(sessionId)) {
          if (tracked) recordAction(sessionId, { at, method: prop, ...point, ok: false, reason: 'human-control' })
          const error = new Error(`human control: ${prop} blocked`) as Error & { code?: string }
          error.code = 'not_authorized'
          throw error
        }
        try {
          const result = await original.call(target, params)
          if (tracked) recordAction(sessionId, { at, method: prop, ...point, ok: true })
          return result
        } catch (e) {
          if (tracked) recordAction(sessionId, { at, method: prop, ...point, ok: false, reason: e instanceof Error ? e.message : String(e) })
          throw e
        }
      }
    },
  })
}

export function cuaBrokerHostFor(sessionId: string): CuaBrokerHandle {
  const id = String(sessionId || '').trim()
  const cached = handles.get(id)
  if (cached) return cached
  const handle: CuaBrokerHandle = {
    get transport() {
      const host = hosts.get(id)
      return host ? { socket: host.socket, authority: host.authority, pid: null } : null
    },
    async start() {
      const existing = hosts.get(id)
      if (existing) return { socket: existing.socket, authority: existing.authority, pid: null }
      const pending = starting.get(id)
      if (pending) return pending
      const p = (async () => {
        const mod = await loadModules()
        const socket = mod.mintBrokerSocketPath()
        const backend = guardBackend(id, mod.createNodeAutomationBackend())
        const server = await mod.startBrokerServer({ socketPath: socket, backend })
        hosts.set(id, { socket, authority: 'node-backend', stop: () => server.stop() })
        return { socket, authority: 'node-backend', pid: null }
      })()
      starting.set(id, p)
      try { return await p } finally { starting.delete(id) }
    },
    async stop() {
      const host = hosts.get(id)
      if (!host) return
      hosts.delete(id)
      await host.stop()
    },
    async health() {
      const host = hosts.get(id)
      if (!host) return { ok: false, detail: 'not started' }
      try {
        const call = await loadBrokerCall()
        await call({ socketPath: host.socket, method: 'health', timeoutMs: 5000 })
        return { ok: true }
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : String(e) }
      }
    },
  }
  handles.set(id, handle)
  return handle
}

/** 兼容入口：默认会话。旧调用方（status/测试）继续可用。 */
export function cuaBrokerHost(): CuaBrokerHandle {
  return cuaBrokerHostFor('__default__')
}
