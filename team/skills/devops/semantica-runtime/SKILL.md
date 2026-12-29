---
name: semantica-runtime
description: >
  Manage the semantica knowledge-graph runtime on this host: health checks,
  MCP access (python -m semantica_mcp.mcp), graph operations against
  /Users/YOURNAME/.hermes/semantica/kg.json, and upstream sync anchors. Use when
  a task needs to inspect, query, or extend the semantica KG, or check
  semantica MCP tool availability/health.
version: 1.4.0
metadata:
  hermes:
    unattended: confirm
---

# semantica-runtime

Manage the semantica knowledge-graph runtime installed on this host: health
checks, MCP access, common graph operations, and upstream sync anchors.

## When to Use

- Cluster needs persistent knowledge-graph / decision-provenance runtime
  (semantica is the base runtime, continuously updated — not a one-shot fusion).
- Task asks to inspect, query, or extend the semantica KG at
  `/Users/YOURNAME/.hermes/semantica/kg.json`.
- Task asks about semantica MCP tools availability or health.

## Version Anchors (update these on every upgrade)

| Anchor | Value | Source |
|---|---|---|
| Pinned version | **0.8.0**（2026-12-15 升级落地；dry-run 门 PASS 零依赖移动；MCP 21→22，KG 5 nodes 完整） | pip install semantica==0.8.0 实测 |
| Release tag | **v0.8.0**（2026-12-08T20:22 发版；link_decisions/SEMANTICA_KG_AUTO_RELOAD/record_decision 保留字修复/retrieve_context max_results 修复均随版） | gh api releases（2026-12-15 实测） |
| Upstream main at delta | a71639c3b（12-03 delta 收口）；12-15 复测 compare a71639c3b...HEAD=26c（调研卡 <card-id> 进行中） | compare API |
| Next gate | 升级门已消费；下次升级=发版后重跑 dry-run（仅含 semantica 本体→放行；异版本移动→停，转评估卡） | 本节 gate 定义 |
| Release tag | v0.7.0 (commit 2a9afec6) | semantica CHANGELOG.md:12（截至 2026-10-28 无 0.8.0 tag） |
| Next breaking (0.8.0) | requires-python >=3.11 + pillow>=13.0.0（07f0f6ae2，#2103）——升级前必须先解决 hermes-agent 的 Pillow==12.3.0 / requests==2.33.0 锁定 | delta 报告 §1/§2.3 |
| Tarball sha256 at research | 275af1c2c145624c5b433b834d024d9c5390730d23199f6dbcf2fc4fb95d5bcd | shasum -a 256 |
| Research report | research/2026-09-23-semantica-source-analysis.md (<card-id>) | file:line refs 37 |

0.x upstream evolves fast with breaking changes (v0.7.0 had 4). Before any
upgrade, diff the CHANGELOG breaking section; bump the anchors above in the
same change. Caveat (delta 2026-10-28，强化 2026-11-13): upstream CHANGELOG
Unreleased 是聚合面且**会开发中途 backfill**（13 → 135 行实证），但**永不完整**
（1e14db0af/soft_floor/link_decisions 均无条目）——跟踪增量只信 compare API，
绝不信 CHANGELOG 单源。

**0.8.0 upgrade gate（2026-11-13 delta 报告 §4/§5 重写，旧死锁前提已翻）**: 旧门「dry-run 牵动 pillow/requests 即停」已失效——pillow 13.0.0 / requests 2.34.2 已在装，HEAD tarball dry-run 实测零版本移动。新门：0.8.0 发版后跑 `$VENV/bin/pip install --dry-run semantica==0.8.0`，若 Would install **仅含 semantica**（或含同版本 pillow/requests 重装）→ 放行升级；若出现**异版本**移动或牵动 gradio/browser-harness → 停，转升级评估卡。升级后健康检查 **expect 21 → 22**（link_decisions 落地）。

## Runtime Layout

- Install: Hermes venv only (`/Users/YOURNAME/.hermes/hermes-agent/venv.py311`——本机实测真路径，非 `venv`；config.yaml mcp_servers.semantica 为权威源), never
  system Python (hermes-tool-dependencies rule).
