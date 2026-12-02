# Agent Management Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让循环任务只有在真实自检、附加交付检查和所需人工判断都满足时才形成正常 `passed`，并让用户能从创建向导配置这条证据链。

**Architecture:** `verification-policy.ts` 统一验证配置校验、阻塞码与 repair/escalate/wait 后续动作。`Verifier` 只依据真实执行结果出证，legacy 与 graph 共用同一处置策略；循环级 `verificationIntent` 经三个连接器流入合同，创建 API 与向导使用同一校验。

**Tech Stack:** TypeScript、Node.js、Koa、Vue 3、Vitest、现有 loop/graph 引擎、补丁注入的 locale 文件。

## Global Constraints

- 正常 `passed` 至少有一项真实执行过的自检；人工批准与推送不能替代自检。
- 独立评审 `pending` 或没有调用方不得折算成通过。
- 配置错误和验证通道不可用不得消耗 Agent 返工次数。
- 审批恢复必须重跑自检；人工批准不能覆盖 failed 或 pending。
- 新循环缺有效自检时 API 返回 400；旧循环不自动写入虚假检查。
- 不修改 `vendor/**`；中英文向导文案修改 `patches/473-client-locales-rebaseline.patch`。
- 不新增独立页面、门禁包、定时器、脚本或账本，不自动推送 GitHub，不操作真实生产循环。
- 规格：`docs/superpowers/specs/2026-12-02-agent-management-verification-absorption-design.md`。

---

### Task 1: 统一验证策略与类型

**Files:**
- Create: `custom/server/loop/engine/verification-policy.ts`
- Modify: `custom/server/loop/types.ts`
- Test: `custom/client/loop/__tests__/verification-policy.test.ts`

**Interfaces:**
- Consumes: 现有 `VerificationSpec`、`VerificationRecord`、`LoopInstance`。
- Produces: `VerificationBlocker`、`VerificationBlockerCode`、`makeVerificationBlocker`、`hasDeclaredSelfCheck`、`hasExecutedSelfCheck`、`newLoopVerificationError`、`verificationIntentFromGateCommands`、`cloneVerificationIntent`。

- [ ] **Step 1: 写失败的策略测试**

```ts
import { describe, expect, it } from 'vitest'
import {
  cloneVerificationIntent, hasDeclaredSelfCheck, hasExecutedSelfCheck,
  makeVerificationBlocker, newLoopVerificationError, verificationIntentFromGateCommands,
} from '../../../server/loop/engine/verification-policy'
import type { VerificationRecord } from '../types'

describe('verification policy', () => {
  it('maps configuration and availability failures to escalation', () => {
    expect(makeVerificationBlocker('verification_not_configured', 'empty').action).toBe('escalate')
    expect(makeVerificationBlocker('judge_unavailable', 'offline').action).toBe('escalate')
    expect(makeVerificationBlocker('human_approval_required', 'wait').action).toBe('wait')
  })

  it('requires a programmatic check or judge for a new loop', () => {
    expect(newLoopVerificationError(undefined)).toContain('verificationIntent')
    expect(newLoopVerificationError({ programmatic: [], judge: null, human: null })).toContain('自检')
    expect(newLoopVerificationError({
      programmatic: [{ command: 'npm test', expectedExitCode: 0, timeout: 60_000 }],
      judge: null, human: null,
    })).toBeNull()
  })

  it('derives safe defaults from template commands without sharing arrays', () => {
    const intent = verificationIntentFromGateCommands(['npm test', 'npm run build'])
    expect(intent.programmatic).toHaveLength(2)
    expect(intent.human).toEqual({ gate: 'on-fail', approvers: ['assignee'] })
    const cloned = cloneVerificationIntent(intent)
    cloned.programmatic[0]!.command = 'changed'
    expect(intent.programmatic[0]!.command).toBe('npm test')
  })

  it('distinguishes declared and executed evidence', () => {
    const record = {
      contractId: 'task/a', results: { programmatic: [], judge: null, human: null },
      overall: 'pending', finalResponseGuard: false,
    } as VerificationRecord
    expect(hasDeclaredSelfCheck({ programmatic: [], judge: null, human: null }, [])).toBe(false)
    expect(hasExecutedSelfCheck(record, [])).toBe(false)
    record.results.judge = { model: 'judge', status: 'pending', reason: 'offline' }
    expect(hasExecutedSelfCheck(record, [])).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试并确认因模块不存在而失败**

Run: `npx vitest run custom/client/loop/__tests__/verification-policy.test.ts`
Expected: FAIL，无法解析 `verification-policy`。

- [ ] **Step 3: 扩展共享类型**

在 `custom/server/loop/types.ts` 增加：

```ts
export type VerificationBlockerAction = 'repair' | 'escalate' | 'wait'
export type VerificationBlockerCode =
  | 'verification_not_configured' | 'verification_not_executed'
  | 'judge_unavailable' | 'human_approval_required' | 'human_gateway_unavailable'
  | 'programmatic_failed' | 'judge_failed' | 'human_rejected'
  | 'required_files_missing' | 'push_failed'

