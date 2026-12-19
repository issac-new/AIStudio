// 代码库 AI 健康度守门（2026-12-18 L055）：五维度读数、80 分基线、分目录与最弱清单，
// 以及测试文件/vue/声明文件不计入的边界。
import { describe, it, expect } from 'vitest'
import { extractCodeFacts, type CodeFactsInputFile } from '../code-facts'
import { buildKnowledgeTree } from '../knowledge-tree'
import { AI_HEALTH_BASELINE, AI_HEALTH_THRESHOLDS, scoreAiHealth, type AiHealthDimensionId } from '../ai-health'

/** 头注按语言取记号（py 用井号、vue 用 HTML 注释），否则头注维度会把夹具误判。 */
function file(path: string, body: string, header = true): CodeFactsInputFile {
  const mark = path.endsWith('.py') ? '# 头注\n' : path.endsWith('.vue') ? '<!-- 头注 -->\n' : '// 头注\n'
  return { path, content: `${header ? mark : ''}${body}` }
}

const MOD_FILES: CodeFactsInputFile[] = Array.from({ length: 20 }, (_, i) => {
  const name = `m${String(i + 1).padStart(2, '0')}`
  return file(`src/${name}.ts`, `export function ${name}() { return ${i} }\n`)
})

const FILES: CodeFactsInputFile[] = [
  ...MOD_FILES,
  file('src/a.ts', "import { m01 } from './m01'\nimport { m02 } from './m02'\nexport function a() { return m01() + m02() }\n"),
  file('src/b.ts', 'export function b() { return 1 }\n', false),
  file('src/big.ts', `export function big() { return 1 }\n${'const pad = 1\n'.repeat(500)}`),
  file('src/hub.ts', `${MOD_FILES.map((m) => `import { ${m.path.split('/').pop()?.slice(0, -3)} } from './${m.path.split('/').pop()?.slice(0, -3)}'`).join('\n')}\nexport function hub() { return 1 }\n`),
  file('src/plain.ts', 'const value = 1\nconsole.log(value)\n'),
  file('src/types.d.ts', 'declare const x: number\n'),
  file('src/Comp.vue', '<script setup lang="ts">\nconst x = 1\n</script>\n'),
  file('src/tool.py', 'def tool():\n    return 1\n'),
  // 测试文件：不入任何维度分母
  file('src/__tests__/a.test.ts', "import { a } from '../a'\nit('a', () => a())\n"),
  file('src/__tests__/big.test.ts', "import { big } from '../big'\nit('big', () => big())\n"),
  file('src/test_tool.py', 'from tool import tool\n'),
]

function facts() {
  return extractCodeFacts(FILES, { root: '/r', scope: '', generatedAt: '2026-12-18T00:00:00.000Z' })
}

function dim(id: AiHealthDimensionId) {
  return scoreAiHealth(facts()).dimensions.find((d) => d.id === id)
}

