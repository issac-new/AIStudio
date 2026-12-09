import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const whitepaperPath = resolve(root, 'docs/manuals/aistudio-technical-whitepaper.md')
const coverageSpecPath = resolve(root, 'docs/superpowers/specs/2026-11-30-aistudio-whitepaper.md')
const sourcePaths = [
  'docs/DESIGN.md',
  'docs/manuals/aistudio-training-and-user-guide.md',
  'docs/USAGE.md',
]
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

describe('AIStudio 技术白皮书', () => {
  it('有完整章节序列、版本载体和至少六幅图', () => {
    const text = readFileSync(whitepaperPath, 'utf8')
    expect(text.startsWith('# AIStudio 技术白皮书\n')).toBe(true)
    const headings = [...text.matchAll(/^## (.+)$/gm)].map(match => match[1])
    expect(headings).toEqual([
      '摘要：这套系统帮谁做什么决定',
      '1. AIStudio 为什么存在',
      '2. 系统由哪些部分组成',
      '3. 三种工作模式怎样覆盖真实交付',
      '4. 一次任务怎样从需求走到发布',
      '5. AI 怎样使用成熟组件，而不是重复造轮子',
      '6. 产品功能怎样对应交付主线',
      '7. 准确性、可靠性、安全性、可治理性怎样贯穿全流程',
      '8. 代码怎样构建、部署、升级和运维',
      '9. 六支团队怎样开始使用',
      '10. 验证与证据应该怎样读',
      '附录 A：专项文档怎样继续读',
      '附录 B：本白皮书的阅读纪律',
      '附录 C：常用术语',
      '附录 D：常见失效与机械防线',
    ])
    expect((text.match(/^```mermaid$/gm) ?? []).length).toBeGreaterThanOrEqual(6)
    const version = JSON.parse(read('package.json')).version
    expect(text).toContain(`**适用版本**：AIStudio \`${version}\``)
    expect(text).toContain('不是第二份设计事实源')
    for (const banned of ['TODO', 'TBD', 'PLACEHOLDER', '待补', '待定']) {
      expect(text.includes(banned), `白皮书含占位符 ${banned}`).toBe(false)
    }
  })

  it('覆盖组件复用、四性保障、界面规则、运行快照与证据边界', () => {
    const text = readFileSync(whitepaperPath, 'utf8')
    const required = [
      '七层下探', '评测前预测（可选）', '预测核对', '平均提升', '新伤害',
      'approvals/human-gate.json', '环境快照', 'ac-unbound', 'ac-no-result',
      'req-frozen', 'design-approved', 'dev-done', 'verify-done',
      'same-model', 'require-for-verified', 'require-for-gate',
      'AL0—AL5', 'effect_unknown', 'measure/*', 'Source（来源声明）',
      'config/regression-matrix.json',
      'outcome-supported', 'director-proxy', 'notDone', 'k<2',
      '含代偿六门 6/6，净额 5/6', '65 笔 open 中已修 8 笔', '呈现覆盖 11/13',
      'everything 离线包不等于完全气隙自足',
    ]
    for (const needle of required) {
      expect(text.includes(needle), `白皮书缺少关键命题「${needle}」`).toBe(true)
    }
    expect(text.includes('本仓构建里还没有')).toBe(false)
    expect(text).toContain('不能证明任何环境都已达标')
    expect(text).toContain('不能把“有沙箱”说成“所有执行都在沙箱里”')
  })

  it('所有相对文档链接都指向真实文件', () => {
    const text = readFileSync(whitepaperPath, 'utf8')
    const links = [...text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map(match => match[1])
    expect(links.length).toBeGreaterThan(10)
    for (const link of links) {
      if (/^(https?:|mailto:|#)/.test(link)) continue
      const path = link.split('#')[0]
      if (!path) continue
      const target = resolve(dirname(whitepaperPath), path)
      expect(existsSync(target), `白皮书链接 ${link} 指向不存在的 ${target}`).toBe(true)
    }
  })

  it('三份源文档的每个二、三级章节都在覆盖表中有去向', () => {
    const coverage = readFileSync(coverageSpecPath, 'utf8')
    // 199 是 2026-11-30 写白皮书时的章节数；2026-12-02 主干给 DESIGN.md 加了 3.11、3.12，
    // 2026-12-04 培训手册加了 6.6、9.7，覆盖表随之补行；2026-12-08 主干加了 DESIGN.md 3.13，同样补行。
    // 源文档再加章节，这里必须同步。
    expect(coverage).toContain('### 原文覆盖表（202 个二、三级章节）')
    let total = 0
    for (const source of sourcePaths) {
      const headings = [...read(source).matchAll(/^(#{2,3}) (.+)$/gm)]
      for (const match of headings) {
        total += 1
        const heading = match[2].trim()
        expect(coverage.includes(`\`${source}#${heading}\``), `覆盖表遗漏 ${source}#${heading}`).toBe(true)
      }
    }
    expect(total).toBe(202)
    expect(coverage).toContain('指定会话的补充去向：组件复用与人机交互')
  })

  it('从根 README、文档索引、使用指南和设计导读都能进入', () => {
    const link = 'aistudio-technical-whitepaper.md'
    for (const file of [
      'README.md',
      'docs/README.md',
      'docs/USAGE.md',
      'docs/manuals/aistudio-design-document-guide.md',
    ]) {
      expect(read(file).includes(link), `${file} 没有白皮书入口`).toBe(true)
    }
  })

  it('证据出处里每条引用的起始行都落在对应的标题或定义上', () => {
    // 2026-11-30 实证：白皮书自己在使用指南顶部加了两行指路，就把引用使用指南的三段行号顶偏了；
    // 另一批修复在 service.ts 第 343 行后加了 18 行，功能清单的行号随之偏移。行号引用必须有落点检查。
    const text = readFileSync(whitepaperPath, 'utf8')
    const pattern = /`((?:docs|custom|runtime|skills|config|simharness)\/[\w./\-]+\.(?:md|ts|py|json|sh)):([0-9]+(?:-[0-9]+)?(?:,[0-9]+(?:-[0-9]+)?)*)`/g
    const landing: Record<string, string> = {
      'docs/DESIGN.md:79-107': '### 1.3 要解决的外部',
      'docs/DESIGN.md:109-132': '### 1.5 设计原则与公',
      'docs/DESIGN.md:164-175': '### 1.7 事实优先级',
      'docs/DESIGN.md:941-952': '### 3.10 五类治理接',
      'docs/DESIGN.md:542-632': '### 3.1 分层协作与总',
      'docs/DESIGN.md:749-796': '### 3.6 编排域（su',
      'docs/DESIGN.md:893-938': '### 3.9 权威数据源与',
      'custom/server/orchestrator/admission.ts:21-35': '/** 缺省单元：名单内且明',
      'docs/DESIGN.md:306-358': '### 2.5 全流程推演',
      'docs/USAGE.md:55-95': '## 2、三种工作模式怎么走',
      'custom/server/governance/lifecycle/release-state.ts:17-19': 'export type Re',
      'simharness/mux/frame-verify.py:179-195': 'frame = steps_',
      'docs/DESIGN.md:1043-1163': '### 4.2 消息、调度与',
      'runtime/hermes_cli/kanban_db.py:3720-3769': 'def _stage_com',
      'docs/manuals/aistudio-training-and-user-guide.md:190-207': '### 2.6 完成交接要带',
      'docs/manuals/aistudio-training-and-user-guide.md:711-720': '3. **验收报告绑定送审时',
      'docs/DESIGN.md:798-850': '#### 3.6.1 Alw',
      'skills/swarm-yuan/SKILL.md:31': '- **拼装式开发**：新功',
      'skills/swarm-yuan/SKILL.md:69-73': '| 3 | 探查仓库 | 三',
      'skills/swarm-yuan/SKILL.md:117-121': '② 探查      先查 r',
      'docs/DESIGN.md:1165-1220': '### 4.3 编码执行与模',
      'custom/server/harness/workbench/loop-review.ts:20-53': '* 逐题读数（2026-11',
      'custom/server/expcandidates/probation.ts:1-29': '// overlay[expcandidates/probation]（批一 b 变更 3）：试用期生命周期——惰性结算。',
      'custom/server/bpa/bpa-admission.ts:11-48': 'export type AdmissionRuleCode =',
      'docs/DESIGN.md:360-490': '### 2.6 专题工作台与',
      'docs/DESIGN.md:527-535': '### 2.9 全局视觉皮肤',
      'custom/server/governance/lifecycle/ac-trace.ts:87-123': '/** 解析 spec 的 ',
      'custom/server/governance/posture-admission.ts:3-10': '// 背景：posture.ts',
      'custom/server/handoff/stage-keys.ts:15-41': 'export const S',
      'custom/server/trust/independence.ts:8-18': '// 三态：',
      'docs/DESIGN.md:1797-1886': '### 4.9 安全、自主与',
      'docs/DESIGN.md:1952-2121': '### 5.1 两类改造与注',
      'docs/manuals/aistudio-operations-reference.md:133-141': '运行时改动到达安装目录后',
      'runtime/gateway/shutdown_watchdog.py:41-57': 'DEFAULT_LOOP_W',
      'config/cli-contract.json:2-28': '"contract_vers',
      'docs/USAGE.md:7-52': '## 1、启动（浏览器 we',
      'docs/USAGE.md:113-157': '## 3、角色旅程：从哪里入',
      'docs/DESIGN.md:2129-2170': '### 6.1 最小使用路径',
      'docs/DESIGN.md:2172-2355': '### 6.3 验证分层',
      'docs/DESIGN.md:1721-1730': 'critical 与安全告警不受节流',
      'docs/manuals/aistudio-training-and-user-guide.md:60-72': '### 1.4 事实和证据怎',
      'docs/manuals/aistudio-training-and-user-guide.md:1241-1304': '## 16. 推演真实案例：',
      'docs/manuals/aistudio-training-and-user-guide.md:872-879': '### 9.7 新建循环必须配自检',
      'custom/server/loop/engine/verification-policy.ts:8-16': 'const ACTIONS: Record<Ver',
    }
    const cited = new Set<string>()
    for (const line of text.split('\n')) {
      if (!line.includes('**证据出处**')) continue
      for (const match of line.matchAll(pattern)) {
        for (const part of match[2]!.split(',')) cited.add(`${match[1]}:${part}`)
      }
    }
    expect(cited.size).toBeGreaterThanOrEqual(40)
    // 新增一条证据出处就必须登记它的落点，不能只写一个行号
    expect([...cited].filter(key => !(key in landing))).toEqual([])
    const linesOf = new Map<string, string[]>()
    for (const [key, prefix] of Object.entries(landing)) {
      const path = key.slice(0, key.lastIndexOf(':'))
      const first = Number(key.slice(key.lastIndexOf(':') + 1).split('-')[0])
      if (!linesOf.has(path)) linesOf.set(path, readFileSync(resolve(root, path), 'utf8').split('\n'))
      const actual = linesOf.get(path)![first - 1]?.trim() ?? ''
      expect(actual.startsWith(prefix), `证据出处 ${key} 的起始行是「${actual.slice(0, 30)}」，不是「${prefix}」：被引用文件改了行`).toBe(true)
    }
  })
})
