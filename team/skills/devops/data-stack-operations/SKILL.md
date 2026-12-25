---
name: data-stack-operations
description: "Use for data 栈(Flink/Paimon/Fluss/MinIO)运维与排障。"
version: 1.5.0
metadata:
  hermes:
    tags: [data, docker, flink, paimon, fluss, minio, ops]
    related_skills: [scale-adaptive-routing, hermes-docker-sandbox]
---

# data-stack-operations — 实时数仓 Docker 栈运维

> 栈上线 2026-09-04（data 团队配套运行栈）。部署根 `/Volumes/YOURVOLUME/lab/data-stack/`，
> 10 常驻服务 + 一次性 minio-init。配套文档：`~/.hermes/profiles/data-infra/references/version-lock.md`
>（单一事实源；**×4 profile 副本** data-infra/orchestrator/data-arch/data-flink——改后必须 cp 同步其余三份并 md5 对齐，否则升级验收出现双事实源漂移）、设计文档 `research/hermes-complete-design-doc.md` §4.2.10。

## 触发条件 / When to Use

- data 栈容器排障、增删服务、版本升级、备份恢复
- Paimon/Fluss/Flink on MinIO(S3) 读写调试
- 为 data 板 worker（data-arch/flink/infra）写任务卡时核对版本与红线

## 版本锁定（2026-09-04，官方一手证据，改版先查 version-lock.md）

Flink **1.20.6**（2026-12-23 升级，镜像 tag `1.20.6-java17`；2.x 上限的唯一硬卡=Dinky（官方已拒绝适配，见 Dinky 要点）——Fluss/SR/CDC connector 与 Paimon 均有官方 2.x 兼容变体）/ Fluss **1.0.0**（仍配 ZK）/
Flink **1.20.5**-scala_2.12（上限被 Fluss connector 锁死，2.x 是备选路线）/ Fluss **1.0.0**（仍配 ZK）/
CDC **3.7.0-1.20**（SQL-only 形态，2026-10-14 升级；pipeline connector jar 禁装主栈，见坑 8/9 与 CDC 升级节）/
Paimon **2.1.1**（2.1.0 于 2026-10-14 生产切换，见下节）/ Dinky **1.2.5-flink1.20（2026-12-24 用户裁决下线，<card-id>：容器停删+compose 服务块移除，元数据 MySQL dinky 库+bind 挂载全保留，重启= .bak-<card-id> 还原+up -d dinky）** / MySQL **8.4.13.1** / Redis **8.10.5** / ZK **3.9.7** /
Paimon **2.1.0**（2026-10-14 生产切换，见下节）/ Dinky **1.2.5-flink1.20** / MySQL **8.4** LTS / Redis **8.10** / ZK **3.9.5** /
RustFS **1.0.7**（S3 对象存储，原 MinIO RELEASE.2025-09-07 已替换）/ SR allin1 **4.1.8**（POC 位）+ connector **1.2.17_flink-1.20** /
Doris **4.2.0**（已部署**不常驻=用户裁决**：POC 验收后保持关闭——fe/be 容器清、数据卷保留、sysctl setter 停用 restart=no；再启顺序=runbook §1：`docker start doris42-sysctl` → 让窗 `stop starrocks-poc` → `--profile doris42 up -d`。runbook 在栈仓 `references/doris42-runbook.md`）。
2026-12-23 三波全链升级（波1 MySQL/Redis/SR connector、波2 ZK/RustFS、波3 Flink/SR）灰度门全绿；
升级执行纪律（GA 判据→签名核验→引擎兼容→回滚预案→灰度门回归）照 version-lock 升级流程，逐波独立抽验收口。

