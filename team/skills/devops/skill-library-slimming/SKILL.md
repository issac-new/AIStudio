---
name: skill-library-slimming
version: 1.1.0
description: "Slim bloated skill libraries via team-scoped link boards."
metadata:
  hermes:
    unattended: ok
    tags: [skills, maintenance, slimming, context-tax, symlinks, link-boards]
    related_skills: [skill-library-maintenance, hermes-redundancy-cleanup, token-optimization, harness-entropy-management]
---

# Skill Library Slimming (Iterative)

Reduce the per-turn context tax of a multi-profile skill library. Every category
linked into a profile's `skills/` dir injects ALL its skills into that profile's
`available_skills` system-prompt block on EVERY turn — a rotten library makes a
[已移除] teacher index smart-home skills and a hack profile index gaming skills.

Validated 2026-08-05 on a 41-profile deployment: ~70% per-profile index
reduction, zero data loss, 0 broken links. Detailed playbook with commands and
pitfalls: references/iterative-slimming-and-team-link-boards.md（文件已下线，内容并入本 SKILL.md）。

## When to Use

- Profiles link every shared category ("全家桶" link boards)
- `available_skills` system-prompt block is bloated (measure first, below)
- After clawskills/bulk installs added many narrow domain skills nobody uses
- Periodic hygiene (entropy accumulates silently)

## Method per round: measure → classify → archive → verify

1. **Measure** indexed skills per profile (context-tax proxy):
   `find -L <profile>/skills -maxdepth 3 -name SKILL.md | wc -l`, sort desc.
2. **Classify by reading descriptions** (`grep -m1 '^description:'`), never by
   name alone. KEEP = aligned with the profile's real workflows; ARCHIVE =
   fringe domains or functional duplicates a kept skill already covers
   (e.g. vaex/dask when polars is kept; shap/umap-learn when scikit-learn is).
3. **Archive, never delete**: record `ls > backup/<profile>.before.txt` BEFORE
   mutating, then `mv` pruned dirs to `~/.hermes/skills-archive/<date>/`.
   Recovery = one `mv` back. Backups are what make aggressive pruning safe.
4. **Verify after EVERY round**: global broken-symlink scan across shared + all
   profiles, plus `skill_view` spot-checks of 2–3 kept skills.

## Three structural moves

**Team-scoped link boards.** Delete all top-level links in a profile, re-link
only the categories its team actually uses (see references for the validated
per-team boards). Biggest single win: ~70% index reduction.

**Split oversized mixed categories.** A shared category mixing unrelated
subdomains (e.g. cybersecurity holding red-team + blue-team + forensics +
compliance) forces every linker to index all of it. Split by name-prefix
buckets into `<cat>-offensive` / `-forensics` / `-detection` / `-compliance`
real dirs in shared, then link each profile only to its bucket. Unlinked
categories keep their content but cost zero context tax.

**Resolve name collisions.** `skill_view` refuses ambiguous bare names. When a
standalone top-level skill collides with a categorized one (`pdf` vs
`productivity/pdf`), archive the standalone — the categorized package usually
has the fuller support files.

## 合并路由证据锚（2026-11-20 K-Dense 实测）

按能力组织（capability）而非按 API 面组织的合并路由技能有实测背书（K-Dense database-lookup：单技能覆盖 78-80 库，`references/` 每库一文件渐进加载）：

- **常驻上下文税 13.9x**：78 个独立技能 3,358 tokens vs 合并路由 242 tokens（每轮都付）；30 工具级集合也要付 ~5x。
- **跨域路由**：带选择指南 5 模型全 100%，无指南弱模型跌到 63%（+37pts）；单库路由两种设计都 96-100%——合并在单库路由上几乎零损失。
- **重叠清单恰是选择器最弱场景**：近重复描述（PubChem↔ChEMBL、NCBI Gene↔Ensembl↔UniProt）让模型误触发/重复触发；合并路由把 78 个竞争广告收敛成一次带消歧指南的决策。
- **共享基建写一次**：限速重试/分页/标识符转换/键加载，78 份复制必然漂移；审计与供应链面=1 个可 pin 版本。
- **边界**：需要重型 bespoke 代码（类型化客户端/复杂 auth/本地计算）的工具仍配独立技能；长尾 REST API（只差 URL 与标识符）合并是便宜的路。
- **corpus 成本可测**：K-Dense 论文实测 163 技能常驻描述占 200K 窗口 7.1%、中位工作流 23.9%——瘦身可用 token 预算说话，不只数文件数。

存档：`~/.hermes/shared/research/20261120-scientific-agent-skills/blogs/database-lookup-one-skill.md` + `arxiv-abstract.md`。

## Pitfalls

1. **Check whether a profile's `skills/` dir is itself a symlink before
   mutating** (`ls -ld`). `find <dir> -maxdepth 1 -type l -delete` through a
   symlink chain can remove the dir itself; recovery = `mkdir -p` + re-link.
2. **Archiving a shared category breaks every profile linking it** — remove
   those links in the same pass; one global scan catches any missed.
3. **Differing duplicates are not safe to delete blindly** — diff first; if the
   profile copy is newer or has extra files, merge into shared, then archive
   the profile copy.
4. **cd out of a directory before rmdir-ing it** — a shell sitting in a deleted
   cwd breaks subsequent commands with getcwd errors.
