---
name: tech-component-ledger-refresh-orch
description: "刷技术组件台账：全调研区组件线扫描→基线锚→上游实测→判级分档。"
version: 1.8.1
tags: [research, ledger, delta, upstream-tracking, orchestrator]
metadata:
  hermes:
    unattended: ok
---

# 技术组件台账刷新（orchestrator 本域版）

> 本件承载「组件型台账差异比较」程序——调研对账的第三轴（另两轴：落地对账/内容重校正在
> default 的 `research-ledger-reconciliation`，读无边界写有边界，勿在此重述）。
> 三轴分工：落地对账管「产物→落地」、重校正管「内容真伪」、本件管「上游版本轴」。

## When to Use

- 用户要「技术组件台账」「补全历史所有差异比较」「更新到最新版」
- 上次调研过的 repo/CLI/框架要對上游版本增量（含派增量卡前约判级）

## 口径铁律

- **只收组件型调研线**：有版本轴的对象（本地 clone / 调研单元以仓库名命名 / 报告含 HEAD-commit-tag 锚）。方法论类（微信文/论文/无版本轴）不入组件表，其落地归单元对账。
- **「历史所有」= 全部调研区**：不止 `shared/research/`，含外置盘归档区（如 hermes-docker-sandbox/workspace/research）与 `~/workspace/research`。只盘一个目录=子集，方向错跑满一轮=白烧预算。旧基线台账本体常在外置盘，先 find 定位再开工。
- **3 个月退役线（用户裁决，长期有效）**：上游 `pushed_at` 距基准日 >90 天 → 保留历史轨迹、标 RETIRED、不再跟进。退役 ≠ 删除——调研报告/裁决矩阵/落地物原位保留，只停上游增量跟进（移出 🔴🟡 观察名单）。临线（75-89 天）标「观察至 +90 天日期」；在跑卡未收口的临线组件，卡收口后退役。复活条款：重跑时对 RETIRED 线仍查一次 pushed_at，复活即回观察名单按新增量重判级。

## 盘点三查升级：以目标提交树为准（2026-12-03 增 v1.4.0，上游 OpenExecutive #1153）

> 来源：v0.8.1 notes 实证「Added 载某条而树里没有」——notes 双向不可信（既会误载已回退特性，也会按 override 略去真实加删对）；delta 报告 `openexec-delta-20261203/REPORT.md` §5/§8 N5''。「盘点上游增量以 git 历史为准」自此升级为「以目标提交的树为准」。

- **已发版 release notes 条目（含 Added）逐条对照该 tag 的实际代码树核验**：`git show <tag>:<path>` / `git ls-tree` 实测特性在不在；条目出现在 notes ≠ 特性在该版本。
- **三查**：①同段回退——同一窗口内 add→remove 的加删对；②回退后再加回——取回但未随 tag 发布的回摆；③目标树核验——特性在不在以目标 tag/HEAD 的树为准，不以 notes、commit message 或区间提交清单为准。

## Procedure（4 步）

