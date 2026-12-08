// 场景准入路由守门（B2，2026-11-28）：读取面三态、签署登录身份、冒填不生效、
// blocked 签 pilot 409、追加式留痕、节点新字段透传（B3）。fixture 全 tmp 隔离。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Koa from 'koa'
import bodyParser from '@koa/bodyparser'
import bpaRoutes from '../bpa-controller'
import { readAdmissionStore, type BpaAdmissionRecord } from '../bpa-admission-store'
import { writeArchitecture } from '../bpa-store'
import type { BpaConfig, BpaNode } from '../bpa-types'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bpa-admission-routes-'))
  process.env.BPA_STORE = join(dir, 'arch.json')
  process.env.BPA_ADMISSION_STORE = join(dir, 'admission.json')
  process.env.BPA_AUDIT_STORE = join(dir, 'audit.json')
  process.env.BPA_MATURITY_STORE = join(dir, 'maturity.json')
  // 自然人名单：p-1 张三 / p-2 李四 在岗，p-9 离岗
  mkdirSync(join(dir, 'people'))
  process.env.AGENT_IDENTITY_STORE = join(dir, 'people')
  writeFileSync(join(dir, 'people', 'people.json'), JSON.stringify({
    people: [
      { id: 'p-1', name: '张三', emails: [], active: true, source: 'seed', createdAt: 1 },
      { id: 'p-2', name: '李四', emails: [], active: true, source: 'seed', createdAt: 1 },
      { id: 'p-9', name: '旧人', emails: [], active: false, source: 'seed', createdAt: 1, deactivatedAt: 2, deactivatedBy: 'p-1', deactivatedReason: '离职' },
    ],
    nextSeq: 4,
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

/** 批一（2026-12-08）：就绪五类全登记 + 流程对照两字段——签署 pilot 的准入前置（spec 变更2）。 */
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

function seedArch(): void {
  writeArchitecture([
    node({ id: 'L1-01', name: '运营', level: 1, parentId: null, section: 'OPERATING' }),
    node({ id: 'L2-01', name: '需求管理', level: 2, parentId: 'L1-01' }),
    node({ id: 'L3-01-01-01', name: '全清节点', level: 3, parentId: 'L2-01', ...READY_FIELDS }),
    node({ id: 'L3-02-01-01', name: '缺指标节点', level: 3, parentId: 'L2-01', kpis: [] }),
    node({ id: 'L3-03-01-01', name: '合规待核节点', level: 3, parentId: 'L2-01', dataCompliance: 'pending' }),
  ], CONFIG)
}

/** 带版本的全清节点架构：用于验证签署与节点 updatedAt 的绑定。 */
function seedVersionedArch(): void {
  writeArchitecture([
    node({ id: 'L1-01', name: '运营', level: 1, parentId: null, section: 'OPERATING', updatedAt: 10 }),
    node({ id: 'L2-01', name: '需求管理', level: 2, parentId: 'L1-01', updatedAt: 20 }),
    node({ id: 'L3-01-01-01', name: '全清节点', level: 3, parentId: 'L2-01', updatedAt: 100, ...READY_FIELDS }),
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
  // 测试身份中间件：x-test-actor 头 → ctx.state.user（workunit-routes 先例同款）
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
    headers: {
      'content-type': 'application/json',
      ...(as ? { 'x-test-actor': as } : {}),
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

describe('GET /api/bpa/admission（读取面）', () => {
  it('逐节点返回四条规则三态与推导结论；在岗名单可用', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'GET', '/api/bpa/admission')
      expect(status).toBe(200)
      expect(body.ok).toBe(true)
      expect(body.peopleAvailable).toBe(true)
      expect(body.architectureAvailable).toBe(true)
      expect(body.storeAvailable).toBe(true)
      // 可用时不出现原因字段（omit when available）
      expect(body.architectureProblem).toBeUndefined()
      expect(body.storeProblem).toBeUndefined()
      const nodes = body.nodes as Array<Record<string, unknown>>
      expect(nodes).toHaveLength(5)
      const byId = new Map(nodes.map((n) => [n.nodeId as string, n]))
      expect((byId.get('L3-01-01-01')!)).toMatchObject({ derived: 'eligible', pendingItems: [] })
      // 未签署且节点无有效版本（updatedAt=0）：状态未知，不伪装成 missing/valid
      expect(byId.get('L3-01-01-01')!).toMatchObject({ nodeUpdatedAt: 0, signatureState: 'unknown', latest: null })
      const noKpi = byId.get('L3-02-01-01')!
      expect(noKpi.derived).toBe('blocked')
      expect((noKpi.pendingItems as string[]).join()).toContain('未登记任何指标')
      const pending = byId.get('L3-03-01-01')!
      expect(pending.derived).toBe('blocked')
      expect((pending.rules as Array<{ rule: string; verdict: string }>).find((r) => r.rule === 'DATA_UNLAWFUL')?.verdict).toBe('hit')
    } finally { close() }
  })

  it('自然人名单读不到：peopleAvailable=false，主责规则如实无法判定而非命中', async () => {
    seedArch()
    // 损坏的名单文件才触发「读失败」；目录缺失是空名单（ENOENT 按空账），不伪装成读不到
    writeFileSync(join(dir, 'people', 'people.json'), '{ broken json')
    const { port, close } = await listen()
    try {
      const { body } = await req(port, 'GET', '/api/bpa/admission')
      expect(body.peopleAvailable).toBe(false)
      const first = (body.nodes as Array<Record<string, unknown>>)[0]
      const owner = (first.rules as Array<{ rule: string; verdict: string; detail: string }>).find((r) => r.rule === 'OWNER_MISSING')!
      expect(owner.verdict).toBe('undetermined')
      expect(owner.detail).toContain('读不到')
    } finally { close() }
  })

  it('坏档：storeAvailable=false、签署状态 unknown；追加写 500 且不返回成功', async () => {
    seedVersionedArch()
    writeFileSync(process.env.BPA_ADMISSION_STORE!, '{ broken json', 'utf8')
    const { port, close } = await listen()
    try {
      const get = await req(port, 'GET', '/api/bpa/admission')
      expect(get.status).toBe(200)
      expect(get.body.architectureAvailable).toBe(true)
      expect(get.body.storeAvailable).toBe(false)
      expect(typeof get.body.storeProblem).toBe('string')
      expect(get.body.storeProblem).toBe('准入签署账解析失败（内容不是合法 JSON 或缺少 records 数组）')
      expect(get.body.architectureProblem).toBeUndefined()
      const nodes = get.body.nodes as Array<Record<string, unknown>>
      expect(nodes).toHaveLength(3)
      for (const row of nodes) {
        // 节点有有效版本，但账读不到 → unknown（不是 missing，更不能是 valid）
        expect(row.latest).toBeNull()
        expect(row.signatureState).toBe('unknown')
      }
      const sign = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign',
        { conclusion: 'pilot', reason: '四条全清，试点价值高' }, 'p-1')
      expect(sign.status).toBe(500)
      expect(sign.body.ok).toBe(false)
      // 坏档原样保留，没有被「空账 + 新记录」覆盖
      expect(readFileSync(process.env.BPA_ADMISSION_STORE!, 'utf8')).toBe('{ broken json')
    } finally { close() }
  })

  it('架构坏档：architectureAvailable=false、原因可见，节点不可评估（不伪装成空架构可用）', async () => {
    writeFileSync(process.env.BPA_STORE!, '{ broken json', 'utf8')
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'GET', '/api/bpa/admission')
      expect(status).toBe(200)
      expect(body.architectureAvailable).toBe(false)
      expect(typeof body.architectureProblem).toBe('string')
      expect(body.architectureProblem).toBe('BPA 架构文件解析失败（不是合法 JSON 或 nodes 不是数组）')
      expect(body.storeAvailable).toBe(true)
      expect(body.storeProblem).toBeUndefined()
      expect(body.nodes).toEqual([])
    } finally { close() }
  })
})

describe('POST /api/bpa/admission/:nodeId/sign（签署面）', () => {
  it('未登录 401', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '四条全清，试点价值高' })
      expect(status).toBe(401)
      expect((body as { code?: string }).code).toBe('authenticated_actor_required')
    } finally { close() }
  })

  it('登录签署 pilot：记录签署人=登录身份、快照四条、账本落盘；请求体冒填 signedBy 不生效', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign',
        { conclusion: 'pilot', reason: '四条全清，试点价值高', signedBy: 'ghost' }, 'p-1')
      expect(status).toBe(200)
      const record = body.record as Record<string, unknown>
      expect(record.signedBy).toBe('p-1')
      expect(record.signedBy).not.toBe('ghost')
      expect((record.rulesSnapshot as unknown[])).toHaveLength(4)
      expect(record.pendingItems).toEqual([])
      expect(existsSync(process.env.BPA_ADMISSION_STORE!)).toBe(true)
    } finally { close() }
  })

  it('blocked 节点签 pilot → 409 admission_blocked，problems=待补清单', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'POST', '/api/bpa/admission/L3-02-01-01/sign',
        { conclusion: 'pilot', reason: '指标基线缺口我马上补齐后再申请试点' }, 'p-1')
      expect(status).toBe(409)
      expect((body as { code?: string }).code).toBe('admission_blocked')
      expect((body.problems as string[]).join()).toContain('未登记任何指标')
      // 拒签不落账
      expect(storeRecords()).toHaveLength(0)
    } finally { close() }
  })

  it('blocked 节点签 deferred → 放行，待补清单入账（暂缓是人的决定，不要求先补齐）', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'POST', '/api/bpa/admission/L3-02-01-01/sign',
        { conclusion: 'deferred', reason: '基线缺口短期补不上，先签署暂缓' }, 'p-2')
      expect(status).toBe(200)
      const record = body.record as Record<string, unknown>
      expect(record.conclusion).toBe('deferred')
      expect(record.signedBy).toBe('p-2')
      expect((record.pendingItems as string[]).join()).toContain('未登记任何指标')
    } finally { close() }
  })

  it('追加式：同节点两次签署留两条记录，GET 返回 latest=后签的', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'deferred', reason: '先等预算批复到位，暂缓推进' }, 'p-1')
      await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '预算已批复到位，现在可以进入试点' }, 'p-2')
      expect(storeRecords()).toHaveLength(2)
      const { body } = await req(port, 'GET', '/api/bpa/admission')
      const first = (body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      const latest = first.latest as Record<string, unknown>
      expect(latest.conclusion).toBe('pilot')
      expect(latest.signedBy).toBe('p-2')
    } finally { close() }
  })

  it('签署绑定节点版本：记录带 nodeUpdatedAt；节点改版后 signatureState 变 stale', async () => {
    seedVersionedArch()
    const { port, close } = await listen()
    try {
      const sign = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign',
        { conclusion: 'pilot', reason: '四条全清，试点价值高' }, 'p-1')
      expect(sign.status).toBe(200)
      expect((sign.body.record as Record<string, unknown>).nodeUpdatedAt).toBe(100)

      const before = await req(port, 'GET', '/api/bpa/admission')
      const rowBefore = (before.body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      expect(rowBefore).toMatchObject({ nodeUpdatedAt: 100, signatureState: 'valid' })

      // 节点内容改版：upsert 会刷新 updatedAt，旧签署不再代表当前节点
      const put = await req(port, 'PUT', '/api/bpa/node', {
        node: node({ id: 'L3-01-01-01', name: '全清节点', level: 3, parentId: 'L2-01' }),
      }, 'p-1')
      expect(put.status).toBe(200)

      const after = await req(port, 'GET', '/api/bpa/admission')
      const rowAfter = (after.body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      expect(rowAfter.signatureState).toBe('stale')
      expect(rowAfter.nodeUpdatedAt as number).toBeGreaterThan(100)
    } finally { close() }
  })

  it('reason 过短 400；conclusion 非法 400', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const short = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '好的' }, 'p-1')
      expect(short.status).toBe(400)
      const bad = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'maybe', reason: '理由写够十个字以上' }, 'p-1')
      expect(bad.status).toBe(400)
      expect(storeRecords()).toHaveLength(0)
    } finally { close() }
  })

  it('架构坏档签署：503 bpa_store_unavailable 且不落账（不混同节点不存在）', async () => {
    writeFileSync(process.env.BPA_STORE!, '{ broken json', 'utf8')
    const { port, close } = await listen()
    try {
      const sign = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign',
        { conclusion: 'pilot', reason: '四条全清，试点价值高' }, 'p-1')
      expect(sign.status).toBe(503)
      expect(sign.body.ok).toBe(false)
      expect(sign.body.code).toBe('bpa_store_unavailable')
      expect(storeRecords()).toHaveLength(0)
    } finally { close() }
  })

  it('架构可读但节点不存在：404 not_found（源可用时才报节点缺失）', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const missing = await req(port, 'POST', '/api/bpa/admission/L3-99-99-99/sign',
        { conclusion: 'pilot', reason: '这里的理由写得足够长，能够通过长度校验' }, 'p-1')
      expect(missing.status).toBe(404)
      expect(missing.body.code).toBe('not_found')
      expect(storeRecords()).toHaveLength(0)
    } finally { close() }
  })

  it('登录身份不是在岗自然人也能签吗——不：签署人须为在岗自然人（与责任卡同纪律）', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      // p-9 在名单里但已离岗：签署应被拒
      const { status } = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '四条全清，试点价值高' }, 'p-9')
      expect(status).toBe(400)
      // 完全不在名单的人同样拒
      const r2 = await req(port, 'POST', '/api/bpa/admission/L3-01-01-01/sign', { conclusion: 'pilot', reason: '四条全清，试点价值高' }, 'ghost')
      expect(r2.status).toBe(400)
      expect(storeRecords()).toHaveLength(0)
    } finally { close() }
  })
})

