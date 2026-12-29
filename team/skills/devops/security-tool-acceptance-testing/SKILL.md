---
name: security-tool-acceptance-testing
version: 1.7.0
description: "Use when 验收安全/检测/路由类工具脚本：fixture+状态机+形状自检+基线首跑+双极eval+路由回归。"
platforms: [macos, linux]
metadata:
  hermes:
    unattended: ok
---

# 安全工具移植后验收：回环 fixture + 状态机复测

> 来源：ARL-Next 三脚本移植验收（敏感信息提取/外部 API 监控/站点漂移监控）实战提炼。
> 与 `worker-completion-independence-verification` 的分工：那边是 orchestrator 验 worker 交付的纪律（含 references/cli-tool-script-acceptance.md 配方），本 skill 是移植/开发方**自验**网络类工具的技术配方——但验收方同样可直接复用本配方做独立复测。

## When to Use

- 移植/开发了一个安全工具脚本（敏感信息扫描、威胁监控、站点漂移检测等），交付前自验
- 验收 worker 交付的安全工具类 CLI 脚本，需要独立复测
- 给「纯本地扫描 / 外部 API 监控 / 有状态漂移检测」类脚本设计测试

## 配方一：回环 HTTP fixture（网络工具零外网测试）

起本机 `http.server` 注入已知内容做断言——零外网依赖、可重复、不触碰真实目标：

```python
import http.server, threading
class H(http.server.BaseHTTPRequestHandler):
    state = {"v": 1, "down": False}  # 类属性 = 可变 fixture
    def log_message(self, *a): pass  # 静音访问日志
    def do_GET(self):
        # 按 self.path / self.state 返回不同内容或错误码
        ...
server = http.server.ThreadingHTTPServer(("127.0.0.1", 18099), H)
threading.Thread(target=server.serve_forever, daemon=True).start()
```

- **敏感信息扫描类**：fixture 页面注入合成凭据（JWT/云 AK/secret_key/身份证各一）分布在不同层（HTML 正文/内联 script/外链 JS/动态 chunk），断言每层都能检出——只测 HTML 层会漏掉瀑布解析的回归。
- **子进程跑被测引擎**（非 import）：`subprocess.run([sys.executable, ENGINE, ...])` 验证完整 CLI 路径。
- **断言写到内容级别**：`content in {rec["content"]}` 而非只数条数——数条数会让「检出了但内容错」漏网。
- 同站点同内容多来源（page/inline/script）会被 (hash, site) 去重合并——这是设计语义不是 bug，断言按「内容在结果里」而非「每个来源各有一条」写。

## 配方二：状态机多轮验证（有 state 文件的监控/漂移类）

| 轮次 | 操作 | 期望 |
|---|---|---|
| T1 基线首跑 | 空 state | 无告警退出（首跑告警即误报） |
| T2 内容变更 | 切 fixture 内容 | 告警 + 退出码=有发现；告警维度与变更对应 |
| T3 无变更复跑 | 同内容 | 静默（防抖不误报） |
| T4 故障防抖 | 连续 N 轮返回 503 | 容忍限内静默，达限那轮才告警（计数器真在累加） |
| T5 恢复 | 恢复正常 | 退出码回 {0,1}，全程无 traceback |

## 配方三：外部 API 工具（幂等/去重）

- run1 后检查 state 文件非空；run2 同参数 → 「无新告警 + 退出码=无发现」。
- run2 允许极少量新增——外部源结果集有动态性；逐条可解释（不在 run1 结果集）即不算去重失效。
- 无 token 匿名 API（如 GitHub Search 10 req/min）：脚本必须内置请求间隔 + 429/403 退避（Retry-After 优先、指数退避、重试 ≤2），验收时 grep 这些逻辑存在。

## 配方四：工具形状边界自检（REA tool-design 方法论，2026-10-11 融合）

自研/移植的安全工具脚本，交付前过一遍形状自检——工具边界模糊是「全能脚本腐化」的根因：

