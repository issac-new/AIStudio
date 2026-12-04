// 版本「当前值语境」结构守门（2026-12-03 挂账清偿批 P4，规格
// docs/superpowers/specs/2026-12-03-pending-closeout-batch.md）。
// 背景：v1.0.23 发版终扫抓到 11 行旧值残留——既有守门用 toContain 只验新值
// 存在，同一文件里「当前值语境」的语句残留旧值不红。本守门反向扫描：把每个
// 载体文件里匹配「当前值语境」模式的语句全部捕获，逐条断言捕获到的版本号
// 等于真源当前值（package.json + RELEASE-MANIFEST.json + vendor/VENDOR.md +
// team/version.json，一律读载体不写死）。历史叙事（RELEASE-NOTES 历史节、
// 带日期的升级叙述、前批括注）不含这些模式，不会误伤；语句被改写导致模式
// 零命中，由每条规则 >=1 的存在断言抓住（守门不失明）。
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

// 当前值真源：只读载体。
const pkg = JSON.parse(read('package.json')) as { version: string }
const manifest = JSON.parse(read('RELEASE-MANIFEST.json')) as {
  modules: Record<string, { version: string; baselineCommit?: string }>
  packaging: { fullPackage: { version: string; tag: string } }
}
const teamsCarrier = JSON.parse(read('team/version.json')) as { version: string; base: string }
const vendor = read('vendor/VENDOR.md')
const studioBase = /hermes-studio \| `[^`]+` \| v?(\d+\.\d+\.\d+)/.exec(vendor)?.[1] ?? ''
const agentBase = /hermes-agent \| `[^`]+` \| v?(\d+\.\d+\.\d+)/.exec(vendor)?.[1] ?? ''

const full = pkg.version // 整体源码包 1.0.25-overlay
const cockpit = manifest.modules.cockpit!.version
const teams = manifest.modules['agent-teams']!.version
const ycode = manifest.modules.ycode!.version
const yuan = manifest.modules['yuan-skill']!.version

type Rule = { re: RegExp; expected: string[]; min?: number }
type Hit = { line: number; captured: string[]; context: string }

/** 逐行扫描一个文件：返回每条规则的全部命中（捕获组＋行号＋片段）。 */
function scan(rel: string, rules: Rule[]): Map<Rule, Hit[]> {
  const text = read(rel)
  const lines = text.split('\n')
  const out = new Map<Rule, Hit[]>(rules.map(rule => [rule, [] as Hit[]]))
  lines.forEach((line, i) => {
    for (const rule of rules) {
      rule.re.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = rule.re.exec(line))) {
        out.get(rule)!.push({ line: i + 1, captured: m.slice(1), context: line.slice(Math.max(0, m.index - 20), Math.min(line.length, m.index + m[0].length + 30)) })
        if (m[0].length === 0) rule.re.lastIndex++
      }
    }
  })
  return out
}

/** 结构断言：每条规则至少 min 处命中（零命中=模式漏配，守门失明），且每个捕获值等于当前值。 */
function guard(rel: string, rules: Rule[]) {
  const hits = scan(rel, rules)
  for (const rule of rules) {
    const found = hits.get(rule)!
    expect(found.length, `${rel} 的模式 ${rule.re} 零命中——语句被改写或模式漏配，结构守门失明`).toBeGreaterThanOrEqual(rule.min ?? 1)
    for (const hit of found) {
      expect(hit.captured, `${rel}:${hit.line} 「当前值语境」语句捕获到非当前值：…${hit.context}…`).toEqual(rule.expected)
    }
  }
}

