# 2026-12-10 推送卡归还：n39-1821-harness-gates-20261209 按字节复位（仓规第 14 条）

## 变更

批二三推送卡 `retro-b23-default-deny-release-20261210` 完成使命（推送 19863a833 已过 pre-push 门集与 prepush 回归档 6 面）。本规格随批把单槽位任务卡按字节复位为上一张卡 `n39-1821-harness-gates-20261209`（源=卡前提交 3be9c17b7 的三件：`.qgate/registers/task-intent.json`、`custom/qgate/gate-packs/l0/gates/intent-drift.yaml`、`custom/qgate/gate-packs/l0/gates/scope-check.yaml`，两门 pin 复位 279d8a41）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 按字节 checkout 而非经 CLI 重登记 | 仓规第 14 条原文「按字节归还」；CLI 重登记会生成新 sha 与修订史，与上一张卡不逐字相同 | 无 |

## 验证

- 归还后 `taskId=n39-1821-harness-gates-20261209`（python 读卡实测）；两门 pin=279d8a41（git diff 实测）。
- 归还提交自身过 pre-push：卡范围（simharness/**、custom/__tests__/**、custom/qgate/**、.swarm-yuan/**、docs/**、.qgate/registers/**）覆盖本提交变更（.qgate/registers/**、custom/qgate/gate-packs/**、docs/**）。

## 设计文档影响

DESIGN_SYNC: none（纯治理归还，无能力面变更——卡与 pin 是运行态登记，设计正本不承载）。
