// 升级复演（spec 2026-12-10-retro-batch5 §变更2，D3/D4）：
// 每库三步＝空库走开库路径得全新库表 → 按 config/db-stores.json 基线造「已发布形状」旧库并每表种一行
// → 用新代码开旧库得升级后库表；断言两条＝全新库每表每列升级后都在、种下的行还在。
// 复演不碰用户目录：五库开库入口全部走临时目录（ORCHESTRATOR_DB / 路径参数 / CHANGE_GOV_DB /
// EKKO_UI_DB / HARNESS2_STORE+HARNESS2_STORE_SQLITE，先例见各库既有测试）。
// 运行形态（脚本 scripts/db-migrate-check.mjs 驱动，默认直跑即全量）：
//   DB_MIGRATE_TAP_MODE=1     → 只注册 19 个复演测试点（=库×表，供 qgate 内核 minTotal 核对）
//   DB_MIGRATE_CAPTURE_OUT=…  → 只注册基线实录测试（--capture-baseline 的执行体）
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import {
  resetOrchestratorForTests,
  orchestratorDb,
} from '../../orchestrator/store'
import { createEventLogStore } from '../../loop/graph/event-log-store'
import { listFreezeWindows, resetChangeGovDbForTest } from '../../governance/change-governance-store'
import { SurfaceStore, _resetSurfaceStoreForTests } from '../../ekko-ui/surface-store'
import { readStore } from '../../harness/workbench/store'
import {
  deriveSqliteKind,
  findReferences,
  isTestFilePath,
  scanNodeSqliteRegistration,
  stripCommentLines,
} from '../../../../scripts/db-migrate-check.mjs'

const REPO_ROOT = resolve(__dirname, '../../../..')
const TAP_MODE = process.env.DB_MIGRATE_TAP_MODE === '1'
const CAPTURE_OUT = process.env.DB_MIGRATE_CAPTURE_OUT ?? ''

interface ColumnSpec { name: string; type: string; notnull: boolean; dflt: string | null; pk: number }
type Schema = Record<string, ColumnSpec[]>

const CONFIG = JSON.parse(readFileSync(join(REPO_ROOT, 'config/db-stores.json'), 'utf8')) as {
  baseline?: Record<string, Schema>
}
const baselineOf = (id: string): Schema => CONFIG.baseline?.[id] ?? {}

// ── 通用夹具 ──

