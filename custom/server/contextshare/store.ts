// 团队上下文共享存储路径与 JSON 读写工具（L058）。
// 路径与原子写统一走 lib/paths 与 lib/fs-store（K15/K16 单一事实源），不新建自有 SQLite 库。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { underWebUi } from '../lib/paths'
import { atomicWriteJson, atomicWriteText } from '../lib/fs-store'

/** 运行态数据根：CONTEXT_SHARE_STORE（env，测试隔离必设到 tmpdir）→ <HERMES_WEB_UI_HOME>/contextshare */
export function contextShareDir(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = (env.CONTEXT_SHARE_STORE ?? '').trim()
  return explicit || underWebUi('contextshare')
}

export function poolFilePath(env: NodeJS.ProcessEnv = process.env): string {
  return join(contextShareDir(env), 'pool.json')
}

export function baselinesDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(contextShareDir(env), 'baselines')
}

export function baselineFilePath(name: string, env: NodeJS.ProcessEnv = process.env): string {
  return join(baselinesDir(env), `${name}.json`)
}

export function outputsRootDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(contextShareDir(env), 'outputs')
}

export function conventionDismissedPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(contextShareDir(env), 'convention-dismissed.json')
}

/** 严格读 JSON：仅 ENOENT 返回空值工厂结果，其余（含 JSON 语法错）上抛，防坏档被当空账覆写。 */
export function readJsonStrict<T>(file: string, empty: () => T): T {
  try {
    const raw = readFileSync(file, 'utf8')
    return JSON.parse(raw) as T
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return empty()
    throw e
  }
}

/** 在格式化 JSON 文件里找指定 id 记录所在的 1-based 行号，作为物理可核来源锚点；找不到返回 null。 */
export function jsonRecordLineAnchor(filePath: string, id: string): { path: string; line: number } | null {
  try {
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/)
    const needle = `"id": ${JSON.stringify(id)}`
    const idx = lines.findIndex((l) => l.includes(needle))
    if (idx >= 0) return { path: filePath, line: idx + 1 }
    return null
  } catch {
    return null
  }
}

export { atomicWriteJson, atomicWriteText }