**Paimon 2.0.0 → 2.1.0（2026-10-14 切换完成，判定 ADOPT）**：四阶段评估流水线全过
（GA 判据 / 制品三路校验 / 兼容矩阵 / 回滚预案 + 沙盒三表回归零失败、checkpoint 跨版本恢复 3 形态 PASS）。
判定全文：`~/hermes-docker-sandbox/workspace/<nightly-loop-repo>/gap_workspaces/<gap-id>-paimon21-upgrade/VERDICT.md`。
- Paimon 2.1 官方支持 Flink 1.16-1.20 / 2.0-2.2，本栈 1.20.5 匹配
- 回滚基线：`backups/config-pre-paimon21-20261014/` + `rustfs-data-pre-paimon21-20261014.tar.gz`（635MB）
- 遗留复验（VERDICT 风险表 #1-#3）：Fluss 1.0.0 lake 路径读 2.1 表对账（medium）、SR/Doris POC 只读复测、能力项冒烟（low）
- 签名 key 轮换（Jingsong Lee → Hongbo Xiao）判发布经理正常轮换非供应链异常，已登记 version-lock 签名 key 表

**CDC 3.6.0 → 3.7.0（2026-10-14 切换完成，SQL-only 形态）**：沙盒全量回归零失败（三表 checksum 一致）后用户裁决落地主栈；
pipeline sink 路径因 connector 内嵌 Paimon SDK 2.0.0 与栈内 2.1.0 双份类冲突（ClassCastException 实证）维持 WAIT，
物理隔离=pipeline connector jar 禁装主栈，解除条件在判定文。
判定全文：`/Volumes/YOURVOLUME/lab/data-stack/references/upgrade-eval/VERDICT-cdc37-202610.md`。
回滚锚：`jars/flink-sql-connector-mysql-cdc-3.6.0-1.20.jar.bak-*` + restart jobmanager/taskmanager

## 存储层：S3 对象存储（现 RustFS 1.0.0，容器 rustfs-sb；三桶不变）

| 桶 | 写方 | 内容 |
|---|---|---|
| paimon-warehouse | Paimon catalog | parquet/manifest/snapshot |
| fluss-remote | Fluss（镜像自带 fluss-fs-s3 插件） | kv snapshot + remote log segment |
| flink-checkpoints | Flink（flink-s3-fs-hadoop） | checkpoint/savepoint |

- **现状：存储层已切换 RustFS 1.0.0**（容器 rustfs-sb；PoC GO 后落地。S3 协议一致、静态 AK/SK 直连、STS 门槛消除；
  RustFS 侧必须 named volume，macOS bind-mount 会 FATAL）。PoC 报告：/Volumes/YOURVOLUME/lab/data-stack/references/rustfs-poc-report.md
- 对象存储根凭证在 `.env`，**不是**默认值——SQL 里硬编码默认凭证会报 `S3Exception: Forbidden 403`。
  验证凭证（命令为 MinIO 时代形态，RustFS 换容器名与变量名同构执行）：
  `docker exec minio sh -c 'mc alias set t http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" && mc ls t/<bucket>'`
- 旧本地卷 `volumes/flink/warehouse/`（file:// warehouse 冒烟残留）保留作对照，新数据全走 MinIO。

## 坑清单（每条都实测踩过）

1. **flink-s3-fs-hadoop 必须放 `plugins/s3/` 目录**（plugin 机制），放 lib/ 会类冲突
2. **kv.snapshot.interval=0s 会禁用 KV 快照**——快照不上 S3 的首查项；remote log tiering 是集群级自动
   （`remote.log.task-interval-duration` 默认 1min，只搬已滚动 segment；默认 segment.bytes=1GB 测试量不滚动）
3. **jar 手动 docker cp 进 lib，容器重建即丢**——已根治：`scripts/flink-entrypoint.sh` wrapper
   启动时把 `./jars/*.jar` 拷入 lib 再 `exec /docker-entrypoint.sh "$@"`（flink 镜像没有
   `/opt/flink/bin/entrypoint.sh`，写成它=exit 127 重启循环）
4. **sql-client heredoc 引号地狱**：`docker exec bash -c "...'type'...'"` 双层转义必坏 SQL。
   正确姿势：宿主机写 .sql 文件 → `docker cp` 进容器 → `sql-client.sh -f` 执行
5. **读批表必须** `SET execution.runtime-mode = batch;`，否则流式挂起；`-f` 文件模式还必须
   `SET sql-client.execution.result-mode = TABLEAU;`（non-interactive 硬性要求）
