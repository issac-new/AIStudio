// 技能生成的目录判据与落点（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 3）。
// 此前 /generator/run 只校验 projectDir 以 / 开头且存在：经符号链接可以指到宿主安装树；
// 把技能目录当「技能根」传给生成器，产物多嵌一层；引擎里同名链接指向别的项目时被直接改指。
// 挂载范式跟随 outcome 域测试（Koa + createServer + fetch）；全部夹具在系统临时目录，
// 宿主家与引擎技能根用环境变量指到临时目录，不触碰真实的 ~/.hermes 与 ~/.zcode。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createServer } from 'http'
import Koa from 'koa'
import type { AddressInfo } from 'net'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir, homedir } from 'node:os'  // homedir：断言受保护根清单里的用户级技能根
import { join } from 'node:path'
import {
  generatorRoutes, linkEngineSkill, protectedRoots, resolveProjectDir, resolveSkillTarget,
} from '../skillgov-controller'

const real = (p: string): string => realpathSync(p)

let root = ''
let hermesHome = ''
let server: ReturnType<typeof createServer> | null = null
let base = ''
let argsLog = ''
let gen = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sg-boundary-'))
  hermesHome = join(root, 'fake-hermes-home')
  mkdirSync(hermesHome)
  process.env.HERMES_HOME = hermesHome
  delete process.env.SKILLGOV_PROJECT_ROOTS
  delete process.env.SKILLGOV_ENGINE_ROOT
  argsLog = join(root, 'args.log')
  gen = join(root, 'fake-gen.sh')
})

afterEach(async () => {
  delete process.env.HERMES_HOME
  delete process.env.SKILLGOV_PROJECT_ROOTS
  delete process.env.SKILLGOV_ENGINE_ROOT
  delete process.env.SKILLGEN_PATH
  if (server) await new Promise<void>((r) => server!.close(() => r()))
  server = null
  rmSync(root, { recursive: true, force: true })
})

/** 假生成器：把收到的位置参数记到 argsLog，并在「技能根/技能名」下放一份 SKILL.md。 */
function writeGenerator(makeOutput = true): void {
  // 与真生成器同形：先吃掉 --profile <档位>，再取三个位置参数（技能名、项目目录、技能根）
  writeFileSync(gen, [
    '#!/usr/bin/env bash',
    'while [[ "${1:-}" == --* ]]; do shift 2; done',
    `printf '%s\\n' "$1" "$2" "$3" > "${argsLog}"`,
    makeOutput ? 'mkdir -p "$3/$1"' : 'true',
    makeOutput ? `printf -- '---\\nname: %s\\ndescription: fake skill for the boundary test\\nversion: 1\\n---\\n' "$1" > "$3/$1/SKILL.md"` : 'true',
    '',
  ].join('\n'))
  process.env.SKILLGEN_PATH = gen
}