describe('版本当前值语境结构守门（P4）', () => {
  it('真源自洽：package.json 与发布清单的整体包版本、tag 三方一致', () => {
    expect(manifest.packaging.fullPackage.version).toBe(full)
    expect(manifest.packaging.fullPackage.tag).toBe(`v${full}`)
    expect(teamsCarrier.version).toBe(teams)
  })

  it('「适用版本：AIStudio X-overlay」只认当前整体包版本（交互页帮助弹窗＋培训手册）', () => {
    const rule: Rule = { re: /适用版本[：:]\s*AIStudio\s*([\d.]+-overlay)/g, expected: [full] }
    guard('docs/manuals/aistudio-interactive-training.html', [rule])
    guard('docs/manuals/aistudio-training-and-user-guide.md', [{ ...rule, min: 2 }])
  })

  it('交互页品牌行 <small>vX-overlay 只认当前整体包版本', () => {
    guard('docs/manuals/aistudio-interactive-training.html', [{ re: /<small>v([\d.]+-overlay)/g, expected: [full] }])
  })

  it('「当前 X-overlay 发布资产」语句只认当前整体包版本（培训手册资产节）', () => {
    guard('docs/manuals/aistudio-training-and-user-guide.md', [{ re: /当前\s*([\d.]+-overlay)\s*发布资产/g, expected: [full] }])
  })

  it('离线模板说明「当前配套版本」行：整体包／teams（仓内）／yuan／Ycode 全部等于载体', () => {
    guard('scripts/offline-template/install/README-windows.md', [
      { re: /当前配套版本[：:]\s*AIStudio\s*\*\*([\d.]+-overlay)\*\*/g, expected: [full] },
      { re: /agent teams \*\*(v[\d.]+-team\.\d+)\*\*（仓内）/g, expected: [teams] },
      { re: /；yuan \*\*(v[\d.]+\.\d+)\*\*；Ycode \*\*(\d+\.\d+\.\d+)\*\*/g, expected: [yuan, ycode] },
    ])
  })

  it('中文团队说明：「配套 agent teams」「当前版本：」两处只认当前 teams 版本', () => {
    guard('team/README_zh.md', [
      { re: /配套 agent teams\s*\*\*(v[\d.]+-team\.\d+)\*\*/g, expected: [teams] },
      { re: /当前版本[：:]\s*\*\*(v[\d.]+-team\.\d+)/g, expected: [teams] },
    ])
  })

  it('英文团队说明：Current 行与 distribution carries 句的整体包／teams／yuan／Ycode 等于载体', () => {
    guard('team/README.md', [
      { re: /Current:\s*\*\*(v[\d.]+-team\.\d+)\*\*/g, expected: [teams] },
      { re: /The current AIStudio \*\*([\d.]+-overlay)\*\* distribution/g, expected: [full] },
      { re: /carries agent teams \*\*(v[\d.]+-team\.\d+)\*\*/g, expected: [teams] },
      { re: /yuan \*\*(v[\d.]+\.\d+)\*\*, and Ycode \*\*(\d+\.\d+\.\d+)\*\*/g, expected: [yuan, ycode] },
    ])
  })

  it('运维参考「当前整体版本为…四个模块分别为」句五个值全部等于载体', () => {
    guard('docs/manuals/aistudio-operations-reference.md', [{
      re: /当前整体版本为 ([\d.]+-overlay)，四个模块分别为 cockpit ([\w.+-]+)、agent-teams (v[\w.+-]+)、Ycode ([\w.+-]+)、yuan (v[\w.+-]+)。/g,
      expected: [full, cockpit, teams, ycode, yuan],
    }])
  })

  it('研发指南「不证明当前 vX」句的技能版本等于载体', () => {
    guard('docs/manuals/aistudio-swarm-yuan-developer-guide.md', [{ re: /不证明当前 (v[\d.]+\.\d+) 自动获得同样数字/g, expected: [yuan] }])
  })

  it('设计导读数字总账核对句七个值（双底座／zcode／驾驶舱／teams／yuan／整体包）等于载体', () => {
    guard('docs/manuals/aistudio-design-document-guide.md', [{
      re: /数字总账 §C 全表随载体对齐（hermes-studio v([\d.]+)／hermes-agent v([\d.]+)／zcode ([\d.]+)／驾驶舱 ([\w.+-]+)／agent teams (v[\w.+-]+)／yuan (v[\w.+-]+)／整体包 ([\d.]+-overlay)）/g,
      expected: [studioBase, agentBase, ycode, cockpit, teams, yuan, full],
    }])
  })

  it('RELEASE-NOTES「## 版本」节首行驾驶舱值等于发布清单（节内按新到旧排列，首行即当前值）', () => {
    const notes = read('RELEASE-NOTES.md')
    const section = notes.slice(notes.indexOf('## 版本'))
    const first = /^AIStudio 驾驶舱 \*\*([\w.+-]+)\*\*/m.exec(section)
    expect(first, 'RELEASE-NOTES 版本节应以「AIStudio 驾驶舱 **X**」行开头').not.toBeNull()
    expect(first![1], '版本节首行驾驶舱值漂移').toBe(cockpit)
  })

  it('设计导读 §3.1 当前值表五行全部等于载体（含整体包 tag）', () => {
    const guide = read('docs/manuals/aistudio-design-document-guide.md')
    const section = guide.slice(guide.indexOf('### 3.1 '), guide.indexOf('### 3.2 '))
    expect(section.length, '设计导读缺 §3.1 节').toBeGreaterThan(0)
    const rows = new Map([...section.matchAll(/^\| (整体源码包|驾驶舱模块声明|agent teams|Ycode|yuan skill) \| `([^`]+)`/gm)].map(m => [m[1]!, m[2]!]))
    expect([...rows.keys()].sort(), '§3.1 当前值表的行集合').toEqual(['Ycode', 'agent teams', 'yuan skill', '整体源码包', '驾驶舱模块声明'].sort())
    expect(rows.get('整体源码包')).toBe(full)
    expect(rows.get('整体源码包') && section.includes(`tag \`v${full}\``), '整体源码包行的 tag 值').toBe(true)
    expect(rows.get('驾驶舱模块声明')).toBe(cockpit)
    expect(rows.get('agent teams')).toBe(teams)
    expect(rows.get('Ycode')).toBe(ycode)
    expect(rows.get('yuan skill')).toBe(yuan)
  })

  it('Windows 指引「当前版本」表五行全部等于载体（含 agent 底座与 Ycode 基线提交）', () => {
    const setup = read('docs/windows-x64-setup.md')
    const head = setup.slice(setup.indexOf('| 组件 | 当前版本 |'))
    const block = head.slice(0, head.indexOf('\n\n'))
    const rows = new Map([...block.matchAll(/^\| (.+?) \| (.+?) \|$/gm)].filter(m => m[1] !== '组件').map(m => [m[1]!, m[2]!.trim()]))
    expect([...rows.keys()], 'Windows 指引当前版本表的行集合').toEqual(['AIStudio 整体', 'agent teams', 'hermes-agent 上游底座', 'yuan', 'Ycode'])
    expect(rows.get('AIStudio 整体')).toBe(full)
    expect(rows.get('agent teams')).toBe(teams)
    expect(rows.get('hermes-agent 上游底座')).toBe(teamsCarrier.base)
    expect(rows.get('yuan')).toBe(yuan)
    const ycodeCell = rows.get('Ycode') ?? ''
    expect(/^(\d+\.\d+\.\d+)/.exec(ycodeCell)?.[1]).toBe(ycode)
    expect(ycodeCell).toContain(`基线 ${manifest.modules.ycode!.baselineCommit}`)
  })

  it('三份手册的两件资产名与校验件名只认当前整体包版本（历史件名在 RELEASE-NOTES，不扫）', () => {
    const assetRules: Rule[] = [
      { re: /aistudio-full-([\d.]+-overlay)-src\.tar\.gz/g, expected: [full] },
      { re: /swarm-yuan-offline-([\d.]+-overlay)-everything\.zip/g, expected: [full] },
    ]
    // 设计导读只写两件资产名；校验件名（SHA256SUMS-v<版本>.txt）出现在培训手册与运维参考。
    guard('docs/manuals/aistudio-design-document-guide.md', assetRules)
    guard('docs/manuals/aistudio-training-and-user-guide.md', [...assetRules, { re: /SHA256SUMS-v([\d.]+-overlay)\.txt/g, expected: [full] }])
    guard('docs/manuals/aistudio-operations-reference.md', [...assetRules, { re: /SHA256SUMS-v([\d.]+-overlay)\.txt/g, expected: [full], min: 2 }])
  })
})
