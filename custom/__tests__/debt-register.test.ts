// 技术债登记簿守门（批五规格 2026-12-10-retro-batch5-gate-infrastructure 变更 4，决策 D9）：
// 登记簿 .qgate/registers/debt.json 是挂账台账（docs/superpowers/specs/
// 2026-12-08-systemic-retro-pending-batch.md，现行 N39）中「已接受、有偿还办法」
// 那部分的可机检投影——台账仍是事实源，登记簿不另起编号，引用悬空在此拦。
// 两条腿：①结构（id 形态与唯一、必填字段、枚举、ISO 日期、不留 resolved、
// high/critical 必带 dueDate）；②台账引用不悬空（引用的编号在台账在场且状态不是已处理）。
//
// status 枚举（open|in-progress|resolved）与 qgate register 执行器同源
//（custom/qgate/src/executors/register.ts 的 checkDebt）：登记在册即「已接受」，
// 机检状态用执行器枚举表达——执行器不认其它值，写了会让 L5.technical-debt 判
// error（INCONCLUSIVE），发布门池恒红。本守门同时把两处枚举锚在一起，执行器
// 单方面改枚举时此处先红。
// 本测只读，不改任何文件。清偿=删除条目（历史在 git），故不存在「已清偿」区。
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')
const REGISTER_REL = '.qgate/registers/debt.json'
const LEDGER_REL = 'docs/superpowers/specs/2026-12-08-systemic-retro-pending-batch.md'
const EXECUTOR_REL = 'custom/qgate/src/executors/register.ts'

/** id 两形态：挂账台账编号（N39-5 等）或本仓批四门定谳前缀。 */
const ID_RE = /^(N\d+-\d+|retro-batch4-gate\/\S+)$/
/** 正文里出现的台账编号引用（含 id 与各字段文本）。 */
const N_REF_RE = /N\d+-\d+/g
const REQUIRED_FIELDS = ['description', 'owner', 'impact', 'repayment', 'severity', 'status', 'registeredAt'] as const
const SEVERITIES = ['low', 'medium', 'high', 'critical']
/** 与执行器 checkDebt 同枚举；resolved 由「不留 resolved 条目」单独拦。 */
const STATUSES = ['open', 'in-progress', 'resolved']
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

type Entry = Record<string, unknown>

/** 递归收集条目里的全部字符串值（含 id 本身），供编号引用扫描。 */
function stringsOf(v: unknown): string[] {
  if (typeof v === 'string') return [v]
  if (Array.isArray(v)) return v.flatMap(stringsOf)
  if (v !== null && typeof v === 'object') return Object.values(v).flatMap(stringsOf)
  return []
}

/** 台账里某编号的状态行；编号不在场返回 null，节内无状态行返回空串。 */
export function ledgerStatusLine(ledgerMd: string, id: string): string | null {
  const lines = ledgerMd.split('\n')
  const start = lines.findIndex((l) => l.startsWith(`### ${id}`))
  if (start < 0) return null
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('### ')) break
    if (line.startsWith('- 状态：')) return line
  }
  return ''
}

/** 结构腿：返回毛病清单（空=合格）。解析失败由调用方先行断言。 */
export function structuralProblems(entries: Entry[]): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const [i, e] of entries.entries()) {
    const id = typeof e.id === 'string' ? e.id : `(第 ${i} 条缺 id)`
    if (typeof e.id !== 'string' || !ID_RE.test(e.id)) {
      problems.push(`${id}: id 形态非法（须为台账编号 N\\d+-\\d+ 或 retro-batch4-gate/ 前缀）`)
    }
    if (seen.has(id)) problems.push(`${id}: id 重复`)
    seen.add(id)
    for (const f of REQUIRED_FIELDS) {
      const v = e[f]
      if (typeof v !== 'string' || v.length === 0) problems.push(`${id}: 缺必填字段 ${f}`)
    }
    if (!SEVERITIES.includes(e.severity as string)) problems.push(`${id}: severity 非枚举值（${String(e.severity)}）`)
    if (!STATUSES.includes(e.status as string)) problems.push(`${id}: status 非枚举值（${String(e.status)}；须与执行器 checkDebt 同枚举）`)
    if (e.status === 'resolved') problems.push(`${id}: resolved 条目不得留在登记簿（清偿即删除，历史在 git）`)
    for (const dateField of ['registeredAt', 'dueDate']) {
      const v = e[dateField]
      if (v === undefined) continue
      if (typeof v !== 'string' || !ISO_DATE_RE.test(v)) problems.push(`${id}: ${dateField} 非 ISO 日期（${String(v)}）`)
    }
    if ((e.severity === 'high' || e.severity === 'critical') && !(typeof e.dueDate === 'string' && ISO_DATE_RE.test(e.dueDate))) {
      problems.push(`${id}: high/critical 必带 ISO dueDate（否则门判失败、发布门池恒红）`)
    }
  }
  return problems
}

/** 引用腿：凡引用 N\\d+-\\d+ 的条目，台账里须在场且状态不是已处理。 */
export function danglingRefProblems(entries: Entry[], ledgerMd: string): string[] {
  const problems: string[] = []
  const refs = new Set<string>()
  for (const e of entries) {
    for (const s of stringsOf(e)) {
      for (const m of s.match(N_REF_RE) ?? []) refs.add(m)
    }
  }
  for (const ref of refs) {
    const line = ledgerStatusLine(ledgerMd, ref)
    if (line === null) problems.push(`${ref}: 台账里无此编号（引用悬空）`)
    else if (line.includes('已处理')) problems.push(`${ref}: 台账状态已是已处理，登记簿不得再挂（${line.trim()}）`)
    else if (line === '') problems.push(`${ref}: 台账节内缺「- 状态：」行，无法核验`)
  }
  return problems
}

