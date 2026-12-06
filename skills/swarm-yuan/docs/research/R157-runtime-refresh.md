# R157 运行时刷新轮（2026-12-06）

> 触发：v1.0.26 发版轮（spec AIStudio 仓 `docs/superpowers/specs/2026-12-06-tech-ledger-refresh-studio-v0839.md`，吸收总账 L038）的用户追加指令「所有调研基线及运行时依赖都更新到最新版」。同型例行轮（R124/R132/R140–R144/R150–R156 谱系），紧接 R156 约 30 小时。本轮测量窗口 2026-12-06 01:04–01:39 CST（R157 前测，发版轮子代理执行）＋ 02:10–02:30 CST（主会话收尾全量复测）；本机工具升级 02:30–02:40 CST。技能版本进修订号 **v2.107.2**。

## 一、移动面（22 行多通道查新：5 移动 / 15 零移动 / 2 物化不动 / codegraph 未接线记档）

探针 `scripts/upstream-probe.sh --json`（02:10 复测）与 R156 基线逐行比对。探针格式假象同前几轮（`npm `/`cli-v`/`rust-v`/`dsh-v` 前缀差、semantica 的 tag 对 main 指针差、gstack 的 git 通道回空），已按归一口径判读；gstack 经 GitHub tags 接口旁证 tag 顶 v1.107.0.0 持平。

| 通道 | 行 | R156 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|---|
| npm | claude-mem | v17.2.2 | **v17.2.4**（17.2.3＝2026-12-04T18:08:26Z、17.2.4＝19:53:27Z；两标签间 26 提交） | **移动**。与本仓同向：#6750 把 `CLAUDE_MEM_SKIP_BASH_PATTERNS` 应用到 server 运行时；#6756 删 package.json 未定义的 npm scripts。其余为搜索/去重/导入修复（#6717 concepts 过滤、#6748 旧时间戳归一、#6747 精确标题去重保比较符、#6704 ZIP 导出忽略 Finder 元数据、#6764 观察者子会话不计 token） |
| npm | ocr | v1.14.8 | **v1.14.9**（npm 2026-12-04T05:22:15Z；标签间 6 提交） | **移动**。#2193 分析面识别 OCR 构建、收窄上下文读取；#2202 扫描复用二进制嗅探缓冲；#2073 无工具重试也吃上下文上限；#1700 LLM 供给商目录 JSON 输出；#2127 内置供给商模型表刷新；#1561 actions 组升 Node24 |
| npm | ruflo | v3.82.0 | **v3.82.1**（npm 2026-12-04T17:36:07Z；标签间 15 提交） | **移动**。#5233「没有验证器结果不得报 Signature Verified」是本轮吸收 1 项的来源锚；#5236 chat-ui 默认本机-only、桥接工具按已审能力门控（与本仓执行层强制同向）；#5238 MCP 桥接等后端就绪再列工具；#5240 钩子原生路由存储逐进程重建 |
| npm | claude-code | v2.1.336 | **v2.1.337**（npm 2026-12-04T17:10:04Z；标签间 7 提交，全部 mods/ 更新） | **移动**。宿主接线行（M3），无源码级增量可读（上游不开放客户端源码），按版本轴进位 |
| pypi | graphify | v0.9.126 | **v0.9.127**（PyPI 2026-12-05T17:46:10Z；标签间 30 提交） | **移动**。前测窗口（01:04–01:39 CST＝17:04–17:39Z）结束 7 分钟后发布，收尾复测补进。头部＝**terse file:line 查询子命令族**（def/callers/callees/chain/importers/tests/outline）；schema 62→63（C++/bash/JS/Python 提取器变更连带）；5 语言提取修复（C++ 命名空间别名 #5219、bash 同行加载序 #5574、JS 声明外 require() #5731、Python 封闭函数变量遮蔽回调名 #5798）；graph_diff/to_canvas/to_html 忽略空 `_src/_tgt` 标记；导出加 hull 开关与稠密图自动隐藏 |

