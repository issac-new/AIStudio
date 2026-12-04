# R156 运行时刷新轮（2026-12-04）

> 触发：v1.0.25-overlay 打包前复测（2026-12-04 11:30 CST）。R155 取读数（同日 08:45）之后又有两行继续前进。同型例行轮（R124/R132/R140–R144/R150–R155 谱系），紧接 R155 约 2 小时 45 分钟，属发版打包前的第二次补查。裁决矩阵与吸收规格见 AIStudio 仓 `docs/superpowers/specs/2026-12-04-swarm-yuan-r156-runtime-refresh.md`（吸收总账 L037）。

## 一、移动面（22 行多通道查新，2026-12-04 11:30–11:50 CST 实测：2 移动 / 18 零移动 / 2 物化不动 / 1 未接线记档）

探针 `scripts/upstream-probe.sh --json`（11:30 写出）与 08:45 读数逐行比对 `latest`、`status`、`checked` 三个字段，只有两行变化。探针仍把 codex-security（`npm-v0.12.1`）、impeccable（`cli-v4.13.2`）、semantica（`main a71639c3`）判成「漂移」，是版本串前缀造成的格式假象，与 R155 相同；codegraph 未接线，记档不进位。

| 通道 | 行 | R155 基线 | 远端最新（2026-12-04） | 判定与要点 |
|---|---|---|---|---|
| npm | claude-mem | v17.2.1 | **17.2.2**（npm 2026-12-04T02:44:38Z；GitHub 标签 `v17.2.2`，v17.2.1…v17.2.2 共 16 提交、86 文件 +2846/−1628，多数是编译产物） | **移动**。两条与本仓有关：#6727 周报摘要取不到时保留已存时间线（`plugin/skills/weekly-digests/SKILL.md`，新增 `tests/utils/weekly-digests-skill.test.ts`）；#6719 CI 把 `amondnet/vercel-action` 钉到提交哈希并注释版本（`.github/workflows/deploy-install-scripts.yml:24`）。另有 #6741 转发代理拒绝重定向（`services/sync-hub/src/index.ts:219`，`redirect: "manual"`）等十条内部修复 |
| git／npm | codex-cli | rust-v0.173.0 | **rust-v0.174.0**（GitHub release 2026-12-04T02:05:06Z，非预发布；npm `@openai/codex` latest 同版；两标签间 484 提交） | **移动**。与本仓同向的三条：只读会话多次续接仍保留限制、沙箱对经符号链接或目录联接到达的同一目录照样设限（#64829、#64415、#64416）；`codex exec` 遵守已配置的审批并继承已保存的策略（#63515）；远端插件归档解包前先验摘要与签名（#63487、#63489）。其余是云端会话、终端界面与推理摘要选择器等引擎功能 |

零移动 18 行：GitNexus 1.6.12（license-risk 不追）／gstack v1.107.0.0／graphify 0.9.126／ocr 1.14.8／openspec 2.3.0（npm 已发、GitHub 仍无同名 tag）／comet 0.5.8／gsd-core 1.24.0／codex-security 0.12.1／ruflo 3.82.0／superpowers v7.0.2／ECC v2.2.3／dsh dsh-v0.2.2-rc.5／pua v3.5.1／semantica tag 顶仍 v0.7.0（钉 tag 口径不变）／pi tag 顶 v1.8.0／claude-code 2.1.336／impeccable cli-v4.13.2／devin（探针读数不变）。物化两行不动：mattpoclock-skills v1.3.2、diagram-design（探针回 `materialized`，镜像跟 tag 纪律不刷）。

## 二、吸收

**吸收 0 项。** 两条上游变化里没有需要在本技能新增规则或机制的内容；与本仓已有做法同向的五条只加引用（见下）。

**等效印证 5 项**（只加引用，不新增机制）：

