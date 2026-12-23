// 发布清单守门（2026-10-26 四模块裁定）：RELEASE-MANIFEST.json 与四模块
// 版本载体逐条对账——版本串必须真实存在于 carrier 文件，漂移即红。
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')
const MANIFEST_PATH = join(ROOT, 'RELEASE-MANIFEST.json')

type ModuleEntry = {
  name: string
  version: string
  versionCarrier: string
  activePatchCount?: number
  buildCommand: string
  artifacts: string
  install: string
  notes?: string
}
type Manifest = {
  schema: number
  product: string
  modules: Record<string, ModuleEntry>
  vendorBaseline: string
}

function loadManifest(): Manifest {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest
}

function runCheck(env: Record<string, string> = {}): { code: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync('node', [join(ROOT, 'scripts/verify-release-manifest.mjs')], {
      env: { ...process.env, ...env },
      encoding: 'utf8',
    })
    return { code: 0, stdout, stderr: '' }
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string }
    return { code: err.status ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' }
  }
}

describe('发布清单结构', () => {
  it('RELEASE-MANIFEST.json 存在且为合法 JSON（schema=1、四模块齐全）', () => {
    const m = loadManifest()
    expect(m.schema).toBe(1)
    expect(m.product).toBe('AIStudio')
    expect(Object.keys(m.modules).sort()).toEqual(['agent-teams', 'cockpit', 'ycode', 'yuan-skill'])
    expect(m.vendorBaseline).toContain('vendor/VENDOR.md')
  })

  it('每模块字段完备：name/version/versionCarrier/buildCommand/artifacts/install', () => {
    const m = loadManifest()
    for (const [key, mod] of Object.entries(m.modules)) {
      for (const field of ['name', 'version', 'versionCarrier', 'buildCommand', 'artifacts', 'install'] as const) {
        expect(mod[field], `${key}.${field} 必填`).toBeTruthy()
      }
    }
  })

  it('驾驶舱模块如实标注推演程序仅仓内（用户裁定 2026-10-26）', () => {
    const notes = loadManifest().modules.cockpit.notes ?? ''
    expect(notes).toContain('simharness')
    expect(notes).toContain('不随安装包')
  })

  it('packaging 节：4+1 源码包形态、依赖源码策略声明 pip/npm 口径', () => {
    const p = loadManifest().packaging
    expect(p?.format).toBe('tar.gz')
    expect(p?.outputDir).toBe('dist/release/')
    expect(p?.fullPackage?.name).toBe('aistudio-full')
    expect(String(p?.depSourcePolicy)).toContain('pip')
    expect(String(p?.depSourcePolicy)).toContain('npm')
    expect(String(p?.fullPackage?.note ?? '')).toContain('pip')
  })

  it('每模块 packageIncludes 非空且路径实在（防清单指向幻影目录）', () => {
    const m = loadManifest()
    for (const [key, mod] of Object.entries(m.modules)) {
      const includes: string[] = mod.packageIncludes ?? []
      expect(includes.length, `${key}.packageIncludes 不得为空`).toBeGreaterThan(0)
      for (const inc of includes) {
        expect(existsSync(join(ROOT, inc)), `${key} include 不存在：${inc}`).toBe(true)
      }
    }
  })
})

