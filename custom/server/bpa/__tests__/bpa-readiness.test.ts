// 开建就绪与问卷守门（批一，2026-12-08，spec 2026-12-08-anthropic-fde-13steps-absorption 变更2/验证1，
// 决策 D1/D2）：就绪三态判定、Redirect 首问命中建议、五类就绪与五项补充检查问卷、
// 签署 pilot 就绪未清 409、asIs/toBe 创建与签署核对、登记端点输入校验。
// 纪律：只断三态与缺口，不断分值权重（D5）。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Koa from 'koa'
import bodyParser from '@koa/bodyparser'
import bpaRoutes from '../bpa-controller'
import { readAdmissionStore, type BpaAdmissionRecord } from '../bpa-admission-store'
import {
  READINESS_CLASSES,
  SUPPLEMENTARY_CHECKS,
  assessReadiness,
  validateReadinessInput,
  processSummaryPendingItems,
  type BpaReadinessRegistration,
} from '../bpa-readiness'
import { writeArchitecture } from '../bpa-store'
import type { BpaConfig, BpaNode } from '../bpa-types'

// ---------- 纯函数：就绪三态 / Redirect / 问卷 ----------

describe('就绪五类三态判定（D1：登记式，不评分）', () => {
  it('就绪类常量：五类、顺序固定；补充检查：首问外五项', () => {
    expect(READINESS_CLASSES.map((c) => c.code)).toEqual([
      'SYSTEM_ENV', 'PROCESS_KNOWLEDGE', 'DATA_ACCESS', 'PEOPLE', 'SECURITY_COMPLIANCE',
    ])
    expect(READINESS_CLASSES).toHaveLength(5)
    expect(SUPPLEMENTARY_CHECKS.map((q) => q.code)).toEqual([
      'ORCHESTRATION', 'JUDGMENT', 'COACHABILITY', 'VOLUME_FREQUENCY', 'PERSISTENCE',
    ])
  })

  it('三类取值逐类判定：到位=in_place、有日期=dated 带日期值、缺=missing', () => {
    const reg: BpaReadinessRegistration = {
      readinessClasses: {
        SYSTEM_ENV: { state: 'in_place' },
        PROCESS_KNOWLEDGE: { state: 'dated', date: '2026-12-20' },
        DATA_ACCESS: { state: 'missing' },
      },
    }
    const a = assessReadiness(reg)
    const byCls = new Map(a.classes.map((c) => [c.cls, c]))
    expect(byCls.get('SYSTEM_ENV')).toMatchObject({ state: 'in_place' })
    expect(byCls.get('SYSTEM_ENV')).not.toHaveProperty('date')
    expect(byCls.get('PROCESS_KNOWLEDGE')).toMatchObject({ state: 'dated', date: '2026-12-20' })
    expect(byCls.get('DATA_ACCESS')).toMatchObject({ state: 'missing' })
    // 未登记的两类按缺处理
    expect(byCls.get('PEOPLE')!.state).toBe('missing')
    expect(byCls.get('SECURITY_COMPLIANCE')!.state).toBe('missing')
    expect(a.ready).toBe(false)
    expect(a.pendingItems).toHaveLength(3)
    expect(a.pendingItems[0]).toContain('就绪·数据访问')
  })

  it('五类全到位或带日期 → ready=true、待补清单为空', () => {
    const reg: BpaReadinessRegistration = {
      readinessClasses: {
        SYSTEM_ENV: { state: 'in_place' },
        PROCESS_KNOWLEDGE: { state: 'in_place' },
        DATA_ACCESS: { state: 'dated', date: '2026-12-20' },
        PEOPLE: { state: 'in_place' },
        SECURITY_COMPLIANCE: { state: 'dated', date: '2026-12-15' },
      },
    }
    const a = assessReadiness(reg)
    expect(a.ready).toBe(true)
    expect(a.pendingItems).toEqual([])
  })

  it('未登记（undefined/坏档）：五类全缺、首问与补充检查全无法判定——不猜', () => {
    for (const reg of [undefined, null, { readinessClasses: { PEOPLE: { state: 'bogus' } as never } }]) {
      const a = assessReadiness(reg as BpaReadinessRegistration | undefined)
      expect(a.ready).toBe(false)
      expect(a.classes.every((c) => c.state === 'missing')).toBe(true)
      expect(a.redirectFirst.verdict).toBe('undetermined')
      expect(a.supplementary.every((s) => s.verdict === 'undetermined')).toBe(true)
    }
  })

  it('dated 无日期值（坏档）落 missing：fail-closed，不能冒充有日期', () => {
    const a = assessReadiness({
      readinessClasses: {
        SYSTEM_ENV: { state: 'dated', date: '  ' },
        PROCESS_KNOWLEDGE: { state: 'dated' },
        DATA_ACCESS: { state: 'in_place' },
        PEOPLE: { state: 'in_place' },
        SECURITY_COMPLIANCE: { state: 'in_place' },
      },
    })
    const byCls = new Map(a.classes.map((c) => [c.cls, c]))
    expect(byCls.get('SYSTEM_ENV')!.state).toBe('missing')
    expect(byCls.get('PROCESS_KNOWLEDGE')!.state).toBe('missing')
    expect(a.ready).toBe(false)
  })
})

