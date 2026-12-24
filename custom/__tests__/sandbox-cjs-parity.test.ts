// @vitest-environment node
// custom/__tests__/sandbox-cjs-parity.test.ts
// 守门：执行沙箱模块的入库编译产物与源码对齐（2026-12-25，规格 2026-12-25-sandbox-cjs-artifact-parity）。
// 背景：custom/server/sandbox/exec-sandbox.js 与 .d.ts 是门禁框架命令执行器经 createRequire 加载的入库产物，
// 此前是手维护的编译副本。测试框架与 ts-node 对不带扩展名的导入都先解析 .js，副本落后于源码时
// 门禁运行器、编排控制器、红队探测及其测试就都跑在旧实现上——12-23 的 --dev-bind 修复只落在源码，
// 持续集成的真沙箱用例因此连红三次而没人发现修复没生效。
// 锁三件事：
//  ① 两份产物逐字节等于生成器输出（改了源码没重跑、或手改了产物，都红）；
//  ② 产物经 CommonJS 加载后导出的函数与源码入口一致（两种入口给调用方同一组函数）；
//  ③ custom/ 与 scripts/ 下不许再有 .js 带 .ts 同名兄弟（生成器产物除外）——它会遮蔽源码。
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { OUTPUTS, render } from '../../scripts/build-sandbox-cjs.mjs'
import * as source from '../server/sandbox/exec-sandbox.ts'

const root = resolve(import.meta.dirname, '../..')

describe('沙箱模块 CJS 产物与源码对齐', () => {
  it('两份产物逐字节等于生成器输出', () => {
    const rendered = render()
    // 清单本身也要对：生成器少渲一份，下面按清单逐份比对的断言就少查一份
    expect(Object.keys(rendered).sort()).toEqual([...OUTPUTS].sort())
    for (const rel of OUTPUTS) {
      expect(readFileSync(resolve(root, rel), 'utf8'), `${rel} 落后于源码——重跑 node scripts/build-sandbox-cjs.mjs`).toBe(rendered[rel])
    }
  })

  it('产物经 CommonJS 加载后导出的函数与源码入口一致', () => {
    const cjs = createRequire(import.meta.url)(resolve(root, OUTPUTS[0])) as Record<string, unknown>
    const functionsOf = (mod: Record<string, unknown>) => Object.keys(mod).filter((k) => typeof mod[k] === 'function').sort()
    expect(functionsOf(cjs).length, '产物一个函数都没导出——加载失败或模块变了形态').toBeGreaterThanOrEqual(2)
    expect(functionsOf(cjs)).toEqual(functionsOf(source))
  })

  it('custom/ 与 scripts/ 下不许再有 .js 带 .ts 同名兄弟（生成器产物除外）', () => {
    const tracked = execFileSync('git', ['-C', root, 'ls-files', '-z', '--', 'custom', 'scripts'])
      .toString('utf8').split('\0').filter(Boolean)
    expect(tracked.length, 'git ls-files 没列出文件——扫描面为空，守门失明').toBeGreaterThan(1000)
    const set = new Set(tracked)
    const allowed = new Set(OUTPUTS)
    const shadowing = tracked.filter((rel) => rel.endsWith('.js') && !allowed.has(rel) && set.has(`${rel.slice(0, -3)}.ts`))
    expect(shadowing, '这些 .js 会遮蔽同名 .ts 源码（不带扩展名的导入先解析 .js）').toEqual([])
  })
})
