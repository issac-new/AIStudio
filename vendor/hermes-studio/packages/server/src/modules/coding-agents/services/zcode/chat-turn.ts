import { readFileSync } from 'node:fs'
import { StringDecoder } from 'node:string_decoder'
import type { ManagedCodingAgentRun } from '../runtime/run-manager'
import type { NativeTurnHost } from '../runtime/turn-host'
import { startNativeTurnProcess } from '../runtime/native-turn-process'
import { startZcodeApprovalTurn, type ZcodeModelSelection } from './approval-turn'
import { applyZcodeEvent } from './event-adapter'
import type { CodingAgentImageInput } from '../../protocol/types'
import { prepareZcodePrompt } from './prompt'
// overlay[cua-gate]（Cua 完整回路，2026-10-18）：会话级电脑操作闸——默认
// fail-closed（ZCODE_CUA_DISABLE=1 → zcode-cua 运行时 unavailable），IDE 经
// /api/ide/cua/session/:id 显式开启的会话才放行。策略单一事实源=custom/cua/policy。
import { cuaEnvForSession } from '../../../../custom/cua/policy'

function readZcodeGlobalModelSelection(run: ManagedCodingAgentRun): ZcodeModelSelection | undefined {
  if (run.launch.mode !== 'global' || (!run.launch.model && !run.launch.reasoningEffort)) return undefined
  const overlayPath = run.launch.env?.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE
  if (!overlayPath) return undefined
  try {
    const parsed = JSON.parse(readFileSync(overlayPath, 'utf8'))
    const selection = parsed?.config?.defaultModelSelection
    const providerId = typeof selection?.providerId === 'string' ? selection.providerId.trim() : ''
    const modelId = typeof selection?.modelId === 'string' ? selection.modelId.trim() : ''
    if (!providerId || !modelId) return undefined
    const reasoningLevel = typeof selection?.options?.reasoningLevel === 'string' ? selection.options.reasoningLevel.trim() : ''
    return {
      providerId,
      modelId,
      ...(reasoningLevel ? { options: { reasoningLevel } } : {}),
    }
  } catch {
    return undefined
  }
}

// Read the prompt before executing the CJS entrypoint as Node's main module.
// Windows command lines cannot carry arbitrary multiline/long chat content.
const WINDOWS_PROMPT_BRIDGE = "let input='';process.stdin.setEncoding('utf8');process.stdin.on('data',chunk=>input+=chunk);process.stdin.on('end',()=>{process.argv=[process.execPath,...JSON.parse(input)];require('node:module').runMain()})"

