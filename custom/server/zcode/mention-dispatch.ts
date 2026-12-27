// overlay[zcode] R4-P3 · 第一批吸收 #7：@mention A2A 派单总线（最小面）。
//
// 吸收自 multica @mention 总线语义（docs/upstream-analysis/multica.md §3.1：
// 逐 mention 解析目标→鉴权→运行时就绪→pending 去重→每 mention 一条 dispatch
// outcome 带 reason code；评论即总线全程留痕）：
//   @<agent>   = 派发一次 zcode 引擎 run（createSession + sendText 命令）
//   @squad/<名> = squad leader 协议（squad-protocol.ts）：只派 leader，简报式委托
//   单 pending 槽：(workspace,agent) 活跃期间后续派单 → coalesced（文本并入，
//   不另起 run）——multica 单 pending 槽语义。槽占用按 (workspace,agent) 串行化，
//   并发派单不双跑（P-A(c)）。
// outcome reason 全部走 dispatch-reasons.ts 词表；run 可追溯 = outcome 携带
// sessionId + commandId，并联动会话投影（watchSession）。
//
// 判定同源（P-A(d)）：写路径 dispatchOne 与预演 will-enqueue.ts 共用 planDispatch
// 这一份纯判定核（目标解析→known/deferred→自触发→派单门/能力读数→槽→可达性），
// 预演不再与写路径各判各的（曾实测漂移：leader 在 deferred 名单/引擎离线时预演说「将起跑」）。
//
// 命令信封契约：upstream/zcode packages/shared/src/zcode-protocol-v4/command.ts:323
// commandEnvelopeSchema（commandId uuid v7 风格客户端生成、createSession 时
// sessionId=null、sendText payload={text,...}）。
import { sessionModeOf } from '../permmodes/session-mode-store'
import { synthesizeExempted } from '../approval-ledger/ledger-store'
import { fourModeOf, type ModeId } from '../executioncontract/index'
import { zcodeNativeMode } from '../executioncontract/mode-policy'
import { ENGINE_MODE_MAP } from '../permmodes/permission-modes'
import { effectiveModeForOrigin, isDispatchOrigin, slotAcceptsOrigin, type DispatchOrigin } from './dispatch-origin'
import { randomUUID } from 'crypto'
import { appendEvidence } from '../evidence/evidence-store'
import { fetchTaskTitleByTaskId } from '../governance/governance-analytics'
import { fewshotRerank, rerankInjectLine } from '../eval/fewshot-rerank'
import { listLedger } from '../eval/flywheel'
import { admitDispatch, capacityFromEnv } from './dispatch-capacity'
import { coerceDispatchReasonCode, type DispatchReasonCode } from './dispatch-reasons'
import { evaluateTeamStop, type TeamStopFacts } from './team-stop'
import { collectTeamStopFacts } from './team-stop-facts'
import { registerEntry } from '../taskledger/taskledger-store'
import { fetchTaskTitleAndBodyByTaskId } from '../kanban/dispatch-readiness'
import { assessTaskCapabilityReadiness } from '../capabilitypool/readiness'
import type { CapabilityReadiness } from '../capabilitypool/types'
import { assessUnitDispatchGate, readUnitGateFacts, type UnitGateVerdict } from '../agentidentity/dispatch-gate'
import {
  resolveSquad, isSelfTrigger, buildSquadBriefing, recordEvaluation,
  type SquadDefinition,
} from './squad-protocol'

export interface MentionToken {
  raw: string
  target: string
  kind: 'agent' | 'squad'
}

/** 去掉尾随句号：'@zcode.' 是句尾标点不是名字的一部分（'@zcode.' → 'zcode'）。 */
const TRAILING_DOTS = /\.+$/

/**
 * 解析 @mention：@word / @word-word / @squad/name（按出现顺序去重）。裸 @ 不匹配。
 * 词中/邮箱/路径形态不当 mention：@ 前一字符是 [A-Za-z0-9._%+-/] 时跳过（'a@b.com'、'x@y'、
 * 'https://host/@name'）。代码块、行内代码、链接地址里的 @ 不触发（2026-12-27 吸收 L063：
 * 示例代码里写 @zcode 被当成真派单；Multica 按语法树只收链接节点，这里先遮掉同类区域）。
 */
export function parseMentions(text: string): MentionToken[] {
  const out: MentionToken[] = []
  const seen = new Set<string>()
  const source = maskNonMentionRegions(text)
  const re = /@squad\/([A-Za-z0-9][A-Za-z0-9._-]*)|@([A-Za-z0-9][A-Za-z0-9._-]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(source)) !== null) {
    // 邮箱/词中/路径形态过滤：'联系 a@b.com' 的 '@b.com' 不是 mention
    const prev = m.index > 0 ? source[m.index - 1] : ''
    if (/[A-Za-z0-9._%+/-]/.test(prev)) continue
    if (m[1] !== undefined) {
      const target = m[1].replace(TRAILING_DOTS, '')
      const key = `squad/${target}`
      if (!seen.has(key)) { seen.add(key); out.push({ raw: m[0].replace(TRAILING_DOTS, ''), target, kind: 'squad' }) }
    } else if (m[2] !== undefined) {
      const target = m[2].replace(TRAILING_DOTS, '')
      if (!seen.has(target)) { seen.add(target); out.push({ raw: m[0].replace(TRAILING_DOTS, ''), target, kind: 'agent' }) }
    }
  }
  return out
}

const MASK = ' '

/**
 * 遮掉不产生触发的区域：围栏代码块（含引用块里的）、缩进代码块、行内代码、链接地址、自动链接、
 * 裸网址与引用式链接定义的地址。输出与输入等长、换行位置不变，所以遮完再跑正则时
 * 「@ 前一个字符」的判断照常成立（被遮区域里的 @ 前面是空格，但区域本身已被清空）。
 * 引用块里的普通文字（> @name）刻意不遮，保持可触发。
 */
export function maskNonMentionRegions(text: string): string {
  return maskInline(maskBlocks(text))
}

