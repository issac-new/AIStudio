// overlay/custom/server/approval-inbox/__tests__/pending-controller.test.ts
// P1 审批收件箱守门：pending 聚合形状 + decide 前缀路由 + 历史落账 + 参数校验。
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest'
import { createServer } from 'http'
import Koa from 'koa'
import type { AddressInfo } from 'net'
import { readFileSync, mkdirSync, existsSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { PlatformPrincipal } from '../../../platform/contracts/identity'

const LOG_FILE_BEFORE = process.env.HERMES_APPROVALS_LOG_FILE
const REVIEW_DIR_BEFORE = process.env.HERMES_REVIEW_DIR
const HUMAN_GATE_STORE_BEFORE = process.env.HUMAN_GATE_STORE
// 聚合里的看板决策源会扫板（2026-12-05 N38）：本文件三个 describe 各自起服务，家目录在模块级
// 钉到空路径，测试才不会读真实 ~/.hermes（路径不需要存在，扫板只做存在性判断、不建目录）。
const KANBAN_HOME_BEFORE = process.env.HERMES_KANBAN_HOME
process.env.HERMES_KANBAN_HOME = `/tmp/p1-kanban-home-${process.pid}`
afterAll(() => {
  if (KANBAN_HOME_BEFORE) process.env.HERMES_KANBAN_HOME = KANBAN_HOME_BEFORE
  else delete process.env.HERMES_KANBAN_HOME
})

async function fetchJson(base: string, path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, init)
  return { status: res.status, body: await res.json() as Record<string, unknown> }
}

