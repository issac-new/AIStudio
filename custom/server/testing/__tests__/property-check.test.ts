import { describe, expect, it } from 'vitest'
import { arrayOf, forAll, int, PropertyCounterexampleError, record, string, tuple } from '../property-check'

describe('零依赖属性测试内核（L064）', () => {
  it('同一 seed 两次运行采样序列完全一致（可复现）', () => {
    const collect = () => {
      const out: number[] = []
      forAll(int(0, 1_000_000), (n) => {
        out.push(n)
        return true
      }, { runs: 30, seed: 42 })
      return out
    }
    expect(collect()).toEqual(collect())
  })

  it('整数属性失败能自动缩减到精确边界最小反例', () => {
    let caught: unknown
    try {
      forAll(int(0, 1000), (n) => n < 50, { runs: 500, seed: 7 })
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(PropertyCounterexampleError)
    expect((caught as PropertyCounterexampleError).counterexample).toBe(50)
  })

  it('数组属性失败能缩减到最小长度与最小元素', () => {
    let caught: unknown
    try {
      forAll(arrayOf(int(-50, 50), { minLen: 0, maxLen: 20 }), (arr) => arr.reduce((a, b) => a + b, 0) <= 0, { runs: 500, seed: 19 })
    } catch (e) {
      caught = e
    }
    const ce = (caught as PropertyCounterexampleError).counterexample as number[]
    expect(Array.isArray(ce)).toBe(true)
    expect(ce.length).toBe(1)
    expect(ce[0]).toBe(1)
  })

  it('元组与字符串缩减受 minLen/域约束约束', () => {
    let caught: unknown
    try {
      forAll(tuple(int(0, 100), string({ minLen: 2, maxLen: 10 })), ([n, s]) => n < 10 || s.length !== 2 || !s.startsWith('a'), { runs: 2000, seed: 3 })
    } catch (e) {
      caught = e
    }
    const [n, s] = (caught as PropertyCounterexampleError).counterexample as [number, string]
    expect(n).toBe(10)
    expect(s.length).toBe(2)
    expect(s.startsWith('a')).toBe(true)
  })

  it('record 生成与 run 非法参数拒绝空转', () => {
    forAll(record({ a: int(1, 3), b: int(10, 30) }), ({ a, b }) => b > a, { runs: 50 })
    expect(() => forAll(int(0, 10), () => true, { runs: 0 })).toThrow('正整数')
  })
})
