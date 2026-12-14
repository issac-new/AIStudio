import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import {
  EKKO_CONFIG_DIRECTORY_NAME,
  EKKO_CONFIG_FILE_NAME,
  serializeDefaultEkkoConfig,
} from './config'

const BUILTIN_SKILL_MANIFEST_FILENAME = '.ekko-builtin-skills.json'
const BUILTIN_SKILL_MANIFEST_OWNER = 'ekko-agent'
const BUILTIN_SKILL_HASH_IGNORED_FILENAMES = new Set(['.DS_Store', 'Thumbs.db'])
const LEGACY_HERMES_SKILL_CLEANUP_FILENAME = '.ekko-hermes-skill-cleanup-v2.json'
const SKILL_RESET_QUARANTINE_PREFIX = '.ekko-skills-reset-'
// Skill-store unification (spec 2026-11-10-ekko-hermes-skill-store-unification):
// Ekko reads/writes the Hermes profile skill tree directly; the legacy
// `.ekko/skills` per-profile copies are migrated once and never rebuilt.
const SKILL_STORE_UNIFIED_MARKER_FILENAME = '.ekko-skill-store-unified-v3.json'

interface BuiltinSkillManifestEntry {
  owner?: string
  sourceHash?: string
  installedHash?: string
}

type BuiltinSkillManifest = Record<string, BuiltinSkillManifestEntry>

export interface EkkoDirectoryLayout {
  baseDirectory: string
  rootDirectory: string
  databasePath: string
  configDirectory: string
  configPath: string
  skillsDirectory: string
  logsDirectory: string
  workspaceDirectory: string
}

export interface EkkoDirectoryInitializationOptions {
  /**
   * Hermes Agent's root data directory. Its presence triggers the one-time
   * migration of the legacy per-profile Ekko skill copies into the Hermes
   * profile skill tree (spec 2026-11-10-ekko-hermes-skill-store-unification).
   */
  hermesRootDirectory?: string
  /** Host hook used to keep Core startup alive when the optional Skill tree fails. */
  onSkillError?: (error: unknown) => void
}

/**
 * Skill-store unification options. Profile skill trees resolve to the Hermes
 * side (default → Hermes root, named → `<root>/profiles/<name>`); Ekko never
 * keeps a second writable copy.
 */
export interface EkkoDirectoryManagerOptions {
  /** Hermes root (e.g. ~/.hermes); used when no explicit resolver is provided. */
  hermesProfilesRoot?: string
  /**
   * Explicit profile-home resolver injected by the host (server passes its own
   * `getProfileDir`). Takes precedence over `hermesProfilesRoot`; keeps a
   * single mapping source instead of a second Ekko-owned one.
   */
  resolveProfileHome?: (profile: string) => string
}

export interface EkkoSkillDirectoryCheck {
  ok: boolean
  sourceDirectory?: string
  targetDirectory: string
  bundledSkillCount: number
  missing: string[]
  unreadable: string[]
  detail: string
}

/**
 * Owns Ekko Agent's filesystem layout.
 *
 * Callers provide one base directory. Ekko keeps every owned artifact under
 * `<baseDirectory>/.ekko`; without an explicit base it uses the user's home.
 */
export class EkkoDirectoryManager {
  readonly baseDirectory: string
  readonly rootDirectory: string
  readonly databasePath: string
  readonly configDirectory: string
  readonly configPath: string
  readonly skillsDirectory: string
  readonly logsDirectory: string
  readonly workspaceDirectory: string
  private builtinSkills?: EkkoBuiltinSkillSynchronizer

  constructor(
    baseDirectory: string = homedir(),
    private readonly skillStoreOptions: EkkoDirectoryManagerOptions = {},
  ) {
    this.baseDirectory = resolve(baseDirectory || homedir())
    this.rootDirectory = join(this.baseDirectory, '.ekko')
    this.databasePath = join(this.rootDirectory, 'ekko.db')
    this.configDirectory = join(this.rootDirectory, EKKO_CONFIG_DIRECTORY_NAME)
    this.configPath = join(this.configDirectory, EKKO_CONFIG_FILE_NAME)
    this.skillsDirectory = join(this.rootDirectory, 'skills')
    this.logsDirectory = join(this.rootDirectory, 'logs')
    this.workspaceDirectory = join(this.rootDirectory, 'workspace')
  }

