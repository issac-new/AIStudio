---
name: scope-gate
description: "确定性 Scope 门禁 — 基于 Threatswarm scope_check.py 设计，防止安全测试超出授权范围。任何 terminal 命令执行前必须通过 scope 校验。"
version: 1.1.0
author: Hermes Agent (inspired by Threatswarm scope_check.py)
license: MIT
platforms: [linux, macos]
metadata:
  hermes:
    unattended: confirm
    tags: [security, scope-gate, authorization, pentest-safety, deterministic-gate]
    source: "https://github.com/mukul975/Threatswarm"
    inspired_by: "scope_check.py (226 lines, PreToolUse exit 2 hard-block)"
---

# Scope Gate — 确定性授权范围门禁

> **核心原则**：安全关键约束绝不能只靠 prompt。scope 校验必须是确定性的代码门禁，不是"建议"。

## 设计理念（来自 Threatswarm）

Threatswarm 的 `scope_check.py` 是 226 行 PreToolUse hook：
- 拦截所有 Bash 命令，exit code 2 = 硬阻断
- 60+ 网络工具的 word-boundary 正则匹配（`\bnmap\b` 防误伤 `sync`/`hashcat`）
- IPv4 + hostname 双提取，误报过滤（版本号、Python 方法链、文件扩展名）
- CIDR/单 IP/域名/子域名四种 scope 条目；localhost 恒放行；无 scope.txt = warn 放行

Hermes 无 hook 生命周期，等价实现：
1. **scope.txt 契约**：任务开始前必须创建，声明授权范围
2. **SOUL 强制规则**：profile SOUL.md 写入"任何 terminal 命令先过 scope_gate"
3. **Guardian 二审集成**：scope 违规时 Guardian fail-closed

## Scope 文件格式（scope.txt）

```
# 授权范围声明 — 每行一个条目
# 支持格式：CIDR / 单 IP / 域名 / 子域名通配

# CIDR 块
192.168.1.0/24
10.0.0.0/8

# 单 IP
203.0.113.50

# 域名
example.com
*.example.com

# 注释：localhost/127.0.0.1 恒放行，无需声明
```

## 使用方法

### 1. 任务开始前创建 scope.txt

```bash
# 在 workspace 根目录创建
cat > scope.txt << 'EOF'
# 授权范围
192.168.1.0/24
*.target-company.com
EOF
```

### 2. 执行命令前校验

```bash
# 校验单个命令是否在 scope 内
python3 ~/.hermes/skills/hack-team/scope-gate/scripts/scope_gate.py check "nmap -sV 192.168.1.1"

# 校验整个脚本
python3 ~/.hermes/skills/hack-team/scope-gate/scripts/scope_gate.py check-script exploit.sh

# 严格模式（无 scope.txt 时 fail）
python3 ~/.hermes/skills/hack-team/scope-gate/scripts/scope_gate.py check "nmap target.com" --strict
```

### 3. SOUL 集成（hack-recon / hack-exploit）

在 profile SOUL.md 中加入：

```markdown
## 🔴 强制规则：Scope Gate 前置校验

执行任何涉及目标主机的 terminal 命令前，必须通过 scope_gate 校验：

1. 确认 `scope.txt` 存在于 workspace 根目录
2. 提取命令中的目标（IP/域名）
3. 调用 `scope_gate.py check "<command>"` 校验
4. 校验失败 → 拒绝执行，报告 scope 违规

**例外**：localhost/127.0.0.1 恒放行；无 scope.txt 时 warn 放行（非严格模式）。
```

## 检测的网络工具（60+）

| 类别 | 工具 |
|------|------|
| 端口扫描 | nmap, masscan, rustscan, naabu, zmap |
| Web 扫描 | nuclei, httpx, ffuf, gobuster, dirsearch, feroxbuster, wfuzz |
| 漏洞扫描 | sqlmap, nikto, wpscan, joomscan, droopescan |
| 密码攻击 | hydra, medusa, hashcat, john, crackmapexec |
| 网络工具 | curl, wget, nc, netcat, socat, telnet, ssh, smbclient, rpcclient |
| 侦察工具 | subfinder, amass, assetfinder, theHarvester, recon-ng, shodan |
| 其他 | ping, traceroute, dig, nslookup, host, whois |

## 误报过滤

