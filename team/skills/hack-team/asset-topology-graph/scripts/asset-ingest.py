#!/usr/bin/env python3
"""asset-ingest.py — 扫描器原始输出确定性解析为 assets/facts JSONL（ARTEX B3 参考实现）

来源：ARTEX v0.7.0 release notes #214/#215 + agent/bbot_ingest*.go 语义
（ARTEX-delta-20261227.md §5 B3 行）。语义对齐本技能双图模型：
  assets JSONL ↔ asset_topology（asset_type/value/attrs/confidence）
  facts  JSONL ↔ reasoning_lineage（claim/status/evidence_ref，status 恒 open 待人工核验）

红线：仅做「已授权扫描输出的本地格式转换」——零网络请求、零攻击性逻辑。
纪律：同输入必同输出（assets 按 (asset_type,value) 排序、JSON sort_keys、
重复资产按唯一键归并 attrs）；坏行 fail-closed（exit 2），不静默跳过。

支持格式（--format auto 自动识别）：
  nmap   nmap XML（-oX 输出，根元素 <nmaprun>）
  nuclei nuclei JSONL（行对象含 template-id / matcher-status）
  httpx  httpx JSONL（行对象含 url+status_code；也接受 JSON 数组整体）
  ffuf   ffuf JSON（顶层对象含 results 数组）

用法：
  python3 asset-ingest.py --input nmap_full.xml [--format auto] \
      [--out-prefix recon/x/ingest/nmap_full] [--lenient]
"""
import argparse
import ipaddress
import json
import sys
import urllib.parse
import xml.etree.ElementTree as ET
from collections import OrderedDict
from pathlib import Path

EXIT_OK, EXIT_USAGE, EXIT_PARSE = 0, 1, 2


# ---------- 归一化（与 kb_ingest.py 的 _normalize 语义一致） ----------

def norm_domain(v):
    return v.strip().lower().rstrip(".")


def is_ip_literal(v):
    s = v.strip()
    parts = s.split(".")
    if len(parts) == 4 and all(p.isdigit() for p in parts):
        try:
            ipaddress.ip_address(".".join(str(int(p)) for p in parts))
            return True
        except ValueError:
            return False
    try:
        ipaddress.ip_address(s)
        return True
    except ValueError:
        return False


def norm_ip(v):
    """IPv4 去前导零（010.0.0.07→10.0.0.7），IPv6 归一压缩形；失败原样返回。"""
    s = v.strip()
    parts = s.split(".")
    if len(parts) == 4 and all(p.isdigit() for p in parts):
        try:
            return str(ipaddress.ip_address(".".join(str(int(p)) for p in parts)))
        except ValueError:
            return s
    try:
        return str(ipaddress.ip_address(s))
    except ValueError:
        return s


def norm_value(asset_type, v):
    if asset_type == "domain":
        return norm_domain(v)
    if asset_type == "host":
        return norm_ip(v)
    return v.strip()


def url_host(u):
    """URL → (归一化 host, asset_type)；解析失败返回 (None, None)。"""
    try:
        h = urllib.parse.urlsplit(u.strip()).hostname
    except ValueError:
        return None, None
    if not h:
        return None, None
    h = norm_domain(h)  # urlsplit 已小写 hostname；再兜底去尾点
    if is_ip_literal(h):
        return norm_ip(h), "host"
    return h, "domain"


# ---------- 资产/事实累积（去重 + attrs 归并，保序有序） ----------

def merge_attrs(old, new):
    out = dict(old)
    for k, v in new.items():
        if k not in out:
            out[k] = v
        elif isinstance(out[k], list) and isinstance(v, list):
            out[k] = sorted(set(out[k]) | set(v))
        elif out[k] != v:
            pass  # 首见为准，后见不同值不覆盖（确定性）
    return out


class Store:
    def __init__(self):
        self.assets = OrderedDict()  # (asset_type, value) -> attrs
        self.facts = []

    def add_asset(self, asset_type, value, attrs=None):
        key = (asset_type, norm_value(asset_type, value))
        if key in self.assets:
            self.assets[key] = merge_attrs(self.assets[key], attrs or {})
        else:
            self.assets[key] = dict(attrs or {})
        return key

    def add_fact(self, claim, evidence_ref, related=None, attrs=None):
        self.facts.append({
            "claim": claim,
            "status": "open",  # 扫描器输出是观察不是结论，待人工/fp-check 核验
            "evidence_ref": evidence_ref,
            "related_assets": sorted(set(related or [])),
            "attrs": dict(attrs or {}),
        })

    def dump(self):
        assets = [
            {
                "kind": "asset",
                "asset_type": t,
                "value": v,
                "attrs": a,
                "confidence": "confirmed",  # 扫描器直接观察
            }
            for (t, v), a in sorted(self.assets.items())
        ]
        return assets, self.facts


