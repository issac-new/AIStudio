// scripts/build-sandbox-cjs.mjs — 沙箱模块的 CJS 产物生成器（2026-12-25）
//
// custom/server/sandbox/exec-sandbox.ts 是执行沙箱的单一事实源。门禁框架的命令执行器在源码态经
// createRequire 加载它的 CommonJS 产物（vitest 与 ts-node 的 CJS 加载器读不了 .ts），所以产物必须入库；
// 测试框架与 ts-node 对不带扩展名的导入又都先解析 .js——产物一旦落后于源码，门禁运行器、编排控制器、
// 红队探测及其测试就都跑在旧实现上（12-23 的 --dev-bind 修复因此没进持续集成，真沙箱用例连红三次）。
//
// 产物只许由本脚本生成；字节一致性由 custom/__tests__/sandbox-cjs-parity.test.ts 锁。
// 改了源码就重跑：npm run qgate:build 会先跑本脚本。
//
// 用法：node scripts/build-sandbox-cjs.mjs           生成并写盘
//       node scripts/build-sandbox-cjs.mjs --check   只比对，漂移退出 1
// 规格：docs/superpowers/specs/2026-12-25-sandbox-cjs-artifact-parity.md

import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { isDirectRun } from './lib/cli-contract.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const SRC = 'custom/server/sandbox/exec-sandbox.ts'
/** 生成物清单；守门把这两条当作「.js 带 .ts 同名兄弟」的唯一例外。 */
export const OUTPUTS = ['custom/server/sandbox/exec-sandbox.js', 'custom/server/sandbox/exec-sandbox.d.ts']
const BANNER = '// 由 scripts/build-sandbox-cjs.mjs 从 exec-sandbox.ts 生成，勿手改；改源码后重跑 npm run qgate:build。\n'

/** 用仓内同一份 typescript 渲染两份产物：相对路径 → 全文。同一版本编译器下输出恒定。 */
export function render() {
  const require = createRequire(import.meta.url)
  const ts = require('typescript')
  const srcPath = resolve(ROOT, SRC)
  const source = readFileSync(srcPath, 'utf8')
  const target = ts.ScriptTarget.ES2022
  const js = ts.transpileModule(source, {
    fileName: srcPath,
    compilerOptions: {
      target,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      newLine: ts.NewLineKind.LineFeed,
    },
  }).outputText
  // 节点类型按脚本位置解析：声明里的进程边界类型引自 node:child_process，不能随当前目录漂移
  const nodeTypes = dirname(dirname(require.resolve('@types/node/package.json')))
  const program = ts.createProgram([srcPath], {
    declaration: true,
    emitDeclarationOnly: true,
    target,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    typeRoots: [nodeTypes],
    types: ['node'],
    skipLibCheck: true,
    newLine: ts.NewLineKind.LineFeed,
  })
  let dts = ''
  program.emit(program.getSourceFile(srcPath), (_file, text) => { dts += text }, undefined, true)
  return {
    [OUTPUTS[0]]: BANNER + js,
    [OUTPUTS[1]]: BANNER + dts,
  }
}

function main(argv) {
  const check = argv.includes('--check')
  const drifted = []
  for (const [rel, text] of Object.entries(render())) {
    const abs = resolve(ROOT, rel)
    const current = existsSync(abs) ? readFileSync(abs, 'utf8') : null
    if (current === text) {
      console.log(`✓ ${rel}`)
      continue
    }
    if (check) {
      drifted.push(rel)
      continue
    }
    writeFileSync(abs, text)
    console.log(`✎ 已生成 ${rel}`)
  }
  if (drifted.length > 0) {
    console.error(`✗ 沙箱 CJS 产物与源码不一致：${drifted.join('、')}——重跑 node scripts/build-sandbox-cjs.mjs`)
    return 1
  }
  return 0
}

// 直跑守卫：走 scripts/lib/cli-contract.mjs 的 isDirectRun（两侧都取真实路径再比）
if (isDirectRun(import.meta.url)) {
  process.exit(main(process.argv.slice(2)))
}
