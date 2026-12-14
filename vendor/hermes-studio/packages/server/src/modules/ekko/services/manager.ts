import {
  AgentRuntime,
  EkkoAgentSetup,
  EkkoDirectoryManager,
  EkkoFileLogger,
  MemoryService,
  setupEkkoAgent,
  DEFAULT_EKKO_JEV_CONFIG,
  type EkkoJevConfig,
  type AgentRuntimeRunInput,
  type AgentRuntimeRunResult,
  type AgentRuntimeBoundaryInterruptRequest,
  type AgentRuntimeBoundaryInterruptResult,
  type AgentRuntimeContextEstimate,
  type AgentRuntimeOptions,
  type EkkoConfig,
  type EkkoConfigPatch,
} from '../../../../../ekko-agent/src'
import { cpSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { config } from '../../studio/public/config'
import { logger } from '../../studio/public/logging'
import { getJevRuntimeConfig } from '../../studio/public/jev'
import {
  getProfileDir,
  getProfilesBaseDir,
  listProfileNames,
} from '../../studio/public/profile-config'
import { denyPendingEkkoToolApprovals } from './approvals'
import { cancelPendingEkkoClarifications } from './clarifications'
// HERMES_CUSTOM[tool-waterfall] P1：overlay 观测钩子（v1 只观测不拦截）
import { ekkoToolExecuteHooks } from '../../../custom/toolpipeline/tool-hooks'

export interface GlobalEkkoAgentOptions {
  setup: EkkoAgentSetup
  profile?: string
  memory?: MemoryService | false
  /** Installation-wide values applied before this global agent is created. */
  config?: EkkoConfigPatch
}

export class GlobalEkkoAgent {
  readonly createdAt = Date.now()
  lastUsedAt = this.createdAt
  runCount = 0
  private readonly options: GlobalEkkoAgentOptions
  private readonly setup: EkkoAgentSetup
  private readonly skillDirectory: string
  private readonly logDirectory: string
  private readonly workspaceDirectory: string
  private fileLogger: EkkoFileLogger
  private runtime?: AgentRuntime
  private activeRuns = 0
  private runtimeRefreshPending = false
  private readonly memory?: MemoryService
  private readonly memoryDatabasePath?: string

  constructor(options: GlobalEkkoAgentOptions) {
    this.options = options
    this.setup = options.setup
    if (options.config) this.setup.config.update(options.config)
    const profileLayout = this.setup.profile(options.profile)
    this.skillDirectory = profileLayout.skillDirectory
    this.logDirectory = profileLayout.logDirectory
    this.workspaceDirectory = profileLayout.workspaceDirectory
    this.fileLogger = this.createFileLogger()
    this.memory = options.memory === false ? undefined : options.memory ?? this.setup.memory
    this.memoryDatabasePath = this.memory === this.setup.memory
      ? this.setup.database.databasePath
      : undefined
  }

  async run(input: AgentRuntimeRunInput): Promise<AgentRuntimeRunResult> {
    this.lastUsedAt = Date.now()
    this.runCount += 1
    this.activeRuns += 1
    try {
      const runtime = this.runtimeInstance(await this.jevRuntimeConfig())
      return await runtime.run(this.withDefaultWorkspace(input))
    } finally {
      this.activeRuns -= 1
      this.applyPendingRuntimeRefresh()
      reloadGlobalEkkoSetupAfterRecovery()
    }
  }

  async runIsolated(
    options: Omit<AgentRuntimeOptions, 'logWriter' | 'logProfile'>,
    input: AgentRuntimeRunInput,
  ): Promise<AgentRuntimeRunResult> {
    this.activeRuns += 1
    try {
      const runtime = this.setup.createRuntime({
        ...options,
        // HERMES_CUSTOM[tool-waterfall] P1：瀑布观测钩子（经 setup 的 runtimeOverrides 直通 AgentRuntime）
        toolExecuteHooks: options.toolExecuteHooks ?? ekkoToolExecuteHooks,
        jev: await this.jevRuntimeConfig(),
        profile: this.options.profile || 'default',
        memory: options.memory ?? false,
        logWriter: this.fileLogger,
        logProfile: this.options.profile || 'default',
      })
      return await runtime.run(input)
    } finally {
      this.activeRuns -= 1
      reloadGlobalEkkoSetupAfterRecovery()
    }
  }

  async estimateContext(input: AgentRuntimeRunInput): Promise<AgentRuntimeContextEstimate> {
    return this.runtimeInstance().estimateContext(this.withDefaultWorkspace(input))
  }

  sessionWorkspaceDirectory(sessionId: string): string {
    return this.setup.directories.sessionWorkspaceDirectory(this.options.profile || 'default', sessionId)
  }

  hasBackgroundTasks(sessionId?: string): boolean {
    return this.runtime?.hasBackgroundTasks(sessionId) ?? false
  }

  isIdleForSetupReload(): boolean {
    return this.activeRuns === 0 && !this.hasBackgroundTasks()
  }

  async abortBackgroundTasks(sessionId?: string): Promise<number> {
    const count = await (this.runtime?.abortBackgroundTasks(sessionId) ?? 0)
    this.applyPendingRuntimeRefresh()
    reloadGlobalEkkoSetupAfterRecovery()
    return count
  }

  requestBoundaryInterrupt(
    input: AgentRuntimeBoundaryInterruptRequest,
  ): AgentRuntimeBoundaryInterruptResult {
    return this.runtime?.requestBoundaryInterrupt(input) ?? { status: 'not_running' }
  }

  close(): void {
    void this.runtime?.abortBackgroundTasks()
    this.runtime = undefined
  }

  refreshRuntime(): 'refreshed' | 'deferred' {
    if (this.activeRuns > 0 || this.hasBackgroundTasks()) {
      this.runtimeRefreshPending = true
      return 'deferred'
    }
    this.runtime = undefined
    this.fileLogger = this.createFileLogger()
    this.runtimeRefreshPending = false
    return 'refreshed'
  }

  status() {
    return {
      createdAt: this.createdAt,
      lastUsedAt: this.lastUsedAt,
      runCount: this.runCount,
      memoryEnabled: this.memory?.isEnabled ?? false,
      memoryDatabasePath: this.memoryDatabasePath,
      dataDirectory: this.setup.layout.rootDirectory,
      configDirectory: this.setup.layout.configDirectory,
      configPath: this.setup.layout.configPath,
      skillDirectory: this.skillDirectory,
      logDirectory: this.logDirectory,
      workspaceDirectory: this.workspaceDirectory,
      logFilePath: this.fileLogger.filePath,
      profile: this.options.profile || 'default',
      recovery: this.setup.recovery.snapshot(),
    }
  }

  readConfig(): EkkoConfig {
    return this.setup.config.read()
  }

  private runtimeInstance(jev?: EkkoJevConfig): AgentRuntime {
    this.applyPendingRuntimeRefresh()
    if (this.runtime) {
      if (jev) this.runtime.jev.configure(jev)
      return this.runtime
    }
    this.runtime = this.setup.createRuntime({
      // HERMES_CUSTOM[tool-waterfall] P1：瀑布观测钩子（常驻 runtime 路径）
      toolExecuteHooks: ekkoToolExecuteHooks,
      jev: jev ?? false,
      profile: this.options.profile || 'default',
      memory: this.memory ?? false,
      logWriter: this.fileLogger,
      logProfile: this.options.profile || 'default',
    })
    return this.runtime
  }

  private async jevRuntimeConfig(): Promise<EkkoJevConfig> {
    try {
      return await getJevRuntimeConfig()
    } catch {
      logger.warn('[ekko-agent] Studio JEV settings unavailable; JEV is disabled for this run')
      return { ...DEFAULT_EKKO_JEV_CONFIG }
    }
  }

  private applyPendingRuntimeRefresh(): void {
    if (!this.runtimeRefreshPending || this.activeRuns > 0 || this.hasBackgroundTasks()) return
    this.runtime = undefined
    this.fileLogger = this.createFileLogger()
    this.runtimeRefreshPending = false
  }

  private createFileLogger(): EkkoFileLogger {
    return new EkkoFileLogger({
      directory: this.logDirectory,
      maxBytes: this.setup.config.read().logging.maxBytes,
    })
  }

  private withDefaultWorkspace(input: AgentRuntimeRunInput): AgentRuntimeRunInput {
    if (input.toolContext?.workspaceRoot || input.toolContext?.cwd) return input
    const sessionId = (
      input.toolContext?.sessionId ||
      (typeof input.metadata?.session_id === 'string' ? input.metadata.session_id : '')
    ).trim()
    if (!sessionId) return input
    const workspace = this.sessionWorkspaceDirectory(sessionId)
    return {
      ...input,
      toolContext: {
        ...input.toolContext,
        cwd: workspace,
        workspaceRoot: workspace,
        workspaceId: input.toolContext?.workspaceId || workspace,
      },
    }
  }
}

export function createGlobalEkkoAgent(
  options: GlobalEkkoAgentOptions,
): GlobalEkkoAgent {
  return new GlobalEkkoAgent(options)
}

export interface SetupGlobalEkkoAgentOptions {
  baseDirectory?: string
  profiles?: string[]
  config?: EkkoConfigPatch
  env?: Record<string, string | undefined>
}

let globalEkkoSetup: EkkoAgentSetup | undefined
let globalEkkoSetupOptions: SetupGlobalEkkoAgentOptions | undefined
const globalEkkoAgents = new Map<string, GlobalEkkoAgent>()

function reloadGlobalEkkoSetupAfterRecovery(): boolean {
  if (!globalEkkoSetup?.recovery.snapshot().capabilities.database.restartRequired) return false
  if ([...globalEkkoAgents.values()].some(agent => !agent.isIdleForSetupReload())) return false

  const databasePath = globalEkkoSetup.layout.databasePath
  for (const agent of globalEkkoAgents.values()) agent.close()
  globalEkkoAgents.clear()
  globalEkkoSetup.close()
  globalEkkoSetup = undefined
  logger.info({ databasePath }, '[ekko-agent] persistent database repaired; setup will reopen automatically')
  return true
}

/**
 * Unified skill store (spec 2026-11-10-ekko-hermes-skill-store-unification):
 * idempotently register the read-only studio-skills shared root as an
 * external Skill directory for every known profile. User-added entries are
 * preserved; profile-local trees win on name collisions (Ekko discovers the
 * profile root first, externals after).
 */
function registerUnifiedSkillExternalDirectories(
  setup: EkkoAgentSetup,
  hermesProfilesRoot: string,
): void {
  const sharedRoot = EkkoDirectoryManager.studioSkillsSharedRoot(hermesProfilesRoot)
  seedStudioSkillsSharedRoot(setup, sharedRoot)
  try {
    for (const profile of setup.profiles()) {
      const existing = setup.config.getSkillProfile(profile.profile)?.externalDirectories ?? []
      if (existing.includes(sharedRoot)) continue
      setup.config.setSkillExternalDirectories([...existing, sharedRoot], profile.profile)
    }
  } catch (error) {
    // Registration is an enhancement, not a startup gate: a failure here must
    // not take Ekko down. The Skills view exposes the same setting manually.
    logger.warn({ sharedRoot, error: error instanceof Error ? error.message : String(error) },
      '[ekko-agent] unified skill store external-directory registration failed')
  }
}

/**
 * Seed the shared root from the bundled studio Skills. The bundle source is
 * the single origin (dev trees: the injected vendor package; packaged app:
 * dist/studio-skills). Seeding copies each skill under `<shared>/studio/`
 * and is idempotent — the shared root is read-only by contract, so a re-seed
 * only realigns it with the shipped origin. This replaces the old 52-copy
 * per-profile synchronization with exactly one copy per machine.
 */
function seedStudioSkillsSharedRoot(setup: EkkoAgentSetup, sharedRoot: string): void {
  const sourceDirectory = setup.directories.bundledSkillsSourceDirectory()
  if (!sourceDirectory) return
  try {
    const studioRoot = join(sharedRoot, 'studio')
    mkdirSync(studioRoot, { recursive: true })
    for (const entry of readdirSync(sourceDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const target = join(studioRoot, entry.name)
      const staging = join(studioRoot, `.${entry.name}.${randomUUID()}.tmp`)
      rmSync(staging, { recursive: true, force: true })
      cpSync(join(sourceDirectory, entry.name), staging, { recursive: true })
      rmSync(target, { recursive: true, force: true })
      renameSync(staging, target)
    }
  } catch (error) {
    // Seeding is an enhancement, not a startup gate; the Skills view and the
    // Hermes-side registration degrade to an empty shared root on failure.
    logger.warn({ sharedRoot, sourceDirectory, error: error instanceof Error ? error.message : String(error) },
      '[ekko-agent] studio-skills shared root seeding failed')
  }
}

export function setupGlobalEkkoAgent(
  options: SetupGlobalEkkoAgentOptions = {},
): EkkoAgentSetup {
  reloadGlobalEkkoSetupAfterRecovery()
  if (globalEkkoSetup) return globalEkkoSetup
  if (!globalEkkoSetupOptions) {
    globalEkkoSetupOptions = {
      ...options,
      ...(options.profiles ? { profiles: [...options.profiles] } : {}),
      ...(options.env ? { env: { ...options.env } } : {}),
    }
  }
  const setupOptions = globalEkkoSetupOptions
  const hermesProfilesRoot = getProfilesBaseDir()
  globalEkkoSetup = setupEkkoAgent({
    baseDirectory: setupOptions.baseDirectory ?? config.appHome,
    hermesRootDirectory: hermesProfilesRoot,
    // Unified skill store (spec 2026-11-10-ekko-hermes-skill-store-unification):
    // resolve profile skill trees through the host's own Hermes resolver.
    resolveProfileHome: getProfileDir,
    profiles: setupOptions.profiles ?? listProfileNames(),
    config: setupOptions.config,
    env: setupOptions.env,
  })
  registerUnifiedSkillExternalDirectories(globalEkkoSetup, hermesProfilesRoot)
  logger.info({
    dataDirectory: globalEkkoSetup.layout.rootDirectory,
    configPath: globalEkkoSetup.layout.configPath,
    databasePath: globalEkkoSetup.layout.databasePath,
    activeDatabasePath: globalEkkoSetup.database.databasePath,
    recoveryStatus: globalEkkoSetup.recovery.snapshot().status,
    profiles: globalEkkoSetup.profiles().map(profile => profile.profile),
  }, '[ekko-agent] setup complete')
  return globalEkkoSetup
}

export function getGlobalEkkoAgent(profile = 'default'): GlobalEkkoAgent {
  const normalizedProfile = String(profile || '').trim() || 'default'
  const setup = setupGlobalEkkoAgent()
  let agent = globalEkkoAgents.get(normalizedProfile)
  if (!agent) {
    setup.ensureProfile(normalizedProfile)
    agent = createGlobalEkkoAgent({
      setup,
      profile: normalizedProfile,
    })
    globalEkkoAgents.set(normalizedProfile, agent)
  }
  return agent
}

export function hasGlobalEkkoBackgroundTasks(sessionId: string): boolean {
  for (const agent of globalEkkoAgents.values()) {
    if (agent.hasBackgroundTasks(sessionId)) return true
  }
  return false
}

export async function abortGlobalEkkoBackgroundTasks(sessionId: string): Promise<number> {
  const counts = await Promise.all(
    [...globalEkkoAgents.values()].map(agent => agent.abortBackgroundTasks(sessionId)),
  )
  return counts.reduce((sum, count) => sum + count, 0)
}

export function refreshGlobalEkkoAgentRuntimes(): { refreshed: number; deferred: number } {
  let refreshed = 0
  let deferred = 0
  for (const agent of globalEkkoAgents.values()) {
    if (agent.refreshRuntime() === 'refreshed') refreshed += 1
    else deferred += 1
  }
  return { refreshed, deferred }
}

export function closeGlobalEkkoAgent(): void {
  denyPendingEkkoToolApprovals()
  cancelPendingEkkoClarifications()
  for (const agent of globalEkkoAgents.values()) agent.close()
  globalEkkoAgents.clear()
  globalEkkoSetup?.close()
  globalEkkoSetup = undefined
  globalEkkoSetupOptions = undefined
}
