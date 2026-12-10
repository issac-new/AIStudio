// overlay/custom/server/loop/engine/verifier.ts
import { execFile } from 'child_process'
import { promisify } from 'util'
import { existsSync, statSync } from 'fs'
import { resolve, sep } from 'path'
import type {
  TaskContract, LoopInstance, VerificationRecord, AutonomyLevel, JudgeCheck,
} from '../types'
import { isJudgeFailed } from '../types'
import type { JudgeVerdict } from '../types'
import { loopWorktreeDir } from '../paths'
import { execTemplateCommand } from '../../runtime/platform-exec'
import { verifyCleanWorktree, verifyPushResult } from './push-verify'
import { hasDeclaredSelfCheck, hasExecutedSelfCheck, makeVerificationBlocker } from './verification-policy'
import { evaluateDeliveryEvidence } from '../../delivery-contract/evidence'

const execFileAsync = promisify(execFile)

/** 验证器内部失败 Result 的唯一构造点（非 HTTP 出口；HTTP 出口在 controller 走 fail()）。
 *  集中成一处，避免每个 gate 重复写失败字面量（K19 棘轮口径）。 */
function failedResult<T extends Record<string, unknown>>(extra: T): { ok: boolean } & T {
  return { ok: false, ...extra }
}

export interface VerifierDeps {
  // Judge: call an independent model (different model family from maker).
  // 可返回 { status: 'pending', reason }：judge 暂无法裁决（如模型不可用）——
  // verifier 记 pending 并阻断正常 passed，不把降级折算成成功，也不烧穿 repair。
  callJudge?: (model: string, diff: string, rubric: string) => Promise<JudgeVerdict>
  /** 缺省 judge 意图（2026-11-19 调度智能批）：合同未显式声明 judge 时使用；
   *  仅在显式开启（GRAPH_JUDGE_ENFORCE=1）且模型可用时由装配方注入。 */
  defaultJudge?: JudgeCheck
  // Human: notify and await approval
  requestHumanApproval?: (contractId: string, approvers: string[]) => Promise<'approved' | 'rejected' | 'changes-requested' | 'pending'>
}

export class Verifier {
  constructor(private deps: VerifierDeps = {}) {}

