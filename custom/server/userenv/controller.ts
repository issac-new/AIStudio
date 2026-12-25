/**
 * profile 环境变量 REST（/api/userenv/*）——N01（specs/2026-11-04-agentteams-ledger-items.md）。
 *
 *   GET /api/userenv/profiles/:name/env → 脱敏条目清单（敏感值 ***len=N***；
 *       profile 目录不存在 404；.env 未建=空表+missing，不 404——读模型 fail-soft）
 *       另带 revision（.env 原始字节的 SHA-256，未建=null）与 backups（现有备份名，新的在前）
 *   PUT /api/userenv/profiles/:name/env  body { entries: [{key,value}], confirmSensitive?, expectedRevision? }
 *       → 整表原子替换＋备份＋审计；敏感值变更未确认 409 { problems:[键名] }；
 *       expectedRevision 带了才校验（specs/2026-12-25-agentteams-delta-landings.md 变更一）：
 *       与现状不等 409 { code:'stale_revision', currentRevision }，不写文件；不带则行为与此前完全相同
 *   POST /api/userenv/profiles/:name/env/rollback  body { backup, confirmSensitive? }
 *       → 把指定备份按字节恢复为 .env，恢复前现状另存备份；备份名非法或不是目录内普通文件 400、
 *       不存在 404；改敏感键值未确认 409（与 PUT 同码同文案）
 *
 * 权限：上游 requireUserJwt 写入 ctx.state.user；三个端点均按 :name 做 profile 授权，
 * super_admin 可跨 profile。授权先于目录存在性探测、环境读写与审计。
 * 响应附 restartHint=true（有实际写入时）：需重启该 profile 网关才生效，
 * 默认不自动重启（spec D1）；幂等跳写时 restartHint=false。
 * 挂载：patch 743 置于上游认证后；patch 753 接启动覆盖检查与统一请求政策。
 */
import Router from '@koa/router'
import type { Context } from 'koa'
import { bodyOf, fail, ok } from '../lib/http'
import { requireProfileParameterAccess } from '../platform/authz/middleware'
import {
  BackupNotFoundError,
  EnvValidationError,
  InvalidBackupError,
  SensitiveUnconfirmedError,
  StaleRevisionError,
  isValidBackupName,
  isValidProfileName,
  profileExists,
  readProfileEnv,
  rollbackProfileEnv,
  writeProfileEnv,
} from './env-store'

const router = new Router({ prefix: '/api/userenv' })

/** 操作者：上游 requireUserJwt 写入 ctx.state.user（与 approval 域 callerOf 同源） */
function actorOf(ctx: Context): string {
  const user = (ctx.state as { user?: { username?: string } } | undefined)?.user
  return user?.username ?? 'anonymous'
}

/** 三个端点共用的入口校验：profile 名合法且目录存在；已写好失败响应时返回 null */
function resolveProfileParam(ctx: Context): string | null {
  const name = String(ctx.params.name ?? '')
  if (!isValidProfileName(name)) {
    fail(ctx, 400, '非法 profile 名（路径逃逸拒绝）', { code: 'invalid_profile_name' })
    return null
  }
  if (!profileExists(name)) {
    fail(ctx, 404, `profile 不存在：${name}`, { code: 'profile_not_found' })
    return null
  }
  return name
}

/** 敏感值变更未确认：整表写与回滚同一道闸，码与文案同源 */
function failSensitiveUnconfirmed(ctx: Context, e: SensitiveUnconfirmedError): void {
  fail(ctx, 409, '敏感键值变更须勾选「我确认修改敏感值」后重试', {
    code: 'sensitive_unconfirmed',
    problems: e.problems,
  })
}

router.get('/profiles/:name/env', requireProfileParameterAccess('name'), async (ctx) => {
  const name = resolveProfileParam(ctx)
  if (name === null) return
  const view = readProfileEnv(name)
  ok(ctx, {
    profile: name,
    entries: view.entries,
    missing: view.missing,
    revision: view.revision,
    backups: view.backups,
  })
})