export interface VerificationBlocker {
  code: VerificationBlockerCode
  detail: string
  action: VerificationBlockerAction
}
```

给 `LoopInstance` 增加 `verificationIntent?: VerificationSpec`，给 `VerificationRecord` 增加 `blocker?: VerificationBlocker`。给 `loop.verification-complete` 事件增加同名字段的可选投影：

```ts
| { type: 'loop.verification-complete'; contractId: string; passed: boolean;
    overall?: 'passed' | 'failed' | 'pending'; blocker?: VerificationBlocker; ts: string }
```

- [ ] **Step 4: 实现策略纯函数**

```ts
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
  if (!commandsOk || !judgeOk || !humanOk) return 'verificationIntent 形状非法'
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
    human: intent?.human ? { ...intent.human, approvers: [...intent.human.approvers] } : null,
  }
}
```

- [ ] **Step 5: 运行策略与既有类型相关测试**

Run: `npx vitest run custom/client/loop/__tests__/verification-policy.test.ts custom/client/loop/__tests__/verifier.test.ts`
Expected: 新策略测试 PASS；既有 verifier 测试此时仍 PASS，下一任务再改变其旧契约。

- [ ] **Step 6: 提交策略批**

```bash
git add custom/server/loop/engine/verification-policy.ts custom/server/loop/types.ts custom/client/loop/__tests__/verification-policy.test.ts
git commit -m 'feat(loop): 统一验证阻塞码与后续处置策略'
```

---

### Task 2: 让验证器只凭真实证据通过

**Files:**
- Modify: `custom/server/loop/engine/verifier.ts`
- Test: `custom/client/loop/__tests__/verifier.test.ts`
- Test: `custom/server/loop/graph/__tests__/verifier-bridge.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `hasDeclaredSelfCheck`、`hasExecutedSelfCheck`、`makeVerificationBlocker`。
- Produces: `VerificationRecord.overall` 与 `blocker` 的真实判定；`expectedExitCode` 被实际消费。

- [ ] **Step 1: 把旧契约测试改成坏样本**

将 `passes with empty verification spec and guard` 改为：

```ts
it('rejects an empty verification contract without calling for human approval', async () => {
  const requestApproval = vi.fn()
  const record = await new Verifier({ requestHumanApproval: requestApproval }).verify(makeContract(), makeLoop())
  expect(record.overall).toBe('failed')
  expect(record.blocker).toMatchObject({ code: 'verification_not_configured', action: 'escalate' })
  expect(requestApproval).not.toHaveBeenCalled()
})
```

新增三个测试：

```ts
it('honors a declared non-zero exit code', async () => {
  const command = 'node -e "process.exit(7)"'
  const contract = makeContract({ verificationIntent: {
    programmatic: [{ command, expectedExitCode: 7, timeout: 5000 }], judge: null, human: null,
  } })
  const record = await new Verifier().verify(contract, makeLoop('L3'))
  expect(record.results.programmatic[0]).toMatchObject({ exitCode: 7, passed: true })
  expect(record.overall).toBe('passed')
})

it('keeps judge pending out of normal passed', async () => {
  const contract = makeContract({ verificationIntent: {
    programmatic: [], judge: { model: 'judge-x', rubric: 'r', minScore: 50 }, human: null,
  } })
  const record = await new Verifier({ callJudge: async () => ({ status: 'pending', reason: 'degraded' }) })
    .verify(contract, makeLoop('L3'))
  expect(record.overall).toBe('pending')
  expect(record.blocker).toMatchObject({ code: 'judge_unavailable', action: 'escalate' })
})

it('does not treat human-only approval as self verification', async () => {
  const requestApproval = vi.fn().mockResolvedValue('approved')
  const contract = makeContract({ verificationIntent: {
    programmatic: [], judge: null, human: { gate: 'always', approvers: ['alice'] },
  } })
  const record = await new Verifier({ requestHumanApproval: requestApproval }).verify(contract, makeLoop('L1'))
  expect(record.overall).toBe('failed')
  expect(record.blocker?.code).toBe('verification_not_configured')
  expect(requestApproval).not.toHaveBeenCalled()
})
```

