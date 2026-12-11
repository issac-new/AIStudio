// API 面登记对平台路由政策的交叉核对守门（批五规格 2026-12-10-retro-batch5-gate-infrastructure 变更 3）。
// 登记端点面（registries/server/api-contract.json）与观察面出自同一份枚举代码，两者对账恒一致，
// 证明不了端点路径是对的——2026-12-12 实测：枚举器把路由器前缀又拼了一遍，1431 个端点里 739 个
// 路径叠写（如 /api/approvals/api/approvals/:id/decide），路由政策 397 条里 384 条指向不存在的端点，
// 而四个契约门全部照常通过。这里拿一个独立验证过的事实源做交叉核对：平台路由政策清单
// （registries/server/platform-route-policy.ts，批二 route-policy.test.ts 已逐条对真实 Router 栈验证）。
// 三条腿：①每条政策在登记端点面里恰有一个端点，且访问档一致；②带访问档的端点数等于政策条数
// （访问档不凭空产生）；③登记里没有叠写前缀的路径（覆盖不在政策清单里的上游域路由器）。本测只读。
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { platformRoutePolicies } from '../../registries/server/platform-route-policy'
import { normalizePattern } from '../server/platform/authz/route-guard'

const ROOT = resolve(__dirname, '../..')
const REGISTER_REL = 'registries/server/api-contract.json'

interface RegisteredEndpoint { method: string; path: string; access: string | null }

function loadRegisteredEndpoints(): RegisteredEndpoint[] {
  return JSON.parse(readFileSync(resolve(ROOT, REGISTER_REL), 'utf8')).endpoints
}

/** 路径开头是否存在紧邻重复的前缀段（'/api/x/api/x/y' → true）。 */
function hasDoubledPrefix(path: string): boolean {
  const segments = path.split('/').slice(1)
  for (let size = 1; size <= Math.floor(segments.length / 2); size += 1) {
    if (segments.slice(0, size).join('/') === segments.slice(size, 2 * size).join('/')) return true
  }
  return false
}

describe('API 面登记对平台路由政策的交叉核对', () => {
  const registered = loadRegisteredEndpoints()
  const byKey = new Map<string, RegisteredEndpoint[]>()
  for (const endpoint of registered) {
    const key = `${endpoint.method} ${normalizePattern(endpoint.path)}`
    byKey.set(key, [...(byKey.get(key) ?? []), endpoint])
  }

  it('每条路由政策在登记端点面里恰有一个端点，访问档一致', () => {
    const missing: string[] = []
    const duplicated: string[] = []
    const accessMismatch: string[] = []
    for (const policy of platformRoutePolicies) {
      const key = `${policy.method} ${normalizePattern(policy.pathPattern)}`
      const hits = byKey.get(key) ?? []
      if (hits.length === 0) missing.push(key)
      else if (hits.length > 1) duplicated.push(key)
      else if (hits[0].access !== policy.access) accessMismatch.push(`${key}：登记 ${hits[0].access}，政策 ${policy.access}`)
    }
    expect({ missing, duplicated, accessMismatch }).toEqual({ missing: [], duplicated: [], accessMismatch: [] })
  })

  it('带访问档的端点数等于政策条数（访问档不凭空产生）', () => {
    expect(registered.filter((endpoint) => endpoint.access !== null)).toHaveLength(platformRoutePolicies.length)
  })

  it('登记里没有叠写前缀的路径', () => {
    const doubled = registered.filter((endpoint) => hasDoubledPrefix(endpoint.path)).map((endpoint) => `${endpoint.method} ${endpoint.path}`)
    expect(doubled).toEqual([])
  })
})
