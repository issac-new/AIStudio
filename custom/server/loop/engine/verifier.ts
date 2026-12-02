// overlay/custom/server/loop/engine/verifier.ts
import { execFile } from 'child_process'
import { promisify } from 'util'
import { existsSync, statSync } from 'fs'
import { resolve } from 'path'
import type {
  TaskContract, LoopInstance, VerificationRecord, AutonomyLevel, JudgeCheck,
} from '../types'
import { isJudgeFailed } from '../types'
import type { JudgeVerdict } from '../types'
import { loopWorktreeDir } from '../paths'
import { execTemplateCommand } from '../../runtime/platform-exec'
import { verifyPushResult } from './push-verify'
import { hasDeclaredSelfCheck, hasExecutedSelfCheck, makeVerificationBlocker } from './verification-policy'

const execFileAsync = promisify(execFile)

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
    const record: VerificationRecord = {
      contractId: contract.id,
      results: { programmatic: progResults, judge: judgeResult, human: humanResult, pushEvidence },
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

  /** push 硬闸门（dev-branch-missing）：核验远端 ref 与 worktree HEAD 一致。
   *  未声明 pushBranch → null（闸门关闭，语义不变）。rev-parse 失败按 offline
   *  （不许盲报完成）；ls-remote 未命中 ref 按 not-pushed。 */
  private async pushEvidenceGate(contract: TaskContract): Promise<VerificationRecord['results']['pushEvidence']> {
    const branch = contract.resultTemplate.pushBranch
    if (!branch) return null
    if (!contract.worktreeId) {
      return { ok: false, reason: 'not-pushed', detail: 'no worktree; delivery branch never pushed' }
    }
    const wt = loopWorktreeDir(contract.worktreeId)
    let localHead = ''
    try {
      const { stdout } = await execFileAsync('git', ['-C', wt, 'rev-parse', 'HEAD'], { windowsHide: true })
      localHead = stdout.trim()
    } catch (err: any) {
      return { ok: false, reason: 'offline', detail: `git rev-parse HEAD failed: ${err?.message ?? err}` }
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
      : { ok: false, reason: verdict.reason, detail: `refs/heads/${branch}: ${verdict.detail}` }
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
