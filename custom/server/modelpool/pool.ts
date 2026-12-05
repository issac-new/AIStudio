// overlay/modelpool：统一模型池白名单单一事实源（spec 2026-11-21-model-pool-unification）。
// ekkostudio 调用面直钉 cc-switch 单通道（方案 A）后，studio 侧可选模型一律出自本清单；
// 供应商/账号/降级队列的唯一正本在 cc-switch（~/.cc-switch/cc-switch.db），本清单只是
// studio 面的「可见模型」投影，不复制供应商配置。补丁 812 经 ../custom/modelpool/pool
// 相对路径消费本模块（810/811 挂载先例），两侧零漂移。
// 默认模型=glm-5.3-flash：与团队档位清单 team/shared/profiles.yaml 的 shared_config.model
// 同值，两处须一起改（spec 2026-12-05-n38-round2-decisions）。aim 是 cc-switch 占位符，
// 解析为当前粘性 provider 的原生模型，对换组/开 LB 免疫（0917 舰队裁决口径，出处
// team/skills/devops/ccswitch-routing-semantics-orch），只作选项。
export interface UnifiedModelEntry {
  model: string
  /** 上下文窗（与宿主 ~/.hermes/config.yaml cc-switch-route 条目同口径）。 */
  contextLength: number
  note?: string
}

export interface UnifiedModelPool {
  provider: 'cc-switch-route'
  apiMode: 'codex_responses'
  defaultModel: string
  models: UnifiedModelEntry[]
}

export const UNIFIED_PROVIDER = 'cc-switch-route' as const
export const EKKO_MODEL_UPSTREAM_ENV = 'EKKO_MODEL_UPSTREAM_BASE_URL'
/** 默认上游＝本机 cc-switch 的 hermes lane（codex_responses 协议入口）。 */
export const DEFAULT_UPSTREAM = 'http://127.0.0.1:15721/hermes/v1'

export const UNIFIED_POOL: UnifiedModelPool = {
  provider: UNIFIED_PROVIDER,
  apiMode: 'codex_responses',
  defaultModel: 'glm-5.3-flash',
  models: [
    // 默认=glm-5.3-flash。glm-5.3 是 hermes lane 现行粘性 provider 原生名，保留为标准档；
    // 走查实证 aim 在未配 meta.model_mappings 的 lane 会被原样透传→上游 400，故 aim 只是
    // 占位符选项：lane 侧配好 model_mappings 后可切回占位符获得换组免疫（0917 舰队口径）。
    { model: 'glm-5.3', contextLength: 1048576, note: '标准档；hermes lane 原生名' },
    { model: 'aim', contextLength: 1048576, note: '占位符选项；需 lane 配 meta.model_mappings' },
    { model: 'kimi-for-coding', contextLength: 1048576 },
    { model: 'glm-5.3-flash', contextLength: 1048576, note: '默认' },
    { model: 'claude-opus-5', contextLength: 200000, note: '重评审档（可用性随 cc-switch 挂载）' },
  ],
}

export const unifiedModelNames = (): string[] => UNIFIED_POOL.models.map(entry => entry.model)

export interface UpstreamDecision {
  /** true＝统一模式（直钉外部上游）；false＝legacy（studio 内部模型网关，上游产品态）。 */
  unified: boolean
  /** unified 时为外部上游 base_url；legacy 时为空串。 */
  baseUrl: string
}

// 本仓＝部署正身：env 缺省即统一（默认 cc-switch）；显式 'self' 是唯一回退逃生门，
// 保上游产品态可回归测试（spec 决策记录 4）。
export function resolveModelUpstream(env: Record<string, string | undefined> = process.env): UpstreamDecision {
  const raw = (env[EKKO_MODEL_UPSTREAM_ENV] ?? '').trim()
  if (raw === 'self') return { unified: false, baseUrl: '' }
  return { unified: true, baseUrl: raw || DEFAULT_UPSTREAM }
}
