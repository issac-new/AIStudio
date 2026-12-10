// 发布清单守门（2026-10-26 四模块裁定）：RELEASE-MANIFEST.json 与四模块
// 版本载体逐条对账——版本串必须真实存在于 carrier 文件，漂移即红。
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
