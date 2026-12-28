// overlay/automations 域（A2）：状态引擎——规则存取（原子 JSON）+ 去抖窗口 +
// 事件源挂载（file watcher / git poller；kanban 与 webhook 走 REST 摄入）+
// 派发（@mention 总线端口）+ 触发历史（有界）。
//
// 派发语义（吸收 opencode v2 会话契约「输入先落库再执行」的保守面 + multica
// 单 pending 槽）：简报经 MentionDispatchService.dispatch 派发——引擎运行中时
// 并入 pending 槽（事件风暴天然合并），这一行为来自总线自身，不在本层复造。
//
// 测试注入面：now/timer 工厂、dispatch 端口、watch 工厂全部可换（fake timers
// 下全链可测，不落真定时器）。
import { existsSync, mkdirSync, readFileSync, renameSync, watch, writeFileSync, type FSWatcher } from 'fs'
import { dirname } from 'path'
import { spawn } from 'child_process'
import {
  creatorOfIdentity, matchEvent, renderBriefing, validateRuleInput,
  type AutomationEvent, type AutomationRule, type AutomationRuleCreator, type RuleValidationErrors,
} from './automation-rules'
import { atomicWriteJson } from '../lib/fs-store'
// Always-on Agents 吸收 P1（2026-11-16）：automation 桶派发 = 一次后台 Run，收口三态入账。
import { RUN_OUTCOME_OWNER_REF_PREFIX, recordRunOutcome } from '../notify/run-outcome'
import { originForAutomationSource, type DispatchOrigin } from '../zcode/dispatch-origin'

export interface AutomationDispatchPort {
  /** 返回 outcome 数组（mention 总线语义；空数组=无 mention 可派发=配置错）。 */
  dispatch(params: { workspacePath: string; text: string; origin: DispatchOrigin }): Promise<Array<{ reason: string; sessionId?: string; commandId?: string }>>
}

export interface TriggerHistoryEntry {
  at: number
  ruleId: string
  ruleName: string
  eventCount: number
  truncated: boolean
  reason: string
  sessionId?: string
  commandId?: string
}

const HISTORY_MAX = 200
const GIT_POLL_DEFAULT_MS = 30_000

/** 派发端口回报的「已送达」结果码：已入队、并入活跃运行、进了延迟窗口。
 *  其余结果码（目标不可用、被拒绝、引擎连不上、没轮到……）都表示这次没送到——
 *  收口记账只在送达时记已交付，否则会把失败的派发算成送达（2026-12-27 吸收 L063 蓝军复核）。 */
export const DELIVERED_REASONS: ReadonlySet<string> = new Set(['queued', 'coalesced', 'deferred'])

/** 收口账本里的创建者锚点：规则有创建者时带 owner:<用户 id>，收口三态的读面据此对普通登录用户过滤
 *  （2026-12-28，规格 2026-12-27-l063-pending-absorb-landing）。落盘无创建者的历史规则不带，读面不过滤。 */
const ownerRefs = (rule: AutomationRule): string[] => (rule.createdById ? [`${RUN_OUTCOME_OWNER_REF_PREFIX}${rule.createdById}`] : [])

export interface EngineOptions {
  storePath: string
  historyPath: string
  port: AutomationDispatchPort
  now?: () => number
  setTimeoutFn?: (fn: () => void, ms: number) => unknown
  clearTimeoutFn?: (handle: unknown) => void
  /** file watcher 工厂（默认 fs.watch recursive；测试注入假 watcher）。 */
  watchFn?: (root: string, onEvent: (relPath: string) => void) => { close: () => void } | null
  /** git poll 启停面（默认不启动——由控制器按运行环境显式开启；测试注入假 poller）。 */
  enableGitPoll?: boolean
  gitPollIntervalMs?: number
}

interface DebounceBucket {
  events: AutomationEvent[]
  timer: unknown
  armedAt: number
}

export class AutomationEngine {
  private rules: AutomationRule[] = []
  private history: TriggerHistoryEntry[] = []
  private buckets = new Map<string, DebounceBucket>()
  private watchers = new Map<string, { close: () => void }>()
  private gitPollers = new Map<string, { stop: () => void }>()
  private lastSeenHead = new Map<string, string>()
  private readonly opts: Required<Pick<EngineOptions, 'storePath' | 'historyPath' | 'port'>> & EngineOptions

