import type {
  AgentTool,
  AgentToolAuthorizer,
  AgentToolContext,
  AgentToolProvider,
  AgentToolResult,
  ToolExecuteHook,
} from './types'
import { UpdatePlanTool } from './plan'
import { createSessionTasksToolProvider } from './session-tasks'
import { createBrowserTools } from './browser'
import { ComputerUseTool, type ComputerUseToolOptions } from './computer-use'
import { createClarificationToolProvider } from './clarify'
import { CodeExecTool, type CodeExecToolOptions } from './code-exec'
import { createDelegationTools } from './delegation'
import { createFileTools } from './files'
import { createImageTools } from './images'
import { createMcpToolProvider } from './mcp'
import { createRecoveryTools } from './recovery'
import { createSkillTools } from './skills'
import { createTerminalTools } from './terminal'
import type { EkkoExternalSkillDirectory } from '../skills/external-directories'
import type { EkkoRecoveryService } from '../recovery'

export class AgentToolRegistry {
  private readonly tools = new Map<string, AgentTool>()
  private readonly providers = new Map<string, AgentToolProvider>()
  private readonly providerTools = new Map<string, Set<string>>()
  // HERMES_CUSTOM[tool-waterfall] P1：执行瀑布钩子（authorizer 之后；默认空=零行为变化）
  private executeHooks: ToolExecuteHook[] = []

  constructor(private authorizer?: AgentToolAuthorizer) {}

  setExecuteHooks(hooks: ToolExecuteHook[]): void {
    this.executeHooks = hooks.slice()
  }

  setAuthorizer(authorizer?: AgentToolAuthorizer): void {
    this.authorizer = authorizer
  }

  register(tool: AgentTool): void {
    this.tools.set(tool.definition.name, tool)
  }

  registerMany(tools: AgentTool[]): void {
    for (const tool of tools) {
      this.register(tool)
    }
  }

  unregister(name: string): boolean {
    return this.tools.delete(name)
  }

  registerProvider(provider: AgentToolProvider): void {
    this.providers.set(provider.id, provider)
  }

  unregisterProvider(providerId: string): boolean {
    return this.providers.delete(providerId)
  }

  async refreshTools(context?: AgentToolContext): Promise<void> {
    for (const provider of this.providers.values()) {
      const previous = this.providerTools.get(provider.id)
      if (previous) {
        for (const name of previous) {
          this.tools.delete(name)
        }
      }
      const tools = await provider.listTools(context)
      this.registerMany(tools)
      this.providerTools.set(provider.id, new Set(tools.map(tool => tool.definition.name)))
    }
  }

  get(name: string): AgentTool | undefined {
    return this.tools.get(name)
  }

  definitions() {
    return [...this.tools.values()].map(tool => tool.definition)
  }

  async execute(name: string, input: Record<string, unknown>, context?: AgentToolContext): Promise<AgentToolResult> {
    if (context?.beforeTool) input = await context.beforeTool(name, input)
    const result = await this.executeAuthorized(name, input, context)
    return result.ok && context?.afterTool ? context.afterTool(name, input, result) : result
  }