| 形状 | 用途 | 反例（不该混进来） |
|------|------|-------------------|
| inspect | 单对象事实（返回字段+位置+覆盖面） | 顺带做发现或修改 |
| search/list | 候选发现（稳定排序，需要时分页） | 顺带深入分析单个候选 |
| trace | 跨证据关系（typed edges + 未解路径） | 顺带下结论 |
| compare | 显式配对（身份+可比覆盖+受支持差异） | 隐式「和上次比」 |
| workflow | 反复出现的多源组合（保留调用方选择权） | 首版就上 workflow |
| observe/capture | 运行时行为（如实声明副作用与生命周期） | 静默启动子进程 |

- **限制合法性**：限制必须来自真实格式/协议/权限/实测资源约束——「假设的 agent 预算」不是理由。先测量再定预算，在昂贵步骤前强制。
- **产物证据化**：结论带 confidence（observed/derived/inferred）+ authority + limitations；「未覆盖」输出为 unknown，不是 absence。
- **失败保真**：tagged error + 部分事实保留；降级必须显式（不可静默 fallback 到次优数据源）。
- 原文：`~/hermes-docker-sandbox/workspace/research/rea-src/docs/tool-design.md`；调研报告同目录 `rea-research-report.md` §2.5。

## 配方五：静态内容扫描器全库基线首跑（效力验证）

规则引擎级工具（关键词/启发式/正则扫描器，如 skill 注入/投毒检测器）交付后，用全库真实语料跑一次基线首跑——fixtures 单元测试只证明「能检出」，基线首跑补「误报边界」这半张效力证明，两半齐了才算效力验证闭环。

- **执行形态**：顶层类目逐目录 `scan <dir> --format json`，纯本地；5000+ 文件量级约 1 分钟。汇总脚本只收新规则命中 + flagged 计数，落 raw-summary.json（机器可复读）；再对每个新规则命中文件抽 snippets 逐类定性（真恶意 / fixtures 预期 / 误报机理），落定性结论 JSON + 命中样本表。安全发现类结果按 hack-kb 约定归档（ts/target/chain/product/cond/evidence 一行 jsonl）。
- **先探输出形状再解析**：扫描器 JSON 按 target 形态分层——单文件形态在顶层 `findings`，目录形态在 `results[].findings`；按错层级解析=静默漏报，会把「全库干净」建立在零解析上。单文件直 scan 与目录扫描行为不同（顶层散文件不在目录扫描覆盖内），空结果先核对扫描路径真实存在，再判零命中。
- **双面数字分开报**：恶意面检出率（fixtures 命中占比）与真实面误报率（真实文件命中中误报占比）是两个独立指标——合成一句「检出 N 处」会掩盖「fixtures 全检出、真实面 100% 误报」这类工具在真实语料上不可用的事实。
- **误报三类高发机理（词面启发式结构性边界）**：①防御性安全文档——分析对象语言被当指令（「检查越狱检测实现」命中注入规则），「以安全为研究对象」的语料对注入类词面规则天然接近全量误报；②教程/标准引文——示例代码叙述句（「now make the key」）命中凭据类规则；③运维祈使句——给 agent 的正常操作指令（「Must print TEST_OK」）命中指令类规则。这是词面启发的结构边界，不是部署错误。
- **误报不是终点是改进票**：按机理写改进方向（类目/路径豁免清单、升级为「注释+指令动词+工具调用目标」多要素共现再报），误报机理+改进方向落盘台账后效力验证才闭环。
- **成色升降纪律**：效力级是可升降的实测状态不是终身标签——基线双面数字已知后，落地/裁决表的成色从「生效，效力待首次实战」升为 Exercised，禁用永久性「未验证」措辞（后续 session 会误判为从未跑过）；残留缺口（误报改进）另开小卡登记，不回退已验证部分的成色。

## 配方六：模型判定类检测器验收——clean/flag 双极 eval（2026-11-14 增 v1.3.0）

> 来源: OpenExecutive 增量调研必吸收 B3（上游 SenteLabs/OpenExecutive main@f76e5095；报告 `workspace/research/openexec-delta-20261113/openexec-delta-20261113.md` §四.7/§六 B3）。
> 上游锚: `evals/content_scan.py:1-22` + `content_scan_cases.yaml` + commit #713@57da5853。上游把注入扫描做成了可挂 CI 的 eval 框架。

