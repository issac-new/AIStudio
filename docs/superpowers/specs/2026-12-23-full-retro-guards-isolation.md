# 全面复盘改进批：守门失效、工作树隔离、类型检查覆盖

> 吸收总账：不适用（没有外来材料；处置的是吸收总账里的存量待定项 P209、P210、P211、P212、P263）

日期：2026-12-23。触发：用户令「全面复盘并改进 AIStudio，修订整体设计，并实施完成」——本规格覆盖其中的复盘改进批（修掉复盘核实出的守门失效、隔离泄漏与类型检查缺口）；设计文档的整体修订、全量回归、回归修复与发版各有自己的规格。事实底稿存仓外 `/Volumes/nvme2230/home-lab/ledger-refresh-20261222/retro-20261223/findings.md`，每条都由主会话亲自复跑或读码核实。

写给谁看：本仓 AI 会话与维护者——判断这批复盘改了什么、为什么这样改、哪些读数已经拿到、哪些还欠着。

## 复盘结论

这次复盘把问题归成五类，每类都有本轮核实过的实例，改进落在类的根因上，不只修实例。

| 类 | 共同根因 | 本轮实例 | 本批落点 |
|---|---|---|---|
| 守门写在旧布局上，整合后没跟着改，又没有「零扫描即失败」的自检 | 守门的扫描目标靠目录形态判断，没有结果下限 | 密钥扫描门一个仓都没扫却恒通过；上游文案键守门在主检出、工作树、连续集成里都被整文件跳过，2026-10-24 起一次没跑过 | 变更 1、6 |
| 来源不可达被解析成「空结果」，空结果被当成通过 | 解析函数不区分「没有发现」与「没有拿到结果」 | 依赖审计在审计源不可达时报「共 0」 | 变更 2 |
| 功能随重基线静默丢失，守门只测组件不测接线，补丁链没有类型检查面 | 重基线按文本合、不按行为合；三棵上游代码树的类型检查不在合并档任何一面 | 排队消息编辑与拖拽的客户端接线被删；补丁 043 的重锚残片让桌面主进程源码语法不通 | 变更 3、4、5 |
| 兼容垫片让旧路径静默落到主检出，工作树隔离被击穿 | 上游路径解析没有全部走统一解析序；垫片让错误路径「能用」而不是报错 | 工作树里原生命由两处与引擎产物一处共 3 处读到主检出的 vendor，另 7 处懒加载在显式指定上游根时仍走字面量；另有 4 个测试、1 个启动脚本写死旧路径 | 变更 6 |
| 一个事实抄在多处，主角有守门、配角没有 | 配角没有与事实源对账的检查 | 七类载体漂移（数据已在 2026-12-22 订正，守门缺口仍在） | 变更 7 |

## 变更

1. **密钥泄漏扫描门复活**（`simharness/tests/secret-scan-gate.test.sh`）。
   - 扫描目标改为本仓 git 跟踪文件，`vendor/` 除外（钉版上游基线，另走 `VENDOR_SYNC` 通道）；仓根按「环境变量 `MX_OVERLAY_ROOT` → 脚本所在仓」解析。
   - 零扫描即失败；带反例自检：临时 git 仓里植入两枚假令牌，扫描函数必须恰好报出这两处，否则本门失败。
   - 模式收紧与补族：「键名赋值」形态要求值是带引号的 24 位以上字面量，键名认大小写变体（原来只认小写 `api_key`，把 `token = _FLAG.set(True)` 这类代码行都报出来）；新增 GitHub、AWS、Slack、Google、Stripe 令牌与私钥块五个常见密钥族。
   - 假令牌按形态放行：AWS 文档范例（以 `EXAMPLE` 结尾）、顺序字母或数字、同一字符连续八个以上、一到四个字符的短周期重复、test 与 mock 一类说明词头。形态放行不了的 8 个测试向量登记进 `simharness/tests/secret-scan-whitelist.txt`，每条带出处。
   - 输出只带位置与掩码，不落原值（原脚本把整行原文打进日志）。
