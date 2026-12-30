# SwarmTeam — Hermes Agent Multi-Profile Distribution

> A production-grade multi-agent system built on [Hermes Agent](https://hermes-agent.nousresearch.com).
> **27 profiles** in this repo across 8 domain teams (swarm / product / ops / platform / aiteam / pay / data / hack), unified routing via orchestrator, Kanban-based task decomposition with persistent git worktree workspaces.
> 口径：本仓 `team/profiles` 实况=27 profile / 8 团队 / 8 看板（2026-11-26 清点 `team/profiles/`，不含 `_shared`；三个领域网关档位已于 2026-11-18 并入顶层 `orchestrator`；`team/shared/domain-registry.yaml` + `tests/test_board_ownership.py` 机械校验）。下文表格与历史段落里的 41 是 2026-10 公开分发包口径（含已退役的 IC 设计团队 11 个 profile），保留作历史记录，不代表本仓现状。

## Overview / 概览

This repository distributes a multi-agent team configuration for Hermes Agent. Each profile has its own SOUL.md personality, config.yaml, and role-specific rules. The orchestrator is the single entry point for all Gateway messages (Matrix/Weixin/API Server/Email) and routes tasks to specialist profiles via Kanban boards.

**27 profiles** · **8 teams** · **8 Kanban boards** · persistent worktree workspaces

### Version

Current: **v1.1.2-team.1** (base upgrade 2026-12-29: hermes-agent v1.1.1 → v1.1.2, peeled commit `d8778557d325`, window 1139 commits (11 merges) / 2583 files +144,361/−38,416; the snapshot CONTENT is unchanged this round — the host runtime has since been manually upgraded to v1.1.2 (git `d8778557d325`); the snapshot content still mirrors the pre-upgrade host until the overlay deployment and content-refresh round, while the declared base follows the repo baseline per the 2026-12-24 precedent; 118 patches rebased, 419/617/755 retired as upstream-absorbed; spec `docs/superpowers/specs/2026-12-29-vendor-upgrade-agent-v1112.md`; what changed is listed right below) Previous: **v1.1.1-team.2** (content update 2026-12-27: privacy close-out on the reissue rules, three new distribution guards; base stays hermes-agent v1.1.1; spec `docs/superpowers/specs/2026-12-26-main-privacy-surface-closeout.md`; what changed is listed right below).

Previous: **v1.1.1-team.1** (base upgrade 2026-12-26: hermes-agent v1.1.0 → v1.1.1, ekko-studio v0.8.48 → v0.8.49; never shipped in a release; spec `docs/superpowers/specs/2026-12-26-vendor-upgrade-agent-v1101-studio-v0849.md`; what changed is listed right below)

Earlier: **v1.1.0-team.2** (content update 2026-12-25: host-installed profiles refreshed into the public package, ledger re-measure, absorption-ledger L061, proactive cron suggestions turned off; base stays hermes-agent v1.1.0; spec `docs/superpowers/specs/2026-12-24-team-profile-refresh.md`; what changed is listed right below). Previous line: v1.1.0-team.1 (base upgrade 2026-12-24: hermes-agent v1.0.8 → v1.1.0, so the extension counter restarts at 1; spec `docs/superpowers/specs/2026-12-24-vendor-upgrade-agent-v1100.md`). Earlier line: v1.0.8-team.3 (content update 2026-12-23: tech-components ledger full re-measure, absorption-ledger L059 and P260–P264 rows, requirements pins and the host-safe-update contract test; previous content update 2026-12-21: absorption-ledger P252 closeout row; base stays hermes-agent v1.0.8 from the 2026-12-17 upgrade that restarted the extension counter at 1; full 3-segment base tracks vendor/VENDOR.md, `-team.N` is our extension release count; truth source: [VERSION](VERSION)). Earlier line: v1.0.4-team.1.

### What changed in v1.1.2-team.1 (2026-12-29)

Upstream base moves from hermes-agent **v1.1.1** (`4f19896848cf`) to **v1.1.2** (`d8778557d325`), so the extension counter restarts at 1 (spec `docs/superpowers/specs/2026-12-29-vendor-upgrade-agent-v1112.md`). The window is 1139 commits (11 merges) over 2583 files.

- **Snapshot content is unchanged this round.** The package still mirrors the host runtime, which remains on v1.1.1 until the host catch-up deployment; the declared base tracks the repo baseline (2026-12-24 precedent). A content refresh rides the host deployment round.
- **Dependency face:** the minor bound stays `<1.2` (raised by the v1.1.0 batch); the pinned install route now reads `git checkout v1.1.2`. Three overlay patches were retired as upstream-absorbed (755 fd-count throttle, 419 board concurrency gate, 617 port adaptations); patch 829 keeps `_READ_POOL_MAX = 16` while its fixed process ceiling is superseded by the upstream RLIMIT sizing.

### What changed in v1.1.1-team.3 (2026-12-29)

Content update on the same base (hermes-agent v1.1.1): host changes since the 2026-12-27 refresh are carried into the public package (spec `docs/superpowers/specs/2026-12-29-team-profile-refresh-team3.md`).

- **Skills and profiles track the host.** 770 skill files, 11 profile files and 4 shared files updated; 14 new host files taken in (the four `archify` scripts, an asset-topology ingest script, a network gate script, six security knowledge entries, cold-archive and gate-watchdog references, a ledger-count verifier); per-profile third-party plugin mirrors refreshed to the host's current copies (497 updated, 109 added, 27 metadata files).
- **Two December host evolutions in ops scripts; secrets and family context stay out.** Profile ops scripts gain the stub-skill self-heal pass (capped at 400 per run, 25 per profile); the retired WeChat alert legs now read "kept for reference, no longer sends". Twelve host lines with family context or the withheld team's board names are not carried; the domain registry and capability graph are skipped whole (their new rows are that team's entries).
- **Two public-package rewrite lines are pinned.** In the incremental-sync and weixin-send-troubleshooting skills, lines rewritten to the public wording are kept instead of being overwritten by the host original.