  initialize(options: EkkoDirectoryInitializationOptions = {}): EkkoDirectoryLayout {
    this.builtinSkills = EkkoBuiltinSkillSynchronizer.createDefault()
    this.initializeConfigDirectory()
    let skillError: unknown
    let fatalSkillError = false
    try {
      this.cleanupSkillResetQuarantines()
      if (options.hermesRootDirectory) {
        this.skillStoreOptions.hermesProfilesRoot ??= resolve(options.hermesRootDirectory)
        skillError = this.migrateLegacySkillStore()
      }
      // Without a Hermes root (standalone tests) the legacy tree is neither
      // migrated nor recreated — profile paths resolve to the sidecar area.
    } catch (error) {
      skillError = error
      fatalSkillError = true
    }
    if (skillError && options.onSkillError) options.onSkillError(skillError)
    else if (fatalSkillError) throw skillError
    mkdirSync(this.workspaceDirectory, { recursive: true })
    return this.layout()
  }

  /**
   * Creates the global configuration boundary without overwriting an existing
   * file. Profile-specific configuration directories are intentionally not
   * created or loaded yet.
   */
  initializeConfigDirectory(): string {
    mkdirSync(this.configDirectory, { recursive: true, mode: 0o700 })
    try {
      writeFileSync(this.configPath, serializeDefaultEkkoConfig(), {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      })
    } catch (error) {
      if (!isErrorWithCode(error, 'EEXIST')) throw error
    }
    return this.configPath
  }

  /**
   * Writable profile Skill root. Unified store (spec 2026-11-10): this is the
   * Hermes profile skill tree, shared read/write with the Hermes kernel —
   * Ekko never keeps a second copy, and bundled Skills are no longer synced
   * here (the 22 studio Skills live in the read-only shared root registered
   * as external directories by the host).
   */
  profileSkillsDirectory(profile = 'default'): string {
    const directory = this.profileSkillsPath(profile)
    mkdirSync(directory, { recursive: true })
    return directory
  }

  /** Pure path resolution used while Skills are degraded. It performs no I/O. */
  profileSkillsPath(profile = 'default'): string {
    return join(this.resolveProfileHome(profile), 'skills')
  }

  /**
   * Profile home resolution prefers the host-injected resolver (the server
   * passes its own `getProfileDir`), falls back to the Hermes root
   * (default → root, named → `<root>/profiles/<name>`), and finally to the
   * Ekko sidecar area — never to the legacy `.ekko/skills` tree.
   */
  private resolveProfileHome(profile = 'default'): string {
    const resolver = this.skillStoreOptions.resolveProfileHome
    if (resolver) {
      try {
        return resolve(String(resolver(profile)))
      } catch {
        // Fall through to the Hermes-root derivation below.
      }
    }
    const root = this.skillStoreOptions.hermesProfilesRoot
    if (root) {
      const normalized = profileDirectoryName(profile)
      return normalized === 'default' ? resolve(root) : join(resolve(root), 'profiles', normalized)
    }
    return this.skillSidecarPath(profile)
  }

  /**
   * Ekko-owned sidecar area (backups / archive / metadata for the Skill
   * manager). Kept outside the shared Hermes tree so recursive scanners never
   * see archived SKILL.md ghosts.
   */
  skillSidecarDirectory(profile = 'default'): string {
    const directory = this.skillSidecarPath(profile)
    mkdirSync(directory, { recursive: true })
    return directory
  }

  skillSidecarPath(profile = 'default'): string {
    return join(this.rootDirectory, 'skill-sidecar', profileDirectoryName(profile))
  }

  bundledSkillsSourceDirectory(): string | undefined {
    return this.builtinSkills?.directory
  }