2. **依赖审计区分「没有发现」与「没有拿到结果」**（`scripts/dependency-audit.mjs`）。`normalize()` 遇到 npm 的报错对象（只有 `error`、没有 `vulnerabilities`）、pnpm 的报错对象、空输出或非 JSON，返回不可用；`audit()` 把它记成「该面未执行」，有面未执行就退出 2。守门用例加在 `scripts/__tests__/dependency-audit.test.ts`。
3. **上游代码树的类型检查进合并档**（`scripts/build.mjs`、`config/regression-matrix.json`、新测试 `custom/__tests__/desktop-syntax-gate.test.ts`）。
   - 矩阵的 `build` 面改跑完整构建 `npm run build:full`（原来只跑前端打包），超时上限 900 秒改 1800 秒，实测耗时出来后再收。
   - 完整构建在服务端类型检查之后加一步 ekko-agent 的类型检查（用上游根钉版的编译器）。
   - 桌面包不进完整构建的类型检查：它的完整类型检查要 electron 的类型声明，那要 `npm ci --prefix packages/desktop`（下载 electron），只在打包链里做；合并档里没有这份依赖，不装时报的 253 条全是「找不到模块 electron」及其连带的隐式 any。合并档里改设一道**语法门**：用同一份编译器对注入态 `packages/desktop/src` 全部源码做语法诊断，零容忍，另断言扫描到的文件数大于 10、主进程入口在扫描面内。
4. **补丁 043 去掉两处重锚残片**（`patches/043-desktop-rebrand-swarmstudio-strings.patch`）。块 `@@ -784,6 +786,108 @@` 有两处残片：开头在三行上下文之后又加了一遍 `await chatWindow.loadURL(url)`、`}` 与一个空行；结尾把基线里 `initializeDesktopBrowser` 函数头和它前两行（旧变量名 `root`）当成新增行，紧接着基线改名后的 `brokerRoot` 版本又作为上下文出现，函数头出现两次、第一个永不闭合。两处共 7 行已删，块头右侧行数 108 改 101。残片是 2026-10-21 升级上游 0.7.38 时混进来的，主干与 v1.0.26、v1.0.30、v1.0.32 三个发版标签上的补丁都带着它；吸收总账 P212 在 2026-12-17 已记档、没修。
5. **排队消息编辑与拖拽的客户端接线补回**（`patches/313-queue-edit-reorder.patch`，新测试 `custom/client/ide/__tests__/queue-edit-wiring.test.ts`）。服务端两个处理函数是完整的（`chat-run.ts` 的 `update_queued_run` 与 `reorder_queued_runs`，带会话权限校验，改完广播 `run.queued`），缺的是客户端：聊天状态仓库里发这两个事件的函数，以及消息列表对浮板 `edit`、`reorder` 两个事件的绑定。守门读注入态四个文件，逐环断言：浮板发出、消息列表绑定并转调状态仓库、状态仓库按会话号与载荷发事件并导出两个函数、服务端登记处理函数。
6. **工作树隔离泄漏修复**。
   - `custom/server/lib/upstream.ts`：新增 `findRepoRoot`（上溯找仓根，找不到返回 null）与 `sourceRepoRoot`（本模块以源码形态位于某检出的 `custom/` 之下才算开发态；打包产物的目录在 dist 里，哪怕还在仓内也不算）。`loadUpstreamModule` 开发态先按解析序取**当前检出**的树，取不到或加载失败再走字面量；打包态字面量优先。`repoRoot()` 的默认值改为锚定模块位置，不再依赖启动目录。加载次序抽成 `loadOrder`、逐个尝试抽成 `firstThatLoads`（全失败时抛第一个错误，它指向具体文件）。
   - `custom/server/controllers/ide/native-routes.ts`：远程工作区依赖的两处裸 `require` 改走加载器。此前在干净检出上开发态必抛找不到模块，被调用方的 `catch` 吞成 `backend_error`。
   - `custom/server/controllers/ide/devtools.ts`：IDE 启动 zcode 的引擎产物路径改用 `upstreamFile('zcode', …)`。
   - `custom/client/__tests__/i18n-upstream-keys-gate.test.ts`：纯净上游改取本仓提交基线（`git show HEAD:vendor/hermes-studio/…`），去掉跳过条件。注入态不入提交，HEAD 的 vendor 树就是钉版基线，主检出、工作树、连续集成取到的都是自己这一份。
   - 三处死路径清理：`custom/client/ide/__tests__/edit-resend.test.ts` 删没人调用的 `readUpstream`；`custom/client/ide/__tests__/ide-landing-fallback.test.ts` 删按相对路径的 `vi.mock`（没有任何代码经那个模块号引入 router，bootstrap 只经 `@/router`）；`custom/desktop/__tests__/linux-sandbox.test.ts` 的类型标注改指仓内 vendor。
   - `scripts/serve-server.sh`：解析序第三段（检出缺 vendor 时回落旧兄弟目录）在兄弟目录也不存在时报错退出，原先 `cd` 失败后变量为空，node 会在错误的目录里启动。
   - 新测试两个：`custom/server/lib/__tests__/upstream.test.ts`（加载器的仓根判定、开发态判定、次序、回退）与 `custom/__tests__/upstream-path-literal-guard.test.ts`（`custom/` 与 `scripts/` 的代码不得写死上溯进旧兄弟目录的路径；唯一允许的形态是紧跟在 `loadUpstreamModule(` 调用行之后的箭头 `require` 字面量；逐文件例外写明理由：`scripts/serve-server.sh` 是仓规第 9 条的第三段，`specialist-presets.test.ts` 的 routa 不是钉版树、只存在于机器级旧缓存）。
   - `custom/server/kanban/__tests__/specialist-presets.test.ts` 不改：它读的 routa 不在 vendor，按规则 9 第三段解析、缺席即跳过是正确行为。
