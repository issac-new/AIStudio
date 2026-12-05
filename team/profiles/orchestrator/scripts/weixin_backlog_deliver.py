#!/usr/bin/env python3
"""weixin_backlog_deliver.py — 夜间报告微信补投（状态文件队列 + 低频 tick）

2026-09-07 根治背景：每晚 9+ job 集中 23:00-02:00 投递（每 job stdout 摘要 + PDF
两次 iLink 调用），密度超 iLink 账号级容忍 → 限流雪崩（09-05/06/07 连续三晚全灭）。
限流跨重启持续；重试循环会续期冷却。根治 = 入队（job 内只入队不投递）+ 单 tick
低频串行补投（间隔 ≥36s，失败即退避停止，不硬烧冷却）。

用法:
  weixin_backlog_deliver.py enqueue <pdf_path> [caption]   # job 内调用，幂等入队
  weixin_backlog_deliver.py tick [--max N] [--interval S]  # cron 每 20min 调用
  weixin_backlog_deliver.py status                         # 查看队列

队列文件: ~/.hermes/state/weixin_backlog.json（跨重启持久）
"""
import json
import os
import subprocess
import sys
import time
from datetime import datetime

QUEUE = os.path.expanduser('~/.hermes/state/weixin_backlog.json')
HERMES_BIN = os.path.expanduser('~/.hermes/hermes-agent/.hermes/bin/hermes')
LOCK = QUEUE + '.lock'
MIN_INTERVAL = 36          # iLink 冷却 30s + 6s 余量
TICK_MAX_DEFAULT = 3       # 单 tick 最多投 3 份（20min tick × 3 ≈ 9份/h，够消化）
TICK_FAIL_STOP = True      # tick 内一次失败即停（限流中硬投只会续期冷却）
# 2026-09-08 修复 head-of-line blocking：failed 条目按 attempts 指数退避，
# 冷却未满直接跳过（不再阻塞队头后面的新报告）。
# 2026-09-09 建设期放宽（user 裁决：高质量优先，不激进降本）：
#   - dead-letter 阈值 5→8：建设期投递通道本身在调试，白天的手工测试/调试失败
#     会污染计数，判死过早会误杀可恢复报告
#   - dead 语义改为「挂起待人工审查」而非放弃（报告仍可复活重投）
BACKOFF_BASE_MIN = 30      # 首次失败后至少等 30min
BACKOFF_MAX_MIN = 240      # 退避上限 4h
DEAD_ATTEMPTS = 8          # attempts 达到即挂起（人工审查，非放弃）
TICK_LOG = os.path.expanduser('~/.hermes/cron/output/weixin_backlog_tick.log')


def _backoff_due(it):
    """failed 条目是否已过退避期。attempts=n → 等 BACKOFF_BASE_MIN * 2^(n-1) 分钟。"""
    last = it.get('last_try')
    if not last:
        return True
    try:
        from datetime import datetime as dt
        last_t = dt.fromisoformat(last)
    except (ValueError, TypeError):
        return True
    wait_min = min(BACKOFF_BASE_MIN * (2 ** max(0, it.get('attempts', 1) - 1)),
                   BACKOFF_MAX_MIN)
    from datetime import datetime as dt
    return (dt.now() - last_t).total_seconds() >= wait_min * 60


def _load():
    if os.path.exists(QUEUE):
        with open(QUEUE) as f:
            return json.load(f)
    return {'items': [], 'history': []}


def _save(q):
    os.makedirs(os.path.dirname(QUEUE), exist_ok=True)
    tmp = QUEUE + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(q, f, ensure_ascii=False, indent=1)
    os.replace(tmp, QUEUE)


def enqueue(path, caption=''):
    path = os.path.abspath(path)
    if not os.path.isfile(path):
        print(f'ENQUEUE-REJECT file-missing: {path}')
        return 1
    q = _load()
    if any(it['path'] == path and it['status'] in ('pending', 'failed')
           for it in q['items']):
        print(f'ENQUEUE-DUP: {path}')
        return 0
    q['items'].append({'path': path, 'caption': caption or os.path.basename(path),
                       'enqueued_at': datetime.now().isoformat(timespec='seconds'),
                       'status': 'pending', 'attempts': 0})
    _save(q)
    print(f'ENQUEUED: {path} (queue={sum(1 for i in q["items"] if i["status"]=="pending")})')
    return 0


def _send(path):
    r = subprocess.run([HERMES_BIN, 'send', '-t', 'weixin',
                        f'[media attachment] {path}'],
                       capture_output=True, text=True, timeout=120)
    return r.returncode == 0, (r.stderr or r.stdout or '')[:200]