describe('排除判断首问与五项补充检查（D2：规则命中式，结论文本不建对象）', () => {
  it('首问命中 Redirect：redirectFirst=yes → verdict=hit 且建议文本含 Redirect（纯文本，无对象）', () => {
    const a = assessReadiness({ redirectFirst: 'yes' })
    expect(a.redirectFirst.verdict).toBe('hit')
    expect(a.redirectFirst.detail).toContain('Redirect')
    expect(a.redirectFirst.detail).toContain('写代码')
    // D2：命中结果是字符串文本，不产生 Redirect/Backlog 对象
    expect(typeof a.redirectFirst.detail).toBe('string')
    expect(a.redirectFirst).not.toHaveProperty('target')
  })

  it('首问=no → clear；未登记 → undetermined', () => {
    expect(assessReadiness({ redirectFirst: 'no' }).redirectFirst.verdict).toBe('clear')
    expect(assessReadiness({}).redirectFirst.verdict).toBe('undetermined')
  })

  it('五项补充检查逐问判定：yes=clear、no=hit 带转向建议、未登记=undetermined', () => {
    const a = assessReadiness({
      supplementary: {
        ORCHESTRATION: 'no',
        JUDGMENT: 'yes',
        COACHABILITY: 'no',
        VOLUME_FREQUENCY: 'yes',
        PERSISTENCE: 'no',
      },
    })
    const byCode = new Map(a.supplementary.map((s) => [s.check, s]))
    expect(byCode.get('ORCHESTRATION')).toMatchObject({ verdict: 'hit' })
    expect(byCode.get('ORCHESTRATION')!.detail).toContain('写代码')
    expect(byCode.get('JUDGMENT')!.verdict).toBe('clear')
    expect(byCode.get('COACHABILITY')!.verdict).toBe('hit')
    expect(byCode.get('VOLUME_FREQUENCY')!.verdict).toBe('clear')
    expect(byCode.get('PERSISTENCE')!.verdict).toBe('hit')
    // 每个 hit 的建议都是结论文本（D2），五项问句齐全
    expect(a.supplementary.every((s) => s.questionZh.length > 0)).toBe(true)
  })

  it('补充检查命中不阻断判定就绪：ready 只看五类就绪（两类独立——D1）', () => {
    const a = assessReadiness({
      readinessClasses: {
        SYSTEM_ENV: { state: 'in_place' },
        PROCESS_KNOWLEDGE: { state: 'in_place' },
        DATA_ACCESS: { state: 'in_place' },
        PEOPLE: { state: 'in_place' },
        SECURITY_COMPLIANCE: { state: 'in_place' },
      },
      supplementary: { ORCHESTRATION: 'no' },
    })
    expect(a.ready).toBe(true)
    expect(a.supplementary.find((s) => s.check === 'ORCHESTRATION')!.verdict).toBe('hit')
  })
})

describe('登记输入校验与流程摘要核对（写接口守门）', () => {
  it('合法输入通过；非法类名/非法态/dated 缺日期/非法回答逐项拒绝', () => {
    const ok = validateReadinessInput({
      readinessClasses: { PEOPLE: { state: 'dated', date: '2026-12-01' } },
      redirectFirst: 'no',
      supplementary: { JUDGMENT: 'yes' },
    })
    expect(ok.ok).toBe(true)

    const bad = validateReadinessInput({
      readinessClasses: { NOPE: { state: 'in_place' }, PEOPLE: { state: 'dated' }, DATA_ACCESS: { state: 'soon' } },
      redirectFirst: 'maybe',
      supplementary: { JUDGMENT: 'perhaps' },
    })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.problems.join()).toContain('NOPE')
      expect(bad.problems.join()).toContain('dated 但缺少日期值')
      expect(bad.problems.join()).toContain('state 非法')
      expect(bad.problems.join()).toContain('redirectFirst 须为 yes/no')
      expect(bad.problems.join()).toContain('JUDGMENT 的回答须为 yes/no')
    }
  })

  it('asIs/toBe 缺口：两字段任一未填给出核对项；同粒度由签署人看并排展示核对（机制只查非空）', () => {
    expect(processSummaryPendingItems({ asIs: '现状', toBe: '目标' })).toEqual([])
    expect(processSummaryPendingItems({ asIs: '', toBe: '目标' })).toHaveLength(1)
    expect(processSummaryPendingItems({ asIs: '  ', toBe: '' })).toHaveLength(2)
    expect(processSummaryPendingItems({}).join()).toContain('as-is')
  })
})