6. **无 catalog 的 INSERT 直接失败**：sql-client 每次启动是全新会话，先 `CREATE CATALOG ... WITH(...)`
   再操作表；表名以 `mc ls` 实测为准（曾把 smk.s3_t 记成 smoke.smoke_t）
7. Fluss healthcheck：容器 sh 无 /dev/tcp，须 `CMD bash -c` 且探测容器 IP 而非 localhost；
   MySQL bind-mount 须显式 `--lower-case-table-names=2`
8. **entrypoint 的 cp 是覆盖式、不清多余文件——升级换 jar 必须同步从 `jars/` 移除旧版**：
   只添新版不删旧版，lib/ 里新旧并存，类路径按文件名排序旧版抢先加载，升级静默失效。
   **2026-11-09 根治（<card-id>）**：wrapper 已改「lib-extra 唯一事实源」自愈——启动时删 lib 内
   lib-extra 没有的白名单前缀生态 jar；lib-extra 同制品多版本会打 WARNING。
   **查活目录不是查镜像副本**：活栈在 `/Users/YOURNAME/lab/data-stack`（compose label 实证），
   `/Volumes/YOURVOLUME/lab/data-stack` 是同步副本且疑似不带 --delete——两处 jars/ 都要查，以容器 label 指向的为准。
   **查活目录不是查镜像副本**：活栈目录以容器 compose label 的指向为准（本机可能另有同步副本）；
   两处 jars/ 都要查，避免旧版 jar 残留在非活目录里。
   **实际加载版本一手证据**：`docker exec flink-jobmanager sh -c "tr '\0' '\n' < /proc/1/cmdline" | grep paimon`
   看运行中 JVM classpath 实序（首个命中即加载）；`ls lib` 只证存在不证加载。
   升级验收必须加查 lib 唯一版本 + cmdline 实序；灰度门 env_warnings 已内置 lib 多版本检测
9. **connector fat jar 可能内嵌栈内已有库的第二份副本——部署前先 `unzip -l <jar> | grep -i <库名>` 查内嵌清单**：
   与 lib/ 现存版本双份共存，运行时 ClassCastException（实例：CDC pipeline connector 内嵌 Paimon SDK 2.0.0 vs 栈内 2.1.0）。
   物理隔离=不部署该 jar；上游对齐栈内版本前不引入
10. **Paimon 表引用必须三段名 paimon.db.table（或先 USE db）——2026-11-09 灰度门实测**：
    两段名 db.table 按 catalog.schema 解析直接 Object not found；反引号把 db.table 整体包裹会被当成
    单个标识符同样报错——纯标识符不包裹，或每段独立包裹 `db`.`table`
11. **lib 清理类逻辑的白名单前缀必须对 dist lib 全集做零误伤测试——2026-11-09 实证**：
    `flink:1.20.5` 发行版 lib 自带 `flink-connector-files-1.20.5.jar`，宽前缀 `flink-connector-*` 会把它当
    生态 jar 误删 → PK 表写路径 `NoClassDefFoundError: BulkFormat$RecordIterator`（灰度门 canary 拦出）。
    白名单用精确前缀（如 `flink-connector-starrocks-*`）；改前拿
    `docker run --rm --entrypoint sh flink:$VER -c 'ls /opt/flink/lib'` 全集做假目录离线测试
12. **docker logs（local 驱动）会静默丢容器 stdout——排障以容器内日志为准**：2026-11-09 实测
    JM/TM 的 docker logs 自 11-07 起不再收纳新输出（重启横幅/wrapper echo 全缺席），
    但容器内 `/opt/flink/log/*.log` 正常——查启动与运行证据用容器内日志，勿信 docker logs 为最新