  /**
   * Read-only shared root for the 22 studio Skills (deployed by the repo's
   * runtime-manifest under `<hermes root>/hermes-agent/studio-skills`).
   * Single TS source of truth for this derivation; the standalone
   * register/maintenance scripts follow the same rule and tests assert all
   * derivations agree.
   */
  static studioSkillsSharedRoot(hermesProfilesRoot: string): string {
    return join(resolve(hermesProfilesRoot), 'hermes-agent', 'studio-skills')
  }

  synchronizeProfileSkills(profile = 'default'): string {
    return this.profileSkillsDirectory(profile)
  }

  /**
   * Health check for the unified skill store: the shared Hermes profile tree
   * must exist and stay readable. The studio shared root is registered as an
   * external directory by the host and is not re-verified here — the Ekko
   * directory layer must not carry a second copy of its deployment path.
   */
  checkProfileSkills(profile = 'default'): EkkoSkillDirectoryCheck {
    const targetDirectory = this.profileSkillsPath(profile)
    if (!isDirectory(targetDirectory)) {
      return {
        ok: false,
        targetDirectory,
        bundledSkillCount: 0,
        missing: [],
        unreadable: [],
        detail: 'Unified skill store is unavailable: the Hermes profile skill tree is missing.',
      }
    }
    return {
      ok: true,
      targetDirectory,
      bundledSkillCount: 0,
      missing: [],
      unreadable: [],
      detail: 'Unified skill store is readable (Hermes profile tree; studio Skills via external directories).',
    }
  }

  profileLogsDirectory(profile = 'default'): string {
    const directory = this.profileLogsPath(profile)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    return directory
  }

  profileLogsPath(profile = 'default'): string {
    return join(this.logsDirectory, profileDirectoryName(profile))
  }

  profileWorkspaceDirectory(profile = 'default'): string {
    const directory = join(this.workspaceDirectory, profileDirectoryName(profile))
    mkdirSync(directory, { recursive: true })
    return directory
  }

  sessionWorkspaceDirectory(profile: string, sessionId: string): string {
    const directory = join(
      this.workspaceDirectory,
      profileDirectoryName(profile),
      sessionDirectoryName(sessionId),
    )
    mkdirSync(directory, { recursive: true })
    return directory
  }