7. **载体守门补位**（并进既有脚本与测试，不新增脚本）。
   - `scripts/verify-release-manifest.mjs`：发布批次与发布说明对账，起点写死为 v1.0.18（从它起每版有独立的一级版本节），从起点起每条批次都要有「# <批次号>」一级节，反过来一级版本节点名的版本必须已登记为批次；v1.0.17 及更早的批次记在「## 版本」节的驾驶舱行里，不追溯。团队包机器载体 `team/version.json` 的 `upstreamCommit` 必须与 `vendor/VENDOR.md` 的 hermes-agent 提交号按前缀相等。
   - `custom/__tests__/version-current-values-guard.test.ts`：数字总账 §C 版本基线表的八个版本行逐行等于载体；技能 README 的版本徽章与发布链接等于 CHANGELOG 最新版本节；CHANGELOG 点名的轮记档都在档，编号最大的轮记档已在 CHANGELOG 留号。
   - `skills/swarm-yuan/tests/test-registry.sh`：离线清单 `scripts/offline-manifest.conf` 里带版本的 10 条安装行，版本逐行等于注册表 `assets/registry/runtimes.tsv` 的基线（宿主两行与大小写不同的三行按别名对应）。
   - 未动的一类：注册表探针按字符串比，带通道前缀或提交后缀的行恒报漂移（P263 记档保留这一句）。
8. **文档与台账订正**。
   - `docs/DESIGN.md` 五处：单仓构建一节补开发态懒加载同序与「不得写死旧路径」；常用命令表里合并前回归的说明、`typecheck:harness` 的覆盖范围、`build:full` 的步骤与桌面语法门各一行；回归矩阵一节写明 `build` 面自 2026-12-23 起跑完整构建；机制登记表加一行「守门失效与工作树隔离（2026-12-23）」；挂账清偿行里的「当前矩阵 25 面」改为「当时矩阵 25 面，2026-12-23 为 26 面」。
   - `team/shared/research/absorption-ledger.md`：P209、P210、P212 改为吸收，P211、P263 改为收缩吸收，事项尾部各追加执行记录。
   - N39 台账（规格 `2026-12-08-systemic-retro-pending-batch`）两处锚点补 2026-12-23 复测读数：N39-17 的用例已迁到 `custom/server/simcenter/__tests__/observer-sessions.test.ts:108`，断言是比较两次响应的 `fetchedAt`，单文件连跑 20 次 0 红；N39-11 的管道断言现为 `simharness/tests` 18 行 7 个文件、`simharness/mux` 39 行 15 个文件，合计 57 行 22 个文件。两条的状态不动。这是已合入主干的规格，改写走 `SPEC_REBIND=1` 显式重绑，单独一笔提交。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 密钥扫描门保持自研模式，不把 gitleaks 接进门 | 门必须在推送前、合并、全量三档和连续集成里稳定执行；依赖外部二进制会让没有装它的环境直接失败或被跳过。本机用 gitleaks 做了一轮人工深扫：131 处全是测试夹具与文档示例，逐行复核未见真密钥 | 自研模式的覆盖面不如 gitleaks 的全部规则；gitleaks 保留为人工深扫手段，记在验证段 |
