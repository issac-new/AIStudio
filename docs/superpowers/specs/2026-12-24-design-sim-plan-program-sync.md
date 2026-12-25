# 设计正本与推演方案、推演程序同步到当前基线（2026-12-24）

> 吸收总账：不适用（没有外来材料；同步对象是本仓自己的设计正本、推演方案与推演程序）

日期：2026-12-24。写给谁看：维护推演方案与程序、设计正本与入口文档的人。

用户 2026-12-24 令「更新设计文档及推演方案程序到最新版」。三棵上游基线当日核对都已是最新发布（ekko-studio v0.8.48、hermes-agent v1.1.0、zcode 82a618d4），不需要换血；要追平的是上一次同步（提交 `7566327310`，2026-12-06 02:29）之后合入主干的 83 个合并批。读完本规格应能判断三件事：推演程序在新基线上哪里会断、方案正本补了哪些条款、哪些缺口有意留到下一批。

## 变更

本节与「背景」节里的行号都是改动前的位置，按主干 `4dc2bdf0fb` 读；改动后的位置以文件现状为准。

### 背景：四路只读审计核出的事实

- 推演方案正本 `docs/superpowers/specs/2026-10-05-mux-v8-fullflow-plan.md` 自 2026-12-06 起零改动；运行基面段（第 98 行）仍写 hermes-agent v0.23.6、hermes-studio v0.8.39、zcode 4.0.0、整体包 v1.0.26-overlay。
- 推演守门套件在改动前全绿（shell 守门 0 失败、vitest 31 文件 383 例通过，主干 `4dc2bdf0fb`），所以下面的问题是「落后于新基线」，不是现有故障。
- 宿主安装树已是 v1.1.0（`git -C ~/.hermes/hermes-agent describe --tags --exact-match` 输出 v1.1.0，提交 `064c0c9df2d`），但宿主树里补丁 803 的 `unmarked_decision_tier`、补丁 410 的 `_ctx_checkpoint_recap` 都不在位；宿主补丁登记脚本 `~/.hermes/patches/apply-source-patches.sh` 自 2026-12-22 起未改。

### 一、推演程序（`simharness/` 与两件配套）

1. **补丁 643 按 v1.1.0 重生成**。`patches/643-agent-mautrix-darwin-ungate.patch` 让 macOS 装上裸的 Matrix 库，原上下文是 `mautrix[encryption]==0.21.1` 排在 `matrix = [` 首行；上游 v1.0.0 进仓（提交 `2e281fb755`，2026-12-08）起首行改为裸 `mautrix`，v1.0.8 起钉 `mautrix==0.21.2`，加密项另立 `matrix-e2ee`。对 v1.1.0 纯净文件试贴报 `patch failed: pyproject.toml:280`；推演程序随后判定「冲突且语义未在位」并中止（`simharness/mux/mx-lib.sh:1190`）。重生成后新增行钉 `mautrix==0.21.2; sys_platform != 'linux'`。
2. **Matrix 依赖钉版进位 0.21.2**：`simharness/mux/mx-lib.sh:2043`、`:2046` 与 `simharness/mux/mx-sim-mautrix-ensure.sh:34`（后者注释「与上游 matrix extra 同版钉」已不成立）。基线钉版见 `vendor/hermes-agent/pyproject.toml:308`、`:323` 与 `uv.lock:3406-3407`。
3. **覆盖层补两面镜像，回灌次序补兜底**。补丁 604 的一段落在上游新建的 `hermes_cli/kanban_db_context.py`，在纯净树上贴不上；程序用来识别「语义已在位」的标记 `HISTORY_CAP` 子串误命中基线 `tools/builtin/files/tracking.py:74` 的 `_READ_HISTORY_CAP`，之后漂移守卫找不到回灌来源而中止（`mx-lib.sh:1074`）。做法：
   - `runtime/` 新增 `gateway/platforms/api_server.py` 与 `hermes_cli/kanban_db_context.py` 两面镜像（内容取仓内注入态的同名文件），按既有流程登记进运行时清单。
   - `mx_drift_audit` 的回灌源由「纯净源取覆盖层、宿主源只取宿主树」改为「宿主源先取宿主树、宿主树不含补丁内容再取覆盖层」；纯净源仍只取覆盖层，覆盖层也没有时明确失败，日志写明回灌源。