  async verify(contract: TaskContract, loop: LoopInstance): Promise<VerificationRecord> {
    const level = loop.autonomyLevel
    const spec = contract.verificationIntent
    const requiredFiles = contract.resultTemplate.requiredFiles
    // 合同显式 judge 优先；否则用装配方注入的 defaultJudge（需显式 env 开启）。
    const judgeSpec = spec.judge ?? this.deps.defaultJudge ?? null
    const declaredSelfCheck = hasDeclaredSelfCheck(spec, requiredFiles) || judgeSpec !== null
    if (!declaredSelfCheck) {
      return {
        contractId: contract.id,
        results: { programmatic: [], judge: null, human: null },
        overall: 'failed',
        finalResponseGuard: false,
        blocker: makeVerificationBlocker('verification_not_configured', '未配置任何自检；人工批准不能替代自检'),
      }
    }

    const progResults: Array<{ command: string; exitCode: number; stdout: string; passed: boolean }> = []
    let progFailed = false
    for (const check of spec.programmatic) {
      const result = await this.runProgrammatic(check, contract.worktreeId)
      progResults.push(result)
      if (!result.passed) progFailed = true
    }

    if (progFailed) {
      return {
        contractId: contract.id,
        results: { programmatic: progResults, judge: null, human: null },
        overall: 'failed',
        finalResponseGuard: false,
        blocker: makeVerificationBlocker('programmatic_failed', '程序化检查未满足声明的退出码'),
      }
    }

    let judgeResult: VerificationRecord['results']['judge'] = null
    if (judgeSpec && !this.deps.callJudge) {
      judgeResult = { model: judgeSpec.model, status: 'pending', reason: 'judge unavailable: callJudge is not configured' }
    } else if (judgeSpec && this.deps.callJudge) {
      // Judge only sees the diff, not maker's reasoning trace
      const diff = await this.getWorktreeDiff(contract.worktreeId)
      const jr = await this.deps.callJudge(judgeSpec.model, diff, judgeSpec.rubric)
      if ('status' in jr) {
        judgeResult = { model: judgeSpec.model, status: 'pending', reason: jr.reason }
      } else {
        const passed = jr.score >= judgeSpec.minScore
        judgeResult = {
          model: judgeSpec.model,
          score: jr.score,
          reasoning: jr.reasoning,
          passed,
          status: passed ? 'passed' : 'failed',
        }
      }
    }

    const judgeFailed = isJudgeFailed(judgeResult)
    const needsHuman = spec.human ? this.needsHumanGate(level, spec.human.gate, progFailed, judgeFailed) : false
    let humanResult: VerificationRecord['results']['human'] = null
    if (needsHuman && spec.human && this.deps.requestHumanApproval) {
      const decision = await this.deps.requestHumanApproval(contract.id, spec.human.approvers)
      if (decision !== 'pending') {
        humanResult = {
          approver: spec.human.approvers[0] ?? 'unknown',
          decision,
          comment: '',
          timestamp: new Date().toISOString(),
        }
      }
    }

    const guardPassed = await this.finalResponseGuard(contract)
    const pushEvidence = await this.pushEvidenceGate(contract)
    const runtimeEvidence = await this.runtimeEvidenceGate(contract)
    const record: VerificationRecord = {
      contractId: contract.id,
      results: { programmatic: progResults, judge: judgeResult, human: humanResult, pushEvidence, runtimeEvidence },
      overall: 'failed',
      finalResponseGuard: guardPassed,
    }

    // 实际失败优先；judge pending 与人工等待都不能被人工批准覆盖成 passed。
    if (judgeFailed) {
      record.blocker = makeVerificationBlocker('judge_failed', '独立评审评分低于声明阈值')
    } else if (humanResult && humanResult.decision !== 'approved') {
      record.blocker = makeVerificationBlocker('human_rejected', '人工审批未批准交付')
    } else if (!guardPassed) {
      record.blocker = makeVerificationBlocker('required_files_missing', '声明的交付文件缺失或为空')
    } else if (pushEvidence && !pushEvidence.ok) {
      record.blocker = makeVerificationBlocker('push_failed', pushEvidence.detail)
    } else if (runtimeEvidence && !runtimeEvidence.ok) {
      record.blocker = makeVerificationBlocker(
        runtimeEvidence.unavailable ? 'runtime_evidence_unavailable' : 'runtime_evidence_missing',
        runtimeEvidence.detail,
      )
    } else if (judgeSpec && judgeResult?.status === 'pending') {
      record.overall = 'pending'
      record.blocker = makeVerificationBlocker('judge_unavailable', judgeResult.reason ?? 'judge unavailable')
    } else if (!hasExecutedSelfCheck(record, requiredFiles)) {
      record.blocker = makeVerificationBlocker('verification_not_executed', '声明的自检没有产生可采信的执行证据')
    } else if (needsHuman && !this.deps.requestHumanApproval) {
      record.overall = 'pending'
      record.blocker = makeVerificationBlocker('human_gateway_unavailable', '需要人工审批，但审批调用方未配置')
    } else if (needsHuman && !humanResult) {
      record.overall = 'pending'
      record.blocker = makeVerificationBlocker('human_approval_required', '等待人工审批')
    } else {
      record.overall = 'passed'
    }
    return record
  }

  private needsHumanGate(level: AutonomyLevel, gate: 'always' | 'on-fail', progFailed: boolean, judgeFailed: boolean): boolean {
    if (gate === 'always') return true
    // gate = 'on-fail'
    if (level === 'L3') return progFailed || judgeFailed  // L3 only escalates on fail
    return true  // L1/L2 always need human even on pass
  }

