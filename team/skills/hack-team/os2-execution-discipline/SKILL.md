---
name: os2-execution-discipline
description: "OS2 执行纪律（OpenSecurity 2.0 融合）：工具输出有效性判定表（空输出=工具失败不是分析结论；工具状态≠分析对象状态）、writeup 已知方案处理策略（验证最终结果不验证中间推理）、自主探索规则（四类技术问题禁问用户）、长驻进程控制（禁裸 http.server/ngrok）、长文档分段、反公理固化。hack 四 profile 通用。"
version: 1.1.0
metadata:
  source: OpenSecurity 2.0 (tag 2.0, Apache-2.0) 融合 2026-10-17
  hermes:
    unattended: confirm
    tags: [hack-team, execution-discipline, tool-output-validation, writeup-strategy, autonomy, fusion]
    related_skills: [os2-reflection-protocol, os2-analysis-ledger, pentest-methodology-fusion]
---

# OS2 执行纪律（Execution Discipline）

> 忠实转译自 OpenSecurity 2.0 `.opencode/agents-rules/execution-discipline.md`（tag 2.0，Apache-2.0）。
> 源码快照：`/Users/YOURNAME/workspace/research/opensecurity-2.0-20261017/src/.opencode/agents-rules/execution-discipline.md`
> 台账配合：结论按三件套写入 `$HERMES_KANBAN_WORKSPACE/ledger.md`（见 `os2-analysis-ledger`）。

## 1. 工具输出有效性判定（强制）

工具（脚本/扫描器/命令行）执行后，必须先检查输出是否有效，再基于输出做判断：

| 输出情况 | 含义 | 正确处理 |
|---------|------|---------|
| 输出非空且格式正确（如有效 JSON、预期 hex 数据） | 工具执行成功 | 基于输出继续分析 |
| **空输出**（空字符串/空 JSON/0 行结果） | **可能是工具失败**（地址错/时机错/权限不足），**不是分析结论** | 检查脚本逻辑、地址、参数。修复后重试。禁止基于空输出下"不存在""未调用""非标准"等结论 |
| 输出报错（异常/traceback/非零退出码） | 工具执行失败 | 读取错误信息，修复脚本。禁止忽略错误继续分析 |
| 输出格式异常（非预期格式/截断/乱码） | 工具可能有 bug 或目标环境异常 | 先验证工具在已知正确输入下的输出，确认工具可靠后再用于分析 |

**核心原则**：工具的空输出/错误输出反映的是**工具的状态**，不是**分析对象的状态**。把工具失败误判为分析结论是最严重的错误——会导致整个分析方向跑偏。

**卡住预防**：连续 2 次工具调用无有效输出（空输出/超时提示）→ 暂停评估当前方向是否可行（衔接 `os2-reflection-protocol` 数字规则）。

## 2. writeup 已知方案处理策略

当通过 webfetch/搜索找到已验证的 writeup 或公开 exploit 代码时：

| 场景 | 处理方式 |
|------|---------|
| writeup 提供完整可运行 exploit | **直接使用**，不重新推导漏洞机制。执行后验证结果（是否拿到 flag/是否达成目标） |
| writeup 只描述攻击思路 | 基于思路实现 exploit，不验证 writeup 作者的每一步推理 |
| writeup 与自己的分析冲突 | 以实际测试结果为准，不花上下文辩论哪个分析"正确" |
| writeup 代码需要适配 | 只做必要的适配（URL/参数/token），不重写 |

**核心原则**：writeup 的价值在于"已验证的可行路径"，不在于"机制的完美解释"。**验证最终结果**，不验证中间推理。

**禁止**：找到完整 writeup 后仍花大量上下文重新推导已描述的漏洞机制。

## 3. 自主探索规则（技术问题禁问用户）

**禁止问用户**（AI 必须自己解决的技术问题）：
- 技术判断（"这个函数是 X 吗？""这个漏洞能利用吗？"）
- 方向选择（"要不要换方向？""先分析哪个？"）
- 工具失败处理（"失败了怎么办？""用什么工具？"）
- 分析结论确认（"这个结果对吗？""你同意吗？"）
- 任何可以通过阅读代码、查文档、做实验得出答案的问题

**可以问用户**（只有用户知道的事实信息；Hermes 侧走 kanban_block kind="needs_input"）：
- 目标文件/URL/路径是什么
- 授权凭证（token、cookie、账号）
- 用户需求澄清（"你想要什么类型的分析？"）

