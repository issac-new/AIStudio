// simharness/tests/run-gates-failure-output.test.ts
// 守门：run-gates.sh 在 vitest 返回非 0 时必须把完整输出打印出来（N39-18，2026-12-09）。
// 背景：原写法 `_vt_out="$(…)"; _vt_rc=$?` 在 set -e 下 vitest 一返回非 0，赋值语句本身判
// 失败，脚本在 printf 之前当场退出——2026-12-08 三次推送被 sim-gates 拦下后无法按输出尾部
// 定位失败用例的直接原因。同文件覆盖 N39-20 的结构断言：入口 unset 清单必须含配置类
// GIT_* 变量（推送命令行的 -c 会经 GIT_CONFIG_PARAMETERS 改写夹具的本地路径远端）。
import { describe, it, expect, afterAll } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, rmSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const HERE = join(__dirname, '..')
const RUN_GATES_SRC = join(HERE, 'tests', 'run-gates.sh')
const made: string[] = []

function makeSandbox(vitestScript: string): string {
  const root = mkdtempSync(join(tmpdir(), 'run-gates-failout-'))
  made.push(root)
  // run-gates.sh 以自身位置定位 HERE（<tmp>/tests/run-gates.sh → HERE=<tmp>）
  mkdirSync(join(root, 'tests'), { recursive: true })
  mkdirSync(join(root, 'mux', 'tests'), { recursive: true })
  mkdirSync(join(root, 'node_modules', '.bin'), { recursive: true })
  copyFileSync(RUN_GATES_SRC, join(root, 'tests', 'run-gates.sh'))
  chmodSync(join(root, 'tests', 'run-gates.sh'), 0o755)
  // shell 守门段：两个静音桩，保证流程走到 vitest 段
  for (const rel of ['mux/tests/zz-silent.test.sh', 'tests/zz-silent.test.sh']) {
    const p = join(root, rel)
    writeFileSync(p, '#!/bin/bash\nexit 0\n')
    chmodSync(p, 0o755)
  }
  const vit = join(root, 'node_modules', '.bin', 'vitest')
  writeFileSync(vit, vitestScript)
  chmodSync(vit, 0o755)
  return root
}

// 失败桩：输出带 "FAIL " 行（命中重跑判据的排除条件→不重跑），退出码 1。
const FAILING_VITEST = '#!/bin/sh\necho " RUN  v3.2.7"\necho " FAIL  tests/foo.test.ts > 钉锚三态 > 钉成" >&2\necho " Test Files  1 failed (1)" >&2\necho "      Tests  1 failed (1)" >&2\nexit 1\n'

afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true })
})

describe('run-gates.sh 失败输出可见性与入口环境清理', () => {
  it('vitest 返回非 0 时完整输出照常打印，退出码透传（N39-18）', () => {
    const root = makeSandbox(FAILING_VITEST)
    // 清 GIT_*：run-gates.sh 自身会 unset，这里一并清避免钩子环境下夹具偏航
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) {
      if (!k.startsWith('GIT_') && k !== 'NODE_OPTIONS') env[k] = v
    }
    const r = spawnSync('bash', [join(root, 'tests', 'run-gates.sh')], { encoding: 'utf8', env })
    expect(r.status).toBe(1)
    // 修复前：输出被吞，stdout 里没有失败行；修复后：vitest 桩的完整输出在场
    expect(r.stdout).toContain('FAIL')
    expect(r.stdout).toContain('tests/foo.test.ts')
    expect(r.stdout).toContain('Test Files')
  })

  it('vitest 全过时退出码 0（防修复误伤正路）', () => {
    const okScript = '#!/bin/sh\necho " Test Files  30 passed (30)"\necho "      Tests  379 passed (379)"\nexit 0\n'
    const root = makeSandbox(okScript)
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) {
      if (!k.startsWith('GIT_') && k !== 'NODE_OPTIONS') env[k] = v
    }
    const r = spawnSync('bash', [join(root, 'tests', 'run-gates.sh')], { encoding: 'utf8', env })
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('379 passed')
  })

  it('入口 unset 清单含配置类 GIT_* 变量与 KEY_n 动态清理（N39-20）', () => {
    const src = readFileSync(RUN_GATES_SRC, 'utf8')
    for (const name of ['GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG_NOSYSTEM']) {
      expect(src).toContain(name)
    }
    // KEY_n 是编号变量，数量不定——必须有 env 扫描的动态清理语句
    expect(src).toMatch(/GIT_CONFIG_KEY_\[0-9/)
    expect(src).toMatch(/unset \$\{_?unset_keys\}|unset \$_unset_keys/)
  })

  it('带 GIT_CONFIG_PARAMETERS 进入入口后，夹具环境里已无该变量（行为级）', () => {
    const okScript = [
      '#!/bin/sh',
      'if [ -n "${GIT_CONFIG_PARAMETERS:-}" ]; then echo "LEAKED: $GIT_CONFIG_PARAMETERS"; exit 1; fi',
      'echo " Test Files  1 passed (1)"',
      'exit 0',
      '',
    ].join('\n')
    const root = makeSandbox(okScript)
    const env: Record<string, string> = { ...process.env, GIT_CONFIG_PARAMETERS: "'url.https://github.com/.insteadOf'=''" }
    delete (env as Record<string, string | undefined>).NODE_OPTIONS
    const r = spawnSync('bash', [join(root, 'tests', 'run-gates.sh')], { encoding: 'utf8', env })
    // 修复前：CONFIG_PARAMETERS 原样进 vitest 桩 → LEAKED → 退出码 1
    expect(r.status).toBe(0)
    expect(r.stdout).not.toContain('LEAKED')
  })
})
