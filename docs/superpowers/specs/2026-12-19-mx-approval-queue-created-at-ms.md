# 2026-12-19 消息审批队列的创建时刻：集群巡检入队改成写毫秒数

> 写给谁看：维护审批收件箱与集群巡检的人、审查本批改动的人。
> 承接：吸收轮 L054 后续修正（规格 `2026-12-19-decision-rights-real-data-followup.md`，已合入本地 main `f7324d160a`）。本批没有新的外来材料，不新开轮次。

## 背景：哪一方写错了

审批收件箱的消息审批通道（`<approvals>/mx-requests.jsonl`）的契约是每行 `{eid,title,detail,sessionId?,profile?,createdAt}`，读方 `custom/server/approval-inbox/pending-sources.ts` 的 `MxRequestEntry` 把 `createdAt` 定成毫秒数。仓内有两个入队方：

- 推演侧 `simharness/mux/mx-scenario-lib.sh` 的 `mxq_enqueue` 写的是 `now*1000|floor`，是毫秒数。
- 集群巡检 `custom/server/clusterinspector/inspector.ts` 的 `destructiveGuard` 写的是 `new Date().toISOString()`，是日期文本。

本机真实积压里那条约 37 天的待处理项就是巡检写的。上一批只让判断负载读数不被它搅坏（创建时刻兼容两种形态），根因没有动。用户裁决：改入队方。

## 变更

1. **集群巡检入队时写毫秒数**（`custom/server/clusterinspector/inspector.ts`）：`createdAt` 由 `new Date().toISOString()` 改为 `Date.now()`。
2. **存量队列文件里的旧行不改写**。读方与读数继续兼容日期文本（上一批已做），历史行照旧能算出等待时长。

## 决策记录

| 编号 | 决定 | 未选做法 | 理由 |
|---|---|---|---|
| D1 | 改入队方，不改读方 | 让读方把日期文本解析成毫秒数 | 用户裁决。契约本来就写的是毫秒数，错在写入方。读方对历史行的兼容保留，但不把两种形态写进类型 |
| D2 | 存量旧行不回填 | 写迁移脚本改用户家目录里的队列文件 | 旧行本机只有一条，读数已经能正确算它；回填要改用户数据文件，收益小、风险实 |
| D3 | `MxRequestEntry.createdAt` 的类型保持 `number` | 改成 `number \| string` | 类型上承认两种形态等于把缺陷写进契约；保持 `number`，让类型继续表达约定 |

## 验证

- 集群巡检单测（`cluster-inspector.test.ts`）：既有用例里补一条断言——入队行的 `createdAt` 是正整数毫秒数，与入队时刻同量级。
- 路由测试（`decision-rights-routes.test.ts`）：上一批种的「带日期文本的待处理项」用例保留，证明历史行仍被兼容。
- 变异探针：把入队处改回日期文本，巡检用例转红。
- 合并档回归：`npm run regress -- --scope merge`。

### 读数回填

- 集群巡检单测（`cluster-inspector.test.ts`）40 例全过；断言补在既有的「入审批队列、批准后重启一次」用例里：入队行的 `createdAt` 是整数毫秒数，落在入队时刻前后。
- 变异探针：把入队处改回日期文本，该用例转红（整数判断不成立）；还原后与备份逐字节一致。第一遍的替换串没写对、没有替换上，探针显示全绿，订正替换串重跑才得到这个读数。
- 路由测试里上一批种的「带日期文本的待处理项」用例保留：历史行仍能算出等待时长。
- 合并档回归：整批三份规格一起跑，读数写在 `2026-12-19-browser-network-unconfigured-advisory.md` 的读数回填里。

## 设计文档影响

DESIGN_SYNC: none——收件箱契约没有变，读方注释早已写明 `createdAt` 是毫秒数；这是把一个写入方改回契约。