1. **组件面扫描**：os.walk 全调研区（跳 .git/node_modules/.worktrees/.citation-cache）抓两信号——本地 clone（目录含 .git 或 README+LICENSE/pyproject/package.json）+ 调研单元名含 repo 关键词；再对全部 md 跑 `github.com/<o>/<r>` 正则汇总。正则直出数虚高一个量级（引用噪声），几百候选里真调研对象只有几十个——三层信号交叉后人工确认。
2. **基线锚提取**：逐组件从报告头部抓版本锚（HEAD <sha> / commit <sha> / tag / npm/PyPI 版本）。仓库名拿不准时从报告正文或卡 body 抓 github.com 正名，禁凭印象猜 owner——猜错仓 404 会把活仓误判死水；猜错连吃 404 时停止换词连猜，改 `gh search repos <名称> --json fullName` 一次正名（org 更名/迁移常见，搜索结果即权威 fullName）。
3. **上游实测**（全部 gh api，5000/hr；禁裸 curl api.github.com，60/hr 一次批量就耗尽）：
   - `gh api repos/<o>/<r> --jq '{pushed_at,stargazers_count}'` + tags 批量拉
   - npm 包走 `dist-tags --json`（latest 可能落后 next/alpha 数个 rc，只看 latest 漏增量）
   - PyPI 走 `/pypi/<pkg>/json`
   - 活跃度：`commits?since=<基线次日>——per_page=100 返回 100 是封顶值，写「≥N」不写精确值`
   - 维护意图探针（「还做不做」判定，活跃度之外）：closed feature issue 看 `state_reason`
     ——`not_planned`=官方明确拒绝该方向，比「无迹象」强一级；release 追踪 issue 的
     清单里 grep 关怀项；license 查 fork 自适配可行性。release 停更≠弃养：commit 活跃
     +发版慢=维护中但发版懒，`archived:true` 才是弃养
   - 精确总数（delta 报告验收要求时）：`gh api repos/<o>/<r>/compare/<基线sha>...HEAD --jq .ahead_by`；上游 CHANGELOG 不可作增量唯一源——多数仓发版才 backfill，增量判定以 compare/commits API 为准
   - git 快照型基线：`git fetch origin <branch> && git rev-list --count HEAD..origin/<branch>` 零成本出落后数
4. **判级与落盘**：🔴 大增量（>20 commits 或跨 minor）→ 派增量调研卡；🟡 轻跟 → 合观察卡；🟢 零增量/死水/已裁决退役 → 完结。表四栏：基线/上游现况/差异判读/处置。🔴🟡 判级即派卡依据，放行前交用户裁决。派增量卡验收冻结五件：精确 commit 总数（compare API 非封顶）、主题聚类表、基线过期结论清单（逐条引基线报告原节）、吸收建议三档（必吸收/可选/不吸收）、关键论断带 sha/tag 锚点 + 落盘路径写死。

## 点名补全轮：「X 没更新/没有」类反馈的派卡前定位

- **先定位 X 的身份再派卡，三查**：①grep 台账终态件 + research/ 专题目录——已登记线漏刷走刷新/增量卡；②**从未登记=首登线**（「没有」常是字面意思），走基线首登卡，不套刷新/验证轮模板；③X 同时命中本机同名词资产（如「agent teams」既是上游项目名又是本机 profile 群）时，先向用户确认指向再派——按本机解读默认开工可能整卡跑偏（多派不相关审计卡=白烧预算）。
- **首登基线卡要点**：预置锚事实（org/仓正名、最新 release、技术栈第三方口径）写入 body 并逐条标「须实测复核」；基线差异以最近两 tag 窗口做；报告末尾附台账新行定稿文本（判级行草稿），**worker 不直接改台账 md——orchestrator 统一落盘防并发写**；验收含 file:line 锚数下限、advisory 清点（0 也给查询证据）、判级+触发条件+下轮 anchor、吸收建议分级映射本机落点。
- **CLI/本机已装组件首登的锚结构**（不同于纯 repo 线）：锚=「本机实测 `--version`+安装路径」对「上游 latest（gh releases + npm dist-tags 双页，stable/alpha 分离）」的落后态 + 本机依赖面（cc-switch lane 映射/ACP 桥版本/直连技能面）+ 双通道 advisory（repo + npm 包面分别查）；**本机在役生产组件一律只读实测，升级动作写「呈用户，禁自升」进台账行与判级**——worker 无权重启/升级生产底座。
- **机制面联动候选项单列待裁决**：上游近窗 release notes 里审批/沙箱/hooks/权限模型类机制变化，报告里给「联动候选清单」（编号 + 映射本机技能落点），worker 不动技能文件，裁决权在用户/orchestrator。

## 首登/追加落盘程序（orchestrator 侧，worker 产出行定稿后执行）

