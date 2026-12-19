// overlay/custom/server/loop/graph/types.ts
// Graph Engineering — 类型定义
// 升级自 Loop Engineering：从单节点循环 → 多节点有向图
//
// 核心概念（吸收 LangGraph + Simmons 三原语）：
// - Node = 能力单元（loop / function / human / retrieval）
// - Edge = 类型化状态转换（静态 or 动态路由）
// - State = 分通道 schema 对象（per-key reducer）
// - Checkpoint = per-super-step 持久化（resume / fork）
// - Interrupt = 人工审批异常（Command(resume=) 恢复）

// ============================================================================
// 状态模型 — LangGraph channel + reducer 模式
// ============================================================================

import type { PredicateExpr } from './predicate'
import type { ErrorCategory } from '../../toolcontract/contract'
import type { GraphSpecSnapshotMeta } from './run-spec-snapshot'

/** 回边守卫：有限终止的循环级安全网 */
export interface LoopGuard {
  maxIterations: number
  breakCondition?: PredicateExpr
}

/** 节点失败路由 */
export type NodeErrorRoute =
  | { type: 'fail' }
  | { type: 'goto'; target: string }
  | { type: 'retry-goto'; target: string; maxAttempts: number }

/** 多入边激活语义：all=等全部前驱完成（默认） any=任一前驱完成即激活 */
export type JoinMode = 'all' | 'any'

/** Reducer 函数：合并旧值和新值。默认覆盖，可自定义（如 list append） */
export type Reducer<T> = (old: T | undefined, next: T) => T

/** 通道定义：状态的每个 key 有独立的 reducer */
export interface Channel<T = unknown> {
  name: string
  reducer: Reducer<T>
  default: T | undefined
}

/** 内置 reducer */
export const reducers = {
  overwrite: <T>() => ((_old: T | undefined, next: T) => next) as Reducer<T>,
  append: <T>() => ((old: T[] | undefined, next: T[]) => [...(old ?? []), ...next]) as Reducer<T[]>,
  merge: <T extends Record<string, unknown>>() =>
    ((old: T | undefined, next: T) => ({ ...(old ?? {}), ...next })) as Reducer<T>,
  max: () => ((old: number | undefined, next: number) => Math.max(old ?? -Infinity, next)) as Reducer<number>,
  min: () => ((old: number | undefined, next: number) => Math.min(old ?? Infinity, next)) as Reducer<number>,
}

/** 状态 schema = 通道集合 */
export type StateSchema = Record<string, Channel>

/** 状态值 = 通道名 → 当前值 */
export type StateValues = Record<string, unknown>

/** 部分状态更新 = 节点返回的增量 */
export type StateUpdate = Partial<StateValues>

// ============================================================================
// 节点模型
// ============================================================================

export type NodeType = 'loop' | 'function' | 'human' | 'retrieval' | 'subgraph'

export interface NodeDef {
  id: string
  type: NodeType
  label: string
  /** 节点执行函数 — 接收当前状态，返回部分更新 + 路由决策 */
  execute: (state: StateValues, ctx: NodeContext) => Promise<NodeResult>
  /** 超时 ms */
  timeout?: number
  /** 重试配置。2026-10-18 Harness 可靠性轮扩展：错误分类 + 指数退避 + 抖动 +
   *  Retry-After；未声明新字段时保持既有线性退避行为。 */
  retry?: {
    maxAttempts: number
    backoffMs: number
    strategy?: 'linear' | 'exponential'
    jitterRatio?: number
    maxDelayMs?: number
    /** 可重试错误类别（默认 transient/rate_limit/unknown：保留既有弹性，确定性错误仍不重试）。 */
    retryOn?: ErrorCategory[]
    /** 显式不可重试类别（优先于 retryOn）。 */
    nonRetryable?: ErrorCategory[]
  }
  /** 缓存 TTL（秒），同输入跳过执行 */
  cacheTtl?: number
  /** 子图引用（type='subgraph' 时使用） */
  subgraphId?: string
  /** 失败路由（默认 fail） */
  onError?: NodeErrorRoute
  /** 多入边激活语义（默认 'all'） */
  joinMode?: JoinMode
}

