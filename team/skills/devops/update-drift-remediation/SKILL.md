---
name: update-drift-remediation
version: 1.0.0
description: Use when fixing update-induced baseline drift in Hermes.
metadata:
  hermes:
    unattended: confirm
    tags: [hermes-update, drift, baseline, compression, self-healing, restabilize]
    related_skills: [update-time-inventory-self-healing, hermes-patch-watchdog, tool-inventory-baseline, skill-library-slimming]
---

# Update Drift Remediation (profile-owned extension)

This profile's extension layer for update-induced baseline drift. The canonical
umbrella `update-time-inventory-self-healing` lives in the shared layer
(`~/.hermes/skills/devops/`) and cannot be patched from this profile (skill_manage
reports "not found" — owner is profile `default`); validated learnings land here
instead. Read the shared umbrella for the three-layer architecture (post-merge
hook → weekly watchdog → update-behavior facts); this skill adds what that layer
does not yet carry.

## 1. Profile config values silently revert (compression pattern)

Profiles do NOT inherit the main `~/.hermes/config.yaml` at runtime —
`hermes_cli/config.py::load_config()` reads only the profile's own config.yaml,
and `agent/agent_init.py:2116` pulls compression from it. A stale per-profile
value shadows the optimized main value. Found 2026-09-02: 33/33 profiles ran
compression 0.5/0.2 while main config said 0.35/0.15.

Root cause shape (look for it in any "profile didn't keep main config" drift):
DOUBLE-hardcoded defaults — `shared_config.compression` in
`~/.hermes/shared/profiles.yaml` AND the fallback dict in
`~/.hermes/shared/generate-configs.py` both carried 0.5/0.2.

Fix order matters:
1. Fix the single source of truth first (`profiles.yaml` shared_config).
2. THEN converge existing profile files with a point-sync script.
3. Only then will a full regen (post-merge `skill-fence.py apply --with-configs`)
   produce correct values instead of reverting you.

**Hazard — full regen vs point-fix**: `generate-configs.py --diff` and
`--with-configs` regenerate the WHOLE config (toolsets/providers/auxiliary/agent,
not just the drifted key). Never run them mid-session to fix one value —
hand-maintained profile state gets clobbered (this bit once: the fallback edit
was applied, `--diff` showed a ~200-line regen, rolled back via the .bak).
Point-sync instead: yaml-load each config, set only drifted keys, safe_dump —
`~/.hermes/bin/sync-compression.py` is the reference implementation (outputs
CHANGED/SKIPPED/NO-KEY counts). Full regen is sanctioned at update/post-merge
time only.

Verification: recount all profiles (`sort | uniq -c` over threshold/target_ratio),
spot-check 2-3 configs that other config sections survived (keys list intact).

## 2. Self-heal chain integrity: the hook exec bit

"Hook file exists" ≠ "hook runs". The post-merge hook was found `-rw-r--r--`
with perfectly good content — git silently never executed it, so NO update-time
convergence ever ran and drift accumulated until manual cleanup. A `cp` or
editor rewrite strips the bit.

Check on every drift investigation:
```bash
ls -la ~/.hermes/hermes-agent/.git/hooks/post-merge   # want -rwxr-xr-x
chmod +x ~/.hermes/hermes-agent/.git/hooks/post-merge  # fix if not
bash -n ~/.hermes/hermes-agent/.git/hooks/post-merge   # syntax gate
```
Current hook contract (2026-08-18+): watchdog → on drift `skill-fence.py
apply --with-configs` → re-run watchdog → log to
`~/.hermes/logs/post-merge-inventory.log`, always exit 0.

## 3. Skill board convergence (fence apply)

- Dry-run = run with NO argument; `--dry-run` is NOT a valid mode argument
  (argparse choices are `['--dry-run','apply']` with default `--dry-run` —
  passing it explicitly errors with "unrecognized arguments").
- Real run: `~/.hermes/hermes-agent/venv/bin/python3 ~/.hermes/shared/skill-fence.py apply`
  — prunes non-allowlist symlinks, archives real-dir copies (DIRCOPIES),
  reports kept/linked/demoted/pruned/archived per profile.
- Trust-but-verify: spot-check one profile's surviving board against its
  `profiles.yaml` `skills_enabled` + `skills_pinned` before accepting.
- Empty stub categories (dir with only DESCRIPTION.md, 0 references in
  profiles.yaml) go to `~/.hermes/skills-archive/_stub-<name>-<date>`.
- 2026-09-02 result: 49 issues → 0 (DIRCOPIES ~30 + count DRIFT ~15 + 1 stub).

## 4. Tool baseline rebaseline: consumer-proof norm

A count drift is a question, not a verdict. For each new package find a REAL
consumer before blessing it into the baseline:
- Claude Code plugin usage: `~/.claude.json` → `usageCount` / `lastUsedAt`
  (claude-mem: 2263 uses, last 2026-08-26 → legit).
