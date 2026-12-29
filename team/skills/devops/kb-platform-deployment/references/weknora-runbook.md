# WeKnora API Runbook（生产接入与导入运营）

端点与请求形状以**运行版实测**为准：容器运行版的路由可能落后本地源码树（源码里存在的端点运行版可能 404）。定案顺序：先对运行版探测，再读源码路由表兜底；源码定案的请求形状也要经一次运行版实测才写进脚本。

## 认证与配置

- 注册 `POST /api/v1/auth/register` {email,password} → tenant id；登录 `POST /api/v1/auth/login` → `data.token`。
- 凭据落共享持久层配置文件（endpoint/email/password/kb_id），不入 git。
- **401 先分流依赖面再怀疑凭证**：注册/公开端点存活而登录或检索 401 = 后端依赖（postgres/redis）不可用，先 `docker ps` 查容器面（宿主重启后半瘫常因 bind-mount 丢失，见 `docker-desktop-mount-troubleshooting`），依赖恢复后原凭证即可用；禁在依赖未恢复时反复换凭证/重注册——只造新租户噪声。

## 模型注册（CreateModelRequest 真实形状）

- 只认 `name/display_name/type/source/description/parameters`；payload 顶层的 `url`/`model` 字段被**静默忽略**——不报错但功能坏死，是嵌入 404 的头号根因。
- 嵌入模型注册三要素（错任一 → 嵌入 404）：
  1. `name` = Ollama 真实模型名（name 直接当调用名，自拟别名不解析）
  2. `base_url` 带 `/v1` 后缀（平台按 OpenAI 接口拼路径）
  3. `interface_type: "openai"`
- 排障手法：拿同平台已跑通的租户（POC 租户）模型记录逐字段 diff，比逐条猜字段快。
- KB 绑定嵌入模型后 UI 禁止换绑（产品保护）。最小改动路径：DB 直改已绑定那条模型记录的 name/base_url（不动绑定关系），重启 app 清缓存，再触发重解析。嵌入维度未变则无需重建索引。

## 建库与多库运营（嵌入绑定 + 多库同步）

- **建库必须带 `embedding_model_id`**：body 形如 `{"name":..., "embedding_model_id":"<现役id>", "language":"Chinese", "permission":"private"}`——裸建库（无该字段）之后所有文件解析必败，knowledge 级报 "model ID cannot be empty"。
- **建库前核配置里的嵌入 id 是现役的**：脚本常量/kb-config 里的 model_id 可能指向早已删除的模型。先查模型注册表与 Ollama 拿 active id 再建库；症状链「解析全败 + model not found」= 配置陈旧，不是平台故障。
- **事后补绑是死路**：PUT 改 KB 绑定改不动已上传 knowledge 的模型（knowledge 在上传时从建库配置一次性继承），触发重解析也锁死。确定性路径 = 修好配置 → 删库 → 按正确参数重建 → 清该库 manifest → 重新导入。别在 PUT/重解析循环上烧时间。
- **多库增量同步**：kb-import.py `--dir <path>`（指定目录，逗号分隔多个）`--kb <id>`（指定库）`--exclude <regex>`（对**绝对路径**做正则匹配，非 glob）；manifest 按库分文件（`~/.hermes/shared/manifest-<kb8>.json`），多库互不污染、单库可独立重灌。裸 `--sync` 仍走主 manifest。
- **重建库后必核 `kb_id` 引用面**：删库重建会生成新 UUID，`_kb-meta.json`、SOUL 检索命令与 cron 参数若仍指旧 ID，同步与检索会静默失联。以 postgres `knowledge_bases` 现役 ID 为准全链替换并实测一次检索。
- **`--sync` 只增不删，移除文件须显式调删除 API**：本地把文件移出同步目录不会从 WeKnora 删除。清理误传/越界文件必须两步：①调 `DELETE /api/v1/knowledge/{knowledge_id}`（单数 `knowledge`；复数 `/knowledges/{id}` 返回 404）提交异步删除；②从 `manifest-<kb8>.json` 移除该文件的绝对路径键。删除异步执行（`parse_status='deleting'`），以 postgres 中该行消失为终验。

## 文件导入

