import type { Context } from 'koa'
import { fetchPetdexAsset, fetchPetdexManifest } from '../services/pets/petdex'

export async function manifest(ctx: Context) {
  const force = ctx.query.force === '1' || ctx.query.force === 'true'
  // overlay[offline]（2026-11-04 Windows 离线回归批）：原实现无 try/catch，离线
  // 拉取异常穿透到 Koa 默认错误处理 → 裸 500 纯文本（回归实测 10.7s 后失败且
  // 无 JSON 体）；收敛为 502 结构化错误，与 announcements 失败形态对齐。
  try {
    ctx.body = await fetchPetdexManifest({ force })
  } catch {
    ctx.status = 502
    ctx.body = { ok: false, error: 'petdex_fetch_failed' }
  }
}

export async function asset(ctx: Context) {
  const url = typeof ctx.query.url === 'string' ? ctx.query.url.trim() : ''
  if (!url) {
    ctx.status = 400
    ctx.body = { error: 'Petdex asset URL is required' }
    return
  }

  try {
    const asset = await fetchPetdexAsset(url)
    ctx.type = asset.mime
    ctx.set('Cache-Control', `public, max-age=${asset.maxAgeSeconds}`)
    ctx.body = asset.buffer
  } catch (err) {
    ctx.status = 400
    ctx.body = { error: err instanceof Error ? err.message : 'Petdex asset request failed' }
  }
}