4. **派单层缺省进 launchd 环境段**。`KANBAN_UNMARKED_TIER` 此前只导出进进程树（`mx-lib.sh:111`），而网关缺省由 launchd 拉起（`mx-up.sh:203`），只读 plist 环境段，段里没有它（`mx-sim-gateway-service.sh:35` 的 `gateway_env`）。在 `gateway_env` 增这个键，取值 `${MX_KANBAN_UNMARKED_TIER:-T1}`，与 nohup 形态一致。
5. **开跑前核验第 ⑮ 条改指真实写入面**。原判据盯 `tools/file_tools.py`，上游 v1.0.3 已把该模块拆进 `tools/builtin/files/`（`write_file` 在 `tools/builtin/files/tool.py`）；覆盖层里的 `runtime/tools/file_tools.py` 全仓零导入。新判据：`tools/builtin/files/` 下 `local_config=` 零命中。
6. **定时任务主动建议在推演环境显式关**。上游 v1.1.0 起 `cron.proactive` 未设即开（`vendor/hermes-agent/cron/suggestions.py:98`），推演三份配置生成器（`mx-lib.sh:1227`、`:1361`、`:1443`）不写 `cron` 节，审批臂不认「Schedule this job?」建议卡。三处写 `cron.proactive: "off"`，`MX_CRON_PROACTIVE=on` 可改回。
7. **总监职能词补全改用带 yaml 的解释器，失败不再静默**。`simharness/mux/mx-up.sh:95` 用系统 `python3` 导入 yaml，本机 3.15.3 没有该包；同一函数的补全文本里有一处把 `'\n'` 写成了真换行，是语法错。两种报错都被 `2>/dev/null || return 0` 吞掉，补全永不生效而日志无痕。改走同文件 `_mx_diag_suppress` 的解释器选择，修掉语法错，失败时留一行带解释器报错尾部的告警，仍不阻断启动。
8. **探测组 19 停止负例改用双令牌**。`/api/harness/sim-launch/stop` 自默认拒绝批起仅超管可调（`registries/server/platform-route-policy.ts:298`），探测用评审员工 fanfan 的令牌（`aipay-scenario.sh:2277`），拿到的 403 来自路由守卫。`mx-capability-probes.mjs` 增 `--admin-token`：主负例用超管令牌探，断言拒止且错误文案不是路由守卫的「需要平台超级管理员权限」；另立一条对照负例，用员工令牌断言被路由守卫拒。超管令牌取不到时主负例记失败，不静默跳过。主负例触发前先查状态：有在跑的推演运行时就不发停止请求，如实记跳过（停止请求会真停）。
9. **报告的观测信号行读证据三态**。`/api/harness/obs-signals` 已带 `evidenceStatus` 与 `reasonCode`（`custom/server/obssignals/signals.ts:277`），报告生成器只读总数（`mx-report-gen.py:3285`），轨迹目录缺席时画成零值。证据状态不是 `collected` 也不是 `measured_zero` 时，该行写「读不到」并带状态与原因码。只看证据状态，不看 `available`：服务端「实测为零」的行也带 `available:false`。
10. **步 18b 的技能纪律改口径**。`simharness/skills/aipaydev-dev/SKILL.md:153` 让小程序研发员工调运行时自证端点，该端点四个执行路由仅超管可调（`platform-route-policy.ts:84-87`）。纪律 8 改为以 miniprogram-automator 直跑为准，端点注明仅导演（超管）可用。
11. **文案、计数与路径订正**：
    - `aipay-scenario.sh:2268`、`:2285` 的「十七组」改「十九组」；`simharness/tests/capability-probes.test.ts:2`、`:6` 头注同改。
    - `simharness/README.md`：运行基面段重写（第 7 行）；「三十四项核验」改「三十七项」（第 23 行）；「vitest 143 测」改实际读数（第 36 行）。`simharness/tests/v846-governance-closure.test.ts:32` 用例名同改。
    - `mx-lib.sh:1766` 注释「九步」改「十一步」。
    - `mx-prelaunch-check.sh:160`、`:165`、`:170`、`:189` 的回落路径在旧兄弟目录之前补 `vendor/hermes-studio/dist` 一级。
    - `mx-hermes-shim.py:9` 的硬编码根路径改为按 `AIPAY_SIM_ROOT` 解析，原路径作回落。
    - `mx-prelaunch-check.sh:157` 的「纪律 75」是方案 §4.3 的缺号，改成在册编号或删引用。
    - `mx-lib.sh:108` 等处注释里的行号与版本串按当前树订正。
    - `aipay-scenario.sh:1807` 注释里步 18b 的通道口径同第 10 条；`capture-plan.env:114` 按行号引用技能文件的锚改成按纪律编号引用。
    - `mx-lib.sh` 自愈段头注写「平台门是构建期漂移产物」，核对 v1.1.0 基线：`[tool.hermes.extras-platforms]` 的 matrix 门是上游有意的平台政策（`vendor/hermes-agent/pyproject.toml:648-652`，段内注释写明放宽门是另一项决定）。头注改为现状，并写明第 ② 步只改门、依赖标记由补丁 643 提供、旁路装包是兜底。
