// Outcome 场景准入只读投影测试（2026-12-02 FDE 批一，spec
// 2026-12-02-fde-ai-native-organization-design.md §2.1）。
// 纯投影覆盖五种签署状态与源不可用路径；IO 适配用临时目录验证缺源、坏档与
// 名单不可读如实降为不可用，不被吞成空账后继续报 available。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BPA_DEFAULT_CONFIG } from '../../bpa/bpa-types'
import type { BpaNode } from '../../bpa/bpa-types'
import type { BpaAdmissionRecord } from '../../bpa/bpa-admission-store'
import { _usePeopleStoreForTests } from '../../agentidentity/people'
import type { OutcomeContract } from '../types'
import { collectOutcomeAdmission, projectOutcomeAdmission } from '../admission-view'
import type { OutcomeAdmissionSources } from '../admission-view'

/** 投影只读 processRef 与 sources，其余合同字段不参与判定——最小骨架即可。 */
const makeContract = (over: Partial<OutcomeContract> = {}): OutcomeContract => ({ ...over }) as OutcomeContract

const node: BpaNode = {
  id: 'L3-01-01-01', name: '交付闭环', level: 3, parentId: 'L2-01-01',
  owner: 'p-1', kpis: [{ name: '交付率', target: '≥90%' }],
  dataCompliance: 'none', majorImpact: false, updatedAt: 200,
}

const signedPilot: BpaAdmissionRecord = {
  recordId: 'adm-1', nodeId: node.id, nodeName: node.name, conclusion: 'pilot',
  reason: '当前规则全清且真实研发试点已具备验收条件', rulesSnapshot: [], pendingItems: [],
  signedBy: 'p-1', signedAt: 100, nodeUpdatedAt: 200,
}

const sources: OutcomeAdmissionSources = {
  architecture: {
    available: true,
    architecture: { nodes: [node], config: BPA_DEFAULT_CONFIG, updatedAt: 200 },
  },
  admissions: { available: true, records: [signedPilot] },
  activePeople: [{ id: 'p-1', name: '甲' }],
}

const contract: OutcomeContract = makeContract({
  processRef: { processId: 'L3-01-01-01', definitionVersion: '200' },
})

