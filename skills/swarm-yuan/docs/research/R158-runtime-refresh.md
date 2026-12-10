# R158 运行时刷新轮（2026-12-11）

> 触发：例行运行时注册表刷新（R157 同型，R157→R158 间隔 5 天），在 feat-ledger-refresh-v0840 worktree 的技能本体执行。测量窗口 2026-12-11（探针读数＋GitHub compare／npm view／PyPI 实核当日采集）。本轮吸收落地 0，技能版本进修订号 **v2.107.4**。

## 一、移动面（22 行多通道查新：11 移动 / 11 零移动（含 2 物化、codegraph watch、semantica 停升））

探针 `scripts/upstream-probe.sh --json`（2026-12-11 实测）与 R157 基线逐行比对。探针格式假象同前几轮，本轮按归一口径判读：`npm `/`cli-v`/`rust-v`/`npm-v` 前缀差、materialized 行 unknown、gstack git 通道回空（经 GitHub tags 接口旁证）、GitNexus 的 `drift:yes` 为 license-risk 行格式假象。

| 通道 | 行 | R157 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|---|
| pypi | graphify | v0.9.127 | **v0.9.129**（0.9.128/0.9.129 两连发） | **移动**。schema 63→65→66；terse 加固：`tests` 歧义名 fail closed #5943、`chain` 递归 FROM 路径 #5948、`importers` 点分模块名 #5946、`outline`/`callers`/`importers` 按 source_file 匹配 #5952/#5950；提取器修复族：Go vendored 包按 import path 解析、Python @overload 定位到实现（#5892/#5955）、`Cls().m()` 实例方法解析 #5927、Java 方法引用与参数遮蔽 #5924/#5925、Kotlin 函数引用 #5926、JS 具名嵌套函数绑定 #5935 |
| npm | claude-mem | v17.2.4 | **v17.3.2**（v17.2.4…v17.3.2 共 166 提交） | **移动**。#6844 `/api/search/observations` 收进 project read keys（＝本轮等效印证锚 1）；#6823 远程实时授权强制 `wss://`；#6939 observer gaps 与 HTTP 路由同参校验；#6955 postinstall allowlist guard 全构建面；#6774 第三方 CI 动作钉提交哈希。`add` 子命令仍缺席，`memory-backends.sh` 写回只认 add 的口径不变（本机实测 17.3.2：search 存在但 worker 未起时 stderr 报错、stdout 空——适配层诚实返回，无假阳性） |
| npm | ocr | v1.14.9 | **v1.14.11**（1.14.10＝2026-12-09T10:27Z、1.14.11＝2026-12-10T12:23Z） | **移动**。#2002 review 发布失败即红（不静默吞错）；#2245 Codex 安装根隔离；#1675 Qwen Cloud token preset；#2144 长行字面匹配＋字节偏移读。薄轮记档：#2242/#2248 i18n、#2253 版本化 benchmark 榜 |
| npm | comet | 0.5.8 | **0.5.9**（3 提交） | **移动（薄轮）**。#608 ZCode 插件钩子捆绑；#617 status 计 `* [ ]` 任务项；#625 集成发版。`comet guard` CLI 契约不变，state-machine.sh 集成面不受影响 |
| npm | codex-security | npm-v0.12.1 | **npm-v0.13.0** | **移动**。延迟复核计数可见化族：#3209 scan 摘要、#3326 export 警告、#3280 旧回执缺计数如实报（＝诚实降级同向，记档待定）；其余为 bulk-scan 断点恢复 #3360 与计费口径修复 |
| npm | ruflo | v3.82.1 | **v3.85.6**（57 提交跨 3.83.0–3.85.6） | **移动**。#5277 MCP HTTP/WebSocket 传输策略执行绕行修复（＝本轮等效印证锚 2）；#5305 已存执行错误不再报成工具失败；#5262 ToolOutputGuardrail 进 MCP 分发；#5111 供应链 accepted-findings 过期条目清退；vault RFE2/PQ crypto（ADR-547，不吸收）；Antigravity host #5295（不吸收） |
| npm | impeccable | cli-v4.13.2 | **cli-v4.13.7** | **移动**。#1984 skill-behavior-harness-confinement：bwrap 拒绝 checkout 托管 workspace、caller state 绑定不与保护路径重叠（＝本轮等效印证锚 3）；R157 记档的 4.13.3 预发布线已进位到稳定 4.13.7 |
| npm | claude-code | v2.1.337 | **v2.1.341** | **移动**。host 接线行（M3），无源码级增量可读（上游不开放客户端源码），按版本轴进位 |
| npm | codex-cli | rust-v0.174.0 | **rust-v0.175.0** | **移动**。host 接线行（M3），同上按版本轴进位 |
| git | pi | v1.8.0 | **v1.9.0**（git tag 轴） | **移动**。机制源行（M0），方法论已蒸馏，不展开机制面（R153 同口径） |
| git | gstack | v1.107.0.0 tip 322312e5 | **v1.109.3.0**（tag 19929adf、tip c5ac3d0d＝2026-12-10T17:19Z） | **移动（收尾实测推翻前测零移动判定）**。v1.107.0.0…v1.109.3.0 共 129 提交/300 文件，中途 tag v1.109.0.0–3.0（无 v1.108 线）；src-pins 随 tag 进位 3acc02fe→19929adf。探针 git 通道回空的根因＝该行 tag_regex `^v?[0-9]+\.[0-9]+\.[0-9]+$` 不匹配四段版本号（R154/R155/R157 的「通道回空」同源），收尾经 GitHub tags/releases 接口实测发现；regex 修正进记档待定 |

