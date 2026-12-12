// 走查面「隔离 HOME 契约」守门（2026-12-11，v1.0.31 发版回归事故）。
// 事故：包装器把调用方环境原样传给写盘探针，探针又优先采用环境里的 HERMES_HOME——会话把它设成
// 真实档位时，种子被写进 ~/.hermes/profiles/<真实档位>/（多出一个空壳技能与一份 SOUL.md），
// 后端却按隔离目录解析，回滚演练全部 409。
// 三层断言：① 判界与取家目录两个纯函数；② 探针对隔离目录外的家目录拒跑（真起进程，看退出码与零写入）；
// ③ 包装器给后端与探针的三个 HOME 取同一来源，且在探针环境里盖掉透传的同名变量。
// 变异探针：去掉探针里的拒跑分支、或拿掉包装器探针环境里的 isolatedHomeEnv()，②③ 必红。
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedHermesHome, isInsideDir } from './governance-rsi-walkthrough-lib.mjs'

const PROBE = join(import.meta.dirname, 'governance-rsi-walkthrough.mjs')
const WRAPPER = join(import.meta.dirname, 'run-ide-smoke-face.mjs')

/** 起一次探针。环境只给必要项，调用方（可能是设了真实档位的会话）的环境不带入。 */
function runProbe(env: Record<string, string>) {
  return spawnSync('node', [PROBE], {
    encoding: 'utf8',
    timeout: 30_000,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env },
  })
}

describe('isInsideDir：按路径分量判界', () => {
  const base = '/tmp/iso'

  it('自身与其内的子孙算在内；外面的路径不算', () => {
    expect(isInsideDir(base, base)).toBe(true)
    expect(isInsideDir(base, '/tmp/iso/hermes')).toBe(true)
    expect(isInsideDir(base, '/tmp/iso/hermes/bin/python')).toBe(true)
    expect(isInsideDir(base, '/tmp/elsewhere')).toBe(false)
    expect(isInsideDir(base, '/tmp')).toBe(false)
  })

  it('同前缀的兄弟目录不算在内（字符串前缀判断会放过的形态）', () => {
    expect('/tmp/iso-profile'.startsWith(base)).toBe(true) // 这正是不能用的判法
    expect(isInsideDir(base, '/tmp/iso-profile')).toBe(false)
    expect(isInsideDir(base, '/tmp/isolated')).toBe(false)
  })

  it('用 .. 写出来的越界不算在内', () => {
    expect(isInsideDir(base, '/tmp/iso/../elsewhere')).toBe(false)
    expect(isInsideDir(base, '/tmp/iso/hermes/../../elsewhere')).toBe(false)
  })
})

describe('isolatedHermesHome：只认隔离目录', () => {
  const isolated = '/tmp/iso'

  it('环境没给 → 按包装器契约取 <隔离目录>/hermes', () => {
    expect(isolatedHermesHome(isolated, undefined)).toBe('/tmp/iso/hermes')
    expect(isolatedHermesHome(isolated, '')).toBe('/tmp/iso/hermes')
    expect(isolatedHermesHome(isolated, '   ')).toBe('/tmp/iso/hermes')
  })

  it('环境给了且在隔离目录内 → 用它', () => {
    expect(isolatedHermesHome(isolated, '/tmp/iso/hermes')).toBe('/tmp/iso/hermes')
    expect(isolatedHermesHome(isolated, ' /tmp/iso/hermes ')).toBe('/tmp/iso/hermes')
  })

  it('环境给了但在隔离目录外（事故形态：真实档位）→ null，调用方拒跑', () => {
    expect(isolatedHermesHome(isolated, '/Users/someone/.hermes/profiles/orchestrator')).toBeNull()
    expect(isolatedHermesHome(isolated, '/tmp/iso-profile')).toBeNull()
    expect(isolatedHermesHome(isolated, '~/iso/hermes')).toBeNull()
  })
})