12. **新增守门 `simharness/tests/sim-baseline-sync.test.sh`**（run-gates 自动纳入；不新增门、脚本或账本，机制预算不动），四项断言：
    - 推演专用补丁可贴性：对 `_rt` 清单里不在 `patches/series` 的补丁（现有四枚：569、636、637、643），逐枚对仓内注入态树做只读试贴，已在位或可贴上才通过；已知缺口以显式豁免条目登记，每条带理由与到期条件，条目只许减。
    - Matrix 依赖钉版：推演程序里的钉版等于基线 `pyproject.toml` 的钉版。
    - launchd 环境段含 `KANBAN_UNMARKED_TIER`。
    - 定时任务档位：`_mx_cron_proactive` 对未设、on、off、非法值四种输入的取值，非法值记日志且日志走标准错误；三份配置生成器逐份把档位写进 `cron` 节，不覆盖该节已有的其它键。
    报告观测信号行的证据三态断言不在这个文件：报告生成器没有主守卫，导入即整轮生成，那条断言与报告其余断言同处 `simharness/tests/report-three-elements.test.ts`。
13. **审计器与测试报告模板补齐第 18、19 组**。`mx-report-audit.py` 查 19 的必齐组只到十七组（2026-11-17 起的口径），模板 `templates-pending/test-report.md` 的 §8.1 与机械核对判据 18 还写十三组。必齐组补 `sim-product`（2026-11-26 起的轮次）与 `l034-faces`（2026-12-03 起的轮次），模板 §8.1 与判据 18 改十九组。`report-three-elements.test.ts` 增一例，按轮次号执行必齐组的计算原文，断言 7、17、18、19、19 组。
14. **探测与报告两个测试文件各补一例**。`capability-probes.test.ts` 补「有在跑的推演运行时」：夹具在路由前改写状态应答并记下停止请求次数，断言主负例一次停止请求都不发、如实记跳过、退出码 0。`report-three-elements.test.ts` 的三态用例见第 9 条。

### 二、推演方案正本

1. **运行基面段重写**（第 98 行）：hermes-agent v1.1.0（`064c0c9df2d`）、hermes-studio v0.8.48（驾驶舱 0.8.48-studio.1）、zcode 4.2.0（`82a618d4`）、整体包 v1.0.36-overlay；`patches/series` 516 枚（agent 121、studio 395）加 `zcode-patches/series` 21 枚；宿主已切 v1.1.0 但宿主树覆盖内容滞后；SIM 实体环境维持拆除态。段内「Matrix 通道锚五件套铁律」等运行规则保留。
2. **新增 §5.21「run33 开跑前吸收条款」**，十六条，条目见本规格「任务卡·完成条件」。
3. **既有行内事实订正**：§2.5 界面支撑清单 18b 行、§2.4 步 3 的端点取证口径、§5.3 第三道关卡判据 ⑦ 与第四道关卡判据 ⑪（探测组数十七改十九）、§2.6.8 治理结果层表第 6 行（观测信号三态）、§5.8.2 支付红线对账行（两态）、§5.11 组 19 负例判据、§5.15 第 5 条（托管服务六项：相对原写的四项多出 `ekko-studio-plugins` 与 `ekko-studio-devices`）。
4. **新能力消费位登记**：§2.6.13 补判断负载读数与需求自主完成率读数两处消费位，§2.6.3 补判官终审与评分波动、Outcome 绑定与成本比较两处。只登记读数，不进判据，不新增探测组。