  constructor(opts: EngineOptions) {
    this.opts = opts
    this.rules = this.loadJsonSafe(opts.storePath, []) as AutomationRule[]
    this.history = this.loadJsonSafe(opts.historyPath, []) as TriggerHistoryEntry[]
    // 历史恢复时序保证：按 at 升序规整（坏档防御）。
    this.history.sort((a, b) => a.at - b.at)
  }

  private loadJsonSafe<T>(path: string, fallback: T): T {
    try {
      if (!existsSync(path)) return fallback
      return JSON.parse(readFileSync(path, 'utf8')) as T
    } catch {
      return fallback
    }
  }

  private writeJsonAtomic(path: string, value: unknown): void {
    mkdirSync(dirname(path), { recursive: true })
    // pid+时间戳限定 tmp：dev 与打包版双进程并发写同一 store 时固定名会互相截断
  atomicWriteJson(path, value)
  }

  private persistRules(): void { this.writeJsonAtomic(this.opts.storePath, this.rules) }
  private persistHistory(): void {
    if (this.history.length > HISTORY_MAX) this.history = this.history.slice(-HISTORY_MAX)
    this.writeJsonAtomic(this.opts.historyPath, this.history)
  }

  listRules(): AutomationRule[] { return [...this.rules] }
  listHistory(): TriggerHistoryEntry[] { return [...this.history].reverse() }

  /**
   * 建规则。creator 是创建者的唯一来源（控制器取登录身份后传入）：validateRuleInput 按字段
   * 白名单建规则，input 里自报的 createdBy/createdById 不会带上规则。creator 缺席（无登录
   * 身份的部署、或引擎级直接调用）则不记创建者——不伪造。
   */
  addRule(
    input: unknown, creator?: AutomationRuleCreator | null,
  ): { rule: AutomationRule } | { errors: RuleValidationErrors } | { conflict: string } {
    const res = validateRuleInput(input)
    if ('errors' in res) return res
    // 规则号唯一。validateRuleInput 接受请求体自报的 id：同号并存时闸门按 find 判到第一条、删除却按 id
    // 全删，判的对象与删的对象对不上，两条规则还共用一个去抖桶（后者永不派发）。撞号回冲突，由路由回 409。
    if (this.rules.some((r) => r.id === res.rule.id)) {
      return { conflict: `规则号已存在：${res.rule.id}（规则号唯一；要换内容请改原规则，或删了重建）` }
    }
    // 创建者过同一道归一（automation-rules creatorOfIdentity）：落盘键与比对键同源，空身份不落字段。
    const owner = creatorOfIdentity(creator)
    const rule: AutomationRule = owner
      ? { ...res.rule, createdBy: owner.username, createdById: owner.id }
      : res.rule
    this.rules = [...this.rules, rule]
    this.persistRules()
    this.syncSources()
    return { rule }
  }

  /** patch 只认 name/enabled/promptTemplate/debounceMs 四项，其余字段（含创建者）按原规则保留：
   *  规则归属建后不可移，改创建者只能删了重建。 */
  updateRule(id: string, patch: Partial<Pick<AutomationRule, 'name' | 'enabled' | 'promptTemplate' | 'debounceMs'>>): AutomationRule | null {
    const idx = this.rules.findIndex((r) => r.id === id)
    if (idx < 0) return null
    const merged: AutomationRule = { ...this.rules[idx] }
    if (typeof patch.name === 'string' && patch.name.trim() && patch.name.trim().length <= 200) merged.name = patch.name.trim()
    if (typeof patch.enabled === 'boolean') merged.enabled = patch.enabled
    if (typeof patch.promptTemplate === 'string' && patch.promptTemplate.trim()) merged.promptTemplate = patch.promptTemplate.trim().slice(0, 2000)
    if (typeof patch.debounceMs === 'number' && patch.debounceMs >= 200 && patch.debounceMs <= 60_000) merged.debounceMs = Math.round(patch.debounceMs)
    this.rules[idx] = merged
    this.persistRules()
    this.syncSources()
    return merged
  }

