// overlay/custom/__tests__/upstream-path-literal-guard.test.ts
// 上游路径字面量守门（2026-12-23 复盘批变更 6，规格 2026-12-23-full-retro-guards-isolation）。
// 约束：custom/ 与 scripts/ 的代码里不得再写「相对上溯进旧兄弟 upstream」的路径。linked worktree
// 里 <检出>/../upstream 落到 .claude/worktrees/upstream——那是通向主检出的垫片，读到的是别的
// 检出的代码。读上游源码：测试走 custom/test/upstream-root，脚本走 scripts/platform/lib/
// upstream-root.mjs，服务端模块走 lib/upstream 的 loadUpstreamModule（字面量只允许作为它的
// 实参——那是构建期打包契约）。
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { OVERLAY_ROOT } from '../test/upstream-root'

const SCAN_ROOTS = ['custom', 'scripts']
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git'])
const TEXT_EXT = /\.(?:[cm]?[jt]sx?|sh|json|py|vue)$/
/** 相对上溯进旧兄弟 upstream 的字面量 */
const LEGACY = /(\.\.\/)+upstream\//
/** 允许形态：require 字面量，且它所在的箭头函数是 loadUpstreamModule 的第一个实参 */
const ARROW_REQUIRE = /=>\s*require\(\s*['"](\.\.\/)+upstream\//
const isCommentLine = (line: string) => /^\s*(\/\/|\/\*|\*|#)/.test(line)

/** 逐文件例外（路径相对仓根）。新增条目必须写清为什么不能走解析助手。 */
const ALLOWED = new Map<string, string>([
  ['scripts/serve-server.sh', '仓规第 9 条的第三段（检出缺 vendor 时回落旧兄弟目录），前两段在前；目录不在即报错退出'],
  ['custom/server/kanban/__tests__/specialist-presets.test.ts', 'routa 不是钉版树、不在 vendor，只存在于机器级旧缓存；按规则 9 第三段解析，缺席即跳过'],
])

/** 返回违规行号（1 起）：非注释、且不是「紧跟在 loadUpstreamModule( 调用行之后的箭头 require 字面量」。 */
export function findLegacyLiterals(text: string): number[] {
  const lines = text.split('\n')
  const bad: number[] = []
  lines.forEach((line, index) => {
    if (!LEGACY.test(line) || isCommentLine(line)) return
    // 往上看：跳过夹在中间的注释行（eslint 指令之类），第一行代码必须就是加载器的调用行。
    // 不用「上方几行内出现过」——那样紧跟在加载器调用之后的裸箭头也会被放行。
    let above = index - 1
    while (above >= 0 && isCommentLine(lines[above])) above -= 1
    const loaderArgument = ARROW_REQUIRE.test(line)
      && above >= 0 && lines[above].includes('loadUpstreamModule(')
    if (!loaderArgument) bad.push(index + 1)
  })
  return bad
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.isFile() && TEXT_EXT.test(entry.name)) out.push(full)
  }
  return out
}

describe('上游路径字面量：custom/ 与 scripts/ 只经解析助手或加载器取上游', () => {
  it('判别规则抓得住历史上出现过的写法，也认得合法形态（防空转）', () => {
    // 每组示例的违规行都是最后一行
    const flagged = [
      ["const UPSTREAM = resolve(OVERLAY_ROOT, '../upstream/hermes-studio')"],
      ["const fp = require('../../../../../upstream/hermes-studio/packages/server/src/x') as { a: 1 }"],
      ["vi.mock('../../../../../upstream/hermes-studio/packages/client/src/router', () => ({ default: stubs }))"],
      // 借了箭头形态，但上面一行不是加载器的调用行
      ['const unrelated = 1', "const lazy = () => require('../../../../upstream/hermes-studio/packages/server/src/x')"],
      // 加载器调用已经结束，后面另起一个裸箭头
      ['  const mod = loadUpstreamModule(', "    () => require('../../../../upstream/hermes-studio/x'),", "    'hermes-studio', 'x',", '  )', "const later = () => require('../../../../upstream/hermes-studio/y')"],
    ]
    for (const lines of flagged) {
      expect(findLegacyLiterals(lines.join('\n')), lines.join(' ⏎ ')).toEqual([lines.length])
    }

    const fine = [
      '  // 背景见 ../../upstream/hermes-studio 的历史布局',
      " * 与 __tests__ 的 '../upstream/hermes-studio' 兄弟布局同源",
      '  const mod = loadUpstreamModule(',
      "    () => require('../../../../upstream/hermes-studio/packages/server/src/modules/studio/public/auth'),",
      "    'hermes-studio', 'packages', 'server', 'src', 'modules', 'studio', 'public', 'auth',",
      '  ) as Partial<ZcodeNamespaceAuth>',
      '  const fp = loadUpstreamModule(',
      '    // eslint-disable-next-line @typescript-eslint/no-var-requires',
      "    () => require('../../../../../upstream/hermes-studio/packages/server/src/modules/studio/public/auth') as { a: 1 },",
      "    'hermes-studio', 'packages', 'server', 'src', 'modules', 'studio', 'public', 'auth',",
      '  )',
      "const vendor = resolve(OVERLAY_ROOT, 'vendor/hermes-studio')",
    ].join('\n')
    expect(findLegacyLiterals(fine)).toEqual([])
  })

  it('扫描面没有违规', () => {
    const offenders: string[] = []
    let scanned = 0
    const self = relative(OVERLAY_ROOT, __filename)
    for (const root of SCAN_ROOTS) {
      for (const file of walk(join(OVERLAY_ROOT, root))) {
        const rel = relative(OVERLAY_ROOT, file)
        // 本文件的示例串按定义带着旧路径写法，不扫自己
        if (rel === self || ALLOWED.has(rel)) continue
        scanned += 1
        for (const line of findLegacyLiterals(readFileSync(file, 'utf8'))) {
          offenders.push(`${rel}:${line}  ${readFileSync(file, 'utf8').split('\n')[line - 1].trim()}`)
        }
      }
    }
    // 扫描面非空：目录布局或扩展名清单变了、walk 一个文件都没扫到时，「零违规」会空洞通过（2026-12-23 实数 3330）
    expect(scanned, '扫描到的文本文件数（太少等于没扫）').toBeGreaterThan(1000)
    expect(offenders, '写死了相对上溯进旧兄弟 upstream 的路径——改走解析助手，或在 ALLOWED 写明理由').toEqual([])
  })

  it('例外清单不空转：每个例外文件都在，且确实还带着一处需要例外的字面量', () => {
    for (const [rel, reason] of ALLOWED) {
      expect(reason.length, `${rel} 的例外理由`).toBeGreaterThan(10)
      const text = readFileSync(join(OVERLAY_ROOT, rel), 'utf8')
      expect(findLegacyLiterals(text).length, `${rel} 已不含旧路径字面量，把这条例外删掉`).toBeGreaterThan(0)
    }
  })
})
