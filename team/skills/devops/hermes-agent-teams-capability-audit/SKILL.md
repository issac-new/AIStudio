---
name: hermes-agent-teams-capability-audit
description: "Audit Hermes fleet profiles, skills, models, clearances."
version: "1.0.0"
metadata:
  hermes:
    unattended: ok
    tags: [audit, capabilities, profiles, skills, inventory]
    related_skills: [cluster-integrity-audit, skill-library-maintenance, agent-profile-lifecycle]
---

# Hermes Agent Teams Capability Audit

Class-level audit for the entire Hermes fleet: profiles, skills, models, clearances, and runtime loadability. Produces an evidence-backed inventory. Use after team changes, skill fusion, or when capability gaps are suspected.

## When to Use

- Before RSI（功能链） triage or capability-ladder work
- After skill fusion, profile creation/deletion, or large-scale skill install
- When the user asks for 本机 agents 能力盘点 or teams 能力吸收完善
- Quarterly entropy review

## Procedure

### 1. Inventory profiles

List profiles and read config.yaml for model, provider, clearances, and SOUL presence.

```bash
# Count profiles
ls ~/.hermes/profiles | grep -v "^_\|^\\.\|trash" | wc -l

# Model/provider distribution
for p in ~/.hermes/profiles/*/config.yaml; do
  python3 -c "import yaml,os,sys; c=yaml.safe_load(open('$p')); n=os.path.basename(os.path.dirname('$p')); print(f'{n}: model={c.get(\"model\")} provider={c.get(\"provider\")}')"
done
```

Record profile count, model/provider distribution, SOUL presence, clearances.

### 2. Inventory skill library

Count categories, symlinks vs physical dirs, total skills.

```bash
# Categories
ls -d ~/.hermes/skills/*/ | wc -l

# Symlinks vs physical
find ~/.hermes/skills -maxdepth 1 -type l | wc -l
find ~/.hermes/skills -mindepth 2 -name SKILL.md | wc -l
```

Record category breakdown.

### 3. Detect duplicates

Use content hashing on SKILL.md files.

```python
from pathlib import Path; import hashlib
SKILLS = Path.home()/'.hermes/skills'
seen = {}
for p in SKILLS.rglob('SKILL.md'):
    h = hashlib.sha256(p.read_bytes()).hexdigest()
    seen.setdefault(h, []).append(p)
for h, paths in seen.items():
    if len(paths) > 1:
        print('DUPLICATE:', [str(p) for p in paths])
```

Pitfall: hash match → verify same location intent. Same name ≠ duplicate.

### 4. Verify runtime loadability

Config skills_enabled is dormant. Real switch is symlink presence.

```bash
# Check what loads
hermes -p <profile> prompt-size --json | jq '.skills_breakdown[] | .path'

# Profile-to-symlink mapping
python3 -c "import yaml,os; p='<profile>'; c=yaml.safe_load(open(f'~/{p}/config.yaml')); print(c.get('skills_enabled_by_category', []))"
```

### 5. Team 技术栈全量清单（用户点名「技术栈/工具/框架清单」时）

四源实测，禁凭记忆拼清单：

```bash
# ① profile config：model/toolsets（toolsets 字段≠实际可用，仅编制口径）
python3 -c "import yaml; c=yaml.safe_load(open('<p>/config.yaml')); print(c.get('model'), c.get('toolsets'))"
# ② _shared 资产：工具注册表 md + 技能路由台账 json（条目数+结构）
# ③ 实机探测：for t in <候选工具表>; do command -v $t && echo ✓; done（注册表登记≠已装，逐个探测）
# ④ 看板库直查：编制岗位（board.json profile_scope）+ 累计任务数（活性证据）
```

产出清单文档必须注明盘点日期与数据源口径（哪些实测/哪些登记未装/哪些待激活），落 `~/.hermes/shared/research/<日期>-<team>-tech-stack/`，作为下次盘点的增量基线——下次先读基线只做增量，不重扫。

### 6. Report

Output structured report with evidence anchors:
- Profiles Found
- Skills Library Statistics
- Category Breakdown
- Duplicates
- Model/Provider matrix

### 7. Land findings durably（审计产出的结构化落地）

一次性盘点报告会腐烂——实体数/板数/服务数硬编码进文档即漂移源。审计收尾把可重复检查项落成机器源：

- 单一本体文件 `~/.hermes/shared/fleet-ontology.yaml`（实体/关系/约束＋组织层 CQ）；domain/owner/capability/profiles 四清单定位为本体的投影，不复制数据。
- 只读查询器（如 `~/.hermes/bin/fleet-query.py`）回答 CQ：ghost 引用、板库残留、服务登记缺口、交付合规率。禁写操作，退出码契约供巡检消费。
- 周回归 cron：`--script --no-agent` 纯脚本模式（零 LLM 成本）；cron 拒 symlink，正本放 `~/.hermes/bin/`、scripts/ 放薄 wrapper（见 cron-script-wrapper-pattern）。
- 治理文档里的实体计数一律改为指向查询器输出，不写死数字。

## Pitfalls

- Do not trust skills_enabled_by_category as evidence. Symlink presence = loadability.
- Model divergence is intentional: orchestrator uses glm-5.3-flash for cost, domain teams use aim via cc-switch. Document, do not flag as drift.
- Duplicate detection must be content-based, not path-based.
- Trash/legacy profiles (_trash_*, _shared) excluded from capability counts.
- Hardcoded entity counts in audit reports go stale immediately; land the query tool (step 7) so the next audit is an incremental re-run, not a re-count.

## References

- cluster-integrity-audit：per-profile skill loadability checks
- skill-library-maintenance：去重/归档 procedure
