// 编译执行器（L058 吸收 M18/M19/M20）：锚点核验、增量/全量/noop 计划、按目标串行与整批回滚。
// 约束：基线按 ownerNamespace 隔离；noop 零写入；人工记录保护失败或写盘异常一律回滚到写前快照。
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { contextShareDir, outputsRootDir, baselineFilePath, readJsonStrict, atomicWriteText, atomicWriteJson } from './store'
import { namespaceDirOf, checkSharedPathWrite } from './namespace-guard'
import { mergeProtectedConflicts, hasHumanRecords } from './conflict-contract'
import { computeContentHash, verifyProvenanceAnchor } from './provenance-guard'
import { normalizeCompileName, executionSignatureOf, planCompile, COMPILER_VERSION } from './compile-state'
import { compileProjectWiki } from './wiki-compiler'
import { compileTeamPlaybook } from './playbook-compiler'
import type { BaselineShape, CompileOutput, CompileProfile, CompileRunSummary, CompileSourceEntry } from './types'

interface StoredBaseline extends BaselineShape {
  ownerNamespace?: string
}

interface FileSnapshot {
  content: string
  mtimeMs: number
  atimeMs: number
}

const chains = new Map<string, Promise<unknown>>()

function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = chains.get(key) ?? Promise.resolve()
  const run = prev.catch(() => undefined).then(task)
  chains.set(key, run)
  return run.finally(() => {
    if (chains.get(key) === run) chains.delete(key)
  })
}

export function compileOutputDir(ownerNamespace: string, name: string, env?: NodeJS.ProcessEnv): string {
  const norm = normalizeCompileName(name)
  const rootOut = resolve(outputsRootDir(env))
  const ownerSeg = namespaceDirOf(ownerNamespace)
  const guard = checkSharedPathWrite(ownerNamespace, `${ownerSeg}/${norm}`)
  if (!guard.allowed) throw new Error(`compile namespace guard rejected target: ${guard.code}`)
  const dir = resolve(rootOut, ownerSeg, norm)
  const rel = relative(rootOut, dir)
  const parts = rel.split(sep)
  if (!dir.startsWith(rootOut + sep) || parts.length !== 2 || parts.some((p) => !p || p === '.' || p === '..')) {
    throw new Error('compile output dir must be exactly two levels under outputs root')
  }
  return dir
}

function baselinePathFor(ownerNamespace: string, name: string, env?: NodeJS.ProcessEnv): string {
  const norm = normalizeCompileName(name)
  const baseRoot = resolve(dirname(baselineFilePath(norm, env)))
  const file = resolve(baseRoot, namespaceDirOf(ownerNamespace), `${norm}.json`)
  const rel = relative(baseRoot, file)
  if (!file.startsWith(baseRoot + sep) || rel.split(sep).length !== 2 || isAbsolute(rel)) {
    throw new Error('baseline path escaped baselines root')
  }
  return file
}

function safePagePath(outDir: string, relPath: string): string | null {
  if (!relPath || relPath.includes('\0')) return null
  const abs = resolve(outDir, relPath)
  const rel = relative(outDir, abs)
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return null
  return abs
}

function listMarkdownRelPaths(rootDir: string): string[] {
  const out: string[] = []
  if (!existsSync(rootDir)) return out
  const walk = (absDir: string): void => {
    for (const ent of readdirSync(absDir, { withFileTypes: true })) {
      const abs = join(absDir, ent.name)
      if (ent.isDirectory()) walk(abs)
      else if (ent.isFile() && ent.name.endsWith('.md')) out.push(relative(rootDir, abs))
    }
  }
  walk(rootDir)
  return out
}

function collectSnapshot(rootDir: string): { files: Map<string, FileSnapshot>; dirs: Set<string> } {
  const files = new Map<string, FileSnapshot>()
  const dirs = new Set<string>()
  if (!existsSync(rootDir)) return { files, dirs }
  const walk = (absDir: string): void => {
    for (const ent of readdirSync(absDir, { withFileTypes: true })) {
      const abs = join(absDir, ent.name)
      if (ent.isDirectory()) {
        dirs.add(relative(rootDir, abs))
        walk(abs)
      } else if (ent.isFile() && ent.name.endsWith('.md')) {
        const st = statSync(abs)
        files.set(relative(rootDir, abs), { content: readFileSync(abs, 'utf8'), mtimeMs: st.mtimeMs, atimeMs: st.atimeMs })
      }
    }
  }
  walk(rootDir)
  return { files, dirs }
}