// ---------- 路由：登记端点、读取面、签署门禁 ----------

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bpa-readiness-'))
  process.env.BPA_STORE = join(dir, 'arch.json')
  process.env.BPA_ADMISSION_STORE = join(dir, 'admission.json')
  process.env.BPA_AUDIT_STORE = join(dir, 'audit.json')
  process.env.BPA_MATURITY_STORE = join(dir, 'maturity.json')
  mkdirSync(join(dir, 'people'))
  process.env.AGENT_IDENTITY_STORE = join(dir, 'people')
  writeFileSync(join(dir, 'people', 'people.json'), JSON.stringify({
    people: [
      { id: 'p-1', name: '张三', emails: [], active: true, source: 'seed', createdAt: 1 },
      { id: 'p-2', name: '李四', emails: [], active: true, source: 'seed', createdAt: 1 },
    ],
    nextSeq: 3,
  }))
  delete process.env.AISTUDIO_LOCAL_OPERATOR
})

afterEach(() => {
  for (const k of ['BPA_STORE', 'BPA_ADMISSION_STORE', 'BPA_AUDIT_STORE', 'BPA_MATURITY_STORE', 'AGENT_IDENTITY_STORE', 'AISTUDIO_LOCAL_OPERATOR']) delete process.env[k]
  rmSync(dir, { recursive: true, force: true })
})

function node(partial: Partial<BpaNode> & { id: string; name: string; level: 1 | 2 | 3 }): BpaNode {
  return {
    parentId: null, updatedAt: 0,
    owner: 'p-1',
    kpis: [{ name: '一次通过率', target: '≥90%' }],
    dataCompliance: 'cleared',
    majorImpact: false,
    ...partial,
  } as BpaNode
}

const CONFIG: BpaConfig = { framework: 'OES+PCF6', mapSections: ['OPERATING'], maxDepth: 6, forbidSkippingLevel: true, requireEndToEnd: false, requireL3Owner: true, requireL3Kpi: true, reviewCycleDays: 180 }

/** 就绪全登记 + 流程对照两字段齐备（签署 pilot 的准入前置）。 */
const READY_FIELDS = {
  asIs: '现状：值班人手工在 CRM 录入工单并逐单电话跟进',
  toBe: '目标：Agent 读取邮件自动建单，值班人只复核例外单',
  readiness: {
    readinessClasses: {
      SYSTEM_ENV: { state: 'in_place' },
      PROCESS_KNOWLEDGE: { state: 'in_place' },
      DATA_ACCESS: { state: 'dated', date: '2026-12-20' },
      PEOPLE: { state: 'in_place' },
      SECURITY_COMPLIANCE: { state: 'dated', date: '2026-12-15' },
    },
    redirectFirst: 'no',
    supplementary: { ORCHESTRATION: 'yes', JUDGMENT: 'yes', COACHABILITY: 'yes', VOLUME_FREQUENCY: 'yes', PERSISTENCE: 'yes' },
  },
}

/** 登记端点载荷：问卷字段在顶层（asIs/toBe/readinessClasses/redirectFirst/supplementary）。 */
const READY_PAYLOAD = { asIs: READY_FIELDS.asIs, toBe: READY_FIELDS.toBe, ...READY_FIELDS.readiness }

function seedArch(extra: Partial<BpaNode> = {}): void {
  writeArchitecture([
    node({ id: 'L1-01', name: '运营', level: 1, parentId: null, section: 'OPERATING' }),
    node({ id: 'L2-01', name: '需求管理', level: 2, parentId: 'L1-01' }),
    node({ id: 'L3-01-01-01', name: '全清节点', level: 3, parentId: 'L2-01', ...extra }),
  ], CONFIG)
}

/** 测试侧取账：坏档直接抛，避免把「读不到」当成空账。 */
function storeRecords(): BpaAdmissionRecord[] {
  const read = readAdmissionStore()
  if (!read.available) throw new Error(`准入账不可读：${read.problem}`)
  return read.records
}

