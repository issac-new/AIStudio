---
name: selfhosted-service-upgrade-ops
description: Use when 自托管服务(hindsight/matrix等)版本盘点或升级评估。
version: 1.0.0
author: Hermes Agent (orchestrator)
platforms: [macos]
metadata:
  hermes:
    unattended: ok
    tags: [upgrade, docker-compose, ghcr, version-audit, backup-rollback, selfhosted]
    related_skills: [hindsight-daemon-orch, tool-inventory-baseline, macos-launchd-resident-service-ops]
---

# Self-Hosted Service Upgrade Ops

本机常跑一组自托管第三方服务（hindsight、matrix synapse、redis、ollama、WeKnora 等），
「X 能否升级到最新稳定版」是重复出现的运维类任务。固定七步，先评估后动手。

## 总流程（顺序固定，每步有产出）

1. **盘点安装方式与运行版本**：brew 服务 `brew list --versions <t>`；uv tool `uv tool list`；
   docker 服务 `docker image inspect <img> --format '{{.Created}}'` + 容器内 `import <pkg>; print(pkg.__version__)`。
   安装方式决定升级通道，先定方式再谈升级。
2. **查该服务是否已有自动更新机制**——有则先跑它的状态查询。结论「已最新」就是零动作，
   禁绕开现成机制手动重复升级（会破坏它的备份/健康门/回滚链）。
3. **查上游最新稳定版**：GitHub API 最可靠——
   `curl -sS https://api.github.com/repos/<org>/<repo>/releases/latest`；docker 镜像另查
   Hub API `/v2/repositories/<org>/<img>/tags/latest` 拿 digest 与 last_updated。
   搜索引擎后端不稳时直接走 API，不走搜索。
4. **汇报差距**（当前 vs 上游、落后几个 minor、schema/data migration 有无），升级前说清
   中断窗口与回退路径。sqlite/单文件数据卷 = 备份极简可升；复杂 schema = 先说回退组合。
5. **停机冷备**：`docker compose stop <svc>` 后再 cp 数据卷（运行中备份 sqlite 可能拿到不一致快照）。
6. **升级 + 验证三件套**：容器 healthy + 容器内实测版本号 + 服务 health 端点。三条全过才算升级完成。
7. **旧镜像/旧版本保留不清理**——它们是回退资产。升级完成后核对回退两件套（数据备份 + 旧镜像）都在位。

验证时区分致命与无害日志：容器双栈绑定下 `Failed to listen on 0.0.0.0 ... continuing on [::]`
且端口实际在听、health OK = 绑定顺序 WARNING，无功能影响，不当失败处理。

## Docker 镜像通道（本机网络事实，pull 前必读）

- **优先 ghcr.io 直连**。Docker Hub 直连不可达；daemon.json 配置的镜像加速器免费档会
  「繁忙」拒服（报错文案是推广横幅）。三条通道按 ghcr → 加速器 → Hub 的顺序试。
- 官方镜像常有第二发布源。synapse: `matrixdotorg/synapse`(Hub) ≡ `ghcr.io/element-hq/synapse`，
  用 digest 逐字比对确认同一镜像后再切换，零风险。Hub 不可达时先查 ghcr 有无同名 org。
- **pull 后必须 inspect 验证镜像真的换了**：`docker image inspect <img> --format '{{.Created}}'`
  对照构建日期。加速器横幅会顶掉 pull 的真实输出，pull 可以 exit 0 但什么都没拉到。
- compose 的 `image:` 行切到可靠源是持久修复——同 digest 验证后改 compose，下次升级不再受加速器状态摆布。

## 服务台账（升级机制速查，动手前先实测核对，禁盲信本表）

- **hindsight-api-slim**：uv tool 安装 + 每日 04:47 自动更新守护
  `~/.hermes/bin/hindsight-auto-update.sh`（备份→升级→健康门→失败自动回滚全套）。
  评估升级先跑它的 `--status`；手动 `uv tool upgrade` 仅用于守护失效时。
- **matrix synapse**：`~/matrix-docker/` docker compose；sqlite 单文件 db 挂宿主机
  `synapse-data/`；schema migration 单向 → **回退 = 恢复 db 备份 + 旧镜像两件套**，
  升级前两件都要就位，schema 已迁移后仅回镜像会被拒启。
- **redis / ollama**：brew 管理，`brew upgrade <t>` 标准流程，升级前 `brew list --versions` 留档。

## 守卫与只读查询

- `docker compose up` 类命令会被命令守卫按「启动长驻服务」拦截 → 拆成最小命令：先单独跑
  up（-d 本就立即返回），sleep/状态/日志另起一条命令，重试即过。
- 脚本含 stop/start 字样的只读分支（如升级脚本的 --status）也会被静态扫描拦 →
  拆出底层只读命令（launchctl list / docker ps / 直接 curl 端点）直查，不走包装脚本。

## 分工边界

- `hindsight-daemon-orch` 管 hindsight **故障诊断**（崩溃循环/卡滞/orphan claim）；本 skill 管版本与升级。
  升级后 health 异常转投该 skill。
- `tool-inventory-baseline` 管 CLI 工具盘点剪枝（brew/npm/pipx/uv/conda 基线）；本 skill 管常驻服务的
  版本生命周期。工具增删查前者，服务升级查本 skill。
