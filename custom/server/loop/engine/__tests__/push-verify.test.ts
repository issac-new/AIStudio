import { describe, expect, it } from 'vitest'
import { verifyCleanWorktree, verifyPushResult } from '../push-verify'

describe('push-verify（dev-branch-missing：push 后须验远端 ref）', () => {
  it('远端 ref 与本地 HEAD 一致 → ok', () => {
    const r = verifyPushResult('a'.repeat(40), 'a'.repeat(40) + '\trefs/heads/feat/x', true)
    expect(r).toEqual({ ok: true, remoteRef: 'a'.repeat(40), sha: 'a'.repeat(40) })
  })
  it('远端无该 ref → not-pushed（chen 假完成的真因）', () => {
    const r = verifyPushResult('a'.repeat(40), '', true)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('not-pushed')
  })
  it('远端 ref 与本地分叉 → diverged', () => {
    const r = verifyPushResult('a'.repeat(40), 'b'.repeat(40) + '\trefs/heads/feat/x', true)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('diverged')
  })
  it('ls-remote 失败（网络/权限）→ offline，不得当已推送', () => {
    const r = verifyPushResult('a'.repeat(40), '', false)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('offline')
  })
})

describe('verifyCleanWorktree（LoopForge c601400 吸收：脏文件＝未交付）', () => {
  it('porcelain 输出为空 → ok（行为不变）', () => {
    expect(verifyCleanWorktree('')).toEqual({ ok: true, dirtyCount: 0, detail: 'worktree clean' })
    expect(verifyCleanWorktree('\n')).toEqual({ ok: true, dirtyCount: 0, detail: 'worktree clean' })
  })
  it('一条未跟踪脏文件 → 拒，detail 点名计数 1', () => {
    const r = verifyCleanWorktree('?? src/new-file.ts\n')
    expect(r.ok).toBe(false)
    expect(r.dirtyCount).toBe(1)
    expect(r.detail).toContain('1 条未提交变更')
    expect(r.detail).toContain('src/new-file.ts')
  })
  it('已修改＋已暂存＋未跟踪混合 → 全部计数（M/??/A 形态）', () => {
    const r = verifyCleanWorktree(' M src/a.ts\nM  src/b.ts\n?? c.log\n')
    expect(r.ok).toBe(false)
    expect(r.dirtyCount).toBe(3)
  })
  it('超过 5 条 → detail 点名总数（等共 N 条）', () => {
    const out = Array.from({ length: 7 }, (_, i) => `?? f${i}.txt\n`).join('')
    const r = verifyCleanWorktree(out)
    expect(r.dirtyCount).toBe(7)
    expect(r.detail).toContain('等共 7 条')
  })
})
