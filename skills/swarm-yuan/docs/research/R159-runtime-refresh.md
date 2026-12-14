# R159 运行时刷新轮（2026-12-14）

> 触发：例行运行时注册表刷新（R158 同型，R158→R159 间隔 3 天），在 feat-ledger-refresh-v0844 worktree 的技能本体执行。测量窗口 2026-12-14（探针读数＋npm view／PyPI JSON／GitHub tags／releases／compare 实核当日采集）。本轮吸收落地 0，技能版本进修订号 **v2.107.5**。本文写给下一轮刷新执行者与本仓维护者：读它以知道本轮哪些基线动了、为什么、验证到什么程度。

## 一、移动面（22 行多通道查新：13 移动 / 7 零移动（含 2 物化、semantica 停升、codegraph watch））

探针 `scripts/upstream-probe.sh --json`（2026-12-14 实测）与 R158 基线逐行比对，13 行疑似移动全部经原始通道复核确认。探针格式假象同前几轮，按归一口径判读：`npm `/`cli-v`/`rust-v`/`npm-v` 前缀差、materialized 行 unknown、GitNexus 的 `drift:yes` 为 license-risk 行格式假象。**R158 收尾批的 gstack tag_regex 四段修正生效**：本轮探针 git 通道直接读出 v1.111.2.0，连续四轮（R154/R155/R157/R158）的通道回空闭环，无需再走接口旁证。

| 通道 | 行 | R158 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|---|
| pypi | graphify | v0.9.129 | **v0.9.130**（PyPI 2026-12-13T21:51Z；24 提交） | **移动**。schema 66→67；17 个社区 PR 提取器修复族：Java 同包类型按作用域解析 #5998、重载 arity 排除 #5968、java.lang 注解不入引用 #5970；Go 嵌入类型方法提升 #6031；C/C++ 块宏体内调用保留 #6006；SQL DO-block 后例程按自身 create 行定位 #6046；Python `pkg.Name()` 经 `__init__` 再导出解析 #6030、重复调用点证据保留 #5969；JS workspace exports 解析回源码 #5957；PG 外键 DDL 紧随表输出、防不可解析视图体丢引用边 #6040；Markdown 嵌入图片按文件引用 #5887 |
| npm | claude-mem | v17.3.2 | **v17.4.1**（17.4.0＝12-13T00:01Z、17.4.1＝12-13T21:50Z；156 提交） | **移动**。17.4.1 三关键修复：OpenRouter 默认模型停服 404 致记忆静默不写，默认换 `meta/muse-ember-1.1:free` #7184——默认依赖单一外部免费模型可用性，属单点脆弱设计（同向观察）；中断的依赖安装 5 分钟节流自动重试、半装包按缺失算 #7190；项目名查询卡死 git 5s 超时降级用目录名 30s、worker PID 文件被删后先自证身份再复原、无法自证如实让位 doctor #7187（记档待定 1）。`add` 子命令仍缺席，`memory-backends.sh` 写回只认 add 的口径不变 |
| npm | ocr | v1.14.11 | **v1.14.12**（npm 12-12T03:09Z；4 提交） | **移动（薄轮）**。#2273 workspace 分析支持隔离快照；#2274 CI 依赖修复（Go 1.26.12/x/net v0.64.0）；#2224/#1376 文档两件 |
| npm | openspec | v2.3.0 | **v2.4.1**（2.4.0＝12-11T22:54Z、2.4.1＝12-12T21:06Z；16 提交） | **移动**。2.4.0 presets 一套 schema/规则/生命周期动作跨项目复用（git 仓或本地目录承载）＋并行 agent 会话各自独立 store checkout（＝等效印证锚 2）；2.4.1 init/update 对用户编辑过的全局技能先问再替换，脚本非 `--force` 不丢编辑、project 作用域落 `skillsScope` 配置（＝等效印证锚 1） |
| npm | gsd-core | v1.24.0 | **v1.25.0**（npm 12-12T15:12Z；138 提交） | **移动**。cli 接线行，release notes 为安装指引无变更摘要，138 提交未逐条展开（本轮源码级浏览下限） |
| git | superpowers | v7.0.2 | **v7.1.0**（release 12-12T00:03Z；单提交 522986da #2792） | **移动（薄轮）**。brainstorming 少问显而易见的问题——目标已明确时先复述理解请用户纠偏，开场问「为什么改」从 15/35 降到 6/35；小修复可跳过设计文档与计划、首答即附提案；spec 提交只提交自己的文件、不卷入其他暂存改动（＝等效印证锚 4）；worktree 清理前先问未提交文件 |
| git | gstack | v1.109.3.0 tip c5ac3d0d | **v1.111.2.0**（tip 48c50b7a＝12-14T01:55Z；111 提交跨 v1.110.3.0→v1.111.0.0→v1.111.1.0→v1.111.2.0 四个 tag） | **移动**。src-pins 随 tag 进位：钉值写标签指向的提交 a3f7389b（附注标签对象 1a9f8c74；`<tag>^{commit}` 口径延续——2026-12-12 订正先例）。v1.111.2.0 hotfix：#5376 /gstack-ship 对 docs-only diff 的 outside-voice brief 收窄、分发前不兼容即 fail-closed 停发（＝等效印证锚 3） |
| npm | ruflo | v3.85.6 | **v3.88.0**（3.86.0＝12-11T14:51Z、3.87.0＝12-11T18:02Z、3.88.0＝12-14T02:42Z；23 提交） | **移动**。3.86 ruflo-mods watchers：定时器/盯命令/本地接收器在 Claude Code 内等待 CI/构建/webhook，事件发生前零模型 token；3.87 记忆可用任意嵌入模型（含多语言）、下载断点续传；3.88 Windows+Volta hooks 修复、真实 provider 用量、嵌入维度诚实披露 |
| npm | impeccable | cli-v4.13.7 | **cli-v4.13.14**（npm latest 12-14T00:51Z；183 提交） | **移动**。**4.13.15（12-14T05:31Z）仅 beta 标签、latest 仍 4.13.14，不进位**（R157 预发布不进位口径延续；探针与 dist-tags 双证） |
| git | dsh | dsh-v0.2.2-rc.5 | **dsh-v0.3.0-rc.1**（0.3.0 系列首个候选） | **移动**。汇总自 rc.5 的大版本候选：代码审阅页（PR 集中处理＋会话协作）、MCP/CLI 官方连接器族（Linear/Notion/腾讯文档/飞书/企业微信/腾讯会议/钉钉）、Web 远程连接（二维码/设备配对）、会话状态面板、DeepSeek 账号会话导入、侧栏对话 /side 与 IM 插件（实验）。compare 接口回 total_commits=5000 为上限截断（实际≥5000 提交），如实记录不展开 |
| git | pi | v1.9.0 | **v1.10.0**（git tag 轴；340 提交，中途 v1.9.1 Radius memberships） | **移动**。机制源行（M0），方法论已蒸馏不展开机制面；版本轴要点：GPT-6.3 Astra 进 openai/openai-codex 提供方、llama.cpp thinking levels 从 chat template 读、长转写渲染复用未变行（50k 行 57ms→8ms） |
| npm | claude-code | v2.1.341 | **v2.1.346**（npm 12-11T18:45Z；2.1.342–344 未发布、2.1.345＝12-10） | **移动**。host 接线行（M3），无源码级增量可读（上游不开放客户端源码），按版本轴进位 |
| npm | codex-cli | rust-v0.175.0 | **rust-v0.177.4**（npm 12-12T22:11Z；288 提交） | **移动**。host 接线行（M3），同上按版本轴进位 |

