// 摩擦分析配置单点：env 只在这里读取（实施计划全局约束），其余模块从本文件取配置。
// 数量上限（3 会话 / 60 轮）是规格固定值，不提供 env 覆盖；
// env 覆盖只有 FRICTION_MAX_INPUT_CHARS 与 FRICTION_MODEL_TIMEOUT_MS 两项。
import type { EvalJudgeConfig, FrictionConfig, GeneratorIdentity, ModelIdentity } from './types'

// env 数值统一入口：undefined/空白/非有限数回退 fallback，其余向下取整并夹进 [min,max]。
export function boundedNumber(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

// 身份归一：baseUrl trim 并剥掉全部尾斜杠，model trim——比较前两侧都过此函数。
export function modelIdentity(baseUrl: string, model: string): ModelIdentity {
  return { baseUrl: baseUrl.trim().replace(/\/+$/, ''), model: model.trim() }
}

// 身份相等判定：尾斜杠归一后逐项相等（Task 4 自动写入要求生成与评审身份不同）。
// apiKey 不参与：同端点不同钥判同身份（换钥不得孤儿化在途存档）。
export function sameIdentity(a: ModelIdentity, b: ModelIdentity): boolean {
  const left = modelIdentity(a.baseUrl, a.model)
  const right = modelIdentity(b.baseUrl, b.model)
  return left.baseUrl === right.baseUrl && left.model === right.model
}

// 纯身份投影：剥掉可选 apiKey。存档（AnalysisRecord.generator）、幂等键（analysisKey）、
// 生成结果（GenerationResult.model）只允许 {baseUrl, model}——密钥只进请求头，不入任何持久面。
export function identityOf(generator: GeneratorIdentity): ModelIdentity {
  return { baseUrl: generator.baseUrl, model: generator.model }
}

// 生成端鉴权密钥：GRAPH_JUDGE_API_KEY 单点读取；trim 后空白视同缺省 undefined（与
// loop/graph/verifier-bridge.ts 的 `?.trim()` 口径一致）。
export function generatorApiKey(env: NodeJS.ProcessEnv): string | undefined {
  const key = env.GRAPH_JUDGE_API_KEY?.trim()
  return key ? key : undefined
}

// 生成端只读 GRAPH_JUDGE_*（通用结构化模型通道），评审端复用 Eval systemone 的 judge 面。
export function loadFrictionConfig(env: NodeJS.ProcessEnv, evalConfig: EvalJudgeConfig): FrictionConfig {
  const apiKey = generatorApiKey(env)
  return {
    maxSessions: 3,
    maxTurns: 60,
    maxInputChars: boundedNumber(env.FRICTION_MAX_INPUT_CHARS, 20000, 1, 60000),
    timeoutMs: boundedNumber(env.FRICTION_MODEL_TIMEOUT_MS, 30000, 1000, 120000),
    generator: {
      ...modelIdentity(env.GRAPH_JUDGE_BASE_URL ?? '', env.GRAPH_JUDGE_MODEL ?? ''),
      // 密钥缺省时整个键省略（JSON 序列化不含 apiKey，持久面零泄漏面）。
      ...(apiKey ? { apiKey } : {}),
    },
    // 仅显式 'anthropic'（trim+小写归一）走 messages 协议，其余一律 openai。
    generatorProtocol: (env.GRAPH_JUDGE_PROTOCOL ?? '').trim().toLowerCase() === 'anthropic' ? 'anthropic' : 'openai',
    reviewer: modelIdentity(evalConfig.judgeBaseUrl, evalConfig.judgeModel),
  }
}
