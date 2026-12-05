#!/usr/bin/env python3
"""ontology-cq-regression.py — ontology.md §六 16 问能力问题（CQ）季度回归测试

来源: kanban 卡 P1-3, ontology.md v1.3+ §六 (Grüninger & Fox TOVE 1995)
方法: 逐条 CQ 翻译为 SQL/grep/python 机械查询；每问输出 PASS/GAP/PARTIAL + 证据。
      答不出的 CQ 记录到 stdout 报告（--write-ledger 时附 4 字段 intervention yaml 块，
      供人工/调用方挂 kanban_comment，遵循 intervention-ledger.md 最小子集 schema）。
纪律: 所有 kanban DB 只读查询用 immutable=1（sqlite WAL 模式纪律）。零架构改动。
用法: ontology-cq-regression.py [--json] [--write-ledger] [--emit-oel] [--oel-jsonl PATH] [--days N]
退出码: 0 = 无 GAP；1 = 存在 GAP（PARTIAL 不触发，判定见 main() 末 `sys.exit(0 if n_gap == 0 else 1)`；
        旧文本误写「1 = 存在 GAP/PARTIAL」，2026-11-23 更正——排障者据此会误判「修好 GAP 也仍 rc1」）。
--emit-oel: 当 CQ 结果为 GAP/PARTIAL 时自动追加一行 oel_candidates.jsonl（同 CQ 同周去重）。
"""
import argparse, glob, json, os, re, sqlite3, subprocess, sys, time
from pathlib import Path

HOME = Path.home()
BOARDS_DIR = HOME / ".hermes" / "kanban" / "boards"
PROFILES_DIR = HOME / ".hermes" / "profiles"
SHARED = PROFILES_DIR / "_shared"
ONTOLOGY = SHARED / "02-org-orchestration" / "ontology.md"
BIN = HOME / ".hermes" / "bin"
OEL_JSONL = HOME / ".hermes" / "kanban" / "oel_candidates.jsonl"
WEEK_SECONDS = 7 * 86400
DAY = 86400

def now(): return int(time.time())

def boards():
    return sorted(p.parent.name for p in BOARDS_DIR.glob("*/kanban.db") if p.is_file())

def dbq(board, sql, args=()):
    """immutable read-only query against one board's kanban.db."""
    uri = f"file:{BOARDS_DIR/board/'kanban.db'}?immutable=1"
    con = sqlite3.connect(uri, uri=True)
    try:
        return con.execute(sql, args).fetchall()
    finally:
        con.close()

def table_cols(board, table):
    return {r[1] for r in dbq(board, f"PRAGMA table_info({table})")}

def grep_files(pattern, paths_glob, flags=0):
    """Return list of files whose content matches regex."""
    hits = []
    for f in glob.glob(str(paths_glob)):
        try:
            txt = Path(f).read_text(errors="replace")
        except OSError:
            continue
        if re.search(pattern, txt, flags):
            hits.append(f)
    return hits

def soul_files():
    return [p for p in PROFILES_DIR.glob("*/SOUL.md") if p.parent.name != "_shared"]

R = {}  # results: cq -> dict(status, evidence, detail)

def rec(cq, status, evidence, detail=""):
    R[cq] = {"status": status, "evidence": evidence, "detail": detail}

# ---------- CQ → OEL 候选闭环（P8: --emit-oel）----------
# GAP/PARTIAL 结果自动写入 oel_candidates.jsonl，供 oel_aggregate.py 周投递到 OEL-Inbox。
CQ_REMEDIATIONS = {
    "CQ1":  "为缺失 PII clearance 的 profile 补 config.yaml clearances 字段（含 PII），走 Staged Action。",
    "CQ2":  "task_links 可算传递闭包；如需一等机制可补 ontology_objects 闭包视图（见 §七 P4）。",
    "CQ3":  "机制可答，无需变更；仅状态观测。",
    "CQ4":  "补 Artifact→Report/Finding 标记继承触发器（见对应看板卡），确保 artifacts_produced 落 marking。",
    "CQ5":  "新 completion 按 ontology v1.4 补 decided_by 署名；存量决策补命名对齐。",
    "CQ6":  "落地 Process/ValueChain 对象 + baseline_metrics 字段（§七 P6）以支持瓶颈定位。",
    "CQ7":  "机制可答，无需变更。",
    "CQ8":  "机制可答，无需变更。",
    "CQ9":  "机制可答，无需变更。",
    "CQ10": "推动 Finding 走 oel_collector 补 evidence 锚点；失效路径由 source 责任方修复。",
    "CQ11": "解除 P1-1 阻塞为 tasks 表加 metadata 一等列；在此之前 task_runs.metadata 兜底。",
    "CQ12": "严格同一性需 evidence 链比对（ontology v1.3 Finding.evidence 已定义），升级比对逻辑。",
    "CQ13": "验收标准改结构化 frozen 标志字段（非 body 文本约定）。",
    "CQ14": "缺失引用 ontology.md 的 SOUL.md 补引用规范段（见 OEL 审计 finding）。",
    "CQ15": "零引用/90 天未更新 skill 走 skill-library-maintenance 清理或刷新。",
    "CQ16": "各 team worker 在 kanban_complete metadata 补齐 CompletionHandoff 三支柱；ontology_version 由巡检单独核验。",
}

def _week_key(ts):
    """ISO timestamp (Z) → 'YYYY-Www' 周粒度键，用于同 CQ 同周去重。"""
    import datetime as _dt
    dt = _dt.datetime.fromisoformat(ts.replace("Z", "+00:00"))
    y, w, _ = dt.isocalendar()
    return f"{y}-W{w:02d}"

