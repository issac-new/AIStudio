/**
 * 技能生成器端点 + Skill 三段安全治理扫描面（skillgov）。
 *
 * 生成器：GET /generator/status 在位探测；POST /generator/run 执行生成（bounded：
 * 绝对路径、档案白名单、超时 300s、输出截断），产物落 targetDir——生成成功后
 * 即时跑注册扫描（三段治理第一段，落在 overlay 自有的生成通路上），scan 块随响应。
 *
 * 扫描面（2026-10-13 挂账清偿轮，机制=方案 §2.6.3 边界内「Skill 三段治理」overlay 侧）：
 *   POST /api/skillgov/scan        立即扫描（roots 可选；缺省=hermes 全部装载面）
 *   GET  /api/skillgov/scan/latest 最近一次扫描结果（账本末行）
 * 生成器路径：env SKILLGEN_PATH 覆盖 → ~/.cc-switch/skills/swarm-yuan/scripts/generate-skill.sh。
 * fail-soft：生成器不在位时 status.available=false，run 返回 409 语义（ok:false）。
 */
import Router from '@koa/router'
import { execFile } from 'node:child_process'
import {
  existsSync, lstatSync, mkdirSync, readlinkSync, realpathSync, statSync, symlinkSync, unlinkSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { latestSkillScan, runSkillScan, scanSkillDir } from './skill-scan'
import { fail } from '../lib/http'
import { attributeSkillFailure, type SkillFailureSignal } from './skill-failure-attribution'

const router = new Router({ prefix: '/api/skillgov' })

/** 项目技能名约定：`<项目目录名>-dev`，字符集归一到 [A-Za-z0-9._-]。
 *  与 worker-coder SOUL 的生成命令保持同一规则，避免两处各起一套名字。 */
export function deriveProjectSkillName(projectDir: string): string {
  const base = basename(resolve(projectDir))
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, 60)
  return `${base || 'project'}-dev`
}

/** 项目技能默认落点：项目内 `.claude/skills/<name>`（swarm-yuan 默认根，也是既有布局）。 */
export function defaultSkillTargetDir(projectDir: string, name: string): string {
  return resolve(projectDir, '.claude', 'skills', name)
}

const isInside = (child: string, parent: string): boolean =>
  child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep)
const realOrSelf = (p: string): string => {
  try { return realpathSync(p) } catch { return resolve(p) }
}

