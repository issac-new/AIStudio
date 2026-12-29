---
name: security-tool-landscape-tracking
description: Track security tool repo moves and ATT&CK version changes.
version: 1.0.0
platforms: [macos, linux]
metadata:
  hermes:
    unattended: ok
    tags: [hack-team, tool-research, github, methodology, att&ck, ai-red-team]
    related_skills: [security-tool-github-research, soul-tool-gap-research, security-team-soul-enrichment]
---

# Security Tool Landscape Tracking

The security tool landscape moves fast: popular tools change owners/get
acquired/transfer orgs, methodology frameworks (MITRE ATT&CK, OWASP) rev
their versions, and new categories (AI red team) emerge. This skill holds
the verified, time-stamped facts and the techniques to re-verify them —
so a fresh survey starts from correct ground truth instead of stale memory.

## When to Use

- Surveying 2025-2026 security/pentest/forensics tools by name
- A tool's repo path 404s and you need the *current* canonical path
- A report needs the *current* MITRE ATT&CK version and tactic list
- Confirming OWASP WSTG / API Top 10 / PTES currency
- Researching AI red-team / LLM-security tooling (new breakout category)

## Repo migrations — verify canonical paths every few months

Popular security tools change owners/get acquired/transfer orgs, and the old
path either 404s or silently redirects. A mapping correct last quarter may
be stale. `gh api` follows redirects so *renames* resolve silently — but a
*deleted* repo 404s with no forwarding hint.

**Re-verification procedure** (for any tool that 404s on direct lookup):

```bash
# 1. Direct lookup fails
gh api repos/CrowdStrike/automactc   # → 404

# 2. Search by name, match by DESCRIPTION not name similarity
gh search repos "automactc" --sort stars --limit 5 \
  --json fullName,stargazersCount,url,description

# 3. If only 0★ mirrors exist of a formerly-popular tool → original was DELETED
```

**Treat 0-star "mirrors" of a formerly-popular tool as a strong signal the
original was deleted** (saw this with automactc). Don't cite a mirror as
canonical.

Confirmed migrations (as of 2026-08 — re-verify before relying):

| Tool | Old path | Current canonical | Why it moved |
|------|----------|-------------------|--------------|
| garak (LLM vuln scanner) | `leondz/garak` | **`NVIDIA/garak`** | Acquired by NVIDIA ~2025 |
| cdxgen (SBOM gen) | `CycloneDX/cdxgen` | **`cdxgen/cdxgen`** | Spun out of CycloneDX org ~2025 |
| AutoMacTC (mac triage) | `CrowdStrike/automactc` | **DEAD (404)** | Repo deleted; use mac_apt / macos-collector |
| PentestGPT | `AI-sec/PentestGPT` | **`GreyDGL/PentestGPT`** | Always the author's handle |
| exploitdb | `offensive-security/exploitdb` | gitlab.com/exploit-database | GitHub mirror is legacy (last push 2022) |

## Methodology version verification (ATT&CK / OWASP / PTES)

NEVER cite methodology versions from memory. Verify via primary sources.

### MITRE ATT&CK — STIX diff technique

The STIX data repo is ground truth. Download per-version JSON and diff
tactic sets to confirm changes authoritatively:

```python
import urllib.request, json
for ver in ['15.1', '17.1', '19.2']:
    url = f'https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/enterprise-attack/enterprise-attack-{ver}.json'
    d = json.load(urllib.request.urlopen(url, timeout=60))
    tactics = sorted(o['name'] for o in d['objects']
                     if o.get('type') == 'x-mitre-tactic' and not o.get('revoked'))
    techs = [o for o in d['objects']
             if o.get('type') == 'attack-pattern' and not o.get('revoked')
             and not o.get('x_mitre_deprecated')]
    print(f'v{ver}: {len(tactics)} tactics, {len(techs)} techniques')
    print('  ', tactics)
```

**Confirmed finding (2026-08)**: between v15.1 and v19.2, **"Defense Evasion"**
was removed and split into two NEW tactics:
- **"Defense Impairment"** — 主动破坏/禁用安全工具
- **"Stealth"** — 规避检测、隐藏痕迹

Tactic count 14 → 15; techniques ~624 → 697 (v19.2, released 2026-04-28).