describe('版本载体对账（真源在 carrier，清单只抄录）', () => {
  it('cockpit：版本串存在于 RELEASE-NOTES.md 版本节，且大版本对齐 hermes-studio 底座', () => {
    const m = loadManifest()
    const carrier = readFileSync(join(ROOT, m.modules.cockpit.versionCarrier), 'utf8')
    expect(carrier).toContain(m.modules.cockpit.version)
    const vendor = readFileSync(join(ROOT, 'vendor/VENDOR.md'), 'utf8')
    const studio = /hermes-studio \| `[^`]+` \| v?(\d+\.\d+\.\d+)/.exec(vendor)?.[1]
    const hit = /^(v?\d+\.\d+\.\d+)-studio\.([1-9]\d*)$/.exec(m.modules.cockpit.version)
    expect(hit?.[1], 'cockpit 须=完整三位底座-studio.N').toBe(studio)
  })

  it('agent-teams：VERSION 真源首行=清单版本，且完整三位底座对齐 hermes-agent（2026-10-27 裁定＋纠正）', () => {
    const m = loadManifest()
    const first = readFileSync(join(ROOT, m.modules['agent-teams'].versionCarrier), 'utf8')
      .split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))[0]
    expect(first).toBe(m.modules['agent-teams'].version)
    const vendor = readFileSync(join(ROOT, 'vendor/VENDOR.md'), 'utf8')
    const agent = /hermes-agent \| `[^`]+` \| v?(\d+\.\d+\.\d+)/.exec(vendor)?.[1]
    const hit = /^v(\d+\.\d+\.\d+)-team\.([1-9]\d*)$/.exec(m.modules['agent-teams'].version)
    expect(hit?.[1], 'agent-teams 须=完整三位底座-team.N').toBe(agent)
  })

  it('版本漂移负例：篡改 team/VERSION 首行 → release:check 非零（fixture 隔离）', () => {
    const m = loadManifest()
    const tmp = mkdtempSync(join(tmpdir(), 'verchk-'))
    const tampered = join(tmp, 'VERSION')
    writeFileSync(tampered, 'v9.9.9\n', 'utf8')
    const r = runCheck({ AIStudio_TestCarrierOverride: JSON.stringify({ [m.modules['agent-teams'].versionCarrier]: tampered }) })
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toContain('agent-teams')
  })

  it('K4：机器载体 team/version.json 与 VERSION/清单/VENDOR.md 三方一致', () => {
    const m = loadManifest()
    const carrier = m.modules['agent-teams'].machineCarrier
    expect(carrier, 'agent-teams 须声明 machineCarrier').toBe('team/version.json')
    const j = JSON.parse(readFileSync(join(ROOT, carrier), 'utf8'))
    expect(j.version).toBe(m.modules['agent-teams'].version)
    expect(`${j.base}-${j.extension}.${j.extN}`).toBe(m.modules['agent-teams'].version.replace(/^v/, ''))
  })

  it('K4 负例：篡改机器载体 version → release:check 非零（fixture 隔离）', () => {
    const m = loadManifest()
    const carrier = m.modules['agent-teams'].machineCarrier
    const tmp = mkdtempSync(join(tmpdir(), 'verchk-k4-'))
    const tampered = join(tmp, 'version.json')
    writeFileSync(tampered, JSON.stringify({ version: 'v9.9.9-team.9', base: '9.9.9', extension: 'team', extN: 9 }), 'utf8')
    const r = runCheck({ AIStudio_TestCarrierOverride: JSON.stringify({ [carrier]: tampered }) })
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toContain('agent-teams')
  })

  it('ycode：底座版本=vendor/zcode/package.json 的 version 字段（JSON 真源）', () => {
    const m = loadManifest()
    expect(m.modules.ycode.carrierFormat).toBe('json:version')
    const pkg = JSON.parse(readFileSync(join(ROOT, m.modules.ycode.versionCarrier), 'utf8')) as { version: string }
    expect(pkg.version).toBe(m.modules.ycode.version)
  })

  it('ycode：基线 commit 在 series、VENDOR.md 与清单三方一致，活跃补丁数与 series 一致', () => {
    const m = loadManifest()
    const series = readFileSync(join(ROOT, 'zcode-patches/series'), 'utf8')
    const vendor = readFileSync(join(ROOT, 'vendor/VENDOR.md'), 'utf8')
    const vendorCommit = /\| zcode \| `([0-9a-f]+)`/.exec(vendor)?.[1]
    const seriesCommit = /# 基线: [^@\n]+@ ([0-9a-f]+)/.exec(series)?.[1]
    // Regression: ISSUE-002 — 三处基线各自更新导致发布清单反查旧源码
    // Found by /qa on 2026-11-22
    // Report: .gstack/qa-reports/run-20261122T133641Z/qa-report-aistudio-2026-11-22.md
    expect(vendorCommit, 'VENDOR.md 必须声明 zcode 钉版 commit').toBeTruthy()
    expect(m.modules.ycode.baselineCommit, '清单不得指向旧基线').toBe(vendorCommit)
    expect(seriesCommit, 'series 头不得指向旧基线').toBe(vendorCommit)
    const declared = Number(m.modules.ycode.activePatchCount ?? 0)
    const active = series.split('\n').filter(l => /^\d{3}-/.test(l.trim())).length
    expect(declared, '清单声明的活跃补丁数须等于 series 实际数').toBe(active)
  })

  it('yuan-skill：首条 semver 与 CHANGELOG.md 一致', () => {
    const m = loadManifest()
    const changelog = readFileSync(join(ROOT, m.modules['yuan-skill'].versionCarrier), 'utf8')
    expect(changelog).toContain(`[${m.modules['yuan-skill'].version}]`)
  })
})

