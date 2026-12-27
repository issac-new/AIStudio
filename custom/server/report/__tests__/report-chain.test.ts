import { describe, expect, it } from 'vitest'

import {
  GATE_VIEW_STEPS,
  MIN_ARTIFACT_VIEWS,
  checkFaceRateLine,
  checkFrameEvidence,
  checkEnvMasking,
  checkGateArtifacts,
  checkProductOutcomeGrid,
  checkQgateDiscipline,
  countArtifactViews,
  type StepBlock,
} from '../acceptance'
import { GOV_EVIDENCE_FILES, govEvidenceBlocks, maskEnvPaths, productOutcomeShots, qgateBlock } from '../evidence-blocks'
import { HARD_WORDS, checkCriteriaSection, checkFrameFunctionLabels, checkVisibleTextPlainLanguage } from '../report-language'
import { part1Skeleton, type RunFacts } from '../part1-skeleton'

/** run10 实测口径的步块样本（st-artifact 视图/无文件域声明两形态） */
function step(n: number, withView: boolean, withNoFileNote = false): StepBlock {
  const view = withView ? '<details class="st-artifact"><summary>📦 交付物</summary></details>' : ''
  const note = withNoFileNote ? '<p class="stat-note">📦 本步无文件域交付物——实际产出：评审卡 body。</p>' : ''
  return { n, html: `<article class="step">${view}${note}</article>` }
}

const RUN10_FACTS: RunFacts = {
  runId: '20261007-v8-run10',
  rfd: 'RFD-001',
  windowText: '10-07 01:21 → 10-07 14:29（约 13.1 小时）',
  featureFlags: '无特殊旗标',
  stepsDone: 25,
  gatesPassed: 6,
  firstPass: 4,
  issuesTotal: 22,
  disp: { 已修: 19, 观察: 6, 延后: 4 },
  typeTop: 'raci×4、anexec×3、report×2、dev×2、patch×1',
}

describe('报告验收断言（§5.4/§5.5 机器执法面，正本移植）', () => {
  it('六闸步全有视图/声明 → 过；步 15 双缺 → 打回', () => {
    const pass = checkGateArtifacts([
      step(7, true), step(15, false, true), step(18, true), step(19, true), step(20, true), step(24, true),
    ])
    expect(pass.ok).toBe(true)

    const fail = checkGateArtifacts([
      step(7, true), step(15, false), step(18, true), step(19, true), step(20, true), step(24, true),
    ])
    expect(fail.ok).toBe(false)
    expect(fail.missing).toEqual(['步15(G2 评审卡)'])
  })

  it('六闸步集与方案一致（7/15/18/19/20/24）', () => {
    expect(Object.keys(GATE_VIEW_STEPS).map(Number).sort((a, b) => a - b)).toEqual([7, 15, 18, 19, 20, 24])
  })

  it('承载率行：在位读数；缺位=违例；<4/5=预警不阻断', () => {
    expect(checkFaceRateLine('…产品面承载率 <b>5/5</b>（验收线 ≥4/5）…')).toMatchObject({ missing: false, n: 5, belowLine: false, ok: true })
    expect(checkFaceRateLine('…产品面承载率 <b>3/5</b>…')).toMatchObject({ belowLine: true, ok: true })
    expect(checkFaceRateLine('<p>无此行</p>')).toMatchObject({ missing: true, ok: false })
  })

  it('交付物视图计数达底线 15', () => {
    expect(MIN_ARTIFACT_VIEWS).toBe(15)
    expect(countArtifactViews('<div class="art-item">a</div><div class="art-item">b</div>')).toBe(2)
  })

  it('QGate 纪律：透传+来源分布=过；桶脏+报告侧"全绿"=违例；原文 <pre> 内的"全绿"不算', () => {
    const ok = qgateBlock('来源分布：核验 40/声明 3/降级 2/无信号 0')
    expect(checkQgateDiscipline(ok).ok).toBe(true)

    const dirtyButHonest = qgateBlock('来源分布：核验 40\n未验证声明：2\n——summary（原文措辞：全绿）')
    expect(checkQgateDiscipline(dirtyButHonest).ok).toBe(true) // "全绿"在 <pre> 原文内

    const dirtyClaim = '<details class="st-artifact st-qgate"><summary>来源分布随行</summary>' +
      '<div>QGate 已核验全绿</div><pre>未验证声明：2</pre></details>'
    expect(checkQgateDiscipline(dirtyClaim).ok).toBe(false)

    const noDist = qgateBlock('只有结论没有分布行')
    expect(checkQgateDiscipline(noDist).ok).toBe(false)
  })
})