describe('projectOutcomeAdmission 纯投影', () => {
  it('无 processRef 返回 null', () => {
    expect(projectOutcomeAdmission(makeContract(), sources)).toBeNull()
  })

  it('规则全清、签署 pilot 且版本一致 → valid', () => {
    const view = projectOutcomeAdmission(contract, sources)
    expect(view).toMatchObject({
      available: true, nodeId: 'L3-01-01-01', signatureState: 'valid', problems: [],
    })
    expect(view?.current?.derived).toBe('eligible')
    expect(view?.latestSignature?.recordId).toBe('adm-1')
  })

  it('没有签署 → missing（当前评估仍返回）', () => {
    const view = projectOutcomeAdmission(contract, {
      ...sources, admissions: { available: true, records: [] },
    })
    expect(view).toMatchObject({ available: true, signatureState: 'missing' })
    expect(view?.latestSignature).toBeNull()
    expect(view?.current?.derived).toBe('eligible')
  })

  it('最新签署为 deferred → deferred', () => {
    const deferred: BpaAdmissionRecord = {
      ...signedPilot, recordId: 'adm-2', conclusion: 'deferred', signedAt: 200,
    }
    const view = projectOutcomeAdmission(contract, {
      ...sources, admissions: { available: true, records: [signedPilot, deferred] },
    })
    expect(view).toMatchObject({ available: true, signatureState: 'deferred' })
    expect(view?.latestSignature?.recordId).toBe('adm-2')
  })

  it('存量签署缺 nodeUpdatedAt → unknown，不得当有效签署通过', () => {
    const legacy: BpaAdmissionRecord = { ...signedPilot, recordId: 'adm-legacy' }
    delete legacy.nodeUpdatedAt
    const view = projectOutcomeAdmission(contract, {
      ...sources, admissions: { available: true, records: [legacy] },
    })
    expect(view).toMatchObject({ available: true, signatureState: 'unknown' })
  })

  it('节点已更新、签署版本落后 → stale', () => {
    const updatedNode: BpaNode = { ...node, updatedAt: 300 }
    const view = projectOutcomeAdmission(
      makeContract({ processRef: { processId: node.id, definitionVersion: '300' } }),
      {
        ...sources,
        architecture: {
          available: true,
          architecture: { nodes: [updatedNode], config: BPA_DEFAULT_CONFIG, updatedAt: 300 },
        },
      },
    )
    expect(view).toMatchObject({ available: true, signatureState: 'stale' })
  })

  it('合同定义版本与节点版本不一致 → stale', () => {
    const view = projectOutcomeAdmission(
      makeContract({ processRef: { processId: node.id, definitionVersion: '199' } }),
      sources,
    )
    expect(view).toMatchObject({ available: true, signatureState: 'stale' })
  })

  it('当前规则不再全清 → stale', () => {
    const blockedNode: BpaNode = { ...node, dataCompliance: 'pending' }
    const view = projectOutcomeAdmission(contract, {
      ...sources,
      architecture: {
        available: true,
        architecture: { nodes: [blockedNode], config: BPA_DEFAULT_CONFIG, updatedAt: 200 },
      },
    })
    expect(view).toMatchObject({ available: true, signatureState: 'stale' })
    expect(view?.current?.derived).toBe('blocked')
  })

  it('节点 updatedAt 非正数按无版本处理 → unknown，0 不得当有效版本', () => {
    const zeroNode: BpaNode = { ...node, updatedAt: 0 }
    const zeroSigned: BpaAdmissionRecord = { ...signedPilot, nodeUpdatedAt: 0 }
    const view = projectOutcomeAdmission(makeContract({
      processRef: { processId: node.id, definitionVersion: '0' },
    }), {
      ...sources,
      architecture: {
        available: true,
        architecture: { nodes: [zeroNode], config: BPA_DEFAULT_CONFIG, updatedAt: 0 },
      },
      admissions: { available: true, records: [zeroSigned] },
    })
    expect(view).toMatchObject({ available: true, signatureState: 'unknown' })
  })

  it('准入账不可读 → available:false、unknown，问题保留原始原因', () => {
    const view = projectOutcomeAdmission(contract, {
      ...sources, admissions: { available: false, problem: 'EACCES' },
    })
    expect(view).toMatchObject({
      available: false, signatureState: 'unknown', problems: ['EACCES'],
    })
    expect(view?.latestSignature).toBeNull()
  })

  it('在岗名单不可读 → available:false、unknown、current:null', () => {
    const view = projectOutcomeAdmission(contract, { ...sources, activePeople: null })
    expect(view).toMatchObject({
      available: false, signatureState: 'unknown', current: null,
      problems: ['在岗自然人名单不可读'],
    })
    expect(view?.latestSignature?.recordId).toBe('adm-1')
  })

  it('节点不存在 → available:false、current:null、unknown，问题点名节点', () => {
    const view = projectOutcomeAdmission(contract, {
      ...sources,
      architecture: {
        available: true,
        architecture: { nodes: [], config: BPA_DEFAULT_CONFIG, updatedAt: 200 },
      },
    })
    expect(view).toMatchObject({
      available: false, nodeId: 'L3-01-01-01', current: null, signatureState: 'unknown',
      problems: ['BPA 节点 L3-01-01-01 不存在'],
    })
  })

  it('多源不可用 → problems 逐条收集，不合并成一句「不可用」', () => {
    const view = projectOutcomeAdmission(contract, {
      architecture: { available: false, problem: 'BPA 架构文件不存在' },
      admissions: { available: false, problem: '准入签署账解析失败（内容不是合法 JSON 或缺少 records 数组）' },
      activePeople: null,
    })
    expect(view).toMatchObject({
      available: false, current: null, signatureState: 'unknown',
      problems: [
        'BPA 架构文件不存在',
        '准入签署账解析失败（内容不是合法 JSON 或缺少 records 数组）',
        '在岗自然人名单不可读',
      ],
    })
  })
})

