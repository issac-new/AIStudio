---
name: kanban-worker
description: Pitfalls, examples, and edge cases for Hermes Kanban workers. The lifecycle itself is auto-injected into every worker's system prompt as KANBAN_GUIDANCE (from agent/prompt_builder.py); this skill is what you load when you want deeper detail on specific scenarios.
version: 2.1.0
platforms: [linux, macos, windows]
environments: [kanban]
metadata:
  hermes:
    unattended: confirm
    tags: [kanban, multi-agent, collaboration, workflow, pitfalls]
    related_skills: [kanban-orchestrator]
---

# Kanban Worker — Pitfalls and Examples

> You're seeing this skill because the Hermes Kanban dispatcher spawned you as a worker with `--skills kanban-worker` — it's loaded automatically for every dispatched worker. The **lifecycle** (6 steps: orient → work → heartbeat → block/complete) also lives in the `KANBAN_GUIDANCE` block that's auto-injected into your system prompt. This skill is the deeper detail: good handoff shapes, retry diagnostics, edge cases.

## Workspace handling

Your workspace kind determines how you should behave inside `$HERMES_KANBAN_WORKSPACE`:

| Kind | What it is | How to work |
|---|---|---|
| `scratch` | Fresh tmp dir, yours alone | Read/write freely; it gets GC'd when the task is archived. |
| `dir:<path>` | Shared persistent directory | Other runs will read what you write. Treat it like long-lived state. Path is guaranteed absolute (the kernel rejects relative paths). |
| `worktree` | Git worktree at the resolved path | If `.git` doesn't exist, run `git worktree add <path> ${HERMES_KANBAN_BRANCH:-wt/$HERMES_KANBAN_TASK}` from the main repo first, then cd and work normally. Commit work here. |

## Tenant isolation

If `$HERMES_TENANT` is set, the task belongs to a tenant namespace. When reading or writing persistent memory, prefix memory entries with the tenant so context doesn't leak across tenants:

- Good: `business-a: Acme is our biggest customer`
- Bad (leaks): `Acme is our biggest customer`

## Good summary + metadata shapes

The `kanban_complete(summary=..., metadata=...)` handoff is how downstream workers read what you did. Patterns that work:

**Coding task:**
```python
kanban_complete(
    summary="shipped rate limiter — token bucket, keys on user_id with IP fallback, 14 tests pass",
    metadata={
        "changed_files": ["rate_limiter.py", "tests/test_rate_limiter.py"],
        "tests_run": 14,
        "tests_passed": 14,
        "decisions": ["user_id primary, IP fallback for unauthenticated requests"],
    },
)
```

**Coding task that needs human review (review-required):**

For most code-changing tasks, the work isn't truly *done* until a human reviewer has eyes on it. Block instead of complete, with `reason` prefixed `review-required: ` so the dashboard surfaces the row as needing review. Drop the structured metadata (changed files, test counts, diff/PR url) into a comment first, since `kanban_block` only carries the human-readable reason — comments are the durable annotation channel. Reviewer either approves and runs `hermes kanban unblock <id>` (which re-spawns you with the comment thread for any follow-ups) or asks for changes via another comment.

```python
import json

kanban_comment(
    body="review-required handoff:\n" + json.dumps({
        "changed_files": ["rate_limiter.py", "tests/test_rate_limiter.py"],
        "tests_run": 14,
        "tests_passed": 14,
        "diff_path": "/path/to/worktree",  # or PR url if pushed
        "decisions": ["user_id primary, IP fallback for unauthenticated requests"],
    }, indent=2),
)
kanban_block(
    reason="review-required: rate limiter shipped, 14/14 tests pass — needs eyes on the user_id/IP fallback choice before merging",
)
```

Use `kanban_complete` only when the task is genuinely terminal — e.g. a one-line typo fix, a docs change with no functional consequences, or a research task where the artifact IS the writeup itself.

**Research task:**
```python
kanban_complete(
    summary="3 competing libraries reviewed; vLLM wins on throughput, SGLang on latency, Tensorrt-LLM on memory efficiency",
    metadata={
        "sources_read": 12,
        "recommendation": "vLLM",
        "benchmarks": {"vllm": 1.0, "sglang": 0.87, "trtllm": 0.72},
    },
)
```

**Review task:**
```python
kanban_complete(
    summary="reviewed PR #123; 2 blocking issues found (SQL injection in /search, missing CSRF on /settings)",
    metadata={
        "pr_number": 123,
        "findings": [
            {"severity": "critical", "file": "api/search.py", "line": 42, "issue": "raw SQL concat"},
            {"severity": "high", "file": "api/settings.py", "issue": "missing CSRF middleware"},
        ],
        "approved": False,
    },
)
```

