# hermes-agent 基线 v1.1.1→v1.1.2 换血（2026-12-29）

> 吸收总账：不适用（基线换血，无外来材料）

日期：2026-12-29。写给谁看：核对 hermes-agent 换血批与补丁链变基读数的人。

这份规格回答一个问题：用户 2026-12-29 令「升级 hermes agent 到 1.1.2」后，基线怎么换、121+ 枚补丁链怎么整条变基、变基后怎么证明产品正身没有回退。

## 变更

| # | 文件/范围 | 改什么 |
|---|---|---|
| 1 | `vendor/hermes-agent/**` | 整树替换为 v1.1.2 剥皮提交（单 sync 提交，VENDOR_SYNC 通道；见验证节两事故） |
| 2 | `patches/*.patch`（agent lane） | 补丁链整条变基到新基线：118 枚重生成/重锚落位，419/617/755 三枚退役除名 series |
| 3 | `vendor/VENDOR.md` | hermes-agent 行进位（钉值、窗口、补丁变基读数）＋头注换血批记录 |
| 4 | `RELEASE-MANIFEST.json` | vendorBaseline 描述行进位（hermes-agent 非发版模块，无独立条目与 activePatchCount 面） |
| 5 | `team/VERSION`、`team/version.json`、`team/README*`、`team/requirements.txt`、`RELEASE-MANIFEST.json` agent-teams 行 | 底座进位后扩展序归 1：v1.1.1-team.3 → v1.1.2-team.1（快照内容未回灌，宿主仍 v1.1.1） |
| 6 | 版本现行语句面 | Windows 指引底座与 teams 行、总账 §二-23 批注随批进位 |
| 7 | 本规格 | 决策与读数 |

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 钉 v1.1.2 剥皮提交 `d8778557d325`（releases/latest＝v1.1.2，2026-12-28T02:40:07Z 发布；本地链仓另钉 canary.20261228T024322Z-v1.1.2 同指此提交），不追打标后 main | 换血口径＝钉 tag（VENDOR.md 台账与历次换血一致） | 打标后 main 的增量随下次换血 |
| D2 | 补丁链整条变基（旧基线落提交链再逐枚重放），沿用 2026-12-12 立为默认的做法 | 原像哈希在旧基线上才算得准；--3way 对换血级差量合不出东西 | 直放的枚走原样应用，重锚/合成/重生成逐枚登记 |
| D3 | 直连 GitHub 时断时续：上游源仓用带重试的 `git clone --filter=blob:none --no-checkout` 建立，失败换新目录不删旧目录 | 443 端口间歇拒连是本轮常态；L1 门禁 rm -rf | 数据接口重建源仓为兜底 |
| D4 | **755 退役**：上游 v1.1.2 以 0.25s 缓存＋`_note_reader_opening` 开门计数实现 fd 计数节流，与本补丁 30.0s 陈旧窗口同目标且更优（陈旧期内开门被计数、不放行超额） | 上游机制覆盖补丁意图；变基纪律「上游吸收即退役」 | 保留会把缓存窗口退回 30s 陈旧语义 |
| D5 | **829 留半**：保留 `_READ_POOL_MAX 8→16`（基线仍 8、每文件读头寸意图未被上游覆盖），退役 `PROCESS_MAX=64` hunk（上游 v1.1.2 以 `_READ_POOL_PROCESS_MIN/FD_SHARE/CAP`＋RLIMIT_NOFILE 定容取代固定上限） | 逐 hunk 对上游吸收面裁决 | 全退役会丢 48-profile 网关的每文件读头寸 |

## 验证

