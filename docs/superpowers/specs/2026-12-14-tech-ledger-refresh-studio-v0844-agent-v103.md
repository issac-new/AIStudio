# 台账全量刷新批：studio v0.8.44 / agent v1.0.3 / 组件台账全行 / swarm-yuan R159

日期：2026-12-14。触发：用户令「更新所有台账清单到最新版，完成升级」，会话中追加「swarm yuan 的运行时依赖和上游组件清单也一起更新下」。按项目记忆 `update-round-scope-all-baselines-latest`（2026-12-06 用户立法），本轮四件套默认范围视为已放行，delta 调研不再逐轮请示。

## 一、变更

1. **vendor/hermes-studio 基线 v0.8.41 → v0.8.44**。上游 v0.8.42（12-12）/v0.8.43（12-13，releases/latest）/v0.8.44（12-14）三连发；v0.8.44＝tag `e2e613327`＝main 头（`rev-list v0.8.44..origin/main` ＝0），差量 25 提交/202 文件 +11,986/−1,581。releases/latest API 返回 v0.8.43 系发布页滞后，tag 与 main 祖先链为准（决策 D1）。
2. **vendor/hermes-agent 基线 v1.0.2 → v1.0.3**。releases/latest＝v1.0.3（`0d1146454c`，2026-12-12T20:35Z 发布），差量 1687 提交/2366 文件 +133,324/−28,734。rc.2/3/4-v1.0.4 系（12-13）为预发布流，按仓内先例（canary/rc 不追）不跟进（决策 D2）。
3. **vendor/zcode 持平**。上游 main 头 `82a618d4` 与钉版同提交（`git ls-remote` 12-14 实测），最新标签仍 v4.0.0，无动作。
4. **技术组件台账全行复测**（`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md` §三 65 行）：全行当日实测（gh api/npm/PyPI/官方 changelog），判级刷新、RETIRED 线复活检查、本机面机械比对（第十次）。
5. **🔴 线 delta 调研**：过判级阈值的线同轮做源码级增量调研，出裁决矩阵，必吸收项落地或挂卡（报告存仓外 `/Volumes/nvme2230/home-lab/aistudio-delta-evidence-20261214/`）。
6. **swarm-yuan R159 运行时注册表刷新**（用户 12-14 追加指令）：`assets/registry/runtimes.tsv` 22 行多通道查新、`docs/upstream-baseline.md` 重渲、R159 轮记档、技能版本进位。
7. **team 载体链与驾驶舱进位**：agent 换血后 team 载体链进 v1.0.3-team.1（扩展序归 1）；驾驶舱进 0.8.44-studio.1。
8. **台账落表**：VENDOR.md 三行更新、组件台账 §二 批注＋§六 命令块、DESIGN.md 当前基线段订正（DESIGN_SYNC: touched）、吸收总账轮次行。

## 二、决策记录

- **D1 studio 钉 v0.8.44 不等发布页**：v0.8.44 tag 已存在且恰为 main 头，发布页（releases/latest 显示 v0.8.43）滞后不改变 tag 权威性；钉 v0.8.43 则 tag 已存在、明天还得再换一次血。与 zcode「同步口径＝上游 main 变更」同向。
- **D2 agent 钉 v1.0.3 稳定版**：v1.0.4 只有 rc/abandoned-rc 预发布 tag，无 stable；先例 v0.23.6 期「rc 不追」（VENDOR.md 2026-11-29 批）。
- **D3 范围四件套一次做全**（用户立法 2026-12-06）：三棵 vendor 基线树、组件台账全行、swarm-yuan 运行时注册表、team 包钉版；宿主安装树与网关重启不在本批（仍需单独点头）。
- 决策落 `.swarm-yuan/decisions.jsonl` 走 `trace-log.sh --decision`（收口时）。

## 三、验证

- 基线对账：✅ 入库子树对象标识与上游逐字节一致——studio `cd637b322e`＝`v0.8.44^{tree}`（提交 45e13c584）、agent `e45787098`＝`v1.0.3^{tree}`（提交 52479cc6c）；agent 换血「仅上游有」9 件（electron d.ts、plugins dist、userStories.json、p5js 技能两件）按忽略规则 add -f 补录，路径集对账 31,253＝31,253。
- 补丁面：studio 393 枚 12 枚重锚（042/070/119/393/473×6/630/640/644/650/702/718/812）；agent 121 枚 4 枚迁址（498/499/696→goals/manager.py、613→files/tool.py）＋117/534 等重锚；终态 clean+inject 533 applied 零失败（提交 0c17a57f2 等批），二次注入 noop 哨兵（agent 面 613/696 迁址收尾后复核，见交付说明）。
- R159：✅ `registry-render.sh --check` 全绿（G26 三十二项）；`tests/test-registry.sh` 13 ok/0 fail；`test-upstream-probe.sh` 6 ok/0 fail；`test-r118-release-hardening.sh` PASS；`test-memory-writeback.sh` 10/0；`self-check.sh --check-only` 通过；技能 v2.107.4→v2.107.5。
- 回归：合并前 `npm run regress -- --axis vitest`（读数见交付说明）；runtime 覆盖层只读盘点对账。
- 台账：✅ 复测读数全部当日（2026-12-14）采集，命令与读数落台账 §六 命令块与 §二-18 批注；未采集项明标「未采集」。

## 四、设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` 当前基线段（约 :2058-2064）随批订正到 studio v0.8.44 / agent v1.0.3 / zcode 持平；若 agent v1.0.3 带能力面变化（发布说明核对后）一并记录。

## 五、风险与边界

- agent 差量 1687 提交为本仓换血史上次大（仅次于 v1.0.0 的 4716），补丁重放失配数未知，按干跑链定位后逐枚处置；整条变基法为后备（12-12 先例）。
- 宿主 `~/.hermes` 部署面继续挂账不处置（与 12-11/12-12 批同口径，宿主升级走独立批）。
- 推送不在本批自动执行（推送需用户明示；任务卡登记在推送前另做）。