async function listen(): Promise<{ port: number; close: () => void }> {
  const app = new Koa()
  app.use(bodyParser())
  app.use(async (ctx, next) => {
    const actor = ctx.get('x-test-actor')
    if (actor) ctx.state.user = { id: actor, username: actor, role: 'super_admin' }
    await next()
  })
  app.use(bpaRoutes.routes())
  const server = createServer(app.callback())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address() as { port: number }
  return { port, close: () => server.close() }
}

async function req(port: number, method: string, path: string, payload?: unknown, as?: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(as ? { 'x-test-actor': as } : {}) },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

describe('PUT /api/bpa/admission/:nodeId/readiness（就绪登记面）', () => {
  it('未登录 401；输入非法 400 problems；节点不存在 404；架构坏档 503', async () => {
    seedArch()
    const first = await listen()
    try {
      const anon = await req(first.port, 'PUT', '/api/bpa/admission/L3-01-01-01/readiness', { readinessClasses: {} })
      expect(anon.status).toBe(401)
      const bad = await req(first.port, 'PUT', '/api/bpa/admission/L3-01-01-01/readiness', { readinessClasses: { PEOPLE: { state: 'dated' } } }, 'p-1')
      expect(bad.status).toBe(400)
      expect((bad.body.problems as string[]).join()).toContain('dated 但缺少日期值')
      const missing = await req(first.port, 'PUT', '/api/bpa/admission/L3-99-99-99/readiness', {}, 'p-1')
      expect(missing.status).toBe(404)
    } finally { first.close() }

    writeFileSync(process.env.BPA_STORE!, '{ broken json', 'utf8')
    const second = await listen()
    try {
      const broken = await req(second.port, 'PUT', '/api/bpa/admission/L3-01-01-01/readiness', {}, 'p-1')
      expect(broken.status).toBe(503)
      expect(broken.body.code).toBe('bpa_store_unavailable')
    } finally { second.close() }
  })

  it('登记成功：落盘保留 registeredBy/registeredAt，GET /admission 按新登记判定', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'PUT', '/api/bpa/admission/L3-01-01-01/readiness', READY_PAYLOAD, 'p-1')
      expect(status).toBe(200)
      expect(body.registeredBy).toBe('p-1')
      expect(typeof body.registeredAt).toBe('number')
      const readiness = body.readiness as Record<string, unknown>
      expect(readiness.ready).toBe(true)
      // 落盘可对账：节点字段含登记与两摘要
      const raw = JSON.parse(readFileSync(process.env.BPA_STORE!, 'utf8')) as { nodes: BpaNode[] }
      const saved = raw.nodes.find((n) => n.id === 'L3-01-01-01')!
      expect(saved.asIs).toContain('值班人')
      expect(saved.toBe).toContain('Agent')
      expect(saved.readiness?.registeredBy).toBe('p-1')
      // 读取面返回就绪问卷
      const get = await req(port, 'GET', '/api/bpa/admission')
      const row = (get.body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      expect(row.asIs).toContain('值班人')
      expect((row.readiness as Record<string, unknown>).ready).toBe(true)
    } finally { close() }
  })

  it('登记整体替换：二次登记不带旧键，旧类回到缺（问卷是快照）', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      await req(port, 'PUT', '/api/bpa/admission/L3-01-01-01/readiness', READY_PAYLOAD, 'p-1')
      await req(port, 'PUT', '/api/bpa/admission/L3-01-01-01/readiness', { readinessClasses: { SYSTEM_ENV: { state: 'in_place' } } }, 'p-2')
      const get = await req(port, 'GET', '/api/bpa/admission')
      const row = (get.body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      const readiness = row.readiness as { ready: boolean; classes: Array<{ cls: string; state: string }> }
      expect(readiness.ready).toBe(false)
      const byCls = new Map(readiness.classes.map((c) => [c.cls, c.state]))
      expect(byCls.get('SYSTEM_ENV')).toBe('in_place')
      expect(byCls.get('PEOPLE')).toBe('missing')
    } finally { close() }
  })

  it('登记会刷新节点版本：此前 pilot 签署随之变 stale（节点事实已变）', async () => {
    seedArch({ updatedAt: 100 })
    const { port, close } = await listen()
    try {
      await req(port, 'PUT', '/api/bpa/admission/L3-01-01-01/readiness', READY_PAYLOAD, 'p-1')
      const sign = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '就绪全登记且试点价值高' }, 'p-1')
      expect(sign.status).toBe(200)
      const before = await req(port, 'GET', '/api/bpa/admission')
      const rowBefore = (before.body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      expect(rowBefore.signatureState).toBe('valid')

      await req(port, 'PUT', '/api/bpa/admission/L3-01-01-01/readiness', { readinessClasses: { PEOPLE: { state: 'in_place' } } }, 'p-1')
      const after = await req(port, 'GET', '/api/bpa/admission')
      const rowAfter = (after.body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      expect(rowAfter.signatureState).toBe('stale')
    } finally { close() }
  })
})