async function post(path: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!server) {
    const app = new Koa()
    app.use(async (ctx, next) => {
      if (ctx.method === 'POST' || ctx.method === 'PUT') {
        const chunks: Buffer[] = []
        for await (const c of ctx.req) chunks.push(c as Buffer)
        try { ctx.request.body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { ctx.request.body = {} }
      }
      await next()
    })
    app.use(generatorRoutes.routes())
    server = createServer(app.callback())
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }
  const res = await fetch(`${base}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

function newProject(name: string): string {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  return dir
}

describe('项目目录判据（纯函数）', () => {
  it('受保护根含宿主家、三个用户级技能根与本仓 vendor', () => {
    const roots = protectedRoots()
    expect(roots).toContain(real(hermesHome))
    expect(roots).toContain(real(join(process.cwd(), 'vendor')))
    for (const d of ['.zcode', '.agents', '.claude']) {
      const p = join(homedir(), d)
      expect(roots, d).toContain(existsSync(p) ? real(p) : p)
    }
  })

  it('普通目录通过并返回真实路径；不存在或不是目录的路径 → not_found', () => {
    const proj = newProject('proj')
    expect(resolveProjectDir(proj)).toEqual({ ok: true, real: real(proj) })
    expect(resolveProjectDir(join(root, 'nope')).ok).toBe(false)
    const file = join(root, 'a-file')
    writeFileSync(file, 'x')
    expect(resolveProjectDir(file)).toMatchObject({ ok: false, reason: 'not_found' })
  })

  it('符号链接指向受保护根之内 → protected_root（按真实路径算，不看链接本身写在哪）', () => {
    const insideHost = join(hermesHome, 'hermes-agent', 'agent')
    mkdirSync(insideHost, { recursive: true })
    symlinkSync(insideHost, join(root, 'alias'))
    const r = resolveProjectDir(join(root, 'alias'))
    expect(r).toMatchObject({ ok: false, reason: 'protected_root' })
    expect((r as { detail: string }).detail).toContain('受保护根')
  })

  it('受保护根的上级目录（家目录这类范围过宽的）→ too_broad', () => {
    expect(resolveProjectDir(root)).toMatchObject({ ok: false, reason: 'too_broad' })
  })

  it('配置允许名单后：名单外 → outside_allowed_roots，名单内通过', () => {
    const allowed = join(root, 'allowed')
    const inside = join(allowed, 'p1')
    mkdirSync(inside, { recursive: true })
    const outside = newProject('outside')
    process.env.SKILLGOV_PROJECT_ROOTS = allowed
    expect(resolveProjectDir(outside)).toMatchObject({ ok: false, reason: 'outside_allowed_roots' })
    expect(resolveProjectDir(inside)).toEqual({ ok: true, real: real(inside) })
  })

  it('显式落点：解析到真实父目录；落在受保护根内 → protected_root；父目录不存在 → not_found', () => {
    const skills = join(root, 'elsewhere', 'skills')
    mkdirSync(skills, { recursive: true })
    mkdirSync(join(hermesHome, 'skills'), { recursive: true })
    expect(resolveSkillTarget(join(skills, 'x-dev'))).toEqual({ ok: true, real: join(real(skills), 'x-dev') })
    expect(resolveSkillTarget(join(hermesHome, 'skills', 'evil-dev'))).toMatchObject({ ok: false, reason: 'protected_root' })
    expect(resolveSkillTarget(join(root, 'missing', 'x-dev'))).toMatchObject({ ok: false, reason: 'not_found' })
  })
})

describe('引擎链接归属', () => {
  it('同名链接指向别的项目时不改指，原链接保持', () => {
    const engine = join(root, 'engine-skills')
    const foreign = join(root, 'other-proj', '.claude', 'skills', 'x-dev')
    const mine = join(root, 'mine-proj', '.claude', 'skills', 'x-dev')
    mkdirSync(foreign, { recursive: true })
    mkdirSync(mine, { recursive: true })
    mkdirSync(engine, { recursive: true })
    symlinkSync(foreign, join(engine, 'x-dev'), 'dir')

    const r = linkEngineSkill(mine, 'x-dev', engine, join(root, 'mine-proj'))
    expect(r).toMatchObject({ linked: false, reason: 'engine_link_foreign' })
    expect(real(realpathSync(join(engine, 'x-dev')))).toBe(real(foreign))
  })

  it('链接指向同一项目内的旧落点时照常改指', () => {
    const engine = join(root, 'engine-skills')
    const project = join(root, 'mine-proj')
    const oldDir = join(project, '.claude', 'skills', 'old')
    const mine = join(project, '.claude', 'skills', 'x-dev')
    mkdirSync(oldDir, { recursive: true })
    mkdirSync(mine, { recursive: true })
    mkdirSync(engine, { recursive: true })
    symlinkSync(oldDir, join(engine, 'x-dev'), 'dir')

    const r = linkEngineSkill(mine, 'x-dev', engine, project)
    expect(r.linked).toBe(true)
    expect(readlinkSync(join(engine, 'x-dev'))).toBe(mine)
  })
})

describe('POST /api/skillgov/generator/run', () => {
  it('生成器收到技能根（落点的父目录），SKILL.md 落在约定落点而不是多嵌一层', async () => {
    const proj = newProject('proj')
    writeGenerator()
    const res = await post('/api/skillgov/generator/run', { profile: 'lite', projectDir: proj })
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
    const out = String(res.body.targetDir)
    expect(out).toBe(join(real(proj), '.claude', 'skills', 'proj-dev'))
    expect(existsSync(join(out, 'SKILL.md'))).toBe(true)
    const args = readFileSync(argsLog, 'utf8').trim().split('\n')
    expect(args).toEqual(['proj-dev', real(proj), join(real(proj), '.claude', 'skills')])
    expect(res.body.legacyNestedDir).toBeUndefined()
  })

  it('生成器退出 0 但没产出 SKILL.md → 502 generator_output_missing', async () => {
    newProject('proj')
    writeGenerator(false)
    const res = await post('/api/skillgov/generator/run', { profile: 'lite', projectDir: join(root, 'proj') })
    expect(res.status).toBe(502)
    expect(res.body).toMatchObject({ ok: false, reason: 'generator_output_missing' })
  })

  it('生成器非零退出 → 500 generator_failed，失败体走统一出口并带错误原文', async () => {
    newProject('proj')
    writeFileSync(gen, ['#!/usr/bin/env bash', 'echo "boom: template missing" >&2', 'exit 3', ''].join('\n'))
    process.env.SKILLGEN_PATH = gen
    const res = await post('/api/skillgov/generator/run', { profile: 'lite', projectDir: join(root, 'proj') })
    expect(res.status).toBe(500)
    expect(res.body.ok).toBe(false)
    expect(res.body).toMatchObject({ reason: 'generator_failed' })
    expect(String(res.body.detail)).toContain('boom: template missing')
  })

  it('projectDir 经符号链接指向宿主树 → 400，生成器不被调用', async () => {
    mkdirSync(join(hermesHome, 'hermes-agent'), { recursive: true })
    symlinkSync(join(hermesHome, 'hermes-agent'), join(root, 'alias'))
    writeGenerator()
    const res = await post('/api/skillgov/generator/run', { profile: 'lite', projectDir: join(root, 'alias') })
    expect(res.status).toBe(400)
    expect(res.body).toMatchObject({ ok: false, reason: 'protected_root' })
    expect(existsSync(argsLog)).toBe(false)
  })

  it('显式 targetDir 落在受保护根内 → 400，生成器不被调用', async () => {
    newProject('proj')
    mkdirSync(join(hermesHome, 'skills'), { recursive: true })
    writeGenerator()
    const res = await post('/api/skillgov/generator/run', {
      profile: 'lite', projectDir: join(root, 'proj'), targetDir: join(hermesHome, 'skills', 'evil-dev'),
    })
    expect(res.status).toBe(400)
    expect(res.body).toMatchObject({ ok: false, reason: 'protected_root' })
    expect(existsSync(argsLog)).toBe(false)
  })

  it('引擎里同名链接指向别的项目 → 生成成功但不改指，响应如实带 engine_link_foreign', async () => {
    const proj = newProject('proj')
    const engine = join(root, 'engine-skills')
    const foreign = join(root, 'other-proj', '.claude', 'skills', 'proj-dev')
    mkdirSync(foreign, { recursive: true })
    mkdirSync(engine, { recursive: true })
    symlinkSync(foreign, join(engine, 'proj-dev'), 'dir')
    process.env.SKILLGOV_ENGINE_ROOT = engine
    writeGenerator()
    const res = await post('/api/skillgov/generator/run', { profile: 'lite', projectDir: proj })
    expect(res.status).toBe(200)
    expect(res.body.engineLink).toMatchObject({ linked: false, reason: 'engine_link_foreign' })
    expect(real(realpathSync(join(engine, 'proj-dev')))).toBe(real(foreign))
  })
})
