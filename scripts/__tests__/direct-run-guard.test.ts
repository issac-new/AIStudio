// 直跑判定守门（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 9）。
// scripts/ 下的脚本靠 process.argv[1] 判断「是否被直接执行」。调用方给的路径可以经过符号
// 链接目录，与 import.meta.url 的真实路径不等——各脚本自写的比较（此前有六种写法）在这种
// 形态下恒假：主函数不执行、退出码 0、零输出。实测时本仓检出正是经符号链接目录访问的，探针实证过静默空跑。
// 判定收敛到 scripts/lib/cli-contract.mjs 的 isDirectRun（两侧都取真实路径再比）。
// 2026-12-11 补漏扫（规格 2026-12-11-api-contract-direct-run-guard）：批一收敛之后全树字面
// process.argv[1] 归零，只认字面量的那条规则对存量空转；scripts/api-contract.mjs 把 process.argv
// 转传进函数再取下标，守卫跳过了它。规则改为按「自写比较的形态」认。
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

/**
 * 自写直跑判定的形态：字面取启动参数路径；模块地址（直接，或经 fileURLToPath）参与相等、
 * 不等比较；pathToFileURL( 作用于 argv。按形态认而不按「读了启动参数」认——读 process.argv
 * 的脚本有 50 个，多数只解析选项。认不出完全不碰模块地址的写法（先把两边路径存进变量再比）。
 */
const HAND_WRITTEN_RUN_GUARD = new RegExp([
  /process\.argv\[1\]/.source,
  /import\.meta\.url\s*[!=]==/.source,
  /[!=]==\s*import\.meta\.url/.source,
  /fileURLToPath\(\s*import\.meta\.url\s*\)\s*[!=]==/.source,
  /[!=]==\s*fileURLToPath\(\s*import\.meta\.url\s*\)/.source,
  /pathToFileURL\(\s*(?:process\.)?argv/.source,
].join('|'))
const USES_SHARED_RUN_GUARD = /isDirectRun\(import\.meta\.url\)/

/** 一批脚本里自写直跑判定、又没调用 isDirectRun 的。入参是 [仓内相对路径, 源码]。 */
export function handWrittenRunGuards(sources: Array<[string, string]>): string[] {
  return sources
    .filter(([rel, src]) => !rel.endsWith(LIB_REL) && HAND_WRITTEN_RUN_GUARD.test(src) && !USES_SHARED_RUN_GUARD.test(src))
    .map(([rel]) => rel)
}

function run(script: string, args: string[]): { code: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync('node', [script, ...args], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { code: 0, stdout, stderr: '' }
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string }
    return { code: err.status ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' }
  }
}

describe('脚本直跑判定：源码规则', () => {
  it('自写直跑判定的脚本都经 isDirectRun 判定（含参数转传等间接写法），不再自写路径比较', () => {
    const sources = listScripts(SCRIPTS).map(
      (file) => [relative(ROOT, file).split('\\').join('/'), readFileSync(file, 'utf8')] as [string, string],
    )
    expect(handWrittenRunGuards(sources)).toEqual([])
  })

  it('识别样例：字面取下标、参数转传、fileURLToPath 两侧都算；只解析选项与已走 isDirectRun 的不算', () => {
    // [源码, 是否判违规]
    const cases: Array<[string, boolean]> = [
      ['if (process.argv[1] === fileURLToPath(import.meta.url)) main()', true],
      ['export function guard(u, argv) {\n  if (u === pathToFileURL(argv[1]).href) main(argv)\n}', true],
      ['if (fileURLToPath(import.meta.url) === argv[1]) main()', true],
      ['if (argv[1] === fileURLToPath(import.meta.url)) main()', true],
      // 模块地址直接参与比较的两个方向
      ['const invoked = new URL(`file://${argv[1]}`).href\nif (import.meta.url === invoked) main()', true],
      ['if (invoked === import.meta.url) main()', true],
      // 已知认不出：两边路径先存进变量再比（规格 2026-12-11-api-contract-direct-run-guard 决策 D2）
      ['const here = fileURLToPath(import.meta.url)\nif (here === argv[1]) main()', false],
      ['const args = process.argv.slice(2)', false],
      ['if (isDirectRun(import.meta.url)) main()', false],
      // 入口已走统一实现时，残留的比较不造成空跑（决策 D3）
      ["const same = import.meta.url === pathToFileURL(process.argv[1] ?? '').href\nif (isDirectRun(import.meta.url)) main()", false],
    ]
    const sources = cases.map(([src], i) => [`scripts/sample-${i}.mjs`, src] as [string, string])
    expect(handWrittenRunGuards(sources)).toEqual(
      sources.filter((_, i) => cases[i][1]).map(([rel]) => rel),
    )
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
})

describe('脚本直跑判定：行为', () => {
  // 每个脚本配一组没有副作用的参数：守卫测试里不能对带主流程的脚本随意执行。
  // 期望码缺省为 0；api-contract 不带参数只打印用法并退 2。
  const TABLE: ReadonlyArray<{ name: string; args: string[]; marker: string; code?: number }> = [
    { name: 'governance-lint.mjs', args: ['--budget'], marker: 'governance-lint:' },
    { name: 'arch-check.mjs', args: ['--help'], marker: 'usage: node scripts/arch-check.mjs' },
    { name: 'api-contract.mjs', args: [], marker: '用法：node scripts/api-contract.mjs', code: 2 },
  ]

  it.each(TABLE)('$name 经符号链接目录调用与真实路径调用等价：输出逐字相同、退出码相同且输出非空', ({ name, args, marker, code }) => {
    const tmp = mkdtempSync(join(tmpdir(), 'direct-run-'))
    const alias = join(tmp, 'checkout')
    const text = (r: { stdout: string; stderr: string }): string => r.stdout + r.stderr
    try {
      symlinkSync(ROOT, alias, 'dir')
      const direct = run(join(ROOT, 'scripts', name), args)
      const viaAlias = run(join(alias, 'scripts', name), args)
      // 真实路径调用出了期望内容＝主流程确实执行；经符号链接调用须逐字相同、退出码相同
      expect(text(direct)).toContain(marker)
      expect(direct.code).toBe(code ?? 0)
      expect(viaAlias.code).toBe(direct.code)
      expect(text(viaAlias)).toBe(text(direct))
    } finally {
      // 先单独摘掉指向仓根的符号链接，再清临时目录——不让递归删除接触这条链接
      try { unlinkSync(alias) } catch { /* 链接未建成 */ }
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