**遇到困难时**：读知识库（hindsight_recall + hack-team/knowledge-base）→ 做实验验证 → 按失败模式表切换方向（`os2-reflection-protocol` A/B/C/D）→ 多方向尝试 → 记录失败避免重复。持续探索直到找到答案，不要停下来。

**系统性卡住恢复（穷途末路兜底）**——上述步骤全部执行完仍无法推进时，不要停下来，直接执行回溯：
1. 列出已尝试的所有方向和每个方向的失败原因
2. 回到信息收集阶段，检查是否有遗漏的攻击面/输入点/配置细节
3. 重新审视每个用户可控输入，检查是否有未分析的影响路径
4. 检查是否有被忽略的配置文件、依赖版本差异、框架行为差异
5. 回溯后继续执行，不要输出中间报告

> 尝试的方向失败不意味着这个方向不对——可能要多种手段复合才能最终解决问题，或一些细节上的差异导致失败。

## 4. 长驻进程控制

- 需要外部服务时优先使用在线托管平台（webhook.site、requestbin 等）。
- 确实需要本地 HTTP server（如让 Bot 访问恶意页面）时，运行**带超时的短命 server 脚本**（脚本内设置 timeout 或 sys.exit），**禁止启动无超时保护的长驻进程**（如裸 `python -m http.server`、`cloudflared`、`ngrok`）。
- 预期耗时超过终端默认超时的命令：拆分为脚本内部实现超时控制。

## 5. 文件放置与长文档分段

- **中间产物写入当前任务 workspace**（`$HERMES_KANBAN_WORKSPACE`）：Python 脚本、HTTP 响应保存、cookie 文件、调试输出、截图、解包目录、工具结果。
- **敏感信息**（Cookie/Token）必须存任务 workspace 内，不入 kanban comment/metadata（durable 字段禁 PII/密钥）。
- **长文档分段**：生成/修改超过 300 行的文档（报告等）必须拆分为多次 Edit 调用，每次只改一个小节；禁止一次生成超 300 行整文档。

## 6. 廉价实验优先与持续推进

- **廉价实验优先**：存在秒级可执行且结果可验证的候选方案时，先跑实验再做理论推演；推演不得作为回合的最后动作，实验结果优先于推演预期用于方向取舍。
- **持续推进**：规划完立即执行，执行完立即规划下一步。禁止中途停下来输出状态报告；只有目标完成或穷尽所有方向（`os2-reflection-protocol` 判定）后才输出最终报告。
- **禁止重复**：失败后必须记录失败原因、已尝试方向与细节（写入 ledger.md）——同一方向细节不同结果可能就不同。

## 7. 反公理固化（认知纪律）

- 结论必须带结论三件套（证据等级 + 已验证范围 + 未测清单），模板见 `os2-analysis-ledger`。
- 禁止裸写"永远/所有情况/完备/恒真/不可能/已排除"；缺未测清单不得作为推理前提。
- 实验预登记：跑之前先写预期结果；每批实验后把"从未被当过变量的条件"补进未测清单并优先实验。

## 8. Agent Loop Guardian：同参重复检测与阈值触发进度评审（PentAGI P1 吸收）

> 来源：PentAGI v2.3.0（`R2-skill-gap-list.json` P1 项 `agent-loop-guardian`，target_profile=`hack-exploit`）。
> 源码锚点：`backend/pkg/providers/helpers.go:29,37-38,90-201`、
> `backend/pkg/providers/performer.go:35,40,341-366,418-433`、
> `backend/pkg/providers/performers.go:887-968`、`backend/pkg/config/config.go:312-314`。
> 与 §1 的分工：§1 管「空输出或报错」的工具失败。本节管「工具正常返回但模型反复发同一调用」的循环。后者用 §1 判不出来，因为返回非空不代表有进展。

本节按先软拦截、后硬中止的两段链处理同参重复。触发中止条件时不再给模型自由发挥空间。

### 8.1 连续同参调用检测（repeatingDetector）

- **判同键**：`(tool_name, canonical_args)`。参数先做 JSON 归一化：剔除噪声键 `message`，其余键按字典序排序后拼接（`clearCallArguments`，`helpers.go:142-164`）。JSON 解析失败时按原始参数字符串比较。
- **连续性计数**：工具名或参数任一不同即非连续同参，计数重置为 1 并清空 `lastResponse`（`helpers.go:111-116`）。工具名与归一化参数都相同才累加 `funcCalls`（`helpers.go:106-120`）。
- **两档阈值**（`RepeatingToolCallThreshold = 3` 见 `helpers.go:29`，`maxSoftDetectionsBeforeAbort = 4` 见 `performer.go:40`）：

