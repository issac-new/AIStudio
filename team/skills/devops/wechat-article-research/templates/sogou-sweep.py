#!/usr/bin/env python3
"""公众号增量巡检 sweep 模板 —— 搜狗账号搜索批量扫增量。
拷到当次工作目录再改台账/清单路径。搜狗被墙时快速熔断退出, 不作无限重试。

用法:
  python3 sogou-sweep.py <accounts.json> [--since YYYY-MM-DD] [--max-tries 2]
  accounts.json 元素: "账号名" 或 {"account": "账号名", "since": "YYYY-MM-DD"}

状态机(幂等续跑):
  sogou-delta.json         每账号 {status: ok|walled, n, cards:[...]}
  candidate-accounts.json  结果卡里非目标账号的近期频次池(候选新源)
  重跑只跳过 status=ok(且记录 since 与 batch 一致); walled/未轮到/跨轮(since 变更)自动补。

行为契约(四件套, 缺一即后台跑批失控):
  1. 文件锁 sweep.lock —— 双实例对同一 IP 加倍探测, 墙永不冷却;
  2. 每账号重试上限(默认2, 退避75/150s) —— 禁长连撞;
  3. 全局熔断 —— 连续3账号撞墙即退出, 静默≥1-2小时后改时段重跑;
  4. 进度 [k/N]+耗时+预计剩余, 结束打汇总(ok/增量/未穿透清单)。
"""
import subprocess, re, json, os, time, sys, urllib.parse, html as H

RD = os.path.dirname(os.path.abspath(__file__))
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
JAR = os.path.join(RD, "sogou.jar")   # cookie jar: 先 GET 搜索页种 cookie
LOCK = os.path.join(RD, "sweep.lock")


def _name(a):
    return a["account"] if isinstance(a, dict) else a


def acquire_lock():
    if os.path.exists(LOCK):
        raw = open(LOCK).read().strip()
        try:
            pid = int(raw)
            os.kill(pid, 0)
            print(f"[LOCK] 已有实例 pid={pid} 在跑, 本实例退出(状态机幂等, 勿并行)")
            sys.exit(0)
        except ValueError:
            pass
        except (ProcessLookupError, PermissionError):
            pass  # 进程已死/权限异常 => 陈旧锁, 接管
    open(LOCK, "w").write(str(os.getpid()))


def release_lock():
    try:
        os.remove(LOCK)
    except FileNotFoundError:
        pass


def curl(url, timeout=25):
    cmd = ["curl", "-sL", "--max-time", str(timeout), "-A", UA,
           "-e", "https://weixin.sogou.com/", "-c", JAR, "-b", JAR,
           "--compressed", url]
    return subprocess.run(cmd, capture_output=True, text=True,
                          timeout=timeout + 10).stdout or ""


def parse_cards(h):
    """搜狗结果卡解析(实证可用):
    li id=sogou_vr.. 开标签切卡; ` d=\"<docId>\"` 前导空白锚点防误吃 id=\" 尾部;
    timeConvert('<ts>') 即发布时间; class=all-time-y2 是账号名; h3>a 是标题+/link链。"""
    cards = []
    for m in re.finditer(r'<li id="sogou_vr[^"]*"[^>]*>(.*?)(?=<li id="sogou_vr|<div id="pagebar)', h, re.DOTALL):
        seg = m.group(0)
        d = re.search(r'\sd="([^"]+)"', seg)
        t = re.search(r"timeConvert\('(\d+)'\)", seg)
        a = re.search(r'class="all-time-y2[^"]*"[^>]*>\s*([^<\s][^<]*?)\s*<', seg)
        ti = re.search(r'<h3>\s*<a[^>]*>(.*?)</a>', seg, re.DOTALL)
        lk = (re.search(r'<h3>\s*<a[^>]*href="([^"]+)"', seg)
              or re.search(r'href="(/link\?url=[^"]+)"', seg))
        if not (d and t):
            continue
        title = H.unescape(re.sub(r"<[^>]+>", "", ti.group(1)).strip()) if ti else ""
        link = lk.group(1) if lk else ""
        if link.startswith("/link"):
            link = "https://weixin.sogou.com" + link
        cards.append({"doc_id": d.group(1), "title": title,
                      "account": H.unescape(a.group(1)).strip() if a else "",
                      "ts": int(t.group(1)),
                      "date": time.strftime("%Y-%m-%d", time.localtime(int(t.group(1)))),
                      "link": link})
    return cards