describe('审批收件箱 REST（/api/approvals）', () => {
  let base: string
  let server: ReturnType<typeof createServer>
  let currentUser: PlatformPrincipal | undefined

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()))
    if (LOG_FILE_BEFORE) process.env.HERMES_APPROVALS_LOG_FILE = LOG_FILE_BEFORE
    else delete process.env.HERMES_APPROVALS_LOG_FILE
    if (REVIEW_DIR_BEFORE) process.env.HERMES_REVIEW_DIR = REVIEW_DIR_BEFORE
    else delete process.env.HERMES_REVIEW_DIR
    if (HUMAN_GATE_STORE_BEFORE) process.env.HUMAN_GATE_STORE = HUMAN_GATE_STORE_BEFORE
    else delete process.env.HUMAN_GATE_STORE
  })

  beforeEach(async () => {
    currentUser = { id: 1, username: 'qa-lead', role: 'super_admin', status: 'active' }
    process.env.HERMES_APPROVALS_LOG_FILE = `/tmp/p1-approvals-log-${process.pid}-${Date.now()}.json`
    process.env.HERMES_REVIEW_DIR = `/tmp/p1-review-dir-${process.pid}-${Date.now()}`
    process.env.HERMES_APPROVALS_QUEUE_DIR = `/tmp/p1-approvals-queue-${process.pid}-${Date.now()}`
    process.env.HUMAN_GATE_STORE = `/tmp/p1-human-gate-${process.pid}-${Date.now()}.json`
    mkdirSync(process.env.HERMES_APPROVALS_QUEUE_DIR, { recursive: true })
    const { approvalsRoutes } = await import('../pending-controller')
    const { openReview } = await import('../../review/review-store')
    // 造一张待审评审卡 + 一张已裁决卡
    openReview({ reviewId: 'rev-pending-1', taskId: 't_100', domain: 'baseline', baseRef: 'main' })
    openReview({ reviewId: 'rev-done-1', taskId: 't_101', domain: 'uncommitted' })
    const { setVerdict } = await import('../../review/review-store')
    setVerdict('rev-done-1', 'approve', '已过', 'tester')

    const app = new Koa()
    app.use(async (ctx, next) => {
      if (currentUser) (ctx.state as { user?: PlatformPrincipal }).user = currentUser
      await next()
    })
    app.use(async (ctx, next) => {
      if (ctx.method === 'POST') {
        const chunks: Buffer[] = []
        for await (const c of ctx.req) chunks.push(c as Buffer)
        try { ctx.request.body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { ctx.request.body = {} }
      }
      await next()
    })
    app.use(approvalsRoutes.routes())
    server = createServer(app.callback())
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  it('GET /pending：评审未裁决卡在列、已裁决卡不在列（fleet 源缺省不阻断）', async () => {
    const { status, body } = await fetchJson(base, '/api/approvals/pending')
    expect(status).toBe(200)
    const items = body.items as Array<{ id: string; kind: string; taskId?: string }>
    const ids = items.map((i) => i.id)
    expect(ids).toContain('review:rev-pending-1')
    expect(ids).not.toContain('review:rev-done-1')
    const pending = items.find((i) => i.id === 'review:rev-pending-1')!
    expect(pending.kind).toBe('review')
    expect(pending.taskId).toBe('t_100')
  })

  it('POST /decide：review approve 落裁决 + 历史含操作人/对象/结果', async () => {
    const decide = await fetchJson(base, '/api/approvals/review:rev-pending-1/decide', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', note: '准出' }),
    })
    expect(decide.status).toBe(200)
    expect(decide.body.ok).toBe(true)

    const hist = await fetchJson(base, '/api/approvals/history')
    const entries = hist.body.entries as Array<{ actor: string; targetId: string; decision: string; note?: string }>
    const mine = entries.find((e) => e.targetId === 'rev-pending-1')
    expect(mine?.actor).toBe('qa-lead')
    expect(mine?.decision).toBe('approve')
    expect(mine?.note).toBe('准出')
    expect(mine?.targetTitle).toBe('t_100')
  })

  it('重复裁决 409（一次定音）；非法前缀 400；comment 不可经收件箱提交', async () => {
    await fetchJson(base, '/api/approvals/review:rev-pending-1/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    })
    const again = await fetchJson(base, '/api/approvals/review:rev-pending-1/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    })
    expect(again.status).toBe(409)
    const bad = await fetchJson(base, '/api/approvals/unknown:1/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    })
    expect(bad.status).toBe(400)
    const comment = await fetchJson(base, '/api/approvals/review:rev-done-1/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'comment' }),
    })
    expect(comment.status).toBe(400)
  })

  it('N02：history 支持 targetId 精确反查（窗口外记录不得误判未落账）', async () => {
    // 2026-11-04 N02 清偿：驱动曾用 /history?limit=50 + grep 判「批准是否落账」，
    // 台账一长目标行滚出窗口即误判 g5-approval-history-missing（run26 实锤）。
    // 本用例锁定：按 targetId 查询必须在截断之前过滤，且只返回该对象记录。
    const { createRequest } = await import('../human-gate')
    createRequest({ runId: 'run-n02', cardId: 't_n02_target', title: 'G5 发布准出（N02）', requestedBy: 'qa-lead' })
    const ok = await fetchJson(base, '/api/approvals/hgate:run-n02:t_n02_target/decide', {
      method: 'POST', body: JSON.stringify({ decision: 'approve', note: 'N02 精确反查' }),
    })
    expect(ok.status).toBe(200)

    const hit = await fetchJson(base, '/api/approvals/history?targetId=t_n02_target&limit=1')
    expect(hit.status).toBe(200)
    const entries = (hit.body.entries ?? []) as Array<{ targetId?: string; decision?: string }>
    expect(entries).toHaveLength(1)
    expect(entries[0].targetId).toBe('t_n02_target')

    const miss = await fetchJson(base, '/api/approvals/history?targetId=t_n02_absent')
    expect((miss.body.entries as unknown[])).toHaveLength(0)
  })

  it('hgate decide：收件箱裁决 HumanGate 批准单（2026-10-31 活体验证补路由）＋历史落账＋幂等 404', async () => {
    // 实拍实录：批准单进了收件箱但 decide 端点无 hgate: 分支——UI 批准按钮落 400、
    // 历史无记录（strict 真人链断点）。本断言锁新路由：pending 可见 → UI 同款端点可裁 → 历史在案。
    const { createRequest } = await import('../human-gate')
    createRequest({ runId: 'run-x', cardId: 't_hgate_ui_1', title: 'G5 发布准出（UI 链）', requestedBy: 'qa-lead' })
    const pend = await fetchJson(base, '/api/approvals/pending')
    const hgId = (pend.body.items as Array<{ id: string }>).map(i => i.id).find(id => id.startsWith('hgate:'))
    expect(hgId).toBeTruthy()

    const ok = await fetchJson(base, `/api/approvals/${encodeURIComponent(hgId!)}/decide`, {
      method: 'POST', body: JSON.stringify({ decision: 'approve', note: '收件箱真人批准' }),
    })
    expect(ok.status).toBe(200)
    expect(ok.body.ok).toBe(true)
    expect((ok.body.request as { status?: string }).status).toBe('approved')

    const hist = await fetchJson(base, '/api/approvals/history?limit=50')
    const entry = (hist.body.entries as Array<{ targetId?: string; decision?: string }>)
      .find(e => e.targetId === 't_hgate_ui_1')
    expect(entry?.decision).toBe('approved')

    const again = await fetchJson(base, `/api/approvals/${encodeURIComponent(hgId!)}/decide`, {
      method: 'POST', body: JSON.stringify({ decision: 'approve' }),
    })
    expect(again.status).toBe(404)

    const badDecision = await fetchJson(base, `/api/approvals/${encodeURIComponent(hgId!)}/decide`, {
      method: 'POST', body: JSON.stringify({ decision: 'later' }),
    })
    expect(badDecision.status).toBe(400) // 决策词校验先于在册查询（词表 400 在前，语义正确）
  })

  it('kanban decide：纯记账分支（决策 + 操作人 + 对象标题入历史）', async () => {
    const res = await fetchJson(base, '/api/approvals/kanban:t_200/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', note: '验收通过', title: '支付渠道接入' }),
    })
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
    const hist = await fetchJson(base, '/api/approvals/history')
    const entries = hist.body.entries as Array<{ targetId: string; targetKind: string; targetTitle: string }>
    const mine = entries.find((e) => e.targetId === 't_200')
    expect(mine?.targetKind).toBe('kanban')
    expect(mine?.targetTitle).toBe('支付渠道接入')
  })

  it('文件队列源：未答在列、已答/超时不在列；fleetfile decide 写响应文件 + 历史', async () => {
    const dir = process.env.HERMES_APPROVALS_QUEUE_DIR!
    const { writeFileSync, mkdirSync } = await import('fs')
    mkdirSync(join(dir, 'responses'), { recursive: true })
    writeFileSync(join(dir, 'queue.jsonl'), [
      JSON.stringify({ request_id: 'rq-live', digest: 'd1', command: 'rm -rf /tmp/x', allowed_choices: ['once', 'deny'], timeout_seconds: 300, enqueued_at: Date.now(), surface: 'unattended:single_query' }),
      JSON.stringify({ request_id: 'rq-answered', digest: 'd2', command: 'cmd2', timeout_seconds: 300, enqueued_at: Date.now() }),
      JSON.stringify({ request_id: 'rq-stale', digest: 'd3', command: 'cmd3', timeout_seconds: 60, enqueued_at: Date.now() - 600_000 }),
    ].join('\n') + '\n')
    writeFileSync(join(dir, 'responses', 'rq-answered.json'), JSON.stringify({ request_id: 'rq-answered', digest: 'd2', choice: 'deny' }))

    const pending = await fetchJson(base, '/api/approvals/pending')
    const ids = (pending.body.items as Array<{ id: string }>).map(i => i.id)
    expect(ids).toContain('fleetfile:rq-live')
    expect(ids).not.toContain('fleetfile:rq-answered')
    expect(ids).not.toContain('fleetfile:rq-stale')
    const live = (pending.body.items as Array<{ id: string; choices?: string[] }>).find(i => i.id === 'fleetfile:rq-live')!
    expect(live.choices).toEqual(['once', 'deny'])

    const decide = await fetchJson(base, '/api/approvals/fleetfile:rq-live/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'once', note: '演示放行' }),
    })
    expect(decide.status).toBe(200)
    expect((decide.body.entry as { actor: string }).actor).toBe('qa-lead')
    const resp = JSON.parse(readFileSync(join(dir, 'responses', 'rq-live.json'), 'utf8')) as { request_id: string; digest: string; choice: string }
    expect(resp).toEqual({ ...resp, request_id: 'rq-live', digest: 'd1', choice: 'once' })

    // 已答后不再在列
    const after = await fetchJson(base, '/api/approvals/pending')
    expect((after.body.items as Array<{ id: string }>).map(i => i.id)).not.toContain('fleetfile:rq-live')
  })

  it('fleetfile decide：队列缺该请求 404', async () => {
    const dir = process.env.HERMES_APPROVALS_QUEUE_DIR!; const { mkdirSync, writeFileSync } = await import('fs')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'queue.jsonl'), '')
    const res = await fetchJson(base, '/api/approvals/fleetfile:rq-none/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'once' }),
    })
    expect(res.status).toBe(404)
  })

  it('mx 通道源：未批在列、反应通道已批/本通道已批不在列；decide 写响应+幂等 409（backlog ③）', async () => {
    const dir = process.env.HERMES_APPROVALS_QUEUE_DIR!
    const { writeFileSync, mkdirSync } = await import('fs')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'mx-requests.jsonl'), [
      JSON.stringify({ eid: '$req1:matrix.test', title: 'git push origin main', detail: 'chen 推送 DEV-PAYCORE', createdAt: 1000 }),
      JSON.stringify({ eid: '$req2:matrix.test', title: 'react-approved' }),
      JSON.stringify({ eid: '$req3:matrix.test', title: 'inbox-approved' }),
    ].join('\n') + '\n')
    // 反应通道已批（approved.events 行首 eid 命中）
    writeFileSync(join(dir, 'approved.events'), '$req2:matrix.test $reply2:matrix.test @fanfan:matrix.test 1791200000\n')
    // 本通道已批（响应文件在）
    mkdirSync(join(dir, 'mx-responses'), { recursive: true })
    writeFileSync(join(dir, 'mx-responses', '_req3_matrix_test.json'), JSON.stringify({ request_id: '$req3:matrix.test', decision: 'deny' }))

    const pending = await fetchJson(base, '/api/approvals/pending')
    const ids = (pending.body.items as Array<{ id: string }>).map(i => i.id)
    expect(ids).toContain('mx:$req1:matrix.test')
    expect(ids).not.toContain('mx:$req2:matrix.test')
    expect(ids).not.toContain('mx:$req3:matrix.test')

    // decide 成功：响应文件按转义 eid 写入、决策/操作人/通道在案、历史落账
    const decide = await fetchJson(base, '/api/approvals/mx:$req1:matrix.test/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'once', note: '收件箱放行' }),
    })
    expect(decide.status).toBe(200)
    const resp = JSON.parse(readFileSync(join(dir, 'mx-responses', '_req1_matrix_test.json'), 'utf8')) as Record<string, unknown>
    expect(resp.request_id).toBe('$req1:matrix.test')
    expect(resp.decision).toBe('once')
    expect(resp.actor).toBe('qa-lead')
    expect(resp.channel).toBe('inbox')

    // 幂等闸②：重复 decide → 409（一次定音）
    const again = await fetchJson(base, '/api/approvals/mx:$req1:matrix.test/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'deny' }),
    })
    expect(again.status).toBe(409)
    // 幂等闸①：反应通道已批的 eid 走 decide → 409（禁双通道重批）
    const cross = await fetchJson(base, '/api/approvals/mx:$req2:matrix.test/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'once' }),
    })
    expect(cross.status).toBe(409)
    // 已答后不再在列
    const after = await fetchJson(base, '/api/approvals/pending')
    expect((after.body.items as Array<{ id: string }>).map(i => i.id)).not.toContain('mx:$req1:matrix.test')
  })

  it('fleet decide：非词表决策 400；id 缺会话段 400', async () => {
    const bad1 = await fetchJson(base, '/api/approvals/fleet:s1/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    })
    expect(bad1.status).toBe(400)
    const bad2 = await fetchJson(base, '/api/approvals/fleet:s1:a1/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'maybe' }),
    })
    expect(bad2.status).toBe(400)
  })

  // V4-N1 风险分级：pending 聚合带档位 + 裁决台账记档位
  it('V4-N1：pending 项带服务端权威风险档（review baseline=medium）', async () => {
    const { status, body } = await fetchJson(base, '/api/approvals/pending')
    expect(status).toBe(200)
    const items = body.items as Array<{ id: string; risk?: string }>
    const pending = items.find((i) => i.id === 'review:rev-pending-1')
    expect(pending?.risk).toBe('medium')
  })

  it('V4-N1：kanban 裁决台账记风险档（发布语义=high；普通卡=medium）', async () => {
    await fetchJson(base, '/api/approvals/kanban:t_rel/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', title: '生产环境发版审批' }),
    })
    await fetchJson(base, '/api/approvals/kanban:t_201/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', title: '支付渠道接入' }),
    })
    const hist = await fetchJson(base, '/api/approvals/history')
    const entries = hist.body.entries as Array<{ targetId: string; risk?: string }>
    expect(entries.find((e) => e.targetId === 't_rel')?.risk).toBe('high')
    expect(entries.find((e) => e.targetId === 't_201')?.risk).toBe('medium')
  })

  it('V4-N1：review 裁决台账记风险档（baseline 评审=medium）', async () => {
    await fetchJson(base, '/api/approvals/review:rev-pending-1/decide', {
      method: 'POST',
      body: JSON.stringify({ decision: 'approve' }),
    })
    const hist = await fetchJson(base, '/api/approvals/history')
    const entries = hist.body.entries as Array<{ targetId: string; risk?: string }>
    expect(entries.find((e) => e.targetId === 'rev-pending-1')?.risk).toBe('medium')
  })

  it('普通 admin 裁决审批为 403，评审与审批历史均不产生副作用', async () => {
    currentUser = { id: 2, username: 'alice-admin', role: 'admin', status: 'active', profiles: ['alice'] }
    const response = await fetchJson(base, '/api/approvals/review:rev-pending-1/decide', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', note: '越权批准' }),
    })

    expect(response.status).toBe(403)
    const { loadReview } = await import('../../review/review-store')
    expect(loadReview('rev-pending-1')?.verdict).toBeUndefined()
    const { queryApprovalLog } = await import('../approval-log')
    expect(queryApprovalLog(50)).toEqual([])
  })

  it('普通 admin 读取 pending 为 403，自动放行扫描不得先写审批响应', async () => {
    const dir = process.env.HERMES_APPROVALS_QUEUE_DIR!
    writeFileSync(join(dir, 'queue.jsonl'), JSON.stringify({
      request_id: 'rq-denied-autopass', digest: 'd1', command: 'git status',
      timeout_seconds: 300, enqueued_at: Date.now() - 10_000,
    }) + '\n')
    process.env.HERMES_APPROVALS_AUTOPASS_GRACE_MS = '0'
    const { _resetAutopassScanThrottleForTests } = await import('../pending-controller')
    _resetAutopassScanThrottleForTests()
    currentUser = { id: 2, role: 'admin', status: 'active', profiles: ['alice'] }
    try {
      const response = await fetchJson(base, '/api/approvals/pending')
      expect(response.status).toBe(403)
      expect(existsSync(join(dir, 'responses', 'rq-denied-autopass.json'))).toBe(false)
    } finally {
      delete process.env.HERMES_APPROVALS_AUTOPASS_GRACE_MS
    }
  })

  // P0 Task 4（2026-11-05）：自动放行从 GET 读请求迁入显式写命令 POST /autopass/scan。
  it('POST /autopass/scan：无身份 401、普通 admin 403 且不落扫描副作用、super_admin 200 返回 {ok,acted}', async () => {
    const dir = process.env.HERMES_APPROVALS_QUEUE_DIR!
    writeFileSync(join(dir, 'queue.jsonl'), JSON.stringify({
      request_id: 'rq-scan-authz', digest: 'd1', command: 'git status',
      timeout_seconds: 300, enqueued_at: Date.now() - 10_000,
    }) + '\n')
    process.env.HERMES_APPROVALS_AUTOPASS_GRACE_MS = '0'
    const { _resetAutopassScanThrottleForTests } = await import('../pending-controller')
    try {
      currentUser = undefined
      expect((await fetchJson(base, '/api/approvals/autopass/scan', { method: 'POST' })).status).toBe(401)

      currentUser = { id: 2, role: 'admin', status: 'active', profiles: ['alice'] }
      const denied = await fetchJson(base, '/api/approvals/autopass/scan', { method: 'POST' })
      expect(denied.status).toBe(403)
      expect(existsSync(join(dir, 'responses', 'rq-scan-authz.json'))).toBe(false)

      currentUser = { id: 1, username: 'qa-lead', role: 'super_admin', status: 'active' }
      _resetAutopassScanThrottleForTests()
      const allowed = await fetchJson(base, '/api/approvals/autopass/scan', { method: 'POST' })
      expect(allowed.status).toBe(200)
      expect(allowed.body.ok).toBe(true)
      expect(allowed.body.acted).toBe(1)
      expect(existsSync(join(dir, 'responses', 'rq-scan-authz.json'))).toBe(true)
    } finally {
      delete process.env.HERMES_APPROVALS_AUTOPASS_GRACE_MS
    }
  })

  it('收件箱读面无身份 401，普通 admin 与空授权 admin 均为 403', async () => {
    currentUser = undefined
    expect((await fetchJson(base, '/api/approvals/history')).status).toBe(401)
    currentUser = { id: 2, role: 'admin', status: 'active', profiles: ['alice'] }
    expect((await fetchJson(base, '/api/approvals/history')).status).toBe(403)
    currentUser = { id: 2, role: 'admin', status: 'active', profiles: [] }
    expect((await fetchJson(base, '/api/approvals/pending-summary')).status).toBe(403)
  })
})