/** 行首缩进的列数：空格记 1，制表符进到 4 的整数倍。 */
function indentColumns(line: string): number {
  let col = 0
  for (const ch of line) {
    if (ch === ' ') col += 1
    else if (ch === '\t') col += 4 - (col % 4)
    else break
  }
  return col
}

function blank(line: string): string {
  return MASK.repeat(line.length)
}

// 列表项起始行：可选缩进、项目符号或序号、空白（或行尾）。
const LIST_ITEM = /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/

/** 列表项内容的起始列（项目符号之后的正文从哪一列开始）；不是列表项返回 -1。 */
function listContentColumns(line: string): number {
  const m = LIST_ITEM.exec(line)
  if (!m) return -1
  const markerEnd = m[1].length + m[2].length
  const gap = line.length > markerEnd ? indentColumns(line.slice(markerEnd)) : 1
  return indentColumns(m[1]) + m[2].length + Math.max(gap, 1)
}

/** 块级：围栏代码块与缩进代码块整行遮掉。 */
function maskBlocks(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  let fence: { ch: string; len: number; quoted: boolean } | null = null
  let codeMin = 4
  let indented = false
  // 缩进代码块不能打断段落：只在文档开头或空行之后才能开始
  let afterBlank = true
  // 最近一个列表项的内容起始列（不在列表里为 -1）。列表项里的段落空行之后，正文相对项目符号
  // 再缩进四格才是代码块——绝对缩进满四格只是列表项的续行或子项，不能当代码遮掉。
  let listContent = -1
  for (const line of lines) {
    const body = line.trimEnd()
    // 引用块里的围栏：去掉行首的引用标记再判开关；围栏只在同一层（引用块内或引用块外）闭合。
    // 引用块内没闭合的围栏因此会遮到文末——比通用标记规范保守（规范里引用块在空行处结束），
    // 宁可少触发一次，不可把代码当成派单。
    const quoted = body.replace(/^ {0,3}(?:> ?)+/, '')
    const inQuote = quoted !== body
    if (fence) {
      out.push(blank(line))
      const close = /^(`{3,}|~{3,})/.exec(quoted)
      if (close && inQuote === fence.quoted && close[1][0] === fence.ch && close[1].length >= fence.len) fence = null
      continue
    }
    const open = /^(`{3,}|~{3,})(.*)$/.exec(quoted)
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { ch: open[1][0], len: open[1].length, quoted: inQuote }
      out.push(blank(line))
      continue
    }
    const isBlank = body.length === 0
    const col = indentColumns(line)
    let blockStart = afterBlank
    if (indented) {
      if (isBlank || col >= codeMin) {
        out.push(blank(line))
        continue
      }
      // 代码块到这一行结束；代码块不能被惰性续行，这一行是新块的开始
      indented = false
      blockStart = true
    }
    if (isBlank) {
      out.push(line)
      afterBlank = true
      continue
    }
    // 新块回到比列表项内容更靠左：列表到此结束
    if (blockStart && listContent >= 0 && col < listContent) listContent = -1
    if (blockStart && col >= 4 && col >= listContent + 4) {
      codeMin = listContent + 4
      indented = true
      out.push(blank(line))
      continue
    }
    const item = listContentColumns(line)
    if (item >= 0) listContent = item
    afterBlank = false
    out.push(line)
  }
  return out.join('\n')
}

/** 行内：等长反引号串包住的代码、自动链接、内联链接与图片的目标地址、裸网址、引用式链接定义的地址。 */
function maskInline(text: string): string {
  const chars = text.split('')
  const n = chars.length
  const blankRange = (from: number, to: number): void => {
    for (let i = from; i < to; i++) if (chars[i] !== '\n') chars[i] = MASK
  }
  const lineEndAt = (from: number): number => {
    const k = text.indexOf('\n', from)
    return k < 0 ? n : k
  }
  let i = 0
  while (i < n) {
    const ch = chars[i]
    if (ch === '`') {
      let j = i
      while (j < n && chars[j] === '`') j++
      const len = j - i
      let close = -1
      let k = j
      while (k < n) {
        if (chars[k] === '\n') {
          // 行内代码不跨空行：中间隔了空段的两个反引号是各自落单的字面量
          let q = k + 1
          while (q < n && chars[q] === ' ') q++
          if (q >= n || chars[q] === '\n') break
          k++
          continue
        }
        if (chars[k] === '`') {
          let m = k
          while (m < n && chars[m] === '`') m++
          if (m - k === len) { close = k; break }
          k = m
        } else {
          k++
        }
      }
      // 找不到等长闭合时这串反引号是字面量，不遮
      if (close < 0) { i = j; continue }
      blankRange(i, close + len)
      i = close + len
      continue
    }
    if (ch === '<') {
      const auto = /^<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^<>\s]*>/.exec(text.slice(i))
      if (auto) {
        blankRange(i, i + auto[0].length)
        i += auto[0].length
        continue
      }
      i++
      continue
    }
    if (ch === 'h') {
      // 裸网址（含查询串）：网址里的 @ 不是在叫人
      const url = /^https?:\/\/[^\s<>"'`]+/.exec(text.slice(i))
      if (url) {
        blankRange(i, i + url[0].length)
        i += url[0].length
        continue
      }
      i++
      continue
    }
    if (ch === ']' && chars[i + 1] === '(') {
      // 目标地址与可选标题：括号最多计两层嵌套，反斜杠转义的括号不计
      let depth = 0
      let k = i + 1
      let end = -1
      for (; k < n; k++) {
        const c = chars[k]
        if (c === '\\') { k++; continue }
        if (c === '\n') break
        if (c === '(') depth++
        else if (c === ')') {
          depth--
          if (depth === 0) { end = k; break }
        }
      }
      if (end < 0) { i++; continue }
      blankRange(i + 2, end)
      i = end + 1
      continue
    }
    if (ch === ']' && chars[i + 1] === ':') {
      // 引用式链接定义 [标签]: 地址 "可选标题"。只有标签从行首开始（最多缩进三格）、且冒号之后
      // 只有地址与可选标题时才算定义。行中的「错误 [EACCES]: @name」「任务 [A-1]: @name」不是定义，
      // 后面的 @ 照常可触发。
      // 标签段连右方括号一起取（i 指向右方括号，切片右端要越过去）
      const lineStart = text.lastIndexOf('\n', i - 1) + 1
      if (/^ {0,3}\[[^\]\n]*\]$/.test(text.slice(lineStart, i + 1))) {
        const end = lineEndAt(i + 1)
        if (/^:\s*\S+(\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*$/.test(text.slice(i + 1, end))) {
          blankRange(i + 2, end)
          i = end
          continue
        }
      }
    }
    i++
  }
  return chars.join('')
}