- User action: install date + config trail (cnpm: installed 08-28,
  `~/.npmrc` registry=npmmirror → user's deliberate mirror choice).
- Hermes-side: grep `~/.hermes/bin`, SOULs, skills for references.

Resolve contradictions with dated notes: a package sitting in BOTH the
baseline and the Pruned/do-NOT-reinstall list (`tool-inventory-baseline`
SKILL.md) must be moved out of one with a reason + date. Keep the watchdog
BANNED list consistent with that Pruned list.

2026-09-02: npm global 16 → 25 (9 new: dsh, dsh-tui, openspec, codex-security,
claude-code, open-code-review, gitlab-ci-local, corepack + claude-mem/cnpm
resolved as above). Counting pitfall: script counts `npm ls -g --depth=0`
skip=1; `corepack@` has no version — off-by-one vs manual count is inside
tolerance, use the script's own command when rebaselining.

## 5. Watchdog two-layer masking + EMPTY-check symlink blindness (2026-12-06)

- `inventory_watchdog.py` runs the BOARD section first and `sys.exit(1)`s on
  drift BEFORE the tool-inventory section — board drift MASKS tool drift.
  After the board section goes green, expect latent TOOL-DRIFT to surface on
  the very next run; budget a round for it.
- The EMPTY-stub check uses `cat.rglob("SKILL.md")` which does NOT follow
  symlinked subdirs — pure link-farm shared categories (entries symlinked into
  `~/.hermes/hermes-agent/skills/<cat>/`) ALWAYS report "EMPTY stub". Real
  fix = materialize real copies from the repo (removes the false positive AND
  restores lost registrations in one move); 清壳 would trip MASTER-GONE,
  patching the checker is outside a drift-card's boundary.
- MASTER-SHRINK root cause class: individual symlinks vanish from shared
  link-farm categories with NO audit trail (curator ran `"no changes"`, hub
  audit.log silent, no 分类挪动 elsewhere in shared). software-development
  lost `github`+`spike` this way (8→6). Materializing the repo's full
  category set restores the snapshot baseline exactly; the master snapshot
  auto-refreshes on the first healthy run.
- Script/skill baseline divergence: the 11-09 rebaseline updated
  `tool-inventory-baseline` SKILL.md (brew 123) but NOT the watchdog's
  TOOL_EXPECTED (stayed 101). On every rebaseline, update BOTH surfaces.
  Rebaseline is a count-登记 operation with dated in-script comments
  (08-11, 09-02, 12-06 precedents); do NOT uninstall tools to chase a stale
  baseline.
- UNSCOPED registration via text-surgical profiles.yaml edit: locate blocks
  dynamically (anchor/alias node sharing exists — never round-trip through
  yaml.safe_load→dump, it destroys comments), append minimal blocks
  (`skills_enabled:` list + `skills_pinned: []`), then verify no OTHER
  profile's expected-count changed. Demotions follow the fleet convention
  `~/.hermes/skills-archive/<profile>/<cat>.<epoch>/` — check that dir before
  assuming loss: the fence's post-merge run archives real-dir copies there
  (aiteam-scout's custom kanban-gap-card-recovery landed there 00:09, not
  deleted), and it races with worker fixes on active update windows.

## 5. New per-profile config keys silently fall back to defaults (fleet coverage gap, 2026-12-06)

A config key configured ONLY in main `~/.hermes/config.yaml` does NOT reach other
profiles: profile-gated gateways read `<profile>/config.yaml` (via HERMES_HOME
override in `gateway/run.py::_gateway_config_home`), so any section missing from
a profile file falls back to code DEFAULTS. Found 2026-12-06:
`session_rotation.mode=auto` existed in main (since before 12-05 23:40) but 0/52
profiles had the section → every profile session ran report mode while default
ran auto. Symptom: `[session rotation recommended] ... Auto-rotation is disabled
(report mode)` appended to replies in non-default profiles.

Fix pattern (same as §1: single source first, then point-sync, never mid-session
full regen):
1. Add the section to `shared_config` in `~/.hermes/shared/profiles.yaml`
   (ruamel round-trip to preserve comments; backup first).
2. Point-sync: yaml-load each `profiles/*/config.yaml`, set ONLY the new key,
   safe_dump; skip `_`-prefixed dirs; count CHANGED/SAME/ERR.
3. Verify with the REAL load path, not file reads: subprocess with
   `HERMES_HOME=<profile>` calling `gateway.run._load_gateway_config()` —
   assert the parsed section.

Mechanism note: `gateway/session_rotation.py::_load_settings` re-reads config
every turn (no cache) → point-sync takes effect without gateway restart.
`soft_rotate_tokens`: upstream default 60000 is a run23-measured toxicity
threshold; user adjudicated 2026-12-06 to raise the fleet value to 512000
(512K) — do NOT "fix" it back to 60000; the adjudication supersedes the
upstream rationale.

## 6. Retiring a mechanism must retire its guard anchors

Retiring a patch/mechanism by renaming its artifact (`retired-*.bak-*`) — or an
upstream update removing the target directory — does NOT retire the validator
that still probes the old path. The guard keeps reporting the ghost on every
run (update-safety checks, watchdogs, post-merge hooks), and the report reads
as a NEW drift even though the retirement was deliberate.

Rule: when retiring any patch/mechanism, grep the guard surface for every
anchor referencing the artifact and retire the checks in the same change:
```bash
grep -rln "<artifact-name>" ~/.hermes/bin/ ~/.hermes/hermes-agent/.git/hooks/ \
  ~/.hermes/scripts/ 2>/dev/null
```

Preferred fix shape = conditional exemption, not deletion: check the artifact's
directory/file existence — present → run the original strict check unchanged;
absent → emit ok with a retirement note. This auto-restores strict checking if
the plugin ever returns and keeps the validator green during the retired period;
deleting the check loses it for good. Verify with the validator's --check-only
run: exit 0 and the retirement note visible.

## Session references

- Full 2026-09-02 restabilize run with exact commands and verification output:
  `references/2026-09-02-baseline-restabilize.md`

## Related Skills

- `update-time-inventory-self-healing` (shared layer) — the three-layer
  architecture this extends.
- `hermes-patch-watchdog` — the launchd layer that re-applies source patches;
  its deployed script checks 4 source signatures + dist, not the 2 the shared
  docs mention.
- `tool-inventory-baseline` (shared layer) — canonical toolset + Pruned list.