describe('release:check 门禁（fail-fast）', () => {
  it('真实仓态全绿（exit 0）', () => {
    const r = runCheck()
    expect(r.stdout).toContain('release:check')
    expect(r.code).toBe(0)
  })

  it('篡改任一载体版本行 → 非零退出（防漂移负例，fixture 隔离不碰真文件）', () => {
    const m = loadManifest()
    const tmp = mkdtempSync(join(tmpdir(), 'relcheck-'))
    const carrierPath = join(ROOT, m.modules['yuan-skill'].versionCarrier)
    const orig = readFileSync(carrierPath, 'utf8')
    try {
      writeFileSync(join(tmp, 'tampered'), orig.replace(`[${m.modules['yuan-skill'].version}]`, '[v0.0.0]'), 'utf8')
      const r = runCheck({ AIStudio_TestCarrierOverride: JSON.stringify({ [m.modules['yuan-skill'].versionCarrier]: join(tmp, 'tampered') }) })
      expect(r.code).not.toBe(0)
      expect(r.stdout + r.stderr).toContain('yuan-skill')
    } finally {
      if (existsSync(carrierPath)) writeFileSync(carrierPath, orig, 'utf8')
    }
  })

  it('buildCommand 引用的脚本存在（不执行构建，只验在位）', () => {
    const m = loadManifest()
    for (const mod of Object.values(m.modules)) {
      const script = /node (scripts\/\S+|[\w./-]+\.mjs)/.exec(mod.buildCommand)?.[1]
      if (script && !script.startsWith('vendor/')) {
        expect(existsSync(join(ROOT, script)), `${script} 应存在`).toBe(true)
      }
    }
  })

  it.skipIf(!existsSync(join(ROOT, '.git')))('四模块 packageIncludes 均能被 git archive 按 pathspec 取到跟踪文件（空集=红；源码包解包树无 .git 自动跳过）', () => {
    const m = loadManifest()
    for (const [key, mod] of Object.entries(m.modules)) {
      const args = ['archive', '--format=tar', '--output=/dev/null', 'HEAD', '--', ...(mod.packageIncludes ?? [])]
      expect(() => execFileSync('git', args, { cwd: ROOT }), `${key} pathspec 应命中跟踪文件`).not.toThrow()
    }
  })
})

