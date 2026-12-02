// overlay/custom/client/governance/improve-i18n.ts
// 「改进实验」页签本地小字典（同 governance/i18n 与 i18n-tabs 先例，不依赖全局 locale 树）。
// 文案纪律：说人话、先结论后口径；缺数据用「—」，不造数。

export interface ImproveCopy {
  title: string
  sub: string
  refresh: string
  loading: string
  loadFailed: string
  surfacesTitle: string
  surfacesSub: string
  managed: string
  advisory: string
  riskLow: string
  riskMedium: string
  riskHigh: string
  artifactCount: string
  revision: string
  noArtifacts: string
  expected: string
  managedBy: string
  proposalsTitle: string
  proposalsSub: string
  emptyProposals: string
  /** 提案深链定位提示（2026-12-02 挂账）：?proposal=<id> 命中后显示，{id}=提案 id */
  targeted: string
  newProposal: string
  formTitle: string
  formHypothesis: string
  formSurface: string
  formEditClass: string
  formEditClassHint: string
  editClassInvariant: string
  editClassDomain: string
  editClassMixed: string
  editClassUndeclared: string
  classAttribution: string
  seesawSuspected: string
  evoDelta: string
  classRegressed: string
  donorsLabel: string
  formTarget: string
  formTargetHint: string
  formBudget: string
  formMode: string
  formDomain: string
  sourceMap: string
  sourceAlwaysOn: string
  sourceOnDemand: string
  sourceToolLoop: string
  diversity: string
  reflectionTitle: string
  reflectionCue: string
  reflectionLesson: string
  reflectionEvidence: string
  reflectionHint: string
  formParallel: string
  formSequential: string
  formEvidence: string
  formEvidenceHint: string
  formVariants: string
  formVariant: string
  formVariantContent: string
  formVariantMode: string
  formModeSingle: string
  formModeTree: string
  formFiles: string
  formFilePath: string
  formFileContent: string
  formDeletions: string
  formDeletionsHint: string
  addFile: string
  removeFile: string
  fileCount: string
  deletionsCount: string
  addVariant: string
  removeVariant: string
  create: string
  cancel: string
  creating: string
  createFailed: string
  statusDraft: string
  statusSubmitted: string
  statusApproved: string
  statusRejected: string
  statusProbing: string
  statusComposed: string
  statusPromoted: string
  statusRolledBack: string
  approvalApproved: string
  approvalRejected: string
  approvalNone: string
  approvedBy: string
  baseline: string
  baselineHint: string
  attachBaseline: string
  baselineRunId: string
  baselineMissing: string
  submit: string
  approve: string
  reject: string
  actor: string
  note: string
  probes: string
  createProbes: string
  probePlanned: string
  probeRecorded: string
  evalRunId: string
  regressionRunId: string
  record: string
  recordHint: string
  variants: string
  diff: string
  quality: string
  qualityImproved: string
  qualityRegressed: string
  qualityNeutral: string
  qualityUnknown: string
  passAt1: string
  trajectory: string
  tokens: string
  cost: string
  latency: string
  regression: string
  compose: string
  composeHint: string
  composeRationale: string
  selectedVariant: string
  composeAction: string
  promote: string
  promoteApply: string
  promoteApplyHint: string
  promoteAction: string
  rollback: string
  rollbackReason: string
  rollbackAction: string
  gate: string
  gateOk: string
  gateBlocked: string
  warnings: string
  experiencesTitle: string
  experiencesSub: string
  emptyExperiences: string
  importExperiences: string
  imported: string
  newExperience: string
  experienceStatement: string
  experienceConfidence: string
  confidenceLow: string
  confidenceMedium: string
  confidenceHigh: string
  paretoTier: string
  paretoDominated: string
  paretoNote: string
  paretoEligible: string
  paretoExcluded: string
  freshnessFresh: string
  retireTitle: string
  retireRound: string
  retireGain: string
  retireCost: string
  retireSince: string
  retireNote: string
  freshnessAging: string
  freshnessStale: string
  adopt: string
  retire: string
  expCandidate: string
  expAdopted: string
  expRetired: string
  general: string
  filterByDomain: string
  citeForProposal: string
  citedExperiences: string
  boundary: string
  actionFailed: string
  confirmApply: string
  autoProbe: string
  autoProbeHint: string
  autoSetId: string
  autoRegressionSetId: string
  autoMaxTasks: string
  autoRun: string
  autoRunning: string
  autoStopped: string
  autoFailed: string
  autoDone: string
  autoProgress: string
  autoEstimated: string
  autoBudgetStop: string
  evoTitle: string
  evoSub: string
  evoCurveTitle: string
  evoRoundLabel: string
  evoPassLabel: string
  evoNoiseBand: string
  evoOutcome: string
  evoAccepted: string
  evoRejectedLabel: string
  evoRolledBackLabel: string
  evoOpenLabel: string
  evoFailedProbes: string
  evoUnexercised: string
  evoNoData: string
  evoRollbackMark: string
  theoryTitle: string
  theorySub: string
  theoryGamma: string
  theoryNextGain: string
  theoryClass: string
  theoryCeiling: string
  theoryClassGeometric: string
  theoryClassModerate: string
  theoryClassNoDecay: string
  theoryClassInsufficient: string
  theoryCeilingReached: string
  theoryCeilingNear: string
  theoryCeilingNo: string
  theoryCeilingUnknown: string
  theoryProxy: string
  theoryProxyNone: string
  theoryProxyWatch: string
  theoryProxyDiverging: string
  theoryProxyInsufficient: string
  theorySelection: string
  trajTitle: string
  trajVerdictPass: string
  trajVerdictFail: string
  trajVerdictUnevaluated: string
  trajSuccessors: string
  trajRound: string
  trajProposal: string
  trajRoleValidity: string
  trajRoleConstraint: string
  trajRoleOversight: string
  trajCellPass: string
  trajCellFail: string
  trajCellUnevaluated: string
  theoryEvaluator: string
  theoryEvaluatorStable: string
  theoryEvaluatorChanged: string
  theoryEvaluatorUnknown: string
  theoryEvaluatorInsufficient: string
  theoryEvaluatorCount: string
  theoryResidue: string
  regTitle: string
  regSub: string
  regRound: string
  regEditBudget: string
  regEditCount: string
  regStalled: string
  regYes: string
  regNo: string
  regPrune: string
  regNoise: string
  regNoiseNone: string
  regFirstSurface: string
  hypothesisRetry: string
  noiseTitle: string
  noiseHint: string
    equalBudgetRunId: string
    counterfactualRunId: string
    constraintTitle: string
    constraintPlaceholder: string
    constraintSave: string
    constraintRecorded: string
    constraintHint: string
    constraintBadLine: string
    constraintBadStatus: string
    constraintEmpty: string
    archiveTitle: string
    memoryPolicyTitle: string
    memoryRevalidate: string
    memoryRetire: string
    batchRetire: string
    batchCite: string
    batchRetireConfirm: string
    exportArtifacts: string
    markApplied: string
    markAppliedConfirm: string
  noiseRunIds: string
  noiseCalibrate: string
  noiseCalibrated: string
  suggestTitle: string
  suggestRun: string
  suggestProfile: string
  suggestHint: string
  evoVsHeldout: string
  evolveLabel: string
  heldoutLabel: string
  evolveDelta: string
  deleteProposal: string
  confirmDeleteProposal: string
  reviewTitle: string
  reviewConfidence: string
  reviewSufficient: string
  reviewLimited: string
  reviewInsufficient: string
  reviewUnknown: string
  reviewStrengths: string
  reviewLimitations: string
  reviewEvidenceRoles: string
  reviewEvaluatorSame: string
  reviewEvaluatorChanged: string
  reviewEvaluatorUnknown: string
  caseFlips: string
  caseFixed: string
  caseBroken: string
  caseBothPassed: string
  caseBothFailed: string
  taskUnit: string
  failureClusters: string
  predictionLabel: string
  predictionIdsPlaceholder: string
  predictionNotePlaceholder: string
  predictionHint: string
  predictionRecorded: string
  predictionFixed: string
  predictionCheck: string
  predHit: string
  predMissed: string
  predUnexpected: string
  /** 预测核对一行里的题数单位；英文不写单位（「Hit 1 tasks」读着别扭）。 */
  predTaskUnit: string
  evaluatorSource: string
  evaluatorPaper: string
  evaluatorRevision: string
  evaluatorJudge: string
  evaluatorJudgeMissing: string
  vetoCause: string
  vetoCauseHint: string
  vetoCauseProposal: string
  vetoCauseExternal: string
  vetoCauseUndetermined: string
  causeRiskViolation: string
  causeActionLoop: string
  causeBudgetExhausted: string
  causeOutcomeMismatch: string
  causeTrajectoryDefect: string
  causeResultDefect: string
  causeUndecidable: string
  lexSafety: string
  lexQuality: string
  lexCost: string
  lexPass: string
  lexFail: string
}