export interface NodeContext {
  graphId: string
  threadId: string
  nodeId: string
  superStep: number
  /** 依赖注入：store / emitEvent 等 */
  deps: GraphDeps
  /** runtime 投影的节点失败策略；gate 据此在副作用前拒绝自动重试/失败绕行。 */
  retry?: NodeDef['retry']
  onError?: NodeErrorRoute
}

export class NodeExecutionError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly evidence?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'NodeExecutionError'
  }
}

/** gate 构造证据与 GraphRuntime 事件出口共用的有界投影阈值（字符数/元素数）。 */
export const NODE_EVIDENCE_LIMITS = {
  command: 256,
  cwd: 512,
  argvElement: 512,
  argvTotal: 4_096,
  argvItems: 64,
  output: 4_096,
} as const

export interface NodeResult {
  /** 状态部分更新（经 reducer 合并） */
  update?: StateUpdate
  /** 路由目标节点 ID 列表。空 = 走默认出边。 */
  goto?: string[]
  /** interrupt：暂停执行等待人工输入 */
  interrupt?: { value: unknown; id: string }
  /** 终止图执行 */
  end?: unknown
  /** 发送 map-reduce 子任务（LangGraph Send API 模式） */
  send?: Array<{ node: string; state: StateUpdate }>
  /** 节点执行证据；GraphRuntime 只把白名单字段写入完成/失败事件。 */
  evidence?: Record<string, unknown>
}

// ============================================================================
// 边模型
// ============================================================================

export type EdgeCondition = (state: StateValues) => string | string[] | null

export interface EdgeDef {
  source: string
  target: string
  /** 静态边（无 condition）或动态边（有 condition） */
  condition?: EdgeCondition
  label?: string
  /** 回边守卫（from 的后代指向祖先时必填） */
  guard?: LoopGuard
}

// ============================================================================
// 图定义
// ============================================================================

export interface GraphDef {
  id: string
  name: string
  description: string
  /** 状态 schema — 通道集合 */
  stateSchema: StateSchema
  /** 节点集合 */
  nodes: Map<string, NodeDef>
  /** 边集合 */
  edges: EdgeDef[]
  /** 入口节点 ID */
  entryNode: string
  /** 终止条件 */
  endCondition?: (state: StateValues) => boolean
  /** 最大 super-step 数（防无限循环） */
  maxSteps: number
  /** L4 时长守卫 */
  maxDurationMs?: number
  /** 预算 */
  budget?: { maxCost: number; maxTokens: number }
}

// ============================================================================
// 检查点模型 — 权威定义为 event-log-store.ts 的 StoredCheckpoint（含 iterCounters/joinLedger）
// ============================================================================

// ============================================================================
// 图实例 / 运行状态
// ============================================================================

export type GraphStatus = 'idle' | 'running' | 'paused' | 'awaiting-input' | 'completed' | 'failed'

export interface GraphInstance {
  id: string
  graphDefId: string
  threadId: string
  status: GraphStatus
  currentStep: number
  state: StateValues
  totalCost: number
  createdAt: string
  updatedAt: string
  parentThreadId?: string  // fork 来源
  /** 起跑时绑定的不可变 GraphSpec 元数据；不含 Director 凭据。 */
  specSnapshot?: GraphSpecSnapshotMeta
  /** pinned 快照与旧 registry 回退显式分流，旧事件缺省按 legacy-unpinned。 */
  specSource?: 'run-snapshot' | 'legacy-unpinned'
}

// ============================================================================
// 事件模型
// ============================================================================

/** run 全程节点结局对账（W1 执法轮）：终态事件的 verification 载荷——
 *  「跑完」不再等价于「全绿」，消费方按 failed/errorRouted 判别实际质量。 */
export interface GraphRunVerification {
  nodesCompleted: number
  nodesFailed: number
  /** 失败但被 onError 路由（run 不判失败，但质量面可见）。 */
  nodesErrorRouted: number
  interruptsRaised: number
}

