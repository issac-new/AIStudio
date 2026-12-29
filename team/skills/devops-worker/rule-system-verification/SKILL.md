---
name: rule-system-verification
description: "规则系统验收方法论：双态 fixture（violating/compliant）+golden-vector 基线+环境 SKIP 如实登记。用于测试 skill/门禁/hook 等规则系统的行为等价。"
version: 1.2.0
metadata:
  hermes:
    unattended: ok
    tags: [devops, verification, fixture, golden-vector, testing-methodology, swarm-yuan-fusion]
    related_skills: [evaluating-llms-harness, loop-engineering-gates, test-driven-development]
---

# Rule-System Verification（规则系统验收方法论）

> 来源：swarm-yuan `/verifier/v1/`（双态 fixture + golden-vector + cli A/B 字节级等价 + SKIP 如实登记），适配 Hermes skill/hook/门禁的测试。
> 定位：**完成时防线**——Hermes 有模型评测（evaluating-llms-harness），缺**规则系统的行为等价验收**方法论，本 skill 补上。

## 触发条件 / When to Use

- 新写或修改任何"规则系统"：precheck 门禁脚本、skill 中的验证逻辑、hooks、kanban 内核校验
- 规则系统升级后需要回归验证"行为没变/按预期变"
- worker-tester 验收规则类产物时

## 核心内容

### 1. 三板斧

| # | 机制 | 说明 |
|---|---|---|
| 1 | **双态 fixture** | 每个规则配两个 fixture：`violating/`（违规则，期望 exit 1/报告失败）+ `compliant/`（合规则，期望 exit 0/通过）。只测 compliant 等于没测——规则可能对一切都放行 |
| 2 | **golden-vector 基线** | 关键输出（退出码向量/报告摘要）固化成基线文件。变更基线必须**单行说明理由 + 链 commit**，不得静默改值 |
| 3 | **环境 SKIP 如实登记** | 环境不满足导致的跳过**不记为通过**，单独登记 SKIP 及原因 |

### 2. 双态 fixture 目录约定

```
tests/
├── fixtures/
│   ├── violating/      # 违反规则的输入
│   │   ├── case-01-<name>/
│   │   └── ...
│   └── compliant/      # 符合规则的输入
│       ├── case-01-<name>/
│       └── ...
└── golden/
    └── exit-codes.vector   # 每行: <case-path> <expected-exit-code>
```

运行契约：
- violating 用例全 exit≠0 → 规则的"拒绝力"验证
- compliant 用例全 exit=0 → 规则的"放行力"验证
- 两个维度都绿才算规则健康

### 3. golden-vector 纪律

- 基线文件纳入版本控制
- 修改基线的 commit message 必须单行说明：`bump golden: case-03 now exits 2 because <理由>`
- diff 中基线变更无对应说明 → 审查直接打回
- 回归记录**只增不改**：历史结果追加，不改写（与 memlog 不变量同构）

### 4. SKIP 登记格式

```
SKIP <case> | reason: <环境缺什么> | detected_at: <时间>
```

- SKIP ≠ PASS，汇总时单独计数
- CI 中 SKIP 率 >20% 触发告警（规则没有被真实验证）

### 5. 与行为等价的 A/B 验证（规则系统重写时）

新旧实现并行跑同一 fixture 集，输出字节级对比：
- 完全一致 → 重构安全
- 差异逐个裁决：预期变化（更新 golden + 说明）/ 意外回归（修）

### 6. 四态门验收纪律（双态→四态扩展，2026-11-14 增 v1.1.0）

> 来源：addyosmani/agent-skills 增量调研必吸收项 A1（四态门验收纪律）。上游锚：skills/constraint-driven-development/SKILL.md:189-191,310 + PR #694（commits ba3d99e/afcafdf）。

板斧 1「双态 fixture」的完整形态是**四态**。称某条规则 enforced 前，用真实 CI 命令把四种状态各跑一遍：

| # | 状态 | 期望 | 双态测不出的盲区 |
|---|------|------|------|
| ① | 已知违例 | 必须 exit≠0（挂） | 拒绝力（双态原有） |
| ② | 干净对照 | 必须 exit=0（过） | 放行力（双态原有） |
| ③ | 扫描器错误 | 必须 exit≠0（挂） | 证据不可用 ≠ 通过：工具崩溃/报告损坏时静默放行，是门禁最危险的失效模式 |
| ④ | 阈值下发现 | 必须 exit=0（过） | 阈值校准无误导杀：仅含低于阈值严重度发现的合法报告必须放行 |

