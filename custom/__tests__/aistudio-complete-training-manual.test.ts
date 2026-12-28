import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Server } from 'node:http'
import { createTrainingServer } from '../../scripts/start-training-manual.mjs'

// AIStudio 15 分钟演示稿契约：PPT 形态、图为主、来源合并为末尾附录台账。
const root = resolve(import.meta.dirname, '../..')
const manualPath = resolve(root, 'docs/manuals/aistudio-complete-training-manual.html')
const html = readFileSync(manualPath, 'utf8')
let server: Server | null = null

afterEach(async () => {
  if (!server) return
  await new Promise<void>(resolveClose => server!.close(() => resolveClose()))
  server = null
})

describe('AIStudio 15 分钟演示稿契约', () => {
  it('是单文件自包含演示稿：无外部脚本、样式、图片或字体', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).not.toMatch(/<script[^>]+src=/i)
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/i)
    expect(html).not.toMatch(/<img[^>]+src=["']https?:/i)
    expect(html).not.toMatch(/@import\s+url\(/i)
    expect(html).not.toMatch(/(?:src|href)=["'](?:https?:)?\/\//i)
    expect(html.length).toBeGreaterThan(20000)
    // 用户不接受「·」分隔点（2026-11-30 立法）：并列的词用顿号，并列的判断用逗号，页脚与面包屑用空格。
    expect(html, '页面里不该出现「·」分隔点').not.toContain('·')
  })

  it('PPT 形态：十八页、十二张图、三页结构化看板、末尾一页附录台账', () => {
    expect((html.match(/<section class="slide/g) ?? [])).toHaveLength(18)
    expect((html.match(/<svg/g) ?? [])).toHaveLength(12)
    expect((html.match(/class="board"/g) ?? [])).toHaveLength(3)
    expect((html.match(/class="ledger"/g) ?? [])).toHaveLength(1)
    expect((html.match(/<table/g) ?? [])).toHaveLength(1)
    expect(html).toContain('class="slide cover"')
    expect(html).toContain('aspect-ratio:16/9')
    expect(html).toContain('@page{size:A4 landscape')
    expect(html).toContain('container-type:inline-size')
    expect(html).toContain('100vh * 16 / 9')
    expect(html).toContain('requestFullscreen')
    expect(html).toContain('html:fullscreen .slide')
  })

  it('每页有页脚，图表有图注与无障碍标签', () => {
    const slides = [...html.matchAll(/<section class="slide([\s\S]*?)<\/section>/g)].map(match => match[0])
    slides.slice(1).forEach((slide, index) => {
      expect(slide, `第 ${index + 2} 页缺页脚`).toContain('class="slide-foot"')
    })
    const figures = [...html.matchAll(/<figure[\s\S]*?<\/figure>/g)].map(match => match[0])
    for (const figure of figures) {
      expect(figure).toMatch(/aria-label="[^"]+"/)
    }
  })

  it('覆盖全景、系统、流程、机制与三项来源清单', () => {
    for (const needle of [
      '人定方向，机器守门，AI 干活',
      '全景：这套系统凭什么保证质量',
      '判断依据：四论与三维保障',
      '五条原则',
      '五个关键问题与对应措施',
      '系统：四个模块与六类团队角色',
      '发布判断：四项条件同时成立',
      '流程：九节点、四阶段、六道质量门',
      '双循环：研发小循环嵌在组织大循环里',
      '研发能力 SOP 化与五项能力',
      '本体：组织资产的结构化解构与重组',
      '六层实现',
      '技术递进：从技能封装到递归自我改进',
      '运行须知：审批、复盘、导出、Windows 与重启',
      '生成与激活',
      '守门与证据',
      '收束：机制让正确做法成为默认路径',
      '附录：调研吸收台账',
    ]) expect(html, `缺少页面：${needle}`).toContain(needle)
  })

  it('关键事实与版本一致，指南核心理念不缺失，边界不隐藏', () => {
    // 版本只认载体不写死（与下方标签断言同口径），避免升版时测试自身残留旧版本号
    const pkgVer = (JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string }).version
    const mf = (JSON.parse(readFileSync(resolve(root, 'RELEASE-MANIFEST.json'), 'utf8')) as { modules: Record<string, { version?: string }> }).modules
    for (const fact of [pkgVer, mf.cockpit?.version, mf['agent-teams']?.version, mf.ycode?.version, mf['yuan-skill']?.version]) {
      expect(html, `版本缺失：${fact}`).toContain(String(fact))
    }
    // 门禁数不写死：读技能的事实来源文件（2026-11-26 文档刷新批；写死旧值会让数字过期后仍全绿）。
    const factsDeck = readFileSync(resolve(root, 'skills/swarm-yuan/assets/facts.conf'), 'utf8')
    const gatesTotal = new RegExp(`^FACT_GATES_TOTAL=(\\d+)`, 'm').exec(factsDeck)?.[1]
    const confVars = new RegExp(`^FACT_CONF_VARS=(\\d+)`, 'm').exec(factsDeck)?.[1]
    expect(gatesTotal, 'facts.conf 缺 FACT_GATES_TOTAL').toBeTruthy()
    expect(confVars, 'facts.conf 缺 FACT_CONF_VARS').toBeTruthy()
    for (const fact of ['SOP', '五项能力', '六层', '三类目录', '六段目录', '档位', 'SCHEMA_EPOCH', 'lessons', `${gatesTotal} 道门禁`, `${confVars} 变量`, `${confVars} 个配置变量`, 'gate-runs', '四层拦截', '变异验证', 'ACP', 'R134', 'skill → spec → loop → graph → harness → multi-agent（memory）→ RSI', '约束驾驭', '研发小循环', '组织大循环', 'Matrix', '本体', '对象、关系、动作', 'GB/T 22239', 'ISO 26262', 'OWASP ASVS 5.0', '博学、审问、慎思、明辨、笃行、不贰过、举一反三']) {
      expect(html, `核心理念缺失：${fact}`).toContain(fact)
    }
    // 门禁面板的大数字与分段条必须等于载体并互斥（核心＋架构＋合规＝总数）。
    // 变异探针实证：只断言短语「N 道门禁」时，把面板大数字 59 改成 56 仍全绿（短语命中的是别处文本）。
    const factNum = (key: string): number => {
      const match = new RegExp(`^${key}=(\\d+)`, 'm').exec(factsDeck)
      expect(match, `facts.conf 缺 ${key}`).not.toBeNull()
      return Number(match?.[1])
    }
    const gatesCore = factNum('FACT_GATES_CORE')
    const gatesArch = factNum('FACT_GATES_ARCH')
    const gatesComp = factNum('FACT_GATES_COMPLIANCE')
    const gatesAdvisory = factNum('FACT_GATES_ADVISORY_ONLY')
    // decision/state-phase 守卫 2：完整执行序列减去核心、架构、合规三段（完整序列已含合规，不能再用总数去减）
    const gatesRest = factNum('FACT_GATES_FULL') - gatesCore - gatesArch - gatesComp
    // 分段条五段互斥，合计必须等于总数（此前只画三段共 51，漏了仅建议 6 与决策守卫 2）。
    expect(gatesCore + gatesArch + gatesComp + gatesAdvisory + gatesRest).toBe(Number(gatesTotal))
    const pct = (n: number): string => (n / Number(gatesTotal) * 100).toFixed(1)
    expect(html).toContain(`<div class="big"><b>${gatesTotal}</b><span>道门禁、${confVars} 变量</span></div>`)
    expect(html).toContain(`<div class="bar"><i style="width:${pct(gatesCore)}%">核心 ${gatesCore}</i><i style="width:${pct(gatesArch)}%">架构 ${gatesArch}</i><i style="width:${pct(gatesComp)}%">合规 ${gatesComp}</i><i style="width:${pct(gatesRest)}%"></i><i style="width:${pct(gatesAdvisory)}%">仅建议 ${gatesAdvisory}</i></div>`)
    expect(html).toContain(`另有决策与阶段守卫 ${gatesRest}`)
    expect(html).toContain('全部通过不等同于业务正确')
    expect(html).toContain('真实缺陷语料仍在采集')
    expect(html).not.toContain('【待补】')
    expect(html).not.toContain('编制日期')
    expect(html).not.toContain('这份手册')
    expect(html).not.toContain('AI 工厂')
    expect(html).not.toContain('导读')
  })

  // 运行须知页（第 15 页）登记本批五条运行行为；漏写任何一条即红。
  it('运行须知页写明五条行为：收件箱、复盘退避、导出清扫、Windows 限制、重启读数', () => {
    for (const needle of [
      '审批收件箱',
      '前置批准',
      '批准当前修订并执行',
      '失败退避',
      '逐次翻倍',
      '72 小时',
      '600 秒',
      '24 小时',
      'MCP 服务器声明',
      '回合数',
    ]) expect(html, `运行须知页缺内容：${needle}`).toContain(needle)
  })

  // 版本只在发布清单定义一次：手册里的版本标签必须等于载体，否则新版本号出现过、
  // 旧版本号仍留在图里也能通过上面的正向断言（2026-11-24 蓝军 P2-1 实录）。
  it('总览图与附录台账的版本标签等于发布清单，旧值残留即红', () => {
    type Module = { version?: string; baselineCommit?: string; activePatchCount?: string | number }
    const manifest = JSON.parse(readFileSync(resolve(root, 'RELEASE-MANIFEST.json'), 'utf8')) as {
      modules: Record<string, Module>
    }
    const teams = JSON.parse(readFileSync(resolve(root, 'team/version.json'), 'utf8')) as { base: string }
    const studioVersion = (JSON.parse(readFileSync(resolve(root, 'vendor/hermes-studio/package.json'), 'utf8')) as { version: string }).version
    const label = (caption: string) => {
      const match = html.match(new RegExp(`${caption} ([\\w.\\-]+)<`))
      expect(match, `总览图缺版本标签：${caption}`).not.toBeNull()
      return match?.[1] ?? ''
    }
    expect(label('人机界面')).toBe(manifest.modules.cockpit?.version)
    expect(label('组织控制')).toBe(manifest.modules['agent-teams']?.version)
    expect(label('本机执行')).toBe(manifest.modules.ycode?.version)
    expect(label('机制执行')).toBe(manifest.modules['yuan-skill']?.version)
    expect(html).toContain(`hermes-studio ${studioVersion}（ekko-studio）、hermes-agent ${teams.base}（NousResearch）`)
    const patchIds = readFileSync(resolve(root, 'zcode-patches/series'), 'utf8')
      .split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'))
      .map(name => name.slice(0, 3))
    expect(patchIds).toHaveLength(Number(manifest.modules.ycode?.activePatchCount))
    expect(html).toContain(`<b>基线 ${manifest.modules.ycode?.version}</b></td><td>${manifest.modules.ycode?.baselineCommit}；活跃补丁 ${patchIds.length} 枚（${patchIds[0]}—${patchIds[patchIds.length - 1]}）`)
  })

  it('启动器放行该页并保持只读安全边界', async () => {
    server = createTrainingServer()
    await new Promise<void>(resolveListen => server!.listen(0, '127.0.0.1', () => resolveListen()))
    const address = server.address()
    const port = address && typeof address !== 'string' ? address.port : 0
    const response = await fetch(`http://127.0.0.1:${port}/aistudio-complete-training-manual.html`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('content-security-policy')).toContain("connect-src 'none'")
    expect(await response.text()).toContain('人定方向，机器守门，AI 干活')
  })
})
