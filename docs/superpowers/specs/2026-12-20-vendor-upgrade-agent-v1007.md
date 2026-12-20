# hermes-agent 基线换血 v1.0.6→v1.0.7（2026-12-20）

## 变更

用户 2026-12-20 指令「hermes agent 同步升级到 1.0.7」（宿主 `~/.hermes/hermes-agent/VERSION` 已是 v1.0.7，同步口径＝仓基线跟宿主安装版本）。换血前全网读数：上游 releases/latest 已是 **v1.0.8**（2026-12-20T08:07Z 发布，领先 v1.0.7 已 2089 提交），按用户明确指令本批钉 **v1.0.7**（`364f6582025`＝`v1.0.7^{commit}`，plugin-catalog bump），v1.0.8 记档，下轮刷新按 releases/latest 口径评估。

窗口 v1.0.6→v1.0.7：489 提交（91 merge）/925 文件 +34,855/−5,160，类型 fix 288／test 55／feat 11。121 枚 agent 面补丁按整条变基法重锚（清单沿用 `agent-v1005-port/chainedit/repo-names.json`），链仓在 `/Volumes/nvme2230/home-lab/agent-v1007-port/chain-repo`（铺链 `git add -A`，v1.0.6/v1.0.7 双基线各落一提交）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 钉 v1.0.7 而非 releases/latest 的 v1.0.8 | 用户明确指令「升级到 1.0.7」且宿主 VERSION=v1.0.7（同步口径）；12-16 v1.0.5 轮同型先例 | v1.0.8 已发布并领先 2089 提交，记档待下轮；备选「直接上 v1.0.8」违反明确指令与宿主同步语义 |
| D2 | 整条变基法（复用 v1.0.5 轮的 121 清单与链仓配方），铺链必须 `git add -A` | [[vendor-patch-chain-rebase-recipe]] 默认做法＋v1.0.6 轮实录教训（commit -am 漏新建文件、592 假红暴露） | 无 |
| D3 | 基线替换前逐文件验证子树相等（`git archive v1.0.7` 解包 diff -rq） | 本轮首跑 vendor-sync 曾在缓存树未 checkout 到目标 tag 时产出「差异 0」的假象；逐文件比对一次坐实 | 无 |

## 验证

（随轮推进补记：链仓变基读数、注入读数、红集、类型检查、载体链、合并档回归。）

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` 当前基线段：hermes-agent 行 v1.0.6→v1.0.7、段首核实句更新；与基线提交同批修订。

## 任务卡

### 完成条件

`vendor/hermes-agent` 入库子树等于 `v1.0.7^{tree}`；121 枚 agent 面补丁零失败零跳过落位（链仓重放与真实注入各核一次）；补丁自带测试红集 72 文件全绿；三包类型检查与换血前错误集比对在案；载体链进位 v1.0.7-team.1 全链一致（release:check 四模块全绿）；合并档回归通过后合入本地主干。

### 输入与来源

上游 tag v1.0.7（发布页）；`vendor/VENDOR.md` 升级流程；[[vendor-patch-chain-rebase-recipe]]；v1.0.6 轮三教训（`ledger-agent-v1006-round-20261218`）；用户 2026-12-20 指令。

### 工作流边界

工作树 `.claude/worktrees/vendor-agent-v1007`，分支 `chore/vendor-upgrade-agent-v1007`。只动 agent 基线与 agent 面补丁、载体链；不动 studio/zcode 基线；不动宿主安装树（宿主已是 v1.0.7，无部署动作）；不推送远端。

### 工具与副作用

`scripts/vendor-sync.sh`（显式 upstream 根）、链仓一次性仓在外置盘、`npm run inject`、上游缓存树同批 checkout 到 v1.0.7。

### 结果与证据

本规格「验证」节随轮推进补记；链仓日志与读数存 `/Volumes/nvme2230/home-lab/agent-v1007-port/`。

### 异常与恢复

补丁贴不上在链仓内解冲突；回退＝分支未合入主干前直接弃分支。

### 验收反例

入库子树对象不等于 `v1.0.7^{tree}` → 红例。任一枚 agent 补丁被跳过或静默缺件 → 红例。缓存树未 checkout 到目标 tag 就跑 vendor-sync → 红例。