Content update on the same base (hermes-agent v1.1.1); specs `docs/superpowers/specs/2026-12-26-main-privacy-surface-closeout.md` and `docs/superpowers/specs/2026-12-27-post-release-followups.md`.

- **This machine's paths are no longer in the package.** Two research ledgers and two skill docs carried the maintainer's user name and volume name; they now read `YOURNAME` / `YOURVOLUME`. Third-party home directories hardcoded in one converter script and one reference copy were replaced the same way.
- **Three more distribution guards.** Known private values are checked by digest and are never written into the guard file; family-domain identifiers are not allowed outside a pinned list, which is now empty; the withheld team's name is only allowed in the project's own governance records. The guard file can also be loaded on its own by external tooling.
- **Test sample names are neutral.** Two fixtures used the withheld team's name as a sample profile and assignee; they now read `sample_toolchain` / `sample-arch`.

### What changed in v1.1.1-team.1 (2026-12-26)

Upstream base moves from hermes-agent **v1.1.0** (`064c0c9df2d`) to **v1.1.1** (`4f19896848cf`), so the extension counter restarts at 1 (spec `docs/superpowers/specs/2026-12-26-vendor-upgrade-agent-v1101-studio-v0849.md`). The window is 275 commits (no merges) over 604 files.

- **Upstream default behaviour that comes with the base (no value is changed for you):** when `config.yaml` cannot be read and no last-known-good copy exists, a new subagent fan-out is refused; compaction summaries get a lower token budget (ceiling 10,000 → 4,000) and run at low reasoning effort unless `auxiliary.compression.reasoning_effort` is set. The second one is left at the upstream default (absorption ledger P279; decided 2026-12-26, no value is set for you).
- **Large fan-outs can queue.** Two optional keys are added: `delegation.max_tasks_per_call` (0 = the concurrency limit, as before) and `delegation.max_cost_usd_per_call` (0 = no ceiling). Both default to off.
- **This release does not update the host installation.** The host already runs v1.1.1; the repository baseline now matches it.

### What changed in v1.1.0-team.2 (2026-12-25)

Content update; the base stays hermes-agent **v1.1.0**. Specs: `docs/superpowers/specs/2026-12-24-team-profile-refresh.md` (profile refresh) and `docs/superpowers/specs/2026-12-24-tech-ledger-refresh-agentteams-l061.md` (ledger and absorption round).

- **Profiles, skills and shared files are refreshed from the host installation.** The public package had last taken host changes on 2026-12-05. This release brings in the three weeks after that: 234 existing files updated (70 profile files, 157 skill files, 7 shared files), 71 new files, and 351 places where bundled copies of third-party plugins are mirrored to the host's current versions. As before, this refresh does not take the host's `profiles.yaml`, cron job definitions or run-state files, and it does not refresh the profile `config.yaml` files from the host (the package keeps its scrubbed copies, last taken on 2026-12-05).
- **A privacy gap is closed.** 22 lines in 13 files had carried a family-style nickname of the account holder since the first export in late October. They now use the role wording "account holder", and the identifier guard gains a pattern for this class (one Chinese character followed by a parent title), so every tracked file is checked for it.
- **Private-domain registry entries are left out.** Entries the host added for private domains are removed from the four registries (58 lines in total). Four generic rules that the host first wrote in a family context are reworded with role terms and kept.
- **Ledgers re-measured.** The tech-components ledger is re-measured for all 65 rows and gains a row for Alibaba's AgentTeams (anchor v1.2.5, current v1.3.0); the absorption ledger records the round as L061.
- **The EDA team is no longer distributed.** On the account holder's instruction (2026-12-25) the EDA team leaves the public package: its 11 profile entries and the domain entry in the four registries, its deployment skill, charter and domain notes, and every reference that treated it as a board or a team. Mentions of the field as an industry topic (intel radar, research ledgers, intelligence data) stay and are pinned file by file in the guard (`tests/test_distribution_exclusions.py`, spec `docs/superpowers/specs/2026-12-25-team-package-exclude-eda.md`).
- **Proactive cron suggestions are turned off for every profile.** Since upstream hermes-agent v1.1.0 an unset `cron.proactive` means on: an agent that hears about a trip, a deadline or a price to watch proposes a scheduled task (it is saved only after approval). The config generator now always writes `cron.proactive: 'off'` into every profile's `config.yaml`, the 27 packaged `config.yaml` files carry the line, and two guards hold it in place (`tests/test_generate_configs_guards.py`, `tests/test_cron_proactive_off.py`; spec `docs/superpowers/specs/2026-12-25-team-cron-proactive-off.md`). To turn it on for one profile, declare `cron: {proactive: 'on'}` under that profile in `profiles.yaml`.
- **This release does not update the host installation.**

### What changed in v1.1.0-team.1 (2026-12-24)

Upstream base moves from hermes-agent **v1.0.8** (`a6a705983d7`) to **v1.1.0** (`064c0c9df2d`), so the extension counter restarts at 1 (spec `docs/superpowers/specs/2026-12-24-vendor-upgrade-agent-v1100.md`). The window is 2,187 commits (95 merges) over 6,054 files.