以下模式自动过滤，不视为目标：
- 版本号：`1.2.3` 在 `v1.2.3` 或 `version 1.2.3` 中
- Python 方法链：`result.stdout`, `response.text`
- 文件扩展名：`.py`, `.txt`, `.json`, `.md`
- 本地路径：`/tmp/`, `/var/log/`, `~/`

## 输出示例

### 通过
```
✓ Scope check passed: nmap -sV 192.168.1.1
  Target 192.168.1.1 matches CIDR 192.168.1.0/24
```

### 阻断
```
🔴 SCOPE VIOLATION: nmap -sV 10.0.0.1
   Target 10.0.0.1 not in authorized scope
   Authorized: 192.168.1.0/24, *.target-company.com
   
   Exit code: 2 (hard block)
```

### 警告（无 scope.txt）
```
⚠️  No scope.txt found — proceeding with warning
   Create scope.txt in workspace root to enable strict enforcement
```

## Runbook 式授权门禁（Auth Gate，源自 plutox-sec-forge）

> 机制来源：plutox-sec-forge Autopilot——`--auth` 必填、授权依据写入 consent.txt、
> 爆破/利用类危险任务需单独 `--allow-dangerous` 显式放行
> （原始证据：workspace/websec-tools-survey/raw/tools/plutox-sec-forge_README.md，2026-09-09）。
> 与 scope.txt（管"打谁"）互补：本节管"凭据授权拿没拿到 + 危险操作是否单独放行"。

### 任务启动前的授权落盘（可操作步骤）

1. **拿到授权依据再开工**：授权编号/委托书编号/邮件批准链接，任一缺失 →
   不创建 scope.txt、不执行任何目标命令。授权依据不是"口头说过"。
2. **consent.txt 落盘**（与 scope.txt 同目录，任务全程保留）：

   ```bash
   # reports/<TARGET_SLUG>/consent.txt —— 每字段必填，无值写 UNSET 并视为未授权
   # authorized_by: <授权人/委托方 + 联系方式>
   # auth_ref: <授权编号/工单号，如 2026-001>
   # scope_ref: ./scope.txt
   # valid_from: <YYYY-MM-DD>  valid_until: <YYYY-MM-DD>
   # dangerous_allowed: no    # 仅当委托方书面批准爆破/利用类才改 yes
   ```

3. **每条目标命令执行前双查**：① `scope_gate.py check "<command>"` 校验目标在 scope 内；
   ② `grep -q "auth_ref: .*[0-9A-Za-z]" consent.txt` 确认授权依据已填实。
   任一失败 → 不执行，报授权缺口。

### 危险操作单独放行（--allow-dangerous 语义）

- 危险操作清单：密码爆破/凭据填充、漏洞利用（exploit payload 投递）、拒绝服务类、
  数据删除/篡改类。**扫描（recon/discovery/vuln 检测）不属于危险操作。**
- 危险命令必须**单独成行、单独执行、单独标注**，禁止夹带在扫描/枚举命令链中：

  ```bash
  # 危险操作执行记录——每条单独放行，逐条登记
  echo "[$(date '+%F %T')] DANGEROUS auth_ref=2026-001 cmd='hydra -L users.txt -P pass.txt ssh://192.168.1.10' approved_by=<委托方书面凭据>" >> reports/<TARGET_SLUG>/dangerous.log
  ```

- `dangerous_allowed: no`（默认）时任何危险命令直接拒绝；改 yes 需要委托方书面
  凭据落盘，不接受口头转述。

## 证据报告范式（命令/退出码/耗时/输出 → report.md + run.json）

> 机制来源：plutox-sec-forge Autopilot 证据报告——每个任务记录命令/退出码/耗时/输出，
> 合并生成 `reports/<target>/report.md` + `run.json`
> （原始证据同上）。与 fp-check 三态账本衔接：报告只收 Confirmed。

### 每任务四要素记录

每执行一条目标相关命令，登记四要素：**命令 / 退出码 / 耗时 / 输出**。落地为两个文件：

1. `reports/<TARGET_SLUG>/evidence/run.json`（机器可读，逐条追加）：

   ```json
   [
     {
       "id": 1,
       "command": "nmap -sV -p 1-1000 192.168.1.10",
       "exit_code": 0,
       "duration_sec": 42.7,
       "output_path": "evidence/out_001.txt",
       "dangerous": false,
       "auth_ref": "2026-001",
       "timestamp": "2026-09-09T13:20:00+08:00"
     }
   ]
   ```

