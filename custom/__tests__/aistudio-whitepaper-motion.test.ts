import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const pageRelative = 'docs/manuals/aistudio-whitepaper-motion.html'
const pagePath = resolve(root, pageRelative)
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')
const html = read(pageRelative)

type Box = { id: string; x: number; y: number; w: number; h: number; k?: string; l: string; s?: string; mx?: number }
type Edge = { f: string; t: string; k?: string; label?: string }
type Step = { show?: string[]; cap: string; note?: string; focus?: string[]; fx?: string; dwell?: number }
type Scene = {
  id: string
  short: string
  ch: string
  title?: string
  lead?: string
  note?: string
  layout?: string
  nodes?: Box[]
  edges?: Edge[]
  steps: Step[]
  cover?: Record<string, unknown>
  links?: { href: string; text: string }[]
}
type Deck = { meta: { canvas: number[]; dwell: number }; scenes: Scene[] }

const dataBlock = html.match(/<script type="application\/json" id="motion-data">([\s\S]*?)<\/script>/)
if (!dataBlock) throw new Error('动图页缺少 id="motion-data" 的数据块')
const deck = JSON.parse(dataBlock[1]) as Deck

/* 路演的幕序是决定 M3，顺序本身受保护：封面 → 断裂 → 组成 → 交付 → 介入 → 复用 → 证据 → 四性 → 安全 → 部署 → 验证 → 披露 → 下一步 */
const SCENE_ORDER = ['cover', 'why', 'system', 'delivery', 'roles', 'reuse', 'evidence', 'four', 'security', 'deploy', 'verify', 'disclose', 'next']

/* 路演口径：这十句与几类总数不许出现在字幕里；否定句式（不能证明已达标）放行 */
const FORBIDDEN: [RegExp, string][] = [
  [/同时在线/, '同时在线'],
  [/10\s?¹⁶|×\s?10\s?¹|用例数|缺陷密度/, '用例总数与缺陷密度'],
  [/\d+\s?单元测试全过|单元测试全过|全部测试通过|测试全部通过/, '单元测试全过'],
  [/人工介入\s?0\s?次|人工介入为零|无需人工介入/, '人工介入为零'],
  [/AI\s?贡献\s?\d+\s?%|AI\s?贡献\s?99|AI\s?占比/, 'AI 贡献占比'],
  [/成本为\s?0|成本为零|零成本|没有成本/, '成本为零'],
  [/数据不出域|数据不离开|完全气隙/, '数据不出域'],
  [/默认沙箱|默认隔离|零信任|所有执行都在沙箱里/, '默认沙箱'],
  [/真人全程|全程人工审批|全自动(交付|完成|审批)/, '真人全程审批'],
  [/效率翻倍|提速\s?\d+\s?倍|提升\s?\d+\s?倍/, '效率翻倍'],
  [/已达标|生产就绪|可以直接上线|可以上线/, '已达标与生产就绪'],
  [/SLA|可用性\s?9\d|99\.9|准确率/, 'SLA 与准确率'],
]
const NEGATION = /不能|不证明|不卖|不报|不是|不得|不要|不说|不等于|不算|不代表|无法|并未|未曾|不许|不另|未在|仍未|不承诺|别把/

/* 路演必须说到的口径与边界：缺一句，这一场就不完整 */
const REQUIRED = [
  '可测量、可拦截、可追责',
  '不能证明已达标',
  '内部推演',
  '不是生产认证',
  '默认 report 档只披露',
  '未在真实运行的强制档验证',
  '测试者不是写码者',
  '只认记录',
  '证据先于声明',
  '真值只有一份',
]

function visibleText(d: Deck): string[] {
  const out: string[] = []
  for (const scene of d.scenes) {
    out.push(scene.title ?? '', scene.lead ?? '', scene.note ?? '')
    for (const step of scene.steps) out.push(step.cap, step.note ?? '')
    for (const node of scene.nodes ?? []) out.push(node.l, node.s ?? '')
    for (const edge of scene.edges ?? []) if (edge.label) out.push(edge.label)
    for (const value of Object.values(scene.cover ?? {})) out.push(...(Array.isArray(value) ? value : [String(value)]))
  }
  return out.filter(Boolean)
}

function forbiddenHits(texts: string[]): string[] {
  const hits: string[] = []
  for (const text of texts) {
    for (const sentence of text.split(/[。；;\n]/)) {
      for (const [pattern, label] of FORBIDDEN) {
        if (pattern.test(sentence) && !NEGATION.test(sentence)) hits.push(`${label}：${sentence}`)
      }
    }
  }
  return hits
}

