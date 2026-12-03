# 2026-12-03 v1.0.23 发版后未做与挂账清偿批

> 状态：实施中。依据用户 2026-12-03 指令「完成未做及挂账」——对象是 v1.0.23 发版收口汇报与宿主升级规格里列出的全部未做项与挂账。前序：发版批规格 2026-12-03-release-v1.0.23-overlay、宿主升级规格 2026-12-03-host-upgrade-v0236、台账批规格 2026-12-02-tech-ledger-latest-compat。

写给谁看：本仓 AI 会话与接手者——查每一项挂账的处置结果与证据锚点。

## 清偿清单（编号即验收项，逐项打勾）

| # | 项 | 来源 | 处置方向 |
|---|---|---|---|
| P1 | 发版规格验证第 5–9 条回填与发布后补记；运维参考事实基线行提交号；台账规格验证第 5/7 条 | 发版规格 D3、运维参考 :5 占位 | 主会话回填实测读数 |
| P2 | 发布证据回执入库（`.qgate/release-gate.json`、`.swarm-yuan/audit-samples.jsonl`） | v1.0.22 先例「随发布证据回填提交入库」 | 主检出两件提交 |
| P3 | 版本传播面尾差：`team/README_zh.md` 已发布资产谱系句与英文版不一致；team profiles 设计文档 §4.40 底座三件套现值落后；离线模板「未在 0.23.4 上复验」措辞 | 残留终扫范围外观察三条 | 子代理订正 |
| P4 | 版本守门加结构断言（适用版本／当前发布资产／配套版本类语句只认当前值） | 残留终扫「守门只验新值存在、不验旧值缺席」 | 子代理加固 |
| P5 | N36-1 离线安装模板 hermes-agent 快照仍按 0.23.3 口径 | 挂账台账 2026-11-26-v1021-release-pending-batch | 子代理按 0.23.6 重生成并复验，或如实记放弃并回退陈述 |
| P6 | claude-mem 17.2.0 的 bun 依赖安装超时 | 台账批验证第 8 条 | 主会话重试安装与验证 |
| P7 | weixin 平台噪声过滤随 794 退役失效 | 发版说明已知问题；宿主升级规格 D1 | 子代理经外置插件机制恢复，与插件当日「持久收件箱」本地补丁共存 |
| P8 | 台账 4 条🔴候选未派卡（pi-harness／OpenExecutive／Sage／x402） | 台账契约 §一.4「放行前交用户裁决」 | 用户本指令即放行；子代理按 delta-research-dispatch 程序派卡 |
| P9 | RedEvoAgent／Dream-RSI 两线 12-02 未复核；CyberStrikeAI 上游不可达 | 台账批验证第 8 条 | 子代理复核并回写台账行 |
| P10 | 其余档位环境快照仍是旧源码 | 宿主升级规格未做第 1 条 | 主会话核验：长驻进程所用环境代际 |
| P11 | 宿主纯残留 126 项（.bak 与 web_dist 构建垃圾，约 198MB） | 宿主审计 | 主会话先存档再移废纸篓 |
| P12 | 宿主真内容 10 项（studio-skills、worldmonitor-intel、ui-craft 等）未回灌仓内正本 | 宿主升级规格未做第 3 条 | 子代理审计；有仓内对应正本者回灌，无对应者出建议 |
| P13 | N37-1／N35-10 通告挂账 | 已接受通告清单 | 无动作：退役条件是上游基线升级，核对其仍在位即可 |
| P14 | 126 项以外的宿主树收口态 | — | 随 P11 核验 38 补丁反向审计仍全过 |
| P15 | 已合入规格缺「任务卡七项」段（提交时 warn） | spec-taskcard 门 | 主会话补齐发版规格与宿主升级规格 |

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | P8 视为已获放行 | 台账契约要求用户裁决；用户对含该项的未做清单明令「完成」 | 继续只记档（否决：用户已指令） |
| D2 | P7 落在外置插件侧，不重引树内适配器 | 上游把 weixin 外移为 official plugin，vendor 树内无落点（宿主升级规格 D1） | 改道回 vendor 树（否决：违背上游结构） |
| D3 | P11 先存档再移废纸篓，不直删 | 仓规「删除类先存档可回滚」与 L1 门对批量删除的改道口径 | 直接删（否决：不可逆） |
| D4 | P10 只核验不逐档位建环境 | 环境按安装登记各档位共用；逐档位建环境有写满盘先例（记忆 hermes-update-fleet-env-disk-fill-20261128） | 跑逐档位建环境（否决：重复且危险） |
| D5 | P5 若模板链在 macOS 无法等价复验，如实记放弃并回退陈述，不写未验证的通过 | N36-1 验收判据给了「或记明确放弃」一支；仓规「失败不隐瞒」 | 虚写通过（否决：造假） |