function findRepoRoot(): string | null {
  let dir = process.cwd()
  for (;;) {
    if (existsSync(join(dir, 'vendor', 'VENDOR.md'))) return dir
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/** 生成器不得写入的根（真实路径）。生成器会往项目目录与技能目录写整套文件，落进这些根
 *  等于借生成通道改写认证宿主、各档位或用户级技能面（规格 2026-12-09 批一变更 3）：
 *  宿主安装树与档位、三个用户级技能根、本仓钉版基线 vendor/。找不到仓根时不含 vendor（如实少一项）。 */
export function protectedRoots(): string[] {
  const roots = ['.hermes', '.zcode', '.agents', '.claude'].map((d) => resolve(homedir(), d))
  const hermesHome = process.env.HERMES_HOME?.trim()
  if (hermesHome) roots.push(resolve(hermesHome.replace(/^~/, homedir())))
  const repo = findRepoRoot()
  if (repo) roots.push(resolve(repo, 'vendor'))
  return [...new Set(roots.map(realOrSelf))]
}

/** 可选的允许名单（冒号分隔）：设置后项目目录还必须落在其一之内。 */
function allowedRoots(): string[] {
  return (process.env.SKILLGOV_PROJECT_ROOTS ?? '').split(':').map((s) => s.trim()).filter(Boolean).map(realOrSelf)
}

export type DirBoundary =
  | { ok: true; real: string }
  | { ok: false; reason: 'not_found' | 'protected_root' | 'too_broad' | 'outside_allowed_roots'; detail: string }
/** 判据拒绝的统一形状；调用方按 `ok` 收窄后读 reason/detail。 */
const refused = (reason: 'not_found' | 'protected_root' | 'too_broad' | 'outside_allowed_roots', detail: string): DirBoundary =>
  ({ ok: false, reason, detail })

/** 项目目录判据：解析真实路径（符号链接指向哪里就按哪里算），不在受保护根之内、
 *  也不是受保护根的上级（家目录、根分区这类范围过宽的目录同样拒绝），配置允许名单时还须落在名单内。 */
export function resolveProjectDir(input: string, roots: string[] = protectedRoots()): DirBoundary {
  let real: string
  try {
    real = realpathSync(input)
    if (!statSync(real).isDirectory()) return refused('not_found', `projectDir 不是目录：${input}`)
  } catch {
    return refused('not_found', `projectDir 不存在或不可解析：${input}`)
  }
  const hit = roots.find((root) => isInside(real, root))
  if (hit) return refused('protected_root', `projectDir（真实路径 ${real}）落在受保护根 ${hit} 之内`)
  const broad = roots.find((root) => isInside(root, real))
  if (broad) return refused('too_broad', `projectDir（真实路径 ${real}）包含受保护根 ${broad}，范围过宽`)
  const allowed = allowedRoots()
  if (allowed.length > 0 && !allowed.some((root) => isInside(real, root))) {
    return refused('outside_allowed_roots', `projectDir（真实路径 ${real}）不在 SKILLGOV_PROJECT_ROOTS 允许的目录之内`)
  }
  return { ok: true, real }
}

/** 显式指定的技能落点判据：父目录须存在且解析后不在受保护根之内。 */
export function resolveSkillTarget(targetDir: string, roots: string[] = protectedRoots()): DirBoundary {
  const parent = dirname(resolve(targetDir))
  let realParent: string
  try {
    realParent = realpathSync(parent)
    if (!statSync(realParent).isDirectory()) throw new Error('not a directory')
  } catch {
    return refused('not_found', `targetDir 的父目录不存在或不可解析：${parent}`)
  }
  const real = resolve(realParent, basename(resolve(targetDir)))
  const hit = roots.find((root) => isInside(real, root))
  if (hit) return refused('protected_root', `targetDir（真实路径 ${real}）落在受保护根 ${hit} 之内`)
  return { ok: true, real }
}

/** 把项目技能挂进 Ycode 用户级技能根（`~/.zcode/skills`）。
 *  Ycode 扫 `.zcode/skills` 而非 `.claude/skills`；用软链保持单一产物，
 *  与既有 `aistudio-dev` 布局一致。fail-soft：链接失败不遮蔽生成成功。 */
export function linkEngineSkill(
  targetDir: string,
  name: string,
  engineRoot: string = process.env.SKILLGOV_ENGINE_ROOT?.trim() || resolve(homedir(), '.zcode', 'skills'),
  projectDir?: string,
): { linked: boolean; link: string; reason?: string; detail?: string } {
  const link = resolve(engineRoot, name)
  try {
    mkdirSync(engineRoot, { recursive: true })
    try {
      const st = lstatSync(link)
      if (!st.isSymbolicLink()) return { linked: false, link, reason: 'target_exists_not_symlink' }
      if (readlinkSync(link) === targetDir) return { linked: true, link }
      // 同名链接已指向别的项目：不改指。改指等于让那个项目刚生成的技能从引擎里消失（跨项目串位）。
      const current = realOrSelf(resolve(dirname(link), readlinkSync(link)))
      if (projectDir && !isInside(current, realOrSelf(projectDir))) {
        return { linked: false, link, reason: 'engine_link_foreign', detail: current }
      }
      unlinkSync(link)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return { linked: false, link, reason: (err as Error).message }
    }
    symlinkSync(targetDir, link, 'dir')
    return { linked: true, link }
  } catch (err) {
    return { linked: false, link, reason: (err as Error).message }
  }
}

// ---------- 技能失败三分归因（2026-11-20 综述吸收轮 C） ----------
// 综述 Figure 8：选错技能→改路由；照做跳步→改 Harness 完成检查；流程缺步→修
// Skill 本体。纯函数诊断，只出建议不改行为；信号不足一律 unknown 不猜。
router.post('/failure-attribution', (ctx) => {
  const body = (ctx.request.body ?? {}) as Partial<SkillFailureSignal>
  const signal: SkillFailureSignal = {
    skillInvoked: typeof body.skillInvoked === 'string' ? body.skillInvoked : body.skillInvoked === null ? null : undefined,
    skillsAvailable: typeof body.skillsAvailable === 'number' ? body.skillsAvailable : null,
    stepsDeclared: typeof body.stepsDeclared === 'number' ? body.stepsDeclared : null,
    stepsCompleted: typeof body.stepsCompleted === 'number' ? body.stepsCompleted : null,
    failureSignature: typeof body.failureSignature === 'string' ? body.failureSignature.slice(0, 200) : '',
  }
  ctx.body = { ok: true, signal, verdict: attributeSkillFailure(signal) }
})

// ---------- 三段治理 · 第一段：注册扫描 ----------

router.post('/scan', async (ctx) => {
  const body = (ctx.request.body ?? {}) as { roots?: string[] }
  const roots = Array.isArray(body.roots) ? body.roots.filter((r) => typeof r === 'string' && r.startsWith('/')).slice(0, 16) : undefined
  const summary = runSkillScan(roots)
  ctx.body = {
    ok: true,
    scanned: summary.scanned,
    byVerdict: summary.byVerdict,
    roots: summary.roots,
    // 明细压缩面（全量在账本；dangerous 优先）
    results: summary.results
      .slice()
      .sort((a, b) => (a.verdict === 'dangerous' ? -1 : b.verdict === 'dangerous' ? 1 : 0))
      .slice(0, 64)
      .map((r) => ({ name: r.name, dir: r.dir, verdict: r.verdict, findingsCount: r.findings.length, findings: r.findings.slice(0, 8) })),
  }
})

router.get('/scan/latest', async (ctx) => {
  let latest: ReturnType<typeof latestSkillScan> = null
  try {
    latest = latestSkillScan()
  } catch {
    latest = null
  }
  if (!latest) {
    ctx.body = { ok: true, scanned: 0, hint: '尚无扫描记录——POST /api/skillgov/scan 发起' }
    return
  }
  ctx.body = {
    ok: true,
    scannedAt: latest.scannedAt,
    scanned: latest.scanned,
    byVerdict: latest.byVerdict,
    results: latest.results.map((r) => ({ name: r.name, dir: r.dir, verdict: r.verdict, findingsCount: r.findings.length })),
  }
})

export function generatorPath(): string {
  const env = process.env.SKILLGEN_PATH?.trim()
  if (env) return resolve(env.replace(/^~/, homedir()))
  return resolve(homedir(), '.cc-switch', 'skills', 'swarm-yuan', 'scripts', 'generate-skill.sh')
}

router.get('/generator/status', async (ctx) => {
  const p = generatorPath()
  let available = false
  try {
    const st = statSync(p)
    available = st.isFile()
  } catch { available = false }
  ctx.body = {
    ok: true,
    generator: { path: p, available, usage: available ? `bash ${p} --profile <lite|standard|compliance> [skill-name] <project-dir> [target-dir]（name 缺省=<项目目录名>-dev；target 缺省=<项目>/.claude/skills/<name>，并软链到 ~/.zcode/skills/<name> 供 Ycode 装载）` : null },
  }
})

router.post('/generator/run', async (ctx) => {
  const body = (ctx.request.body ?? {}) as { profile?: string; name?: string; projectDir?: string; targetDir?: string }
  const { profile, name, projectDir, targetDir } = body
  if (profile !== 'lite' && profile !== 'standard' && profile !== 'compliance') {
    fail(ctx, 400, 'profile 必填（lite|standard|compliance）', { extra: { detail: 'profile 必填（lite|standard|compliance）' } })
    return
  }
  if (!projectDir || !projectDir.startsWith('/') || projectDir === '/') {
    fail(ctx, 400, 'projectDir 必填（绝对路径，禁根目录）', { extra: { detail: 'projectDir 必填（绝对路径，禁根目录）' } })
    return
  }
  // 目录判据先于一切探测与执行：符号链接按真实路径算，落在宿主安装树、用户级技能根或本仓基线内一律拒绝。
  const project = resolveProjectDir(projectDir)
  if (!project.ok) {
    fail(ctx, 400, project.detail, { extra: { reason: project.reason, detail: project.detail } })
    return
  }
  const requested = typeof name === 'string' ? name.trim() : ''
  const skillName = requested || deriveProjectSkillName(projectDir)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(skillName)) {
    fail(ctx, 400, 'name 不合法（字母数字开头，≤64 字符，限 [A-Za-z0-9._-]）', { extra: { detail: 'name 不合法（字母数字开头，≤64 字符，限 [A-Za-z0-9._-]）' } })
    return
  }
  const gen = generatorPath()
  if (!existsSync(gen)) {
    fail(ctx, 409, `生成器不在位（${gen}）——安装 swarm-yuan 或设 SKILLGEN_PATH`, { code: 'generator_unavailable', extra: { reason: 'generator_unavailable', detail: `生成器不在位（${gen}）——安装 swarm-yuan 或设 SKILLGEN_PATH` } })
    return
  }
  let out: string
  if (targetDir && targetDir.startsWith('/')) {
    const target = resolveSkillTarget(targetDir)
    if (!target.ok) {
      fail(ctx, 400, target.detail, { extra: { reason: target.reason, detail: target.detail } })
      return
    }
    out = target.real
  } else {
    out = defaultSkillTargetDir(project.real, skillName)
  }
  // 生成器的第 3 个位置参数是「技能根」，它自己再拼技能名；此前把技能目录传了进去，产物多嵌一层
  // （<落点>/<技能名>/<技能名>/SKILL.md，扫描与引擎链接都对着没有 SKILL.md 的外层目录）。
  try {
    const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>((resolveP, rejectP) => {
      execFile('bash', [gen, '--profile', profile, skillName, project.real, dirname(out)], { timeout: 300_000, maxBuffer: 4 * 1024 * 1024 }, (err, so, se) => {
        if (err) rejectP(err)
        else resolveP({ stdout: String(so), stderr: String(se) })
      })
    })
    // 退出 0 不等于产物在位：按落点约定核对 SKILL.md，不在就如实报失败（此前照常回 ok:true）。
    if (!existsSync(join(out, 'SKILL.md'))) {
      fail(ctx, 502, `生成器退出 0 但 ${join(out, 'SKILL.md')} 不在位——核对生成器输出与落点约定（第 3 个参数是技能根）`, {
        code: 'generator_output_missing',
        extra: {
          reason: 'generator_output_missing',
          detail: `生成器退出 0 但 ${join(out, 'SKILL.md')} 不在位——核对生成器输出与落点约定（第 3 个参数是技能根）`,
          output: `${stdout}\n${stderr}`.slice(-4000),
        },
      })
      return
    }
    // 三段治理第一段：生成即扫描（overlay 自有生成通路上的注册扫描锚点）。
    // 生成已成功——扫描结论随响应呈现（dangerous 不撤回产物，处置权在人）。
    let scan: ReturnType<typeof scanSkillDir> | undefined
    try {
      scan = scanSkillDir(out)
    } catch { /* 扫描失败不遮蔽生成成功 */ }
    // 产物在 .claude/skills；Ycode 扫 ~/.zcode/skills——软链一次，保持单一产物。
    const engineLink = linkEngineSkill(out, skillName, undefined, project.real)
    // 旧版把技能目录当技能根传给生成器，留下的嵌套产物不自动删除，只如实提示。
    const legacyNested = existsSync(join(out, skillName, 'SKILL.md')) ? join(out, skillName) : undefined
    ctx.body = {
      ok: true,
      name: skillName,
      targetDir: out,
      engineLink,
      ...(legacyNested ? { legacyNestedDir: legacyNested } : {}),
      output: `${stdout}\n${stderr}`.slice(-4000),
      ...(scan ? {
        scan: {
          verdict: scan.verdict,
          findingsCount: scan.findings.length,
          findings: scan.findings.slice(0, 8),
        },
        ...(scan.verdict === 'dangerous' ? { warning: `注册扫描判定 dangerous（${scan.findings.filter((f) => f.severity === 'high').length} 项高危）——处置后再入装载面` } : {}),
      } : {}),
    }
  } catch (err) {
    fail(ctx, 500, '生成器非零退出或无法执行', {
      extra: { reason: 'generator_failed', detail: (err instanceof Error ? err.message : String(err)).slice(0, 500) },
    })
  }
})

export const generatorRoutes = router
export default router
