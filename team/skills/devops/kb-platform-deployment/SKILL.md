---
name: kb-platform-deployment
description: Use when 部署/评测/审计自托管知识库RAG平台(WeKnora/RAGFlow)：POC、落地、使用接线审计
tags: [docker, rag, weknora, ragflow, knowledge-base]
metadata:
  hermes:
    unattended: ok
---

# 自托管知识库/RAG 平台部署与评测

触发：为 hermes/AIStudio 选型、POC 评测、部署或升级自托管知识库平台（WeKnora、RAGFlow 及同类容器化平台）。

单一事实源：POC 实测记录 `/Volumes/YOURVOLUME/lab/kb-poc-20261113/POC-RESULT.md`；部署资产（改造版 compose/.env/协议桥）同目录 `weknora/`、`ragflow/`。技能内数字是快照，以该文件为准。

## 铁律（always-on）

1. 版本锁官方最新稳定 tag（compose 内固定），不追 main/nightly。
2. 数据卷一律 bind mount 外置盘；内部盘只留镜像。
3. LLM 供给统一走 cc-switch：只说 chat/completions 的外部工具经 responses-bridge（:18085）转 Responses 协议，禁直连 vendor、禁把工具指向 8650 网关 chat 层的 hermes-agent 虚拟模型（SOUL 上下文污染回答）。嵌入供给用本机 Ollama（cc-switch 无 /v1/embeddings）。
4. 嵌入模型维度入库后不可换；换嵌入 = 重建全部索引。
5. 验收只认机械实测：内存=cgroup memory.peak、检索=盲测命中、问答=全链路带真实引用、导入完整性=本地唯一内容 hash 集 vs 库 `count(distinct file_hash)` 对账（上传成功计数会因判定 bug/瞬时限流/内容重复失真，两数相等才收口）；官方宣称的资源数字不作验收依据（实测可低一个数量级）。
6. 选型落锤前必须双平台同口径 POC；纸面对比只作初筛。

## 部署前置（每次）

- Docker Desktop File Sharing 登记具体卷路径（如 `/Volumes/YOURVOLUME`）而非笼统 `/Volumes`——virtiofs 对共享路径粒度敏感，笼统路径出挂载失败与脏缓存幽灵错误（容器写入报 `file exists` 而宿主侧无此文件）；遇该怪病先完整重启 Docker Desktop 重建 VM 挂载状态，仍败换具体路径登记（修复阶梯见 `docker-desktop-mount-troubleshooting`）；重启前记容器基线。
- 起栈前查端口占用（本机 8080 被占 → 用 18080/18000 段）。
- compose 并行 pull 对带 build 段的服务会死锁：`docker pull` 串行逐个拉完，再 `up -d`。
- 主服务挂载的文件（config.yaml / service_conf.yaml.template / entrypoint.sh）必须先落盘再 up——挂载源不存在时 Docker 建同名目录，启动报类型冲突。
- 容器连宿主服务（Ollama/桥）用 host.docker.internal 前，先查平台 SSRF 白名单开关（WeKnora v0.9.0 需 SSRF_WHITELIST_EXTRA 且 recreate app）。

## POC 测量口径（双平台同口径）

- 内存：`docker exec <c> cat /sys/fs/cgroup/memory.peak` 逐容器取和 = 生命周期峰值；另记闲置回落值。
- 磁盘：外置盘 `du -sh volumes/*`；内部盘 `docker system df`（镜像增量）。
- 语料固定一组混合样本（md + pdf + 长文）；检索盲测三类：字面命中 / 中文语义换词 / PDF 内容；问答验收 = 答案带真实引用锚点。
- 大文件（>10MB）导入单独测一批——部分平台有导入内存放大问题。

## 生产运营（导入后日常）

- **登录 401 先查栈再动凭证（2026-12-27 实证）**：401 有两种成因——凭证真失效，或依赖栈宕机（宿主重启后 postgres 容器没起来 / 外置卷挂载失效，认证查库即 401）。判别顺序：`docker ps` 查 postgres 容器 → 容器日志找 `lookup postgres: no such host` → docker exec 探 `/host_mnt/Volumes/<盘>` 可见性；宿主宕机时修容器/挂载（外置卷 case 见 docker-desktop-mount-troubleshooting），勿先动 kb-config.json 凭证。昨晚同步 manifest 的时间戳是「凭证昨天还好」的证据。

- **转正/升级当日登记组件台账**：平台部署转正或版本升级当天，同步登记/更新 `~/.hermes/shared/research/tech-components-ledger-20261027/tech-components-ledger.md` 对应行（版本锚+docker 容器清单）——在役依赖漏登是 2026-11-17 勘误 #12 实证缺陷（WeKnora 上线两周未入账）。
- 定时增量同步与备份走 hermes cron `no_agent` wrapper（成功输出一行摘要、失败 rc≠0 触发告警）；launchctl 入口被网关 action-gate 拦，改通道后撤除原 plist 防双源重复触发。同步任务要三验齐核：cron 任务在册 + executions 有执行记录 + 导入 manifest mtime 新鲜——manifest 在更新但三处调度器都查无触发器，等于手动散跑在漂移，先收编进 loop。
- 空间风险判位以实测为准：数据卷/解析临时目录的真实路径先 `docker inspect` mounts、`du volumes/` 实测再判——部署教条（卷应在哪块盘）与实际 bind mount 会漂移，按「应该在的盘」推断满盘风险会误伤（实测 WeKnora 数据卷落内置盘而非外置盘，外置盘满不影响解析写入）。**卷迁移后源盘旧目录不会自删**：compose 配置改了不代表数据已搬走——对每个带数据卷的服务（app 与 postgres 都要）`docker inspect <容器> --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\n"}}{{end}}'` 确认活挂载指向新路径，再删源盘旧卷目录（残留常是源盘上最大的可回收块，实测清 5.8G 旧卷残留给内置盘水位 +6Gi）；删后 `docker ps` 复核容器健康，别把 config 类小挂载误判为数据卷。
- 导入/解析监控判据直查 postgres（条数与 distinct file_hash），禁用 API 惰性统计字段（chunk_count 可能恒 0，拿它判收敛会死等）。
- 使用与接线审计（回答「库有没有人用/书在不在库/同步归谁跑」）→ `references/usage-wiring-audit.md`：server 侧计搜索用量的两个死路、client 侧正路与三处调度器核对。
- **多库分层（共享/域/私人）**：research-prod=全 fleet 共享；域库=单团队方法论/教材（禁个人信息）；私人库=按注册表逐库隔离。**入库判据=内容性质非来源**：不含任何个人隐私的教辅/教材/公共资料一律归共享或域库（全体团队受益），不因来源是私人渠道（私人网盘/个人购买）而单方面降级到私人库——私人库只收个人档案与观察记录类；版权谨慎不是降级理由（内部备课非对外分发），降级前过用户裁决。fleet 接线=批量给各 profile SOUL 命令手册节注入 kb-search 用法行（python 全文读改写 + grep 计数验收，跳过已有行的 profile）。建库嵌入绑定与多库同步参数 → `references/weknora-runbook.md` 建库与多库运营节。
- 历史轮次的迟到心跳/完成回执按时间线判旧态处置（已诊断过的旧失败不重复动作）；判据已失效的死等监控直接终止。

## 平台细节（读 references）

- WeKnora API 全套与踩坑（模型注册三要素/导入与 409 三分定性、failed 清理与批量入库节奏/检索问答/MCP/协议桥透传）→ `references/weknora-runbook.md`
- RAGFlow v1.0.0 架构事实与改造要点 → `references/ragflow-notes.md`