# ---------- 四格式解析器 ----------

def parse_nmap(text, src, store):
    try:
        root = ET.fromstring(text)
    except ET.ParseError as e:
        raise ValueError(f"nmap XML 解析失败: {e}") from e
    if root.tag != "nmaprun":
        raise ValueError(f"根元素 {root.tag!r} 不是 <nmaprun>，格式识别存疑（用 --format 显式指定）")
    tool = f"nmap {root.get('version', '?')}"
    base = Path(src).name if src != "-" else "stdin"
    for host in root.iter("host"):
        status = host.find("status")
        if status is not None and status.get("state") != "up":
            continue
        addrs = [a.get("addr") for a in host.findall("address")
                 if a.get("addrtype") in ("ipv4", "ipv6") and a.get("addr")]
        if not addrs:
            continue
        ip = norm_ip(addrs[0])
        hostnames = [h.get("name") for h in host.iter("hostname") if h.get("name")]
        rel = [f"host:{ip}"]
        host_attrs = {"addresses": sorted(addrs), "scanner": tool}
        open_ports = []
        for port in host.iter("port"):
            state = port.find("state")
            if state is None or state.get("state") != "open":
                continue
            portid, proto = port.get("portid"), port.get("protocol", "tcp")
            svc = port.find("service")
            svc_attrs = {"port": portid, "protocol": proto, "scanner": tool}
            if svc is not None:
                for k in ("name", "product", "version", "extrainfo", "tunnel", "ostype"):
                    if svc.get(k):
                        svc_attrs[k] = svc.get(k)
            open_ports.append(f"{portid}/{proto}")
            store.add_asset("service", f"{ip}:{portid}/{proto}", svc_attrs)
            rel.append(f"service:{ip}:{portid}/{proto}")
            if svc is not None and svc.get("product"):
                ver = " ".join(x for x in (svc.get("product"), svc.get("version")) if x)
                extra = f" ({svc.get('extrainfo')})" if svc.get("extrainfo") else ""
                store.add_fact(
                    f"服务指纹 {ip}:{portid}/{proto} = {ver}{extra} [{svc.get('name', '?')}]",
                    f"{base}:host[{ip}]:{portid}/{proto}",
                    [f"host:{ip}", f"service:{ip}:{portid}/{proto}"], {"scanner": tool},
                )
        host_attrs["open_ports"] = sorted(open_ports)
        store.add_asset("host", ip, host_attrs)
        for hn in hostnames:
            store.add_asset("domain", hn, {"associated_ip": ip, "scanner": tool})
            rel.append(f"domain:{norm_domain(hn)}")
        plist = ", ".join(sorted(open_ports)) if open_ports else "无"
        store.add_fact(
            f"nmap 报告 {ip} 开放端口: {plist}",
            f"{base}:host[{ip}]", rel, {"scanner": tool, "open_ports": sorted(open_ports)},
        )


def _classify_obj(o):
    keys = set(o.keys())
    if keys & {"template-id", "template_id", "matcher-status", "matcher_status"}:
        return "nuclei"
    if "status_code" in keys or "webserver" in keys or ("url" in keys and "port" in keys):
        return "httpx"
    return None


def parse_nuclei(objs, src, store, line_of):
    base = Path(src).name if src != "-" else "stdin"
    skipped = 0
    for o, ln in zip(objs, line_of):
        ms = o.get("matcher-status", o.get("matcher_status", True))
        if ms is False:
            skipped += 1
            continue
        host_u = o.get("host") or ""
        h, htype = url_host(host_u) if host_u else (None, None)
        matched = o.get("matched-at") or o.get("matched_at") or host_u
        info = o.get("info") or {}
        tid = o.get("template-id") or o.get("template_id") or "?"
        sev = info.get("severity", "info")
        name = info.get("name", "")
        cve = (info.get("classification") or {}).get("cve-id")
        tags = info.get("tags") or []
        extracted = o.get("extracted-results")
        rel, attrs = [], {"template": tid, "severity": sev, "tags": sorted(map(str, tags))}
        if extracted:
            attrs["extracted"] = extracted
        if h:
            store.add_asset(htype, h, {"scanner": "nuclei"})
            rel.append(f"{htype}:{h}")
        if matched:
            store.add_asset("endpoint", matched, {"templates": [tid], "scanner": "nuclei"})
            rel.append(f"endpoint:{matched}")
        claim = f"nuclei 命中 {matched or host_u} 模板 {tid} [{sev}] {name}"
        if cve:
            claim += f" CVE:{cve}"
            attrs["cve"] = cve
        store.add_fact(claim, f"{base}:line{ln}", rel, attrs)
    return skipped