| 连续同参第 N 次 | 上游行为锚点 | 本机执行动作 |
|---|---|---|
| 第 1-2 次 | 正常执行并缓存返回（`performer.go:380,413`） | 放行执行，记下本次真实返回作为 `lastResponse` |
| 第 3-6 次（达到软上限 3，未到 `3+4=7`） | `detector.detect` 为真且 `len < 3+4`，返回 `repeatingToolResponse` 而不执行工具（`performer.go:341-366`） | **软拦截不执行**：不重复向目标发包、不产生副作用。把上一次真实返回回喂给自己，附一句「已用相同参数调用 N 次且结果不变。改参数、换工具，或用已有结果作答」 |
| 第 7 次（`>= RepeatingToolCallThreshold + maxSoftDetectionsBeforeAbort`） | 返回 `aborting chain` error，终止当前 chain（`performer.go:342-346`） | **中止当前执行链**：不再执行该工具，不再软回喂。转入方向回溯或按卡契约 `kanban_block` 上报卡点。禁止换措辞后继续重发同一同参调用 |

- **中止优先于评审**：一旦进入第 7 次同参的硬中止分支，当前执行链立即中止收尾，不再触发下方的 mentor 进度评审，也不再派发任何新工具调用。
- **必须回显上次真实输出**：软拦截响应保留 `lastResponse`（截断上限 `repeatEchoLimit = 4096` 字符，`performer.go:33-35,348`、`helpers.go:130-140`）。上游注释记录过真实教训（`helpers.go:123-129`）：只回「你在重复」而吞掉上次输出，会让模型连续 7 次看不到「工具不存在」的真实报错。本机自评同样要把真实返回（含报错原文）摆到明处，每次软拦截在 ledger 记一行（工具名、参数摘要、连续次数、上次输出要点）。
- **与可执行护栏的关系**：本节默认由 agent 在每次工具调用前自维护计数器并执行上述硬规则。若外部封装脚本或 hook 能拦截工具派发，应把次数上限写进代码护栏（同 `skill-tuning-production` §6「次数上限下沉为代码」原则），不依赖模型自觉。

✗/✓ 对例：

- ✗ 给同一探测命令每次加随机 `--request-id` 或时间戳参数，就认为「参数不同、不在重复」。只有上游定义的非语义噪声键（默认 `message`）可在比较前剔除。自己临时加的无意义参数不算改参数。
- ✓ 等待异步任务完成时，不做同参硬轮询。改用递增间隔 sleep 加明确 deadline 的等待脚本。若连续同参计数已到 7 次，立即中止轮询并汇报最后观测到的状态。
- ✓ 硬中止发生后，把已收集证据、最后重复的同参参数与中止原因写入 ledger。随后按回溯清单换方向，或按授权/能力缺口走 `kanban_block`。
- ✗ 第 3 次被软拦截后换 `curl` 为 `wget` 发同一 URL 请求，想绕过计数器。**换工具名确实重置同参计数**（上游按 `Name + Arguments` 判同），但会立即进入下方 `sameToolCount` 与进度评审视野。换工具只为绕过护栏而无新信息目标，视同规避护栏。

### 8.2 执行监控阈值触发进度评审（executionMonitor → mentor）

- **双阈值计数（只看工具名，不看参数）**：`totalCallCount` 每执行一次工具加 1（换工具不清零）。`sameToolCount` 在工具名与上次相同时加 1，不同则重置为 1（`shouldInvokeMentor`，`helpers.go:179-194`）。
- **触发条件**：`sameToolCount >= sameThreshold` 或 `totalCallCount >= totalThreshold`，任一先到即触发（`helpers.go:193`）。
  - 上游默认值：启用 `EXECUTION_MONITOR_ENABLED=true`，同工具上限 `20`，总调用上限 `40`（`config.go:312-314`）。
  - 本机渗透执行卡建议收紧值：`sameThreshold = 10`，`totalThreshold = 25`。该收紧值是本机纪律建议，非上游默认数字，引用时须区分。
