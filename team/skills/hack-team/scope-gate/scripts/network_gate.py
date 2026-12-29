#!/usr/bin/env python3
"""
network_gate.py — ARTEX A5 网络层 target gate + egress never-list（与 scope_gate.py 正交互补）

scope_gate.py 管「scope.txt 契约声明允许打谁」（命令文本级，不解析 DNS）；
本脚本管「网络层实际连谁」：host:port + resolved IP 每跳 pin、六段 never-list、
unapproved 名不解析（不发 DNS）、dual-A 混合应答 fail-closed。

退出码：0 = 放行；2 = 拒绝（与 scope_gate.py 硬阻断约定一致）。
默认零网络流量：域名解析必须显式传 --allow-dns 或调用方注入 resolver；
--resolved-ip 可直接注入预解析结果做离线判定与单测。

源码依据（ARTEX 调研快照，非本机运行依赖）：
- internal/managementnet/addresses.go:10-133（前缀/metadata/NAT64/6to4/local-use）
- sandbox/never.go:11-86（neverCIDRs 与 withNAT64Never）
- sandbox/policy.go:655-745, 850-938, 1064-1200（inNever / ipInScopeCIDR /
  isDefaultDeniedAddr / CheckURL dual-A 全应答判门 / CheckURLPinned）
- intercept/target_gate.go:159-186, 256-268, 340-535, 749-773
  （CheckPinnedURL / unapproved 名不解析 / pin subset 不合并）
- intercept/target_resolve.go:44-74, 243-251（A/AAAA 查询、失败分类、subset）

只用于授权范围内的防御性出闸校验，不生成任何目标侧探测流量（--allow-dns 仅发 DNS 查询）。
"""

from __future__ import annotations

import argparse
import ipaddress
import json
import socket
import sys
import threading
import urllib.parse
from typing import Callable, Iterable, Optional

# ── Never-list 六段（不可豁免：scope CIDR / pin / exemption 均不能打开）──────────
NEVER_LIST: dict[str, list[str]] = {
    "loopback": ["127.0.0.0/8", "::1/128"],
    "link-local": ["169.254.0.0/16", "fe80::/10"],
    "metadata": [
        "100.100.100.200/32",   # Alibaba Cloud（CGNAT 内 metadata）
        "168.63.129.16/32",     # Azure WireServer
        "169.254.169.254/32",   # IMDS link-local（同时命中 link-local 段）
        "192.0.0.192/32",       # Oracle Cloud Infrastructure Classic
        "fd00:ec2::/32",        # AWS IPv6 IMDS(::254)/ECS(::23)/VPC(::253)（ARTEX MetadataPrefixes）
        "fd20:ce::254/128",     # GCP workload metadata over IPv6
        "fd00:c1::a9fe:a9fe/128",  # Oracle Cloud IPv6
        "fd00:42::42/128",      # Scaleway IPv6
        "fd00:a9fe:a9fe::1/128",   # Akamai (Linode) IPv6
        "fd00:100::100:200/128",   # Alibaba IPv6（上游记录项，随单一清单枚举）
    ],
    "NAT64": [
        "64:ff9b::6440:0/106",  # CGNAT 的 RFC 6052 NAT64 形态
        "64:ff9b:1::/48",       # RFC 8215 local-use：内嵌 IPv4 位置不可提取，整段 fail-closed
    ],
    "CGNAT": ["100.64.0.0/10"],
    "管理网段": [
        "fd7a:115c:a1e0::/48",  # Tailscale IPv6 管理面
        "64:ff9b::6440:0/106",  # CGNAT NAT64 管理翻译形态
        "2002:6440::/26",       # CGNAT 6to4 管理翻译形态
    ],
}

# 补充保留段（未指定/本网络/组播/保留，同样不可豁免，但不占用六段名称）
RESERVED_NEVER: list[str] = [
    "0.0.0.0/8", "::/128", "224.0.0.0/4", "240.0.0.0/4", "ff00::/8",
]

# 默认拒绝但可由「显式 scope CIDR」打开的私网/非全局段（与 never-list 区分：
# 域名在 scope 内不能自动打开这些段，必须 scope CIDR 显式覆盖）
SCOPE_CIDR_REQUIRED_NETS = [
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7",
    "2001::/23", "2001:db8::/32", "3fff::/20",
]

