/**
 * overlay/knowledge · 代码库 AI 健康度（2026-12-18 L055 吸收：淘宝 AI 原生研发 M36/P236 收缩吸收）。
 *
 * 定位：文章 §3.4「建立 AI 健康度度量体系（如以 80 分为达标基线），量化牵引各业务系统演进」。
 * 文章只给了 80 分基线，没有公开维度与算法；本模块的五个维度与阈值是本仓自定，写在
 * 常量里并随报告返回，报告带 caveats 说明口径来源，不冒充文章口径：
 *   - 体量（20）：非测试代码文件行数 ≤ maxFileLines 的占比——大文件一次读不完，agent 只能靠猜补全；
 *   - 可定位（20）：ts/js/py 文件里至少有一个命名声明的占比——没有命名声明的文件难以引用与跳转；
 *   - 测试贴近（25）：非测试源文件有同名同级测试（`__tests__/<名>.test.*`、同级 `<名>.test.*`、
 *     Python `test_<名>.py`/`<名>_test.py`）的占比；
 *   - 扇出（15）：文件内部导入出度 ≤ maxInternalImportsPerFile 的占比——枢纽文件改动波及面大；
 *   - 头注（20）：首个非空行是注释的占比——本仓约定文件头注写用途与来源。
 * 另给一个不计分的参考项「锚点有效率」：专家骨架声明的锚点里 verified 占比（有核验汇总才算）。
 *
 * 边界：纯函数，无 IO；输入是 code-facts.ts 的 CodeFacts。只量代码库对 AI 的可读性，不评团队、
 * 流程与治理成熟度（那是 harness/ai-native-scorecard.ts 与 domain-readiness/ 的事）。
 * 测试文件不入分母（它们是支撑件，不是作业对象）；vue 不入可定位维度（见规格决策 D10）。
 */
import type { CodeFacts } from './code-facts'
import { verifyKnowledgeNodes, type KnowledgeNode, type KnowledgeTree } from './knowledge-tree'

export const AI_HEALTH_BASELINE = 80

export interface AiHealthThresholds {
  /** 单文件行数上限（超过计入体量不达标）。 */
  maxFileLines: number
  /** 单文件内部导入出度上限（超过计入扇出不达标）。 */
  maxInternalImportsPerFile: number
}

export const AI_HEALTH_THRESHOLDS: Readonly<AiHealthThresholds> = Object.freeze({
  maxFileLines: 400,
  maxInternalImportsPerFile: 15,
})

export type AiHealthDimensionId = 'size' | 'navigable' | 'testProximity' | 'fanOut' | 'headerComment'
/** 五个维度 id 的值清单（客户端词表成对守门对照用）。 */
export const AI_HEALTH_DIMENSION_IDS: readonly AiHealthDimensionId[] = ['size', 'navigable', 'testProximity', 'fanOut', 'headerComment']

export interface AiHealthDimension {
  id: AiHealthDimensionId
  weight: number
  /** 0..100；分母为 0 时为 null 且不计入总分（权重重新归一）。 */
  score: number | null
  passedFiles: number
  countedFiles: number
  skippedNote?: string
}

export interface AiHealthDirectory {
  /** scope 相对目录（按 dirDepth 层截取）。 */
  path: string
  files: number
  score: number | null
  weakest: AiHealthDimensionId | null
}

export interface AiHealthWeakFile {
  path: string
  language: string
  lines: number
  symbols: number
  internalImports: number
  /** 有无同名同级测试；测试文件与声明文件为 null。 */
  tested: boolean | null
  headerComment: boolean
}

export interface AiHealthUntestedDir {
  path: string
  sources: number
  untested: number
}

export interface AiHealthReport {
  available: boolean
  scope: string
  generatedAt: string
  score: number | null
  baseline: number
  passed: boolean
  thresholds: AiHealthThresholds
  dimensions: AiHealthDimension[]
  /** 参考项（不计分）：专家骨架锚点的 verified 占比；没有核验汇总时为 null。 */
  anchorValidity: { score: number | null; note: string }
  directories: AiHealthDirectory[]
  weakest: {
    largestFiles: AiHealthWeakFile[]
    noSymbolFiles: AiHealthWeakFile[]
    untestedByDir: AiHealthUntestedDir[]
  }
  caveats: string[]
  problems: string[]
}