1. **先 .bak 备份再动台账**：`cp 台账 台账.bak-<date>`；既有 `<date>` 备份被早轮占用时加组件后缀（`.bak-<组件>-<date>`），**不覆盖早轮备份**。
2. **三件套写入**：①域表新行（追加该域表末位）→ ②域表头「（N 条）」计数同步 + 全表合计口径（判级节散文里写「全表合计 N 行」处一并修正）→ ③§二-当轮判级节追加 bullet（同轮多张首登卡共用当轮节、逐卡一条 bullet，不每卡新开一节；bullet 含产物调研单元路径+下轮 anchor+破窗阈值+退役线）。
3. **行数一律以落盘当刻盘上台账为基重新推导，禁照抄报告定稿稿**——首登卡并发跑时各卡的「N→M 行」修正是按报告撰写时点的台账算的，落盘前 M 可能已被另一卡改动（实锤：数据栈卡定稿写 54→58，落盘时双 harness 行已先行落盘，实际须按 56→60 写）；只信任盘上实数 + 本次新增行数做加法。首登**新域**（非追加既有域表）时整节插入末域之后、「## 四」之前——计数脚本以 `### ` 三级标题划域，新域自动纳入，无需改脚本。
3. **机械验数收尾**：跑 `scripts/verify-ledger-counts.py <台账路径>`（rc=0 且逐域 OK 才算落盘完成；脚本报 MISMATCH 先查自己写入，勿改脚本口径迁就错数）。

## 本机升级落地（机械比对抓到落后后执行）

1. **bundle 类**：下载→SHA256+字节数双验锚→解压冒烟（doctor 或 `--version`）→按既有目录规约归位。
2. **换绑全部钉点面**：wrapper 本体 + 全部 profile config + 全部客户端注册面，逐处 `.bak-<date>` 留底；换绑后全树 grep 旧版本串，残留清零才算完。
3. **npm 类**：`npm install -g <pkg>@<ver>` 后 `--version` 实测；docker 在产组件升级另走部署 skill，不在本件。
4. **验收出证**：doctor（env 直注）全绿 + 端到端做一次真实工作（真实样件反编译/真实调用一次）留 evidence id——「装好了」以真实调用产物为准，不以安装成功输出为准。
5. **台账同步**：行内注记升级+出证锚；换绑过程抓到的钉点漂移类隐患记勘误节（教训），不静默改。
6. **版本换装后的 stale 面两类批量刷新**：主工具升级后 skill 副本（各客户端 skill 目录）与 client registration（全部客户端注册面）会整体 stale——这是预期批量修复而非故障；全部刷新后复跑 doctor 确认 stale=0 才收口。钉点面清单不是静态的：registration 刷新会暴露新客户端面（codex/gemini 两面系 7.2 registration 刷新首次入列 Kuna 钉点清单），每轮从 registration/config 输出重新枚举钉点面，勿复用上轮清单。
7. **doctor 双入口分工**：工具 inventory 与 provider/env 常是两个命令（如 REA：`rea mcp doctor` 自含工具面，`rea doctor` 报 provider env 需 env 直注）——两处都跑，红项按面归属定性，勿把 provider 面红项当安装失败。
8. **依赖工具锚契约（不抢跑）**：被主工具包住的工具（jadx 桥等）升级以主工具官方 doctor 锚为准——上游发了新版而主工具锚未跟进时暂缓，锚动再动；先动会把兼容性责任抢到自己手里。

## 产物契约

