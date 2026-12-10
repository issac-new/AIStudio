// 配置发现与加载：.qgate/（项目）+ 内置 gate-packs（随包分发）。
// YAML/JSON 双格式（JSON 为 YAML 子集）；yaml 包缺失时 YAML 文件 → 诊断而非 crash（设计 §9）。

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml } from 'yaml'
import type { Claim, GateSpec, Profile } from './types.js'
import { parseClaim, parseGateSpec, parseProfile, type Diagnostic } from './parse.js'
import { parseOntologyConfig, type OntologyConfig } from '../ontology/provider.js'

export interface QGateProjectConfig {
  profile?: string
  claims: Claim[]
  /** 项目自定义门（同 id 覆盖 pack 门）。 */
  gates: GateSpec[]
  evidenceCommit?: boolean
  /** P6：语义 Provider 配置（off/缺省 = 关闭）。 */
  ontology: OntologyConfig
  /** 档位后强制启用清单（round-2，控制席裁决 2026-11-06）：profile disable 之后按 id
   *  逐门复活（发布流需覆盖被档位域级禁用的门，如 vibe-fast 下的 L4 governance.orgscale，
   *  其 claim 在 qgate.yaml 已声明）。id 不匹配任何门时 no-op（无暗门可开）。 */
  enableGates?: string[]
}

export interface LoadResult {
  config: QGateProjectConfig
  gates: GateSpec[]
  profiles: Profile[]
  diagnostics: Diagnostic[]
  projectRoot: string
  qgateDir: string
}

// 静态 import yaml：qgate 唯一运行时依赖（package.json 已声明；JSON 是 YAML 子集，天然双格式）。

function readStructured(file: string): { value: unknown } | { error: string } {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (e) {
    return { error: `read failed: ${(e as Error).message}` }
  }
  try {
    return { value: parseYaml(text) }
  } catch (e) {
    return { error: `parse failed: ${(e as Error).message}` }
  }
}

function loadYamlDir<T>(
  dir: string,
  parseOne: (raw: unknown) => T | null,
  diagnostics: Diagnostic[],
): T[] {
  const out: T[] = []
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir).sort()) {
    if (!/\.(ya?ml|json)$/i.test(name)) continue
    const file = join(dir, name)
    const res = readStructured(file)
    if ('error' in res) {
      diagnostics.push({ path: file, message: res.error })
      continue
    }
    const parsed = parseOne(res.value)
    if (!parsed) {
      diagnostics.push({ path: file, message: 'schema invalid (tolerant parse returned null)' })
      continue
    }
    out.push(parsed)
  }
  return out
}

/** 内置 gate-packs 根：dist/../gate-packs（源内运行时 src/../gate-packs）。 */
export function builtinPacksRoot(): string {
  // 测试接缝（批三变更 5 收口）：rebind 扫描面含 built-in 侧后，任何对真 dist 包跑
  // intent --revise 的夹具都会把夹具哈希写进仓库内置门——测试经此 env 把内置根指到夹具。
  // 生产不设该变量，行为不变。
  const override = process.env.QGATE_BUILTIN_PACKS_ROOT?.trim()
  if (override) return override
  const here = fileURLToPath(import.meta.url)
  // dist/core/loader.js → dist → ..；开发态 src/core/loader.js → src → ..
  const root = resolve(here, '../../..')
  const viaDist = join(root, 'gate-packs')
  if (existsSync(viaDist)) return viaDist
  return join(root, '..', 'gate-packs')
}

function loadBuiltinGates(diagnostics: Diagnostic[]): GateSpec[] {
  const root = builtinPacksRoot()
  const out: GateSpec[] = []
  if (!existsSync(root)) return out
  for (const pack of readdirSync(root).sort()) {
    const gatesDir = join(root, pack, 'gates')
    if (!existsSync(gatesDir)) continue
    for (const g of loadYamlDir<GateSpec>(gatesDir, parseGateSpec, diagnostics)) {
      out.push({
        ...g,
        metadata: { ...g.metadata, pack },
        spec: { ...g.spec, executors: g.spec.executors.map((e) => ({ ...e, packHint: pack })) },
      })
    }
  }
  return out
}