- codex #64415「可写目录经符号链接别名到达时仍受 Linux 沙箱限制」与 #64416「Windows 沙箱遵守声明的文件系统权限」——与本仓写入围栏同向：坐标先 `resolve()`／`realpath` 再比较（`vendor/hermes-agent/agent/file_safety.py:75-79,110-117,143-147`，已提交基线行号）。
- codex #64829「只读会话多次续接仍保留限制」——与补丁 766 同向：四挡在场时非 yolo 一律不自动放行，续接按会话档归一，不降成 yolo（`patches/766-server-coding-launch-fourmode.patch:17-19,30-31`）。
- codex #63515「`codex exec` 遵守已配置的审批，续接与分叉继承已保存的策略与审查人」——与统一审批账本同向：免审与人工都写账（`patches/763-agent-unified-approval-ledger.patch:12-15`），非交互入口的免审记录是合成出来的一条账，不是绕过（`patches/765-server-coding-launch-approval-ledger.patch:10-13,31`）。
- codex #63487 与 #63489「远端插件归档解包前先验摘要与签名」——与本仓发布件校验同向：离线档取回即算 sha256，缺工具直接失败，发布件配校验文件（`skills/swarm-yuan/scripts/make-offline-bundle.sh:285-286,312,651-653`）。差一处：本仓只验摘要、不验签名，见记档待定第 2 项。
- claude-mem #6727「周报摘要取不到时保留已存时间线」——与本仓 fail-soft 不造假同向：源缺席返回 `null`／`available:false`，不猜数（AIStudio 仓 `AGENTS.md:63`）。

**记档待定 2 项**（进吸收总账表二 P123–P124，回看日 2027-01-04）：

1. CI 动作钉到提交哈希（claude-mem #6719，`.github/workflows/deploy-install-scripts.yml:24`：`amondnet/vercel-action@16e87c0a…  # v25 (v25.2.0)`）。本仓三个工作流六处按大版本标签引用——`actions/cache@v4`、`actions/upload-artifact@v4`（AIStudio 仓 `.github/workflows/product-tests.yml:49,54,79`、`regression-axes.yml:92,130`、`swarm-yuan.yml:41`）。触发＝下次改 CI 工作流时一并钉到提交哈希并注释版本。
2. 第三方包的签名验证（codex #63487、#63489）。本仓离线档与发布件只做摘要校验，第三方源码包以 `scripts/src-pins.conf` 的提交哈希钉住；摘要防传输损坏，防不了镜像被整体替换。触发＝离线档要经不可信镜像分发时。

**不吸收 27 项**：

- claude-mem 12 项：#6720 读取以 JSON 数组保存的文件夹列表设置、#6732 备份快照带上已提交的 WAL 行、#6736 钩子 JSON 在标准输入关闭前转发完、#6710 与 #6714 卸载时保留预设的自动记忆开关、#6706 导入改名后的导出项目时保留目的地、#6755 账号被拒时暂停全部待上传（以上是 CLI 内部修复，升级即得）；#6712 容器快速入门进 shell、#6722 未配置的更新时刷新已装 OpenCode 插件、#6726 技能端口缺省对齐 Windows worker（部署默认值，本仓不部署该服务）；#6741 转发代理拒绝重定向（本技能与 AIStudio 没有反向代理面）；#6743 解析 JSONL 前剥 UTF-8 BOM（本仓账本由脚本写入，不经会写 BOM 的编辑器保存，解析失败会被读账本的守门测试拦下）；「把 17.2.1 提升为自动更新版」（上游发布流程）。
- codex 15 项：新功能六项——`codex --cloud` 与 `codex resume --cloud`、Agent Command Center 停靠、`/diff` 旁评审、推理摘要四档选择、Vertex AI 与自定义网关登录向导、`/status` 分页报告；修复四项——Cloud 断线补收、启动中打断保留已接受的提示词、多行粘贴保留换行、阿拉伯语与希伯来语混排；杂务两项——长会话恢复分批重绘、内置 ripgrep 16.0.0；变更日志三项——#63069 子代理异步向用户发消息的选用开关、#62888 派发的工具调用共用一个 ToolCallId、#62864 原生工具关闭时保留并发指引。都是引擎自身的功能与界面，本仓经 ACP 与 RPC 接线，不复制其实现。

## 三、预发布标签（不进位，只记档）

- **codex**：0.174.0 之后已有 `rust-v0.175.0-alpha.28` 与 `rust-v0.176.0-alpha.2` 预发布标签，按发布 tag 口径不追。

## 四、随批

- `assets/registry/runtimes.tsv` 2 行进位；`docs/upstream-baseline.md` 重渲；`assets/registry/dist.tsv` 重渲。
- `scripts/offline-manifest.conf` claude-mem 行与 codex-host 行（`@openai/codex@0.174.0`，npm 2026-12-04T02:12:08Z）进位并加 R156 记档行。本机 codex CLI 仍是 0.173.0，本轮不升级宿主上的命令。
- 技能版本进位 **v2.107.1**（`CHANGELOG.md`；先例 v2.100.2：只有基线进位、没有吸收落地的轮次进修订号）。
