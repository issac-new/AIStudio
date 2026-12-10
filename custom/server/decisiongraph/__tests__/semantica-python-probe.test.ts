// P185-③ 断链修复守门（2026-12-11 复盘批）：semantica 探测链必须命中 venv.py311
// （2026-10-12 起 semantica 唯一宿主；旧实现只探 hermes-agent/venv，agent v1.0.0 换血后恒空，
// 决策图谱断流两周无人发现）。变异探针：把探测链退回单路径旧实现后，本文件必红。
// 根基座兜底（probeBaseHomes 含 ~/.hermes）与 kgStatus reasonCode 白名单、一次性 WARN（P174）同文件覆盖。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let home: string
let empty: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'sem-probe-'))
  empty = mkdtempSync(join(tmpdir(), 'sem-empty-'))
})
afterEach(() => {
  rmSync(home, { recursive: true, force: true })
  rmSync(empty, { recursive: true, force: true })
  vi.restoreAllMocks()
})

/** 每次拿全新模块实例（warnedPythonMissing 等模块态互不串扰），并把探测基座钉到临时目录。 */
async function freshClient(bases: string[]) {
  vi.resetModules()
  const mod = await import('../../decisiongraph/semantica-client')
  mod.setProbeBasesForTests(bases)
  return mod
}

describe('semanticaPythonIn 探测链（P185-③ 断链修复）', () => {
  it('venv.py311 在位 → 命中该解释器（2026-10-12 起的宿主布局）', async () => {
    const py = join(home, 'hermes-agent', 'venv.py311', 'bin', 'python')
    mkdirSync(join(home, 'hermes-agent', 'venv.py311', 'bin'), { recursive: true })
    writeFileSync(py, '#!/bin/sh\n')
    const { semanticaPythonIn } = await freshClient([home])
    expect(semanticaPythonIn([home])).toBe(py)
  })

  it('旧布局树内 venv 在位 → 兼容位仍命中', async () => {
    const py = join(home, 'hermes-agent', 'venv', 'bin', 'python')
    mkdirSync(join(home, 'hermes-agent', 'venv', 'bin'), { recursive: true })
    writeFileSync(py, '#!/bin/sh\n')
    const { semanticaPythonIn } = await freshClient([home])
    expect(semanticaPythonIn([home])).toBe(py)
  })

  it('独立 clone 布局（mcp-installs/.venv）→ 命中（P185-① 正解位）', async () => {
    const py = join(home, 'mcp-installs', 'semantica', '.venv', 'bin', 'python')
    mkdirSync(join(home, 'mcp-installs', 'semantica', '.venv', 'bin'), { recursive: true })
    writeFileSync(py, '#!/bin/sh\n')
    const { semanticaPythonIn } = await freshClient([home])
    expect(semanticaPythonIn([home])).toBe(py)
  })

  it('多基座按序回退：第一基座全空时第二基座命中（profile→根 兜底形态）', async () => {
    const py = join(home, 'hermes-agent', 'venv.py311', 'bin', 'python')
    mkdirSync(join(home, 'hermes-agent', 'venv.py311', 'bin'), { recursive: true })
    writeFileSync(py, '#!/bin/sh\n')
    const { semanticaPythonIn } = await freshClient([empty, home])
    expect(semanticaPythonIn([empty, home])).toBe(py)
  })

  it('probeBaseHomes：HERMES_HOME 指向 profile 时含根 ~/.hermes 兜底且去重', async () => {
    process.env.HERMES_HOME = home
    const { probeBaseHomes } = await freshClient([home])
    const bases = probeBaseHomes()
    expect(bases[0]).toBe(home)
    expect(bases).toContain(join(require('node:os').homedir(), '.hermes'))
    expect(new Set(bases).size).toBe(bases.length)
    delete process.env.HERMES_HOME
    // 缺省态：唯一基座即根 home
    expect(probeBaseHomes()).toEqual([join(require('node:os').homedir(), '.hermes')])
  })
})

describe('semanticaPython 可见降级（P174）与逃生门', () => {
  it('探测链全空 → null 且一次性 WARN（不许静默——2026-10-12 断流两周无人发现的教训）', async () => {
    const { semanticaPython } = await freshClient([empty])
    const warns: string[] = []
    const spy = vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { warns.push(a.join(' ')) })
    expect(semanticaPython()).toBeNull()
    expect(semanticaPython()).toBeNull() // 第二次探测不再重复告警
    expect(warns).toHaveLength(1)
    expect(warns[0]).toContain('决策图谱降级为 fail-soft no-op')
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('SEMANTICA_PYTHON 指向不存在路径 → null 且告警点名 env 逃生门', async () => {
    const saved = process.env.SEMANTICA_PYTHON
    process.env.SEMANTICA_PYTHON = join(home, 'no-such-python')
    const { semanticaPython } = await freshClient([home])
    const warns: string[] = []
    vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { warns.push(a.join(' ')) })
    expect(semanticaPython()).toBeNull()
    expect(warns[0]).toContain('SEMANTICA_PYTHON')
    if (saved === undefined) delete process.env.SEMANTICA_PYTHON
    else process.env.SEMANTICA_PYTHON = saved
  })
})

describe('kgStatus 证据三态与 reason 白名单（P174）', () => {
  it('python 缺席 → not_collected / bridge_python_missing', async () => {
    const { kgStatus, isBridgeReason } = await freshClient([empty])
    const s = await kgStatus()
    expect(s.available).toBe(false)
    expect(s.python).toBe(false)
    expect(s.evidenceStatus).toBe('not_collected')
    expect(s.reasonCode).toBe('bridge_python_missing')
    // 白名单闭集：合法机器码认、自由文本拒（变异探针）
    for (const code of ['ok', 'bridge_python_missing', 'bridge_unavailable', 'kg_absent']) {
      expect(isBridgeReason(code)).toBe(true)
    }
    for (const bad of ['missing', 'unavailable', '', null]) expect(isBridgeReason(bad)).toBe(false)
  })
})