  removeRule(id: string): boolean {
    const before = this.rules.length
    this.rules = this.rules.filter((r) => r.id !== id)
    if (this.rules.length === before) return false
    this.dropBucket(id)
    this.persistRules()
    this.syncSources()
    return true
  }

  /** 事件摄入（REST / watcher / poller 统一入口）。返回命中与去抖挂载的规则数。 */
  ingestEvent(event: AutomationEvent): { matched: number; scheduled: number } {
    let matched = 0
    let scheduled = 0
    for (const rule of this.rules) {
      if (!matchEvent(rule, event)) continue
      matched++
      this.pushBucket(rule, event)
      scheduled++
    }
    return { matched, scheduled }
  }

  private pushBucket(rule: AutomationRule, event: AutomationEvent): void {
    const existing = this.buckets.get(rule.id)
    if (existing) {
      existing.events.push(event)
      return // 计时器不重置：首事件起算的固定窗口（尾部合并，不无限延展）
    }
    const timerFn = this.opts.setTimeoutFn ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
    // 计时器回调无人 await：拒绝必须就地接住，否则成为未处理的 Promise 拒绝
    // （Node 15 起默认直接终止进程）。
    const timer = timerFn(() => {
      void this.flush(rule.id).catch((err) => {
        console.warn(`[automation-engine] 桶 ${rule.id} 冲刷异常（已接住，不终止进程）：${err instanceof Error ? err.message : String(err)}`)
      })
    }, rule.debounceMs)
    this.buckets.set(rule.id, { events: [event], timer, armedAt: (this.opts.now ?? Date.now)() })
  }

  private dropBucket(ruleId: string): void {
    const bucket = this.buckets.get(ruleId)
    if (!bucket) return
    const clearFn = this.opts.clearTimeoutFn ?? ((h: unknown) => clearTimeout(h as Parameters<typeof clearTimeout>[0]))
    clearFn(bucket.timer)
    this.buckets.delete(ruleId)
  }

  /** 去抖窗口到期：合并事件 → 简报 → 总线派发 → 历史落档。 */
  private async flush(ruleId: string): Promise<void> {
    const bucket = this.buckets.get(ruleId)
    if (!bucket) return
    this.buckets.delete(ruleId)
    await this.dispatchBucket(ruleId, bucket)
  }