### 三、设计正本与入口文档

1. `docs/DESIGN.md` §5.4 基线段（第 2089 行起）：核实日改 2026-12-24，补一句宿主事实：宿主安装树已切 v1.1.0，宿主树里补丁 803、410、604 的内容不在位。只改行内，行数不变。
2. `AGENTS.md:34` 与 `README.md:118-119` 的基线版本行：hermes-studio v0.8.41 改 v0.8.48，hermes-agent v1.0.2 改 v1.1.0。
3. `docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md`：表头核实日进位 2026-12-24，补一行核对注记。
4. `docs/manuals/aistudio-design-document-guide.md:6` 的当前版本串改 1.0.36-overlay；`docs/manuals/aistudio-design-document-index.md` 用索引生成器重渲。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 范围取最窄一档：设计正本与入口文档、推演方案、推演程序，外加守门；使用者手册、实物验证、白皮书出处根治、数字总账补阈值、新探测组全部登记挂账 | 裁决问题未获答复；本仓先例是范围圈定未答时按最佳判断收敛且不扩权 | 手册缺口继续挂着，见「挂账清单」 |
| D2 | 643 重生成，不从 `_rt` 摘除 | 摘除后 macOS 上包管理器的正规安装永不装裸 mautrix，Matrix 适配器全灭（补丁头注记载的 2026-10-17 实录） | 每次换血要重锚一次，由可贴性守门当场报红 |
| D3 | 604 补覆盖层镜像，不把 604 移出 `_rt` | 方案 §5.17 第 2 条的等价原则：纯净基线、补丁序列、覆盖层部署三者合起来等于注入态；缺镜像就是覆盖层自身的缺口，宿主树同样缺 | 覆盖层清单多两件，宿主部署模板随之变化；认证宿主拒直写，本批不部署 |
| D4 | 回灌源在宿主源模式下补覆盖层兜底 | 宿主树覆盖内容滞后时，只取宿主树的回灌等于回灌不回来 | 多一次文件比对 |
| D5 | 定时任务主动建议在推演环境显式关 | 上游默认变了，推演环境钉住原有行为以保各轮可比，与 2026-11-26 给派单层加缺省 T1 同一做法；审批臂不认建议卡，开着会把回合挂到审批超时 | 与上游默认不同；`MX_CRON_PROACTIVE=on` 可改回。团队包口径仍是待定项 P265 |
| D6 | 步 18b 改走员工直跑自动化通道 | 技能纪律 8 原本就把直跑列为等价通道；不放宽路由政策，不加委托环节 | 员工侧多一条本地工具依赖（miniprogram-automator，推演自身依赖已在册） |
| D7 | 探测组 19 主负例用超管令牌，并保留员工令牌的对照负例 | 负例要证明的是停止守卫会拒；用员工令牌拿到的是路由守卫的 403，证明不了原意。对照负例把「员工不可停」也钉住 | 探测脚本多一个参数 |
| D8 | 新规则全部落 §5.21，不动 §4.3 纪律编号 | 纪律编号是稳定标识，守门按条数断言；§5.12 起各轮条款都这么落 | 读的人要同时看 §4.3 与 §5.21 |
| D9 | `docs/DESIGN.md` 只改行内，行数不变 | 技术白皮书的证据出处按行号核对，行数一变就要重锚 | 宿主事实只能补在同一段里 |
| D10 | 守门落一个新测试文件，不新增门、脚本或账本 | 机制预算要求新增机制配对退役；测试文件不在预算计数口径内 | 四项断言挤在一个文件里；报告三态与审计必齐组两条断言落在既有测试文件 |
| D11 | 标记匹配不加词边界，登记挂账 N4 | 实测（v1.1.0 注入态）：636 的新增常量名 `_git` 在基线 `hermes_cli/` 下有 8 处同名定义，被判「语义已在位」。加不加词边界都不改变 636、637 会中断启动：636 在随后的漂移守卫处退出，637 在冲突检查处退出；加词边界只是把 636 的退出点前移、报错更贴切 | 短名常量仍是陷阱：别的补丁带上短名，同样会被误判。本批不改，与 N3 一并裁决 |
| D12 | 宿主覆盖内容滞后只通报不处置 | 宿主安装树只由宿主补丁流水线维护，写宿主要用户单独点头 | 宿主上缺 803、410、604 的行为继续存在 |
| D13 | 补丁 643 不扩成两段，平台门仍由自愈第 ② 步改 | 解开 macOS 的 Matrix 安装要两处：依赖标记（643）与 `[tool.hermes.extras-platforms]` 的门（`pm/install.py` 的 `_feature_policy` 按它拒装）。两处合成一枚补丁，上下文任一处变就整枚贴不上；分开则各自失效、各自可查。自愈第 ② 步按字符串改门，对 v1.1.0 仍能匹配（`pyproject.toml:652`） | 两处事实分散在补丁与自愈函数里，已在两处头注互指 |
| D14 | 636、637 两枚在本批不处置，如实登记为启动阻断并交用户裁决 | 两枚对 v1.1.0 贴不上、语义三处不在位，且 `mx-setup`、`mx-up` 走到这里会中断。重锚、退役、加豁免三条路都改动大或动供给原则，按仓规等用户点头 | run33 环境在裁决前起不来。三条路见挂账 N3 |