export interface DispatchEnginePort {
  probe(): Promise<boolean>
  createSession(params: { workspacePath: string; config?: { mode?: string } }): Promise<{ session: { sessionId: string } }>
  sendCommand(params: { workspacePath: string; envelope: Record<string, unknown> }): Promise<{ status: string; reasonCode?: string }>
}

export interface MentionOutcome {
  type: 'mention.outcome'
  workspaceId: string
  target: string
  mentionKind: 'agent' | 'squad'
  /** squad 委托的执行 leader（P-D(b) 信封对称：外层统一 mentionKind:'squad'、target=squad 名，leader 独立字段）。 */
  leader?: string
  reason: DispatchReasonCode
  /** 判定来源（Agnes 吸收批二遗留，2026-11-21）：与 DispatchPlan.source 同源透传；恒 'rule'。 */
  source?: 'rule'
  /** 决策回执键（Agnes 吸收批二遗留）：倒查派发台账/审计的规范键（commandId 优先，仅 sessionId 时回落）；
   *  reject 无引擎 id 时缺席。与 dispatch-ledger 的 commandId>sessionId 归因优先级同口径。 */
  decisionRef?: string
  detail?: string
  sessionId?: string
  commandId?: string
  /** 关联看板任务卡（t_xxx，进度可感知链）：入参透传，供 task 级推送房间与进度聚合。 */
  taskId?: string
  /** 派发来源（spec 2026-12-03-dispatch-origin-friction-discovery-impl.md D1）：简报文本是谁写的。 */
  origin: DispatchOrigin
  /** 来源降档命中（external_text 且会话档 yolo/未配置 → guarded 建会话）。缺席=未降档。 */
  downgraded?: boolean
  at: number
}

export interface MentionDispatchOptions {
  engine: DispatchEnginePort
  clientId: string
  /** 【废弃，走 dispatch 参数】构造器级派单发起者：自触发抑制按请求取发起者
   * （engine-controller 从 ctx.state.user 取，per-request 生效）；此字段仅缺省回退兼容。 */
  mentionAuthor?: string
  /** 可派发 agent 名单（默认 ['zcode']；非名单内 → target_unavailable）。 */
  knownAgents?: string[]
  /** 已知名单内但非 zcode 引擎的 agent → deferred（P5 吸收后并入本总线）。 */
  deferredAgents?: string[]
  /**
   * pending 槽 TTL ms（默认 30 分钟）。TTL 语义（P-F(b) 如实说明）：到期即释放槽、
   * 允许重派新 run。投影事件面（session-projection.ts ProjectionEvent）没有 run 完成
   * 信号，无从探「旧 run 是否仍在跑」——长任务跑超 TTL 时重派会另起 run 并发写同一
   * 工作区（双写风险）。这是按时间兜底的已知局限：长任务请调大本值或用 releaseRun
   * 手动收口，等会话生命周期暴露 run 完成事件再接自动释放，不臆造事件名。
   */
  pendingTtlMs?: number
  now?: () => number
  onOutcome?: (outcome: MentionOutcome) => void
}

interface PendingRun {
  sessionId: string
  since: number
  coalesced: string[]
  /** 建会话时实际使用的四挡档位（null=未传 config）；决定活跃槽能否接纳 external_text 并入。 */
  mode: ModeId | null
}

export interface DispatchParams {
  workspacePath: string
  text: string
  /** 派单发起者（自触发抑制判定；缺省回退构造器字段，再缺省视为系统发起不禁停）。 */
  mentionAuthor?: string
  /** 关联看板任务卡 ID（可选）：透传到 MentionOutcome/台账/task 级推送房间（zcode:<ws>:t:<taskId>）。 */
  taskId?: string
  /**
   * 派发来源，必填（spec D3）：human=聊天里的人；external_text=聊天之外任何人可写的文本（webhook 载荷、
   * git 提交标题）；internal_task=仓内结构化事实（任务卡、文件路径、看板列事件）。不给缺省值——
   * 可选字段加缺省等于「忘了传就放行」；三个派发方在编译期各自声明。
   */
  origin: DispatchOrigin
}

// ── 纯判定核（P-A(d)）────────────────────────────────────────────────────────
// 写路径（dispatchOne）与预演（will-enqueue.ts willEnqueueRun）共用这一份判定序，
// 单一事实源，杜绝两套判定漂移：目标解析（squad→leader）→ known/deferred 档 →
// 自触发抑制 → 执行单元派单门/能力读数 → pending 槽 → 引擎可达性。纯函数零副作用，
// 事实由 PlanFacts 注入。

export interface PlanFacts {
  knownAgents: ReadonlySet<string>
  deferredAgents: ReadonlySet<string>
  /** 当前 pending 槽（slotKey → since），过期槽不算活跃。 */
  pendingSince: ReadonlyMap<string, number>
  pendingTtlMs: number
  now: number
  /**
   * 进程级并发准入事实（2026-11-03 DeerFlow capacity 吸收轮；缺省=不拦，存量行为不变）。
   * runningTotal 由调用方注入（本文件不自己数在跑 run，避免与 pending 槽双事实源）。
   */
  capacity?: { runningTotal: number; maxRunning: number; policy?: 'reject' | 'queue'; waitedMs?: number; queueTimeoutMs?: number }
  /** 团队级停止事实（2026-11-12 handbook 吸收；缺省=不评团队条件）。 */
  team?: TeamStopFacts
  /**
   * 执行单元派单门读数（2026-11-24 数字员工批一；键为实际执行目标 runsFor）。decision=block
   * 即拦（unit_gate）；skipped（未绑定）/unknown（台账不可读）/pass 不拦。由写路径 dispatch
   * 与预演入口（engine-controller /mention/preview）经 collectUnitGate 采集注入。
   */
  unitGate?: ReadonlyMap<string, UnitGateVerdict>
  /** 能力读数（dispatch 带 taskId 且任务声明能力需求时采集；缺省=不评能力硬门）。 */
  capabilityReadiness?: CapabilityReadiness | null
}

