# WeKnora API Runbook（生产接入与导入运营）

端点与请求形状以**运行版实测**为准：容器运行版的路由可能落后本地源码树（源码里存在的端点运行版可能 404）。定案顺序：先对运行版探测，再读源码路由表兜底；源码定案的请求形状也要经一次运行版实测才写进脚本。

## 认证与配置

- 注册 `POST /api/v1/auth/register` {email,password} → tenant id；登录 `POST /api/v1/auth/login` → `data.token`。
- 凭据落共享持久层配置文件（endpoint/email/password/kb_id），不入 git。

## 模型注册（CreateModelRequest 真实形状）

- 只认 `name/display_name/type/source/description/parameters`；payload 顶层的 `url`/`model` 字段被**静默忽略**——不报错但功能坏死，是嵌入 404 的头号根因。
- 嵌入模型注册三要素（错任一 → 嵌入 404）：
  1. `name` = Ollama 真实模型名（name 直接当调用名，自拟别名不解析）
  2. `base_url` 带 `/v1` 后缀（平台按 OpenAI 接口拼路径）
  3. `interface_type: "openai"`
- 排障手法：拿同平台已跑通的租户（POC 租户）模型记录逐字段 diff，比逐条猜字段快。
- KB 绑定嵌入模型后 UI 禁止换绑（产品保护）。最小改动路径：DB 直改已绑定那条模型记录的 name/base_url（不动绑定关系），重启 app 清缓存，再触发重解析。嵌入维度未变则无需重建索引。

## 文件导入

- 端点：`POST /api/v1/knowledge-bases/{id}/knowledge/file`，multipart 字段名 `file`，单文件一次。
- filename 用相对路径 slug（`dir/sub/name.md` → `dir--sub--name.md`）：服务端按裸文件名判冲突，目录树内同名文件会互相顶掉。
- 409 三分定性，禁单一归因：
  - **单发测试一发定类**：手工单发同一文件。200 = 瞬态拒绝（解析队列满员/限流窗口；特征：连发全拒、单发能进、按目录聚集、间歇恢复）→ 节流收割循环：每发 sleep 0.3-0.5s，按「缺失集重算 → 批量传 → 等解析消化」多轮直到缺失清零。
  - 单发仍 409 = 真重复：判重键 = FileName+Size+FileHash 三元组，目录间内容拷贝必然拒，放弃不重试。
- 上传成功 ≠ 解析成功：解析走异步队列，大 PDF 分钟级。运行版可能无 API 级批量 reparse 入口；补解析靠重传同文件。
- 导入完整性终验：本地唯一内容 hash 集（md5、按扩展名过滤、跳 .git）vs 库 `count(distinct file_hash)`，两数相等才收口——上传成功计数不可作终验。

## 检索与问答

- 检索：`POST /api/v1/knowledge-bases/{id}/search`，字段名 `query_text`（不是 query/question）。健康库 top1 分数区分度好（0.5-0.8 段为有效命中）。
- 问答：`POST /api/v1/knowledge-chat/{session_id}`，响应是 SSE 流（逐事件拼接 answer）。引用锚点内联在答案里（slug 文件名 + 真实 chunk_id）；答案纠正原文矛盾是正常行为，非幻觉。

## MCP 接入

- MCP endpoint 经 API 创建（绑 KB），工具集约 9 个（search/grep/ask/wiki 等）。
- 详情接口里 token 只显前缀 hint——要全量 token 需重建端点。token 落持久层再交接入方。

## 协议桥（chat/completions → Responses）

- 平台 agent 引擎 = 标准 OpenAI tools 语义（assistant.tool_calls + role:"tool" 消息 + parallel_tool_calls）；桥双向透传即支持 agent 模式（tools 非流式 → finish_reason:tool_calls；流式 → tool_calls delta 逐条）。
- **reasoning 模型烧穿配额坑**：max_output_tokens 可全部烧在 reasoning 项，正文 0 字，响应 `status:incomplete / reason:max_output_tokens`。指纹：含长引用块的大 prompt 稳定 0 字而小请求正常（与规模无关，与 reasoning 配额有关）。修复：桥对上游提额（≥16384）或显式降 reasoning effort。
- 桥内置请求体转储开关，抓真身请求离线分析；平台发的 model 名是租户注册名（≠手工测试用的上游名），属正常路由勿误判。

## 运营监控

- 真实产出以 postgres 直查为准：`select count(*), count(distinct file_hash) from knowledges k join knowledge_bases kb on k.knowledge_base_id=kb.id where kb.name='<KB>'`。API 的 chunk_count 是惰性统计字段，可能恒 0——拿它当监控判据会死等。
- 后台监控纪律：判据失效的死等循环直接终止；历史轮次的迟到心跳/完成回执按时间线判旧态，不重复动作。
- 定时增量同步与备份：hermes cron `no_agent` wrapper（成功一行摘要、失败 rc≠0 告警）；launchctl 入口被网关拦，plist 撤除防双源。
