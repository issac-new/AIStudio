import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import type { Server } from 'node:http'
import { createTrainingServer } from '../../scripts/start-training-manual.mjs'

const root = resolve(import.meta.dirname, '../..')
const pagePath = resolve(root, 'docs/manuals/aistudio-interactive-training.html')
const launcherPath = resolve(root, 'scripts/start-training-manual.mjs')
const html = readFileSync(pagePath, 'utf8')
let server: Server | null = null

afterEach(async () => {
  if (!server) return
  await new Promise<void>(resolveClose => server!.close(() => resolveClose()))
  server = null
})

type Run28Evidence = {
  runId: string; source: string; locator: string; snapshot: string; status: string; fact: string
}

function courseData() {
  const markers = ['const PARTS =', 'const PHASES =', 'const RUN28_EVIDENCE =', 'const MANUAL_PRINCIPLES =', 'const MANUAL_PLAIN ='].map(marker => html.indexOf(marker))
  for (const start of markers) expect(start).toBeGreaterThan(-1)
  const start = Math.min(...markers)
  const end = html.indexOf('\n\nconst $ =')
  expect(end).toBeGreaterThan(start)
  return new Function(`${html.slice(start, end)}; return { PARTS, PHASES, SCENES, RUN28_EVIDENCE, MANUAL_PRINCIPLES, MANUAL_PLAIN }`)() as {
    PARTS: Array<{ id: string; name: string }>
    PHASES: Array<{ id: string }>
    RUN28_EVIDENCE: Record<string, Run28Evidence>
    MANUAL_PRINCIPLES: Record<string, string>
    MANUAL_PLAIN: Record<string, { title: string; what: string; why: string; goal: string; principle: string; prepare: string[]; steps: Array<{ action: string; explain: string; pass: string; fail: string; save: string }>; case: { title: string; background: string; action: string; result: string } }>
    SCENES: Array<{
      id: string; part: string; phase: string; navShort: string; focus: string; duration: number; summary: string; proof: string
      layer: string; practiceRef: string; feedsNextCycle?: string
      handoff: {
        consumes: Array<{ scene: string; artifact: string }>
        produces: string
        next: string | null
      }
      caseEvidenceIds: string[]
      nodes: Array<{ id: string }>
      edges: Array<{ from: string; to: string }>
      inputs: string[]
      steps: string[]
      stepGuide: Array<{ nodeId: string; flowIds: number[]; deliverable: number; check: number; pitfall: number }>
      example: { title: string; given: string; when: string; then: string; code?: { label: string; content: string } }
      deliverables: string[]
      checks: string[]
      pitfalls: string[]
      references: Array<{ label: string; href: string }>
    }>
  }
}

