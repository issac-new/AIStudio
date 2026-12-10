// 推演问题 dev-branch-missing 硬闸门：编排器交付判定必须带远端 ref 证据。
// 根因：chen 本地 feat/DEV-PAYCORE 已 commit 但未 push，任务被误判完成；其他 agent 看不到。
// 两层守门：verifyPushResult 纯函数 + Verifier 接线（pushBranch 声明即启用）。
// LoopForge c601400 吸收（2026-12-11）：HEAD↔远端一致覆盖不了未提交脏文件，
// pushEvidenceGate 补 git status --porcelain 非空即拒（dirty-worktree）。
import { afterAll, describe, expect, it } from 'vitest'
import { execSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { verifyPushResult } from '../push-verify'
import { Verifier } from '../verifier'
import type { TaskContract, LoopInstance } from '../../types'

describe('编排任务完成校验 push 证据（dev-branch-missing 硬闸门）', () => {
  it('缺 push 证据（远端 ref 为空）→ 判定未完成', () => {
    expect(verifyPushResult('a'.repeat(40), '', true).ok).toBe(false)
  })
  it('远端 ref 分叉 → 判定未完成（他人改动了同一分支）', () => {
    expect(verifyPushResult('a'.repeat(40), 'b'.repeat(40) + '\trefs/heads/feat/x', true).ok).toBe(false)
  })
  it('ls-remote 失败（离线）→ 判定未完成（不许盲报）', () => {
    expect(verifyPushResult('a'.repeat(40), '', false).ok).toBe(false)
  })
  it('远端 ref 与本地 HEAD 一致 → 可完成', () => {
    const sha = 'c'.repeat(40)
    expect(verifyPushResult(sha, `${sha}\trefs/heads/feat/x`, true).ok).toBe(true)
  })
})

function mkContract(over: Partial<TaskContract> = {}): TaskContract {
  return {
    id: 'c1', loopId: 'l1',
    source: { summary: 's' } as never,
    readPlan: { requiredReads: [] } as never,
    writeBoundary: [],
    verificationIntent: {
      programmatic: [{ command: 'node -e process.exit(0)', expectedExitCode: 0, timeout: 5000 }],
      judge: null, human: null,
    } as never,
    resultTemplate: { artifactType: 'pr', requiredFiles: [] },
    worktreeId: null, assignee: 'maker', status: 'queued', attempts: 0, maxAttempts: 3,
    ...over,
  } as TaskContract
}

const mkLoop = () => ({ autonomyLevel: 'L3' }) as unknown as LoopInstance

describe('Verifier 接线：声明 pushBranch 的交付须带远端 ref 证据', () => {
  it('pushBranch 声明 + 无 worktree → overall failed（not-pushed）', async () => {
    const v = new Verifier()
    const record = await v.verify(mkContract({ resultTemplate: { artifactType: 'pr', requiredFiles: [], pushBranch: 'feat/DEV-PAYCORE' } }), mkLoop())
    expect(record.overall).toBe('failed')
    expect(record.results.pushEvidence?.ok).toBe(false)
    expect(record.results.pushEvidence?.reason).toBe('not-pushed')
  })
  it('未声明 pushBranch → 闸门关闭，pushEvidence 为 null、语义不变', async () => {
    const v = new Verifier()
    const record = await v.verify(mkContract(), mkLoop())
    expect(record.results.pushEvidence).toBeNull()
    expect(record.overall).toBe('passed')
  })
})

// ---- LoopForge c601400 吸收：脏文件检测接线（真实 git 夹具） ----
// 场景对齐上游 #717 同款事故：HEAD↔远端 ref 一致（push 已落地）但工作区还有
// 未提交改动 → 旧闸门放行＝交付缺失；新闸门 dirty-worktree 拒。干净时行为不变。
const tmpDirs: string[] = []
let savedLoopDir: string | undefined
afterAll(() => {
  process.env.HERMES_LOOP_DIR = savedLoopDir
  for (const d of tmpDirs) {
    try { rmSync(d, { recursive: true, force: true }) } catch { /* 并发清理容忍 */ }
  }
})

/** 真实 git 夹具：temp 根下建 worktrees/<id>（commit＋裸远端 push 落地），
 *  HERMES_LOOP_DIR 锚定 temp 根使 loopWorktreeDir 命中。返回 worktree 路径。 */
function initDeliveryWorktree(id: string): string {
  const base = mkdtempSync(join(tmpdir(), 'push-gate-dirty-'))
  tmpDirs.push(base)
  const wt = join(base, 'worktrees', id)
  const author = '-c user.email=t@t -c user.name=t'
  execSync(`mkdir -p ${JSON.stringify(wt)}`)
  execSync('git init -q .', { cwd: wt })
  execSync(`git ${author} commit -q --allow-empty -m init`, { cwd: wt })
  const bare = join(base, 'remote.git')
  execSync(`git init -q --bare ${JSON.stringify(bare)}`)
  execSync(`git remote add origin ${JSON.stringify(bare)}`, { cwd: wt })
  execSync(`git push -q origin HEAD:refs/heads/feat/DEV-PAYCORE`, { cwd: wt })
  if (savedLoopDir === undefined) savedLoopDir = process.env.HERMES_LOOP_DIR
  process.env.HERMES_LOOP_DIR = base
  return wt
}

describe('Verifier 接线：脏文件检测（LoopForge c601400，dirty-worktree）', () => {
  it('HEAD↔远端一致但工作区脏（改文件未 commit）→ overall failed（dirty-worktree），detail 点名计数', async () => {
    const wt = initDeliveryWorktree('wt-dirty-1')
    writeFileSync(join(wt, 'uncommitted.txt'), 'agent 改了但没 commit')
    const v = new Verifier()
    const record = await v.verify(mkContract({ worktreeId: 'wt-dirty-1', resultTemplate: { artifactType: 'pr', requiredFiles: [], pushBranch: 'feat/DEV-PAYCORE' } }), mkLoop())
    expect(record.results.pushEvidence?.ok).toBe(false)
    expect(record.results.pushEvidence?.reason).toBe('dirty-worktree')
    expect(record.results.pushEvidence?.detail).toContain('1 条未提交变更')
    expect(record.overall).toBe('failed')
  }, 30000)
  it('工作区干净且远端一致 → 行为不变，overall passed', async () => {
    initDeliveryWorktree('wt-clean-1')
    const v = new Verifier()
    const record = await v.verify(mkContract({ worktreeId: 'wt-clean-1', resultTemplate: { artifactType: 'pr', requiredFiles: [], pushBranch: 'feat/DEV-PAYCORE' } }), mkLoop())
    expect(record.results.pushEvidence?.ok).toBe(true)
    expect(record.results.pushEvidence?.reason).toBeNull()
    expect(record.overall).toBe('passed')
  }, 30000)
})
