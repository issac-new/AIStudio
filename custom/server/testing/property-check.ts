// 零依赖属性测试内核（L064 决策 D1）：确定性 PRNG、组合生成器、固定种子复现与贪心反例缩减。
// 约束与来源：根 package.json `//deps-borrow` 规定测试依赖单一事实源在 vendor studio 且新增依赖走补丁，
// 为避开并行发版期补丁撞号与共享 node_modules 污染，本模块只使用 TypeScript/JavaScript 标准能力。
// 接口语义对齐属性测试（PBT）通用约定：predicate 抛错或返回 false 判失败；缩减器返回立即可试的更小候选。

export interface Rng {
  /** [0, 1) 均匀分布 */
  next(): number
  /** [min, max] 闭区间整数 */
  int(min: number, max: number): number
  bool(): boolean
  pick<T>(items: readonly T[]): T
}

/** mulberry32：32 位状态、同种子跨平台逐位一致。 */
export function createRng(seed: number): Rng {
  let state = seed >>> 0
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (min: number, max: number): number => {
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
      throw new Error(`int 范围非法：min=${min}, max=${max}`)
    }
    return min + Math.floor(next() * (max - min + 1))
  }
  return {
    next,
    int,
    bool: () => next() < 0.5,
    pick: <T>(items: readonly T[]): T => {
      if (items.length === 0) throw new Error('pick 不允许空数组')
      return items[Math.floor(next() * items.length)]
    },
  }
}

export interface Gen<T> {
  generate(rng: Rng): T
  /** 产生比 value 更小的候选（无需保证所有候选都满足原 gen 约束外的性质，但必须满足类型与 gen 基本域） */
  shrink(value: T): Iterable<T>
}

