// service-link 测试（FDE 批二 Task 1；spec 2026-12-02-fde-service-links-impl.md）。
// 覆盖：按 linkId 的只读投影（状态/签名去重/stale/reviewed/accepted/invalidAcceptance/
// cancelled/overdue）、无 created 的孤儿事件不造链接、输入校验的问题码。
// 纯函数：上下文由调用方注入、测试不触盘；需要 overdue 标记的用例显式传固定 now，
// 缺省 now 不读墙钟（overdue 恒 false）。
import { describe, expect, it } from 'vitest'
import { OUTCOME_EVENT_TYPES } from '../outcome-store'
import {
  SERVICE_LINK_KINDS,
  projectServiceLinks,
  validateServiceLinkInput,
} from '../service-link'

type Evt = {
  type: string
  payload: Record<string, unknown>
  at?: number
  actor?: string
}

const evt = (type: string, payload: Record<string, unknown>, at = 0, actor = 'actor-x'): Evt => ({
  type,
  payload,
  at,
  actor,
})

/** created 事件固定字段（用户裁决：含 executorUnitType 与 signedAt 约定）。 */
function createdPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    linkId: 'lnk-1',
    taskId: 't1',
    requesterDomain: 'swarm',
    executorDomain: 'ops',
    executorUnitId: 'aid-1',
    executorUnitType: 'assistant',
    kind: 'architecture_review',
    acceptanceStatements: ['评审意见已闭环'],
    responseDueAt: null,
    ...overrides,
  }
}

/** 投影上下文：缺省任务已终态（done）——接受用例需要 done/archived 才成立。 */
const ctx = (run: string | null, status: string | null = 'done') => ({
  latestRunIdOf: () => run,
  taskStatusOf: () => status,
})