describe('V8.4 截图红线（帧证据三断言——与 simharness A5d/A5g 双侧同语义）', () => {
  const fig = (src: string, cap: string) =>
    `<figure><img src="${src}"><figcaption><span class="shot-kind">界面实拍</span>${cap}</figcaption></figure>`

  it('① 步结果式/纯位序模板图注打回，画面描述式过', () => {
    expect(checkFrameEvidence(fig('screenshots/steps/7-op1-after.png', 'G1 冻结后（freeze 在仓）')).badCaptions)
      .toEqual(['「G1 冻结后（freeze 在仓）」步结果式'])
    expect(checkFrameEvidence(fig('screenshots/steps/25-op1-before.png', '① 操作前')).badCaptions)
      .toEqual(['「① 操作前」纯位序模板'])
    expect(checkFrameEvidence(fig('screenshots/steps/3-op1-before.png', '登录/账号面·前')).ok).toBe(true)
  })

  it('② 同源帧多处嵌入打回（run12 g1_frozen 双图注双嵌同型）', () => {
    const h = fig('screenshots/steps/g1_frozen-op1-after.png', '冻结要素页·后') +
      fig('screenshots/steps/g1_frozen-op1-after.png', 'G1 冻结后（另注）')
    expect(checkFrameEvidence(h).duplicatedSources).toEqual(['screenshots/steps/g1_frozen-op1-after.png'])
  })

  it('④b 隔离区帧嵌入打回；带图注补拍与正文提及不误杀（V8.4 §5.6 ⑩ 修订语义）', () => {
    // 隔离区帧（frames-degraded）出现在 src 或 figcaption → 违例
    expect(checkFrameEvidence(fig('frames-degraded/26-op1-after.png', '报告面·后')).backfillMarker)
      .toBe('frames-degraded')
    expect(checkFrameEvidence(fig('screenshots/steps/26-op1-after.png', '补拍帧归档 frames-degraded 目录')).backfillMarker)
      .toBe('frames-degraded')
    // 修订解禁面：带时点图注的准确补拍帧合规（晚拍降级归 ③ 侧）；正文提及目录名=合法 provenance
    expect(checkFrameEvidence(fig('screenshots/steps/26-op1-after.png', '报告面·后（补拍 15:01）')).backfillMarker)
      .toBe(null)
    expect(checkFrameEvidence('<div>叙事提及 收尾后补拍 说明</div>').backfillMarker).toBe(null)
  })

  it('正向三断言零误杀', () => {
    const h = fig('screenshots/steps/20-op1-before.png', '发布面板·前') +
      fig('screenshots/steps/20-op1-after.png', '发布面板·后')
    expect(checkFrameEvidence(h)).toMatchObject({ badCaptions: [], duplicatedSources: [], backfillMarker: null, ok: true })
  })
})

describe('证据透传块（导出件原文，禁手抄）', () => {
  it('QGate 块含来源分布要求与原文转义', () => {
    const h = qgateBlock('来源分布 <x>')
    expect(h).toContain('st-qgate')
    expect(h).toContain('来源分布')
    expect(h).toContain('&lt;x&gt;')
  })

  it('治理证据块三件清单与步号一致（23=事故汇编，24=对账+损益表）', () => {
    expect(GOV_EVIDENCE_FILES[23]!.map((i) => i.file)).toEqual(['incident-report.md'])
    expect(GOV_EVIDENCE_FILES[24]!.map((i) => i.file)).toEqual(['autonomy-reconcile.txt', 'virtual-pl.txt'])
    const h = govEvidenceBlocks([
      { label: '事故报告汇编（导出件）', raw: '# 事故报告\n要素 1' },
      { label: 'AI 虚拟损益表（导出件）', raw: 'orchestrator 交付 116 件' },
    ])
    expect((h.match(/st-gov/g) || []).length).toBe(2)
    expect(h).toContain('orchestrator 交付 116 件')
  })
})

describe('PART1 五段式骨架（数字实测槽+语境 TODO）', () => {
  it('run10 口径数字全嵌入，合并槽保持原样', () => {
    const h = part1Skeleton(RUN10_FACTS)
    expect(h).toContain('26 步 25/26 落盘')
    expect(h).toContain('六闸 6/6 过，首过 4/6')
    expect(h).toContain('问题单 22 项（DISP：已修 19，观察 6，延后 4）')
    expect(h).toContain('raci×4、anexec×3')
    expect(h).toContain('{{run_id}}')
    expect(h).toContain('{{n_frames}}')
    expect(h).toContain('{{uniq_note}}')
    expect(h).toContain('{{ch0}}')
    expect((h.match(/【TODO/g) || []).length).toBeGreaterThanOrEqual(3)
  })
})