把 `verifier-bridge.test.ts` 的「judge-intent contract without callJudge skips judge and passes」改为断言 `overall='pending'`、`results.judge.status='pending'`、`blocker.code='judge_unavailable'`。给需要正常通过的既有用例补真实 programmatic 命令或真实 judge 分数，不能继续依赖空合同。

- [ ] **Step 2: 运行测试并确认旧实现失败**

Run: `npx vitest run custom/client/loop/__tests__/verifier.test.ts custom/server/loop/graph/__tests__/verifier-bridge.test.ts`
Expected: 空验证、judge pending、非零退出码和 human-only 用例 FAIL。

- [ ] **Step 3: 实现退出码、降级与证据判定**

在 `runProgrammatic` 中，成功路径的 `passed` 改为 `0 === check.expectedExitCode`；异常路径保留实际数值退出码并用它比较：

```ts
const exitCode = typeof err?.code === 'number' ? err.code : 1
return {
  command: check.command, exitCode, stdout,
  passed: exitCode === check.expectedExitCode,
}
```

在 `verify` 中先求 `judgeSpec = spec.judge ?? this.deps.defaultJudge ?? null`，再计算 `const declaredSelfCheck = hasDeclaredSelfCheck(spec, contract.resultTemplate.requiredFiles) || judgeSpec !== null`，并固定写 `if (!declaredSelfCheck)` 作为空合同早退。未声明自检时直接返回 failed/escalate，且不调用人工审批。judgeSpec 存在而 `callJudge` 缺席时写入 `{ model, status:'pending', reason:'judge unavailable: callJudge is not configured' }`，不得写成 null 后继续通过。

最终判定顺序固定为：实际失败优先，其次缺证据，再次 judge/人工通道 pending，最后才是 passed。先把 `needsHuman` 提升到最终判定也能读取的作用域：`const needsHuman = spec.human ? this.needsHumanGate(level, spec.human.gate, progFailed, judgeFailed) : false`。关键分支为：

```ts
if (!hasExecutedSelfCheck(record, contract.resultTemplate.requiredFiles)) {
  record.overall = 'failed'
  record.blocker = makeVerificationBlocker('verification_not_executed', '声明的自检没有产生可采信的执行证据')
} else if (judgeSpec && judgeResult?.status === 'pending') {
  record.overall = 'pending'
  record.blocker = makeVerificationBlocker('judge_unavailable', judgeResult.reason ?? 'judge unavailable')
} else if (needsHuman && !this.deps.requestHumanApproval) {
  record.overall = 'pending'
  record.blocker = makeVerificationBlocker('human_gateway_unavailable', '需要人工审批，但审批调用方未配置')
} else if (needsHuman && !humanResult) {
  record.overall = 'pending'
  record.blocker = makeVerificationBlocker('human_approval_required', '等待人工审批')
} else {
  record.overall = 'passed'
  delete record.blocker
}
```

实现时保留 failed 的优先级：programmatic、judge 实际低分、人工拒绝、requiredFiles、push 任一失败都不能进入上述 passed 分支。构造 record 时使用同一个 `makeVerificationBlocker`，不要在引擎里另造 action。

- [ ] **Step 4: 运行验证器与审批桥测试**

Run: `npx vitest run custom/client/loop/__tests__/verifier.test.ts custom/server/loop/graph/__tests__/verifier-bridge.test.ts custom/server/loop/engine/__tests__/task-completion-push-gate.test.ts`
Expected: 全部 PASS。

- [ ] **Step 5: 提交验证器批**

```bash
git add custom/server/loop/engine/verifier.ts custom/client/loop/__tests__/verifier.test.ts custom/server/loop/graph/__tests__/verifier-bridge.test.ts
git commit -m 'fix(loop): 空验证与评审降级不再判为通过'
```

---

### Task 3: 让循环级验证进入合同并守住创建 API

**Files:**
- Modify: `custom/server/loop/connectors/github-connector.ts`
- Modify: `custom/server/loop/connectors/local-git-connector.ts`
- Modify: `custom/server/loop/connectors/webhook-connector.ts`
- Modify: `custom/server/loop/controllers/loop.ts`
- Test: `custom/client/loop/__tests__/github-connector.test.ts`
- Test: `custom/client/loop/__tests__/local-git-connector.test.ts`
- Test: `custom/client/loop/__tests__/webhook-connector.test.ts`
- Test: `custom/client/loop/__tests__/loop-controller.test.ts`