- 台账落 `shared/research/<主题>-ledger-<date>/` 目录（专题目录，勿散在 research 顶层）
- **终态 = 单文件**（2026-10-28 用户裁决整合）：`tech-components-ledger.md` 一件统管（维护契约+判级汇总+分域总表+能力差异明细+欠账登记+验证锚+勘误+变更日志）。历史三件套（主索引/动作验收卷/历史差异卷）已归档同目录 `archive/`，不再生成
- 退役登记两处落位：终态文件判级汇总节列 RETIRED 名单（组件/末次 push/静默天数/处置），分域表对应行内加 `→ RETIRED <日期>` 后缀
- 勘误纪律：整合/重跑时发现的判级矛盾、幽灵条目记入「整合勘误」节，不静默改
- 每行差异判读必须本日实测锚（gh api/npm/pypi 输出），禁记忆引用
- **批次产物随台账持久化**：上游实测批次 txt/release notes/验锚 bundle 落 scratch 会被 24h 清理——随台账同步复制进专题目录（`ledger_upstream_<date>.txt`、`<tool>-<ver>-release-notes.md` 命名），台账内引用 scratch 路径的行以持久副本为准
- 半衰期：随单元对账季度重跑；点名「组件台账」时增量重查 🔴🟡 两档（🟢 死水线与 RETIRED 线各查一次 pushed_at 即可判是否复活；🔴 观察面附带派卡优先级排序——本机常驻 runtime 依赖的组件排最前）

## Pitfalls