describe('scoreAiHealth', () => {
  it('五维度逐文件读数：体量、可定位、测试贴近、扇出、头注', () => {
    // 非测试文件 28 个：20 个 m + a b big hub plain types.d.ts Comp.vue tool
    expect(dim('size')).toMatchObject({ passedFiles: 27, countedFiles: 28, weight: 20 })
    // vue 与 .d.ts 不入可定位分母：26 个；plain.ts 无命名声明
    expect(dim('navigable')).toMatchObject({ passedFiles: 25, countedFiles: 26, weight: 20 })
    // .d.ts 不入测试贴近分母：27 个；a.ts、big.ts、tool.py 有同名同级测试
    expect(dim('testProximity')).toMatchObject({ passedFiles: 3, countedFiles: 27, weight: 25 })
    expect(dim('fanOut')).toMatchObject({ passedFiles: 27, countedFiles: 28, weight: 15 })
    expect(dim('headerComment')).toMatchObject({ passedFiles: 27, countedFiles: 28, weight: 20 })
  })

  it('总分＝各维度按权重加权（用未舍入的通过比例），对照 80 分基线判达标', () => {
    const report = scoreAiHealth(facts())
    const dims = report.dimensions
    // 权重合计 100：总分＝Σ(通过比例×100×权重)/100；用未舍入的比例算，再用舍入后的维度分复算会差 0.1
    const expected = Math.round(dims.reduce((acc, d) => acc + ((d.passedFiles / d.countedFiles) * 100) * d.weight, 0) / 100 * 10) / 10
    expect(report.score).toBe(expected)
    const rounded = Math.round(dims.reduce((acc, d) => acc + (d.score ?? 0) * d.weight, 0) / 100 * 10) / 10
    expect(dims.every((d) => d.countedFiles > 0 && d.score !== null)).toBe(true)
    expect(report.score).toBeGreaterThanOrEqual(0)
    void rounded
    expect(report.baseline).toBe(AI_HEALTH_BASELINE)
    expect(report.passed).toBe(false)
    expect(report.thresholds).toEqual(AI_HEALTH_THRESHOLDS)
    expect(report.caveats.join('；')).toContain('本仓自定')
  })

  it('某维度分母为 0 时该维度不计入总分，其余维度按权重重新归一；维度分记 null 并带说明', () => {
    // 只有 vue：vue 不入可定位维度的分母（测试贴近照常计入，两个都没有同名测试，得 0）
    const onlyVue = extractCodeFacts([
      file('ui/A.vue', '<script setup lang="ts">\nconst a = 1\n</script>\n'),
      file('ui/B.vue', '<script setup lang="ts">\nconst b = 2\n</script>\n'),
    ], { root: '/r', scope: '' })
    const report = scoreAiHealth(onlyVue)
    const byId = Object.fromEntries(report.dimensions.map((d) => [d.id, d]))
    expect(byId.navigable).toMatchObject({ score: null, countedFiles: 0, skippedNote: '范围内没有可计入的文件，权重不参与总分' })
    expect(byId.testProximity).toMatchObject({ score: 0, countedFiles: 2 })
    const live = report.dimensions.filter((d) => d.score !== null)
    const expected = Math.round(live.reduce((acc, d) => acc + ((d.passedFiles / d.countedFiles) * 100) * d.weight, 0) / live.reduce((acc, d) => acc + d.weight, 0) * 10) / 10
    expect(report.score).toBe(expected)
    expect(live.map((d) => d.id)).toEqual(['size', 'testProximity', 'fanOut', 'headerComment'])
  })

  it('全部达标的干净仓拿 100 分并通过基线', () => {
    const clean = extractCodeFacts([
      file('lib/ok.ts', 'export function ok() { return 1 }\n'),
      file('lib/__tests__/ok.test.ts', "import { ok } from '../ok'\nit('ok', () => ok())\n"),
    ], { root: '/r', scope: '' })
    const report = scoreAiHealth(clean)
    expect(report.score).toBe(100)
    expect(report.passed).toBe(true)
    expect(report.anchorValidity.score).toBeNull()
    expect(report.anchorValidity.note).toContain('未提供知识树')
  })

  it('锚点有效率是参考项：只看专家骨架节点的锚点（算法树锚点必过不计），不计入总分', () => {
    const f = facts()
    const without = scoreAiHealth(f)
    const treeNoSkeleton = buildKnowledgeTree(f, {})
    expect(scoreAiHealth(f, { tree: treeNoSkeleton }).anchorValidity.score).toBeNull()
    expect(scoreAiHealth(f, { tree: treeNoSkeleton }).anchorValidity.note).toContain('没有配置专家骨架')

    const tree = buildKnowledgeTree(f, {
      skeleton: [
        { id: 'mods', title: '模块', anchors: [{ path: 'src/a.ts' }, { path: 'src/gone.ts' }] },
        { id: 'hub', title: '枢纽', anchors: [{ path: 'src/hub.ts', symbol: 'hub', line: 1 }] },
      ],
    })
    const withSkeleton = scoreAiHealth(f, { tree })
    // mods 节点因 src/gone.ts 缺失判 stale，hub 节点 verified → 50%
    expect(withSkeleton.anchorValidity.score).toBe(50)
    expect(withSkeleton.anchorValidity.note).toContain('verified 1 / verified+stale 2')
    expect(withSkeleton.score).toBe(without.score)

    const treeNoAnchors = buildKnowledgeTree(f, { skeleton: [{ id: 'empty', title: '空骨架' }] })
    const noAnchors = scoreAiHealth(f, { tree: treeNoAnchors })
    expect(noAnchors.anchorValidity.score).toBeNull()
    expect(noAnchors.anchorValidity.note).toContain('都无锚点')
  })

  it('分目录读数与最弱清单：最弱目录排前，最大文件、无声明文件、未测目录点名到路径', () => {
    const report = scoreAiHealth(facts(), { dirDepth: 1 })
    expect(report.directories.map((d) => d.path)).toEqual(['src'])
    expect(report.directories[0]).toMatchObject({ files: 28, weakest: 'testProximity' })
    expect(report.weakest.largestFiles[0]?.path).toBe('src/big.ts')
    expect(report.weakest.noSymbolFiles.map((f) => f.path)).toEqual(['src/plain.ts'])
    expect(report.weakest.untestedByDir).toEqual([{ path: 'src', sources: 27, untested: 24 }])
  })

  it('分目录深度可调；某一维度在目录内无文件时该维度不计入目录分', () => {
    const deep = scoreAiHealth(facts(), { dirDepth: 4 })
    expect(deep.directories.map((d) => d.path)).toEqual(['src'])
    const onlyVue = extractCodeFacts([
      file('ui/Panel.vue', '<script setup lang="ts">\nconst x = 1\n</script>\n'),
      file('ui/__tests__/Panel.test.ts', "import Panel from '../Panel.vue'\nit('mounts', () => Panel)\n"),
    ], { root: '/r', scope: '' })
    const report = scoreAiHealth(onlyVue)
    expect(report.dimensions.find((d) => d.id === 'navigable')).toMatchObject({ score: null, countedFiles: 0 })
    expect(report.dimensions.find((d) => d.id === 'navigable')?.skippedNote).toContain('不参与总分')
    // 剩下四个维度都达标 → 100
    expect(report.score).toBe(100)
  })

  it('事实层不可用时 available:false，不造分', () => {
    const report = scoreAiHealth(extractCodeFacts([], { root: '/r', scope: 'x', available: false, problems: ['扫描目录不存在：x'] }))
    expect(report.available).toBe(false)
    expect(report.score).toBeNull()
    expect(report.passed).toBe(false)
    expect(report.problems).toEqual(['扫描目录不存在：x'])
  })

  it('确定性：同一输入两次评分逐字节一致', () => {
    expect(JSON.stringify(scoreAiHealth(facts()))).toBe(JSON.stringify(scoreAiHealth(facts())))
  })
})