export function startZcodeChatTurn(definition: { name: string }, run: ManagedCodingAgentRun, input: string, systemPrompt: string, host: NativeTurnHost, images: CodingAgentImageInput[] = []) {
  // overlay[cua-gate]：闸门 env 合并进本次 spawn（不改 launch 持久面，per-turn 生效）；
  // 置于上游 v0.8.36 的 useAppServer 分支判定之前，两条 spawn 路径都过闸。
  run.launch.env = { ...run.launch.env, ...cuaEnvForSession(run.launch.sessionId) }
  const nativeSessionId = run.nativeResumeReady ? run.launch.agentNativeSessionId : undefined
  const globalModelSelection = readZcodeGlobalModelSelection(run)
  // overlay[four-mode]（v0.8.36 适配）：上游 v0.8.36 让「全局模式＋已续接＋带模型/推理档」的非 ask 会话也走
  // app-server，其档位取 approvalRequired ? plan : yolo 且不接审批钩子——本仓启动对象不设 approvalRequired
  // （恒为 yolo），四挡会话续接时会被降成 yolo。四挡非 yolo 的会话不进这条新增分支，仍走直连路径按档位
  // 执行（与 v0.8.35 及以前一致）；yolo 与未配置档照常进入。
  const nativeModeNeedsApproval = run.launch.nativePermissionMode !== undefined && run.launch.nativePermissionMode !== 'yolo'
  const useAppServer = run.launch.permissionMode === 'ask'
    || (run.launch.mode === 'global' && Boolean(nativeSessionId) && Boolean(globalModelSelection || run.launch.reasoningEffort)
      && !nativeModeNeedsApproval)
  if (useAppServer) {
    const mode = run.launch.permissionMode === 'ask' ? 'build' : run.launch.approvalRequired ? 'plan' : 'yolo'
    const { child, text, session, finish } = startNativeTurnProcess(run, input, systemPrompt, host, {
      name: definition.name, args: () => [...run.launch.args, 'app-server'],
      emptyPrompt: images.length ? 'Inspect the attached images.' : '',
    })
    let usage: unknown
    startZcodeApprovalTurn(child, {
      workspaceDir: run.launch.workspaceDir,
      nativeSessionId,
      mode,
      modelSelection: globalModelSelection,
      thoughtLevel: !globalModelSelection && run.launch.mode === 'global' ? run.launch.reasoningEffort || undefined : undefined,
      text,
      images,
      approve: run.launch.permissionMode === 'ask' ? host.requestApproval : undefined,
      session,
      event: event => {
        host.touch()
        applyZcodeEvent(event, host)
        if (event.type === 'turn.completed') {
          usage = event.payload?.usage
          if (!run.printText && event.payload?.response) host.text(String(event.payload.response), true)
        }
      },
      finish: error => {
        finish(error, usage)
        if (host.isRunning(child)) {
          run.currentChildKillTimer = setTimeout(() => host.forceKill(child), 1500)
          run.currentChildKillTimer.unref()
        }
      },
    })
    return
  }
  const bridge = process.platform === 'win32' && run.launch.command === process.execPath && /\.cjs$/i.test(run.launch.args[0] || '')
  // overlay[four-mode]（P1 Task 4）：--mode 优先消费四挡 nativePermissionMode（会话档经
  // zcodeNativeMode 归一）；未配置=现状二值 plan|yolo，默认行为不变。
  const baseArgs = [...run.launch.args, '--output-format', 'stream-json', '--mode', run.launch.nativePermissionMode ?? (run.launch.approvalRequired ? 'plan' : 'yolo'),
    ...(run.nativeResumeReady && run.launch.agentNativeSessionId ? ['--resume', run.launch.agentNativeSessionId] : []),
    ...images.flatMap(image => ['--attach', image.path])]
  let prepared: ReturnType<typeof prepareZcodePrompt> | undefined
  const { child, text, session, finish, isFinished } = startNativeTurnProcess(run, input, systemPrompt, host, {
    name: definition.name,
    args: text => {
      if (bridge) return ['--eval', WINDOWS_PROMPT_BRIDGE]
      prepared = prepareZcodePrompt(run.launch.command, baseArgs, text)
      return prepared.args
    },
    emptyPrompt: images.length ? 'Inspect the attached images.' : '',
    cleanup: () => prepared?.cleanup(),
    exitError: code => code === 0 ? 'ZCode exited without a final result' : undefined,
  })
  const decoder = new StringDecoder('utf8')
  let buffer = ''
  const receive = (line: string) => {
    if (!line.trim() || isFinished() || run.exited || run.stoppedByUser) return
    const event = JSON.parse(line)
    if (typeof event.sessionId === 'string') session(event.sessionId)
    applyZcodeEvent(event, { ...host, fail: message => finish(message) })
    if (event.type === 'result') {
      if (!run.printText && event.response) host.text(String(event.response), true)
      const status = event.projection?.status
      finish(status === 'error' || status === 'failed' ? 'ZCode run failed' : undefined, event.usage)
    }
  }
  child.stdout?.on('data', (chunk: Buffer) => {
    host.touch()
    try {
      buffer += decoder.write(chunk)
      let end: number
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        if (line.length > 16 * 1024 * 1024) throw new Error('ZCode message exceeds 16 MiB')
        receive(line)
      }
      if (buffer.length > 16 * 1024 * 1024) throw new Error('ZCode message exceeds 16 MiB')
    } catch (error) { finish(host.processError(error)); host.terminate(child) }
  })
  child.stdout?.on('end', () => {
    try { receive(buffer + decoder.end()); buffer = '' }
    catch (error) { finish(host.processError(error)); host.terminate(child) }
  })
  child.stdin?.end(bridge ? JSON.stringify([...baseArgs, '-p', text]) : undefined)
}