def _log(msg):
    """tick 尝试落盘（2026-09-08：cron/output 原为空，限流排障无证据可查）"""
    os.makedirs(os.path.dirname(TICK_LOG), exist_ok=True)
    from datetime import datetime as dt
    with open(TICK_LOG, 'a') as f:
        f.write(f"[{dt.now().isoformat(timespec='seconds')}] {msg}\n")


def tick(max_n=TICK_MAX_DEFAULT, interval=MIN_INTERVAL):
    q = _load()
    # failed 也重试但须过指数退避期（防队头阻塞+防烧冷却）；missing 不重试（文件没了）
    # dead 不再自动试（attempts>=5，人工处置）
    _log(f"tick start: items={len(q['items'])}")
    n_dead = 0
    for it in q['items']:
        if it['status'] == 'failed' and it.get('attempts', 0) >= DEAD_ATTEMPTS:
            it['status'] = 'dead'
            it['last_err'] = (it.get('last_err') or '') + ' | dead-letter (max attempts)'
            n_dead += 1
            _log(f"DEAD-LETTER: {os.path.basename(it['path'])} attempts={it['attempts']}")
    if n_dead:
        print(f'tick: {n_dead} item(s) moved to dead-letter (attempts>={DEAD_ATTEMPTS})')
    pend = [it for it in q['items']
            if it['status'] == 'pending'
            or (it['status'] == 'failed' and _backoff_due(it))]
    skipped = sum(1 for it in q['items'] if it['status'] == 'failed') - \
              sum(1 for it in pend if it['status'] == 'failed')
    if skipped > 0:
        _log(f"backoff-skip: {skipped} failed item(s) cooling down")
    if not pend:
        print('tick: queue empty (or all cooling down)')
        return 0
    sent = failed = 0
    for it in pend[:max_n]:
        if not os.path.isfile(it['path']):
            it['status'] = 'missing'
            it['last_err'] = 'file vanished'
            print(f'tick MISS: {it["path"]}')
            continue
        ok, err = _send(it['path'])
        it['attempts'] += 1
        it['last_try'] = datetime.now().isoformat(timespec='seconds')
        if ok:
            it['status'] = 'sent'
            it['sent_at'] = it['last_try']
            sent += 1
            _log(f"OK: {os.path.basename(it['path'])} attempts={it['attempts']}")
            print(f'tick OK: {os.path.basename(it["path"])}')
        else:
            it['status'] = 'failed'
            it['last_err'] = err
            failed += 1
            _log(f"FAIL: {os.path.basename(it['path'])} attempts={it['attempts']} err={err[:80]}")
            print(f'tick FAIL: {os.path.basename(it["path"])} err={err[:80]}')
            if TICK_FAIL_STOP:
                _log('tick: stop on failure (avoid renewing cooldown)')
                print('tick: stopping on failure (avoid renewing cooldown)')
                break
        _save(q)
        if sent and sent < len(pend):
            time.sleep(interval)
    _save(q)
    # 历史滚动：sent/missing/终态移入 history，防队列无限膨胀
    done = [it for it in q['items'] if it['status'] in ('sent', 'missing')]
    if done:
        q['history'] = (done + q['history'])[:200]
        q['items'] = [it for it in q['items'] if it['status'] not in ('sent', 'missing')]
        _save(q)
    print(f'tick done: sent={sent} failed={failed} pending='
          f'{sum(1 for i in q["items"] if i["status"] == "pending")}')
    return 0 if failed == 0 else 1


def status():
    q = _load()
    pend = [it for it in q['items'] if it['status'] == 'pending']
    failed = [it for it in q['items'] if it['status'] == 'failed']
    dead = [it for it in q['items'] if it['status'] == 'dead']
    print(f'pending={len(pend)} failed={len(failed)} dead={len(dead)} '
          f'total_items={len(q["items"])} history={len(q["history"])}')
    for it in q['items'][:12]:
        import os as _os
        due = 'due' if _backoff_due(it) else 'cooling'
        print(f'  [{it["status"]}/{due}] {_os.path.basename(it["path"])} '
              f'attempts={it["attempts"]} err={it.get("last_err", "")[:50]}')
    if dead:
        print('⚠️ 挂起条目待人工审查（建设期不轻言放弃；复活: status 改回 pending + attempts=0）')
    return 0


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'status'
    if cmd == 'enqueue':
        sys.exit(enqueue(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else ''))
    elif cmd == 'tick':
        mx = int(sys.argv[sys.argv.index('--max') + 1]) if '--max' in sys.argv else TICK_MAX_DEFAULT
        iv = float(sys.argv[sys.argv.index('--interval') + 1]) if '--interval' in sys.argv else MIN_INTERVAL
        sys.exit(tick(mx, iv))
    else:
        sys.exit(status())
