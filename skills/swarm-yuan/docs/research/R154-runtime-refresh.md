# R154 运行时刷新轮（2026-12-04）

> 触发：用户指令——合入 main、清理无用分支，更新并发版（点名「swarm yuan skills 及其依赖」）。同型例行轮（R124/R132/R140–R144/R150–R153 谱系），紧接 R153 约 4 小时，属点名刷新型；按用户指令执行的复核（R127 先例：指令覆盖「同日不重复复核」惯例）。本轮**零基线移动、零吸收落地**，技能版本维持 v2.106.0。上游三树（studio v0.8.36／hermes-agent v0.23.6／zcode v4.0.0）同为最新发布版，见 AIStudio 仓发版规格 `2026-12-04-release-v1.0.25-overlay.md`。

## 一、移动面（22 行多通道查新，2026-12-04 00:26–00:33 CST 实测：0 移动 / 20 零移动 / 2 物化未动）

探针 `scripts/upstream-probe.sh --json`（00:28 写出）对 22 行逐行取远端最新版：npm 通道 11 行、PyPI 1 行、git 通道 8 行、物化 2 行。探针初判 13 行「漂移」，逐行比对后全部是「版本＝基线、比对格式假象」（基线串带 `v`／`npm `／`rust-v`／`cli-v` 前缀，或 semantica 记 `main a71639c3`、codegraph 记「未定」），与 R153 记录的假象同型；真移动 0 行。

| 通道 | 行 | R153 基线 | 远端最新（2026-12-04） | 判定 |
|---|---|---|---|---|
| npm | ocr | v1.14.8 | 1.14.8 | 持平 |
| npm | openspec | v2.3.0 | 2.3.0（dist-tags.latest） | 持平 |
| npm | codex-security | npm-v0.12.1 | 0.12.1 | 持平 |
| npm | impeccable | cli-v4.13.1 | 4.13.1 | 持平 |
| npm | claude-code | v2.1.335 | 2.1.335 | 持平 |
| npm | codex-cli | rust-v0.173.0 | 0.173.0 | 持平 |
| npm | GitNexus／claude-mem／comet／gsd-core／ruflo | — | 1.6.12／17.2.0／0.5.8／1.24.0／3.82.0 | 持平（license-risk／watch 状态不变） |
| PyPI | graphify | v0.9.125 | 0.9.125 | 持平 |
| git | gstack | v1.106.5.0（tag `6749a1b8`） | tag 顶 v1.106.5.0（`6749a1b89`），releases/latest 同版（2026-12-02T20:36Z） | 持平（探针 git 通道本轮回空，改经 GitHub tags 与 releases 接口复核） |
| git | pi | v1.8.0 | tag 顶 v1.8.0（`867444aa6`），releases/latest 同版（2026-12-03T12:41Z） | 持平 |
| git | superpowers／ECC／dsh／pua | — | v7.0.2／v2.2.3／dsh-v0.2.2-rc.5／v3.5.1 | 持平 |
| git | semantica | main a71639c3 | tag 顶仍 v0.7.0（`2a9afec68`） | 持平（钉 tag 口径不变） |
| git | codegraph | 未定 | tag 顶 v1.6.7（`1dd70eb2f`） | 未接线，记档不进位 |
| 物化 | mattpocock-skills | v1.3.2 | tag 顶 v1.3.2（`d1478fcb1`） | 持平（镜像跟 tag 纪律不刷） |
| 物化 | diagram-design | v2.6.181 | 上游 tags 接口第三轮返回空 | 无法判定，物化不动 |

## 二、main 分支超出 tag 的增量（不进位，只记档）

git 通道跟 tag，以下只记录规模，供 delta 调研卡排期参考：

- **gstack**：main 比 tag 多 1 个提交——`3d435525a`（2026-12-03T14:21Z，#5028「Default model auto-escalation off, extend runaway-stopper deadline, and remove unused owner-answers CLI (GST-4884)」，43 文件 +222/−1418，其中删除 `bin/gstack-owner-answers`、`lib/owner-answers.ts`、`docs/owner-answers.md`）。**与 R153 记档待定第 2 件直接相关**：R153 记录的「模型族加入 `auto_escalate` 升档策略（默认开）」已被这次提交改成**默认关闭**。本仓没有引入该策略，不受影响；下次评估该记档项时按 #5028 之后的语义读（只核对了提交标题与文件清单，未读 diff 正文）。
- **pi**：main 比 v1.8.0 多 58 个提交（头 `5b9dd6c95`，2026-12-03T14:54Z），归 delta 调研卡通道（吸收总账 L035 的 pi-harness 线已于 2026-12-03 收口）。
- **openspec**：main 比 v2.2.0 tag 多 19 个提交（npm 已发 2.3.0 而无同名 tag），与 R153 记录的 19c 相同。

## 三、吸收

**必吸收 0 项**（没有基线移动）。**记档更新 1 项**：吸收总账表二 P116（R153 记档三件）第 2 件「gstack auto_escalate 升档策略」补记上游 #5028 默认关闭的事实，触发条件不变。本轮不新开吸收轮次。

## 四、随批

- `assets/registry/runtimes.tsv` 不动；`docs/upstream-baseline.md` 不重渲（无行变化）。
- `docs/research/upstream-changelog.md` 追加 R154 轮注；`scripts/src-pins.conf` 与 `scripts/offline-manifest.conf` 不动。
- 技能版本**维持 v2.106.0**：没有基线移动，也没有吸收落地，按发版批 D1 先例不做没有内容支撑的空进位。