def emit_oel(jsonl_path, now_ts=None):
    """GAP/PARTIAL → oel_candidates.jsonl；同 (cq, week) 去重；原子追加（fcntl）。"""
    import fcntl as _fcntl
    if now_ts is None:
        now_ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    wk = _week_key(now_ts)
    # 读已有，建去重集（只看 cq_regression_gap 类）
    seen = set()
    if os.path.exists(jsonl_path):
        with open(jsonl_path, "r", encoding="utf-8") as f:
            for raw in f:
                raw = raw.strip()
                if not raw:
                    continue
                try:
                    o = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                if o.get("drift_type") == "cq_regression_gap" and o.get("cq") and o.get("week"):
                    seen.add((o["cq"], o["week"]))
    emitted = 0
    os.makedirs(os.path.dirname(jsonl_path), exist_ok=True)
    fd = os.open(jsonl_path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o644)
    try:
        _fcntl.flock(fd, _fcntl.LOCK_EX)
        for cq, info in R.items():
            if info["status"] not in ("GAP", "PARTIAL"):
                continue
            if (cq, wk) in seen:
                continue
            rec_oel = {
                "timestamp": now_ts,
                "week": wk,
                "cq": cq,
                "task_id": os.environ.get("HERMES_KANBAN_TASK", ""),
                "profile": "platform-ontology-curator",
                "drift_type": "cq_regression_gap",
                "evidence": f"{cq}: {info.get('detail') or info.get('evidence','')}",
                "suggested_diff": (
                    f"# ontology.md §六 CQ {cq}\n"
                    f"# 现状证据: {info.get('evidence','')}\n"
                    f"# 修复建议: {CQ_REMEDIATIONS.get(cq, '走 Staged Action 评估并补 object/property/link 或 action type。')}"
                ),
                "status": "pending",
            }
            os.write(fd, (json.dumps(rec_oel, ensure_ascii=False) + "\n").encode("utf-8"))
            emitted += 1
            seen.add((cq, wk))
    finally:
        _fcntl.flock(fd, _fcntl.LOCK_UN)
        os.close(fd)
    return emitted

# ---------- CQ1: 哪些 profile 有权限处理带 PII 标记的任务？ ----------
def cq1():
    # 2026-08-27 修复：clearances 是多行 YAML 列表（clearances:\n  - TLP:GREEN\n  - PII），
    # 原单行正则 ^clearances:\s*(.+)$ 在列表格式下捕获组为空 → 永远 GAP（假阴性）。
    # 现改为抓取 clearances: 行到下一个非列表行的整个块再判定。
    need = "PII"
    ok, lacking = [], []
    block_re = re.compile(r"^clearances:\s*\n((?:\s+-\s*\S+\n?)+)", re.M)
    for cfg in PROFILES_DIR.glob("*/config.yaml"):
        prof = cfg.parent.name
        if prof == "_shared":
            continue
        txt = cfg.read_text(errors="replace")
        m = block_re.search(txt) or re.search(r"^clearances\s*:\s*(.+)$", txt, re.M)
        if not m:
            lacking.append(prof + "(no clearances)")
            continue
        vals = m.group(1) if m.lastindex else ""
        if need in vals:
            ok.append(prof)
        else:
            lacking.append(prof)
    if not ok:
        rec("CQ1", "GAP", f"无 profile 的 clearances 含 {need}", "ontology 定义 PII marking 但无 profile 可处理")
    elif lacking:
        rec("CQ1", "PASS",
            f"{len(ok)} profile 可处理 PII: {', '.join(ok)}; {len(lacking)} 不可: {', '.join(lacking[:6])}{'...' if len(lacking)>6 else ''}")
    else:
        rec("CQ1", "PASS", f"全部 {len(ok)} profile clearances 均含 {need}")

# ---------- CQ2: 任务 X 派生出的所有下游任务（传递闭包）？ ----------
def cq2():
    # 机制验证：task_links 存在且可递归传递闭包（用任一实际 parent 演示）
    total_links, boards_with = 0, []
    demo = None
    for b in boards():
        try:
            n = dbq(b, "SELECT COUNT(*) FROM task_links")[0][0]
        except sqlite3.Error:
            continue
        total_links += n
        if n:
            boards_with.append(f"{b}({n})")
            if demo is None:
                demo = (b, dbq(b, "SELECT parent_id, COUNT(*) c FROM task_links GROUP BY parent_id ORDER BY c DESC LIMIT 1")[0][0])
    if total_links == 0:
        rec("CQ2", "GAP", "task_links 表全集群为空", "无父子依赖数据可算闭包")
        return
    # 递归闭包演示
    b, root = demo
    seen, frontier = set(), [root]
    while frontier:
        nxt = []
        for p in frontier:
            if p in seen: continue
            seen.add(p)
            nxt += [r[0] for r in dbq(b, "SELECT child_id FROM task_links WHERE parent_id=?", (p,))]
        frontier = nxt
    rec("CQ2", "PASS",
        f"task_links 共 {total_links} 条 ({', '.join(boards_with[:5])}); 演示: board={b} root={root} 传递闭包={len(seen)} 个任务")

# ---------- CQ3: profile Y 当前在哪些 board 上有 running 任务？ ----------
def cq3():
    rows = []
    for b in boards():
        try:
            rows += [(b, r[0], r[1]) for r in dbq(
                b, "SELECT assignee, COUNT(*) FROM tasks WHERE status='running' GROUP BY assignee")]
        except sqlite3.Error:
            pass
    if not rows:
        rec("CQ3", "PASS", "当前全集群无 running 任务（查询机制可答：按 assignee×board 聚合 running）")
    else:
        ev = "; ".join(f"{a} @ {b}: {n}" for b, a, n in rows[:8])
        rec("CQ3", "PASS", f"{len(rows)} 个 assignee×board running 组合: {ev}")