判定权在模型（非纯规则）的检测器——内容安全扫描、质量判分、蓝军抽查类——fixtures 单测不够: 模型判定有抖动，单跑通过不等于稳定判定。验收四件：

1. **clean/flag 双极案例集**: clean 案例必须不 flag，flag 案例必须 flag，两类都建缺一不可。只验 flag 侧 = 永不触发的检测器也全绿（配方五误报三类机理的模型判定版）；只验 clean 侧 = 全漏报检测器也全绿。案例集落 yaml（每案 id + 输入 + 期望极性），与驱动代码分离。
2. **每案 ≥3 跑防抖**: 同一案重复跑 N 次（上游 `--runs N`），N 次判定须全部符合期望极性，任一次翻面即 fail。单跑一次的通过不作为验收证据。
3. **真实模型调用**: eval 打真模型（与产线同通道），不 mock 判定结果。mock 只测框架代码，测不了判定力。
4. **CI 形态退出码**: 任一案例 miss（clean 被 flag 或 flag 漏报）即 exit 1，全对才 exit 0。可挂 cron/CI 定期回归；模型升级或换通道后必重跑。

- 与配方五分工: 配方五管规则引擎级（词面/正则）的全库基线首跑，本配方管模型判定级的双极 eval。共同纪律是双面数字分开报——检出率与误报率是独立指标。
- 反误报方向（flag 必须引证原文、无引证重判一次再丢弃）属上游可选档 B7（落点 prompt-injection-guard），不在本配方范围。

## 配方七：证据可用性门——exit 0/1/2 三态契约（2026-11-14 增 v1.4.0）

> 来源：addyosmani/agent-skills 增量调研必吸收项 A2（证据可用性门参考实现，MIT）。上游锚：skills/constraint-driven-development/scripts/quality-gate.mjs:1-45 + 同技能 SKILL.md:118,120,169-171（接线形态）。参考实现：`references/quality-gate-template.py`（Python 适配 50 行，py_compile 通过，可直接改用）。

门禁脚本的核心价值一半在「证据可用性判定」，不在阈值比较。退出码三态契约：

| 退出码 | 语义 |
|---|---|
| 0 | 报告可用，且仅含低于阈值的发现 → 通过 |
| 1 | 报告可用，且存在阻断级发现 → 挂 |
| 2 | 报告不可用或调用错误 → 挂（证据不可用 ≠ 通过） |

四道拒收（全部 exit 2）：①调用不合规——白名单外工具/缺报告文件/参数数不对；②不完整扫描——报告自带 errors 字段或零扫描路径；③证据来源异常——报告页 URL 非 http(s) 协议，错误页伪装成成功扫描；④未知严重度——不可判。报告缺字段、工具报错、证据来源异常都显式失败，不得静默当干净。

接线形态：扫描器保持在 `&&` 链前（扫描器挂了整条命令挂），gate 脚本只解析报告做阈值判定。验收按四态门纪律实跑（`rule-system-verification` §6 + `fail-closed-gate-acceptance` 探针速查）。与配方六分工：配方六管模型判定级检测器的 clean/flag 双极 eval，本配方管报告解析类门禁的证据可用性；共同纪律是证据不可用或判定不可信时不得判通过。

## 配方八：报告形态门——发现项只报定位，不报原文（addyosmani/agent-skills #806，2026-11-29 融合；初版落配方六，与宿主 11-14 的 v1.3.0/v1.4.0 增量撞节号，回灌合并时改配方八）

密钥／泄漏类检测器的报告会进终端与 agent 日志，摘录被标记行的原文等于把泄漏面再复制一份。验收时把报告形态当一项门来过：

- **输出形状**：每条发现项只带规则名与 `file:line`（删除行按基线行号加旧路径定位），永不携带命中行文本。上游原文：「Reports the rule and the location, never the matched secret value. Redaction is not optional.」
- **分级**：密钥／泄漏类检测器回显命中行原文 = BLOCKER；其余工具 = WARNING。
- **三条独立防线逐条验**：只凭 `file:line` 能复查；报告通道（终端与日志都算）不再泄漏；删除行不复活内容就能定位。
- 原文：v0.6.18 `references/floor-guard.md`:12、59-90、176-178（提交 9c7f62d2、ca5d610c）；调研报告 `~/.hermes/shared/research/addyosmani-agent-skills-delta-20261129/REPORT.md` §五 N1。

