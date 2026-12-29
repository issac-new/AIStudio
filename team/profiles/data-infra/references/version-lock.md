# 数据栈版本锁定表 (version-lock)

> **单一事实源**。任何 worker 不得凭记忆改动版本;改版本必须先改此文件并 kanban_comment 上报 orchestrator。
> 锁定依据: 调研档案 `/Volumes/YOURVOLUME/lab/hermes-docker-sandbox/workspace/data-team-research/version-matrix.md`（2026-09-04,全部官方一手来源）
> **路径口径（2026-11-09 起，<card-id> 落地）**：活栈单一事实源=`/Users/YOURNAME/lab/data-stack`（compose/jars/scripts/volumes，一切栈变更先落活目录）；本文件内 `/Volumes/YOURVOLUME/lab/data-stack/…` 一律指归档镜像侧（regression/sandbox/poc 等大产物扩展区+日同步副本，`scripts/sync-mirror.sh` 单向同步活→镜像并出 sha256 manifest，排除 volumes/、logs/）。工具运行（如 rc-watch.sh）以活目录正本为准，镜像侧副本只读。

## 锁定组合（主选）

| 组件 | 版本 | 镜像 / 构件 | 约束来源 |
|------|------|-------------|---------|
| **Flink** | **1.20.6** | `flink:1.20.6-java17`（manifest digest `sha256:f2d7d9cdf625dfa94b068f2357c2473c02ca0d240611d673ca2ec6b587b111ba`，与 Hub registry API 逐字节一致） | Fluss 1.0.0 connector 支持 1.18/1.19/1.20/2.2/2.3;Dinky 1.2.5 仅 flink1.20 tag——仍是最硬约束;**2026-12-23 patch 升级 1.20.5→1.20.6（<card-id> 升级波3，同 1.20 线 patch 免大评估）**：.env FLINK_VERSION 单点切换+双 .bak 回滚件；connector 三件（fluss 1.0.0/cdc 3.7.0-1.20/SR 1.2.17_flink-1.20）不动位兼容无漂移；JM/TM `/proc/1/cmdline` 实载 flink-dist-1.20.6 唯一在位+wrapper 自愈重拷确认；灰度门 all GATE_PASS exit=0（canary 7 项 PASS）+count11 湖读 11/11 对齐 615,633 行+checkpoint 桶零丢失新增 8 key（证据 `regression/fluss/runs/20261223-<card-id>-*`）；回滚=`cp .env.bak-<card-id> .env && docker compose up -d --pull never jobmanager taskmanager`（禁 latest；镜像拉取 daemon mirror 忙时走 daocloud 显式地址+digest 对照 Hub） |
| **Flink CDC** | **3.7.0（SQL-only 形态）** | `flink-sql-connector-mysql-cdc-3.7.0-1.20.jar`（sha256 `d1c91f29027d51b61f14b0932ddabff5e19001dd2131885b872a37bfe0b2d397`，与沙箱已验制品逐字节一致） | 2026-10-14 升级(<card-id>，用户裁决 2026-10-14「直接升 3.7」)：制品三源校验+沙箱全量零失败(<card-id>)+主栈回归三表零失败(`regression/candidates/20261014-225906-snapshot.json`，overall=OK，与 Paimon 2.1 验收轮同数据集对比 PASS；该回归与 Paimon 同日同缺陷形态跑在 3.6.0 实载态——classpath 3.6.0 排 3.7.0 前，3.7.0 主栈实际生效 2026-11-09，<card-id> 勘误、<card-id> 根治)；**pipeline connector jar 禁装主栈 lib**——R1：内嵌 Paimon SDK 2.0.0 与本栈 2.1.0 双份类冲突(ClassCastException 实证，`references/upgrade-eval/VERDICT-cdc37-202610.md` §R1)，WAIT 解除前不得引入；回滚=`jars/flink-sql-connector-mysql-cdc-3.6.0-1.20.jar.bak-<card-id>` 还原+restart jobmanager/taskmanager |
| **Paimon** | **2.1.1** | `paimon-flink-1.20-2.1.1.jar`（sha256 `d3d02e04842bb2e340d638b8b1716ab6662485f16713c7ee4d10602d0c6482fa`；Maven sha1 `717948d46eb422e160ffac7efab4d1d9b6bd1d7e`）+ `paimon-s3-2.1.1.jar`（sha256 `b600c0d36995b08b0beb6eaea0c82679bfb29f2955f976d67b45c5bffc75f124`；Maven sha1 `11bfff3094a576777add393199d2af1a45e24bd7`） | **2026-12-03 patch 升级 2.1.0→2.1.1（<card-id>，同系列 patch 免五阶段评估直走本流程）**：四门过——①GA 判据（downloads.apache.org/paimon/paimon-2.1.1/ + GitHub release 页 200，GA 2026-11-25 与 rc2 同 commit a3a9c06，父卡 <card-id> TRACK）②KEYS 双 jar verify-artifact.sh Good signature（Hongbo Xiao RSA 021A723DAC2D35AE，与下表登记一致无轮换；隔离 GNUPGHOME 实测——本机默认 keyboxd 库损坏）③引擎兼容（官方 2.1 文档 Engine JARs 表 Flink 1.16-1.20+2.0-2.2 全列含 1.20，无变更声明；release notes 兼容性调整仅 Python 侧）④回滚预案= jars/ 旧 jar `*.bak-<card-id>` 改回原名+`docker compose restart flink-jobmanager flink-taskmanager`（wrapper 自愈重拷；**禁版本降级读**，官方无反向读承诺，2.1.1 写入后不可回 2.1.0 读）；升因 #10582 compaction 中止提交保复用文件（数据丢失级，命中 Flink 提交中止路径）+ #11085/#11118 Data Evolution 滚动 vector/BLOB 修复（命中多模态建模）；2.1.0 史：2026-10-14 升级(<card-id>, VERDICT=ADOPT)四门+沙盒回归零失败、跨版本双向读+checkpoint 恢复通；action jar 仍按需未部署；**主栈生效勘误（2026-11-09，<card-id>）**：2026-10-14 切换在主栈 26 天未生效——活目录 jars/ 2.0.0 残留+JVM classpath 首位命中，<card-id> wrapper 根治后 2026-11-09 真生效（cmdline 实证）——升级验收必查 /proc/1/cmdline 实载版本唯一在位；沙盒侧验证（沙箱栈 sb21）不受影响 |
| **Fluss Gateway** | **1.0.0（preview）** | `apache/fluss-gateway:1.0.0`（amd64+arm64，2026-09-21 Hub 发布） | 2026-10-03 引入(<gap-id>): REST 元数据+DDL+批量写，**无读路径**（lookup/scan 不支持，FIP-32 查询网关未实现）；1.0 preview 仅 trust 模式→宿主端口只绑 127.0.0.1；compose profile `gateway` 默认不启；判定与实测证据 `<nightly-loop-repo>/gap_workspaces/<gap-id>/VERDICT.md` |
| **多语言客户端 SDK** | **pyfluss 1.0.0 / fluss-rs 1.0.0** | PyPI `pyfluss==1.0.0`（import 名 `fluss`）/ crates.io `fluss-rs 1.0.0`（Rust 核心 + PyO3/CXX 绑定，另有 fluss-cpp） | 2026-10-03 实测(<gap-id>): Python/Rust 均通本机 Fluss 1.0.0 集群（KV upsert/lookup/log append/scan/changelog 流式），写→poll 可见 106ms；读写分离定案——HTTP 写走 Gateway、语言原生读写走 SDK；宿主直连受限（tablet 广播容器名），SDK 容器须入 data-net |
| **ZooKeeper** | **3.9.7** | `zookeeper:3.9.7`（arm64 digest `sha256:0601c90128c8031369f926c6c8e65700434ab2b1bb25718f86636202ca23c5d6`） | 2026-10-01 升级(<card-id>)：修 CVE-2026-24308（配置值 INFO 级泄漏，3.9.2 在受影响范围 3.9.0-3.9.4）；Fluss 1.0 仍硬依赖 ZooKeeper；3.9.6 官网已发但 Hub 无 tag（禁自建）。**2026-12-23 升级 3.9.5→3.9.7(<card-id> 波2)**：stable patch 线（官方 releases 口径 current=3.10.0/stable=3.9.7）；CVE-2026-24308 修复线(≥3.9.5)保持且 stat/srvr 配置值零泄漏复验；3.9.7 增修 CVE-2026-89044(netty 4.1.138,ZOOKEEPER-5098)/CVE-2026-91776,77(jackson 2.22.3,ZOOKEEPER-5099)；daocloud 实拉 digest 与 Hub manifest 逐字节对照一致；验证 ruok=imok + znode_count=84 完整迁移 + Fluss `/fluss/tabletservers/ids=[0,1]` 重注册在册 + 升级窗口 tablet DNS 抖动 10s 自愈 + 既有写锁事故形态不变(<card-id>)；回滚=`.env.bak-<card-id>` 还原 + `docker compose up -d --pull never --force-recreate zookeeper` |
| **Dinky** | **1.2.5-flink1.20（2026-12-23 用户裁决下线）** | `dinkydocker/dinky-standalone-server:1.2.5-flink1.20` | 2026-12-23 用户裁决下线（零使用面，证据=dinky-usage-inventory.md：全库零执行作业/UI 83 天未登录/零集群注册零数据源注册，<card-id>）；**2026-12-24 执行下线（<card-id>）**：compose 服务块已移除（回滚件 `docker-compose.yaml.bak-<card-id>`，其余服务逐字节零变化实证）、容器停删、镜像保留、数据零删除——元数据=MySQL `dinky` 库（mysql-data 卷，每日 mysqldump 覆盖，下线日锚 `backups/mysql-all-2026-12-24.sql.gz`）+bind 挂载 `dinky/customJar/`、`jars/`（原位保留）；**重启方法**：`cp docker-compose.yaml.bak-<card-id> docker-compose.yaml`（服务块整体恢复）→ `docker compose up -d dinky`（.env `DINKY_*` 变量保留未动，回滚零配置缺口）；Dinky 作为 Flink 2.x 硬卡随之解除，StreamPark 3.0.0 GA 信号已登记 rc-watch-baseline（去 Dinky 化方案 B 跟进，dinky-migration-decision.md §5）；原约束「client 与集群 Flink 版本必须严格对齐」在重启后仍适用 |
| **MySQL** | **8.4.13.1** | `mysql:8.4.13.1`（arm64 digest `sha256:40cbe63f35f4ebcf8261d4bf3eceabce8a7d0043fef38b36315206a0c91a60ea`） | 2026-12-22 升级 8.4.11→8.4.13.1(<card-id> 波1)：mysqld 8.4.13 实载(tag `.1`=镜像修订后缀，`SELECT VERSION()`=8.4.13 属 MySQL 版本号体系非缺失)；binlog 序列接续 000071→000072、binlog ver 4 事件可解析、dinky 42表/regress 3表 ±0；升级前锚 `backups/mysql-all-pre-wave1-<card-id>.sql.gz`+22:09 卷备份全套；回滚=`.env.bak-<card-id>` 还原+`docker compose up -d mysql` | 2026-10-01 锁定显式 patch tag(<card-id>，Hub 最新 patch；此前浮动 `mysql:8.4`)；CDC 明确支持 8.4+;8.0 为备选 |
| **Redis** | **8.10.5** | `redis:8.10.5`（arm64 digest `sha256:94196287a8473df14770b5445be82d24b6ae204cdf0212d09c4339b18b8bf847`） | 2026-12-22 升级 8.10.2→8.10.5(<card-id> 波1)：redis-server v=8.10.5 实载，PONG/AOF enabled=ok/dbsize=0 与升级前基线一致；回滚=`.env.bak-<card-id>` 还原+`docker compose up -d redis` | 2026-10-01 锁定显式 patch tag(<card-id>，Hub 最新 patch；此前浮动 `redis:8.10`)；8.x 主线;7.4 仅维护模式 |

