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

/**
 * 建一次性的「id → 文件内行号锚点」查询闭包：整个文件只读取与分行一次，
 * 后续查 N 个条目都是内存查找（防逐条 readFileSync 造成的 O(N²) 事件循环阻塞）。
 */
export function makeJsonLineLookup(filePath: string): (id: string) => { path: string; line: number } | null {
  let lines: string[] | null = null
  try {
    lines = readFileSync(filePath, 'utf8').split(/\r?\n/)
  } catch {
    return () => null
  }
  const lineById = new Map<string, number>()
  for (let i = 0; i < lines.length; i++) {
    for (const m of (lines[i] ?? '').matchAll(/"id":\s*("(?:[^"\\]|\\.)*")/g)) {
      if (!m[1]) continue
      try {
        const idVal = JSON.parse(m[1]) as unknown
        if (typeof idVal === 'string' && !lineById.has(idVal)) lineById.set(idVal, i + 1)
      } catch {
        // 非字符串 id 跳过
      }
    }
  }
  return (id: string) => {
    const line = lineById.get(id)
    return line !== undefined ? { path: filePath, line } : null
  }
}

export { atomicWriteJson, atomicWriteText }
