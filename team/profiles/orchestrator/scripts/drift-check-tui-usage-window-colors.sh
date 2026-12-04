#!/bin/bash
# Drift watchdog: tui-usage-window-colors (status bar 5h/7d per-window coloring)
#
# 2026-11-21 RETIRED（loop 探针退役，根治 tui-drift 常驻 rc2）：
#   upstream TUI 大重构移除了 status bar 自定义段宿主——appLayout.tsx 已无
#   usageOk/fetchIpWeather/CcSegment 系统（全 ui-tui/src 零命中）；原生已有
#   usage_window UI（modelPicker 分区 / /usage / billingOverlay）。
#   旧 patch 已归档 ~/.hermes/patches/retired/tui-usage-window-colors.patch.bak-20261121，
#   INDEX 已记档。本脚本保留为静默 no-op，防止 loop 步骤与旧引用悬空。
#
# Exit codes: 0=retired/healthy（恒静默；--verbose 打印退役说明）
set -u

if [ "${1:-}" = "--verbose" ]; then
  echo "ℹ tui-usage-window-colors RETIRED 2026-11-21: upstream removed the custom status-bar segment host; native usage_window UI supersedes (see patches/retired/INDEX.md)."
fi
exit 0