**Interfaces:**
- Consumes: `cloneVerificationIntent`、`newLoopVerificationError`、`verificationIntentFromGateCommands`、`LoopInstance.verificationIntent`。
- Produces: 三个连接器的合同均携带循环级验证；POST/PATCH 对验证配置和 stopCondition 做同口径校验。

- [ ] **Step 1: 写连接器继承与 API 拒绝测试**

Webhook 的最小真实链测试为：

```ts
it('inherits loop verification intent into discovered contracts', async () => {
  const connector = new WebhookConnector()
  const loop = makeLoop()
  loop.verificationIntent = {
    programmatic: [{ command: 'npm test', expectedExitCode: 0, timeout: 60_000 }],
    judge: null, human: { gate: 'always', approvers: ['alice'] },
  }
  connector.enqueue(loop.id, { source: 'ci', eventType: 'failure', payload: {} })
  const [contract] = await connector.discover(loop)
  expect(contract?.verificationIntent).toEqual(loop.verificationIntent)
})
```

给 GitHub 和 local-git 各加同断言的真实 discover 用例，外部 fetch/git 继续沿用文件内 mock，不发网络或真实 git 请求。控制器测试先定义：

```ts
const validIntent = {
  programmatic: [{ command: 'npm test', expectedExitCode: 0, timeout: 60_000 }],
  judge: null,
  human: { gate: 'on-fail', approvers: ['alice'] },
}
const patchLoop = (id: string, body: Record<string, unknown>) => fetch(`http://127.0.0.1:${port}/api/loop/loops/${id}`, {
  method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})
```

控制器新增：

```ts
it('rejects create without self verification and accepts template gateCommands', async () => {
  const empty = await post({ id: 'loop-empty', name: 'T', goal: 'g' })
  expect(empty.status).toBe(400)
  expect(await empty.json()).toMatchObject({ error: expect.stringContaining('自检') })
  expect(created).toHaveLength(0)
})

it('rejects an explicitly blank stopCondition and invalid PATCH verification', async () => {
  const blank = await post({ id: 'loop-blank-stop', name: 'T', goal: 'g', stopCondition: '   ', verificationIntent: validIntent })
  expect(blank.status).toBe(400)
  const patch = await patchLoop('loop-existing', { verificationIntent: { programmatic: [], judge: null, human: null } })
  expect(patch.status).toBe(400)
})
```

为既有成功 POST 请求补 `validIntent`；模板含 `gateCommands: ['npm test']` 的请求继续不显式传 verificationIntent，用来验证模板回退。

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run custom/client/loop/__tests__/github-connector.test.ts custom/client/loop/__tests__/local-git-connector.test.ts custom/client/loop/__tests__/webhook-connector.test.ts custom/client/loop/__tests__/loop-controller.test.ts`
Expected: 继承和 400 用例 FAIL。

- [ ] **Step 3: 修改三个连接器**

三处统一改为：

```ts
verificationIntent: cloneVerificationIntent(loop.verificationIntent),
```

并各自添加同一 import。`resultTemplate` 与 writeBoundary 保持原样，不生成虚假产物探针。

- [ ] **Step 4: 修改 POST 与 PATCH 校验**

POST 使用：

```ts
const pattern = body.pattern ?? 'daily-triage'
if (!PATTERN_TEMPLATES[pattern]) {
  ctx.status = 400; ctx.body = { error: `Unknown loop pattern: ${String(pattern)}` }; return
}
const stopCondition = body.stopCondition === undefined
  ? PATTERN_TEMPLATES[pattern].stopConditionTemplate
  : body.stopCondition.trim()
if (!stopCondition) {
  ctx.status = 400; ctx.body = { error: 'stopCondition must not be blank' }; return
}
const verificationIntent = body.verificationIntent
  ?? (templateMeta?.gateCommands ? verificationIntentFromGateCommands(templateMeta.gateCommands) : undefined)
const verificationError = newLoopVerificationError(verificationIntent)
if (verificationError) {
  ctx.status = 400; ctx.body = { error: verificationError }; return
}
```

将 `stopCondition` 和 `verificationIntent` 写入 loop。PATCH 对显式 `stopCondition` 做相同非空校验，对显式 `verificationIntent` 调 `newLoopVerificationError`，失败时 400 且不写 store。