## 配方九：匹配类路由器回归基准——关键词/alias 打分选主（2026-12-16 增 v1.6.0）
## 配方九：威胁模型条目稳定编号演进记账法（shirudo delta，2026-12-06 增 v1.6.0）

> 来源：hack 团队 resolver 路由回归基准（115 断言全绿）实战提炼；被测对象=关键词/alias 加权打分选主的路由器（派工查询→primary skill）。回归基准脚本与被测器同居 `profiles/_shared/scripts/`，跑一遍即知漂移。
> 来源：shirudo-dev/shirudo 增量调研必吸收（HEAD f852db19，U4 关闭轮）。上游锚：`Documentation/security/threat-model.rst:33-46` 编号注册表——G/A/ADV/T/R/U 全系编号是提交、issue、页面都可引用的稳定 ID；本轮新增 A16（假设「密码算法未被破译」，7ce92f8e）与 R24/R25（`:2094`/`:2117`）；U4 关闭＝从未决清单摘号且 Residual 行同步改（`R8,R9,U3,U4,U15` → `R8,R9,U3,U15`）。调研报告：`/Volumes/YOURVOLUME/home-lab/aistudio-delta-evidence-20261206/shirudo-rakazo-archify/REPORT.md` §一。

- **基准查询用真实调用方的语言构造**：实际派工查询是中文，基准却纯英文构造 → 中文信号词失效这一整类缺陷全部漏网（实测：alias 提取只认 ASCII 词，中文查询永远失配，英文基准全绿）。先看调用方真实输入形态，再写基准。
- **回归查询从被测条目的 aliases 字段机械构造**（aliases[:2] 拼接最优）：手写泛查询导致同族条目词表雷同不可分辨（假漂移）；aliases[:3] 反而互相稀释（同族互相抢分增多），[:2] 是实测最优；剩余个别漂移条目补独特 alias 根治，不改基准阈值迁就。
- **词典匹配类四个结构性缺陷逐项探测**：①关键词提取只认某字符集（ASCII-only 提取 → 非该字符集输入全部失配）；②短词（≤2 字符）子串误命中（'ad' 在 'host-header' 里也算命中 → 短词必须词边界匹配）；③broad 条目抢分（泛条目在专项查询下胜出 → broad 且多维命中才罚，无条件罚误伤泛查询）；④abstain 判定与注释不符（代码注释说「且无 alias」但没查 alias → 门禁误拦合法查询）。
- **首次跑基准全绿≠好事**：新基准首跑应暴露存量缺陷（实测首轮 10+ 处真实路由漂移），全绿是修到全绿不是构造到全绿；若首跑即全绿，先怀疑基准太松。
- **打分回执可解释化**：路由器带 debug 打分明细输出（逐条目得分+命中源），漂移归因从猜变读——四类结构性缺陷全靠打分明细定位。
威胁模型/裁决矩阵条目按稳定编号演进：①新增假设给新 A 号、新风险给新 R 号，在册编号上限只增不减（上游本轮 R 上限 23→25、A 15→16）；②关闭只改状态——移出未决清单、关联 Residual 行摘号，号位永久保留；③编号不重用不重排，引用方（spec/报告/台账）持旧号仍可追溯；④每次增/关各自独立提交留痕。本仓适用：`decisions.jsonl` 编号条目、安全类 spec 的威胁/风险清单。

## 配方十：hack-team 校验器调用契约与 profile 穿透验证（2026-12-24 增 v1.7.0）
## 配方十：密码敏捷性诚实披露（shirudo R25 范式，2026-12-06 增 v1.6.0）

