---
name: fp-check
description: 安全审计发现六门审查（误报消除）。触发：复核漏洞 finding、验证审计结论、降低误报率。参考 Trail of Bits fp-check 验证流水线。每道门不过即阻塞。
metadata:
  hermes:
    unattended: confirm
---

# fp-check — 六门审查规则

为 hack-auditor 提供 finding 级误报消除流水线。参考 Trail of Bits fp-check 的 6 阶段验证方法：任何 finding 在被报告为真实漏洞前，必须依次通过 6 道门审查；**每道门不过就阻塞**（blocked），不得跳门、不得降级绕过。

---

## 0. 第 0 门：三轴指纹去重（确定性 fingerprint 预检）

> 来源：ARTEX HEAD `59fe0f87`（`agent/finding_fingerprint.go:35-293,304-398`、`agent/finding_systemic.go:16-124`、`agent/tools.go:2224-2236`），按必吸收项 A3 纯技能化落地，不依赖上游 DB。
> 位置：**先于** §1 路径选择与第 1-6 门执行。第 0 门只回答「这条 finding 是否与已登记条目是同一个缺陷」，不回答「它是不是真实漏洞」。真实性、数据流与误报仍由后文六道门裁定；第 0 门未命中重复不等于六门 PASS，六门 CONFIRMED 也不豁免第 0 门查重。
> 本机比对库：`reports/<TARGET_SLUG>/engagement/vulnerabilities.md` 台账、同目标及关联目标已有 finding 清单与报告索引、CLUEBOARD「已证实/候选」行。

### 三轴提取与归一化（vuln class/CWE + canonical asset + endpoint/param）

| 轴 | 取值来源 | 归一化规则 | 判为「不可提取」的条件 |
|----|---------|-----------|----------------------|
| 轴 1：漏洞类（vuln class / CWE） | finding 的 `vuln_class` / 漏洞类型 / CWE 字段 | 去首尾空白 → 转小写 → 连续非 `[a-z0-9]` 字符替换为单个 `_` → 去首尾 `_` | 归一化后为空串 |
| 轴 2：规范资产（canonical asset） | 优先资产 ID 列表；无 ID 时从标题+摘要+证据（PoC）文本提取的首个合法 URL | 有 ID：只留正整数，去重并升序排序，拼为 `ids:<id1>,<id2>`。无 ID：解析 URL 取 canonical host，拼为 `host:<host>`。canonical host = hostname 小写；非 IPv6 去末尾 `.`；去掉 scheme 默认端口（`http:80`、`https:443`），非默认端口保留为 `host:port`；IPv6 保留方括号 `[...]` | 无有效资产 ID 且文本中解析不出带 host 的合法 URL，或 URL host 归一后为空 |
| 轴 3：端点与参数（endpoint / param） | 名称+摘要+证据文本中的 URL、`METHOD /path` 行、bare path（仅当前两者都无命中时才取裸 path），及 query 参数名与显式 `param`/`parameter`/`field` 标注的参数名 | path：小写、连续 `//` 合并为 `/`、去末尾 `/`（空串或单独 `/` 视为无 path，统一用 escaped path 形态）。参数名：取 `?` 后 query 键名与显式参数标注，小写、去重、升序排序；只取首个命中的请求参数，不把多个请求的参数并成一个虚拟请求。键形：`path:<p>` 或 `path:<p>\|params:<a,b>` | ① path 与参数名为空；② 文本出现 **>1 个不同 path**（含 `GET /?id=1` 这类根路径请求与其他 path 并存），无法无歧义定位唯一端点；③ 资产轴取自 URL host，但未找到属于该 host 的任何 path（只剩其他主机 URL 的参数名，防跨资产错配） |

**跨主机防错配约束**：当资产轴来自 URL host 时，轴 3 的 URL path 只准从**同一个 canonical host** 的 URL 提取（`METHOD /path` 与裸 path 因不带主机名仍可参与）。禁止把 A 主机的 host 与 B 主机 URL 里的 path 拼成同一指纹。

### 指纹计算与 systemic 特例

