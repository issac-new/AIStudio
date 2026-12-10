// overlay/custom/server/loop/engine/push-verify.ts
// 推演问题 dev-branch-missing 修复：编排器 git push 后必须核验远端 ref 才算交付。
// 根因：chen 本地 feat/DEV-PAYCORE 已 commit 但未 push，任务被误判完成；其他 agent 看不到。
// 约定：交付类推送后校验 ls-remote 远端 ref 与本地 HEAD 一致，不一致即不真实。
export type PushVerifyResult =
  | { ok: true; remoteRef: string; sha: string }
  | { ok: false; reason: 'not-pushed' | 'diverged' | 'offline'; detail: string }

/** 脏文件检测（LoopForge c601400 吸收，2026-12-11）：HEAD↔远端 ref 一致不等于交付
 *  完整——agent 改文件未 commit 时 HEAD 不动、远端一致，硬闸门仍放行（上游 #717
 *  同款事故形态）。`git status --porcelain` 输出非空即拒（硬闸门语义保留），
 *  detail 点名脏文件计数与前几条路径（未提交变更＝未交付）。判别键用 clean，
 *  不加 ok 字面量（架构棘轮 K19：新失败体不走 ok 布尔）。 */
export type CleanWorktreeResult = { clean: true } | { clean: false; dirtyCount: number; detail: string }
export function verifyCleanWorktree(statusPorcelain: string): CleanWorktreeResult {
  const dirty = statusPorcelain.split('\n').map(l => l.trim()).filter(Boolean)
  const dirtyCount = dirty.length
  if (dirtyCount === 0) return { clean: true }
  const preview = dirty.slice(0, 5).join('；')
  const suffix = dirtyCount > 5 ? `；等共 ${dirtyCount} 条` : ''
  return { clean: false, dirtyCount, detail: `worktree 有 ${dirtyCount} 条未提交变更（脏文件，未交付）：${preview}${suffix}` }
}

/**
 * 校验远端分支 ref 是否与本地 HEAD 一致。
 * @param localHead  本地 HEAD sha（完整）
 * @param remoteRef  ls-remote 取到的远端 sha（可能为空字符串/未找到）
 * @param remoteOk   ls-remote 命令本身是否成功（false=网络/权限失败）
 */
export function verifyPushResult(
  localHead: string,
  remoteRef: string,
  remoteOk: boolean,
): PushVerifyResult {
  if (!remoteOk) {
    return { ok: false, reason: 'offline', detail: 'ls-remote failed (network/auth)' }
  }
  if (!remoteRef) {
    return { ok: false, reason: 'not-pushed', detail: 'remote ref not found (push did not land)' }
  }
  const remote = remoteRef.trim().split(/\s+/)[0] ?? ''
  if (remote !== localHead.trim()) {
    return { ok: false, reason: 'diverged', detail: `remote ${remote.slice(0, 12)} != local ${localHead.trim().slice(0, 12)}` }
  }
  return { ok: true, remoteRef: remote, sha: localHead.trim() }
}
