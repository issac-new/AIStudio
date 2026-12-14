import type { Context } from 'koa'
import { fetchStudioAnnouncements } from '../services/notifications/announcements'
import { getHermesWebUiVersion } from '../public/system-info'
import { filterStaleAnnouncementPayload } from '../../../custom/studio/announcement-filter'

// overlay[perf]（2026-09-30 根治批）：远端公告拉取服务端 TTL 缓存——实测
// 2.6s/次（外网往返），客户端每次冷启动都请求，页面武装被它拖慢；公告变更
// 频率低，按 locale 缓存 5 分钟。
// overlay[offline]（2026-11-04 Windows 离线回归批）：失败负缓存 60s——原「失败
// 不缓存」在离线环境意味着每次页面加载都等满 6s 超时再 502（回归实测 10s×N
// 拖慢多数页面）；负缓存短 TTL 兼顾恢复探测，502 响应体语义不变。
const ANNOUNCEMENT_TTL_MS = 300_000
const ANNOUNCEMENT_FAILURE_TTL_MS = 60_000
const ANNOUNCEMENT_CACHE_MAX = 8
const announcementCache = new Map<string, { payload: unknown; ts: number; failure: boolean }>()

function storeAnnouncementCache(key: string, payload: unknown, failure: boolean): void {
  if (announcementCache.size >= ANNOUNCEMENT_CACHE_MAX && !announcementCache.has(key)) {
    // 淘汰最早入缓存项（Map 保插入序，首键最旧）——TTL 只判新鲜度不清条目
    const oldest = announcementCache.keys().next().value
    if (oldest !== undefined) announcementCache.delete(oldest)
  }
  announcementCache.set(key, { payload, ts: Date.now(), failure })
}

async function fetchAnnouncementsCached(localeInput: unknown): Promise<unknown> {
  // 缓存键必须与 fetchStudioAnnouncements 的归一化同域（zh*/en 两档）：用原始
  // query 串做键时任意 locale 各占一条且存的是同一份归一化 payload——已认证
  // 调用可无界撑 Map + 并发放大回源（24h 审查 P2）
  const key = typeof localeInput === 'string' && /^zh(?:[-_]|$)/i.test(localeInput) ? 'zh-CN' : 'en'
  const hit = announcementCache.get(key)
  if (hit && Date.now() - hit.ts < (hit.failure ? ANNOUNCEMENT_FAILURE_TTL_MS : ANNOUNCEMENT_TTL_MS)) {
    if (hit.failure) throw new Error('announcement_fetch_failed')
    return hit.payload
  }
  try {
    const payload = await fetchStudioAnnouncements(localeInput)
    storeAnnouncementCache(key, payload, false)
    return payload
  } catch (err) {
    storeAnnouncementCache(key, null, true)
    throw err
  }
}

export async function getAnnouncements(ctx: Context): Promise<void> {
  ctx.set('Cache-Control', 'no-store')
  try {
    const payload = await fetchAnnouncementsCached(ctx.query.locale)
    // 版本感知过滤：公告引用的全部 x.y.z ≤ 本机版本 → 过期不再下发
    // （0.7.23 机器被弹「请更新至0.7.20」实锤；无版本号公告不过滤不误杀）
    ctx.body = filterStaleAnnouncementPayload(payload, getHermesWebUiVersion())
  } catch {
    ctx.status = 502
    ctx.body = { ok: false, error: 'announcement_fetch_failed' }
  }
}
