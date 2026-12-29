---
name: wih-secret-hunter
description: "纯 Python Web 敏感信息提取引擎：JS chunk 4 级瀑布解析(HTML→Webpack/Vite/Next.js)挖掘云凭据/AK/JWT/身份证；v1.1 增水坑/第三方 JS 投毒 IOC 猎杀；v1.2 增 fetch/axios 接口候选静态提取(不发包)。来源 ARL-Next(GPL-3.0)。"
version: 1.2.0
author: Hermes Agent (ported from owl234/ARL-Next)
license: GPL-3.0
metadata:
  hermes:
    unattended: confirm
    tags: [recon, sensitive-info, js-analysis, cloud-credentials, wih, arl-next, watering-hole, ioc-hunt]
    source: "https://github.com/owl234/ARL-Next/tree/main/backend/app/services/wih"
    ported: "2026-09-08"
    scope: hack-recon 主用；hack-exploit/auditor 可复用
---

# WIH Secret Hunter — Web 敏感信息提取引擎

> 移植自 ARL-Next（ARL 灯塔现代化重构版）的纯 Python WIH 引擎，剥离 MongoDB/Celery 依赖，
> 引擎为 `scripts/wih_engine.py`（约 950 行，仅依赖 requests，PyYAML 可选）；v1.2 起多一个同目录模块
> `scripts/api_extractor.py`（静态接口候选提取，与上游同版原样移植），两个文件须一起分发。

## 机制（对应源码锚点）

| 能力 | 源锚点 | 移植锚点 |
|---|---|---|
| 4 级瀑布 chunk 发现：HTML→Next.js manifest→Webpack 3/4/5/Vite→generic 启发 | `services/wih/chunk_parser.py` | `WebpackChunkParser` (§5) |
| 39 条敏感规则：36 条内置（阿里/腾讯/京东/火山/金山/GCP/AWS AK ID、JWT、身份证、secret_key 键值对）+ 3 条水坑投毒 IOC（v1.1） | `dicts/wih_rules.yml`（38 rules） | `scripts/wih_rules.yml` + `WihRuleEngine` (§4) |
| 内置四规则 `ip`／`path`／`domain_url`／`ip_url`：规则条目早就在规则文件里，引擎到 2026-11-29 才补上提取分支（此前是死开关）；默认关闭 | `rule_engine.py:60-138、374`（9ab0d505） | `_extract_builtin_matches` + `BUILTIN_EXTRA_RULES` (§4) |
| 接口候选静态提取：从 `fetch`／`axios` 调用读出方法、原始路径、解析地址、行号；不执行脚本、不请求候选接口；默认关闭 | `services/wih/api_extractor.py`（f05d14dc） | `scripts/api_extractor.py` + `WihSecretHunter._collect_api_requests` (§6) |
| FNV-1a 64-bit 按 (hash, site) 去重（跨域同文件不误合并） | `services/wih/fnv1a.py` + `modules/wihRecord.py` | `fnv1a_64` + `WihRecord` (§2/§3) |
| 风险三级分级（CRITICAL/MEDIUM/LOW） | `modules/wihRecord.py:risk_level` | `WihRecord.risk_level` |
| exclude_rules 反误报（target/content/source/source_tag 四维） | `rule_engine.py:ExcludeRuleMatcher` | `ExcludeRuleMatcher` (§4) |
| 流式下载防 OOM（5MB 截断 + 30s Slowloris 超时 + 连续 5 错停） | `hunter.py:_safe_stream_get` | `_safe_stream_get` (§6) |
| 零依赖 YAML fallback 解析器（PyYAML 缺失自动降级） | `rule_engine.py:_parse_yaml_fallback` | `WihRuleEngine._parse_yaml_fallback` |

## 何时用

- 授权渗透测试的侦察阶段：从目标 Web/JS 资产挖掘泄露的云凭据、AK/SK、JWT、内网域名、身份证
- SPA 深挖：入口 HTML 只有一行 `<script src>` 时，靠 Webpack/Vite/Next.js chunk 瀑布自动展开动态 JS
- 已有站点列表（来自 subfinder/amass/httpx 产出的存活 Web 资产）后的敏感信息批扫
- （v1.1）授权资产是否被水坑化/第三方 JS 投毒：扫描命中投递域名、`VDGH_TOKEN_REF` 标记、`-temfp.js` 指纹脚本等 IOC

## 用法（copy-paste 可执行）

```bash
ENGINE=~/.hermes/skills/hack-team/wih-secret-hunter/scripts/wih_engine.py

# 基础扫描（默认 39 条规则；结果 JSON 落盘 + stdout 精炼摘要）
python3 $ENGINE --sites https://target.example.com --max-chunks 50

# 只看高危（stdout 过滤；JSON 仍全量）
python3 $ENGINE --sites https://target.example.com --min-risk CRITICAL

# 多站点 + 代理（Burp/HTTPX 抓包链）+ 自定义规则
python3 $ENGINE --sites https://a.example.com https://b.example.com \
    --proxy http://127.0.0.1:8080 --rule-file ./my_rules.yml --output recon/$APEX/wih.json

# 自检（9+3 断言全 PASS 才算可用）
python3 /tmp/test_wih_engine.py && python3 /tmp/test_wih_edge.py
```