const tmpDirs: string[] = []
const mkTmp = (): string => { const d = mkdtempSync(join(tmpdir(), 'dbreplay-')); tmpDirs.push(d); return d }
afterEach(() => { for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

/** env 保存/恢复：开库入口靠 env 指临时路径，测完必须逐键还原，不污染其他测试 */
function withEnv<T>(keys: readonly string[], fn: () => T): T {
  const saved = keys.map((k) => [k, process.env[k]] as const)
  try { return fn() } finally {
    for (const [k, v] of saved) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  }
}

/** 库表实录：sqlite_master 枚举表 + pragma table_info 逐列（列名/类型/非空/默认值/主键） */
function readSchema(file: string): Schema {
  const db = new DatabaseSync(file)
  try {
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all() as Array<{ name: string }>
    const out: Schema = {}
    for (const t of tables) {
      const rows = db.prepare(`PRAGMA table_info("${t.name}")`).all() as Array<Record<string, unknown>>
      out[t.name] = rows.map((r) => ({
        name: String(r.name),
        type: String(r.type ?? ''),
        notnull: Number(r.notnull) === 1,
        dflt: r.dflt_value === null || r.dflt_value === undefined ? null : String(r.dflt_value),
        pk: Number(r.pk),
      }))
    }
    return out
  } finally { db.close() }
}

function rowCount(file: string, tables: readonly string[]): Record<string, number> {
  const db = new DatabaseSync(file)
  try {
    const out: Record<string, number> = {}
    for (const t of tables) {
      const r = db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number | bigint }
      out[t] = Number(r.n)
    }
    return out
  } finally { db.close() }
}

const NUMERIC_TYPE = /INT|REAL|FLOA|DOUB|NUM/i

/** 种行值：主键列 INTEGER 给序号、其余给确定性文本，满足全部 NOT NULL 约束；
 * 名为 json（或 *_json）的 TEXT 列种 '{}'——harness workbench 开库路径会把行读回 JSON.parse
 * （workbench/store.ts sqliteRead load），种非法 JSON 会让「开旧库」这步本身炸掉。 */
function seedValue(table: string, c: ColumnSpec): string | number {
  if (c.pk > 0 && NUMERIC_TYPE.test(c.type)) return c.pk
  if (c.pk > 0) return `seed-${table}-${c.pk}`
  if (NUMERIC_TYPE.test(c.type)) return 1
  if (c.name === 'json' || c.name.endsWith('_json')) return '{}'
  return `seed-${table}.${c.name}`
}

/** 按基线 DDL 造「已发布形状」旧库，每表种一行（只用基线声明的列，天然不含基线之后的新列） */
function buildReleasedShapeDb(file: string, tables: Schema): void {
  const db = new DatabaseSync(file)
  try {
    for (const [table, cols] of Object.entries(tables)) {
      const pkCols = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk)
      const defs = cols.map((c) => {
        const parts = [`"${c.name}"`]
        if (c.type) parts.push(c.type)
        if (pkCols.length === 1 && c.pk === 1) parts.push('PRIMARY KEY')
        if (c.notnull) parts.push('NOT NULL')
        if (c.dflt !== null && c.dflt !== undefined) parts.push(`DEFAULT ${c.dflt}`)
        return parts.join(' ')
      })
      if (pkCols.length > 1) defs.push(`PRIMARY KEY (${pkCols.map((c) => `"${c.name}"`).join(', ')})`)
      db.exec(`CREATE TABLE "${table}" (${defs.join(', ')})`)
      if (cols.length > 0) {
        const names = cols.map((c) => `"${c.name}"`).join(', ')
        const marks = cols.map(() => '?').join(', ')
        db.prepare(`INSERT INTO "${table}" (${names}) VALUES (${marks})`)
          .run(...cols.map((c) => seedValue(table, c)))
      }
    }
  } finally { db.close() }
}

/**
 * 复演两条断言的判定点（单一实现，负例夹具与正式复演共用，探针只许改这里）：
 * 全新库该表的每一列升级后都在；种下的行（count≥1）还在。
 */
function tableProblems(table: string, fresh: Schema, upgraded: Schema, counts: Record<string, number>): string[] {
  const problems: string[] = []
  if (!fresh[table]) {
    problems.push(`全新库缺表 ${table}（基线与当前代码漂移？发版时须重跑 --capture-baseline）`)
  } else if (!upgraded[table]) {
    problems.push(`升级后库缺表 ${table}`)
  } else {
    const upgradedNames = new Set(upgraded[table].map((c) => c.name))
    for (const c of fresh[table]) {
      if (!upgradedNames.has(c.name)) problems.push(`升级后缺列 ${table}.${c.name}（新增列没有升级路径）`)
    }
  }
  if ((counts[table] ?? 0) < 1) problems.push(`种下的行丢失 ${table}（count=${counts[table] ?? 0}）`)
  return problems
}

// ── 五库开库入口（全部指向临时目录；close 丢缓存句柄，杜绝串库） ──

interface StoreSpec {
  id: string
  envKeys: string[]
  dbPathIn(dir: string): string
  open(dir: string): void
  close(): void
}