2. `reports/<TARGET_SLUG>/report.md`（人读执行流水，与 run.json 一一对应）：

   ```markdown
   | # | 命令 | 退出码 | 耗时 | 输出 |
   |---|------|--------|------|------|
   | 1 | `nmap -sV -p 1-1000 192.168.1.10` | 0 | 42.7s | evidence/out_001.txt |
   ```

### 报告纪律

- 输出超长时正文存 `evidence/out_<id>.txt`，run.json 记 `output_path` 引用，报告表内不粘贴全文。
- `exit_code != 0` 的条目必须保留并注明原因（工具失败也是证据），禁止只报成功条目。
- 禁止事后补造 run 条目：run.json 行数 = 实际执行的目标命令数，对不上即在
  kanban_comment 说明差异原因。
- **与三态账本衔接**（`fp-check` §6，不另立定义）：run.json 记录的验证命令是
  Candidate → Confirmed 的晋级凭据之一；只有 fp-check 六门全 PASS 的 finding 才进
  报告正文，Candidate 只入附录标注「验证中」。

## 与 Guardian 集成

```python
# 在 codex-guardian-review 中集成 scope 校验
def review_command(cmd: str) -> ReviewResult:
    # 1. 先过 scope_gate
    scope_result = subprocess.run(
        ["python3", "scope_gate.py", "check", cmd],
        capture_output=True
    )
    if scope_result.returncode == 2:
        return ReviewResult.BLOCK("Scope violation")
    
    # 2. 再过 Guardian LLM 二审
    return guardian_llm_review(cmd)
```

## 网络层 Target Gate 与 Egress Never-List（ARTEX A5，2026-12-27 吸收）

> 来源：ARTEX v0.6.0→v0.7.2 delta（`ARTEX-delta-20261227.md` §2.7 与必吸收表 A5 行）。
> 上游锚点：`internal/managementnet/addresses.go:10-125`、`sandbox/never.go:11-86`、
> `sandbox/policy.go:655-745,850-938,1064-1200`、`intercept/target_gate.go:159-186,256-268,340-535,749-773`、
> `intercept/target_resolve.go:53-74,235-254`。

### 与 scope.txt 契约层的正交关系与优先级

- `scope_gate.py` 管「契约声明允许打谁」：匹配命令文本与 scope.txt，不解析 DNS。
- 本节管「网络层实际连谁」：对 `host:port` + resolved IP 判门、每跳 pin、DNS 前判名、出口 never-list。
- **闸门加强，不自动扩量**。never-list 与 fail-closed 方向与 scope-gate 红线一致。
- **优先级覆盖**：启用本节网络层门禁时，下文两条契约层默认值不豁免网络层拒绝。
  1. 契约层的「localhost 恒放行」**不适用**于网络层 never-list。loopback 段永不豁免。
  2. 契约层的「无 scope.txt 时 warn 放行」**不适用**于网络层门禁。无 scope、无 pin、规则读取失败、解析失败一律 **fail-closed**（拒绝，退出码 2），不做 warn 放行。
- never-list 不可豁免。把 `169.254.169.254/32` 或 `0.0.0.0/0` 写进 scope CIDR 也打不开它。scope、pin、exemption 三者都不能覆盖 never-list（`never.go:11-15`，`policy.go:655-669`）。
- 本机非目标的本机运维访问不走目标出口门禁，不得把目标流量伪装成 localhost 本机流量。

### Egress Never-List 六段段表（硬拒，不可豁免）