function rollbackSnapshot(
  outDir: string,
  snap: { files: Map<string, FileSnapshot>; dirs: Set<string> },
  baselineFile: string,
  beforeBaselineRaw: string | null,
  beforeBaselineMtimeMs: number | null,
  faultHook?: (absPath: string) => void,
): string[] {
  // 回滚自身任何一步失败都必须收集并继续后续恢复动作（绝不因一处失败中断整轮回滚再谎报成功，P1-6）。
  const failures: string[] = []
  // 1. 先恢复原文件内容与时间戳（逐文件独立 try/catch）。
  for (const [rel, item] of snap.files) {
    const abs = join(outDir, rel)
    try {
      // 内容与快照逐字相同即未改动：跳过重写，保留原 inode/mtime，且只读目录未改字节不触发假恢复失败（N-4）
      let alreadySame = false
      try {
        alreadySame = readFileSync(abs, 'utf8') === item.content
      } catch {
        alreadySame = false
      }
      if (alreadySame) continue
      faultHook?.(abs)
      atomicWriteText(abs, item.content, { mode: 0o600 })
      try {
        utimesSync(abs, new Date(item.atimeMs), new Date(item.mtimeMs))
      } catch {
        // 时间戳恢复失败不影响内容正确性。
      }
    } catch {
      failures.push(`restore:${rel}`)
    }
  }
  // 2. 删除本次新建但快照外的全部 .md（含移入 _preserved 的副本）。
  for (const rel of listMarkdownRelPaths(outDir)) {
    if (!snap.files.has(rel)) {
      const abs = join(outDir, rel)
      try {
        if (existsSync(abs)) rmSync(abs, { force: true })
      } catch {
        failures.push(`remove:${rel}`)
      }
    }
  }
  // 3. 清理本次新增目录（自底向上仅删空目录，绝不递归强删非空目录）。
  const currentDirs: string[] = []
  if (existsSync(outDir)) {
    const walkDirs = (absDir: string): void => {
      for (const ent of readdirSync(absDir, { withFileTypes: true })) {
        if (ent.isDirectory()) {
          const abs = join(absDir, ent.name)
          currentDirs.push(abs)
          walkDirs(abs)
        }
      }
    }
    walkDirs(outDir)
  }
  currentDirs.sort((a, b) => b.length - a.length)
  for (const dir of currentDirs) {
    if (!snap.dirs.has(relative(outDir, dir))) {
      try {
        rmSync(dir, { force: true })
      } catch {
        // 非空目录（如残留非 md 文件）保留现场，不扩大删除面。
      }
    }
  }
  // 4. 基线兜底恢复（独立 try/catch）。
  try {
    if (beforeBaselineRaw === null) {
      if (existsSync(baselineFile)) rmSync(baselineFile, { force: true })
    } else {
      const current = existsSync(baselineFile) ? readFileSync(baselineFile, 'utf8') : null
      if (current !== beforeBaselineRaw) {
        faultHook?.(baselineFile)
        atomicWriteText(baselineFile, beforeBaselineRaw, { mode: 0o600 })
        if (beforeBaselineMtimeMs !== null) {
          try {
            utimesSync(baselineFile, new Date(beforeBaselineMtimeMs), new Date(beforeBaselineMtimeMs))
          } catch {
            // 忽略时间戳恢复失败。
          }
        }
      }
    }
  } catch {
    failures.push('baseline')
  }
  return failures
}

function readBaselineForRun(file: string): { hasBaseline: boolean; baseline: StoredBaseline | null } {
  let loaded: StoredBaseline | null = null
  try {
    loaded = readJsonStrict<StoredBaseline | null>(file, () => null)
  } catch (err) {
    throw Object.assign(new Error('baseline-unreadable'), { code: 'baseline-unreadable', cause: err })
  }
  if (loaded === null) return { hasBaseline: false, baseline: null }
  if (
    typeof loaded !== 'object' ||
    typeof loaded.executionSignature !== 'string' ||
    !loaded.sourceHashes ||
    typeof loaded.sourceHashes !== 'object' ||
    !Array.isArray(loaded.pages)
  ) {
    throw Object.assign(new Error('baseline-unreadable'), { code: 'baseline-unreadable' })
  }
  return { hasBaseline: true, baseline: loaded }
}

