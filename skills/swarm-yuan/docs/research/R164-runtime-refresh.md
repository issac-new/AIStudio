# R164 运行时刷新轮（2026-12-24）

> 触发：台账全量刷新批（规格 2026-12-24-tech-ledger-refresh-agentteams-l061，用户令「更新所有台账清单 包括调研的上游源到最新版 吸收版本间差异的优点 整合更新AIStudio」）内的例行注册表刷新；R163 读数两天后。测量窗口 2026-12-24T13:30–15:55Z（一路只读子代理 13:30–14:25Z 逐行测量，主会话 15:50Z 起复测：正门探针 `upstream-probe.sh --json`＋逐行 npm view／npm registry 时间戳／PyPI json／`git ls-remote` 实测）。本轮吸收落地 0，技能版本进修订号 **v2.107.11**（版本载体随 v1.0.37 发版批一起进位）。写给下一轮刷新执行者：读它以知道本轮哪些行动了、判据是什么。

## 一、移动面（22 行多通道查新：8 移动 / 14 零移动）

| 通道 | 行 | R163 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|---|
| PyPI | graphify | v0.9.132 | **0.9.133**（PyPI 2026-12-23T23:33:49Z） | **移动**。deep 行；上游自述「解析器准确率与增量正确性」版，Rust／Kotlin／Java／C#／Objective-C／Pascal／Python 提取器输出有变，AST 缓存 schema 70→71，升级后首次构建全量重抽；调用面不变 |
| npm | claude-mem | v17.18.1 | **17.20.2**（npm 2026-12-24T12:31:36Z；v17.18.1…v17.20.2 共 243 提交，files 封顶 300） | **移动**。deep 行（watch）；跨两个 minor：17.19.0 识别出的密钥默认脱敏、本地其他站点读不到 worker 数据；17.20.0 每个提示前做一次轻量「这里有没有适用的常设规则」检查（失败或超时原样放行，无标记不调模型）；17.20.1 引导宿主先查记忆再搜别处（只是引导，不拦工具）；17.20.2 新增十余种令牌类型的脱敏。适配层口径不变 |
| npm | ocr | v1.15.0 | **1.15.1**（npm 2026-12-23T12:03:51Z） | **移动**。deep 行；`--max-tools` 由下限改为上限、`OTEL_METRICS_EXPORTER=none` 可关遥测；只做 scan 子进程调用，调用面不变 |
| npm | codex-security | npm-v0.15.1 | **npm-v0.17.0**（npm 2026-12-23T19:18:00Z；窗内 0.16.0、0.17.0） | **移动**。cli 行；跨两个 minor。破坏性变更：多趟补丁（`cs patch --mode multi-pass`）改为应用评分最高的已审补丁、不再因全部低于 7 分而不应用。全仓没有这条调用，只记档 |
| git | gstack | v1.113.1.0 tip 32823ad176 | **v1.114.1.0**（2026-12-24T09:03:36Z；附注标签对象 be62f15b86，剥皮提交 776333f4c1；窗内 v1.113.3.0、v1.114.0.0、v1.114.1.0） | **移动**。method 行；三版都写明含安全修复。v1.114.0.0 起：可撤销的变更不启评审者、可能丢数据或发布不可撤内容的才上两个评审者；评审与修复循环不再限轮数，停下来时若有严重未决项则列出且不报成功；严重发现即使漏记也阻断落地；提交信息含密钥就阻止推送 |
| git | dsh | dsh-v0.3.0-rc.4 tip 22a53e17f6 | **dsh-v0.3.0-rc.5**（npm next 2026-12-23T08:53:49Z；标签直指提交 42235f1263） | **移动**。source 接线行（M0）；rc 即发布通道。npm `latest` 仍指 rc.4；alpha 通道另到 0.4.0-alpha.1（破坏面多处，台账 DSH 行记档） |
| npm | claude-code | v2.1.355 | **2.1.358**（npm 2026-12-24T03:45:46Z；窗内 2.1.356／2.1.357／2.1.358） | **移动**。host 接线行（M3）；2.1.358 把「目标没有显式写出的 rm」改为先求值再决定（只读发布说明，无源码可读） |
| npm | codex-cli | rust-v0.179.0 | **rust-v0.180.0**（npm 2026-12-23T01:52:57Z；168 提交） | **移动**。host 接线行（M3）；`codex exec` 与 `codex review` 新增 `--effort`；符合条件的工作区写会话默认走自动审批复审 |