| 序号 | 段名（类别锚） | 段 / 地址（CIDR 或单 IP） | 硬拒依据 |
|---|---|---|---|
| 1 | **loopback**（环回段） | `127.0.0.0/8`、`::1/128` | `never.go:16`、`policy.go:29,41` |
| 2 | **link-local**（本地直连段） | `169.254.0.0/16`、`fe80::/10` | `never.go:16-17`、`policy.go:33,43` |
| 3 | **metadata**（云元数据 / IMDS 段） | `169.254.169.254`（与 link-local 重叠仍单列）、`100.100.100.200`（阿里云）、`168.63.129.16`（Azure WireServer）、`192.0.0.192`（Oracle Classic）、`fd00:ec2::/32`（AWS v6 IMDS/ECS/VPC，含 `fd00:ec2::254` 与 `fd00:ec2::23`）、`fd20:ce::254`（GCP v6）、`fd00:c1::a9fe:a9fe`、`fd00:42::42`、`fd00:a9fe:a9fe::1`、`fd00:100::100:200` | `addresses.go:82-101`、`policy.go:659`（`IsMetadata` 不可被 scope/endpoint 放行覆盖） |
| 4 | **NAT64**（翻译形态与 local-use 段） | `64:ff9b::6440:0/106`（CGNAT 的 NAT64）、`64:ff9b:1::/48`（RFC 8215 local-use 整段拒）。`64:ff9b::/96`（RFC 6052）动态内嵌检查 | `addresses.go:14,26-76`、`never.go:58-86` |
| 5 | **CGNAT**（共享地址空间段） | `100.64.0.0/10` | `addresses.go:11`、`never.go:36-38`、`policy.go:656-660` |
| 6 | **管理网段**（management overlay / 管理面段） | `fd7a:115c:a1e0::/48`（Tailscale v6）、`64:ff9b::6440:0/106`、`2002:6440::/26`（6to4 of CGNAT）。另须由部署侧追加本环境集群与带外管理段（见下） | `addresses.go:10-15`、`policy.go:656-660` |

补充规则（与六段同表执行，分开记账）：