function prepareCompileInputs(opts: {
  root: string
  entries: CompileSourceEntry[]
  allowedExtraRoots?: string[]
}): { cleanEntries: CompileSourceEntry[]; droppedUnverifiedAnchor: number } {
  const allowedRoots = [opts.root, contextShareDir(), ...(opts.allowedExtraRoots ?? [])].filter(
    (r) => typeof r === 'string' && r.trim().length > 0,
  )
  const verified: CompileSourceEntry[] = []
  for (const e of opts.entries) {
    let pass = false
    try {
      pass = verifyProvenanceAnchor(allowedRoots, e.sourceRef) === true
    } catch {
      pass = false
    }
    if (pass) verified.push(e)
  }
  const droppedUnverifiedAnchor = opts.entries.length - verified.length

  // 先按 key 字典序稳定排序再保留首个，保证同一输入集合顺序变化不影响去重结果。
  const sorted = [...verified].sort((a, b) => {
    if (a.key !== b.key) return a.key < b.key ? -1 : 1
    if (a.text !== b.text) return a.text < b.text ? -1 : 1
    if (a.sourceRef.path !== b.sourceRef.path) return a.sourceRef.path < b.sourceRef.path ? -1 : 1
    return a.sourceRef.line - b.sourceRef.line
  })
  const seen = new Set<string>()
  const cleanEntries: CompileSourceEntry[] = []
  for (const e of sorted) {
    if (seen.has(e.key)) continue
    seen.add(e.key)
    cleanEntries.push(e)
  }
  return { cleanEntries, droppedUnverifiedAnchor }
}

