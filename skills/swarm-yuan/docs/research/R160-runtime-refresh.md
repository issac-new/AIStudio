# R160 运行时刷新轮（2026-12-17）

> 触发：例行运行时注册表刷新（R159 同型，R159→R160 间隔 3 天），在 chore/ledger-refresh-studio-v0846 worktree 的技能本体执行。测量窗口 2026-12-17（探针读数＋npm view／GitHub tags／releases／compare 实核当日采集）。本轮吸收落地 0，技能版本进修订号 **v2.107.6**。本文写给下一轮刷新执行者与本仓维护者：读它以知道本轮哪些基线动了、为什么、验证到什么程度。

## 一、移动面（22 行多通道查新：7 移动 / 15 零移动，物化 2 行不动）

探针 `scripts/upstream-probe.sh --json`（2026-12-17 实测）与 R159 基线逐行比对，7 行疑似移动全部经原始通道复核确认。探针格式假象同前几轮，按归一口径判读：`npm `/`npm-v`/`rust-v` 前缀差与 materialized 行 unknown 为已知假象；semantica 的 drift=yes 为停升行（升级门维持停）、codegraph 的 drift=yes 为未定 watch 行，均不构成移动。**探针 git 通道恢复直读后第二轮**（R158 收尾批 tag_regex 四段修正生效，gstack 本轮仍直接读出四段版本号）。

| 通道 | 行 | R159 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|---|
| npm | claude-mem | v17.4.1 | **v17.11.0**（npm latest 12-15T20:28Z；v17.4.1…v17.11.0 共 103 提交） | **移动**。npm 跳发 17.5–17.9、GitHub 连发七个 tag。17.11.0 两处 worker 起不来的修复：死进程占端口 37777 按空闲算 #7277、卡死 worker 回收同规则＋孤儿 Chroma 进程树 Windows 清扫 #7284；Codex 默认二进制在最小 PATH（GUI/launchd 场景缺 `~/.local/bin`）下按常见安装位自查、doctor 同步 #7288；另 19 个社区修复（`/api/stats` 不再回数据库路径防泄漏 #7269、无 session id 的 hook payload 跳过并明示日志 #7270 等）。17.10.0 gbrain 导入模式＋`claude-mem gbrain import` #7273（无 `--apply` 只计数不发送、按页面 revision 增量）；17.7.0 记忆跟随 git 分支 |
| npm | ocr | v1.14.12 | **v1.14.14**（1.14.13＝12-14T09:01Z、1.14.14＝12-15T13:22Z 发；npm 12-15T13:37Z；共 9 提交） | **移动（薄轮）**。1.14.13 workspace review 钉共享快照 #2282、跨浅边界 commit 预览拒绝 #2281；1.14.14 push 全 PR 审查与行内评论去重 #2250、Tera 模板 allowlist #2157、code_search 接受字符串 file_patterns #2165、review/scan 输入保留字面占位符 #2303 |
| git | gstack | v1.111.2.0 tip 48c50b7a | **v1.112.0.0**（tip 0018547d＝2026-12-17 实测 main 头；release 12-16T02:30:38Z；55 提交；src-pins 随 tag：钉值写标签指向的提交 6bcda130（附注标签对象 0c886bf8，`<tag>^{commit}` 口径延续）） | **移动**。/merge-queue 只读技能入发布包（分页 PR 就绪清单＋drain 预演）#5453；review-convergence 影子评估器（纯确定性 30 向量 parity 测试、无条件 fail-open 只读影子遥测，零改动既有评审门决策）#5481；/autoplan 在 `umask 0077` 下接受 owner 可读的 0400/0440/0404/0444 而非强求 0444 #5476；修复族：Aside 私有 CDP 方法回归修复（十个浏览器/设计技能恢复 console 采集与视口能力）#5455、Gemini CLI runtime-root 移除 `$(...)`/`<(...)` 子替换 #5463、inline /review 活动清单直出 #5488、跨项目 artifacts 同步死锁 #5474。tag 后 main 再 +5 提交，不进位只记档 |
| npm | impeccable | cli-v4.13.14 | **cli-v4.13.16**（npm latest 4.13.16；GitHub release 12-14T22:57:50Z，prerelease=False） | **移动**。**4.13.17/4.13.18 仅 beta dist-tag、GitHub release prerelease=True，不进位**（R157/R159 预发布不进位口径延续；npm dist-tags 与 releases 接口双证）。compare cli-v4.13.14…cli-v4.13.16 回 diverged（ahead 183/behind 3）——cli 与 skill/engine/ext 多产品线 tag 分属不同链，提交数不据此计，如实记录。changelog 外链 impeccable.style |
| git | dsh | dsh-v0.3.0-rc.1 | **dsh-v0.3.0-rc.3**（rc.2＝12-14T08:36Z、rc.3＝12-16T08:22Z） | **移动**。rc.2：Computer Use 进插件页「内置插件配置」开启、npm 发布的 CUA 辅助程序签名、旧 profile 弃用 `agents` 配置导启动失败兼容、cua-mcp 官方模板（`dsh --profile cua-mcp`）；rc.3：CUA 插件默认启用＋智能体引导提醒、投屏预览显示虚拟指针（操作轨迹与点击位置）、四处 CUA 修复（macOS 截图误选指针/流光面板、Windows 按键释放、UWP 临时窗口误判、缩放截图尺寸误报） |
| npm | claude-code | v2.1.346 | **v2.1.348**（2.1.347＝12-14T17:01Z、2.1.348＝12-15T17:10Z） | **移动**。host 接线行（M3），无源码级增量可读（上游不开放客户端源码），按版本轴进位 |
| npm | codex-cli | rust-v0.177.4 | **rust-v0.178.0**（npm 12-15T22:19Z；GitHub tag rust-v0.178.0 存在，附注标签；compare ahead 224/behind 8） | **移动**。host 接线行（M3），同上按版本轴进位 |