router.put('/profiles/:name/env', requireProfileParameterAccess('name'), async (ctx) => {
  const name = resolveProfileParam(ctx)
  if (name === null) return
  const body = bodyOf<{ entries?: unknown; confirmSensitive?: unknown; expectedRevision?: unknown }>(ctx)
  if (!Array.isArray(body.entries)) {
    fail(ctx, 422, 'entries 须为 [{key,value}] 数组', { code: 'invalid_entries' })
    return
  }
  const entries: Array<{ key: string; value: string }> = []
  const problems: string[] = []
  body.entries.forEach((item, i) => {
    const e = item as { key?: unknown; value?: unknown }
    if (typeof e?.key !== 'string' || typeof e?.value !== 'string') {
      problems.push(`第 ${i + 1} 项须为 {key: string, value: string}`)
      return
    }
    entries.push({ key: e.key, value: e.value })
  })
  if (problems.length > 0) {
    fail(ctx, 422, 'entries 结构非法', { code: 'invalid_entries', problems })
    return
  }
  // null 是有效的前置值（提交方读到时文件尚不存在）；其它类型是畸形请求，不当作版本不符
  if (body.expectedRevision !== undefined && body.expectedRevision !== null && typeof body.expectedRevision !== 'string') {
    fail(ctx, 422, 'expectedRevision 须为字符串或 null', { code: 'invalid_expected_revision' })
    return
  }
  const expectedRevision = body.expectedRevision as string | null | undefined
  try {
    const result = writeProfileEnv(name, entries, {
      actor: actorOf(ctx),
      confirmSensitive: body.confirmSensitive === true,
      // 不带=不校验（D1）：字段缺席时透传 undefined，存储面据此跳过版本前置
      ...(expectedRevision !== undefined ? { expectedRevision } : {}),
    })
    ok(ctx, {
      profile: name,
      written: result.written,
      changedKeys: result.changedKeys,
      ...(result.backup ? { backup: result.backup } : {}),
      restartHint: result.written,
      entries: result.entries,
    })
  } catch (e) {
    if (e instanceof StaleRevisionError) {
      fail(ctx, 409, e.message, { code: 'stale_revision', extra: { currentRevision: e.currentRevision } })
      return
    }
    if (e instanceof SensitiveUnconfirmedError) {
      failSensitiveUnconfirmed(ctx, e)
      return
    }
    if (e instanceof EnvValidationError) {
      fail(ctx, 422, '环境变量条目校验失败', { code: 'invalid_entries', problems: e.problems })
      return
    }
    throw e
  }
})

router.post('/profiles/:name/env/rollback', requireProfileParameterAccess('name'), async (ctx) => {
  const name = resolveProfileParam(ctx)
  if (name === null) return
  const body = bodyOf<{ backup?: unknown; confirmSensitive?: unknown }>(ctx)
  // 备份名来自请求体：先按白名单拒绝（分隔符、`.`、空值都过不了），文件形态再由存储面核验
  if (typeof body.backup !== 'string' || !isValidBackupName(body.backup)) {
    fail(ctx, 400, '备份文件名非法（只接受该档案目录内的 .env.bak-* 备份）', { code: 'invalid_backup' })
    return
  }
  try {
    const result = rollbackProfileEnv(name, body.backup, {
      actor: actorOf(ctx),
      confirmSensitive: body.confirmSensitive === true,
    })
    ok(ctx, {
      profile: name,
      written: result.written,
      changedKeys: result.changedKeys,
      ...(result.backup ? { backup: result.backup } : {}),
      restartHint: result.written,
      revision: result.revision,
      entries: result.entries,
    })
  } catch (e) {
    if (e instanceof BackupNotFoundError) {
      fail(ctx, 404, e.message, { code: 'backup_not_found' })
      return
    }
    if (e instanceof InvalidBackupError) {
      fail(ctx, 400, '备份不可用（须为该档案目录内的普通文件，不接受符号链接）', { code: 'invalid_backup' })
      return
    }
    if (e instanceof SensitiveUnconfirmedError) {
      failSensitiveUnconfirmed(ctx, e)
      return
    }
    if (e instanceof EnvValidationError) {
      fail(ctx, 422, '环境变量条目校验失败', { code: 'invalid_entries', problems: e.problems })
      return
    }
    throw e
  }
})

export const userenvRoutes = router