Shape `metadata` so downstream parsers (reviewers, aggregators, schedulers) can use it without re-reading your prose.

## Shipping deliverables (`artifacts=[...]`)

If your task produced files a human actually wants — a chart, a PDF, a spreadsheet, a generated image, an archive — pass their **absolute paths** to `kanban_complete(artifacts=[...])`. The gateway notifier uploads each one as a native attachment to whoever subscribed to the task, so the deliverable lands in their chat alongside the completion message instead of being a path they have to go fetch.

```python
kanban_complete(
    summary="Q3 revenue analysis: 14% QoQ growth, EMEA the laggard. Chart + full PDF attached.",
    artifacts=["/tmp/q3-revenue.png", "/tmp/q3-report.pdf"],
    metadata={"rows_analyzed": 48000, "growth_qoq": 0.14},
)
```

Images and video embed inline; PDFs, docx, csv/xlsx/json/yaml, pptx, zip/tar/gz, audio, and html upload as files. Rules:

- **Absolute paths only**, and the file must still exist when you complete — don't point at a scratch file you already deleted.
- **Only real deliverables.** Skip intermediate logs, scratch files, and inputs the human already has.
- `artifacts` is the **top-level** parameter the notifier reads. Do not bury deliverable paths in `metadata` (e.g. `metadata.codex_lane.artifacts`) and expect them to upload — the notifier only scans the top-level `artifacts` list, with a best-effort fallback over your `summary`/`result` text. Metadata paths are for downstream-worker bookkeeping, not delivery.
- A bare string is auto-promoted to a one-element list, and it merges with any pre-existing `metadata.artifacts` without dupes.

Same primitive works outside kanban: any agent surface delivers a file just by writing its absolute path into the response, and Slack/Discord/Telegram/etc. upload it natively — the `artifacts` param is the structured kanban entry point.

## Claiming cards you actually created

If your run produced new kanban tasks (via `kanban_create`), pass the ids in `created_cards` on `kanban_complete`. The kernel verifies each id exists and was created by your profile; any phantom id blocks the completion with an error listing what went wrong, and the rejected attempt is permanently recorded on the task's event log. **Only list ids you captured from a successful `kanban_create` return value — never invent ids from prose, never paste ids from earlier runs, never claim cards another worker created.**

```python
# GOOD — capture return values, then claim them.
c1 = kanban_create(title="remediate SQL injection", assignee="security-worker")
c2 = kanban_create(title="fix CSRF middleware", assignee="web-worker")

kanban_complete(
    summary="Review done; spawned remediations for both findings.",
    metadata={"pr_number": 123, "approved": False},
    created_cards=[c1["task_id"], c2["task_id"]],
)
```

```python
# BAD — claiming ids you don't have captured return values for.
kanban_complete(
    summary="Created remediation cards <card-id>",  # hallucinated
    created_cards=["<card-id>", "<card-id>"],                   # → gate rejects
)
```

If a `kanban_create` call fails (exception, tool_error), the card was NOT created — do not include a phantom id for it. Retry the create, or omit the id and mention the failure in your summary. The prose-scan pass also catches `t_<hex>` references in your free-form summary that don't resolve; these don't block the completion but show up as advisory warnings on the task in the dashboard.

## Stop ≠ side effects stopped（停止≠副作用已停，2026-12-24 增 v2.0.1）

> 上游锚：agentscope-ai/AgentTeams @9e809fff task_cli.py:83——cancel 的语义明写 cancelling this exact task、**cancellation does not confirm a running tool has stopped**。停止是**准入态变更**，不保证在途副作用已停（上游把这条诚实写成已知边界）。

- 你的卡被 reclaim/SIGTERM/转 blocked 时，任何已在飞的外部副作用（已发出的消息、已提交的外部写、已派生的 delegate、已在跑的长命令）**不会因卡停而自动中止**。如需对副作用做收尾声明，必须读回目标状态拿证据（发送回执/目标系统记录/子进程 `ps -p` 存活），不写「应该已经停了」。
- 反过来，你作为 respawn 的 worker：前一 run 的在途副作用状态不可凭记忆声明，从目标系统重新读回再写进 summary。
- 验收侧配套：`worker-completion-independence-verification` §2 已加「停止后副作用读回」核验项（v1.18.0）——orchestrator 对在途副作用声明强制读回，自述「已完成外部动作」无回执证据按「未验证」降级。