- **上游定位**：剥皮提交 `d8778557d325ba4ad5c7da02ec9717c7e7b72e66`；releases/latest＝v1.1.2（2026-12-28T02:40:07Z）；窗口 1139 提交（11 合并）/2583 文件 +144,361/−38,416；入库子树 `61ffd07a37b424c45b58928ceb7d7e8d2cf7c0a7`＝`v1.1.2^{tree}`。
- **补丁链整条变基**：121 枚 agent 面补丁在链仓逐枚重放到 v1.1.2；**419/617/755 三枚退役除名 series**（419/617 上游已吸收；755 见 D4）；829 按 D5 留半（重生成 591B/1,095B 自检过）。118 枚重生成补丁从 v1.1.2 按序应用 **118/118 过**，终树与变基链顶 diff **仅 readpool.py 17 行**＝竞态期两笔链提交（759/830）带进的三处 `<<<<<<< ours` 未解冲突标记块＋755 退役面，判垃圾拒收。合成族按链上 span 端点重锚五枚：478（首笔 span）、609（扩展端点吸收 478 尾三 hunk）、529（跨笔 span）、400（测试文件创建跨笔＋summary 合成第二步 span）、409（三文件全 span 含 stubs.py caller 移植）。
- **换血落库与两起事故（同一根因：`VAR=1 cmd1 && cmd2` 的 env 前缀只达第一段命令）**：①首笔「换血提交」`a251f4c33c` 实际只含 spec 收据一行——vendor 树从未换入，HEAD 的 vendor/hermes-agent 与 v1.1.1 **33,101/33,101 个 blob 逐字节一致**（blob 哈希对账定谳）；此后 inject 把 v1.1.2 锚定的重生成补丁应用在 v1.1.1 树上，`git apply` 按**上下文行**而非 blob 哈希匹配，117..409 假绿、直到 410 的 `batch.py:249` 撞上两版真实差异才炸——该报错是发现基线未换的唯一信号。②重做时 `VENDOR_SYNC=1 git add … && git commit` 的 env 前缀未达 commit 段，钩子再次撤空（`e31f3c3cb9` 空提交）；带残渣误提交 `73b33c8`（2535 文件）后按软回退→混合回退→重 sync→`export VENDOR_SYNC=1` 重做，终版 `6b12e51`＝**2583 文件 +144,361/−38,416**，与上游窗口 delta 全值一致，vendor 工作树回零脏。`.ps1` 45 处差异为 `git archive` 按 `.gitattributes eol=crlf` 归档转换，历史通道一致，不计差异。
- **注入终验**：正确基线上 `npm run clean && npm run inject` → 536 枚全过、`RESULT status=complete`、rc=0、零 FAIL。注入树与变基链顶抽查 8/9 文件逐字节一致（batch.py/summary.py/stubs.py/kanban_db_dispatch.py/kanban_db.py/update_cmd_fleet.py/runaway_guard.py/profiles.py），readpool.py 为裁决终态（`_READ_POOL_MAX = 16`、零冲突标记、无 30.0）。
- **台账与载体进位**：`vendor/VENDOR.md` hermes-agent 行（`d8778557d32`）＋2026-12-29 头注；`RELEASE-MANIFEST.json` vendorBaseline 描述行进位（hermes-agent 非发版模块、无独立条目——变更表原列「模块版本」系误记，本行订正）；`docs/windows-x64-setup.md` 底座行 1.1.1→1.1.2；总账 §二-23 批注。team 包按 2026-12-24 先例随基线进位 **v1.1.2-team.1**（扩展序归 1；快照内容未回灌——宿主树已是 v1.1.2 但覆盖层未部署、宿主面内容待复采后回灌；release:check 三方对账 base/upstreamCommit 与 VENDOR.md 强制一致）。
- **未验证项**：合并档回归与准出链读数待收口后回填；宿主 v1.1.2 追平部署未做（另轮）；agent 红集（补丁自带测试）未跑（随合并档回归面）。

## 任务卡

### 完成条件

vendor/hermes-agent 树＝v1.1.2＋全枚补丁应用后状态；注入会话 status=complete；台账与全部版本载体进位一致；回归产品面全过。

### 输入与来源

用户 2026-12-29 令「升级hermes agent 到1.1.2」；上游标签经 GitHub 数据接口定位；[[vendor-patch-chain-rebase-recipe]] 的整条变基法。

### 工作流边界

分支 `feat/vendor-upgrade-agent-v1112`，从 `origin/main` `627584855c` 起。只动变更表所列范围；不动宿主安装树。

### 工具与副作用

vendor-sync 通道、补丁变基脚本、clean/inject、回归矩阵。对外副作用＝合入与推送后的双通道发布。

### 结果与证据

见「验证」节。

### 异常与恢复

补丁链断裂：逐枚登记断锚，合成或重生成后重跑整条；注入失败：先 clean 并核对树净再重放。

### 验收反例

变基后任一枚补丁应用失败即不算完成；台账钉值与 tag 剥皮提交不一致即不算完成；「钉值原样生效」式表述无降级扫描读数支撑不成立。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md
