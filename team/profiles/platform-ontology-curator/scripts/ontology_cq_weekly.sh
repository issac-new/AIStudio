#!/usr/bin/env bash
# Cron shim (platform-ontology-curator profile): weekly ontology CQ regression.
# Runs collector cadence + emits OEL candidate rows for GAP/PARTIAL (G8 closed loop).
# Canonical script = ~/.hermes/bin/ontology-cq-regression.py (single source of truth);
# 安装里没有这份主份时（公开包不带 ~/.hermes/bin）回落到本目录的同名副本。
CANON="$HOME/.hermes/bin/ontology-cq-regression.py"
if [ ! -f "$CANON" ]; then
  CANON="$(cd "$(dirname "$0")" && pwd)/ontology-cq-regression.py"
fi
exec python3 "$CANON" --emit-oel "$@"