export interface PlanRequest {
  token: { target: string; kind: 'agent' | 'squad' }
  workspacePath: string
  mentionAuthor?: string
  /** 引擎可达性事实（写路径 probe 后传入；预演传探测结果）。 */
  engineOnline: boolean
}

export interface DispatchPlan {
  /** reject=不起跑；coalesce=并入活跃 run；start=起新 run。 */
  action: 'reject' | 'coalesce' | 'start'
  /** 判定命中 reason（reject 即 outcome reason；coalesce→coalesced；start 成功→queued）。 */
  reason: DispatchReasonCode
  /** 判定来源（Agnes 吸收批二遗留，2026-11-21）：派单判定是确定性纯函数，恒 'rule'；
   *  字段留作将来接入席位快路径时的区分位（seatMode 五条件回交已在 judgment 域）。 */
  source: 'rule'
  /** 实际执行 agent（squad=leader；agent=自身）——pending 槽按它归位。 */
  runsFor: string
  squad?: { name: string; leader: string; members: string[] }
  detail: string
  /** 非拦截态下的团队停止告警（enforce 关闭时只记录，不改变 action）。 */
  warnings?: string[]
}

/** 派单落到的执行 agent（squad=leader）；槽锁键与预演 runsFor 同源，防两处漂移。 */
export function resolveRunsFor(token: { target: string; kind: 'agent' | 'squad' }): string {
  if (token.kind !== 'squad') return token.target
  return resolveSquad(token.target)?.leader ?? token.target
}

/** 执行 agent 的会话档归一成四挡（ENGINE_MODE_MAP → zcodeNativeMode）；未配置=null（引擎默认）。 */
function modeOfAgent(agent: string): ModeId | null {
  const smode = sessionModeOf(agent)
  return smode ? zcodeNativeMode(ENGINE_MODE_MAP[smode]) : null
}

/**
 * 门读数采集（2026-11-24 数字员工批一）：对 mentions 的每个实际执行目标（agent=自身、
 * squad=leader）按 targetKind:'agent' 求门读数，键=runsFor（与 planDispatch 查找键同源）。
 * 写路径 dispatch 与预演入口（engine-controller /mention/preview）共用本函数，保证预演与
 * 写路径看到的是同一份门事实。
 * 逐目标隔离采集（审查挂账3/6）：此前整个循环包在一个 try 里，任一目标读取抛错即
 * 丢弃整张读数表（已成功采集的读数一并丢失）。现单目标失败只影响该目标——按门自身
 * 的 fail-soft 口径记 unknown（ledger_unavailable，不拦），成功目标读数保留。
 */
export function collectUnitGate(mentions: MentionToken[]): Map<string, UnitGateVerdict> {
  const map = new Map<string, UnitGateVerdict>()
  for (const token of mentions) {
    const runsFor = resolveRunsFor(token)
    if (map.has(runsFor)) continue
    try {
      map.set(runsFor, assessUnitDispatchGate(readUnitGateFacts(runsFor, 'agent')))
    } catch (err) {
      console.warn(`[mention-dispatch] 派单门读数采集异常（不阻断派发，目标 ${runsFor} 记 unknown）：${err instanceof Error ? err.message : String(err)}`)
      map.set(runsFor, { target: runsFor, applicable: false, decision: 'unknown', reasons: ['ledger_unavailable'] })
    }
  }
  return map
}

