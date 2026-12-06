#!/usr/bin/env python3
# 证据可用性门参考实现（quality-gate 模板，exit 0/1/2 三态契约）。
# 来源：addyosmani/agent-skills MIT，skills/constraint-driven-development/scripts/quality-gate.mjs:1-45
# （PR #694），按增量报告 §四.A2 四道拒收提炼适配 Python。落地卡：<card-id>（2026-11-14）。
# 契约：exit 0=报告可用且仅含低于阈值的发现；1=报告可用且存在阻断发现；2=报告不可用或调用错误。
# 用法：quality-gate-template.py <semgrep|axe|scanner> <report.json>；阻断级别改 BLOCKING。
import json
import sys

BLOCKING = {"critical", "high", "error"}  # 阻断阈值，按门禁自定义
KNOWN_SEVS = {"critical", "high", "medium", "low", "error", "warning", "info"}


def unavailable(reason):  # 证据不可用/调用错误 → exit 2
    print(f"UNAVAILABLE: {reason}", file=sys.stderr)
    sys.exit(2)


def main(argv):
    if len(argv) != 3:  # 拒收①调用不合规：工具名与报告文件缺一不可
        unavailable(f"usage: {argv[0]} <tool> <report.json>")
    tool, path = argv[1], argv[2]
    if tool not in ("semgrep", "axe", "scanner"):  # 白名单外工具
        unavailable(f"unsupported tool: {tool}")
    try:
        report = json.load(open(path, encoding="utf-8"))
    except (OSError, ValueError) as exc:  # 拒收②报告读不出=截断/损坏
        unavailable(f"unreadable report: {exc}")

    if report.get("errors"):  # 拒收②扫描器自带 errors=不完整扫描
        unavailable("scanner reported errors (incomplete scan)")
    if not report.get("paths"):  # 拒收②零扫描路径≠干净
        unavailable("zero scanned paths (incomplete scan)")

    for finding in report.get("findings", []):
        src = str(finding.get("url") or finding.get("path") or "")
        if src and not src.startswith(("http://", "https://", "/")):
            unavailable(f"evidence from non-http page (error page?): {src}")  # 拒收③
        sev = str(finding.get("severity", "")).lower()
        if sev not in KNOWN_SEVS:
            unavailable(f"unknown severity: {sev!r}")  # 拒收④不可判
        if sev in BLOCKING:
            print(f"BLOCKED: {sev} {finding.get('check_id') or finding.get('id') or src}")
            sys.exit(1)  # 报告可用 + 阻断发现
    print("PASS: report available, no blocking findings")
    sys.exit(0)  # 报告可用 + 仅低于阈值发现


if __name__ == "__main__":
    main(sys.argv)