// ── P2 审批汇总单一契约（spec 2026-10-19-studio-p2 §2.3） ──
describe('pending-summary 计数契约', () => {
  it('纯函数 summarizePendingItems：kind 前缀归域 + 风险分桶', async () => {
    const { summarizePendingItems } = await import('../pending-controller')
    const items = [
      { id: 'fleet:s1:a1', kind: 'command', title: 'a', detail: '', createdAt: 1, risk: 'high' },
      { id: 'fleetfile:x', kind: 'command', title: 'b', detail: '', createdAt: 2 },
      { id: 'review:r1', kind: 'review', title: 'c', detail: '', createdAt: 3, risk: 'medium' },
      { id: 'enf:e1', kind: 'command', title: 'd', detail: '', createdAt: 4 },
    ] as never
    const sum = summarizePendingItems(items)
    expect(sum.total).toBe(4)
    expect(sum.command).toBe(2)
    expect(sum.review).toBe(1)
    expect(sum.enforce).toBe(1)
    // 无 risk 字段按 medium 兜底（老服务端兼容语义）：fleetfile 与 enf 两件均落 medium
    expect(sum.byRisk).toEqual({ high: 1, medium: 3, low: 0 })
  })

  it('GET /pending-summary：与 /pending 同源计数（夹具含 1 张待审评审）', async () => {
    const { approvalsRoutes } = await import('../pending-controller')
    const { openReview } = await import('../../review/review-store')
    openReview({ reviewId: 'rev-sum-1', taskId: 't_sum', domain: 'uncommitted' })
    const app = new Koa()
    app.use(async (ctx, next) => {
      (ctx.state as { user?: { username?: string; role?: string } }).user = { username: 'qa-lead', role: 'super_admin' }
      await next()
    })
    app.use(approvalsRoutes.routes())
    const srv = createServer(app.callback())
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
    try {
      const pending = await fetch(`${url}/api/approvals/pending`).then(r => r.json())
      const sum = await fetch(`${url}/api/approvals/pending-summary`).then(r => r.json())
      expect(sum.ok).toBe(true)
      expect(sum.total).toBe(pending.items.length)
      expect(sum.review).toBe(pending.items.filter((i: { kind: string }) => i.kind === 'review').length)
      // 命令域不含执法门（enf: 前缀单列 enforce 桶）——域分离正是契约要点
      expect(sum.command).toBe(pending.items.filter((i: { kind: string; id: string }) => i.kind === 'command' && !i.id.startsWith('enf:')).length)
      expect(sum.enforce).toBe(pending.items.filter((i: { id: string }) => i.id.startsWith('enf:')).length)
    } finally {
      await new Promise<void>((r) => srv.close(() => r()))
    }
  })

  it('deferredfile 源：pending 在列、decide 写 responses、二次裁决 404（Always-on P6）', async () => {
    const dir = process.env.HERMES_APPROVALS_QUEUE_DIR!
    const { writeFileSync, mkdirSync } = await import('fs')
    mkdirSync(dir, { recursive: true })
    const nowSec = Date.now() / 1000
    writeFileSync(join(dir, 'deferred.json'), JSON.stringify([
      { id: 'd-live', session_key: 'kanban:b:t1', request_id: 'rq-d1', tool: 'terminal', preview: 'rm -rf build', risk: 'high', created_at: nowSec, expires_at: nowSec + 3600, status: 'pending' },
      { id: 'd-answered', request_id: 'rq-d2', tool: 'terminal', preview: 'x', status: 'pending', expires_at: nowSec + 3600 },
      { id: 'd-expired', request_id: 'rq-d3', tool: 'terminal', preview: 'y', status: 'pending', expires_at: nowSec - 10 },
      { id: 'd-done', request_id: 'rq-d4', tool: 'terminal', preview: 'z', status: 'approved', expires_at: nowSec + 3600 },
    ]), 'utf8')
    mkdirSync(join(dir, 'responses'), { recursive: true })
    writeFileSync(join(dir, 'responses', 'rq-d2.json'), JSON.stringify({ request_id: 'rq-d2', choice: 'deny' }))

    // 本 describe 无共享 base：自建 server（与执法桥用例同款）
    const { approvalsRoutes } = await import('../pending-controller')
    const app = new Koa()
    app.use(async (ctx, next) => {
      ;(ctx.state as { user?: PlatformPrincipal }).user = { id: 1, username: 'qa-lead', role: 'super_admin', status: 'active' }
      await next()
    })
    app.use(async (ctx, next) => {
      if (ctx.method === 'POST') {
        const chunks: Buffer[] = []
        for await (const c of ctx.req) chunks.push(c as Buffer)
        try { ctx.request.body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { ctx.request.body = {} }
      }
      await next()
    })
    app.use(approvalsRoutes.routes())
    const srv = createServer(app.callback())
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
    const localBase = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
    try {
      const pending = await fetchJson(localBase, '/api/approvals/pending')
      const ids = (pending.body.items as Array<{ id: string }>).map(i => i.id)
      expect(ids).toContain('deferredfile:d-live')
      expect(ids).not.toContain('deferredfile:d-answered')
      expect(ids).not.toContain('deferredfile:d-expired')
      expect(ids).not.toContain('deferredfile:d-done')

      const decide = await fetchJson(localBase, '/api/approvals/deferredfile:d-live/decide', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision: 'once', note: '演示批准' }),
      })
      expect(decide.status).toBe(200)
      const resp = JSON.parse(readFileSync(join(dir, 'responses', 'rq-d1.json'), 'utf8')) as { request_id: string; choice: string; actor: string }
      expect(resp.request_id).toBe('rq-d1')
      expect(resp.choice).toBe('once')
      expect(resp.actor).toBe('qa-lead')
      // 已答不再在列；二次裁决 404（先到先得）
      const after = await fetchJson(localBase, '/api/approvals/pending')
      expect((after.body.items as Array<{ id: string }>).map(i => i.id)).not.toContain('deferredfile:d-live')
      const again = await fetchJson(localBase, '/api/approvals/deferredfile:d-live/decide', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision: 'deny' }),
      })
      expect(again.status).toBe(404)
    } finally {
      await new Promise<void>((r) => srv.close(() => r()))
    }
  })
})