- **All 121 agent-side patches are re-anchored on the new base.** 15 were regenerated; 11 of them needed a hand merge where upstream had moved the code the patch attaches to (approval gate, delivery ledger, kanban worker context, turn-start steering).
- **`requirements.txt` raises the framework upper bound to `<1.2`.** The lower bound stays at 0.22.4.
- **One new upstream default to know about:** with `cron.proactive` unset, the agent may suggest a scheduled job when a conversation mentions a trip, a deadline or a price to watch; nothing is saved until the suggestion is approved. Set `cron.proactive: "off"` in a profile's `config.yaml` to stop it. The other behavior changes in this window are listed in the spec.
- **This release does not update the host installation.** `~/.hermes/hermes-agent` stays on the version it has until the host upgrade is approved separately.

### What changed in v1.0.2-team.1 (2026-12-12)

Upstream base moves from hermes-agent **v1.0.1** (`1432f26bd6`) to **v1.0.2** (`750c82d8c6`), so the extension counter restarts at 1 (spec `docs/superpowers/specs/2026-12-12-vendor-upgrade-agent-v1002-studio-v0841.md`). The window holds 57 commits and 106 changed files: the desktop builds v1.0.1 left out, four desktop fixes, backup and import, Nix container mode, and a new CLI default `answer_wrap: word`. Upstream again defers its full release notes to 1.1.0, so this batch relies on this repository's own regression matrix.

- **All 121 agent-side patches apply unchanged on the new baseline.** The only patch whose targets upstream touched is 753, and upstream changed other parts of those two files (container mode and the CLI answer-wrap default).
- **No profile, skill or dependency change beyond the version.** Install docs move their checkout tag to v1.0.2. `requirements.txt` keeps its `<1.1` upper bound, which already covers 1.0.2. This release does not touch the host install tree.

### What changed in v1.0.1-team.1 (2026-12-11)

Upstream base moves from hermes-agent **v1.0.0** (`2e0157dd93`) to **v1.0.1** (`1432f26bd6`), so the extension counter restarts at 1 (spec `docs/superpowers/specs/2026-12-11-vendor-upgrade-agent-v1001.md`). Upstream calls 1.0.1 a patch release, but the window holds 1545 commits and 3044 changed files, and its full release notes are promised for 1.1.0, so this batch relies on this repository's own regression matrix.

- **The agent baseline is replaced and the 121 agent-side patches are re-anchored on it**: 119 apply unchanged; 595 and 707 were ported (707 keeps both import lines where upstream and the patch added one at the same spot). No patch target was deleted or renamed upstream, and the patch routing table is unchanged.
- **The `hermes-desktop-plugins` skill moves to 1.0.1**: its reference to the upstream plugin SDK guide follows the docs site from `website/docs/` to `apps/docs/content/en/`.
- **Install docs move their checkout tag to v1.0.1.** `requirements.txt` keeps its `<1.1` upper bound, which already covers 1.0.1. No profile or host patch changes. This release does not update the host install tree.
- **`jsonschema` is now a declared dependency.** `requirements.txt` lists it explicitly: `delegate_task` validates `strict_output_schema` output with it, and a runtime without it rejects strict tasks before any child spawns instead of passing any parseable JSON. The host gateway environments already carry 4.26.0.

### What changed in v1.0.0-team.1 (2026-12-08)

Upstream base moves from hermes-agent **v0.23.6** (`a6d60eda2a`) to **v1.0.0** (`2e0157dd93`), so the extension counter restarts at 1 (spec `docs/superpowers/specs/2026-12-08-vendor-upgrade-agent-v1000.md`):

- **The agent baseline is replaced and the 122 agent-side patches are re-anchored on it**: 105 apply unchanged, 17 were ported. Two defaults stay as this fork had them although upstream 1.0.0 changed both to "unlimited": a conversation's default turn cap stays 200 and a subagent's default step cap stays 250. Upstream's new `scheduled_until` column sits last in the kanban task table.
- **Two patches write into a directory upstream no longer reads**: 375 and 396 put the exa and semantica MCP catalog entries into `optional-mcps/`, which upstream deleted in 1.0.0. The files still land, but nothing reads them; whether to retire or re-home the two patches is an open decision.
- **Install docs move their checkout tag to v1.0.0** and `requirements.txt` raises its upper bound to `<1.1`. No profile, skill or host patch changes. This release does not update the host install tree.

### What changed in v0.23.6-team.6 (2026-12-08)

Upstream base stays hermes-agent **v0.23.6** (`a6d60eda2a`). This extension release carries the team-content changes that landed after the v0.23.6-team.5 asset shipped (specs `docs/superpowers/specs/2026-12-08-zcode-420-sync-tar-fix.md`, `2026-12-08-decisions-execution-zcode-release.md`):

- **The tech-components ledger gets a note on the ZCode 4.2.0 sync batch** (`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md`). Its new section 二-15 records the baseline move from 4.0.0 to 4.2.0 (upstream main head `82a618d4`, no version tag yet), the patch count 17 → 19 (patch 019 moves the desktop `tar` dependency from 7.5.13 to 8.1.5; patch 020 fixes one upstream end-to-end stub), the telemetry `@opentelemetry/core` pin raised to 2.12.0, and the new `yc-cli-build` regression face. The change log gains two lines, one for the sync batch and one for the same-day decisions batch.
- **The Ycode version line in both READMEs moves to 4.2.0.**
- This release changes no profile, skill, patch or install doc. It ships with the AIStudio **1.0.30-overlay** distribution (spec `docs/superpowers/specs/2026-12-08-release-v1.0.30-overlay.md`).

### What changed in v0.23.6-team.5 (2026-12-07)