describe('签署 pilot 的就绪与流程对照门禁', () => {
  it('就绪未登记（未登记=无法判定）：签 pilot → 409 readiness_incomplete，待补清单含五类', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '排除规则全清申请试点' }, 'p-1')
      expect(status).toBe(409)
      expect(body.code).toBe('readiness_incomplete')
      const problems = body.problems as string[]
      expect(problems.join()).toContain('就绪·系统与环境')
      expect(problems.join()).toContain('就绪·安全与合规')
      // 流程摘要未填也在同一待补清单
      expect(problems.join()).toContain('as-is')
      // 拒签不落账
      expect(storeRecords()).toHaveLength(0)
    } finally { close() }
  })

  it('就绪有缺（其一 missing）+ asIs/toBe 缺一：409 待补清单合并就绪与摘要缺口', async () => {
    seedArch({
      asIs: '现状：手工处理',
      readiness: {
        readinessClasses: {
          SYSTEM_ENV: { state: 'in_place' },
          PROCESS_KNOWLEDGE: { state: 'in_place' },
          DATA_ACCESS: { state: 'in_place' },
          PEOPLE: { state: 'missing' },
          SECURITY_COMPLIANCE: { state: 'in_place' },
        },
      },
    })
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '排除规则全清申请试点' }, 'p-1')
      expect(status).toBe(409)
      const problems = body.problems as string[]
      expect(problems.join()).toContain('就绪·人员')
      expect(problems.join()).toContain('to-be')
      expect(problems.join()).not.toContain('就绪·系统与环境')
    } finally { close() }
  })

  it('就绪全登记 + 两摘要齐备 + 排除全清：签 pilot 成功，记录带就绪快照与并排摘要', async () => {
    seedArch(READY_FIELDS)
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '就绪五类全登记，两摘要已并排核对' }, 'p-1')
      expect(status).toBe(200)
      const record = body.record as Record<string, unknown>
      const snapshot = record.readinessSnapshot as { ready: boolean }
      expect(snapshot.ready).toBe(true)
      expect(record.asIs).toContain('值班人')
      expect(record.toBe).toContain('Agent')
      expect(storeRecords()).toHaveLength(1)
    } finally { close() }
  })

  it('deferred 不受就绪门禁限制：就绪全缺也能签暂缓并落账', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'deferred', reason: '就绪五类都还没登记，先暂缓' }, 'p-1')
      expect(status).toBe(200)
      expect((body.record as Record<string, unknown>).conclusion).toBe('deferred')
      expect(storeRecords()).toHaveLength(1)
    } finally { close() }
  })

  it('排除规则未清与就绪未清同在：409 待补清单合并两类缺口', async () => {
    seedArch({ readiness: { readinessClasses: { PEOPLE: { state: 'missing' } } }, kpis: [] })
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '排除规则全清申请试点' }, 'p-1')
      expect(status).toBe(409)
      expect(body.code).toBe('admission_blocked')
      const problems = body.problems as string[]
      expect(problems.join()).toContain('未登记任何指标')
      expect(problems.join()).toContain('就绪·人员')
    } finally { close() }
  })

  it('存量已签 pilot 不失效：签署状态判定不含就绪维度，旧记录（无就绪快照）仍 valid', async () => {
    seedArch({ updatedAt: 100 })
    const { port, close } = await listen()
    try {
      await req(port, 'PUT', '/api/bpa/admission/L3-01-01-01/readiness', READY_PAYLOAD, 'p-1')
      const sign = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '就绪五类全登记，两摘要已并排核对' }, 'p-1')
      expect(sign.status).toBe(200)
      // 模拟旧客户端/旧节点：直接抹掉节点就绪登记（历史记录不回填、不失效）
      const raw = JSON.parse(readFileSync(process.env.BPA_STORE!, 'utf8')) as { nodes: BpaNode[] }
      for (const n of raw.nodes) delete n.readiness
      writeFileSync(process.env.BPA_STORE!, JSON.stringify(raw))
      const get = await req(port, 'GET', '/api/bpa/admission')
      const row = (get.body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      // 签署仍有效：版本未变、排除规则仍全清；就绪维度不影响签署状态
      expect(row.signatureState).toBe('valid')
      const latest = row.latest as Record<string, unknown>
      expect(latest.conclusion).toBe('pilot')
    } finally { close() }
  })
})
