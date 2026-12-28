/**
 * ITF（Informal Trace Format）薄解码与状态机轨迹回放纯函数（L064 A1）。
 *
 * 约束与来源：
 * - 格式依据 Apalache ITF ADR-015（.qnt 经 `quint run --out-itf` 产出的 JSON）：
 *   `#bigint`/`#int`/`#map`/`#set`/`#tup` 与 Option 变体 `{tag:'Some',value}`/`{tag:'None'}`。
 * - `#map` 的键可为任意 ITF 值（非字符串），绝不按数组下标硬解——解码为 Map 并提供 itfMapGet；
 *   `#set` 解码为数组，集合相等性由 sameStringSet 按排序后逐项比较（不依赖 ITF 内顺序）。
 * - 变量名解析优先精确名，再按实例化后缀 `::name` 匹配（如 `mod::windowDone`）；缺失时报错不猜 undefined。
 * - 回放时序：第 0 步先与 states[0] 核对初始状态；第 i 步先确认真实状态等于 states[i-1]，
 *   再执行 states[i] 携带的动作（call 优先，退回 mbt::actionTaken）并与 states[i] 比对——
 *   第 0 个动作执行完即可暴露少派发（approve 被吞），不错位一拍漏检。
 */

export type ItfJson = unknown

export interface ColumnDispatchObservation {
  windowDone: string[]
  totalDispatched: number
}

export interface ItfReplayResult {
  matched: boolean
  /** 失败时首次分歧的状态下标（states 数组下标，0 表示初始状态即不一致） */
  firstDiffStep?: number
  expected?: ColumnDispatchObservation
  actual?: ColumnDispatchObservation
  /** 实际执行并核对过的状态迁移步数（不含初始状态核对） */
  steps: number
  /** ITF 轨迹包含的状态总数 */
  stateCount: number
}

export interface ItfReplayAdapter {
  /** 可选：重置被测实现到初始状态并返回初始观测；未提供时直接用当前观测与 states[0] 核对 */
  init?(initial: ColumnDispatchObservation): ColumnDispatchObservation
  /** 在被测实现上执行动作并返回执行后的真实观测状态 */
  step(action: string, arg: string, context: { index: number }): ColumnDispatchObservation
}

export interface ItfReplayOptions {
  /** 允许的动作名集合；命中集合外一律抛错，不静默跳过（默认 enterColumn / expireWindow） */
  knownActions?: readonly string[]
}

const DEFAULT_KNOWN_ACTIONS: readonly string[] = ['enterColumn', 'expireWindow']

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** 结构化键的稳定编码（仅用于 itfMapGet 的非原始类型键匹配） */
function stableKey(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableKey).join(',')}]`
  if (isPlainObject(v)) {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableKey(v[k])}`).join(',')}}`
  }
  return `${typeof v}:${JSON.stringify(v)}`
}

export function itfMapGet<K, V>(map: Map<K, V>, key: unknown): V | undefined {
  if (map.has(key as K)) return map.get(key as K)
  const target = stableKey(key)
  for (const [k, v] of map.entries()) {
    if (stableKey(k) === target) return v
  }
  return undefined
}

/** 递归解码 ITF JSON 值为 JS 值；未知 # 标签抛错，避免静默把包装对象当成真值。 */
export function decodeItfValue(v: ItfJson): unknown {
  if (Array.isArray(v)) return v.map(decodeItfValue)
  if (!isPlainObject(v)) return v

  if ('#bigint' in v) {
    const n = BigInt(String(v['#bigint']))
    if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new Error(`ITF #bigint 超出安全整数范围：${String(v['#bigint'])}`)
    }
    return Number(n)
  }
  if ('#int' in v) {
    const n = Number(v['#int'])
    if (!Number.isFinite(n)) throw new Error(`ITF #int 非有限数：${String(v['#int'])}`)
    return n
  }
  if ('#set' in v) {
    const arr = v['#set']
    if (!Array.isArray(arr)) throw new Error('ITF #set 载荷必须是数组')
    return arr.map(decodeItfValue)
  }
  if ('#tup' in v) {
    const arr = v['#tup']
    if (!Array.isArray(arr)) throw new Error('ITF #tup 载荷必须是数组')
    return arr.map(decodeItfValue)
  }
  if ('#map' in v) {
    const entries = v['#map']
    if (!Array.isArray(entries)) throw new Error('ITF #map 载荷必须是数组')
    const out = new Map<unknown, unknown>()
    for (const pair of entries) {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error('ITF #map 条目必须是 [key, value] 二元组')
      out.set(decodeItfValue(pair[0]), decodeItfValue(pair[1]))
    }
    return out
  }
  if ('tag' in v && typeof v.tag === 'string') {
    if (v.tag === 'Some' && 'value' in v) return decodeItfValue(v.value)
    if (v.tag === 'None') return undefined
  }

  const out: Record<string, unknown> = {}
  for (const [k, val] of Object.entries(v)) out[k] = decodeItfValue(val)
  return out
}

