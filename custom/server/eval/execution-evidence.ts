// overlay[eval] Attempt 实际模型执行证据（规格 2026-12-07 D3/D4）。
// 判定口径集中在本文件常量：trace 事实（逐 span model/provider）与判定口径分离持久化，
// 口径后续调整（如改为 trace 为主）只改常量不迁移历史 EvalRun。
// 纪律：手写 target.model 只是声明标签，模型能力路由只认本模块产出的事实。
import { inspectTrace } from './trace-sampler'
import { queryRunManifests } from '../runmanifest/run-manifest'
import type { EvalExecutionEvidence } from './types'

/** 规格 D4 原判：verified 需 runmanifest 与 trace 互证。trace 事实（model/provider）始终落账。 */
const EXECUTION_REQUIRE_RUNMANIFEST = true

/** 取相关 LLM span 的模型事实：span 样本只判对应逻辑调用（api_request_id），
 *  整会话样本判全部 LLM span。 */
function spanModelsOf(rows: Array<Record<string, unknown>>, spanRef?: string): Array<{ model: string; provider: string }> {
  const out: Array<{ model: string; provider: string }> = []
  for (const r of rows) {
    if (r.type !== 'chunk' || r.kind !== 'llm_span') continue
    if (spanRef && r.api_request_id !== spanRef) continue
    if (typeof r.model === 'string' && r.model) {
      out.push({ model: r.model, provider: typeof r.provider === 'string' ? r.provider : '' })
    }
  }
  return out
}

/** 解析一个样本的实际执行证据。无 sessionId（内联证据）返回 undefined（无执行面）。 */
export function executionForSample(
  sample: { sessionId?: string; spanRef?: string },
  deps: { tracesDir?: string } = {},
): EvalExecutionEvidence | undefined {
  if (!sample.sessionId) return undefined
  const inspected = inspectTrace(sample.sessionId, deps.tracesDir ? { tracesDir: deps.tracesDir } : {})
  if (!inspected.ok) {
    return { status: 'unverified', sources: [], runIds: [], reason: 'trace_missing' }
  }
  const rows = (inspected.rows ?? []) as Array<Record<string, unknown>>
  const models = spanModelsOf(rows, sample.spanRef)
  if (models.length === 0) {
    return { status: 'unverified', sources: ['trace'], runIds: [], reason: 'no_llm_span' }
  }
  const distinctModels = [...new Set(models.map((m) => m.model))]
  const distinctProviders = [...new Set(models.map((m) => m.provider).filter(Boolean))]
  const facts = {
    sources: ['trace'] as Array<'trace' | 'runmanifest'>,
    model: distinctModels.length === 1 ? distinctModels[0] : undefined,
    provider: distinctProviders.length === 1 ? distinctProviders[0] : undefined,
  }

  // runmanifest 按 session 取（span 样本与整会话样本同口径：清单记录的是会话级运行）。
  const manifests = queryRunManifests({ sessionId: sample.sessionId, days: 90, limit: 1000 }).entries
  const runIds = manifests.map((m) => m.runId)

  if (distinctModels.length > 1) {
    return { ...facts, status: 'ambiguous', runIds, reason: 'mixed_models' }
  }
  if (EXECUTION_REQUIRE_RUNMANIFEST && manifests.length === 0) {
    return { ...facts, status: 'unverified', runIds, reason: 'manifest_missing' }
  }
  const conflict = manifests.some((m) =>
    (facts.model && m.model !== facts.model) || (facts.provider && m.provider && m.provider !== facts.provider))
  if (conflict) {
    return { ...facts, sources: ['trace', 'runmanifest'], status: 'conflict', runIds, reason: 'manifest_trace_conflict' }
  }
  return { ...facts, sources: ['trace', 'runmanifest'], status: 'verified', runIds }
}
