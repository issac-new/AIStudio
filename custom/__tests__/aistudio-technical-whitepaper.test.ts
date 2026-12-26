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

/* ---------- 证据出处的解析 ---------- */

/** 出处核对读被引文件的根目录。默认是仓根；变异探针用环境变量指向仓外的副本目录，
 *  让核对去读插过空行或改过关键词的副本，被核对的白皮书始终读仓内这一份。
 *  副本目录只需放被变异的文件（如 docs/DESIGN.md），其余文件回落仓根。 */
const citationRoot = process.env.AISTUDIO_WHITEPAPER_CITATION_ROOT
  ? resolve(process.env.AISTUDIO_WHITEPAPER_CITATION_ROOT)
  : root
const readCited = (rel: string) => {
  const shadowed = resolve(citationRoot, rel)
  return readFileSync(existsSync(shadowed) ? shadowed : resolve(root, rel), 'utf8')
}

/** 被引文件里的一到多行，行号从一开始、含首尾。 */
type Span = { start: number; end: number }

type Heading = { line: number; level: number; title: string }

/** 比对前折掉全部空白：被引段落怎么折行、怎么缩进，都不影响关键词命中。 */
const squash = (text: string) => text.replace(/\s+/g, '')

/** 跨文档锚点（交互件检查器）要求井号后到空白为止，指向培训手册的出处写 slug 形态：
 *  标题小写、去标点、空格折连字符。与人类可读的标题写法两套都认，比对前各折各的。 */
const slugOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-')

/** Markdown 的标题行（位置、层级、标题文字）。代码围栏里的井号行是注释，不算标题。 */
function scanHeadings(lines: string[]): Heading[] {
  const headings: Heading[] = []
  let fence: string | null = null
  lines.forEach((line, index) => {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? null
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null
      return
    }
    if (marker) {
      fence = marker
      return
    }
    const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
    if (match) headings.push({ line: index + 1, level: match[1]!.length, title: match[2]! })
  })
  return headings
}

/** 按标题找出所在节的范围：从标题行起，到下一个同级或更高级标题之前。
 *  标题可以只写前半截（设计正本的标题常带日期或批次的括注），但前缀必须只对一个标题成立。 */
function sectionSpan(lines: string[], title: string): Span | string {
  const headings = scanHeadings(lines)
  let hits = headings.filter(heading => heading.title === title || heading.title.startsWith(title))
  if (hits.length === 0) {
    // 标题写法没对上时按 slug 再对一遍（只认唯一命中，对上多个章节走下面的多命中报错）
    hits = headings.filter(heading => slugOf(heading.title) === slugOf(title))
  }
  if (hits.length === 0) return `找不到标题「${title}」`
  if (hits.length > 1) {
    return `标题「${title}」对上多个章节：${hits.map(hit => `第 ${hit.line} 行「${hit.title}」`).join('、')}`
  }
  const hit = hits[0]!
  const next = headings.find(heading => heading.line > hit.line && heading.level <= hit.level)
  return { start: hit.line, end: (next?.line ?? lines.length + 1) - 1 }
}

/** 把一条出处解析成被引文件里的范围。Markdown 文档按章节标题取范围，带了定位标识符的
 *  还要求标识符在该节出现；代码与配置文件没有章节，锚点是代码标识符，范围取整个文件。 */
function resolveCitation(lines: string[], path: string, anchor: string, near?: string): Span | string {
  if (!path.endsWith('.md')) {
    return squash(lines.join('\n')).includes(squash(anchor))
      ? { start: 1, end: lines.length }
      : `找不到标识符「${anchor}」`
  }
  const span = sectionSpan(lines, anchor)
  if (typeof span === 'string') return span
  if (near && !squash(lines.slice(span.start - 1, span.end).join('\n')).includes(squash(near))) {
    return `章节「${anchor}」里找不到「${near}」`
  }
  return span
}

/** 出处登记：键是白皮书里写的出处（路径#章节标题或代码标识符，可带 @定位标识符），
 *  值是这条出处要证明的原文片段，每条都必须落在解析出的范围内。
 *  被引文档改了行数不用动这张表；改了标题、删了机制或换了说法，对应条目才会转红。 */
