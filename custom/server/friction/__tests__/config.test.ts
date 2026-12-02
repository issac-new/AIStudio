// 摩擦分析配置单点守门：env 默认值、夹取、非法回退与生成/评审双身份。
import { describe, expect, it } from 'vitest'
import { boundedNumber, loadFrictionConfig, modelIdentity, sameIdentity } from '../config'
import type { EvalJudgeConfig } from '../types'

const evalConfig: EvalJudgeConfig = { judgeBaseUrl: 'http://eval.example.com', judgeModel: 'judge-model' }

describe('boundedNumber', () => {
  it('undefined 与空白串回退默认值', () => {
    expect(boundedNumber(undefined, 7, 1, 10)).toBe(7)
    expect(boundedNumber('   ', 7, 1, 10)).toBe(7)
  })

  it('非法数字回退默认值', () => {
    expect(boundedNumber('not-a-number', 7, 1, 10)).toBe(7)
    expect(boundedNumber('NaN', 7, 1, 10)).toBe(7)
  })

  it('向下取整并夹进 [min,max]', () => {
    expect(boundedNumber('9.9', 7, 1, 10)).toBe(9)
    expect(boundedNumber('0', 7, 1, 10)).toBe(1)
    expect(boundedNumber('999999', 20000, 1, 60000)).toBe(60000)
  })
})

describe('loadFrictionConfig', () => {
  it('默认 maxInputChars 20000、timeoutMs 30000，数量上限 3 会话 60 轮', () => {
    const config = loadFrictionConfig({}, evalConfig)
    expect(config.maxInputChars).toBe(20000)
    expect(config.timeoutMs).toBe(30000)
    expect(config.maxSessions).toBe(3)
    expect(config.maxTurns).toBe(60)
  })

  it('输入 999999 被夹到 60000', () => {
    expect(loadFrictionConfig({ FRICTION_MAX_INPUT_CHARS: '999999' }, evalConfig).maxInputChars).toBe(60000)
  })

  it('非法超时回退 30000', () => {
    expect(loadFrictionConfig({ FRICTION_MODEL_TIMEOUT_MS: 'abc' }, evalConfig).timeoutMs).toBe(30000)
  })

  it('超时夹进 1000–120000 区间', () => {
    expect(loadFrictionConfig({ FRICTION_MODEL_TIMEOUT_MS: '50' }, evalConfig).timeoutMs).toBe(1000)
    expect(loadFrictionConfig({ FRICTION_MODEL_TIMEOUT_MS: '600000' }, evalConfig).timeoutMs).toBe(120000)
  })

  it('GRAPH 与 Eval 身份分别为 (baseUrl,model)，尾斜杠归一', () => {
    const config = loadFrictionConfig(
      { GRAPH_JUDGE_BASE_URL: 'http://g.example.com/', GRAPH_JUDGE_MODEL: 'graph-model' },
      { judgeBaseUrl: 'http://eval.example.com/', judgeModel: 'judge-model' },
    )
    expect(config.generator).toEqual({ baseUrl: 'http://g.example.com', model: 'graph-model' })
    expect(config.reviewer).toEqual({ baseUrl: 'http://eval.example.com', model: 'judge-model' })
  })

  it('GRAPH_JUDGE_API_KEY：有值（trim）进 generator.apiKey，缺省/空白 undefined（终审②）', () => {
    const keyed = loadFrictionConfig(
      { GRAPH_JUDGE_BASE_URL: 'http://g.example.com', GRAPH_JUDGE_MODEL: 'm', GRAPH_JUDGE_API_KEY: '  sk-secret  ' },
      evalConfig,
    )
    expect(keyed.generator).toEqual({ baseUrl: 'http://g.example.com', model: 'm', apiKey: 'sk-secret' })
    expect(loadFrictionConfig({ GRAPH_JUDGE_BASE_URL: 'http://g.example.com', GRAPH_JUDGE_MODEL: 'm' }, evalConfig).generator.apiKey).toBeUndefined()
    expect(loadFrictionConfig({ GRAPH_JUDGE_API_KEY: '   ' }, evalConfig).generator.apiKey).toBeUndefined()
  })

  it('apiKey 不参与身份比较：同端点同模型不同钥判同身份（终审②）', () => {
    const keyed = loadFrictionConfig(
      { GRAPH_JUDGE_BASE_URL: 'http://g.example.com', GRAPH_JUDGE_MODEL: 'm', GRAPH_JUDGE_API_KEY: 'sk-a' },
      evalConfig,
    )
    const otherKey = loadFrictionConfig(
      { GRAPH_JUDGE_BASE_URL: 'http://g.example.com', GRAPH_JUDGE_MODEL: 'm', GRAPH_JUDGE_API_KEY: 'sk-b' },
      evalConfig,
    )
    expect(sameIdentity(keyed.generator, otherKey.generator)).toBe(true)
    expect(sameIdentity(keyed.generator, { baseUrl: 'http://g.example.com', model: 'm' })).toBe(true)
    expect(sameIdentity(keyed.generator, { baseUrl: 'http://g.example.com', model: 'other' })).toBe(false)
  })

  it('同一 URL 尾斜杠归一后判同身份，模型不同判异', () => {
    const config = loadFrictionConfig(
      { GRAPH_JUDGE_BASE_URL: 'http://g.example.com/', GRAPH_JUDGE_MODEL: 'm' },
      { judgeBaseUrl: 'http://g.example.com', judgeModel: 'm' },
    )
    expect(sameIdentity(config.generator, config.reviewer)).toBe(true)
    expect(sameIdentity(config.generator, { baseUrl: 'http://g.example.com', model: 'other' })).toBe(false)
    expect(sameIdentity(config.generator, { baseUrl: 'http://other.example.com', model: 'm' })).toBe(false)
  })
})

describe('modelIdentity', () => {
  it('trim 并剥掉全部尾斜杠', () => {
    expect(modelIdentity('  http://x.example.com/// ', ' m ')).toEqual({ baseUrl: 'http://x.example.com', model: 'm' })
    expect(modelIdentity('http://y.example.com', 'n')).toEqual({ baseUrl: 'http://y.example.com', model: 'n' })
  })
})