export interface AiHealthOptions {
  /** 知识树；给了才按专家骨架节点的锚点算参考项「锚点有效率」。 */
  tree?: KnowledgeTree | null
  /** 分目录读数的目录深度（相对 scope），夹在 1..4，缺省 2。 */
  dirDepth?: number
}

/** 分目录读数：少于这个文件数的目录不列；最多列这么多目录。 */
export const MIN_DIR_FILES = 3
export const MAX_DIRECTORIES = 20

export const AI_HEALTH_CAVEATS: readonly string[] = [
  '五个维度与阈值是本仓自定；文章只给出 80 分达标基线，未公开维度与算法。',
  '测试文件（`__tests__/`、`*.test.*`、`*.spec.*`、`test_*.py`）不入分母。',
  'vue 文件不入「可定位」维度：单文件组件脚本块多为顶层 ref/computed，行级规则抽不到命名声明。',
  '测试贴近只认同名同级测试，目录里有 `__tests__` 但没有同名测试的源文件按未覆盖计。',
  `分目录读数只列不少于 ${MIN_DIR_FILES} 个代码文件的目录，最多 ${MAX_DIRECTORIES} 个，按分数从低到高。`,
]

const TEST_FILE_RE = /(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]*\.py$|(^|\/)[^/]*_test\.py$/
const DECL_FILE_RE = /\.d\.ts$/

interface FileRow {
  path: string
  language: string
  lines: number
  symbols: number
  internalImports: number
  tested: boolean | null
  headerComment: boolean
}

/** 测试文件路径 → 它所覆盖的源文件键（去掉测试目录与测试后缀后的 `<源目录>/<名>`）。 */
function sourceKeyOfTest(path: string): string | null {
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  const name = path.slice(path.lastIndexOf('/') + 1)
  const m = /^(.+)\.(?:test|spec)\.[cm]?[jt]sx?$/.exec(name) ?? /^test_(.+)\.py$/.exec(name) ?? /^(.+)_test\.py$/.exec(name)
  const stem = m?.[1]
  if (!stem) return null
  const inTestsDir = dir.endsWith('/__tests__')
  const sourceDir = inTestsDir ? dir.slice(0, -'/__tests__'.length) : dir
  return `${sourceDir}/${stem}`
}