def parse_httpx(objs, src, store, line_of):
    base = Path(src).name if src != "-" else "stdin"
    for o, ln in zip(objs, line_of):
        u = o.get("url") or ""
        h_raw = o.get("host") or (url_host(u)[0] if u else "")
        if not h_raw:
            continue
        h, htype = url_host(h_raw) if "://" in str(h_raw) else (
            (norm_ip(h_raw), "host") if is_ip_literal(str(h_raw)) else (norm_domain(str(h_raw)), "domain"))
        port = str(o.get("port") or 80)
        rel, svc_attrs = [], {"scheme": o.get("scheme"), "url": u,
                              "status_code": o.get("status_code"), "scanner": "httpx"}
        for k in ("title", "webserver", "content_length", "final_url", "cdn"):
            if o.get(k) not in (None, ""):
                svc_attrs[k] = o.get(k)
        tech = o.get("technology") or o.get("tech") or []
        if tech:
            svc_attrs["technology"] = sorted(map(str, tech))
        if h:
            store.add_asset(htype, h, {"scanner": "httpx"})
            rel.append(f"{htype}:{h}")
            store.add_asset("service", f"{h}:{port}", svc_attrs)
            rel.append(f"service:{h}:{port}")
        for a in (o.get("a") or []):  # httpx 附带 A 记录时一并入图
            store.add_asset("host", a, {"resolved_for": h, "scanner": "httpx"})
            rel.append(f"host:{norm_ip(a)}")
        claim = f"httpx 探测 {u} → HTTP {o.get('status_code')}"
        if svc_attrs.get("title"):
            claim += f" title={svc_attrs['title']}"
        if svc_attrs.get("webserver"):
            claim += f" server={svc_attrs['webserver']}"
        store.add_fact(claim, f"{base}:line{ln}", rel, {})
    return 0


def parse_ffuf(text, src, store):
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        raise ValueError(f"ffuf JSON 解析失败: {e}") from e
    results = data.get("results")
    if not isinstance(results, list):
        raise ValueError("ffuf JSON 缺少 results 数组，格式识别存疑（用 --format 显式指定）")
    base = Path(src).name if src != "-" else "stdin"
    for r in results:
        u = r.get("url") or ""
        if not u:
            continue
        h, htype = url_host(u)
        rel = []
        if h:
            store.add_asset(htype, h, {"scanner": "ffuf"})
            rel.append(f"{htype}:{h}")
        fuzz = (r.get("input") or {}).get("FUZZ")
        ep_attrs = {"statuses": [r.get("status")], "lengths": [r.get("length")], "scanner": "ffuf"}
        if fuzz:
            ep_attrs["fuzz"] = [fuzz]
        store.add_asset("endpoint", u, ep_attrs)
        rel.append(f"endpoint:{u}")
        claim = f"ffuf 命中 {u} status={r.get('status')} length={r.get('length')}"
        if fuzz:
            claim += f" fuzz={fuzz}"
        store.add_fact(claim, f"{base}:results[{u}]", rel, {})


# ---------- 格式识别 ----------

def read_lines_jsonl(text, src):
    objs, line_of = [], []
    for i, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        try:
            o = json.loads(line)
        except json.JSONDecodeError as e:
            raise ValueError(f"{src}:line{i} 不是合法 JSON: {e}") from e
        if not isinstance(o, dict):
            raise ValueError(f"{src}:line{i} 不是 JSON 对象")
        objs.append(o)
        line_of.append(i)
    return objs, line_of