- [ ] **Step 5: 运行连接器、控制器与策略测试**

Run: `npx vitest run custom/client/loop/__tests__/verification-policy.test.ts custom/client/loop/__tests__/github-connector.test.ts custom/client/loop/__tests__/local-git-connector.test.ts custom/client/loop/__tests__/webhook-connector.test.ts custom/client/loop/__tests__/loop-controller.test.ts`
Expected: 全部 PASS。

- [ ] **Step 6: 提交合同与 API 批**

```bash
git add custom/server/loop/connectors custom/server/loop/controllers/loop.ts custom/client/loop/__tests__ custom/server/loop/engine/verification-policy.ts
git commit -m 'feat(loop): 循环验证要求贯穿合同与创建接口'
```

---

### Task 4: 统一 legacy 与 graph 的处置和审批恢复

**Files:**
- Modify: `custom/server/loop/engine/loop-engine.ts`
- Modify: `custom/server/loop/graph/phase-nodes.ts`
- Test: `custom/client/loop/__tests__/loop-engine.test.ts`
- Test: `custom/server/loop/graph/__tests__/phase-nodes.test.ts`

**Interfaces:**
- Consumes: `VerificationRecord.blocker.action` 与 blocker.code。
- Produces: repair/escalate/wait 在两引擎语义一致；审批恢复保留 pending，且批准不覆盖 failed。

- [ ] **Step 1: 写两引擎的坏样本测试**

legacy 复用现有 `makeLoop`、`makeMockStore` 和第二用例的合同夹具，让 verifier 返回：

```ts
const mockVerify = vi.fn().mockResolvedValue({
  contractId: 'task/test-001',
  results: { programmatic: [], judge: null, human: null },
  overall: 'failed', finalResponseGuard: false,
  blocker: { code: 'verification_not_configured', detail: 'empty', action: 'escalate' },
} as VerificationRecord)
```

执行 tick 后断言：

```ts
expect(store.updateContract).toHaveBeenCalledWith('task/test-001', expect.objectContaining({ status: 'escalated' }))
expect(events.some(e => e.type === 'loop.persisted')).toBe(false)
```

graph 用 `makeVerification('task/a', 'failed')` 加同 blocker，执行 validation 节点后断言 `updatedContracts` 含 escalated、repairQueue 为空、persistence 未调用。再加 `overall='pending'` 且 `code='judge_unavailable'` 的用例，断言不发 approval interrupt、不返工、不 persistence。审批恢复测试分别让 base 为 passed/failed/pending，断言只有 passed + approved 才能最终 passed。

- [ ] **Step 2: 运行测试并确认旧路由失败**

Run: `npx vitest run custom/client/loop/__tests__/loop-engine.test.ts custom/server/loop/graph/__tests__/phase-nodes.test.ts`
Expected: escalate 被旧实现当 repair 或普通 pending，测试 FAIL。

- [ ] **Step 3: 修改 legacy 失败路由**

给 validations 的元素增加 `action?: VerificationBlockerAction`。`runValidation` 非 passed 时复制 `record.blocker?.action`，`failType` 优先取 blocker.code；`loop.verification-complete` 同时投影 `overall: record.overall` 与 `blocker: record.blocker`。将 tick 中的失败循环改为：

```ts
for (const failure of validations.filter(v => !v.passed)) {
  if (failure.action === 'wait') {
    await this.deps.store.updateContract(failure.contractId, { status: 'submitted' } as never)
    this.deps.emitEvent({
      type: 'loop.dispatch-blocked', loopId: loop.id, contractId: failure.contractId,
      reason: 'gate_pending_human', detail: failure.failType ?? 'human_approval_required',
      ts: new Date().toISOString(),
    })
    continue
  }
  if (failure.action === 'escalate') {
    const contract = await this.deps.store.getContract(failure.contractId)
    const attempts = (contract?.attempts ?? 0) + 1
    await this.deps.store.updateContract(failure.contractId, { status: 'escalated', attempts })
    loop.stats.tasksBlocked++
    continue
  }
  await this.routeRepair(loop, failure.contractId, failure.failType)
}
```

`determineFailType` 首先返回 `record.blocker?.code`，没有 blocker 才沿用旧判定。

- [ ] **Step 4: 修改 graph 的 pending、escalate 与审批恢复**

只有同时满足 `record.overall==='pending'`、`record.blocker?.action==='wait'`、`record.blocker.code==='human_approval_required'` 且不是 resumed 时才发 approval interrupt。其余 pending 与 failed 都进入统一的非 passed 分支：