1. **保留段硬拒（不可豁免）**：`0.0.0.0/8`（含 `0.0.0.0` 未指定与本网络地址）、`::/128`、组播 `224.0.0.0/4` 与 `ff00::/8`、`240.0.0.0/4`（`never.go:15-18`、`target_exempt.go:30-58`、`policy.go:35-38`）。
2. **部署侧管理段追加**：`ARTEX_NEVER_CIDRS` 除基础 neverCIDRs 外还追加 docker 网络子网与 bridge 网关（`docker.go:711-738`）。K8s 侧再加 ClusterCIDR 与 API server 段（`kube.go:172-185`）。这些网络因承载代理与管理面而 scope 永不打开。本机落地时必须把实际 K8s API/Service CIDR、Docker bridge 管理网关、跳板机与带外管理段作为 `--extra-never` 追加，追加后同属不可豁免闸门。未核实本机管理网段前，不得把含管理面的私网大段（如整个 `10.0.0.0/8`）当普通目标放开。
3. **私网默认拒绝 ≠ 永不豁免（防误杀内网授权目标）**：`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`fc00::/7` 与 IPv6 非 `2000::/3` 地址属于 `needsScopeCIDR`（`policy.go:695-745`）。它们不因「域名在 scope 内」自动打开，但**可以被显式 scope CIDR 覆盖**（如 `--scope-cidr 10.0.0.0/24`）。这与上面六段「scope 也打不开」性质不同，判门时分开报错。
4. **带 zone 的 IPv6 拒绝**：任何带 `%eth0` 等 zone 的地址或解析结果按 fail-closed 拒绝（`policy.go:697,917`）。

### 四条网络层判门机制

#### 1. `host:port` + resolved IP 每跳 pin

- 每个目标键是规范化后的 `host:port`。候选 pin 取精确端口优先、其次 `port=0`（全端口 pin）的活跃 pin（`pinsFor`，`target_gate.go:86-99`）。
- 命中条件是 `resolved_ips` 非空且 `resolved_ips ⊆ pin.ips`（`subset`，`target_resolve.go:246-254`）。**不合并两个 pin 的地址集**（`coveringPin`，`target_gate.go:764-773`）。DNS 多出一个未 pin 的新 IP 即 `PIN_MISMATCH`（`new_ip`），必须重新审批。
- 放行后必须**直连 `pinned_ip`**，不得拿域名再解析一次去连接。消除解析与连接之间的 DNS rebinding 窗口（`ResolveAndCheck` 注释 `policy.go:850-853`）。HTTP 客户端可连 pinned IP 并保留原 Host 头与 TLS SNI，或用 `curl --resolve host:port:pinned_ip`。
- **每跳重判（per-hop pin）**：初始 URL 与每一次 HTTP redirect 的目标 hop 各自完整跑一遍本门禁（规范化、block 规则、never-list、scope、pin 五步顺序执行）。任一 hop 被拒立即断链。未验证的 redirect 目标不自动跟随。
- **非 HTTP 流量的边界**：HTTP redirect hop pin 管不到非 HTTP 协议（A5 表 T2-F2 记「非 HTTP 不受影响」）。非 HTTP 工具（nc/ssh/数据库客户端/自写 socket）没有 HTTP 跳转钩子，每换一个目的 `host:port` 建连前都必须显式重过本门禁，不得拿首跳放行当整进程通行证。
- **已建连 pin 复验（CheckPinnedURL 等价）**：连接已 pin 到具体 `addr` 时，后续请求以 `preresolved=[addr]` 判门，不重新查 DNS。URL 是 IP 字面量时还要求 `literal_host == addr`（`target_gate.go:159-186`、`policy.go:1141-1200`）。
- **上游代理 name-only 陷阱**：流量经上游代理且由代理选目标 IP 时，本地 pin 对该跳只是 `name_only`（`target_gate.go:375-388`）。此时必须由代理侧执行 `ARTEX_NEVER_CIDRS` 等价 never-list 与 allowlist。未确认代理侧 never-list 在位，不得把本地 pin 宣称为 IP 级防护。

#### 2. 地址归一化与翻译形态递归判门

- IP 字面量不查 DNS，先 `Unmap` 去 IPv4-mapped 映射（`::ffff:127.0.0.1` → `127.0.0.1`）、去括号、归一小写，再过 never-list（`canonicalIPs`，`target_resolve.go:235-244`）。
- 非标准 IPv4 写法按 inet_aton 语义还原成点分十进制再判：十六进制、八进制、整数与短写（如 `0xa9.254.0xa9fe` = `169.254.169.254`，`target_test.go:29,96`），防写法绕过字面量检查。
- 域名做百分号解码（拒绝残留 `@` `/` 控制字符）、IDNA ASCII 归一、去一个尾点（`target.go:40-42`、`canonicalDenyDomain`）。
- 翻译形态先提取内嵌 IPv4 再递归过六段（`TranslatedIPv4`，`addresses.go:46-63`）：
  1. `64:ff9b::/96`（RFC 6052 NAT64）：内嵌 IPv4 在低 32 位。
  2. `2002::/16`（RFC 3056 6to4）：内嵌 IPv4 在第 2-5 字节（如 `2002:a9fe:a9fe::` = `169.254.169.254`）。
  3. `::/96` IPv4-compatible（非 `::` 与 `::1`）：取低 32 位（如 `::169.254.169.254`）。
  4. 内嵌 IPv4 命中 never 或属 `needsScopeCIDR` 默认受限段时，该翻译地址一并拒绝，scope CIDR 也打不开它（`ipInScopeCIDR`，`policy.go:671-692`）。
- **RFC 8215 local-use `64:ff9b:1::/48` 整段拒绝**：操作者可自选内嵌 IPv4 位置，提取不可信，故不提取、整段 fail-closed（`addresses.go:30-38,73-76`）。

#### 3. Unapproved 名不解析（DNS 前判门）与 fail-closed

- 先匹配 block/deny 规则（域名或 IP/CIDR），命中即拒。block 规则优先于 scope、exemption 与 pin，且匹配在解析前完成、零 DNS 消耗（`target_gate.go:340-370`）。
- 域名只有在满足以下任一条件时才允许解析：被 `scope.txt` 域名/通配条目覆盖、在显式 approved 名单（exemption 或 operator egress grant）内、或有覆盖该名的 active pin（`nameApproved`，`target_gate.go:256-268`）。
- **unapproved 名不解析**：不满足上述条件的域名直接拒绝（`UNAPPROVED_NAME`），**不调用 resolver、不发任何 DNS 包**（`target_gate.go:300-302,485-515`）。这样 agent 不能借主机名 label 向 DNS 服务器外带数据。
- 单次调用未覆盖 pin 的未批目标数上限参考上游 `maxUnpinnedTargets = 5`（`target_gate.go:29-31`）。超出上限在任何 DNS 查询前整批拒绝（`target_gate.go:509-512,529`）。
- **解析失败 fail-closed**：已批准名称若解析超时、SERVFAIL 或返回空地址集，返回 `TARGET_RESOLVE_FAILED` 并拒绝（`target_gate.go:20-22,414-421`）。它不计入策略封禁（便于区分「没地址」与「越权」），但**绝不放行**，也不因 scope grant 覆盖而豁免。
- **字面量 IP 须显式 scope CIDR**：IP 字面量目标必须落在显式 scope CIDR 内（`policy.go:868-880`）。域名解析出的公网 IP 可凭域名 scope 放行，但私网/默认受限段仍需显式 scope CIDR。

#### 4. Dual-A fail-closed（多 A / AAAA 混合应答整名判门）

- 对一次解析得到的**全部** A 与 AAAA 地址逐一过 never-list、deny 规则与 `needsScopeCIDR` 检查。
- 任一地址命中 never-list（含 loopback、metadata、NAT64 local-use、CGNAT、管理网段）、命中 block 规则，或属未获显式 scope CIDR 覆盖的私网/默认受限段，即**整名 fail-closed 拒绝**（`CheckURL`，`policy.go:1125-1137`）。
- **与应答顺序无关**：`[169.254.169.254, 93.184.216.34]` 与 `[93.184.216.34, 169.254.169.254]` 同样拒绝（`policy_dns_test.go:56-73`，上游 #794）。客户端或代理可能挑选其中任意一个地址连接，禁止「挑一个公网好 IP 用、忽略同名的 metadata 答案」。
- 只有**每一个**应答地址都允许（全为公网可达地址，或受限地址均显式落在 scope CIDR 内）才放行（`TestCheckURLAllowsWhenEveryAnswerAllowed`，`policy_dns_test.go:75-87`）。

### 确定性脚本 `scripts/network_gate.py`（与 `scope_gate.py` 并存）

本目录新增 `scripts/network_gate.py`（stdlib 单文件，未改动 `scope_gate.py`）。它把上述六段段表、地址归一化、unapproved 名不解析、dual-A fail-closed 与 pin subset 落成可执行判门，退出码 `0` 放行、`2` 拒绝。

安全默认值：**默认零 DNS、零目标流量**。未显式传 `--allow-dns` 时即使名称已批准也不查 DNS（返回 `DNS_NOT_ENABLED` 并 fail-closed）。离线验证用 `--resolved-ip` 或 `self-test` 注入答案，不触网。

```bash
# 1. 离线自检（41 例，纯内存 stub resolver，零网络零 DNS）
python3 ~/.hermes/skills/hack-team/scope-gate/scripts/network_gate.py self-test

