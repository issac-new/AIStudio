// patch 664 语义守卫：startZcodeChatTurn 在 spawn 前把会话 CUA 闸门合并进
// run.launch.env。不启真进程——用注入的 host/spawn 桩捕获 env 快照。
// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'

const storeDir = mkdtempSync(join(tmpdir(), 'ide-cua-gate-'))
process.env.IDE_CUA_POLICY_FILE = join(storeDir, 'ide-cua.json')

const { setSessionCua, setSessionBroker } = await import('../policy')

// 上游根取法按仓规第 9 条：显式 OVERLAY_UPSTREAM_ROOT → 仓内 vendor/ → 旧兄弟 upstream/。
// 优先 vendor/ 是因为注入树的 custom 符号链指向本检出；共享 upstream 的 custom 可能
// 指向主检出，会读到另一份 policy 代码（2026-12-02 实测：gate 测试假红）。
const upstreamRoot = process.env.OVERLAY_UPSTREAM_ROOT?.trim()
  ? await import('node:path').then(m => m.resolve(process.env.OVERLAY_UPSTREAM_ROOT!.trim(), 'hermes-studio'))
  : (await import('node:path')).resolve(import.meta.dirname, '../../../../vendor/hermes-studio')
let startZcodeChatTurn: ((d: { name: string }, run: any, input: string, sys: string, host: any, images?: any[]) => void) | null = null
let patched = false
try {
  const mod = await import(/* @vite-ignore */ `${upstreamRoot}/packages/server/src/modules/coding-agents/services/zcode/chat-turn.ts`)
  startZcodeChatTurn = mod.startZcodeChatTurn
  const { readFileSync } = await import('node:fs')
  patched = readFileSync(`${upstreamRoot}/packages/server/src/modules/coding-agents/services/zcode/chat-turn.ts`, 'utf8').includes('overlay[cua-gate]')
} catch { startZcodeChatTurn = null }

interface Captured { env: NodeJS.ProcessEnv }

function fakeRun(sessionId: string) {
  return {
    launch: {
      agentPreset: undefined, agentSessionId: 'as', agentId: 'zcode', mode: 'scoped' as const,
      profile: 'p', provider: '', model: 'm', sessionId,
      command: 'node', args: ['zcode.cjs'], shellCommand: '', workspaceDir: '/tmp',
      approvalRequired: false,
    },
    exited: false, stoppedByUser: false, nativeResumeReady: false, printText: false,
  } as never
}

function captureHost(captured: Captured) {
  const child = new EventEmitter() as never as { stdout: EventEmitter; stdin: EventEmitter & { end: () => void }; stderr?: EventEmitter }
  ;(child as never as { stdout: EventEmitter }).stdout = new EventEmitter()
  ;(child as never as { stderr?: EventEmitter }).stderr = new EventEmitter()
  const stdin = new EventEmitter() as EventEmitter & { end: () => void }
  stdin.end = () => undefined
  ;(child as never as { stdin: EventEmitter & { end: () => void } }).stdin = stdin
  return {
    spawn: (_c: string, _a: string[], options: { env: NodeJS.ProcessEnv }) => {
      captured.env = options.env
      return child
    },
    isRunning: () => false, terminate: () => undefined, forceKill: () => undefined,
    processError: (e: unknown) => String(e), exitError: () => undefined,
    stderr: () => undefined, touch: () => undefined, response: () => undefined,
    completeAfterUsage: async () => undefined, complete: () => undefined, fail: () => undefined,
  } as never
}

describe.skipIf(!startZcodeChatTurn || !patched)('patch 664：zcode spawn 前合并 CUA 闸门 env', () => {
  beforeEach(() => {
    writeFileSync(process.env.IDE_CUA_POLICY_FILE!, JSON.stringify({ version: 1, sessions: {} }))
  })

  it('未开启会话 → spawn env 带 ZCODE_CUA_DISABLE=1（fail-closed）', async () => {
    const captured: Captured = {}
    startZcodeChatTurn({ name: 'ZCode' }, fakeRun('sess-closed'), 'hi', '', captureHost(captured))
    expect(captured.env?.ZCODE_CUA_DISABLE).toBe('1')
  })

  it('开启+broker 凭据对 → 注入 socket+authority；无凭据开启=fail-closed', async () => {
    setSessionCua('sess-open', true)
    let captured: Captured = {}
    startZcodeChatTurn({ name: 'ZCode' }, fakeRun('sess-open'), 'hi', '', captureHost(captured))
    expect(captured.env?.ZCODE_CUA_DISABLE).toBe('1') // 无凭据对：仍 fail-closed
    setSessionBroker('sess-open', { socket: '/tmp/cua.sock', authority: 'node-backend' })
    captured = {}
    startZcodeChatTurn({ name: 'ZCode' }, fakeRun('sess-open'), 'hi', '', captureHost(captured))
    expect(captured.env?.ZCODE_CUA_PERMISSION_BROKER_SOCKET).toBe('/tmp/cua.sock')
    expect(captured.env?.ZCODE_CUA_PLUGIN_AUTHORITY).toBe('node-backend')
    expect(captured.env?.ZCODE_CUA_DISABLE).toBeUndefined()
    setSessionBroker('sess-open', null)
  })
})
