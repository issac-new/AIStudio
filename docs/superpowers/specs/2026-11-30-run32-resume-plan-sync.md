# run32 续跑前方案与程序同步（§5.19 四条＋挂账 N32-11/12/13）

## 变更

run32 首段中断（11-29 停服令）后、续跑前的方案与程序进位：

1. **方案正本**（`docs/superpowers/specs/2026-10-05-mux-v8-fullflow-plan.md`）：运行基面进位 v0.23.5/v0.8.32（11-29 换血批终态）；新增 §5.19 四条——①Matrix 锚五件套供给铁律（pm extras matrix 锚=五件，任一缺席即平台门拒载；mx-up 重建环境后必须 uv 全量注入再起网关；活体判据=connected_platforms＋inbound 增量）②run32 断点语义（state.env 已至 G2 安全 FAIL 在案，续跑自动断点不重放前序）③值守水位与外置盘掉线判据 ④N32-8/9 两项治理缺口不在续跑前修（fail-closed 语义照跑，证据入复盘批）。
2. **挂账台账**（`docs/superpowers/specs/2026-11-18-run32-pending-batch.md`）：追加 N32-11（锚五件套供给固化，含供给顺序铁律与活体判据）/N32-12（launchd EX_CONFIG=78 定谳，nohup 形态在用）/N32-13（值守水位与盘掉线判别，df 硬出口已实装）。

## 决策记录

1. **Mechanical·N32-8/9 不在续跑前修**：两项 G2 治理断链（判词入房断链、复审通知断链）属治理服务行为面，改动需独立审查与守门；续跑按现有 fail-closed 语义执行，实录证据直入复盘批——避免续跑前引入未审改动。
2. **Mechanical·锚五件套先固化为挂账条款、mx-lib 供给步随供给批落**：mx-lib 是机制收据绑定面（MECHANISM_FILES），续跑前改它即收据失配须重烧；本批只落方案条款与挂账，供给步代码随下次机制面批次同进。

## 验证

- jargon HARD=0（四处禁用词两轮改写清零）；retro-report-plan 结构守门 all ok。
- run32 断点核验：state.env `g2_anchor_ts`/`security_review_done=1`/`g2_arch_fail_logged=1` 在案（续跑自动断点定位）。
- SIM 栈现状：8802/8801 停（外置盘掉线窗后未拉起）、synapse healthy——续跑前走 mx-up 重建＋五件套注入（§5.19 第 1 条）。

## 设计文档影响

DESIGN_SYNC: none。运行事实与供给条款进方案正本（不在 DESIGN_DOCS 注册表），四注册正本契约面无触及。