const SPECS: StoreSpec[] = [
  {
    id: 'orchestrator',
    envKeys: ['ORCHESTRATOR_DB'],
    dbPathIn: (dir) => join(dir, 'orchestrator.sqlite'),
    open(dir) {
      process.env.ORCHESTRATOR_DB = join(dir, 'orchestrator.sqlite')
      resetOrchestratorForTests()
      orchestratorDb() // SCHEMA（CREATE IF NOT EXISTS）+ try/catch ALTER（store.ts:129-152）
    },
    close() { resetOrchestratorForTests() },
  },
  {
    id: 'loop-graph-events',
    envKeys: [],
    dbPathIn: (dir) => join(dir, 'event-log.sqlite'),
    open(dir) { void createEventLogStore(join(dir, 'event-log.sqlite')) },
    close() { /* 工厂未暴露 close；句柄随进程结束，不影响独立连接读 schema */ },
  },
  {
    id: 'change-governance',
    envKeys: ['CHANGE_GOV_DB'],
    dbPathIn: (dir) => join(dir, 'change-governance.db'),
    open(dir) {
      process.env.CHANGE_GOV_DB = join(dir, 'change-governance.db')
      resetChangeGovDbForTest()
      listFreezeWindows() // 触发 getDb 建表（change-governance-store.ts:123-180）
    },
    close() { resetChangeGovDbForTest() },
  },
  {
    id: 'ekko-ui-surface',
    envKeys: ['EKKO_UI_DB'],
    dbPathIn: (dir) => join(dir, 'ekko-ui-surfaces.db'),
    open(dir) {
      process.env.EKKO_UI_DB = join(dir, 'ekko-ui-surfaces.db')
      _resetSurfaceStoreForTests()
      void new SurfaceStore().countActive('db-upgrade-replay', 'replay') // 触发 openDb 建表
    },
    close() { _resetSurfaceStoreForTests() },
  },
  {
    id: 'harness-workbench',
    envKeys: ['HARNESS2_STORE', 'HARNESS2_STORE_SQLITE'],
    dbPathIn: (dir) => join(dir, 'workbench.sqlite'),
    open(dir) {
      process.env.HARNESS2_STORE = dir
      process.env.HARNESS2_STORE_SQLITE = '1'
      void readStore() // getDb 建表（workbench/store.ts:58-81）；临时目录无 workbench.json，JSON 迁移不触发
    },
    close() { /* 句柄按路径缓存（store.ts:58-67），换目录自动重开 */ },
  },
]

// ── 升级复演（每库每表一个测试点；TAP 模式下这是全部注册面） ──

function replaySuite(): void {
  for (const spec of SPECS) {
    const tables = baselineOf(spec.id)
    describe(`db-upgrade-replay/${spec.id}`, () => {
      let fresh: Schema = {}
      let upgraded: Schema = {}
      let counts: Record<string, number> = {}
      let dir = ''
      beforeAll(() => {
        if (Object.keys(tables).length === 0) {
          throw new Error(`db-stores.json 基线为空：${spec.id}（先跑 node scripts/db-migrate-check.mjs --capture-baseline，不许空基线假绿）`)
        }
        dir = mkTmp()
        // ① 空库走开库路径 → 全新库表
        const freshDir = join(dir, 'fresh')
        mkdirSync(freshDir, { recursive: true })
        withEnv(spec.envKeys, () => spec.open(freshDir))
        fresh = readSchema(spec.dbPathIn(freshDir))
        spec.close()
        // ② 按基线造已发布形状旧库并每表种一行
        const oldDir = join(dir, 'old')
        mkdirSync(oldDir, { recursive: true })
        buildReleasedShapeDb(spec.dbPathIn(oldDir), tables)
        // ③ 新代码开旧库 → 升级后库表
        withEnv(spec.envKeys, () => spec.open(oldDir))
        upgraded = readSchema(spec.dbPathIn(oldDir))
        counts = rowCount(spec.dbPathIn(oldDir), Object.keys(tables))
        spec.close()
      })
      afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }) })
      if (Object.keys(tables).length === 0) {
        // 基线缺席必须在注册期就红（不许零测试点空转假绿）；capture 后本占位点消失
        it('基线为空：先跑 node scripts/db-migrate-check.mjs --capture-baseline', () => {
          expect.fail(`db-stores.json 基线为空：${spec.id}`)
        })
        return
      }
      for (const table of Object.keys(tables)) {
        it(`${table}: 全新库每列升级后都在、种下的行还在`, () => {
          expect(tableProblems(table, fresh, upgraded, counts)).toEqual([])
        })
      }
    })
  }
}