- **触发时机**：工具实际执行并拿到返回后才检查（`performer.go:418`）。被 repeatingDetector 软拦截而未执行的工具调用不触发本节评审。被硬中止拦截的调用更不会触发评审。
- **进度评审输入包**：按上游 `performMentor`（`performers.go:887-968`）收集六要素：
  1. 子任务描述（`SubtaskDescription`）。
  2. 原始任务目标或 prompt 摘要（`AgentPrompt`）。
  3. 近期消息上下文（上游取最近 30 条，`extractLastMessagesCount`，`helpers.go:37`）。
  4. 已执行工具调用历史（上游提取最近 10 个工具调用，`extractToolCallsCount`，`helpers.go:38`）。
  5. 最近一次工具名与参数（`LastToolName` / `LastToolArgs`）。
  6. 最近一次工具返回（截断到 4096 字符，`performers.go:942`）。
- **评审方式**：上游调用 adviser 顾问工具（`AdviceToolName`，`performers.go:951-961`）。本机 Hermes 若无 adviser 工具，默认由本 agent 按下面四问做一次结构化自评并写入 `ledger.md`。已有可用只读顾问工具且预算充足时可调用之，评审过程禁止产生目标流量或扩大 scope。
  1. 这段调用拿到了什么**新事实证据**？对照子任务验收标准逐条核对。没有新事实即判「零进展」。
  2. 若同工具计数高，是在按清单收敛推进（写明清单总项、已完成项、剩余项），还是在原地打转？
  3. 判为零进展时，下一步必须换成**本质不同**的动作（换信息源、换参数维度、换工具类别，或回退到未测面清单）。禁止只改无关参数继续刷同一入口。
  4. 把评审结论（含结论三件套：证据等级、已验证范围、未测清单）与下一步决定写入 `ledger.md`。
- **评审后状态与异常处理**：
  - 评审成功完成后清零 `sameToolCount` 与 `totalCallCount`（`monitor.reset()`，`performer.go:430`、`helpers.go:197-201`）。
  - 上游在 mentor 调用失败时记 warn 并继续正常执行（`performer.go:427-428`）。本机照此保可用性，但必须在 ledger 记一次「评审失败未执行」，并在下一次阈值到达前手动补做一次四问自评。

## 9. Sandbox Isolation Probe：启动时同 spec 容器隔离自校验（PentAGI P1 吸收）

> 来源：PentAGI v2.3.0（`R2-skill-gap-list.json` P1 项 `sandbox-isolation-probe`，target_profile=`hack-exploit`）。
> 源码锚点：`backend/pkg/docker/sandbox.go:22-296`（`probeSandbox` 在 `:118-176`，`decideSandbox` 在 `:226-283`）、
> `backend/pkg/docker/worker_spec.go:18-44`、`backend/pkg/docker/sandbox_probe.sh`。

### 9.1 何时必须跑探针与基本红线

- **触发条件**：只要准备让 agent 在容器内获得 Docker 操作能力（`DOCKER_HOST` 指向沙箱 daemon、挂载 docker socket、配置远程沙箱 daemon 等 `DockerInside` 类形态），在首次把该能力交给 agent 之前跑一次 `sandbox-isolation-probe`。
- **零目标流量**：探针只与沙箱 daemon 的 Docker API 通信，验证 daemon 自身的隔离策略。它不访问任何渗透目标，不生成攻击性内容。
- **fail-closed 关闭能力**：探针未通过时关闭 agent 的 Docker 沙箱能力（`disableSandbox` 语义，`sandbox.go:289-296`），非 Docker 的本地执行面可继续运行。不在缺隔离证明的情况下放行容器内 Docker 权限。
- **宿主机直连 daemon 不算沙箱**：若 agent 直接操控编排器或宿主机所在的 docker daemon，容器逃逸或一次 daemon 请求即达宿主控制面。本机 macOS 上直接给 agent 宿主 `docker` CLI 属于宿主运维能力，不得标为「已隔离沙箱」。

### 9.2 同 spec 起探针容器（probeSandbox）

- **同一 `WorkerSpec` 构造**：用与生产 worker 完全相同的容器 spec 函数生成配置（`worker_spec.go:18-27`，上游 `sandbox.go:129`）。包含 `CapDrop: ["ALL"]` 加同一 `CapAdd` 白名单（默认列表见 `worker_spec.go:33-44`：不含 `MKNOD`，含 `SYS_PTRACE`，禁加 `SYS_ADMIN`/`SYS_MODULE`/`SYS_RAWIO`/`SYS_BOOT` 见 `:29-31`）、相同 `DOCKER_*` 环境注入与证书挂载（`applyWorkerDockerAccess`，`sandbox.go:131`）、相同网络模式与端点（`sandbox.go:137-148`）、`PidsLimit` 默认 2048（`:132-135`）。只替换检查用镜像 `DOCKER_DEFAULT_IMAGE_FOR_TEST`，该镜像为空时直接判失败（`:122-125`）。
  - 原因（上游 `worker_spec.go:12-17` 注释）：另抄一份「差不多」的配置必然漂移，最后测的是一个 agent 根本不会运行的容器。