export function planDispatch(req: PlanRequest, facts: PlanFacts): DispatchPlan {
  const { token, workspacePath } = req
  let runsFor = token.target
  let squad: DispatchPlan['squad']
  let warnings: string[] | undefined
  if (token.kind === 'squad') {
    const def: SquadDefinition | null = resolveSquad(token.target)
    if (!def) {
      return { action: 'reject', reason: 'target_unavailable', source: 'rule', runsFor: '-', detail: `未知 squad：${token.target}` }
    }
    squad = { name: token.target, leader: def.leader, members: def.members }
    runsFor = def.leader
  }
  const wrap = (plan: Omit<DispatchPlan, 'runsFor' | 'squad' | 'warnings' | 'source'>): DispatchPlan => ({
    ...plan,
    source: 'rule',
    runsFor,
    squad,
    ...(warnings ? { warnings } : {}),
  })

  // 1) known/deferred 档（与构造器同语义：deferred 隐含已知，先于未知判定）。
  const known = facts.deferredAgents.has(runsFor) || facts.knownAgents.has(runsFor)
  if (!known) return wrap({ action: 'reject', reason: 'target_unavailable', detail: `未知 agent：${runsFor}` })
  if (facts.deferredAgents.has(runsFor)) {
    return wrap({ action: 'reject', reason: 'deferred', detail: '非 zcode 引擎 agent 走 hermes 旧链（P5 后并入）' })
  }
  // 2) 自触发抑制（仅 squad 委托：leader @ 自己的 squad）。
  if (squad && req.mentionAuthor) {
    const def = resolveSquad(squad.name)
    if (def && isSelfTrigger(def, req.mentionAuthor)) {
      return wrap({ action: 'reject', reason: 'self_trigger_suppressed', detail: `leader ${squad.leader} @ 自己的 squad，不再触发` })
    }
  }
  // 2.3) 执行单元派单门（2026-11-24 数字员工批一）：已绑定单元在未准入/变更中/已退役/
  // 责任卡失效时不接新派单；未绑定（skipped）与台账不可读（unknown）不拦（fail-soft）。
  const gate = facts.unitGate?.get(runsFor)
  if (gate?.decision === 'block') {
    return wrap({ action: 'reject', reason: 'unit_gate', detail: gate.reasons.join('；') })
  }
  // 门通过后的能力硬门：全池无供给 → 拒；供给紧张 → 只追加告警。未绑定目标（门非 pass）
  // 维持只警告——能力硬门只约束已准入执行单元（规格：存量未绑定行为不变）。
  if (gate?.decision === 'pass' && facts.capabilityReadiness) {
    const readiness = facts.capabilityReadiness
    if (readiness.decision === 'block') {
      return wrap({ action: 'reject', reason: 'capability_block', detail: `能力池无供给：${readiness.reasons.join('；')}` })
    }
    if (readiness.decision === 'warn') {
      warnings = [...(warnings ?? []), `能力读数 warn：${readiness.reasons.join('；')}`]
    }
  }
  // 2.5) 团队级停止条件（2026-11-12 handbook 吸收）：enforce 才 reject，否则只告警。
  if (facts.team) {
    const teamStop = evaluateTeamStop(facts.team)
    if (teamStop.stop) {
      const detail = `团队停止条件 ${teamStop.code}：${teamStop.reason}`
      if (facts.team.enforce) {
        return wrap({ action: 'reject', reason: 'team_stop', detail })
      }
      // 追加而非整体覆盖：能力紧张等先前追加的告警不得被团队停止告警冲掉（审查挂账1/6）
      warnings = [...(warnings ?? []), detail]
    }
  }
  // 3) pending 槽：活跃 → 并入；过期 → 放行重派（TTL 语义见 MentionDispatchOptions.pendingTtlMs）。
  const since = facts.pendingSince.get(`${workspacePath}::${runsFor}`)
  const slotActive = since !== undefined && facts.now - since < facts.pendingTtlMs
  if (slotActive) return wrap({ action: 'coalesce', reason: 'coalesced', detail: `并入 ${runsFor} 活跃 run（不另起）` })
  // 4) 引擎可达性。
  if (!req.engineOnline) {
    return wrap({ action: 'reject', reason: 'runtime_offline', detail: 'zcode 引擎（:3030）不可达，稍后重派或先起引擎' })
  }
  // 5) 进程级并发准入（缺省不拦）：上限已满按策略排队/拒绝。
  if (facts.capacity) {
    const cap = admitDispatch(facts.capacity)
    if (cap.action === 'reject') {
      return wrap({ action: 'reject', reason: cap.reason ?? 'capacity_exhausted', detail: cap.detail })
    }
    if (cap.action === 'queue') {
      return wrap({ action: 'reject', reason: 'deferred', detail: cap.detail })
    }
  }
  return wrap({ action: 'start', reason: 'queued', detail: `将起跑（${runsFor}）` })
}

export class MentionDispatchService {
  private readonly engine: DispatchEnginePort
  private readonly clientId: string
  private readonly known: Set<string>
  private readonly deferred: Set<string>
  private readonly pendingTtlMs: number
  private readonly now: () => number
  private readonly onOutcome: (o: MentionOutcome) => void
  private readonly mentionAuthor: string | undefined
  private readonly pending = new Map<string, PendingRun>()
  /** 槽锁（P-A(c)）：同 (workspace,agent) 的派单串行化，堵 check-and-set 之间的 await 窗口。 */
  private readonly slotLocks = new Map<string, Promise<unknown>>()

  constructor(opts: MentionDispatchOptions) {
    this.engine = opts.engine
    this.clientId = opts.clientId
    this.known = new Set(opts.knownAgents ?? ['zcode'])
    this.deferred = new Set(opts.deferredAgents ?? [])
    // deferred = 「已知名单内但走旧链」——隐含已知，命中 deferred 分支而非 target_unavailable。
    for (const d of this.deferred) this.known.add(d)
    this.pendingTtlMs = opts.pendingTtlMs ?? 30 * 60_000
    this.now = opts.now ?? Date.now
    this.onOutcome = opts.onOutcome ?? (() => {})
    this.mentionAuthor = opts.mentionAuthor
  }

  /**
   * 派单入口：逐 mention 产出 outcome（multica 语义：每个 mention 一条，
   * 部分失败不影响其余）。无 mention 返回空数组。
   * 成功路径同步登记统一任务生命周期账本（wx 挂账 #7 接线；fail-soft 不阻断派发）。
   */
  async dispatch(params: DispatchParams): Promise<MentionOutcome[]> {
    // 来源校验先于一切副作用（spec D3）：缺来源或词表外的值在触引擎前抛出，不留放行缺省。
    if (!isDispatchOrigin(params.origin)) {
      throw new TypeError(`dispatch 缺少合法 origin（${['human', 'external_text', 'internal_task'].join('|')}），收到：${String(params.origin)}`)
    }
    // 能力读数先取（带 taskId 且任务声明能力需求才评）：结果随事实注入判定核——
    // 门 pass 后 block 是硬拒（capability_block），warn 只追加告警；未绑定目标不评硬门。
    let capabilityReadiness: CapabilityReadiness | null = null
    if (params.taskId) {
      const snapshot = await fetchTaskTitleAndBodyByTaskId(params.taskId).catch(() => null)
      if (snapshot?.required_capabilities?.length) {
        capabilityReadiness = assessTaskCapabilityReadiness({ requiredTags: snapshot.required_capabilities, assignee: snapshot.assignee })
        if (capabilityReadiness.decision !== 'pass') {
          console.warn(`[mention-dispatch] 能力读数 ${capabilityReadiness.decision}（绑定单元的硬拦截由判定核裁）：${capabilityReadiness.reasons.join('；')}`)
        }
      }
    }
    const tokens = parseMentions(params.text)
    // 门读数按实际执行目标（agent=自身、squad=leader）采集，一次派发一份，同批 mention 共用；
    // 读盘一次以上纯浪费（台账在一次派发内不会变）。注意这里只传门/能力两维事实——
    // pending 槽等易变事实必须逐 mention 取活值（单 pending 槽：同批第二 mention 要看见
    // 第一 mention 落的槽，预合并 coalesced），见 dispatchLocked。
    const extra: Partial<Pick<PlanFacts, 'unitGate' | 'capabilityReadiness'>> = {
      unitGate: collectUnitGate(tokens),
      capabilityReadiness,
    }
    const outcomes: MentionOutcome[] = []
    for (const token of tokens) {
      outcomes.push(await this.dispatchOne(params, token, extra))
    }
    for (const o of outcomes) registerMentionLedger(o)
    return outcomes
  }