Upstream base stays hermes-agent **v0.23.6** (`a6d60eda2a`). This extension release carries the team-content changes that landed after the v0.23.6-team.4 asset shipped (specs `docs/superpowers/specs/2026-12-06-host-certified-image-source-fence.md`, `2026-12-07-ten-article-absorption.md`, `2026-12-07-p143-p150-landing.md`, `2026-12-07-outcome-eval-evidence-binding.md`):

- **The `hermes-source-patch-persistence` skill is rewritten for the certified-image flow** (skill version 1.2.0 → 2.0.0). Since 2026-12-06 the host install tree `~/.hermes/hermes-agent` is maintained patch by patch from a certified image, and a watchdog restores the tree to that image. The old text asked for commits inside the install tree and for in-place re-patching, which is the opposite of the current rule. The new text follows the certified-image flow: where to change, how to register, what to verify, what to check first when a function goes missing, and a table that maps eight old practices to their current replacements.
- **Four skills take in the four modes of the retired host skill `agent-teams-fusion`**: `delegation-brief-format` 1.13.0 → 1.14.0 (the three delegation questions and the atomic-delta execution clause), `kanban-heavy-fusion-playbook` 1.0.0 → 1.1.0 (the three gates for accepting a capability change), `article-methodology-fusion` 2.0.2 → 2.1.1 (source verification in step 2 with a four-tier credibility table, and "separate fact from inference"), `rules-effectiveness-audit` 1.0.0 → 1.1.0 (the one-component-at-a-time ablation discipline). Each addition names its source and the reason for the rewrite; one sentence that contradicted the verified result and four gaps already tracked in the ledger were left out.
- **The absorption ledger gains rounds L039 and L040** (`team/shared/research/absorption-ledger.md`): table 1 adds the two round rows; table 2 adds twelve rows (P143–P151 from L039, P152–P154 from L040) and renumbers six rows whose numbers had collided with earlier ones (P007–P012 → P137–P142). The ledger header now states the numbering rule (unique within each table, next number is the highest plus one), and a guard test fails on a duplicate number.
- This release changes no profile, patch or install doc. It ships with the AIStudio **1.0.28-overlay** distribution (spec `docs/superpowers/specs/2026-12-07-release-v1.0.28-overlay.md`).

### What changed in v0.23.6-team.4 (2026-12-06)

Upstream base stays hermes-agent **v0.23.6** (`a6d60eda2a`). This extension release carries the team-content changes that landed after the v0.23.6-team.3 asset shipped (spec `docs/superpowers/specs/2026-12-06-n39-closeout-policies-team4.md`):

- **rea-reverse-engineering skill moves its Kuna row to 1.1015** (skill version 1.7.0 → 1.7.1): the provider-matrix row, the Kuna semantics note and the `metadata.source` lineage now read 1.997 → 1.1004 → 1.1014 → 1.1015, with the 1.1014 rollback note kept.
- **Tech-components ledger gains the seventh local-side comparison** (`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md`, §二-14): the Kuna 1.1014 → 1.1015 upgrade with its release-digest check and doctor and decompile readings; no other local component was re-measured.
- **Absorption ledger rules on two deferred policies** (`team/shared/research/absorption-ledger.md`, table 2): P112 (a five-day cooling period for new OpenExecutive dependencies) and P115 (registering the x402 multi-payee split in EVENTS) are both recorded as not absorbed, each with its dated rationale; the L035 round counts are unchanged.
- **New: the hermes safe-update wrapper script** (`skills/devops/hermes-gateway-operations/scripts/host-safe-update.sh`; the `hermes-gateway-operations` skill gains a "Safe update (after an upstream release)" section and moves 1.1.0 → 1.2.0). When the checkout tree carries the certified image's overlay, a plain `hermes update` stashes the tree and restores it through a three-way merge, and the result no longer matches the certified image. The script turns one update into a rollback-able transaction: stop the watchdogs, take the tree write lock, restore the pristine release, update, replay the certification pipeline, verify, then restart the gateway once running turns have drained. The default entry point is a dry run; nothing is written without `--apply`, and any failed step returns to the rollback point and writes a receipt. 52 contract tests run the whole flow against a fake host in a temp directory (spec `docs/superpowers/specs/2026-12-06-host-safe-update-wrapper.md`). **The script has not been run on the real host yet.**
- This release changes no profile, patch or install doc; it ships with the AIStudio **1.0.27-overlay** distribution (spec `docs/superpowers/specs/2026-12-06-release-v1.0.27-overlay.md`).

### What changed in v0.23.6-team.3 (2026-12-06)

Upstream base stays hermes-agent **v0.23.6** (`a6d60eda2a`). This extension release carries the team-content changes that landed after the v0.23.6-team.2 asset shipped, led by absorption round L038 (spec `docs/superpowers/specs/2026-12-06-hermes-agent-local-port-and-team3.md`, team.3 section):

