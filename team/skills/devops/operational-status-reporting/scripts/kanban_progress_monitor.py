#!/usr/bin/env python3
"""看板管线进度监视器（operational-status-reporting 定时汇报机制的执行件）。

用法:
  python3 kanban_progress_monitor.py --board <slug> [--ids t_a,t_b] \
      [--interval 60] [--stall-min 8] [--summary-ticks 10]

行为契约:
  - 状态变化即时打印一行（配 terminal(background=True, heartbeat=300) 送达）
  - 每 summary-ticks 个轮询打一次全量摘要
  - running 卡心跳时龄 >= stall-min 分钟打停滞告警
  - 无变化不打印（heartbeat 安静跳自动被网关跳过）

ids 省略时自动跟踪启动时刻所有未 done/archived 的卡；后建的卡不在跟踪集，
需要跟踪新卡就带 --ids 显式指定并重启监视器。
"""
import argparse
import datetime
import os
import sqlite3
import sys
import time

ST = {'running': '跑', 'done': '成', 'ready': '待', 'todo': '等',
      'blocked': '停', 'review': '审'}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--board', required=True)
    ap.add_argument('--ids', default='')
    ap.add_argument('--interval', type=int, default=60)
    ap.add_argument('--stall-min', type=int, default=8)
    ap.add_argument('--summary-ticks', type=int, default=10)
    args = ap.parse_args()

    db = os.path.expanduser(f'~/.hermes/kanban/boards/{args.board}/kanban.db')
    if not os.path.exists(db):
        print(f'板库不存在: {db}', flush=True)
        sys.exit(1)

    def load_ids():
        if args.ids.strip():
            return [t.strip() for t in args.ids.split(',') if t.strip()]
        con = sqlite3.connect(db, timeout=5)
        try:
            rows = con.execute(
                "SELECT id FROM tasks WHERE status NOT IN ('done','archived')"
            ).fetchall()
            return [r[0] for r in rows]
        finally:
            con.close()

    def snapshot(ids):
        con = sqlite3.connect(db, timeout=5)
        try:
            rows = {}
            for tid in ids:
                r = con.execute('SELECT status FROM tasks WHERE id=?',
                                (tid,)).fetchone()
                rows[tid] = r[0] if r else 'gone'
            ages = {}
            for tid in ids:
                r = con.execute(
                    "SELECT (strftime('%s','now')-max(created_at))/60 "
                    'FROM task_events WHERE task_id=? AND kind=\'heartbeat\'',
                    (tid,)).fetchone()
                ages[tid] = r[0] if r and r[0] is not None else None
            return rows, ages
        finally:
            con.close()

    ids = load_ids()
    last, tick = {}, 0
    print(f'[{datetime.datetime.now():%H:%M:%S}] 监视器启动: {args.board} '
          f'{len(ids)} 卡', flush=True)
    while True:
        tick += 1
        try:
            rows, ages = snapshot(ids)
        except Exception as e:
            print(f'[{datetime.datetime.now():%H:%M:%S}] 读板失败: {e}',
                  flush=True)
            time.sleep(args.interval)
            continue
        now = f'{datetime.datetime.now():%H:%M:%S}'
        changed = {t: s for t, s in rows.items() if last.get(t) != s}
        if changed:
            print(f'[{now}] 变化: ' + ', '.join(
                f'{t[-6:]}→{ST.get(s, s)}' for t, s in changed.items()),
                flush=True)
            d = sum(1 for s in rows.values() if s == 'done')
            r = sum(1 for s in rows.values() if s == 'running')
            print(f'[{now}] 总计: 成{d}/{len(ids)} 跑{r} '
                  f'等{len(ids) - d - r}', flush=True)
        stalls = [f'{t[-6:]}({a}分钟无心跳)' for t, a in ages.items()
                  if rows.get(t) == 'running' and a is not None
                  and a >= args.stall_min]
        if stalls:
            print(f'[{now}] 停滞告警: ' + ', '.join(stalls), flush=True)
        if tick % args.summary_ticks == 1:
            print(f'[{now}] 定时摘要 | ' + ' '.join(
                f'{t[-6:]}:{ST.get(s, s)}' for t, s in rows.items()),
                flush=True)
        last = rows
        time.sleep(args.interval)


if __name__ == '__main__':
    main()