## P10 附记：宿主覆盖层降级事故（2026-12-03）

事实：P10 核验时发现宿主检出树的仓内覆盖层（82 个带仓内改动的已跟踪文件）在 11:13–11:53 窗口被整体还原到纯净 v0.23.6 内容（已跟踪回 HEAD、未跟踪保留）；11:53 看门狗触发的补丁流水线从头重放 38 份宿主补丁（全 APPLIED＋orphan CLEARED）——宿主补丁面不含覆盖层，重放后覆盖层缺口固化。已恢复：13:16 `deploy-agent-runtime.mjs --apply --force`（206/206 complete）＋退役宿主补丁 kanban-tool-default-dir（内容级 83/83 已被仓内 417/741/807/793 承载）＋运行快照 rsync 重镜像（零差异）。

还原者未坐实。已排除：L2 钩子（只撤暂存不写树）、boot_bootstrap 维护（只迁配置）、树写门账本（窗口内无流水线运行记录）、pm/update 回执（11:13–12:46 无）、stash reflog（无新条目）。形态最吻合的候选是 `hermes_cli/_early_recovery.py` 的 `restore_interrupted_pull`（`git restore --source=HEAD --staged --worktree`，启动期触发、不持树写锁、语义恰为「已跟踪还原＋未跟踪保留」），但其触发标记 `.git/hermes-update-pull` 本体已不存在（只剩 pid 已死的 `.claim` 残留），网关错误日志 11:16/11:26/12:46 三次启动期均无还原提示——证据不足以定谳，归因封存。

结构性风险（事实，不依赖归因）：任何「已跟踪还原到 HEAD」式自愈都会再次抹掉覆盖层，而宿主补丁流水线不承载覆盖层，看门狗重放只会补回宿主补丁。根治方向（未实施，属新增机制，列待批）：把仓内覆盖层生成宿主流水线的末位补丁（pristine＋37 宿主补丁后状态 → 仓内版的 diff），使重放自愈；需先解决树写门「已跟踪目标文件有本地改动即 fail-closed 拒绝」与认证戳跳过语义的相容性。防复发机制落地前，每次网关重启或宿主自愈后须复核覆盖层（`deploy-agent-runtime.mjs --apply` 的对账读数）。

## 事故附记：本会话残留清理事故（13:44–13:57）与他会在途冲突

**经过**：P11 清理的分批 Finder 移篓中，本会话构造的 AppleScript 批量清单对 `./` 前缀路径失配，把**整棵 `~/.hermes/hermes-agent` 检出树**移进废纸篓（篓内第 277 项）；树在篓中约 3–6 分钟，期间（a）残留子进程经幸存句柄往已改名目录写入 `.bak.1796276875645` 两件，（b）他会话在树上正常推进（13:39 提交 dad5ac74ff、13:42 流水线重放＋快照同步、13:45 写 message_metadata.py、13:49 写 run_startup.py）。13:52 本会话以 shell `mv` 将整树从废纸篓原位恢复（同卷改名，无损）。

