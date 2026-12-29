---
name: orchestrator-kanban-tracing
description: Lifecycle rules for the Gateway orchestrator's mandatory routing-trace cards (triage self-cards + kanban_complete). Covers the triage/initial_status conflict, created_cards attribution failures, and why hand-editing SQLite is forbidden. Use whenever an orchestrator profile must open a triage card for an inbound message and then complete that same card itself after fan-out.
version: 1.0.0
platforms: [linux, macos]
environments: [kanban]
metadata:
  hermes:
    unattended: confirm
    tags: [kanban, orchestration, routing, audit-trail]
    related_skills: [kanban-orchestrator, kanban-worker]
---

# Orchestrator Kanban Tracing — self-card lifecycle

> Companion to `kanban-orchestrator` (which covers decomposition). This skill covers the **audit-trail self-card** an orchestrator opens for an inbound Gateway message and must then complete itself. Learned from a real session where two kernel constraints collided and the completion failed twice.

## The trap

Profile rules may require: heavy Gateway message → `kanban_create(triage=True)` first → execute/fan out → `kanban_complete` as the last step before replying. Two kernel behaviors break the naive version of this flow:

1. **`triage=True` overrides `initial_status="running"`.** The card lands in `triage`. `kanban_complete` on a `triage` card fails with `unknown id or already terminal` — complete only accepts `running`/`ready`-family states.
2. **`created_cards=[...]` is attribution-checked.** The kernel verifies each id exists AND was created by this worker's profile in this run. A self-assigned triage card id, or child ids the kernel can't attribute, blocks completion with `created_cards do not exist or were not created by this worker`. The card stays in-flight; retrying with the same ids fails identically.

## Safe pattern

```python
# 1. Open the trace card (triage per routing rules; accept it stays in triage)
t0 = kanban_create(title="<msg summary> — 编排任务",
                   assignee="<your-own-profile>",
                   triage=True,
                   body="分解计划: lane1 -> lane2 ...")["task_id"]

# 2. Fan out children with parents=[t0]; capture each returned id
t1 = kanban_create(..., parents=[t0])["task_id"]
t2 = kanban_create(..., parents=[t1])["task_id"]

# 3. Complete the trace card WITHOUT created_cards.
#    Children are already linked via parents= on their own rows;
#    list ids in metadata instead (advisory, not kernel-verified).
kanban_complete(task_id=t0,
                summary="decomposed into t1(research)->t2(synthesize)",
                metadata={"children": [t1, t2]})
```

If step 3 still refuses because the card is in `triage`:

- `kanban_show(task_id=t0)` first to confirm the actual status.
- `kanban_comment(task_id=t0, body=<decomposition summary + child ids>)` so the audit trail exists.
- Leave the card for the operator / specifier profile to move out of triage — that is what the triage queue is for.

## Post-completion correction path (defects found after kanban_complete)

Acceptance review may find defects only after the worker already completed the card. Two kernel behaviors block the naive correction flow:

- `kanban_request_changes` is refused for terminal (`done`) cards — it only applies to cards in the review lane / non-terminal states. The error surfaces as `task not found` even though the id still resolves in SQL.
- `kanban_create(parents=[<done card>])` is refused with `unknown parent task(s)` — terminal cards cannot anchor new children at create time.

Working pattern:

1. `kanban_comment` on the done card: the full correction task-book — per-finding fix instructions, the boundary of what must NOT change (already-verified parts), acceptance criteria, and a hardened closing contract ("留逐项对照 comment 后等待复核，勿自行 complete"). This preserves the audit trail on the original card.
2. `kanban_create` a fresh correction card with NO `parents=`; duplicate the task-book in the body (workers cannot be assumed to read the old card), same `assignee` and same `workspace_path` so artifacts are corrected in place.
3. Harden the closing contract on the correction card — require per-item response and explicit wait-for-review — because the original card failed exactly that gate.
4. Re-verify the correction with the same independent mechanical checks as the first review; do not accept the fix on self-report.

## Dispatcher pickup race (self-card snatched mid-run)

A self-owned trace card that lands in `running`/`ready` can be re-assigned within seconds (observed: ~12s after create) to a fresh worker run with its own run-row. Consequences and rules:

- Your own `kanban_complete(task_id=t0)` then fails with a stale-run rejection even though you created the card this session — the card's run-row now belongs to the spawned worker. That is correct behavior, not a kernel bug.
- Do NOT fight the pickup by completing from your side anyway: that is concurrent verification of your own work (FM-P6, forbidden). The picked-up run owns completion.
- Make the race survivable at create time: when execution is done inline and the card is only a trace, write the body as a self-contained handoff — work-already-done statement + full anchor/artifact list + "grep-verify each item, then complete" — so whichever run picks it up can mechanically verify and finish it without your context.
- Hand off via `kanban_comment` with the per-item acceptance checklist. On old-layout boards (`boards/<slug>/` layout, not the central root DB) `kanban_comment`/`kanban_complete` must carry `board=<slug>` or the call is rejected — omitting it is the usual second failure right after the stale-run rejection.
- Confirm the end state by reading the card (`kanban_show` or SQL), never by assuming the worker finished; report the handoff, not the completion.

## What NOT to do

- **Do NOT `sqlite3 ... UPDATE tasks SET status='done'`** to force-complete a stuck card. It bypasses the kernel's run-row accounting, heartbeat/reclaim bookkeeping, and event log. A direct SQL write makes the dashboard lie about how the card finished. (Done once under time pressure; recorded here so it isn't repeated.)
- **Do NOT pass `initial_status="running"` together with `triage=True`** expecting running to win — triage wins.
- **Do NOT retry `kanban_complete(created_cards=[...])` with the same rejected ids** — the attribution check is deterministic; drop the field or pass `created_cards=[]`.

## Quick verification

```bash
sqlite3 ~/.hermes/kanban/boards/<board>/kanban.db \
  "SELECT id, status, assignee FROM tasks WHERE id IN ('<t0>','<t1>','<t2>');"
```

Expected after a clean run: trace card `done` (or `triage` + explanatory comment), children `todo`/`ready` with correct `parents`.

## Dispatch-worthiness pre-check (optional clef-jev gate, 2026-10-16 C-4)

Before `kanban_create` fans out a **heavy** card (goal_mode, multi-worker decomposition, or anything whose body took real design effort), you can ask the local clef service whether the body is dispatch-ready. The card still gets created by you — clef only returns a candidate label plus confidence.

```bash
JEVDIR=~/.hermes/skills/devops/clef-jev
curl -s -m 5 http://127.0.0.1:8000/health                              # must be 200
python3 "$JEVDIR/scripts/clef_jev.py" decide <request.json>             # choice: dispatch / defer / ask_user
python3 "$JEVDIR/scripts/clef_jev.py" decide <request.json> --dry-run   # validate the body offline first
```

Boundaries:

- **Selection is not permission.** A `dispatch` label does not release the card; a `defer` label does not block it. You own the decision and the card.
- Put the body's acceptance criteria, prerequisites, and known blockers in `state`. Do not paste the decision you already made — that turns the check into an echo chamber.
- If health is not 200 or the CLI returns rc=1, proceed on your original path. Never substitute main-LLM self-assessment and call it a clef result.
- Receipts are appended automatically to `~/.hermes/logs/clef-decisions.jsonl`. Once enough accumulate, run `devops/eval-calibration` for an ECE/Brier/NLL check. The local clef has no calibration run of its own — do not cite upstream Jev's 85% accuracy as if it were clef's.