describe('B3 节点新字段透传', () => {
  it('PUT /node 带场景准入字段：落盘保留、GET /admission 按新字段判定', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      const put = await req(port, 'PUT', '/api/bpa/node', {
        node: node({
          id: 'L3-01-01-01', name: '全清节点', level: 3, parentId: 'L2-01',
          trigger: '客户提交需求后由值班人启动',
          dataSources: 'CRM 工单库，日级新鲜度',
          majorImpact: true, reviewer: 'p-2',
        }),
      }, 'p-1')
      expect(put.status).toBe(200)
      // 落盘保留（存档文件里能读出新字段）
      const raw = JSON.parse(readFileSync(process.env.BPA_STORE!, 'utf8')) as { nodes: BpaNode[] }
      const saved = raw.nodes.find((n) => n.id === 'L3-01-01-01')!
      expect(saved.trigger).toContain('值班人')
      expect(saved.majorImpact).toBe(true)
      // GET /admission 按新字段判定：重大影响有复核人 → 仍 eligible
      const { body } = await req(port, 'GET', '/api/bpa/admission')
      const first = (body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      expect(first.derived).toBe('eligible')
    } finally { close() }
  })

  it('编辑改名不丢准入字段（探查警告的保存重建问题，服务端透传面验证）', async () => {
    seedArch()
    const { port, close } = await listen()
    try {
      // 先带字段写入
      await req(port, 'PUT', '/api/bpa/node', {
        node: node({ id: 'L3-01-01-01', name: '旧名', level: 3, parentId: 'L2-01', trigger: '触发条件A', dataCompliance: 'pending' }),
      }, 'p-1')
      // 再只改名重存（客户端 save() 只发它认识的字段时的最坏情况——服务端不替客户端补字段，
      // 但 upsert 是整体替换：字段来自请求体。这里验证「请求体带字段的改名」不丢）
      await req(port, 'PUT', '/api/bpa/node', {
        node: node({ id: 'L3-01-01-01', name: '新名', level: 3, parentId: 'L2-01', trigger: '触发条件A', dataCompliance: 'pending' }),
      }, 'p-1')
      const raw = JSON.parse(readFileSync(process.env.BPA_STORE!, 'utf8')) as { nodes: BpaNode[] }
      const saved = raw.nodes.find((n) => n.id === 'L3-01-01-01')!
      expect(saved.name).toBe('新名')
      expect(saved.trigger).toBe('触发条件A')
      expect(saved.dataCompliance).toBe('pending')
      // 合规待核 → admission 判 hit
      const { body } = await req(port, 'GET', '/api/bpa/admission')
      const first = (body.nodes as Array<Record<string, unknown>>).find((n) => n.nodeId === 'L3-01-01-01')!
      expect(first.derived).toBe('blocked')
    } finally { close() }
  })
})

