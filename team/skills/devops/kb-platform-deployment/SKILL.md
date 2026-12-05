---
name: kb-platform-deployment
description: Use when 部署/评测自托管知识库RAG平台(WeKnora/RAGFlow)：POC实测与生产落地
tags: [docker, rag, weknora, ragflow, knowledge-base]
---

# 自托管知识库/RAG 平台部署与评测

触发：为 hermes/AIStudio 选型、POC 评测、部署或升级自托管知识库平台（WeKnora、RAGFlow 及同类容器化平台）。

单一事实源：POC 实测记录与部署资产（改造版 compose/.env/协议桥）保存在本机调研区，未随技能收纳；技能内数字是快照，以原实测记录为准。

## 铁律（always-on）

1. 版本锁官方最新稳定 tag（compose 内固定），不追 main/nightly。
2. 数据卷一律 bind mount 外置盘；内部盘只留镜像。
3. LLM 供给统一走 cc-switch：只说 chat/completions 的外部工具经 responses-bridge（:18085）转 Responses 协议，禁直连 vendor、禁把工具指向 8650 网关 chat 层的 hermes-agent 虚拟模型（SOUL 上下文污染回答）。嵌入供给用本机 Ollama（cc-switch 无 /v1/embeddings）。
4. 嵌入模型维度入库后不可换；换嵌入 = 重建全部索引。
5. 验收只认机械实测：内存=cgroup memory.peak、检索=盲测命中、问答=全链路带真实引用、导入完整性=本地唯一内容 hash 集 vs 库 `count(distinct file_hash)` 对账（上传成功计数会因判定 bug/瞬时限流/内容重复失真，两数相等才收口）；官方宣称的资源数字不作验收依据（实测可低一个数量级）。
6. 选型落锤前必须双平台同口径 POC；纸面对比只作初筛。

## 部署前置（每次）

- Docker Desktop File Sharing 含外置盘根（修复阶梯见 `docker-desktop-mount-troubleshooting`）；重启前记容器基线。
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

- **转正/升级当日登记组件台账**：平台部署转正或版本升级当天，同步登记/更新 `~/.hermes/shared/research/tech-components-ledger-20261027/tech-components-ledger.md` 对应行（版本锚+docker 容器清单）——曾有在役组件上线两周未入账的漏登判例。
- 定时增量同步与备份走 hermes cron `no_agent` wrapper（成功输出一行摘要、失败 rc≠0 触发告警）；launchctl 入口被网关 action-gate 拦，改通道后撤除原 plist 防双源重复触发。
- 导入/解析监控判据直查 postgres（条数与 distinct file_hash），禁用 API 惰性统计字段（chunk_count 可能恒 0，拿它判收敛会死等）。
- 历史轮次的迟到心跳/完成回执按时间线判旧态处置（已诊断过的旧失败不重复动作）；判据已失效的死等监控直接终止。

## 平台细节（读 references）

- WeKnora API 全套与踩坑（模型注册三要素/导入与 409 三分定性/检索问答/MCP/协议桥透传）→ `references/weknora-runbook.md`
