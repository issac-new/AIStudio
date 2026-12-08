// @vitest-environment jsdom
// overlay/custom/client/ia2/__tests__/overview-health-unavailable.test.ts
// 工作台健康态「暂不可得」守门（spec 2026-12-08-client-shell-unify 变更 4 / 复盘批 D3）：
// 拓扑端点失败不再与「零异常」同形——WorkbenchView 失败分支装配一条中性
// 「健康状态暂不可得」信号（warning，不占 blocker 告警位），文案键 zh/en 成对。
// 三段证据链：① WorkbenchView 失败分支源码 ② 词表键 ③ CockpitOverview 渲染。
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { mount } from '@vue/test-utils'

import { IA2_TERM_OVERRIDES_ZH, IA2_TERM_OVERRIDES_EN } from '../i18n-term-overrides'
import CockpitOverview, { type HealthSignal } from '../components/flow/CockpitOverview.vue'

const OVERLAY_ROOT = resolve(__dirname, '../../../..')

describe('① WorkbenchView 拓扑失败分支不再写空数组', () => {
  const src = readFileSync(resolve(OVERLAY_ROOT, 'custom/client/ia2/views/WorkbenchView.vue'), 'utf8')
  // 截取 refreshOverviewHealth 整个函数体（收尾 } 在 0 列）
  const fn = src.match(/async function refreshOverviewHealth[\s\S]*?\n\}/)?.[0] ?? ''

  it('定位到 refreshOverviewHealth 函数', () => {
    expect(fn).toContain('fetchTopology')
  })

  it('失败分支装配 healthUnavailable 信号', () => {
    expect(fn).toContain('ia2.overviewDash.healthUnavailable')
    expect(fn).toContain('health:unavailable')
    expect(fn).toContain("severity: 'warning'")
  })

  it('失败分支不再与零异常同形（不写空数组）', () => {
    expect(fn).not.toContain('overviewHealth.value = []')
  })
})

describe('② 文案键 zh/en 成对', () => {
  it('zh 覆盖表收录「健康状态暂不可得」', () => {
    expect(IA2_TERM_OVERRIDES_ZH.ia2.overviewDash.healthUnavailable).toBe('健康状态暂不可得')
    expect(IA2_TERM_OVERRIDES_ZH.ia2.overviewDash.healthUnavailableDetail).toBeTruthy()
  })

  it('en 覆盖表同键成对（fallbackLocale=en，缺 en 会裸显键名）', () => {
    expect(IA2_TERM_OVERRIDES_EN.ia2.overviewDash.healthUnavailable).toBe('Health status unavailable')
    expect(IA2_TERM_OVERRIDES_EN.ia2.overviewDash.healthUnavailableDetail).toBeTruthy()
  })
})

// ③ 渲染层：与 cockpit-overview.test.ts 同一范式，按生产 zh 词表插值
const i18nHolder = vi.hoisted(() => ({
  t: (key: string, _params?: Record<string, unknown>) => key,
  te: (_key: string) => false,
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: i18nHolder.t, te: i18nHolder.te }) }))

type Dict = Record<string, unknown>
function lookup(key: string): unknown {
  let cur: unknown = IA2_TERM_OVERRIDES_ZH
  for (const part of key.split('.')) {
    if (!cur || typeof cur !== 'object') return undefined
    cur = (cur as Dict)[part]
  }
  return cur
}
i18nHolder.te = (key: string) => typeof lookup(key) === 'string'
i18nHolder.t = (key: string, params?: Record<string, unknown>) => {
  const value = lookup(key)
  if (typeof value !== 'string') return key
  return params ? value.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? '')) : value
}

/** 与 WorkbenchView 失败分支同形的信号（键走生产 zh 词表插值） */
function unavailableSignal(): HealthSignal {
  return {
    id: 'health:unavailable',
    label: i18nHolder.t('ia2.overviewDash.healthUnavailable'),
    detail: i18nHolder.t('ia2.overviewDash.healthUnavailableDetail'),
    target: 'ia2.simOps',
    severity: 'warning',
  }
}

describe('③ CockpitOverview 渲染「暂不可得」而非零异常', () => {
  it('失败信号显形：健康节出现且文案为「健康状态暂不可得」', () => {
    const w = mount(CockpitOverview, {
      props: { tasks: [], pending: [], username: 'fanfan', health: [unavailableSignal()] },
    })
    expect(w.find('[data-testid="ov-health"]').exists()).toBe(true)
    expect(w.find('[data-testid="ov-health-signal-health:unavailable"]').text()).toContain('健康状态暂不可得')
    w.unmount()
  })

  it('中性档不进 blocker 告警位：「系统问题」入口不出现', () => {
    const w = mount(CockpitOverview, {
      props: { tasks: [], pending: [], username: 'fanfan', health: [unavailableSignal()] },
    })
    expect(w.find('[data-testid="ov-system-issue"]').exists()).toBe(false)
    w.unmount()
  })

  it('对照：健康（空数组）时健康节不渲染——失败与零异常可区分', () => {
    const w = mount(CockpitOverview, {
      props: { tasks: [], pending: [], username: 'fanfan', health: [] },
    })
    expect(w.find('[data-testid="ov-health"]').exists()).toBe(false)
    expect(w.text()).not.toContain('健康状态暂不可得')
    w.unmount()
  })
})