function dedupe<T>(values: Iterable<T>): T[] {
  const seen = new Set<unknown>()
  const out: T[] = []
  for (const v of values) {
    const k = typeof v === 'object' && v !== null ? JSON.stringify(v) : `${typeof v}:${String(v)}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push(v)
  }
  return out
}

function shrinkIntTo(target: number, value: number): number[] {
  const out: number[] = []
  let cur = value
  // 从 target 到 value 的差值按折半逼近，覆盖整除偏移与非对称边界
  let delta = Math.trunc((value - target) / 2)
  out.push(target)
  while (Math.abs(delta) >= 1) {
    out.push(value - delta)
    delta = Math.trunc(delta / 2)
  }
  out.push(cur - Math.sign(cur - target || 1))
  return out
}

export function int(min: number, max: number): Gen<number> {
  const target = Math.max(min, Math.min(max, 0))
  return {
    generate: (rng) => rng.int(min, max),
    shrink: (v) => dedupe(shrinkIntTo(target, v).map((x) => Math.max(min, Math.min(max, Math.trunc(x)))).filter((x) => x !== v)),
  }
}

/** 定点小数：以 scale 为分母生成整数再除以 scale，避免二进制浮点不可控尾差。 */
export function fixed(scale: number, minUnits: number, maxUnits: number): Gen<number> {
  const base = int(minUnits, maxUnits)
  return {
    generate: (rng) => base.generate(rng) / scale,
    shrink: (v) => dedupe([...base.shrink(Math.round(v * scale))].map((u) => u / scale)),
  }
}

export function bool(): Gen<boolean> {
  return {
    generate: (rng) => rng.bool(),
    shrink: (v) => (v ? [false] : []),
  }
}

export function constant<T>(value: T): Gen<T> {
  return { generate: () => value, shrink: () => [] }
}

/** 从有限候选集中取一个；越靠前视为越简单，缩减朝靠前元素收敛。 */
export function pick<const T>(values: readonly T[]): Gen<T> {
  if (values.length === 0) throw new Error('pick 候选集不能为空')
  return {
    generate: (rng) => rng.pick(values),
    shrink: (v) => {
      const idx = values.indexOf(v)
      return idx <= 0 ? [] : [values[0], ...(idx > 1 ? [values[Math.floor(idx / 2)]] : [])]
    },
  }
}

export function string(opts: { minLen?: number; maxLen?: number; alphabet?: string } = {}): Gen<string> {
  const minLen = opts.minLen ?? 0
  const maxLen = opts.maxLen ?? 24
  const alphabet = opts.alphabet ?? 'abc012,:-_ /\n"\\A'
  const chars = Array.from(alphabet)
  const shrinkChar = (ch: string): string[] => {
    if (ch === 'a' || ch === '0') return []
    return /[0-9]/.test(ch) ? ['0', 'a'] : ['a']
  }
  const shrinkStr = (s: string): string[] => {
    if (!s) return []
    const out: string[] = []
    if (s.length > minLen) {
      // 删子串（优先删一半、再逐段删）
      out.push(s.slice(Math.ceil(s.length / 2)), s.slice(0, Math.floor(s.length / 2)))
      for (let i = 0; i < s.length; i++) {
        const cand = s.slice(0, i) + s.slice(i + 1)
        if (cand.length >= minLen) out.push(cand)
      }
    }
    // 单字符简化
    for (let i = 0; i < s.length; i++) {
      for (const c of shrinkChar(s[i])) {
        const cand = s.slice(0, i) + c + s.slice(i + 1)
        if (cand !== s) out.push(cand)
      }
    }
    return out
  }
  return {
    generate: (rng) => {
      const len = rng.int(minLen, maxLen)
      let s = ''
      for (let i = 0; i < len; i++) s += chars[rng.int(0, chars.length - 1)]
      return s
    },
    shrink: (s) => dedupe(shrinkStr(s)),
  }
}

export function arrayOf<T>(item: Gen<T>, opts: { minLen?: number; maxLen?: number } = {}): Gen<T[]> {
  const minLen = opts.minLen ?? 0
  const maxLen = opts.maxLen ?? 12
  return {
    generate: (rng) => {
      const len = rng.int(minLen, maxLen)
      const out: T[] = []
      for (let i = 0; i < len; i++) out.push(item.generate(rng))
      return out
    },
    shrink: (arr) => {
      const out: T[][] = []
      if (arr.length > minLen) {
        const half = Math.ceil(arr.length / 2)
        if (half >= minLen) out.push(arr.slice(half), arr.slice(0, arr.length - half))
        for (let i = 0; i < arr.length; i++) {
          const cand = [...arr.slice(0, i), ...arr.slice(i + 1)]
          if (cand.length >= minLen) out.push(cand)
        }
      }
      for (let i = 0; i < arr.length; i++) {
        for (const s of item.shrink(arr[i])) {
          const cand = [...arr]
          cand[i] = s
          out.push(cand)
        }
      }
      return dedupe(out)
    },
  }
}

export function tuple<G extends unknown[]>(...gens: { [K in keyof G]: Gen<G[K]> }): Gen<G> {
  return {
    generate: (rng) => gens.map((g) => g.generate(rng)) as G,
    shrink: (vals) => {
      const out: G[] = []
      for (let i = 0; i < gens.length; i++) {
        for (const s of gens[i].shrink(vals[i])) {
          const next = [...vals]
          next[i] = s
          out.push(next as G)
        }
      }
      return dedupe(out)
    },
  }
}

export function record<S extends Record<string, unknown>>(shape: { [K in keyof S]: Gen<S[K]> }): Gen<S> {
  const keys = Object.keys(shape) as (keyof S)[]
  return {
    generate: (rng) => {
      const out = {} as S
      for (const k of keys) out[k] = shape[k].generate(rng)
      return out
    },
    shrink: (obj) => {
      const out: S[] = []
      for (const k of keys) {
        for (const s of shape[k].shrink(obj[k])) {
          out.push({ ...obj, [k]: s })
        }
      }
      return dedupe(out)
    },
  }
}

export class PropertyCounterexampleError extends Error {
  constructor(
    message: string,
    readonly counterexample: unknown,
    readonly seed: number,
    readonly runIndex: number,
  ) {
    super(message)
    this.name = 'PropertyCounterexampleError'
  }
}

export interface PropertyOptions {
  runs?: number
  seed?: number
  maxShrinkSteps?: number
}

function fails<T>(gen: Gen<T>, value: T, predicate: (value: T) => void | boolean): unknown | null {
  try {
    const r = predicate(value)
    return r === false ? new Error('predicate 返回 false') : null
  } catch (err) {
    return err
  }
}

/**
 * 跑 N 组随机输入；首次失败后贪心缩减到最小反例并抛 PropertyCounterexampleError（含原 seed 与轮次）。
 * 空 gen 候选或 runs<=0 直接抛错，绝不空转假绿。
 */
export function forAll<T>(gen: Gen<T>, predicate: (value: T) => void | boolean, opts: PropertyOptions = {}): void {
  const runs = opts.runs ?? 200
  if (!Number.isInteger(runs) || runs <= 0) throw new Error(`property runs 必须为正整数，收到 ${runs}`)
  const envSeed = typeof process !== 'undefined' ? Number(process.env.PROPERTY_TEST_SEED) : NaN
  const seed = Number.isFinite(envSeed) && envSeed !== 0 ? Math.trunc(envSeed) : (opts.seed ?? 20261227)
  const maxShrinkSteps = opts.maxShrinkSteps ?? 1000
  const rng = createRng(seed)

  for (let i = 0; i < runs; i++) {
    const sample = gen.generate(rng)
    const firstErr = fails(gen, sample, predicate)
    if (!firstErr) continue

    let best = sample
    let steps = 0
    let improved = true
    while (improved && steps < maxShrinkSteps) {
      improved = false
      for (const cand of gen.shrink(best)) {
        steps++
        if (steps > maxShrinkSteps) break
        if (fails(gen, cand, predicate)) {
          best = cand
          improved = true
          break
        }
      }
    }
    const firstDetail = firstErr instanceof Error ? firstErr.message : String(firstErr)
    // 对缩减后的反例重跑取对应错误详情，避免「首次失败详情」与「最小反例」文本不对应
    const bestErr = fails(gen, best, predicate)
    const bestDetail = bestErr instanceof Error ? bestErr.message : String(bestErr)
    let printed: string
    try {
      printed = JSON.stringify(best)
    } catch {
      printed = String(best)
    }
    throw new PropertyCounterexampleError(
      `属性测试第 ${i + 1}/${runs} 轮失败（seed=${seed}，缩减步数=${steps}）：${bestDetail}\n最小反例: ${printed}\n（首次失败样本详情: ${firstDetail}）`,
      best,
      seed,
      i,
    )
  }
}
