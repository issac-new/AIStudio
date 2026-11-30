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
    expect(coverage).toContain('### 原文覆盖表（197 个二、三级章节）')
    let total = 0
    for (const source of sourcePaths) {
      const headings = [...read(source).matchAll(/^(#{2,3}) (.+)$/gm)]
      for (const match of headings) {
        total += 1
        const heading = match[2].trim()
        expect(coverage.includes(`\`${source}#${heading}\``), `覆盖表遗漏 ${source}#${heading}`).toBe(true)
      }
    }
    expect(total).toBe(197)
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
})