- 端点：`POST /api/v1/knowledge-bases/{id}/knowledge/file`，multipart 字段名 `file`，单文件一次。
- filename 用相对路径 slug（`dir/sub/name.md` → `dir--sub--name.md`）：服务端按裸文件名判冲突，目录树内同名文件会互相顶掉。**本地批量产 md 时文件名就先含版本/来源层**（如「初中-化学-人教版-人民教育出版社-…-九年级上册.md」）——不同出版社/版次的同名教材只按课名命名时，提取脚本按 slug 去重会静默丢版本（实测 852 册丢 521），修复 = slug 加版本层全量重提。
- **单文件 50MB 平台硬限**：超限上传直接 400 code=1000「文件大小不能超过50MB」——批量导入前先按体积预分流，>50MB 不进上传队列（否则失败计数虚高且要回查网关日志才知原因）。超限文件是否值得拆分（qpdf/pdfseparate 分卷 <50MB）先抽测文本层：图片密集扫描件（大讲义/绘本常见，实测 >50MB 文件 84% 无文本层）拆分后走 OCR 质量差、ROI 低，登记清单跳过；有文本层的才拆。**限值可配置**：app 容器 `MAX_FILE_SIZE_MB` 与 docreader `DOCREADER_GRPC_MAX_FILE_SIZE_MB`（.env 注释默认各 50，两处同步放开后重建容器生效——gRPC 通道不同步放开会在解析侧再拒一遭）——大文件批先决策走哪条：有文本层比例可观（抽测 ≥1/3）→ 放开限值 + 全量测文本层，只将有文本层的挂入同步树（纯扫描件同步树 symlink 摘除，防堵解析队列）；几乎全扫描 → 维持预分流跳过。
- 409 三分定性，禁单一归因：
  - **单发测试一发定类**：手工单发同一文件。200 = 瞬态拒绝（解析队列满员/限流窗口；特征：连发全拒、单发能进、按目录聚集、间歇恢复）→ 节流收割循环：每发 sleep 0.3-0.5s，按「缺失集重算 → 批量传 → 等解析消化」多轮直到缺失清零。
  - 单发仍 409 = 真重复：判重键 = FileName+Size+FileHash 三元组，目录间内容拷贝必然拒，放弃不重试。