describe('AIStudio 交互培训课程契约', () => {
  it('四阶段 14 幕按规定顺序组成复核工作包，场景、焦点和连线完整', () => {
    const { PARTS, PHASES, SCENES } = courseData()
    expect(PARTS.map(part => part.name)).toEqual(['产品需求分析', '项目管理', '研发', '测试', '运维监控', '安全合规及审计内控'])
    expect(PHASES.map(phase => phase.id)).toEqual(['rules', 'execution', 'governance', 'capstone'])
    expect(SCENES.map(scene => scene.id)).toEqual([
      'product-overview',
      'product-spec-design',
      'development-swarm-yuan-tech',
      'operations-readiness',
      'project-dispatch',
      'development-swarm',
      'development-delivery',
      'testing-g4-review',
      'testing-eval',
      'audit-posture-approval',
      'project-release-retro',
      'operations-release',
      'audit-evidence-remediation',
      'project-run28-case',
    ])
    expect(new Set(SCENES.map(scene => scene.id)).size).toBe(14)
    const expectedSceneCounts: Record<string, number> = { product: 2, project: 3, development: 3, testing: 2, operations: 2, audit: 2 }
    for (const part of PARTS) {
      expect(SCENES.filter(scene => scene.part === part.id)).toHaveLength(expectedSceneCounts[part.id])
    }
    const phaseIds = new Set(PHASES.map(phase => phase.id))
    for (const scene of SCENES) {
      expect(phaseIds.has(scene.phase), `${scene.id} phase`).toBe(true)
      expect(scene.navShort.trim().length, `${scene.id} navShort`).toBeGreaterThan(0)
      const ids = new Set(scene.nodes.map(item => item.id))
      expect(ids.size).toBe(scene.nodes.length)
      expect(ids.has(scene.focus)).toBe(true)
      expect(scene.duration).toBeGreaterThanOrEqual(5000)
      expect(scene.proof.length).toBeGreaterThan(20)
      for (const link of scene.edges) {
        expect(ids.has(link.from)).toBe(true)
        expect(ids.has(link.to)).toBe(true)
      }
    }
    expect(SCENES.at(-1)?.phase).toBe('capstone')
  })

  it('交接 DAG 的来源均在前面，产物与下一幕沿 14 幕链匹配并回流下一轮', () => {
    const { SCENES } = courseData()
    const artifacts = [
      'case-index',
      'spec-review',
      'skill-supply',
      'readiness',
      'dispatch-recon',
      'skill-live',
      'commit-pack',
      'g4-pack',
      'eval-pack',
      'approval-pack',
      'release-decision',
      'ops-timeline',
      'audit-pack',
      'capstone-verdict',
    ]
    const sceneIndexes = new Map(SCENES.map((scene, index) => [scene.id, index]))
    SCENES.forEach((scene, index) => {
      expect(scene.handoff.produces, scene.id).toBe(artifacts[index])
      expect(scene.handoff.next, scene.id).toBe(SCENES[index + 1]?.id ?? null)
      if (index === 0) {
        expect(scene.handoff.consumes, scene.id).toEqual([])
        return
      }
      expect(scene.handoff.consumes.length, scene.id).toBeGreaterThan(0)
      expect(scene.handoff.consumes, `${scene.id} keeps the main handoff chain`).toContainEqual({
        scene: SCENES[index - 1].id,
        artifact: artifacts[index - 1],
      })
      for (const consumed of scene.handoff.consumes) {
        const sourceIndex = sceneIndexes.get(consumed.scene)
        expect(sourceIndex, `${scene.id} consumes ${consumed.scene}`).toBeDefined()
        expect(sourceIndex!, `${scene.id} source must precede consumer`).toBeLessThan(index)
        expect(SCENES[sourceIndex!].handoff.produces, `${scene.id} consumed artifact`).toBe(consumed.artifact)
      }
    })
    const last = SCENES.at(-1)!
    expect(last.id).toBe('project-run28-case')
    expect(last.handoff.next).toBeNull()
    expect(last.feedsNextCycle).toBe('product-spec-design')
  })

  it('run28 证据登记字段完整，每幕引用均已注册且没有孤儿证据', () => {
    const { RUN28_EVIDENCE, SCENES } = courseData()
    const evidenceEntries = Object.entries(RUN28_EVIDENCE)
    expect(evidenceEntries.length).toBeGreaterThan(0)
    const evidenceById = new Map<string, Run28Evidence>()
    for (const [id, evidence] of evidenceEntries) {
      expect(id.trim().length, 'evidence id').toBeGreaterThan(0)
      for (const field of ['runId', 'source', 'locator', 'snapshot', 'status', 'fact'] as const) {
        expect(typeof evidence[field], `evidence ${id} ${field}`).toBe('string')
        expect(evidence[field].trim().length, `evidence ${id} ${field}`).toBeGreaterThan(0)
      }
      expect(evidence.runId, `evidence ${id} runId`).toBe('20261107-v8-run28')
      expect(evidenceById.has(id), `duplicate evidence ${id}`).toBe(false)
      evidenceById.set(id, evidence)
    }
    const referenced = new Set<string>()
    for (const scene of SCENES) {
      expect(scene.caseEvidenceIds.length, scene.id).toBeGreaterThan(0)
      expect(new Set(scene.caseEvidenceIds).size, `${scene.id} duplicate evidence references`).toBe(scene.caseEvidenceIds.length)
      for (const id of scene.caseEvidenceIds) {
        expect(evidenceById.has(id), `${scene.id} references ${id}`).toBe(true)
        referenced.add(id)
      }
    }
    for (const id of evidenceById.keys()) expect(referenced.has(id), `unreferenced evidence ${id}`).toBe(true)
  })

  it('技术手册：原理、实操、案例、证据与演示侧栏构成完整课程', () => {
    const s2 = (text: string) => text.split('id="topologySvg"').length - 1
    const { PHASES, SCENES, RUN28_EVIDENCE, MANUAL_PRINCIPLES, MANUAL_PLAIN } = courseData()
    expect(Object.keys(MANUAL_PRINCIPLES).sort()).toEqual(SCENES.map(scene => scene.id).sort())
    for (const scene of SCENES) expect(MANUAL_PRINCIPLES[scene.id].length, `${scene.id} 原理说明`).toBeGreaterThan(60)
    expect(Object.keys(MANUAL_PLAIN).sort()).toEqual(SCENES.map(scene => scene.id).sort())
    for (const scene of SCENES) {
      const plain = MANUAL_PLAIN[scene.id]
      expect(plain.steps, `${scene.id} 通俗步骤数`).toHaveLength(scene.steps.length)
      expect(plain.prepare.length, `${scene.id} 准备项`).toBeGreaterThanOrEqual(2)
      for (const [index, step] of plain.steps.entries()) {
        for (const field of ['action', 'explain', 'pass', 'fail', 'save'] as const) expect(step[field].length, `${scene.id} step ${index + 1} ${field}`).toBeGreaterThan(8)
        expect(`${step.action}${step.explain}${step.pass}${step.fail}${step.save}`, `${scene.id} step ${index + 1} 仍需懂内部缩写`).not.toMatch(/(DAG|RACI|MAET|SCHEMA_EPOCH|HERMES_\w+|G[1-6]|L[1-4])/)
      }
    }
    // 左侧进度轨由 PHASES 驱动，四阶段把 14 幕完整分组且全部可点导航；横幅带阶段与幕次
    expect(html).toContain('function renderPhaseRoute')
    expect(html).toContain('data-directory-scene="${entry.index}"')
    expect(html).toContain('id="stagePhase"')
    expect(html).toContain('第 ${current + 1} 幕 / 14')
    const phaseCounts = PHASES.map(phase => SCENES.filter(scene => scene.phase === phase.id).length)
    expect(phaseCounts).toEqual([4, 5, 4, 1])
    // 四组冲突数字原样呈现，且每个核心数字都能回溯到证据 fact，不另造口径
    const metricsBlock = html.slice(html.indexOf('const metrics = ['), html.indexOf("$('caseMetrics').innerHTML"))
    expect(metricsBlock.length).toBeGreaterThan(0)
    for (const token of ['26', '6/6 <em>≠</em> 5/6', '65 / 8/65', '11/13｜13/14', '流程步骤', '含代偿 ≠ 扣除后', '未关闭 / 已修复', '原报告｜后续核验']) {
      expect(metricsBlock, `metrics ${token}`).toContain(token)
    }
    const allFacts = Object.values(RUN28_EVIDENCE).map(item => item.fact).join('\n')
    for (const token of ['26', '6/6', '5/6', '8/65', '11/13', '13/14']) expect(allFacts, `fact trace ${token}`).toContain(token)
    // 附件签渲染 snapshot/status 原样状态词，observed 不翻译成通过；切步保留、切幕重置
    expect(html).toContain('function renderEvidenceAttachments')
    expect(html).toContain('if (!scene.caseEvidenceIds.includes(selectedEvidenceId)) selectedEvidenceId = scene.caseEvidenceIds[0]')
    const slipTemplate = html.slice(html.indexOf('evidence-slip ${'), html.indexOf('evidence-slip ${') + 420)
    expect(slipTemplate).toContain('${evidence.snapshot}/${evidence.status}')
    expect(slipTemplate).not.toContain('通过')
    // 拓扑只在讲解需要时展开：同一 svg 在隐藏宿主与 dialog 间移动，不复制
    expect(html).toContain('id="topologyHome"')
    expect(html).toContain("dialog.querySelector('.topology-canvas').appendChild($('topologySvg'))")
    expect(html).toContain("$('topologyHome').appendChild($('topologySvg'))")
    expect(s2(html), 'topologySvg 唯一').toBe(1)
    expect(html).toContain('id="topologyDialog"')
    expect(html).toContain('traversedFlowIds = [], traversedNodeIds = []')
    expect(html).toContain('previousGuides.flatMap(guide => guide.flowIds)')
    expect(html).toContain('.topology-flow.is-traversed')
    expect(html).toContain('.topology-node.is-traversed')
    // 屏幕为技术文档三栏，打印保持三列教案，不复制交互滚动区
    expect(html).toContain('class="manual-document" id="simStage"')
    expect(html).toContain('id="manualPrinciple"')
    expect(html).toContain('function renderDiagrams')
    for (const id of ['structureSvg', 'flowSvg', 'architectureSvg', 'relationshipSvg']) expect(html).toContain(`id="${id}"`)
    expect(html).toContain("$('architectureSvg').innerHTML = topologySvgContent")
    const principleBlock = html.slice(html.indexOf('id="principleSection"'), html.indexOf('id="practiceSection"'))
    const practiceBlock = html.slice(html.indexOf('id="practiceSection"'), html.indexOf('id="caseSection"'))
    const caseBlock = html.slice(html.indexOf('id="caseSection"'), html.indexOf('id="evidenceSection"'))
    expect(principleBlock.indexOf('id="structureSvg"')).toBeLessThan(principleBlock.indexOf('id="architectureSvg"'))
    expect(principleBlock).toContain('id="manualPrinciple"')
    expect(practiceBlock.indexOf('id="flowSvg"')).toBeLessThan(practiceBlock.indexOf('id="coachSteps"'))
    expect(caseBlock).toContain('id="relationshipSvg"')
    expect(html).toContain('${escapeSvg(plain.principle)}')
    expect(html).toContain('class="manual-notes"')
    expect(html).toContain('height: calc(100vh - 58px)')
    expect(html).not.toContain('function fitPageToViewport')
    expect(html).toContain('#printRoot .lesson-main { display: grid; grid-template-columns: 112mm 82mm 75mm; }')
  })

  it('每幕都有可执行教案和不同实例，而不是只有摘要壳', () => {
    const { SCENES, RUN28_EVIDENCE } = courseData()
    const allowedReferences = new Set([
      '/aistudio-training-and-user-guide.md',
      '/aistudio-feature-inventory.md',
      '/aistudio-operations-reference.md',
      '/aistudio-design-document-guide.md',
      '/aistudio-design-document-index.md',
      '/aistudio-run28-simulation-case.md',
      '/aistudio-run25-simulation-case.md',
      '/aistudio-swarm-yuan-guide.html',
      '/aistudio-swarm-yuan-developer-guide.md',
    ])
    const stepSignatures = new Set<string>()
    const exampleSignatures = new Set<string>()
    for (const scene of SCENES) {
      expect(scene.inputs.length, scene.id).toBeGreaterThanOrEqual(2)
      expect(scene.steps.length, scene.id).toBeGreaterThanOrEqual(4)
      expect(scene.deliverables.length, scene.id).toBeGreaterThanOrEqual(3)
      expect(scene.checks.length, scene.id).toBeGreaterThanOrEqual(2)
      expect(scene.pitfalls.length, scene.id).toBeGreaterThanOrEqual(2)
      expect(scene.references.length, scene.id).toBeGreaterThan(0)
      for (const text of [...scene.steps, scene.example.given, scene.example.when, scene.example.then]) {
        expect(text.length, scene.id).toBeGreaterThan(10)
      }
      for (const reference of scene.references) expect(allowedReferences.has(reference.href)).toBe(true)
      stepSignatures.add(scene.steps.join('\n'))
      exampleSignatures.add(`${scene.example.given}\n${scene.example.when}\n${scene.example.then}`)
      const exampleText = `${scene.example.given}\n${scene.example.when}\n${scene.example.then}`
      const usedEvidence = scene.caseEvidenceIds.some(id => exampleText.includes(RUN28_EVIDENCE[id].fact))
      expect(usedEvidence, `${scene.id} 实例必须直接消费本幕注册的 run28 证据`).toBe(true)
    }
    expect(stepSignatures.size).toBe(14)
    expect(exampleSignatures.size).toBe(14)
  })

  it('离线 HTML 使用 A4 横屏与 SVG 动效，不再携带旧 3D 或 Pretext', () => {
    expect(html).not.toContain('__PRETEXT_BUNDLE__')
    expect(html).not.toMatch(/<script[^>]+src=/i)
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/i)
    expect(html).toContain('@page { size: A4 landscape; margin: 0; }')
    expect(html).toContain('width: 297mm; height: 210mm')
    expect(html).toContain('prefers-reduced-motion: reduce')
    expect(html).toContain('pauseAnimations')
    expect(html).toContain('培训模拟，不连接真实数据')
    expect(html).toContain('GOVERNANCE_REPO')
    // 用户不接受「·」分隔点（2026-11-30 立法）：并列的词用顿号，并列的判断用逗号，阶段与幕次用逗号与冒号。
    expect(html, '页面里不该出现「·」分隔点').not.toContain('·')
    expect(html).toContain('function renderCoach')
    expect(html).not.toContain('webglCanvas')
    expect(html).not.toContain('prepareDynamicText')
    expect(html).not.toContain('transform-style: preserve-3d')
  })

  it('使用五层拓扑、可选 Matrix 分支和证据回流，不再维护场景下标表', () => {
    expect(html).toContain('function initTopologyScene')
    expect(html).toContain('function renderTopology')
    expect(html).toContain('id="topologySvg"')
    expect(html).toContain('协作消息与平台回执（可选）')
    expect(html).toContain('任务真值与状态')
    expect(html).toContain('独立验证与证据库')
    for (const removed of ['TOPO_ANCHORS', 'TOPO_NODE_BY_SCENE', 'TOPO_FLOW_BY_SCENE']) expect(html).not.toContain(removed)
  })

  it('纸张右上角承载导航，三类信息节点在图内同步流转', () => {
    for (const removed of ['<header class="app-header">', '<nav class="course-strip"', '<div class="course-toolbar">', '<div class="course-controls">', 'completionDialog', 'printCompletionButton', 'replayButton']) {
      expect(html).not.toContain(removed)
    }
    const actions = html.match(/<div class="stage-actions"[\s\S]*?<\/div>/)?.[0] ?? ''
    for (const id of ['prevButton', 'playButton', 'nextButton', 'speedButton', 'courseMenuButton', 'swarmGuideButton', 'helpButton']) {
      expect(actions).toContain(`id="${id}"`)
    }
    expect(html).toContain('id="partNav"')
    expect(html).toContain('class="manual-topbar"')
    expect(html).toContain('id="directoryTeams"')
    expect(html).toContain('id="directoryScenes" role="group"')
    expect(html).toContain('data-directory-scene')
    expect(html).toContain('id="courseDialog"')
    expect(html).toContain('function renderCoach')
    expect(html).toContain('function renderStep')
    expect(html).toContain('function goToStep')
    expect(html).toContain('function advanceStep')
    expect(html).toContain('const atCourseEnd = current === SCENES.length - 1 && atSceneEnd')
    expect(html).toContain("$('nextStepButton').disabled = atCourseEnd")
    expect(html).toContain('let stepIndex = 0')
    expect(html).toContain('id="stepDots"')
    expect(html).toContain('data-guide-step')
    expect(html).toContain('id="coachInputs"')
    expect(html).toContain('id="coachSteps"')
    expect(html).toContain('id="exampleGiven"')
    expect(html).toContain('id="exampleWhen"')
    expect(html).toContain('id="exampleThen"')
    expect(html).toContain('id="exampleToggle"')
    expect(html).toContain('id="codeToggle"')
    expect(html).toContain('aria-controls="exampleDetail"')
    expect(html).toContain('id="coachDeliverables"')
    expect(html).toContain('id="coachPitfalls"')
    expect(html).toContain('id="coachReferences"')
    expect(html).toContain('class="a4-page${dense}"')
    const stageStart = html.indexOf('<article class="manual-document" id="simStage"')
    const stageEnd = html.indexOf('\n  </main>', stageStart)
    expect(stageStart).toBeGreaterThan(-1)
    expect(stageEnd).toBeGreaterThan(stageStart)
    const stage = html.slice(stageStart, stageEnd)
    const appMarkup = html.slice(html.indexOf('<div id="appRoot">'), html.indexOf('<div id="printRoot"'))
    expect(appMarkup).not.toContain('class="page-footer"')
    expect(appMarkup).not.toContain('id="spatialFocus"')
    expect(appMarkup).not.toContain('class="panel-head"')
    expect(html).toContain('chip.textContent = `${label.id} ${label.label}`')
    for (const marker of ['class="manual-document" id="simStage"', 'id="stagePhase"', 'id="manualPrinciple"', 'class="manual-steps"', 'class="case-narrative"', 'class="evidence-attachments" id="caseEvidence"']) {
      expect(stage).toContain(marker)
    }
    expect(html).toContain('grid-template-rows: 26mm 165mm')
    expect(html).toContain('grid-template-columns: 1.15fr 1fr 1.2fr .75fr')
    expect(html).toContain('.lesson-more-grid')
    expect(html).toContain('break-after: page')
    expect(html).toContain('break-inside: avoid')
    expect(html).toContain('打印 14 页 A4')
    expect(html).toContain("$('printRoot').innerHTML = SCENES.map(printPage).join('')")
    expect(html).toContain('#printRoot .lesson-main { display: grid; grid-template-columns: 112mm 82mm 75mm; }')
    const printTemplate = html.slice(html.indexOf('function printPage'), html.indexOf('function preparePrint'))
    expect(printTemplate).not.toContain('<details')
  })

  it('五层拓扑保留 15 个协作步骤，视图不携带整幕流线或焦点下标数组', () => {
    const start = html.indexOf('let topologyActive = false')
    const end = html.indexOf('\n\nfunction renderTopology', start)
    const { TOPO_LAYERS, TOPO_FLOWS, TOPO_VIEWS } = new Function(`${html.slice(start, end)}; return { TOPO_LAYERS, TOPO_FLOWS, TOPO_VIEWS }`)() as {
      TOPO_LAYERS: Array<{ label: string }>
      TOPO_FLOWS: Array<{ id: number }>
      TOPO_VIEWS: Record<string, { flowByScene?: number[][]; activeNode?: string[] }>
    }
    expect(TOPO_LAYERS.map(layer => layer.label)).toEqual(['治理层', '产品交互层', '协作运行层', '执行层', '能力与治理支撑层'])
    expect(TOPO_FLOWS.map(flow => flow.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
    for (const [part, view] of Object.entries(TOPO_VIEWS)) {
      expect(view, part).not.toHaveProperty('flowByScene')
      expect(view, part).not.toHaveProperty('activeNode')
    }
  })

  it('每幕步骤映射真实流线，整幕亮线等于步骤并集，默认焦点与节点连通', () => {
    const start = html.indexOf('let topologyActive = false')
    const end = html.indexOf('\n\nfunction renderTopology', start)
    const { SCENES } = courseData()
    type View = { nodes: Array<{ id: string; x: number; y: number; w: number; h: number }>; flows: Array<{ id: number; path: string }> }
    const { views, topologySvgContent } = new Function('SCENES', `${html.slice(start, end)}; return { views: TOPO_VIEWS, topologySvgContent }`)(SCENES) as {
      views: Record<string, View>
      topologySvgContent: (view: View, index: number, showAll: boolean, allowMotion: boolean) => string
    }
    SCENES.forEach((scene, index) => {
      expect(scene.stepGuide, scene.id).toHaveLength(scene.steps.length)
      const view = views[scene.part]
      const sceneFlows = [...new Set(scene.stepGuide.flatMap(guide => guide.flowIds))].sort((a, b) => a - b)
      expect(sceneFlows.length, scene.id).toBeGreaterThan(0)
      const svg = topologySvgContent(view, index, false, false)
      const activeFlows = [...svg.matchAll(/<path class="([^"]*)" data-flow-id="(\d+)"/g)]
        .filter(match => match[1].split(' ').includes('is-active'))
        .map(match => Number(match[2]))
        .sort((a, b) => a - b)
      expect(activeFlows, `${scene.id} derived scene flows`).toEqual(sceneFlows)
      const focusedNodes = [...svg.matchAll(/<g data-topo-node="([^"]+)" tabindex="(\d)"/g)]
        .filter(match => match[2] === '0')
        .map(match => match[1])
      expect(focusedNodes, `${scene.id} default focus`).toEqual([scene.focus])
      const validFlows = new Set(view.flows.map(flow => flow.id))
      const validNodes = new Set(view.nodes.map(node => node.id))
      for (const guide of scene.stepGuide) {
        expect(validNodes.has(guide.nodeId), `${scene.id} node ${guide.nodeId}`).toBe(true)
        expect(guide.flowIds.length, scene.id).toBeGreaterThan(0)
        for (const id of guide.flowIds) expect(validFlows.has(id), `${scene.id} flow ${id}`).toBe(true)
        const node = view.nodes.find(item => item.id === guide.nodeId)!
        const connected = guide.flowIds.some(id => {
          const flow = view.flows.find(item => item.id === id)!
          const points = [...flow.path.matchAll(/[ML]([\d.]+)\s+([\d.]+)/g)].map(match => ({ x: Number(match[1]), y: Number(match[2]) }))
          return [points[0], points.at(-1)].some(point => point.x >= node.x - 4 && point.x <= node.x + node.w + 4 && point.y >= node.y - 4 && point.y <= node.y + node.h + 4)
        })
        expect(connected, `${scene.id} step node ${guide.nodeId} must touch an active flow`).toBe(true)
        expect(guide.deliverable).toBeGreaterThanOrEqual(0)
        expect(guide.deliverable).toBeLessThan(scene.deliverables.length)
        expect(guide.check).toBeGreaterThanOrEqual(0)
        expect(guide.check).toBeLessThan(scene.checks.length)
        expect(guide.pitfall).toBeGreaterThanOrEqual(0)
        expect(guide.pitfall).toBeLessThan(scene.pitfalls.length)
      }
    })
  })

  it('拓扑使用固定 SVG 视口、可读文字层级与 A4 安全区', () => {
    expect(html).toContain('viewBox="0 0 1200 720"')
    expect(html).toContain('.topology-node-title { fill: #1c2b22; font-size: 21px;')
    expect(html).toContain('.topology-node-subtitle { fill: #65776a; font-size: 14px;')
    expect(html).toContain('grid-template-rows: 26mm 165mm')
    expect(html).toContain('grid-template-columns: 1.15fr 1fr 1.2fr .75fr')
    expect(html).toContain('stepNodeId = null')
    expect(html).toContain('#printRoot .a4-page { grid-template-rows: 27mm 87mm 74mm; }')
    expect(html).toContain('function caseEvidencePrint')
    expect(html).toContain('class="case-evidence-print"')
    expect(html).toContain('padding: 8mm')
    expect(html).toContain('return defs + layers + flowLines + nodes + flowLabels + pulses')
    expect(html).toContain('#appRoot, dialog, .skip-link { display: none !important; }')
    expect(html).not.toContain('availableHeight')
  })

  it('六团队使用不同拓扑，每幕焦点取 scene.focus 且派生流线非空', () => {
    const start = html.indexOf('let topologyActive = false')
    const end = html.indexOf('\n\nfunction renderTopology', start)
    const views = new Function(`${html.slice(start, end)}; return TOPO_VIEWS`)() as Record<string, {
      nodes: Array<{ id: string; title: string; sub: string }>
      flows: Array<{ label: string }>
    }>
    const { SCENES } = courseData()
    expect(Object.keys(views)).toEqual(['product', 'project', 'development', 'testing', 'operations', 'audit'])
    const signatures = new Set(Object.values(views).map(view => view.nodes.map(node => node.id).join(',')))
    expect(signatures.size).toBe(6)
    for (const [part, view] of Object.entries(views)) {
      const scenes = SCENES.filter(scene => scene.part === part)
      expect(scenes).toHaveLength(({ product: 2, project: 3, development: 3, testing: 2, operations: 2, audit: 2 } as Record<string, number>)[part])
      const nodeIds = new Set(view.nodes.map(node => node.id))
      for (const scene of scenes) {
        const sceneFlows = new Set(scene.stepGuide.flatMap(guide => guide.flowIds))
        expect(sceneFlows.size, scene.id).toBeGreaterThan(0)
        expect(nodeIds.has(scene.focus), `${scene.id} focus ${scene.focus}`).toBe(true)
      }
    }
    expect(views.development.nodes.map(node => node.title).join(' ')).toContain('swarm-yuan')
    expect(views.development.nodes.map(node => node.title).join(' ')).toContain('<项目>-dev')
    expect(views.development.nodes.map(node => node.title).join(' ')).toContain('ACP')
    expect(views.development.nodes.map(node => node.title).join(' ')).toContain('Ycode')
    expect(views.development.flows.map(flow => flow.label).join(' ')).toContain('技能准备先于 ACP')
    expect(views.development.flows.map(flow => flow.label).join(' ')).toContain('本次实际读取技能')
    expect(views.project.flows.map(flow => flow.label).join(' ')).toContain('催办只返回路由，未发消息')
    expect(views.operations.nodes.map(node => node.title).join(' ')).toContain(':8647')
    expect(views.operations.nodes.map(node => node.title).join(' ')).toContain(':8649')
    expect(views.operations.nodes.map(node => node.title).join(' ')).toContain(':8650')
    expect(views.operations.nodes.map(node => node.title).join(' ')).toContain(':3030')
    expect(views.testing.nodes.map(node => node.title).join(' ')).toContain('同卷复评')
    expect(views.testing.nodes.map(node => node.sub).join(' ')).toContain('满足判据才关闭')
    expect(views.audit.flows.map(flow => flow.label).join(' ')).toContain('非主张人独立验证')
    expect(views.audit.flows.map(flow => flow.label).join(' ')).toContain('整改后独立复验')
  })

  it('角色手册同步当前整体版本、Eval 页签次序与技能评估契约', () => {
    // 2026-12-04 实证：评测页从八签加到九签（第八位插入「会话摩擦」）后，手册与培训页仍写「技能评估第八页签」。
    // 页签名称与次序从代码取，手册里的中文序号由次序推出，不写死。
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
    const manual = readFileSync(resolve(root, 'docs/manuals/aistudio-training-and-user-guide.md'), 'utf8')
    const feature = readFileSync(resolve(root, 'docs/manuals/aistudio-feature-inventory.md'), 'utf8')
    const operations = readFileSync(resolve(root, 'docs/manuals/aistudio-operations-reference.md'), 'utf8')
    const designGuide = readFileSync(resolve(root, 'docs/manuals/aistudio-design-document-guide.md'), 'utf8')
    const manifest = JSON.parse(readFileSync(resolve(root, 'RELEASE-MANIFEST.json'), 'utf8'))
    expect(manual).toContain(`适用版本：AIStudio ${pkg.version}`)
    expect(operations).toContain(pkg.version)
    for (const module of Object.values(manifest.modules) as Array<{ version: string }>) expect(designGuide).toContain(module.version)
    expect(html).toContain(`适用版本：AIStudio ${pkg.version}`)
    const evalView = readFileSync(resolve(root, 'custom/client/eval/views/EvalView.vue'), 'utf8')
    const evalI18n = readFileSync(resolve(root, 'custom/client/eval/i18n.ts'), 'utf8')
    const zhTabs = /tabs: \{ ([^}]*[\u4e00-\u9fff][^}]*) \}/.exec(evalI18n)![1]!
    const labelOf = new Map([...zhTabs.matchAll(/(\w+): '([^']+)'/g)].map(match => [match[1]!, match[2]!]))
    const tabs = [...evalView.matchAll(/data-testid="eval-tab-([a-z-]+)"[^>]*>\{\{ L\.tabs\.(\w+) \}\}/g)].map(match => labelOf.get(match[2]!)!)
    expect(tabs.length, '评测页页签数异常').toBeGreaterThanOrEqual(9)
    for (const tab of tabs) expect(feature, `功能清单缺页签「${tab}」`).toContain(tab)
    const digit = '一二三四五六七八九'
    const ordinal = (n: number) => (n < 10 ? digit[n - 1] : `十${n % 10 ? digit[n % 10 - 1] : ''}`)
    const position = (tab: string) => tabs.indexOf(tab) + 1
    expect(position('技能评估'), '评测页缺「技能评估」页签').toBeGreaterThan(0)
    expect(position('会话摩擦'), '评测页缺「会话摩擦」页签').toBeGreaterThan(0)
    expect(manual).toContain(`技能评估位于第${ordinal(position('技能评估'))}页签，检查 spec 第 19 节`)
    expect(manual).toContain(`评测页的第${ordinal(position('会话摩擦'))}个页签是「会话摩擦」`)
    expect(html).toContain(`title: '技能评估第${ordinal(position('技能评估'))}页签'`)
    expect(manual).toContain('全部维度为 `yes` 才是 `PASS`')
    expect(manual).toContain('其余为 `CONDITIONAL`')
    expect(html).toContain('同一页面的“技能评估”检查 spec 第 19 节')
  })

  it('run28 复核幕与 swarm-yuan 技术页覆盖当前实现和证据边界', () => {
    const guide = readFileSync(resolve(root, 'docs/manuals/aistudio-swarm-yuan-guide.html'), 'utf8')
    // 版本与配置变量数不写死：读载体。此前此处断言 'v2.100.1' 与 '204'，手册停在旧版仍全绿。
    const yuanVersion = (JSON.parse(readFileSync(resolve(root, 'RELEASE-MANIFEST.json'), 'utf8')) as {
      modules: Record<string, { version?: string }>
    }).modules['yuan-skill']?.version ?? ''
    const factsConf = readFileSync(resolve(root, 'skills/swarm-yuan/assets/facts.conf'), 'utf8')
    const confVarCounts = ['CORE', 'ARCH', 'COMPLIANCE'].map((part) => {
      const match = new RegExp(`^FACT_CONF_VARS_${part}=(\\d+)`, 'm').exec(factsConf)
      expect(match, `facts.conf 缺 FACT_CONF_VARS_${part}`).not.toBeNull()
      return Number(match?.[1])
    })
    const confVarsTotal = confVarCounts.reduce((sum, count) => sum + count, 0)
    for (const text of ['swarm-yuan Skill', yuanVersion, '59', String(confVarsTotal), '32 个 standard', 'SCHEMA_EPOCH', 'shortcut:', 'references/lessons.md', 'check_spec_first_wiring', 'engine_bin_source', 'state-machine.sh guard build']) {
      expect(guide, `技术指南缺少：${text}`).toContain(text)
    }
    // 配置变量的分解必须等于 facts.conf 的三个分项；三份手册的版本必须等于发布清单。
    // 指南里该事实块是 <div class="fact"><b>205</b><span>配置变量 = core 31 + …</span></div>，按标签结构匹配。
    expect(guide, '技术指南的配置变量事实块').toContain(`<div class="fact"><b>${confVarsTotal}</b><span>配置变量 = core ${confVarCounts[0]} + arch ${confVarCounts[1]} + compliance ${confVarCounts[2]}</span></div>`)
    expect(guide).toContain(`<title>swarm-yuan Skill 技术指南 · ${yuanVersion}</title>`)
    // 新增的第 11 节「独立审查协议」整节必须在；节内引用的 floor-guard 行号须指向 vendor 排除行（蓝军 P0 的回归锁）。
    expect(guide, '技术指南缺独立审查协议节').toContain('<section id="review-protocol">')
    expect(guide, '独立审查协议节缺 floor-guard 排除引用').toContain('scripts/floor-guard.sh:')
    const floorRef = /scripts\/floor-guard\.sh:([\d,]+)/.exec(guide)?.[1] ?? ''
    const floorLines = readFileSync(resolve(root, 'skills/swarm-yuan/scripts/floor-guard.sh'), 'utf8').split('\n')
    for (const n of floorRef.split(',').filter(Boolean).map(Number)) {
      expect(floorLines[n - 1] ?? '', `floor-guard.sh:${n} 应为 vendor 排除行`).toContain('vendor')
    }
    const developerGuide = readFileSync(resolve(root, 'docs/manuals/aistudio-swarm-yuan-developer-guide.md'), 'utf8')
    expect(developerGuide, '研发指南当前版本').toContain(`**当前版本**：${yuanVersion}`)
    expect(guide).toContain('href="/aistudio-swarm-yuan-developer-guide.md"')
    const { SCENES } = courseData()
    const run28 = SCENES.find(scene => scene.id === 'project-run28-case')
    expect(run28, 'project-run28-case').toBeDefined()
    expect(run28!.part).toBe('project')
    expect(run28!.phase).toBe('capstone')
    expect(run28!.focus).toBe('g5')
    for (const text of ['20261107-v8-run28', '净额 5/6', 'open 65', '已修 8/65', '自主派发 14', '11/13', '13/14', 'mp_runtime_proof', '44954 秒', '14 例误杀']) {
      expect(`${run28!.summary}${run28!.steps.join('')}${run28!.example.given}${run28!.example.when}`).toContain(text)
    }
    const tech = SCENES.find(scene => scene.id === 'development-swarm-yuan-tech')
    expect(tech, 'development-swarm-yuan-tech').toBeDefined()
    expect(tech!.part).toBe('development')
    expect(tech!.phase).toBe('rules')
    expect(tech!.focus).toBe('swarm')
    const techSceneText = `${tech!.summary}${tech!.steps.join('')}${tech!.example.given}${tech!.example.when}`
    for (const text of [yuanVersion, 'SCHEMA_EPOCH', 'shortcut', 'lessons.md', 'standard 32', 'engine_bin_source', 'R134']) {
      expect(techSceneText, `swarm-yuan 技术幕缺少：${text}`).toContain(text)
    }
    expect(techSceneText).toContain(`配置变量 ${confVarsTotal}=${confVarCounts.join('+')}`)
    // 独立审查协议（v2.101.0 起）的两条核心判据要出现在这一幕里
    for (const text of ['not run 不等于零发现', '连续两轮 clean 才算收敛']) {
      expect(techSceneText, `swarm-yuan 技术幕缺独立审查判据：${text}`).toContain(text)
    }
    expect(html).toContain("goTo(SCENES.findIndex(scene => scene.id === 'development-swarm-yuan-tech'))")
    expect(html).toContain('href="#scene=development-swarm-yuan-tech"')
    expect(html).toContain('href="#scene=project-run28-case"')
    expect(html).toContain('function sceneIndexFromHash')
    expect(html).toContain('function syncSceneHash')
  })

  it('六团队手册覆盖独立交付主线、实现边界和所有参考材料', () => {
    const manual = readFileSync(resolve(root, 'docs/manuals/aistudio-training-and-user-guide.md'), 'utf8')
    const feature = readFileSync(resolve(root, 'docs/manuals/aistudio-feature-inventory.md'), 'utf8')
    // 功能清单的总数不写死：头部声明的默认内容页数必须等于各章声明数之和（2026-11-26 文档刷新批；
    // 此前断言写死 80，清单多算一个已删除的页面并漏收五个上游页面时仍全绿）。
    const contentTotal = Number(/默认内容路由 \| \*\*(\d+)\*\*/.exec(feature)?.[1])
    const chapterTotals = [
      ...feature.matchAll(/^## [二三四五六七八九]、[^\n]*?(\d+) 个内容路由/gm),
    ].map(match => Number(match[1]))
    expect(chapterTotals, '功能清单第二至九章应各有「N 个内容路由」声明').toHaveLength(8)
    expect(contentTotal, '功能清单缺「默认内容路由 | **N**」').toBeGreaterThan(0)
    expect(chapterTotals.reduce((sum, n) => sum + n, 0), '默认内容页数不等于各章声明之和').toBe(contentTotal)
    expect(feature).toContain('IDE 辅助栏页签 | **23**')
    for (const route of ['/app/projects', '/app/projects/:id', '/app/records', '/app/records/:kind/:id']) expect(feature).toContain(route)
    // 章节号会随插章顺延（2026-11-28 新增第 2 章后原编号整体加一），按标题找章，不写死编号
    for (const title of [
      '产品需求分析团队：怎样形成可执行的 Spec 与设计',
      '研发团队核心技能：用 swarm-yuan 约束真实交付',
      '项目管理团队：怎样开工、派工与配置容量',
      '项目管理团队：怎样使用 G1-G6 质量门',
      '运维监控团队：怎样部署、观测、恢复与发布',
      '安全合规及审计内控团队：怎样独立核验',
    ]) {
      expect(new RegExp(`^## \\d+\\. ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm').test(manual), `手册缺章节「${title}」`).toBe(true)
    }
    for (const text of [
      'SIM 则按步 20 G5、步 21 UAT 执行',
      '没有实际发送 Matrix 或外部消息',
      '不是逐 AC 三态编辑台账',
      '系统存在 verdict 不自动证明独立评审',
      'HUMAN_GATE_REQUIRE_HUMAN_DECIDER=1',
      'GRAPH_ENGINE',
      'NODE_ENV=production',
      '整体源码包和 yuan everything 离线包及配套 SHA256 校验件',
    ]) {
      expect(manual).toContain(text)
    }
    for (const file of ['aistudio-feature-inventory.md', 'aistudio-operations-reference.md', 'aistudio-design-document-guide.md', 'aistudio-design-document-index.md', 'aistudio-run25-simulation-case.md', 'aistudio-swarm-yuan-developer-guide.md']) {
      expect(manual).toContain(`](${file})`)
      expect(statSync(resolve(root, 'docs/manuals', file)).size).toBeGreaterThan(1000)
      expect(html).toContain(`href="/${file}"`)
    }
    expect(html).toContain('href="/aistudio-training-and-user-guide.md"')
    const simulationCase = readFileSync(resolve(root, 'docs/manuals/aistudio-run25-simulation-case.md'), 'utf8')
    expect(manual).toContain('20261102-v8-run25')
    expect(simulationCase).toContain('通过 7、有条件 0、不通过 0')
    expect(simulationCase).toContain('G4-E=GAP')
    expect(simulationCase).toContain('N01-N06')
    expect(simulationCase).toContain('不是另一次 26 步完整推演')
    const run28Case = readFileSync(resolve(root, 'docs/manuals/aistudio-run28-simulation-case.md'), 'utf8')
    expect(manual).toContain('20261107-v8-run28')
    for (const text of ['26', '净额 5/6', '14 条', '11/13', '12h29m14s', '13/14', 'mp_runtime_proof', 'run29']) expect(run28Case).toContain(text)
    expect(run28Case).toMatch(/open\s*=?\s*65/)
    for (const text of ['/app/projects', '/app/records', 'run28 裁决开立：先决定放行或冻结', 'contractGuardHook', '13/14']) expect(html).toContain(text)
    const yuanGuide = readFileSync(resolve(root, 'docs/manuals/aistudio-swarm-yuan-developer-guide.md'), 'utf8')
    // 门禁数与配置变量数不写死：读载体。此前此处断言 '204'，指南停在旧值时仍全绿
    // （2026-11-26 文档刷新批改为结构断言；同文件上方技术指南断言已是同一写法）。
    const factsForGuide = readFileSync(resolve(root, 'skills/swarm-yuan/assets/facts.conf'), 'utf8')
    const factOf = (key: string): string => {
      const match = new RegExp(`^${key}=(\\d+)`, 'm').exec(factsForGuide)
      expect(match, `facts.conf 缺 ${key}`).not.toBeNull()
      return String(match?.[1])
    }
    // 数字断言带语境：裸数字做子串匹配时，文档别处出现同一数字即可误过
    // （2026-11-26 变异探针实证：改掉一处 205 后仍全绿）。绑定到陈述该数字的短语上。
    // 随技能分发的档数读注册表的 distributed 列（standard/compliance/lite 三类计入分发）。
    // 变异探针实证：只锁总数不锁分发数时，把 44 改回 42 仍全绿。
    const referencesTsv = readFileSync(resolve(root, 'skills/swarm-yuan/assets/registry/references.tsv'), 'utf8')
    const distributedCount = referencesTsv
      .split('\n')
      .filter((line) => line && !line.startsWith('#'))
      .filter((line) => ['standard', 'compliance', 'lite'].includes(line.split('\t')[5] ?? ''))
      .length
    const core = factOf('FACT_CONF_VARS_CORE')
    const arch = factOf('FACT_CONF_VARS_ARCH')
    const comp = factOf('FACT_CONF_VARS_COMPLIANCE')
    expect(Number(factOf('FACT_CONF_VARS'))).toBe(Number(core) + Number(arch) + Number(comp))
    for (const text of [
      'Step 1-13', '研发四阶段', 'L4 state-machine build guard', 'R134', '真实 ACP 编码回合', '`--all-full`=32', 'SCHEMA_EPOCH', 'shortcut:',
      `门禁总数 ${factOf('FACT_GATES_TOTAL')}，`,
      `配置变量为 ${factOf('FACT_CONF_VARS')}，即 core ${core}、arch ${arch}、compliance ${comp}`,
      `${factOf('FACT_REFERENCES')} 份 references`,
      `${factOf('FACT_REFERENCES')} 档中 ${distributedCount} 档随技能分发`,
    ]) {
      expect(yuanGuide, `研发指南缺少：${text}`).toContain(text)
    }
  })

  it('设计索引唯一覆盖全部 spec，无冲突标记且分组计数一致', () => {
    const index = readFileSync(resolve(root, 'docs/manuals/aistudio-design-document-index.md'), 'utf8')
    expect(index).not.toMatch(/^(<<<<<<<|=======|>>>>>>>)/m)
    const rootFiles = readdirSync(resolve(root, 'docs/superpowers/specs')).filter(file => file.endsWith('.md'))
    const archiveFiles = readdirSync(resolve(root, 'docs/superpowers/specs/archive')).filter(file => file.endsWith('.md')).map(file => `archive/${file}`)
    const linkPattern = /^- \[([^\]]+\.md)\]\(\.\.\/superpowers\/specs\/([^)]+)\)$/gm
    const links = [...index.matchAll(linkPattern)]
    const linkedFiles = links.map(match => match[2])
    expect(new Set(linkedFiles).size, '索引不允许重复链接').toBe(linkedFiles.length)
    expect(new Set(linkedFiles)).toEqual(new Set([...rootFiles, ...archiveFiles]))
    const headers = [...index.matchAll(/^## (2026-\d{2})（(\d+) 份）$/gm)]
    for (const current of headers) {
      const sectionEnd = index.indexOf('\n## ', current.index + 1)
      const section = index.slice(current.index, sectionEnd === -1 ? index.length : sectionEnd)
      const actualCount = rootFiles.filter(file => file.startsWith(`${current[1]}-`)).length
      expect(Number(current[2]), `${current[1]} 标题计数`).toBe(actualCount)
      expect([...section.matchAll(linkPattern)].length, `${current[1]} 分组链接数`).toBe(actualCount)
    }
  })

  it('npm 与双击启动入口存在', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
    expect(pkg.scripts.training).toBe('node scripts/start-training-manual.mjs')
    expect(statSync(resolve(root, 'docs/manuals/start-training.command')).mode & 0o111).not.toBe(0)
    expect(statSync(resolve(root, 'docs/manuals/start-training.bat')).isFile()).toBe(true)
    const help = spawnSync(process.execPath, [launcherPath, '--help'], { encoding: 'utf8' })
    expect(help.status).toBe(0)
    expect(help.stdout).toContain('--no-open')
  })
})

describe('培训页本地启动器', () => {
  it('仅绑定回环地址，放行培训文档并拒绝其他路径和方法', async () => {
    server = createTrainingServer()
    await new Promise<void>(resolveListen => server!.listen(0, '127.0.0.1', () => resolveListen()))
    const address = server.address()
    expect(address && typeof address !== 'string' ? address.address : '').toBe('127.0.0.1')
    const port = address && typeof address !== 'string' ? address.port : 0
    const base = `http://127.0.0.1:${port}`

    const home = await fetch(`${base}/?autoplay=0`)
    expect(home.status).toBe(200)
    expect(home.headers.get('content-type')).toContain('text/html')
    expect(home.headers.get('content-security-policy')).toContain("connect-src 'none'")
    expect(await home.text()).toContain('AIStudio 技术培训与演示手册')

    const swarmGuide = await fetch(`${base}/aistudio-swarm-yuan-guide.html`)
    expect(swarmGuide.status).toBe(200)
    expect(swarmGuide.headers.get('content-type')).toContain('text/html')
    expect(await swarmGuide.text()).toContain('swarm-yuan Skill')

    const manual = await fetch(`${base}/aistudio-training-and-user-guide.md`)
    expect(manual.status).toBe(200)
    expect(await manual.text()).toContain('# AIStudio 产品交付团队培训手册')

    for (const path of ['aistudio-feature-inventory.md', 'aistudio-operations-reference.md', 'aistudio-design-document-guide.md', 'aistudio-design-document-index.md', 'aistudio-run28-simulation-case.md', 'aistudio-run25-simulation-case.md', 'aistudio-swarm-yuan-developer-guide.md']) {
      const reference = await fetch(`${base}/${path}`)
      expect(reference.status).toBe(200)
      expect(reference.headers.get('content-type')).toContain('text/plain')
      expect((await reference.text()).length).toBeGreaterThan(1000)
    }

    expect((await fetch(`${base}/package.json`)).status).toBe(404)
    expect((await fetch(`${base}/../package.json`)).status).toBe(404)
    expect((await fetch(`${base}/`, { method: 'POST' })).status).toBe(405)
    expect((await fetch(`${base}/`, { method: 'HEAD' })).status).toBe(200)
  })
})

describe('培训分层与诚实催办（P2 Task 3）', () => {
  const manualText = readFileSync(resolve(root, 'docs/manuals/aistudio-training-and-user-guide.md'), 'utf8')

  it('§1.1 六团队主读章节全部命中真实章节标题（指引不指空）', () => {
    // 真实章节号集：从 "## N. 标题" 提取
    const chapters = new Map<number, string>()
    for (const m of manualText.matchAll(/^## (\d+)\. (.+)$/gm)) chapters.set(Number(m[1]), m[2].trim())
    const numbers = [...chapters.keys()].sort((a, b) => a - b)
    expect(numbers, '手册章号应从 1 连续编号').toEqual(numbers.map((_, at) => at + 1))
    // 期望按章节标题给出（章节号会随插章顺延；2026-11-28 新增「AI 集群怎样干活」后六支团队都加读这一章）
    const cluster = 'AI 集群怎样干活，人怎样跟它协作'
    const review = '研发与测试团队：怎样完成独立评审、UAT 与发布交接'
    const expected: Record<string, string[]> = {
      '产品需求分析': [cluster, '产品需求分析团队：怎样形成可执行的 Spec 与设计', review],
      '项目管理': [cluster, review, '项目管理团队：怎样开工、派工与配置容量', '项目管理团队：running、blocked、review 怎样分类处置', '项目管理团队：怎样使用 G1-G6 质量门', '项目管理团队：怎样作验收与发布决策', '项目管理团队：怎样做 G6 复盘与受控改进'],
      '研发': [cluster, '研发团队：怎样建立任务契约、依赖与工作区', '研发团队核心技能：用 swarm-yuan 约束真实交付', '研发团队：怎样在 IDE 中完成可审查编码', '测试团队：怎样做独立测试与 Eval 闭环', review],
      '测试': [cluster, '测试团队：怎样做独立测试与 Eval 闭环', review],
      '运维监控': [cluster, '运维监控团队：怎样部署、观测、恢复与发布'],
      '安全合规及审计内控': [cluster, '安全合规及审计内控团队：怎样独立核验'],
    }
    const numberByTitle = new Map([...chapters].map(([n, title]) => [title, n]))
    const tableStart = manualText.indexOf('| 团队 | 主读章节 |')
    const tableEnd = manualText.indexOf('每章都要留下交付物', tableStart)
    expect(tableStart).toBeGreaterThan(-1)
    const table = manualText.slice(tableStart, tableEnd)
    for (const [team, titles] of Object.entries(expected)) {
      const row = table.split('\n').find(line => line.startsWith(`| ${team} |`))
      expect(row, `§1.1 缺 ${team} 行`).toBeTruthy()
      const refs = [...row!.matchAll(/第 ([\d、—\-]+) 章/g)]
        .flatMap(m => m[1].split(/[、]/))
        .flatMap(part => {
          const range = part.match(/^(\d+)[—-](\d+)$/)
          if (range) {
            const out: number[] = []
            for (let n = Number(range[1]); n <= Number(range[2]); n++) out.push(n)
            return out
          }
          return [Number(part)]
        })
        .sort((a, b) => a - b)
      const chapterNumbers = titles.map(title => {
        expect(numberByTitle.has(title), `手册缺章节「${title}」`).toBe(true)
        return numberByTitle.get(title)!
      }).sort((a, b) => a - b)
      expect(refs, `${team} 主读章节与期望不一致`).toEqual(chapterNumbers)
    }
  })

  it('手册「routed 和催办不等于 worker」一节定义催办三态：routed-only/unassigned/解析失败，未发送是定义不是提示', () => {
    const start = manualText.search(/^### \d+\.4 `routed` 和催办不等于 worker$/m)
    expect(start, '手册缺「routed 和催办不等于 worker」一节').toBeGreaterThan(-1)
    const section = manualText.slice(start, manualText.indexOf('\n### ', start + 1))
    expect(section).toContain('routed-only')
    expect(section).toContain('sent/received 均为 null')
    expect(section).toContain('unassigned')
    expect(section).toContain('解析失败')
    expect(section).toContain('未发送消息')
    // 三态齐：路由已解析（未发送）/ 显式无人 / 解析失败
    expect(section).toContain('路由已解析')
  })

  it('交互页每幕声明 layer=simulation 且 practiceRef 命中手册「技术实操」章的真实小节', () => {
    const { SCENES } = courseData()
    // 实操章的章节号从标题推导（章节号会随插章顺延），不写死
    const practiceChapter = [...manualText.matchAll(/^## (\d+)\. (.+)$/gm)].find(m => m[2].trim() === '技术实操、故障索引与参考材料')?.[1]
    expect(practiceChapter, '手册缺「技术实操、故障索引与参考材料」章').toBeTruthy()
    // 真实小节标题集
    const sections = new Map<string, string>()
    for (const m of manualText.matchAll(new RegExp(`^### (${practiceChapter}\\.\\d+) (.+)$`, 'gm'))) sections.set(m[1], m[2].trim())
    expect(sections.size).toBeGreaterThanOrEqual(7)
    const partToTeam: Record<string, string> = {
      development: '研发', project: '项目管理团队', product: '产品需求分析团队',
      testing: '测试团队', operations: '运维监控团队', audit: '安全合规及审计内控团队',
    }
    for (const scene of SCENES) {
      expect(scene.layer, `${scene.id} 缺 layer 声明`).toBe('simulation')
      expect(scene.practiceRef, `${scene.id} 缺 practiceRef`).toBeTruthy()
      expect(sections.has(scene.practiceRef), `${scene.id} practiceRef ${scene.practiceRef} 不指向实操章的真实小节`).toBe(true)
      expect(sections.get(scene.practiceRef), `${scene.id} practiceRef 指错团队小节`).toContain(partToTeam[scene.part])
    }
    // 每幕模拟声明渲染面在位（renderCoach 消费 practiceRef/layer）
    expect(html).toContain('id="coachLayer"')
    expect(html).toContain('layer=simulation')
    expect(html).toContain('scene.practiceRef')
  })

  it('交互页每幕「六团队手册」参考标签指向的手册章节真实存在，且含本团队的章', () => {
    // 2026-11-28 实证：新增第 2 章后手册整体顺延，14 个 practiceRef 有测试兜住并随批改了，
    // 而 6 幕的参考标签（如「六团队手册 §8、§17.2」）不归任何测试管，靠加宽扫描窗口才找出来。
    const { SCENES } = courseData()
    const chapters = new Map<number, string>()
    for (const m of manualText.matchAll(/^## (\d+)\. (.+)$/gm)) chapters.set(Number(m[1]), m[2].trim())
    const sections = new Set([...manualText.matchAll(/^### (\d+\.\d+) /gm)].map(m => m[1]))
    const teamOf: Record<string, string> = {
      development: '研发团队', project: '项目管理团队', product: '产品需求分析团队',
      testing: '测试团队', operations: '运维监控团队', audit: '安全合规及审计内控团队',
    }
    let checked = 0
    for (const scene of SCENES) {
      for (const reference of (scene.references ?? []) as Array<{ label: string; href: string }>) {
        if (!reference.href.includes('aistudio-training-and-user-guide.md') || !reference.label.includes('§')) continue
        checked += 1
        const cited: string[] = []
        for (const token of reference.label.slice(reference.label.indexOf('§') + 1).split('、')) {
          for (const part of token.split('-')) cited.push(part.replace(/^§/, '').trim())
        }
        expect(cited.length, `${scene.id} 的参考标签「${reference.label}」解析不出章节`).toBeGreaterThan(0)
        for (const part of cited) {
          const exists = part.includes('.') ? sections.has(part) : chapters.has(Number(part))
          expect(exists, `${scene.id} 的参考标签「${reference.label}」指向手册里不存在的 ${part}`).toBe(true)
        }
        const chapterLevel = cited.filter(part => !part.includes('.')).map(Number).filter(n => n !== 1)
        if (chapterLevel.length > 0 && teamOf[scene.part]) {
          const owned = chapterLevel.some(n => chapters.get(n)?.includes(teamOf[scene.part]!))
          expect(owned, `${scene.id}（${teamOf[scene.part]}）的参考标签「${reference.label}」没有指到本团队的章`).toBe(true)
        }
      }
    }
    expect(checked, '应当至少检查到六处手册章节标签').toBeGreaterThanOrEqual(6)
  })

  it('命令块标注「本页不执行」：交互面板与打印页两处代码块都带标注', () => {
    expect(html).toContain('本页不执行')
    // 交互面板代码块（coachCodeWrap）与打印页代码块（printPage lesson-code）各带标注
    const interactive = html.slice(html.indexOf('<div class="lesson-code" id="coachCodeWrap"'), html.indexOf('</div>', html.indexOf('id="coachCode"')))
    expect(interactive).toContain('本页不执行')
    const printFn = html.slice(html.indexOf('function printPage'), html.indexOf('function preparePrint'))
    expect(printFn).toContain('本页不执行')
  })
})

describe('文档结构检查（2026-11-26 文档刷新批）', () => {
  const feature = readFileSync(resolve(root, 'docs/manuals/aistudio-feature-inventory.md'), 'utf8')

  it('功能清单：带编号的表格行连续不断开，行数等于本章声明的数量', () => {
    // 2026-11-26 蓝军实证：第九章表格外（分隔线之后）另放了五行编号行，按表格解析全部丢失。
    const chapters = [...feature.matchAll(/^## ([一二三四五六七八九十]+)、([^\n]*)$/gm)]
    expect(chapters.length).toBeGreaterThan(10)
    // 编号行是「内容路由」的章：编号行数必须等于标题声明的路由数
    const routeChapters = new Set(['二', '四', '七', '八', '九', '十一'])
    for (const [index, chapter] of chapters.entries()) {
      const end = chapters[index + 1]?.index ?? feature.length
      const body = feature.slice(chapter.index!, end)
      const lines = body.split('\n')
      const numbered = lines
        .map((line, at) => ({ line, at }))
        .filter(({ line }) => /^\| \d+ \| /.test(line))
      if (numbered.length === 0) continue
      const numbers = numbered.map(({ line }) => Number(/^\| (\d+) \|/.exec(line)![1]))
      expect(numbers, `第${chapter[1]}章编号行应从 1 连续编号`).toEqual(numbers.map((_, at) => at + 1))
      // 首末编号行之间不允许出现非表格行（空行、分隔线、说明段都算把表格断开）
      const between = lines.slice(numbered[0].at, numbered[numbered.length - 1].at + 1)
        .filter(line => !line.startsWith('|'))
      expect(between, `第${chapter[1]}章编号表格中间有非表格行`).toEqual([])
      if (routeChapters.has(chapter[1])) {
        const declared = chapter[2].match(/(\d+) 个(?:内容路由|重定向)/)
        expect(declared, `第${chapter[1]}章标题应声明数量`).not.toBeNull()
        expect(numbered.length, `第${chapter[1]}章编号行数与标题声明不符`).toBe(Number(declared![1]))
      }
    }
  })

  it('功能清单：路由清单生成器覆盖注册入口里全部会注册路由的模块', () => {
    // 2026-11-26 蓝军实证：/app/expdual 在 bootstrap 注册、生成器漏登记，路由计数少一条。
    const bootstrap = readFileSync(resolve(root, 'registries/client/bootstrap.ts'), 'utf8')
    const generator = readFileSync(resolve(root, 'scripts/regression/route-manifest.ts'), 'utf8')
    const imported = (text: string) => new Set(
      [...text.matchAll(/import\('\.\.\/\.\.\/custom\/client\/([a-z0-9-]+)'\)/g)].map(match => match[1]),
    )
    const entryModules = imported(bootstrap)
    const generatorModules = imported(generator)
    expect(entryModules.size, '注册入口应引入多个 custom 模块').toBeGreaterThan(5)
    // 这五个模块的路由不走 registerRoute 收集：ia2、ide 由生成器用 build*Routes 另行加入，
    // branding、cockpit、kanban 不注册页面路由。名单之外出现漏登记即失败。
    const notCollected = new Set(['branding', 'cockpit', 'ia2', 'ide', 'kanban'])
    const missing = [...entryModules].filter(name => !generatorModules.has(name) && !notCollected.has(name))
    expect(missing, '这些模块在 bootstrap 注册路由，但 scripts/regression/route-manifest.ts 没有引入').toEqual([])
  })

  it('研发指南：参考文档分组表逐行数量、合计与登记表一致', () => {
    // 2026-11-26 蓝军实证：分组表九行相加只有 61，登记表是 63，两份文档漏列。
    const guide = readFileSync(resolve(root, 'docs/manuals/aistudio-swarm-yuan-developer-guide.md'), 'utf8')
    const heading = /^### (\d+) 份方法论与规范文档$/m.exec(guide)
    expect(heading, '研发指南缺「N 份方法论与规范文档」小节').not.toBeNull()
    const start = heading!.index! + heading![0].length
    const section = guide.slice(start, guide.indexOf('\n### ', start) === -1 ? guide.length : guide.indexOf('\n### ', start))
    const rows = [...section.matchAll(/^\| ([^|（]+)（(\d+)） \| ([^|]+) \|/gm)]
    expect(rows.length, '分组表应有九个主题域').toBe(9)
    const listed = new Set<string>()
    for (const row of rows) {
      const items = row[3].split('、').map(item => item.trim()).filter(Boolean)
      expect(items.length, `「${row[1].trim()}」声明 ${row[2]} 份，实列 ${items.length} 份`).toBe(Number(row[2]))
      for (const item of items) listed.add(item)
    }
    const total = rows.reduce((sum, row) => sum + Number(row[2]), 0)
    expect(Number(heading![1]), '小节标题的份数').toBe(total)
    const facts = readFileSync(resolve(root, 'skills/swarm-yuan/assets/facts.conf'), 'utf8')
    // facts.conf 的赋值行数字后带行内注释，只比对数值
    expect(Number(/^FACT_REFERENCES=(\d+)/m.exec(facts)?.[1]), 'facts.conf 的 FACT_REFERENCES 与分组表合计不符').toBe(total)
    const registry = readFileSync(resolve(root, 'skills/swarm-yuan/assets/registry/references.tsv'), 'utf8')
    const registered = new Set(registry.split('\n').filter(line => line && !line.startsWith('#')).map(line => line.split('\t')[0]))
    expect([...listed].filter(id => !registered.has(id)), '分组表列了登记表没有的文档').toEqual([])
    expect([...registered].filter(id => !listed.has(id)), '分组表漏列登记表里的文档').toEqual([])
  })

  it('文档间指向培训手册小节与培训课程场景的锚点都真实存在', () => {
    // 2026-11-26 实证：README 与使用指南指向「#34-创建首个管理员账号」，手册分层重排后该小节早已不在。
    const manual = readFileSync(resolve(root, 'docs/manuals/aistudio-training-and-user-guide.md'), 'utf8')
    const slug = (heading: string) => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-')
    const manualAnchors = new Set([...manual.matchAll(/^#{1,6} (.+)$/gm)].map(match => slug(match[1])))
    const { SCENES } = courseData()
    const sceneIds = new Set(SCENES.map(scene => scene.id))
    const sources = [
      resolve(root, 'README.md'),
      ...['docs', 'docs/manuals'].flatMap(dir => readdirSync(resolve(root, dir))
        .filter(file => /\.(md|html)$/.test(file) && file !== 'aistudio-training-and-user-guide.md')
        .map(file => resolve(root, dir, file))),
    ]
    const dangling: string[] = []
    let checked = 0
    for (const file of sources) {
      const text = readFileSync(file, 'utf8')
      // 捕获边界含反引号：代码围栏（如白皮书的证据出处）里的引用到围栏为止，不吞围栏外的注释
      for (const match of text.matchAll(/aistudio-training-and-user-guide\.md#([^\s)'"<>`]+)/g)) {
        checked += 1
        if (!manualAnchors.has(decodeURIComponent(match[1]))) dangling.push(`${file.slice(root.length + 1)} → #${match[1]}`)
      }
      for (const match of text.matchAll(/aistudio-interactive-training\.html#scene=([a-z0-9-]+)/g)) {
        checked += 1
        if (!sceneIds.has(match[1])) dangling.push(`${file.slice(root.length + 1)} → scene=${match[1]}`)
      }
    }
    expect(checked, '应当至少检查到十处锚点').toBeGreaterThan(10)
    expect(dangling, '悬空锚点').toEqual([])
  })

  it('功能清单：页签数声明与各章来源一致', () => {
    // 2026-11-27 二轮审查实证：经验台账并入后「专题 26 签」漏改成 30，正文两处残留——
    // 这类页签数声明此前无任何检查。数值全部由文档自身推导，不写死。
    const headerTab = (label: string): number => {
      const match = new RegExp(`\\| ${label} \\| \\*\\*(\\d+)\\*\\*`).exec(feature)
      expect(match, `功能清单缺「${label}」页签声明`).not.toBeNull()
      return Number(match![1])
    }
    const chapterTitle = (marker: RegExp, what: string): number => {
      const match = marker.exec(feature)
      expect(match, `功能清单缺${what}`).not.toBeNull()
      return Number(match![1])
    }
    expect(headerTab('六阶段页签')).toBe(chapterTitle(/## 三、[^\n]*?(\d+) 个页签/, '第三章页签数'))
    expect(headerTab('IDE 辅助栏页签')).toBe(chapterTitle(/## 六、[^\n]*?(\d+) 个辅助页签/, '第六章页签数'))
    const chapterFive = feature.slice(
      feature.indexOf('## 五、'),
      feature.indexOf('## 六、'),
    )
    const sectionTabs = [...chapterFive.matchAll(/^### 5\.\d [^\n]*?，(\d+) 签$/gm)].map(m => Number(m[1]))
    expect(sectionTabs.length, '第五章应有每节页签数声明').toBeGreaterThan(4)
    expect(headerTab('五专题页签')).toBe(sectionTabs.reduce((sum, n) => sum + n, 0))
    // 正文里的「专题 N 签」提及必须与头部声明一致（二轮审查实证：两处正文残留 26）
    const fiveTabs = headerTab('五专题页签')
    const proseMentions = [...feature.matchAll(/专题 (\d+) 签/g)].map(m => Number(m[1]))
    expect(proseMentions.length, '应有「专题 N 签」的正文提及').toBeGreaterThan(0)
    for (const n of proseMentions) {
      expect(n, `正文「专题 ${n} 签」与页签声明 ${fiveTabs} 不一致`).toBe(fiveTabs)
    }
  })

  it('功能清单：五个专题的页签数等于各主视图页签注册表的实数', () => {
    // 2026-11-28 实证：流程架构页从 6 签加到 7 签（新增「场景准入」）时清单没跟上，
    // 而上面那条断言只核对清单自身前后一致，对照不到代码，所以一直是绿的。
    // 这里从代码数出实数再对照：评测页的页签是模板里逐个写的按钮，按 data-testid 数；其余四页按注册表数组数。
    const tabsOfArray = (file: string, decl: RegExp): number => {
      const line = readFileSync(resolve(root, file), 'utf8').split('\n').find(text => decl.test(text))
      expect(line, `${file} 里找不到页签注册表`).toBeTruthy()
      const items = line!.slice(line!.indexOf('[') + 1, line!.indexOf(']'))
      return [...items.matchAll(/'([a-z][a-z-]*)'/g)].length
    }
    const evalView = readFileSync(resolve(root, 'custom/client/eval/views/EvalView.vue'), 'utf8')
    const actual: Record<string, number> = {
      '/app/eval': new Set([...evalView.matchAll(/data-testid="eval-tab-([a-z-]+)"/g)].map(m => m[1])).size,
      '/app/skillgov': tabsOfArray('custom/client/skillgov/views/SkillgovView.vue', /^const SKILLGOV_TABS = \[/),
      '/app/ontology': tabsOfArray('custom/client/ontology/views/OntologyView.vue', /^const ONTO_TABS = \[/),
      '/app/bpa': tabsOfArray('custom/client/bpa/views/BpaView.vue', /^const BPA_TABS = \[/),
      '/app/expdual': tabsOfArray('custom/client/expdual/views/ExpdualView.vue', /^const TABS = \[/),
    }
    expect(Object.values(actual).reduce((sum, n) => sum + n, 0)).toBeGreaterThan(20)
    const chapterFive = feature.slice(feature.indexOf('## 五、'), feature.indexOf('## 六、'))
    for (const [route, count] of Object.entries(actual)) {
      const heading = new RegExp('^### 5\\.\\d [^\\n]*`' + route + '`，(\\d+) 签$', 'm').exec(chapterFive)
      expect(heading, `功能清单第五章缺 ${route} 的页签数声明`).not.toBeNull()
      expect(Number(heading![1]), `${route} 的页签数与代码不符`).toBe(count)
    }
    // 头部合计与分项说明都取清单里的五专题一行；分项数字逐一等于实数
    const row = /\| 五专题页签 \| \*\*(\d+)\*\* \| ([^|]+) \|/.exec(feature)
    expect(row, '功能清单缺「五专题页签」一行').not.toBeNull()
    expect(Number(row![1]), '五专题页签合计与代码不符').toBe(Object.values(actual).reduce((sum, n) => sum + n, 0))
    const parts = new Map([...row![2].matchAll(/([\u4e00-\u9fffA-Za-z ]+?) (\d+)/g)].map(m => [m[1].trim(), Number(m[2])]))
    for (const [route, count] of Object.entries(actual)) {
      const label = { '/app/eval': '评测', '/app/skillgov': '技能治理', '/app/ontology': '本体', '/app/bpa': '流程架构', '/app/expdual': '经验台账' }[route]!
      expect(parts.get(label), `五专题页签一行的「${label} N」与代码不符`).toBe(count)
    }
  })

  it('功能清单：三个大页签的条目写到了实际包含的块，四批新功能各有说法', () => {
    // 2026-11-28 实证：11-27、28 两天的四批功能（Palantir 两批、德勤方法论批、执行单元框架批）合入后，
    // 培训手册、功能清单、使用指南三份都没跟上；「环境与资产」「度量检查」两行还漏了大半个页签的内容。
    const mustMention = (needle: string, where: string) => expect(feature.includes(needle), `功能清单缺「${needle}」（${where}）`).toBe(true)
    // 「应用资产与规则」页签内嵌「能力与规则」页的十块
    const registry = readFileSync(resolve(root, 'custom/client/ia2/views/gov/GovRegistryRulesView.vue'), 'utf8')
    const blocks = [...registry.matchAll(/^import (\w+) from '@\/custom\/governance\/components\/(\w+)\.vue'/gm)].map(m => m[2])
    expect(blocks.length, '注册与规则页的面板数异常').toBeGreaterThanOrEqual(10)
    for (const block of blocks) {
      const component = readFileSync(resolve(root, `custom/client/governance/components/${block}.vue`), 'utf8')
      // 每块在界面上的中文标题：取内联字典或模板里的第一处中文标题
      const title = /title:\s*'([^']*[\u4e00-\u9fff][^']*)'/.exec(component)?.[1]
        ?? /<h[1-4][^>]*>\s*([^<{][^<]*[\u4e00-\u9fff][^<]*)\s*<\/h[1-4]>/.exec(component)?.[1]?.trim()
      if (!title) continue // 标题走公共文案文件的块，这里不逐块核对
      mustMention(title.replace(/（.*$/, '').split(' · ')[0], '环境与资产一行')
    }
    // 研发效区（旧称 Harness 工作台）。2026-12-04 实证：分区从十六块长到十八块（域上下文就绪度、FDE 能力成熟度内部自评），
    // 清单仍写「十六块」。分区数、名称与次序取自视图模板里实际渲染的组件；标题取面板的 <h3>（绑定词条键的到治理词条取中文值，
    // 写死文字的直接取），功能清单与培训手册的分区清单必须与代码同名同序。
    const harness = readFileSync(resolve(root, 'custom/client/ia2/views/gov/GovHarnessView.vue'), 'utf8')
    const body = /<div class="gov-view__body">([\s\S]*?)\n    <\/div>/.exec(harness)![1]!
    const mounted = [...body.matchAll(/<(\w+) \/>/g)].map(match => match[1]!)
    const fileOf = new Map([...harness.matchAll(/^import (\w+) from '@\/custom\/governance\/components\/(\w+)\.vue'/gm)].map(match => [match[1]!, match[2]!]))
    expect(mounted.length, '研发效区渲染的分区数异常').toBeGreaterThanOrEqual(18)
    const i18n = readFileSync(resolve(root, 'custom/client/governance/i18n.ts'), 'utf8')
    const dictStart = i18n.indexOf('harness: {', i18n.indexOf('governance: {', i18n.indexOf('zh: {')))
    expect(dictStart, '治理词条缺 zh.governance.harness 字典').toBeGreaterThan(0)
    let depth = 0
    let dictEnd = -1
    for (let index = i18n.indexOf('{', dictStart); index < i18n.length; index += 1) {
      if (i18n[index] === '{') depth += 1
      else if (i18n[index] === '}' && (depth -= 1) === 0) { dictEnd = index; break }
    }
    const dict = i18n.slice(dictStart, dictEnd)
    const titleOf = (local: string): string => {
      const file = fileOf.get(local)!
      const component = readFileSync(resolve(root, `custom/client/governance/components/${file}.vue`), 'utf8')
      const bound = /<h3[^>]*>\{\{\s*L\??\.(\w+)\s*\}\}<\/h3>/.exec(component)
      if (bound) {
        const value = new RegExp(`\\b${bound[1]}: '([^']+)'`).exec(dict)?.[1]
        expect(value, `治理词条 harness.${bound[1]} 缺中文值`).toBeTruthy()
        return value!
      }
      const literal = /<h3[^>]*>\s*([^<{]*[\u4e00-\u9fff][^<{]*)\s*<\/h3>/.exec(component)?.[1]?.trim()
      if (literal) return literal
      const inline = /title:\s*'([^']*[\u4e00-\u9fff][^']*)'/.exec(component)?.[1]
      expect(inline, `${file}.vue 的面板标题既不在 <h3> 里也不是内联文案`).toBeTruthy()
      return inline!
    }
    const titles = mounted.map(titleOf)
    const shortName = (title: string) => title.replace(/（.*$/, '').split(' · ')[0]!
    for (const [file, pattern] of [
      ['docs/manuals/aistudio-feature-inventory.md', /代码渲染 (\d+) 个分区：([^。（]+)/],
      ['docs/manuals/aistudio-training-and-user-guide.md', /里面有 (\d+) 个分区：([^。（]+)/],
    ] as const) {
      const listed = pattern.exec(readFileSync(resolve(root, file), 'utf8'))
      expect(listed, `${file} 缺研发效区的分区清单`).not.toBeNull()
      expect(Number(listed![1]), `${file} 的分区数与代码不符`).toBe(mounted.length)
      expect(listed![2]!.split('、').map(name => name.trim()), `${file} 的分区名与代码不同名同序`).toEqual(titles.map(shortName))
    }
    mustMention('研发效能区', '度量检查一行')
    // 四批功能的关键说法
    for (const needle of ['执行单元责任台账', '扩权就绪度', '顶岗型不得低于二级', '审阅结论', '原因归属', '失败根因',
      '读数不造假', '无法评估', '场景准入', '四条排除规则', '签署', '人机团队成功率']) mustMention(needle, '四批新功能')
  })

  it('团队说明：档位数等于 team/profiles 的实际档位目录数', () => {
    // 2026-11-26 蓝军实证：两份说明写 30 个，三个领域网关档位于 2026-11-18 并入主档位后实际是 27 个。
    const actual = readdirSync(resolve(root, 'team/profiles'), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && entry.name !== '_shared').length
    expect(actual).toBeGreaterThan(10)
    for (const [file, pattern, headline] of [
      ['team/README_zh.md', /^### .+?（(\d+) 个 profile）/gm, `**本仓 ${actual} 个 profile**`],
      ['team/README.md', /^### .+?\((\d+) profiles?\)/gm, `**${actual} profiles**`],
    ] as const) {
      const text = readFileSync(resolve(root, file!), 'utf8')
      const sections = [...text.matchAll(pattern!)].filter(match => !match[0].includes('已移除'))
      expect(sections.length, `${file} 应有团队分节`).toBeGreaterThan(5)
      expect(sections.reduce((sum, match) => sum + Number(match[1]), 0), `${file} 各分节档位数之和`).toBe(actual)
      expect(text, `${file} 开头的档位数`).toContain(headline!)
    }
  })

  it('功能清单：路由定义行的行号锚点能落到对应路由上', () => {
    // 2026-11-26 实证：清单里的路由行号几乎整体偏位——本仓路由文件 99 处只有 15 处落到该路由的定义上，
    // 上游路由文件偏 5—6 行；这些行号在任何一版已提交文件里都没对过。规则：某行主题是路由路径时，
    // 它引用的路由文件里只要定义了这条路径，同一行引用该文件的行号就必须有一段落到定义上。
    // 上游文件只读 git show 取已提交基线，不读注入后的工作树；本仓文件直接读工作树。
    expect(feature, '功能清单应声明行号基准').toContain('本文引用的 `vendor/` 行号按已提交的基线文件')
    const vendorRouter = 'vendor/hermes-studio/packages/client/src/router/index.ts'
    const fileLines = new Map<string, string[]>()
    const linesOf = (file: string): string[] => {
      if (!fileLines.has(file)) {
        fileLines.set(file, file.startsWith('vendor/')
          ? execFileSync('git', ['show', `HEAD:${file}`], { cwd: root, encoding: 'utf8' }).split('\n')
          : readFileSync(resolve(root, file), 'utf8').split('\n'))
      }
      return fileLines.get(file)!
    }
    const routeFiles = /((?:custom\/client\/[a-z0-9-]+\/(?:routes|index)\.ts|vendor\/hermes-studio\/packages\/client\/src\/router\/index\.ts)):([\d,-]+)/g
    let checked = 0
    for (const line of feature.split('\n')) {
      const subject = [...line.matchAll(/`([^`]+)`/g)].map(match => match[1]).find(token => token.startsWith('/'))
      if (!subject) continue
      // 三种写法都认：annex('路径'…) 一行式、path: '路径'、重定向表的 from:；/app 下的子路由写相对路径。
      // 清单把正则参数缩写成 :section(...)，按左前缀匹配。
      const forms = [subject.split('(')[0]]
      if (subject.startsWith('/app/')) forms.push(subject.slice('/app/'.length).split('(')[0])
      const needle = new RegExp(`(?:annex\\(\\s*|path:\\s*|from:\\s*)'(?:${[...new Set(forms)].map(form => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})${subject.includes('(') ? '\\(' : "'"}`)
      // 按文件分别判断：同一行引用同一个文件可能有多个行号（路径定义、守卫逻辑等），
      // 只要其中一段落到定义上，这个文件的行号就算对。
      const byFile = new Map<string, number[][]>()
      for (const anchor of line.matchAll(routeFiles)) {
        const ranges = byFile.get(anchor[1]) ?? []
        ranges.push(...anchor[2].split(',').map(range => range.split('-').map(Number)))
        byFile.set(anchor[1], ranges)
      }
      for (const [file, ranges] of byFile) {
        const defined = linesOf(file).map((text, at) => (needle.test(text) ? at + 1 : 0)).filter(Boolean)
        // 该文件里没有这条路径的定义时不判（例如清单只是提到一个已退役的路径）
        if (defined.length === 0) continue
        const hit = ranges.some(([from, to]) => defined.some(at => at >= from && at <= (to ?? from)))
        expect(hit, `「${subject}」引用 ${file}:${ranges.map(range => range.join('-')).join('、')}，但这条路由定义在第 ${defined.join('、')} 行`).toBe(true)
        checked += 1
      }
    }
    expect(checked, '应当至少检查到一百处路由行号').toBeGreaterThan(100)
  })

  it('培训手册「AI 集群怎样干活，人怎样跟它协作」章十个小节齐全', () => {
    // 2026-11-28 集群设计对齐批：六支团队都靠这一章了解 AI 集群的规矩（§1.1 主读表把它指给所有团队）。
    // 小节被删、改名或并章时这里当场变红。
    const manual = readFileSync(resolve(root, 'docs/manuals/aistudio-training-and-user-guide.md'), 'utf8')
    const start = manual.search(/^## \d+\. AI 集群怎样干活，人怎样跟它协作$/m)
    expect(start, '手册缺「AI 集群怎样干活，人怎样跟它协作」章').toBeGreaterThan(-1)
    const chapter = manual.slice(start, manual.indexOf('\n## ', start + 1))
    const titles = [...chapter.matchAll(/^### \d+\.\d+ (.+)$/gm)].map(match => match[1].trim())
    expect(titles).toEqual([
      '集群的编制与五岗接力',
      '唯一调度入口与三级路由',
      '建卡必须带板名、跨板不互派',
      'AI 只看得到白名单里的手册',
      '卡死与阻塞时系统会自动做什么',
      '完成交接要带哪三样',
      '打回与返修',
      '两套评审的适用边界',
      '定级与变更三分法',
      '主动性治理的边界',
    ])
    // 这一章不转抄集群设计正本的规模数字（那些数字只在安装树上成立），档位名册指向名册文件
    expect(chapter).toContain('team/shared/profiles.yaml')
    expect(/(?<![\d.])921(?![\d.])/.test(chapter), '这一章不应出现技能总数 921').toBe(false)
  })

  it('运维参考「集群的自动动作与不可手改的文件」章五小节齐全，每节都指到本仓文件', () => {
    // 2026-11-28 实证：看门狗、不可手改、备份恢复、安全升级、退役档案五类内容此前在运维参考里一个字都没有，
    // 而定时任务登记与脚本都在仓里。仓内只有转发脚本的部分，章内必须写明「未在仓内核实」，不许写成已核实。
    const operations = readFileSync(resolve(root, 'docs/manuals/aistudio-operations-reference.md'), 'utf8')
    const start = operations.search(/^## \d+\. 集群的自动动作与不可手改的文件$/m)
    expect(start, '运维参考缺「集群的自动动作与不可手改的文件」章').toBeGreaterThan(-1)
    const chapter = operations.slice(start, operations.indexOf('\n## ', start + 1))
    const sections = [...chapter.matchAll(/^### \d+\.(\d+) (.+)$/gm)]
    expect(sections.map(match => match[2].trim())).toEqual([
      '看门狗会自动做什么',
      '哪些文件由脚本生成、改了会被覆盖',
      '升级必须走安全脚本',
      '备份与恢复的入口',
      '删除定时任务前先存退役档案',
    ])
    for (const keyword of ['看门狗', '不可手改', '备份', '恢复', '退役档案', '安全脚本']) {
      expect(chapter.includes(keyword), `运维参考新章缺关键词「${keyword}」`).toBe(true)
    }
    // 每个小节都至少指到一个仓内真实存在的 team/ 路径（不写行号，路径必须在）
    for (const [, n] of sections) {
      const from = chapter.indexOf(`### 16.${n} `)
      const body = chapter.slice(from, chapter.indexOf('\n### ', from + 1) === -1 ? chapter.length : chapter.indexOf('\n### ', from + 1))
      const paths = [...body.matchAll(/`(team\/[\w./-]+\.(?:sh|py|json|md|yaml|patch))`/g)].map(match => match[1])
      expect(paths.length, `运维参考 16.${n} 没有指向仓内文件`).toBeGreaterThan(0)
      for (const path of paths) expect(existsSync(resolve(root, path)), `运维参考 16.${n} 指向的 ${path} 不存在`).toBe(true)
    }
    // 指向集群设计正本的入口在，且链接指得到文件
    expect(chapter).toContain('team/profiles/orchestrator/references/design-doc/hermes-complete-design-doc.md')
    for (const reference of ['matrix-conventions.md', 'notification-format.md', 'board-keywords.md', 'topic-tags.md', 'routing-examples.md', 'workspace-packaging.md', 'implementation-examples.md']) {
      expect(chapter.includes(`team/profiles/orchestrator/references/${reference}`), `运维参考新章缺操作类参考 ${reference} 的入口`).toBe(true)
    }
  })

  it('设计正本声明了与集群设计正本的分工，且不转抄它的规模数字', () => {
    const design = readFileSync(resolve(root, 'docs/DESIGN.md'), 'utf8')
    const reference = 'team/profiles/orchestrator/references/design-doc/hermes-complete-design-doc.md'
    expect(statSync(resolve(root, reference)).size, '集群设计正本应存在且有分量').toBeGreaterThan(100_000)
    // 路径在 3.9 节还会出现一次，这里只认 1.1 节里的分工声明
    const section = design.slice(design.indexOf('### 1.1 系统定义'), design.indexOf('### 1.2 服务对象'))
    expect(section.length, '设计正本缺 1.1 节').toBeGreaterThan(0)
    expect(section, '设计正本 1.1 节应写明两份正本的分工').toContain('两份正本的分工')
    expect(section, '设计正本 1.1 节应给出集群设计正本的路径').toContain(reference)
    // 集群设计正本的规模数字以它自己的安装树复核命令为准；本仓镜像与安装树的数量不同（2026-11-28 核实），转抄即写错
    for (const banned of [/(?<![\d.])921(?![\d.])/, /(?<![\d.])83(?![\d.])\s*(本|个)?\s*脚本/, /(?<![\d.])99(?![\d.])\s*条?\s*规则/]) {
      expect(banned.test(design), `设计正本不应转抄集群规模数字：${banned}`).toBe(false)
    }
  })

  it('文档入口都链接到集群设计正本，且链接指得到文件', () => {
    for (const file of ['docs/README.md', 'docs/USAGE.md', 'docs/manuals/aistudio-design-document-guide.md']) {
      const text = readFileSync(resolve(root, file), 'utf8')
      const links = [...text.matchAll(/\]\(([^)\s]+hermes-complete-design-doc\.md)\)/g)].map(match => match[1])
      expect(links.length, `${file} 应有指向集群设计正本的链接`).toBeGreaterThan(0)
      for (const link of links) {
        expect(existsSync(resolve(dirname(resolve(root, file)), link.split('#')[0]!)), `${file} 的链接 ${link} 指不到文件`).toBe(true)
      }
    }
  })

  it('Windows 两份安装说明：档位数等于 team/profiles 的实际档位目录数', () => {
    // 2026-11-28 实证：两份说明停在 30/36 个档位、aiteam 6 个；同类问题此前只给两份团队说明加了检查，漏了这两份。
    const dirs = readdirSync(resolve(root, 'team/profiles'), { withFileTypes: true }).filter(entry => entry.isDirectory())
    const actual = dirs.filter(entry => entry.name !== '_shared').length
    const ofTeam = (prefix: string) => dirs.filter(entry => entry.name.startsWith(prefix)).length
    expect(actual).toBeGreaterThan(10)
    const install = readFileSync(resolve(root, 'team/WINDOWS-INSTALL.md'), 'utf8')
    expect(install).toContain(`本仓 ${actual} profiles / 8 teams`)
    expect(install).toContain(`All ${actual} Profiles`)
    // 名册表各行档位数之和（已移除的团队不计）
    const rows = [...install.matchAll(/^\| \*\*([\w-]+)\*\* \((\d+)[^)]*\) \|/gm)]
    expect(rows.length, 'WINDOWS-INSTALL 应有名册表').toBeGreaterThan(5)
    expect(rows.reduce((sum, row) => sum + Number(row[2]), 0), 'WINDOWS-INSTALL 名册表各团队档位数之和').toBe(actual)
    for (const team of ['aiteam', 'pay', 'data']) {
      expect(Number(rows.find(row => row[1] === team)?.[2]), `WINDOWS-INSTALL 名册表 ${team} 行的档位数`).toBe(ofTeam(`${team}-`))
    }
    const offline = readFileSync(resolve(root, 'team/WINDOWS-OFFLINE-INSTALL.md'), 'utf8')
    const current = [...offline.matchAll(/本仓当前 (\d+)/g)].map(match => Number(match[1]))
    expect(current, 'WINDOWS-OFFLINE-INSTALL 的「本仓当前 N」处数').toHaveLength(2)
    for (const n of current) expect(n, 'WINDOWS-OFFLINE-INSTALL 的本仓档位数').toBe(actual)
  })

  it('工具参考：npm 包数与 Python、Node 版本要求跟得上事实来源', () => {
    // 2026-11-28 实证：工具参考写 Python 3.12、31 个 npm 包；事实来源是 package-all.json 与 Windows 排查文档。
    const tools = readFileSync(resolve(root, 'team/TOOLS-REFERENCE.md'), 'utf8')
    const deps = Object.keys(JSON.parse(readFileSync(resolve(root, 'team/package-all.json'), 'utf8')).dependencies)
    expect(deps.length).toBeGreaterThan(30)
    expect(tools).toContain(`\n${deps.length} Node.js packages including:`)
    const setup = readFileSync(resolve(root, 'docs/windows-x64-setup.md'), 'utf8')
    const python = /\| Python \| [^|\n]*需 (\d+\.\d+) \|/.exec(setup)?.[1]
    const node = Number(/\| Node\.js \| ≥ (\d+)/.exec(setup)?.[1])
    expect(python, 'Windows 排查文档应写明 Python 版本要求').toBeTruthy()
    expect(node, 'Windows 排查文档应写明 Node 下限').toBeGreaterThan(0)
    expect(tools).toContain(`winget install Python.Python.${python}`)
    expect(tools).toContain(`choco install python${python!.replace('.', '')}`)
    expect(tools).toContain(`JavaScript runtime（不低于 ${node}）`)
  })

  it('并发看门狗：文件头、L0 常量、配置模板与共享段的 L0 值一致', () => {
    // 2026-11-28 实证：文件头写 12/4、常量写 8/3、配置模板写 8/5，三个说法并存，而宿主上实际生效的是 8/5。
    // 基准值取自调度入口档位的配置模板；其余四处都必须等于它。
    const capsOf = (text: string): [number, number] | null => {
      const total = /^\s*max_in_progress:\s*(\d+)\s*$/m.exec(text)?.[1]
      const perProfile = /^\s*max_in_progress_per_profile:\s*(\d+)\s*$/m.exec(text)?.[1]
      return total && perProfile ? [Number(total), Number(perProfile)] : null
    }
    const orchestratorTemplate = readFileSync(resolve(root, 'team/profiles/orchestrator/config.yaml'), 'utf8')
    const baseline = capsOf(orchestratorTemplate)
    expect(baseline, '调度入口档位的配置模板缺并发上限两键').not.toBeNull()
    for (const file of ['team/config.yaml', 'team/shared/profiles.yaml']) {
      expect(capsOf(readFileSync(resolve(root, file), 'utf8')), `${file} 的并发上限与调度入口配置模板不一致`).toEqual(baseline)
    }
    const script = readFileSync(resolve(root, 'team/profiles/orchestrator/scripts/evo_concurrency_watchdog.py'), 'utf8')
    const header = /L0 NORMAL\s+(\d+)\/(\d+)/.exec(script)
    const constant = /"L0":\s*\{\s*"max_in_progress":\s*(\d+),\s*"per_profile":\s*(\d+)\s*\}/.exec(script)
    expect(header, '看门狗文件头缺 L0 行').not.toBeNull()
    expect(constant, '看门狗缺 L0 常量').not.toBeNull()
    expect([Number(header![1]), Number(header![2])], '看门狗文件头的 L0 与配置模板不一致').toEqual(baseline)
    expect([Number(constant![1]), Number(constant![2])], '看门狗 L0 常量与配置模板不一致').toEqual(baseline)
  })

  it('团队共享说明：档位、领域、范式、责任登记的数量等于登记表实数', () => {
    // 2026-11-28 实证：说明写「本仓 30 个 profile」「9 个域」「覆盖 12/30」，登记表实数早已不同。
    const readme = readFileSync(resolve(root, 'team/shared/README.md'), 'utf8')
    const profilesYaml = readFileSync(resolve(root, 'team/shared/profiles.yaml'), 'utf8').split('\n')
    const profilesBlock = profilesYaml.slice(0, profilesYaml.findIndex(line => /^shared_config:/.test(line))).join('\n')
    const entries = [...profilesBlock.matchAll(/^ {2}([A-Za-z0-9_-]+):\s*$/gm)].map(match => match[1])
    expect(entries.length, 'profiles.yaml 的 profiles 块解析不出条目').toBeGreaterThan(10)
    const active = readdirSync(resolve(root, 'team/profiles'), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && entry.name !== '_shared').map(entry => entry.name)
    for (const name of active) expect(entries, `现役档位 ${name} 不在 profiles.yaml 里`).toContain(name)
    const domains = [...readFileSync(resolve(root, 'team/shared/domain-registry.yaml'), 'utf8').matchAll(/^- domain:/gm)].length
    const paradigms = [...readFileSync(resolve(root, 'team/shared/paradigm-map.yaml'), 'utf8').matchAll(/^ {2}[A-Za-z0-9_-]+:\s*(?:base|domain|governance)\b/gm)].length
    const owners = [...readFileSync(resolve(root, 'team/shared/owner-registry.yaml'), 'utf8').matchAll(/^- profile:/gm)].length
    expect(domains).toBeGreaterThan(5)
    expect(paradigms).toBeGreaterThan(5)
    expect(owners).toBeGreaterThan(5)
    expect(readme).toContain(`现列 ${entries.length} 个档位条目`)
    expect(readme).toContain(`其中 ${active.length} 个在本仓有目录`)
    expect(readme).toContain(`另 ${entries.length - active.length} 个只在宿主上`)
    expect(readme).toContain(`${domains} 个域 → 看板`)
    expect(readme).toContain(`断言 ${domains} 板`)
    expect(readme).toContain(`${paradigms} 个 profile 的三范式归属`)
    expect(readme).toContain(`当前覆盖 ${owners} 个 profile`)
  })

  it('被证据推翻的说法不再出现在参照文档、设计正本与培训手册里', () => {
    // 2026-11-28 逐条核实的结论（规格 2026-11-28-rulings-followup-cluster-doc）。这些说法各自有核实来源：
    // 建卡层跨域检查已不存在；名册读不出来时派单器一张卡也不派；完成时没有「自动加未验证标记」这一步；
    // 看板默认工作流另有 scheduled 与 blocked；机制域是七个加一条横切约束；现行规模是 26 个 worker、27 个档位。
    const reference = readFileSync(resolve(root, 'team/profiles/orchestrator/references/design-doc/hermes-complete-design-doc.md'), 'utf8')
    const design = readFileSync(resolve(root, 'docs/DESIGN.md'), 'utf8')
    const manual = readFileSync(resolve(root, 'docs/manuals/aistudio-training-and-user-guide.md'), 'utf8')
    const clusterChapter = manual.slice(manual.search(/^## \d+\. AI 集群怎样干活，人怎样跟它协作$/m), manual.indexOf('\n## ', manual.search(/^## \d+\. AI 集群怎样干活，人怎样跟它协作$/m) + 1))
    for (const banned of [
      '建卡层拒绝跨域建卡', '建卡层——直接建越域的卡会被系统报错拒绝', '这道检查由安装目录里的一份补丁提供',
      '降级为不隔离而不是停摆', '[UNVERIFIED]', 'evidence_strength=unobserved',
      '29 worker', '八个机制域 = ', 'L0 正常 12/4', '状态机 triage→todo→ready→running→review→done',
      '白名单含 meta_watchdog 自身', 'API Server 的消息不进任务卡', '过三道闸——相同内容',
    ]) {
      expect(reference.includes(banned), `参照文档又出现「${banned}」`).toBe(false)
      expect(design.includes(banned), `设计正本又出现「${banned}」`).toBe(false)
      expect(clusterChapter.includes(banned), `培训手册集群协作章又出现「${banned}」`).toBe(false)
    }
    // 正面事实：两份文档都写明了现行做法
    expect(design).toContain('建卡层目前没有检查')
    expect(clusterChapter).toContain('这项检查现在已不存在')
    expect(reference).toContain('名册存在但读不出来时，这张板一张卡也不派')
  })

  it('谷歌 SIM 与 GUARD 吸收批与宿主修复回植批在手册与设计正本里各有说法，被推翻的说法不再出现', () => {
    // 2026-11-30 实证：谷歌 SIM 与 GUARD 吸收批（合并 48993ca95）只改了 docs/DESIGN.md，三份使用者文档零覆盖；
    // 宿主修复回植批（补丁 823 至 826）只在设计正本里写了 823；培训手册 2.6 节还写着交接归一「本仓构建里还没有」。
    const read = (file: string) => readFileSync(resolve(root, file), 'utf8')
    const feature = read('docs/manuals/aistudio-feature-inventory.md')
    const manual = read('docs/manuals/aistudio-training-and-user-guide.md')
    const usage = read('docs/USAGE.md')
    const operations = read('docs/manuals/aistudio-operations-reference.md')
    const design = read('docs/DESIGN.md')
    const ledger = read('docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md')
    const userDocs: Array<[string, string]> = [['功能清单', feature], ['培训手册', manual], ['使用指南', usage]]
    // 界面原话以文案字典为准：字典里的标签，三份使用者文档写的必须是同一个写法
    const messages = read('custom/client/governance/improve-i18n.ts')
    for (const label of ['评测前预测（可选）', '预测核对', '没预计到却修好', '评估来源']) {
      expect(messages.includes("'" + label + "'"), '改进实验文案字典缺「' + label + '」').toBe(true)
      for (const [name, text] of userDocs) expect(text.includes(label), name + '没有界面原话「' + label + '」').toBe(true)
    }
    for (const needle of ['平均提升', '新伤害']) {
      for (const [name, text] of userDocs) expect(text.includes(needle), name + '没有逐题读数「' + needle + '」').toBe(true)
    }
    // 审阅结论那一行的写法取自服务端拼接语句
    for (const text of [feature, manual]) expect(text).toContain('逐题对比 N 题（只看首样本）：修好 X 题，弄坏 Y 题；平均提升')
    // 被补丁 823 推翻的说法（规格 2026-11-29-host-hotfix-port-v0235）
    expect(manual.includes('本仓构建里还没有'), '培训手册又出现「本仓构建里还没有」').toBe(false)
    expect(manual).toContain('handoff_autofilled')
    expect(manual).toContain('按引用登记为附件')
    expect(manual).toContain('approvals/human-gate.json')
    // 运行快照机制（规格 2026-11-29-host-closeout-v0235）：只部署再重启，网关仍是旧代码
    for (const [name, text] of [['培训手册', manual], ['运维参考', operations], ['设计正本', design]] as Array<[string, string]>) {
      expect(text.includes('环境快照'), name + '没有写运行快照机制').toBe(true)
    }
    expect(operations).toContain('lsof -a -p <网关的 python 进程 PID> -Fn | grep environments/')
    // 设计正本与设计总账：824 至 826 三处行为
    for (const needle of ['approvals/human-gate.json', 'waiting_decisions', '按引用登记为附件', '循环看门狗']) {
      expect(design.includes(needle), '设计正本缺「' + needle + '」').toBe(true)
    }
    expect(ledger).toContain('| 派单器卡死告警 |')
    expect(ledger).toContain('| 网关循环看门狗 |')
  })

  it('文档里的看门狗与派单器阈值等于运行时模板里的常量', () => {
    // 2026-11-30 实证：补丁 826 把看门狗高负载容忍改由补丁承载，阈值在运行时模板里；文档里的数字必须跟着常量走。
    const read = (file: string) => readFileSync(resolve(root, file), 'utf8')
    const watchdog = read('runtime/gateway/shutdown_watchdog.py')
    const constant = (name: string): number => {
      const match = new RegExp('^' + name + ' = ([0-9.]+)$', 'm').exec(watchdog)
      expect(match, '看门狗模板缺常量 ' + name).not.toBeNull()
      return Number(match![1])
    }
    const interval = constant('DEFAULT_LOOP_WATCHDOG_INTERVAL_S')
    const strikes = constant('DEFAULT_LOOP_WATCHDOG_MAX_STRIKES')
    const factor = constant('DEFAULT_LOOP_WATCHDOG_HOSTILE_LOAD_FACTOR')
    const deferrals = constant('DEFAULT_LOOP_WATCHDOG_HOSTILE_LOAD_DEFERRALS')
    const ticks = Number(/DISPATCHER_STALL_ALARM_TICKS", "(\d+)"/.exec(read('runtime/gateway/kanban_watchers_dispatcher.py'))?.[1])
    expect(ticks, '派单器模板缺卡死告警阈值的缺省值').toBeGreaterThan(0)
    const ledger = read('docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md')
    expect(ledger).toContain('| 网关循环看门狗 | ' + interval + ' 秒一探；连续 ' + strikes + ' 次；高负载延后至多 ' + deferrals + ' 次 |')
    expect(ledger).toContain('| 派单器卡死告警 | 连续 ' + ticks + ' 拍 |')
    expect(ledger).toContain('CPU 核数的 ' + factor.toFixed(1) + ' 倍判高负载')
    expect(ledger).toContain('（默认 ' + factor.toFixed(1) + '，0 关闭）与 `gateway.loop_watchdog_hostile_load_deferrals`（默认 ' + deferrals + '）')
    const operations = read('docs/manuals/aistudio-operations-reference.md')
    expect(operations).toContain('每 ' + interval + ' 秒探测一次网关的事件循环，连续 ' + strikes + ' 次没回应')
    expect(operations).toContain('不低于 CPU 核数的 ' + factor + ' 倍时判为高负载')
    expect(operations).toContain('最多延后 ' + deferrals + ' 次')
    expect(operations).toContain('（倍数，默认 ' + factor.toFixed(1) + '，填 0 关闭）与 `loop_watchdog_hostile_load_deferrals`（默认 ' + deferrals + '）')
    expect(read('docs/manuals/aistudio-training-and-user-guide.md')).toContain('连续 ' + ticks + ' 拍一张卡也没派出去')
  })

  it('功能清单改进实验行的行号锚点落在对应的界面标记上', () => {
    // 2026-11-30 实证：谷歌 SIM 与 GUARD 吸收批改了改进实验面板，这一行的 5 个锚点偏了 2 到 10 行，没有任何检查发现。
    // 把锚点钉在只在该行出现的界面标记上：面板源码一变，这里就指出哪个锚点不再落在标记上。
    const feature = readFileSync(resolve(root, 'docs/manuals/aistudio-feature-inventory.md'), 'utf8')
    const anchor = /`custom\/client\/ia2\/views\/gov\/HarnessImprovePanel\.vue:([^`]+)`/.exec(feature)
    expect(anchor, '功能清单缺改进实验面板的行号锚点').not.toBeNull()
    const lines = readFileSync(resolve(root, 'custom/client/ia2/views/gov/HarnessImprovePanel.vue'), 'utf8').split('\n')
    const markers: Record<string, string> = {
      270: 'hi-proposal-prediction', 316: 'hi-flips', 317: 'hi-clusters', 318: 'hi-prediction',
      367: 'reviewConfidenceLabel', 369: 'hi-review-confidence', 448: 'hi-prediction-form', 450: 'hi-prediction-ids',
      469: 'rejectCause', 547: 'rollbackCause', 690: 'rollbackCause', 805: 'hi-exp-evaluator',
    }
    const cited = new Set(anchor![1]!.split(',').flatMap((part) => {
      const [lo, hi] = part.split('-').map(Number)
      return Array.from({ length: (hi ?? lo) - lo + 1 }, (_, index) => String(lo + index))
    }))
    for (const [line, marker] of Object.entries(markers)) {
      expect(cited.has(line), '功能清单改进实验行没有引用第 ' + line + ' 行').toBe(true)
      expect(lines[Number(line) - 1]?.includes(marker), '改进实验面板第 ' + line + ' 行里没有「' + marker + '」，功能清单的锚点偏了').toBe(true)
    }
    // 同日第二次实证：主干另一批修复在 service.ts 第 343 行后加了 18 行，同一行引用它的两段行号整体后移。
    const serviceAnchor = /`custom\/server\/harness\/workbench\/service\.ts:([^`]+)`/.exec(feature)
    expect(serviceAnchor, '功能清单缺改进实验服务端的行号锚点').not.toBeNull()
    const serviceLines = readFileSync(resolve(root, 'custom/server/harness/workbench/service.ts'), 'utf8').split('\n')
    const serviceMarkers: Record<string, string> = {
      352: 'if (p.prediction)', 632: 'diagnosedProbes', 641: '触发前置条件', 751: '只把真比过的项目说成相同',
    }
    const serviceCited = new Set(serviceAnchor![1]!.split(',').flatMap((part) => {
      const [lo, hi] = part.split('-').map(Number)
      return Array.from({ length: (hi ?? lo) - lo + 1 }, (_, index) => String(lo + index))
    }))
    for (const [line, marker] of Object.entries(serviceMarkers)) {
      expect(serviceCited.has(line), '功能清单改进实验行没有引用 service.ts 第 ' + line + ' 行').toBe(true)
      expect(serviceLines[Number(line) - 1]?.includes(marker), 'service.ts 第 ' + line + ' 行里没有「' + marker + '」，功能清单的锚点偏了').toBe(true)
    }
  })

  // ── 2026-12-04 文档刷新批 ──
  // 实证：12-02 至 12-04 主干合入的几批功能（服务链接、FDE 内部自评、域上下文就绪度、资产复用证据、实时会话台账、
  // 电脑操作现场、循环自检、摩擦提案直达）只有功能清单跟了一部分；几个此前没有检查的数字（研究档案数、回归矩阵
  // 测试面数、推演轮次口径、部署默认去向、派单并发、执法开关默认值）也停在旧值。下面每条都从代码或目录取数再对照文档。
  const readDoc = (file: string) => readFileSync(resolve(root, file), 'utf8')

  it('新功能的界面用词在代码里存在，并写进了对应的手册', () => {
    const docs: Record<string, string> = {
      培训手册: readDoc('docs/manuals/aistudio-training-and-user-guide.md'),
      功能清单: readDoc('docs/manuals/aistudio-feature-inventory.md'),
      运维参考: readDoc('docs/manuals/aistudio-operations-reference.md'),
    }
    const rows: Array<[string, string, string]> = [
      ['custom/client/kanban/components/OutcomeServiceLinksSection.vue', '跨团队服务链接', '培训手册、功能清单、运维参考'],
      ['custom/client/kanban/components/OutcomeServiceLinksSection.vue', '以我的身份签署专业复核', '培训手册'],
      ['custom/client/kanban/components/OutcomeSection.vue', '签署已过期', '培训手册、功能清单'],
      ['custom/client/governance/components/DomainReadinessSection.vue', '域上下文就绪度', '培训手册、功能清单、运维参考'],
      ['custom/client/governance/components/CapabilitySupplySection.vue', '资产复用证据', '培训手册、功能清单、运维参考'],
      ['custom/client/governance/components/LiveSessionsSection.vue', '实时会话台账', '培训手册、功能清单、运维参考'],
      ['custom/client/ide/i18n.ts', '电脑操作现场', '培训手册、功能清单'],
      ['custom/client/ide/i18n.ts', '人工接管中', '培训手册、功能清单'],
      ['custom/client/ide/components/SessionEffectsSection.vue', '效果摘要', '培训手册、功能清单'],
      ['patches/473-client-locales-rebaseline.patch', '至少配置一种自检或独立评审', '培训手册、功能清单'],
      ['custom/client/governance/improve-i18n.ts', '已定位摩擦改进提案', '培训手册、功能清单'],
    ]
    for (const [file, phrase, where] of rows) {
      expect(readDoc(file).includes(phrase), `${file} 里没有「${phrase}」，这张表的代码出处过期了`).toBe(true)
      for (const name of where.split('、')) {
        expect(docs[name]!.includes(phrase), `${name}没有写到「${phrase}」`).toBe(true)
      }
    }
  })

  it('研究档案数、分组与编号跨度等于目录实数', () => {
    // 实证：研究档案从 106 篇长到 109 篇（R150–R153），研发指南与完整培训稿仍写 106 与 51/26。
    const files = readdirSync(resolve(root, 'skills/swarm-yuan/docs/research')).filter(file => file.endsWith('.md'))
    // 分组规则取自研发指南自己的说明：刷新档含 ponytail 与 upstream-changelog；其余按文件名关键词
    const groupOf = (file: string): string => {
      if (file.endsWith('-runtime-refresh.md') || /ponytail/.test(file) || file === 'upstream-changelog.md') return '运行时刷新与整合轮'
      if (/regression|jvm/.test(file)) return '真实项目回归'
      if (/drill/.test(file)) return '换栈演练'
      if (/absorption|capability-map/.test(file)) return '方法论吸收与台账'
      if (/audit|hardening|standards/.test(file)) return '审计与安全加固'
      return '基础设计与外部调研'
    }
    const groups = new Map<string, number>()
    for (const file of files) groups.set(groupOf(file), (groups.get(groupOf(file)) ?? 0) + 1)
    expect(files.length, '研究档案目录异常').toBeGreaterThan(100)
    const maxRound = Math.max(...files.map(file => Number(/^R(\d+)-/.exec(file)?.[1] ?? 0)))
    expect(maxRound, '研究档案里没有 R 编号档').toBeGreaterThan(150)
    const guide = readDoc('docs/manuals/aistudio-swarm-yuan-developer-guide.md')
    const real = [...groups].map(([label, count]) => `${label} ${count}`).join('、')
    // 失败提示写全「目录实数」，是因为发版分支会带来新的研究档案，合并的人要当场知道该把哪几句改成什么。
    expect(guide, `研发指南开头要写「现有 ${files.length} 篇研究档案」（目录 skills/swarm-yuan/docs/research 的实数）`).toContain(`现有 ${files.length} 篇研究档案`)
    expect(guide, `研发指南要写编号跨度「R1–R${maxRound}」`).toContain(`R1–R${maxRound}`)
    expect(guide, `研发指南要写「各组合计 ${files.length}」`).toContain(`各组合计 ${files.length}`)
    const table = guide.slice(guide.indexOf('### 研究与案例档案（生成器侧）'), guide.indexOf('\n## ', guide.indexOf('### 研究与案例档案（生成器侧）')))
    const rows = [...table.matchAll(/^\| ([^|]+) \| [^|]+ \| (\d+) \|$/gm)]
    expect(rows.length, '研发指南的研究档案分组表应有六个主题').toBe(6)
    for (const [, label, count] of rows) {
      expect(Number(count), `研发指南分组表「${label!.trim()}」的篇数与目录不符；目录实数：${real}`).toBe(groups.get(label!.trim()))
    }
    const refreshOnly = files.filter(file => file.endsWith('-runtime-refresh.md')).length
    expect(guide, `研发指南要写「其中 ${refreshOnly} 份文件名以 \`-runtime-refresh.md\` 结尾」`).toContain(`其中 ${refreshOnly} 份文件名以 \`-runtime-refresh.md\` 结尾`)
    const complete = readDoc('docs/manuals/aistudio-complete-training-manual.html')
    const short = { '运行时刷新与整合轮': '运行时刷新', '基础设计与外部调研': '基础设计', '真实项目回归': '真实回归', '方法论吸收与台账': '方法论吸收', '审计与安全加固': '审计', '换栈演练': '换栈' } as Record<string, string>
    const breakdown = Object.keys(short).map(label => `${short[label]} ${groups.get(label)}`).join('、')
    expect(complete, `完整培训稿附录表「研究档案」一行要写「研究档案 ${files.length}」与「${breakdown}；」`).toContain(`<b>研究档案 ${files.length}</b></td><td>${breakdown}；`)
  })

  it('回归矩阵的测试面数等于矩阵文件登记的实数', () => {
    // 实证：矩阵新增测试面时文档里的「合并前 16 个、全量 25 个」没有任何检查对照。
    const axes = (JSON.parse(readDoc('config/regression-matrix.json')) as { axes: Array<{ scopes: string[]; prepush?: string }> }).axes
    const inScope = (scope: string) => axes.filter(axis => axis.scopes.includes(scope)).length
    const prepush = axes.filter(axis => axis.scopes.includes('prepush'))
    const byPaths = prepush.filter(axis => axis.prepush === 'paths').length
    expect(inScope('full')).toBe(axes.length)
    expect(byPaths, '推送前按路径触发的测试面数异常').toBeGreaterThan(0)
    const manual = readDoc('docs/manuals/aistudio-training-and-user-guide.md')
    expect(manual).toContain(`| 推送前 | 推送时钩子自动执行 | ${prepush.length} | 每次推送；其中 ${byPaths} 个面只在改动命中其路径时才跑 |`)
    expect(manual).toContain(`| 合并前 | \`npm run regress -- --scope merge\` | ${inScope('merge')} |`)
    expect(manual).toContain(`| 全量 | \`npm run regress -- --scope full\` | ${inScope('full')} |`)
    for (const [file, template] of [
      ['docs/USAGE.md', '`npm run regress -- --scope merge`（N 个测试面），发版前跑 `npm run regress -- --scope full`（M 个测试面）'],
      ['docs/manuals/aistudio-technical-whitepaper.md', '| 合并前回归 | `npm run regress -- --scope merge` | 当前回归矩阵登记的 N 个测试面 |'],
    ] as const) {
      expect(readDoc(file), `${file} 的测试面数与矩阵不符`).toContain(template.replace('N', String(inScope('merge'))).replace('M', String(inScope('full'))))
    }
    expect(readDoc('docs/manuals/aistudio-technical-whitepaper.md')).toContain(`| 发版前回归 | \`npm run regress -- --scope full\` | 当前回归矩阵登记的 ${inScope('full')} 个测试面 |`)
  })

  it('推演轮次口径：run31 是最新一份完整报告，run32 没有报告也没有复盘规格', () => {
    // 实证：run32 已于 11-28 开跑，到 12-04 没有报告；README、使用指南与交互培训页仍把 run31 称作「最新一轮」。
    for (const file of ['README.md', 'docs/README.md', 'docs/USAGE.md', 'docs/manuals/aistudio-training-and-user-guide.md']) {
      const text = readDoc(file)
      expect(text.includes('最新一轮是 run31'), `${file} 把 run31 称作最新一轮`).toBe(false)
      expect(text.includes('最新一轮 run31'), `${file} 把 run31 称作最新一轮`).toBe(false)
      expect(text.includes('run32'), `${file} 没有交代 run32 的状态`).toBe(true)
    }
    const { SCENES } = courseData()
    const summary = SCENES.find(scene => scene.id === 'project-run28-case')!.summary
    expect(summary).toContain('run28 是证据链教学的主案例，不是最新一轮')
    expect(summary).toContain('最新一份完整报告来自 run31')
    expect(summary).toContain('run32 已开跑但到 2026-12-04 没有报告')
    const manual = readDoc('docs/manuals/aistudio-training-and-user-guide.md')
    expect(manual).toContain('**最新一份完整报告来自 run31，它不是六闸全过的一轮。**')
    const row = /^\| run32 \|.*$/m.exec(manual)
    expect(row, '培训手册 16.1 的轮次表缺 run32 一行').not.toBeNull()
    expect(row![0]).toContain('没有最终报告')
    // 「没有复盘规格」对得上规格目录：run31 有复盘规格，run32 只有计划同步与挂账规格
    const specs = readdirSync(resolve(root, 'docs/superpowers/specs'))
    expect(specs.filter(file => /run31/.test(file) && /retrospective/.test(file)).length, 'run31 应有复盘规格').toBeGreaterThan(0)
    expect(specs.filter(file => /run32/.test(file) && /retrospective/.test(file)), 'run32 已有复盘规格，文档要改').toEqual([])
  })

  it('运行时部署的默认去向在仓规、入口与两份手册里说法一致，并与部署脚本的开关名对得上', () => {
    // 实证：1dcd277d3 起部署脚本默认只写检出内影子目录，宿主走「导出补丁＋登记脚本」；仓规第 10 条与三份文档仍写旧通道。
    const script = readDoc('scripts/deploy-agent-runtime.mjs')
    for (const token of ['--export-host-patch', 'RUNTIME_DEPLOY_ALLOW_HOST_WRITE', 'RUNTIME_DEPLOY_ALLOW_WORKTREE', '.runtime-deploy-shadow']) {
      expect(script.includes(token), `部署脚本里没有 ${token}，文档引用的开关名过期了`).toBe(true)
    }
    const rules = readDoc('AGENTS.md')
    expect(rules).toContain('--export-host-patch --write')
    expect(rules).toContain('RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1')
    expect(rules).toContain('~/.hermes/patches/apply-source-patches.sh')
    expect(readDoc('README.md')).toContain('.runtime-deploy-shadow/')
    for (const file of ['docs/manuals/aistudio-training-and-user-guide.md', 'docs/manuals/aistudio-operations-reference.md']) {
      const text = readDoc(file)
      expect(text, `${file} 缺导出补丁通道`).toContain('--export-host-patch --write')
      expect(text, `${file} 缺宿主登记脚本`).toContain('apply-source-patches.sh')
      expect(text, `${file} 缺影子目录说明`).toContain('.runtime-deploy-shadow/')
    }
    // 应急直写必须是「放行变量」与 --apply 成对出现，并写明 linked worktree 要再加一个变量；
    // 2026-12-06 起宿主是认证镜像宿主：运维参考要写明对认证宿主 --apply 一律拒绝，放行变量绕不过
    expect(readDoc('docs/manuals/aistudio-training-and-user-guide.md')).toContain('要设 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1` 并加 `--apply`')
    const operations = readDoc('docs/manuals/aistudio-operations-reference.md')
    expect(operations, '运维参考要写明认证镜像宿主拒直写：对认证宿主 --apply 一律拒绝').toContain('宿主是认证镜像宿主时，部署脚本对它的 `--apply` 一律拒绝')
    expect(operations).toContain('node scripts/deploy-agent-runtime.mjs --export-host-patch --write\nbash ~/.hermes/patches/apply-source-patches.sh')
  })

  it('运维参考的环境变量行在代码里确有读取，执法开关与派单并发的口径等于代码与配置模板', () => {
    // 实证：执法开关自 11-05 起默认开（f25747fb6），单 profile 并发自 11-28 起是 5（9da75795f），两份手册仍写默认关与 3。
    const operations = readDoc('docs/manuals/aistudio-operations-reference.md')
    const manual = readDoc('docs/manuals/aistudio-training-and-user-guide.md')
    const rows: Array<[string, string]> = [
      ['HERMES_TOOL_ENFORCE', 'custom/server/toolpipeline/enforce-gate.ts'],
      ['HERMES_TOOL_ENFORCE_STRICT', 'custom/server/toolpipeline/enforce-gate.ts'],
      ['HERMES_KANBAN_HOME', 'custom/server/lib/paths.ts'],
      ['OUTCOME_WORKBENCH', 'custom/server/outcome/outcome-controller.ts'],
      ['FDE_SELF_ASSESSMENT', 'custom/server/harness/harness-controller.ts'],
      ['DOMAIN_REGISTRY_PATH', 'custom/server/domain-readiness/domain-readiness.ts'],
      ['AISTUDIO_LOCAL_OPERATOR', 'custom/server/approval-inbox/human-gate.ts'],
      ['IDE_CUA_POLICY_FILE', 'custom/server/cua/policy.ts'],
      ['RUNTIME_DEPLOY_ALLOW_HOST_WRITE', 'scripts/deploy-agent-runtime.mjs'],
      ['RUNTIME_DEPLOY_ALLOW_WORKTREE', 'scripts/deploy-agent-runtime.mjs'],
    ]
    for (const [name, file] of rows) {
      expect(readDoc(file).includes(name), `${file} 不读 ${name}，运维参考这一行的出处过期了`).toBe(true)
      expect(new RegExp(`^\\| [^|]*\`${name}\`[^|]* \\|`, 'm').test(operations), `运维参考第 6 节缺 ${name} 一行`).toBe(true)
    }
    // 执法门只在环境变量显式为字符串 0 时关闭，所以文档必须写「默认开」
    expect(readDoc('custom/server/toolpipeline/enforce-gate.ts')).toMatch(/env\.HERMES_TOOL_ENFORCE !== '0'/)
    expect(operations).toContain('| `HERMES_TOOL_ENFORCE` | 默认开')
    expect(manual).toContain('工具执法默认开：`HERMES_TOOL_ENFORCE` 未设或 `=1` 都执法，`=0` 才关闭')
    // 派单节拍与并发取团队配置模板；根模板与 orchestrator 档模板两个值都要对上
    const value = (file: string, key: string): string => {
      const match = new RegExp(`^  ${key}: (\\d+)$`, 'm').exec(readDoc(file))
      expect(match, `${file} 缺 ${key}`).not.toBeNull()
      return match![1]!
    }
    const [interval, total, perProfile, stale] = ['dispatch_interval_seconds', 'max_in_progress', 'max_in_progress_per_profile', 'dispatch_stale_timeout_seconds'].map(key => value('team/config.yaml', key))
    expect(value('team/profiles/orchestrator/config.yaml', 'max_in_progress_per_profile'), 'orchestrator 档模板的单 profile 并发与根模板不符').toBe(perProfile)
    expect(manual).toContain(`${interval} 秒一拍、总并发 ${total}、单 profile 并发 ${perProfile}、陈超时 ${stale} 秒`)
    expect(operations).toContain(`总并发 ${total}、单 profile 并发 ${perProfile}`)
    expect(operations).toContain(`值是 ${total} 和 ${perProfile}`)
  })

  it('手册里的行号锚点不超出文件范围', () => {
    // 实证：2026-12-04 文档刷新批人工跑过一次越界检查（锚点 910 个，越界 0 个），此前此后都没有检查对照；
    // 上游换血、文件拆分或改名之后，行号一漂读者就顺着锚点找不到代码；文件被删或变短时这里会红。
    // 只查「文件存在、行段在范围内」，不查内容是否对位（对位靠人工核对，见同文件的路由锚点一条）。
    // vendor/ 文件按已提交的基线算，与功能清单、运维参考开头的约定一致；标了「注入态行号」的那一行例外，按工作树算。
    const anchor = /((?:vendor|custom|scripts|patches|registries|config|runtime|skills|team|simharness|zcode-patches|docs)\/[\w./@-]+\.(?:vue|ts|mts|js|mjs|cjs|py|sh|json|patch|md|conf|yaml|yml|txt|sql|html|css|scss|toml|xml)):(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)/g
    const manuals = [
      'AGENTS.md', 'README.md', 'docs/README.md', 'docs/USAGE.md',
      'docs/manuals/aistudio-feature-inventory.md',
      'docs/manuals/aistudio-operations-reference.md',
      'docs/manuals/aistudio-design-document-guide.md',
      'docs/manuals/aistudio-swarm-yuan-developer-guide.md',
      'docs/manuals/aistudio-training-and-user-guide.md',
      'docs/manuals/aistudio-technical-whitepaper.md',
    ]
    const lineCounts = new Map<string, number>()
    const lineCount = (file: string, committed: boolean): number => {
      const key = `${committed ? '已提交' : '工作树'}:${file}`
      if (!lineCounts.has(key)) {
        let count = -1
        try {
          const text = committed
            ? execFileSync('git', ['show', `HEAD:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
            : readFileSync(resolve(root, file), 'utf8')
          count = text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
        } catch { count = -1 }
        lineCounts.set(key, count)
      }
      return lineCounts.get(key)!
    }
    const outOfRange: string[] = []
    let total = 0
    for (const manual of manuals) {
      readDoc(manual).split('\n').forEach((line, index) => {
        const injected = line.includes('注入态行号')
        for (const match of line.matchAll(anchor)) {
          total += 1
          const file = match[1]!
          const committed = file.startsWith('vendor/') && !injected
          const count = lineCount(file, committed)
          if (count < 0) {
            outOfRange.push(`${manual}:${index + 1} ${file} 文件不存在`)
            continue
          }
          for (const range of match[2]!.split(',')) {
            const [start, end] = range.split('-').map(Number)
            if (start! < 1 || (end ?? start)! > count || (end !== undefined && end < start!)) {
              outOfRange.push(`${manual}:${index + 1} ${file}:${match[2]} 超出范围（文件 ${count} 行${committed ? '，按已提交基线' : ''}）`)
            }
          }
        }
      })
    }
    expect(total, '锚点数量异常，提取规则可能失效').toBeGreaterThan(800)
    expect(outOfRange, outOfRange.join('\n')).toEqual([])
  })
})
