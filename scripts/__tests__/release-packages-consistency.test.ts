// scripts/__tests__/release-packages-consistency.test.ts
// 批三变更 1（规格 2026-12-10-retro-batch3-release-governance）：打包树=被验收树一致性闸。
// git archive HEAD 只取提交树而门跑在工作树上——工作树有非 vendor 改动时两棵树不同
// （v1.0.29 三点分裂先例）。夹具=一次性 git 仓：脚本复制进 <fx>/scripts/ 使 ROOT 指向夹具，
// 断言两道拒绝（脏树、回执不可用）在 release:gate 之前生效（夹具里 gate 脚本缺席，
// 一致性闸通过后只会死在 gate 上——用这一点证明闸真的放行了干净形态）。
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../..')
const SCRIPT = join(ROOT, 'scripts/make-release-packages.mjs')

interface Fx { dir: string; run: (args?: string[]) => { code: number; out: string } }

function makeFx(): Fx {
  const dir = mkdtempSync(join(tmpdir(), 'relcons-'))
  const git = (args: string[]) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
  mkdirSync(join(dir, 'scripts'), { recursive: true })
  writeFileSync(join(dir, 'scripts', 'make-release-packages.mjs'), readFileSync(SCRIPT, 'utf8'))
  writeFileSync(join(dir, 'tracked.txt'), 'v1\n')
  writeFileSync(join(dir, '.gitignore'), '.qgate/release-gate.json\n')
  git(['init', '-q'])
  git(['config', 'user.email', 'fx@example.invalid'])
  git(['config', 'user.name', 'fx'])
  git(['add', '-A'])
  git(['commit', '-q', '-m', 'init'])
  const run = (args: string[] = []): { code: number; out: string } => {
    const r = spawnSync('node', [join(dir, 'scripts', 'make-release-packages.mjs'), ...args], {
      cwd: dir, encoding: 'utf8', timeout: 60_000,
    })
    return { code: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` }
  }
  return { dir, run }
}

function writeReceipt(fx: Fx, patch: Record<string, unknown>): void {
  // 夹具默认把回执建模成被忽略的运行态文件：先提交全部受跟踪文件得到 HEAD₁，再把 commit=HEAD₁ 的
  // 回执写进被忽略路径，提交树干净。生产里回执自 a156ed391 起是入库文件（在忽略清单里但受跟踪），
  // 那种形态由「入库的回执被准出链改写」一态单独建模（规格 2026-12-12-release-packages-receipt-exempt）。
  mkdirSync(join(fx.dir, '.qgate'), { recursive: true })
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: fx.dir, encoding: 'utf8' }).stdout?.trim() ?? ''
  writeFileSync(join(fx.dir, '.qgate', 'release-gate.json'), JSON.stringify({
    status: 'complete', commit: head, gatePool: ['engineering.basic-check'], ...patch,
  }))
}

describe('打包前一致性闸（变更 1）', () => {
  it('脏树（非 vendor 改动未提交）→ 拒绝打包且不进 gate', () => {
    const fx = makeFx()
    try {
      writeFileSync(join(fx.dir, 'tracked.txt'), 'v2-uncommitted\n')
      const r = fx.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('工作树存在未提交改动')
      expect(r.out).not.toContain('release:gate 未通过')
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('vendor 侧改动豁免：只有 vendor 路径脏时不被一致性闸拦（走到 gate 才失败）', () => {
    const fx = makeFx()
    try {
      mkdirSync(join(fx.dir, 'vendor', 'x'), { recursive: true })
      writeFileSync(join(fx.dir, 'vendor', 'x', 'dirty.txt'), 'injected-state\n')
      const r = fx.run()
      expect(r.out).not.toContain('工作树存在未提交改动')
      expect(r.out).toContain('release:gate') // 夹具里 gate 链不可用，但一致性闸已放行
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('入库的回执被准出链改写（带当前提交号、未提交）→ 一致性闸与回执校验都放行', () => {
    const fx = makeFx()
    try {
      // 回执在忽略清单里但受跟踪：强制加进索引并提交，得到「入库的旧回执」
      mkdirSync(join(fx.dir, '.qgate'), { recursive: true })
      writeFileSync(join(fx.dir, '.qgate', 'release-gate.json'), '{"status":"stale"}\n')
      spawnSync('git', ['add', '-f', '.qgate/release-gate.json'], { cwd: fx.dir })
      spawnSync('git', ['commit', '-q', '-m', 'track-receipt'], { cwd: fx.dir })
      // 准出链在当前 HEAD 上跑完后的形态：回执带着当前提交号、处于未提交状态
      writeReceipt(fx, {})
      const raw = spawnSync('git', ['status', '--porcelain', '--', '.qgate/release-gate.json'], { cwd: fx.dir, encoding: 'utf8' })
      expect(raw.stdout).toContain(' M .qgate/release-gate.json') // 夹具前提：回执在 git 眼里确实是脏的
      const r = fx.run()
      expect(r.out).not.toContain('工作树存在未提交改动')
      expect(r.out).not.toContain('准出回执不可用')
      expect(r.out).toContain('release:gate') // 夹具没有 gate 链，放行后死在 gate 属预期
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('入库的抽查审计账本被准出链追加（未提交）→ 一致性闸放行', () => {
    const fx = makeFx()
    try {
      // 抽查审计账本是入库文件（v1.0.30 起随发版后回填提交）；链内「抽查审计记录」一步每次追加一行
      mkdirSync(join(fx.dir, '.swarm-yuan'), { recursive: true })
      writeFileSync(join(fx.dir, '.swarm-yuan', 'audit-samples.jsonl'), '{"generatedAt":"old"}\n')
      spawnSync('git', ['add', '-f', '.swarm-yuan/audit-samples.jsonl'], { cwd: fx.dir })
      spawnSync('git', ['commit', '-q', '-m', 'track-audit-ledger'], { cwd: fx.dir })
      writeReceipt(fx, {})
      writeFileSync(join(fx.dir, '.swarm-yuan', 'audit-samples.jsonl'), '{"generatedAt":"old"}\n{"generatedAt":"new"}\n')
      const r = fx.run()
      expect(r.out).not.toContain('工作树存在未提交改动')
      expect(r.out).not.toContain('准出回执不可用')
      expect(r.out).toContain('release:gate') // 夹具没有 gate 链，放行后死在 gate 属预期
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('抽查账本之外的 .swarm-yuan 入库文件有未提交改动 → 仍然拒绝（不按目录豁免）', () => {
    const fx = makeFx()
    try {
      mkdirSync(join(fx.dir, '.swarm-yuan'), { recursive: true })
      writeFileSync(join(fx.dir, '.swarm-yuan', 'spec-receipts.jsonl'), '{"spec":"a"}\n')
      spawnSync('git', ['add', '-f', '.swarm-yuan/spec-receipts.jsonl'], { cwd: fx.dir })
      spawnSync('git', ['commit', '-q', '-m', 'track-receipts-ledger'], { cwd: fx.dir })
      writeReceipt(fx, {})
      writeFileSync(join(fx.dir, '.swarm-yuan', 'spec-receipts.jsonl'), '{"spec":"a"}\n{"spec":"b"}\n')
      const r = fx.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('工作树存在未提交改动')
      expect(r.out).toContain('.swarm-yuan/spec-receipts.jsonl')
      expect(r.out).not.toContain('release:gate 未通过')
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('回执之外的 .qgate 入库文件有未提交改动 → 仍然拒绝（豁免面只到回执一个文件）', () => {
    const fx = makeFx()
    try {
      mkdirSync(join(fx.dir, '.qgate', 'registers'), { recursive: true })
      writeFileSync(join(fx.dir, '.qgate', 'registers', 'task-intent.json'), '{"taskId":"a"}\n')
      spawnSync('git', ['add', '-f', '.qgate/registers/task-intent.json'], { cwd: fx.dir })
      spawnSync('git', ['commit', '-q', '-m', 'track-register'], { cwd: fx.dir })
      writeReceipt(fx, {})
      writeFileSync(join(fx.dir, '.qgate', 'registers', 'task-intent.json'), '{"taskId":"b"}\n')
      const r = fx.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('工作树存在未提交改动')
      expect(r.out).toContain('.qgate/registers/task-intent.json')
      expect(r.out).not.toContain('release:gate 未通过')
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('回执缺席 → 拒绝打包', () => {
    const fx = makeFx()
    try {
      const r = fx.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('回执缺席')
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('回执 commit 落后于 HEAD（门跑在别的提交上）→ 拒绝打包', () => {
    const fx = makeFx()
    try {
      writeReceipt(fx, {})
      writeFileSync(join(fx.dir, 'tracked.txt'), 'v2\n')
      spawnSync('git', ['add', '-A'], { cwd: fx.dir })
      spawnSync('git', ['commit', '-q', '-m', 'second'], { cwd: fx.dir })
      const r = fx.run()
      expect(r.code).toBe(1)
      expect(r.out).toContain('门跑在别的提交上')
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('回执缺 gatePool（旧版 gate 产物）→ 拒绝打包', () => {
    const fx = makeFx()
    try {
      writeReceipt(fx, { gatePool: null })
      const r = fx.run()
      expect(r.out).toContain('gatePool')
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('干净树＋新鲜回执 → 一致性闸放行（失败落在 gate 环节而非闸上）', () => {
    const fx = makeFx()
    try {
      writeReceipt(fx, {})
      const r = fx.run()
      expect(r.out).not.toContain('一致性')
      expect(r.out).not.toContain('工作树存在未提交改动')
      expect(r.out).toContain('release:gate') // 夹具没有 gate 链，放行后死在 gate 属预期
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })

  it('dry-run 仍跳过一致性闸（明示豁免口径不变）', () => {
    const fx = makeFx()
    try {
      writeFileSync(join(fx.dir, 'tracked.txt'), 'dirty\n')
      const r = fx.run(['--dry-run'])
      expect(r.out).toContain('dry-run')
      expect(r.out).not.toContain('工作树存在未提交改动')
    } finally { rmSync(fx.dir, { recursive: true, force: true }) }
  })
})