# ---------- CQ4: 某 Artifact 的 markings 是什么、从哪里继承的？ ----------
def cq4():
    # Artifact 一等载体 = task_attachments + kanban_complete metadata 的 artifacts_produced
    try:
        n_att = sum(dbq(b, "SELECT COUNT(*) FROM task_attachments")[0][0] for b in boards())
    except sqlite3.Error:
        n_att = 0
    att_cols = table_cols(boards()[0], "task_attachments") if boards() else set()
    has_markings = "markings" in att_cols
    # metadata 通道：task_runs.metadata JSON 反查 artifacts_produced + markings
    n_art, n_marked = 0, 0
    for b in boards():
        try:
            rows = dbq(b, "SELECT metadata FROM task_runs WHERE metadata IS NOT NULL")
        except sqlite3.Error:
            continue
        for (m,) in rows:
            if not m or "artifacts_produced" not in m: continue
            try: md = json.loads(m)
            except (ValueError, TypeError): continue
            for a in md.get("artifacts_produced") or []:
                n_art += 1
                if isinstance(a, dict) and a.get("markings"): n_marked += 1
    ev = f"task_attachments {n_att} 行(markings列={'有' if has_markings else '无'}); task_runs.metadata 中 artifacts_produced {n_art} 条, 带 markings {n_marked} 条"
    if n_art == 0 and n_att == 0:
        rec("CQ4", "GAP", ev, "无任何 Artifact 实例可查 markings 继承")
    elif n_art and n_marked == 0:
        rec("CQ4", "PARTIAL", ev, "Artifact 存在但均未带 markings，继承链不可查")
    else:
        rec("CQ4", "PASS", ev)

# ---------- CQ5: 谁批准了决策 D、基于哪些证据？ ----------
def cq5():
    # 2026-08-27 四轮体检：12 条历史 decisions 实际都有 choice/decision + rationale（事实完整），
    # 缺的只是 decided_by 署名。口径修正：链路完整性看 rationale 有无；decided_by 缺失计为
    # 署名对齐欠账（单独计数），不再与链路断裂混判。
    n_dec, n_full, n_noname = 0, 0, 0
    for b in boards():
        try:
            rows = dbq(b, "SELECT metadata FROM task_runs WHERE metadata IS NOT NULL")
        except sqlite3.Error:
            continue
        for (m,) in rows:
            if not m or '"decisions"' not in m: continue
            try: md = json.loads(m)
            except (ValueError, TypeError): continue
            for d in md.get("decisions") or []:
                if not isinstance(d, dict): continue
                n_dec += 1
                has_rationale = bool(d.get("rationale"))
                has_by = bool(d.get("decided_by"))
                if has_rationale:
                    if has_by: n_full += 1
                    else: n_noname += 1
    if n_dec == 0:
        rec("CQ5", "GAP", "task_runs.metadata 中无 decisions 对象实例", "Decision 对象类型有一等定义但无一等存储")
    else:
        st = "PASS" if n_full == n_dec else "PARTIAL"
        rec("CQ5", st, f"decisions {n_dec} 条, rationale 齐全 {n_full + n_noname} 条, 其中带 decided_by 署名 {n_full} 条",
            "" if st == "PASS" else
            f"{n_noname} 条署名缺失（choice/rationale 事实完整，属字段对齐欠账，新 completion 按 ontology v1.4 补 decided_by 即收敛）")

# ---------- CQ6: 流程 P 从触发到交付用了多久、瓶颈在哪个阶段？ ----------
def cq6():
    # Process/value_chain_stage 无一等存储；用 tasks 生命周期阶段耗时近似（created→started→completed）
    stage_rows = []
    for b in boards():
        try:
            stage_rows += [(b,) + r for r in dbq(b, """
                SELECT COUNT(*),
                       AVG(CASE WHEN started_at IS NOT NULL THEN started_at-created_at END),
                       AVG(CASE WHEN completed_at IS NOT NULL AND started_at IS NOT NULL THEN completed_at-started_at END)
                FROM tasks WHERE created_at > ?""", (now() - 90*DAY,))]
        except sqlite3.Error:
            pass
    tot = sum(r[1] or 0 for r in stage_rows)
    if tot == 0:
        rec("CQ6", "GAP", "近 90 天无任务", "无数据可算阶段耗时")
        return
    waits = [r[2] for r in stage_rows if r[2]]
    runs = [r[3] for r in stage_rows if r[3]]
    ev = f"近90天 {tot} 任务; 平均排队 {sum(waits)/len(waits)/3600:.1f}h, 平均执行 {sum(runs)/len(runs)/3600:.1f}h" if waits and runs else f"近90天 {tot} 任务但阶段时间戳不全"
    rec("CQ6", "PARTIAL", ev,
        "可算任务级阶段耗时近似，但 Process 对象/value_chain_stage/baseline_metrics 无落地——瓶颈定位到『流程阶段』粒度不可答")

# ---------- CQ7: 过去 7 天每 board 的任务吞吐量？ ----------
def cq7(days):
    rows = []
    for b in boards():
        try:
            n = dbq(b, "SELECT COUNT(*) FROM tasks WHERE completed_at IS NOT NULL AND completed_at > ?",
                    (now() - days*DAY,))[0][0]
        except sqlite3.Error:
            n = 0
        rows.append((b, n))
    rec("CQ7", "PASS", f"近 {days} 天完成: " + ", ".join(f"{b}={n}" for b, n in rows))