13. **Fluss 磁盘写锁双阈值+迟滞（2026-11-15 <card-id> 实证）**：真实键名 `server.data-disk.write-limit-ratio`
    （默认 0.85）/`server.data-disk.write-recover-ratio`（默认 0.80，**解锁线**；出自 fluss-server-1.0.0.jar
    ConfigOptions 实证，非想当然的 disk.*.lock.threshold）；tablet 数据盘 bind-mount 宿主 Data 卷→被宿主
    整机水位绑架（宿主 85-97% 波动带，Fluss 自身仅 52K）。**写锁的连带症状=读挂**：锁定期 tablet 心跳
    持续上报副本 failed→coordinator 选主成功即转 offline、60s 循环、bucketEpoch 暴涨→LeaderNotAvailable
    （而 SHOW/DDL 等 coordinator 元数据操作正常，易误判栈健康）。本栈已校准 0.95/0.93（version-lock
    Fluss 行留档）。FLUSS_PROPERTIES 环境变量变更必须 **recreate** 容器——restart 不重读 env，且
    server.yaml 每次重启追加一次属性（重启≠重建）
14. **悬空远端引用=单表永久 LeaderNotAvailable（同上卡）**：become-leader 时 RemoteLogManager 要读
    ZK `/fluss/tabletservers/tables/<id>/buckets/<n>/remote_logs` 指向的 manifest，对象 404→
    `Error make replica … to leader` 循环，仅该表死、他表健康；健康表对照=无 remote_logs 节点。
    排查顺序：tablet 日志 'Error make replica' 异常栈→ZK remote_logs→桶内对象（boto3 path-style 直连
    localhost:9000）。历史根因=09-30 MinIO→RustFS 迁移未带走 log/ 前缀对象（三桶 E2E 复验拦不出
    前缀级丢失——**迁移验收必须加对象数 parity 对账**）；minio 冷归档对象是 xl.meta 内联格式（MinIO XL），
    非裸字节，救数据需专用解码
15. **terminal 持久 shell 环境污染 compose 变量（2026-12-23 波2 <card-id> 实测）**：terminal 工具的
    env 在调用间持久——一旦哪轮 `set -a; source .env`，旧版本号就驻留 shell env，而 shell env 优先级
    **高于** compose `--env-file`，此后 `docker compose up` 全部解析成旧 tag：recreate「成功」但镜像
    仍旧版（`docker compose config | grep image:` 与 .env 对不上即中招）。根治=每次 compose 调用前
    逐行 unset .env 全部键（while read 循环）；version-lock 副本同步等 any `source` 后同理
16. **镜像拉取三验（2026-12-23 实测）**：①拉取成功必须 `docker image inspect <name>:<tag>` 实体核验——
    `docker images` 列表可能只是幽灵索引（content store 无实体，daemon 报 No such image），重拉即愈；
    ②daocloud 直拉后 digest 与 Hub registry API `docker-content-digest` 逐字节对照（token+Accept
    manifest list 头）才算完整性门过；③`docker tag` retag 的镜像无 RepoDigest，compose 对它判
    missing 坚持走 registry pull（mirror 慢失败时卡死 recreate）——`up -d --pull never` 强制用本地
17. **大镜像拉取前按 Fluss 解锁线预算磁盘余量，不是按锁线**：栈数据盘 bind-mount 宿主 Data 卷
    （坑 13），多 GB 镜像（Doris BE 11GB 级）一轮拉取就能把盘从安全区推过 0.95 锁线→写锁复发、
    事故重演。拉取/部署前 `df -g /System/Volumes/Data` 算账：拉完仍须低于 0.93 解锁线水位；
    清理/回收的验收不看宿主 df 单点，看 tablet 日志 DiskUsageMonitor 的 `resuming writes` 行
    （锁态是集群事实，df 只是输入；容器内时间为 UTC，与宿主 CST 差 8h，对时间线先换算）
18. **`docker system df` 的 reclaimable≈0 是假阴性——镜像全 tagged ≠ 无可回收**：升级换代留下的
    旧版本 tag 与镜像源重复 tag（daocloud 别名）各自占空间但都被计入 "in use" 口径。升级收官
    动作=`docker image prune -a -f`（只删无容器引用的镜像，运行栈零影响、卷不动），单轮可回收
    十 GB 级。旧版本镜像属可重拉资产：删前确认 version-lock 已留 RepoDigest（回滚=重拉，非本地复活）