// ── 基线实录（--capture-baseline 的执行体；由脚本 spawn vitest 驱动） ──

if (CAPTURE_OUT) {
  describe('capture-baseline', () => {
    it('从当前代码建空库实录五库基线', () => {
      const out: Record<string, Schema> = {}
      for (const spec of SPECS) {
        const dir = mkTmp()
        const freshDir = join(dir, 'fresh')
        mkdirSync(freshDir, { recursive: true })
        withEnv(spec.envKeys, () => spec.open(freshDir))
        out[spec.id] = readSchema(spec.dbPathIn(freshDir))
        spec.close()
      }
      writeFileSync(CAPTURE_OUT, JSON.stringify(out, null, 2) + '\n')
      // 断言在位守卫：实录不是空转——五库都产出表结构，落盘内容与内存对象逐字节一致
      expect(Object.keys(out).sort()).toEqual(SPECS.map((s) => s.id).sort())
      for (const spec of SPECS) {
        expect(Object.keys(out[spec.id]).length, `${spec.id} 空库实录为零张表`).toBeGreaterThan(0)
      }
      expect(JSON.parse(readFileSync(CAPTURE_OUT, 'utf8'))).toEqual(out)
    })
  })
} else if (TAP_MODE) {
  replaySuite()
} else {
  // 直跑（开发态）：复演全量 + 判定点负例自检 + 扫描器自检
  replaySuite()

  describe('复演判定点负例自检（证明断言有牙）', () => {
    it('负例（缺列可检出）：旧库少 kv.updated_at 时，真实开库路径下复演必须点名缺列', () => {
      const spec = SPECS[0]
      const tables = JSON.parse(JSON.stringify(baselineOf(spec.id))) as Schema
      tables.kv = tables.kv.filter((c) => c.name !== 'updated_at')
      const dir = mkTmp()
      const freshDir = join(dir, 'fresh'); mkdirSync(freshDir, { recursive: true })
      withEnv(spec.envKeys, () => spec.open(freshDir))
      const fresh = readSchema(spec.dbPathIn(freshDir))
      spec.close()
      const oldDir = join(dir, 'old'); mkdirSync(oldDir, { recursive: true })
      buildReleasedShapeDb(spec.dbPathIn(oldDir), tables)
      withEnv(spec.envKeys, () => spec.open(oldDir)) // CREATE IF NOT EXISTS 不改既有表 → updated_at 不会被补上
      const upgraded = readSchema(spec.dbPathIn(oldDir))
      spec.close()
      const problems = tableProblems('kv', fresh, upgraded, { kv: 1 })
      expect(problems.some((p) => p.includes('升级后缺列 kv.updated_at'))).toBe(true)
    })

    it('负例（行丢失可检出）：升级被「重建成空库」顶掉时，复演必须逐表点名行丢失且不误报缺列', () => {
      const spec = SPECS[0]
      const tables = baselineOf(spec.id)
      const dir = mkTmp()
      const freshDir = join(dir, 'fresh'); mkdirSync(freshDir, { recursive: true })
      withEnv(spec.envKeys, () => spec.open(freshDir))
      const freshPath = spec.dbPathIn(freshDir)
      const fresh = readSchema(freshPath)
      spec.close()
      const oldDir = join(dir, 'old'); mkdirSync(oldDir, { recursive: true })
      const oldPath = spec.dbPathIn(oldDir)
      buildReleasedShapeDb(oldPath, tables)
      withEnv(spec.envKeys, () => spec.open(oldDir)) // 正常升级
      const upgraded = readSchema(oldPath)
      spec.close()
      copyFileSync(freshPath, oldPath) // 毁灭性升级：列全对、行全丢
      const counts = rowCount(oldPath, Object.keys(tables))
      const lost = Object.keys(tables).filter((t) => tableProblems(t, fresh, upgraded, counts).some((p) => p.includes('行丢失')))
      expect(lost.length, `行丢失必须逐表点名：${lost.join(',')}`).toBe(Object.keys(tables).length)
      const falseColumn = Object.keys(tables).filter((t) => tableProblems(t, fresh, upgraded, counts).some((p) => p.includes('缺列')))
      expect(falseColumn, '毁灭性升级不该误报缺列（行断言独立于列断言）').toEqual([])
    })
  })

  describe('db-migrate-check 静态扫描（脚本导出函数自检）', () => {
    it('三种引用形态都检出（含 nodeRequire 别名），注释行与测试文件不误报', () => {
      const dir = mkTmp()
      const modFile = join(dir, 'mod.ts')
      writeFileSync(modFile, [
        "import { DatabaseSync } from 'node:sqlite'",
        "const m = await import('node:sqlite')",
        "const { DatabaseSync } = nodeRequire('node:sqlite')",
        "// from 'node:sqlite' —— 注释不算取用",
        "/* require('node:sqlite') —— 块注释不算 */",
      ].join('\n'))
      const refs = findReferences(stripCommentLines(readFileSync(modFile, 'utf8')))
      expect(refs.map((r) => r.form).sort()).toEqual(['dynamic-import', 'require', 'static-import'])
      expect(refs[0].line).toBe(1)
      const docFile = join(dir, 'doc.ts')
      writeFileSync(docFile, "// from 'node:sqlite'\n// require('node:sqlite')")
      expect(findReferences(stripCommentLines(readFileSync(docFile, 'utf8')))).toEqual([])
      expect(isTestFilePath('custom/server/x/__tests__/a.test.ts')).toBe(true)
      expect(isTestFilePath('custom/server/x/b.test.ts')).toBe(true)
      expect(isTestFilePath('custom/server/x/c.ts')).toBe(false)
    })

    it('分类推导：owned / external-writer / external-readonly 按规则落位并给行号', () => {
      const owned = deriveSqliteKind(
        "const db = new DatabaseSync(p)\ndb.exec('CREATE TABLE IF NOT EXISTS t (id TEXT)')",
        { registeredAsStore: false },
      )
      expect(owned.kind).toBe('owned')
      expect(owned.writableLine).toBe(1)
      const writer = deriveSqliteKind("const db = new DatabaseSync(p)", { registeredAsStore: false })
      expect(writer.kind).toBe('external-writer')
      expect(writer.writableLine).toBe(1)
      const readonlyOpen = deriveSqliteKind("const db = new DatabaseSync(p, { readOnly: true })", { registeredAsStore: false })
      expect(readonlyOpen.kind).toBe('external-readonly')
      const typeOnly = deriveSqliteKind("import type { D } from 'node:sqlite'", { registeredAsStore: false })
      expect(typeOnly.kind).toBe('external-readonly')
      const storeModule = deriveSqliteKind("const db = new DatabaseSync(p)", { registeredAsStore: true })
      expect(storeModule.kind).toBe('owned')
    })

    it('登记完备性：未登记 / 失效登记 / 分类不一致 / 自有库候选未入库，逐条点名 file:line', () => {
      const root = mkTmp()
      const pkg = join(root, 'custom/server/a')
      mkdirSync(pkg, { recursive: true })
      const storeRel = 'custom/server/a/writable-store.ts'
      const roRel = 'custom/server/a/ro.ts'
      const goneRel = 'custom/server/a/gone.ts'
      writeFileSync(join(pkg, 'writable-store.ts'), [
        "import { DatabaseSync } from 'node:sqlite'",
        'const db = new DatabaseSync(p)',
        "db.exec('CREATE TABLE IF NOT EXISTS t (id TEXT)')",
      ].join('\n'))
      writeFileSync(join(pkg, 'ro.ts'), [
        "const { DatabaseSync } = require('node:sqlite')",
        'const db = new DatabaseSync(p, { readOnly: true })',
      ].join('\n'))
      writeFileSync(join(pkg, 'gone.ts'), 'export const x = 1')
      const ownedEntry = { file: storeRel, kind: 'owned' }
      // 正例：stores+分类与推导一致 → 零问题
      const ok = { stores: [{ id: 'x', module: storeRel }], nodeSqliteUsers: [ownedEntry, { file: roRel, kind: 'external-readonly' }] }
      expect(scanNodeSqliteRegistration({ repoRoot: root, config: ok }).problems).toEqual([])
      // 分类不一致：ro.ts 登记成 external-writer，推导 readonly
      const bad = { stores: [{ id: 'x', module: storeRel }], nodeSqliteUsers: [ownedEntry, { file: roRel, kind: 'external-writer' }] }
      const mismatch = scanNodeSqliteRegistration({ repoRoot: root, config: bad }).problems
        .find((p) => p.file === roRel)
      expect(mismatch?.message).toContain('分类不一致')
      expect(mismatch?.line).toBeGreaterThan(0)
      // 失效登记：gone.ts 已无 node:sqlite 取用
      const stale = { stores: [{ id: 'x', module: storeRel }], nodeSqliteUsers: [ownedEntry, { file: roRel, kind: 'external-readonly' }, { file: goneRel, kind: 'external-readonly' }] }
      const gone = scanNodeSqliteRegistration({ repoRoot: root, config: stale }).problems
        .find((p) => p.file === goneRel)
      expect(gone?.message).toContain('登记已失效')
      // 未登记：ro.ts 从分类清单摘除
      const missing = { stores: [{ id: 'x', module: storeRel }], nodeSqliteUsers: [ownedEntry] }
      const unreg = scanNodeSqliteRegistration({ repoRoot: root, config: missing }).problems
        .find((p) => p.file === roRel)
      expect(unreg?.message).toContain('未登记')
      expect(unreg?.line).toBe(1)
      // 自有库候选未入库：可写开库且含 CREATE TABLE 的文件不在 stores[] → 必须点名
      const noStore = { stores: [] as Array<{ id: string; module: string }>, nodeSqliteUsers: [ownedEntry, { file: roRel, kind: 'external-readonly' }] }
      const candidate = scanNodeSqliteRegistration({ repoRoot: root, config: noStore }).problems
        .find((p) => p.file === storeRel)
      expect(candidate?.message).toContain('未入库')
      expect(candidate?.line).toBe(2)
    })

    it('capture 保真：readSchema 实录列名/类型/非空/默认值/主键（含复合主键）', () => {
      const dir = mkTmp()
      const file = join(dir, 'probe.db')
      const db = new DatabaseSync(file)
      db.exec("CREATE TABLE a (id TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 3, s TEXT DEFAULT 'x', free REAL)")
      db.exec('CREATE TABLE b (c1 TEXT NOT NULL, c2 INTEGER NOT NULL, v TEXT, PRIMARY KEY (c1, c2))')
      db.close()
      const schema = readSchema(file)
      expect(schema.a).toEqual([
        { name: 'id', type: 'TEXT', notnull: false, dflt: null, pk: 1 },
        { name: 'n', type: 'INTEGER', notnull: true, dflt: '3', pk: 0 },
        { name: 's', type: 'TEXT', notnull: false, dflt: "'x'", pk: 0 },
        { name: 'free', type: 'REAL', notnull: false, dflt: null, pk: 0 },
      ])
      expect(schema.b).toEqual([
        { name: 'c1', type: 'TEXT', notnull: true, dflt: null, pk: 1 },
        { name: 'c2', type: 'INTEGER', notnull: true, dflt: null, pk: 2 },
        { name: 'v', type: 'TEXT', notnull: false, dflt: null, pk: 0 },
      ])
    })
  })
}