**零移动 15 行**：graphify 0.9.130（PyPI 持平，探针 v 前缀差假象）／GitNexus npm 1.6.12（license-risk 不追，前缀差假象）／openspec 2.4.1（前缀差假象）／comet 0.5.9／gsd-core 1.25.0（前缀差假象）／codex-security npm-v0.13.0（前缀差假象）／superpowers v7.1.0（探针 git 通道直读持平）／ECC v2.2.3／ruflo v3.88.0（前缀差假象）／pua v3.5.1／pi v1.10.0／mattpocock-skills v1.3.2（tags 接口实测 tag 顶=基线，镜像不动）／diagram-design v2.6.181（tags 接口回空数组——连续第六轮；镜像跟 tag 纪律不动，R159 记档待定 2 延续）／semantica（探针 latest v0.8.0 持平，**停升维持**：升级门维持停——pillow 共享载体红线未解＋仓内桥接断链未修，基线 `main a71639c3` 不动）／codegraph（探针 latest v1.6.7 持平，**未定 watch 维持**不接线）。

## 二、吸收（deep/method 移动行过「本仓消费面有无缺口」两问，五档）

**吸收落地 0**。逐行两问裁决：claude-mem（deep）适配层在 17.11.0 下行为不变——`add` 子命令仍缺席、写回如实报「未写入」，#7277/#7284 worker 修复与 #7288 PATH 自查不触及本地适配面；ocr（deep）1.14.13/14 的 workspace 快照钉定与 push 全 PR 审查是 review 流上游能力，本仓只做 `scan` 子进程调用；gstack（method）为文档引用或子进程调用面，/merge-queue 与影子评估器不触及本仓消费面；impeccable（method）为文档引用面；dsh（source/M0）机制源行不展开机制面；host 两行（claude-code/codex-cli）无源码可读，无可吸收对象。

**等效印证 2 项**（只加引用，不新增机制）：

1. gstack #5463「Gemini CLI runtime-root 移除 `$(...)` 与 `<(...)` 子替换」——与本仓 v2.107.3 shell 分发面词法回移批（管道/子替换两类 bash 3.2 陷阱清理）同向，受限 shell 下子替换兼容面是同一类问题。
2. gstack #5476「/autoplan 在 `umask 0077` 下接受 owner 可读（0400/0440/0404/0444）而非强求 0444，仍拒绝可写/可执行/特殊位/不可读/软链」——与本仓 fail-soft 不造假、边界确定性检查优先同向（权限从紧环境下的诚实降级）。