- **普通 finding**：`fp:` + `SHA-256(vulnClass + "\x00" + assetKey + "\x00" + endpointKey)` 的**前 16 字节**小写 hex。三轴之间用 NUL 字节 `\x00` 分隔，防止 `ab`+`c` 与 `a`+`bc` 这类拼接歧义。
- **systemic finding（全站配置弱点按 host 一条）**：服务器配置缺陷在每个页面都出现，与具体页面 path 无关，改按 `SHA-256("systemic\x00" + what + "\x00" + host)` 前 16 字节 hex 计算（同样加 `fp:` 前缀）：
  - `what` 取值：`hsts`/`csp`/`xfo`/`nosniff`/`referrer`/`permissions`/`httponly`/`secure`/`samesite`（标题含 missing/lacks/absent/without/not set 等缺失词且命中对应头名），或通用安全头 `headers`，或 `banner`（Server/X-Powered-By 版本泄露），或 `tls`（弱/过时/废弃 SSL/TLS）。
  - 适用边界：文本里出现的**所有 URL 必须解析到同一个 canonical host**；只要跨了多个 host 或无 URL host，就不走 systemic 键，回退普通三轴逻辑。
  - 排除名单（防把真漏洞吞成配置项）：`vuln_class` 或标题含 XSS/脚本注入/注入类/绕过/劫持/窃取/CSRF/伪造/RCE/命令执行/走私/会话固定/点击劫持/CORS/凭据密码密钥窃取等词，或属于 SQLi/NoSQLi/CMDi/SSTI/XXE/SSRF/IDOR/BOLA/BFLA/LFI/RFI/CRLF/ReDoS/DoS/TOCTOU/反序列化/原型污染/缓存投毒/竞态/内存破坏/路径穿越/文件读写上传/开放重定向/越权/提权/认证缺失/用户枚举等业务漏洞类，或带配置类白名单之外的 CWE 编号，一律**不得**按 systemic 合并。配置类 CWE 白名单：`CWE-16, 200, 311, 319, 326, 327, 328, 497, 523, 525, 614, 693, 757, 1004, 1275`。
  - 准入提醒：去重不等于可成稿。安全响应头缺失、banner、版本号类问题仍受 `src-report-gate`「CORS/安全头/版本号等不成报」硬约束。

### 回退规则（任一轴不可提取即回退，防误碰撞）

1. **任一轴为空或存在歧义 → 指纹返回空串 `""`，本轮不做机械指纹碰撞**。禁止拿残缺轴硬凑哈希，禁止把「提取失败」当成「匹配成功」。
2. **回退路径**：指纹为空时，**回退**到人工/LLM advisory triage 查重（按根因、受影响功能、资产与证据判断是否同一缺陷，本机可结合 `src-report-gate` 第 0 步的四项查重）或直接走正常登记流程，随后照常进入六门审查。
3. **查重设施故障同样回退放行**：读取历史台账失败、比对列表拉取失败时，记录告警并视为「未命中重复」，**回退**到正常 triage 与登记，不得因工具故障误杀新 finding。
4. 注意两种失败的相反方向：第 0 门「提取失败/故障」向**不误并**方向回退（允许继续审）；六门「证据不足」向**不放行**方向阻塞（BLOCKED）。两者不可混淆。

### 命中判定、比对范围与出口

- **比对范围**：当前目标/任务、直接关联任务、以及共享同一资产的已有 finding。跳过状态为 `false_positive` / `ignored` / `duplicate`（已判误报、已忽略、已并单）的历史条目，避免已推翻的旧记录压住新证据。多条命中时按登记时间/ID **最新优先**选取，保证结果确定。
- **命中处置（不重复登记）**：返回重复裁定（记录 `fingerprint`、`dedup_source: fingerprint`、`duplicate_of: <既有 finding_id>`），**不新建 finding、不新写报告**。新证据并入既有 finding（账本更新原行，报告侧走 `src-report-gate` 第 5 步融合改写或第 0 步补强）。
- **防误并出口（`force_register`）**：若新证据实为不同根因、不同 endpoint/参数或独立缺陷（例如归一化把不同业务接口折叠成同一 path），提交者须写明与既有 finding 的具体差异点，显式声明 `force_register: true`（或在台账「强制单独立项理由」栏记录并人工确认）后单独登记，不被同一 fingerprint 反复压回。