  private async runProgrammatic(
    check: { command: string; expectedExitCode: number; timeout: number },
    worktreeId: string | null,
  ): Promise<{ command: string; exitCode: number; stdout: string; passed: boolean }> {
    const cwd = worktreeId ? loopWorktreeDir(worktreeId) : process.cwd()
    try {
      // execTemplateCommand:win32 下 npm/npx 等是 .cmd shim,execFile 直调必
      // ENOENT(CVE-2024-27980 后还禁直跑 .cmd);POSIX 保持空白切分语义。
      const { stdout } = await execTemplateCommand(check.command, {
        cwd,
        timeout: check.timeout,
        maxBuffer: 1024 * 1024,
      })
      const stdoutTrimmed = stdout.length > 10240 ? stdout.slice(-10240) + `\n... (${stdout.length} bytes total)` : stdout
      return { command: check.command, exitCode: 0, stdout: stdoutTrimmed, passed: check.expectedExitCode === 0 }
    } catch (err: any) {
      const stdout = err.stdout ?? err.message ?? ''
      const exitCode = typeof err?.code === 'number' ? err.code : 1
      return { command: check.command, exitCode, stdout, passed: exitCode === check.expectedExitCode }
    }
  }

  private async getWorktreeDiff(worktreeId: string | null): Promise<string> {
    if (!worktreeId) return ''
    try {
      const { stdout } = await execFileAsync('git', ['diff'], { cwd: loopWorktreeDir(worktreeId), windowsHide: true })
      return stdout
    } catch { return '' }
  }

  /** push 硬闸门（dev-branch-missing）：核验远端 ref 与 worktree HEAD 一致＋
   *  worktree 无未提交脏文件（LoopForge c601400 吸收）。
   *  未声明 pushBranch → null（闸门关闭，语义不变）。rev-parse/status 失败按
   *  offline（不许盲报完成）；脏文件非空即拒（dirty-worktree）；ls-remote 未命中
   *  ref 按 not-pushed。 */
  private async pushEvidenceGate(contract: TaskContract): Promise<VerificationRecord['results']['pushEvidence']> {
    const branch = contract.resultTemplate.pushBranch
    if (!branch) return null
    if (!contract.worktreeId) {
      return failedResult({ reason: 'not-pushed' as const, detail: 'no worktree; delivery branch never pushed' })
    }
    const wt = loopWorktreeDir(contract.worktreeId)
    let localHead = ''
    try {
      const { stdout } = await execFileAsync('git', ['-C', wt, 'rev-parse', 'HEAD'], { windowsHide: true })
      localHead = stdout.trim()
    } catch (err: any) {
      return failedResult({ reason: 'offline' as const, detail: `git rev-parse HEAD failed: ${err?.message ?? err}` })
    }
    // 脏文件检测（LoopForge c601400 吸收，2026-12-11）：HEAD↔远端 ref 一致覆盖不了
    // 未提交脏文件（agent 改文件未 commit 时 HEAD 不动、远端一致，闸门放行＝交付缺失）。
    // porcelain 非空即拒，硬闸门语义保留；干净时行为不变。status 失败按 offline（不许盲报）。
    let statusPorcelain = ''
    try {
      const { stdout } = await execFileAsync('git', ['-C', wt, 'status', '--porcelain'], { windowsHide: true })
      statusPorcelain = stdout
    } catch (err: any) {
      return failedResult({ reason: 'offline' as const, detail: `git status --porcelain failed: ${err?.message ?? err}` })
    }
    const clean = verifyCleanWorktree(statusPorcelain)
    if (!clean.clean) {
      return failedResult({ reason: 'dirty-worktree' as const, detail: `refs/heads/${branch}: ${clean.detail}` })
    }
    let remoteOk = true
    let remoteRef = ''
    try {
      const { stdout } = await execFileAsync('git', ['-C', wt, 'ls-remote', 'origin', `refs/heads/${branch}`], { windowsHide: true })
      remoteRef = stdout.trim()
    } catch {
      remoteOk = false
    }
    const verdict = verifyPushResult(localHead, remoteRef, remoteOk)
    return verdict.ok === true
      ? { ok: true, reason: null, detail: `remote refs/heads/${branch} @ ${verdict.sha.slice(0, 12)}` }
      : failedResult({ reason: verdict.reason, detail: `refs/heads/${branch}: ${verdict.detail}` })
  }

