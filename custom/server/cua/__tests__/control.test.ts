// @vitest-environment node
// 控制态账本守门：默认、接管/交还、审计、损坏 fail-closed、允许清单。
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'cua-control-'))
process.env.IDE_CUA_CONTROL_FILE = join(dir, 'control.json')
process.env.IDE_CUA_CONTROL_AUDIT = join(dir, 'control.jsonl')

const {
  getControl, isHumanControl, takeOver, release,
  isMethodAllowedDuringHuman, OBSERVE_METHODS, SAFE_METHODS,
  ControlStateUnreadableError,
} = await import('../control')

const stateFile = process.env.IDE_CUA_CONTROL_FILE!
const auditFile = process.env.IDE_CUA_CONTROL_AUDIT!

function writeState(sessions: Record<string, unknown> = {}): void {
  writeFileSync(stateFile, JSON.stringify({ version: 1, sessions }))
}

function auditLines(): Array<Record<string, unknown>> {
  return readFileSync(auditFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
}

beforeEach(() => {
  writeState()
  writeFileSync(auditFile, '')
})

describe('control state', () => {
  it('文件缺失/会话缺失 → agent 默认', () => {
    expect(getControl('s1')).toMatchObject({ owner: 'agent' })
    expect(isHumanControl('s1')).toBe(false)
  })

  it('takeover → human，写审计；重复 takeover 幂等', () => {
    const first = takeOver('s1', 'alice', 'captcha')
    expect(first.entry).toMatchObject({ owner: 'human', actor: 'alice', reason: 'captcha' })
    expect(first.already).toBe(false)
    expect(isHumanControl('s1')).toBe(true)
    const second = takeOver('s1', 'bob', 'again')
    expect(second.already).toBe(true)
    expect(getControl('s1').actor).toBe('alice')
    expect(auditLines()).toHaveLength(1)
    expect(auditLines()[0]).toMatchObject({ sessionId: 's1', from: 'agent', to: 'human', actor: 'alice' })
  })

  it('release → agent，写审计', () => {
    takeOver('s1', 'alice')
    const r = release('s1', 'alice', 'done')
    expect(r.entry.owner).toBe('agent')
    expect(isHumanControl('s1')).toBe(false)
    expect(auditLines()).toHaveLength(2)
  })

  it('控制态损坏 → fail-closed 按 human；takeover 抛类型错误', () => {
    writeFileSync(stateFile, '{broken')
    expect(isHumanControl('s1')).toBe(true)
    expect(getControl('s1')).toMatchObject({ owner: 'human', unreadable: true })
    expect(() => takeOver('s1', 'alice')).toThrow(ControlStateUnreadableError)
  })

  it('允许清单：观察/无害放行，输入/未知/隐私拒绝', () => {
    for (const m of OBSERVE_METHODS) expect(isMethodAllowedDuringHuman(m)).toBe(true)
    for (const m of SAFE_METHODS) expect(isMethodAllowedDuringHuman(m)).toBe(true)
    for (const m of ['left_click', 'type_text', 'read_clipboard', 'set_display', 'future_method']) {
      expect(isMethodAllowedDuringHuman(m)).toBe(false)
    }
  })
})