### 第 0 门执行清单（进入 §1 前逐项打勾）

1. [ ] 提取轴 1（vuln class/CWE）、轴 2（canonical asset）、轴 3（endpoint/param），先判是否为单 host 的 systemic 配置弱点
2. [ ] 任一轴不可提取或有歧义 → 指纹置空并**回退**人工/LLM triage 查重，在裁定记录注明回退原因
3. [ ] 指纹非空 → 在非关闭（非 false_positive/ignored/duplicate）历史 finding 中精确比对 `fp:` 指纹
4. [ ] 命中 → 标记 `duplicate_of` 并把新证据并入原条目；确有独立根因/端点 → 写明差异理由并 `force_register` 后继续
5. [ ] 未命中或已完成回退/并单裁定 → 输出 `fingerprint` 字段（空串则写 `""` 并附 `dedup_fallback: true`），进入 §1 路径选择与六道门

---

## 1. 两条路径

### Standard Path（简单 bug，6 步）
适用于：模式清晰、数据流局部、单一文件内可验证的 finding（如硬编码密钥、明显注入、已知 CVE 依赖）。

```
Data Flow → Exploitability → Impact → PoC Sketch → Devil's Advocate → Gate Review
```

### Deep Path（复杂 bug，8 步）
适用于：跨模块数据流、业务逻辑缺陷、Auto-CRITICAL 触发项、框架抑制表例外项、多 Agent 交叉命中但证据冲突的 finding。

```
Claim Analysis → Context Extraction → Data Flow → Exploitability → Impact → PoC → Devil's Advocate → Gate Review
```

**路径选择**：默认 Standard；满足任一条件必须升级为 Deep：① Auto-CRITICAL 触发；② 跨 ≥3 文件的数据流；③ 涉及鉴权/加密/资金逻辑；④ 被框架 FP 抑制表降级过但例外条件存疑。

---

## 2. 各阶段定义

### 阶段 0：Claim Analysis（仅 Deep Path）
- 提取 finding 的**核心断言**（claim）：谁、在哪、通过什么输入、造成什么后果。
- 拆解为可独立验证的子断言列表；每个子断言标注所需证据。
- 产出：`claims[] = { statement, required_evidence, status }`。

### 阶段 0.5：Context Extraction（仅 Deep Path）
- 收集断言验证所需的全部上下文：调用方、被调方、中间件、框架配置、部署拓扑。
- 明确**信任边界**：哪些组件在攻击者控制侧，哪些在防御侧。
- 产出：`context-map.md`（组件图 + 信任边界标注）。

### 阶段 1：Data Flow（数据流追踪）
- 从 source（攻击者可控入口）到 sink（危险操作点）逐跳追踪。
- 每一跳记录：文件:行号、变量/参数名、类型变换、经过的 sanitizer/validator。
- **断链处理**：任一跳转无法证实时，不得假设"可能存在"，标记 `data-flow-gap` 并降级 confidence。

### 阶段 2：Exploitability（可利用性）
- 确认攻击者对 source 的控制程度：完全控制 / 部分控制 / 仅间接影响。
- 评估前置条件：所需权限、交互、竞态窗口、目标环境约束。
- 回答："真实攻击者在目标部署形态下，能否把恶意输入送达 sink？"

### 阶段 3：Impact（影响评估）
- 具体化后果：读什么数据 / 改什么状态 / 执行什么代码 / 影响哪些用户。
- 区分**理论影响**与**部署影响**（如 SSRF 打内网，但目标无内网服务则影响收缩）。
- 评估 blast radius：单用户 / 全租户 / 整个系统。