def detect_and_parse(text, src, fmt, store):
    stripped = text.lstrip()
    kinds = []
    if stripped.startswith("<"):
        kinds = ["nmap"]
        if fmt not in ("auto", "nmap"):
            raise ValueError(f"内容是 XML 但 --format={fmt}")
        parse_nmap(text, src, store)
        return "nmap", 0
    if stripped.startswith("["):
        objs = json.loads(text)
        if objs and not all(isinstance(o, dict) for o in objs):
            raise ValueError("JSON 数组含非对象元素")
        kinds = sorted({_classify_obj(o) for o in objs} - {None})
        if len(kinds) != 1:
            raise ValueError(f"数组元素格式不一致（识别到 {kinds or '未知'}），用 --format 显式指定")
        if fmt not in ("auto", kinds[0]):
            raise ValueError(f"内容像 {kinds[0]} 但 --format={fmt}")
        if kinds[0] == "nuclei":
            return "nuclei", parse_nuclei(objs, src, store, range(1, len(objs) + 1))
        return "httpx", parse_httpx(objs, src, store, range(1, len(objs) + 1))
    try:
        whole = json.loads(text)
    except json.JSONDecodeError:
        whole = None
    if isinstance(whole, dict):
        if isinstance(whole.get("results"), list):
            if fmt not in ("auto", "ffuf"):
                raise ValueError(f"内容是 ffuf 但 --format={fmt}")
            parse_ffuf(text, src, store)
            return "ffuf", 0
        raise ValueError("顶层 JSON 对象无 results 数组，识别不了格式（用 --format 显式指定）")
    objs, line_of = read_lines_jsonl(text, src)
    if not objs:
        raise ValueError("输入为空")
    kinds = sorted({_classify_obj(o) for o in objs} - {None})
    if len(kinds) != 1:
        raise ValueError(f"JSONL 行格式不一致（识别到 {kinds or '未知'}），用 --format 显式指定")
    if fmt not in ("auto", kinds[0]):
        raise ValueError(f"内容像 {kinds[0]} 但 --format={fmt}")
    if kinds[0] == "nuclei":
        return "nuclei", parse_nuclei(objs, src, store, line_of)
    return "httpx", parse_httpx(objs, src, store, line_of)


# ---------- CLI ----------

def main():
    ap = argparse.ArgumentParser(description="扫描器原始输出 → assets/facts JSONL（确定性，零网络）")
    ap.add_argument("--input", required=True, help="扫描输出文件路径，或 - 读 stdin")
    ap.add_argument("--format", choices=["auto", "nmap", "nuclei", "httpx", "ffuf"], default="auto")
    ap.add_argument("--out-prefix", default=None, help="输出前缀，默认与输入同名")
    ap.add_argument("--lenient", action="store_true", help="nuclei matcher-status=false 静默计数（本就默认跳过）；保留为显式开关位")
    args = ap.parse_args()

    src = args.input
    if src == "-":
        text = sys.stdin.read()
        prefix = args.out_prefix or "ingest"
    else:
        p = Path(src)
        if not p.is_file():
            print(f"BLOCKED: 输入文件不存在: {src}", file=sys.stderr)
            return EXIT_USAGE
        text = p.read_text(encoding="utf-8", errors="replace")
        prefix = args.out_prefix or str(p.with_suffix(""))
    prefix = args.out_prefix or prefix

    store = Store()
    try:
        fmt, skipped = detect_and_parse(text, src, args.format, store)
    except ValueError as e:
        print(f"BLOCKED: {e}", file=sys.stderr)
        return EXIT_PARSE

    assets, facts = store.dump()
    out_dir = Path(prefix).parent
    out_dir.mkdir(parents=True, exist_ok=True)
    a_path = f"{prefix}.assets.jsonl"
    f_path = f"{prefix}.facts.jsonl"
    with open(a_path, "w", encoding="utf-8") as fh:
        for rec in assets:
            fh.write(json.dumps(rec, ensure_ascii=False, sort_keys=True,
                                separators=(",", ":")) + "\n")
    with open(f_path, "w", encoding="utf-8") as fh:
        for rec in facts:
            fh.write(json.dumps(rec, ensure_ascii=False, sort_keys=True,
                                separators=(",", ":")) + "\n")
    print(f"format={fmt} file={Path(src).name if src != '-' else 'stdin'} "
          f"assets={len(assets)} facts={len(facts)} skipped={skipped}")
    print(f"wrote {a_path} ({len(assets)} lines)")
    print(f"wrote {f_path} ({len(facts)} lines)")
    return EXIT_OK


if __name__ == "__main__":
    raise SystemExit(main())