| D2 | 上游代码树的类型检查并进完整构建脚本与 `build` 面，不新增测试面 | 新增门须在机制预算登记并配对退役项；`scripts/build.mjs` 本来就是完整构建，缺的只是 ekko-agent 这一步 | 合并档 `build` 面耗时增加；完整构建的实测耗时与超时上限收口见验证段 |
| D3 | 桌面端在合并档里设语法门，完整类型检查留在打包链 | 桌面包的类型检查依赖 electron 的类型声明，合并档里装不上；语法门不依赖任何包，拦的正是出过事的那一类（补丁残片丢花括号） | 语法门查不出类型错；桌面的类型错仍要到打包链才暴露 |
| D4 | 043、313 改既有补丁，不另起补丁号 | 同一功能的修复归同一枚补丁，机制预算的在册数不涨 | 两枚补丁的块都要重过块计数校验与重新注入 |
| D5 | 开发态上游模块加载先走统一解析序，打包态保持字面量优先；开发态的判据是「模块目录在仓内 `custom/` 之下」 | 字面量路径在工作树里落到主检出的 vendor（垫片所指）；统一解析序是仓规第 9 条规定的顺序。判据不能用「找到了仓根」代替——打包产物的目录若还在仓内，上溯也找得到仓根 | 每次懒加载多几次文件存在性判断；打包态行为不变 |
| D6 | 载体守门并进既有脚本与测试 | 同 D2，不新增机制 | 既有测试文件变长 |
| D7 | 发布说明版本节的对账起点写死为 v1.0.18，不取「第一条带版本节的批次」 | 起点随数据浮动的话，删掉最早一版的版本节，起点会自动后移，照样通过 | v1.0.17 及更早的六条批次没有独立版本节，这一段历史不补 |
| D8 | 留待裁决的事项本批不动，列在交付说明里 | 属用户的决定：未登记补丁文件的归档、入库 `.bak` 的清理、团队包钉版基准、上游默认行为变更是否写进文档、红队技能脚本里的内置密钥样本是否留在公开分发的团队包里 | 这些缺口继续存在，直到裁决 |

决策只记在本节（`.swarm-yuan/decisions.jsonl` 已退役）。

## 验证

读数都是 2026-12-23 在工作树 `.claude/worktrees/ledger-refresh-v0848` 上取的。机器当时内存耗尽（32G 用尽，交换区用掉 11.8G，空闲两百兆以内），所以验证分成两层：单进程、单文件的测试逐个跑过；合并档 16 面与完整构建等内存恢复后跑，见本节末尾。