describe('releaseBatches 身份绑定（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 8）', () => {
  // 清单条目只认四件事：id 与 tag 相同；id 去掉 v 等于登记提交里 package.json 的版本；
  // treeHash 等于登记提交的树；也等于标签所指提交的树。探针实证：此前只查字段在不在，
  // v1.0.30 条目登记着 v1.0.29 的提交与树，校验照样打印「四模块对账全绿」。
  type Batch = Record<string, string>
  const realBatches = (): Batch[] => (loadManifest() as unknown as { releaseBatches: Batch[] }).releaseBatches

  function runWithLastBatch(patch: Partial<Batch>): { code: number; stderr: string } {
    const m = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as { releaseBatches: Batch[] }
    expect(m.releaseBatches.length).toBeGreaterThan(1)
    Object.assign(m.releaseBatches[m.releaseBatches.length - 1], patch)
    const dir = mkdtempSync(join(tmpdir(), 'release-manifest-'))
    const fixture = join(dir, 'RELEASE-MANIFEST.json')
    writeFileSync(fixture, JSON.stringify(m), 'utf8')
    const out = runCheck({ AIStudio_TestCarrierOverride: JSON.stringify({ 'RELEASE-MANIFEST.json': fixture }) })
    rmSync(dir, { recursive: true, force: true })
    return out
  }

  it('真实清单：末两条版本号递增，v1.0.29 与 v1.0.30 各占一条（当前错绑形态已纠正）', () => {
    const ids = realBatches().map((b) => b.id)
    expect(ids).toContain('v1.0.29-overlay')
    expect(ids).toContain('v1.0.30-overlay')
    expect(new Set(ids).size).toBe(ids.length)
    for (const b of realBatches()) expect(b.tag, `${b.id} 的 tag 须与 id 相同`).toBe(b.id)
  })

  it('正例：清单原样经覆盖钩子送入 → exit 0', () => {
    const out = runWithLastBatch({})
    expect(out.code, out.stderr).toBe(0)
  })

  it('错绑版本：末条换成上一条的提交与树 → 非零并点名版本不符', () => {
    const [prev] = realBatches().slice(-2)
    const out = runWithLastBatch({ commit: prev.commit, treeHash: prev.treeHash })
    expect(out.code).not.toBe(0)
    expect(out.stderr).toContain('版本')
  })

  it('错树：提交对、树用上一条的 → 非零并点名树不符', () => {
    const [prev] = realBatches().slice(-2)
    const out = runWithLastBatch({ treeHash: prev.treeHash })
    expect(out.code).not.toBe(0)
    expect(out.stderr).toContain('树')
  })

  it('id 与 tag 不一致 → 非零并点名', () => {
    const out = runWithLastBatch({ id: 'v9.9.9-overlay' })
    expect(out.code).not.toBe(0)
    expect(out.stderr).toContain('id 与 tag 不一致')
  })

  it('标签指向别的提交（树不同）→ 非零并点名标签', () => {
    const [prev] = realBatches().slice(-2)
    const out = runWithLastBatch({ tag: prev.tag })
    expect(out.code).not.toBe(0)
    expect(out.stderr).toContain('标签')
  })

  it('登记的提交不在本仓历史 → 非零', () => {
    const out = runWithLastBatch({ commit: '0123456789abcdef0123456789abcdef01234567' })
    expect(out.code).not.toBe(0)
    expect(out.stderr).toContain('不在本仓历史')
  })
})

