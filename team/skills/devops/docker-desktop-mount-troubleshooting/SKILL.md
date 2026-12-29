---
name: docker-desktop-mount-troubleshooting
description: Diagnose Docker Desktop mac bind-mount failures fast
metadata:
  hermes:
    unattended: ok
---

Docker Desktop on macOS 的 bind-mount/卷共享故障排查。触发：容器启动报 `error while creating mount source path '/host_mnt/...'`、`mkdir /host_mnt/...: file exists`、`mkdir /host_mnt/...: not a directory`、外置盘重新插拔或重挂载后容器起不来、「path is not shared from the host」。下游症状形态也要认：定时备份类告警（如 STALE_BACKUP「容器未运行」）反复出现而宿主机无明显异常时，先查容器与挂载再修备份链；自托管服务在宿主重启后报认证失败（401/登录失效）同理——依赖容器（postgres/redis）因 bind-mount 源失效没起来，先 `docker ps` 查容器面再怀疑凭证，别急着换 token 重注册。

## 第一步：先分流，再动手

报 `mkdir /host_mnt/...: file exists` 时**先看 VM 内部真实状态**再选择处置——两种模式修法完全不同，盲猜会烧掉多轮无效的 daemon 重启：

```bash
docker run --rm --privileged --pid=host alpine nsenter -t 1 -m -u -n -i sh -c \
  'ls -la /host_mnt/Volumes/; readlink /host_mnt/Volumes/<卷名>'
```

- **模式 A｜真实挂载但陈旧/损坏**：`/host_mnt/Volumes/<卷>` 存在且曾是真实挂载，仅内容失效或形态损坏（宿主卷重挂载后 virtiofs 共享缓存未刷新）。报 `not a directory` 且宿主机同路径排查全部正常（目录存在、权限正常、无 xattr、非挂载点）= VM 侧挂载状态损坏，同属本档——直接重启，勿再烧宿主机排查轮次 → 彻底重启 Docker Desktop **应用**：`osascript -e 'quit app "Docker"'` → `pkill -f "Docker Desktop"` → 确认主进程退净（`pgrep -x "Docker Desktop"`；残留 cli-plugins 子进程无害，不必追杀）→ `open -a 'Docker Desktop'` → 轮询 `docker info` 就绪。`open -a` 紧跟 quit 之后可能报 -600（LaunchServices 时序），等 10 秒原命令重试即可，勿因此升级手段。
- **模式 B｜占位符符号链接**：看到 `<卷> -> ../host-mount-point-outside-of-authorized-share` → 共享授权层拒绝了这块卷（macOS 对外置/可移除卷有独立于文件共享列表的授权，卷重挂载后可能失效）。**先走下节修复阶梯**；该层行为随 Docker 版本/卷类型漂移（本机一次 config 注册失败、一次同法成功），当次实测定论，不引用历史结论。

## 模式 B 修复阶梯（按序逐档实测）

1. **共享注册（已验证可行）**：退出 Docker Desktop（进程退净）→ `settings-store.json` 的 `filesharingDirectories` 加外置卷根 → 启动 → 对照测试 `docker run --rm -v /Volumes/<卷>/_t:/t alpine ls /t`。通过则全部容器 1-3 分钟自恢复；动前先记容器基线。此档曾一次失败一次成功——失败疑因未退出就改、启动时被覆盖回旧值，**退出顺序是成败关键变量**。**注册路径用具体卷路径（`/Volumes/<卷名>`）勿用笼统 `/Volumes`**——共享层对路径粒度敏感，笼统注册实测挂载测试持续报 `file exists`（VM 缓存脏假象），换具体路径一次通过；VM 状态脏时完整重启 Docker Desktop 重建后再测，勿据失败就直接降档。
2. 系统设置 → 隐私与安全性 → 文件与文件夹 → Docker Desktop → 开「可移除的卷」（已开则关掉重开）→ 重启 Docker。一轮 GUI 重开后仍失败就停手，勿烧轮次。
3. Troubleshoot → Reset to factory defaults（可保留镜像）→ 重建共享层。会重置 VM 与镜像外的配置，需重新拉起全部容器。
4. 迁移内置盘（见下节，最可靠、本机验证过）。

### 外置盘 bind 部署三坑（共享通过后仍会踩）

- **跨盘 symlink 不通**：家目录 symlink（如 `~/lab -> /Volumes/x`）不能让挂载落外置盘——共享层不跟随跨卷 symlink，daemon 直接报 mkdir 冲突；要注册真实外置路径。
- **先例先验挂载源**：引既有栈当「外置盘先例」前先看 Mounts（`docker inspect`）或读 compose——同名目录可能是真实内置目录（非 symlink），外置那份可能只是休眠镜像副本。
- **落位验证**：up 后 `du -sh volumes/*` 增长且内置盘 Docker.raw 不涨，才算数据真落外置盘。