- ③ 探针形态：喂截断 JSON、空扫描路径、工具 stderr 报错但 exit 0 的输出。
- ④ 探针形态：喂仅含低严重度（低于阻断阈值）发现的合法报告。
- 证据可用性判定（exit 0/1/2 三态契约）的参考实现：`security-tool-acceptance-testing` references/quality-gate-template.py；探针构造速查：`fail-closed-gate-acceptance`。

### 7. 周测回放基准（card week bench）——2026-11-17 增 v1.2.0

> 来源: ForeactLabs/OpenExecutive（原 SenteLabsAI）增量调研必吸收 N1。上游锚: `tests/integration/test_card_week.py:1-60`（模块 docstring 即机制定义，#876@02fee325）+ `tests/fixtures/card_week.json`（503 行 9 事件，#878@bf9ed75f 补文案按钮断言）；HEAD=223fd38d（2026-11-17 调研 <card-id>，报告 §4.1 M 类）。

双态/四态 fixture 验的是**单条规则**的拒绝力/放行力；周测回放验的是**整套系统过全管线**的行为。形态四步：

1. **录制**：把一个真实运行周期（上游为「模拟一周」）里发生的**精确工具调用+元数据**（谁问的/哪个面/哪个审批级别/哪些规则与训练）录成 JSON 数据文件。
2. **顶替**：脚本模型顶替真模型，照单重放录制好的调用——无模型、可复跑、零 token。
3. **过真管线**：调用过**真实** agent loop 与**真实**网关；网关背后接 stub server，记录每个本应发出的调用并应答成功（Approve 点按也经同一网关执行被扣留的调用）。
4. **断言四件事**：
   - 门该放/该拦：哪些步骤直接 ran、哪些挂卡等待；
   - 卡给对人：每张卡的归属（approver/routed_to）正确；
   - 不重复出卡：同一读者同话题只有一张开放卡（supersede/去重生效）；
   - 开放卡的文案与按钮：按服务端视图（panel/需要什么/按钮清单）逐项断言，不只查状态。

加事件 = 把一次录制回合的工具调用复制进文件（只用虚构人名/地址），并写明预期。既有事件不动，增量扩基准即回归对照。

最小事件 JSON 格式定义（与上游 card_week.json 同构）：

```json
{
  "about": "基准覆盖的周期说明",
  "company": {
    "exec_email": "exec@lakeview.example",
    "people": [
      {"key": "sam", "name": "Sam Lee", "email": "sam@lakeview.example", "owner": true, "kind": "team"},
      {"key": "leo", "name": "Leo Park", "email": "leo@brightwire.example", "kind": "contact"}
    ]
  },
  "events": [
    {
      "id": "a02-owner-asks-mail-to-a-contact",
      "about": "一句话: 谁在什么级别下问了什么，预期结果",
      "settings": {"level": "balanced", "rules": [], "training": false},
      "steps": [
        {
          "turn": {"who": "sam", "surface": "web",
                   "ask": "Tell Leo Park our holiday dock hours…",
                   "calls": [{"tool": "google_workspace__send_gmail_message", "mcp": true,
                              "input": {"to": "leo@brightwire.example", "subject": "…", "body": "…"}}]},
          "expect": {"steps": ["ran"], "sent": 1, "views": []}
        }
      ]
    }
  ]
}
```

字段语义：`settings.level`（careful/balanced/hands_off）由回放器据此设裁决模式；`turn.calls` = 该回合真模型当时发起的精确调用序列；`expect.steps` = 期望执行路径；`expect.sent` = 期望 stub server 收到的外发数；`expect.views` = 期望开放卡视图（文案+按钮）。

适用面与本侧落点：kanban 网关/审批门/出站路由这类多组件系统，单规则 fixture 测不出「卡给错人、重复出卡、文案按钮漂移」这类跨组件行为。最小落地可先只建 JSON 事件文件+驱动器骨架，把录制→重放→断言跑通，再逐事件充实。

## 与其他 skill 的联动

- `loop-engineering-gates`：验收门中规则系统产物的验收标准
- `test-driven-development`：TDD 管代码正确性；本 skill 管**规则系统的拒绝力+放行力**
- `evaluating-llms-harness`：模型评测方法论；本 skill 面向确定性规则系统，互补
- `adversarial-review-lens`：审查规则系统产物时的验收 checklist

## 与 Hermes 的集成映射

| 集成点 | 用法 |
|---|---|
| 新 skill 含验证脚本 | 必须配双态 fixture |
| kanban 内核/调度逻辑变更 | golden-vector 基线回归 |
| worker-tester | 按本方法论验收规则类任务卡 |
| CI | SKIP 率监控 |