- **同名改内容重传 = 新旧并存**：判重键含 FileHash，同文件名内容一变就不再判重，重传会成为第二份同名文档——旧版仍参与检索并污染排序（OCR 清洗/勘误后重灌必踩）。更新流程三步：按文件名查 postgres 拿旧 knowledge id → `DELETE /api/v1/knowledge/{id}` + 清 manifest 键 → 重传新版。
- 上传成功 ≠ 解析成功：解析走异步队列，大 PDF 分钟级。运行版可能无 API 级批量 reparse 入口；补解析靠重传同文件。**批量导入后的检索验收要看队列收敛**：轮询 `SELECT parse_status, count(*) FROM knowledges WHERE knowledge_base_id='<kb>' GROUP BY parse_status` 到 pending 清零（或收敛）再跑盲测——刚上传的文档检索不到是队列滞后，不是检索故障；completed 长期停滞先查容器负载与长文档嵌入，别急着判卡死。轻量等价口径：不开 SQL，直接轮询 kb-search 锚点查询（新语料特征词/文件名命中即收敛）。
- **精确导入集用真实路径 + `--exclude`，禁暂存副本**：manifest 按绝对路径记账，同一内容拷进暂存目录再导会成两份索引；暂存目录若在 watch 目录（如 shared/research）下，夜间同步还会把副本再导一遍。要「只导某批」（如调研语料按去重组表取代表集）时在原始目录上同步：从调研报告的去重表（D 组、k=ok 序号）每组保留最小 k，其余文件路径拼 `--exclude` 正则，连同报告/日志等非语料工件一并排除——排除口径与报告一致且机械可复核。
- **索引摘要 ≠ 全文语料**：审计域库覆盖面时，按类别统计实际正文文档数与字节量，并抽查索引 `.md` 引用的报告路径是否已入库且路径未漂移——只入索引会让检索命中书目而取不到正文。
- **批量教材/图书预处理**：分片 PDF（`*.pdf.001/.002`）先在 scratch 按序合并再提取或上传；提取后字符数过低（扫描版无文本层）单列待 OCR 清单，勿传空文本。EPUB 拆出的章节碎文件按 spine 顺序聚合成「一册一个 Markdown」再导入，避免数百个碎文件稀释检索粒度；入库前压缩多余空行（`\n{4,}` → `\n\n\n`）。OCR 文本入库前按段清洗：压缩 CJK 字符间的孤立空格；中文 <8 字或乱码字符占比 >0.18 的段丢弃——乱码段以假语义污染向量排序，会让查询命中乱码而非目标手册；剔除盗版电子书 promo 行（「注册论坛/电子书制作」类）；每册开头做主题关键词命中检查，命中≈0 先人工确认（可能是英文原版或 OCR 源错书）再入库。
- **failed 批量重试 = SQL 重置而非重传**：格式类偶发失败（如复杂版式 PDF 的 PDFium 解析失败）先试 `UPDATE knowledges SET parse_status='pending', error_message=NULL WHERE knowledge_base_id='<kb>' AND parse_status='failed'`——平台 worker 会重新消费，比删记录+重传便宜（不动文件、不动 manifest），20 秒内即可见 pending→completed 转化；重置后仍 failed 的才走 SQL 删行。重置后 3-5 分钟内核转化：有 pending→completed 流动则通道有效；**零消费说明该批失败类不受 worker 重消费**（解析消息在上传时投递，改状态不重新投递）——直接删行+重传收口，勿反复重置空耗。重置被正常消费（pending→processing→failed 回原态）且失败集与首轮完全一致 = 固有失败终态实证：瞬时故障会在重置轮翻绿，重试轮就是瞬态/固有的判别器，一轮定生死——登记收档、停止重置，别开第二轮。处置前先 `SELECT left(error_message,60), count(*) … GROUP BY 1` 定失败主因分布，按因分流（格式坏→重置重试、超限→预分流、孤儿索引→删行）。
- **failed 记录不走 API 删除**：解析终态 failed 的 knowledge 无法经 `DELETE /api/v1/knowledge/{id}` 清除（failed 状态无受理路由），直接 SQL 删记录行，并同步清该文件关联的向量索引残留（同名顶替留下的 failed 旧记录带孤儿索引，可达数万行）。
- **长书整批上传 = 整批嵌入超时失败**：几十本长书一批导入会因批量嵌入超时整批 failed；按小批分波（实测 8 本/批）上传，波间轮询 parse_status 收敛再放下一批。
- **kb-import 后台 shell 死于 conda 环境**：后台进程的 PATH 可能把 `python3` 解析到损坏的 conda 环境（特征：日志尾部 conda 报错但外层 exit 0，看似正常完成实则中断）——批量导入放前台跑，或命令里写解释器绝对路径；manifest 幂等断点续传，中断后前台重跑即可补齐，勿清 manifest 从头来。
- **数小时级批量导入两条启动通道都可能被网关回收**：terminal 后台任务组（实测数十分钟 EXIT=143，同批多任务连坐全死）与 execute_code 里 `nohup` 起的独立进程组（跨夜作业同样实测 EXIT=143）都有回收实例——通道只决定活多久，**可续跑记账（manifest/done ledger，每文件或每册完成即 flush）是不变量**：进程死了前台重拉续跑即可，勿因换通道重设计；重拉前先盘面对账（落盘数 vs 记账数），把已产出未记账的补进账本防重复劳动；多任务并行各自独立进程组，互不连坐。
- **「跳过损坏」对断链占位文件是正常终态**：网盘客户端未完成下载的占位/断链文件被报「跳过损坏」且 manifest 不记账——文件真正落盘后夜间同步自动补传，不建人工补传清单。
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

- **某库文档数骤降 ≠ 数据丢失，先跨库定位再定损**：行数对不上时按序取证：①全库搜特征文件名（`SELECT knowledge_base_id, count(*) FROM knowledges WHERE file_name LIKE '<特征词>' GROUP BY 1`）——文档可能已按库分层裁决迁去共享/域库，行在别的库里；②查 `deleted_at`（软删可恢复；0 行 = 硬删）；③排除自家工具（kb-import `--sync` 只增不删、无删除逻辑）；④物理层 data-files 按 knowledge UUID 分片存（无 per-KB 目录），按 kb id 找目录是死路。判丢前先翻库分层裁决记录（共享/域/私人分层规则见 SKILL.md 生产运营节）——「消失」常常是上轮已执行的合规迁移。
- 真实产出以 postgres 直查为准：`select count(*), count(distinct file_hash) from knowledges k join knowledge_bases kb on k.knowledge_base_id=kb.id where kb.name='<KB>'`。API 的 chunk_count 是惰性统计字段，可能恒 0——拿它当监控判据会死等。
- 后台监控纪律：判据失效的死等循环直接终止；历史轮次的迟到心跳/完成回执按时间线判旧态，不重复动作。
- 定时增量同步与备份：hermes cron `no_agent` wrapper（成功一行摘要、失败 rc≠0 告警）；launchctl 入口被网关拦，plist 撤除防双源。
