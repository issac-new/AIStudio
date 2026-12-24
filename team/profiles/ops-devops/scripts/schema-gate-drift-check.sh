#!/usr/bin/env bash
# shim（2026-11-21, 卡 <card-id>）：正典在 profiles/_shared/ops/（git 版本化），
# 本路径是 loop 调用入口，保持 exec 透传参数与退出码，禁止在本文件里写逻辑。
exec bash /Users/YOURNAME/.hermes/profiles/_shared/ops/schema-gate-drift-check.sh "$@"