  /** 派发一个已摘出的桶（flush 计时到期与 flushAllForTests 立即冲刷共用）。 */
  private async dispatchBucket(ruleId: string, bucket: DebounceBucket): Promise<void> {
    const rule = this.rules.find((r) => r.id === ruleId)
    if (!rule || !rule.enabled) return // 桶期间被删/停用：丢弃（不派发陈意图）
    const entry: TriggerHistoryEntry = {
      at: (this.opts.now ?? Date.now)(),
      ruleId,
      ruleName: rule.name,
      eventCount: bucket.events.length,
      truncated: false,
      reason: 'error',
    }
    try {
      // 简报渲染也收进异常边界：事件体缺字段之类让渲染抛错时，这一桶按派发异常收口（有历史、有记账），
      // 而不是让异常穿出去既没派发也没留痕
      const { text, truncated } = renderBriefing(rule, bucket.events)
      entry.truncated = truncated
      // 来源维（spec 2026-12-03-dispatch-origin-friction-discovery-impl.md D1）：按规则的事件源声明——
      // webhook 载荷与 git 提交标题是聊天之外任何人可写的文本，file/kanban 事件是仓内结构化事实。
      const outcomes = await this.opts.port.dispatch({ workspacePath: rule.workspacePath, text, origin: originForAutomationSource(rule.source.type) })
      if (outcomes.length === 0) {
        entry.reason = 'no_mention_target'
        // 收口：无派发目标 = 判定无需通知（沉默可审计，不进发件箱）。
        this.attachWrite('收口记账 silence', () => recordRunOutcome({
          runId: `${ruleId}-${entry.at}`, runKind: 'automation', audience: 'none',
          outcome: 'silence', reasonCode: 'nothing-new',
          refs: [`rule:${ruleId}`, `events:${bucket.events.length}`, ...ownerRefs(rule)], at: entry.at,
        }))
      } else {
        const first = outcomes[0]
        entry.reason = first.reason
        entry.sessionId = first.sessionId
        entry.commandId = first.commandId
        const anchors = [
          `rule:${ruleId}`,
          `events:${bucket.events.length}`,
          ...ownerRefs(rule),
          ...(entry.sessionId ? [`session:${entry.sessionId}`] : []),
          ...(entry.commandId ? [`command:${entry.commandId}`] : []),
        ]
        if (DELIVERED_REASONS.has(first.reason)) {
          // 收口：派发到 agent 会话 = 写发件箱（outbox），证据锚点带 session/command。
          this.attachWrite('收口记账 outbox', () => recordRunOutcome({
            runId: `${ruleId}-${entry.at}`, runKind: 'automation', audience: 'agent',
            outcome: 'outbox', reasonCode: 'delivered',
            refs: anchors,
            ...(entry.sessionId ? { sessionId: entry.sessionId } : {}),
            at: entry.at,
          }))
        } else {
          // 收口：端口回了结果码但没送达（目标不可用、被拒绝、引擎连不上……）——不算交付，
          // 记未送达并把结果码带进证据锚点，审计时能按结果码统计
          this.attachWrite('收口记账 undelivered', () => recordRunOutcome({
            runId: `${ruleId}-${entry.at}`, runKind: 'automation', audience: 'agent',
            outcome: 'silence', reasonCode: 'error',
            refs: [...anchors, `outcome:${first.reason}`],
            ...(entry.sessionId ? { sessionId: entry.sessionId } : {}),
            at: entry.at,
          }))
        }
      }
    } catch (err) {
      entry.reason = 'dispatch_error'
      entry.commandId = err instanceof Error ? err.message.slice(0, 120) : String(err).slice(0, 120)
      this.attachWrite('收口记账 error', () => recordRunOutcome({
        runId: `${ruleId}-${entry.at}`, runKind: 'automation', audience: 'none',
        outcome: 'silence', reasonCode: 'error',
        refs: [`rule:${ruleId}`, `error:${entry.commandId}`, ...ownerRefs(rule)], at: entry.at,
      }))
    }
    this.history.push(entry)
    this.attachWrite('历史落盘', () => this.persistHistory())
  }