**Refreshed 2026-10-27 (ledger <card-id>)**: ATT&CK **v20.0** was current then.
v19.2→v20.0 STIX-diff verified: tactics hold at 15; techniques 697→706
(+9 / −0), all nine AI-era: Direct Prompt Injection, Indirect Prompt
Injection, AI Result Poisoning, AI-Enabled Exfiltration, Impair Autonomous
Defenses, Anti-Automation Evasion, Avoid CAPTCHA, Automate CAPTCHA
Completion, Steal Application Specific Passwords. Prompt injection now has
official ATT&CK technique IDs — cite the current version (v20.1, see the
2026-11-07 refresh below) in red-team reports (llm-redteam
锚点). Version list + release dates at `attack.mitre.org/resources/versions/`.

**Refreshed 2026-11-07**: ATT&CK **v20.1** is current (attack-stix-data,
released 2026-11-05). v20.0→v20.1 enterprise-domain STIX-diff verified:
**zero delta** — 15 tactics / 706 techniques identical, no adds/removes;
v20.1 is a data-maintenance release (non-enterprise domains/corrections).
Reports citing v20.0 need no technique re-baselining; cite v20.1 going forward.

**Refreshed 2026-12-24**: ATT&CK **v20.2** is current (attack-stix-data,
released 2026-12-23). v20.1→v20.2 enterprise-domain STIX-diff verified:
**zero delta** again — 15 tactics / 706 techniques identical. v20.2 is
another data-maintenance release. Cite v20.2 in new reports; no technique
re-baselining needed from v20.0/v20.1.

### OWASP / PTES

- **OWASP WSTG**: current stable = **v4.2** (web + PDF). Repo updates edge
  content continuously; version number holds.
- **OWASP API Security Top 10** & **Cheat Sheet Series**: active, no single
  version pin — cite repo + last-updated.
- **PTES**: `pentest-standard.org` is HTTP 200 but **unchanged since ~2014**,
  no GitHub repo, no version updates. Cite as historical methodology only,
  not current.

## AI red team — the 2025-2026 breakout category

This category barely existed before 2024 and now has multiple 4k-24k★ tools.
The default-profile skills predate it. Key tools (verified 2026-08):

| Tool | Repo | Stars | Role |
|------|------|------:|------|
| promptfoo | https://github.com/promptfoo/promptfoo | 24,090 | Prompt/agent/RAG red-teaming + vuln scanning |
| PentestGPT | https://github.com/GreyDGL/PentestGPT | 14,780 | Conversational LLM-guided pentest |
| garak | https://github.com/NVIDIA/garak | 8,746 | LLM vulnerability scanner (NVIDIA-maintained) |
| Giskard OSS | https://github.com/Giskard-AI/giskard-oss | 5,741 | LLM eval + testing library |
| PyRIT | https://github.com/microsoft/PyRIT | 4,270 | Microsoft generative-AI risk identification (v1.0 GA) |
| modelscan | https://github.com/protectai/modelscan | 757 | ML model serialization-attack detector |

Trend: **LLM-assisted vuln discovery** (PentestGPT, PyRIT) is the live 2025-26
direction, NOT classic symbolic-execution AEG (that subfield is stagnant,
low stars).

### Autonomous pentest platforms (2026-11 new category) — AntiFox

> 来源：2026-11-13 微信调研（华盟网/Violet Walker 转述），仓库事实经 2026-11-13 GitHub API 实测。
> **Refreshed 2026-12-24**：v2.0.3 → **v2.3.0**（released 2026-12-19），
> 636★ → **1,168★**，pushed 2026-12-20，持续活跃。下述 v2.0 架构事实仍有效
> （双图架构/事件驱动/HITL 主线未变），引用时标版本号。

- **Repo**: https://github.com/AntiFox-AI/antifox —— 实测 636★ / 386 forks /
  AGPL-3.0 / latest v2.0.3（2026-10-30）/ pushed 2026-10-31，活跃。二次开发自
  ARTEX（上游已 404）。Go 单体后端（Next.js go:embed 内嵌）+ PostgreSQL
- **双图架构**（文章自述）：全局资产图（跨任务共享资产真值库）+ 每任务独立
  探索图（目标/意图/事实/漏洞推进血缘链），锚点互连——资产沉淀跨任务复用；
  事件驱动调度：图变更→唤醒规划器→工作者领意图执行→写回→下一轮，直到目标
  被证明；mainagent 为人机接口（HITL）
- **v2.0 交付机制**：复现过程**就地落库**（边利用边写请求/响应/预期/结论，
  不靠模型事后回忆）、发现页按利用链分步（入口点/前置条件/逐步利用）、MITM
  全量录制+时间窗口对齐到每步、证据即报文、python-docx 交付级三语报告