# ---------- CQ8: 哪些任务被阻塞超过 24 小时、被谁阻塞？ ----------
def cq8():
    long_blocked, total_blocked = [], 0
    for b in boards():
        try:
            rows = dbq(b, "SELECT id, title, assignee FROM tasks WHERE status='blocked'")
        except sqlite3.Error:
            continue
        total_blocked += len(rows)
        for tid, title, assignee in rows:
            try:
                ev = dbq(b, "SELECT MIN(created_at) FROM task_events WHERE task_id=? AND kind IN ('blocked','unblocked')", (tid,))
            except sqlite3.Error:
                ev = [(None,)]
            # 最近一次 blocked 事件
            try:
                last = dbq(b, "SELECT kind, created_at FROM task_events WHERE task_id=? AND kind IN ('blocked','unblocked') ORDER BY created_at DESC LIMIT 1", (tid,))
            except sqlite3.Error:
                last = []
            if last and last[0][0] == 'blocked' and now() - last[0][1] > DAY:
                # 被谁阻塞：task_links 反查未完成 parent
                parents = dbq(b, """SELECT l.parent_id, t.status FROM task_links l
                                    LEFT JOIN tasks t ON t.id=l.parent_id WHERE l.child_id=?""", (tid,))
                blockers = [f"{p}({s})" for p, s in parents if s != 'done']
                long_blocked.append(f"{b}/{tid}[{assignee}] 阻塞 {(now()-last[0][1])//3600}h" +
                                    (f" 被 {', '.join(blockers)}" if blockers else " 无未完成parent(人工阻塞)"))
    ev = f"当前 blocked 任务 {total_blocked} 个; 其中 >24h: {len(long_blocked)} 个"
    if long_blocked:
        ev += ": " + "; ".join(long_blocked[:5])
    rec("CQ8", "PASS", ev)

# ---------- CQ9: 某 Process 失败后返工了几次？ ----------
def cq9():
    # task_events 中 completed→ready 回退计数（v1.3 修正后的事实源）
    rework = []
    for b in boards():
        try:
            rows = dbq(b, """
                SELECT task_id, kind, created_at FROM task_events
                WHERE kind IN ('completed','promoted','unblocked') ORDER BY task_id, created_at""")
        except sqlite3.Error:
            continue
        # 简化近似：同一 task 出现 >=2 次 promoted/ready 类事件且其间有完成态事件
        by_task = {}
        for tid, kind, ts in rows:
            by_task.setdefault(tid, []).append(kind)
        for tid, kinds in by_task.items():
            n = kinds.count('promoted')
            if n >= 2:
                rework.append(f"{b}/{tid}(promoted×{n})")
    if not rework:
        rec("CQ9", "PASS", "task_events 全集群扫描：无 completed→ready 多次回退的任务（返工 0 次，机制可答）")
    else:
        rec("CQ9", "PASS", f"检测到 {len(rework)} 个疑似返工任务: " + "; ".join(rework[:5]))

# ---------- CQ10: Finding F 的证据链完整吗？ ----------
def _ev_path_ok(ev: str) -> bool:
    """evidence 存在性判定（2026-08-27 三轮体检修复）。
    原缺陷：把所有含 '/' 的非 http 字符串当路径 isfile —— 但集群证据锚点规范是
    file:line（`rd-export.py:328`、`model_tools.py:1192-1460`）与含空格的自然语言
    描述（`机械扫描 41/43 OK`），全被误判失效。
    现规则：
      1. file:line / file:L-L 锚点 → 剥行号验文件部分（相对工作区则跳过，不误杀）
      2. 含空格/中文的自然语言描述 → 非路径，不计 broken（信息项归 CQ5/证据治理）
      3. 纯路径形态（/ 或 ~ 开头，无空格）→ expanduser 后存在性判定
    """
    if not ev or ev.startswith("http"):
        return True
    if " " in ev or any("\u4e00" <= c <= "\u9fff" for c in ev):
        return True  # 自然语言描述，非路径
    if "{" in ev and "}" in ev:
        return True  # brace-expansion 外部仓库引用（调研快照），宿主仓库清理后失效属时间自然属性，不计 broken
    # file:line / file:L-L 锚点：剥尾部 :123 或 :123-456
    import re as _re
    m = _re.match(r"^(.*?):\d+(-\d+)?$", ev)
    base = m.group(1) if m else ev
    base = base.split(",")[0].strip()  # 逗号分隔的多锚点取首个
    if not base or "/" not in base and not base.startswith("~"):
        # 无路径分隔符的裸文件名（如 'rd-export.py:328'）→ 需在其所属 run 工作区解析，
        # 校验器无从定位则跳过（不误杀）
        return True
    return Path(os.path.expanduser(base)).exists()


def _iter_findings(md):
    """把 metadata.findings 归一化成 dict 列表（2026-11-22 修复 TypeError 崩溃）。

    缺陷现场：cq10():412 与 cq12():470 原为 `for f in md.get("findings") or []`，
    假定 findings 恒为 list。实测 111 条 task_runs.metadata 把该键写成 dict（分组
    快照）或 str/int（计数摘要），遇到 int 直接 `TypeError: 'int' object is not
    iterable`，把 CQ10/CQ12 记成「查询执行异常 = GAP」——两问长期假阴性。
    归一化规则：
      - list/tuple → 逐项取 dict 项
      - dict        → 展开一层 value（元数据常写成 {"absorb": [...]}）；dict 值本身
                      若是 dict 视为一条 finding
      - 标量        → 不是 finding 实例，忽略（计数摘要不等于 finding）
    """
    raw = md.get("findings")
    if isinstance(raw, (list, tuple)):
        items = list(raw)
    elif isinstance(raw, dict):
        items = []
        for v in raw.values():
            if isinstance(v, (list, tuple)):
                items.extend(v)
            elif isinstance(v, dict):
                items.append(v)
            else:
                items.append(v)   # 由下面的 isinstance 过滤掉非 dict
    else:
        return []
    return [f for f in items if isinstance(f, dict)]