```ts
const action = record.blocker?.action ?? 'repair'
const attempts = c.attempts + 1
const escalated = action === 'escalate' || attempts >= c.maxAttempts
if (!deps.dryRun) {
  await deps.store.updateContract(c.id, {
    attempts, status: escalated ? 'escalated' : 'queued',
  })
}
if (escalated) escalatedCount++
else repairQueue.push({ source: 'validation', contractId: c.id, message: failTypeOf(record), ts: now() })
updated.push({ ...c, attempts, status: escalated ? 'escalated' : 'queued' })
```

审批恢复不再用 `approved && base.overall==='passed'` 把 pending 强转 failed：

```ts
const overall = base.overall === 'pending'
  ? 'pending'
  : outcome.approved && base.overall === 'passed' ? 'passed' : 'failed'
const blocker = base.overall !== 'passed'
  ? base.blocker
  : outcome.approved ? undefined : makeVerificationBlocker('human_rejected', '人工审批拒绝')
const resumedHuman = {
  approver: outcome.decisions[0]?.approver ?? 'resume',
  decision: outcome.approved ? 'approved' as const : 'rejected' as const,
  comment: outcome.decisions.find(d => d.comment)?.comment ?? '',
  timestamp: now(),
}
record = { ...base, overall, blocker, results: { ...base.results, human: resumedHuman } }
```

base failed 时保留原 blocker；base pending 时保留 pending 与其 blocker。`failTypeOf` 优先返回 blocker.code。`emitLoopEvent` 的 `loop.verification-complete` 同步携带 `overall: record.overall` 和 `blocker: record.blocker`，让界面能区分待审批、配置错误与实际失败。

- [ ] **Step 5: 运行两引擎及图审批相关测试**

Run: `npx vitest run custom/client/loop/__tests__/loop-engine.test.ts custom/server/loop/graph/__tests__/phase-nodes.test.ts custom/server/loop/graph/__tests__/graph-e2e.test.ts custom/server/loop/graph/__tests__/verifier-bridge.test.ts`
Expected: 全部 PASS。

- [ ] **Step 6: 提交执行引擎批**

```bash
git add custom/server/loop/engine/loop-engine.ts custom/server/loop/graph/phase-nodes.ts custom/client/loop/__tests__/loop-engine.test.ts custom/server/loop/graph/__tests__/phase-nodes.test.ts
git commit -m 'fix(loop): 两引擎统一验证处置与审批恢复语义'
```

---

### Task 5: 补齐创建向导、文案与停止条件上下文

**Files:**
- Modify: `custom/client/loop/components/LoopCreateWizard.vue`
- Modify: `custom/server/loop/graph/workspace-context.ts`
- Modify: `patches/473-client-locales-rebaseline.patch`
- Test: `custom/client/loop/__tests__/loop-create-wizard.test.ts`
- Test: `custom/server/loop/graph/__tests__/workspace-context.test.ts`

**Interfaces:**
- Consumes: Task 3 的 `LoopInstance.verificationIntent` 与创建 API 校验。
- Produces: 用户可填写命令或独立评审的创建载荷；`GRAPH-CONTEXT.md` 含停止条件。

- [ ] **Step 1: 写向导和上下文失败测试**

组件测试 mock `useLoopStore` 的 `createLoop` 与 `vue-i18n`，挂载后选择 `ci-sweeper`。为名称、目标、停止条件、自检命令、审批人分别设置 `data-testid`，测试：

```ts
expect(wrapper.find('[data-testid="loop-create-submit"]').attributes('disabled')).toBeDefined()
await wrapper.get('[data-testid="loop-goal"]').setValue('修复 CI 失败')
await wrapper.get('[data-testid="loop-stop-condition"]').setValue('目标分支 CI 全绿')
await wrapper.get('[data-testid="loop-verification-commands"]').setValue('npm test\nnpm run build')
await wrapper.get('[data-testid="loop-approvers"]').setValue('alice')
await wrapper.get('[data-testid="loop-create-submit"]').trigger('click')
expect(createLoop).toHaveBeenCalledWith(expect.objectContaining({
  stopCondition: '目标分支 CI 全绿',
  verificationIntent: {
    programmatic: [
      { command: 'npm test', expectedExitCode: 0, timeout: 60_000 },
      { command: 'npm run build', expectedExitCode: 0, timeout: 60_000 },
    ],
    judge: null,
    human: { gate: 'on-fail', approvers: ['alice'] },
  },
}))
```

