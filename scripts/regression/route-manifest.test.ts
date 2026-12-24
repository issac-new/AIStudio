import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const manifestScript = resolve(root, 'scripts/regression/route-manifest.ts')

describe('全功能路由清单生成器', () => {
  it('从真实注册链发现页面、重定向、专题和全部阶段页签', () => {
    expect(existsSync(manifestScript), 'route-manifest.ts 必须存在').toBe(true)
    const result = spawnSync(process.execPath, [
      resolve(root, 'node_modules/vite-node/vite-node.mjs'),
      '--config', resolve(root, 'vitest.config.ts'),
      manifestScript,
    ], { cwd: root, encoding: 'utf8', timeout: 60_000 })
    expect(result.status, result.stderr || result.stdout).toBe(0)
    const manifest = JSON.parse(result.stdout)
    const names = manifest.routes.map((r: any) => r.name)
    expect(names).toEqual(expect.arrayContaining([
      'matrix.client', 'matrix.clientRoom', 'ide.shell',
      'ia2.eval', 'ia2.bpa', 'ia2.ontology', 'ia2.skillgov',
      'projects', 'projectDetail', 'ia2.records', 'ia2.recordDetail',
    ]))
    // 与真实 bootstrap 同链：projects 两页是默认能力，不能漏出路由清单；
    // records 是独立执行记录读面，不与项目工作流混算。
    expect(manifest.routes.find((r: any) => r.name === 'projects')?.path).toBe('/app/projects')
    expect(manifest.routes.find((r: any) => r.name === 'projectDetail')?.path).toBe('/app/projects/:id')
    expect(manifest.routes.find((r: any) => r.name === 'ia2.records')?.path).toBe('/app/records')
    expect(manifest.routes.find((r: any) => r.name === 'ia2.recordDetail')?.path).toBe('/app/records/:kind/:id')
    expect(manifest.routes.find((r: any) => r.name === 'hermes.petdex')?.kind).toBe('redirect')
    expect(manifest.routes.some((r: any) => r.name === 'hermes.history' || r.name === 'hermes.historySession')).toBe(false)
    // 37 个阶段页签=STAGE_TABS 实数（分布 ①6/②4/③4/④5/⑤6/⑥12；第 37 项=⑥proactivity，
    // 2026-10-26 主动性治理页签批）；sim/map 是推演壳层独立页路由，不占阶段页签位
    expect(manifest.stageTabs).toHaveLength(37)
    expect(new Set(names.filter(Boolean)).size).toBe(names.filter(Boolean).length)
    expect(manifest.routes.every((r: any) => r.visitPath && !r.visitPath.includes('/:'))).toBe(true)
    expect(manifest.routes.every((r: any) => r.kind === 'page' || r.kind === 'redirect')).toBe(true)
    expect(manifest.counts.visitStates).toBe(manifest.routes.length + manifest.stageTabs.length)
    // 插件缺失态三路由（占位 pluginId 不存在）渲染「此页面不可用」提示页，正文不足空白判据：
    // 清单须声明说明性空态，否则全路由走查按白屏记 P1（2026-12-23，规格 2026-12-23-ci-walk-leftovers）。
    // 声明面两头卡：三条必须在册，其余页面不得借该声明躲过白屏判据。
    expect(
      manifest.routes.filter((r: any) => r.expectEmptyState).map((r: any) => r.name).sort(),
    ).toEqual(['studio.pluginAgentSettings', 'studio.pluginPage', 'studio.pluginSettings'])
    for (const name of ['studio.pluginPage', 'studio.pluginSettings', 'studio.pluginAgentSettings']) {
      expect(manifest.routes.find((r: any) => r.name === name)?.kind, `${name} 应为页面`).toBe('page')
    }
    // 起始页 /home 是跳转（补丁 838：登录默认落点与起始页都落 /app）。它此前是按导航顺序改道的
    // 空渲染页，清单按页面访问时等不到目标而超时（2026-12-23 全路由走查实录）。
    expect(manifest.routes.find((r: any) => r.name === 'studio.start')?.kind).toBe('redirect')
  })

  // 2026-11-04 Windows 离线回归批固化判定口径：expect 字段四类枚举 + 声明路由真实在册
  it('expect 声明面只使用合法枚举且声明的路由/页签真实存在', () => {
    const LEGAL = ['roleGate', 'failClosed', 'negative404', 'offline']
    const result = spawnSync(process.execPath, [
      resolve(root, 'node_modules/vite-node/vite-node.mjs'),
      '--config', resolve(root, 'vitest.config.ts'),
      manifestScript,
    ], { cwd: root, encoding: 'utf8', timeout: 60_000 })
    expect(result.status, result.stderr || result.stdout).toBe(0)
    const manifest = JSON.parse(result.stdout)
    const routeNames = new Set(manifest.routes.map((r: any) => r.name))
    const tabNames = new Set(manifest.stageTabs.map((t: any) => t.name))
    for (const entry of [...manifest.routes, ...manifest.stageTabs]) {
      const expectList: string[] = Array.isArray(entry.expect) ? entry.expect : []
      expect(expectList.every(e => LEGAL.includes(e)), `${entry.name} expect 含非法枚举`).toBe(true)
      if (expectList.length > 0) {
        expect(routeNames.has(entry.name) || tabNames.has(entry.name), `${entry.name} 不在册却带 expect`).toBe(true)
      }
    }
    // 口径锚点：回归定谳的 4 个声明必须存在（settings 角色门/sim 族 fail-closed/
    // loop 负向 404/govern 页签 fail-closed）
    expect(manifest.routes.find((r: any) => r.name === 'hermes.settings')?.expect).toContain('roleGate')
    expect(manifest.routes.find((r: any) => r.name === 'ia2.sim')?.expect).toContain('failClosed')
    expect(manifest.routes.find((r: any) => r.name === 'ia2.loopCanvas')?.expect).toContain('negative404')
    expect(manifest.stageTabs.find((t: any) => t.name === 'ia2.stage6')?.expect).toContain('failClosed')
  })

  it('浏览器走查默认使用当前开发端口，WALK_BASE 仍可覆盖', async () => {
    const { BASE } = await import('./harness.mjs')
    expect(BASE).toBe('http://localhost:8649')
  })

  // P2 Task 3 集成例：真注册链输出 → 文档投影生成器 --check 对真仓手册对账绿。
  // 手册 marker 块与真实路由集任何漂移（路由增删/计数/版本）在此非零。
  it('真链投影与培训手册 marker 块一致（docs:check 同口径对账）', () => {
    const result = spawnSync(process.execPath, [
      resolve(root, 'node_modules/vite-node/vite-node.mjs'),
      '--config', resolve(root, 'vitest.config.ts'),
      manifestScript,
    ], { cwd: root, encoding: 'utf8', timeout: 60_000 })
    expect(result.status, result.stderr || result.stdout).toBe(0)
    const tmpManifest = resolve(tmpdir(), `route-manifest-docs-${Date.now()}.json`)
    const { writeFileSync, rmSync } = require('node:fs') as typeof import('node:fs')
    writeFileSync(tmpManifest, result.stdout)
    try {
      const check = spawnSync(process.execPath, [
        resolve(root, 'scripts/platform/docs/sync-training-docs.mjs'), '--check',
      ], {
        cwd: root, encoding: 'utf8', timeout: 60_000,
        env: { ...process.env, DOCS_PROJECTION_MANIFEST_FILE: tmpManifest },
      })
      expect(check.status, check.stdout + check.stderr).toBe(0)
    } finally {
      rmSync(tmpManifest, { force: true })
    }
  })
})