- **红线（README 禁止事项）**：严禁对任何网站/线上服务/联网系统扫描、探测、
  利用或攻击，仅限本地隔离环境原理验证。AGPL-3.0 二开须开源
- **蓝队两开关（数据出境检测特征）**：全局出口代理（http/https/socks5，官方
  称隐藏源 IP——陌生 IP 出流量本身就是检测特征）；每 LLM 可挂自定义会话头
  （会话 ID 随每笔请求外发→拼成行为画像）
- **紫队用法与授权纪律**：授权纸面/HITL 按纸面配置/MITM 留证/人工复测对账——
  与 security-domain-delegation §1 授权门 + §9 复现链五件套同构，细节不在此
  重复；吸收的时点纪律增量=「证据就地落库」：证据在执行时刻写持久层，不等
  事后组装（§9 五件套是交付形态面，本条是采集时点面，互补）

## Survey execution (rate-limit discipline)

- Use `gh api repos/<owner>/<repo>` (authenticated, 5000/hr). NEVER raw
  `curl` to api.github.com (60/hr unauthenticated) — a 30-tool survey
  exhausts it in one batch.
- Latest version: `gh api repos/<o>/<r>/releases/latest --jq '.tag_name'`.
  No-release repos: `gh api repos/<o>/<r>/tags --jq '.[0].name'`.
- For a tool whose owner you don't know: `gh search repos "<name>" --sort
  stars --limit 5 --json fullName,stargazersCount,url,description`, then
  match by description.

## Reference Files

| File | Content |
|------|---------|
| `references/security-tool-landscape-2026-08.md` | Full 2026-08-10 survey: 50+ tools across cloud/container/API/SCA-SAST/DFIR/AI-red-team/macOS with verified repos, live star counts, current versions, plus the STIX-diff methodology and the complete repo-migration table |

## Pitfalls

### The two default-profile research skills are unwritable from orchestrator

`security-tool-github-research` and `soul-tool-gap-research` are *listed*
under orchestrator's skills but physically live in the `default` profile
(the orchestrator `skills/devops/` dir is a symlink mount of default's store).
`skill_manage(action='patch'/'write_file')` keys off the skill name and
resolves within the active profile, so it reports "not found in active
profile" for these even though `skill_view` shows them. This skill exists
in the orchestrator profile as the writable companion. The background
curator can consolidate later.

### Don't cite 0-star mirrors as canonical

When a popular tool's original repo is deleted, GitHub sprouts 0★ copies.
A search may surface these. Match by description and star history — a tool
that was 2k★ last year appearing at 0★ today means the original is gone,
not that the tool shrank.

### Verify tool identity with `file $(which X)` — PyPI name collisions shadow real security tools

Before recording a tool as "installed at version N" or upgrading it, confirm
the binary at its PATH location is actually the security tool: PyPI console
scripts (`pip install httpx`, `pip install whatweb`) install launchers to
`~/.local/bin` / `/opt/homebrew/bin` that shadow the real tool earlier in
PATH — `which` returns a path, the presence check passes, but the program
is a Python library CLI, not the scanner. One `file $(which <tool>)` line
distinguishes a compiled Go/Ruby binary from a `#!.../python` script; when
collided, install the real tool to a user dir (`~/go/bin`, `~/lab/tools/`,
brew) and register that path in the inventory instead of the shadowed one.

### Upstream dmg is an .mpkg installer → `pkgutil --expand-full` extracts without sudo

When brew lags upstream and the vendor ships a `.dmg` containing an `.mpkg`
(installer package requiring root), don't stop at "needs sudo": attach and
expand the payload yourself —
`hdiutil attach <dmg> && pkgutil --expand-full /Volumes/<vol>/<pkg>.mpkg /tmp/<x>`
then copy the binaries out of the expanded `Payload` tree into a user dir
and register that path. Works for tools like nmap where the brew formula
trails the vendor release; leaves system dirs untouched.

## Related Skills

- **security-tool-github-research** (default profile) — the canonical
  tool-name→repo mapping table and gap-analysis workflow. Read-only from
  orchestrator; its mapping table is the thing this skill's migration
  section supplements.
- **soul-tool-gap-research** (default profile) — 4-step gap-audit methodology
  for hack-team SOUL.md files.
- **security-team-soul-enrichment** (default profile) — writes tool sections
  into SOUL.md files (the enrichment phase after research).