**零移动 11 行**：GitNexus 1.6.12（license-risk 不追，drift 读数为该行格式假象）／openspec 2.3.0／gsd-core 1.24.0／superpowers v7.0.2／ECC v2.2.3／dsh dsh-v0.2.2-rc.5／pua v3.5.1／mattpocock-skills v1.3.2／diagram-design v2.6.181（镜像跟 tag 纪律物化不动）／semantica（探针 latest v0.8.0，**基线不动**——见下）／codegraph（探针 latest v1.6.7，未定维持 watch）。

**semantica 停升记档**：2026-12-11 台账刷新批裁决「升级门维持停」——v0.7.0 钉版；pillow 共享载体红线未解＋仓内桥接断链未修。v0.8.0 含安全修复 7 GHSA，已由吸收总账 L045 delta 线单独调研，本轮不重复展开。

## 二、吸收（七移动行过决策 46 两问，五档）

**吸收落地 0**。理由：deep/method 移动行均无本仓消费面缺口——claude_mem 适配层在 17.3.2 下行为不变（本机实测 `search` 无假阳性、`add` 仍缺席走诚实未写入）；comet 0.5.9 的 `guard` CLI 契约不变；graphify terse 命令族维持 R157 记档口径不接线；ruflo／impeccable／codex-security 的对向修复均为上游内部机制，本仓只做子进程调用与文档引用。gstack v1.109.3.0 为收尾实测补进的移动行，129 提交快扫同向两条（#5102 失败的 artifacts 拉取如实浮出并重试、#5151 /build-check 长日志失败时显示首个真实错误）并入等效印证参考面，不加机制。

**等效印证 3 项**（只加引用，不新增机制）：

1. claude-mem #6844「/api/search/observations 收进 project read keys」——与本仓租户隔离红线同向（多用户数据严禁交叉可读，用户级 AGENTS.md 决策倾向表）。
2. ruflo #5277「MCP HTTP/WebSocket 传输策略执行绕行修复」——与本仓执行层强制同向（权限边界确定性检查优先，AIStudio 仓 AGENTS.md 三条不变量之三）。
3. impeccable #1984「bwrap 拒绝 checkout 托管 workspace、caller state 绑定不与保护路径重叠」——与本仓沙箱边界纪律同向（superpowers/use-git-worktrees 先例、secure-fs 面）。

**记档待定 4 项**（进吸收总账表二，回看日随下轮）：

1. claude-mem #6774（第三方 CI 动作钉提交哈希）＋#6955（postinstall allowlist guard 全构建面）——R156 记档待定 P123「CI 动作钉提交哈希」的上游再证，维持记档不新增机制。
2. codex-security 0.13.0 延迟复核计数可见化族（#3209/#3326/#3280）——诚实降级同向，但本仓只做本地 `scan` 子进程调用（R153 不吸收口径延续），无消费面。
3. graphify 0.9.128/0.9.129 terse 加固（#5943 歧义名 fail closed、#5948、#5946）——R157 记档待定项的延续，现有 deep 接线（`graphify update <path>`）不动。
4. 探针 gstack 行 tag_regex 四段版本号不匹配（`^v?[0-9]+\.[0-9]+\.[0-9]+$` 对 v1.109.3.0 失配）——git 通道回空连续四轮（R154/R155/R157/R158）的根因；修 regex 会改变探针输出面，属脚本行为变更，本轮不改（保持移动行判定口径），随下轮一并处置。