19. **重服务部署先做 VM 内存预算合计；验收过≠共存可行**：`docker info` 看 VM Total Memory，
    新服务 + 现栈 + 旁挂生产服务（WeKnora 等）逐容器 `docker stats --no-stream` 求和；超容量的
    部署会在验收窗内随机 OOM 杀别的容器（含旁挂生产服务，殃及面出栈）。正确序列：
    验收跑通→**停服保留容器与卷**→「常驻与谁共存」（VM 扩容/错峰/迁移旁挂）另开裁决。
    两个 Docker Desktop 结构性事实随部署留痕：vm.max_map_count 持久化=privileged sysctl setter
    常驻小容器（60s 循环重申+daemon 重启自愈，VM sysctl 重启即重置）；BE 启动脚本的 swap 检查
    在 LinuxVM 结构性不可过（VM 自带 swap）→ `SKIP_CHECK_ULIMIT=true` + 书面风险确认
    （max_map_count 由 setter 守护、nofile 起来后单独补验）

## 镜像拉取通道

1. **官方源 `docker pull --platform linux/arm64` 强制**（绕过代理缓存的 amd64 层；
   Dinky arm64 RepoDigest sha256:41f2a0592d92…）
2. aityp 华为云 SWR（`swr.cn-north-4.myhuaweicloud.com/ddn-k8s/docker.io/...`）仅同步 **amd64** 层，
   只当应急；xuanyuan/daocloud 免费节点**慢失败**（爬几分钟后报「繁忙」）——不原路重试，直接换通道
3. 拉前先 `docker images` 查本地（Dinky 曾冗余拉取两次，各烧十几分钟）
4. compose pull 后比对运行容器镜像 ID 与本地镜像 ID 判断是否真有更新

## Dinky 要点

- 宿主 **8889**→容器 8888（宿主 8888 被用户进程占用，勿动）
- 镜像不带 MySQL JDBC：`mysql-connector-j-8.4.0.jar` 挂 `/opt/dinky/lib/`
- seed 密码哈希不可逆 → DB 重置 `md5('admin')`，建议 UI 改密；token 走 `dinky-token` 响应头
- 集群注册/数据源配置留 UI 两步操作（REST save 端点逆向 2 次失败即止损，UI 仅 1 分钟）
- **Flink 2.x 卡点实况（2026-12-23 GitHub 一手源）**：官方对 2.x 适配 feature 请求关单为
  `not_planned`——issue 原文确认 dinky-flink 模块仅 1.14~1.20、适配需新增 dinky-flink-2.0
  模块但官方不做；1.3.0 release 追踪清单无 flink2 项，master 近月无相关 commit/分支。
  项目本体仍在维护（安全修复 commit 活跃）但发版慢（v1.2.5 后一年余无 release）。
  License=Apache-2.0，fork 自适配无法律障碍（周到月级工程+长期自维护负担）。
  解法三选：fork 自适配 / 去 Dinky 化双轨（Dinky 锁 1.20 存量 + Flink 2.x 集群走
  SQL Gateway 等不经 Dinky）/ 维持 1.20 线——属用户战略决策项，未经评估不擅动
- SR connector 官方另有 `flink-connector-starrocks-2.x` 独立制品线（Flink 2.0-2.3，
  官方 README 支持矩阵）——生态组件的 2.x 支持以官方 README/maven/Docker Hub tags
  三源实证，不凭 connector 版本串后缀（`_flink-1.20`）断言无 2.x 变体

## references

- `references/flink-agents-integration.md` — Flink Agents（流式 AI Agent 子项目）状态与集成路径（0.4.0 preview=官方明示的 1.0 前最后一步；有 flink-1.20 发行版与本栈兼容、不受 Dinky 卡死影响；1.0 GA 前不入生产，GA 后走四门评估）
- `references/minio-s3-validation.md` — MinIO 存储层改造记录与端到端验证命令
- `/Volumes/YOURVOLUME/lab/data-stack/regression/gray/` — Paimon 升级小表灰度回归门（<gap-id>）：
  `pre`/`post`/`canary`/`gate` 四步，Paimon 升级窗口必跑（version-lock 升级流程第 6 步正本）；
  同目录 `../` 为合成回放 harness（<gap-id>），两套互补