def main():
    accounts = json.load(open(sys.argv[1]))
    max_tries = int(sys.argv[sys.argv.index("--max-tries") + 1]) if "--max-tries" in sys.argv else 2
    if "--since" in sys.argv:
        since_default_ts = int(time.mktime(
            time.strptime(sys.argv[sys.argv.index("--since") + 1], "%Y-%m-%d")))
    else:
        since_default_ts = int(time.time()) - 90 * 86400  # 默认近 90 天窗口
    acquire_lock()
    sp = os.path.join(RD, "sogou-delta.json")
    cp = os.path.join(RD, "candidate-accounts.json")
    state = json.load(open(sp)) if os.path.exists(sp) else {}
    cand = json.load(open(cp)) if os.path.exists(cp) else {}
    log = open(os.path.join(RD, "sweep.log"), "a")

    def P(msg):
        print(msg)
        log.write(msg + "\n")
        log.flush()

    def _need(acc):
        # 轮边界(2026-12-07): batch since 变更即失效旧 ok(防跨轮 no-op 假零增量); 同 since ok=轮内幂等跳过
        st = state.get(_name(acc), {})
        bsince = acc.get("since") if isinstance(acc, dict) else None
        return not (st.get("status") == "ok" and (not bsince or st.get("since") == bsince))

    todo = [a for a in accounts if _need(a)]
    P(f"[{time.strftime('%H:%M:%S')}] sweep start: 待查 {len(todo)}/{len(accounts)} (ok 跳过, 幂等续跑)")

    consec_wall, t0 = 0, time.time()
    for k, acc in enumerate(todo, 1):
        name = _name(acc)
        since = (acc.get("since") if isinstance(acc, dict) else None) or \
            time.strftime("%Y-%m-%d", time.localtime(since_default_ts))
        since_ts = int(time.mktime(time.strptime(since, "%Y-%m-%d")))
        got, backoff = None, 75
        for tries in range(max_tries):
            url = ("https://weixin.sogou.com/weixin?type=2"
                   f"&query={urllib.parse.quote(name)}&page=1&ie=utf8")
            h = curl(url)
            why = None
            if (not h) or len(h) < 4000:
                why = "empty200"  # 2026-12-07 实证: 搜狗查询端点软墙 200+text/plain+0字节, 换cookie无效
            elif "antispider" in h or "请输入验证码" in h:
                why = "antispider"
            if why:
                P(f"[{time.strftime('%H:%M:%S')}] [{k}/{len(todo)}] {name} wall#{tries + 1}({why}) sleep{backoff}")
                time.sleep(backoff)
                backoff *= 2
                continue
            got = h
            break
        if got is None:
            state[name] = {"status": "walled"}
            json.dump(state, open(sp, "w"), ensure_ascii=False, indent=1)
            consec_wall += 1
            if consec_wall >= 3:
                remain = len(todo) - k
                P(f"[{time.strftime('%H:%M:%S')}] *** 全局熔断: 连续{consec_wall}号撞墙, IP 仍被标记, 退出 ***")
                P(f"    静默 ≥1-2 小时后重跑本命令(幂等续跑); IP 健康时剩 {remain} 号 x ~8s 即完")
                break
            continue
        consec_wall = 0
        cards = parse_cards(got)
        hits, acc_any = [], 0
        for c in cards:
            if c["account"] and c["ts"] >= since_default_ts:
                cand[c["account"]] = cand.get(c["account"], 0) + 1
            if c["account"] == name:
                acc_any += 1
                if c["ts"] >= since_ts:
                    hits.append(c)
        state[name] = {"status": "ok", "n": len(hits), "account_cards_any_date": acc_any,
                       "since": since, "cards": hits}
        json.dump(state, open(sp, "w"), ensure_ascii=False, indent=1)
        json.dump(cand, open(cp, "w"), ensure_ascii=False, indent=1)
        el = int(time.time() - t0)
        eta = int(el / k * (len(todo) - k))
        P(f"[{time.strftime('%H:%M:%S')}] [{k}/{len(todo)}] {name}: delta={len(hits)} idx={acc_any} "
          f"(累计{el}s, 预计剩余~{eta}s)")
        for c in hits[:5]:
            P(f"    [{c['date']}] {c['title'][:50]}")
        time.sleep(7)   # 账号间 pacing: 过快触发频控

    ok_now = [a for a, v in state.items() if v.get("status") == "ok"]
    walled_now = [a for a, v in state.items() if v.get("status") == "walled"]
    P(f"[{time.strftime('%H:%M:%S')}] sweep 结束: ok={len(ok_now)} walled={len(walled_now)} "
      f"增量合计={sum(v.get('n', 0) for v in state.values())}")
    if walled_now:
        P(f"    未穿透(重跑自动补): {', '.join(walled_now)}")
    release_lock()


if __name__ == "__main__":
    try:
        main()
    finally:
        release_lock()