describe('探针：隔离目录外的家目录一律拒跑，且拒跑先于任何写入', () => {
  it('环境 HERMES_HOME 指向别处 → 退出 2、点名两个目录、两边目录零写入', () => {
    const root = mkdtempSync(join(tmpdir(), 'walk-iso-'))
    const isolated = join(root, 'iso')
    const realHome = join(root, 'real-profile-home')
    mkdirSync(isolated)
    mkdirSync(realHome)
    const r = runProbe({ ISOLATED_HOME_DIR: isolated, HERMES_HOME: realHome })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('拒跑')
    expect(r.stderr).toContain(realHome)
    expect(r.stderr).toContain(isolated)
    expect(readdirSync(realHome)).toEqual([])
    expect(readdirSync(isolated)).toEqual([])
  })

  it('同前缀兄弟目录与 .. 写法同样拒跑', () => {
    const root = mkdtempSync(join(tmpdir(), 'walk-iso-'))
    const isolated = join(root, 'iso')
    mkdirSync(isolated)
    mkdirSync(join(root, 'iso-profile'))
    const sibling = runProbe({ ISOLATED_HOME_DIR: isolated, HERMES_HOME: join(root, 'iso-profile') })
    expect(sibling.status).toBe(2)
    const dotted = runProbe({ ISOLATED_HOME_DIR: isolated, HERMES_HOME: join(root, 'iso', '..', 'iso-profile') })
    expect(dotted.status).toBe(2)
    expect(readdirSync(join(root, 'iso-profile'))).toEqual([])
  })

  it('缺 ISOLATED_HOME_DIR 仍然退出 2（既有契约不变）', () => {
    const r = runProbe({ HERMES_HOME: '/tmp/iso/hermes' })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('缺 ISOLATED_HOME_DIR')
  })
})

describe('包装器：后端与探针的三个 HOME 取同一来源', () => {
  const wrapper = readFileSync(WRAPPER, 'utf8')

  /** 从源码取出 isolatedHomeEnv 的函数体直接执行——包装器是顶层脚本，不能导入。 */
  const isolatedHomeEnv = (() => {
    const m = /const isolatedHomeEnv = (\(\) => \{[\s\S]*?\n\})/.exec(wrapper)
    expect(m, '包装器缺 isolatedHomeEnv 定义').not.toBeNull()
    // 取源码执行是该断言的手段本身；执行的是仓内受版本控制的脚本片段。
    // eslint-disable-next-line no-new-func
    const fromSource = new Function('isolatedDbDir', 'OPTS', 'join', `return (${m![1]})()`) as (dir: string | null, opts: { isolated: boolean }, joinFn: typeof join) => Record<string, string>
    return (dir: string | null, opts: { isolated: boolean }) => fromSource(dir, opts, join)
  })()

  it('--isolated：web-ui 在隔离目录根，hermes 与 kanban 各占子目录', () => {
    expect(isolatedHomeEnv('/tmp/iso', { isolated: true })).toEqual({
      HERMES_WEB_UI_HOME: '/tmp/iso',
      HERMES_HOME: '/tmp/iso/hermes',
      HERMES_KANBAN_HOME: '/tmp/iso/kanban',
    })
  })

  it('非严格模式：三者同为隔离目录根；借用后端（无隔离目录）时不给任何 HOME', () => {
    expect(isolatedHomeEnv('/tmp/iso', { isolated: false })).toEqual({
      HERMES_WEB_UI_HOME: '/tmp/iso',
      HERMES_HOME: '/tmp/iso',
      HERMES_KANBAN_HOME: '/tmp/iso',
    })
    expect(isolatedHomeEnv(null, { isolated: true })).toEqual({})
  })

  it('同一函数既进后端 bootEnv，也进探针环境；在探针环境里排在透传环境之后、--probe-env 之前', () => {
    expect(wrapper.match(/\.\.\.isolatedHomeEnv\(\)/g)).toHaveLength(2)
    const probeEnv = /const child = spawn\('node', \[PROBE\][\s\S]*?stdio: 'inherit'/.exec(wrapper)?.[0] ?? ''
    const positions = ['...process.env', '...isolatedHomeEnv()', '...Object.fromEntries(OPTS.probeEnv)'].map((token) => probeEnv.indexOf(token))
    expect(positions.every((p) => p >= 0), '探针环境块缺三项之一').toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    const bootEnv = /bootEnv = \{[\s\S]*?\n {6}\}/.exec(wrapper)?.[0] ?? ''
    expect(bootEnv).toContain('...isolatedHomeEnv()')
  })
})
