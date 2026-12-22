#!/bin/bash
# Hermes Studio 后端服务启动脚本
# 用途：包装 upstream 的 server 启动，设置正确的 tsconfig 路径避免 TS 编译错误
# 用法：bash scripts/serve-server.sh [--port PORT]
#
# 环境变量：
#   PORT - 监听端口（默认 8647）
#
# TS_NODE_FILES=1：让 ts-node 走完整项目编译（而非默认按需 require）。默认模式下
# @types/node 丢失（TS2591）、custom/server 内同目录的 .d.ts 模块声明（如
# proper-lockfile.d.ts）不拾取（TS7016）；v0.7.22 起 custom/server 新增
# loop/store/local-store.ts 首次把该缺项暴露为启动失败。

PORT="${PORT:-8647}"

while [[ "$#" -gt 0 ]]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    *) echo "未知参数: $1"; exit 1 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# 上游根解析序与 serve-server.mjs / build.mjs 一致：显式 env ＞ 仓内 vendor ＞ 旧兄弟 upstream。
# 单仓检出没有 ../upstream，旧写法在此必坏（2026-10-28 对齐）。
# 第三段只在检出缺 vendor 时可达：兄弟目录也不在就报错退出——原先 cd 失败后变量为空，
# node 会在错误的目录里启动（2026-12-23 复盘批变更 6）。
if [ -n "${OVERLAY_UPSTREAM_ROOT:-}" ]; then
  UPSTREAM_DIR="$OVERLAY_UPSTREAM_ROOT/hermes-studio"
elif [ -d "$REPO_ROOT/vendor/hermes-studio" ]; then
  UPSTREAM_DIR="$REPO_ROOT/vendor/hermes-studio"
elif [ -d "$REPO_ROOT/../upstream/hermes-studio" ]; then
  UPSTREAM_DIR="$REPO_ROOT/../upstream/hermes-studio"
else
  echo "[serve-server] 找不到上游树：$REPO_ROOT/vendor/hermes-studio 与旧兄弟目录 $REPO_ROOT/../upstream/hermes-studio 都不存在" >&2
  exit 1
fi

export TS_NODE_PROJECT=packages/server/tsconfig.json
export TS_NODE_FILES=1
export PORT="$PORT"

echo "[serve-server] PORT=$PORT"
echo "[serve-server] TS_NODE_PROJECT=$TS_NODE_PROJECT"
echo "[serve-server] TS_NODE_FILES=$TS_NODE_FILES"
echo "[serve-server] starting: node -r ts-node/register $UPSTREAM_DIR/packages/server/src/index.ts"

# 子进程 cwd=upstream 树；上游模块解析以模块位置为锚，须显式下发根目录（2026-10-28 K17）
export OVERLAY_UPSTREAM_ROOT="${OVERLAY_UPSTREAM_ROOT:-$(cd "$UPSTREAM_DIR/.." && pwd)}"
cd "$UPSTREAM_DIR" && exec node -r ts-node/register packages/server/src/index.ts
