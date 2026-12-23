// overlay/custom/__tests__/desktop-syntax-gate.test.ts
// 桌面端源码语法门（2026-12-23 复盘批变更 3，规格 2026-12-23-full-retro-guards-isolation）。
// 约束：注入态 packages/desktop/src 下全部 TypeScript 源码零语法错误。
//
// 为什么是语法门而不是类型检查：桌面包的完整类型检查要 electron 的类型声明，那要
// npm ci --prefix packages/desktop（下载 electron），只在打包链里做；合并档没有这份依赖，
// 不装时报的 253 条全是「找不到模块 electron」及其连带的隐式 any。
// 语法门不依赖任何包，拦的正是出过事的那一类：补丁重锚残片让主进程源码少一个右花括号，
// 桌面安装包自 2026-10-21 起编不出来，发版链只出源码包与技能离线包、不构建安装包，
// 两个月里没有任何一道门发现。编译器取上游根钉版的那一份。
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import { upstreamPath } from '../test/upstream-root'

const ts = createRequire(upstreamPath('hermes-studio', 'package.json'))('typescript') as typeof import('typescript')

/** 对一批源码做语法诊断，返回「文件:行 错误」。 */
export function parseDiagnostics(sources: Array<[name: string, text: string]>): string[] {
  const out: string[] = []
  for (const [name, text] of sources) {
    const kind = name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, kind)
    for (const d of file.parseDiagnostics) {
      const pos = file.getLineAndCharacterOfPosition(d.start)
      out.push(`${name}:${pos.line + 1} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`)
    }
  }
  return out
}

function desktopSources(root: string): Array<[string, string]> {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.tsx?$/.test(entry.name)) files.push(full)
    }
  }
  walk(root)
  return files.map((file) => [relative(root, file), readFileSync(file, 'utf8')])
}

describe('桌面端源码语法门', () => {
  it('诊断器自己认得出残缺的源码（防空转）', () => {
    expect(parseDiagnostics([['ok.ts', 'export function f(): number {\n  return 1\n}\n']])).toEqual([])
    const broken = parseDiagnostics([['main.ts', 'async function f(): Promise<void> {\n  const a = 1\n']])
    expect(broken).toHaveLength(1)
    expect(broken[0]).toMatch(/^main\.ts:3 /)
  })

  it('注入态 packages/desktop/src 全部源码零语法错误', () => {
    const sources = desktopSources(upstreamPath('hermes-studio', 'packages', 'desktop', 'src'))
    expect(sources.length, '扫描到的源码文件数（为 0 等于没扫）').toBeGreaterThan(10)
    expect(sources.some(([name]) => name === 'main/index.ts'), '主进程入口必须在扫描面内').toBe(true)
    // 注入标记：main/linux-sandbox.ts 只由系列补丁带进来，纯净上游没有这个文件。少了它说明这棵树没注入过——
    // 纯净上游本来就没有语法错，不拦的话「没注入」和「注入后没问题」分不开。
    expect(sources.some(([name]) => name === 'main/linux-sandbox.ts'), '扫描面里没有系列补丁带进来的文件（这棵树注入过吗）').toBe(true)
    expect(parseDiagnostics(sources)).toEqual([])
  })
})