**零移动 7 行**：GitNexus npm 1.6.12（license-risk 不追，drift 读数为该行格式假象）／comet 0.5.9／codex-security npm-v0.13.0（探针读数 0.13.0 为 `npm-v` 前缀差假象）／ECC v2.2.3／pua v3.5.1（收尾复测探针 git 通道瞬时回空，首轮探针与 GitHub tags 接口双证 v3.5.1 持平——通道抖动如实记档，判定取原始通道）／mattpocock-skills v1.3.2（tag 顶=基线，镜像不动）／diagram-design v2.6.181（tags 与 releases 接口均回空——连续第五轮；仓仍活跃 pushed_at 12-13T23:02Z 但无 tag，镜像跟 tag 纪律不动，记档待定 2）。

**semantica 停升维持**：探针 latest v0.8.0 与 R158 持平，基线 `main a71639c3` 不动——升级门维持停（pillow 共享载体红线未解＋仓内桥接断链未修；v0.8.0 的 7 GHSA 由吸收总账 L045 单线调研）。**codegraph watch 维持**：探针 latest v1.6.7 持平，未定不接线。

## 二、吸收（deep/method 移动行过「本仓消费面有无缺口」两问，五档）

**吸收落地 0**。逐行两问裁决：claude-mem（deep）适配层在 17.4.1 下行为不变——`add` 子命令仍缺席、写回如实报「未写入」，#7184 默认模型更换不触及本地适配面；ocr（deep）workspace 分析是 review 流上游能力，本仓只做 `scan` 子进程调用；graphify（deep）维持 `graphify update <path>` 接线不动，terse 命令族维持 R157 记档口径；openspec（cli）spec-first 接线不触及 presets 与 store checkout；gsd-core（cli）138 提交未见对计划验证/STATE 戳消费面的破坏性变更；superpowers／gstack／ruflo／impeccable（method）为文档引用或子进程调用面。host 两行（claude-code/codex-cli）无源码可读，无可吸收对象。