export type GraphEvent =
  | { type: 'graph.started'; graphId: string; threadId: string; ts: string
      specSnapshot?: GraphSpecSnapshotMeta
      specSource?: 'run-snapshot' | 'legacy-unpinned' }
  | { type: 'graph.step-start'; graphId: string; threadId: string; step: number; nodes: string[]; ts: string }
  | { type: 'graph.node-start'; graphId: string; threadId: string; nodeId: string; step: number; ts: string }
  | { type: 'graph.node-complete'; graphId: string; threadId: string; nodeId: string; step: number; result: NodeResult; evidence?: Record<string, unknown>; ts: string }
  | { type: 'graph.node-error'; graphId: string; threadId: string; nodeId: string; step: number; error: string; evidence?: Record<string, unknown>; ts: string }
  | { type: 'graph.interrupt'; graphId: string; threadId: string; nodeId: string; value: unknown; interruptId: string; ts: string }
  | { type: 'graph.resume'; graphId: string; threadId: string; interruptId: string; resumeValue: unknown; ts: string }
  | { type: 'graph.step-complete'; graphId: string; threadId: string; step: number; state: StateValues; ts: string }
  | { type: 'graph.checkpoint'; graphId: string; threadId: string; checkpointId: string; step: number; ts: string }
  | { type: 'graph.completed'; graphId: string; threadId: string; finalState: StateValues; totalCost: number; ts: string
      /** 终态为何触发：消费方不再从状态反猜成因（W1 执法轮）。 */
      finishReason?: 'end-condition' | 'node-end' | 'no-next-nodes'
      verification?: GraphRunVerification }
  | { type: 'graph.failed'; graphId: string; threadId: string; error: string; ts: string
      finishReason?: 'node-error' | 'budget-exceeded' | 'duration-exceeded' | 'max-steps-exceeded'
      verification?: GraphRunVerification }
  | { type: 'graph.forked'; graphId: string; threadId: string; parentThreadId: string; ts: string }
  /** 回边守卫：迭代次数超 maxIterations，该边被丢弃 */
  | { type: 'edge.guard-exceeded'; graphId: string; threadId: string; edge: string; iterations: number; maxIterations: number; ts: string }
  /** 回边守卫：breakCondition 命中，提前退出循环 */
  | { type: 'edge.break'; graphId: string; threadId: string; edge: string; iterations: number; ts: string }
  /** 节点最终失败但被 onError 路由到 fail-branch，run 不判失败 */
  | { type: 'node.error-routed'; graphId: string; threadId: string; nodeId: string; target: string; error: string; ts: string }
  /** 成本累计（recordCost 回调触发） */
  | { type: 'cost.recorded'; graphId: string; threadId: string; amount: number; totalCost: number; ts: string }
  /** join 屏障永久阻塞：run 即将结束时仍有部分前驱完成、但永远等不到全部前驱的节点 */
  | { type: 'node.starved'; graphId: string; threadId: string; nodeId: string; missing: string[]; ts: string }

// ============================================================================
// 依赖注入接口
// ============================================================================

export interface GraphDeps {
  emitEvent: (event: GraphEvent) => void | Promise<void>
  /** 请求人工输入（返回 Promise，resolve 时得到审批结果） */
  requestHumanInput?: (nodeId: string, value: unknown) => Promise<unknown>
  /** 记录花费 */
  recordCost?: (amount: number) => void
  /** 子图递归执行（subgraph 节点使用）；未提供时 subgraph 节点抛错 */
  subgraphRunner?: (subgraphId: string, state: StateValues, ctx: NodeContext) => Promise<NodeResult>
  /** 函数表：function 节点 config.execute 为字符串时按名解析 */
  fnTable?: Record<string, NodeDef['execute']>
  /** 保存检查点时读代码位置（2026-12-19 L057）；缺省读真 git（见 code-position.ts）。 */
  codePositionReader?: (worktreeIds: readonly string[]) => Promise<import('./code-position').CheckpointCodePosition[]>
}
