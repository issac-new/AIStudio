// overlay/custom/client/ontology/api.ts
// 本体工作台客户端 API 面（/api/hermes/ontology/*）。
// 类型为服务端契约的客户端镜像（custom/server/ontology/ontology-types.ts）——
// 刻意不跨包 import server 类型（域自包含，eval api 同款纪律）。
// 422（写入即校验拒写）在 request 层抛错；UI 写前先走 validate（临时校验
// 不入库）拿违规清单展示，再提交——服务端 422 仍是最终闸。
import { request, getApiKey, getBaseUrlValue } from '@/api/client'

export type Modality = 'shall' | 'should' | 'may'
export type Severity = 'error' | 'warning' | 'info'
export type Datatype = 'string' | 'number' | 'integer' | 'boolean' | 'date' | 'datetime' | 'iri' | 'json'
export type OriginKind = 'fibo' | 'commons' | 'local-extension' | 'internal'

export interface TermProvenance {
  origin: OriginKind
  module?: string
  versionIri?: string
  maturity?: string
  retrievedAt?: string
  definitionEn?: string
  note?: string
}
export interface ExternalVocabulary { prefix: string; iri: string; label?: string }

export interface DataProperty {
  id: string; label: string; datatype: Datatype
  required?: boolean; pattern?: string; enum?: string[]; min?: number; max?: number
  modality: Modality; description?: string
  iri?: string; provenance?: TermProvenance
}
export interface EntityType {
  id: string; label: string; labelEn?: string; description?: string
  parent?: string; category?: string; key?: string; disjointWith?: string[]
  modality: Modality; dataProperties: DataProperty[]
  iri?: string; provenance?: TermProvenance
}
export interface ObjectProperty {
  id: string; label: string; domain: string[]; range: string[]
  cardinality?: { min?: number; max?: number }; inverseOf?: string
  modality: Modality; description?: string
  iri?: string; provenance?: TermProvenance
}
export type AxiomConstraint =
  | { type: 'disjoint'; classes: [string, string] }
  | { type: 'acyclic'; property: string }
  | { type: 'unique-key'; onClass: string }
  | { type: 'required-relation'; onClass: string; property: string }
export interface Axiom {
  id: string; kind: 'class' | 'property' | 'relation'; constraint: AxiomConstraint
  severity?: Severity; message: string; modality: Modality; description?: string
}
export interface OntologySpec {
  id: string; namespace: string; version: number; versionIri: string; priorVersion?: number
  label: string; vocabularies?: ExternalVocabulary[]
  entityTypes: EntityType[]; objectProperties: ObjectProperty[]; axioms: Axiom[]
  updatedAt: number
}
export interface InstanceRelation { property: string; target: string }
export interface OntologyInstance {
  id: string; iri?: string; type: string; label: string
  data: Record<string, unknown>; relations: InstanceRelation[]
  source?: { wikiPage?: string; taskRef?: string }; updatedAt: number
}
export interface Violation { severity: Severity; code: string; subject: string; path?: string; detail: string }
export interface OntologyStats { typeCount: number; dataPropCount: number; objPropCount: number; axiomCount: number; instanceCount: number }
export interface Health { error: number; warning: number; info: number }
export interface SpecSnapshotMeta { ts: number; file: string; bytes: number; label: string; version: number; typeCount: number }

export interface SpecResponse { ok: boolean; spec: OntologySpec; stats: OntologyStats; health: Health }
export interface SaveSpecResponse { ok: boolean; spec?: OntologyInstance; detail?: string }
export interface UpsertResponse { ok: boolean; saved?: OntologyInstance; violations?: Violation[] }
export interface ValidateResponse { ok: boolean; persisted: boolean; count: number; violations: Violation[]; summary: Health }