describe('批次 ↔ 发布说明版本节、团队包提交号（规格 2026-12-23-full-retro-guards-isolation 变更 7，吸收总账 P263）', () => {
  type Batch = Record<string, string>
  const batchIds = (): string[] => (loadManifest() as unknown as { releaseBatches: Batch[] }).releaseBatches.map((b) => b.id)

  /** 把发布说明改写后经覆盖钩子送入（真文件不动）。 */
  function runWithNotes(rewrite: (notes: string) => string): { code: number; stderr: string } {
    const dir = mkdtempSync(join(tmpdir(), 'release-notes-'))
    const fixture = join(dir, 'RELEASE-NOTES.md')
    writeFileSync(fixture, rewrite(readFileSync(join(ROOT, 'RELEASE-NOTES.md'), 'utf8')), 'utf8')
    const out = runCheck({ AIStudio_TestCarrierOverride: JSON.stringify({ 'RELEASE-NOTES.md': fixture }) })
    rmSync(dir, { recursive: true, force: true })
    return out
  }

  /** 把某批次的一级版本节标题降成普通文字（内容保留，只是不再是「# <id>」）。 */
  const demote = (notes: string, id: string) => notes.replace(new RegExp(`^# ${id.replace(/\./g, '\\.')}(?=[（(\\s])`, 'm'), `（已归档）${id}`)

  it('正例：发布说明原样经覆盖钩子送入 → exit 0', () => {
    const out = runWithNotes((notes) => `${notes}\n`)
    expect(out.code, out.stderr).toBe(0)
  })

  it('删掉起点那一版（v1.0.18）的版本节 → 非零并点名；起点写死，不随删除后移', () => {
    const notes = readFileSync(join(ROOT, 'RELEASE-NOTES.md'), 'utf8')
    expect(notes, '真实发布说明里 v1.0.18 应有一级版本节').toMatch(/^# v1\.0\.18-overlay/m)
    const out = runWithNotes((text) => demote(text, 'v1.0.18-overlay'))
    expect(out.code).not.toBe(0)
    expect(out.stderr).toContain('缺一级版本节：v1.0.18-overlay')
  })

  it('删掉中间一版的版本节 → 非零并点名该批次', () => {
    const out = runWithNotes((text) => demote(text, 'v1.0.30-overlay'))
    expect(out.code).not.toBe(0)
    expect(out.stderr).toContain('缺一级版本节：v1.0.30-overlay')
  })

  it('发布说明多出一个未登记批次的一级版本节 → 非零并点名', () => {
    const out = runWithNotes((text) => `# v1.0.99-overlay（伪造）\n\n正文。\n\n${text}`)
    expect(out.code).not.toBe(0)
    expect(out.stderr).toContain('一级版本节不是已登记批次：v1.0.99-overlay')
  })

  it('起点之前的批次（v1.0.17 及更早）不要求独立版本节：真实清单里确有无版本节的早期批次且校验仍绿', () => {
    const notes = readFileSync(join(ROOT, 'RELEASE-NOTES.md'), 'utf8')
    const sectioned = new Set([...notes.matchAll(/^# (v\d+\.\d+\.\d+-overlay)\b/gm)].map((m) => m[1]))
    const early = batchIds().filter((id) => !sectioned.has(id))
    expect(early.length, '真实清单应有若干起点之前、没有独立版本节的批次').toBeGreaterThan(0)
    expect(early.every((id) => /^v1\.0\.(?:[0-9]|1[0-7])-overlay$/.test(id)), '没有版本节的只应是 v1.0.17 及更早').toBe(true)
  })

  it('团队包机器载体的 upstreamCommit ≠ VENDOR.md 的 hermes-agent 提交 → 非零并点名（真实历史值：停在上一底座的 364f6582025）', () => {
    const m = loadManifest() as unknown as { modules: Record<string, { machineCarrier?: string }> }
    const carrier = m.modules['agent-teams'].machineCarrier
    expect(carrier).toBe('team/version.json')
    const dir = mkdtempSync(join(tmpdir(), 'team-version-'))
    const fixture = join(dir, 'version.json')
    const machine = JSON.parse(readFileSync(join(ROOT, carrier!), 'utf8')) as { upstreamCommit: string }
    expect(machine.upstreamCommit, '真实机器载体应带 upstreamCommit').toBeTruthy()
    expect(machine.upstreamCommit).not.toBe('364f6582025')
    writeFileSync(fixture, JSON.stringify({ ...machine, upstreamCommit: '364f6582025' }), 'utf8')
    const out = runCheck({ AIStudio_TestCarrierOverride: JSON.stringify({ [carrier!]: fixture }) })
    rmSync(dir, { recursive: true, force: true })
    expect(out.code).not.toBe(0)
    expect(out.stderr).toContain('upstreamCommit=364f6582025')
  })

  it('团队包机器载体的 upstreamCommit 被删掉或为空 → 非零并点名缺失（空串是任何提交号的前缀，不单独拦会全绿）', () => {
    const m = loadManifest() as unknown as { modules: Record<string, { machineCarrier?: string }> }
    const carrier = m.modules['agent-teams'].machineCarrier
    const dir = mkdtempSync(join(tmpdir(), 'team-version-'))
    try {
      const real = JSON.parse(readFileSync(join(ROOT, carrier!), 'utf8')) as { upstreamCommit: string }
      const { upstreamCommit: _drop, ...rest } = real
      for (const [label, value] of [['字段缺席', rest], ['字段为空', { ...rest, upstreamCommit: '' }]] as const) {
        const fixture = join(dir, `version-${label === '字段缺席' ? 'absent' : 'empty'}.json`)
        writeFileSync(fixture, JSON.stringify(value), 'utf8')
        const out = runCheck({ AIStudio_TestCarrierOverride: JSON.stringify({ [carrier!]: fixture }) })
        expect(out.code, label).not.toBe(0)
        expect(out.stderr, label).toContain('upstreamCommit=缺失')
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('浅克隆 fail-closed（规格 2026-12-10-retro-batch3-release-governance 变更 2）', () => {
  // 批一 D6 当时浅克隆只警告——绑定核验整体跳过的发布核对是假绿通道。默认改为非零退出，
  // 逃生门 AISTUDIO_RELEASE_CHECK_ALLOW_INCOMPLETE_GIT=1 接回批一口径（警告＋未核验标注）。
  function shallowCheck(extraEnv: Record<string, string> = {}): { code: number; stderr: string } {
    const origin = mkdtempSync(join(tmpdir(), 'relshallow-origin-'))
    const clone = mkdtempSync(join(tmpdir(), 'relshallow-clone-'))
    const git = (dir: string, args: string[]) =>
      spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
    try {
      rmSync(clone, { recursive: true, force: true })
      writeFileSync(join(origin, 'RELEASE-MANIFEST.json'), readFileSync(MANIFEST_PATH, 'utf8'))
      git(origin, ['init', '-q'])
      git(origin, ['config', 'user.email', 'fx@example.invalid'])
      git(origin, ['config', 'user.name', 'fx'])
      git(origin, ['add', '-A'])
      git(origin, ['commit', '-q', '-m', 'manifest'])
      const cl = spawnSync('git', ['clone', '-q', '--depth', '1', 'file://' + origin, clone], { encoding: 'utf8' })
      if (cl.status !== 0) throw new Error('浅克隆失败: ' + cl.stderr)
      // 校验器在绑定段之前就读一批载体文件，缺一个就提前 throw——夹具照真实仓补齐
      for (const rel of ['vendor/VENDOR.md', 'zcode-patches/series', 'patches/series', 'runtime-manifest.json',
        'package.json', 'package-lock.json', 'team/VERSION', 'team/version.json', 'RELEASE-NOTES.md',
        'skills/swarm-yuan/CHANGELOG.md']) {
        const dst = join(clone, rel)
        mkdirSync(join(dst, '..'), { recursive: true })
        writeFileSync(dst, readFileSync(join(ROOT, rel), 'utf8'))
      }
      mkdirSync(join(clone, 'scripts'), { recursive: true })
      writeFileSync(join(clone, 'scripts', 'verify-release-manifest.mjs'), readFileSync(join(ROOT, 'scripts/verify-release-manifest.mjs'), 'utf8'))
      const carriers: Record<string, string> = {}
      for (const m of Object.values(loadManifest().modules)) carriers[m.versionCarrier] = join(ROOT, m.versionCarrier)
      carriers['RELEASE-MANIFEST.json'] = join(clone, 'RELEASE-MANIFEST.json')
      let code = 0
      let stderr = ''
      try {
        execFileSync('node', [join(clone, 'scripts', 'verify-release-manifest.mjs')], {
          env: { ...process.env, ...extraEnv, AIStudio_TestCarrierOverride: JSON.stringify(carriers) },
          encoding: 'utf8',
        })
      } catch (e) {
        const err = e as { status?: number; stderr?: string }
        code = err.status ?? 1
        stderr = err.stderr ?? ''
      }
      return { code, stderr }
    } finally {
      rmSync(origin, { recursive: true, force: true })
      rmSync(clone, { recursive: true, force: true })
    }
  }

  it('浅克隆默认 fail-closed：绑定核验被跳过即非零并给原因', () => {
    const r = shallowCheck()
    expect(r.code).not.toBe(0)
    expect(r.stderr).toContain('无法核验发布批次的提交与标签绑定')
    expect(r.stderr).toContain('浅克隆')
  })

  it('逃生门显式接回批一口径：警告＋未核验标注，不再非零拦绑定', () => {
    const r = shallowCheck({ AISTUDIO_RELEASE_CHECK_ALLOW_INCOMPLETE_GIT: '1' })
    expect(r.stderr).toContain('显式逃生门')
    expect(r.stderr).not.toContain('无法核验发布批次的提交与标签绑定')
  })
})