退出码：`0`=有发现，`1`=无发现（fail-closed 语义，可接 evidence_gate），`2`=运行错误。

开启接口候选提取（v1.2）：复制一份规则文件，把 `api_endpoint` 改成 `enabled: true` 后用 `--rule-file` 传入。
随包的 `wih_rules.yml` 里这条规则默认关闭，不开时引擎行为与 v1.1 完全一致。

```bash
ENGINE=~/.hermes/skills/hack-team/wih-secret-hunter/scripts/wih_engine.py

# 开启接口候选提取：复制一份规则文件，只把 api_endpoint 一条改成启用（其余规则不动）
python3 - "$(dirname "$ENGINE")/wih_rules.yml" /tmp/wih_api_rules.yml <<'PY'
import pathlib, re, sys
src, dst = sys.argv[1], sys.argv[2]
text, changed = re.subn(r"(- id: api_endpoint\n\s+enabled: )false", r"\1true",
                        pathlib.Path(src).read_text(encoding="utf-8"))
assert changed == 1, f"应恰好改到 1 处，实际 {changed} 处"
pathlib.Path(dst).write_text(text, encoding="utf-8")
PY

python3 "$ENGINE" --sites https://target.example.com --rule-file /tmp/wih_api_rules.yml \
    --output recon/$APEX/wih_api.json
```

## 水坑/第三方 JS 投毒猎杀（v1.1.0 新增）

案例锚定：Sekoia 2026-11-04 披露的 APT29 移动端 n-day 水坑（三类感染向量：直接注入合法站点 /
AiTM 反代高仿真域 / 污染第三方统计脚本 Plerdy 一周），零点击投放纯 n-day 链窃取 Cookie/Wi-Fi
密码/全机数据。完整技术与 IOC 见 `references/wateringhole-apt29-202611.md`。

投毒 JS 五指纹（扫描判据）：

1. **加载器注入**：页面/库尾 `window.onload` → `createElement('script')` 动态外联投递域；
2. **大库尾部填充（反 LLM 分析）**：恶意代码附于 2.3MB 压缩 AngularJS 尾部（98% 死代码），
   意图撑爆 LLM 上下文窗口——本引擎纯规则提取不受影响；LLM 分析必须 tail-N-KB 分块 + 与纯净库 diff；
3. **指纹回传换 exploit**：指纹 JSON POST 后 `script.text = await res.text()` 直接执行响应体（零点击）；
4. **防重放标记**：固定硬编码 marker cookie（案例值 `VDGH_TOKEN_REF`）；
5. **固定外传特征**：统一 telemetry 端点 + 硬编码设备头（案例 `X-Device-Id`）。

接线：`wih_rules.yml` 的 `wateringhole_ioc_domain` / `wateringhole_vdgh_token` /
`wateringhole_temfp` 三规则命中 = **Candidate 级**，须人工回源确认（diff 纯净库 / VT / WHOIS）
后才入 findings（反幻觉纪律）。站点级用 `scripts/site_drift_monitor.py` 做第三方脚本突变基线告警
（simhash 距离>3）——Plerdy 式供应链投毒在页面层的表现即第三方统计脚本内容突变。

## 接口候选提取（v1.2.0 新增，默认关闭）

规则 `api_endpoint` 启用后，引擎对入口 HTML 的内联脚本和抓到的外链脚本各做一次词法分析，找出
`fetch(…)`、`window.fetch(…)`、`axios(config)`、`axios.request(…)`、`axios.get/post/…(…)` 调用里的
静态字符串地址，作为「接口候选」记录。来源 ARL-Next f05d14dc（`services/wih/api_extractor.py`，与上游
main 同版原样移植，文件指纹 `629cca15…`）。

- **只读不发包**：不执行 JavaScript，不向任何候选接口发请求。记录里的 `verified` 恒为 `false`，
  风险级固定为 `LOW`。它只说明「代码里写了这个地址」，不说明接口可达或有漏洞。
- **相对路径怎么解析**：以重定向后的页面地址加首个 `<base href>` 为基准。`fetch` 的相对路径按浏览器
  规则解析；`axios` 只在调用里写了 `baseURL` 时才解析，拼接保留 `/v1` 这类路径前缀，没写 `baseURL`
  的 axios 调用只保留原始路径，地址留空（全局默认值静态分析看不到，不猜）。
- **不推断的情况**：模板字符串带插值、变量拼接、展开运算符、配置里重复键、超过 512 个词元的调用，
  都跳过。注释、普通字符串、正则字面量里的 `fetch(` 不算调用。