/** FIBO 对齐包（服务端 ontology-fibo.ts 的只读投影）。 */
export interface FiboPackConceptRow {
  id: string; label: string; labelZh: string; definitionZh: string; definitionEn: string
  iri: string; sourceUrl?: string; origin: OriginKind; module?: string; versionIri?: string; maturity?: string
  parent?: string; category: string; note?: string
}
export interface FiboPackPropertyRow {
  id: string; label: string; labelZh: string; iri: string; origin: OriginKind; module?: string
  domain: string[]; range: string[]; cardinality?: { min?: number; max?: number }
}
export interface FiboDomain {
  code: string; nameEn: string; nameZh: string; summaryEn: string; summaryZh: string
  modules: string[]; maturityNote?: string; maturityNoteEn?: string; sourceUrl: string
}
export interface FiboScenarioNode {
  id: string; labelZh: string; kind: 'class' | 'individual'; domain: string; level: number; typeLabel?: string
}
export interface FiboScenarioEdge {
  source: string; target: string; property: string; labelEn: string; labelZh: string; sourceUrl: string
}
export interface FiboScenarioFact { textEn: string; textZh: string; sourceUrl: string }
export interface FiboScenario {
  id: string; titleEn: string; titleZh: string; summaryEn: string; summaryZh: string; domains: string[]
  nodes: FiboScenarioNode[]; edges: FiboScenarioEdge[]; facts: FiboScenarioFact[]
  caveat?: string; caveatEn?: string
}
export interface FiboReference { domains: FiboDomain[]; scenarios: FiboScenario[] }
export interface FiboPackSummary {
  id: string; label: string; namespace: string
  source: { repo: string; release: string; commit: string; releasedAt: string; retrievedAt: string; license: string; viewer: string; spec: string }
  counts: { concepts: number; fibo: number; commons: number; localExtensions: number; objectProperties: number; axioms: number }
  modules: Array<{ path: string; versionIri: string; maturity?: string }>
  concepts: FiboPackConceptRow[]
  objectProperties: FiboPackPropertyRow[]
  reference: FiboReference
}
export interface FiboApplied { concepts: number; total: number; applied: string[] }
export interface FiboPackResponse { ok: boolean; pack: FiboPackSummary; applied: FiboApplied }
/** 术语→关联 spec 文档（JoyAI 闭环吸收轮 P3）：概念多形态 × specs 全文提及投影。 */
export interface FiboRelatedDoc { file: string; title: string; date: string | null; matchedLine: string; term: string }
export interface FiboRelatedConcept { conceptId: string; label: string; docs: FiboRelatedDoc[] }
export interface FiboRelatedDocsResponse { ok: boolean; specsScanned: number; total: number; related: FiboRelatedConcept[] }
export interface FiboMergeCounts { types: number; objectProperties: number; axioms: number }
export interface FiboImportResponse {
  ok: boolean; added: FiboMergeCounts; skipped: FiboMergeCounts
  applied: FiboApplied; snapshot?: string | null; violations?: Violation[]
}

/** P1-P4 运营面镜像（服务端 ontology-fibo-* 模块的只读投影）。 */
export interface FiboEvidenceDto {
  generatedAt: string
  source: { repo: string; release: string; releasedAt: string; retrievedAt: string; license: string; commit: string }
  coverage: { applied: number; total: number; ratio: string; fibo: number; commons: number; localExtensions: number; imported: boolean }
  health: Health
  lock: {
    ok: boolean; tag: string; commit: string; releasedAt: string; sourceMatches: boolean; moduleCount: number
    drift: Array<{ module: string; expected: string; actual: string; reason: string }>
  }
  gate: { index: string; concepts: number; consistency: string; test: string }
  markdown: string
}
export interface FiboGlossaryCounts { terms: number; aliased: number; reportTerms: number; mappedReportTerms: number }
export interface FiboMappingCounts { total: number; mapped: number; unmapped: number }
export interface FiboOpsDto {
  generatedAt: string
  evidence: FiboEvidenceDto
  glossary: FiboGlossaryCounts
  mappings: FiboMappingCounts
  domains: { domains: number; concepts: number; ids: string[] }
  lock: FiboEvidenceDto['lock']
  gate: FiboEvidenceDto['gate']
  permissions: { policies: number; fields: string[] }
}
export interface FiboDemoIngestDto {
  ok: boolean; importedPack: boolean; typesAdded: number; instances: number
  applied: FiboApplied; violations: Violation[]; summary: Health; detail?: string
}
/** 摄取结果（服务端 ontology-ingest IngestResult 镜像）。 */
export interface IngestResultDto {
  ok: boolean
  boards: Array<{ slug: string; tasks: number; links: number }>
  ingested: { tasks: number; agents: number; boards: number; runs: number; relations: number }
  skipped: Violation[]
  summary: Health
  instanceTotal: number
  inboxPushed: number
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  return request<T & { ok?: boolean }>(path, { credentials: 'same-origin', ...init })
}