describe('collectOutcomeAdmission IO 适配', () => {
  let dir = ''
  let peopleDir = ''

  const archFile = (): string => join(dir, 'bpa-architecture.json')
  const admissionFile = (): string => join(dir, 'bpa-admission.json')

  const writeJson = (file: string, payload: unknown): void => {
    writeFileSync(file, JSON.stringify(payload), 'utf8')
  }

  const writePeople = (people: unknown[]): void => {
    writeJson(join(peopleDir, 'people.json'), { people, nextSeq: people.length + 1 })
  }

  const person = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'p-1', name: '甲', emails: [], active: true, source: 'manual', createdAt: 1, ...over,
  })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'outcome-admission-'))
    peopleDir = mkdtempSync(join(tmpdir(), 'outcome-admission-people-'))
    process.env.BPA_STORE = archFile()
    process.env.BPA_ADMISSION_STORE = admissionFile()
    _usePeopleStoreForTests(peopleDir)
  })

  afterEach(() => {
    delete process.env.BPA_STORE
    delete process.env.BPA_ADMISSION_STORE
    _usePeopleStoreForTests(null)
    rmSync(dir, { recursive: true, force: true })
    rmSync(peopleDir, { recursive: true, force: true })
  })

  it('真实读取器组合出 valid 投影', () => {
    writeJson(archFile(), { config: BPA_DEFAULT_CONFIG, nodes: [node], updatedAt: 200 })
    writeJson(admissionFile(), { records: [signedPilot] })
    writePeople([person()])
    expect(collectOutcomeAdmission(contract)).toMatchObject({
      available: true, nodeId: 'L3-01-01-01', signatureState: 'valid',
    })
  })

  it('名单坏档 → activePeople 为 null，不得降级成空名单', () => {
    writeJson(archFile(), { config: BPA_DEFAULT_CONFIG, nodes: [node], updatedAt: 200 })
    writeJson(admissionFile(), { records: [signedPilot] })
    writeFileSync(join(peopleDir, 'people.json'), '{', 'utf8')
    expect(collectOutcomeAdmission(contract)).toMatchObject({
      available: false, current: null, signatureState: 'unknown',
      problems: ['在岗自然人名单不可读'],
    })
  })

  it('架构文件缺失 → available:false，问题指名缺源', () => {
    writeJson(admissionFile(), { records: [] })
    writePeople([person()])
    expect(collectOutcomeAdmission(contract)).toMatchObject({
      available: false, current: null, signatureState: 'unknown',
      problems: ['BPA 架构文件不存在'],
    })
  })

  it('准入账坏档 → available:false，问题码固定，不透传解析原文', () => {
    writeJson(archFile(), { config: BPA_DEFAULT_CONFIG, nodes: [node], updatedAt: 200 })
    writeFileSync(admissionFile(), '{ "records": [ "SECRET-SIGNATURE-REASON"', 'utf8')
    writePeople([person()])
    const view = collectOutcomeAdmission(contract)
    expect(view).toMatchObject({ available: false, signatureState: 'unknown' })
    expect(view?.latestSignature).toBeNull()
    expect(view?.problems).toEqual(['准入签署账解析失败（内容不是合法 JSON 或缺少 records 数组）'])
    expect(view?.problems.join()).not.toContain('SECRET-SIGNATURE-REASON')
    expect(view?.problems.join()).not.toContain('JSON.parse')
    expect(view?.problems.join()).not.toContain('Unexpected')
  })

  it('停用的自然人不在在岗名单里 → 主责无法核实，投影 blocked/stale', () => {
    writeJson(archFile(), { config: BPA_DEFAULT_CONFIG, nodes: [node], updatedAt: 200 })
    writeJson(admissionFile(), { records: [signedPilot] })
    writePeople([person({ active: false })])
    const view = collectOutcomeAdmission(contract)
    expect(view).toMatchObject({ available: true, signatureState: 'stale', problems: [] })
    expect(view?.current?.derived).toBe('blocked')
  })

  it('无 processRef 不进入读取路径，源坏也返回 null', () => {
    writeFileSync(admissionFile(), '{', 'utf8')
    writeFileSync(join(peopleDir, 'people.json'), '{', 'utf8')
    expect(collectOutcomeAdmission(makeContract())).toBeNull()
  })
})