决策只记在本节（`.swarm-yuan/decisions.jsonl` 已退役）。

## 验证

读数采自工作树 `.claude/worktrees/sim-plan-program-sync-1224`，2026-12-25，`npm run inject` 完成之后。除写明「子代理采集」的以外，都是主会话亲手复跑的结果。

### 补丁与覆盖层

- 补丁 643：对纯净基线（`git show HEAD:vendor/hermes-agent/pyproject.toml`，v1.1.0）在仓外临时目录试贴、实贴都成功，实贴后新增 4 行、删除 0 行；对仓内注入态试贴成功；宿主树同一段上下文逐行相同（只读核对，没有在宿主树里跑 git）。
- 补丁 604：纯净基线上仍贴不上（`gateway/session_rotation.py` 上游没有，`hermes_cli/kanban_db_context.py:257` 上下文失配），这是预期的。四个非测试目标现在都有覆盖层镜像，纯净源下整枚跳过，语义由覆盖层整体替换提供。两面新镜像与仓内注入态的同名文件逐字节相同；运行时清单 72 条，每条的来源文件都在位。
- 推演专用补丁四枚的可贴性（新守门 (a) 项的输出）：569 已在位，643 可贴上，636 与 637 在豁免清单里（挂账 N3）。

### 测试面

- `bash simharness/tests/run-gates.sh`：退出 0，shell 守门 0 失败，vitest 31 文件 389 例全过（改动前 31 文件 383 例），耗时 68 秒。多出的 6 例是本批新增：报告三态 2 例、审计必齐组 1 例、探测 3 例（超管令牌缺席、员工令牌冒充超管、运行时在跑）。
- 与本批相关的七个仓根测试文件逐个运行，126 例全过：`scripts/__tests__/deploy-agent-runtime.test.ts` 23 例、`custom/__tests__/docs-ssot-guard.test.ts` 7 例、`aistudio-technical-whitepaper.test.ts` 6 例、`version-current-values-guard.test.ts` 17 例、`scripts/__tests__/gen-doc-indexes.test.ts` 10 例、`custom/__tests__/interactive-training-manual.test.ts` 51 例、`aistudio-whitepaper-motion.test.ts` 12 例。
- `bash simharness/mux/tests/jargon-source-gate.test.sh`：HARD=0。`bash simharness/tests/shell-syntax-contract.test.sh`：ALL-PASS。

### 变异探针

逐项改坏实现，确认对应测试转红，再复原；复原后逐文件核对过关键行的条数。