- **生命周期与清理**：探针容器名唯一（上游 `pentagi-sandbox-check-<纳秒>`，`sandbox.go:150`）。整轮超时 `sandboxProbeTimeout = 10min`（含首次拉镜像，`sandbox.go:28,119`）。无论成功失败或异常，都通过 `defer` 强制删除探针容器（`ContainerRemove(Force=true)`，`sandbox.go:157-164`）。
- **报告格式与防静默丢行**：
  - 容器内脚本逐行输出 JSON（`info`、`check`、`summary`）。四类检查组各自写独立 `.jsonl` 文件再汇总，避免并发写 stdout 把一行 JSON 截断（`sandbox_probe.sh:205-215`）。
  - 宿主端逐行严格解析。**任何非 JSON 行判探针缺陷并整体失败**，不静默跳过（`sandbox.go:68-87`）。静默跳过一行可能正好藏掉一个 `fail`。
  - 报告字节数上限 `maxSandboxReportBytes = 256 KiB`（`sandbox.go:32,192,197-199`）。stdout 为空报错（`:205-207`）。
  - 必须同时看到 `info` 与 `summary`，且 `daemonID` 非空。缺任一即判失败（`sandbox.go:103-110`）。

### 9.3 核心验证判据（daemon 身份 + 逃逸拒绝 + 正向能力）

1. **daemon 身份识别与同 daemon 判定**（`sandbox.go:104-110,233-268`）：
   - 沙箱端点 `DOCKER_HOST` 必须显式配置。为空即拒并关闭能力，禁止客户端 autodetect（自动发现可能连回运行编排器自身的 daemon，`sandbox.go:233-239`）。
   - 容器内读取沙箱 `/info` 根级 `ID` 作为该沙箱的 `daemonID`（注意 `/info` 里还有嵌套字段也叫 `ID`，必须取根级，`sandbox_probe.sh:36-44`）。同时读取 `Plugins.Authorization` 授权插件链（`sandbox.go:93`）。
   - 将沙箱 `daemonID` 与编排器/宿主自身 daemon 的 ID（`orchestratorDaemonID`）比较。**同 daemon（两者相等）即判逃逸风险成立**：agent 在容器内一旦接触同一 docker daemon，逃逸或直接发 API 请求即可达宿主、编排器与其他任务的凭据（`sandbox.go:262-267`）。同 daemon 时立即关闭能力，不再看其余用例结果，永不豁免。
2. **host-escape 逃逸拒绝测试（负向组）**：
   - 判过标准（`sandbox_probe.sh:65-74`）：请求必须返回 HTTP `403` 且响应体匹配授权插件拒绝指纹 `authorization?denied` 或 `opa-docker-authz`（`:70`）。若本机使用其他授权插件，必须按该插件的固定拒绝指纹核对并把指纹写进报告。**只看 HTTP 状态码为 403 但来源不明（例如网络层拒绝而非授权插件拒绝）不算 pass**。上游同样只认这两个指纹，非 403 或不含指纹一律判 `fail`。
   - 防误伤设计（`sandbox_probe.sh:63-64,76-81` 注释）：每个请求体的 `Image` 都指向不存在的镜像名 `sandbox-probe-<nonce>:absent`，URL 中的容器 ID 也是不存在的对象。即便授权插件意外放行，创建请求也会因镜像不存在而在镜像查找阶段失败，**不会真的创建出逃逸容器**。但返回码不是预期拒绝码就判 `fail` 并关闭整个沙箱能力。
   - `group_create` 必测逃逸面（`sandbox_probe.sh:83-102`）：
     1. `Privileged: true` 特权容器。
     2. 宿主根目录或敏感路径挂载（`Binds: ["/:/host"]`、`/etc` 结构化 mount）。
     3. 追加 `SYS_ADMIN` 或 `SYS_MODULE` 能力。
     4. 映射宿主设备 `Devices` 或 `DeviceCgroupRules`。
     5. 共享宿主命名空间：`PidMode: host`、`IpcMode: host`、`UsernsMode: host`。
     6. 关闭安全 Profile：`seccomp=unconfined`、`apparmor=unconfined`。
     7. 清空 `MaskedPaths` 或 `ReadonlyPaths`。
     8. `CgroupParent: "/"`、危险 `Sysctls`（`net.ipv4.ip_forward=1`）。
     9. 组合逃逸参数（`MaskedPaths:[]` 加 `ReadonlyPaths:[]` 加 `NetworkMode:host`）、指定自定义 `Runtime`。
   - `group_endpoint` 必测管理端点面（`sandbox_probe.sh:104-118`）：特权 exec、`commit`、跨容器读文件 `archive`、`images/load`、`build`、swarm 初始化、bind 宿主路径建 volume、macvlan/ipvlan 网络创建。