**零移动 14 行**：GitNexus npm 1.6.12（license-risk）／comet 0.6.0／gsd-core v1.25.0／mattpocock-skills v1.3.2／diagram-design v2.6.181（物化行；上游主干 12-22 已到 2.6.283，物化基线自 11-30 起落后，是否进位待持有人定）／superpowers v7.1.0／ECC v2.2.3／pua v3.5.1／semantica main a71639c3／codegraph 未定（读数 v1.6.7）／openspec v2.4.2／ruflo v3.88.1／impeccable cli-v4.13.20／pi v1.11.0。

探针读数里的「漂移 16 行」含 8 行字符串假漂移：GitNexus、openspec、gsd-core、ruflo、impeccable 的基线串带通道前缀或 `v` 前缀，pi、dsh（新）、gstack（新）带 tip 后缀，semantica 的基线串是 12-03 的提交锚；逐行 npm view／ls-remote 复核后按上表计。另有 mattpocock-skills、diagram-design 两行物化通道探针测不到，人工查后计零移动与待核。

## 二、吸收

**吸收落地 0**。deep 行 claude-mem、ocr、graphify 在新版下调用面不变；claude-code 为 host 接线行；codex-security 为 cli 接线行且破坏性变更无本仓调用面；gstack 为文档引用面；dsh 随 rc 通道进位。

**等效印证 3**（只加引用）：claude-mem 17.19.0「识别出的密钥默认脱敏、不入记忆」＝本仓「审计不落敏感原值」同向；gstack 1.114.0.0「严重发现即使漏记也阻断落地」＝门禁不可绕过同向；gstack「提交信息含密钥就阻止推送」＝本仓推送前门的密钥门同向。

**记档待定 3**（进吸收总账 L061）：gstack「可撤销的变更不启评审者、不可撤销的才上双评审者」——评审强度按不可逆性分档，对照本仓规格先行门禁的分级；Claude Code 2.1.358「目标未显式写出的 rm 先求值再放行」——与本仓补丁 766「非自动模式一律不自动放行」方向相反；Codex 0.180.0「工作区写会话默认走自动审批复审」——审批默认值变化，对照本仓审批门。

## 三、本机面（更新轮默认范围：备份后升级）

- 升级四件并冒烟回读：claude-mem 17.18.1→17.20.2、ocr 1.15.0→1.15.1、codex-security 0.15.1→0.17.0（npm 全局，显式官方源）；graphifyy 0.9.132→0.9.133（uv 精确钉值重装；升级后首次构建会全量重抽）。
- 采集窗后本机已是最新、本轮未动的两件：claude-code 2.1.358、codex 0.180.0。dsh 本机 0.3.0-rc.4＝npm `latest`（`next` 到 rc.5，不追）。
- 备份与校验和：仓外 `/Volumes/nvme2230/home-lab/release-v1037/tools-upgrade/`（`backups/` 三件旧版 npm 包 tarball＋`SHA256SUMS`；`upgrade-npm.log`、`upgrade-uv-graphifyy.log`）。

## 四、随批

- `assets/registry/runtimes.tsv`：8 行 baseline 列进位（gstack、dsh 两行换记新 tip）。
- `scripts/src-pins.conf`：gstack 行 5f8995cc2232→776333f4c1（仍是附注标签，钉值取剥皮提交）＋R164 注记。
- `scripts/offline-manifest.conf`：6 行数据行进位（claude-mem／ocr／codex-security／graphify／claude-code-host／codex-host）＋R164 注记行；gstack、dsh 两行不随包安装，无数据行。
- `docs/upstream-baseline.md` 状态表块经 `registry-render.sh --write-upstream-baseline` 重渲；`assets/facts.generated.conf` 重生成；`registry-render.sh --check` 全绿；`tests/test-registry.sh` 16 例全过。
- `docs/research/upstream-changelog.md` 追加 R164 轮注。
- `docs/design-compendium-full.md` 经 `build-compendium.sh --regen` 重灌：汇编第三卷逐字节嵌入上游基线表，这一步首轮技能全量回归漏了，两处红（汇编核对与一个锁测试）同因，重灌后转绿。`registry-render.sh --write-upstream-baseline` 自此在状态表有变化时提示接着重灌。
- 技能版本 v2.107.10→v2.107.11、`README.md` 徽章、`CHANGELOG.md`、`RELEASE-MANIFEST.json`：随 v1.0.37 发版批的版本载体进位一起改，不在本提交。