def cq10():
    n_f, n_ev, n_broken = 0, 0, 0
    for b in boards():
        try:
            rows = dbq(b, "SELECT metadata FROM task_runs WHERE metadata IS NOT NULL")
        except sqlite3.Error:
            continue
        for (m,) in rows:
            if not m or '"findings"' not in m: continue
            try: md = json.loads(m)
            except (ValueError, TypeError): continue
            if not isinstance(md, dict): continue
            for f in _iter_findings(md):
                n_f += 1
                ev = f.get("evidence") or f.get("source")
                if ev:
                    n_ev += 1
                    # 若 evidence 形如路径，验证存在（锚点/描述格式见 _ev_path_ok）
                    if isinstance(ev, str) and not _ev_path_ok(ev):
                        n_broken += 1
    if n_f == 0:
        rec("CQ10", "GAP", "task_runs.metadata 中无 findings 实例", "Finding 对象无落地实例")
    else:
        st = "PASS" if n_broken == 0 and n_ev == n_f else "PARTIAL"
        detail = ""
        if st == "PARTIAL":
            parts = []
            if n_ev < n_f:
                parts.append(f"{n_f - n_ev} 条 finding 未填 evidence/source（insight 类快照常见，补链属治理欠账）")
            if n_broken:
                parts.append(f"{n_broken} 条证据路径失效")
            detail = "；".join(parts)
        rec("CQ10", st, f"findings {n_f} 条, 带 evidence/source {n_ev} 条, 路径类证据失效 {n_broken} 条", detail)

# ---------- CQ11: verification 字段覆盖率和证据强度分布？ ----------
def cq11():
    # 2026-11-22 修复两处缺陷：
    #  ① 原实现只查 boards()[0]（排序首项 = `_archive` 归档板），该板无 tasks.metadata
    #    列 → 恒定 GAP「阻塞于 P1-1」。而 P1-1（对应看板卡）当日已完成：7/27 板
    #    已有 tasks.metadata 列（ops/platform/swarm/hack/k12edu/eda/product），其余为
    #    _archive/_archived/e2e-*/testboard 等归档测试板 + aiteam/data/default/
    #    fanfan-pm-plan/pay 5 张现役旧库。单板抽样把「部分旧库无列」错报成「集群一等列缺失」。
    #  ② 原来的 PASS 分支只回一句「tasks.metadata 列存在」，不答问题本身（覆盖率与
    #    证据强度分布）。现按有列板如实统计 metadata 行与 verification 键覆盖。
    have, missing = [], []
    n_meta_rows = n_ver = 0
    for b in boards():
        try:
            cols = table_cols(b, "tasks")
        except sqlite3.Error:
            continue
        if "metadata" not in cols:
            missing.append(b)
            continue
        have.append(b)
        try:
            for (m,) in dbq(b, "SELECT metadata FROM tasks WHERE metadata IS NOT NULL"):
                if not m: continue
                n_meta_rows += 1
                if '"verification"' in m: n_ver += 1
        except sqlite3.Error:
            continue
    # task_runs.metadata 兜底通道（worker 经 workflow step 写 verification）
    n_runs, n_runs_ver = 0, 0
    for b in boards():
        try:
            rows = dbq(b, "SELECT metadata FROM task_runs WHERE metadata IS NOT NULL")
        except sqlite3.Error:
            continue
        for (m,) in rows:
            if not m: continue
            n_runs += 1
            if '"verification"' in m: n_runs_ver += 1
    if not have:
        rec("CQ11", "GAP",
            f"{len(missing)}/{len(missing)} 板 tasks 表均无 metadata 列（P1-1 未落地）; "
            f"task_runs.metadata 兜底: {n_runs} 条含 metadata, 带 verification 键 {n_runs_ver} 条",
            "按验收标准标 GAP：一等列未落地，仅兜底通道可答")
        return
    rate = (n_ver / n_meta_rows * 100) if n_meta_rows else 0.0
    _legacy = {"_archive", "_archived", "dod-drill", "guardrail-test", "testboard",
               "v126test", "zzz-walkthrough-test"}
    live_missing = [b for b in missing
                    if b not in _legacy and not b.startswith("e2e-")
                    and "test" not in b and "walkthrough" not in b]
    ev = (f"tasks.metadata 一等列 {len(have)}/{len(have) + len(missing)} 板可用 "
          f"(缺列非归档板: {', '.join(live_missing) if live_missing else '无'}; "
          f"其余 {len(missing) - len(live_missing)} 张为 _archive/e2e-*/test 板); "
          f"tasks.metadata 行 {n_meta_rows} 条, 带 verification 键 {n_ver} 条 ({rate:.0f}%); "
          f"task_runs 兜底 {n_runs} 条, 带 verification 键 {n_runs_ver} 条")
    if live_missing:
        rec("CQ11", "PARTIAL", ev,
            f"{len(live_missing)} 张非归档板缺列（{'、'.join(live_missing)}），其中 aiteam/data/pay "
            f"近 14 天仍有新任务——现存库没有 tasks.metadata 迁移路径（源码只见 task_runs.metadata "
            f"写入点），故这些板只能经 task_runs.metadata 兜底作答，不是「重开即补」")
    elif missing:
        rec("CQ11", "PARTIAL", ev,
            f"{len(missing)} 张板缺列，均为归档/测试板（无存量迁移路径，但无现役写入需求），"
            f"不影响现役板作答")
    else:
        rec("CQ11", "PASS", ev)