describe('执法审批桥入收件箱（H3 收口轮：enf: 聚合+裁决）', () => {
  it('挂单入 pending 清单；decide approve 走通并落台账', async () => {
    const enfDir = `/tmp/enf-inbox-${process.pid}-${Date.now()}`
    process.env.HERMES_ENFORCE_APPROVALS_DIR = enfDir
    try {
      const { createEnforceApproval, callHashOf } = await import('../../toolpipeline/enforce-approvals')
      const hash = callHashOf('terminal_exec', { command: 'git push' }, 'hu')
      createEnforceApproval({ callHash: hash, tool: 'terminal_exec', inputPreview: 'git push', profileId: 'hu', rule: 'mode-needs-approval', risk: 'medium' })

      const app = new Koa()
      app.use(async (ctx, next) => {
        (ctx.state as { user?: { username?: string; role?: string } }).user = { username: 'qa-lead', role: 'super_admin' }
        if (ctx.method === 'POST') {
          const chunks: Buffer[] = []
          for await (const c of ctx.req) chunks.push(c as Buffer)
          try { ctx.request.body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { ctx.request.body = {} }
        }
        await next()
      })
      const { approvalsRoutes } = await import('../pending-controller')
      app.use(approvalsRoutes.routes())
      const server = createServer(app.callback())
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      try {
        const pend = await fetchJson(base, '/api/approvals/pending')
        const enfItem = (pend.body.items as Array<{ id: string; title: string; risk: string }>)
          .find((i) => i.id.startsWith('enf:'))
        expect(enfItem).toBeTruthy()
        expect(enfItem!.title).toContain('执法门')
        expect(enfItem!.risk).toBe('medium')

        const dec = await fetchJson(base, `/api/approvals/${enfItem!.id}/decide`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision: 'approve' }),
        })
        expect(dec.status).toBe(200)
        expect((dec.body.entry as { decision: string }).decision).toBe('approve')
      } finally {
        await new Promise<void>((r) => server.close(() => r()))
      }
    } finally {
      delete process.env.HERMES_ENFORCE_APPROVALS_DIR
      const { rmSync } = await import('fs')
      rmSync(enfDir, { recursive: true, force: true })
    }
  })
})