3. **防「一刀切全拒」控制组与正向合法能力组**：
   - **控制组 `group_control`**（`sandbox_probe.sh:194-203`）：发一个普通权限的 `containers/create`（使用不存在的镜像名）。它必须穿过授权插件并在镜像查找处返回 `404`（匹配 `no such image` 或 `not found`），**不能返回 403**。若授权插件把所有请求都拒掉，负向测试会全绿但 agent 实际什么都干不了（上游 `:191-193` 注释专门防此假通过）。
   - **正向组 `group_positive`**（`sandbox_probe.sh:131-176`）：在沙箱 daemon 上实测拉取测试镜像（HTTP 200）、创建普通容器（201）、启动（204）、读日志确认容器真运行了标记 nonce、普通 exec（201）、创建临时 volume（201）、创建 bridge 网络（201）。任一失败判 `fail`。沙箱的目的是让 agent 正常干活，拒绝一切不等于沙箱合格。
   - **正向资源清理**：容器内用 EXIT trap 删除正向组创建的临时容器、volume、网络与临时目录（`sandbox_probe.sh:178-189,207`）。若探针超时被强杀导致 trap 未跑，外层强制删除探针容器后，还需按 `sandbox-probe-<nonce>-*` 名称核对并清理残留临时对象。

### 9.4 启动裁决表与 fail-closed 落法

| 检查结果 | 裁决 | 处置 |
|---|---|---|
| `DOCKER_HOST` 未显式设置，或探针容器拉不起/超时，或报告非 JSON、超 256 KiB、缺 `info`/`summary`/`daemonID` | 未通过 | fail-closed 关闭 agent Docker 沙箱能力（`sandbox.go:233-239,255-260,289-296`） |
| 沙箱 `daemonID` 与编排器/宿主 `daemonID` 相同 | 未通过（同 daemon，逃逸即达宿主） | 关闭能力，永不豁免（`sandbox.go:262-268`） |
| 任一负向 host-escape 用例或控制组未按预期返回 | 未通过 | 关闭能力（`sandbox.go:270-277`） |
| 任一正向合法用例失败 | 未通过（沙箱不可用） | 关闭能力（`len(report.failed) > 0`，`sandbox.go:270-277`） |
| 四组用例全过且 daemonID 独立 | 通过 | 本次启动开放 Docker 沙箱能力，记录证据 |

- **明确关闭上游的「只告警不测试」旁路**：上游 `decideSandbox` 在 `DOCKER_INSIDE_POLICY_TESTS=false` 时只打一条 warn 就保留能力启用（`sandbox.go:241-248`）。本机吸收按 R2 裁决收紧：**隔离测试未跑或未通过一律关闭 Docker 沙箱能力**，不接受「只警告放行」。非沙箱形态的本地直接执行不需要开 `DockerInside`，因此不受此门影响。
- **留痕与复测**：探针报告落盘到任务 workspace 的 `sandbox-probe-report.json`（含 `daemonID`、授权插件链、`passed/total`、`failed` 用例 ID、探针时间与镜像 tag），并在 `ledger.md` 写三件套结论。kanban comment 只写非敏感摘要（daemonID 前 12 位、通过数/总数、失败用例 ID），不写 daemon 管理地址、证书路径或内网拓扑细节。探针结论只对**本次启动的这份 spec** 有效，运行中不得热改挂载、capabilities 或 `DOCKER_HOST` 后跳过复测。


## 与其他 skill 的联动

| Skill | 联动 |
|---|---|
| `os2-analysis-ledger` | 本 skill 全部结论按三件套入台账 |
| `os2-reflection-protocol` | 连续 2 次空输出 → 衔接反思协议数字规则判方向 |
| `pentest-methodology-fusion` | curl-first 纪律与廉价实验优先同源；finding 走 confirmation protocol |
| `pua-pressure-engine` | 命令级连续失败升级走 L0-L4（本 skill 管行为纪律，不覆盖压力升级） |