## 数据分析层（选型定稿 2026-10-01，<card-id> POC 裁决）

> POC 证据全文：`/Volumes/YOURVOLUME/lab/data-stack/poc/analysis-poc/POC-EVIDENCE.md`（双引擎 arm64 实测 + 同一 SQL 矩阵对账）。

| 组件 | 版本 | 镜像 / 构件 | 约束来源 |
|------|------|-------------|---------|
| **StarRocks（分析层主选）** | **4.1.8** | `starrocks/allin1-ubuntu:4.1.8`（arm64 digest `sha256:9e529a11d3cfa878cf95b025376bb7cce06db56a9e3854537a33a52c7af568a4`，与 Hub registry API 逐字节一致） | POC 实测（2026-10-01）：Paimon 2.0 湖读通、RustFS `aws.s3.*` 挂载通、Flink 端到端 12000 行落地；同矩阵查询快于 Doris。**Docker 禁用 4.1.0**（容器化 BE 缺陷，官方要求 ≥4.1.1）；**2026-12-23 patch 升级 4.1.4→4.1.8（<card-id> 升级波3）**：compose L469 硬编码 tag 单点切换（不在 .env）+双 .bak 回滚件；`current_version()`=4.1.8-b16342f 实载；Paimon external catalog 湖读冒烟通（7 库元数据+smk.s3_t=4 对齐基线，证据 `regression/fluss/runs/20261223-<card-id>-sr418-smoke.json`）；回滚=`cp docker-compose.yaml.bak-<card-id> docker-compose.yaml && docker compose up -d --pull never starrocks-poc`（profile sr-poc） |
| **Flink SR Connector** | **1.2.17_flink-1.20** | `flink-connector-starrocks-1.2.17_flink-1.20.jar`（入 `./jars/`；sha256 `12ca7783b04c186bf8ccfb891275e6586673c7151d159a1327d70294709bc513` 与 Maven Central 官方 `.sha256`/`.sha1` 双对照一致） | 2026-12-22 升级 1.2.15→1.2.17(<card-id> 波1)：官方兼容矩阵 connector 1.2.17 支持 Flink 1.16–1.20（覆盖 1.20.5，docs.starrocks.io release_notes）；JM/TM `/proc/1/cmdline` 实载唯一+零 1.2.15 残留；批链路冒烟 Paimon regress.paimon_orders 12000 行→SR demo.orders_flink_sink 12000/12000、Job FINISHED（三坑参数全保，证据 `poc/analysis-poc/smoke-sr-1217-result-<card-id>.log`）；回滚=`jars/flink-connector-starrocks-1.2.15_flink-1.20.jar.bak-<card-id>` 改回原名+`docker compose restart jobmanager taskmanager`；1.2.17 修复 merge-commit 静默数据丢失(#528)/lookup join projection pushdown(#526)，新增 `sink.http.keep-alive.enabled`(默认 off 不改变行为) | 与 Flink 1.20.5 对齐；批链路必须 at-least-once + `load-url` 走 feproxy:8080（allin1 内置 nginx feproxy :8080，直连 FE 8030 被 307 拦） + `buffer-flush.max-rows≥64000`（POC 三坑，见证据文件 §3） |
| 分析层红线 | ① Paimon catalog 为**只读**（写回不支持，SR/Doris 同）② 性能数字仅 12000 行 warm 指示性，容量规划前须补 100 万行基准 ③ POC 双服务仅 profile 启动（`--profile sr-poc` / `--profile doris-poc`），默认不进生产栈 | | POC-EVIDENCE.md §5–6 |
| **对象存储** | **RustFS 1.0.7** | `rustfs/rustfs:1.0.7`（arm64 digest `sha256:69bd3c4d8d79b74723bfd68c9fbd9085155d4d4b44a5a136d87502f3075cc68c`） | 2026-09-30 MinIO→RustFS 迁移(<card-id>): 首个 GA 版(1.0.0,2026-09-16),S3 兼容,三桶同名切换;决策与验收见 `/Volumes/YOURVOLUME/lab/data-stack/references/migration-20260930/DESIGN.md`。**2026-12-23 升级 1.0.0→1.0.7(<card-id> 波2,patch 线 2026-11-26 发布;1.1.0 GA 仍待条件不动)**：parity 三对账全过(paimon-warehouse 177/fluss-remote 23/flink-checkpoints 46 计数+前缀分布+逐 key diff=0,基线/post 清单×6 落档 `regression/fluss/runs/20261223-<card-id>-*`)+sigv4 协议层读写环(写→读回 diff 0→删→parity 复核回零)+tiering 探针 T1=0/T2=0+读路径 11 表 COUNT 615,633 全对齐(`runs/20261223-<card-id>-count11-rustfs107.json`)+schema_clone replay 11/11 DDL+smoke 11/11 写读全绿(探针库重跑,升级前基线即空库属既有态非升级致因);灰度门 GATE_FAIL 三项全为既有写锁事故形态(<card-id> 宿主盘 98% 写锁)非升级致因;回滚=`.env.bak-<card-id>` 还原 + `docker compose up -d --pull never --force-recreate rustfs` + parity 复核 |

> 对象存储变更记录: MinIO(RELEASE.2025-09-07T16-13-09Z) → RustFS 1.0.0,2026-09-30 生效。升级 RustFS 须走本文件流程: 官方 GA 确认 + digest 记录 + 三桶 E2E 复验(探针见 migration-20260930/RUNBOOK.md)；**2026-11-15 起迁移类变更验收强制对象数 parity 对账(<card-id>)**——逐桶对象数+前缀分布(fluss-remote 桶须到 L2,`remote.data.dirs` 双重前缀怪癖)+key 清单 diff 三对账全过且清单留档方可验收,任一不等=P0 数据丢失事件、源侧保持可读不得下线;标准与实测命令=RUNBOOK「迁移类变更验收标准」节(09-30 三桶 E2E 复验未拦出 log/ 前缀 33→0 丢失的实证补口)。禁止 beta/alpha/rc 锁定。~~Fluss 1.0 升级时复验 fluss-fs-s3 与 flink-shaded-hadoop 的类冲突根修(`0-` 前缀排序)是否仍需保留。~~ → 已复验(2026-10-01,<card-id>): `0-` 前缀根修**仍需保留**——flink-shaded-hadoop-2-uber 2.8.3 仍在 lib,先于它加载 fluss-fs-s3(内嵌 hadoop 2.10)的排序约束不变;wrapper 已通配任意版本 `fluss-fs-s3-*.jar`。

## Doris 候选（历史档案 2026-09-24~12-23，已被下方「Doris 4.2.0 GA 入栈」行取代）

> 依据：Doris roadmap github.com/apache/doris/issues/66418 + 微信文章《Doris + Paimon 2.0 构建 Agentic AI 数据闭环》（2026-09-24）。机制细节见 `doris-lakehouse.md`。
> **POC 复核（2026-10-01，<card-id>）**：官方 release 页只维护 4.1/4.0，4.2 至今未发布（原「2026-09 底 GA」预期落空）→ <gap-id> 维持开放。

| 组件 | 版本状态 | 镜像 / 构件 | 约束来源 |
|------|----------|-------------|---------|
| **Apache Doris** | **4.2 未发布（2026-10-01 核实，release 页仅 4.1.3/4.0.8）** — GA 后方可锁定；当前仅作分析层候选二（POC 已实测 4.1.3，见 `poc/analysis-poc/POC-EVIDENCE.md`） | POC 镜像 `apache/doris:all-in-one-4.1.3`（arm64 digest `sha256:82a5cabc7900ebcd3d080412d636c0cebd6602799fffe2605c652b2ea7d42609`，profile `doris-poc`） | Paimon 写回/Variant 是 4.2 能力（roadmap #65086） |
| **兼容性红线（POC 实测更新）** | Doris 4.1.3 内置 Paimon SDK=**1.3.1**（旧登记 1.0.0 已过时；官方文档：4.1.4 起 1.4.2）——**读**本机 Paimon 2.0.0 湖表实测通；**写回实测 FAILED**（`insert data to PaimonExternalCatalog is not supported`，与官方声明互证） | 升级 Doris 时仍须核对内置 SDK 与 paimon-flink-1.20-2.0.0.jar 兼容性 | Paimon Catalog 官方文档 + POC 实测（2026-10-01） |

- **禁止**：Doris 4.2 GA 前把 doris 服务启动进生产 compose 默认 profile（现为 `profiles: [doris]`，默认不启动）；GA 后走下方升级流程再锁定版本。POC 服务独立 `profiles: [doris-poc]`，不受此限（只读测试用）。
- **POC 发现（Flink 对接）**：all-in-one 容器 BE 以 loopback 注册，Stream Load 307 跨容器不可达；`PRIORITY_NETWORKS` 旋钮会卡死 entrypoint（BE 不启动）——已回退。复测时优先试 connector `benodes` 显式出口。
- **.env 僵尸值修复（2026-10-01，<card-id>）**：`DORIS_VERSION=4.2.0` 为 Hub 无此 tag 的占位值（致 `--profile doris` 起不来）→ 改 **4.1.4**（Hub tag `fe-4.1.4`/`be-4.1.4` 实证存在，amd64 digest `sha256:3cbfc9b6...`/`sha256:08c139f3...`；`fe-4.2.0` Hub API 404 实证）；profile 隔离未破坏（`profiles: [doris]` 默认不启），服务本次未启动。
- 验证钩子：<gap-id>（GA 后部署+读写回环实测）。

## Doris 4.2.0 GA 入栈（2026-12-23，<card-id>，用户批准 GO）

| 组件 | 版本 | 镜像 / 构件 | 约束来源 |
|------|------|-------------|---------|
| **Apache Doris** | **4.2.0 GA（GA 2026-12-14）** | `apache/doris:fe-4.2.0`（**index digest `sha256:36cc1aabfcb43e53264839fa1ae802f33346c72ba3c6b7a4d66d8ef56ef51291`**——Hub registry API 现值=daocloud 拉取=本地 RepoDigest 三方一致；arm64 子 manifest `sha256:306bf0e22871c8e5a1dc70919bdc139d54f5394d47c765a6259cd95c87d4031d` 与评估 §3.2 原值一致）+ `apache/doris:be-4.2.0`（index `sha256:92af5637be8393f3a44feefcfa66a285b81cd27c61303893cb24fc1e625d0a89`；arm64 子 manifest `sha256:c7085056f56d05985b508aa64c59dd6939f5efd256de148fe6bd62aabd9a0eb3`） | GA 四源锚点（downloads.apache.org/doris/4.2 目录 2026-12-14 / 官网 download maintained branches 4.2,4.1 / GitHub release tag 4.2.0 prerelease=false / release notes「Paimon writes and row-level modifications」）；**版本串 `doris-4.2.0-rc06-2eed2654d` = GA 投票产物 rc 构建标记，如实登记非缺陷**；GA 后走升级流程入栈（本行），<gap-id> 部署+读写回环由本行闭环 |

**入栈与运维锚（2026-12-23 验收全绿，命令+退出码见交付 comment）**：

- 形态：生产 compose 三服务 `doris42-sysctl` / `doris42-fe` / `doris42-be`，`profiles: [doris42]` 默认不启，与 4.1.x（doris / doris-poc）平行观察不替换；FQDN 旧式 entrypoint（`fe_entrypoint.sh` / `be_entrypoint.sh doris42-fe`——镜像默认 init_fe.sh 强制 IP，勿用）；FE 4000m / BE 3500m；BE 数据 named volume `doris42-be-storage`；端口 19030/18030/18040（lsof 实测避让在位）
- start_be.sh L194 检查块三分：①max_map_count≥2000000——`doris42-sysctl` 常驻 setter 持久化（privileged alpine，启动即设+60s 循环自愈+daemon 重启重跑，BE 内实测 2000000）；②swap 检查在 Docker Desktop VM **结构上不可过**（swapon>1 即硬 exit 1，脚本不做 swapoff——源码+日志双证）→ BE `SKIP_CHECK_ULIMIT=true` + 书面风险确认（kanban comment #132；nofile 1048576 实测补验过）；③已由①②覆盖
- 内置 Paimon SDK 2.1.0 × 栈 2.1.1 patch 差异复核（评估 R1 验收门）：**11 生产表 COUNT 逐表对齐、合计 615,633 行**（2026-12-23 入栈验收实测 exit=0，基线=`regression/fluss/runs/20261223-<card-id>-count11-rustfs107.json`）；regress 三表聚合与 12-03 重建基线一致
- 写回回环实测：探针库 `doris42_probe`（生产 11 表零写入）——PK none 表 INSERT/UPDATE/DELETE 全通（none 值由 <card-id> §5-2 文档推定升级为实测）+ Flink 2.1.1 反向回读逐字节一致；append 表 INSERT+INSERT OVERWRITE 覆盖语义正确；Stream Load 三出口（FE+307+--location-trusted / BE 直连 / 宿主 18040）Status=Success，终验 5 行 SUM=99.99
- 运维 runbook：`/Users/YOURNAME/lab/data-stack/references/doris42-runbook.md`（增补两条：跨引擎 DDL 后 REFRESH CATALOG；Stream Load 出口三选一+curl 必带 `--location-trusted`；另有启动/停止、sysctl 机制、卸载路径）
- **运行态裁决（2026-12-23，用户）**：Doris 4.2 **无需常驻，POC 验收全绿后保持关闭**——fe/be 容器已清（卷 `doris42-be-storage` 保留）、`doris42-sysctl` setter 停用（restart=no，容器保留）。再启路径=doris42-runbook §1（先 `docker start doris42-sysctl` + 让窗 `stop starrocks-poc`，后 `--profile doris42 up -d`）；内存共存红线（OOM 实证）不变。部署期全局 OOM 连坐 dinky 已恢复 healthy（runbook §1 红线记录）。
- 回滚件：`docker-compose.yaml.bak-<card-id>-20261223-102456` + `.env.bak-<card-id>-20261223-102456`；卸载路径 runbook §7（写明不执行，HumanGate）
- ⚠️ **内存共存红线（2026-12-23 全局 OOM 实证）**：Docker VM 11.67G 上 doris42 双容器（冻结规格 FE 4g/BE 3.5g）与默认栈+WeKnora 同开 → 内核全局 OOM 连杀 doris_be（dmesg 10:51:44 `Killed process (doris_be)`）与 dinky java（10:45:58 起反复 OOM，restarts 15+）；`restart: always` 自愈有效（BE 90s 内重注册）但共存不可持续——观察期常驻须先内存重规划（VM 扩容 / 与重负载错峰 / WeKnora 迁移），入口=orchestrator 终账；验收窗采用 starrocks-poc stop 让窗（compose「两引擎不双开」成文约定延伸）
- Fluss 不联动维持旧结论（4.2 release notes 零 Fluss 集成，湖读统一走 Paimon 层）

## 备选组合

| 场景 | 方案 |
|------|------|
| 不用 Fluss | Flink 可升 2.3.0（Paimon/CDC 均支持 2.2+）;Dinky 仍无 flink2.x tag |
| MySQL 求稳 | `mysql:8.0`（前一 LTS,维护期） |

## 禁止

- 禁止 `latest` tag 进 compose
- 禁止 Dinky 内置 Flink 版本与集群版本错配（如 1.19 client → 1.20 cluster）
- 禁止跳过 ZooKeeper 部署 Fluss 0.9.x

## 升级流程

> **前置准入（2026-10-03 起，<gap-id>）**：Paimon/Fluss 相关制品升级必须先过《升级风险清单》四门（RC→GA 判据 / KEYS 签名校验 / 引擎兼容矩阵 / 回滚预案 100% 覆盖），清单全文与校验脚本：`<nightly-loop-repo>/gap_workspaces/<gap-id>/upgrade-risk-register.md`（含 `verify-artifact.sh`，端到端 6 例验证）。不过门禁不得进入下方第 3 步。
> **评估流程准入（2026-10-08 起，<gap-id>）**：Paimon/Fluss **大版本**升级必须先走《升级评估 checklist》五阶段（触发→SLA：GA 后 ≤7 天出 go/no-go、全流程 ≤2 人日→分诊/桌面评估/沙盒试跑/判定/留档），判定枚举 ADOPT/WAIT/HOLD/REJECT；常规 patch 免评估直走本流程。流程/模板/RACI：`references/upgrade-eval-checklist.md`；RC/GA 动态巡检：`/Volumes/YOURVOLUME/lab/data-stack/scripts/rc-watch.sh`（每日三信源，事件行 `RC_EVENT component=… version=… kind=… sources=…`，基线同目录 json；雷达文本不作版本事实源——2026-09-29 雷达「2.1.0-rc3」经三信源核伪不存在，见 gap workspace EVIDENCE-rc-watch.md）。
> **数据面兼容核对（2026-11-07 起，<gap-id>）**：Paimon 大版本升级在沙盒试跑前，必须先完成《Paimon 升级兼容性核对清单》分诊（C1-C7 changelog 逐条；C7=正确性修复桶，<gap-id> 增补）+ 四态演练（旧版建写→新版读写→回旧版降级红线），正本：`references/paimon-upgrade-compat-checklist.md`（门 4-D 数据面风险勾选的前置件；C7 结果漂移型命中本栈查询路径时，升级窗口还须跑清单 §8 影子表回归对账新旧版结果）。
> **小表灰度回归门（2026-11-09 起，<gap-id>）**：Paimon 升级第 6 步验收的数据面正本=灰度三连——升级前 `regression/gray/gray_regression.py pre`（存量小表盘点+行数/校验和快照）→ 升级 → `post && canary && gate`。**GATE_PASS 且 env_warnings 清零**才算升级完成；GATE_FAIL 按对应组件行回滚预案执行，禁止带病放行。口径与用法：`regression/gray/README-gray.md`（建成验收 2026-11-09：8 存量表同版本重放 PASS、篡改 1 行精确拦出、canary 5/5；与 <gap-id> 合成回放 harness 互补，升级窗口两套都跑）。
> **结构面克隆回归（2026-11-17 起，<gap-id>）**：Paimon 升级第 6 步验收的**结构面**正本=schema-clone 三段——升级前 `regression/schema_clone/schema_clone.py all`（克隆生产 catalog 全表结构冻结基线+探针库回放+DESCRIBE 逐列核对+写读冒烟）→ 升级 → `replay --baseline <基线> && smoke`。写路径只落探针库 `schema_clone_probe`（生产 DDL 的 path 选项剥离），生产零接触；smoke skip 表转人工核对。与灰度门（数据面）、合成回放 harness（管道面）三套互补，Paimon 升级窗口都跑。口径与用法：`regression/schema_clone/README-schema-clone.md`（建成验收 2026-11-17：11 生产表克隆回放列核对 11/11、写读冒烟 11/11，双 exit 0）。
> **新组件引入准入（2026-10-03 起，<gap-id>）**：新组件首次引入（含孵化期/预发布组件）必须先过《孵化期组件引入门禁》三查（治理状态 / API 稳定性 / 升级回滚），清单全文与 Fluss 1.0.0 实评结论（ADOPT）：`<nightly-loop-repo>/gap_workspaces/<gap-id>/incubation-intake-gate.md`。分工：新组件引入走引入门禁三查，在栈组件升级走上方《升级风险清单》四门——任一不过不得执行下方第 3 步。

1. 查上游 release notes 确认兼容矩阵 → 2. 修改本文件（kanban_comment 说明依据） → 3. 改 `.env` → 4. `scripts/backup.sh` → 5. `docker compose up -d`（复用外挂卷） → 6. 验收（健康检查 + 数据对账=小表灰度回归门三连 `pre`/`post && canary && gate`，Paimon 升级必跑，2026-11-09 起；**+结构面克隆回归** `regression/schema_clone/schema_clone.py`：升级前 `all`（克隆生产表结构冻结基线+回放+冒烟）/升级后 `replay --baseline <基线> && smoke`，<gap-id>，2026-11-17 起；**+影子表回归**（C7 结果漂移型命中本栈查询路径时必跑：生产 DDL 克隆影子表至演练栈+探针喂养+新旧版双跑三级对账，流程正本 `references/paimon-upgrade-compat-checklist.md` §8，<gap-id>，2026-12-24 起；可执行 harness 实施归 data-infra）；**Fluss 升级必跑 Fluss 数据面灰度门** `regression/fluss/fluss_regression.py` 三连（pre 存量表快照/post 读不变性+表集漂移/canary 演练库写探针，gate fail-closed，<gap-id>，2026-11-15 起）；**+实载版本一手证据**：`docker exec flink-jobmanager sh -c "tr '\0' '\n' </proc/1/cmdline"` 与 taskmanager 同查，classpath 内目标组件 jar 须唯一在位——回归通过≠版本生效，2026-10-14 Paimon 2.1.0 切换 26 天未生效实证，<card-id> 勘误接线，2026-11-09 起） → 7. 回滚预案留存 → 8. **本文件四 profile 副本同步（arch/flink/infra/orchestrator，md5 必须一致）**——历史缺口实证：2026-10-01 Fluss 1.0.0/ZK/MySQL 升级仅同步 infra/orch，arch/flink 副本停在 09-24（Fluss 0.9.1-incubating 旧表），2026-10-08（<card-id>）补同步并固化本步

### 制品签名 key 登记（供升级时比对发布者是否变更）

| 项目 | CODE SIGNING KEY | 首次登记 |
|------|-----------------|---------|
| Apache Fluss | `Jark Wu <jark@apache.org>`，RSA `E2C45417BED5C104154F341085BACB5AEFAE3202`（KEYS：downloads.apache.org/fluss/KEYS） | 2026-10-03（1.0.0-src 实测 Good signature） |
| Apache Paimon | `Jingsong Lee <lzljs3620320@apache.org>`，RSA `CBA5C750775A96E5C882152E27F40881EEED6107`（KEYS：downloads.apache.org/paimon/KEYS；同 key 签 Maven Central jar） | 2026-10-03（2.0.0-src + paimon-flink-1.20 jar 实测 Good signature） |
| Apache Paimon | `Hongbo Xiao (CODE SIGNING KEY) <hope@apache.org>`，RSA `0D37668292766DD09D0418CA021A723DAC2D35AE`（KEYS：downloads.apache.org/paimon/KEYS；同 key 签 Maven Central jar；**2.1.0 起生效**） | 2026-10-14（2.1.0-src + paimon-flink-1.20/paimon-s3 jar 实测 Good signature，<card-id>；2.1.0 发布经理轮换 Hongbo Xiao，KEYS 追加式无删除异常，人工核对 evidence：sandbox/paimon21/artifacts/evidence/manual-keys-check.txt）；2026-12-03（2.1.1 双 jar 实测 Good signature，key 未变，<card-id>） |

## 证据锚点（官方一手）

- Fluss supported Flink versions: https://fluss.apache.org/docs/engine-flink/getting-started/
- Flink CDC 兼容表: https://nightlies.apache.org/flink/flink-cdc-docs-stable/docs/connectors/flink-sources/overview/
- Paimon download: https://paimon.apache.org/docs/2.0/project/download/
- Dinky docker tags: https://hub.docker.com/r/dinkydocker/dinky-standalone-server/tags
- MySQL/Redis tags: https://hub.docker.com/_/mysql/tags , https://hub.docker.com/_/redis/tags
