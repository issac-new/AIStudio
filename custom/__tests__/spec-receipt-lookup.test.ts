// custom/__tests__/spec-receipt-lookup.test.ts
// 守门：spec 内容收据查找容错（吸收轮 L064 / A3，规格 2026-12-27-formal-contract-receipt-absorption）。
// 背景：.swarm-yuan/spec-receipts.jsonl 混有紧凑 JSON（"spec":"..."）与带空格 JSON（"spec": "..."），
// 旧 spf_receipt_lookup 只按无空格子串匹配，实测 471 份唯一规格中 291 份查不到（漏配后
// spf_receipt_check 把已合入规格的改写当「无收据首绑」静默重绑 bound，而非报 drift）。
// 本测试锁三件事：
//  ① 合成迷你账本覆盖紧凑/带空格/多绑定新旧混排/键序颠倒/正则特殊字符/干扰字符串与嵌套字段；
//  ② 真实账本全部唯一规格在单次 bash 进程内批量 lookup，100% 等于 Node JSON.parse 最后一行 receipt；
//  ③ L2 入库副本与技能资产源逐字节一致。
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'

const ROOT = resolve(__dirname, '../..')
const ASSET_LIB = resolve(ROOT, 'skills/swarm-yuan/assets/spec-first-lib.sh')
const KIT_LIB = resolve(ROOT, '.swarm-yuan/hooks/spec-first-lib.sh')
const LEDGER_REL = '.swarm-yuan/spec-receipts.jsonl'

function sha(n: number): string {
  return n.toString(16).padStart(40, '0')
}

/** 把对象序列化为键值冒号两侧带空白的 JSON（模拟带空格写入方，字符串内容不动）。 */
function spacedJson(obj: Record<string, unknown>): string {
  return JSON.stringify(obj).replace(/("(?:\\.|[^"\\])*")\s*:\s*/g, '$1 : ')
}