- 新守门 11 项全转红：钉版退回 0.21.1（自愈函数、ensure 脚本各一项）、环境段删派单层键、643 上下文改坏、删 636 的豁免条目、多留一条失效豁免、清单变量改名、环境段函数改名、档位未设时改默认开、少一份生成器写档位、写档位时覆盖 `cron` 节其它键。
- 报告与探测两个测试文件 7 项全转红：报告不再判证据状态、把实测零也当读不到、审计必齐组去掉第 18 组、去掉第 19 组、缺超管令牌时静默放过、主负例放行路由守卫的 403、运行时在跑仍发停止请求。
- 探针过程中自己出的两处错，都被复原核对或重跑抓到：第 8 项改坏的文件不在复原清单里，残留了一处变异；把豁免比对改成 here-string 后数组元素被拼成一行，守门误报两条豁免失效。两处都已改正并重跑探针确认。

### 总监职能词收敛函数

从 `mx-up.sh` 抽出函数，在临时目录里单独跑六种情形：配置文件缺席时静默返回；首次收敛成功并写入关键词；再跑一次幂等，文件逐字节不变；无带 yaml 的解释器时记「跳过」；配置文件只读导致写失败时留一行带 `PermissionError` 的告警并返回 0；临时错误文件零残留。

### 文档与机制

- `node scripts/governance-lint.mjs --budget`：0 problem。44 条 warning 是已退役的 `decisions.jsonl` 存量行，与本批无关。
- `node scripts/maintenance/gen-doc-indexes.mjs`：0 problem，967 份规格；`--write` 重渲后改动面不变。
- `npm run release:check`：手册投影块一致（routes=130），四模块对账全绿。
- 合并档回归 `npm run regress -- --scope merge`：16 面 16 通过，0 失败，0 未执行。

### 没有做的验证

