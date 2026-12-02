// overlay[loop]：验证配置与阻塞后续动作的唯一事实源。
// 旧数据允许读出空配置；新循环由 newLoopVerificationError 拒绝，不把人工批准算作自检。
import type {
  LoopInstance, VerificationBlocker, VerificationBlockerAction, VerificationBlockerCode,
  VerificationRecord, VerificationSpec,
} from '../types'

const ACTIONS: Record<VerificationBlockerCode, VerificationBlockerAction> = {
  verification_not_configured: 'escalate', verification_not_executed: 'escalate',
  judge_unavailable: 'escalate', human_approval_required: 'wait',
  human_gateway_unavailable: 'escalate', programmatic_failed: 'repair',
  judge_failed: 'repair', human_rejected: 'repair',
  required_files_missing: 'repair', push_failed: 'repair',
  runtime_evidence_missing: 'repair', runtime_evidence_unavailable: 'escalate',
}

export function makeVerificationBlocker(
  code: VerificationBlockerCode, detail: string,
): VerificationBlocker {
  return { code, detail, action: ACTIONS[code] }
}

export function hasDeclaredSelfCheck(intent: VerificationSpec, requiredFiles: string[]): boolean {
  return intent.programmatic.length > 0 || intent.judge !== null || requiredFiles.length > 0
}

export function hasExecutedSelfCheck(record: VerificationRecord, requiredFiles: string[]): boolean {
  const judge = record.results.judge
  const judged = !!judge && (typeof judge.score === 'number' || judge.status === 'passed' || judge.status === 'failed')
  return record.results.programmatic.length > 0 || judged || (requiredFiles.length > 0 && record.finalResponseGuard)
}

export function newLoopVerificationError(value: unknown): string | null {
  if (!value || typeof value !== 'object') return 'verificationIntent 必填：新循环必须声明自检'
  const intent = value as VerificationSpec
  if (!Array.isArray(intent.programmatic)) return 'verificationIntent.programmatic 必须是数组'
  const commandsOk = intent.programmatic.every(check =>
    typeof check.command === 'string' && check.command.trim().length > 0
    && Number.isInteger(check.expectedExitCode)
    && Number.isFinite(check.timeout) && check.timeout > 0)
  const judgeOk = intent.judge === null || (!!intent.judge
    && typeof intent.judge.model === 'string' && intent.judge.model.trim().length > 0
    && typeof intent.judge.rubric === 'string' && intent.judge.rubric.trim().length > 0
    && typeof intent.judge.minScore === 'number' && Number.isFinite(intent.judge.minScore))
  const humanOk = intent.human === null || (!!intent.human
    && (intent.human.gate === 'always' || intent.human.gate === 'on-fail')
    && Array.isArray(intent.human.approvers)
    && intent.human.approvers.length > 0
    && intent.human.approvers.every(a => typeof a === 'string' && a.trim().length > 0))
  const runtimeOk = intent.runtimeEvidence === undefined || intent.runtimeEvidence === null || (
    typeof intent.runtimeEvidence === 'object'
    && typeof intent.runtimeEvidence.enforce === 'boolean'
    && (intent.runtimeEvidence.evidenceDir === undefined || (typeof intent.runtimeEvidence.evidenceDir === 'string' && intent.runtimeEvidence.evidenceDir.trim().length > 0))
    && (intent.runtimeEvidence.maxAgeHours === undefined || (Number.isFinite(intent.runtimeEvidence.maxAgeHours) && intent.runtimeEvidence.maxAgeHours > 0))
  )
  if (!commandsOk || !judgeOk || !humanOk || !runtimeOk) return 'verificationIntent 形状非法'
  if (intent.programmatic.length === 0 && intent.judge === null) return '新循环必须至少声明一项自检'
  return null
}

export function verificationIntentFromGateCommands(commands: string[]): VerificationSpec {
  return {
    programmatic: commands.filter(command => command.trim().length > 0).map(command => ({
      command, expectedExitCode: 0, timeout: 60_000,
    })),
    judge: null,
    human: { gate: 'on-fail', approvers: ['assignee'] },
  }
}

export function cloneVerificationIntent(intent?: LoopInstance['verificationIntent']): VerificationSpec {
  return {
    programmatic: (intent?.programmatic ?? []).map(check => ({ ...check })),
    judge: intent?.judge ? { ...intent.judge } : null,
    human: intent?.human ? { ...intent.human, approvers: [...(intent.human.approvers ?? [])] } : null,
    runtimeEvidence: intent?.runtimeEvidence ? { ...intent.runtimeEvidence } : undefined,
  }
}