NAT64_WKP = ipaddress.ip_network("64:ff9b::/96")
NAT64_LOCAL_USE = ipaddress.ip_network("64:ff9b:1::/48")
IPV4_COMPAT = ipaddress.ip_network("::/96")
IPV4_MAPPED = ipaddress.ip_network("::ffff:0:0/96")
IPV6_GLOBAL_UNICAST = ipaddress.ip_network("2000::/3")
SIXTOFOUR = ipaddress.ip_network("2002::/16")

_NEVER_NETS = {k: [ipaddress.ip_network(c) for c in v] for k, v in NEVER_LIST.items()}
_RESERVED_NETS = [ipaddress.ip_network(c) for c in RESERVED_NEVER]
_SCOPE_REQ_NETS = [ipaddress.ip_network(c) for c in SCOPE_CIDR_REQUIRED_NETS]


def _parse_int_part(s: str) -> int:
    t = s.lower()
    if t.startswith("0x"):
        return int(t[2:] or "0", 16)
    if len(t) > 1 and t.startswith("0"):
        return int(t, 8)
    return int(t, 10)


def parse_ipv4_loose(text: str) -> Optional[ipaddress.IPv4Address]:
    """解析十进制/十六进制/八进制/短写 IPv4 字面量（inet_aton 语义，防 0xa9.254... 绕过）。"""
    if ":" in text or not text or len(text) > 64:
        return None
    parts = text.split(".")
    if not (1 <= len(parts) <= 4) or any(p == "" for p in parts):
        return None
    try:
        vals = [_parse_int_part(p) for p in parts]
    except ValueError:
        return None
    if any(v < 0 for v in vals):
        return None
    if len(vals) == 1 and vals[0] <= 0xFFFFFFFF:
        v = vals[0]
        return ipaddress.IPv4Address(bytes([(v >> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]))
    if len(vals) == 2 and vals[0] <= 255 and vals[1] <= 0xFFFFFF:
        a, b = vals
        return ipaddress.IPv4Address(bytes([a, (b >> 16) & 255, (b >> 8) & 255, b & 255]))
    if len(vals) == 3 and vals[0] <= 255 and vals[1] <= 255 and vals[2] <= 65535:
        a, b, c = vals
        return ipaddress.IPv4Address(bytes([a, b, (c >> 8) & 255, c & 255]))
    if len(vals) == 4 and all(v <= 255 for v in vals):
        return ipaddress.IPv4Address(bytes(vals))
    return None


def normalize_host(raw: str) -> tuple[str, bool, str]:
    """返回 (canonical_host, is_literal_ip, zone)。非法输入抛 ValueError（调用方 fail-closed）。"""
    if not raw:
        raise ValueError("empty host")
    h = raw.strip()
    for _ in range(3):
        dec = urllib.parse.unquote(h)
        if dec == h:
            break
        h = dec
    if any(c in h for c in ("@", "/", "\\", " ", "\t", "\n", "\r", "\x00")):
        raise ValueError("host contains forbidden characters")
    zone = ""
    if h.startswith("["):
        if not h.endswith("]"):
            raise ValueError("unmatched IPv6 bracket")
        h = h[1:-1]
    elif h.endswith("]"):
        raise ValueError("unmatched IPv6 bracket")
    if "%" in h:
        if ":" not in h:
            raise ValueError("zone on non-IPv6 host")
        h, zone = h.split("%", 1)
        if not zone:
            raise ValueError("empty IPv6 zone")
    if ":" in h:
        addr = ipaddress.ip_address(h)
        if not isinstance(addr, ipaddress.IPv6Address):
            raise ValueError("invalid IPv6 literal")
        return str(addr), True, zone
    v4 = parse_ipv4_loose(h)
    if v4 is not None:
        return str(v4), True, ""
    h = h.lower().rstrip(".")
    if not h:
        raise ValueError("empty domain")
    try:
        h = h.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise ValueError(f"IDNA normalization failed: {exc}") from exc
    if len(h) > 253 or any(not label or len(label) > 63 for label in h.split(".")):
        raise ValueError("invalid domain labels")
    return h, False, zone


def unmap_ip(ip: ipaddress._BaseAddress) -> ipaddress._BaseAddress:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return ip.ipv4_mapped
    return ip


def embedded_ipv4(ip: ipaddress.IPv6Address) -> Optional[ipaddress.IPv4Address]:
    """RFC 6052 NAT64 / RFC 3056 6to4 / IPv4-compatible 的内嵌 IPv4 提取；local-use 不提取。"""
    if ip.ipv4_mapped is not None:
        return ip.ipv4_mapped
    if ip in NAT64_LOCAL_USE:
        return None
    if ip in NAT64_WKP:
        return ipaddress.IPv4Address(ip.packed[12:16])
    if ip in SIXTOFOUR:
        return ipaddress.IPv4Address(ip.packed[2:6])
    if ip in IPV4_COMPAT and not ip.is_unspecified and not ip.is_loopback:
        return ipaddress.IPv4Address(ip.packed[12:16])
    return None


def needs_scope_cidr(ip: ipaddress._BaseAddress, local_ips: Iterable[str] = ()) -> bool:
    """ARTEX isDefaultDeniedAddr / needsScopeCIDR：非公网默认段或本机接口地址须显式 scope CIDR。"""
    ip = unmap_ip(ip)
    if local_ips and str(ip) in {str(unmap_ip(ipaddress.ip_address(x))) for x in local_ips}:
        return True
    if isinstance(ip, ipaddress.IPv6Address):
        if ip not in IPV6_GLOBAL_UNICAST:
            return True
        return any(ip in n for n in _SCOPE_REQ_NETS)
    b = list(ip.packed)
    if b[0] in (0, 10, 127):
        return True
    if b[0] == 100:
        return (64 <= b[1] <= 127) or (b[1] == 100 and b[2] == 100 and b[3] == 200)
    if b[0] == 168:
        return b[1] == 63 and b[2] == 129 and b[3] == 16
    if b[0] == 169:
        return b[1] == 254
    if b[0] == 172:
        return 16 <= b[1] <= 31
    if b[0] == 192:
        return b[1] == 168 or b == [192, 0, 0, 192]
    return b[0] >= 224


def never_segments(
    ip: ipaddress._BaseAddress,
    extra_never: Iterable[str] = (),
    _depth: int = 0,
) -> set[str]:
    """返回命中的 never-list 段名集合（含翻译形态内嵌 IPv4 递归展开）。空集 = 非 never。"""
    if _depth > 4:
        return {"NAT64"}  # 异常嵌套 fail-closed
    hits: set[str] = set()
    if isinstance(ip, ipaddress.IPv6Address):
        mapped = ip.ipv4_mapped
        if mapped is not None:
            return never_segments(mapped, extra_never, _depth + 1)
        for seg, nets in _NEVER_NETS.items():
            if any(n.version == 6 and ip in n for n in nets):
                hits.add(seg)
        if any(ip in n for n in _RESERVED_NETS):
            hits.add("reserved")
        emb = embedded_ipv4(ip)
        if emb is not None and ip not in NAT64_LOCAL_USE:
            sub = never_segments(emb, extra_never, _depth + 1)
            hits |= sub
            # 内嵌 IPv4 属 never 或默认拒绝段时，其翻译形态同样不可被 scope 打开
            if sub or needs_scope_cidr(emb):
                hits.add("NAT64")
        for raw in extra_never:
            net = ipaddress.ip_network(raw, strict=False)
            if net.version == 6 and ip in net:
                hits.add("extra-never")
        return hits

    for seg, nets in _NEVER_NETS.items():
        if any(n.version == 4 and ip in n for n in nets):
            hits.add(seg)
    if any(ip in n for n in _RESERVED_NETS):
        hits.add("reserved")
    for raw in extra_never:
        net = ipaddress.ip_network(raw, strict=False)
        if net.version == 4 and ip in net:
            hits.add("extra-never")
    return hits


def domain_matches(host: str, patterns: Iterable[str]) -> bool:
    for raw in patterns:
        p = raw.strip().lower().rstrip(".")
        if not p:
            continue
        if p.startswith("*."):
            base = p[2:]
            if host.endswith("." + base) and host != base:
                return True
        elif host == p or host.endswith("." + p):
            # scope.txt 既有契约：domain 条目含子域；显式 approved-name 同此口径
            return True
    return False


def _default_resolver(host: str, timeout: float = 3.0) -> list[str]:
    """带超时的系统解析；只在调用方显式授权解析且名称 approved 后才会被调用。"""
    out: list[str] = []
    err: list[BaseException] = []
    done = threading.Event()

    def run() -> None:
        try:
            for info in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM):
                out.append(info[4][0])
        except BaseException as exc:  # noqa: BLE001 - 门禁层把所有解析异常统一判失败
            err.append(exc)
        finally:
            done.set()

    t = threading.Thread(target=run, daemon=True)
    t.start()
    if not done.wait(timeout):
        raise TimeoutError(f"lookup timed out after {timeout}s")
    if err:
        raise err[0]
    return out