  /**
   * 释放 pending 槽（管理面/测试用）。幂等。
   * 现状：暂无生产调用方，pending 槽只靠 TTL（默认 30 分钟）到期释放。没有接会话
   * 生命周期自动释放的依据：投影事件面（session-projection.ts ProjectionEvent）只有
   * session.upserted / session.removed / conversation.frame / projection.status，没有
   * run 完成或 phase 信号——session.removed 表示会话消失而非 run 结束，接上去会在 run
   * 进行中误放槽（后续 @mention 会另起 run 并发写同一工作区）。等会话生命周期暴露
   * 明确的 run 完成事件再接线，不臆造事件名。
   */
  releaseRun(workspacePath: string, agent: string): boolean {
    return this.pending.delete(this.slotKey(workspacePath, agent))
  }

  pendingSnapshot(): Array<{ workspacePath: string; agent: string; sessionId: string; since: number; coalescedCount: number }> {
    return [...this.pending.entries()].map(([key, run]) => {
      const [workspacePath, agent] = key.split('::')
      return { workspacePath, agent, sessionId: run.sessionId, since: run.since, coalescedCount: run.coalesced.length }
    })
  }

  /**
   * 只读判定快照（P-A(d)）：预演面（/mention/preview）共用判定核的事实输入。
   * 取代对私有字段的反射强转——新增字段在此收口，快照即契约。
   * extra（2026-11-24 数字员工批一）：门读数/能力读数由调用方采集后原样并入；
   * 无参调用行为不变（unitGate/capabilityReadiness 缺席=判定核不评这两门）。
   */
  planFacts(extra?: Partial<Pick<PlanFacts, 'unitGate' | 'capabilityReadiness'>>): PlanFacts {
    return {
      knownAgents: new Set(this.known),
      deferredAgents: new Set(this.deferred),
      pendingSince: new Map([...this.pending.entries()].map(([k, v]) => [k, v.since] as const)),
      pendingTtlMs: this.pendingTtlMs,
      now: this.now(),
      // 进程级准入：活跃 pending 槽数即「本进程在跑的派单」下界（保守，不含别处起的 run）
      capacity: capacityFromEnv(process.env, this.pending.size),
      ...(extra ?? {}),
    }
  }

  private slotKey(workspacePath: string, agent: string): string {
    return `${workspacePath}::${agent}`
  }

