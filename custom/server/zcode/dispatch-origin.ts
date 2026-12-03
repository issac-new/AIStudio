// custom/server/zcode/dispatch-origin.ts
// 派发来源维（三篇吸收 L034 实施批；spec 2026-12-03-dispatch-origin-friction-discovery-impl.md D1-D3）。
// 来源回答「这次派发的简报文本是谁写的」：
//   human         聊天里的人（engine-controller 的 @mention）
//   external_text 聊天之外任何人可写的文本——automations 的 webhook 载荷、git 提交标题
//   internal_task 仓内结构化事实——看板列派发的任务卡、automations 的文件路径与看板列事件
// 来源由派发方按入口声明，不由简报内容推断（同一段文本在不同入口下会被反复争议）。
//
// 只做一条规则（Rakazo docs/routines.md:70-76 同向）：external_text 起的派发不得以 yolo
// 建会话——会话档为 yolo、或未配置（引擎默认 yolo，mention-dispatch.ts 同口径）时降到
// guarded（credential/git_write/destructive/computer_use/mcp_external 仍必问，见
// executioncontract/mode-policy.ts GUARDED_ASK）。只升不降：human 与 internal_task 行为不变。
// 残留如实：guarded 下 shell/write_file/network 三类仍按策略放行（spec D2）。
import type { ModeId } from '../executioncontract/index'

export const DISPATCH_ORIGINS = ['human', 'external_text', 'internal_task'] as const
export type DispatchOrigin = (typeof DISPATCH_ORIGINS)[number]

export interface OriginModeDecision {
  origin: DispatchOrigin
  /** 会话档经 ENGINE_MODE_MAP＋zcodeNativeMode 归一后的四挡值；null=会话档未配置。 */
  requestedMode: ModeId | null
  /** 建会话实际使用的档位；null=不传 config（引擎默认）。 */
  effectiveMode: ModeId | null
  downgraded: boolean
  /** 降档命中的格：会话档本来就是 yolo，或会话档未配置按引擎默认 yolo 处理。 */
  reason?: 'external_text-yolo' | 'external_text-session-mode-unset'
}

export function isDispatchOrigin(v: unknown): v is DispatchOrigin {
  return typeof v === 'string' && (DISPATCH_ORIGINS as readonly string[]).includes(v)
}

/** 来源 × 会话档 → 建会话档位。纯函数，无 IO。 */
export function effectiveModeForOrigin(origin: DispatchOrigin, requestedMode: ModeId | null): OriginModeDecision {
  if (origin !== 'external_text') {
    return { origin, requestedMode, effectiveMode: requestedMode, downgraded: false }
  }
  if (requestedMode === 'yolo') {
    return { origin, requestedMode, effectiveMode: 'guarded', downgraded: true, reason: 'external_text-yolo' }
  }
  if (requestedMode === null) {
    return { origin, requestedMode, effectiveMode: 'guarded', downgraded: true, reason: 'external_text-session-mode-unset' }
  }
  return { origin, requestedMode, effectiveMode: requestedMode, downgraded: false }
}

/**
 * 活跃槽能否接纳本次来源的文本：槽内会话以 yolo（或未配置=引擎默认 yolo）起跑时，
 * external_text 不得并入——否则外部文本照样进入一个全放行的 run，规则被单 pending 槽绕过。
 */
export function slotAcceptsOrigin(slotMode: ModeId | null, origin: DispatchOrigin): boolean {
  if (origin !== 'external_text') return true
  return slotMode !== null && slotMode !== 'yolo'
}

/** automations 事件源 → 来源。webhook 载荷与 git 提交标题是聊天之外任何人可写的文本。 */
export function originForAutomationSource(sourceType: 'file' | 'kanban' | 'git' | 'webhook'): DispatchOrigin {
  return sourceType === 'webhook' || sourceType === 'git' ? 'external_text' : 'internal_task'
}