- **变更 1（密钥扫描门）**：`bash simharness/tests/secret-scan-gate.test.sh` 输出「PASS 密钥泄漏扫描（14656 个跟踪文件，零未登记命中；反例自检 2/2 报出）」，19 秒。迭代期的 6 个变异探针（键名大小写、形态放行、白名单）全部转红，记录在仓外 `retro-20261223/`。人工深扫：gitleaks 报告 131 处命中，逐行复核全是测试夹具与文档示例。
- **变更 2（依赖审计）**：`scripts/__tests__/dependency-audit.test.ts` 23 例通过（含新增 5 例：npm 与 pnpm 报错对象判不可用、空输出与非 JSON 与 JSON 数组判不可用、零发现返回空清单）。`node scripts/dependency-audit.mjs` 本身仍红，原因是清单外的高危通告与一条失效条目，属于依赖修复，不在本批（见台账刷新批）。
- **变更 3（类型检查）**：
  - ekko-agent：`tsc --noEmit -p packages/ekko-agent/tsconfig.json` 退出码 0，2 秒，峰值内存 457 兆。
  - 桌面语法门：`custom/__tests__/desktop-syntax-gate.test.ts` 2 例通过。变异探针 4 个全杀：把主进程源码改回主干上的两种坏样子（函数头重复、开头孤立尾巴），门都转红；诊断器不报错、扫描面收窄到只认 `.tsx`，也都转红。
  - 矩阵：`scripts/__tests__/regression-matrix.test.ts` 50 例通过。
  - 服务端：`npm run regress -- --axis typecheck-harness` 1 面通过，7 秒。
  - **完整构建未执行**：`npm run build:full` 与合并档 16 面都等内存恢复，`build` 面的超时上限待实测后收紧。
- **变更 4（补丁 043）**：块计数校验 41 块 0 不一致；`npm run clean && npm run inject` 38 秒，`RESULT status=complete`；注入后的 `packages/desktop/src/main/index.ts` 语法诊断 0 处（主检出同一文件在主干状态下是 2 处：第 813 行与第 1973 行）。
- **变更 5（补丁 313）**：重新注入 `RESULT status=complete`，终态核对四个文件各 2 处；接线守门 `queue-edit-wiring.test.ts` 5 例通过，干跑原树 13 项全过、7 个变异全杀。
- **变更 6（隔离泄漏）**：
  - 加载器单测 `custom/server/lib/__tests__/upstream.test.ts` 8 例通过；变异探针 6 个全杀（次序对调、分流恒走打包次序、去掉 `custom/` 前缀条件、全失败不抛错、解析序失败不回退、上溯不看包名）。
  - 路径守门 `custom/__tests__/upstream-path-literal-guard.test.ts` 3 例通过；变异探针 7 个全杀（不要求上一行是加载器调用行、不跳过中间注释、注释行不豁免、不跳过例外文件、例外清单塞进干净文件、正则收窄、不排除守门自己）。首跑时全仓只剩守门自己的 6 处示例串被报出，说明其余文件在这批改动后已全部干净。
  - 文案键守门复活后 3 例通过：中英文案键 3098 与 3080 个，系列补丁删 250 与 215、增 2351 与 2354，被永久丢弃 0。
  - 依赖加载器的服务端测试 15 个文件逐个跑，共 211 例通过（clusterinspector 三个、computer-use-routes、cua 的 rest 与 rest-scene、mapnotes-socket、matrix routes、zcode 的 engine-controller、projection-socket、workflow-routes、session-projection、engine-bridge、kanban column-automation、git）。
  - 其余受影响测试：`devtools.test.ts` 17 例、`linux-sandbox.test.ts` 6 例、`edit-resend.test.ts` 3 例、`ide-landing-fallback.test.ts` 2 例通过。后者首跑时进程中止过一次（退出码 134），崩溃栈是 Node 设置进程标题时调进 macOS 的 LaunchServices 后 `abort()`，属机器内存枯竭下的环境性崩溃，与被测代码无关，之后连跑 5 次全过。
  - 泄漏实证（仓外 `retro-20261223/leak-evidence-20261223.txt`）：在本工作树里，旧的相对上溯字面量把文件服务模块解析到主检出 `~/lab/AIStudio/vendor/hermes-studio/…`，把引擎产物解析到主检出 12 月 8 日的那份 `zcode.cjs`；新的解析序首选本工作树的 vendor，引擎产物在本工作树里不存在，按设计回落到 PATH 里的 zcode。