  /** 同槽串行化（P-A(c)）：前一个派单（含引擎往返 await）落定后下一个才进判定。 */
  private async withSlotLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.slotLocks.get(key) ?? Promise.resolve()
    const run = prev.then(() => fn())
    const tail = run.then(() => undefined, () => undefined)
    this.slotLocks.set(key, tail)
    try {
      return await run
    } finally {
      if (this.slotLocks.get(key) === tail) this.slotLocks.delete(key)
    }
  }

  private async dispatchOne(
    params: DispatchParams,
    token: MentionToken,
    extra: Partial<Pick<PlanFacts, 'unitGate' | 'capabilityReadiness'>>,
  ): Promise<MentionOutcome> {
    // 锁键 = (workspace, 实际执行 agent)：squad token 与 @leader 共享同一槽、同一把锁。
    return this.withSlotLock(this.slotKey(params.workspacePath, resolveRunsFor(token)), () => this.dispatchLocked(params, token, extra))
  }

  private async dispatchLocked(
    params: DispatchParams,
    token: MentionToken,
    extra: Partial<Pick<PlanFacts, 'unitGate' | 'capabilityReadiness'>>,
  ): Promise<MentionOutcome> {
    const base = {
      type: 'mention.outcome' as const,
      workspaceId: params.workspacePath,
      target: token.target,
      mentionKind: token.kind,
      ...(params.taskId ? { taskId: params.taskId } : {}),
      origin: params.origin,
      at: this.now(),
    }
    const emit = (o: MentionOutcome) => { this.onOutcome(o); return o }
    // squad 外层信封（P-D(b)）：mentionKind:'squad'、target=squad 名、leader 独立字段，
    // detail 统一 [squad] 前缀；成功/失败信封不再一个拼 target 一个不拼。
    const wrapDetail = (d: string) => (token.kind === 'squad' ? `[squad] ${d}` : d)

    // 可达性事实先取（只读探测无副作用）；判定次序仍由 planDispatch 保证（槽先于可达性）。
    let engineOnline = false
    try { engineOnline = await this.engine.probe() } catch { engineOnline = false }

    // 判定事实逐 mention 取活值（planFacts 现取 pending 槽——同批后续 mention 必须看见
    // 前面 mention 落的槽才能合并 coalesced），门读数/能力读数用入口传入的一次派发快照。
    const planFacts = this.planFacts(extra)
    if (token.kind === 'squad') {
      // 团队级事实只在 squad 委托时采集；普通 @agent 保持原判定面。
      planFacts.team = collectTeamStopFacts({ teamId: token.target, now: this.now() })
    }
    const plan = planDispatch({
      token,
      workspacePath: params.workspacePath,
      mentionAuthor: params.mentionAuthor ?? this.mentionAuthor,
      engineOnline,
    }, planFacts)
    const envelope = { ...base, ...(plan.squad ? { leader: plan.squad.leader } : {}), source: plan.source }

    if (plan.action === 'reject') {
      return emit({ ...envelope, reason: plan.reason, detail: wrapDetail(plan.detail) })
    }

    // 派发来源维（spec D2）：执行 agent 的会话档归一成四挡后，按来源定建会话档位。
    // external_text＋yolo/未配置 → guarded；其余原样。同一事实供并入判定与建会话复用。
    const requestedMode = modeOfAgent(plan.runsFor)
    const modeDecision = effectiveModeForOrigin(params.origin, requestedMode)

    // squad 委托：发给 leader 的文本是简报（规则在前 + 任务数据栅栏，P-C(c)）；
    // 简报里的 @成员名 是给 leader 的指引，token 直传不再重解析文本。
    // 批三 D2：squad 链 fewshot 重排注入（与列编排面同款）——taskId→标题→fewshotRerank
    // →重排行 append 简报尾部（栅栏外：系统拼的检索增强非用户输入）；fail-soft 全链零阻断。
    let squadRerankLine: string | null = null
    if (plan.squad && params.taskId) {
      squadRerankLine = await fetchTaskTitleByTaskId(params.taskId)
        .then((t) => (t ? fewshotRerank(t, listLedger().distills) : null))
        .then((r) => (r ? rerankInjectLine(r) : null))
        .catch(() => null)
    }
    const sendText = plan.squad
      ? buildSquadBriefing(plan.squad.name, plan.squad, params.text).prompt + (squadRerankLine ? `\n${squadRerankLine}` : '')
      : params.text

    const key = this.slotKey(params.workspacePath, plan.runsFor)
    const existing = this.pending.get(key)

    if (existing && plan.action === 'coalesce') {
      // 来源并入闸（spec D2）：槽内会话以 yolo/默认起跑时，外部文本不得并入——否则单 pending 槽
      // 就是绕过来源降档的旁门。按词表既有码 already_active（目标已有活跃 run 且本次未合并）拒绝。
      if (!slotAcceptsOrigin(existing.mode, params.origin)) {
        return emit({
          ...envelope, reason: 'already_active', sessionId: existing.sessionId,
          detail: wrapDetail('活跃 run 以 yolo 或默认档起跑，外部文本不并入；等其结束或以人工身份重发'),
        })
      }
      // 并入活跃 run：文本必须真的投递给既有会话（sendText 信封），否则用户以为送达实际丢失。
      // 投递失败如实标注未送达，不计入追加条数。
      const commandId = uuidV7Like()
      let undelivered: string | null = null
      try {
        const result = await this.engine.sendCommand({
          workspacePath: params.workspacePath,
          envelope: {
            commandId,
            clientId: this.clientId,
            sessionId: existing.sessionId,
            type: 'sendText',
            payload: { text: sendText, requestedDelivery: 'startNow' },
            issuedAt: this.now(),
          },
        })
        if (result.status && result.status !== 'accepted' && result.status !== 'ok') {
          undelivered = `status=${result.status}${result.reasonCode ? ` reasonCode=${result.reasonCode}` : ''}`
        }
      } catch (err) {
        undelivered = err instanceof Error ? err.message : String(err)
      }
      if (undelivered === null) existing.coalesced.push(sendText)
      // squad 占位（P-B(a)）：交付到 leader run 才记账（并入也算「起跑」）；未起跑不记。
      if (plan.squad && undelivered === null) this.recordSquadPlaceholder(plan.squad, params.workspacePath, existing.sessionId)
      // C3：并入送达=既有会话又一次泳道使用（幂等 evidenceId 同会话只记首条，使用痕迹在 detail）
      if (undelivered === null) this.recordLaneSession(params.taskId, existing.sessionId, commandId)
      if (undelivered !== null) {
        // 实收才算交付（2026-12-27 吸收 L063）：未送达用既有失败码，任务账本只登记
        // queued/coalesced/deferred，未送达的文本不得入账成已交付指令。与下方新建会话
        // 分支的同一状况同码，调用方按失败处理或重发。
        return emit({
          ...envelope, reason: 'command_rejected', sessionId: existing.sessionId, commandId,
          decisionRef: commandId,
          detail: wrapDetail(`并入活跃 run 但文本未送达（${undelivered}）`),
        })
      }
      return emit({
        ...envelope, reason: 'coalesced', sessionId: existing.sessionId, commandId,
        decisionRef: commandId,
        detail: wrapDetail(`并入活跃 run（已投递，追加 ${existing.coalesced.length} 条）`),
      })
    }
    if (existing) {
      // TTL 过期的陈旧槽，重派前清掉。P-F(b) 如实：投影事件面无 run 完成信号，无法
      // 探「旧 run 是否仍在跑」——长任务跑超 TTL 时这里会另起 run，与旧 run 并发写同
      // 一工作区（双写）。TTL 是按时间兜底的已知局限（语义见 pendingTtlMs 文档）：
      // 长任务请调大 pendingTtlMs 或用 releaseRun 收口，不臆造引擎 run 存活探测 API。
      this.pending.delete(key)
    }

    let sessionId: string
    try {
      // v4 会话档穿线（2026-10-08）：执行 agent 的会话权限档在位 → 引擎建会话档位随建生效
      // （七档→六档映射=permission-modes ENGINE_MODE_MAP；未配置不带 config=引擎默认，不装已治理）。
      // P1（2026-11-10 执行内核统一 Task 3）：引擎档经 zcodeNativeMode 归一为四挡词表
      // （edit→guarded 受控编辑语义、auto→yolo；不降 build），单一事实源=executioncontract。
      // 来源维（spec D2）：modeOfAgent 已做同一归一；external_text＋yolo/未配置 → guarded，
      // 未配置且无需降档时仍不带 config（既有行为不变）。
      const created = await this.engine.createSession({
        workspacePath: params.workspacePath,
        ...(modeDecision.effectiveMode ? { config: { mode: modeDecision.effectiveMode } } : {}),
      })
      sessionId = created.session.sessionId
    } catch (err) {
      return emit({ ...envelope, reason: 'engine_unreachable', detail: wrapDetail(`createSession: ${err instanceof Error ? err.message : String(err)}`) })
    }

    const commandId = uuidV7Like()
    try {
      const result = await this.engine.sendCommand({
        workspacePath: params.workspacePath,
        envelope: {
          commandId,
          clientId: this.clientId,
          sessionId,
          type: 'sendText',
          payload: { text: sendText, requestedDelivery: 'startNow' },
          issuedAt: this.now(),
        },
      })
      if (result.status && result.status !== 'accepted' && result.status !== 'ok') {
        return emit({
          ...envelope, reason: 'command_rejected',
          sessionId, commandId,
          decisionRef: commandId,
          detail: wrapDetail(`status=${result.status}${result.reasonCode ? ` reasonCode=${result.reasonCode}` : ''}`),
        })
      }
    } catch (err) {
      return emit({ ...envelope, reason: 'command_rejected', sessionId, commandId, decisionRef: commandId, detail: wrapDetail(err instanceof Error ? err.message : String(err)) })
    }

    this.pending.set(key, { sessionId, since: this.now(), coalesced: [], mode: modeDecision.effectiveMode })
    if (plan.squad) this.recordSquadPlaceholder(plan.squad, params.workspacePath, sessionId)
    this.recordLaneSession(params.taskId, sessionId, commandId)
    // P0b 统一审批账本（2026-11-10 执行内核统一批 §6/§8）：@zcode 派发入口合成免审记录。
    // 会话档未配置时引擎默认 yolo（chat-turn 同口径）；档位经 fourModeOf 归一到四挡词表。
    // fail-soft：账本失败不阻断派发（账本是观测面不是执法面）。
    // 来源维：降档命中时 mode 记 effectiveMode（与该 agent 本就配置 guarded 时的记录同形），
    // detail 带来源、请求档、生效档与是否降档；未降档路径的 mode 取法保持既有表达式不变。
    synthesizeExempted({
      tool: 'zcode_dispatch',
      mode: modeDecision.downgraded ? modeDecision.effectiveMode as ModeId : fourModeOf(sessionModeOf(plan.runsFor)),
      sessionId, profile: plan.runsFor, entryPoint: 'zcode-mention-dispatch',
      decided: 'auto',
      detail: {
        taskId: params.taskId, commandId,
        origin: params.origin,
        requestedMode: modeDecision.requestedMode ?? 'unset',
        effectiveMode: modeDecision.effectiveMode ?? 'engine-default',
        downgraded: modeDecision.downgraded,
      },
    })
    return emit({
      ...envelope, reason: 'queued', sessionId, commandId, decisionRef: commandId,
      ...(modeDecision.downgraded ? { downgraded: true } : {}),
      detail: wrapDetail(modeDecision.downgraded
        ? `run 已派发（createSession+sendText；来源 ${params.origin}，${modeDecision.requestedMode ?? '未配置'} → guarded）`
        : 'run 已派发（createSession+sendText）'),
    })
  }

  /** 泳道会话落账（挂账清偿批二 C3）：@mention 通道的 lane_session 摄取源——
   *  taskId 存在且会话投入使用（queued 新建/coalesced 送达）即写一条；确定性
   *  evidenceId 幂等，fail-soft 只 warn 不阻断派发（review-store 落账纪律）。 */
  private recordLaneSession(taskId: string | undefined, sessionId: string, commandId: string): void {
    if (!taskId) return
    try {
      const evidenceId = `lane-${taskId}-mention-${sessionId}`.replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 120)
      const r = appendEvidence({
        evidenceId, taskId, kind: 'lane_session', at: Date.now(),
        artifactType: 'mention', ref: commandId.slice(0, 200), note: `@mention 会话 ${sessionId}`, actor: 'mention-dispatch',
      })
      if (r.code) console.warn(`[mention-dispatch] lane_session 落账 code=${r.code}（不阻断派发）`)
    } catch (e) {
      console.warn(`[mention-dispatch] lane_session 落账异常：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  /** squad 评估占位（P-B(a)）：verdict:'pending' 非实评；leader verdict 摄入链路待接（输入面未定）。 */
  private recordSquadPlaceholder(squad: { name: string; leader: string }, workspacePath: string, sessionId: string): void {
    recordEvaluation({
      squad: squad.name,
      leader: squad.leader,
      verdict: 'pending',
      reason: '派单占位：待 leader 首轮 verdict 摄入覆盖（摄入链路待接）',
      sessionId,
      workspacePath,
      at: this.now(),
    })
  }
}

/** uuid v7 风格：时间戳前缀 + 随机尾（命令幂等键；客户端生成，重试不变由调用方保证）。 */
export function uuidV7Like(): string {
  const ts = Date.now().toString(16).padStart(12, '0')
  const rand = randomUUID().replace(/-/g, '').slice(0, 20)
  return `${ts.slice(0, 8)}-${ts.slice(8, 12)}-${rand.slice(0, 4)}-${rand.slice(4, 8)}-${rand.slice(8, 20)}`
}

/**
 * 统一任务生命周期账本接线（wx 挂账 #7，2026-10-27 清偿批）：派发成功的指令登记
 * 进 taskledger（source=mention）。只登记成功路径 reason（queued/coalesced/deferred，
 * 映射见 taskledger.mapMentionReason）——reject 类未产生指令实例不登记。fail-soft：
 * 账本不可用只 warn，绝不阻断派发（lane_handoff 落账同款纪律）。
 */
function registerMentionLedger(o: MentionOutcome): void {
  if (!['queued', 'coalesced', 'deferred'].includes(o.reason)) return
  try {
    const r = registerEntry({
      source: 'mention',
      sourceKey: o.taskId ?? `${o.workspaceId}:${o.target}`,
      externalStatus: o.reason,
      title: `@${o.target}${o.leader ? `（leader ${o.leader}）` : ''}`,
      assignee: o.leader ?? (o.mentionKind === 'agent' ? o.target : undefined),
      ...(o.taskId ? { instructionId: `mention:${o.taskId}:${o.target}` } : {}),
    })
    if (!r.ok) console.warn(`[mention-dispatch] taskledger 登记 code=${r.problem}（不阻断派发）`)
  } catch (e) {
    console.warn('[mention-dispatch] taskledger 登记异常（不阻断派发）', e)
  }
}