**影响面**：(a) 该窗口宿主 loadavg 冲到 161–180，SA3 派出的四张 delta 调研卡因 `managed worker lost` 安全停车转 blocked（failure_limit=6 未破，卡面完好）；(b) 他会话的 durable-queue 新补丁（hermes-gateway-startup-restore-durable-queue.patch，13:06 写、13:25 打进 run_runtime_init.py）在 run_startup.py 上的内容现缺失（反验不过）——该文件 13:49 被写回无标记态，属他会话中途态与本会话事故的叠加窗，归属无法切割，**由他会话（补丁属主）收口**；(c) 他会话把含 FOREIGN-WRITE-TEST 测试标记（`//` 注释进了 Python）的 message_metadata.py 于 13:52 同步进运行快照——**下一次网关重启会撞语法错**，修复属他会话（删除其测试标记）。

**恢复与现状**：13:56–13:58 两轮 `deploy-agent-runtime.mjs --apply --force`，对账 206 相同/0 差异 RESULT=complete（覆盖层完好）；部署器 import 冒烟因上述外来标记报 failed，非覆盖层缺陷。13:52 流水线 STAMP-SKIPPED（conflicts present，非干净认证）。本会话 13:58 起封手不再写宿主树。

**交接清单（他会话收尾后执行，按序）**：① 删除 message_metadata.py 尾部 FOREIGN-WRITE-TEST 标记行（其写试产物）；② 收口 run_startup.py 的 durable-queue 内容（补丁属主重放该补丁或继续其编辑）；③ 重放补丁流水线至零 CONFLICT 并认证；④ `deploy-agent-runtime.mjs --apply --force` 复核 206/206；⑤ 快照重镜像（13:52 的 SYNCED 已被后续变更超越）；⑥ 集中重启网关并核对错误日志；⑦ `hermes kanban --board swarm unblock` 重放四张 blocked delta 卡。

## P11 附记：残留清理的执行与偏差

机械重列（13:50）：311 项＝276 个 `.bak.<毫秒>`（三代：11-28 一代＋今日两轮重放各一代，审计时 89 项是当时快照）＋35 个 `.web_dist-build-*`（11-29 22:17–22:38 一轮 TUI 重建遗留，无进程占用）合计 174.5MB。执行：整包 tar 存档外置盘 `/Volumes/nvme2230/lab/archive/host-residue-20261203.tar.gz`（162.1MB，sha256 `267a34a3…f934`，抽样 3/3 哈希吻合）＋单元清单同盘留档；随后分批 Finder 移篓。结果：276 个 `.bak` 全数入废纸篓（Finder 侧核得 276 项）；**35 个 web_dist 目录未入篓、直接消失**（Finder 篓内零文件夹项），机制未查明——因存档先行且抽样已验，可回滚性由归档承载。另有 13 个 Oct-15 时代的 `.web_dist-build-*` 残壳（各 2 文件 16KB，被 .gitignore 遮蔽未入未跟踪清单）不在审计口径，**保留未动**（经事故后不再追加清理）。清理后 `deploy-agent-runtime --apply --force` 又新增 `.bak.17962769*` 一代 91 件（部署器备份），与他会话 WIP 同留宿主树，归下一轮残留批。

## 任务卡七项

### 业务完成条件

P1–P15 逐项有处置结果与证据锚点；合并档回归通过；宿主侧变更（P7、P11）在宿主上实测生效且可回滚。

### 输入与来源

用户 2026-12-03 指令；三份前序规格；挂账台账 2026-11-26-v1021-release-pending-batch（N36-1）；技术组件台账 §一.4 与 §二；`team/skills/devops/delta-research-dispatch`；宿主审计结论（130/130 零独有增行）。

### 工作流边界

仓内改动在本 worktree（chore/pending-closeout-1203）进行；宿主改动先备份；不触 vendor 基线与补丁 series；不逐档位建环境；不在子代理里重启网关（集中一次）。

### 工具与副作用

git、vitest、`npm run regress -- --scope merge`、看板 CLI（派卡）、bun、Finder 移废纸篓、rsync 只读核验。副作用：4 张调研卡派给 worker-researcher（触发真实调研）；宿主插件目录新增噪声过滤接线；宿主树 126 项残留移入废纸篓；claude-mem 依赖安装。