零移动 15 行：GitNexus 1.6.12（license-risk 不追）／openspec 2.3.0／comet 0.5.8／gsd-core 1.24.0／codex-security 0.12.1／superpowers v7.0.2／gstack v1.107.0.0（tags 接口旁证）／ECC v2.2.3／impeccable cli-v4.13.2／dsh dsh-v0.2.2-rc.5／pua v3.5.1／semantica tag 顶仍 v0.7.0（钉 tag 口径）／pi tag 顶仍 v1.8.0／codex-cli rust-v0.174.0（R156 当日已进位）／claude-code 除外的其余行无读数差。物化两行不动：mattpocock-skills v1.3.2、diagram-design（镜像跟 tag 纪律）。codegraph 未接线，探针 latest v1.6.7 仅记档不进位（R156 同判）。

## 二、吸收

**吸收 1 项（已落地，随本批入库）**：记忆写回回执按「没有验证结果不得报已验证」改诚实失败。ruflo #5233 的原则（`fix(neural): don't claim signature verification without a verifier result`，在 v3.82.1 区间内）移接到 `assets/memory-backends.sh` 的 claude_mem 后端：旧实现拿 `search` 的退出 0 当写入回执并披露「已触发」，但 search 是只读查询、observation 只由宿主会话钩子落库，脚本并不真正写入；现改为只认 `add` 子命令的结果（面向仍带 add 的旧版上游），不可用时如实报「未写入」并指路 local/zcode 后端。守门 `tests/scripts/test-memory-writeback.sh` 新增 31 行断言（search 路径不再宣称已触发）。**适用范围说明**：本原则同样约束 precheck 的「构建命令」披露口径（`assets/precheck.sh` 注释同步改写）。

**等效印证 3 项**（只加引用，不新增机制）：

- ruflo #5236「chat-ui 默认本机-only，桥接工具按已审能力门控」——与本仓执行层强制同向：权限与沙箱不靠提示词（AIStudio 仓 `AGENTS.md` 三条不变量之三）。
- ocr #2073「无工具重试也吃上下文上限」——与本仓上下文预算纪律同向（补丁 766 四挡、iteration_budget 基线）。
- graphify #5798「封闭函数变量可遮蔽回调名」等提取器修复——与本仓「词法独立」坑配方同向（capability-pool 批二点五实录）。

**记档待定 1 项**（进吸收总账表二，回看日随 L038 下轮）：graphify 0.9.127 的 terse file:line 查询子命令族。现有 deep 接线只调 `graphify update <path>`（`assets/precheck.sh` graphify 构建触发），新增子命令不破坏现有面；terse 查询可作为将来探查类任务的直接工具，暂不改接线。

## 三、本机工具升级（spec 第 9 条，备份 `~/.backup/zcode-tools-20261206/`）

| 工具 | 升级前 | 升级后 | 验证 |
|---|---|---|---|
| claude-mem（npm 全局） | 15.11.0 | **17.2.4** | `claude-mem --version` 回读 17.2.4 |
| ruflo（npm 全局） | 3.72.2 | **3.82.1** | `ruflo --version` 回读 v3.82.1 |
| graphify（uv tool） | 0.9.125 | **0.9.127** | `graphify --version` 回读 0.9.127；`graphify install --platform claude` 刷新技能副本 |
| ocr | 1.14.9 | （已是基线） | `ocr --version` 回读 v1.14.9 |
| claude-code | 未装（host 接线行） | — | 不适用 |

注：claude-mem 另有宿主插件副本（`~/.claude/plugins/cache/thedotmack/claude-mem/17.2.2`，daemon 在途），属 ZCode 插件体系不在本轮范围；全局 CLI 与其共用 `~/.claude-mem` 数据目录，升级不影响。

## 四、验证

- `bash tests/scripts/test-memory-writeback.sh` 全过（PASS=10 FAIL=0，含新增断言）。
- **变异探针**：把 claude_mem 后端临时改回「search 退出 0 当写入回执」的旧行为，守门即转红（`✗ 写入回执不实（rc=0）`，PASS=9 FAIL=1）；还原后复绿。守门测试对本轮吸收项有效。
- `bash scripts/registry-render.sh --write-upstream-baseline` 后 `upstream_baseline_check` 一致（`--upstream-baseline` 只打印，写入走 `--write-upstream-baseline`——本轮实测踩到，记入）。
- `scripts/upstream-probe.sh --json` 复测输出与注册表逐行归一对账（`/tmp` 下留有本轮探针 JSON）。
- facts 层无 studio/补丁数字（该面由 `references/project-facts.md` 机械现算承载），本轮无需改 `assets/facts.conf`。
