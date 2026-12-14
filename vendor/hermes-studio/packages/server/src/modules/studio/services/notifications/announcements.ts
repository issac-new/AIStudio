const ANNOUNCEMENTS_URL = 'https://api.ekkostudio.xyz/api/studio/announcements'

export async function fetchStudioAnnouncements(localeInput: unknown): Promise<unknown> {
  const locale = /^zh(?:[-_]|$)/i.test(String(localeInput || 'en')) ? 'zh-CN' : 'en'
  const url = new URL(ANNOUNCEMENTS_URL)
  url.searchParams.set('locale', locale)
  const response = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
    // 2026-11-04 Windows 离线回归：10s 等满才 502 是页面变慢主因之一，收敛到 6s
    signal: AbortSignal.timeout(6_000),
  })
  if (!response.ok) throw new Error('announcement_fetch_failed')
  const data = await response.json() as { ok?: boolean; platform?: string; list?: unknown }
  if (!data || data.ok !== true || data.platform !== 'desktop' || !Array.isArray(data.list)) {
    throw new Error('invalid_announcement_response')
  }
  return data
}