**等效印证 4 项**（只加引用，不新增机制）：

1. openspec 2.4.1「init/update 对已编辑全局技能先问再替换、脚本非 --force 不丢编辑」——与本仓技能漂移治理同向（spec 收据 drift 判定、派生文件手改即判脏）。
2. openspec 2.4.0「并行 agent 会话各自独立 store checkout」——与本仓 worktree 并行纪律同向（任务彼此隔离、main 始终可发布）。
3. gstack #5376「/gstack-ship 对 docs-only diff 收窄 brief、分发前不兼容 fail-closed 停发」——与本仓发布门禁诚实降级同向（失败与未执行默认拦截）。
4. superpowers #2792「spec 提交只提交自己的文件、不卷入其他暂存改动」——与本仓提交纪律同向（L2 钩子撤出 vendor/ 脏态、commit 前自检）。

**记档待定 2 项**（进吸收总账表二，回看日随下轮）：

1. claude-mem #7187 worker PID 自证复原链路（PID 文件被删后先证明进程归属、无法自证则不动并指向 doctor）——诚实降级同向，但本仓对 claude-mem 只做子进程调用，无消费面。
2. diagram-design 版本源变暗（tags/releases 接口连续五回空而仓仍活跃）——若未来需要新基线须换通道（main 提交锚），本轮维持镜像跟 tag 纪律不动。

**薄记 2 行**：ocr 1.14.12（4 提交薄轮）、superpowers v7.1.0（单提交发版轮）——按先例 baseline 行注记，不开档。

**不吸收**：ruflo watchers/ruflo-mods 等待机制大面（生成器无等待语义）、ruflo 记忆任意嵌入模型线、dsh 连接器与插件生态大面（DeepSeek 宿主专属）、pi Radius/GPT-6.3 提供方面（机制源行不展开）、claude-mem 17.4.x My Work/遥测大面（#7163–#7192 族）、claude-code/codex-cli host 行（版本轴进位）、gstack 中途 tag 的 v1.110/v1.111.0–1 逐版细节（收于 111 提交总量与 hotfix 要点）。

## 三、验证

- `bash scripts/registry-render.sh --check`：注册表一致性全绿（G26 三十二项，含 upstream-baseline 状态表与 runtimes.tsv 逐行一致、面积 5560B ≤ 40000B）。
- `scripts/upstream-probe.sh --json` 复测：13 个移动行 baseline==latest（归一口径）；materialized/gstack tip 后缀/pua 瞬时回空为已知格式假象或通道抖动，判定取原始通道。
- `bash tests/test-registry.sh`：**13 ok / 0 fail**。
- `bash tests/test-upstream-probe.sh`：**PASS（6 ok, 0 fail）**。
- `bash tests/test-r118-release-hardening.sh`：**PASS**（⑥ 清单对账覆盖 10 个版本化清单行、同步 10 / 显式豁免 0；5i/5j/5k 钉定态全过——src-pins 新值 a3f7389b 为提交哈希口径）。
- `bash tests/scripts/test-memory-writeback.sh`：**PASS=10 FAIL=0**。
- `bash scripts/self-check.sh --check-only`：**自检通过**。
- `bash scripts/build-compendium.sh --check`：**汇编六卷与正本逐字节一致**（README badge／upstream-baseline 卷三快照随版本进位重灌）。
- 吸收落地 0 → 无脚本改动，无变异探针需求（守门测试未触碰）。

## 四、随批与版本

- `assets/registry/runtimes.tsv` 十三行进位（其余列不动，status 维持现行口径）。
- `scripts/src-pins.conf` gstack 行 7eecfa5d→a3f7389b（随 tag 提交哈希）＋R159 注记。
- `scripts/offline-manifest.conf` 七行进位（openspec 2.4.1／ocr 1.14.12／claude-mem 17.4.1／gsd-core 1.25.0／graphify 0.9.130／claude-code-host 2.1.346／codex-host 0.177.4）＋R159 复扫注记。
- `docs/upstream-baseline.md` 经 `registry-render.sh --write-upstream-baseline` 重渲；`docs/research/upstream-changelog.md` 追加 R159 轮注。
- `CHANGELOG.md` 头部条目＋README badge 进 **v2.107.5**（吸收落地 0，修订号进位——先例 v2.107.4）；设计汇编 `--regen` 重灌后六卷逐字节一致。
- 本机工具升级：本轮未执行（任务口径只做注册表刷新；升级对象与回滚命令惯例见 R158 §三，随下一轮发版批一并处置）。