  private async executeAuthorized(name: string, input: Record<string, unknown>, context?: AgentToolContext): Promise<AgentToolResult> {
    const tool = this.tools.get(name)
    if (!tool) {
      return {
        ok: false,
        content: `Unknown tool: ${name}`,
        error: `Unknown tool: ${name}`,
      }
    }
    const authorization = await this.authorizer?.(name, input, context)
    if (authorization && !authorization.approved) {
      const error = authorization.error || `Tool call denied: ${name}`
      return {
        ok: false,
        content: error,
        error,
        data: {
          authorization: {
            scope: authorization.scope,
            key: authorization.key,
            description: authorization.description,
          },
        },
      }
    }
    // HERMES_CUSTOM[tool-waterfall] P1：pre-execute 钩子（权限已过；{allow:false} 拒绝；
    // W4 增 {replace} 判决：跳过真实执行、以给定结果走完 post 钩子链——审计配对完整）
    for (const hook of this.executeHooks) {
      const verdict = await hook.preExecute?.(name, input, context)
      // in 判别（非布尔判别）：strictNullChecks 关闭时布尔字面量判别不收窄
      if (verdict && 'allow' in verdict && verdict.allow === false) {
        return {
          ok: false,
          content: verdict.error,
          error: verdict.error,
        }
      }
      if (verdict && 'replace' in verdict && verdict.replace) {
        const replaced = verdict.replace
        let out = replaced
        for (const post of this.executeHooks) {
          const rewritten = await post.postExecute?.(name, input, out, context)
          if (rewritten) out = rewritten
        }
        return out
      }
    }
    if (!authorization || authorization.scope === 'safe') {
      // HERMES_CUSTOM[tool-waterfall]：safe 快道同样过 post 钩子（改写=原样跳过）
      let safeResult = await tool.execute(input, context)
      for (const hook of this.executeHooks) {
        const rewritten = await hook.postExecute?.(name, input, safeResult, context)
        if (rewritten) safeResult = rewritten
      }
      return safeResult
    }

    let result: AgentToolResult
    try {
      result = await tool.execute(input, context)
    } catch (error) {
      if (context?.signal?.aborted) throw error
      const message = error instanceof Error ? error.message : String(error)
      result = { ok: false, content: message, error: message }
    }
    // HERMES_CUSTOM[tool-waterfall]：post-execute 钩子：可改写结果（返回 undefined=原样）
    for (const hook of this.executeHooks) {
      const rewritten = await hook.postExecute?.(name, input, result, context)
      if (rewritten) result = rewritten
    }
    // Approval events reach the UI, not the model. Carry the actual decision in
    // the persisted tool content too, even when execution after approval fails.
    const status = { approved: true, scope: authorization.scope, key: authorization.key }
    const notice = `Tool authorization at execution: ${JSON.stringify(status)}`
    let content = `${notice}\n${result.content}`
    try {
      const payload = JSON.parse(result.content)
      if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
        // Keep JSON results parseable; never trust a tool-supplied approval field.
        const { authorization: _ignored, ...output } = payload
        content = JSON.stringify({ authorization: status, ...output })
      }
    } catch { /* Plain-text tool results retain their original text. */ }
    return {
      ...result,
      content,
      ...(result.contentParts?.length ? {
        contentParts: [...result.contentParts, { type: 'text' as const, text: notice }],
      } : {}),
    }
  }
}

export interface DefaultToolRegistryOptions {
  skillDirectory?: string
  externalSkillDirectories?: EkkoExternalSkillDirectory[]
  disabledSkillNames?: string[]
  /** Ekko-owned mutation sidecar (backups/archives) outside the shared skill tree. */
  skillSidecarDirectory?: string
  authorizer?: AgentToolAuthorizer
  executionTimeoutMs?: number
  codeExec?: (CodeExecToolOptions & { enabled?: boolean }) | false
  recovery?: EkkoRecoveryService
  computerUse?: ComputerUseToolOptions
}

export function createDefaultToolRegistry(options: DefaultToolRegistryOptions = {}): AgentToolRegistry {
  const registry = new AgentToolRegistry(options.authorizer)
  for (const tool of [
    new UpdatePlanTool(),
    ...createFileTools(),
    ...createImageTools(),
    ...createTerminalTools({ timeoutMs: options.executionTimeoutMs }),
    ...createBrowserTools(),
    ...(options.computerUse?.enabled === false ? [] : [new ComputerUseTool(options.computerUse)]),
    ...createDelegationTools(),
    ...(options.recovery ? createRecoveryTools(options.recovery) : []),
    ...createSkillTools(options.skillDirectory, {
      externalSkillDirectories: options.externalSkillDirectories,
      disabledSkillNames: options.disabledSkillNames,
      skillSidecarDirectory: options.skillSidecarDirectory,
    }),
  ]) {
    registry.register(tool)
  }
  if (options.codeExec !== false && options.codeExec?.enabled !== false) {
    registry.register(new CodeExecTool({
      ...options.codeExec,
      dispatch: (name, input, context) => registry.execute(name, input, context),
    }))
  }
  registry.registerProvider(createClarificationToolProvider())
  registry.registerProvider(createSessionTasksToolProvider())
  registry.registerProvider(createMcpToolProvider())
  return registry
}