**薄记 2 行**：comet 0.5.9（guard 契约不变）、ocr 1.14.11（1.14.10/1.14.11 两连发薄轮）——按先例 baseline 行注记，不开档。

**不吸收**：ruflo vault RFE2／混合 PQ 签名/KEM／Argon2id（ADR-547 四段，加密栈与生成器无关）、ruflo Antigravity host（#5295）、ruflo ruflo-mods translatePrompts（#5310）、claude-mem 17.3.x work-view/observer 大面（#6968–#6973 等）、claude-mem 新宿主预设（Nodecode/Kiro）、impeccable loop design rounds（REN-3035 族）与 extension 面、ocr i18n（#2242/#2248）与 benchmark pages（#2253）、pi v1.9.0 机制面（归技术组件台账 delta 线）。

## 三、本机工具升级（备份 `~/.backup/zcode-tools-20261211/`）

升级前逐个 `--version` 探测＋lsof/pgrep 核对无在途进程占用；claude-mem 照 R157 口径核对 `~/.claude/plugins/cache/thedotmack`（插件副本 17.2.4 独立目录树，npm 全局升级不触及，无 daemon 在途，无冲突不跳过）。

| 工具 | 升级前 | 升级后 | 验证 |
|---|---|---|---|
| claude-mem（npm 全局，/opt/homebrew） | 15.11.0 | **17.3.2** | `/opt/homebrew/bin/claude-mem --version` 回读 17.3.2；`npm ls -g` 同版 |
| claude-mem（~/.local/bin 独立二进制） | 独立分发（--version 输出异常 "6"） | 跳过 | 非 npm 通道不属本轮升级对象，记档 |
| ruflo（npm 全局） | v3.82.0 | **v3.85.6** | `ruflo --version` 回读 v3.85.6 |
| ocr（npm 全局 @alibaba-group/open-code-review） | 包 1.14.11 已在位（2026-12-11 01:14 装入），二进制内嵌版本戳仍报 v1.14.8（上游版本戳滞后，格式假象）；另存 /usr/local/bin 旧装报 v1.14.9 | （已在目标版，无需动作） | package.json "version": "1.14.11"；npm view 时间戳 1.14.10＝12-09、1.14.11＝12-10 |
| comet（npm 全局） | 0.5.8 | **0.5.9** | `comet --version` 回读 0.5.9 |
| codex-security（npm 全局） | 0.12.1 | **0.13.0** | `codex-security --version` 回读 0.13.0 |
| graphifyy（uv tool） | 0.9.127 | **0.9.129** | `graphify --version` 回读 0.9.129；`graphify install --platform claude` 刷新技能副本（升级后首次构建将重抽——schema 63→66） |
| impeccable | 未安装 | — | 不适用 |

升级后适配层功能探测：`claude-mem search`（两份安装）stdout 均空、错误走 stderr——`memory-backends.sh` 的诚实返回链无假阳性；`add` 子命令在 17.3.2 仍缺席，写回如实报「未写入」。

## 四、随批

- `assets/registry/runtimes.tsv` 十一行进位（其余列不动，status 维持现行口径）。
- `scripts/src-pins.conf` gstack 行随 tag 进位（3acc02fe→19929adf）＋注释行更新。
- `docs/upstream-baseline.md` 经 `registry-render.sh --write-upstream-baseline` 重渲，`--check` 一致。
- `scripts/offline-manifest.conf` 七行进位（codex-security/ocr/claude-mem/graphify/claude-code-host/codex-host/comet）＋R158 复扫注记。
- `docs/research/upstream-changelog.md` 追加 R158 轮注。
- `CHANGELOG.md` 头部条目＋README badge 进 **v2.107.4**（吸收落地 0，修订号进位——任务口径；先例 v2.107.1）。

## 五、验证

- `bash scripts/registry-render.sh --check`：注册表一致性全绿（含 upstream-baseline 状态表与 runtimes.tsv 一致）。
- `scripts/upstream-probe.sh --json` 复测：移动行 baseline==latest（归一口径）。
- `bash scripts/self-check.sh --check-only` 与 `tests/test-registry.sh`、`tests/test-upstream-probe.sh`、`tests/test-r118-release-hardening.sh`（清单对账）、`tests/scripts/test-memory-writeback.sh`：全绿。
- 吸收落地 0 → 无脚本改动，无变异探针需求（守门测试未触碰）。