- 没有重建推演实体环境，开跑前核验没有实跑（挂账 N2）。
- 启动脚本、网关环境段、漂移回灌、自愈装包在真实环境里的行为没有实测，只有静态断言与隔离测试。

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` §5.4 基线段核实日与宿主事实一句（行数不变）；`docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md` 表头核实日与核对注记；`AGENTS.md` 与根 `README.md` 的基线版本行；`docs/manuals/aistudio-design-document-guide.md` 当前版本串与设计文档索引重渲。推演方案正本与本规格同批修订。

## 任务卡

### 完成条件

§5.21 十六条与本规格变更一一对应：

1. 推演专用补丁随基线重锚，可贴性守门在场。
2. 纯净源供给的覆盖层镜像补齐，回灌次序按 D3、D4。
3. 派单层缺省进 launchd 环境段。
4. Matrix 依赖钉版 0.21.2。
5. 定时任务主动建议在推演环境显式关，`MX_CRON_PROACTIVE` 可改回。
6. 开跑前核验第 ⑮ 条改指真实写入面。
7. 步 18b 口径：员工直跑自动化通道。
8. 导演账号须为超管（`studio_login` 用 admin 换取），员工任务书不得依赖超管写面。
9. 探测组 19 停止负例的双令牌判读。
10. 托管服务清单六项取证。
11. 观测信号证据三态进报告。
12. 平台明确拒绝的发送记永久拒收、不再重投，值守按此判读。
13. 子代理步数上限不限（2026-12-09 既定裁决），失控形态按耗时与 token 记录。
14. 支付红线对账的「待核」不是缺陷。
15. 自动登录链路端点的取证只证端点在位（登录会话软闸上线后不带令牌的请求只回元数据）。
16. 宿主树覆盖内容滞后时开跑用纯净源（判据：宿主 `tools/kanban_tools.py` 缺 `unmarked_decision_tier`）。

### 挂账清单（本批有意不做）

| 编号 | 事项 | 去向 |
|---|---|---|
| N1 | 使用者手册族 18 条缺口：七轮吸收与复盘五批在培训手册、功能清单、运维参考、使用指南、白皮书里零覆盖；四份头部版本串滞后；功能清单与运维参考的 vendor 行号锚点漂移 | 下一批文档同步 |
| N2 | 推演环境重建的实物验证（跑到开跑前核验全绿） | run33 开跑前 |
| N3 | **启动阻断**：补丁 636（收场自动推送，干完不交卷兜底）与 637（网关续作泵）对 v1.1.0 贴不上，新增内容在覆盖层镜像、仓内注入态、纯净基线三处都不在位。按现在的清单，`mx-setup` 走到 636 会中断：它的常量名 `_git` 在源码树别处也有，被判「语义已在位」后在漂移守卫处退出；637 四查全空后直接退出。637 第二段（`gateway/run.py`）还缺 `diff --git` 文件头，逐文件审计看不到它的新增行。本批改前同样中断，只是没人看见 | run33 开跑前必须裁决，三选一：A 两枚重锚到 v1.1.0（约 200 行，要读懂新基线的收场、看板派发与网关例程三处，实物验证要等环境重建）；B 两枚退役出 `_rt`、补丁文件归档（启动不再中断，「干完不交卷」与「静默不续作」两项机械兜位缺位，方案纪律 66 的派发词约束仍在）；C 给 `_rt` 加带理由与到期条件的显式豁免，列内补丁四查全空时记缺位并继续（启动不中断、补丁留着以后重锚，代价是供给「缺位即中断」的原则开一个口子）。建议 B |
| N4 | 标记匹配无词边界（D11） | 与 N3 一并裁决 |
| N5 | 覆盖层孤儿模板 `runtime/tools/file_tools.py` 与清单条目 | 覆盖层逐件定性 |
| N6 | 无入口旧脚本 `simharness/mux/ide-sidepane-regress.mjs`（页签数与选择器已过期） | 归档或重写 |
| N7 | 看板列表解析跳表头（`mx-lib.sh:2079`、`mx-scenario-lib.sh:381`、`mx-hermes-shim.py:30`），宜改 `--json` | 存量债 |
| N8 | 白皮书 44 条证据出处按行号核对，设计文档每改一次行数就要重锚 | 另立规格 |
| N9 | 数字总账 §A 缺窗口内新增阈值 | 待裁决 |
| N10 | 新探测组：知识线七端点、判断负载、需求自主完成率、团队上下文池 | 待裁决 |
| N11 | 宿主树覆盖内容滞后（803、410、604 不在位） | 宿主面，待裁决 |
| N12 | 团队包要不要关 `cron.proactive` | 吸收总账 P265 |

### 输入与来源

四路只读审计报告（本会话）；主干 `4dc2bdf0fb`；`vendor/VENDOR.md`；规格 `2026-12-24-vendor-upgrade-agent-v1100`、`2026-11-26-run32-plan-sync`、`2026-11-02-plan-program-latest-sync`；用户 2026-12-24 指令。

### 工作流边界

工作树 `.claude/worktrees/sim-plan-program-sync-1224`，分支 `fix/sim-plan-program-sync-1224`。动 `simharness/`、补丁 643、`runtime/` 两面镜像与清单、推演方案正本、`docs/DESIGN.md`、数字总账表头、`AGENTS.md`、根 `README.md`、设计文档导读与索引。不动 `vendor/` 基线，不动宿主安装树与网关，不起推演环境，不改 `patches/series`。

### 工具与副作用

`npm run inject`（工作树）；`bash simharness/tests/run-gates.sh`；仓外临时目录里的只读试贴；变异探针（改坏实现、跑对应测试、复原）；索引生成器。副作用：覆盖层清单多两件，下次宿主覆盖补丁导出会带上。探针与试贴的临时目录都在系统临时目录下，逐文件清除。

### 结果与证据

本规格「验证」节的读数；推演守门套件与合并档回归的输出。

### 异常与恢复

守门转红：按输出定位，不在主干绕门。合入前发现上游又有新发布：先核对三棵基线是否仍是最新，是则只订正版本串再合。回退：本批合并提交整体回退。

### 验收反例

- 643 对 v1.1.0 纯净文件试贴失败而守门仍绿，红例。
- 推演程序里 mautrix 钉版与基线不同而守门仍绿，红例。
- launchd 环境段缺 `KANBAN_UNMARKED_TIER` 而守门仍绿，红例。
- 观测信号证据状态为读不到时报告仍画零值，红例。
- 探测组 19 用员工令牌拿到 403 即判负例通过，红例。
- 方案运行基面仍写 v0.23.6 或 v0.8.39，红例。
- 636 或 637 已重锚、已摘除，豁免条目却还留着，守门不报，红例。
- 有在跑的推演运行时，探测组 19 仍发停止请求，红例。
