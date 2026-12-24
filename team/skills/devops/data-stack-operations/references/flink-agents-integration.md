# Flink Agents（流式 AI Agent 子项目）状态与集成路径

> 依据 flink.apache.org/downloads 与 0.4.0 发布公告（一手源）维护；版本状态变更时先改本文件，SKILL.md 指针行同步。

## 当前状态

- 最新版 **0.4.0**，仍是 **preview**——官方明示 0.4 是通向 production-ready 1.0 的最后一步，API 与配置仍在演进。**1.0 GA 前不入生产栈**（禁 preview 纪律）。
- 发行形态：`flink-agents-dist-flink-1.20-0.4.0.jar`（官方 downloads 页，附 asc/sha512）；官方兼容表 = Flink 1.20.x / 2.0–2.3。
- **与本栈兼容**：栈 Flink 1.20 线 + 1.20 发行版 → 接入不受「Dinky 仅 flink1.20 tag」硬约束影响，无前置解卡条件。

## 0.4 相对 0.3 的增量（评估时看点）

- sub-agents：同 Job 内代理委托或外部 agent 服务；可持久化执行，恢复时复用已录结果
- Decision Models、API 简化、可观测性增强
- 0.3→0.4 有 Breaking Changes——升级评估先读发布公告的 Breaking 节

## 集成路径（1.0 GA 后走四门评估）

1. GA 判据：release catalog 确认 1.0 非 preview；KEYS/sha512 签名核验
2. 引擎兼容：dist jar 与栈 Flink 版本对表；`unzip -l | grep -i paimon` 查内嵌 SDK 双份类风险（SKILL.md 坑 9 同款检查）
3. Fluss 可作 action state store 后端（0.3 时点调研结论，1.0 时复核）
4. 沙盒三表冒烟 + 灰度门回归先行；生产表零写入——探针库验证后再谈生产
