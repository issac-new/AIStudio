---
name: performing-nist-csf-maturity-assessment
description: NIST CSF 2.0 成熟度评估：六职能×四层级评分与改进路线图。
domain: cybersecurity
subdomain: compliance-governance
tags:
- compliance
- governance
- nist
- csf
- maturity-assessment
- risk-management
nist_csf:
- GV.OC-01
- GV.RM-01
- GV.PO-01
- ID.RA-01
- GV.OV-01
version: '1.0'
author: mahipal
license: Apache-2.0
platforms: [linux, macos]
mitre_attack:
- T1078
- T1530
- T1685.002
metadata:
  hermes:
    unattended: ok
---
# Performing NIST CSF Maturity Assessment

> 原始 description（2026-12-16 六段契约迁移压缩至 ≤60 字符，原文保留）：Conduct a NIST Cybersecurity Framework (CSF) 2.0 maturity assessment across the six core Functions (Govern, Identify, Protect, Detect, Respond, Recover), scoring organizational posture against the four Implementation Tiers (Partial, Risk-Informed, Repeatable, Adaptive) and producing an improvement roadmap. Use when benchmarking an organization's cybersecurity program maturity or preparing a CSF-based gap analysis and remediation plan.


## Overview
The NIST Cybersecurity Framework (CSF) 2.0, released in February 2024, provides a comprehensive taxonomy for managing cybersecurity risk through six core Functions: Govern, Identify, Protect, Detect, Respond, and Recover. This skill covers conducting a maturity assessment against the CSF, using the four Implementation Tiers (Partial, Risk-Informed, Repeatable, Adaptive) to measure organizational cybersecurity posture and create improvement roadmaps.


## When to Use

- When conducting security assessments that involve performing nist csf maturity assessment
- When following incident response procedures for related security events
- When performing scheduled security testing or auditing activities
- When validating security controls through hands-on testing

## Prerequisites
- Understanding of cybersecurity risk management principles
- Access to NIST CSF 2.0 documentation and reference tool
- Knowledge of organizational IT/OT environment and security controls
- Stakeholder access across business units for assessment interviews

## How to Run

```bash
# 0) 取 CSF 2.0 参考工具与组织现有安全文档
OUT="${OUTPUT_DIR:-./output}/csf"; mkdir -p "$OUT"
# 1) 建 Current Profile 评分底稿（22 Categories × 4 Tiers）
for fn in GV ID PR DE RS RC; do touch "$OUT/current-profile-$fn.md"; sleep 0.3; done
# 2) 按 Procedure Phase 1-5：访谈取证 → 逐 Subcategory 评 tier → 定 target → 出 gap 路线图
# 评分口径见 Core Concepts（Tiers 1-4 判据），证据引用写进每项评分旁
```

## Core Concepts

### CSF 2.0 Functions (6 Functions, 22 Categories)

| Function | Code | Categories | Purpose |
|----------|------|-----------|---------|
| **Govern** | GV | 6 | Establish and monitor cybersecurity risk management strategy |
| **Identify** | ID | 3 | Determine current cybersecurity risk to the organization |
| **Protect** | PR | 5 | Implement safeguards to prevent or reduce risk |
| **Detect** | DE | 2 | Find and analyze possible cybersecurity attacks |
| **Respond** | RS | 4 | Take action regarding detected cybersecurity incidents |
| **Recover** | RC | 2 | Restore capabilities impaired by cybersecurity incidents |

### Govern Function (New in CSF 2.0)
- GV.OC: Organizational Context
- GV.RM: Risk Management Strategy
- GV.RR: Roles, Responsibilities, and Authorities
- GV.PO: Policy
- GV.OV: Oversight
- GV.SC: Cybersecurity Supply Chain Risk Management

