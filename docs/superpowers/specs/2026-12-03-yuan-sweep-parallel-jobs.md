# 2026-12-03 yuan-sweep 并行度自适应（全量档提速）

写给谁看：本仓 AI 会话与后续接手者，用来判断全量回归档的 yuan-sweep 面为何提速、依据何在。

## 变更

`skills/swarm-yuan/tests/run-sweep.sh` 的锁测试并行度从固定默认 4 改为「`SWEEP_JOBS` 未设时取 min(8, CPU 核数)」：本机（10 核）默认 8，CI 低核 runner 自动降为核数，不超发。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 默认 8 而非固定 8 | 2026-12-03 本机（10 核）实测：jobs=8 全量 141 锁测试＋3 条 e2e 零失败，耗时 19.8 分钟；同机 jobs=4 为 43.8 分钟，省 55%。CI runner 常见 2-4 核，固定 8 会超发拖慢甚至超时（yuan-sweep 面 timeout 3600s） | 固定 8（否决：CI 退化）；固定 4（否决：本机白扔 24 分钟） |
| D2 | 保留 SWEEP_JOBS 显式覆盖 | 值守/降并发窗口（如外置盘不适、负载对照）需要手动回退 | 移除变量（否决：失去逃生门） |

## 验证

1. 本机 `SWEEP_JOBS=8 bash skills/swarm-yuan/tests/run-sweep.sh`：4/4 面全过（锁测试 141 个通过、e2e/注入链路、gen-e2e、fieldchange-e2e），19.8 分钟。【已过】
2. 默认值路径（不设 SWEEP_JOBS）：本机应取 8；`sysctl -n hw.ncpu`=10 时 min(8,10)=8。低核降档逻辑随 CI 下一轮回归生效验证。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/DESIGN.md

- `docs/DESIGN.md` §6 命令表「回归矩阵：全量」行补「yuan-sweep 锁测试并行度自适应 min(8, CPU 核数)，`SWEEP_JOBS` 可显式覆盖」——按已实现能力补记，无设计语义变更（全量档面数与判据不变）。