describe('2026-10-11 同步轮：宿主脱敏+产品成效系列版面（§5.4.3/§5.4.4）', () => {
  it('maskEnvPaths：家目录/外置卷 → 占位形；正常文本不动', () => {
    expect(maskEnvPaths('留存 /Users/sampleuser/x/a.md 与 /Volumes/samplevolume/y/b.txt')).toBe('留存 [宿主家目录]/x/a.md 与 [宿主卷]/y/b.txt')
    expect(maskEnvPaths('PO20261011 已支付')).toBe('PO20261011 已支付')
  })
  it('qgateBlock/govEvidenceBlocks 透传时自动脱敏', () => {
    expect(qgateBlock('/Users/sampleuser/log.txt 内容')).not.toContain('/Users/')
    expect(govEvidenceBlocks([{ label: 'L', raw: '/Volumes/nvme/out.txt' }])).not.toContain('/Volumes/')
  })
  it('productOutcomeShots：四列网格容器+短图注', () => {
    const html = productOutcomeShots([{ file: 'cashier-p1-order.png' }, { file: 'cashier-p2-paid.png' }])
    expect(html).toContain('class="po-shots"')
    expect(html).toContain('src="product-outcome/cashier-p1-order.png"')
    expect(html).toContain('>cashier-p1-order（未标注）</figcaption>') // 无 label 回退=文件名+未标注（A11 点名对象）
  })
  it('checkEnvMasking：泄漏即违例（A9 等价）', () => {
    expect(checkEnvMasking('<p>/Users/sampleuser/a</p>').ok).toBe(false)
    expect(checkEnvMasking('<p>干净</p>').ok).toBe(true)
  })
  it('checkProductOutcomeGrid：成效帧在位须四列网格+图注', () => {
    const bad = '<figure><img alt="产品功能实证 x"><figcaption></figcaption></figure>'
    expect(checkProductOutcomeGrid(bad).ok).toBe(false)
    const good = productOutcomeShots([{ file: 'cashier-p2-paid.png' }])
    expect(checkProductOutcomeGrid(good).ok).toBe(true)
    expect(checkProductOutcomeGrid('<p>无成效节</p>').ok).toBe(true)
  })
})

describe('2026-10-11 判据具体化轮：语言执法面（A10/A11/判据块 与 simharness 一致）', () => {
  it('词表同步：从 jargon-check.py 解析 HARD ≥60 词（单一事实源防漂移）', () => {
    expect(HARD_WORDS.length).toBeGreaterThanOrEqual(60)
    expect(HARD_WORDS).toContain('落键')
    expect(HARD_WORDS).toContain('闭环')
  })
  it('checkVisibleTextPlainLanguage：折叠区豁免、正文黑话即违例', () => {
    const bad = '<p>本步落键完成闭环</p>'
    expect(checkVisibleTextPlainLanguage(bad).ok).toBe(false)
    const folded = '<details><summary>x</summary><pre>落键 落库 记单</pre></details><p>这步把状态写好了</p>'
    expect(checkVisibleTextPlainLanguage(folded).ok).toBe(true)
  })
  it('checkCriteriaSection：标准条目+判定证据行缺一即不过', () => {
    const good = '<div>合格线——做成什么样算合格</div><ul><li>单测全绿</li></ul><div>判定证据：交付物实物核对 2/2 件模版符合</div>'
    expect(checkCriteriaSection(good).ok).toBe(true)
    expect(checkCriteriaSection('<div>合格线</div><ul><li>a</li></ul>').ok).toBe(false)
    expect(checkCriteriaSection('<ul><li>a</li></ul><div>判定证据：本步无文件域工件</div>').ok).toBe(false)
  })
  it('checkFrameFunctionLabels：alt 空/图注裸文件名=违例；功能标注过', () => {
    const bad = '<img src="a.png" alt=""><figcaption><span class="shot-kind">功能实证</span>cashier-p1-order（未标注）</figcaption>'
    expect(checkFrameFunctionLabels(bad).ok).toBe(false)
    const good = productOutcomeShots([{ file: 'cashier-p2-paid.png', label: '微信开发者工具·支付成功' }])
    expect(checkFrameFunctionLabels(good).ok).toBe(true)
  })
  it('productOutcomeShots：带 label 的帧 alt/图注同用功能语义', () => {
    const html = productOutcomeShots([{ file: 'x.png', label: '支付宝开发者工具·收银台首页' }])
    expect(html).toContain('alt="支付宝开发者工具·收银台首页"')
  })
})