- **Four skill texts re-versioned** (L038 absorption): claim-check 1.3.0 → 1.4.0 (new layer 6: call/session claims need a connected-call record, past-work claims need current-turn evidence unless clearly a paraphrase, retry rechecks capped at `MAX_CHECKS = 2` — OpenExecutive #1200); worker-completion-independence-verification 1.12.0 → 1.13.0 (§10: a run self-reporting "done" is not delivery — the runner delivers the setter-bound message once, under the setter's identity — OpenExecutive #1154/#1213); prompt-injection-guard 1.5.0 → 1.7.0 (v1.6 §13 short reads do not consume the check budget and §14 `read_web_page` joins the page-open gate set; v1.7 §15 a saved URL is a connection-time criterion — re-validate on every connection and refuse redirects — OpenExecutive #1212/#1161, rakazo #7604); security-tool-acceptance-testing 1.5.0 → 1.6.0 (recipe 9: stable numbered-ledger evolution for threat-model entries; recipe 10: honest crypto-agility disclosure — the algorithm assumption is an explicit numbered entry and no-fallback is stated as no-fallback — shirudo threat-model delta).
- **Absorption-ledger L038 round rows and tech-components-ledger §3.9 (coding-tools domain, 14 rows) ride along** (`team/shared/research/absorption-ledger.md`, `team/shared/research/tech-components-ledger.md`).
- **security-tool-acceptance-testing now ships the file its SKILL.md has referenced since the addyosmani A2 absorption**: `references/quality-gate-template.py` (MIT; Python port of the evidence-availability gate; taken from the 2026-11-14 live copy, card id anonymized for this package).
- **The tree also carries the N38 closeout and round-2 batches** that landed after the team.2 asset (specs `2026-12-04-n38-pending-closeout`, `2026-12-05-n38-closeout-followups`, `2026-12-05-n38-round2-decisions`): third-party plugin copies refreshed to the host-deployed revisions (hindsight 1.0.1 → 1.2.4 across profiles, langfuse, homeassistant, spotify; ~800 files), persona/shared-rule/skill/knowledge-base repo↔host alignment (~500 files, 24 host-only skills brought in, 8 public threat-intel entries), in-package internal identifiers replaced with placeholders, the family-adjacent education domain removed from the public package, and the default model unified to glm-5.3-flash across profiles.
- **Install docs corrected**: PyPI's public `hermes-agent` caps at **0.19.0** (checked 2026-12-06), so the pip routes in this package cannot install the required ≥0.22.4 baseline; installation follows the hermes-agent source tree (clone upstream → checkout v0.23.6 → `pip install -e ".[all]"`), and `requirements.txt`'s header note now states the v0.23.6 baseline.
- **Tool pins re-measured against the live host venv** (`pip list`, 2026-12-06): aiohttp 3.14.5 → 3.14.3, cryptography 50.0.1 → 50.0.0; ten reference-zone tools now installed in the host baseline venv moved into the pinned zone with measured versions (defusedxml, faster-whisper, matplotlib, mcp, modelscope, pandas, pymupdf, pytest, torch, youtube-transcript-api).
- **`patches/apply-source-patches.sh` synced with the host pipeline script** (2.0 KB stub → the full registered pipeline: 42 active patch entries plus tree-write gate, skills guard, syntax and dependency gates; workspace roots stay at `$HOME` per this package's no-machine-specific-paths ruling; internal card ids in comments anonymized).
- Ships with the AIStudio **1.0.26-overlay** distribution (spec `docs/superpowers/specs/2026-12-06-hermes-agent-local-port-and-team3.md`).

### What changed in v0.23.6-team.2 (2026-12-04)

Upstream base stays hermes-agent **v0.23.6** (`a6d60eda2a`). This extension release carries the profile-content changes that landed after v0.23.6-team.1, all from absorption round L035 (spec `docs/superpowers/specs/2026-12-03-tech-ledger-refresh-delta-absorption.md`):

- **Permission semantics** (`team/profiles/_shared/02-org-orchestration/permission-semantics.md`): three rules grew to six — default deny, class-level subtraction, and writing the verdict into the same decision, with cases 4–6 added.
- **Defensive patterns** (`team/profiles/_shared/defensive-patterns.md`): a new second section — revocation closes in-flight chains and recovery does not raise privileges (three additions).
- **Six skill texts re-versioned** (OpenExecutive line): prompt-injection-guard 1.5.0, ccswitch-codex-provider-management 1.2.0, cybernetics-dual-lens 1.6.0, kanban-crash-recovery 1.2.0 → 1.3.0, kanban-worker-crash-triage-orch (failure-marker addition), delta-research-dispatch 1.2.0; decision tiers v1.3 (`team/shared/decision-tiers.yaml`).
- **Three of those skills aligned with the live copies** (2026-12-04, found while verifying this release): the live profile copies had diverged from this package under the same version numbers, so this package now takes the live text — prompt-injection-guard 1.5.0 gains §12 (own sentences excluded from injection checks) and the sharper §11 criteria; ccswitch-codex-provider-management 1.2.0 takes the four sensitive-data rules with the owner and app_type check; kanban-crash-recovery takes the live v1.2.0 section and keeps the 1.3.0 items 4–7 on top of it. The wider drift between this package and the live copies (27 SOUL.md files, 56 `creative/*` skills, hindsight plugin copies, several `_shared` rule files) is listed as a known issue in the AIStudio release notes and is left to a dedicated sync batch.
- No overlay patch changes in this extension release. It ships with the AIStudio **1.0.25-overlay** distribution (spec `docs/superpowers/specs/2026-12-04-release-v1.0.25-overlay.md`).

### What changed in v0.23.6-team.1 (2026-12-02)

Upstream base bumped hermes-agent **v0.23.5 → v0.23.6** (`a6d60eda2a`, released 2026-12-02; 2545 commits / 4998 files — the largest single-version delta so far). No profile content changes; overlay patches re-anchored onto the new baseline (per-patch dispositions in the AIStudio ledger spec). Replay numbers are recorded in the AIStudio spec `docs/superpowers/specs/2026-12-02-tech-ledger-latest-compat.md`.

### What changed in v0.23.5-team.2 (2026-11-29)

Upstream base stays hermes-agent **v0.23.5** (`a428f5344f`). This extension release adds five overlay patches on the agent side: **822** delivery-version stale guard — a review report copied from before the card was edited can no longer complete the card; **823** CompletionHandoff three-pillar normalization — `complete_task` maps the `artifacts`/`decision` aliases onto `artifacts_produced`/`decisions`, fills the three pillars with empty lists and records every autofill in `metadata.handoff_autofilled` (contract: ontology v1.5); **824** task directory default — a card created without a workspace kind gets a managed per-task dir instead of a forced worktree with no path, and declared workspace artifacts are registered in place; **825** one shared human-gate approval store across profiles, and dispatcher health that separates "waiting on a human decision" from a stall; **826** loop-liveness watchdog hostile-load tolerance, now patch-carried with its config fields and tests. Replay: **523/523 patches applied (agent 119 + studio 390 + zcode 14)**. The ontology file rises to v1.5. Specs `docs/superpowers/specs/2026-11-27-delivery-version-stale-guard.md`, `2026-11-29-host-hotfix-port-v0235.md`. The team tree also carries the 2026-11-29 research-card closeout (nine skill texts re-versioned, the wih engine synced to the upstream v1.5.2 delta, six skill sources refreshed from the host; spec `docs/superpowers/specs/2026-11-29-ledger-delta-closeout.md`).

### What changed in v0.23.3-team.1 (2026-11-20)

Upstream base hermes-agent **v0.23.2 → v0.23.3** (`caafe5389a`, 1675 commits / 3948 files). Headline upstream change: the session-store layer was consolidated — 60+ root `hermes_state_*.py` modules merged into a `persistence/` package. Overlay patches re-anchored accordingly: prefix-chain table (485) and readpool TTL (755) moved into the new package (patch routing table extended with `persistence/`), followups storage adapted to the new `state_meta` API. Replay: 489/489 patches applied, combined-tree pytest green net of pre-existing reds, runtime overlay 194/194 in sync.

### What changed in v0.23.2-team.1 (2026-11-18)

- **Base bump + runtime re-mirror**: hermes-agent base v0.23.1 → v0.23.2 (vendor upgrade 2026-11-18, spec `docs/superpowers/specs/2026-11-17-vendor-upgrade-agent-v0232.md`); extension counter reset to 1. No profile content changes; runtime/ overlay re-mirrored 20 files against the new injected baseline (upstream plugin-catalog/gateway/approval/redact streams). 16 patches hand-reanchored onto the new baseline; full replay 491/491.
- Previous releases in the 0.23.1 base line: v0.23.1-team.1..team.3 (below).

### What changed in v0.23.1-team.1 (2026-11-10)

- **Base bump + runtime re-mirror**: hermes-agent base v0.23.0 → v0.23.1 (vendor upgrade 2026-11-10, spec `docs/superpowers/specs/2026-11-10-vendor-upgrade-agent-v0231.md`); extension counter reset to 1. No profile content changes; runtime/ overlay re-mirrored 12 files against the new injected baseline (upstream plugin-catalog/telegram/gateway streams).
- Previous releases in the 0.23.0 base line: v0.23.0-team.1..team.2 (below).

### What changed in v0.23.0-team.1 (2026-11-06)
The current AIStudio **1.0.40-overlay** distribution carries agent teams **v1.1.2-team.1** (repo head; v1.1.1-team.3 was never shipped in a release, and v1.1.1-team.1 was never shipped in a release; 1.0.37 carried v1.1.0-team.2; 1.0.36 carried v1.1.0-team.1; 1.0.36 carried v1.0.8-team.3; 1.0.35 carried v1.0.8-team.2; the published 1.0.32-overlay assets carried v1.0.4-team.1; 1.0.30 carried v1.0.0-team.1; 1.0.29 carried v0.23.6-team.6; 1.0.18–1.0.20 carried v0.23.3-team.2, 1.0.21 carried v0.23.4-team.1, 1.0.22 carried v0.23.5-team.2, 1.0.23 and 1.0.24 carried v0.23.6-team.1, 1.0.25 carried v0.23.6-team.2, 1.0.26 carried v0.23.6-team.3, 1.0.27 carried v0.23.6-team.4, 1.0.28 carried v0.23.6-team.5), hermes-agent upstream **1.1.2** (repo head), yuan **v2.107.12**, and Ycode **4.2.0** (repo head; the published 1.0.18 and 1.0.19 assets carried 3.18.2, 1.0.20 through 1.0.28 carried 4.0.0). These module versions are independent; the yuan and Ycode versions are not part of the team extension counter.

- **Base bump only**: hermes-agent base v0.22.7 → v0.23.0 (vendor upgrade 2026-11-06, spec `docs/superpowers/specs/2026-11-06-vendor-upgrade-agent-v0230.md`); extension counter reset to 1. No profile content changes.

### What changed in v0.22.7-team.1 (2026-11-04)

- **Base bump only**: hermes-agent base v0.22.6 → v0.22.7 (vendor upgrade 2026-11-04, spec `docs/superpowers/specs/2026-11-04-vendor-upgrade-agent-v0227.md`); extension counter reset to 1. No profile content changes.

### What changed in v0.22.6-team.1 (2026-11-03)

- **Base bump only**: hermes-agent base v0.22.5 → v0.22.6 (vendor upgrade 2026-11-03, spec `docs/superpowers/specs/2026-11-03-vendor-upgrade-agent-v0226.md`); extension counter reset to 1. No profile content changes.

### What changed in v0.22.5-team.1 (2026-10-27)

- **Incremental refresh**: 2026-10-14 fusion batch synced — skillguard v1.2.0 supply-chain rules (SG-013 embedded-instruction / SG-014 tool-description-code consistency / SG-015 rug-pull, with round-trip test fixtures), `llm-redteam` multi-turn adversarial strategies, AIG registration + 3 gaps in `_shared/hack-tool-registry.md`, DSH-style structured finding store in `_shared/hack-knowledge-index.md`, skill admission gate (G-A4) in `platform-skill-miner`, Checklist reflection verification in `_shared/03-evolution-memory/output-contract.md`
- **17 root skills refreshed** to live state (cost-ledger, weixin ops series, public-repo-release v1.2.0, etc.)
- **Privacy re-audit**: 5 weixin account-ID leaks caught and re-placeholderized (including 1 real token in `shared/profiles.yaml` carried since v3.2)
- Previous releases: v3.2 added `[已移除]` (41st profile); v3.1 added hack team (4 profiles); v3.0 added Windows installer + six-layer `_shared` structure

## Profile Roster / Profile 名册

> 本仓 27 个 profile，横跨 8 个领域团队。历史分发包曾含 41 个（其中 IC 设计团队 11 个已退役，家庭团队因隐私从不入库）——历史口径保留在下方名册表。

### Swarm Team (4 profiles) — Software Engineering

| Profile | Title | Role Identity | Core Capabilities | SOUL Lines |
|---------|-------|---------------|-------------------|------------|
| `orchestrator` | Orchestrator（调度路由器） | Router, not executor | Smart routing; task decomposition; worker assignment | 340 |
| `worker-coder` | 开发工程师 (Worker-Coder) | 实现者，不是决策者 | ACP Claude Code delegation; architecture; deployment; code review (absorbed architect/deployer/reviewer) | 515 |
| `worker-researcher` | 研究分析工程师 (Worker-Researcher) | 调研者，不是决策者 | Multi-source research; information synthesis; report writing | 364 |
| `worker-tester` | 测试工程师 (Worker-Tester) | 独立验证者 | Independent verification; test design; quality gates | 310 |

### Product Team (2 profiles) — Product Management

| Profile | Title | Role Identity | Core Capabilities | SOUL Lines |
|---------|-------|---------------|-------------------|------------|
| `product-manager` | 产品经理 (Product Manager) | 产品领导者，不是功能搬运工 | Problem definition; PRD; RICE prioritization; feedback analysis (absorbed prioritizer/feedback) | 329 |
| `product-researcher` | 产品研究员 (Product Researcher) | 市场情报专家，不是泛泛调研员 | Competitive analysis; TAM/SAM/SOM; user research; trend identification | 275 |

### Ops Team (4 profiles) — DevOps & SRE

| Profile | Title | Role Identity | Core Capabilities | SOUL Lines |
|---------|-------|---------------|-------------------|------------|
| `ops-sre` | 站点可靠性工程师 (SRE) | 可靠性守护者 | SLO definition; observability; error budgets; chaos engineering | 239 |
| `ops-incident-commander` | 事件响应指挥官 (Incident Commander) | 压力下的锚点 | Severity classification; response coordination; post-mortem | 293 |
| `ops-devops` | DevOps自动化工程师 (DevOps Automator) | 基础设施即代码践行者 | IaC; CI/CD pipelines; K8s; zero-downtime deploy | 340 |
| `ops-eval` | Agent评估工程师 (Workflow Evaluator) | 工作流度量工程师 | Weekly metrics; 6-dimension assessment; continuous improvement | 417 |

### Platform Team (2 profiles) — Self-Improving System

| Profile | Title | Role Identity | Core Capabilities | SOUL Lines |
|---------|-------|---------------|-------------------|------------|
| `platform-skill-miner` | 平台技能挖掘师 (Skill Miner) | 模式识别者 | Scan completed tasks; pattern clustering; skill extraction | 334 |
| `platform-ontology-curator` | 本体策展师 (Ontology Curator) | 语义层守门人 | ontology.md maintenance; semantic layer evolution; marking propagation | 334 |

### AI Team (5 profiles) — AI 研究

| Profile | Role |
|---------|------|
| `aiteam-architecture` | Transformer/MoE/推理引擎架构调研 |
| `aiteam-multimodal` | 视觉-语言/多模态对齐调研 |
| `aiteam-embodied` | 具身智能/世界模型调研 |
| `aiteam-training` | 训练算法/对齐技术调研 |
| `aiteam-scout` | arXiv/会议前沿侦察 |

> 原 `aiteam-orchestrator`（领域网关）已于 2026-11-18 并入顶层 `orchestrator`，目录已删（提交 `36df007ea`）。

### Pay Team (3 profiles) — 支付清算

| Profile | Role |
|---------|------|
| `pay-infra` | 支付基础设施/核心系统 |
| `pay-clearing` | 清算/对账/差错处理 |
| `pay-fintech` | 跨境支付/合规/风控 |

> 原 `pay-orchestrator`（领域网关）已于 2026-11-18 并入顶层 `orchestrator`，目录已删（提交 `36df007ea`）。

### Data Team (3 profiles) — 实时数据栈

| Profile | Role |
|---------|------|
| `data-infra` | 集群基础设施/容器化 |
| `data-arch` | 数仓架构/数据建模 |
| `data-flink` | Flink 流批处理调优 |

> 原 `data-orchestrator`（领域网关）已于 2026-11-18 并入顶层 `orchestrator`，目录已删（提交 `36df007ea`）。

### [已移除] Team (11 profiles) — IC 设计自动化

| Profile | Role |
|---------|------|
| `[已移除]` | [已移除] 算法架构师 |
| `[已移除]` | 器件物理/寄生提取 |
| `[已移除]` | 工艺设计套件 |
| `[已移除]` | 工具链/流程集成 |
| `[已移除]` | 后端/签核/DFM |
| `[已移除]` | 设计验证 |
| `[已移除]` | IP 核集成 |
| `[已移除]` | 封装测试 |
| `[已移除]` | 模拟混合信号 |
| `[已移除]` | AI for [已移除] |
| `[已移除]` | [已移除] software reverse engineering (static-only) |

### Hack Team (4 profiles) — 安全审计与红队（授权测试）

| Profile | Role |
|---------|------|
| `hack-recon` | 被动侦察/资产测绘/OSINT |
| `hack-auditor` | 代码审计/白盒分析 |
| `hack-exploit` | PoC 验证/受控利用（仅授权范围） |
| `hack-forensics` | 取证分析/逆向/证据固定 |

> Hack 团队仅用于授权测试场景；所有派卡须过授权门判定（SOUL 红线）。

### Domain Gateway Pattern / 领域网关原则

（2026-11-18 起）`aiteam` / `pay` / `data` 三个领域不再各设 orchestrator：三个领域网关档位已并入顶层 `orchestrator`，由顶层直接把任务派给各领域的执行档位（提交 `36df007ea`）。派单约定保存在技能 `skills/devops/domain-team-dispatch/SKILL.md`。

## Architecture / 架构

```
Gateway Messages (Matrix/Weixin/API Server/Email)
    ↓
┌─────────────────────────────────────────────────────┐
│  Orchestrator (顶层路由器 + 分解器)                  │
│  Smart routing: light/medium/heavy by complexity    │
│  workspace by board type: dir (plain) / worktree    │
│  (project-scoped, persistent git branch)            │
└──────────────────┬──────────────────────────────────┘
                   ↓
   ┌──────┬──────┬────┬──────┬──────┬────┬────┬────┐
   swarm   product  ops  platform aiteam  pay   data  hack
   board    board  board    board  board board board board
   (4)      (2)    (4)      (2)    (5)   (3)   (3)   (4)
```

**8 Kanban Boards**（与 `team/shared/domain-registry.yaml` 的活跃条目逐条对应）: `swarm` (software), `product` (PM), `ops` (SRE), `platform` (self-improvement), `aiteam` (AI research), `pay` (payment/clearing), `data` (data stack), `hack` (authorized security testing). `eda` 团队不随公开包分发（2026-12-25 起，登记条目与技能一并移除）。

## Key Features / 核心特性

- **Smart Routing**: Gateway messages routed by complexity — light (≤2 tools) direct execute, medium (3-5) light tracing, heavy (≥6) full Kanban flow.
- **Persistent Workspaces**: task workspaces default by board type — plain boards default to a shared directory (`workspace_kind="dir"`), project-scoped boards default to worktree (`<repo>/.worktrees/<task-id>/`, outputs persist as commits, multiple tasks run in parallel without file conflicts); explicit `scratch|worktree|dir` overrides at card creation.
- **Loop Engineering Gates**: Every `kanban_complete` must pass verification gates (acceptance criteria extracted from task body, verified by tools not self-report).
- **ACP Coding Delegation**: Coding work delegated to external coding agents via `acp_send` (claude / codex / zcode — zcode is the coding engine Ycode in this system, bridged via `zcode-acp-server`). Workers don't write code directly; the default provider is per-profile config.
- **PII Hardened**: Real emails → `your@email.com`, username paths → `$HOME/`, secrets → `${ENV_VAR}` placeholders.
- **Forward-Deployed Protocol**: Every worker's first step is frontline reconnaissance (read_file + search_files + session_search), not immediate execution.
- **Column Gates (opt-in)**: Done-column human approval available via `gates.json` — copy [`gates.template.json`](gates.template.json) to `<boards_root>/<slug>/gates.json` (beside the board's `kanban.db`). `requiredHumanApproval` demands a human-written `APPROVED` verdict in the task text (approval is a human artifact, not a UI toggle); absent file = no gates, existing boards unchanged. Semantics: `hermes_cli/kanban_gates.py` is the single source of truth.

## Quick Start / 快速开始

```bash
# Clone (shallow — skills are bundled per-profile)
git clone --depth 5 https://github.com/issac-new/SwarmTeam.git
cd SwarmTeam

# Install all profiles (Windows: install-windows.ps1 / install-windows.bat)
powershell -ExecutionPolicy Bypass -File install-windows.ps1

# Or install a single profile via Hermes native import
hermes profile install profiles/worker-coder --alias -y
```

### Prerequisites

- [Hermes Agent](https://hermes-agent.nousresearch.com) installed (`curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash`)
  - Install-route note (2026-12-06): PyPI's public `hermes-agent` caps at **0.19.0**, below the ≥0.22.4 baseline this package requires — `pip install hermes-agent` cannot satisfy it. Install from the hermes-agent source tree instead: `git clone` the upstream repo, `git checkout v1.0.0`, then `pip install -e ".[all]"`. The same applies to `requirements.txt` (dependency face only; the framework itself comes from the source tree).
- Git repo initialized at `~/hermes-docker-sandbox/workspace/` (worktree base)
- API keys in `~/.hermes/.env` (see `shared/profiles.yaml` for required env vars)

## Shared Configuration / 共享配置

| File | Purpose |
|------|---------|
| `shared/profiles.yaml` | Single source of truth for all profile configs (model, provider, toolsets) |
| `shared/generate-configs.py` | Generates per-profile config.yaml from profiles.yaml |
| `shared/setup-hindsight-banks.py` | Initializes Hindsight memory banks per profile |
| `shared/start-gateway-with-dashboard.sh` | Unified gateway + dashboard launcher |
| `global_kanban_rules.md` | Shared kanban rules (workspace_kind, privacy, worktree mechanism) |
| `config.yaml` | Global Hermes config (gateway, kanban dispatcher, platforms) |

## License

MIT — use freely for your own multi-agent deployments.