## Block reasons that get answered fast

Bad: `"stuck"` — the human has no context.

Good: one sentence naming the specific decision you need. Leave longer context as a comment instead.

```python
kanban_comment(
    task_id=os.environ["HERMES_KANBAN_TASK"],
    body="Full context: I have user IPs from Cloudflare headers but some users are behind NATs with thousands of peers. Keying on IP alone causes false positives.",
)
kanban_block(reason="Rate limit key choice: IP (simple, NAT-unsafe) or user_id (requires auth, skips anonymous endpoints)?")
```

The block message is what appears in the dashboard / gateway notifier. The comment is the deeper context a human reads when they open the task.

## Heartbeats worth sending

Good heartbeats name progress: `"epoch 12/50, loss 0.31"`, `"scanned 1.2M/2.4M rows"`, `"uploaded 47/120 videos"`.

Bad heartbeats: `"still working"`, empty notes, sub-second intervals. Every few minutes max; skip entirely for tasks under ~2 minutes.

## Retry scenarios

If you open the task and `kanban_show` returns `runs: [...]` with one or more closed runs, you're a retry. The prior runs' `outcome` / `summary` / `error` tell you what didn't work. Don't repeat that path. Typical retry diagnostics:

- `outcome: "timed_out"` — the previous attempt hit `max_runtime_seconds`. You may need to chunk the work or shorten it.
- `outcome: "crashed"` — OOM or segfault. Reduce memory footprint.
- `outcome: "spawn_failed"` + `error: "..."` — usually a profile config issue (missing credential, bad PATH). Ask the human via `kanban_block` instead of retrying blindly.
- `outcome: "reclaimed"` + `summary: "task archived..."` — operator archived the task out from under the previous run; you probably shouldn't be running at all, check status carefully.
- `outcome: "blocked"` — a previous attempt blocked; the unblock comment should be in the thread by now.

## Notification routing

You can configure the gateway to receive cross-profile Kanban task notifications by adding `notification_sources` to `~/.hermes/config.yaml`.
- `notification_sources: ['*']` accepts subscriptions from all profiles.
- `notification_sources: ['default', 'zilor-ppt']` or `"default,zilor-ppt"` restricts subscriptions to specified profiles.
- Omitting the key keeps the default behavior (profile isolation).

## 收尾清理清单式验收（Cleanup verification checklist，M9458-14 收缩吸收，2026-12-27）

> 变更记录：v2.0.1 → v2.1.0（2026-12-27，AgenticOps 合集收缩吸收与同源引用落地，卡 <card-id>）。

> 来源：阿里云云原生 AgenticOps 合集种子文（mid 2247589458），2026-12-27 收缩吸收。默认行为变更：无。

- **M9458-14 绑定本轮标识的逐项清理回读清单**：清理 worktree、临时/scratch 目录、测试容器或临时进程时走下面四步（源文 `2247589458` L1509-L1527 实验资源销毁流程，收缩为集群本地对象）：
  1. 先保全证据再清理：先确认报告、验收 JSON 与必要日志已复制到持久工作区或作为 kanban 附件上传，再进入删除步骤。
  2. 绑定本轮 RUN/task_id/run_id 圈定清单：只列本轮显式创建且写入清单的对象（具体 worktree 路径、容器名、PID＋启动时间），不凭名字相似批量匹配删除其他轮次或其他会话的资源（L1518）。共享资源（共享基础镜像、共享数据卷、他人分支）不纳入本轮清单；kanban 卡 thread 与本地会话记录单独管理，不与文件系统删除混为一张清单（L1527）。
  3. 先展示清单、确认后执行：先跑只读命令展示待删对象（`git worktree list`、`docker ps -a --filter ...`、`ls`），按风险与授权规则取得确认后再执行删除。
  4. 逐项回读到 deleted_verified 等价终态：命令退出码 0 不等于逐项销毁完成（L1520）。逐项用独立读回命令确认目标确已不存在且依赖已释放（`git worktree list` 与目录存在性双重核对、容器 inspect 返回不存在等），登记结果表：`对象 | 类型 | 核验命令与输出摘要 | 状态（deleted_verified / pending）| 未完成原因`。遇到依赖未释放、权限不足或对象仍可查时如实记 `pending` 并继续处理；清单内本轮对象全部为 `deleted_verified` 后才可声明清理完成。删除数据源前先按需保存复查所需证据（L1525 同类逻辑）。
  - 收缩：只保留四原则与本地四类对象，不引入云主机、网络或云权限对象。