- **去重**：身份是「站点＋请求方法＋原始路径＋解析地址」，同一路径的 GET 与 POST 是两条记录；
  `exclude_rules` 对接口候选照常生效（`id` 写 `api_endpoint`）。
- **上限与容错**：每站最多 200 条；提取过程出错只记一条告警，原有规则和脚本抓取不受影响。
- **输出**：记录多一个 `api_request` 字段（`method`／`path`／`url`／`client`／`line`／`verified`），
  `content` 形如 `GET https://example.com/api/users [path: ./users]`，`source` 带到行号。

守门测试 `team/tests/test_wih_api_extractor.py`（26 例）：规则关闭时新旧引擎输出一致；本机回环假站点
的端到端用例断言服务端只收到页面与脚本本身的请求。

## 与本机 hack 体系的接线

- **上游输入**：hack-recon 存活站点清单（`recon/$APEX/httpx_probed.txt`），逐行 URL 喂 `--sites`
- **下游输出**：JSON records 与 `evidence_gate.py` 同构（content/source 键）→ 直接作为 evidence 入库 `hack-kb/`
- **云凭据验证**：AK ID 格式命中后，配合 `_shared/scripts/verify_finding.py` 做执行级验证（ARL 原 verifier.py 仅做格式校验，主动云 API 验证需用户显式授权——遵守 constraint-policy 风险门）
- **Scope 门**：扫描前必须已固化 `scope.txt`（`_shared/constraint-policy.md` §二），禁止越界站点
- **CK 增量笔记**：webpack/sourcemap 还原细则、URL/IP/域名资产扩展、appid/appkey 凭证深挖 → `references/ck-recon-notes.md`（CK-Skills 增量融合 2026-11-09，来源与改名对照见该文件头部适配区）
- **n-day 补丁差分**：投毒链背后的 n-day 漏洞分析走 `patch-diff-exploit`（S4b 判据）；本 skill 只管投毒载体检测

## 红线

1. 仅限授权范围；每次运行前核对 scope.txt
2. 只做被动抓取与静态提取（正则与词法分析），**不做**主动云 API 凭据验证，**不向**发现的接口候选
   发请求（除非用户显式批准；可达性探测未放行）
3. 发现的凭据在报告中脱敏（保留前 8 字符 + hash），完整值仅存 evidence 目录

## 测试证据（2026-09-08 实测）

- 单测：本机回环 HTTP 假 SPA（注入合成 JWT/AK/secret_key/身份证）→ 9/9 断言 PASS
- 边界：Next.js `_buildManifest.js`→chunk 瀑布三层链路 PASS；exclude_rules 屏蔽后 exit=1 PASS；
  零依赖 fallback 解析默认规则（30 rules/2 exclude）PASS
- 已知语义：同一敏感值在同站点 page/inline 双来源时按 (fnv_hash, site) 合并保留单一记录（源设计如此，
  「跨域不误去重」指跨 site，非同 site 跨 source_tag）
- v1.1.0 增量验证（2026-11-13）：YAML 解析 39 rules（36 内置+3 水坑）PASS；3 条水坑规则对合成投毒样本正例命中 +
  对干净 JS 反例零命中 PASS（验证命令与输出见 <gap-id> 卡 comment）

## 修订记录

| 版本 | 日期 | 内容 |
|---|---|---|
| 1.0.0 | 2026-09-08 | 自 ARL-Next main 分支移植：hunter 265L + chunk_parser 293L + rule_engine 311L + fnv1a 46L + WihRecord + verifier 格式校验注释保留；Mongo/Celery/Config 剥离 |
| 1.1.0 | 2026-11-13 | 夜间差距融合（<gap-id> / <card-id>）：新增「水坑/第三方 JS 投毒猎杀」——wih_rules.yml +3 条 IOC 规则（wateringhole_ioc_domain/vdgh_token/temfp）+ SKILL 五指纹节 + 案例 references/wateringhole-apt29-202611.md；案例源 Sekoia APT29 n-day 水坑（2026-11-04 披露），含反 LLM 上下文填充对抗技巧与对策 |
| 1.2.0 | 2026-11-29 | 调研卡 <card-id>（ARL-Next v1.3.0→v1.5.2 增量）两项落地。①引擎同步（上午已改，本版补记说明书）：内置四规则 `ip`／`path`／`domain_url`／`ip_url` 补上提取分支（上游 9ab0d505），会话恒不信任环境代理与 netrc（426eaf49）。②静态接口候选提取（上游 f05d14dc，可选项 S3，用户裁决只做这一项）：`scripts/api_extractor.py` 原样移植＋`wih_engine.py` 接线＋规则 `api_endpoint` 默认关闭＋守门测试 26 例（含本机端到端「不向候选接口发请求」断言）。可达性探测（S4）会让工具主动发包，未放行 |