export async function runCompile(opts: {
  ownerNamespace: string
  name: string
  profile: CompileProfile
  teamKey: string
  instruction?: string
  withIndex?: boolean
  root: string
  entries: CompileSourceEntry[]
  allowedExtraRoots?: string[]
  nowSec?: number
  nowMs?: number
  __failBeforeWriteIndexForTests?: number
  /** 测试专用故障注入钩子：page-write / baseline-write / rollback-write 阶段抛错模拟磁盘双故障。 */
  __faultForTests?: (phase: 'page-write' | 'baseline-write' | 'rollback-write', absPath: string) => void
}): Promise<CompileRunSummary> {
  const ownerSeg = namespaceDirOf(opts.ownerNamespace)
  if (!ownerSeg || !ownerSeg.trim()) throw new Error('owner namespace required')
  const name = normalizeCompileName(opts.name)
  if (opts.profile !== 'project-wiki' && opts.profile !== 'team-playbook') {
    throw new Error('invalid compile profile')
  }
  const profile: CompileProfile = opts.profile
  const teamKey = (opts.teamKey ?? '').trim()
  if (!teamKey) throw new Error('teamKey required')
  const instruction = opts.instruction ?? ''
  const withIndex = opts.withIndex === true
  const outDir = compileOutputDir(opts.ownerNamespace, name)
  const baseFile = baselinePathFor(opts.ownerNamespace, name)

  return enqueue(outDir, async () => {
    const nowMs = opts.nowMs ?? Date.now()
    const nowSec = opts.nowSec ?? Math.floor(nowMs / 1000)
    const compiledAt = new Date(nowMs).toISOString()

    // 1. 基线严格读取（必须在快照与任何写盘之前）：仅 ENOENT 视为无基线。
    const { hasBaseline, baseline } = readBaselineForRun(baseFile)

    // 2. 锚点核验与 key 去重。
    const { cleanEntries, droppedUnverifiedAnchor } = prepareCompileInputs({
      root: opts.root,
      entries: opts.entries,
      allowedExtraRoots: opts.allowedExtraRoots,
    })

    // 3. 纯编译产预期 body 与冲突记录。
    const output: CompileOutput =
      profile === 'project-wiki'
        ? compileProjectWiki({ entries: cleanEntries, nowSec })
        : compileTeamPlaybook({ entries: cleanEntries, withIndex, nowSec })

    const expectedPages = Object.keys(output.bodies).sort()
    // 计算「若锚点全有效本应产出的页」与「剔除坏锚后实际产出页」的差集，作为真实 skippedPages（P1-5）
    let skippedPages = 0
    if (droppedUnverifiedAnchor > 0) {
      const rawByKey = new Map<string, CompileSourceEntry>()
      const sortedRaw = [...opts.entries].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      for (const e of sortedRaw) {
        if (!rawByKey.has(e.key)) rawByKey.set(e.key, e)
      }
      const rawEntries = [...rawByKey.values()]
      const rawOut = profile === 'project-wiki'
        ? compileProjectWiki({ entries: rawEntries, nowSec })
        : compileTeamPlaybook({ entries: rawEntries, withIndex, nowSec })
      skippedPages = Object.keys(rawOut.bodies).filter((p) => !(p in output.bodies)).length
    }
    const existingPagesOnDisk = new Set<string>()
    for (const rel of expectedPages) {
      const abs = safePagePath(outDir, rel)
      if (abs && existsSync(abs) && statSync(abs).isFile()) existingPagesOnDisk.add(rel)
    }

    const sourceHashes: Record<string, string> = {}
    for (const e of cleanEntries) {
      // 哈希参与渲染的全部规范化字段（lineageKey/value/subjectKey/kind/evidenceLevel 等变化都不能误报 noop，P2-6）
      sourceHashes[e.key] = computeContentHash(JSON.stringify({
        key: e.key,
        topic: e.topic,
        title: e.title,
        text: e.text,
        kind: e.kind,
        evidenceLevel: e.evidenceLevel,
        lineageKey: e.lineageKey,
        subjectKey: e.subjectKey ?? null,
        claimGroupKey: e.claimGroupKey ?? null,
        value: e.value ?? null,
        ownerTag: e.ownerTag ?? null,
        supersedeKeys: e.supersedeKeys ?? null,
        statusTier: e.statusTier ?? null,
        sourceRef: { path: e.sourceRef.path, line: e.sourceRef.line },
      }))
    }
    const execSig = executionSignatureOf({
      profile,
      teamKey,
      instruction: `${instruction}\n__withIndex=${withIndex ? '1' : '0'}__`,
      compilerVersion: COMPILER_VERSION,
    })

    const plan = planCompile({
      hasBaseline,
      baselineSignature: baseline ? baseline.executionSignature : null,
      currentSignature: execSig,
      baselineHashes: baseline ? baseline.sourceHashes : {},
      currentHashes: sourceHashes,
      expectedPages,
      existingPagesOnDisk,
    })

    if (plan.noop && baseline) {
      // noop 零写入：不动产物、不动基线、不动目录结构。
      return {
        name,
        profile,
        teamKey,
        mode: 'noop',
        completionStatus: 'noop',
        written: 0,
        unchanged: expectedPages.length,
        removedPages: 0,
        archivedPreservedPages: 0,
        droppedUnverifiedAnchor,
        unresolvedConflicts: baseline.unresolvedConflicts ?? 0,
        skippedPages: baseline.skippedPages ?? 0,
        pages: expectedPages,
        outputDir: outDir,
        compiledAt: baseline.lastCompiledAt,
      }
    }

    const beforeBaselineRaw = existsSync(baseFile) ? readFileSync(baseFile, 'utf8') : null
    const beforeBaselineMtimeMs = existsSync(baseFile) ? statSync(baseFile).mtimeMs : null
    const snap = collectSnapshot(outDir)

    let written = 0
    let unchanged = 0
    let removedPages = 0
    let archivedPreservedPages = 0
    let unresolvedConflicts = 0

    try {
      mkdirSync(outDir, { recursive: true })

      for (let idx = 0; idx < expectedPages.length; idx++) {
        if (opts.__failBeforeWriteIndexForTests !== undefined && opts.__failBeforeWriteIndexForTests === idx) {
          throw Object.assign(new Error('injected failure before writing next file'), { code: 'injected_write_failure' })
        }
        const relPath = expectedPages[idx] ?? ''
        const absPath = safePagePath(outDir, relPath)
        const nextBody = output.bodies[relPath] ?? ''
        if (!absPath || !nextBody.trim()) {
          throw Object.assign(new Error('invalid compiled page path or empty body'), { code: 'invalid_compiled_page' })
        }
        const existing = existsSync(absPath) ? readFileSync(absPath, 'utf8') : null
        const res = mergeProtectedConflicts(existing, nextBody, output.conflictsByPage[relPath] ?? [], nowSec)
        if (!res.success) {
          throw Object.assign(new Error(`compile page rejected: ${res.code}`), {
            code: 'compile_page_rejected',
            rejectCode: res.code,
            page: relPath,
          })
        }
        if (res.content !== existing) {
          opts.__faultForTests?.('page-write', absPath)
          atomicWriteText(absPath, res.content, { mode: 0o600 })
          written++
        } else {
          unchanged++
        }
        unresolvedConflicts += res.unresolvedCount
      }

      // 退出活跃集的旧页：含人工记录移入 _preserved 留档，纯自动页直接移除。
      const expectedSet = new Set(expectedPages)
      const previousPages = baseline ? [...baseline.pages].sort() : []
      for (const rel of previousPages) {
        if (expectedSet.has(rel)) continue
        const absPath = safePagePath(outDir, rel)
        if (!absPath || !existsSync(absPath) || !statSync(absPath).isFile()) continue
        const content = readFileSync(absPath, 'utf8')
        if (hasHumanRecords(content)) {
          const preferredRel = join('_preserved', rel)
          let destAbs = join(outDir, preferredRel)
          if (existsSync(destAbs)) {
            const dot = rel.lastIndexOf('.')
            const stemRel = dot > 0 ? rel.slice(0, dot) : rel
            let n = 0
            destAbs = join(outDir, '_preserved', `${stemRel}.${nowMs}.md`)
            while (existsSync(destAbs)) {
              n++
              destAbs = join(outDir, '_preserved', `${stemRel}.${nowMs}.${n}.md`)
            }
          }
          const checkedDest = safePagePath(outDir, relative(outDir, destAbs))
          if (!checkedDest || checkedDest !== destAbs) {
            throw Object.assign(new Error('invalid preserved target path'), { code: 'invalid_preserved_path' })
          }
          atomicWriteText(destAbs, content, { mode: 0o600 })
          rmSync(absPath, { force: true })
          archivedPreservedPages++
        } else {
          rmSync(absPath, { force: true })
          removedPages++
        }
      }

      // 全部页面成功后才写基线；写入异常同样走 catch 回滚产物。
      const nextBaseline: StoredBaseline = {
        version: 1,
        name,
        profile,
        teamKey,
        ownerNamespace: opts.ownerNamespace,
        executionSignature: execSig,
        sourceHashes,
        pages: expectedPages,
        lastMode: plan.mode,
        lastCompiledAt: compiledAt,
        unresolvedConflicts,
        skippedPages,
      }
      opts.__faultForTests?.('baseline-write', baseFile)
      atomicWriteJson(baseFile, nextBaseline, { mode: 0o600 })

      return {
        name,
        profile,
        teamKey,
        mode: plan.mode,
        completionStatus: 'completed',
        written,
        unchanged,
        removedPages,
        archivedPreservedPages,
        droppedUnverifiedAnchor,
        unresolvedConflicts,
        skippedPages,
        pages: expectedPages,
        outputDir: outDir,
        compiledAt,
      }
    } catch (err) {
      let rbFailures: string[] = []
      try {
        rbFailures = rollbackSnapshot(
          outDir,
          snap,
          baseFile,
          beforeBaselineRaw,
          beforeBaselineMtimeMs,
          (abs) => opts.__faultForTests?.('rollback-write', abs),
        )
      } catch {
        rbFailures = ['rollback-unhandled']
      }
      const causeCode = err !== null && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
        ? ((err as { code: string }).code)
        : 'unknown'
      if (rbFailures.length > 0) {
        throw Object.assign(new Error('编译回滚未完全完成，产物目录可能不一致'), {
          code: 'compile_rollback_failed',
          failedCount: rbFailures.length,
          causeCode,
        })
      }
      if (causeCode === 'compile_page_rejected') {
        const rawRej = err as { rejectCode?: unknown; page?: unknown }
        const rejectCode = typeof rawRej.rejectCode === 'string' ? rawRej.rejectCode : 'page_rejected'
        const page = typeof rawRej.page === 'string' ? rawRej.page : ''
        throw Object.assign(new Error('编译页面未通过冲突保护校验（已回滚到跑前状态）'), {
          code: 'compile_page_rejected',
          rejectCode,
          page,
        })
      }
      throw Object.assign(new Error('编译写盘或基线更新失败（已回滚到跑前状态）'), {
        code: 'compile_write_rolled_back',
        causeCode,
      })
    }
  })
}