## 数据迁内置盘（模式 B 的可靠出路）

外置卷授权被拒且 TCC/重置均无效时，迁到内置盘是唯一稳定的恢复路径。本机已用此法完整恢复 matrix-synapse 与整个 data-stack（含 Flink/MySQL/Fluus/MinIO/ZK），步骤可复用：

1. **整目录 `cp -a` 迁移**：`cp -a <ext_proj_dir> <internal_dir>`。compose 里凡 `./xxx` 相对卷路径的栈，**项目整目录迁移后所有相对卷自动跟随新位置，无需逐个改**——这是整目录迁移比零散拷卷高效的关键。
2. **只改绝对硬编码**：compose 中绝对路径卷写死新址（如 matrix 的 `./synapse-data` → `/Users/<u>/Documents/matrix-docker/synapse-data`）。`grep -cE '^\s+- /' docker-compose.yaml` 查证无遗漏的绝对卷。docs/scripts 里提到的旧路径不改也行（运行时只认 compose）。
3. **`.env` 一并带上**（含 DB 密码/密钥/桶名），容器才认原数据。
4. **重启**：`cd <internal_dir> && docker compose --env-file .env up -d`；未随依赖拉起的服务再 `up -d <svc>`。
5. **MySQL 跨文件系统坑**：原 datadir 建在外置 HFS+（大小写不敏感）卷，迁到内置 APFS 后首次启动可能报 `Different lower_case_table_names settings for server ('0') and data dictionary ('2')` 并以 abort 结束——datadir 记录了字典值 `2`（小写不敏感）而新实例默认 `0`。`SET GLOBAL lower_case_table_names` 是**只读变量**，运行时改不了。先 `docker restart <mysql>` 试（实测一次即自愈变 healthy）；若反复 abort，持久修法是给 mysql 服务启动参数加 `--lower-case-table-names=2` 匹配 datadir 记录值。
6. **验证**：全部 healthy + 源/副本文件数与字节对账（`find src -type f|wc -l` vs dst）+ 大小写碰撞检测（源树 `tr 'A-Z' 'a-z' | sort | uniq -d` 应为空，避免 HFS→APFS 隐藏重名）。
7. **留存同步归属**：内置盘成唯一权威源，外置原目录改只读；授权修复后如要回迁，反向 cp 并还原 compose。**回迁验证逐字节**：postgres 等单文件 DB 用 cmp/sha256 逐字节校验（文件数对账不够——差一字节起来即损坏）；回迁改挂载起容器后 Docker VM 对新挂载源的缓存可能仍脏（`file exists` 假报），完整重启 Docker Desktop 一次再验证。

挂载修复后 `docker compose up -d --force-recreate` 让容器重新解析挂载源路径。

## 隔离与验证

- **对照测试**：内置盘路径 `-v /tmp/x:/t alpine ls /t` 成功 + 同一命令换外置卷路径失败 → 故障面锁定在该卷的共享授权，不是 Docker 全局配置。
- **宿主侧佐证**：`grep VolumeApprove ~/Library/Containers/com.docker.docker/Data/log/host/com.docker.backend.log` 看共享层对该路径的审批是否被拒。
- **动数据前验完整性**：`docker logs` 尾部确认上次是 SIGTERM 正常落盘、DB 文件大小与 mtime 合理，再谈重建容器。
- **恢复后补验下游定时任务**：挂载坏期间被跳过的定时任务（备份/同步类）不会补跑——只看「容器已恢复」不算闭环，手动触发一次并核退出码（如 DB 备份脚本手动跑 rc=0、`pg_isready` 通过），下游告警链才真正恢复。**恢复终验以原故障操作复现消失为准**：彻底重启后 `docker info` 十秒级就绪、有重启策略的容器批量自起，但应用健康滞后于容器 Up（`health: starting` 需再等约 1 分钟）——先等 healthy 再复测原故障操作（如登录/检索恢复正常）才算收口，`docker ps` Up 不算。

## 红线

- 重启 daemon 前先查在跑容器的 RestartPolicy（`docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' <c>`）：`unless-stopped`/`always` 才会自动拉起；compose 栈容器记下 compose 文件路径，daemon 稳定后逐个 `docker compose up -d` 恢复，不要假设全部自愈。
- TCC.db 非交互会话读不了（sudo 需密码）——别试图程序化查/改 TCC，直接转用户 GUI。
- 改 `settings-store.json` 前必须先退出 Docker，否则启动时被覆盖回旧值。