describe('技术债登记簿守门（.qgate/registers/debt.json）', () => {
  const registerPath = resolve(ROOT, REGISTER_REL)
  const ledgerPath = resolve(ROOT, LEDGER_REL)

  it('登记簿与台账正本都在场且可解析（缺席=fail-closed，不是空过）', () => {
    expect(existsSync(registerPath), `${REGISTER_REL} 缺席——登记簿未建`).toBe(true)
    expect(existsSync(ledgerPath), `${LEDGER_REL} 缺席——引用核验失去事实源`).toBe(true)
    expect(() => JSON.parse(readFileSync(registerPath, 'utf8'))).not.toThrow()
  })

  it('结构腿：id 形态与唯一、必填字段、枚举、ISO 日期、不留 resolved、high/critical 带 dueDate', () => {
    const entries = JSON.parse(readFileSync(registerPath, 'utf8')) as Entry[]
    expect(Array.isArray(entries), '登记簿须为条目数组（空登记用 {"none":true}，但那是无债形态，守门不认）').toBe(true)
    expect((entries as Entry[]).length, '登记簿为空数组须显式 {"none":true}（执行器同规），本守门按非空登记约束').toBeGreaterThan(0)
    expect(structuralProblems(entries as Entry[])).toEqual([])
  })

  it('status 枚举与 qgate register 执行器同源（执行器单方面改枚举时此处先红）', () => {
    const executorSrc = readFileSync(resolve(ROOT, EXECUTOR_REL), 'utf8')
    const m = /'open'\s*,\s*'in-progress'\s*,\s*'resolved'/.exec(executorSrc)
    expect(m, `${EXECUTOR_REL} 的 checkDebt status 枚举形态变了——登记簿枚举须随执行器同步改`).not.toBeNull()
    const entries = JSON.parse(readFileSync(registerPath, 'utf8')) as Entry[]
    const bad = (entries as Entry[]).filter((e) => !STATUSES.includes(e.status as string))
    expect(bad.map((e) => e.id), '登记簿出现执行器不认的 status 值——L5 门会判 error（INCONCLUSIVE）').toEqual([])
  })

  it('引用腿：台账编号引用不悬空且状态不是已处理', () => {
    const entries = JSON.parse(readFileSync(registerPath, 'utf8')) as Entry[]
    const ledgerMd = readFileSync(ledgerPath, 'utf8')
    expect(danglingRefProblems(entries as Entry[], ledgerMd)).toEqual([])
  })
})

describe('纯函数边角（内联夹具，不读仓内文件）', () => {
  it('ledgerStatusLine：编号缺席/状态行缺席/正常状态三种形态', () => {
    const md = [
      '## 待办',
      '### N39-1 某缺陷',
      '- 锚点：x',
      '- 状态：留待立项。',
      '### N39-2 另一缺陷',
      '- 锚点：y',
    ].join('\n')
    expect(ledgerStatusLine(md, 'N39-1')).toBe('- 状态：留待立项。')
    expect(ledgerStatusLine(md, 'N39-2')).toBe('')
    expect(ledgerStatusLine(md, 'N39-99')).toBeNull()
  })

  it('structuralProblems：resolved 在册、high 无 dueDate、日期非 ISO、id 越界各自点名', () => {
    const bad: Entry[] = [
      { id: 'N39-1', description: 'd', owner: 'o', impact: 'i', repayment: 'r', severity: 'high', status: 'open', registeredAt: '2026-12-10' },
      { id: 'N39-2', description: 'd', owner: 'o', impact: 'i', repayment: 'r', severity: 'medium', status: 'resolved', registeredAt: '2026-12-10' },
      { id: 'N39-3', description: 'd', owner: 'o', impact: 'i', repayment: 'r', severity: 'medium', status: 'open', registeredAt: '2026/12/10' },
      { id: 'bogus-id', description: 'd', owner: 'o', impact: 'i', repayment: 'r', severity: 'medium', status: 'open', registeredAt: '2026-12-10' },
    ]
    const problems = structuralProblems(bad)
    expect(problems.some((p) => p.startsWith('N39-1') && p.includes('dueDate'))).toBe(true)
    expect(problems.some((p) => p.startsWith('N39-2') && p.includes('resolved'))).toBe(true)
    expect(problems.some((p) => p.startsWith('N39-3') && p.includes('ISO'))).toBe(true)
    expect(problems.some((p) => p.startsWith('bogus-id') && p.includes('id 形态'))).toBe(true)
  })

  it('danglingRefProblems：悬空编号与已处理编号都拦，正文里顺带提及也扫到', () => {
    const ledgerMd = [
      '### N39-1 某缺陷',
      '- 状态：留待立项。',
      '### N39-2 已修',
      '- 状态：已处理（某批）：收据在场。',
    ].join('\n')
    const entries: Entry[] = [
      { id: 'N39-99', description: 'd', owner: 'o', impact: 'i', repayment: 'r', severity: 'medium', status: 'open', registeredAt: '2026-12-10' },
      { id: 'N39-2', description: 'd', owner: 'o', impact: 'i', repayment: 'r', severity: 'medium', status: 'open', registeredAt: '2026-12-10' },
      { id: 'retro-batch4-gate/x', description: '见 N39-40 的说法', owner: 'o', impact: 'i', repayment: 'r', severity: 'low', status: 'open', registeredAt: '2026-12-10' },
    ]
    const problems = danglingRefProblems(entries, ledgerMd)
    expect(problems.some((p) => p.startsWith('N39-99') && p.includes('悬空'))).toBe(true)
    expect(problems.some((p) => p.startsWith('N39-2') && p.includes('已处理'))).toBe(true)
    expect(problems.some((p) => p.startsWith('N39-40') && p.includes('悬空'))).toBe(true)
  })
})
