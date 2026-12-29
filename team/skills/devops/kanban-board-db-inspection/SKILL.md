---
name: kanban-board-db-inspection
description: 写脚本直读 kanban 板库做巡检/审计时用：immutable 单连接、探列名、fixture 双极性验证。
version: 1.3.0
metadata:
  hermes:
    unattended: ok
    tags: [kanban, sqlite, inspection, audit, patrol]
---

# Kanban 板库巡检脚本力学

写「直读 boards/&lt;slug&gt;/kanban.db 的巡检/审计/形状检查」类脚本时的库访问规则与验证纪律。
DAG 监督取证（update 窗口/停机续接/dispatch 输出解析）走 orchestrator-dag-supervision-forensics；
图的串并行判型规则在 kanban-orchestrator skill（default profile）。

## 库访问五规则（顺序即步骤）

1. **`sqlite3.connect(f"file:{db}?immutable=1", uri=True)`，不用 `mode=ro`** ——
   WAL 活跃库上 mode=ro 报 unable to open database file；immutable=1 稳定可重复。
   **例外——凡要看到「并发写入方刚提交的状态」的读必须用活连接（`?mode=ro` 或裸路径）**：
   immutable=1 走只读快照、**忽略 WAL 未 checkpoint 内容**，本进程/别的进程刚提交的
   行读不到（实测：kanban_complete 后 immutable 查仍显 running，mode=ro 才见 done）。
   巡检历史库用 immutable；两类场景必须活连接——① 验终态/对账刚落库的写；
   ② **轮询等待状态/事件迁移再触发动作的 watcher 循环**（gate-watch 类：immutable
   使 watch 永远等不到目标状态，静默空转不报错，比直接失败更难发现）。
   bash CLI 同理：`sqlite3 "$DB"` 可，`sqlite3 "file:$DB?immutable=1"` 不可。
   **「整表读成空」是同一机制的另一症状**：immutable 连活跃板库可能返回 0 行/表空，而 CLI 同时报几百张卡——这是 WAL 未 checkpoint 的读缺失，不是空板。判「板为空」前必先与 CLI 计数对账（CLI 多＝WAL 滞后，换 mode=ro 重读），禁凭 immutable 空结果清板或归档。
2. **一个库一次连接取全所有数据**。同一进程第二次 connect 同一库偶发 open 失败
   （巡检脚本的 flaky 根源）——父边、列名、行数据在同一次 open 里查完再 close。
3. **先 `PRAGMA table_info(tasks)` 探列名再拼 SQL**。各板 schema 有漂移：部分板
   无 `updated_at` 列——按探测结果回退 `created_at`，勿信统一 schema。`created_at` 回退
   只适用于巡检的排序/展示；喂给指纹或契约校验的字段向量必须按消费方的行读取语义取值
   （缺列→null，禁替位），见 kanban-decision-gate-dispatch 的指纹步骤。
4. **单库失败降级不终止**：try/except sqlite3.Error → stderr WARN + continue；
   退出码契约 0=通过 / 1=有告警（供 loop run_step 消费，步骤行加 `|| true`
   让告警进步骤矩阵而不杀 loop）。
5. **时间戳换算只取一层**：`datetime(ts,'unixepoch','localtime','+8 hours')` 是双重偏移
   ——localtime 已转本地时区，再 +8h 把完成时间推到 8 小时后的未来，ETA/新鲜度判断全错。
   取其一：要么 'localtime'，要么显式 '+N hours'，禁叠加。

## 验证纪律：fixture 双极性

- **绿极**：真实板连跑 3 遍结果稳定（防 flaky）。
- **红极**：tmp 目录造合成库（tasks + task_links 两表），构造已知应告警的最小
  DAG（如三层单宽链），脚本 `--db &lt;fixture&gt;` 单库模式必须 rc=1 且打印告警行。
- 只验过一极的巡检脚本不算验证过。

## 部署物与数据形状

- 图形状检查器：`~/.hermes/bin/kanban_graph_shape_check.py`（非末层宽度&lt;2 告警
  ＋「≥2 父门控且验收项 ≥3」复拆提示），已接入夜间 loop 的 graph-shape 步；
  改它必须重跑双极性验证。
- **板库位置双形态**：多数板在 `boards/<slug>/kanban.db`，部分板（如 default）挂在根库、板目录内的 kanban.db 可能是空壳——目录库查空 ≠ 板为空，下结论前先确认该板实际库文件。
- task_links 表：child_id/parent_id 两列即父边全集；父卡终态（不在活跃集）
  视为边已解除，分层只用未决边。
- 验收项计数用 body 里 `- [ ]` 出现次数估算，仅作复拆提示权重，不作硬判据。