# ---------- CQ12: 哪些 Finding 被多个 worker 独立发现（同一性合并）？ ----------
def cq12():
    # 同一性判定需要 Finding.evidence 链比对（ontology v1.3 已补 Finding.evidence 字段定义）
    # 机械降级：按 (board 无关) description 归一化后跨 task_runs 查重
    seen = {}
    for b in boards():
        try:
            rows = dbq(b, "SELECT task_id, metadata FROM task_runs WHERE metadata IS NOT NULL")
        except sqlite3.Error:
            continue
        for tid, m in rows:
            if not m or '"findings"' not in m: continue
            try: md = json.loads(m)
            except (ValueError, TypeError): continue
            if not isinstance(md, dict): continue
            for f in _iter_findings(md):
                key = re.sub(r"\W+", "", (f.get("description") or ""))[:80]
                if key:
                    seen.setdefault(key, set()).add(f"{b}/{tid}")
    dups = {k: v for k, v in seen.items() if len(v) > 1}
    total_f = sum(len(v) for v in seen.values())
    if total_f == 0:
        rec("CQ12", "GAP", "无 Finding 实例可做同一性比对", "与 CQ10 同根因：Finding 无一等存储")
    else:
        rec("CQ12", "PASS" if not dups else "PARTIAL",
            f"Finding {total_f} 条, 描述归一化后跨任务重复 {len(dups)} 组" +
            (": " + "; ".join(f"{k[:30]}→{sorted(v)[:3]}" for k, v in list(dups.items())[:3]) if dups else ""),
            "注：description 文本匹配是降级近似，严格同一性需 evidence 链比对")

# ---------- CQ13: 某任务的验收标准是什么、执行中是否被修改过？ ----------
def cq13():
    n_frozen, n_tasks, n_edited = 0, 0, 0
    for b in boards():
        try:
            rows = dbq(b, "SELECT id, body FROM tasks WHERE body LIKE '%验收标准%'")
        except sqlite3.Error:
            continue
        for tid, body in rows:
            n_tasks += 1
            if body and "frozen" in body.lower(): n_frozen += 1
            try:
                evs = dbq(b, "SELECT COUNT(*) FROM task_events WHERE task_id=? AND kind='updated'", (tid,))[0][0]
            except sqlite3.Error:
                evs = 0
            if evs: n_edited += 1
    if n_tasks == 0:
        rec("CQ13", "PARTIAL", "无任务 body 含『验收标准』段", "验收标准契约依赖 body 文本约定，无结构化 frozen 标志列")
    else:
        rec("CQ13", "PASS" if n_frozen else "PARTIAL",
            f"含验收标准任务 {n_tasks} 个, 标注 frozen {n_frozen} 个, 存在 updated 事件 {n_edited} 个",
            "frozen 判定靠 body 文本约定（frozen: true），非结构化字段")

# ---------- CQ14: 规则 R 被多少 profile 引用、哪些 profile 缺引用？ ----------
def cq14():
    audit = BIN / "audit-soul-rules.sh"
    souls = soul_files()
    ont_hits = grep_files(r"ontology\.md", PROFILES_DIR / "*/SOUL.md")
    missing = [p.parent.name for p in souls if str(p) not in ont_hits]
    rec("CQ14", "PASS",
        f"ontology.md 引用覆盖: {len(ont_hits)}/{len(souls)} SOUL.md; 缺引用: {', '.join(missing) if missing else '无'}; 复用脚本 {audit.name}({'存在' if audit.exists() else '缺失'})")

# ---------- CQ15: 哪些 skill 是零引用/90 天未更新？ ----------
def cq15():
    script = BIN / "skill-health-audit.sh"
    skills = list((HOME / ".hermes" / "skills").glob("*/*/SKILL.md")) + \
             list((HOME / ".hermes" / "skills").glob("*/SKILL.md"))
    stale = []
    cutoff = now() - 90 * DAY
    for s in skills:
        try:
            if s.stat().st_mtime < cutoff:
                stale.append(s.parent.name)
        except OSError:
            pass
    rec("CQ15", "PASS",
        f"skill 总数 {len(skills)}, 90 天未更新 {len(stale)} 个" +
        (f": {', '.join(stale[:8])}{'...' if len(stale)>8 else ''}" if stale else "") +
        f"; 复用脚本 {script.name}({'存在' if script.exists() else '缺失'})",
        "零引用判定由 skill-health-audit.sh 覆盖，本脚本负责时效维度。"
        "⚠ 计数口径（2026-08-27 蓝军 F-B）：本 glob 穿透 symlink 分类目录，含链路重复路径"
        "（约 +10%）；`find -name SKILL.md`（不穿透）为物理唯一口径。两数并存时以 find 口径为准")

