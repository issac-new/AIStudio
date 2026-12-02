// custom/server/cua/source.ts
// zcode CUA 源码目录解析：显式 env → 仓内 vendor → 旧兄弟 upstream → 旧 ncwk 布局。
// 单一事实源；broker.ts 与 scene.ts 都从这里取，避免两套相对路径假设。
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

function findUp(start: string): string | null {
  let dir = start
  for (let i = 0; i < 8; i++) {
    for (const rel of ['vendor/zcode/packages/zcode-cua', 'upstream/zcode/packages/zcode-cua']) {
      const candidate = join(dir, rel)
      if (existsSync(join(candidate, 'broker-server.js'))) return candidate
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

export function cuaSourceDir(): string {
  const explicit = process.env.ZCODE_CUA_SOURCE_ROOT?.trim()
  if (explicit) {
    const direct = join(explicit, 'packages', 'zcode-cua')
    if (existsSync(join(direct, 'broker-server.js'))) return direct
    const nested = join(explicit, 'zcode', 'packages', 'zcode-cua')
    if (existsSync(join(nested, 'broker-server.js'))) return nested
    return direct
  }
  const found = findUp(__dirname) ?? findUp(process.cwd())
  if (found) return found
  return join(process.env.HOME ?? '~', 'lab', 'ncwk', 'upstream', 'zcode', 'packages', 'zcode-cua')
}

export function cuaModulePath(name: string): string {
  return join(cuaSourceDir(), name)
}