**记档待定 2 项**（进吸收总账表二，回看日随下轮）：

1. claude-mem #7288 worker 最小 PATH 自查（GUI/launchd 场景 PATH 缺 `~/.local/bin` 时按常见安装位找 `codex`，doctor 同步）——自证/诚实降级同向，但本仓对 claude-mem 只做子进程调用，无消费面。
2. diagram-design 版本源变暗第六轮（tags 接口回空数组而仓仍活跃）——延续 R159 记档待定 2，若未来需要新基线须换通道（main 提交锚），本轮维持镜像跟 tag 纪律不动。

**薄记 1 行**：ocr 1.14.14（9 提交薄轮）——按先例 baseline 行注记，不开档。

**不吸收**：claude-mem 17.5–17.11 大面（gbrain 导入、分组对话/项目模式/跟随分支记忆、My Work/遥测族）、gstack /merge-queue 与 review-convergence 影子评估器大面、dsh CUA 插件生态面（DeepSeek 宿主专属）、claude-code/codex-cli host 行（版本轴进位）、impeccable 4.13.17/18 预发布内容、codex-cli 0.178.0 细节（host 行无源码可读）。

## 三、验证

- `bash scripts/registry-render.sh --check`：注册表一致性全绿（G26 三十二项，含 upstream-baseline 状态表与 runtimes.tsv 逐行一致、面积 ≤ 40000B）。
- `scripts/upstream-probe.sh --json` 复测（跨 00:26 起的本机域名解析故障窗）：**npm 通道五移动行（claude-mem/ocr/impeccable/claude-code/codex-cli）复测读数与基线归一后一致**；pypi 与 git 通道复测回空（drift=unknown，DNS 故障所致读数缺失，非基线漂移）——该两通道判定取断网前（00:11–00:17）原始通道读数为准；materialized 行 unknown 为已知格式假象，semantica/codegraph drift 为停升/watch 判定。
- `bash tests/test-registry.sh`：**13 ok / 0 fail**。
- `bash tests/test-upstream-probe.sh`：**PASS（6 ok, 0 fail）**。
- `bash tests/test-r118-release-hardening.sh`：**PASS**（⑥ 清单对账覆盖 10 个版本化清单行、同步 10 / 显式豁免 0；5i/5j/5k 钉定态全过——src-pins 新值 6bcda130 为提交哈希口径）。
- `bash tests/scripts/test-memory-writeback.sh`：**PASS=10 FAIL=0**。
- `bash scripts/self-check.sh --check-only`：**自检通过**。
- `bash scripts/build-compendium.sh --check`：**汇编六卷与正本逐字节一致**（README badge／upstream-baseline 卷三快照随版本进位重灌）。
- 吸收落地 0 → 无脚本改动，无变异探针需求（守门测试未触碰）。

## 四、随批与版本

- `assets/registry/runtimes.tsv` 七行进位（其余列不动，status 维持现行口径）。
- `scripts/src-pins.conf` gstack 行 a3f7389b→6bcda130（随 tag 提交哈希）＋R160 注记。
- `scripts/offline-manifest.conf` 四行进位（ocr 1.14.14／claude-mem 17.11.0／claude-code-host 2.1.348／codex-host 0.178.0）＋R160 复扫注记。
- `docs/upstream-baseline.md` 经 `registry-render.sh --write-upstream-baseline` 重渲；`docs/research/upstream-changelog.md` 追加 R160 轮注。
- `CHANGELOG.md` 头部条目＋README badge 进 **v2.107.6**（吸收落地 0，修订号进位——先例 v2.107.5）；设计汇编 `--regen` 重灌后六卷逐字节一致。
- 本机工具升级：本轮未执行（任务口径只做注册表刷新；升级属宿主操作只登记，本机面机械比对见 §五/轮记执行报告）。