// —— KPI → 度量草稿（Task 2，2026-12-02）：BPA 仍是 KPI 正本，这里只读不写 ——

/** 草稿路由夹具：可转换的 L3，以及不可机读/缺单位/单位冲突/重名/非 L3 节点。 */
function seedKpiArch(): void {
  writeArchitecture([
    node({ id: 'L1-01', name: '运营', level: 1, parentId: null, section: 'OPERATING' }),
    node({ id: 'L2-01', name: '需求管理', level: 2, parentId: 'L1-01' }),
    node({
      id: 'L3-02-01-01', name: '交付闭环', level: 3, parentId: 'L2-01', updatedAt: 42,
      kpis: [{ name: '交付周期', target: '≤24', unit: 'h' }],
    }),
    node({ id: 'L3-02-02-01', name: '模糊目标', level: 3, parentId: 'L2-01', kpis: [{ name: '响应速度', target: '尽快', unit: 'h' }] }),
    node({ id: 'L3-02-03-01', name: '缺单位', level: 3, parentId: 'L2-01', kpis: [{ name: '交付周期', target: '≤24' }] }),
    node({ id: 'L3-02-04-01', name: '单位冲突', level: 3, parentId: 'L2-01', kpis: [{ name: '交付周期', target: '≤24h', unit: 'min' }] }),
    node({
      id: 'L3-02-05-01', name: '重名指标', level: 3, parentId: 'L2-01',
      kpis: [
        { name: '交付周期', target: '≤24', unit: 'h' },
        { name: '交付周期', target: '≤48', unit: 'h' },
      ],
    }),
  ], CONFIG)
}