const EVIDENCE: Record<string, readonly string[]> = {
  // ---- 白皮书第 1 章：为什么存在 ----
  'docs/DESIGN.md#1.3 要解决的外部问题': ['完成声明与客观状态可能不一致', '用隔离推演验证流程、角色和质量门', '项目知识依赖个人经验'],
  'docs/DESIGN.md#1.4 目标与产品边界': ['需求可追踪，协作可授权，执行可验证', '不承诺无人监督的自主交付', '已否决的方向不再重开'],
  'docs/DESIGN.md#1.5 设计原则与公理': ['证据先于声明', '单一事实源', '新规则先影子运行', '受管迁移与保留'],
  'docs/DESIGN.md#1.7 事实优先级': ['当前代码、配置、测试和真实运行证据决定实际行为', '旧设计稿只用于理解决策来路', '结构已经归一'],
  'docs/DESIGN.md#3.10 五类治理接口': ['机械机制负责常规检查', '决策接口', '使用接口', '风险接口'],

  // ---- 白皮书第 2 章：系统由哪些部分组成 ----
  'docs/DESIGN.md#1.1 系统定义': ['系统由五个组件构成', '当前 27 个：8 个必需团队', '不能当作现役名册', '细致的分层见 3.1'],
  'docs/DESIGN.md#3.1 分层协作与总体协作': ['第 1—6 步形成并下发任务', '第 13—15 步完成独立复审、状态回流和治理升级', 'Matrix 位于可选协作分支', '读模型从权威来源取数'],
  'docs/DESIGN.md#3.2 三层职责与边界判据': ['| 产品面 | Vue、Koa、Electron', '| 运行面 | hermes agent、Matrix、看板、Ycode', '| 能力层 | swarm-yuan 生成器', '四条边界判据'],
  'docs/DESIGN.md#3.8 运行与发布视图': ['运行时包含五个组件，发布时按四个模块组织', 'Matrix 是外部基础设施，不作为本项目的独立发布模块', 'Electron 桌面构建是可选发布能力'],
  'docs/DESIGN.md#3.6 编排域': [
    '`UNIQUE(source_id, external_id)` 去重',
    '订阅只投递上下文，不授予授权',
    '四值 `accept/stop/ignore/unavailable`',
    '`decisionId + ticketId + scope + strength + policyVersion + expiresAt`',
    '不复制前两者的状态机',
    '默认 `observe`，只记录不执行',
    '只落证据，不移卡、不阻断、不派智能体会话',
  ],
  'custom/server/orchestrator/admission.ts#defaultCells': ["'accept'", "'ignore'", "'observe'", 'off 不评估 / observe 只记录 / auto 正向即接单'],
  'docs/DESIGN.md#3.9 权威数据源与跨域契约': [
    '| 任务与责任 | kanban SQLite',
    'OutcomeContract/事件台账/测量/结算唯一正本',
    '工程完成≠业务达成',
    '任务经 `tasks.outcome_id` 关联不双写',
    '七条跨域契约',
    '| 命令行与自动化 |',
  ],
  'docs/DESIGN.md#4.6 治理与审计': [
    '门关一律 404',
    '执行前记 intended，进入外部系统后记 sent',
    '超时或断线只留 sent、不推断 failed',
    '要求先核对退款单、消息 id、PR 等外部真实状态，禁止直接重放',
    '模型请求的硬准入尚未接到 Hermes 请求咽喉',
    '审批凭证带范围和有效期',
    '模拟审批标明代理身份，不计入真人净额',
  ],

  // ---- 白皮书第 3 章：三种工作模式 ----
  'docs/DESIGN.md#2.5 全流程推演': [
    '26 个步骤和六道质量门',
    '| G1 需求冻结',
    '| G6 复盘',
    '每道质量门都要呈现判据原文、判词来源和当前证据',
    '不能通过拆门、改标签或沿用旧轮 PASS 放行',
    'G5 采用三条取证线',
    'append-only',
    '零变化校验',
    '不得笼统写「全部实拍」',
    '判分器未校准阶段只开观察态',
    '不回退到脚本预写的任务书',
  ],
  'docs/USAGE.md#2、三种工作模式怎么走': [
    '只完成路由解析、不自动发送消息',
    '默认关闭电脑操作',
    '内置默认值不等于会话已获得执行授权',
    'G1 需求冻结、G2 架构评审',
    '保留截图的相对路径',
    '是否出了报告、六道质量门是否全过、机制是否真的生效',
  ],
  'custom/server/governance/lifecycle/release-state.ts#ReleaseState': [
    "'draft' | 'pending' | 'approved' | 'rejected' | 'released'",
    'draft --submit--> pending --approve--> approved --release--> released',
    'rejected（终态',
    'append-only',
  ],
  'simharness/mux/frame-verify.py#main': ["f'{key}-op1-after.png'", "f'{key}-op1-before.png'", '-op1-before.png.invalid', '退出证据池', "'why': '缺帧'"],

  // ---- 白皮书第 4 章：一次任务怎样从需求走到发布 ----
  'docs/DESIGN.md#4.2 消息、调度与看板状态机': [
    '每个运行节点一个 gateway 复用多个 profile',
    '`approvals/human-gate.json`',
    '同一张有效授权才不会随派单档位的变化时隐时现',
    '派单器自带卡死告警',
    '有卡在等人批准的那些拍不算卡死',
    '状态词表只有一个正本',
    '`artifacts_produced`',
    'handoff_autofilled',
    'AI 五问准入',
    '`HERMES_DISPATCH_READINESS_ENFORCE=1`',
    '认领锁与心跳防止重复执行',
  ],
  'docs/DESIGN.md#2.7 设置与权限': ['组织关键权限变更需要双人会签', '`[BREAK-GLASS]`', '同一配置只能有一个编辑归属'],
  'docs/manuals/aistudio-training-and-user-guide.md#81-独立评审看什么': ['评审 actor 与实现者不同', 'director-proxy 都不算独立真人批准'],
  'docs/manuals/aistudio-training-and-user-guide.md#86-humangate-怎样核验': ['`requestedBy != decidedBy`、`deciderMode=human`、`strength=explicit`', '不等于证明第二名真人', '不要到各个档位目录里分别找'],
  'docs/DESIGN.md#2.6 专题工作台与治理视图@纠偏提取': [
    '团队级硬约束按列或角色命中即注入，封顶 5 条',
    '纠偏提取（`POST /api/constraints/extract`，超管）',
    '代批、自动放行、没记模式下自批与登记为代理的裁决不算人的话',
    '人改写陈述、收窄适用列并启用后才注入',
    '删过的候选不再提，不改派单默认行为',
  ],
  'runtime/hermes_cli/kanban_db.py#_stage_completion_artifacts': [
    '{"dir", "worktree"}',
    'is_relative_to(persistent_root)',
    'not src.is_file()',
    'KANBAN_ATTACHMENT_MAX_BYTES',
    'ArtifactPreservationError',
    '_discard_staged_copies',
  ],
  'docs/manuals/aistudio-training-and-user-guide.md#26-完成交接要带哪三样': [
    '产出了什么（制品清单 `artifacts_produced`）',
    '发现了什么（问题清单 `findings`）',
    '决定了什么（取舍记录 `decisions`）',
    '`handoff_autofilled`',
    '按引用登记为附件，不复制',
    '不等于内容合格',
  ],
  'docs/DESIGN.md#4.4 验证与证据': [
    '`independent` 要求完成时附逐条验收报告',
    '通过、不通过、不适用或未能核验',
    '审查者不能是执行者',
    '带未能核验项的报告不能完成',
    '打回返修默认最多 5 轮',
    '`delivery_version_stale`',
    '| outcome-supported |',
    '豁免只适用于非准出检查；准出门失败、证据不足或存在反证不得豁免',
    '完成声明必须同时携带提交号与任务卡号',
  ],
  'docs/DESIGN.md#3.11 运行证据闭环': [
    '`custom/server/delivery-contract/`',
    '六种交付形态映射到四种证据种类',
    '`runtime-proof.json`',
    '`launchOk:false`',
    '默认关闭',
    '168 小时',
    '`runtime_evidence_missing`',
    '走返工',
    '`runtime_evidence_unavailable`',
    '走升级',
    '单测全绿不等于可运行，证据先于声明',
  ],
  'docs/manuals/aistudio-training-and-user-guide.md#82-批准状态迁移和完成总结 @delivery_version_stale': [
    '验收报告绑定送审时的交付版本',
    '旧报告随之失效',
    '`delivery_version_stale`',
    '实现方改完卡片后重新送审',
    '审查者不能是执行者',
  ],
  'docs/manuals/aistudio-training-and-user-guide.md#97-新建循环必须配自检': [
    '至少配一种自检',
    '人工批准不能替代自检',
    '绕过页面直接调接口也会被拒绝',
    '返工',
    '升级给人',
    '等待人工批准',
    '不会悄悄放行',
  ],
  'custom/server/loop/engine/verification-policy.ts#ACTIONS': [
    "human_approval_required: 'wait'",
    "programmatic_failed: 'repair'",
    "runtime_evidence_missing: 'repair'",
    "runtime_evidence_unavailable: 'escalate'",
    "judge_unavailable: 'escalate'",
  ],
  'docs/DESIGN.md#3.6.1 Always-on 运行面': [
    '`outbox`／判定无需通知 `silence`／延迟调用 `deferred`',
    'chat 回合不入三态',
    '`dedupeKey` 六小时幂等',
    'critical 豁免',
    '安静时段/日 8/时 3',
    '唤醒**原会话**，不是新开 cron 会话',
    '会话忙顺延，失败三次转',
  ],
  'docs/DESIGN.md#4.8 评测、记忆与经验回流@standing agenda': [
    'critical 与安全告警不受节流',
    'standing agenda 承载：立案必须写委托目标与证据锚点',
    '不直接动看板或唤醒 agent，恢复由人确认',
    '都落 append-only 台账',
    '反馈只呈报不改用户显式配置',
    '不再换说法重劝',
  ],

  // ---- 白皮书第 5 章：怎样使用成熟组件 ----
  'skills/swarm-yuan/SKILL.md#工作原则（生成与使用共用）@拼装式开发': [
    '既有稳定单元拼装 + 最小新增胶水',
    '禁止重复造轮子、侵入式重构',
    '组件库清单就是拼装零件的总目录',
  ],
  'skills/swarm-yuan/SKILL.md#生成流程总览（Step 1-13）@探查仓库': ['| 3 | 探查仓库 | 三路并行子代理', '组件库清单', '调用链', 'recipes 任务配方五要素', '| 7 | AI 填充全部文件'],
  'skills/swarm-yuan/SKILL.md#用户使用@七层下探': ['先查 recipes 配方与 §A 同类功能', '组件库清单定位既有组件', '七层下探找可复用件，都落空才新增'],
  'skills/swarm-yuan/SKILL.md#反馈回路（技能随项目生长）': ['按 exploration-guide §D 局部重探查，清单单条更新', '条目骤降超 50% 拒写保留旧版', '指纹只看结构'],
  'docs/DESIGN.md#4.3 编码执行与模型路由': [
    '`zcode` 是 ACP provider 与桥标识，不足以证明实际引擎身份',
    '不经过这套引擎校正',
    '`engine_bin` 路径与实际引擎版本或日志',
    '设计、开发、代码审查和裁决使用主模型',
    '只有输出可由机械检查验证且不涉及架构判断的任务，才允许使用辅助模型',
    '不能仅为了省成本而降档',
    'cc-switch 在线是内嵌 Agent 的运行前置条件',
    '技能发现不等于已验证，编码前不一定完成装载和调用',
  ],
  'docs/DESIGN.md#4.7 项目技能、知识与成本': [
    '宿主发现技能文件不等于技能已验证，也不等于技能参与了本次编码',
    'ACP 驱动也没有独立技能检查',
    '工程上下文按四层计',
    '`.qgate/reads.jsonl`',
    '读数只用于趋势判断，不参与结算',
    '退役资产先归档并保留召回路径',
    '`rejected` 事件',
    '不等即 409 且不落盘',
  ],
  'docs/DESIGN.md#4.7 项目技能、知识与成本@code-facts.ts': [
    '运行期的代码知识事实层从选定源码范围实时确定性抽取静态拓扑',
    '环境变量→符号映射',
    '不落盘快照',
    '`custom/server/knowledge/knowledge-tree.ts`',
    '知识中间层按可选专家骨架与算法目录树组织，按预算渐进展开',
    '`custom/server/knowledge/runtime-facts.ts`',
    '都带「来源文件:行」锚点，敏感原文不外泄',
    '全部只读',
  ],
  'docs/DESIGN.md#4.7 项目技能、知识与成本@contextshare/': [
    '团队上下文共享线',
    '个人默认私有与本人显式共享池、共享前密钥拒绝闸',
    '规格决策与被否/未决只读投影',
    '服务端确定性知识编译',
    '页冲突尾注与人工结论写保护',
    '默认停用约定候选卡与 14 天盘点 dry-run',
    '只读或手动触发',
  ],

  // ---- 白皮书第 6 章：产品功能怎样对应交付主线 ----
  'custom/server/harness/workbench/loop-review.ts#perTaskReadings': [
    '平均提升＝（修好题数 − 弄坏题数）÷ 对比题数',
    '新伤害',
    '没预计到却修好',
    '只看首样本',
    '不据此拦截',
    '评估条件不同，逐题对比仅供参考',
  ],
  'docs/USAGE.md#2.4 治理与改进': [
    '评测前预测（可选）',
    '提交后不可改',
    '新基线也必须包含这些题',
    '平均提升',
    '原因归属',
    '`HARNESS2_APPLY=1`',
    '看到未评估就是没评估过，不是通过',
  ],
  'docs/DESIGN.md#4.8 评测、记忆与经验回流@probation': [
    'probation，20 任务窗／最少 5 样本',
    '不注入就没有效果数据',
    'α=0.05 单侧只测劣化',
    'effect_unknown 挂人工',
    '晋级判定要拿得出三类相互独立的证据',
    '评测采样默认 k=3',
    '晋级裁决按字典序分层',
    '任何成本收益抵消不了安全或质量 fail',
    '递归深度锁 1',
    '工作台导出结构化建议产物',
    '被否决的提案带原因归属（提案自身、外部环境、判不清）',
    '「预计修好且真修好」「预计修好但仍没通过」「没预计到却修好」三组',
  ],
  'custom/server/expcandidates/probation.ts#Z_ALPHA_ONE_SIDED_0_05': ['缺省 20/5', 'α=0.05 单侧', '只测劣化', 'probation_regression', '二次仍不足 effect_unknown', '挂人工'],
  'docs/DESIGN.md#4.8 评测、记忆与经验回流@EVAL_JUDGE_ARBITER_MODEL': [
    '初始多裁判未决（平票、灰区、缺席）的断言可配独立终审模型',
    '默认关闭',
    '终审只问未决断言并留痕 `arbitration`',
    '失败或灰区保持 unknown',
    "`ignored: 'same_as_judge'`",
    '同一问句重问不是第二意见',
    '本机判定后端是确定性的，终审与分数波动只对随机性或多裁判后端有效',
    '报告分数波动',
    '无读数缺省，不进入判词与门禁',
  ],
  'custom/server/bpa/bpa-admission.ts#ADMISSION_RULES': [
    "'OWNER_MISSING'",
    "'NO_BASELINE'",
    "'DATA_UNLAWFUL'",
    "'MAJOR_UNREVIEWED'",
    "'业务主责'",
    "'可比基线'",
    "'数据合规'",
    "'重大影响复核'",
    "'undetermined'",
    '不打分、不加权、不排序',
    '在岗名单由调用方传入',
  ],
  'docs/DESIGN.md#3.13 用例分诊就绪与验收锁定': [
    '「开建就绪」五类三态检查（到位／有日期／缺）',
    '分离「该不该做」与「准备好没有」',
    '先排除其他方案首问命中 Redirect',
    '以结论文本表达、不建对象',
    '现状／目标流程两摘要（asIs／toBe）合并门禁',
    '结果合同自 observing 起验收线冻结',
    '两段式——责任人发起提案、验证责任人以本人登录身份联签后才落账，请求体里的联签字符串不算数',
    '提案后合同版本前进即过期须重提',
  ],
  'docs/DESIGN.md#2.6 专题工作台与治理视图': [
    '任务卡、看板事件、证据、评测、评审、计划、图运行、trace 和泳道时间线九面',
    '不把“未建立关联”误报成“没有产物”',
    'FIBO 表只把概念与设计规格的提及关系作为读侧投影',
    '缺口只表示「有需求且完全无供给」',
    '部分达成不算成功',
    '`measure/*` 只进学习看板，`settle/*` 只进分配口径',
    '自主运营比例、人机配比、单任务人时、返工率',
    '判「无法评估」',
    '每个指标须登记「它改变过哪个决策」',
    '准入只披露不设门',
    '由在岗自然人签署「进入试点」或「暂缓」',
    '单位成本可得率',
  ],
  'docs/DESIGN.md#4.6 治理与审计@执行单元责任台账': [
    '每个 AI 执行单元在身份册登记户口与责任卡',
    '顶岗型的复核人必填且不得与主责任人为同一人',
    '顶岗型不得低于二级',
    '或由在岗自然人署名豁免理由，方可恢复运行',
    '就绪度只记录，不评分、不排序、不进绩效',
    '未声明类型的单元不得准入',
  ],
  'docs/DESIGN.md#3.12 域上下文就绪度': [
    '`team/shared/domain-registry.yaml`',
    '按三轴算指针可达性',
    '记「未验证」而不是「缺失」',
    '读数只证明指针可达，不评内容质量',
    '不阻断派单、不新增门',
    '`available:false`，工作台不显示零值假象',
  ],
  'docs/DESIGN.md#4.6 治理与审计@decision-rights.ts': [
    '判断权地图把执法门判定顺序上的每类判断由谁做、边界在哪、超出怎样上报、谁负责汇成一张表',
    '`GET /api/harness/decision-rights`',
    '判定函数与配置，不另设判断权配置，执法门不查的机制不进地图',
    '判断负载读数从执法决策账统计',
    '人审需求、按规则与按会话的集中度、风暴候选、待处理积压时长与人否决留理由的比例',
    '`GET /api/harness/approval-oversight`',
    '测不到的维度在读数里明说，来源读不到时标「读不到」而不显示成 0，不改执法、审批与阶梯的行为',
  ],
  'docs/DESIGN.md#4.6 治理与审计@requirement-autonomy.ts': [
    '需求自主完成率读数把「一个需求的全链路人工介入不超过 10 次」按看板任务与发起会话两种口径并排算出',
    '`GET /api/harness/requirement-autonomy`',
    '介入只数可观测的四个信号（停下等授权、需要人输入、登记为人的操作、人在根会话里发的消息）',
    '自主完成率超过 90% 全托管、超过 70% 半托管',
    '两个口径不合成一个数',
    '样本不足不出比例，会话库读不到时明说偏乐观，不改派单、审批与阶梯的行为',
  ],
  'docs/DESIGN.md#2.8 对象、控制面与呈现的整合边界': ['正文以 14px 为主，辅助文字不低于 12px', '主要动作提供 40–44px', '错误、部分可用与陈旧数据必须如实标注，不得冒充空态'],
  'docs/DESIGN.md#2.9 全局视觉皮肤': ['科技感青蓝系', '用户 accentColor 定制仍优先于皮肤 base', 'Agent 侧（A2UI 协议）依旧无任何颜色/主题控制面，视觉全归宿主'],

  // ---- 白皮书第 7 章：四性怎样贯穿全流程 ----
  'custom/server/governance/lifecycle/ac-trace.ts#parseAcceptanceCriteria': [
    '每条 AC 至少绑定 1 个用例（未绑定 → ac-unbound）',
    'ac-no-result',
    'ac-failed',
    'export function parseAcceptanceCriteria',
    'export function parseCaseBindings',
    '同号重复只认首条',
    '不猜语义',
    'orphanCases',
  ],
  'custom/server/governance/posture-admission.ts#POSTURE_POLICY_MODES': [
    "['report', 'require-for-gate', 'strict']",
    'governed/',
    'bare 姿态',
    'report（默认）',
    '始终放行；blockers 恒空',
    '解除路径写进 blocker 文本',
    'policyInvalid=true 显式暴露',
  ],
  'custom/server/handoff/stage-keys.ts#STAGE_KEY_NAMES': [
    "['req-frozen', 'design-approved', 'dev-done', 'verify-done']",
    'commitAnchors: string[]',
    'notDone: string[]',
    '写"无"而不是留空',
    'sha256?: string',
    '给了就必须一致，不给只校验存在性',
  ],
  'custom/server/trust/independence.ts#INDEPENDENCE_POLICIES': [
    "['report', 'require-for-verified']",
    'independent',
    'same-model',
    'unknown',
    '只存摘要不存原值',
    '取不到指纹时不猜成独立',
  ],
  'docs/DESIGN.md#2.3 协作、审批与检索': [
    '它只回答「这一步该不该付一次模型调用」',
    '固化只认 3 次独立模型调用一致（缓存重放不算证据），人工翻案或版本变化立即失效',
    '条目超过 30 天未再验证自动过期',
    '`TRG_FASTPATH=1` 启用快路径',
    'action_gate.mode 为 enforce 的档位真拦',
    '其余档位走默认 shadow',
    '按受信任的白名单组件渲染原生界面',
    'Agent 不能发送 HTML、脚本或任意样式',
  ],
  'docs/DESIGN.md#2.6 专题工作台与治理视图@自治刻度与责任边界': [
    'AL0–AL5 自主等级、60 分线（验收判据、真实样例、停止条件）、抽样审计比例与人工策略扫描',
    'AL5 不是禁止项而是条件项',
    '停止条件为空即判',
    '高风险批准须两个不同签署人',
    '`waiver=single-operator` 显式豁免',
    '被拦下的那次尝试本身即第一签',
    '也不猜档位，响应里明示不覆盖范围',
  ],
  'docs/DESIGN.md#4.9 安全、自主与供应链边界': [
    '显式置 0 才关闭',
    'strict 姿态仍须显式开启',
    '执法内部异常按 fail-open 处理',
    '| T3 重大后果人责',
    '| L5 推断目标',
    '长期目标默认超过 7 天未复核时压回起草',
    '目标漂移不能由单次审批豁免',
    '执法门默认关闭，只有显式开启才拦截',
    '三者取最严',
    '不能用高自主性绕过 T3',
    '命令行技能工具和 ZCode 的技能工具没有 Studio 用户身份，不受此表约束',
    '回环四闸',
    '有效 web 登录会话',
    '未登录只回非敏感元数据',
    '越权返回 403',
  ],
  'docs/DESIGN.md#6.4 实现边界与开放问题': [
    '未列入“已验证”的能力，不能当作已交付',
    '| 引擎身份 | 委托脚本与直接 `acp_send` 的引擎解析不同',
    '| 技能先行 | 提示词纪律与独立生成端点并存，ACP 未全程机械保证',
    '| SIM 只读 | 观察端点与部分守卫已存在，批量和注意力入口有缺口',
    '| 真实 ACP 回合 | 技能生成与发现已验证；装载、编码前调用和真实 ACP 回合未验证',
    '| 长期记忆 | 写入、保留和受控注入的全链未验证',
    '| 主动性执行 | 两轴判定与页签已接线，执法门默认关闭',
    '未登记写面默认 403',
    'architecture.fitness=arch:check 四规则基线棘轮、schema.migration-safety=五 SQLite 库升级复演',
    'L5.technical-debt=债务登记簿 `.qgate/registers/debt.json`',
    'waived/CONDITIONAL/缓存/过期全拦',
    '正式打包前须工作树干净',
    'EvalRun 可选绑定 Outcome 当前版本，Attempt 持久化 RunManifest×trace 的实际模型证据',
    '本批只做离线判分与比较，不做真实换模或自动路由',
    '缺证据一律 unavailable，不补零',
    '零扫描即失败',
    '合并档的 `build` 面改跑完整构建',
  ],
  'docs/DESIGN.md#4.8 评测、记忆与经验回流@codePositions': [
    '检查点带代码位置',
    '`codePositions`',
    '分叉时先按提交号重建工作树',
    '重建失败整体拒绝',
    '源树的未提交改动不恢复，只在分叉事件与副本里标明',
  ],
  'docs/DESIGN.md#4.8 评测、记忆与经验回流@Hindsight': [
    '团队长期记忆即唯一长期记忆通道：Hermes MemoryProvider 链上唯一 provider=Hindsight',
    'bank 按机器与 profile 分区',
    'Ekko 双记忆面（runtime 记忆与',
    '未登记或未经批准的记忆不得作为事实注入新任务',
    '长期记忆从写入到受控注入的完整链路未验证',
    '记忆分三层：个人随身笔记、团队长期记忆（Hindsight）和会话库',
  ],

  // ---- 白皮书第 8 章：构建、部署、升级和运维 ----
  'docs/DESIGN.md#5.1 两类改造与注入': [
    'A 类改造只新增 `custom/`、注册表或配置，不变更上游文件',
    'B 类改造需要改变上游行为，必须进入对应补丁序列',
    '注入态的 `vendor/` 文件不得手改',
    '回滚该通道本次会话已改的文件，',
    '不把半套注入当成完成',
    '注入清单 v2',
    '验收仍须检查目标代码和实际运行，不能只看清单状态',
    '是两个口径，不能互相替代',
  ],
  'docs/manuals/aistudio-operations-reference.md#3.2 首次注入与依赖安装@环境快照': [
    '运行中的网关并不从安装目录加载代码',
    '快照是安装目录工作区的一份拷贝',
    '只部署再重启网关，运行的仍是旧代码',
    '仓内没有刷新快照的脚本',
    'lsof -a -p',
    'environments/',
    '--export-host-patch --write',
  ],
  'docs/DESIGN.md#4.5 发布与生产运维': [
    '进入观察窗',
    '紧急止血可以先执行，但必须补齐授权、验证和复盘',
    '网关进程内另有一个循环看门狗',
    '此时延后处置并把连续计数清零',
    '重启进同一台过载的机器只会反复重启',
    '运维人员不评价自己实施的变更',
  ],
  'runtime/gateway/shutdown_watchdog.py#DEFAULT_LOOP_WATCHDOG_INTERVAL_S': [
    'DEFAULT_LOOP_WATCHDOG_INTERVAL_S = 30.0',
    'DEFAULT_LOOP_WATCHDOG_MAX_STRIKES = 3',
    'DEFAULT_LOOP_WATCHDOG_HOSTILE_LOAD_FACTOR = 2.0',
    'hostile_load_factor',
    'cpu_count',
    'producing a restart storm',
  ],
  'docs/DESIGN.md#5.5 发布与版本': [
    '先过打包前一致性闸（工作树干净、准出回执的提交号等于当前提交',
    '再跑 release:gate 准出链，通过才落包',
    '只打整体源码包',
    '显式使用 `--all-modules`',
    '运行期证据超过 30 天算未验证，不算通过',
    '六段链',
    '对外只发两件主资产，各附 `SHA256SUMS` 校验件',
    '模块声明进位而内容未变时，按资产政策不重发该模块包',
    '桌面发布目标是 mac arm64 和 win x64',
    '默认写到检出内的影子目录 `.runtime-deploy-shadow/`',
    '不自动回滚，由人按备份决定',
    '带 `--apply` 的部署一律失败（退出码 1）',
    '也没有绕过开关',
    '`--export-host-patch --write` 导出覆盖补丁',
  ],
  'docs/DESIGN.md#5.3 命令行与自动化契约': [
    '显式 `--format json｜human`',
    'JSON 模式下 stdout 只出现最终结果信封，进度、告警与第三方输出走 stderr',
    '0 成功／1 业务结论为负／2 环境或前置不满足（未执行）／3 用法错误／4 部分成功',
    '`category`、`reason`',
    '`remediation`',
    '退出码 2 与 4 的分工是硬要求',
  ],
  'config/cli-contract.json#exit_codes': [
    '"formats": ["human", "json"]',
    '"ok": 0',
    '"business_failure": 1',
    '"environment": 2',
    '"usage": 3',
    '"partial": 4',
    '"diagnostics": "stderr"',
  ],
  'docs/DESIGN.md#5.4 依赖与运行资产': [
    '`node_modules`、构建目录、运行数据、截图和离线包不入库',
    '历史截图按冻结白名单保留，属唯一例外',
    '从包管理器登记的环境快照加载',
    '仓内没有刷新快照的脚本',
    '`.aistudio-stamp`',
    '不满足就不构建、不部署',
    '`cron.proactive`',
  ],

  // ---- 白皮书第 9 章：六支团队怎样开始使用 ----
  'docs/USAGE.md#1、启动（浏览器 web 版）': [
    'Node.js 不低于 23.0.0',
    '无需 clone 上游仓',
    'npm run inject',
    'npm install --no-audit --no-fund --ignore-scripts',
    '监听 8647 端口',
    '监听 8649 端口',
    'reset-default-login',
    'HERMES_WEB_UI_DEV_BOOTSTRAP=1',
    '不要把该入口用于共享培训环境',
  ],
  'docs/USAGE.md#3、角色旅程：从哪里入手': [
    '| 主管（总指挥） | `/app` 总览与状态点 |',
    '| 业务分析与产品 | ②需求阶段页 |',
    '| 架构与研发 | ④开发阶段页与 `/app/ide` |',
    '| 测试 | ⑤验收阶段页 |',
    '| 项目管理 | `/app/board` 与⑥治理阶段页 |',
  ],
  'docs/USAGE.md#4、服务重启与排障': ['vite 热更新自动生效', 'npm run clean && npm run inject', '杀进程用精确 PID'],
  'docs/DESIGN.md#6.1 最小使用路径': [
    '`npm run serve`，默认监听 8647',
    '`npm run dev`，默认监听 8649',
    '首次空库引导需要显式启用开发引导环境变量',
    '已有账号环境不应重新设置默认凭据',
    '`npm run regress -- --scope merge`',
    '按监听 PID 精确处置',
  ],
  'docs/DESIGN.md#6.2 角色阅读路径': [
    '| 主管与产品 | 第 1 章理念、第 2 章设计',
    '| 架构与研发 | 第 3 章架构、第 4 章实现、第 5 章工程实施 |',
    '| 测试与安全 |',
    '| 运维与审计 | 第 3.9 节数据契约、第 4.5—4.6 节发布与治理、第 6 章验证 |',
  ],
  'docs/DESIGN.md#5.2 变更工作流': [
    '变更三分法',
    '| standard | 低风险、程序固定、同型改动有先例 |',
    '| normal | 改共享规则、批量配置、护栏/调度/存储，或引入新外部依赖 | 独立评审通过才实施 |',
    '| emergency | 事故进行中等不及评审的止血动作 | 先执行，24 小时内补验证与复盘。',
    '拿不准按 normal。混合变更按最高类。',
    '在跑的推演轮次内禁止 inject',
    '改派生配置才重启前端',
  ],

  // ---- 白皮书第 10 章与附录 D：验证与失效防线 ----
  'docs/DESIGN.md#6.3 验证分层': [
    '| 规格与契约 | spec、决策记录、接口与负例检查 |',
    '| 用户界面 | 真实浏览器走查与可定位的页面证据 |',
    '`config/regression-matrix.json` 是“有哪些测试面、各由哪条命令跑、在哪个',
    '未执行不算通过',
    '工具链缺席时给出补齐办法并以退出码 2 拦下',
    '推送前钩子由 git 启动、环境里带 `GIT_DIR` 等内部变量',
    '波及调用方仓库及其远端',
    '完整构建 `npm run build:full`',
    '结束后只终止自己起的进程树',
    '后端进程仍可能读到本机其它配置面，所以这套栈只用于只读走查',
    '推送前档恒为 1',
    '只存通过的结果，有效期 12 小时',
    '发版前的全量回归带',
    '`reused: true`',
    '整机单飞锁',
    '`aistudio-regression-matrix.lock`',
    '1 分钟负载超过「核数 × 3」就等',
    '10 分钟仍不回落按环境不满足退出 2',
    '一律补成 4',
    '谦让度调到 10',
    '不是绕过入口改跑全量',
    '动态测试结果以当次命令输出为准，不累计成常设数字',
    '页面走查通过不能证明发布已经获准',
  ],
  'docs/manuals/aistudio-training-and-user-guide.md#14-事实和证据怎样分级': [
    '`missing/unobserved`',
    '`present`',
    '`wired`',
    '`exercised`',
    '`outcome-supported`',
    '研发完成的底线是任务卡号和真实提交号双凭证',
    '都不能算通过',
  ],
  'docs/manuals/aistudio-training-and-user-guide.md#16-推演真实案例run28-的净额缺口以及其后三轮的对照': [
    '12h29m14s',
    '含代偿 6/6，净额 5/6',
    'G1、G3、G6 首过；G2、G4、G5 经打回后完成，不能讲成“六闸全部首过”',
    'G5 由 `director-proxy` 代批',
    '65 笔 open',
    '已修为 8/65',
    '11/13',
    '只有 2 行、383 字节',
    '总监派发 51 次里 46 次在 480 秒超时后降级成预写的派发词，只有 5 次真正走总监路径',
    '审计 0 FAIL',
    '涉敏安全检查整轮没处理完',
    '“出了报告”“六闸全过”“机制生效”是三件事',
  ],
  'docs/DESIGN.md#4.11 常见失效模式与防线': [
    '| 守门空转 | 扫描目标靠目录形态判断，一个文件都没扫也报通过 | 零扫描即失败、带反例自检',
    '| 隔离击穿 | 兼容垫片让旧路径落到别的检出，工作树读到主检出的代码 | 上游路径统一解析序、开发态懒加载同序、路径字面量守门',
    '| 判据 fail-open | 输入解析失败，判据退化成通过 | 清偿门式 fail-closed、解析失败即报错 |',
    '| 嘴炮不交卷 | 说做完了，没有提交和卡号 | 双凭证、零交付检测、独立复核 |',
    '失效模式不是历史清单，而是设计检查表。',
  ],
}