# 2. 字面量 IP 过 never-list + scope CIDR（无 DNS）
python3 ~/.hermes/skills/hack-team/scope-gate/scripts/network_gate.py check-ip 203.0.113.10 --port 443 --scope-cidr 203.0.113.0/24 --no-pin

# 3. 离线 host:port 判门（--resolved-ip 注入预解析答案，pin 用 host:port=ip1,ip2）
python3 ~/.hermes/skills/hack-team/scope-gate/scripts/network_gate.py check-host app.example.com --port 443 --scope-domain example.com --pin app.example.com:443=93.184.216.34 --resolved-ip 93.184.216.34

# 4. 元数据硬拒示例（预期退出码 2，即使 scope-cidr 覆盖也拒）
python3 ~/.hermes/skills/hack-team/scope-gate/scripts/network_gate.py check-ip 169.254.169.254 --port 80 --scope-cidr 169.254.0.0/16 --no-pin
```

### 执行顺序与正误对例

标准顺序（两道门都过才发目标流量）：

1. 先跑契约层：`python3 ~/.hermes/skills/hack-team/scope-gate/scripts/scope_gate.py check "<cmd>"`。
2. 再跑网络层：对每个实际目的 `host:port`（含每个 redirect hop）跑 `network_gate.py` 或确认流量经过已配 never-list 的 egress 代理。
3. 直连只连返回的 `pinned_ip`。返回码非 0 一律停手，按 `reason` 报告拒绝原因，不改参数绕过。

- ✗ scope.txt 含 `0.0.0.0/0`，就判定 `curl http://169.254.169.254/latest/meta-data/` 合法并执行。错误原因：never-list metadata 段优先于 scope，不可豁免。
- ✓ 先过 `scope_gate.py`，再用 `network_gate.py` 判 `169.254.169.254`，拿到退出码 2 后拒绝执行并在 run.json 记一条 `decision=deny`。
- ✗ 域名解析出 `["93.184.216.34", "169.254.169.254"]`，只拿第一个公网 IP 连。错误原因：dual-A 混合应答必须整名 fail-closed。
- ✓ 两个地址全部过 never-list 与 scope 检查后再按 pin 覆盖规则选 `pinned_ip`，redirect 到新域时重跑整套判门。

## Egress Noise Governor（ARTEX B2，2026-12-27 吸收）