describe('GET /api/bpa/admission/:nodeId/kpi-draft（度量草稿面）', () => {
  it('成功：字段逐字复制 BPA 正本，sourceRef 带节点版本，不含 measureId', async () => {
    seedKpiArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'GET',
        `/api/bpa/admission/L3-02-01-01/kpi-draft?kpiId=${encodeURIComponent('交付周期')}`)
      expect(status).toBe(200)
      expect(body).toEqual({
        ok: true,
        measure: {
          name: '交付周期',
          definition: '交付闭环 / 交付周期：≤24',
          unit: 'h',
          operator: 'lte',
          baseline: null,
          target: 24,
          sourceRef: 'bpa://L3-02-01-01/kpis/%E4%BA%A4%E4%BB%98%E5%91%A8%E6%9C%9F?version=42',
        },
      })
      // measureId 由 Outcome 表单在人工确认后分配，草稿不预先占用
      expect((body.measure as Record<string, unknown>).measureId).toBeUndefined()
    } finally { close() }
  })

  it('kpiId 缺失或 trim 后为空：400 invalid_input', async () => {
    seedKpiArch()
    const { port, close } = await listen()
    try {
      const missing = await req(port, 'GET', '/api/bpa/admission/L3-02-01-01/kpi-draft')
      expect(missing.status).toBe(400)
      expect(missing.body.code).toBe('invalid_input')
      const blank = await req(port, 'GET', '/api/bpa/admission/L3-02-01-01/kpi-draft?kpiId=%20%20')
      expect(blank.status).toBe(400)
      expect(blank.body.code).toBe('invalid_input')
    } finally { close() }
  })

  it('架构坏档：503 bpa_store_unavailable（不混同节点不存在）', async () => {
    writeFileSync(process.env.BPA_STORE!, '{ broken json', 'utf8')
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'GET',
        `/api/bpa/admission/L3-02-01-01/kpi-draft?kpiId=${encodeURIComponent('交付周期')}`)
      expect(status).toBe(503)
      expect(body.code).toBe('bpa_store_unavailable')
    } finally { close() }
  })

  it('节点不存在 404 not_found；KPI 不存在 404 kpi_not_found（两者分开）', async () => {
    seedKpiArch()
    const { port, close } = await listen()
    try {
      const noNode = await req(port, 'GET', `/api/bpa/admission/L3-99-99-99/kpi-draft?kpiId=${encodeURIComponent('交付周期')}`)
      expect(noNode.status).toBe(404)
      expect(noNode.body.code).toBe('not_found')
      const noKpi = await req(port, 'GET', `/api/bpa/admission/L3-02-01-01/kpi-draft?kpiId=${encodeURIComponent('不存在')}`)
      expect(noKpi.status).toBe(404)
      expect(noKpi.body.code).toBe('kpi_not_found')
    } finally { close() }
  })

  it('同名 KPI：409 kpi_ambiguous，不取第一条', async () => {
    seedKpiArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'GET',
        `/api/bpa/admission/L3-02-05-01/kpi-draft?kpiId=${encodeURIComponent('交付周期')}`)
      expect(status).toBe(409)
      expect(body.code).toBe('kpi_ambiguous')
    } finally { close() }
  })

  it('目标不可机读/缺单位/单位冲突：422 invalid_measure_target，problems 带纯函数原因', async () => {
    seedKpiArch()
    const { port, close } = await listen()
    try {
      const fuzzy = await req(port, 'GET', `/api/bpa/admission/L3-02-02-01/kpi-draft?kpiId=${encodeURIComponent('响应速度')}`)
      expect(fuzzy.status).toBe(422)
      expect(fuzzy.body.code).toBe('invalid_measure_target')
      expect(fuzzy.body.problems).toEqual(['目标须为比较符＋数值＋可选单位，其他文本请人工建模'])
      const noUnit = await req(port, 'GET', `/api/bpa/admission/L3-02-03-01/kpi-draft?kpiId=${encodeURIComponent('交付周期')}`)
      expect(noUnit.status).toBe(422)
      expect(noUnit.body.code).toBe('invalid_measure_target')
      expect(noUnit.body.problems).toEqual(['KPI 未登记单位，不能猜测'])
      const mismatch = await req(port, 'GET', `/api/bpa/admission/L3-02-04-01/kpi-draft?kpiId=${encodeURIComponent('交付周期')}`)
      expect(mismatch.status).toBe(422)
      expect(mismatch.body.code).toBe('invalid_measure_target')
      expect((mismatch.body.problems as string[]).join()).toContain('不一致')
    } finally { close() }
  })

  it('非 L3 节点：422 not_scenario（与准入面板只列 L3 一致）', async () => {
    seedKpiArch()
    const { port, close } = await listen()
    try {
      const { status, body } = await req(port, 'GET',
        `/api/bpa/admission/L2-01/kpi-draft?kpiId=${encodeURIComponent('一次通过率')}`)
      expect(status).toBe(422)
      expect(body.code).toBe('not_scenario')
    } finally { close() }
  })
})