function dirOf(path: string, depth: number, scope: string): string {
  let rel = path
  if (scope && rel.startsWith(`${scope}/`)) rel = rel.slice(scope.length + 1)
  const parts = rel.split('/')
  parts.pop()
  return parts.slice(0, depth).join('/') || '.'
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

/** 五维度的逐文件判定：返回每个维度「达标文件数 / 计入文件数」。 */
function dimensionReadings(rows: FileRow[]): Record<AiHealthDimensionId, { passed: number; counted: number }> {
  const out: Record<AiHealthDimensionId, { passed: number; counted: number }> = {
    size: { passed: 0, counted: 0 },
    navigable: { passed: 0, counted: 0 },
    testProximity: { passed: 0, counted: 0 },
    fanOut: { passed: 0, counted: 0 },
    headerComment: { passed: 0, counted: 0 },
  }
  for (const r of rows) {
    out.size.counted += 1
    if (r.lines <= AI_HEALTH_THRESHOLDS.maxFileLines) out.size.passed += 1
    if (r.language !== 'vue' && !DECL_FILE_RE.test(r.path)) {
      out.navigable.counted += 1
      if (r.symbols >= 1) out.navigable.passed += 1
    }
    if (r.tested !== null && !DECL_FILE_RE.test(r.path)) {
      out.testProximity.counted += 1
      if (r.tested) out.testProximity.passed += 1
    }
    out.fanOut.counted += 1
    if (r.internalImports <= AI_HEALTH_THRESHOLDS.maxInternalImportsPerFile) out.fanOut.passed += 1
    out.headerComment.counted += 1
    if (r.headerComment) out.headerComment.passed += 1
  }
  return out
}

const DIMENSIONS: ReadonlyArray<{ id: AiHealthDimensionId; weight: number }> = [
  { id: 'size', weight: 20 },
  { id: 'navigable', weight: 20 },
  { id: 'testProximity', weight: 25 },
  { id: 'fanOut', weight: 15 },
  { id: 'headerComment', weight: 20 },
]

function scoreOf(readings: Record<AiHealthDimensionId, { passed: number; counted: number }>): { score: number | null; weakest: AiHealthDimensionId | null } {
  let weighted = 0
  let weightSum = 0
  let weakest: AiHealthDimensionId | null = null
  let weakestValue = 101
  for (const d of DIMENSIONS) {
    const r = readings[d.id]
    if (r.counted === 0) continue
    const s = (r.passed / r.counted) * 100
    weighted += s * d.weight
    weightSum += d.weight
    if (s < weakestValue) {
      weakestValue = s
      weakest = d.id
    }
  }
  return { score: weightSum === 0 ? null : round1(weighted / weightSum), weakest }
}

/**
 * 代码库 AI 健康度评分。facts 不可用（scope 非法/目录缺失）时返回 available:false 与问题清单。
 */
export function scoreAiHealth(facts: CodeFacts, options: AiHealthOptions = {}): AiHealthReport {
  const dirDepth = Math.max(1, Math.min(4, Math.floor(options.dirDepth ?? 2)))
  const problems = [...facts.problems]
  if (!facts.available) {
    return {
      available: false,
      scope: facts.scope,
      generatedAt: facts.generatedAt,
      score: null,
      baseline: AI_HEALTH_BASELINE,
      passed: false,
      thresholds: { ...AI_HEALTH_THRESHOLDS },
      dimensions: [],
      anchorValidity: { score: null, note: '事实层不可用，未计算' },
      directories: [],
      weakest: { largestFiles: [], noSymbolFiles: [], untestedByDir: [] },
      caveats: [...AI_HEALTH_CAVEATS],
      problems,
    }
  }

  const symbolsByPath = new Map<string, number>()
  for (const s of facts.symbols) symbolsByPath.set(s.path, (symbolsByPath.get(s.path) ?? 0) + 1)
  const outByPath = new Map<string, number>()
  for (const e of facts.imports) {
    if (e.external) continue
    outByPath.set(e.from, (outByPath.get(e.from) ?? 0) + 1)
  }
  const covered = new Set<string>()
  for (const f of facts.files) {
    if (!TEST_FILE_RE.test(f.path)) continue
    const key = sourceKeyOfTest(f.path)
    if (key) covered.add(key)
  }

  const rows: FileRow[] = []
  for (const f of facts.files) {
    if (TEST_FILE_RE.test(f.path)) continue
    const name = f.path.slice(f.path.lastIndexOf('/') + 1)
    const stem = DECL_FILE_RE.test(name) ? name.slice(0, -'.d.ts'.length) : name.slice(0, name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length)
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''
    rows.push({
      path: f.path,
      language: f.language,
      lines: f.lines,
      symbols: symbolsByPath.get(f.path) ?? 0,
      internalImports: outByPath.get(f.path) ?? 0,
      tested: DECL_FILE_RE.test(f.path) ? null : covered.has(`${dir}/${stem}`),
      headerComment: f.headerComment,
    })
  }

  const readings = dimensionReadings(rows)
  const dimensions: AiHealthDimension[] = DIMENSIONS.map((d) => {
    const r = readings[d.id]
    return {
      id: d.id,
      weight: d.weight,
      score: r.counted === 0 ? null : round1((r.passed / r.counted) * 100),
      passedFiles: r.passed,
      countedFiles: r.counted,
      ...(r.counted === 0 ? { skippedNote: '范围内没有可计入的文件，权重不参与总分' } : {}),
    }
  })
  const total = scoreOf(readings)

  // 分目录读数：同一套五维度按目录分别算，列最弱的 20 个目录（分数低、文件多者优先）。
  const byDir = new Map<string, FileRow[]>()
  for (const r of rows) {
    const key = dirOf(r.path, dirDepth, facts.scope)
    const list = byDir.get(key)
    if (list) list.push(r)
    else byDir.set(key, [r])
  }
  // 少于 MIN_DIR_FILES 个文件的目录不列（一两个文件的目录分数没有统计意义，会把最弱清单刷屏）。
  const directories: AiHealthDirectory[] = [...byDir.entries()]
    .filter(([, list]) => list.length >= MIN_DIR_FILES)
    .map(([path, list]) => ({ path, files: list.length, ...scoreOf(dimensionReadings(list)) }))
    .sort((a, b) => {
      const sa = a.score ?? 101
      const sb = b.score ?? 101
      if (sa !== sb) return sa - sb
      return b.files - a.files || a.path.localeCompare(b.path)
    })
    .slice(0, MAX_DIRECTORIES)

  const toWeak = (r: FileRow): AiHealthWeakFile => ({ ...r })
  const largestFiles = [...rows].sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path)).slice(0, 10).map(toWeak)
  const noSymbolFiles = rows
    .filter((r) => r.language !== 'vue' && !DECL_FILE_RE.test(r.path) && r.symbols === 0)
    .sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path))
    .slice(0, 10)
    .map(toWeak)

  const untestedByDir = new Map<string, { sources: number; untested: number }>()
  for (const r of rows) {
    if (r.tested === null) continue
    const key = dirOf(r.path, dirDepth + 1, facts.scope)
    const entry = untestedByDir.get(key) ?? { sources: 0, untested: 0 }
    entry.sources += 1
    if (!r.tested) entry.untested += 1
    untestedByDir.set(key, entry)
  }
  const untested: AiHealthUntestedDir[] = [...untestedByDir.entries()]
    .filter(([, v]) => v.untested > 0)
    .map(([path, v]) => ({ path, sources: v.sources, untested: v.untested }))
    .sort((a, b) => b.untested - a.untested || a.path.localeCompare(b.path))
    .slice(0, 8)

  // 锚点有效率只看专家骨架节点：算法树的锚点是从代码现抽的，核验必过，计进去没有信息量。
  const skeletonNodes: KnowledgeNode[] = []
  if (options.tree) {
    const collect = (n: KnowledgeNode): void => {
      if (n.kind === 'skeleton') skeletonNodes.push(n)
      for (const c of n.children) collect(c)
    }
    collect(options.tree.root)
  }
  let verifiedSkeleton = 0
  let staleSkeleton = 0
  let skeletonAnchors = 0
  // 查找表只建一次：逐个节点各建一遍在两万多节点的大域上要上百毫秒。
  for (const v of verifyKnowledgeNodes(skeletonNodes, facts)) {
    skeletonAnchors += v.checked
    if (v.status === 'verified') verifiedSkeleton += 1
    else if (v.status === 'stale') staleSkeleton += 1
  }
  const anchorDenominator = verifiedSkeleton + staleSkeleton
  const anchorValidity = {
    score: anchorDenominator > 0 ? round1((verifiedSkeleton / anchorDenominator) * 100) : null,
    note: !options.tree
      ? '未提供知识树，未计算'
      : skeletonNodes.length === 0
        ? '没有配置专家骨架，未计算'
        : anchorDenominator > 0
          ? `骨架节点 verified ${verifiedSkeleton} / verified+stale ${anchorDenominator}（锚点 ${skeletonAnchors}）`
          : '骨架节点都无锚点，未计算',
  }

  const score = total.score
  return {
    available: true,
    scope: facts.scope,
    generatedAt: facts.generatedAt,
    score,
    baseline: AI_HEALTH_BASELINE,
    passed: score !== null && score >= AI_HEALTH_BASELINE,
    thresholds: { ...AI_HEALTH_THRESHOLDS },
    dimensions,
    anchorValidity,
    directories,
    weakest: { largestFiles, noSymbolFiles, untestedByDir: untested },
    caveats: [...AI_HEALTH_CAVEATS],
    problems,
  }
}