另加选择独立评审的用例，填 `judgeModel='reviewer-v1'`、`judgeRubric='correctness'`、`judgeMinScore='0.7'`，断言 judge 字段进入载荷。workspace-context 用例断言文件同时含停止条件和验证命令，不能只写 `complete contract`。

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run custom/client/loop/__tests__/loop-create-wizard.test.ts custom/server/loop/graph/__tests__/workspace-context.test.ts`
Expected: 新 testid 不存在，创建载荷没有 verificationIntent，测试 FAIL。

- [ ] **Step 3: 实现向导字段与提交载荷**

form 增加：

```ts
verificationCommands: '',
useJudge: false,
judgeModel: '',
judgeRubric: 'Check correctness, missing tests, scope creep, and unverified claims.',
judgeMinScore: 0.7,
humanGate: 'on-fail' as 'always' | 'on-fail',
approvers: 'assignee',
```

`canCreate` 同时要求 name、goal、stopCondition 以及至少一条命令或完整 judge 配置。`create` 生成：

```ts
const programmatic = form.value.verificationCommands.split('\n').map(s => s.trim()).filter(Boolean)
  .map(command => ({ command, expectedExitCode: 0, timeout: 60_000 }))
const judge = form.value.useJudge ? {
  model: form.value.judgeModel.trim(), rubric: form.value.judgeRubric.trim(),
  minScore: form.value.judgeMinScore,
} : null
const verificationIntent = {
  programmatic, judge,
  human: {
    gate: form.value.humanGate,
    approvers: form.value.approvers.split(',').map(s => s.trim()).filter(Boolean),
  },
}
```

把 `verificationIntent` 加入 `store.createLoop` 载荷。把 Step 1 中的 `data-testid` 加到目标、停止条件、自检命令、审批人和提交按钮上。停止条件移到主流程，自检区显示「每行一条命令；也可启用独立评审」。`judgeMinScore` 的输入使用 `v-model.number`，保证载荷是 number 而不是字符串。独立评审不可用时阻断交付的说明放在字段旁，不写虚假可用承诺。

- [ ] **Step 4: 注入中英文文案并写停止条件**

在 `patches/473-client-locales-rebaseline.patch` 的 loop.wizard 中英文块分别加入 `verificationCommands`、`verificationHint`、`useJudge`、`judgeModel`、`judgeRubric`、`judgeMinScore`、`humanGate`、`approvers`。不直接编辑 vendor locale。

`makeInjectWorkspaceContext` 组装完成判定时使用：

```ts
const stop = loop?.stopCondition?.trim()
const evidence = contract.resultTemplate.requiredFiles.length > 0
  ? `required files: ${contract.resultTemplate.requiredFiles.join(', ')}`
  : (progCommands.length > 0 ? progCommands.join(' && ') : `complete contract ${contract.id}`)