/* 取页面自己的字号选择函数来核对，避免测试里再抄一份宽度估算 */
function loadFit() {
  const source = html.match(/\/\*FIT-START\*\/([\s\S]*?)\/\*FIT-END\*\//)?.[1]
  const labelSizes = html.match(/var LABEL_SIZES = (\[[^\]]+\]);/)?.[1]
  const subSizes = html.match(/var SUB_SIZES = (\[[^\]]+\]);/)?.[1]
  if (!source || !labelSizes || !subSizes) throw new Error('动图页缺少 FIT 标记块或字号表')
  const factory = new Function('LABEL_SIZES', 'SUB_SIZES', `${source}\nreturn { units, fitBlock };`) as
    (labelSizes: number[], subSizes: number[]) => {
      units: (text: string) => number
      fitBlock: (label: string[], sub: string[], w: number, h: number, max?: number) => { fs: number; ss: number } | null
    }
  return factory(JSON.parse(labelSizes), JSON.parse(subSizes))
}

describe('AIStudio 技术白皮书动图演示', () => {
  it('是单文件：没有外部脚本、样式、图片与网络请求', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).not.toMatch(/<script[^>]*\ssrc=/)
    expect(html).not.toMatch(/<link[\s>]/)
    expect(html).not.toMatch(/<(img|iframe|video|audio|source)\b/)
    expect(html).not.toMatch(/(?:src|href)\s*=\s*["']?(?:https?:)?\/\//)
    expect(html).not.toMatch(/@import|url\(\s*["']?https?:/)
    expect(html).not.toMatch(/fetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/)
    expect(html).not.toContain('TODO')
  })

  it('页面里没有「·」分隔点：用户明确说不喜欢各种点', () => {
    expect(html.includes('·')).toBe(false)
  })

  it('十三幕按路演顺序排列，每幕至少四步、每步有字幕', () => {
    expect(deck.scenes.map((scene) => scene.id)).toEqual(SCENE_ORDER)
    expect(deck.meta.canvas).toEqual([1600, 760])
    const total = deck.scenes.reduce((sum, scene) => sum + scene.steps.length, 0)
    expect(total).toBeGreaterThanOrEqual(60)
    for (const scene of deck.scenes) {
      expect(scene.steps.length, `${scene.id} 的步数`).toBeGreaterThanOrEqual(4)
      expect(scene.short, `${scene.id} 缺短名`).toBeTruthy()
      expect(scene.ch, `${scene.id} 缺章节出处`).toMatch(/白皮书第 .+ 章|开场/)
      if (scene.layout !== 'cover') expect(scene.title, `${scene.id} 缺标题`).toBeTruthy()
      for (const step of scene.steps) {
        expect(step.cap.trim().length, `${scene.id} 有空字幕`).toBeGreaterThan(0)
        expect(step.show?.length, `${scene.id} 有空步骤`).toBeGreaterThan(0)
      }
    }
  })

  it('步骤与连线只引用存在的元素，每个元素都会出场，方框不出界也不互相压住', () => {
    const [width, height] = deck.meta.canvas
    for (const scene of deck.scenes.filter((item) => item.layout !== 'cover')) {
      const ids = new Set((scene.nodes ?? []).map((node) => node.id))
      expect(ids.size, `${scene.id} 有重复的元素编号`).toBe(scene.nodes?.length)
      const shown = new Set<string>()
      for (const step of scene.steps) {
        for (const id of [...(step.show ?? []), ...(step.focus ?? [])]) {
          expect(ids.has(id), `${scene.id} 的步骤引用了不存在的元素 ${id}`).toBe(true)
        }
        for (const id of step.show ?? []) shown.add(id)
      }
      for (const id of ids) expect(shown.has(id), `${scene.id} 的元素 ${id} 从不出场`).toBe(true)
      for (const edge of scene.edges ?? []) {
        expect(ids.has(edge.f) && ids.has(edge.t), `${scene.id} 的连线引用了不存在的元素`).toBe(true)
      }
      const boxes = scene.nodes ?? []
      boxes.forEach((box, index) => {
        expect(box.x >= 0 && box.y >= 0 && box.x + box.w <= width && box.y + box.h <= height, `${scene.id}/${box.id} 出界`).toBe(true)
        for (const other of boxes.slice(index + 1)) {
          const overlapX = Math.min(box.x + box.w, other.x + other.w) - Math.max(box.x, other.x)
          const overlapY = Math.min(box.y + box.h, other.y + other.h) - Math.max(box.y, other.y)
          expect(overlapX > 0 && overlapY > 0, `${scene.id} 里 ${box.id} 与 ${other.id} 重叠`).toBe(false)
        }
      })
    }
  })

  it('任何方框里的文字都放得下：主字不小于 16，副字不小于 14', () => {
    const { fitBlock } = loadFit()
    for (const scene of deck.scenes) {
      for (const node of scene.nodes ?? []) {
        const label = node.l.split('\n')
        const sub = node.s ? node.s.split('\n') : []
        const pick = fitBlock(label, sub, node.w, node.h, node.mx)
        expect(pick, `${scene.id}/${node.id} 的文字放不进方框：「${node.l}」`).not.toBeNull()
        expect(pick!.fs, `${scene.id}/${node.id} 主字过小`).toBeGreaterThanOrEqual(16)
        if (sub.length) expect(pick!.ss, `${scene.id}/${node.id} 副字过小`).toBeGreaterThanOrEqual(14)
        for (const size of [pick!.fs, pick!.ss]) {
          expect(size, `${scene.id}/${node.id} 的字号超出该幕的上限`).toBeLessThanOrEqual(node.mx ?? 28)
        }
      }
    }
  })

  it('宽度估算对典型字符的取值固定：估算被改松，溢出检查就会形同虚设', () => {
    const { units } = loadFit()
    for (const wide of ['中', '，', '→', '①', '“']) expect(units(wide), `「${wide}」应按全角计`).toBe(1)
    expect(units('M')).toBe(0.66)
    expect(units('1')).toBe(0.58)
    expect(units(' ')).toBe(0.38)
    expect(units('a')).toBe(0.54)
    expect(units('G1 需求冻结')).toBeCloseTo(0.66 + 0.58 + 0.38 + 4)
  })

  it('字幕、讲解要点与方框文字里没有禁说句；否定句式放行', () => {
    expect(forbiddenHits(visibleText(deck))).toEqual([])
  })

  it('路演必须说到的口径与边界都在', () => {
    const text = visibleText(deck).join('\n')
    for (const needle of REQUIRED) {
      expect(text.includes(needle), `动图缺少口径「${needle}」`).toBe(true)
    }
  })

  it('拒收与主动披露两幕各自独立成幕', () => {
    const evidence = deck.scenes.find((scene) => scene.id === 'evidence')
    const reject = evidence?.steps.find((step) => step.fx === 'shake')
    expect(reject?.cap).toContain('拒收')
    expect(reject?.focus?.length).toBeGreaterThan(0)
    const disclose = deck.scenes.find((scene) => scene.id === 'disclose')
    const closing = visibleText({ ...deck, scenes: [disclose!] }).join('\n')
    expect(closing).toContain('不能证明已达标')
    expect(closing).toContain('仍未验证')
  })

  it('页面里的手册链接都指向真实文件', () => {
    const links = deck.scenes.flatMap((scene) => scene.links ?? [])
    expect(links.length).toBeGreaterThanOrEqual(4)
    for (const link of links) {
      expect(link.text.trim().length, `链接 ${link.href} 没有文字`).toBeGreaterThan(0)
      expect(existsSync(resolve(dirname(pagePath), link.href)), `链接目标不存在：${link.href}`).toBe(true)
    }
  })

  it('操作方式齐全：键盘、按钮、自动播放、直达地址、静态渲染、减少动态效果', () => {
    for (const id of ['prev', 'play', 'next', 'replay', 'notes-btn', 'menu-btn', 'theme', 'full', 'dots', 'menu-list', 'caption', 'note-text', 'canvas', 'cover', 'link-list']) {
      expect(html.includes(`id="${id}"`), `缺少界面元素 ${id}`).toBe(true)
    }
    for (const key of ['p', 'n', 'm', 'f', 't', 'r']) {
      expect(html.includes(`k === '${key}' || k === '${key.toUpperCase()}'`), `缺少按键 ${key.toUpperCase()}`).toBe(true)
    }
    expect(html).toContain("params.get('static') === '1'")
    expect(html).toContain("params.get('notes') === '1'")
    expect(html).toContain('prefers-reduced-motion')
    expect(html).toContain("'#s=' + (s + 1) + '&st=' + (st + 1)")
  })

  it('两处入口都指向动图页', () => {
    expect(read('docs/manuals/aistudio-technical-whitepaper.md')).toContain('(aistudio-whitepaper-motion.html)')
    expect(read('docs/README.md')).toContain('(manuals/aistudio-whitepaper-motion.html)')
  })
})
