#!/bin/bash
# nightly-radar-wrapper 23:00 直跑版（2026-09-08 改造）
# 原为 agent 模式：外层 agent 仅透传一条命令，白烧 aim@cc-switch 计费。
# 改为 no_agent：本脚本 stdout 即投递消息，管道内部自证（含 zcode preflight 摘要）。
B=/Users/YOURNAME/hermes-docker-sandbox/workspace/YOURWORKBENCH
# NIGHT_DATE 锚（<card-id>）：统一入口内跑=入口当晚日期；独立跑=当天
TODAY=${NIGHT_DATE:-$(date +%F)}
# OpenCLI 浏览器渲染源保活（2026-12-05，gov-policy 依赖 Edge+扩展）：
# Edge 没跑则后台拉起（open -g 不抢焦点），轮询等扩展连上 daemon 再进采集
if ! pgrep -xq "Microsoft Edge"; then
  open -g -a "Microsoft Edge" || true
  OPENCLI_BIN="$(command -v opencli || true)"
  [ -z "$OPENCLI_BIN" ] && OPENCLI_BIN="$HOME/.hermes/tools/node-26.12.1-darwin-arm64/bin/opencli"
  for _i in 1 2 3 4 5 6 7 8; do
    sleep 2
    "$OPENCLI_BIN" doctor 2>/dev/null | grep -q '"extensionConnected":true' && break
  done
fi
cd "$B" || { echo "radar workbench missing: $B"; exit 1; }
exec .venv/bin/python scripts/nightly_radar.py --date "$TODAY" --refresh --supervise