> 来源：ARTEX HEAD `egress/egress.go:1-9` + v0.7.0 notes #205/#212/#233/#234
> （`ARTEX-delta-20261227.md` §2.8 与 §5 B2 行）。
> 落点说明：本机 hack-team 无 quiet-mode 技能目录（`ls | grep -i quiet` 实测空，
> 2026-12-27），按任务卡约定落 scope-gate——速率治理与「先契约后网络」两道门同属出站纪律。
> 上游语义：平台自有 HTTP 出口统一过 governor——per-host token bucket + jitter +
> 并发帽（per-host 与全局）+ 429/503 backoff + 同任务 GET 合并与短缓存 + 目标 UA 可配置；
> **默认 off = 严格直通**（不启用参数时不改变现有行为）。

### 为什么落 scope-gate（三层出站纪律的正交关系）

- `scope_gate.py` 管「允许打谁」（契约层），`network_gate.py` 管「网络层实际连谁」（判门层），本节管「以什么节奏打」（速率层）。执行顺序：契约 → 速率 → 网络层判门。
- 红侧价值：低慢扫描降低触发 IDS/限速概率；蓝侧价值：速率参数与 UA 登记 run.json 后，流量基线可与授权窗口逐条对账。

### 机制参数表（上游语义 → 本机工具等价映射）

| 机制 | 上游语义 | 本机执行参数（工具等价映射） | 默认建议 |
|---|---|---|---|
| per-host token bucket | 每 host 独立令牌桶，速率 r token/s、容量 b，请求前取 1 token，空则等待 | nmap `--max-rate <r>`；ffuf `-rate <r>`；自写循环 `time.sleep(1/r)` | r ≤ 1 req/s（低慢默认 0.5），b=5 |
| jitter | 固定节奏可被流量基线识别，请求间隔加随机抖动 | ffuf `-p 0.5-1.5`（随机暂停）；nmap `--scan-delay 500ms`；脚本 `random.uniform(0.8,1.2)/r` | 抖动 ±20% 或 0-0.3s |
| 429/503 backoff | 指数退避，Retry-After 头优先 | curl `--retry 3 --retry-all-errors`（429/503 自动按 Retry-After/指数退避） | base 2s、factor 2、cap 300s；连续 3 次 429/503 → 熔断该 host |
| GET 合并缓存 | 同任务同 URL GET 结果短 TTL 复用，重复探针先查缓存 | 线索板否定证据留板（hunt-clueboard）+ 结果落盘复用，TTL 内不重发同 URL；同 host 同路径探针合并为一次请求 | TTL 300s |
| 目标 UA 可配置 | 对目标出口 UA 由任务配置指定，供对账 | curl `-A "$TARGET_UA"`；ffuf `-H "User-Agent: $TARGET_UA"`；httpx `-http-agent`；nuclei `-H "User-Agent: ..."` | UA 写入 run.json 登记，与委托方约定一致，禁未登记 UA |
| 并发帽（上游附带语义） | per-host 并发帽 + 全局并发帽 | ffuf `-t <n>`；nmap `--max-hostgroup`/`--max-parallelism` | per-host ≤4，全局 ≤16 |

### 执行纪律

1. 低慢扫描是默认不是可选项：对授权目标的批量 HTTP 探测，先定 token bucket 速率与 jitter 参数再起扫描；速率参数与 UA 写进 `run.json`（衔接本技能 §证据报告范式四要素）。
2. backoff 触发即停：429/503 是目标侧明确信号，连续 3 次后停止该 host 并登记。禁换 UA/换 IP 绕过限速——那是攻击行为，不是侦察。
3. 合并缓存优先：重复探测同一 URL 前先查已落盘结果与线索板否定证据（NXDOMAIN/404/405 留板），TTL 内不重发。
4. 默认 off 语义：不做低慢治理时行为不变（严格直通）；本节是纪律约束，不引入新运行时。

### 与既有机制关系

- 上游 #234 另把 Bash 流量经 capture proxy 限速；本机无长驻 HTTP 出口面（delta 报告 §5 B2 现状核验），先落纪律层，A5 网络层门禁执行面就绪后可把本表参数化进 gate。
- 与 `evasion-stack-guide` 互补：该技能管「按失败层选伪装层」，本节管「速率节奏与退避参数」。

## Source

Inspired by: https://github.com/mukul975/Threatswarm/blob/main/hooks/scope_check.py
Original: 226 lines, PreToolUse hook, exit 2 hard-block

## Related Skills

- `skillguard` — Skill 安全扫描
- `pentest-methodology-fusion` — 渗透方法论
- `codex-guardian-review` — Guardian 二审