  /** Discover persisted profiles from every profile-owned directory root.
   * The legacy skills tree no longer backs profile discovery — it is migrated
   * and deleted under the unified store. */
  profileNames(): string[] {
    const profiles = new Set<string>()
    for (const root of [this.logsDirectory, this.workspaceDirectory]) {
      let entries
      try {
        entries = readdirSync(root, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        try {
          profiles.add(profileDirectoryName(entry.name))
        } catch {
          // Ignore filesystem entries that cannot represent an Ekko profile.
        }
      }
    }
    return [...profiles].sort((left, right) => left.localeCompare(right))
  }

  layout(): EkkoDirectoryLayout {
    return {
      baseDirectory: this.baseDirectory,
      rootDirectory: this.rootDirectory,
      databasePath: this.databasePath,
      configDirectory: this.configDirectory,
      configPath: this.configPath,
      skillsDirectory: this.skillsDirectory,
      logsDirectory: this.logsDirectory,
      workspaceDirectory: this.workspaceDirectory,
    }
  }

  /**
   * One-time migration to the unified skill store (v3, spec
   * 2026-11-10-ekko-hermes-skill-store-unification): skills unique to the
   * legacy `.ekko/skills/<profile>` copies move into the Hermes profile tree
   * (same-name collisions keep the Hermes version), then the legacy tree is
   * quarantined and deleted. Idempotent via the v3 marker; the standalone
   * maintenance script (scripts/maintenance/ekko-skill-store-migration.mjs)
   * shares the same marker and rules.
   */
  private migrateLegacySkillStore(): unknown | undefined {
    const markerPath = join(this.rootDirectory, SKILL_STORE_UNIFIED_MARKER_FILENAME)
    if (existsSync(markerPath)) return undefined
    if (!existsSync(this.skillsDirectory)) {
      this.writeSkillStoreMarker(markerPath)
      return undefined
    }

    const bundled = this.builtinSkills ? listBundledSkillNames(this.builtinSkills.directory) : []
    const bundledSet = new Set(bundled.map((name) => name.toLowerCase()))
    const profiles = new Set(['default', ...this.profileNames()])
    for (const profile of profiles) {
      const legacyProfileDirectory = join(this.skillsDirectory, profileDirectoryName(profile))
      let entries
      try {
        entries = readdirSync(legacyProfileDirectory, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
        if (bundledSet.has(entry.name.toLowerCase())) continue
        // A skill Ekko owns that the bundle never shipped: move it into the
        // shared tree. Same-name collisions keep the Hermes version.
        const targetDirectory = join(this.profileSkillsPath(profile), entry.name)
        if (existsSync(targetDirectory)) continue
        try {
          mkdirSync(this.profileSkillsPath(profile), { recursive: true })
          renameSync(join(legacyProfileDirectory, entry.name), targetDirectory)
        } catch (error) {
          console.warn(
            `[ekko-agent] skill-store migration could not move ${entry.name} for profile ${profile}: ` +
            `${error instanceof Error ? error.message : String(error)}`,
          )
        }
      }
    }

    const deferredError = this.quarantineSkillsDirectoryForReset()
    if (deferredError) {
      // Windows can temporarily deny both deletion and rename. Retry the full
      // migration next startup; no marker is written until the old tree is
      // detached, so already-moved skills are simply skipped (idempotent).
      return deferredError
    }
    this.writeSkillStoreMarker(markerPath)
    return undefined
  }

  private writeSkillStoreMarker(markerPath: string): void {
    const marker = `${JSON.stringify({
      version: 3,
      hermesProfilesRoot: this.skillStoreOptions.hermesProfilesRoot
        ? resolve(this.skillStoreOptions.hermesProfilesRoot)
        : undefined,
      skillStore: 'unified',
    }, null, 2)}\n`
    const temporaryMarkerPath = `${markerPath}.${randomUUID()}.tmp`
    try {
      writeFileSync(temporaryMarkerPath, marker, { encoding: 'utf8', mode: 0o600 })
      renameSync(temporaryMarkerPath, markerPath)
    } catch (error) {
      try {
        rmSync(temporaryMarkerPath, { force: true })
      } catch {
        // Preserve the marker write failure that caused the cleanup attempt.
      }
      // The marker only prevents repeating this idempotent migration; failure
      // to persist it must not make Ekko unavailable.
      console.warn(
        `[ekko-agent] failed to persist skill-store unification marker at ${markerPath}: ` +
        `${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  /**
   * Atomically removes the complete active Skills tree before recreating it.
   * Deleting the detached tree is best-effort because Windows scanners can
   * keep individual files open even after the active path has been reset.
   */
  private quarantineSkillsDirectoryForReset(): unknown | undefined {
    if (!existsSync(this.skillsDirectory)) return undefined
    const quarantineDirectory = join(
      this.rootDirectory,
      `${SKILL_RESET_QUARANTINE_PREFIX}${randomUUID()}`,
    )
    try {
      renameSync(this.skillsDirectory, quarantineDirectory)
    } catch (error) {
      if (!isTransientWindowsFilesystemError(error)) throw error
      console.warn(
        `[ekko-agent] Skill reset was deferred because Windows denied access to ${this.skillsDirectory}: ` +
        `${error instanceof Error ? error.message : String(error)}`,
      )
      return error
    }

    this.removeSkillResetQuarantine(quarantineDirectory)
    return undefined
  }

  private cleanupSkillResetQuarantines(): void {
    let entries
    try {
      entries = readdirSync(this.rootDirectory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith(SKILL_RESET_QUARANTINE_PREFIX)) continue
      this.removeSkillResetQuarantine(join(this.rootDirectory, entry.name))
    }
  }

  private removeSkillResetQuarantine(directory: string): void {
    try {
      rmSync(directory, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      })
    } catch (error) {
      console.warn(
        `[ekko-agent] detached legacy Skill directory will be cleaned on a later startup (${directory}): ` +
        `${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
}

function profileDirectoryName(value: string): string {
  const profile = String(value || '').trim() || 'default'
  return safeDirectoryName(profile, 'profile')
}

function sessionDirectoryName(value: string): string {
  const sessionId = String(value || '').trim()
  if (!sessionId) throw new Error('Ekko session directory name is required')
  return safeDirectoryName(sessionId, 'session')
}

function safeDirectoryName(value: string, kind: 'profile' | 'session'): string {
  if (
    value === '.' ||
    value === '..' ||
    /[<>:"/\\|?*\u0000-\u001f]/u.test(value)
  ) {
    throw new Error(`Invalid Ekko ${kind} directory name: ${value}`)
  }
  return value
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** Top-level skill directory names shipped by the bundle source (sorted). */
function listBundledSkillNames(sourceDirectory: string): string[] {
  try {
    return readdirSync(sourceDirectory, { withFileTypes: true })
      .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
      .map(entry => entry.name)
      .sort((left, right) => left.localeCompare(right))
  } catch {
    return []
  }
}

class EkkoBuiltinSkillSynchronizer {
  private constructor(private readonly sourceDirectory: string) {}

  get directory(): string {
    return this.sourceDirectory
  }

  static createDefault(): EkkoBuiltinSkillSynchronizer | undefined {
    const override = process.env.EKKO_BUILTIN_SKILLS_DIR?.trim()
    const sourceDirectory = override
      ? resolve(override)
      : [
          // Production server bundle: dist/server/index.js with dist/studio-skills
          // (shared-root seed origin, spec 2026-11-10-ekko-hermes-skill-store-unification).
          resolve(__dirname, '../studio-skills'),
          // Ekko package source/build: src or dist with package/skills.
          resolve(__dirname, '../skills'),
          resolve(process.cwd(), 'packages/ekko-agent/skills'),
        ].find(isDirectory)
    return sourceDirectory ? new EkkoBuiltinSkillSynchronizer(sourceDirectory) : undefined
  }

  sync(targetDirectory: string): void {
    if (!isDirectory(this.sourceDirectory)) return
    const target = resolve(targetDirectory)
    mkdirSync(target, { recursive: true })
    const manifest = readBuiltinSkillManifest(target)
    let manifestChanged = false

    for (const entry of readdirSync(this.sourceDirectory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name))) {
      if (
        !entry.isDirectory() ||
        entry.name.startsWith('.') ||
        !isFile(join(this.sourceDirectory, entry.name, 'SKILL.md'))
      ) continue

      const sourceSkillDirectory = join(this.sourceDirectory, entry.name)
      const targetSkillDirectory = join(target, entry.name)
      const sourceHash = hashBuiltinSkillDirectory(sourceSkillDirectory)

      if (!existsSync(targetSkillDirectory)) {
        const installedHash = installBuiltinSkill(sourceSkillDirectory, targetSkillDirectory)
        manifest[entry.name] = {
          owner: BUILTIN_SKILL_MANIFEST_OWNER,
          sourceHash,
          installedHash,
        }
        manifestChanged = true
        continue
      }

      if (!isPlainDirectory(targetSkillDirectory)) continue
      const currentHash = hashBuiltinSkillDirectory(targetSkillDirectory)
      const manifestEntry = manifest[entry.name]
      const isUnchangedManagedCopy = manifestEntry?.owner === BUILTIN_SKILL_MANIFEST_OWNER &&
        manifestEntry.installedHash === currentHash
      const isIdenticalUnmanagedCopy = !manifestEntry && currentHash === sourceHash

      if (isUnchangedManagedCopy && manifestEntry.sourceHash !== sourceHash) {
        const installedHash = installBuiltinSkill(sourceSkillDirectory, targetSkillDirectory)
        manifest[entry.name] = {
          owner: BUILTIN_SKILL_MANIFEST_OWNER,
          sourceHash,
          installedHash,
        }
        manifestChanged = true
      } else if (isIdenticalUnmanagedCopy) {
        manifest[entry.name] = {
          owner: BUILTIN_SKILL_MANIFEST_OWNER,
          sourceHash,
          installedHash: currentHash,
        }
        manifestChanged = true
      }
    }

    if (manifestChanged) writeBuiltinSkillManifest(target, manifest)
  }
}

function installBuiltinSkill(sourceDirectory: string, targetDirectory: string): string {
  const parentDirectory = resolve(targetDirectory, '..')
  const name = basename(targetDirectory)
  const stagingDirectory = join(parentDirectory, `.${name}.${randomUUID()}.tmp`)
  const previousDirectory = join(parentDirectory, `.${name}.${randomUUID()}.previous`)

  try {
    cpSync(sourceDirectory, stagingDirectory, {
      recursive: true,
      force: false,
      errorOnExist: true,
      preserveTimestamps: true,
    })
  } catch (error) {
    rmSync(stagingDirectory, { recursive: true, force: true })
    throw error
  }

  if (!existsSync(targetDirectory)) {
    renameSync(stagingDirectory, targetDirectory)
    return hashBuiltinSkillDirectory(targetDirectory)
  }

  renameSync(targetDirectory, previousDirectory)
  try {
    renameSync(stagingDirectory, targetDirectory)
  } catch (error) {
    renameSync(previousDirectory, targetDirectory)
    rmSync(stagingDirectory, { recursive: true, force: true })
    throw error
  }
  rmSync(previousDirectory, { recursive: true, force: true })
  return hashBuiltinSkillDirectory(targetDirectory)
}

function readBuiltinSkillManifest(targetDirectory: string): BuiltinSkillManifest {
  try {
    const parsed = JSON.parse(readFileSync(
      join(targetDirectory, BUILTIN_SKILL_MANIFEST_FILENAME),
      'utf8',
    ))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as BuiltinSkillManifest
      : {}
  } catch {
    return {}
  }
}

function writeBuiltinSkillManifest(
  targetDirectory: string,
  manifest: BuiltinSkillManifest,
): void {
  const sorted: BuiltinSkillManifest = {}
  for (const name of Object.keys(manifest).sort()) sorted[name] = manifest[name]
  writeFileSync(
    join(targetDirectory, BUILTIN_SKILL_MANIFEST_FILENAME),
    `${JSON.stringify(sorted, null, 2)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  )
}

function hashBuiltinSkillDirectory(directory: string): string {
  const hash = createHash('sha256')
  hashBuiltinSkillDirectoryInto(hash, directory, '')
  return hash.digest('hex')
}

function hashBuiltinSkillDirectoryInto(
  hash: ReturnType<typeof createHash>,
  directory: string,
  relativeDirectory: string,
): void {
  const entries = readdirSync(directory, { withFileTypes: true })
    .filter(entry => !BUILTIN_SKILL_HASH_IGNORED_FILENAMES.has(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name))

  for (const entry of entries) {
    const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name
    const fullPath = join(directory, entry.name)
    if (entry.isDirectory()) {
      hash.update(`dir\0${relativePath}\0`)
      hashBuiltinSkillDirectoryInto(hash, fullPath, relativePath)
    } else if (entry.isFile()) {
      hash.update(`file\0${relativePath}\0`)
      hash.update(readFileSync(fullPath))
      hash.update('\0')
    }
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function isPlainDirectory(path: string): boolean {
  try {
    return lstatSync(path).isDirectory()
  } catch {
    return false
  }
}

function isErrorWithCode(error: unknown, code: string): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === code
}

function isTransientWindowsFilesystemError(error: unknown): boolean {
  if (process.platform !== 'win32' || !(error instanceof Error) || !('code' in error)) return false
  return ['EACCES', 'EBUSY', 'EPERM'].includes(String(error.code))
}