### Implementation Tiers
| Tier | Name | Description |
|------|------|-------------|
| Tier 1 | Partial | Ad hoc, reactive; limited awareness of cybersecurity risk |
| Tier 2 | Risk-Informed | Risk-aware but not organization-wide; approved but may not be policy |
| Tier 3 | Repeatable | Formal policies; consistently implemented; regularly updated |
| Tier 4 | Adaptive | Continuous improvement; real-time risk response; lessons learned integrated |

## Procedure

### Phase 1: Scoping and Preparation (Weeks 1-2)
1. Define assessment scope (enterprise-wide vs. business unit)
2. Identify stakeholders and schedule interviews
3. Gather existing documentation (policies, procedures, architecture diagrams)
4. Customize CSF Profile for organizational context
5. Select assessment methodology (self-assessment, facilitated, third-party)

### Phase 2: Current State Assessment (Weeks 3-6)
1. Assess each CSF Category and Subcategory against Implementation Tiers
2. For each subcategory, evaluate:
   - Policy/documentation maturity
   - Implementation completeness
   - Automation level
   - Measurement and metrics
   - Continuous improvement evidence
3. Score using tier criteria (1-4 scale)
4. Document evidence supporting each tier rating
5. Identify strengths, gaps, and improvement areas

### Phase 3: Target State Definition (Weeks 7-8)
1. Define target tier for each Function based on:
   - Risk appetite and tolerance
   - Industry requirements and benchmarks
   - Regulatory obligations
   - Available resources and budget
2. Create Target Profile documenting desired maturity state
3. Validate target state with executive leadership

### Phase 4: Gap Analysis and Roadmap (Weeks 9-12)
1. Compare Current Profile to Target Profile
2. Prioritize gaps based on risk reduction potential
3. Develop improvement roadmap with:
   - Short-term quick wins (0-3 months)
   - Medium-term improvements (3-12 months)
   - Long-term strategic initiatives (12-24 months)
4. Estimate resource requirements for each initiative
5. Assign ownership and timelines

### Phase 5: Implementation and Reassessment (Ongoing)
1. Execute improvement roadmap initiatives
2. Track progress against milestones
3. Conduct periodic reassessments (annually recommended)
4. Report maturity progress to leadership
5. Adjust roadmap based on evolving threats and business changes

## Key Artifacts
- CSF Current Profile (by Function/Category/Subcategory)
- CSF Target Profile
- Gap Analysis Report
- Maturity Assessment Scorecard
- Improvement Roadmap with Priorities
- Executive Summary and Dashboard

## Pitfalls
- Assessing technology only without evaluating governance and people
- Setting unrealistic target tiers without resource commitment
- Treating assessment as one-time rather than continuous process
- Ignoring the new Govern function in CSF 2.0
- Not aligning CSF assessment with existing compliance requirements (ISO 27001, SOC 2)

## Verification

- 覆盖完整性判定：22 个 Categories（GV 6 / ID 3 / PR 5 / DE 2 / RS 4 / RC 2）逐个有 tier 评分，缺评按"未评估"显式标注而非默认 0。
- 证据判定：每个 tier 评分旁有可指认的证据引用（政策文档/工具报告/访谈纪要），无证据引用的评分标 Inferred。
- 差账一致判定：gap 列表数值 = target tier − current tier 逐项一致，roadmap 条目与 gap 一一对应。
- 目标合理性判定：每 Function 的 target tier 有资源/预算依据（Phase 3 要求），"全部拉到 Tier 4"无资源支撑的目标按 Pitfalls 退回。
- 路线图判定：每项举措有 owner、时间框（0-3/3-12/12-24 月分档）与度量方式，否则不可跟踪。

## References
- NIST CSF 2.0: https://csf.tools/reference/nist-cybersecurity-framework/v2-0/
- NIST SP 800-53 Rev 5 (control catalog that maps to CSF)
- NIST CSF 2.0 Quick Start Guides
- CSF 2.0 Reference Tool: https://csrc.nist.gov/projects/cybersecurity-framework