describe('projectServiceLinks 状态推导', () => {
  it('无 executorUnitType 的旧账保守要求双签：单主签仍是 pending_review', () => {
    const payload = createdPayload()
    delete payload.executorUnitType
    const events = [
      evt('service_link_created', payload, 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 10,
      }, 10),
    ]
    expect(projectServiceLinks(events, ctx('run-1'))[0]).toMatchObject({
      linkId: 'lnk-1',
      state: 'pending_review',
      stale: false,
    })
    expect(projectServiceLinks(events, ctx('run-2'))[0]).toMatchObject({
      state: 'pending_review',
      stale: true,
    })
  })

  it('assistant 型：当前 run 的主签即 reviewed；同人同角色同 run 重复签去重并保留首次 signedAt', () => {
    const events = [
      evt('service_link_created', createdPayload(), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1-retry',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 200,
      }, 200),
    ]
    const view = projectServiceLinks(events, ctx('run-1'))[0]
    expect(view).toMatchObject({ state: 'reviewed', stale: false, overdue: false })
    expect(view.signatures).toEqual([
      { personId: 'p-1', role: 'primary', runId: 'run-1', signedAt: 100 },
    ])
  })

  it('复核 payload 缺 signedAt 时回退事件 at（Task 4 写入口兼容）', () => {
    const events = [
      evt('service_link_created', createdPayload(), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
      }, 777),
    ]
    expect(projectServiceLinks(events, ctx('run-1'))[0].signatures[0].signedAt).toBe(777)
  })

  it('post 型：primary 与 reviewer 双签才 reviewed', () => {
    const events = [
      evt('service_link_created', createdPayload({ executorUnitType: 'post' }), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
    ]
    expect(projectServiceLinks(events, ctx('run-1'))[0]).toMatchObject({ state: 'pending_review' })

    events.push(evt('service_link_delivery_reviewed', {
      linkId: 'lnk-1',
      reviewId: 'r2',
      personId: 'p-2',
      role: 'reviewer',
      runId: 'run-1',
      signedAt: 110,
    }, 110))
    expect(projectServiceLinks(events, ctx('run-1'))[0]).toMatchObject({ state: 'reviewed', stale: false })
  })

  it('签名来自旧 run 或没有当前 run 时 stale=true 且不复核', () => {
    const events = [
      evt('service_link_created', createdPayload(), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
    ]
    expect(projectServiceLinks(events, ctx('run-2'))[0]).toMatchObject({
      state: 'pending_review',
      stale: true,
    })
    expect(projectServiceLinks(events, ctx(null))[0]).toMatchObject({
      state: 'pending_review',
      stale: true,
    })
  })

  it('重交付后新 run 重新双签：stale 按最新签名判定为 false，run-2 接受得到 accepted', () => {
    const events = [
      evt('service_link_created', createdPayload({ executorUnitType: 'post' }), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r2',
        personId: 'p-2',
        role: 'reviewer',
        runId: 'run-1',
        signedAt: 110,
      }, 110),
    ]
    // 新交付 run-2 出现但尚未重签：最新签名仍属旧 run → stale。
    expect(projectServiceLinks(events, ctx('run-2'), 200)[0]).toMatchObject({
      state: 'pending_review',
      stale: true,
    })

    events.push(
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r3',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-2',
        signedAt: 300,
      }, 300),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r4',
        personId: 'p-2',
        role: 'reviewer',
        runId: 'run-2',
        signedAt: 310,
      }, 310),
      evt('service_link_business_accepted', {
        linkId: 'lnk-1',
        acceptanceId: 'a1',
        acceptedBy: 'owner-1',
        runId: 'run-2',
      }, 400),
    )
    expect(projectServiceLinks(events, ctx('run-2'), 500)[0]).toMatchObject({
      state: 'accepted',
      stale: false,
      invalidAcceptance: false,
    })
  })

  it('复核未齐且任务未终态时 business_accepted 投影为 pending_review 且 invalidAcceptance=true', () => {
    const events = [
      evt('service_link_created', createdPayload({ executorUnitType: 'post' }), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_business_accepted', {
        linkId: 'lnk-1',
        acceptanceId: 'a1',
        acceptedBy: 'owner-1',
        runId: 'run-1',
      }, 5000),
    ]
    expect(projectServiceLinks(events, ctx('run-1', 'running'), 6000)[0]).toMatchObject({
      state: 'pending_review',
      invalidAcceptance: true,
      acceptance: { acceptedBy: 'owner-1', runId: 'run-1', acceptedAt: 5000 },
    })
  })

  it('post 型同人签 primary 与 reviewer（同 run）不构成复核：reviewed 要求不同自然人', () => {
    const events = [
      evt('service_link_created', createdPayload({ executorUnitType: 'post' }), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-2',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r2',
        personId: 'p-2',
        role: 'reviewer',
        runId: 'run-1',
        signedAt: 110,
      }, 110),
    ]
    const view = projectServiceLinks(events, ctx('run-1'), 200)[0]
    expect(view.state).toBe('pending_review')
    expect(view.stale).toBe(false)
    expect(view.signatures).toHaveLength(2)
  })

  it('任务重开使旧接受失效：同 run 下 status 脱离终态 → 非 accepted 且 invalidAcceptance=true', () => {
    let status: string | null = 'done'
    const context = { latestRunIdOf: () => 'run-1', taskStatusOf: () => status }
    const events = [
      evt('service_link_created', createdPayload(), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_business_accepted', {
        linkId: 'lnk-1',
        acceptanceId: 'a1',
        acceptedBy: 'owner-1',
        runId: 'run-1',
      }, 5000),
    ]
    expect(projectServiceLinks(events, context, 6000)[0]).toMatchObject({
      state: 'accepted',
      invalidAcceptance: false,
    })
    status = 'todo' // 任务重开：接受记录仍在，但任务不再处于终态
    expect(projectServiceLinks(events, context, 6000)[0]).toMatchObject({
      state: 'reviewed',
      invalidAcceptance: true,
    })
    status = 'done' // 重新完成：同一接受记录恢复有效
    expect(projectServiceLinks(events, context, 6000)[0]).toMatchObject({
      state: 'accepted',
      invalidAcceptance: false,
    })
  })

  it('接受事件 runId 与当前 run 不符时 invalidAcceptance=true', () => {
    const events = [
      evt('service_link_created', createdPayload(), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_business_accepted', {
        linkId: 'lnk-1',
        acceptanceId: 'a1',
        acceptedBy: 'owner-1',
        runId: 'run-0',
      }, 5000),
    ]
    expect(projectServiceLinks(events, ctx('run-1'), 6000)[0]).toMatchObject({
      state: 'reviewed',
      invalidAcceptance: true,
      stale: false,
    })
  })

  it('复核齐备且当前 run 接受 → accepted', () => {
    const events = [
      evt('service_link_created', createdPayload(), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_business_accepted', {
        linkId: 'lnk-1',
        acceptanceId: 'a1',
        acceptedBy: 'owner-1',
        runId: 'run-1',
      }, 5000),
    ]
    expect(projectServiceLinks(events, ctx('run-1'), 6000)[0]).toMatchObject({
      state: 'accepted',
      invalidAcceptance: false,
      overdue: false,
    })
  })

  it('cancelled 覆盖其他状态且不再接受；取消理由与取消人来自事件', () => {
    const events = [
      evt('service_link_created', createdPayload({ responseDueAt: 1000 }), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_business_accepted', {
        linkId: 'lnk-1',
        acceptanceId: 'a1',
        acceptedBy: 'owner-1',
        runId: 'run-1',
      }, 5000),
      evt('service_link_cancelled', {
        linkId: 'lnk-1',
        cancellationId: 'c1',
        reason: '需求方撤回，服务关系终止',
      }, 7000, 'owner-1'),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r2',
        personId: 'p-2',
        role: 'reviewer',
        runId: 'run-1',
        signedAt: 8000,
      }, 8000),
    ]
    expect(projectServiceLinks(events, ctx('run-1'), 9000)[0]).toMatchObject({
      state: 'cancelled',
      overdue: false,
      cancellation: { reason: '需求方撤回，服务关系终止', cancelledAt: 7000, cancelledBy: 'owner-1' },
    })
  })

  it('取消后的 business_accepted 不记为有效接受', () => {
    const events = [
      evt('service_link_created', createdPayload(), 1),
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-1',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_cancelled', {
        linkId: 'lnk-1',
        cancellationId: 'c1',
        reason: '需求方撤回，服务关系终止',
      }, 200, 'owner-1'),
      evt('service_link_business_accepted', {
        linkId: 'lnk-1',
        acceptanceId: 'a1',
        acceptedBy: 'owner-1',
        runId: 'run-1',
      }, 300),
    ]
    expect(projectServiceLinks(events, ctx('run-1'), 400)[0]).toMatchObject({
      state: 'cancelled',
      acceptance: null,
      invalidAcceptance: false,
    })
  })

  it('overdue 只做只读标记，不改状态（严格 now > dueAt；缺省 now 不读墙钟）', () => {
    const events = [evt('service_link_created', createdPayload({ responseDueAt: 1000 }), 1)]
    // 缺省 now：即便 dueAt 早已过去也不得读墙钟标记逾期。
    expect(projectServiceLinks(events, ctx('run-1'))[0].overdue).toBe(false)
    expect(projectServiceLinks(events, ctx('run-1'), 1000)[0]).toMatchObject({
      state: 'pending_review',
      overdue: false,
    })
    expect(projectServiceLinks(events, ctx('run-1'), 1001)[0]).toMatchObject({
      state: 'pending_review',
      overdue: true,
    })
  })

  it('未知 linkId 的孤儿事件不造链接', () => {
    const events = [
      evt('service_link_delivery_reviewed', {
        linkId: 'lnk-ghost',
        reviewId: 'r1',
        personId: 'p-1',
        role: 'primary',
        runId: 'run-1',
        signedAt: 100,
      }, 100),
      evt('service_link_business_accepted', {
        linkId: 'lnk-ghost',
        acceptanceId: 'a1',
        acceptedBy: 'owner-1',
        runId: 'run-1',
      }, 200),
      evt('service_link_cancelled', {
        linkId: 'lnk-ghost',
        cancellationId: 'c1',
        reason: '不存在的链接',
      }, 300),
    ]
    expect(projectServiceLinks(events, ctx('run-1'))).toEqual([])
  })

  it('多链接按 created 事件出现顺序输出，字段原样投影', () => {
    const events = [
      evt('service_link_created', createdPayload({ linkId: 'lnk-b', taskId: 't2', responseDueAt: 500 }), 1),
      evt('service_link_created', createdPayload({ linkId: 'lnk-a', taskId: 't3' }), 2),
    ]
    const views = projectServiceLinks(events, ctx('run-1'), 1000)
    expect(views.map((v) => v.linkId)).toEqual(['lnk-b', 'lnk-a'])
    expect(views[0]).toMatchObject({
      taskId: 't2',
      requesterDomain: 'swarm',
      executorDomain: 'ops',
      executorUnitId: 'aid-1',
      kind: 'architecture_review',
      acceptanceStatements: ['评审意见已闭环'],
      responseDueAt: 500,
      signatures: [],
      acceptance: null,
      cancellation: null,
      invalidAcceptance: false,
      overdue: true,
    })
  })
})