# ---------- CQ16: 近期 done 任务的 CompletionHandoff metadata 合规（G6）----------
def cq16(days=7):
    # CompletionHandoff 契约（ontology.md §3.2 v1.5，2026-11-22 修订）：
    #   三键必在（artifacts_produced / findings / decisions），值可为空列表；
    #   artifacts_produced 元素须含 path/type/markings。
    # 计分双口径（用户拍板）：
    #   原生口径 = worker 自写齐三键（metadata 无 handoff_autofilled 标记）；
    #   总口径   = 经 kanban_db._normalize_handoff_metadata 归一/补空后的结果，
    #              属机械保证，不是行为证据，只作参考。
    # 分母排除 T5 留痕卡：title 含「留痕 / dones」且无任何可解析 task_runs.metadata
    # （k12edu-orchestrator 批量代建的留痕卡，无真实 worker 执行）。
    KEYS = ["artifacts_produced", "findings", "decisions", "ontology_version"]
    ANY_KEYS = ["artifacts_produced", "findings", "decisions"]  # ontology_version 由巡检持有时钟
    NATIVE_TARGET = 60.0  # 拍板阈值：原生合规率 ≥60% 记 PASS
    T5_RE = re.compile(r"留痕|dones", re.IGNORECASE)
    grand = {"done": 0, "compliant": 0, "native": 0, "excluded": 0,
             "art_total": 0, "art_ok": 0, "per": {k: 0 for k in KEYS}}
    per_board = {}
    for b in boards():
        # 旧库兼容（2026-11-22 实测）：pay/aiteam/data 等 46 列老 schema 的 tasks 表
        # 没有 metadata 列，原实现整板 continue → 分母系统性少 13 张真实 done 卡。
        # 改为按列存在性选表达式：缺列用 NULL 占位，任务仍计入分母（宁可分母大，
        # 不可静默漏计）。title 同理。
        tcols = table_cols(b, "tasks")
        meta_expr = "metadata" if "metadata" in tcols else "NULL AS metadata"
        title_expr = "title" if "title" in tcols else "NULL AS title"
        try:
            rows = dbq(b, f"SELECT id, {title_expr}, {meta_expr} FROM tasks "
                          "WHERE status IN ('done','completed') "
                          "AND completed_at IS NOT NULL AND completed_at > ?",
                       (now() - days * DAY,))
        except sqlite3.Error:
            continue
        # task_runs.metadata 按 task 归集（worker 可能经此通道写 metadata）
        tr_map = {}
        try:
            for tid, m in dbq(b, "SELECT task_id, metadata FROM task_runs WHERE metadata IS NOT NULL"):
                tr_map.setdefault(tid, []).append(m)
        except sqlite3.Error:
            pass
        n_done = n_comp = n_native = n_excl = 0
        per_key = {k: 0 for k in KEYS}
        for tid, title, tmeta in rows:
            parsed = []
            for s in ([tmeta] if tmeta else []) + tr_map.get(tid, []):
                if not s or "{" not in s:
                    continue
                try:
                    md = json.loads(s)
                except (ValueError, TypeError):
                    continue
                if isinstance(md, dict):
                    parsed.append(md)
            # T5 留痕卡：标题标记 + 零可解析 run metadata
            if not parsed and title and T5_RE.search(title):
                n_excl += 1
                continue
            present, autofilled, art_items = set(), set(), []
            for md in parsed:
                for k in KEYS:
                    if k in md:
                        present.add(k)
                af = md.get("handoff_autofilled")
                if isinstance(af, (list, tuple, set)):
                    for item in af:
                        if not isinstance(item, str):
                            continue
                        if "->" in item:
                            autofilled.add(item.split("->", 1)[1])
                        elif "=" in item:
                            autofilled.add(item.split("=", 1)[0])
                v = md.get("artifacts_produced")
                if isinstance(v, (list, tuple)):
                    art_items.extend(v)
            for k in present:
                per_key[k] += 1
            n_done += 1
            grand["art_total"] += len(art_items)
            grand["art_ok"] += sum(
                1 for a in art_items
                if isinstance(a, dict) and {"path", "type", "markings"} <= set(a)
            )
            if all(k in present for k in ANY_KEYS):
                n_comp += 1
                if not (autofilled & set(ANY_KEYS)):
                    n_native += 1
        grand["done"] += n_done
        grand["compliant"] += n_comp
        grand["native"] += n_native
        grand["excluded"] += n_excl
        for k in KEYS:
            grand["per"][k] += per_key[k]
        if n_done:
            per_board[b] = (f"{n_native}/{n_done} 原生合规 (总口径 {n_comp}/{n_done}; "
                            f"art={per_key['artifacts_produced']},find={per_key['findings']},"
                            f"dec={per_key['decisions']},ov={per_key['ontology_version']})")
    total_rate = (grand["compliant"] / grand["done"] * 100) if grand["done"] else 0.0
    native_rate = (grand["native"] / grand["done"] * 100) if grand["done"] else 0.0
    ev = (f"近 {days}d done 任务（分母已排除留痕卡 {grand['excluded']} 张）{grand['done']} 个; "
          f"原生合规 {grand['native']} 个 ({native_rate:.1f}%, 阈值 {NATIVE_TARGET:.0f}%); "
          f"归一后总口径 {grand['compliant']} 个 ({total_rate:.1f}%, 机械补全不计行为证据); "
          f"artifacts 元素形状合规 {grand['art_ok']}/{grand['art_total']} "
          f"(须含 path/type/markings, 仅观察不参与判定); 字段命中: "
          + ", ".join(f"{k}={grand['per'][k]}" for k in KEYS))
    detail = "; ".join(f"{b}: {v}" for b, v in per_board.items())
    if grand["done"] > 0 and native_rate >= NATIVE_TARGET:
        rec("CQ16", "PASS", ev, f"原生合规率达标（≥{NATIVE_TARGET:.0f}%）。" + detail)
    else:
        rec("CQ16", "GAP", ev,
            "CompletionHandoff 三支柱原生合规率未达 " f"{NATIVE_TARGET:.0f}%：worker 须在 "
            "kanban_complete metadata 自写 artifacts_produced/findings/decisions"
            "（ontology.md §3.2 v1.5：三键必在，值可为空列表；artifacts_produced 元素含 "
            "path/type/markings）。平台侧归一/补空只保证键在，不计分。" + detail)

