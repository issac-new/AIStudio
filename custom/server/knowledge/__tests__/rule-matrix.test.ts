// 规则矩阵守门（2026-12-19 L055）：四类规则来源的行级解析与 文件:行 锚点、
// 来源缺席降级、类别过滤与上限披露。
import { afterEach, beforeEach, describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import type { FlagMapFact } from '../code-facts'
import { parseFeatureFlags, parseGateYaml, parseMechanismBudget, parseRegressionMatrix, readRuleMatrix } from '../rule-matrix'

const NOW = Date.UTC(2026, 11, 19)
const now = (): number => NOW

const GATE_YAML = [
  'apiVersion: qgate/v1alpha1',
  'kind: Gate',
  'metadata:',
  '  id: L0.intent-drift',
  '  version: 0.1.0',
  '  description: >',
  '    L0 意图漂移对账（v0.3 §4.2）：本任务宣称要做什么',
  '    （.qgate/registers/task-intent.json）与实际改了什么',
  '    （git 变更事实）取交集判定。',
  'spec:',
  '  domain: L0',
  '  claims:',
  '    - L0.intent-honored',
  '    - "L0.second"',
  '  triggers:',
  '    - task_close',
  '    - pre_commit',
  '  executors:',
  '    - id: l0.intent',
  '      type: intent',
  '      taskIntent:',
  '        file: ".qgate/registers/task-intent.json"',
  '  policy:',
  '    failure: block',
  '    inconclusive: warn',
  '    allowWaiver: true',
  '',
].join('\n')

const BUDGET_JSON = [
  '{',
  '  "recordedAt": "2026-12-15",',
  '  "sunset": [',
  '    {"id": "qgate-health", "owner": "quality", "reviewBy": "2027-01-05", "retireWhen": "qgate health 并入 status 后", "check": {"type": "filePresent"}},',
  '    {"id":"spec-sections-baseline","owner":"docs","reviewBy":"2027-02-01","retireWhen":"存量债清零"}',
  '  ]',
  '}',
  '',
].join('\n')

const MATRIX_JSON = [
  '{"schema_version": 1,',
  '  "axes": [',
  '    {"id":"vitest","title":"根 vitest","scopes":["merge","full"],"prepush":"never","run":{"argv":["npm","test"],"timeoutMs":1800000},"covers":["custom/**/*.test.ts","scripts/**/*.test.ts"]},',
  '    {"id": "typecheck", "title": "类型检查", "scopes": ["merge"], "prepush": "always", "covers": []}',
  '  ], "note": "x"}',
  '',
].join('\n')

const FEATURES_TS = [
  '// overlay/config/features.ts',
  'export interface FeatureConfig {',
  '  matrixChat: boolean;',
  '}',
  '/** reserved（2026-10-27 Task 10 开关盘点）：全仓无运行时消费者（grep 零命中）。',
  ' *  旗标与默认关语义保留。 */',
  'export const features: FeatureConfig = {',
  '  matrixChat: import.meta.env.VITE_CUSTOM_MATRIX_CHAT !== \'false\',',
  '  /** reserved：只门控导航。 */',
  '  matrixAuth: import.meta.env.VITE_CUSTOM_MATRIX_AUTH === \'true\',',
  '  weird: Boolean(x),',
  '}',
  '',
].join('\n')

const FLAG_MAPS: FlagMapFact[] = [
  { key: 'matrixAuth', references: [{ path: 'a.ts', line: 1, symbol: null }, { path: 'a.ts', line: 5, symbol: 'f' }, { path: 'b.vue', line: 3, symbol: null }, { path: '__tests__/a.test.ts', line: 9, symbol: null }] },
]

let dir = ''
const write = (rel: string, content: string): void => {
  const path = join(dir, rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}
function seedAll(): void {
  write('.qgate/gates/intent.yaml', GATE_YAML)
  write('custom/qgate/gate-packs/l0/gates/scope.yaml', GATE_YAML.replace('L0.intent-drift', 'L0.scope-check'))
  write('config/mechanism-budget.json', BUDGET_JSON)
  write('config/regression-matrix.json', MATRIX_JSON)
  write('config/features.ts', FEATURES_TS)
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'rule-matrix-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('parseGateYaml', () => {
  it('折叠除述成标题与摘要，域/触发/处置/主张都取到，锚点是 id 行', () => {
    const { rows, problems } = parseGateYaml(GATE_YAML)
    expect(problems).toEqual([])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toEqual({
      id: 'L0.intent-drift',
      kind: 'gate',
      // 标题＝说明里第一个冒号之前的片段，摘要＝余下（不再把标题重复一遍）
      title: 'L0 意图漂移对账（v0.3 §4.2）',
      summary: '本任务宣称要做什么（.qgate/registers/task-intent.json）与实际改了什么（git 变更事实）取交集判定。',
      line: 4,
      enforcedBy: 'qgate（L0）',
      trigger: 'task_close、pre_commit',
      action: '失败处置：block；不确定：warn',
      extra: { claims: 'L0.intent-honored、L0.second', allowWaiver: true },
    })
  })

  it('列表认行内数组写法：triggers: [a, b] 与 claims: [x] 都取到（本仓 36 个门禁文件用这种写法）', () => {
    const inline = parseGateYaml('metadata:\n  id: L0.inline\nspec:\n  domain: L0\n  claims: [L0.a, "L0.b"]\n  triggers: [task_close, pre_commit, release]\n  policy:\n    failure: block\n')
    expect(inline.rows[0]).toMatchObject({ id: 'L0.inline', trigger: 'task_close、pre_commit、release', action: '失败处置：block', extra: { claims: 'L0.a、L0.b' } })
  })

  it('没有 description 的门禁标题记「无说明」、摘要留空；没有冒号的说明整句当标题；URL 与时间里的冒号不当分界；没有 metadata.id 的不成行并记 problem', () => {
    const bare = parseGateYaml('metadata:\n  id: L0.bare\nspec:\n  domain: L2\n  policy:\n    failure: warn\n')
    expect(bare.rows[0]).toMatchObject({ id: 'L0.bare', title: '无说明', summary: '', enforcedBy: 'qgate（L2）', action: '失败处置：warn', extra: {} })
    expect(bare.rows[0]).not.toHaveProperty('trigger')
    const inline = parseGateYaml('metadata:\n  id: L0.inline\n  description: 一句话说明\n')
    expect(inline.rows[0]).toMatchObject({ title: '一句话说明', summary: '' })
    const url = parseGateYaml('metadata:\n  id: L0.url\n  description: 核对 https://example.com/a:12 的登记与每天 09:30 的快照：缺一即拦\n')
    expect(url.rows[0]).toMatchObject({ title: '核对 https://example.com/a:12 的登记与每天 09:30 的快照', summary: '缺一即拦' })
    const ascii = parseGateYaml('metadata:\n  id: L0.ascii\n  description: Release gate: blocks on failure\n')
    expect(ascii.rows[0]).toMatchObject({ title: 'Release gate', summary: 'blocks on failure' })
    // 冒号前不足 4 字或超过 80 字时不当分界：整句是标题
    const short = parseGateYaml('metadata:\n  id: L0.short\n  description: 甲：乙丙丁\n')
    expect(short.rows[0]).toMatchObject({ title: '甲：乙丙丁', summary: '' })
    const longHead = '很长的说明'.repeat(17)
    const long = parseGateYaml(`metadata:\n  id: L0.long\n  description: ${longHead}：余下\n`)
    expect(long.rows[0]).toMatchObject({ title: `${longHead}：余下`, summary: '' })
    const bad = parseGateYaml('kind: Gate\nspec:\n  domain: L0\n')
    expect(bad.rows).toEqual([])
    expect(bad.problems).toEqual(['没有 metadata.id，无法成行'])
  })
})

describe('parseMechanismBudget / parseRegressionMatrix', () => {
  it('sunset 条目逐条成行：负责人、复审日、退役条件，锚点是 "id" 首次出现行（带不带空格都认）', () => {
    const { rows, problems } = parseMechanismBudget(BUDGET_JSON)
    expect(problems).toEqual([])
    expect(rows.map((r) => [r.id, r.line, r.owner, r.reviewBy, r.retireWhen])).toEqual([
      ['qgate-health', 4, 'quality', '2027-01-05', 'qgate health 并入 status 后'],
      ['spec-sections-baseline', 5, 'docs', '2027-02-01', '存量债清零'],
    ])
    expect(rows[0]).toMatchObject({ kind: 'sunset', title: '机制退役条件：qgate-health', enforcedBy: 'scripts/governance-lint.mjs --budget', action: '到 reviewBy 复审；满足条件即退役' })
  })

  it('回归轴逐条成行：档位拼接、推送前策略、超时、覆盖面；锚点是 "id" 行', () => {
    const { rows, problems } = parseRegressionMatrix(MATRIX_JSON)
    expect(problems).toEqual([])
    expect(rows).toEqual([
      {
        id: 'vitest', kind: 'regression-axis', title: '根 vitest', summary: '覆盖 custom/**/*.test.ts、scripts/**/*.test.ts', line: 3,
        enforcedBy: 'scripts/regression-matrix.mjs（merge、full；推送前：never）', action: '超时 1800000 ms',
      },
      {
        id: 'typecheck', kind: 'regression-axis', title: '类型检查', summary: '未声明覆盖面', line: 4,
        enforcedBy: 'scripts/regression-matrix.mjs（merge；推送前：always）',
      },
    ])
  })

  it('坏 JSON 与缺数组都记 problem 不抛错', () => {
    expect(parseMechanismBudget('{bad').rows).toEqual([])
    expect(parseMechanismBudget('{bad').problems[0]).toContain('不是合法 JSON')
    // 解析器报错原文会带源文件片段：不外带
    expect(parseMechanismBudget('{bad').problems.join()).not.toContain('{bad')
    expect(parseRegressionMatrix('{"axes": [secret]').problems.join()).not.toContain('secret')
    expect(parseMechanismBudget('{"sunset": 3}').problems).toEqual(['mechanism-budget.json 没有 sunset 数组'])
    expect(parseRegressionMatrix('{}').problems).toEqual(['regression-matrix.json 没有 axes 数组'])
  })
})

describe('parseFeatureFlags', () => {
  it('只认 features 声明块内的键：默认值判定、环境变量名、注释首句；消费者数来自 flagMaps', () => {
    const { rows, problems } = parseFeatureFlags(FEATURES_TS, FLAG_MAPS)
    expect(problems).toEqual([])
    expect(rows.map((r) => [r.id, r.line])).toEqual([['flag:matrixChat', 8], ['flag:matrixAuth', 10], ['flag:weird', 11]])
    expect(rows[0]).toEqual({
      id: 'flag:matrixChat', kind: 'feature-flag', title: '功能开关 matrixChat', summary: '无说明', line: 8, enforcedBy: 'config/features.ts',
      trigger: 'VITE_CUSTOM_MATRIX_CHAT', action: "关：显式设 'false' 才关；默认开", extra: { default: true, consumers: 0, testConsumers: 0, consumerFiles: 0 },
    })
    // 消费者只算非测试文件（a.ts 两处 + b.vue 一处）；测试文件里的引用单列为 testConsumers
    expect(rows[1]).toMatchObject({ summary: 'reserved：只门控导航。', trigger: 'VITE_CUSTOM_MATRIX_AUTH', action: "开：显式设 'true' 才开；默认关", extra: { default: false, consumers: 3, testConsumers: 1, consumerFiles: 2 } })
    expect(rows[2]).toMatchObject({ action: '默认值写法未识别', extra: { default: null } })
    expect(rows[2]).not.toHaveProperty('trigger')
    // 接口块里的同名键不算
    expect(rows).toHaveLength(3)
  })

  it('flagMaps 为 null 时消费者数记 null（未统计），与真的 0 个消费者区分；找不到声明块记 problem', () => {
    expect(parseFeatureFlags(FEATURES_TS, null).rows[1]?.extra).toMatchObject({ consumers: null, testConsumers: null, consumerFiles: null })
    const none = parseFeatureFlags('export const other = {}\n', FLAG_MAPS)
    expect(none.rows).toEqual([])
    expect(none.problems[0]).toContain('找不到')
  })
})

describe('readRuleMatrix', () => {
  it('四源齐全：available、四类计数、先类别后 id 的行序、repo 相对路径锚点', () => {
    seedAll()
    const report = readRuleMatrix({ repoRoot: dir, flagMaps: FLAG_MAPS, now })
    expect(report.available).toBe(true)
    expect(report.kinds).toEqual(['gate', 'sunset', 'regression-axis', 'feature-flag'])
    expect(report.stats).toEqual({ total: 9, byKind: { gate: 2, sunset: 2, 'regression-axis': 2, 'feature-flag': 3 }, truncated: false })
    expect(report.rows.map((r) => r.id)).toEqual([
      'L0.intent-drift', 'L0.scope-check',
      'qgate-health', 'spec-sections-baseline',
      'typecheck', 'vitest',
      'flag:matrixAuth', 'flag:matrixChat', 'flag:weird',
    ])
    expect(report.rows[0]?.source).toEqual({ path: '.qgate/gates/intent.yaml', line: 4 })
    expect(report.rows[1]?.source).toEqual({ path: 'custom/qgate/gate-packs/l0/gates/scope.yaml', line: 4 })
    expect(report.rows[3]?.source).toEqual({ path: 'config/mechanism-budget.json', line: 5 })
    expect(report.rows[6]?.source).toEqual({ path: 'config/features.ts', line: 10 })
  })

  it('只缺 config 下两份文件：门禁行照常，problems 点名缺席来源；四源全缺 available:false 不抛错', () => {
    write('.qgate/gates/intent.yaml', GATE_YAML)
    const partial = readRuleMatrix({ repoRoot: dir, now })
    expect(partial.available).toBe(true)
    expect(partial.stats.byKind).toMatchObject({ gate: 1, sunset: 0, 'regression-axis': 0, 'feature-flag': 0 })
    expect(partial.problems.join('；')).toContain('config/mechanism-budget.json')
    expect(partial.problems.join('；')).toContain('config/regression-matrix.json')
    expect(partial.problems.join('；')).toContain('config/features.ts')

    const empty = readRuleMatrix({ repoRoot: join(dir, 'none'), now })
    expect(empty.available).toBe(false)
    expect(empty.rows).toEqual([])
    expect(empty.problems.join('；')).toContain('门禁来源缺席')
  })

  it('类别过滤、行数上限（下限 10）与门禁文件数上限都生效并披露', () => {
    seedAll()
    const sunsetOnly = readRuleMatrix({ repoRoot: dir, now, kinds: ['sunset'] })
    expect(sunsetOnly.rows.map((r) => r.kind)).toEqual(['sunset', 'sunset'])
    expect(sunsetOnly.stats.total).toBe(2)
    // 类别筛选只决定返回哪些行：四类计数照常全给，界面上的类别 chip 不会因为筛了一类就把其余三类显示成 0
    expect(sunsetOnly.stats.byKind).toEqual({ gate: 2, sunset: 2, 'regression-axis': 2, 'feature-flag': 3 })
    expect(readRuleMatrix({ repoRoot: dir, now, kinds: ['nope'] as never }).rows).toEqual([])
    // 上限低于下限被夹到 10：9 行不截断
    const floored = readRuleMatrix({ repoRoot: dir, flagMaps: FLAG_MAPS, now, limit: 3 })
    expect(floored.rows).toHaveLength(9)
    expect(floored.stats.truncated).toBe(false)

    for (let i = 0; i < 205; i += 1) write(`.qgate/gates/g${String(i).padStart(3, '0')}.yaml`, GATE_YAML.replace('L0.intent-drift', `L0.g${String(i).padStart(3, '0')}`))
    const many = readRuleMatrix({ repoRoot: dir, now, limit: 2000, kinds: ['gate'] })
    expect(many.stats.byKind.gate).toBe(200)
    expect(many.problems.join('；')).toContain('门禁文件超过 200 个')
    const limited = readRuleMatrix({ repoRoot: dir, now, limit: 10, kinds: ['gate'] })
    expect(limited.rows).toHaveLength(10)
    expect(limited.stats.truncated).toBe(true)
    expect(limited.problems.join('；')).toContain('超过上限 10')
  })

  it('确定性：同一输入两次读结果逐字节一致', () => {
    seedAll()
    const a = JSON.stringify(readRuleMatrix({ repoRoot: dir, flagMaps: FLAG_MAPS, now }))
    expect(JSON.stringify(readRuleMatrix({ repoRoot: dir, flagMaps: FLAG_MAPS, now }))).toBe(a)
  })
})