describe('validateServiceLinkInput 校验', () => {
  const validInput = {
    taskId: 't1',
    executorDomain: 'ops',
    executorUnitId: 'aid-1',
    kind: 'architecture_review',
    acceptanceStatements: ['评审意见已闭环'],
    responseDueAt: null,
  }
  const facts = { requesterDomain: 'swarm', executorUnitType: 'assistant' as const }

  it('合法输入无问题', () => {
    expect(validateServiceLinkInput(validInput, facts).problems).toEqual([])
    expect(validateServiceLinkInput({ ...validInput, responseDueAt: 1700000000000 }, facts).problems).toEqual([])
  })

  it('同域不是服务链接 → same_domain', () => {
    expect(validateServiceLinkInput(
      { ...validInput, executorDomain: 'swarm' },
      facts,
    ).problems).toContain('same_domain')
  })

  it('kind 非法', () => {
    expect(validateServiceLinkInput({ ...validInput, kind: 'unknown_kind' }, facts).problems)
      .toContain('kind_invalid')
  })

  it('taskId / executorDomain / executorUnitId 为空', () => {
    const problems = validateServiceLinkInput(
      { ...validInput, taskId: '  ', executorDomain: '', executorUnitId: null },
      facts,
    ).problems
    expect(problems).toContain('task_id_required')
    expect(problems).toContain('executor_domain_required')
    expect(problems).toContain('executor_unit_id_required')
  })

  it('发起域未解析出时拒绝', () => {
    expect(validateServiceLinkInput(validInput, { ...facts, requesterDomain: ' ' }).problems)
      .toContain('requester_domain_required')
  })

  it('验收陈述至少一条非空', () => {
    expect(validateServiceLinkInput({ ...validInput, acceptanceStatements: [] }, facts).problems)
      .toContain('acceptance_statements_required')
    expect(validateServiceLinkInput({ ...validInput, acceptanceStatements: ['  ', ''] }, facts).problems)
      .toContain('acceptance_statements_required')
  })

  it('responseDueAt 只允许 null 或正有限数', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(validateServiceLinkInput({ ...validInput, responseDueAt: bad }, facts).problems)
        .toContain('response_due_at_invalid')
    }
    expect(validateServiceLinkInput({ ...validInput, responseDueAt: 1 }, facts).problems).toEqual([])
  })

  it('非对象输入不抛', () => {
    expect(validateServiceLinkInput(null, facts).problems).toEqual(['input_not_object'])
    expect(validateServiceLinkInput('x', facts).problems).toEqual(['input_not_object'])
  })
})

describe('结果事件类型登记', () => {
  it('四类服务链接事件登记且位于 team_confirmed 之后', () => {
    const types = OUTCOME_EVENT_TYPES as readonly string[]
    const teamIdx = types.indexOf('team_confirmed')
    expect(teamIdx).toBeGreaterThanOrEqual(0)
    const serviceLinkTypes = [
      'service_link_created',
      'service_link_delivery_reviewed',
      'service_link_business_accepted',
      'service_link_cancelled',
    ]
    // 用包含关系与相对位置断言：后续批次可在队尾继续追加类型而不误报。
    expect(types).toEqual(expect.arrayContaining(serviceLinkTypes))
    for (const type of serviceLinkTypes) {
      expect(types.indexOf(type)).toBeGreaterThan(teamIdx)
    }
  })

  it('SERVICE_LINK_KINDS 与规格一致', () => {
    expect(SERVICE_LINK_KINDS).toEqual([
      'development',
      'architecture_review',
      'incident_analysis',
      'platform_change',
      'security_review',
      'other',
    ])
  })
})