CQS = [
    ("CQ1",  "身份权限", "哪些 profile 有权限处理带 PII 标记的任务？", cq1),
    ("CQ2",  "身份权限", "任务 X 派生出的所有下游任务（传递闭包）？", cq2),
    ("CQ3",  "身份权限", "profile Y 当前在哪些 board 上有 running 任务？", cq3),
    ("CQ4",  "身份权限", "某 Artifact 的 markings 是什么、从哪里继承的？", cq4),
    ("CQ5",  "身份权限", "谁批准了决策 D、基于哪些证据？", cq5),
    ("CQ6",  "流程产能", "流程 P 从触发到交付用了多久、瓶颈在哪个阶段？", cq6),
    ("CQ7",  "流程产能", "过去 7 天每 board 的任务吞吐量？", cq7),
    ("CQ8",  "流程产能", "哪些任务被阻塞超过 24 小时、被谁阻塞？", cq8),
    ("CQ9",  "流程产能", "某 Process 失败后返工了几次？", cq9),
    ("CQ10", "质量证据", "Finding F 的证据链完整吗？", cq10),
    ("CQ11", "质量证据", "verification 字段覆盖率和证据强度分布？", cq11),
    ("CQ12", "质量证据", "哪些 Finding 被多个 worker 独立发现？", cq12),
    ("CQ13", "质量证据", "某任务的验收标准是否被修改过？", cq13),
    ("CQ14", "治理演化", "规则 R 被多少 profile 引用、哪些缺引用？", cq14),
    ("CQ15", "治理演化", "哪些 skill 是零引用/90 天未更新？", cq15),
    ("CQ16", "治理演化", "近期 done 任务 metadata 含 CompletionHandoff 四字段（artifacts_produced/findings/decisions/ontology_version）？", cq16),
]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    ap.add_argument("--write-ledger", action="store_true",
                    help="为 GAP/PARTIAL 问输出 intervention-ledger 4 字段 yaml 块（供挂 kanban_comment）")
    ap.add_argument("--emit-oel", action="store_true",
                    help="GAP/PARTIAL 自动追加 oel_candidates.jsonl（同 CQ 同周去重）")
    ap.add_argument("--oel-jsonl", default=str(OEL_JSONL),
                    help=f"OEL 候选 jsonl 路径（默认 {OEL_JSONL}）")
    ap.add_argument("--days", type=int, default=7, help="CQ7/CQ16 窗口天数")
    args = ap.parse_args()

    if not BOARDS_DIR.exists():
        print(f"FATAL: {BOARDS_DIR} 不存在", file=sys.stderr); sys.exit(2)

    for cq, cat, q, fn in CQS:
        try:
            fn(*([args.days] if cq in ("CQ7", "CQ16") else []))
        except Exception as e:  # 单问失败不拖垮全局，记 GAP
            rec(cq, "GAP", f"查询执行异常: {type(e).__name__}: {e}", "查询本身失败 = 该问当前不可答")

    n_pass = sum(1 for v in R.values() if v["status"] == "PASS")
    n_part = sum(1 for v in R.values() if v["status"] == "PARTIAL")
    n_gap = sum(1 for v in R.values() if v["status"] == "GAP")
    ts = time.strftime("%Y-%m-%d %H:%M %Z")

    if args.json:
        print(json.dumps({"timestamp": ts, "ontology_version": "1.6",
                          "summary": {"pass": n_pass, "partial": n_part, "gap": n_gap},
                          "results": R}, ensure_ascii=False, indent=2))
    else:
        print(f"# Ontology CQ 季度回归报告 — {ts}")
        print(f"ontology: {ONTOLOGY} (v1.6) | boards: {len(boards())} | profiles: {len(soul_files())}")
        print(f"结果: PASS {n_pass}/16, PARTIAL {n_part}/16, GAP {n_gap}/16\n")
        cur_cat = None
        for cq, cat, q, _ in CQS:
            if cat != cur_cat:
                print(f"## {cat}类"); cur_cat = cat
            v = R[cq]
            mark = {"PASS": "✅", "PARTIAL": "🟡", "GAP": "❌"}[v["status"]]
            print(f"{mark} {cq} [{v['status']}] {q}")
            print(f"   证据: {v['evidence']}")
            if v["detail"]:
                print(f"   备注: {v['detail']}")
        if args.write_ledger:
            print("\n## Intervention Ledger 条目（GAP/PARTIAL，4 字段格式，挂 kanban_comment）")
            for cq, cat, q, _ in CQS:
                v = R[cq]
                if v["status"] in ("GAP", "PARTIAL"):
                    print(f"\n```yaml\n# {cq} — {q}")
                    print(f"intervention: \"CQ 季度回归 {ts[:10]}: {cq} {v['status']} — {q}\"")
                    print(f"outcome: {'regressing' if v['status']=='GAP' else 'unchanged'}")
                    print(f"evidenceRef: \"ontology-cq-regression.py run {ts}; {v['evidence'][:120]}\"")
                    print(f"owner: \"platform-ontology-curator\"\n```")
    # 2026-08-27 三轮体检：PARTIAL=数据积累不足（decisions 字段/流程基线等历史欠账），
    # 是治理待办而非机制断裂，不应触发 cron 报警连击；GAP=机制缺口才报警。
    # PARTIAL 仍打印 intervention yaml 块供 curator 跟进。

    # P8: --emit-oel 闭环（CQ GAP/PARTIAL → oel_candidates.jsonl）
    oel_emitted = 0
    if args.emit_oel:
        try:
            oel_emitted = emit_oel(args.oel_jsonl)
        except Exception as e:
            print(f"WARN: emit_oel 失败: {type(e).__name__}: {e}", file=sys.stderr)

    sys.exit(0 if n_gap == 0 else 1)

if __name__ == "__main__":
    main()