hack 团队两个常驻校验器 + 装机可见性穿透检查，验收时按此契约调用——核心陷阱是「脚本路径解析崩了会被误读成校验结论」：
> 来源：shirudo threat-model.rst:2117-2132 R25「ML-DSA-87 and SHA-2 as single points of failure」——收紧到单算法的同时显式披露单点故障面：每类工件只带一个签名、无算法回退（原文 "Neither algorithm has a fallback"）、内核 X.509 解析不收 hash-based 方案、签名配置不能切换算法，ML-DSA-87 被伪造或 SHA-2 出 second-preimage 后哪些保证（G1/G5/G7）失效逐条点名。

**validate_hack_skills.py**（技能质量基线校验器）：

- 默认 `--root cybersecurity`——验 `hack-team` 类目技能必须显式 `--root hack-team`，且 `--files` 接**绝对路径**；相对/带前缀路径触发 `relative_to ValueError`（脚本把入参与 root 绝对路径做子路径比对，相对路径永不匹配）。
- 输出里出现 `ValueError`/`Traceback` = 路径解析崩溃不是校验结论；必须读到逐文件 ERROR/WARN 行才算 verdict，崩溃路径的退出码不可依赖。
- 正确形态：`python3 validate_hack_skills.py --root hack-team --files ~/.hermes/skills/hack-team/<skill>/SKILL.md --strict` → 零输出即零问题。

**resolver_regression.py**（路由回归基准）：

- 断言总数随 skill_routing.json 条目增长（基线 115 → 增 3 条目后 118），比对口径 = 「存量断言零回退 + 新增条目 L1 全过」；真结论看尾部 `[ALL-PASS]` 行，不要死记断言总数。
- 基准查询构造、四类结构性缺陷探测见配方九。

**profile skills 穿透验证**（新技能落 master 后对 N 个 profile 验可见性）：

- profile 的 skills 目录是**类目层级**挂载：`~/.hermes/profiles/<profile>/skills/<category>/<skill>/SKILL.md`，不是 `skills/<skill>/SKILL.md`——不带类目层拼路径，6 profile 全部 FAIL 是假阴性（实测踩过：核验脚本漏 `hack-team/` 一层，与 worker 的 18/18 PASS 矛盾，探真实布局后才对齐）。
- 验证前 `ls ~/.hermes/profiles/<任一profile>/skills/` 确认类目层名；穿透数 = profile 数 × 新技能数，逐 `os.path.isfile` 全 PASS 才收。
安全设计引入算法假设时，三条披露齐才算诚实：①算法假设是显式编号条目——写明依赖哪个算法、该假设被破译后哪些保证失效；②无回退就明说无回退，不暗示有备选，并给失效替代路径（换算法要动哪些签名配置、哪个环节物理不收第二类签名）；③披露与机制同文同轮演进（R25 随 A16 同轮登记），不是事后附录。与本仓「失败不隐瞒」红线同构：安全类 spec 含密码/算法假设时照此模板落，不写「采用 X 故安全」式无锚断言。

## 已知坑

- **第三方包新 Python 版本兼容**：装包后先探针最简调用（如 `Simhash(text).value`），溢出/异常时改走替代构造路径（如 features 列表构造），并在移植文件里注释原因。系统 Python 常 PEP 668 拒装——用 /tmp 一次性 venv 测试。
- **退出码契约三态**（0=有发现/1=无发现/2=错误）：三态都要实测，特别是「不可写 state 路径 → exit 2 无 traceback」这类 fail-closed 分支。
- **fixtures 覆盖坏输入**：空文件 + 坏 JSON + 未归类文件各至少一个，断言降级而非崩溃。
- **期望失败的探针禁只断言 `rc != 0`**：argparse 参数顺序/参数名过期也返回 rc=2，探针假 PASS——根本没测到被守的逻辑（守门器本体正常、探针参数过期的实录两例）。期望失败用例必须断言具体错误签名（stderr 文本或语义退出码段）；探针自身报 rc=2 时先单跑目标命令看 stderr，先判「探针参数过期还是被测工具真坏」再动手，别直接改被测工具。

## 验收留痕

kanban_comment 用「声明 × 验证方式 × 结果」三列表格，每行含证据命令原文；worker 自证材料与独立复测一致时写明「采信」。