### 阶段 4：PoC Sketch（概念验证草图）
- 写出可执行或可复现的 PoC 概要：具体输入、请求序列、触发路径、预期观察点。
- 不要求完整武器化，但必须具体到"换一个工程师能照着复现"。
- **因果归因（2026-11-08 补强，来源 OpenAI "A thousand fewer paths to root" 20/200 教训）**：
  PoC 预期观察点必须绑定**指定漏洞的因果证据**（指定崩溃点/警告命中/指定字段回显/
  patch 后仅该 PoC 失效），不得只看终态。终态达成（拿到 root/数据/回显）而因果证据
  缺位 = 结果可能经由**另一个漏洞**达成（OpenAI 自曝：早期 200 个"成功"LPE 中 20 个
  实为经由非指派 0-day 拿到 root，10% 静默归因失败；其补救=加独立归因检查确认每个
  exploit 用的是指派漏洞）。漏洞密集型目标（内核/大型 C/C++ 代码库/多洞叠加链）
  必须用本门；Web 单洞目标因果天然显性，可豁免但需在裁定记录注明。
- 写不出具体 PoC 的 finding，confidence 不得高于 LOW。

### 阶段 5：Devil's Advocate（魔鬼代言人）
- 主动为**误报**辩护，列出 ≥3 条该 finding 可能是误报的理由：
  - 是否存在未发现的 sanitizer / 框架默认防护 / WAF 规则？
  - 攻击者控制假设是否过强？（如输入实际来自可信上游）
  - 部署形态是否使路径不可达？（如 dev-only 端点、feature flag 关闭）
- 每条反驳给出核实结论：`refuted`（反驳不成立，附证据）或 `confirmed`（反驳成立 → 降级或推翻）。

### 阶段 6：Gate Review（门审查终审）
- 依次检查 §3 的 6 道门，输出每门 PASS / BLOCKED 及一句话理由。
- 任一 BLOCKED → 整个 finding 标记 `blocked`，退回对应阶段补证据；补不齐则判定 **FALSE POSITIVE**，归档并记录推翻理由。
- 全部 PASS → 判定 **CONFIRMED**，恢复/确认最终 severity 与 confidence。

---

## 3. 六道门

| # | 门 | 通过标准 | 阻塞条件 |
|---|-----|----------|----------|
| 1 | **数据流完整性门** | source→sink 每一跳有文件:行号证据，无 `data-flow-gap` | 存在未填补的链路缺口；中间函数行为未知 |
| 2 | **攻击者控制门** | 已证实攻击者对 source 输入的控制程度与注入位置 | source 实际来自可信源/硬编码/管理员-only |
| 3 | **边界证明门** | 已枚举路径上全部 sanitizer/validator/框架防护，并证明可绕过或不存在 | 存在防护且未证明可绕过（"可能能绕过"不算） |
| 4 | **环境影响门** | 影响在**目标实际部署形态**下成立（非仅理论） | 仅 dev/test 可达；依赖不存在的服务；影响被架构隔离 |
| 5 | **PoC 可行性门** | PoC 草图具体到输入+路径+预期观察点，第三方可复现；且观察点绑定指定漏洞的因果证据（非仅终态达成，见阶段 4 因果归因） | 只有概念描述无具体输入；触发依赖未证实的巧合条件；终态达成但因果证据缺位（可能经由非指派漏洞） |
| 6 | **对抗性审查门** | Devil's Advocate 全部反驳均已核实并 refuted（或已吸收进降级结论） | 存在未核实的反驳；任一反驳 confirmed 但未降级 |

**阻塞纪律**：门不过 → BLOCKED，findings 不得进入报告正文（可入附录标注 blocked）。严禁"先报告再说"。

---

### POE 实证分级联动（对接 src-report-gate A1，复核必查）

> 来源：与 `src-report-gate`「POE 0-4 实证分级与逐字 quote 校验」节同源（ARTEX A1，`server/finding_verification.go`）。本节把 POE 判据接进六门裁定，避免两套判据各说各话。

1. **晋级 `confirmed` 前必须核对 POE 三条件**：
   - **bound traffic body**：finding 绑定了角色为 proof/verification 的原始响应 body（本机为可逐字核对的原始响应留存或证据快照，非转述文字）；
   - **POE ≥ 3**：`poe_level` 为 3（actual data extracted，实际提取数据）或 4（critical impact，管理员凭据/代码执行等关键危害）。L1（error/timing/response variation 报错、延时、响应差异）与 L2（structural manipulation 布尔/UNION/解析器结构操纵）不足以支撑 verified；L0 为未证明。禁止为过复核虚抬 `poe_level`；
   - **逐字 quote 校验**：每条 `evidence_quotes` 经 whitespace 归一（`strings.Fields` 折叠单空格、去首尾空白，**大小写不变**）后 ≥ 8 runes，并在 bound traffic 的响应 body 中**逐字**命中，或完整匹配该响应的非纯消息描述类 header 行 `Name: value`。quote 须先读原始响应复制，不得凭记忆或从报告正文反抄。