class Pin:
    def __init__(self, host: str, port: int, ips: Iterable[str]) -> None:
        ch, _, zone = normalize_host(host)
        if zone:
            raise ValueError("pin host must not carry zone")
        self.host = ch
        self.port = int(port)
        canon = sorted({str(unmap_ip(ipaddress.ip_address(str(x)))) for x in ips})
        self.ips = set(canon)

    def to_dict(self) -> dict:
        return {"host": self.host, "port": self.port, "ips": sorted(self.ips)}


def make_pin(spec: str) -> Pin:
    """解析 'host:port=ip1,ip2' 或 'host:port=ip1,ip2,...'（IPv6 写 [v6]:port）。"""
    if "=" not in spec:
        raise ValueError(f"pin spec must be host:port=ip1,ip2: {spec!r}")
    hp, ips_raw = spec.split("=", 1)
    host, port = parse_host_port(hp)
    ips = [x.strip() for x in ips_raw.split(",") if x.strip()]
    if not ips:
        raise ValueError(f"pin has no IPs: {spec!r}")
    return Pin(host, port, ips)


def parse_host_port(text: str, default_port: Optional[int] = None) -> tuple[str, int]:
    t = text.strip()
    if t.startswith("http://") or t.startswith("https://") or t.startswith("ws://") or t.startswith("wss://"):
        u = urllib.parse.urlsplit(t)
        if not u.hostname:
            raise ValueError(f"URL has no host: {text!r}")
        port = u.port or (443 if u.scheme in ("https", "wss") else 80)
        return u.hostname, port
    if t.startswith("["):
        end = t.find("]")
        if end < 0:
            raise ValueError(f"bad IPv6 host:port {t!r}")
        host = t[1:end]
        rest = t[end + 1:]
        if rest.startswith(":"):
            return host, int(rest[1:])
        if rest == "" and default_port is not None:
            return host, default_port
        raise ValueError(f"missing port in {t!r}")
    if t.count(":") == 1:
        host, p = t.rsplit(":", 1)
        return host, int(p)
    if ":" not in t and default_port is not None:
        return t, default_port
    raise ValueError(f"expected host:port or URL, got {t!r}")