/** 从一行到多行的被引文件里取范围内原文（折过空白）。 */
const bodyOf = (lines: string[], span: Span) => squash(lines.slice(span.start - 1, span.end).join('\n'))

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
    // 覆盖表标题里的总数从标题现读，不写死：源文档加章节时只需在覆盖表补行并把标题数加一，
    // 两边任何一边忘了同步，这里都会红（漏行被下面的逐条查重抓住，标题数不对被总数断言抓住）。
    const declared = /### 原文覆盖表（(\d+) 个二、三级章节）/.exec(coverage)?.[1]
    expect(declared, '覆盖表缺「原文覆盖表（N 个二、三级章节）」标题').toBeTruthy()
    let total = 0
    for (const source of sourcePaths) {
      const headings = [...read(source).matchAll(/^(#{2,3}) (.+)$/gm)]
      for (const match of headings) {
        total += 1
        const heading = match[2].trim()
        expect(coverage.includes(`\`${source}#${heading}\``), `覆盖表遗漏 ${source}#${heading}`).toBe(true)
      }
    }
    expect(total, '源文档章节总数与覆盖表标题声明不一致').toBe(Number(declared))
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

  it('证据出处按章节标题或代码标识符落点，要证明的原文落在范围内', () => {
    // 出处写法是「路径#章节标题」或「路径#代码标识符」，可再带「@定位标识符」。落点由标题或标识符在
    // 被引文件里现查，不记行号：被引文档插行、删行、改折行都不需要重锚。
    const text = readFileSync(whitepaperPath, 'utf8')
    const pattern = /`((?:docs|custom|runtime|skills|config|simharness)\/[\w./\-]+\.(?:md|ts|py|json|sh))#([^`]+)`/g
    const citations = new Set<string>()
    for (const line of text.split('\n')) {
      if (!line.includes('**证据出处**')) continue
      for (const match of line.matchAll(pattern)) citations.add(`${match[1]}#${match[2]}`)
    }
    // 按行号登记的 44 条出处，拆开跨节的引用后是 53 条；这个下限就是「迁移一条不丢」的机械口径。
    expect(citations.size).toBeGreaterThanOrEqual(53)
    const unregistered = [...citations].filter(key => !(key in EVIDENCE))
    expect(unregistered, '证据出处没有登记它要证明的原文').toEqual([])
    const uncited = Object.keys(EVIDENCE).filter(key => !citations.has(key))
    expect(uncited, '登记了却没在白皮书里引用').toEqual([])
    const linesOf = new Map<string, string[]>()
    const problems: string[] = []
    for (const key of citations) {
      const hash = key.indexOf('#')
      const path = key.slice(0, hash)
      const anchor = key.slice(hash + 1)
      const at = anchor.indexOf('@')
      if (!linesOf.has(path)) linesOf.set(path, readCited(path).split('\n'))
      const lines = linesOf.get(path)!
      const span = resolveCitation(lines, path, at === -1 ? anchor : anchor.slice(0, at), at === -1 ? undefined : anchor.slice(at + 1))
      if (typeof span === 'string') {
        problems.push(`${key}：${span}`)
        continue
      }
      const body = bodyOf(lines, span)
      for (const keyword of EVIDENCE[key]!) {
        if (!body.includes(squash(keyword))) problems.push(`${key}：第 ${span.start}—${span.end} 行里找不到「${keyword}」`)
      }
    }
    expect(problems).toEqual([])
  })

  it('全文不再有按行号写的出处', () => {
    const text = readFileSync(whitepaperPath, 'utf8')
    const byLineNumber = [...text.matchAll(/`((?:docs|custom|runtime|skills|config|simharness)\/[\w./\-]+\.\w+):\d+/g)].map(match => match[0])
    expect(byLineNumber, '出处按行号写，被引文件改了行就要重锚').toEqual([])
  })
})
