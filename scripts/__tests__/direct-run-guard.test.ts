// 直跑判定守门（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 9）。
// scripts/ 下的脚本靠 process.argv[1] 判断「是否被直接执行」。调用方给的路径可以经过符号
// 链接目录，与 import.meta.url 的真实路径不等——各脚本自写的比较（此前有六种写法）在这种
// 形态下恒假：主函数不执行、退出码 0、零输出。本仓检出路径含符号链接，探针实证过静默空跑。
// 判定收敛到 scripts/lib/cli-contract.mjs 的 isDirectRun（两侧都取真实路径再比）。
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')
const SCRIPTS = join(ROOT, 'scripts')
const LIB_REL = 'lib/cli-contract.mjs'

function listScripts(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') listScripts(full, out)
    } else if (entry.name.endsWith('.mjs')) {
      out.push(full)
    }
  }
  return out
}

function run(script: string, args: string[]): { code: number; stdout: string } {
  try {
    const stdout = execFileSync('node', [script, ...args], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return { code: 0, stdout }
  } catch (e) {
    const err = e as { status?: number; stdout?: string }
    return { code: err.status ?? 1, stdout: err.stdout ?? '' }
  }
}

describe('脚本直跑判定', () => {
  it('每个引用启动参数路径的脚本都经 isDirectRun 判定，不再自写路径比较', () => {
    const offenders: string[] = []
    for (const file of listScripts(SCRIPTS)) {
      if (file.endsWith(LIB_REL)) continue
      const src = readFileSync(file, 'utf8')
      if (!src.includes('process.argv[1]')) continue
      if (!/isDirectRun\(import\.meta\.url\)/.test(src)) offenders.push(relative(ROOT, file))
    }
    expect(offenders).toEqual([])
  })

  it('isDirectRun 是函数：任何脚本都不得把它当布尔值直接写进条件，必须调用', () => {
    // 2026-12-09 实录：inject.mjs 与 zcode-engine.mjs 原用同名布尔常量，收敛时删了常量、
    // 导入了同名函数却没改使用点——函数对象恒为真，任何脚本一导入 inject.mjs 就执行注入主流程，
    // 注入的部署预检再拉起部署脚本、部署脚本又导入 inject.mjs，形成进程递归（十分钟上千个进程）。
    const offenders: string[] = []
    for (const file of listScripts(SCRIPTS)) {
      if (file.endsWith(LIB_REL)) continue
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (!/\bisDirectRun\b/.test(line)) return
        if (/^\s*import\b/.test(line) || /^\s*(\/\/|\/\*|\*)/.test(line)) return
        if (/\bisDirectRun\b/.test(line.replace(/\bisDirectRun\s*\(/g, ''))) offenders.push(`${relative(ROOT, file)}:${i + 1}`)
      })
    }
    expect(offenders).toEqual([])
  })

  it('共享实现落在既有命令行契约库里：两侧都取真实路径（不新增脚本文件，机制预算不增项）', () => {
    const lib = readFileSync(join(SCRIPTS, LIB_REL), 'utf8')
    expect(lib).toContain('export function isDirectRun(moduleUrl)')
    expect(lib).toContain('realpathSync(invoked) === realpathSync(fileURLToPath(moduleUrl))')
  })

  it('经符号链接目录调用与真实路径调用等价：输出一致、退出码一致且非空', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'direct-run-'))
    try {
      const alias = join(tmp, 'checkout')
      symlinkSync(ROOT, alias, 'dir')
      const direct = run(join(ROOT, 'scripts/governance-lint.mjs'), ['--budget'])
      const viaAlias = run(join(alias, 'scripts/governance-lint.mjs'), ['--budget'])
      // 真实路径调用出了汇总行＝主流程确实执行；经符号链接调用须逐字相同、退出码相同
      expect(direct.stdout).toContain('governance-lint:')
      expect(viaAlias.code).toBe(direct.code)
      expect(viaAlias.stdout).toBe(direct.stdout)
    } finally {
      // 先单独摘掉指向仓根的符号链接，再清临时目录——不让递归删除接触这条链接
      try { unlinkSync(alias) } catch { /* 链接未建成 */}
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