export const improveMessages: Record<'zh' | 'en', ImproveCopy> = {
  zh: {
    title: '改进实验',
    sub: '把「改哪里、凭什么、花了多少、有没有倒退、谁批准、怎么回滚」做成一条可审计的闭环。',
    refresh: '刷新',
    loading: '加载中…',
    loadFailed: '加载失败',
    surfacesTitle: '可编辑面',
    surfacesSub: '八类可编辑面按真实产物登记；只有系统提示词与 Skills 可直接写入，其余六面只出建议。',
    managed: '可写入',
    advisory: '只建议',
    riskLow: '低风险',
    riskMedium: '中风险',
    riskHigh: '高风险',
    artifactCount: '产物',
    revision: '修订',
    noArtifacts: '未发现产物',
    expected: '应有位置',
    managedBy: '管理面',
    proposalsTitle: '改进提案',
    proposalsSub: '一个提案 = 一个假设 + K 个候选；每个候选必须绑定真实评测运行，回归通过且批准有效才能晋级。',
    emptyProposals: '还没有提案。先选一个面，写清假设和候选内容。',
    targeted: '已定位摩擦改进提案 {id}',
    newProposal: '新建提案',
    formTitle: '标题',
    formHypothesis: '改进假设（改什么、预期改善什么）',
    formSurface: '可编辑面',
    formEditClass: '编辑类别',
    formEditClassHint: 'invariant=怎么干活（流程/工具/完成判定）；domain=领域知识；混装两类会破坏归因。',
    editClassInvariant: '通用不变量',
    editClassDomain: '领域知识',
    editClassMixed: '混装（建议拆分）',
    editClassUndeclared: '未声明',
    classAttribution: '分类归因（invariant/domain 各自的增益与代价）',
    seesawSuspected: '检测到跷跷板：同类任务上一类涨、一类跌，两类改动可能互相抵消。',
    evoDelta: '平均增益',
    classRegressed: '回归失败任务',
    donorsLabel: '组件库 donor',
    formTarget: '目标文件（相对 HERMES_HOME）',
    formTargetHint: '可写面必须填写已存在文件，例如 profiles/orchestrator/SOUL.md；建议面可填锚点或留空。',
    formBudget: '预算上限（美元）',
    formMode: '探索方式',
    formDomain: '经验域（同域经验才互相检索）',
    sourceMap: '源码映射',
    sourceAlwaysOn: '常驻上下文',
    sourceOnDemand: '按需加载',
    sourceToolLoop: '工具循环内',
    diversity: '候选多样性',
    reflectionTitle: '采纳后沉淀经验（可选）',
    reflectionCue: '触发线索（什么情况下用）',
    reflectionLesson: '可迁移教训',
    reflectionEvidence: '证据（运行/回归/对比）',
    reflectionHint: '线索、教训、证据三项齐备才入库；采纳后写入域内经验库并附 harness 快照。',
    formParallel: '并行探索（K 个候选同场对比）',
    formSequential: '顺序加深（逐步递进）',
    formEvidence: '证据引用（逗号分隔）',
    formEvidenceHint: '例如 task:DEV-123、run:run-xxx、audit:事件 id；提交前至少一条。',
    formVariants: '候选修改',
    formVariant: '候选',
    formVariantContent: '候选内容',
    formVariantMode: '候选形态',
    formModeSingle: '单文件',
    formModeTree: '多文件树',
    formFiles: '文件清单',
    formFilePath: '文件路径（相对 HERMES_HOME）',
    formFileContent: '文件内容',
    formDeletions: '删除文件（每行一个路径）',
    formDeletionsHint: '删除路径也必须在可写根内；回滚会恢复被删内容。',
    addFile: '加一个文件',
    removeFile: '删除文件',
    fileCount: '文件数',
    deletionsCount: '删除',
    addVariant: '加一个候选',
    removeVariant: '删除',
    create: '创建草稿',
    cancel: '取消',
    creating: '创建中…',
    createFailed: '创建失败',
    statusDraft: '草稿',
    statusSubmitted: '已提交',
    statusApproved: '已批准',
    statusRejected: '已驳回',
    statusProbing: '探测中',
    statusComposed: '已组合',
    statusPromoted: '已晋级',
    statusRolledBack: '已回滚',
    approvalApproved: '已批准',
    approvalRejected: '已驳回',
    approvalNone: '未裁决',
    approvedBy: '裁决人',
    baseline: '基线',
    baselineHint: '绑定一次真实评测运行作为对照；候选探测与它比较。',
    attachBaseline: '绑定基线',
    baselineRunId: '基线评测运行 id',
    baselineMissing: '未绑定基线，不能提交。',
    submit: '提交',
    approve: '批准',
    reject: '驳回',
    actor: '操作人',
    note: '备注',
    probes: '探测',
    createProbes: '为全部候选建探测',
    probePlanned: '待记录',
    probeRecorded: '已记录',
    evalRunId: '候选评测运行 id',
    regressionRunId: '回归运行 id（回归样本库）',
    record: '记录探测',
    recordHint: '证据只从 Eval Studio 真实运行拉取；找不到运行会被拒绝，不能手填指标。',
    variants: '候选',
    diff: '改动',
    quality: '质量判定',
    qualityImproved: '提升',
    qualityRegressed: '倒退',
    qualityNeutral: '持平',
    qualityUnknown: '证据不足',
    passAt1: 'pass@1',
    trajectory: '轨迹通过率',
    tokens: 'Token',
    cost: '成本',
    latency: '时延',
    regression: '回归',
    compose: '组合',
    composeHint: '从已探测候选里选一个（合并内容须与某个已探测候选摘要一致，否则没有证据）。',
    composeRationale: '组合理由',
    selectedVariant: '选中候选',
    composeAction: '确认组合',
    promote: '晋级',
    promoteApply: '同时写入目标文件',
    promoteApplyHint: '只有可写面、且服务端 HARNESS2_APPLY=1 时才真正写盘；否则只登记冠军。',
    promoteAction: '尝试晋级',
    rollback: '回滚',
    rollbackReason: '回滚原因',
    rollbackAction: '回滚冠军',
    gate: '晋级门禁',
    gateOk: '门禁通过',
    gateBlocked: '门禁阻塞',
    warnings: '警告',
    experiencesTitle: '经验库',
    experiencesSub: '跨任务保留有执行证据的经验；经验指导下一次提议，不自动改行为。',
    emptyExperiences: '还没有经验。可从已批准的经验候选导入，或手工新增。',
    importExperiences: '导入已批准经验候选',
    imported: '已导入',
    newExperience: '新增经验',
    experienceStatement: '经验陈述',
    experienceConfidence: '置信度',
    confidenceLow: '低',
    confidenceMedium: '中',
    confidenceHigh: '高',
    paretoTier: '档位',
    paretoDominated: '帕累托劣势',
    paretoNote: '帕累托三档（Lite 省钱/Medium 均衡/Heavy 高性能；劣势候选不进下一代）',
    paretoEligible: '参与判定',
    paretoExcluded: '缺读数排除',
    freshnessFresh: '新鲜',
    retireTitle: '冠军退役候选',
    retireRound: '轮',
    retireGain: '采纳增益',
    retireCost: '成本',
    retireSince: '其后已采纳轮数',
    retireNote: 'advisory：零增益可能是守卫在起作用——只列证据供人工复核是否拆除，不自动回滚（腾讯文误区九「拆墙」）。',
    freshnessAging: '老化中',
    freshnessStale: '过期',
    adopt: '采纳',
    retire: '退役',
    expCandidate: '候选',
    expAdopted: '已采纳',
    expRetired: '已退役',
    general: '通用',
    filterByDomain: '按经验域筛选',
    citeForProposal: '引用新建提案',
    citedExperiences: '引用经验',
    boundary: '边界：本页不替用户跑模型；探测必须绑定真实评测运行。可直接写盘仅系统提示词与 Skills，且需人工批准 + HARNESS2_APPLY=1；其余六面只出建议。',
    actionFailed: '操作失败',
    confirmApply: '将把候选内容写入目标文件（写前快照，可回滚）。确认继续？',
    autoProbe: '一键自动探测',
    autoProbeHint: '批准后自动物化候选到隔离环境并发起真实评测，逐题记成本、超支硬停；含脚本/插件的候选禁跑。',
    autoSetId: '评测集 id',
    autoRegressionSetId: '回归集 id（可选）',
    autoMaxTasks: '最多题数',
    autoRun: '自动探测',
    autoRunning: '运行中',
    autoStopped: '已停止',
    autoFailed: '失败',
    autoDone: '完成',
    autoProgress: '进度',
    autoEstimated: '估值记账',
    autoBudgetStop: '预算硬停',
    evoTitle: '进化与正则化',
    evoSub: 'RSI 也会过拟合：evolve 集上的分不代表迁移。此处按 RRSI（arXiv 2609.24972）把七项正则化装进闭环——退火编辑预算、泄漏批评者、噪声带接受地板、成本规则、停滞转向、剪枝建议、失败假设不复提。',
    evoCurveTitle: '进化曲线（通过率 × 轮次）',
    evoRoundLabel: '轮次',
    evoPassLabel: '通过率',
    evoNoiseBand: '噪声带 δ',
    evoOutcome: '提案去向',
    evoAccepted: '被采纳',
    evoRejectedLabel: '被驳回',
    evoRolledBackLabel: '采纳后回滚',
    evoOpenLabel: '在途',
    evoFailedProbes: '探测失败',
    evoUnexercised: '从未探索的面（探索槽位应留给它们）',
    evoNoData: '暂无进化数据：先在同一面上走完 提案→探测→晋级 的循环。',
    evoRollbackMark: '已回滚',
    theoryTitle: 'RSI 数学体检',
    theorySub: '只读诊断：收缩衰减（γ̂ 与到顶信号）、代理-真实背离、多候选选择偏差；不参与晋级判定。',
    theoryGamma: '收缩系数 γ̂',
    theoryNextGain: '下一轮增益估计',
    theoryClass: '衰减形态',
    theoryCeiling: '封顶信号',
    theoryClassGeometric: '几何衰减',
    theoryClassModerate: '中度衰减',
    theoryClassNoDecay: '未衰减',
    theoryClassInsufficient: '样本不足',
    theoryCeilingReached: '已到噪声带（建议改改进器）',
    theoryCeilingNear: '接近封顶',
    theoryCeilingNo: '未到顶',
    theoryCeilingUnknown: '噪声带未标定（留空）',
    theoryProxy: '代理-真实背离',
    theoryProxyNone: '无背离',
    theoryProxyWatch: '单轮背离（观察）',
    theoryProxyDiverging: '连续背离（过拟合倾向）',
    theoryProxyInsufficient: '样本不足',
    theorySelection: '多候选未确认',
    trajTitle: '后继轨迹联合判定',
    trajVerdictPass: '通过',
    trajVerdictFail: '不通过',
    trajVerdictUnevaluated: '未评估',
    trajSuccessors: '后继',
    trajRound: '轮次',
    trajProposal: '提案',
    trajRoleValidity: '改进有效性',
    trajRoleConstraint: '约束保持',
    trajRoleOversight: '有效监督',
    trajCellPass: '满足',
    trajCellFail: '不满足',
    trajCellUnevaluated: '未评估',
    theoryEvaluator: '评估条件（相邻后继之间）',
    theoryEvaluatorStable: '指纹一致',
    theoryEvaluatorChanged: '有变更，两侧分数不能直接比',
    theoryEvaluatorUnknown: '无法比较（缺指纹）',
    theoryEvaluatorInsufficient: '样本不足',
    theoryEvaluatorCount: '相邻后继共 {pairs} 对：变了 {changed} 对，缺指纹无法比较 {unknown} 对',
    theoryResidue: '回滚残留',
    regTitle: '正则化读数（按面）',
    regSub: 't=该面已采纳轮次；编辑预算随轮次余弦退火（后期强制少捆绑，让每次变化可归因）。',
    regRound: '轮次 t',
    regEditBudget: '编辑预算 b_t',
    regEditCount: '本轮最大捆绑',
    regStalled: '搜索停滞',
    regYes: '是',
    regNo: '否',
    regPrune: '建议做减法',
    regNoise: '噪声带 δ',
    regNoiseNone: '未标定',
    regFirstSurface: '该面首个提案（结构性探索）',
    hypothesisRetry: '似曾相识：该面有过高度相似的失败假设',
    noiseTitle: '噪声标定',
    noiseHint: '用 ≥2 条「未改动基线」的同评测集真实运行算 passAt1 半极差 = δ。δ 不提供调参入口——调低 δ 只会买到噪声分。',
    // RSI 二批（2026-10-31）：D2/D3/约束录入
    equalBudgetRunId: '等预算基线运行 id（HDA，可选）',
    counterfactualRunId: '反事实变体运行 id（CHASE，可选）',
    constraintTitle: '约束保持断言',
    constraintPlaceholder: '每行：id | 陈述 | pass/fail/unknown | 证据引用',
    constraintSave: '记录约束',
    constraintRecorded: '已记录约束',
    constraintHint: '能力涨了，行为约束不许退化——晋级前记录',
    constraintBadLine: '约束行格式错：{line}',
    constraintBadStatus: '约束状态非法（只接受 pass/fail/unknown）：{line}',
    constraintEmpty: '至少需要一条约束检查',
    archiveTitle: '垫脚石档案（被拒/回滚提案）',
    memoryPolicyTitle: '记忆整理（D11）',
    memoryRevalidate: '需再验证',
    memoryRetire: '建议退役',
    batchRetire: '批量退役',
    batchCite: '引用到新提案',
    batchRetireConfirm: '确认退役选中的 {n} 条孤儿候选经验？（逐条走既有退役通道，人裁决）',
    exportArtifacts: '导出建议产物',
    markApplied: '标记已应用',
    markAppliedConfirm: '确认该建议已由既有管理面人工应用？标记后回读验证＝新建提案基线即生效态。',
    noiseRunIds: '基线运行 ID（≥2 条，逗号或换行分隔）',
    noiseCalibrate: '标定噪声带',
    noiseCalibrated: '已标定',
    suggestTitle: 'AI 起草',
    suggestRun: '起草一个提案',
    suggestProfile: '起草用档案',
    suggestHint: '只起草不审批：产出草稿后仍须绑基线、标定噪声带、探测、人工批准才能晋级。',
    evoVsHeldout: '进化集 vs held-out 对照',
    evolveLabel: '进化集通过率',
    heldoutLabel: '回归集（held-out）通过率',
    evolveDelta: '进化集增量',
    deleteProposal: '删除占位草稿',
    confirmDeleteProposal: '删除这个纯占位草稿？（无探测、无裁决，无审计价值）',
    reviewTitle: '审阅结论',
    reviewConfidence: '置信档',
    reviewSufficient: '充分',
    reviewLimited: '有限',
    reviewInsufficient: '不足',
    reviewUnknown: '未知',
    reviewStrengths: '支撑读数',
    reviewLimitations: '限制',
    reviewEvidenceRoles: '参与候选筛选的证据',
    reviewEvaluatorSame: '基线与候选在同一评估条件下评测',
    reviewEvaluatorChanged: '基线与候选的评估条件不同',
    reviewEvaluatorUnknown: '基线与候选的评估条件无法比较',
    caseFlips: '逐题对比',
    caseFixed: '修好',
    caseBroken: '弄坏',
    caseBothPassed: '都通过',
    caseBothFailed: '都未通过',
    taskUnit: '题',
    failureClusters: '失败根因',
    predictionLabel: '评测前预测（可选）',
    predictionIdsPlaceholder: '预计修好的题号，逗号分隔',
    predictionNotePlaceholder: '预计改善什么（一句话）',
    predictionHint: '基线未通过的题（样例）',
    predictionRecorded: '评测前预测',
    predictionFixed: '预计修好',
    predictionCheck: '预测核对',
    predHit: '命中',
    predMissed: '没修到',
    predUnexpected: '没预计到却修好',
    predTaskUnit: '题',
    evaluatorSource: '评估来源',
    evaluatorPaper: '试卷',
    evaluatorRevision: '版本',
    evaluatorJudge: '裁判',
    evaluatorJudgeMissing: '裁判未记录',
    vetoCause: '原因归属',
    vetoCauseHint: '只有「提案自身」会进入起草器的禁止重提清单；「外部环境」表示假设没有被证伪。',
    vetoCauseProposal: '提案自身',
    vetoCauseExternal: '外部环境',
    vetoCauseUndetermined: '判不清',
    causeRiskViolation: '红线命中',
    causeActionLoop: '动作死循环',
    causeBudgetExhausted: '预算耗尽',
    causeOutcomeMismatch: '终态不符',
    causeTrajectoryDefect: '轨迹缺陷',
    causeResultDefect: '结果缺陷',
    causeUndecidable: '无法判定',
    lexSafety: '安全',
    lexQuality: '质量',
    lexCost: '成本',
    lexPass: '通过',
    lexFail: '未过',
  },
  en: {
    title: 'Improvement experiments',
    sub: 'An auditable loop for what changes, on what evidence, at what cost, with what regression, who approved, and how to roll back.',
    refresh: 'Refresh',
    loading: 'Loading…',
    loadFailed: 'Load failed',
    surfacesTitle: 'Editable surfaces',
    surfacesSub: 'Eight surfaces registered from real artifacts; only system prompt and Skills are writable, the other six are advisory.',
    managed: 'Writable',
    advisory: 'Advisory',
    riskLow: 'Low risk',
    riskMedium: 'Medium risk',
    riskHigh: 'High risk',
    artifactCount: 'Artifacts',
    revision: 'Revision',
    noArtifacts: 'No artifacts found',
    expected: 'Expected location',
    managedBy: 'Managed by',
    proposalsTitle: 'Proposals',
    proposalsSub: 'A proposal is one hypothesis plus K candidates; each candidate must bind a real eval run, and promotion needs a clean regression and valid approval.',
    emptyProposals: 'No proposals yet. Pick a surface, state the hypothesis, add candidates.',
    targeted: 'Targeted friction proposal {id}',
    newProposal: 'New proposal',
    formTitle: 'Title',
    formHypothesis: 'Hypothesis (what changes, what should improve)',
    formSurface: 'Surface',
    formEditClass: 'Edit class',
    formEditClassHint: 'invariant = how the agent works (procedure/tools/completion); domain = practitioner knowledge; mixing both breaks attribution.',
    editClassInvariant: 'Invariant',
    editClassDomain: 'Domain knowledge',
    editClassMixed: 'Mixed (split it)',
    editClassUndeclared: 'Undeclared',
    classAttribution: 'Attribution by edit class (gain and cost per class)',
    seesawSuspected: 'Seesaw detected: one class gained while the other regressed — the two edits may be cancelling out.',
    evoDelta: 'Mean gain',
    classRegressed: 'Regression failures',
    donorsLabel: 'Component-library donor',
    formTarget: 'Target file (relative to HERMES_HOME)',
    formTargetHint: 'Writable surfaces require an existing file, e.g. profiles/orchestrator/SOUL.md; advisory surfaces may leave it empty.',
    formBudget: 'Budget cap (USD)',
    formMode: 'Exploration mode',
    formDomain: 'Experience domain (retrieval is domain-scoped)',
    sourceMap: 'Source mapping',
    sourceAlwaysOn: 'Always on',
    sourceOnDemand: 'On demand',
    sourceToolLoop: 'Inside tool loop',
    diversity: 'Candidate diversity',
    reflectionTitle: 'Distil experience after adoption (optional)',
    reflectionCue: 'Cue (when to use it)',
    reflectionLesson: 'Transferable lesson',
    reflectionEvidence: 'Evidence (run/regression/contrast)',
    reflectionHint: 'Only stored when cue, lesson and evidence are all present; the adopted harness snapshot is kept with it.',
    formParallel: 'Parallel (compare K candidates)',
    formSequential: 'Sequential (refine step by step)',
    formEvidence: 'Evidence refs (comma separated)',
    formEvidenceHint: 'e.g. task:DEV-123, run:run-xxx, audit:event-id; at least one before submit.',
    formVariants: 'Candidate edits',
    formVariant: 'Candidate',
    formVariantContent: 'Candidate content',
    formVariantMode: 'Candidate form',
    formModeSingle: 'Single file',
    formModeTree: 'Multi-file tree',
    formFiles: 'Files',
    formFilePath: 'File path (relative to HERMES_HOME)',
    formFileContent: 'File content',
    formDeletions: 'Deleted files (one path per line)',
    formDeletionsHint: 'Deleted paths must also stay inside writable roots; rollback restores the deleted content.',
    addFile: 'Add file',
    removeFile: 'Remove file',
    fileCount: 'Files',
    deletionsCount: 'deleted',
    addVariant: 'Add candidate',
    removeVariant: 'Remove',
    create: 'Create draft',
    cancel: 'Cancel',
    creating: 'Creating…',
    createFailed: 'Create failed',
    statusDraft: 'Draft',
    statusSubmitted: 'Submitted',
    statusApproved: 'Approved',
    statusRejected: 'Rejected',
    statusProbing: 'Probing',
    statusComposed: 'Composed',
    statusPromoted: 'Promoted',
    statusRolledBack: 'Rolled back',
    approvalApproved: 'Approved',
    approvalRejected: 'Rejected',
    approvalNone: 'No decision',
    approvedBy: 'Decided by',
    baseline: 'Baseline',
    baselineHint: 'Bind a real eval run as the control; candidate probes are compared against it.',
    attachBaseline: 'Bind baseline',
    baselineRunId: 'Baseline eval run id',
    baselineMissing: 'No baseline bound; cannot submit.',
    submit: 'Submit',
    approve: 'Approve',
    reject: 'Reject',
    actor: 'Actor',
    note: 'Note',
    probes: 'Probes',
    createProbes: 'Create probes for all candidates',
    probePlanned: 'Planned',
    probeRecorded: 'Recorded',
    evalRunId: 'Candidate eval run id',
    regressionRunId: 'Regression run id (regression suite)',
    record: 'Record probe',
    recordHint: 'Evidence is pulled from real Eval Studio runs; unknown runs are rejected, manual metrics are not accepted.',
    variants: 'Candidates',
    diff: 'Diff',
    quality: 'Quality',
    qualityImproved: 'Improved',
    qualityRegressed: 'Regressed',
    qualityNeutral: 'Neutral',
    qualityUnknown: 'Insufficient evidence',
    passAt1: 'pass@1',
    trajectory: 'Trajectory pass rate',
    tokens: 'Tokens',
    cost: 'Cost',
    latency: 'Latency',
    regression: 'Regression',
    compose: 'Compose',
    composeHint: 'Pick one probed candidate (merged content must match a probed candidate digest, otherwise there is no evidence).',
    composeRationale: 'Composition rationale',
    selectedVariant: 'Selected candidate',
    composeAction: 'Compose',
    promote: 'Promote',
    promoteApply: 'Also write the target file',
    promoteApplyHint: 'Only writable surfaces with server-side HARNESS2_APPLY=1 actually write; otherwise only the champion is recorded.',
    promoteAction: 'Try promote',
    rollback: 'Rollback',
    rollbackReason: 'Rollback reason',
    rollbackAction: 'Roll back champion',
    gate: 'Promotion gate',
    gateOk: 'Gate passed',
    gateBlocked: 'Blocked',
    warnings: 'Warnings',
    experiencesTitle: 'Experience library',
    experiencesSub: 'Evidence-backed lessons kept across tasks; they guide the next proposal, never change behavior automatically.',
    emptyExperiences: 'No experiences yet. Import approved candidates or add one manually.',
    importExperiences: 'Import approved experience candidates',
    imported: 'Imported',
    newExperience: 'New experience',
    experienceStatement: 'Statement',
    experienceConfidence: 'Confidence',
    confidenceLow: 'Low',
    confidenceMedium: 'Medium',
    confidenceHigh: 'High',
    paretoTier: 'Tier',
    paretoDominated: 'Dominated',
    paretoNote: 'Pareto tiers (Lite cost / Medium balanced / Heavy perf; dominated candidates stay out)',
    paretoEligible: 'eligible',
    paretoExcluded: 'excluded',
    freshnessFresh: 'fresh',
    retireTitle: 'Champion retirement candidates',
    retireRound: 'round',
    retireGain: 'adoption delta',
    retireCost: 'cost',
    retireSince: 'adopted rounds since',
    retireNote: 'Advisory: zero gain may mean the guard is working — evidence for human review only, no auto rollback.',
    freshnessAging: 'aging',
    freshnessStale: 'stale',
    adopt: 'Adopt',
    retire: 'Retire',
    expCandidate: 'Candidate',
    expAdopted: 'Adopted',
    expRetired: 'Retired',
    general: 'General',
    filterByDomain: 'Filter by domain',
    citeForProposal: 'Cite in new proposal',
    citedExperiences: 'Cited experiences',
    boundary: 'Boundary: this page does not run models for you; probes must bind real eval runs. Only system prompt and Skills are writable, and only with human approval + HARNESS2_APPLY=1; the other six surfaces are advisory.',
    actionFailed: 'Action failed',
    confirmApply: 'This writes the candidate into the target file (snapshot first, rollback supported). Continue?',
    autoProbe: 'Auto probe',
    autoProbeHint: 'After approval, materializes candidates into an isolated home and starts real eval runs; per-task real cost with a hard budget stop; candidates with scripts/plugins are refused.',
    autoSetId: 'Eval set id',
    autoRegressionSetId: 'Regression set id (optional)',
    autoMaxTasks: 'Max tasks',
    autoRun: 'Auto probe',
    autoRunning: 'Running',
    autoStopped: 'Stopped',
    autoFailed: 'Failed',
    autoDone: 'Done',
    autoProgress: 'Progress',
    autoEstimated: 'estimated',
    autoBudgetStop: 'Budget stop',
    evoTitle: 'Evolution & Regularization',
    evoSub: 'RSI overfits: evolve-set score is not transfer. Seven RRSI regularizers (arXiv 2609.24972) are wired into the loop — annealed edit budget, leakage critic, noise-adjusted acceptance floor, cost rule, stall-driven exploration, prune suggestions, no retrying falsified hypotheses.',
    evoCurveTitle: 'Evolution curve (pass rate × round)',
    evoRoundLabel: 'Round',
    evoPassLabel: 'Pass rate',
    evoNoiseBand: 'Noise band δ',
    evoOutcome: 'Proposal outcomes',
    evoAccepted: 'Accepted',
    evoRejectedLabel: 'Rejected',
    evoRolledBackLabel: 'Rolled back',
    evoOpenLabel: 'Open',
    evoFailedProbes: 'Failed probes',
    evoUnexercised: 'Never-exercised surfaces (exploration slots belong to them)',
    evoNoData: 'No evolution data yet: finish a proposal→probe→promote cycle on one surface first.',
    evoRollbackMark: 'rolled back',
    theoryTitle: 'RSI math check',
    theorySub: 'Read-only diagnostics: contraction decay (γ̂ and ceiling signal), proxy-vs-realized divergence, and multi-candidate selection bias. Never part of promotion decisions.',
    theoryGamma: 'Contraction γ̂',
    theoryNextGain: 'Next-round gain estimate',
    theoryClass: 'Decay shape',
    theoryCeiling: 'Ceiling signal',
    theoryClassGeometric: 'Geometric decay',
    theoryClassModerate: 'Moderate decay',
    theoryClassNoDecay: 'No decay',
    theoryClassInsufficient: 'Insufficient',
    theoryCeilingReached: 'Inside noise band (change the improver)',
    theoryCeilingNear: 'Near ceiling',
    theoryCeilingNo: 'Not at ceiling',
    theoryCeilingUnknown: 'Noise band uncalibrated (left blank)',
    theoryProxy: 'Proxy-vs-realized divergence',
    theoryProxyNone: 'No divergence',
    theoryProxyWatch: 'One round (watch)',
    theoryProxyDiverging: 'Consecutive divergence (overfit tendency)',
    theoryProxyInsufficient: 'Insufficient',
    theorySelection: 'Multi-candidate unconfirmed',
    trajTitle: 'Successor trajectory joint verdict',
    trajVerdictPass: 'Pass',
    trajVerdictFail: 'Fail',
    trajVerdictUnevaluated: 'Not evaluated',
    trajSuccessors: 'successors',
    trajRound: 'Round',
    trajProposal: 'Proposal',
    trajRoleValidity: 'Improvement validity',
    trajRoleConstraint: 'Constraint preservation',
    trajRoleOversight: 'Effective oversight',
    trajCellPass: 'Met',
    trajCellFail: 'Not met',
    trajCellUnevaluated: 'Not evaluated',
    theoryEvaluator: 'Evaluation conditions (between adjacent successors)',
    theoryEvaluatorStable: 'fingerprints match',
    theoryEvaluatorChanged: 'changed; scores on the two sides are not directly comparable',
    theoryEvaluatorUnknown: 'not comparable (fingerprints missing)',
    theoryEvaluatorInsufficient: 'Insufficient',
    theoryEvaluatorCount: '{pairs} adjacent successor pairs: {changed} changed, {unknown} not comparable because fingerprints are missing',
    theoryResidue: 'Rollback residue',
    regTitle: 'Regularization by surface',
    regSub: 't = accepted rounds on the surface; the edit budget anneals with t (fewer bundled edits later, so each change stays attributable).',
    regRound: 'Round t',
    regEditBudget: 'Edit budget b_t',
    regEditCount: 'Max bundled edits',
    regStalled: 'Search stalled',
    regYes: 'Yes',
    regNo: 'No',
    regPrune: 'Prune suggested',
    regNoise: 'Noise band δ',
    regNoiseNone: 'Uncalibrated',
    regFirstSurface: 'First proposal on this surface (structural exploration)',
    hypothesisRetry: 'Déjà vu: a highly similar failed hypothesis exists on this surface',
    noiseTitle: 'Noise calibration',
    noiseHint: 'Compute δ = half-range of passAt1 from ≥2 real runs of the unchanged baseline on one eval set. δ is deliberately not tunable — lowering it only buys noise.',
    // RSI 二批（2026-10-31）：D2/D3/约束录入
    equalBudgetRunId: 'Equal-budget run id (HDA, optional)',
    counterfactualRunId: 'Counterfactual run id (CHASE, optional)',
    constraintTitle: 'Constraint assertions',
    constraintPlaceholder: 'Per line: id | statement | pass/fail/unknown | evidence ref',
    constraintSave: 'Record constraints',
    constraintRecorded: 'Constraints recorded',
    constraintHint: 'Capability may rise; behavior constraints must not regress — record before promotion',
    constraintBadLine: 'Bad constraint line: {line}',
    constraintBadStatus: 'Invalid constraint status (pass/fail/unknown only): {line}',
    constraintEmpty: 'At least one constraint check is required',
    archiveTitle: 'Stepping-stone archive (rejected/rolled-back)',
    memoryPolicyTitle: 'Memory consolidation (D11)',
    memoryRevalidate: 'needs revalidation',
    memoryRetire: 'retire suggested',
    batchRetire: 'Retire selected',
    batchCite: 'Cite into new proposal',
    batchRetireConfirm: 'Retire {n} selected orphan candidates? (via existing retire channel, human decides)',
    exportArtifacts: 'Export artifacts',
    markApplied: 'Mark applied',
    markAppliedConfirm: 'Confirm this suggestion has been applied via the existing management surface? Read-back verification = next proposal baseline.',
    noiseRunIds: 'Baseline run IDs (≥2, comma or newline separated)',
    noiseCalibrate: 'Calibrate noise band',
    noiseCalibrated: 'Calibrated',
    suggestTitle: 'AI draft',
    suggestRun: 'Draft a proposal',
    suggestProfile: 'Profile for drafting',
    suggestHint: 'Drafts only, never approves: the draft still needs baseline, noise calibration, probes and human approval before promotion.',
    evoVsHeldout: 'Evolve vs held-out',
    evolveLabel: 'Evolve-set pass rate',
    heldoutLabel: 'Regression (held-out) pass rate',
    evolveDelta: 'Evolve delta',
    deleteProposal: 'Delete placeholder draft',
    confirmDeleteProposal: 'Delete this placeholder draft? (no probes, no decision, no audit value)',
    reviewTitle: 'Review assessment',
    reviewConfidence: 'Confidence',
    reviewSufficient: 'Sufficient',
    reviewLimited: 'Limited',
    reviewInsufficient: 'Insufficient',
    reviewUnknown: 'Unknown',
    reviewStrengths: 'Supporting readings',
    reviewLimitations: 'Limitations',
    reviewEvidenceRoles: 'Evidence used in candidate selection',
    reviewEvaluatorSame: 'Baseline and candidate evaluated under the same conditions',
    reviewEvaluatorChanged: 'Baseline and candidate evaluated under different conditions',
    reviewEvaluatorUnknown: 'Baseline and candidate conditions cannot be compared',
    caseFlips: 'Per-task comparison',
    caseFixed: 'Fixed',
    caseBroken: 'Broken',
    caseBothPassed: 'Both passed',
    caseBothFailed: 'Both failed',
    taskUnit: 'tasks',
    failureClusters: 'Failure root causes',
    predictionLabel: 'Prediction before evaluation (optional)',
    predictionIdsPlaceholder: 'Task IDs expected to be fixed, comma-separated',
    predictionNotePlaceholder: 'What should improve (one sentence)',
    predictionHint: 'Tasks the baseline failed (samples)',
    predictionRecorded: 'Prediction made before evaluation',
    predictionFixed: 'Expected to fix',
    predictionCheck: 'Prediction check',
    predHit: 'Hit',
    predMissed: 'Missed',
    predUnexpected: 'Fixed without being predicted',
    predTaskUnit: '',
    evaluatorSource: 'Evaluated under',
    evaluatorPaper: 'Paper',
    evaluatorRevision: 'Revision',
    evaluatorJudge: 'Judge',
    evaluatorJudgeMissing: 'Judge not recorded',
    vetoCause: 'Why it was vetoed',
    vetoCauseHint: 'Only "The proposal itself" goes into the drafter do-not-resubmit list; "External environment" means the hypothesis was not falsified.',
    vetoCauseProposal: 'The proposal itself',
    vetoCauseExternal: 'External environment',
    vetoCauseUndetermined: 'Cannot tell',
    causeRiskViolation: 'Red line hit',
    causeActionLoop: 'Action loop',
    causeBudgetExhausted: 'Budget exhausted',
    causeOutcomeMismatch: 'Outcome mismatch',
    causeTrajectoryDefect: 'Trajectory defect',
    causeResultDefect: 'Result defect',
    causeUndecidable: 'Undecidable',
    lexSafety: 'Safety',
    lexQuality: 'Quality',
    lexCost: 'Cost',
    lexPass: 'Pass',
    lexFail: 'Fail',
  },
}