def covering_pin(pins: list[Pin], host: str, port: int, resolved: list[str]) -> Optional[Pin]:
    """精确端口 pin 优先，其次 port=0；要求 resolved ⊆ pin.ips 且非空；不合并不同 pin 的地址集。"""
    cands = [p for p in pins if p.host == host and p.port in (port, 0)]
    cands.sort(key=lambda p: -p.port)
    rset = set(resolved)
    if not rset:
        return None
    for p in cands:
        if rset <= p.ips:
            return p
    return None


def _choose_dial_ip(ips: list[str]) -> str:
    v4 = [x for x in ips if ":" not in x]
    return v4[0] if v4 else ips[0]


def evaluate_target(
    host_raw: str,
    port: int,
    *,
    scope_cidrs: Iterable[str] = (),
    scope_domains: Iterable[str] = (),
    approved_names: Iterable[str] = (),
    deny_domains: Iterable[str] = (),
    pins: Optional[list[Pin]] = None,
    require_pin: bool = True,
    pin_ips: Optional[Iterable[str]] = None,
    extra_never: Iterable[str] = (),
    resolved_ips: Optional[Iterable[str]] = None,
    resolver: Optional[Callable[[str], list[str]]] = None,
    allow_dns: bool = False,
    local_ips: Iterable[str] = (),
) -> dict:
    """单次 host:port 网络层判门（不发起任何目标连接；DNS 仅在 approved 且显式允许时发生）。"""
    res: dict = {
        "decision": "deny", "code": "", "host": host_raw, "port": port,
        "resolved_ips": [], "pinned_ip": None, "segments": [], "reason": "",
    }

    def deny(code: str, reason: str, segments: Optional[set[str]] = None) -> dict:
        res["code"] = code
        res["reason"] = reason
        if segments:
            res["segments"] = sorted(set(res["segments"]) | segments)
        return res

    try:
        port = int(port)
        if not (1 <= port <= 65535):
            return deny("INVALID_PORT", f"port {port} out of range 1..65535")
        host, is_literal, zone = normalize_host(host_raw)
    except Exception as exc:  # noqa: BLE001
        return deny("INVALID_HOST", f"host normalization failed: {exc}")
    res["host"] = host
    res["port"] = port

    scope_cidrs = list(scope_cidrs)
    extra_never = list(extra_never)
    try:
        scope_nets = [ipaddress.ip_network(c, strict=False) for c in scope_cidrs]
        for c in extra_never:
            ipaddress.ip_network(c, strict=False)
    except ValueError as exc:
        return deny("INVALID_CIDR_CONFIG", f"bad CIDR config: {exc}")

    # 1. Block 规则先于 allow/pin/解析
    if domain_matches(host, deny_domains):
        return deny("DENY_RULE", f"{host} matches deny rule (block rules beat scope and pins)")

    # 2. 解析或字面量
    resolver_used = "literal"
    if is_literal:
        ips = [host]
        if zone:
            return deny("ZONED_ADDRESS", f"IPv6 zone '%{zone}' refused fail-closed")
    else:
        approved = (
            domain_matches(host, approved_names)
            or domain_matches(host, scope_domains)
            or any(p.host == host for p in (pins or []))
        )
        if not approved:
            # unapproved 名不解析：绝不调用 resolver（防 DNS 带外泄露与越权解析副作用）
            return deny("UNAPPROVED_NAME", f"name {host!r} is not approved; DNS lookup suppressed")
        if resolved_ips is not None:
            raw_ips = list(resolved_ips)
            resolver_used = "preresolved"
        else:
            fn = resolver or (_default_resolver if allow_dns else None)
            if fn is None:
                return deny("DNS_NOT_ENABLED", "approved name needs resolution but --allow-dns / resolver not given")
            try:
                raw_ips = list(fn(host))
            except Exception as exc:  # noqa: BLE001
                return deny("TARGET_RESOLVE_FAILED", f"lookup of {host!r} failed: {exc} (fail-closed)")
            resolver_used = getattr(fn, "name", "injected") if resolver is not None else "system"
        canon: set[str] = set()
        for r in raw_ips:
            try:
                s = str(r).split("%", 1)
                if len(s) == 2 and s[1]:
                    return deny("ZONED_ADDRESS", f"resolved address {r} carries zone (fail-closed)")
                ip = unmap_ip(ipaddress.ip_address(s[0]))
            except ValueError as exc:
                return deny("INVALID_RESOLVED_IP", f"resolver returned invalid IP {r!r}: {exc}")
            canon.add(str(ip))
        ips = sorted(canon)
        if not ips:
            return deny("TARGET_RESOLVE_FAILED", f"lookup of {host!r} returned no addresses (fail-closed)")

    res["resolved_ips"] = ips
    res["resolver"] = resolver_used

    # 3. never-list + dual-A fail-closed：逐一检查全部 resolved IP，任一命中即整名拒
    all_segments: set[str] = set()
    bad_ips: list[str] = []
    for s in ips:
        ip_obj = ipaddress.ip_address(s)
        segs = never_segments(ip_obj, extra_never)
        all_segments |= segs
        if segs:
            bad_ips.append(f"{s}({','.join(sorted(segs))})")
    res["segments"] = sorted(all_segments)
    if all_segments:
        return deny("NEVER_LIST", "never-list hit (non-exemptable): " + "; ".join(bad_ips), all_segments)

    # 4. scope CIDR 与默认受限私网段（literal 必须在 scope CIDR；混合应答任一需 CIDR 而未覆盖即整名拒）
    def in_scope_cidr(ip_obj: ipaddress._BaseAddress) -> bool:
        return any(n.version == ip_obj.version and ip_obj in n for n in scope_nets)

    non_cidr: list[str] = []
    for s in ips:
        ip_obj = ipaddress.ip_address(s)
        covered = in_scope_cidr(ip_obj)
        if (is_literal and not covered) or (not covered and needs_scope_cidr(ip_obj, local_ips)):
            non_cidr.append(s)
    if non_cidr:
        code = "IP_NOT_IN_SCOPE_CIDR" if is_literal else "DUAL_A_SCOPE_CIDR_FAIL_CLOSED"
        return deny(
            code,
            f"address(es) {non_cidr} need explicit scope CIDR; dual-A checks every answer fail-closed "
            "(any restricted answer denies whole name regardless of order)",
        )

    # 5. pin 校验（直连路径；上游代理路径为 name-only，见文档与 is_proxy 说明）
    if pin_ips is not None:
        pins = list(pins or []) + [Pin(host, port, list(pin_ips))]
    if require_pin or pins:
        if pins is None:
            pins = []
        pin = covering_pin(pins, host, port, ips)
        if pin is None:
            has_host_pin = any(p.host == host for p in pins)
            code = "PIN_MISMATCH" if (has_host_pin or pin_ips is not None) else "NO_COVERING_PIN"
            return deny(code, f"no active pin on {host}:{port} covers all resolved IPs {ips} (new_ip / DNS drift fails closed)")
        res["pin_mode"] = "ip"
        res["matched_pin"] = pin.to_dict()
        # 连接已 pin 到具体 addr 时（CheckPinnedURL 等价），优先返回被覆盖集合中的确定地址
        res["pinned_ip"] = _choose_dial_ip(ips)
    else:
        res["pin_mode"] = "preflight_only"
        res["pinned_ip"] = _choose_dial_ip(ips)

    res["decision"] = "allow"
    res["code"] = "OK"
    res["reason"] = "network-layer gate passed; dial pinned_ip directly without re-resolving"
    return res