/** 按键名读取变量：先精确匹配，再按 `::name` 实例化后缀匹配；找不到或歧义均抛错。 */
export function getItfVar(state: Record<string, unknown>, name: string): unknown {
  if (name in state) return state[name]
  const matches = Object.keys(state).filter((k) => k.endsWith(`::${name}`))
  if (matches.length === 0) throw new Error(`ITF 状态缺少变量 ${name}`)
  if (matches.length > 1) throw new Error(`ITF 变量 ${name} 后缀匹配歧义：${matches.join(', ')}`)
  return state[matches[0]]
}

export function tryGetItfVar(state: Record<string, unknown>, name: string): unknown {
  try {
    return getItfVar(state, name)
  } catch {
    return undefined
  }
}

/** 提取动作名：模型显式声明的 `call` 优先，退回 MBT 元数据 `mbt::actionTaken`。 */
export function itfActionName(state: Record<string, unknown>): string {
  const call = tryGetItfVar(state, 'call')
  if (typeof call === 'string' && call.length > 0) return call
  const taken = tryGetItfVar(state, 'mbt::actionTaken')
  if (typeof taken === 'string' && taken.length > 0) return taken
  throw new Error('ITF 状态缺少动作名（call 与 mbt::actionTaken 均不可用）')
}

export function itfActionArg(state: Record<string, unknown>): string {
  const arg = tryGetItfVar(state, 'arg')
  return typeof arg === 'string' ? arg : 'none'
}

export function readItfObservation(state: Record<string, unknown>): ColumnDispatchObservation {
  const wd = decodeItfValue(getItfVar(state, 'windowDone'))
  if (!Array.isArray(wd)) throw new Error('ITF windowDone 不是 #set/数组')
  const td = decodeItfValue(getItfVar(state, 'totalDispatched'))
  const total = Number(td)
  if (!Number.isFinite(total)) throw new Error(`ITF totalDispatched 非数值：${String(td)}`)
  return { windowDone: wd.map(String).sort(), totalDispatched: total }
}

export function sameStringSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const sa = [...a].sort()
  const sb = [...b].sort()
  return sa.every((x, i) => x === sb[i])
}

export function observationEquals(a: ColumnDispatchObservation, b: ColumnDispatchObservation): boolean {
  return a.totalDispatched === b.totalDispatched && sameStringSet(a.windowDone, b.windowDone)
}

function normalizeObserved(o: ColumnDispatchObservation): ColumnDispatchObservation {
  return { windowDone: [...o.windowDone].map(String).sort(), totalDispatched: o.totalDispatched }
}

/** 逐步把 ITF 轨迹回放到真实实现桥；首次分歧即停并返回分歧步号与期望/实得状态。 */
export function replayTrace(
  itf: ItfJson,
  adapter: ItfReplayAdapter,
  options: ItfReplayOptions = {},
): ItfReplayResult {
  if (!isPlainObject(itf) || !Array.isArray(itf.states) || itf.states.length === 0) {
    throw new Error('ITF 轨迹缺少非空 states 数组')
  }
  const states = itf.states as unknown[]
  const stateAt = (i: number): Record<string, unknown> => {
    const s = states[i]
    if (!isPlainObject(s)) throw new Error(`ITF states[${i}] 不是对象`)
    return s
  }
  const known = options.knownActions ?? DEFAULT_KNOWN_ACTIONS
  const stateCount = states.length

  // 第 0 步：初始状态核对（adapter.init 负责把被测实现复位到初始台账并给出当前观测）
  const expected0 = readItfObservation(stateAt(0))
  let current = normalizeObserved(adapter.init
    ? adapter.init({ windowDone: [...expected0.windowDone], totalDispatched: expected0.totalDispatched })
    : adapter.step('init', 'none', { index: 0 }))
  if (!observationEquals(current, expected0)) {
    return { matched: false, firstDiffStep: 0, expected: expected0, actual: current, steps: 0, stateCount }
  }

  for (let i = 1; i < stateCount; i++) {
    // 执行下一步动作前，当前真实状态必须与上一帧 states[i-1] 一致
    const prevExpected = readItfObservation(stateAt(i - 1))
    if (!observationEquals(current, prevExpected)) {
      return { matched: false, firstDiffStep: i - 1, expected: prevExpected, actual: current, steps: i - 1, stateCount }
    }

    const action = itfActionName(stateAt(i))
    if (!known.includes(action)) {
      throw new Error(`ITF 出现未知动作名：${action}（第 ${i} 帧，允许：${known.join(', ')}）`)
    }
    const arg = itfActionArg(stateAt(i))
    current = normalizeObserved(adapter.step(action, arg, { index: i }))
    const expected = readItfObservation(stateAt(i))
    if (!observationEquals(current, expected)) {
      return { matched: false, firstDiffStep: i, expected, actual: current, steps: i, stateCount }
    }
  }

  return { matched: true, steps: stateCount - 1, stateCount }
}
