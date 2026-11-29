# 权限语义：并集减全域扣减（Permission Semantics）

> 来源：earendil-works/pi v1.5.0→v1.7.0 增量调研（2026-11-29，卡 t_ae1b1429，报告 `~/.hermes/shared/research/pi-harness-delta-20261129/REPORT.md` §6 N1 吸收一；吸收总账 L027 轮）。上游锚：apps/p3 `kind.ts:29`（会话即工作区）、`rules.ts:135-150`（答案即能力 tick 集合）、`rules.ts:405-418`（并集减全域扣减）、`follow.ts:22-27`（对象级准入）、`rules.ts:1-7`（无优先级叠加＋两条全域否定）、`:407`（OPEN 扣即拒）。
> 适用：多 profile／多 board 场景下同一主体挂多个身份时的权限判定语义。本集群现状：kanban 权限判定分散在 profile／board／markings 三层，无统一语义；本文件提供裁决语义，不改执行层代码。

## 语义（三条）

1. **有效权限＝各身份权限 tick 的并集 − 全域扣减**。同一主体挂多个身份（多 profile、多 board 成员身份）时，权限取并集；不存在「身份优先级叠加」。
2. **任何一处显式扣减按一切路径生效**。banned／吊销／拒收是全域否定：无论主体从哪条身份路径到达对象，扣减都生效（上游 `:407`：OPEN 扣即拒）。
3. **对象级准入先行于路径**。对具体对象的 admit／denied／revocation（上游 `follow.ts:22-27`）在并集之后叠加，拒绝仍是一票否决。

## 验收用例（判语义是否被正确执行）

- 用例一（并集）：主体 M 挂身份 A（可写 board-1）与身份 B（可写 board-2）→ M 对两板均可写，不因「B 不是 board-1 成员」被否。
- 用例二（全域扣减）：主体 M 被任一路径 banned → M 经身份 A 或身份 B 到达任何对象都被拒，并集救不回。
- 用例三（对象级）：对象 X 对 M 显式 denied → M 即便对其所在 board 有写权限也不能碰 X。