2. **callback 回执不可佐证**：命中片段若来自 callback/telemetry acknowledgement（`received`/`accepted`/`acknowledged` 确认 JSON、回调空 2xx 回执、host+user+cwd+cmd 组合的遥测 beacon），只证明收到回执不证明目标执行，不得作为第 5 门 PoC 可行性门或阶段 4 因果归因的 PASS 证据。混合 JSON 响应只准在非 ack 输出字段片段内部命中。
3. **retest 单独不算 proof**：retest 的 `reproduced` / `fixed` verdict 或一句复测摘要没有绑定新核的 proof 流量、POE 声明与逐字 quote，不能单独把 Candidate 推成 Confirmed，也不单独推翻既有 verified。retest `inconclusive`/`failed`/`stopped` 亦不自动降级。要用复测材料晋级，须取回原始响应重过三条件。
4. **裁定映射（与 §3 阻塞纪律和 §6 账本三态一致）**：
   - 三条件全过且六门全 PASS → 才可判 `verdict: confirmed` 并晋级账本 `Confirmed`；
   - POE<3 / 无 bound traffic / quote 未命中或全短于 8 runes / 仅 callback 回执 / 仅 retest 结论 → 第 5 门 BLOCKED，`verdict: blocked`，账本停在 `Candidate`（对应 `verification_status: unverified`），退回补原始证据；
   - 响应不可读、多层压缩或解压失败、非 UTF-8 二进制、超 4 MiB 读取上限未命中 → 判 `inconclusive`（对应 `not_assessed`），记明缺什么证据并退回补采集，**不得**直接判 `false_positive`。
5. **裁定记录附加字段（在 §4 YAML 基础上追加，不改动原六门键）**：

```yaml
# 追加在裁定记录顶层，供账本与 src-report-gate 成稿门共同读取：
fingerprint: "fp:0123456789abcdef0123456789abcdef"  # 第 0 门产物示例；回退时写 "" 并加 dedup_fallback: true
poe_level: 3                     # 0-4，与 bound traffic 实测一致
verification_status: verified    # verified | unverified | not_assessed | blocked
evidence_quotes_checked: 1       # 实际参与逐字核对的 ≥8 runes quote 条数
bound_traffic_ref: "burp/step2_order_resp.txt"
```

---

## 4. 输出格式

每个复核过的 finding 产出一份裁定记录：

```yaml
finding_id: F-0042
title: "SQL injection in user search"
path: deep            # standard | deep
verdict: confirmed    # confirmed | false_positive | blocked
gates:
  data_flow:     { result: pass, note: "req.query.q → db.raw() @ api/search.py:41" }
  attacker_ctrl: { result: pass, note: "anonymous, full control of q" }
  boundary:      { result: pass, note: "no sanitizer; ORM bypassed via raw()" }
  impact:        { result: pass, note: "full users table read; prod DB confirmed" }
  poc:           { result: pass, note: "GET /search?q=' UNION SELECT ... " }
  adversarial:   { result: pass, note: "3 refutations checked, all refuted" }
final:
  severity: critical
  confidence: 95
  score: 10.0
```

---

## 5. 与其他组件的关系

- **输入**：`audit-orchestration` 产出的 HIGH+ findings、Auto-CRITICAL 项、框架抑制表例外项。
- **输出**：CONFIRMED findings 回到审计报告正文；FALSE POSITIVE 归档反哺 FP 抑制表（新增模式需人工确认后入库）。
- **原则**：fp-check 是减法不是加法——它只负责推翻或确认，不负责发现新漏洞。

## 6. 漏洞三态账本接线（target-scoped-workspace × pentest-methodology-fusion）