#### 本节落地成色与默认行为变更（逐条）

| M-id | 语义落地 | 机制落地 | 效力落地 | 默认行为变更 |
|---|---|---|---|---|
| M9458-14 | 是 | 未达（纯技能条款/模板，未接自动门禁或脚本） | 待首次实战坏样本检验 | 无 |

## 同源等效印证引用索引（只加引用，不新建机制）

> 本节仅为外部合集「等效印证」机制的来源对照索引，不新增、不修改任何机制规则。执行正本见「既有正本」列文件与锚点，正文口径以正本为准。成色与边界：既有机制的语义与机制面沿用各正本（本轮未改其条款）；本轮效力未重测；引用锚本轮已落盘并通过 grep 核验。默认行为变更：无。

| M-id | 来源 mid | 机制摘要（裁决矩阵原文） | 既有正本文件（相对 ~/.hermes/） | 既有锚点（正本原文片段） |
|---|---|---|---|---|
| M7746-3 | 2247587746 | 问答上下文延续+能力多入口复用 | `skills/devops-worker/kanban-worker/SKILL.md` | ## Good summary + metadata shapes |
| M8112-7 | 2247588112 | 会话上下文复用（同一会话衔接多轮任务） | `skills/devops-worker/kanban-worker/SKILL.md` | ## Good summary + metadata shapes |
| M8489-9 | 2247588489 | 值班交接从巡检记录继续查（不重拼现场） | `skills/devops-worker/kanban-worker/SKILL.md` | ## Good summary + metadata shapes |
| M9131-5 | 2247589131 | 页面上下文带入分析 | `skills/devops-worker/kanban-worker/SKILL.md` | ## Good summary + metadata shapes |
| M9331-2 | 2247589331 | 上岗准备前置检查（先确认范围/依赖，缺什么直说） | `skills/devops-worker/kanban-worker/SKILL.md` | ## Workspace handling |
| M9331-3 | 2247589331 | 读取面逐项核对+「未接入/无数据」分开列 | `profiles/_shared/03-evolution-memory/action-risk.md` | ### 1.4 执行后回读复验与 Agent 权限天花板 |
| M9331-7 | 2247589331 | 恢复证据销账（挂清单直到拿到恢复证据） | `skills/devops/gateway-notification-disposition/SKILL.md` | ## 判性程序（回执三查） |
| M9331-12 | 2247589331 | 值班交接逐项复查（恢复的关、没好的留待办） | `skills/devops-worker/kanban-worker/SKILL.md` | ## Heartbeats worth sending |

## Do NOT

- Call `delegate_task` as a substitute for `kanban_create`. `delegate_task` is for short reasoning subtasks inside YOUR run; `kanban_create` is for cross-agent handoffs that outlive one API loop.
- Call `clarify` to ask the human a question. You are running headless — there is no live user to answer. The call will time out (default ~120s) and the task will sit silently in `running` with no signal that it needs input. Use `kanban_comment` (context) + `kanban_block(reason=...)` (decision needed) instead — the task surfaces on the board as blocked, the operator sees it, unblocks with their answer in a comment, and you respawn with the thread.
- Modify files outside `$HERMES_KANBAN_WORKSPACE` unless the task body says to.
- Create follow-up tasks assigned to yourself — assign to the right specialist.
- Complete a task you didn't actually finish. Block it instead.

## Pitfalls

**Task state can change between dispatch and your startup.** Between when the dispatcher claimed and when your process actually booted, the task may have been blocked, reassigned, or archived. Always `kanban_show` first. If it reports `blocked` or `archived`, stop — you shouldn't be running.

**Workspace may have stale artifacts.** Especially `dir:` and `worktree` workspaces can have files from previous runs. Read the comment thread — it usually explains why you're running again and what state the workspace is in.

**Don't rely on the CLI when the guidance is available.** The `kanban_*` tools work across all terminal backends (Docker, Modal, SSH). `hermes kanban <verb>` from your terminal tool will fail in containerized backends because the CLI isn't installed there. When in doubt, use the tool.

## CLI fallback (for scripting)

Every tool has a CLI equivalent for human operators and scripts:
- `kanban_show` ↔ `hermes kanban show <id> --json`
- `kanban_complete` ↔ `hermes kanban complete <id> --summary "..." --metadata '{...}'`
- `kanban_block` ↔ `hermes kanban block <id> "reason"`
- `kanban_create` ↔ `hermes kanban create "title" --assignee <profile> [--parent <id>]`
- etc.

Use the tools from inside an agent; the CLI exists for the human at the terminal.