### 结果与证据

逐项回填「验证」一节。

### 异常与恢复

宿主插件改动留 `.bak-<日期>`，回滚＝复制回原位并重启网关；残留清理的存档包在外置盘，可整包还原；派出的卡可取消。

### 验收反例

- P5 没跑通模板链却写「已复验」。
- P11 直接 rm 而无存档。
- P7 的接线冲掉插件当日收件箱补丁。
- P10 不看进程所用代际就写「已统一」。

## 处置结果（逐项回填，2026-12-03）

| # | 结果 | 证据锚点 |
|---|---|---|
| P1 | ✅ 完成 | 发版规格验证 5–9 已回填实测读数并补「发布事实（发布后补记）」「与原计划不同处」「任务卡七项」三节；运维参考 ：5 事实基线行写入版本进位提交 `c60eb651e`；台账规格验证第 5/7 条回填（release:check 四模块读数、合并档 16/16＋全量 24+1 修复读数） |
| P2 | ✅ 完成 | `.qgate/release-gate.json`（15 步全 pass，证据号 release-gate/1796270421922）与 `.swarm-yuan/audit-samples.jsonl`（+2 行审计样本）已从主检出搬入本 worktree 随批入库（shasum 与主检出逐字节核对） |
| P3 | ✅ 完成 | `team/README_zh.md:162,164` 谱系句按 tag 逐版实测重写（1.0.18–1.0.23 七版 team/VERSION 与 RELEASE-MANIFEST 实核，与英文版同构）；team profiles 设计文档 §3.8 三件套现值（v2.105.0/v0.23.6/v0.8.35-studio.1）与 §4.40 走 gap-sync 五步机制订正，附录 B 增 `gap-20261203-design-doc-sync`，改前快照 `.stale-pre-20261203-sync-1346` 留档；离线模板措辞由 P5 一并落（见 P5 行） |
| P4 | ✅ 完成 | 新增 `custom/__tests__/version-current-values-guard.test.ts` 14 例（当前值全读载体文件零写死，适用版本/发布资产/配套版本等 13 类模式各带存在断言）；变异探针 10 文件 15 处旧值注入 → 13 用例全红 → 字节还原（10 文件 Buffer.compare 全 SAME）；六文件套件 90/90 绿 |
| P5 | ✅ 完成（链路全通＋包级核验 8/10，两败如实分诊） | 快照链实态：`make-offline-package.mjs` 打包时从宿主活体树动态采集（链路本身就在 macOS 跑，非 Windows 专属；「0.23.3 口径」只是文档字面量）。本轮实测五轮：r1/r2 死于宿主 pm 写锁闪变（改用锁感知触发 `lock-aware-pack.sh`，静默 75s 窗口启动）；r3 被脱敏扫描门 fail-closed 拦下——上游公开测试夹具 `apps/desktop/scripts/notarize-dmg.test.mjs:488` 内联示例 PEM（体＝`test-inline-fixture` 字面量，上游 328b1b7f367，主会话亲验属实）；主会话在 `SCAN_ALLOWLIST` 加放行条目（人工核判理由随条目入库）后 r4/r5 全链通：采集 32,102 文件 442MB（基线 dad5ac74ff5＝v0.23.6+1，M45+A213，patch 7274KB）＋zip 产出＋SHA256SUMS 103,789 条自校过。包级核验 8/10 PASS：结构/SHA256SUMS/基线 v0.23.6 系/uv 钉版/S2 开关/降级通道/S2b 版本行/泄漏面（规则精化为 venv 目录判定——三个命中 `venv_sync.py`、`venv-holder-select.*.ts` 系上游新源码文件，非 venv 目录，误报）。两败如实分诊：①模板 README 两处 0.23.3 残留文档行——已修（README:3、:56、:61 终态措辞落盘，随批提交）；②patch 连贯性重放与他会话流水线写树竞态（r5 采集窗内新 .bak 代 14:21:28 实证树在动）——同型外部失败两次后按律停闯，属环境性非链路缺陷。顺带根治 S2 两处真缺陷：`install-windows.ps1:119-121` 的 `--skip-model`（v0.23.6 全 tag 无此开关，实测 exit 2）改 `--non-interactive`（隔离 home 活体探针 exit 0）；`:104-116` 的 `.[all]` 因上游 `exclude-newer="3 days"`＋PyPI 缺日期元数据不可解，加精简 extras（cron,pty,mcp,acp,web）自动降级（官方源/清华镜像双实测可解）。守门 40/40 绿（make-offline-package 16＋windows-compat 10＋version guard 14）；CLI 探针 `profile install worker-researcher` 隔离 home exit 0、S2b 静态对账过。Windows 实机端到端（S1→S6）仍未做——README:56 如实声明（D5） |
| P6 | ✅ 完成 | 定位安装位 `~/.claude/plugins/marketplaces/thedotmack/plugin/`（依赖缺装）；`bun install --production` 92 包 40.34s 成功（前次超时系网络滞塞）；SessionStart 钩子原命令冒烟 `{"continue":true,"status":"ready"}` exit=0；真实会话触发留自然验证 |
| P7 | ✅ 完成（生效待重启） | 独立本地插件 `weixin-noise-filter` 经 `pre_gateway_dispatch` 网关入站钩子重建 794 等价判定（共享 `gateway/noise_filter.py` weixin 档位、默认开、fail-open）；部署根＋orchestrator＋k12edu-orchestrator 三 home（config 各 +1 行，备份 `.bak-20261203-noise`）；正本仓内 `runtime/host-patches/weixin-noise-filter/`，守门 `runtime/tests/gateway/test_weixin_noise_filter_plugin.py` 8/8、同目录回归 30/30、宿主冒烟 11 例过；官方插件与收件箱补丁零触碰（sha 实测未变）。生效待网关重启（见交接清单）；忙碌 steer/burst 合入两路径不设门，覆盖边界已记 README |
| P8 | ✅ 已派卡（4 张 blocked 待重放） | 四张 delta 卡按程序建卡（pi t_f8ca77cf／OpenExecutive t_b735004b／Sage t_61b3aaa8／x402 t_67a65379，含基线三锚＋frozen 验收＋收尾契约）；建卡即被调度接走，因宿主 loadavg 尖峰（本会话事故窗）`managed worker lost` 安全停车转 blocked——按程序「环境波死亡勿硬闯」未硬闯重派；收口后 unblock 即重放（交接清单第⑦步） |
| P9 | ✅ 完成 | RedEvoAgent＝`yechao-zhang/red-team-agent-skills`（10-23 融合裁定在档），12-03 复测零 tag 零 release，🟢 完结不变；Dream-RSI 正主双仓锚定（论文仓 `zhengkid/Dream-RSI`＋代码正主 `google-research/dream-rsi`），arXiv 2609.14858 出 v2，机制结论不变 🟢；CyberStrikeAI 四接口 12-03 13:51 复测全 404，⏸ 维持 |
| P10 | ✅ 完成（附事故） | 长驻进程所用代际＝193d707ec5dd 快照（13:16 镜像零差异）；过程中发现并处置覆盖层 11:53 降级（见 P10 附记）；13:56 复部署后 206/206 complete |
| P11 | ✅ 完成（附偏差） | 311 项（276 bak＋35 web_dist，174.5MB）存档外置盘后移废纸篓；35 个目录绕篓消失的偏差与可回滚性见 P11 附记；13 个 Oct-15 残壳保留未动 |
| P12 | ✅ 完成（零回灌） | 真内容 12 项判定：studio-skills 与 vendor 种子源 `diff -rq` 零差异（仓内已覆盖）；ui-craft／worldmonitor-intel／hermes-agent-precommit-hygiene 等五技能逐字节正本已在宿主中央库 `~/.hermes/skills/`（五对 SKILL.md md5 全等），仓内无正本者不复制；agent-desktop／html-animated-deck 维持宿主独有；2 件旧路径测试副本与 `.claude-flow/` 等运行态建议归残留批。**吸收建议（待用户裁决，不入本批）**：ui-craft → `team/skills/creative/`（27 份仓内 config 点名引用）、worldmonitor-intel → `team/skills/research/`（13 处引用＋自带 23 例测试可随迁）、precommit-hygiene → `team/skills/devops/`（6 份引用）。**新发现（超出本批，待派卡）**：12-02 读池预算扩容补丁打在死模块 `hermes_state_readpool.py` 上，活体模块 `persistence/sqlite/_state/readpool.py` 的 8/24 旧值未变——修复从未生效（80k/天耗尽告警仍在，13:49 错误日志实证）；建议预算常量重放到活体模块＋死文件与该 SPECS 条目同批退役。次发现：`scripts/runtime/register-runtime.mjs:35` 与 `team/shared/generate-configs.py:43-46` 注释宣称的 studio-skills 部署通道与事实不符（实际正本＝vendor 种子） |
| P13 | ✅ 核对在位 | `config/accepted-vulnerabilities.json` 34 条：N35-10 挂 29（zcode tar 族 16＋杂项 13）、N37-1 挂 3（studio cross-spawn/engine.io/ws）、N35-8 挂 2；退役条件均为「上游基线升级后复扫消失即移除」，本轮 studio/agent 已换 v0.8.35/v0.23.6 但 npm/pnpm 复扫仍报（上游依赖树未升级到修复版），挂账维持 |
| P14 | ✅ 完成（4 未过分诊） | 只读反向审计：活跃条目 37/41 过。未过四份：①kanban-tool-default-dir（rederived）——内容已被仓内 417/741/807/793 承载（本会话 13:15 退役过一次，他会话 13:42 修订登记表后回到活跃态），应再退役；②mcp-stderr-pump／③multiplex-active-primary／④startup-restore-durable-queue——目标文件或其邻居在仓内部署面（gateway/run.py、tools/mcp/config.py 等），13:52 流水线重放后 13:56 覆盖层 --force 重立仓内容，属 D4「双补丁系统同文件累积分歧」已知形态（能力由仓内承载）；④另有他会话中途态叠加（见事故附记）。13:52 流水线 STAMP-SKIPPED（conflicts present）与此四处一致，归他会话收口时随交接清单①–③一并消化 |
| P15 | ✅ 完成 | 发版规格与宿主升级规格各补「任务卡七项」整节；两规格属已入库正本的授权修订，随本批 SPEC_REBIND=1 提交 |