> 来源：bface-agent 验证闭环——「可复现才入账，报告只收已验证」（原始证据：
> workspace/websec-tools-survey/raw/tools/bface-agent_README.md，2026-09-09）。
> 三态判定定义以 `pentest-methodology-fusion` §4 Finding Confirmation Protocol
> 为**单一事实源**，本 skill 不另立定义，只接线到账本与报告流。

### 账本挂接点

- **账本位置**：每个目标的漏洞作战台账是
  `reports/<TARGET_SLUG>/engagement/vulnerabilities.md`
  （骨架：`target-scoped-workspace/templates/engagement/vulnerabilities.md`）。
  finding 一旦进入 fp-check 流程即先在账本登记：有可执行验证线索（可复现请求/
  PoC 草图）的登记 **Candidate**，纯代码审计推测登记 **Theoretical**；
  禁止无账本记录直接产报告。

### 三态流转与六门的接线关系

- **Theoretical → Candidate**：出现可执行验证线索（具体输入 + 触发路径）即升级
  Candidate，进入本 skill 六门流水线（Standard/Deep 路径照旧）。
- **Candidate → Confirmed**：**六门全部 PASS（阶段 6 Gate Review 判定
  CONFIRMED）是唯一晋级凭据**。任一门 BLOCKED 即停在 Candidate，按 §3 阻塞纪律
  退回补证据；严禁因报告期限降门放行。
- **Theoretical 显式降级**：始终产不出 PoC 草图（阶段 4 约束：confidence ≤ LOW）
  或数据流断链无法填补的项，在账本保持/显式降为 Theoretical——只允许出现在报告
  附录（标注「未验证」）或作为 `verification_path` 交接给下一会话，禁止进正文。
- **报告准入**：与 §3 阻塞纪律一致——报告正文与 `findings/` 目录仅接受账本中
  状态 = Confirmed 的条目；Candidate 只可入附录标注「验证中」。

### 双向引用

- `pentest-methodology-fusion` §4 的 Confirmed 判据（PoC + 可复现 curl + 响应证据
  + 影响证明）= 本 skill 六门 PASS 后裁定记录的产物形态，两处判据同一，不重复维护。
- 该 skill 的落盘动作「Confirmed → kanban_complete metadata.findings」执行时，
  必须同步把账本行更新为 Confirmed 并回填 finding_id；账本、裁定记录 YAML 与
  kanban metadata 三处不一致时，以账本 + 裁定记录 YAML 为准并先修正再交付。

### 复核三态映射（独立会话复核，CodeScan-Artex A7 源，2026-11-02 收缩吸收；2026-11-17 复盘发现增补曾被冲掉，本段保真重落）

对已登记漏洞拉**独立复核会话**（只复核这一个漏洞），重新核对四项：触发路径可达 / 危险输入可控 / 关键校验缺失 / 原证据真实未断章取义。
- **主动证伪优先**：存在有效校验、路径不可达、仅测试死代码、只靠版本推断 = 复核通过——复核方向是推翻，不是背书。
- 复核结论三态 → 账本三态映射（禁另立第三套三态）：**confirmed**（已确认，进 Confirmed）/ **refuted**（误报，降级出账并留痕）/ **inconclusive**（状态不变，须写清缺什么证据）。
- 复核只新增独立结论，不覆盖原证据；同漏洞的复核复用已有会话。

---

## 执行清单

1. [ ] 判定路径：Standard 还是 Deep
2. [ ]（Deep）Claim Analysis + Context Extraction
3. [ ] Data Flow 追踪，逐跳记录证据
4. [ ] Exploitability 与 Impact 评估（基于实际部署）
5. [ ] PoC 草图
6. [ ] Devil's Advocate ≥3 条反驳并逐条核实
7. [ ] 六道门逐一裁定，任一 BLOCKED 即退回
8. [ ] 输出裁定记录 YAML，归档结论
9. [ ] 账本同步：在 reports/<TARGET_SLUG>/engagement/vulnerabilities.md 登记/更新该 finding 的三态状态与晋级凭据
10. [ ] Confirmed 结论回写账本（回填 finding_id）后，方可进入报告正文与 findings/