  /** 附属写隔离（2026-12-27 吸收 L063）：派发结论一旦判出，收口记账与历史落盘这些
   *  附属写失败只告警——不改写结论，也不让异常穿出派发主流程（内存历史已保留）。 */
  private attachWrite(label: string, write: () => void): void {
    try {
      write()
    } catch (err) {
      console.warn(`[automation-engine] ${label}失败（不阻断派发）：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** 测试/停机面：立即冲刷全部在途桶（不等待计时器）。先摘桶再派发——
   *  此前先 dropBucket 再 flush，flush 取不到桶恒空转，在途事件被静默丢弃。 */
  async flushAllForTests(): Promise<void> {
    for (const ruleId of [...this.buckets.keys()]) {
      const bucket = this.buckets.get(ruleId)
      if (!bucket) continue
      this.dropBucket(ruleId)
      await this.dispatchBucket(ruleId, bucket)
    }
  }

  // ── 事件源挂载（file watcher + git poller；按 enabled 规则集合 diff）──

  /** 重挂事件源：file 规则的 workspace 根 watch；git 规则的 workspace 根 poll。 */
  syncSources(): void {
    const fileRoots = new Set(this.rules.filter((r) => r.enabled && r.source.type === 'file').map((r) => r.workspacePath))
    const gitRoots = new Set(this.rules.filter((r) => r.enabled && r.source.type === 'git').map((r) => r.workspacePath))

    for (const [root, w] of this.watchers) {
      if (!fileRoots.has(root)) { try { w.close() } catch { /* 已关 */ } this.watchers.delete(root) }
    }
    for (const root of fileRoots) {
      if (this.watchers.has(root)) continue
      const watcher = this.attachWatcher(root)
      if (watcher) this.watchers.set(root, watcher)
    }

    for (const [root, p] of this.gitPollers) {
      if (!gitRoots.has(root)) { p.stop(); this.gitPollers.delete(root) }
    }
    if (this.opts.enableGitPoll) {
      for (const root of gitRoots) {
        if (this.gitPollers.has(root)) continue
        this.gitPollers.set(root, this.attachGitPoller(root))
      }
    }
  }

  /** fs.watch recursive（Node 24 三平台支持；失败返回 null 不炸引擎）。 */
  private attachWatcher(root: string): { close: () => void } | null {
    const watchFn = this.opts.watchFn ?? ((r: string, onEvent: (rel: string) => void) => {
      try {
        const w = watch(r, { recursive: true }, (_kind, filename) => {
          if (typeof filename === 'string') onEvent(filename)
        })
        return { close: () => w.close() }
      } catch {
        return null
      }
    })
    return watchFn(root, (relPath) => {
      // win32 fs.watch recursive 回调的 filename 用反斜杠分隔（Node 文档明载）——
      // 统一归一为 POSIX 形态，噪声过滤与 pathPattern 匹配才两端一致。POSIX 上
      // 反斜杠是合法文件名字符，不动。
      const rel = process.platform === 'win32' ? relPath.replace(/\\/g, '/') : relPath
      // .git 噪声与 node_modules 不进事件面（规则 pattern 再过滤一道）
      if (!rel || rel.startsWith('.git/') || rel.includes('/.git/') || rel.startsWith('node_modules/') || rel.includes('/node_modules/')) return
      this.ingestEvent({ type: 'file', workspacePath: root, path: rel })
    })
  }

  /** 本地 git 轮询：HEAD 变化 → log 增量 → git 事件。首轮只记基线不触发。 */
  private attachGitPoller(root: string): { stop: () => void } {
    const interval = this.opts.gitPollIntervalMs ?? GIT_POLL_DEFAULT_MS
    const timer = setInterval(() => { void this.pollGit(root) }, interval)
    void this.pollGit(root)
    return { stop: () => clearInterval(timer as unknown as Parameters<typeof clearInterval>[0]) }
  }

  private async pollGit(root: string): Promise<void> {
    const head = await this.gitQuery(root, ['rev-parse', 'HEAD'])
    if (!head) return
    const prev = this.lastSeenHead.get(root)
    this.lastSeenHead.set(root, head)
    if (!prev || prev === head) return
    const logRaw = await this.gitQuery(root, ['log', '--pretty=%H%x1f%s', `${prev}..${head}`, '-n', '20'])
    if (logRaw === null) return
    const commits = logRaw.split('\n').filter(Boolean).map((line) => {
      const [sha, ...rest] = line.split('\x1f')
      return { sha: sha ?? '', subject: rest.join('\x1f') ?? '' }
    })
    this.ingestEvent({ type: 'git', workspacePath: root, ref: 'HEAD', commits })
  }

  private gitQuery(root: string, args: string[]): Promise<string | null> {
    return new Promise((resolveP) => {
      const child = spawn('git', ['-C', root, ...args], { stdio: ['ignore', 'pipe', 'ignore'] })
      let out = ''
      child.stdout.on('data', (d) => { out += String(d) })
      child.on('error', () => resolveP(null))
      child.on('close', (code) => resolveP(code === 0 ? out.trim() : null))
      setTimeout(() => { try { child.kill() } catch { /* 已退 */ } }, 10_000).unref()
    })
  }

  /** 停机清理（测试用；生产进程退出由 OS 回收）。 */
  dispose(): void {
    for (const w of this.watchers.values()) { try { w.close() } catch { /* 已关 */ } }
    for (const p of this.gitPollers.values()) p.stop()
    this.watchers.clear()
    this.gitPollers.clear()
    for (const ruleId of [...this.buckets.keys()]) this.dropBucket(ruleId)
  }
}

/** git log 输出解析（纯函数，poller 内核；守门测试直测）。 */
export function parseGitLog(raw: string): Array<{ sha: string; subject: string }> {
  return raw.split('\n').filter(Boolean).map((line) => {
    const [sha, ...rest] = line.split('\x1f')
    return { sha: sha ?? '', subject: rest.join('\x1f') ?? '' }
  })
}