## 验证

- 仓内侧：新增守门 `custom/__tests__/version-current-values-guard.test.ts` 14/14 绿；weixin 插件守门 `runtime/tests/gateway/test_weixin_noise_filter_plugin.py` 8/8＋同目录 30/30；六文件套件 90/90（P4 行）。合并档回归与全量测试随收口批执行（见下「收口验证」）。
- 宿主侧：覆盖层 `deploy-agent-runtime.mjs --check` 206 相同/0 差异 RESULT=complete；补丁反向审计 37/41（未过四份分诊见 P14 行）；残留清理存档抽样哈希 3/3 吻合。
- 未验证/未完成（如实登记）：weixin 插件的真实消息端到端（待网关重启）；四张 delta 卡的重放（待环境稳定后 unblock）；P5 的 Windows 实机安装演练（S1→S6，如实记未做）；他会话在途 WIP 的收口（交接清单①–⑦）。
- 收口验证：本 worktree 提交后跑 `npm run regress -- --scope merge`，过门后合回 main、借卡推送。

## 设计文档影响

DESIGN_SYNC: none —— 本批是发版后的挂账清偿：规格回填、守门加固、宿主侧恢复与清理，不改变整合正本与数字总账的任何当前值；P3 涉及的 team profiles 设计文档属团队包内载体，随其自有 gap-sync 机制订正。