- **产物异位回收**：建卡即被误派 worker 的话，worker 可能把台账文件从专题目录挪到 research/ 顶层——回收时先 ls 全目录定位再归并，md5 对上原指纹才认；按「专题目录缺文件」误报丢失后重写会造双事实源。
- **外置盘与 shared 副本不同步**：同名调研目录在外置盘与 shared/research 内容可能不同步，增量调研以 shared/research 为准。
- **api.github.com 限流**：批量查上游必须 gh api（认证 5000/hr）；裸 curl 60/hr，30 仓一次批量就耗尽。
- **整合/合并台账必须机械对账收尾**：脚本提取源件与终态件的行集（首列组件名归一化）做差集——人工通读合并必漏行；合并行/归并索引行（一行列多组件）逐项展开核对。漏行与判级矛盾记入勘误节，不静默改。
- **相近仓库名混记**：两条依赖线可能共用一个俗称（`<o>/agent-skills` 与 `<o>/skills` 可以是两家）。写基线行前 `gh api repos/<o>/<r>` 验证存在性，404 即混记信号；「某产物依赖此线」的表述对产物 upstream 字段核实，勿转述任务卡。
- **挂起条件即时落位**：表内条件行（如「卡收口后退役」「观察至 <日期>」）在触发事件发生当天改写对应行——已满足未执行的条件行会在下一轮机械抽查被抓。
- **部署转正即登记（2026-11-17 实证）**：在产组件 WeKnora（生产 KB，docker 5 容器）上线两周从未入账，靠复盘全面性扫描才抓到——季度重跑的全面性扫描只是兜底。对策=部署类 skill 收尾清单加「组件台账登记」步（台账维护契约第 6 条），部署转正当日登记。全面性扫描程序=调研单元 github 引用+版本锚提取（引用次数≥3 过滤噪声），一轮可抓出建账后的全部漏登线。
- **本机面机械比对纳入每次重跑（2026-11-17 首次执行）**：`npm view <pkg> dist-tags` × 本机 `--version` 逐组件对照，首次执行即抓到 agent-desktop 落后一版（上游 1.3.1 发布于本机升级 1.3.0 同日晚间）。docker 在产组件用 `docker ps --format '{{.Image}}'` 对照上游 tag。此比对是勘误 #9（静默升级漏记账）的机制化对策。
- **wrapper/config 指向必查（2026-12-15 勘误 #20 对策）**：有 env 换绑的组件（REA_KUNA_COMMAND 类）不能只对 binary `--version`——profile config/mcp registration 里的安装路径指向要与台账基准比对（Kuna 1.1014→1.1015 静默升级靠 config 实测抓到，binary 对版本看不出换绑漂移）。清扫面=**全部 profile** 的 config.yaml + 客户端注册面（.claude.json/.dsh/.kiro/.zcode 类），一行 grep 版本钉定路径模式即可；陈旧钉点常是潜伏失效（钉的版本低于当前工具门禁），发现即统一到现役版而非只标记。清扫面还必须含 **wrapper 脚本本体**——wrapper 是 MCP spawn 入口，其内 `export` 后写覆盖外部传入 env，spawn 面实际生效的是 wrapper 钉的版本；只统一 config/注册面漏 wrapper，会出现「doctor 读自身 env 全绿、真实调用仍走旧版」的假阴性。换绑类验收要与 spawn 路径同构：env 直注后跑 doctor + 沿 wrapper 启动做一次真实调用。
- **引用计数先按污染源分解再判门槛**：裸 grep 命中数常虚高三个量级，污染源典型三类——修改日期字段含目标子串（`modify` 类词命中 JSON 时间戳）、node_modules、锁文件；逐类排除后若仍超标再按白名单目录（profiles/shared/skills/ledger 本体）重数真实引用。实锤形态：某组件裸搜 2 万命中、分解后真实引用仅 45 文件且全为情报提及——不分解会把纯情报线误判成实锤漏登线。
- **域表增删行同步表头计数（2026-12-15 勘误 #21 对策）**：分域表「（N 条）」声明与实数行数会历史漂移；增删行当轮同步改表头，机械对账把「声明 vs 实数」列为必查项。计数脚本域边界在 `### 3.x` 三级标题，遇任何 `### ` 即重置——以 `## ` 二级标题为边界会把同节后续域表行误计入前域。判级汇总散文里的行内计数（「RETIRED N 条」类）脚本数不出——收尾清单固定加一步：实列清单行数 vs 声明数对一次（2026-12-20 机械复查抓到「7 条」实列仅 6 线的计数笔误，勘误 #25）。**脚本过滤表头/分隔行按首格精确匹配（'组件'/空/'--' 前缀），禁按内容关键词**——数据行首格可含「基线锚」等词，按关键词过滤会把数据行误滤成「实数远小于声明」的假 MISMATCH（实锤：实数 39 vs 实际 54）。
- **多 SDK tag 仓 tags[0] 可能是排序假象（2026-12-15 x402 实证）**：混合命名 tag 仓（`v1` 与 `pypi-x402@v2.31.0` 共存）按字母序返回，`v1` 排顶不代表新发版——判增量前查 tag 指向 commit 的日期，SDK 增量以 compare API 为准。
- **tag 锚 compare 非零先对存量**：`compare/<tag>...HEAD` 的 ahead_by 含上一轮就已存在的「HEAD 超前 tag」存量——与本轮台账记录的上轮存量值精确对账，差值>0 才是锚后新增，差值=0 即闭环维持；禁把存量判成增量（对 tag 锚的闭环复核尤其如此）。
- **doctor/健康检查红项先验探针壳产物**：调用壳自带旧 env（如 JAVA_HOME 指旧 JDK）会把检查打成红项；定性回归前显式注入正确 env 复跑一次。MCP 入口 wrapper 尾部是 exec，不可 `source`（会顶掉子壳）——模拟 spawn 环境用 env 直注（逐个 export 后跑命令）。
- **残留/钉点检查禁对大目录递归 grep**：工具数据目录（`~/.dsh` 类）可达数 GB，递归 grep 直接超时——对升级时已枚举的钉点文件清单逐个 grep（registration/config 输出本身就是清单）；目录级遍历只用于发现新钉点面，限文件名模式+maxdepth。
- **生态单卡点判定以官方变体证据为准，不以版本命名推**：升级路径（如 Flink 1.20→2.x）先逐生态组件找官方兼容变体证据——官方 README 支持矩阵、maven metadata、Docker Hub tags 三源对照；connector 版本串后缀（`_flink-1.20` 类）不证明 2.x 变体不存在——独立制品线（`flink-connector-*-2.x` 类）常与主版本线并存。漏查会把「唯一卡点」判错、把可升路径判死。
- **台账定稿到执行之间上游会发新版**：升级矩阵/判级落地执行前复核官方最新 release 页一次；检索时点写进矩阵，后发新版追加「检索后增量」节而非改写历史判级——用户执行时拿到的才是当时最新事实。