export const ontologyApi = {
  getSpec: () => req<SpecResponse>('/api/hermes/ontology/spec'),
  /** 422 拒写时 request 抛错（message 含服务端 detail）——写前先 validate。 */
  saveSpec: (spec: OntologySpec) =>
    req<{ ok: boolean; spec: OntologySpec; snapshot?: string | null }>('/api/hermes/ontology/spec', { method: 'PUT', body: JSON.stringify(spec) }),
  listInstances: (type?: string) =>
    req<{ ok: boolean; instances: OntologyInstance[]; total: number }>(`/api/hermes/ontology/instances${type ? `?type=${encodeURIComponent(type)}` : ''}`),
  createInstance: (inst: OntologyInstance) =>
    req<UpsertResponse>('/api/hermes/ontology/instances', { method: 'POST', body: JSON.stringify(inst) }),
  replaceInstance: (inst: OntologyInstance) =>
    req<UpsertResponse>(`/api/hermes/ontology/instances/${encodeURIComponent(inst.id)}`, { method: 'PUT', body: JSON.stringify(inst) }),
  deleteInstance: (id: string) =>
    req<{ ok: boolean }>(`/api/hermes/ontology/instances/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** instances 传值=临时校验不入库（写前预检）；缺省=全量跑批。 */
  validate: (instances?: OntologyInstance[]) =>
    req<ValidateResponse>('/api/hermes/ontology/validate', { method: 'POST', body: JSON.stringify(instances ? { instances } : {}) }),
  /** jsonld/shacl 走 request（恒 res.json()，带 Bearer）；turtle 是文本——裸 fetch
   *  须自带 Authorization（token 在 localStorage 不在 cookie，same-origin 不够）。 */
  exportText: async (format: 'jsonld' | 'shacl' | 'turtle'): Promise<string> => {
    if (format !== 'turtle') {
      const j = await req<Record<string, unknown>>(`/api/hermes/ontology/export?format=${format}`)
      return JSON.stringify(j, null, 2)
    }
    const key = getApiKey()
    const res = await fetch(`${getBaseUrlValue()}/api/hermes/ontology/export?format=turtle`, {
      credentials: 'same-origin',
      headers: key ? { Authorization: `Bearer ${key}` } : {},
    })
    if (!res.ok) throw new Error(`导出失败 ${res.status}`)
    return res.text()
  },
  listVersions: () => req<{ ok: boolean; versions: SpecSnapshotMeta[] }>('/api/hermes/ontology/versions'),
  rollback: (ts: number) =>
    req<{ ok: boolean; restoredVersion?: number; detail?: string }>('/api/hermes/ontology/rollback', { method: 'POST', body: JSON.stringify({ ts }) }),
  resetSeed: () => req<{ ok: boolean; instanceCount: number }>('/api/hermes/ontology/seed', { method: 'POST' }),
  kanbanOverview: () =>
    req<{ ok: boolean; sources: Array<{ slug: string; path: string; exists: boolean }> }>('/api/hermes/ontology/kanban-overview'),
  ingest: (board?: string) =>
    req<{ ok: boolean; ingest: IngestResultDto }>('/api/hermes/ontology/ingest', { method: 'POST', body: JSON.stringify(board ? { board } : {}) }),
  /** FIBO 对齐包目录（真实 IRI/定义/模块版本；只读）。 */
  getFiboPack: () => req<FiboPackResponse>('/api/hermes/ontology/fibo'),
  getFiboRelatedDocs: () => req<FiboRelatedDocsResponse>('/api/hermes/ontology/fibo/related-docs'),
  /** 增量导入 FIBO 包：只加缺失项；同 id 不同 IRI 服务端 409 整批不写。 */
  importFibo: () => req<FiboImportResponse>('/api/hermes/ontology/fibo/import', { method: 'POST', body: '{}' }),
  /** 运营快照：报告证据、术语表/映射/域目录计数、版本锁、门禁与脱敏试点。 */
  getFiboOps: () => req<{ ok: boolean; ops: FiboOpsDto }>('/api/hermes/ontology/fibo/ops'),
  /** 支付样例实例摄取（自动导入包；error 整批不写；重复执行幂等）。 */
  ingestFiboDemo: () => req<FiboDemoIngestDto>('/api/hermes/ontology/fibo/ingest-demo', { method: 'POST', body: '{}' }),
}

// ---------- 约束卡（/api/constraints/*，2026-10-14 阿里调研轮 D） ----------

export interface ConstraintCardDto {
  id: string
  statement: string
  scope: { columns?: string[]; specialists?: string[]; keywords?: string[] }
  sourceAnchor: string
  /** 提取候选才有（2026-12-19 L057）：来源锚在服务端拆好的可读部分。 */
  correction?: ConstraintCorrectionDto
  effectiveRun?: string
  enabled: boolean
  createdAt: string
  updatedAt: string
}

export interface ConstraintCorrectionDto {
  signal: 'decision' | 'needs-input'
  decision?: 'approved' | 'rejected'
  day: string
  /** 结构定位：板名/任务号/评论号，不含标题。 */
  origin: string
}

export interface ConstraintInputDto {
  statement: string
  sourceAnchor: string
  scope: { columns?: string[]; specialists?: string[]; keywords?: string[] }
  effectiveRun?: string
  enabled?: boolean
}

export interface ConstraintPreviewDto {
  ok: boolean
  cards: ConstraintCardDto[]
  briefLine: string | null
}

/** 纠偏提取结果：计数、裁决人明细、新落的候选卡（全部停用）与读不到的源。 */
export interface ConstraintExtractDto {
  ok: boolean
  result: {
    days: number
    created: ConstraintCardDto[]
    skippedExisting: number
    skippedDismissed: number
    decisions: { total: number; decided: number; inWindow: number; withNote: number; trivial: number; notHuman: number }
    deciders: Array<{ name: string; kind: 'human' | 'agent' | 'unregistered'; decided: number }>
    needsInput: { boards: number; windows: number; resolved: number; comments: number; humanComments: number }
    sources: { gate: string; kanban: string; identities: string }
    problems: Record<string, string>
  }
}

function parseList(v: string): string[] {
  return v.split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean)
}

export const constraintsApi = {
  list: () => req<{ ok: boolean; cards: ConstraintCardDto[] }>('/api/constraints'),
  create: (input: ConstraintInputDto) =>
    req<{ ok: boolean; card: ConstraintCardDto }>('/api/constraints', { method: 'POST', body: JSON.stringify(input) }),
  update: (id: string, input: ConstraintInputDto) =>
    req<{ ok: boolean; card: ConstraintCardDto }>(`/api/constraints/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  remove: (id: string) =>
    req<{ ok: boolean; warning?: string }>(`/api/constraints/${id}`, { method: 'DELETE' }),
  preview: (target: { column?: string; specialist?: string; title?: string; body?: string }) =>
    req<ConstraintPreviewDto>('/api/constraints/preview', { method: 'POST', body: JSON.stringify(target) }),
  /** 纠偏提取（超管）：把人工介入时人说的话落成停用的候选卡。 */
  extract: (days: number) =>
    req<ConstraintExtractDto>('/api/constraints/extract', { method: 'POST', body: JSON.stringify({ days }) }),
}

export { parseList }
