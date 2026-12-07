// 守门：智能审批的会话缓存块必须位于 APPROVE 分支内。
// 缺陷形态（2026-12-06 宿主实证）：缓存块排在 verdict 赋值之前，DENY/ESCALATE 判决的 pattern 也会
// 进会话白名单，同会话再遇到同一危险命令时被直接放行。标记块存在、反向校验通过、逐字节认证都查不出
// 这种错位——只有按缩进结构看调用点落在哪个分支才行。做法：把 patches/series 里触碰 approval/gate.py
// 的 agent 面补丁按序重放到上游基线，对拼合结果断言调用位置；另用两段合成源码当变异探针，钉住
// 分析器对「排在判决之前」和「落在分支之外」两种错位确实报错。
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { routePatchTarget } from '../platform/inject/planner.mjs'

const ROOT = resolve(__dirname, '../..')
const TARGET = 'approval/gate.py'
const GATE_DIFF_RE = /^diff --git a\/approval\/gate\.py b\/approval\/gate\.py/m

// git 夹具纪律：子进程不继承调用方的 GIT_* 变量——从钩子里跑测试时它们指向别的仓库或工作树。
const childEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))

type Placement = { ok: boolean; problems: string[] }

// 只看 _smart_gate 函数体：按行缩进判断 approve_session 调用是否落在 `if verdict == "approve":` 的分支体内、
// 且排在 verdict 赋值之后。
function cachePlacement(src: string): Placement {
  const lines = src.split('\n')
  const start = lines.findIndex((l) => /^def _smart_gate\(/.test(l))
  if (start < 0) return { ok: false, problems: ['找不到 def _smart_gate('] }
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^(def |class |async def )/.test(lines[i])) { end = i; break }
  }
  const body = lines.slice(start, end)
  const idx = (re: RegExp, from = 0): number => {
    for (let i = from; i < body.length; i++) if (re.test(body[i])) return i
    return -1
  }
  const indentOf = (i: number): number => (body[i].match(/^ */) as RegExpMatchArray)[0].length
  const at = (i: number): string => (i < 0 ? '<缺失>' : `第 ${start + i + 1} 行`)

  const verdict = idx(/^\s*verdict = _smart_verdict\(/)
  const approveIf = idx(/^ *if verdict == "approve": *$/, Math.max(verdict, 0))
  const open = idx(/^ *# >>> swarm:smart-approve-session-cache >>> *$/)
  const close = idx(/^ *# <<< swarm:smart-approve-session-cache <<< *$/, Math.max(open, 0))
  const calls = body.map((l, i) => (/^ *approve_session\(session_key, pattern_key\) *$/.test(l) ? i : -1)).filter((i) => i >= 0)
  const problems: string[] = []
  if (verdict < 0) problems.push('缺 verdict = _smart_verdict(...) 赋值')
  if (approveIf < 0) problems.push('缺 if verdict == "approve": 分支')
  if (open < 0 || close < 0) problems.push('缺 swarm:smart-approve-session-cache 标记块')
  if (calls.length !== 1) problems.push(`approve_session(session_key, pattern_key) 在 _smart_gate 内应恰好 1 处，实际 ${calls.length} 处`)
  if (problems.length > 0) return { ok: false, problems }
  const call = calls[0]
  if (!(verdict < approveIf)) problems.push(`verdict 赋值（${at(verdict)}）必须排在 APPROVE 分支（${at(approveIf)}）之前`)
  if (!(approveIf < open && open < call && call < close)) problems.push(`缓存块必须整体排在 verdict 赋值（${at(verdict)}）之后：块 ${at(open)}–${at(close)}，调用点 ${at(call)}`)
  const ifIndent = indentOf(approveIf)
  let blockEnd = body.length
  for (let i = approveIf + 1; i < body.length; i++) {
    if (body[i].trim() !== '' && indentOf(i) <= ifIndent) { blockEnd = i; break }
  }
  const insideBranch = indentOf(call) > ifIndent && call < blockEnd
  if (!insideBranch) problems.push(`approve_session 调用点（${at(call)}）必须落在 APPROVE 分支体内（分支 ${at(approveIf)}，缩进 ${ifIndent}+1 以上，且在 ${at(blockEnd)} 之前）`)
  return { ok: problems.length === 0, problems }
}

function seriesNames(): string[] {
  return readFileSync(join(ROOT, 'patches/series'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
}

// 上游基线 + series 里所有触碰 approval/gate.py 的 agent 面补丁（按序、只取该文件的段）= 拼合后的 gate.py。
function replayGate(): { src: string; applied: string[] } {
  const show = spawnSync('git', ['show', `HEAD:vendor/hermes-agent/${TARGET}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: childEnv() })
  if (show.status !== 0) throw new Error(`读取上游基线 ${TARGET} 失败：${String(show.stderr).trim().slice(0, 300)}`)
  const dir = mkdtempSync(join(tmpdir(), 'agent-gate-replay-'))
  try {
    mkdirSync(dirname(join(dir, TARGET)), { recursive: true })
    writeFileSync(join(dir, TARGET), show.stdout)
    const applied: string[] = []
    for (const name of seriesNames()) {
      const path = join(ROOT, 'patches', name)
      const text = readFileSync(path, 'utf8')
      if (routePatchTarget(text) !== 'hermes-agent' || !GATE_DIFF_RE.test(text)) continue
      const r = spawnSync('git', ['apply', '--ignore-whitespace', `--include=${TARGET}`, path], { cwd: dir, encoding: 'utf8', env: childEnv() })
      if (r.status !== 0) throw new Error(`${name} 重放 ${TARGET} 失败：${String(r.stderr).trim().slice(0, 400)}`)
      applied.push(name)
    }
    return { src: readFileSync(join(dir, TARGET), 'utf8'), applied }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const HEAD_TAIL = [
  'def _smart_gate(spec, command, session_key, pattern_key, pattern_keys, description):',
  '    """doc"""',
]
const VERDICT = '    verdict = _smart_verdict(command, description, pattern_key, pattern_keys, session_key)'
const BLOCK_IN_BRANCH = [
  '    if verdict == "approve":',
  '        _reset_denials(session_key)',
  '        # >>> swarm:smart-approve-session-cache >>>',
  '        if _sc:',
  '            approve_session(session_key, pattern_key)',
  '        # <<< swarm:smart-approve-session-cache <<<',
  '        return 1',
]
const BLOCK_BEFORE_VERDICT = [
  '    # >>> swarm:smart-approve-session-cache >>>',
  '    if _sc:',
  '        approve_session(session_key, pattern_key)',
  '    # <<< swarm:smart-approve-session-cache <<<',
]
const BLOCK_OUTSIDE_BRANCH = [
  '    if verdict == "approve":',
  '        _reset_denials(session_key)',
  '        return 1',
  '    # >>> swarm:smart-approve-session-cache >>>',
  '    if _sc:',
  '        approve_session(session_key, pattern_key)',
  '    # <<< swarm:smart-approve-session-cache <<<',
]
const GOOD_SRC = [...HEAD_TAIL, VERDICT, ...BLOCK_IN_BRANCH, '    return 2'].join('\n')

describe('agent 补丁：智能审批会话缓存块的位置', () => {
  it('分析器正例：缓存块在 APPROVE 分支内、排在判决之后 → 通过', () => {
    expect(cachePlacement(GOOD_SRC)).toEqual({ ok: true, problems: [] })
  })

  it('变异探针一：缓存块挪到判决之前 → 报错（合成源码，钉住分析器看得见这种错位）', () => {
    const bad = [...HEAD_TAIL, ...BLOCK_BEFORE_VERDICT, VERDICT, ...BLOCK_IN_BRANCH.slice(0, 2), '        return 1', '    return 2'].join('\n')
    const r = cachePlacement(bad)
    expect(r.ok).toBe(false)
    expect(r.problems.join('；')).toContain('缓存块必须整体排在 verdict 赋值')
  })

  it('变异探针二：缓存块与分支同缩进、落在分支之外 → 报错', () => {
    const bad = [...HEAD_TAIL, VERDICT, ...BLOCK_OUTSIDE_BRANCH, '    return 2'].join('\n')
    const r = cachePlacement(bad)
    expect(r.ok).toBe(false)
    expect(r.problems.join('；')).toContain('必须落在 APPROVE 分支体内')
  })

  it('patches/series 重放到上游基线后，approval/gate.py 的缓存块在 APPROVE 分支内', () => {
    const { src, applied } = replayGate()
    expect(applied.length, 'series 里应有补丁携带会话缓存块；为 0 说明基线已原生携带或该功能被整体移除，需人工确认后更新本测试').toBeGreaterThan(0)
    const r = cachePlacement(src)
    expect(r.problems, `重放序列：${applied.join(' → ')}`).toEqual([])
  })
})