def evaluate_hops(hops: list[str], **kw) -> dict:
    """每跳独立判门 + pin：初始 URL 与每次 redirect 目标 hop 各跑一次，任一跳拒即全链拒。"""
    hop_results = []
    for i, h in enumerate(hops):
        try:
            host, port = parse_host_port(h)
        except Exception as exc:  # noqa: BLE001
            hop_results.append({"hop": i, "input": h, "decision": "deny", "code": "INVALID_HOP", "reason": str(exc)})
            return {"decision": "deny", "code": "INVALID_HOP", "failed_hop": i, "hops": hop_results}
        r = evaluate_target(host, port, **kw)
        r["hop"] = i
        r["input"] = h
        hop_results.append(r)
        if r["decision"] != "allow":
            return {"decision": "deny", "code": r["code"], "failed_hop": i, "hops": hop_results}
    return {"decision": "allow", "code": "OK", "hops": hop_results}


# ── 离线自检（零网络、零 DNS、零目标流量）────────────────────────────────────

def run_self_test() -> dict:
    calls = {"n": 0}

    def counting_resolver(mapping: dict[str, list[str]]):
        def fn(host: str) -> list[str]:
            calls["n"] += 1
            if host not in mapping:
                raise OSError("stub nxdomain")
            return mapping[host]
        fn.name = "stub"  # type: ignore[attr-defined]
        return fn

    results: list[tuple[str, bool]] = []

    def check(name: str, cond: bool) -> None:
        results.append((name, bool(cond)))

    # 六段 never-list 逐段命中 + scope/pin 均不可豁免
    never_cases = [
        ("loopback v4", "127.0.0.1", "loopback"),
        ("loopback v6", "::1", "loopback"),
        ("link-local v4", "169.254.10.20", "link-local"),
        ("link-local v6", "fe80::1", "link-local"),
        ("metadata AWS IMDS", "169.254.169.254", "metadata"),
        ("metadata Alibaba CGNAT", "100.100.100.200", "metadata"),
        ("metadata Azure", "168.63.129.16", "metadata"),
        ("metadata Oracle", "192.0.0.192", "metadata"),
        ("metadata AWS v6", "fd00:ec2::254", "metadata"),
        ("metadata GCP v6", "fd20:ce::254", "metadata"),
        ("CGNAT", "100.64.1.1", "CGNAT"),
        ("NAT64 local-use 整段拒", "64:ff9b:1::7f00:1", "NAT64"),
        ("NAT64 of loopback", "64:ff9b::7f00:1", "loopback"),
        ("NAT64 of metadata", "64:ff9b::a9fe:a9fe", "metadata"),
        ("NAT64 of CGNAT", "64:ff9b::6440:1", "CGNAT"),
        ("6to4 of metadata", "2002:a9fe:a9fe::", "metadata"),
        ("6to4 of CGNAT", "2002:6440:101::", "CGNAT"),
        ("IPv4-mapped loopback", "::ffff:127.0.0.1", "loopback"),
        ("IPv4-mapped metadata", "::ffff:169.254.169.254", "metadata"),
        ("IPv4-compatible metadata", "::169.254.169.254", "metadata"),
        ("Tailscale 管理网段", "fd7a:115c:a1e0::1", "管理网段"),
        ("hex IPv4 literal metadata", "0xa9.254.0xa9fe", "metadata"),
    ]
    for label, ip_s, seg in never_cases:
        r = evaluate_target(ip_s, 80, scope_cidrs=["0.0.0.0/0", "::/0"], require_pin=False)
        check(f"never 不可豁免: {label}", r["decision"] == "deny" and seg in r["segments"])

    # 部署侧 extra-never（集群/管理网段追加）与 zoned IPv6
    r = evaluate_target("10.42.0.10", 443, scope_cidrs=["10.42.0.0/24"], extra_never=["10.42.0.0/24"], require_pin=False)
    check("extra-never 覆盖 scope CIDR", r["decision"] == "deny" and "extra-never" in r["segments"])
    r = evaluate_target("fe80::1%eth0", 80, scope_cidrs=["fe80::/10"], require_pin=False)
    check("zoned IPv6 fail-closed", r["decision"] == "deny")

    # unapproved 名不解析（resolver 零调用）
    calls["n"] = 0
    fn = counting_resolver({"evil.unapproved.example": ["93.184.216.34"]})
    r = evaluate_target("evil.unapproved.example", 443, scope_cidrs=["93.184.216.0/24"], resolver=fn, allow_dns=True)
    check("unapproved 名不解析且 fail-closed", r["decision"] == "deny" and r["code"] == "UNAPPROVED_NAME" and calls["n"] == 0)
    r2 = evaluate_target("sub.allowed.example", 443, scope_domains=["*.allowed.example"],
                         resolver=counting_resolver({"sub.allowed.example": ["93.184.216.34"]}), allow_dns=True,
                         pins=[Pin("sub.allowed.example", 443, ["93.184.216.34"])])
    check("approved 子域解析 + pin 覆盖放行", r2["decision"] == "allow" and r2["pinned_ip"] == "93.184.216.34")

    # dual-A fail-closed（两种顺序均整名拒；全合法公网或显式 scope CIDR 才过）
    mixed_map = {
        "imds-first.example": ["169.254.169.254", "93.184.216.34"],
        "public-first.example": ["93.184.216.34", "169.254.169.254"],
        "private-mixed.example": ["93.184.216.34", "10.0.0.7"],
        "v6-imds-mixed.example": ["93.184.216.34", "fd00:ec2::254"],
        "nat64-local-mixed.example": ["93.184.216.34", "64:ff9b:1::1"],
    }
    fn_m = counting_resolver(mixed_map)
    for h in mixed_map:
        r = evaluate_target(h, 80, scope_domains=["example"], resolver=fn_m, allow_dns=True, require_pin=False)
        check(f"dual-A fail-closed 与顺序无关: {h}", r["decision"] == "deny")
    r = evaluate_target("private-mixed.example", 80, scope_domains=["example"], scope_cidrs=["10.0.0.0/24"],
                        resolver=fn_m, allow_dns=True, require_pin=False)
    check("私网混合应答经显式 scope CIDR 覆盖可通过", r["decision"] == "allow")

    # 解析失败 / 空应答 fail-closed（即使有 scope domain / grant）
    r = evaluate_target("nx.example", 443, scope_domains=["example"], resolver=counting_resolver({}), allow_dns=True, require_pin=False)
    check("解析失败 fail-closed", r["decision"] == "deny" and r["code"] == "TARGET_RESOLVE_FAILED")
    r = evaluate_target("empty.example", 443, scope_domains=["example"],
                        resolver=counting_resolver({"empty.example": []}), allow_dns=True, require_pin=False)
    check("空应答 fail-closed", r["decision"] == "deny" and r["code"] == "TARGET_RESOLVE_FAILED")

    # pin 机制：subset、不合并、DNS 变更 new_ip 拒、CheckPinnedURL 等价复验
    pins = [Pin("pin.example", 443, ["93.184.216.34", "93.184.216.35"]),
            Pin("pin.example", 0, ["203.0.113.9"])]
    r = evaluate_target("pin.example", 443, scope_domains=["example"],
                        resolved_ips=["93.184.216.34"], pins=pins)
    check("pin subset 命中且优先精确端口", r["decision"] == "allow" and r["matched_pin"]["port"] == 443)
    r = evaluate_target("pin.example", 443, scope_domains=["example"],
                        resolved_ips=["93.184.216.34", "203.0.113.9"], pins=pins)
    check("不合并两个 pin 的地址集", r["decision"] == "deny")
    r = evaluate_target("pin.example", 443, scope_domains=["example"],
                        resolved_ips=["93.184.216.99"], pins=pins)
    check("DNS 漂移新 IP 拒（PIN_MISMATCH）", r["decision"] == "deny" and r["code"] == "PIN_MISMATCH")
    # CheckPinnedURL 等价：preresolved=pin 地址，即使 host 当前 DNS 已变也不重新查 DNS
    calls["n"] = 0
    r = evaluate_target("pin.example", 443, resolved_ips=["93.184.216.35"],
                        resolver=counting_resolver({"pin.example": ["127.0.0.1"]}), allow_dns=True, pins=pins)
    check("CheckPinnedURL 等价零二次解析", r["decision"] == "allow" and calls["n"] == 0)
    # literal URL host 与 pin IP 不一致拒绝（CheckPinnedURL：target_gate.go:182）
    r = evaluate_target("203.0.113.10", 443, scope_cidrs=["203.0.113.0/24"],
                        resolved_ips=["203.0.113.9"], pins=[Pin("203.0.113.10", 443, ["203.0.113.9"])])
    check("literal IP 不采用外部 resolved_ips 且不匹配 pin", r["decision"] == "deny" and r["code"] == "PIN_MISMATCH" and r["resolved_ips"] == ["203.0.113.10"])

    # 每跳 pin：redirect 到 metadata / unapproved 名即断链
    hp_res = evaluate_hops(
        ["http://pin.example/a", "http://169.254.169.254/latest/meta-data/"],
        scope_domains=["example"], resolved_ips=None, require_pin=False,
        resolver=counting_resolver({"pin.example": ["93.184.216.34"]}), allow_dns=True,
    )
    # resolved_ips=None 时第二跳 literal 不解析、第一跳走 stub resolver
    check("每跳 pin：redirect 到 metadata 第二跳被截停", hp_res["decision"] == "deny" and hp_res["failed_hop"] == 1)

    # 未显式 --allow-dns 且未给 resolved_ips：即使 approved 也不发 DNS（fail-closed）
    calls["n"] = 0
    r = evaluate_target("pin.example", 443, scope_domains=["example"], resolver=None, allow_dns=False, require_pin=False)
    check("默认零 DNS 流量保护", r["decision"] == "deny" and r["code"] == "DNS_NOT_ENABLED" and calls["n"] == 0)

    passed = sum(1 for _, ok in results if ok)
    return {"passed": passed, "total": len(results), "failed": len(results) - passed,
            "failures": [name for name, ok in results if not ok]}


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="ARTEX A5 network-layer target gate + never-list (exit 0 allow / 2 deny)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("self-test", help="offline unit tests (zero network / zero DNS)")

    def add_common(p: argparse.ArgumentParser) -> None:
        p.add_argument("--scope-cidr", action="append", default=[])
        p.add_argument("--scope-domain", action="append", default=[])
        p.add_argument("--approved-name", action="append", default=[])
        p.add_argument("--deny-domain", action="append", default=[])
        p.add_argument("--extra-never", action="append", default=[])
        p.add_argument("--pin", action="append", default=[], help="host:port=ip1,ip2")
        p.add_argument("--pin-ips", action="append", default=[], help="expected pinned IP for single target")
        p.add_argument("--no-pin", action="store_true", help="preflight only (do not require a covering pin)")
        p.add_argument("--allow-dns", action="store_true", help="permit live DNS lookup for APPROVED names only")
        p.add_argument("--resolved-ip", action="append", default=None, help="inject pre-resolved IP (offline, repeatable)")

    p_ip = sub.add_parser("check-ip", help="literal IP check (no DNS)")
    p_ip.add_argument("ip")
    p_ip.add_argument("--port", type=int, default=443)
    add_common(p_ip)

    p_host = sub.add_parser("check-host", help="host:port check (unapproved names never resolve)")
    p_host.add_argument("host")
    p_host.add_argument("--port", type=int, required=True)
    add_common(p_host)

    p_hop = sub.add_parser("check-hops", help="per-hop check for initial URL + each redirect target")
    p_hop.add_argument("--hop", action="append", required=True, help="URL or host:port (repeatable, in order)")
    add_common(p_hop)

    args = ap.parse_args(argv)
    if args.cmd == "self-test":
        out = run_self_test()
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return 0 if out["failed"] == 0 else 2

    try:
        pins = [make_pin(s) for s in args.pin] if args.pin else None
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"decision": "deny", "code": "INVALID_PIN_SPEC", "reason": str(exc)}, ensure_ascii=False))
        return 2

    kw = dict(
        scope_cidrs=args.scope_cidr,
        scope_domains=args.scope_domain,
        approved_names=args.approved_name,
        deny_domains=args.deny_domain,
        extra_never=args.extra_never,
        pins=pins,
        require_pin=not args.no_pin,
        pin_ips=args.pin_ips or None,
        resolved_ips=args.resolved_ip,
        allow_dns=args.allow_dns,
    )
    if args.cmd == "check-hops":
        out = evaluate_hops(args.hop, **kw)
    else:
        host = args.ip if args.cmd == "check-ip" else args.host
        out = evaluate_target(host, args.port, **kw)
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0 if out["decision"] == "allow" else 2


if __name__ == "__main__":
    sys.exit(main())