export function readCompileStatus(
  ownerNamespace: string,
  name: string,
  env?: NodeJS.ProcessEnv,
): {
  available: boolean
  name: string
  mode?: string
  lastCompiledAt?: string
  pages: string[]
  baselineSignature?: string
} {
  let normName: string
  let file: string
  try {
    normName = normalizeCompileName(name)
    if (typeof ownerNamespace !== 'string' || !ownerNamespace.trim()) {
      return { available: false, name: typeof name === 'string' ? name : '', pages: [] }
    }
    file = baselinePathFor(ownerNamespace, normName, env)
  } catch {
    return { available: false, name: typeof name === 'string' ? name : '', pages: [] }
  }
  if (!existsSync(file)) return { available: false, name: normName, pages: [] }
  try {
    const loaded = readJsonStrict<StoredBaseline | null>(file, () => null)
    if (!loaded || typeof loaded !== 'object' || !Array.isArray(loaded.pages)) {
      return { available: false, name: normName, pages: [] }
    }
    return {
      available: true,
      name: normName,
      mode: loaded.lastMode,
      lastCompiledAt: loaded.lastCompiledAt,
      pages: loaded.pages,
      baselineSignature: loaded.executionSignature,
    }
  } catch {
    return { available: false, name: normName, pages: [] }
  }
}
