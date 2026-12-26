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
import { existsSync, readdirSync, readFileSync } from 'node:fs'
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

  it('中文团队说明：「配套 agent teams」「当前版本：」两处只认当前 teams 版本；底座句的 hermes-agent／yuan／Ycode 等于载体', () => {
    guard('team/README_zh.md', [
      { re: /配套 agent teams\s*\*\*(v[\d.]+-team\.\d+)\*\*/g, expected: [teams] },
      { re: /当前版本[：:]\s*\*\*(v[\d.]+-team\.\d+)/g, expected: [teams] },
      { re: /hermes-agent 上游底座 \*\*([\d.]+)\*\*（仓头）、yuan \*\*(v[\d.]+\.\d+)\*\*、Ycode \*\*(\d+\.\d+\.\d+)\*\*/g, expected: [agentBase, yuan, ycode] },
    ])
  })

  it('英文团队说明：Current 行与 distribution carries 句的整体包／teams／hermes-agent 底座／yuan／Ycode 等于载体', () => {
    guard('team/README.md', [
      { re: /Current:\s*\*\*(v[\d.]+-team\.\d+)\*\*/g, expected: [teams] },
      { re: /The current AIStudio \*\*([\d.]+-overlay)\*\* distribution/g, expected: [full] },
      { re: /carries agent teams \*\*(v[\d.]+-team\.\d+)\*\*/g, expected: [teams] },
      { re: /hermes-agent upstream \*\*([\d.]+)\*\* \(repo head\)/g, expected: [agentBase] },
      { re: /yuan \*\*(v[\d.]+\.\d+)\*\*, and Ycode \*\*(\d+\.\d+\.\d+)\*\*/g, expected: [yuan, ycode] },
    ])
  })

  it('运维参考「当前整体版本为…四个模块分别为」句五个值全部等于载体', () => {
    guard('docs/manuals/aistudio-operations-reference.md', [{
      re: /当前整体版本为 ([\d.]+-overlay)，四个模块分别为 cockpit ([\w.+-]+)、agent-teams (v[\w.+-]+)、Ycode ([\w.+-]+)、yuan (v[\w.+-]+)。/g,
      expected: [full, cockpit, teams, ycode, yuan],
    }])
  })

  // 2026-12-26 手册族同步批（规格 docs/superpowers/specs/2026-12-26-manuals-sync-and-whitepaper-anchors.md
  // 决策 D4）：四份手册头部版本句此前停在 1.0.30 至 1.0.33 没人发现——资产名规则盯不到头部句子。
  // 每份只盯头部那一句「当前值语境」，正文历史版本串不进模式，不误伤。
  it('四份手册头部版本句只认当前整体包版本（滞后即红）', () => {
    guard('docs/manuals/aistudio-feature-inventory.md', [
      { re: /版本：AIStudio `([\d.]+-overlay)`/g, expected: [full] },
    ])
    guard('docs/manuals/aistudio-operations-reference.md', [
      { re: /事实基线：整体版本 `([\d.]+-overlay)`/g, expected: [full] },
    ])
    guard('docs/manuals/aistudio-training-and-user-guide.md', [
      { re: /适用版本：AIStudio ([\d.]+-overlay)/g, expected: [full], min: 2 },
    ])
    guard('docs/manuals/aistudio-technical-whitepaper.md', [
      { re: /适用版本\*\*：AIStudio `([\d.]+-overlay)`/g, expected: [full] },
    ])
  })

  // 2026-12-26：白皮书第 8 章这句模块版本串此前不在固定句式的覆盖内（资产名规则与头部版本句规则都盯不到正文），本例纳入。
  it('技术白皮书第 8 章「当前发布模块版本为」句四个值全部等于发布清单（滞后或不符即红）', () => {
    const rel = 'docs/manuals/aistudio-technical-whitepaper.md'
    const rule: Rule = { re: /当前发布模块版本为：驾驶舱 `([\w.+-]+)`、agent teams `([\w.+-]+)`、Ycode `([\w.+-]+)`、yuan skill `([\w.+-]+)`。/g, expected: [cockpit, teams, ycode, yuan] }
    const slots = ['驾驶舱', 'agent teams', 'Ycode', 'yuan skill'] as const
    // 逐槽位断言排在 guard 之前：guard 只比整体数组、不点名模块；零命中与整体相等由 guard 兜底。
    for (const hit of scan(rel, [rule]).get(rule)!) {
      slots.forEach((module, i) => {
        expect(hit.captured[i], `${rel}:${hit.line} 「当前发布模块版本为」句的${module}版本滞后或不符（句里 ${hit.captured[i]}，载体 ${rule.expected[i]}`).toBe(rule.expected[i])
      })
    }
    guard(rel, [rule])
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
    guard('docs/manuals/aistudio-operations-reference.md', [
      ...assetRules,
      { re: /SHA256SUMS-v([\d.]+-overlay)\.txt/g, expected: [full], min: 2 },
      // 2026-12-23 v1.0.36 发版轮：发版配方里的包名覆写值停在 1.0.33 两版没人发现——资产名规则
      // 盯不到它（规格 2026-12-23-offline-bundle-version-stamp）。
      { re: /SWARM_YUAN_OFFLINE_VER=([\d.]+-overlay)/g, expected: [full] },
    ])
  })

  // 以下三例是 2026-12-23 复盘批变更 7（规格 2026-12-23-full-retro-guards-isolation，吸收总账
  // P263）：这几处载体此前只有主角有守门、配角没有对账，2026-12-22 盘点时全部漂了。
  it('数字总账 §C 版本基线表：八个版本行逐行等于载体（此前只核对设计导读里的对齐句）', () => {
    const ledger = read('docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md')
    const section = ledger.slice(ledger.indexOf('## C、版本基线'))
    expect(section, '数字总账缺「## C、版本基线」节').not.toBe('')
    const head = section.indexOf('| 对象 | 核实值 | 版本载体 |')
    expect(head, '§C 应有「对象｜核实值｜版本载体」三列表').toBeGreaterThan(-1)
    const table = section.slice(head, section.indexOf('\n\n', head))
    // 表体行以「||」起头（文件里的既有写法），解析时容忍多出的一个竖线
    const rows = new Map([...table.matchAll(/^\|\|?\s*(.+?)\s*\|\s*(.+?)\s*\|\s*([^|]+?)\s*\|$/gm)].map(m => [m[1]!, m[2]!]))
    expect(rows.has('hermes-studio 基线'), '§C 表应含「hermes-studio 基线」行（模式漏配则守门失明）').toBe(true)
    expect(rows.get('hermes-studio 基线'), 'hermes-studio 基线行').toBe(`v${studioBase}`)
    expect(rows.get('hermes-agent 基线'), 'hermes-agent 基线行').toBe(`v${agentBase}`)
    expect(rows.get('zcode 基线谱系'), 'zcode 基线谱系行的版本').toMatch(new RegExp(`^${ycode.replace(/\./g, '\\.')} 线`))
    expect(rows.get('zcode 基线谱系'), 'zcode 基线谱系行的基线提交').toContain(`@${manifest.modules.ycode!.baselineCommit}`)
    expect(rows.get('驾驶舱模块'), '驾驶舱模块行').toBe(cockpit)
    expect(rows.get('agent teams 模块'), 'agent teams 模块行').toBe(teams)
    expect(rows.get('Ycode 模块'), 'Ycode 模块行').toBe(ycode)
    expect(rows.get('yuan skill 模块'), 'yuan skill 模块行').toBe(yuan)
    expect(rows.get('整体源码包'), '整体源码包行').toBe(full)
  })

  it('技能 README 的版本徽章与发布链接等于 CHANGELOG 最新版本节（也等于发布清单 yuan 模块）', () => {
    const readme = read('skills/swarm-yuan/README.md')
    const badge = /img\.shields\.io\/badge\/release-(v[\d.]+)-/.exec(readme)?.[1] ?? ''
    const link = /Swarm-yuan\/releases\/tag\/(v[\d.]+)\)/.exec(readme)?.[1] ?? ''
    const head = /^## \[(v[\d.]+)\]/m.exec(read('skills/swarm-yuan/CHANGELOG.md'))?.[1] ?? ''
    expect(head, 'CHANGELOG 首个版本标题').toBe(yuan)
    expect(badge, 'README 徽章版本').toBe(head)
    expect(link, 'README 徽章链接的发布标签').toBe(head)
  })

  it('变更日志点名的轮记档都在档；编号最大的轮记档已在变更日志留号', () => {
    const changelog = read('skills/swarm-yuan/CHANGELOG.md')
    const dir = resolve(root, 'skills/swarm-yuan/docs/research')
    const cited = [...changelog.matchAll(/docs\/research\/(R\d+-[\w.-]+\.md)/g)].map(m => m[1]!)
    expect(cited.length, '变更日志里没有任何轮记档路径——模式漏配，守门失明').toBeGreaterThan(5)
    for (const rel of cited) expect(existsSync(resolve(dir, rel)), `变更日志点名的轮记档不在档：${rel}`).toBe(true)
    const rounds = readdirSync(dir).map(file => /^R(\d+)-/.exec(file)?.[1]).filter((n): n is string => !!n).map(Number)
    expect(rounds.length, '轮记档目录异常').toBeGreaterThan(100)
    const newest = `R${Math.max(...rounds)}`
    expect(changelog, `编号最大的轮记档 ${newest} 须在变更日志里留号`).toContain(newest)
  })
})