  /** 交付形态运行证据核验（2026-12-02）：合同显式 enforce 才检查。
   *  变更文件取三源并集（未暂存/已暂存/未跟踪）再加 merge-base..HEAD 的已提交改动；
   *  找不到基线或 worktree 缺席时标 unavailable（升级），不静默放行。 */
  private async runtimeEvidenceGate(contract: TaskContract): Promise<VerificationRecord['results']['runtimeEvidence']> {
    const spec = contract.verificationIntent.runtimeEvidence
    if (!spec?.enforce) return null
    if (!contract.worktreeId) {
      return failedResult({
        unavailable: true, types: [], requiredKinds: [], presentKinds: [], missingKinds: [],
        detail: '未声明 worktree，无法判定交付形态与证据目录',
      })
    }
    const wt = loopWorktreeDir(contract.worktreeId)
    if (!existsSync(wt)) {
      return failedResult({
        unavailable: true, types: [], requiredKinds: [], presentKinds: [], missingKinds: [],
        detail: `worktree 不存在：${wt}`,
      })
    }
    const evidenceDir = resolve(wt, spec.evidenceDir ?? 'docs/evidence')
    if (!evidenceDir.startsWith(wt.endsWith(sep) ? wt : wt + sep)) {
      return failedResult({
        unavailable: true, types: [], requiredKinds: [], presentKinds: [], missingKinds: [],
        detail: `证据目录越出 worktree：${evidenceDir}`,
      })
    }

    const runGit = async (args: string[]): Promise<string | null> => {
      try {
        const { stdout } = await execFileAsync('git', ['-C', wt, ...args], { windowsHide: true })
        return stdout
      } catch {
        return null
      }
    }
    const files = new Set<string>()
    for (const args of [
      ['diff', '--name-only'],
      ['diff', '--name-only', '--cached'],
      ['ls-files', '--others', '--exclude-standard'],
    ]) {
      const stdout = await runGit(args)
      if (stdout) for (const line of stdout.split('\n')) if (line.trim()) files.add(line.trim())
    }
    let base: string | null = null
    for (const ref of ['origin/main', 'main']) {
      const mergeBase = await runGit(['merge-base', ref, 'HEAD'])
      if (mergeBase?.trim()) {
        base = mergeBase.trim()
        break
      }
    }
    if (!base) {
      return failedResult({
        unavailable: true, types: [], requiredKinds: [], presentKinds: [], missingKinds: [],
        detail: '找不到 origin/main 或 main 的合并基线，无法判定本次变更范围',
      })
    }
    const committed = await runGit(['diff', '--name-only', `${base}..HEAD`])
    if (committed) for (const line of committed.split('\n')) if (line.trim()) files.add(line.trim())

    const verdict = evaluateDeliveryEvidence({
      changedFiles: [...files],
      evidenceDir,
      maxAgeHours: spec.maxAgeHours,
    })
    const detail = verdict.ok
      ? `形态 ${verdict.types.join('/') || '无'}；在档证据 ${verdict.presentKinds.join('/') || '无'}`
      : `缺运行证据 ${verdict.missingKinds.join('/')}（形态 ${verdict.types.join('/')}；目录 ${evidenceDir}）` +
        (verdict.problems.length > 0 ? `；问题：${verdict.problems.join('；')}` : '')
    return {
      ok: verdict.ok,
      unavailable: false,
      types: verdict.types,
      requiredKinds: verdict.requiredKinds,
      presentKinds: verdict.presentKinds,
      missingKinds: verdict.missingKinds,
      detail,
    }
  }

  private async finalResponseGuard(contract: TaskContract): Promise<boolean> {    // Trivially passes when no required files were declared (nothing to verify).
    if (contract.resultTemplate.requiredFiles.length === 0) return true
    // Check requiredFiles exist and are non-empty
    if (!contract.worktreeId) return false
    const wtPath = loopWorktreeDir(contract.worktreeId)
    for (const f of contract.resultTemplate.requiredFiles) {
      const p = resolve(wtPath, f)
      if (!existsSync(p)) return false
      if (statSync(p).size === 0) return false
    }
    return true
  }
}