/** 单次 bash 调用批量执行 spf_receipt_lookup，返回与 specs 等长的结果数组。 */
function lookupBatch(lib: string, projectRoot: string, specs: string[]): { rc: number; out: string[] } {
  if (specs.length === 0) return { rc: 0, out: [] }
  const dir = mkdtempSync(join(tmpdir(), 'spf-lookup-batch-'))
  try {
    const specsFile = join(dir, 'specs.txt')
    writeFileSync(specsFile, specs.join('\n') + '\n')
    const script = `
      . "$1"
      while IFS= read -r s; do
        r=$(spf_receipt_lookup "$2" "$s")
        printf '%s\\n' "$r"
      done < "$3"
    `
    const raw = execFileSync('bash', ['-c', script, 'bash', lib, projectRoot, specsFile], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    })
    const lines = raw.split('\n')
    if (lines[lines.length - 1] === '') lines.pop()
    return { rc: 0, out: lines }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function lookupOne(lib: string, projectRoot: string, spec: string): { rc: number; out: string } {
  try {
    const out = execFileSync(
      'bash',
      ['-c', '. "$1"; spf_receipt_lookup "$2" "$3"', 'bash', lib, projectRoot, spec],
      { encoding: 'utf8' },
    )
    return { rc: 0, out: out.replace(/\n$/, '') }
  } catch (e) {
    const err = e as { status?: number; stdout?: string }
    return { rc: err.status ?? -1, out: String(err.stdout ?? '').replace(/\n$/, '') }
  }
}

describe('spf_receipt_lookup 格式容错与精确匹配', () => {
  it('紧凑/带空格/键序颠倒/多绑定新旧混排均取最后一条有效收据', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spf-lookup-mini-'))
    try {
      mkdirSync(join(dir, '.swarm-yuan'), { recursive: true })
      const ledger = join(dir, LEDGER_REL)
      const rows = [
        JSON.stringify({ at: 't1', spec: 'docs/compact.md', receipt: sha(1) }),
        `{ "spec": "docs/spaced.md", "receipt": "${sha(2)}" }`,
        `{"receipt":"${sha(3)}","spec":"docs/rev-order.md"}`,
        `{"receipt" \t:  "${sha(4)}" , "spec" : "${'docs/tab-colon.md'}"}`,
        // 同 spec 先紧凑后带空格：旧实现只命中紧凑旧行，返回过期 receipt
        JSON.stringify({ spec: 'docs/mixed1.md', receipt: sha(5) }),
        spacedJson({ spec: 'docs/mixed1.md', receipt: sha(6) }),
        // 同 spec 先带空格后紧凑再带空格：取最后一行
        spacedJson({ receipt: sha(7), spec: 'docs/mixed2.md' }),
        JSON.stringify({ spec: 'docs/mixed2.md', receipt: sha(8) }),
        spacedJson({ spec: 'docs/mixed2.md', receipt: sha(9) }),
        // 正则特殊字符路径与相似前缀干扰
        JSON.stringify({ spec: 'docs/specs/a+b(c)[1].md', receipt: sha(10) }),
        spacedJson({ spec: 'docs/specs/aaab(c)X1.md', receipt: sha(11) }),
        JSON.stringify({ spec: 'docs/a.md.bak', receipt: sha(12) }),
        // 干扰项：字符串值内嵌 \"spec\": 字样、嵌套 meta 内有不同 spec/receipt、尾随字段含相似内容
        JSON.stringify({
          note: 'historical reference to spec field and receipt field',
          meta: { spec: 'docs/decoy-owner.md', receipt: sha(13) },
          spec: 'docs/real-with-decoys.md',
          receipt: sha(14),
          tail: '{"receipt":"not-a-top-level-receipt"}',
        }),
        // 目标行字符串值里含紧凑形态的 "spec" 文本片段，不应被误当顶层键
        `{"note":"literal \\"spec\\":\\"docs/target-x.md\\" text","receipt":"${sha(15)}","spec":"docs/target-x.md"}`,
        // 路径含双引号与反斜杠（JSON 转义）经 ENVIRON 传入不被 awk -v 吞反斜杠
        JSON.stringify({ spec: 'docs/q"uote\\back.md', receipt: sha(16) }),
      ]
      writeFileSync(ledger, rows.join('\n') + '\n')

      const expected = new Map<string, string>([
        ['docs/compact.md', sha(1)],
        ['docs/spaced.md', sha(2)],
        ['docs/rev-order.md', sha(3)],
        ['docs/tab-colon.md', sha(4)],
        ['docs/mixed1.md', sha(6)],
        ['docs/mixed2.md', sha(9)],
        ['docs/specs/a+b(c)[1].md', sha(10)],
        ['docs/specs/aaab(c)X1.md', sha(11)],
        ['docs/a.md.bak', sha(12)],
        ['docs/real-with-decoys.md', sha(14)],
        ['docs/target-x.md', sha(15)],
        ['docs/q"uote\\back.md', sha(16)],
      ])

      const keys = [...expected.keys()]
      const batch = lookupBatch(ASSET_LIB, dir, keys)
      expect(batch.rc).toBe(0)
      expect(batch.out).toHaveLength(keys.length)
      keys.forEach((k, i) => {
        expect(batch.out[i], `lookup(${k})`).toBe(expected.get(k))
      })

      // 嵌套 meta.spec 不是顶层 spec，查不到
      expect(lookupOne(ASSET_LIB, dir, 'docs/decoy-owner.md')).toEqual({ rc: 0, out: '' })
      // 前缀不子串误配：查 docs/a.md 为空（账本只有 docs/a.md.bak 与 docs/compact.md）
      expect(lookupOne(ASSET_LIB, dir, 'docs/a.md')).toEqual({ rc: 0, out: '' })
      expect(lookupOne(ASSET_LIB, dir, 'docs/missing.md')).toEqual({ rc: 0, out: '' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('缺账本或空账本返回空且 rc=0', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spf-lookup-empty-'))
    try {
      expect(lookupOne(ASSET_LIB, dir, 'docs/any.md')).toEqual({ rc: 0, out: '' })
      mkdirSync(join(dir, '.swarm-yuan'), { recursive: true })
      writeFileSync(join(dir, LEDGER_REL), '')
      expect(lookupOne(ASSET_LIB, dir, 'docs/any.md')).toEqual({ rc: 0, out: '' })
      writeFileSync(join(dir, LEDGER_REL), '\n\nnot json at all\n')
      expect(lookupOne(ASSET_LIB, dir, 'docs/any.md')).toEqual({ rc: 0, out: '' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('spf_receipt_check 消费带空格收据：未改动不误判、改动判 drift 而非静默重绑', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spf-lookup-check-'))
    try {
      execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
      execFileSync('git', ['config', 'user.email', 't@t.invalid'], { cwd: dir })
      execFileSync('git', ['config', 'user.name', 't'], { cwd: dir })
      mkdirSync(join(dir, 'docs/specs'), { recursive: true })
      writeFileSync(join(dir, 'docs/specs/a.md'), '# A\n\n## 变更\n初始\n')
      execFileSync('git', ['add', '-A'], { cwd: dir })
      execFileSync('git', ['commit', '-qm', 'init'], { cwd: dir })
      execFileSync('git', ['checkout', '-q', '-b', 'feat'], { cwd: dir })

      const script = (body: string) =>
        execFileSync('bash', ['-c', `. "$1"; ${body}`, 'bash', KIT_LIB], {
          cwd: dir,
          encoding: 'utf8',
        })

      // 先生成规范哈希，再以带空格格式写入账本（不经 spf_receipt_append）
      const hash = script('printf "# A\\n\\n## 变更\\n初始\\n" | spf_spec_receipt_hash').trim()
      mkdirSync(join(dir, '.swarm-yuan'), { recursive: true })
      writeFileSync(join(dir, LEDGER_REL), spacedJson({ spec: 'docs/specs/a.md', receipt: hash }) + '\n')

      expect(script('spf_receipt_check "$PWD" docs/specs/a.md worktree')).toBe('')
      expect(readFileSync(join(dir, LEDGER_REL), 'utf8').trim().split('\n')).toHaveLength(1)

      writeFileSync(join(dir, 'docs/specs/a.md'), '# A\n\n## 变更\n已改写\n')
      const driftOut = script('spf_receipt_check "$PWD" docs/specs/a.md worktree')
      expect(driftOut).toBe(`drift:${hash}`)

      // 显式重绑后以紧凑 JSON 追加到带空格行之后，lookup 须取到新收据
      const rebindOut = script('SPEC_REBIND=1 spf_receipt_check "$PWD" docs/specs/a.md worktree')
      expect(rebindOut).toBe('bound')
      const newHash = script('printf "# A\\n\\n## 变更\\n已改写\\n" | spf_spec_receipt_hash').trim()
      expect(lookupOne(KIT_LIB, dir, 'docs/specs/a.md')).toEqual({ rc: 0, out: newHash })
      expect(script('spf_receipt_check "$PWD" docs/specs/a.md worktree')).toBe('')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('真实账本全量核对与 L2 字节同步', () => {
  it('L2 入库副本与技能资产逐字节一致', () => {
    expect(readFileSync(KIT_LIB)).toEqual(readFileSync(ASSET_LIB))
  })

  it('真实账本全部唯一规格 lookup 与 JSON.parse 最后一行 receipt 100% 一致（含带空格样本）', () => {
    const raw = readFileSync(join(ROOT, LEDGER_REL), 'utf8')
    const expected = new Map<string, string>()
    let compactLines = 0
    let spacedLines = 0
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue
      const obj = JSON.parse(line) as { spec: string; receipt: string }
      expected.set(obj.spec, obj.receipt)
      if (line.includes('"spec":"')) compactLines++
      else if (line.includes('"spec": "')) spacedLines++
    }
    // 账本随提交追加新绑定会增长，断言不低于修复时基线 471 份，并动态核对全部唯一 spec
    expect(expected.size).toBeGreaterThanOrEqual(471)
    expect(compactLines).toBeGreaterThan(0)
    expect(spacedLines).toBeGreaterThan(0)

    const specs = [...expected.keys()]
    const { rc, out } = lookupBatch(KIT_LIB, ROOT, specs)
    expect(rc).toBe(0)
    expect(out).toHaveLength(specs.length)
    specs.forEach((s, i) => {
      expect(out[i], `真实账本收据不一致: ${s}`).toBe(expected.get(s))
      expect(out[i]).toMatch(/^[0-9a-f]{40}$/)
    })
  })
})