const completionCriteria = stop ? `${stop}；验证：${evidence}` : evidence
```

- [ ] **Step 5: 运行向导、工作台与上下文测试**

Run: `npx vitest run custom/client/loop/__tests__/loop-create-wizard.test.ts custom/server/loop/graph/__tests__/workspace-context.test.ts custom/client/ia2/__tests__/loop-workflow-boundary.test.ts custom/client/ia2/__tests__/daily-workbench-coherence.test.ts`
Expected: 全部 PASS。随后运行 `node scripts/ensure-injected.mjs`，确认补丁 473 能重放到干净基线；再运行 `git diff --check -- patches/473-client-locales-rebaseline.patch`，检查补丁文本空白错误。

- [ ] **Step 6: 提交向导批**

```bash
git add custom/client/loop/components/LoopCreateWizard.vue custom/server/loop/graph/workspace-context.ts patches/473-client-locales-rebaseline.patch custom/client/loop/__tests__/loop-create-wizard.test.ts custom/server/loop/graph/__tests__/workspace-context.test.ts
git commit -m 'feat(loop): 创建向导补齐自检与停止条件配置'
```

---

### Task 6: 变异验证、隔离走查与吸收收口

**Files:**
- Modify: `docs/superpowers/specs/2026-12-02-agent-management-verification-absorption-design.md`
- Modify: `team/shared/research/absorption-ledger.md`
- Test: 全部相关 loop/graph 测试与回归矩阵

**Interfaces:**
- Consumes: Tasks 1–5 的实现与测试。
- Produces: 可复验的测试读数、真实落地成色、未验证项清单。

- [ ] **Step 1: 运行完整目标测试与类型检查**

Run:

```bash
npx vitest run custom/client/loop/__tests__ custom/server/loop/graph/__tests__ custom/server/loop/engine/__tests__ custom/__tests__/absorption-ledger.test.ts scripts/__tests__/regression-matrix.test.ts
npm run typecheck:harness
```

Expected: 全部 PASS。任何失败先分「本批引入」与「主干同红」，主干对照必须在同一 worktree 基线单独复跑，不能凭猜测豁免。

- [ ] **Step 2: 执行四个变异探针**

在仓外新建 `/tmp/aistudio-loop-mutation.cjs`。脚本先保存四个目标文件原文与 SHA-256，再按下面的逐案定义做唯一字符串替换；每案结束用保存的原文恢复，全部结束后重算摘要并断言一致。实现 Task 2 时把声明判据变量固定命名为 `declaredSelfCheck`，使第一案锚点稳定。

```js
const cases = {
  empty: {
    file: 'custom/server/loop/engine/verifier.ts',
    from: 'if (!declaredSelfCheck)', to: 'if (false)',
    test: 'custom/client/loop/__tests__/verifier.test.ts',
  },
  exitCode: {
    file: 'custom/server/loop/engine/verifier.ts',
    from: 'passed: exitCode === check.expectedExitCode', to: 'passed: exitCode === 0',
    test: 'custom/client/loop/__tests__/verifier.test.ts',
  },
  escalate: {
    file: 'custom/server/loop/graph/phase-nodes.ts',
    from: "const escalated = action === 'escalate' || attempts >= c.maxAttempts",
    to: 'const escalated = attempts >= c.maxAttempts',
    test: 'custom/server/loop/graph/__tests__/phase-nodes.test.ts',
  },
  resume: {
    file: 'custom/server/loop/graph/phase-nodes.ts',
    from: "const overall = base.overall === 'pending'\n  ? 'pending'\n  : outcome.approved && base.overall === 'passed' ? 'passed' : 'failed'",
    to: "const overall = outcome.approved && base.overall === 'passed' ? 'passed' : 'failed'",
    test: 'custom/server/loop/graph/__tests__/phase-nodes.test.ts',
  },
}
```

脚本对每案执行 `npx vitest run <test>`，要求退出码非零且输出命中对应用例名；若测试仍绿或锚点不唯一，探针自身判失败。恢复后四个文件 SHA-256 必须与探针前一致。探针脚本不放入仓库。

- [ ] **Step 3: 做隔离浏览器与图引擎走查**

用 Edge 打开隔离实例的日常工作台：空配置创建被界面和 API 双重拒绝；填 `npm test` 后创建成功，合同带同一验证命令。图引擎用合成合同分别演示空验证不 persistence、真实检查通过且人工批准后才 persistence。不得写真实看板或推远端；截图和日志放仓外，证据文本在规格中记录实际读数。

- [ ] **Step 4: 运行合并档回归**

Run: `npm run regress -- --scope merge`
Expected: 所有面 PASS；若出现环境红，记录单面复跑和主干对照，不改测试超时掩盖。

- [ ] **Step 5: 独立审查或明确缺口**

子代理配额恢复后派一路冷读，只读审查四个问题：空验证是否仍有旁路、人工批准是否可覆盖失败、两条引擎是否都消费 blocker.action、API/旧合同是否可绕开。若配额仍不可用，在规格写「独立冷读未执行」，不得以作者自审替代。

- [ ] **Step 6: 回填规格与总账**

只有真实证据满足时才把规格状态改为已实施并填测试读数。M1、M7 的坏样本与变异探针均有效时记效力落地，M8 有生产代码与测试时记机制落地；对应总账成色为 `0/1/2`、默认行为变更为「有」。任一前提未达成就按实际降级，禁止预定成色。

更新后运行：

```bash
npx vitest run custom/__tests__/absorption-ledger.test.ts scripts/__tests__/regression-matrix.test.ts
node scripts/maintenance/gen-doc-indexes.mjs --check
git diff --check -- custom patches docs team
```

- [ ] **Step 7: 提交收口**

```bash
git add docs/superpowers/specs/2026-12-02-agent-management-verification-absorption-design.md team/shared/research/absorption-ledger.md docs/manuals/aistudio-design-document-index.md
git commit -m 'docs(spec,loop): 回填验证证据闭环实施与吸收成色（L029）'
```