function parseProjectConfig(raw: unknown): QGateProjectConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  if (Object.keys(rec).length === 0) return { claims: [], gates: [], ontology: { provider: 'off', mappings: [] } }
  const profile = typeof rec.profile === 'string' ? rec.profile : undefined
  const evidenceCommit = rec.evidenceCommit === true
  let claims: Claim[] = []
  if (rec.claims !== undefined) {
    if (!Array.isArray(rec.claims)) return null
    const parsed = rec.claims.map(parseClaim)
    if (parsed.some((c) => c === null)) return null
    claims = parsed as Claim[]
  }
  const ontology = parseOntologyConfig(rec.ontology)
  if (ontology === null) return null
  let enableGates: string[] | undefined
  if (rec.enableGates !== undefined) {
    if (!Array.isArray(rec.enableGates) || rec.enableGates.length === 0
      || !rec.enableGates.every((g) => typeof g === 'string' && g.length > 0)) return null
    enableGates = rec.enableGates as string[]
  }
  return { profile, claims, gates: [], evidenceCommit, ontology, enableGates }
}

/** 加载项目 QGate 世界：未采纳（无 .qgate/）返回 null。 */
export function loadProject(projectRoot: string): LoadResult | null {
  const qgateDir = join(projectRoot, '.qgate')
  if (!existsSync(qgateDir)) return null
  const diagnostics: Diagnostic[] = []

  let config: QGateProjectConfig = { claims: [], gates: [], ontology: { provider: 'off', mappings: [] } }
  const configFile = join(qgateDir, 'qgate.yaml')
  if (existsSync(configFile)) {
    const res = readStructured(configFile)
    if ('error' in res) diagnostics.push({ path: configFile, message: res.error })
    else {
      const parsed = parseProjectConfig(res.value)
      if (!parsed) diagnostics.push({ path: configFile, message: 'qgate.yaml schema invalid' })
      else config = parsed
    }
  }

  const projectGates = loadYamlDir<GateSpec>(join(qgateDir, 'gates'), parseGateSpec, diagnostics)
  const builtinGates = loadBuiltinGates(diagnostics)
  // 项目门覆盖内置门（同 id）
  const byId = new Map<string, GateSpec>()
  for (const g of builtinGates) byId.set(g.metadata.id, g)
  for (const g of projectGates) byId.set(g.metadata.id, g)
  const gates = [...byId.values()]

  const profiles = [
    ...builtinProfiles(diagnostics),
    ...loadYamlDir<Profile>(join(qgateDir, 'profiles'), parseProfile, diagnostics),
  ]

  return { config, gates, profiles, diagnostics, projectRoot, qgateDir }
}

function builtinProfiles(diagnostics: Diagnostic[]): Profile[] {
  return loadYamlDir<Profile>(join(builtinPacksRoot(), '_profiles'), parseProfile, diagnostics)
}

/** 批三变更 5（规格 2026-12-10-retro-batch3-release-governance）：intent --revise 的哈希重绑
 *  扫描面=项目侧 .qgate/gates ∪ built-in gate-packs/<pack>/gates/。此前只扫项目侧扁平一层，
 *  而引用 taskIntent 登记的两个真门（L0.scope-check、L0.intent-drift）都在 built-in 侧——
 *  重绑机制对它们失效，登记变更后 pin 只能手工同步。抽成纯函数供守门测试断言扫描面。 */
export function rebindScanDirs(qgateDir: string): Array<{ dir: string; tag: string }> {
  const dirs: Array<{ dir: string; tag: string }> = []
  const projectGates = join(qgateDir, 'gates')
  if (existsSync(projectGates)) dirs.push({ dir: projectGates, tag: '' })
  const packsRoot = builtinPacksRoot()
  if (existsSync(packsRoot)) {
    for (const entry of readdirSync(packsRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue
      const dir = join(packsRoot, entry.name, 'gates')
      if (existsSync(dir)) dirs.push({ dir, tag: `${entry.name}/` })
    }
  }
  return dirs
}