- **PYTHONPATH 隔离（2026-12-15 勘误 #23）**：会话环境注入 py3.14 树 site-packages→cp314 二进制被 py3.11 加载→工具调用全崩（tools/list 不触发、历轮检查全漏）。装/跑一律 `env -u PYTHONPATH`；生产 spawn 面 config.yaml semantica env 已加 `PYTHONPATH: ''` 隔离（勿删）。
- MCP entry: `python -m semantica_mcp.mcp` (independent package, 21 tools —
  upstream's main entry; the built-in `semantica/mcp_server` has only 15).
- KG persistence: `/Users/YOURNAME/.hermes/semantica/kg.json` (auto-loaded on
  server start, auto-written on change; full-snapshot write, not incremental).
- Vector backend: `inmemory` (sqlite available via SEMANTICA_VECTOR_BACKEND=sqlite
  + SEMANTICA_VECTOR_DB_PATH; faiss/pgvector are rejected by MCP tool layer).
- Hermes wiring: `~/.hermes/config.yaml` `mcp_servers.semantica` (enabled: true).

## Copy-Paste Command Handbook

```bash
VENV=/Users/YOURNAME/.hermes/hermes-agent/venv.py311

# 1. Health check: import + version (exit 0 = healthy)
env -u PYTHONPATH $VENV/bin/python -c "import semantica; print(semantica.__version__)"

# 2. Health check: MCP server boots AND a real tool call succeeds (expect 22; tools/list 不触发图模块导入，历轮只查 tools/list 漏掉过全崩故障——勘误 #23 后标准含 CALL)
export SEMANTICA_KG_PATH=/Users/YOURNAME/.hermes/semantica/kg.json
echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"hc","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_graph_summary","arguments":{}}}' | env -u PYTHONPATH $VENV/bin/python -m semantica_mcp.mcp 2>/dev/null | tail -1

# 3. Inspect KG snapshot size / node ids without starting the server
python3 -c "import json; g=json.load(open('/Users/YOURNAME/.hermes/semantica/kg.json')); print('nodes:', len(g.get('nodes',[])))"

# 4. Upgrade (after CHANGELOG breaking-section diff + anchor bump)
#    升级门 2026-12-15 已消费（0.8.0 在役）；下次升级=新发版后重跑 dry-run：仅含 semantica 本体→放行；异版本移动→停转评估卡
#    pip 装/跑一律 env -u PYTHONPATH（PYTHONPATH 污染会让 pip 误判依赖已满足→静默烂图，勘误 #23）
#    0.8.0 gate: if dry-run would move pillow/requests -> STOP, stay on 0.7.0
#    (hermes-agent pins Pillow==12.3.0/requests==2.33.0; gradio locks pillow<13)
$VENV/bin/pip install --dry-run semantica  # check delta first
$VENV/bin/pip install semantica==<new-version>
```

## Design Constraints (from cross-research verdicts X2/X4 — do not re-decide)

- Supply forms (handbook M11 [p.44-45] via X2): semantica serves the
  "API structured query / local file retrieval" supply forms; real-time query
  needs the MCP server running. Supply is not only RAG.
- Retrieval hit-rate evaluation (handbook M12 [p.47] via X4): when evaluating
  semantica retrieval, metric anchors are hit-rate (did the agent pick the
  right tool/query) + success rate (did it complete with correct params).
  Count these into evals L1 — no separate metrics system (X3).
- Acceptance tri-state: verification of this runtime follows
  `~/.hermes/profiles/_shared/02-org-orchestration/acceptance-tri-state-protocol.md`
  (PASS/BLOCKED/UNKNOWN; UNKNOWN never counts as PASS).
- Asset count feeds evals L1 (X3): any skill/session using semantica MCP tools
  should be countable from evals L1 indicators, not a parallel ledger.

## References

- [w3c-semantic-stack.md](references/w3c-semantic-stack.md) — W3C 五标准分工表（RDF/RDFS/OWL/SPARQL/SHACL）+ 四件事边界（推理≠查询≠数据完备≠授权）+ 常见混淆对照 + 运行态九要素检查单 + 辅助词汇表速查（SKOS/PROV-O/DCAT/SSN/Schema.org，2026-11-27 增补）。评估外部本体/语义层方案时作参照基准，非本机实现规范（<card-id>, 2026-09-25；增补源 research/20261127-ombok-ontology-landscape/）。

## Known Frictions (from C1 report §6.d, verified at landing)

- **外部编辑 kg.json 对 MCP 进程不可见（0.7.0 在役期）**（delta 报告 2026-11-13
  §3.1，1e14db0af/#1994）：外部工具改 KG 文件后 MCP 进程不感知，须重启进程。
  0.8.0 起可设 `SEMANTICA_KG_AUTO_RELOAD=true`（每次图操作前检查 kg.json 修订版，
  外部改动自动重载；保存前校验文件仍是已载入修订版，被外部更新过则**拒绝保存**；
  源不可用/损坏时拒绝访问=fail-closed）。**该 env 只应在确有外部写入者时开启**；
  修订版校验不是跨进程锁（上游文档明示）；mutation 保存改走 session.save_graph()
  契约，持久化被阻断时从静默变为抛 ValueError——技能使用方对错误面变化要有预期。
- **~~0.7.0 mine — record_decision metadata reserved words~~（fixed in 0.8.0，随版验证 2026-12-15）** (delta 报告
  research/semantica-delta-20261028/ §4.1, fixed upstream 8fec65d51/#1871):
  on 0.7.0, if the `metadata` dict contains any reserved key — `id`,
  `entities`, `valid_from`, `valid_until`, `content`, `recorded_at` —
  add_node raises a TypeError that is silently swallowed. **0.8.0 起修复随版，六保留字 workaround 退役。**
  an id back, but the node never lands in the graph and `save_to_file`
  writes an empty graph. Until the fix ships in a release,
  record_decision metadata keys must be self-coined names only — never
  the six reserved words above.
- **~~0.7.0 mine — retrieve_context ignores max_results~~（fixed in 0.8.0，随版验证 2026-12-15）** (delta 报告 §4.1,
  fixed upstream a06aef920/#1826): on 0.7.0, `max_results` is silently
  ignored. **0.8.0 起修复随版；top_k 参数仍可用。**
  ignored (tool always returns the default 5). Call retrieve_context with
  `top_k` only — do not pass `max_results`.
- Full-snapshot persistence: write amplification grows with graph size;
  before scaling past tens of thousands of nodes, evaluate Neo4j backend.
- **Cross-batch entity id stability (dynamic-ontology fusion, 2026-10-02)**:
  conflict detection / provenance / dedup across batches all presuppose the
  same real-world entity is recorded under the SAME id every time. Re-running
  NER/extract per batch regenerates ids and silently breaks matching (the
  AI砖家成长日记 dynamic-ontology trilogy honestly demonstrated this: a
  deliberately planted cross-batch conflict was detected 0 times). When
  recording decisions/entities into the local KG, reuse existing ids via
  `search_graph` before `add_entity`; never mint a fresh id for an entity
  that may already exist.
- **Similarity dedup parameter anchors (same fusion)**: for any future entity
  merge/dedup pass over the KG, the trilogy's tuned thresholds are a starting
  point — 0.85 auto-alias, 0.6 manual-review, three-way verdict
  (auto-alias / manual / genuinely-new); and a circuit breaker when a single
  batch adds >20% of existing class count (all-manual). These are upstream
  experiment results, not semantica defaults.
- Single-process in-memory state: restart loses in-memory window (KG file
  restores last snapshot); no cross-process concurrent-write coordination.
- Chinese NER needs an extra spaCy model (`zh_core_web_sm`) — not installed.
- `search_graph` failed on embedding-model init under inmemory backend during
  landing smoke tests (2026-09-23 am); re-verified WORKING same day by C4
  regression <card-id> (2/2 runs, query "landing" → 2 hits, ~1-1.6s wall).
  Capability now verified — re-check after backend/backend-path changes
  (previously mis-stated as permanent UNKNOWN; C4 勘误).
- add_entity requires `id` (not just name); record_decision requires 5 fields:
  `category`, `scenario`, `reasoning`, `outcome`, `confidence`
  (semantica_mcp tools/list inputSchema.required, verified 2026-09-23; C4 勘误
  — previously under-reported as 2 fields).