- **变更 7（载体守门）**：`scripts/__tests__/verify-release-manifest.test.ts` 32 例通过（新增 6 例：正例、删起点版本节、删中间版本节、多出未登记版本节、起点之前的批次不要求、`upstreamCommit` 改回上一底座的真实历史值）；`node scripts/verify-release-manifest.mjs` 在真实仓态上输出「四模块对账全绿；发布批次 24 条身份绑定一致」。`custom/__tests__/version-current-values-guard.test.ts` 17 例通过；变异探针 6 个全杀（数字总账 yuan 行、整体包行、驾驶舱行改旧，README 徽章改旧，轮记档路径改成不存在，最新轮次编号全部抹掉）。`skills/swarm-yuan/tests/test-registry.sh` 16 项通过 0 失败（原 13 项），系统自带的 bash 3.2 下结果相同。
- **变更 8（文档台账）**：`custom/__tests__/absorption-ledger.test.ts` 17 例通过；设计文档改动后 `version-current-values-guard` 复跑 17 例通过。N39 台账两处锚点的重绑提交见本规格所在的分支历史。
- **尚欠的验证**：合并档回归 16 面（`npm run regress -- --scope merge`，含改成完整构建后的 `build` 面）、完整构建的实测耗时、`sim-gates` 与其余重型面。这台机器的合并档回归在 2026-12-23 两次起跑都因内存在半分钟内跌到 1G 而中止，等内存恢复后补跑，读数回填本节。

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` 同批修订五处：单仓构建的上游解析序一节补开发态懒加载同序与「不得写死旧路径」及其守门；常用命令表四行（合并前回归说明、`typecheck:harness` 覆盖范围、`build:full` 的步骤、桌面源码语法门）；回归矩阵一节写明 `build` 面跑完整构建的由来；机制登记表加一行「守门失效与工作树隔离（2026-12-23）」；挂账清偿行的面数句改为当时读数。

## 任务卡

### 完成条件

密钥扫描门在本仓实扫非零文件数且零未登记命中，反例自检能报出植入的假令牌，把扫描目标指空时本门失败；依赖审计对报错对象判不可用；ekko-agent 的类型检查随完整构建执行且零错；补丁 043 落位后桌面主进程源码语法零错、桌面语法门进合并档；排队消息编辑与拖拽的事件从客户端发出；在本工作树里开发态懒加载取到的是本工作树的 vendor；六处载体各有守门且变异探针能杀死；设计文档五处同步。

### 输入与来源

事实底稿 `retro-20261223/findings.md`；吸收总账 P209、P210、P211、P212、P263；N39 台账（规格 `2026-12-08-systemic-retro-pending-batch`）；gitleaks 深扫报告 `gitleaks-report-20261223.json`。

### 工作流边界

改守门脚本、审计脚本、完整构建脚本与回归矩阵、补丁 043 与 313、`custom/server/lib/upstream.ts` 及其调用点、相关测试、启动脚本、载体校验脚本与守门测试、设计文档与台账。不动宿主安装树与网关；不动 `vendor/` 基线。

### 工具与副作用

补丁改动后重新注入并过块计数校验；守门用变异探针验收（改坏一处数据或一处实现，对应守门必须变红），探针定义与跑法存仓外 `/Volumes/nvme2230/home-lab/ledger-refresh-20261222/tools/mutate-run.py` 与 `retro-20261223/mut-*.json`，跑完按字节还原。

### 结果与证据

本规格「验证」节的读数；证据存仓外 `/Volumes/nvme2230/home-lab/ledger-refresh-20261222/retro-20261223/`。

### 异常与恢复

验证红：逐条定性，不改测试或门禁来过。回退：本批的代码、测试、补丁与文档一笔提交，按提交整体回退；N39 台账两处锚点的重绑另有一笔。

### 验收反例

密钥扫描门输出「0 仓」或零文件却通过 → 红例。植入假令牌后门仍通过 → 红例。依赖审计对报错对象报「共 0」→ 红例。桌面主进程源码有语法错而语法门通过 → 红例。在本工作树里懒加载解析到主检出的 vendor → 红例。发布清单新增一条批次而发布说明没有对应版本节、校验器仍通过 → 红例。删掉 v1.0.18 的版本节而校验器仍通过 → 红例。
