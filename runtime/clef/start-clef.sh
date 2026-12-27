#!/bin/bash
# 启动本地 Clef SystemOne 决策服务
# 主力：clef-flash-4bit（9B，端口 8000）——Laya 退役后的默认判定端
# 备件：clef-4bit 27B（端口 8001）——CLEF_MODEL=27b 时启用，仅异步低频场景
# 注意：LM Studio 只当下载器，服务必须经 clef_mlx.py（决策头只有它认）
set -e
MODE="${CLEF_MODEL:-flash}"
# 机器相关的两处取值（模型库位置、运行时解释器）不写死在脚本里：先看环境变量，再看同目录不入库的
# 本机配置（缺省 .local.env，可用 CLEF_LOCAL_ENV 另指），两处都没有就明确报错。本机配置写两行：
#   CLEF_MODEL_BASE=<模型库目录>   CLEF_PYTHON=<解释器>
HERE="$(cd "$(dirname "$0")" && pwd)"
LOCAL_ENV="${CLEF_LOCAL_ENV:-$HERE/.local.env}"
# shellcheck disable=SC1090
[ -f "$LOCAL_ENV" ] && . "$LOCAL_ENV"
BASE="${CLEF_MODEL_BASE:-}"
PY="${CLEF_PYTHON:-}"
if [ -z "$BASE" ]; then
  echo "错误：没有配置模型库位置——设 CLEF_MODEL_BASE，或在 $LOCAL_ENV 里写 CLEF_MODEL_BASE（该文件不入库）" >&2
  exit 1
fi
# 挂载守卫（2026-11-05 nvme 去依赖批）：模型库为低频大件，常留在外置盘，缺席时明确报错
if [ ! -d "$BASE" ]; then
  echo "错误：模型库未挂载（$BASE）——请先挂载模型库所在卷，或改 CLEF_MODEL_BASE 指向本地副本" >&2
  exit 1
fi
if [ -z "$PY" ]; then
  echo "错误：没有配置运行时解释器——设 CLEF_PYTHON，或在 $LOCAL_ENV 里写 CLEF_PYTHON" >&2
  exit 1
fi

if [ "$MODE" = "27b" ]; then
  DIR="$BASE/clef-4bit"; PORT="${CLEF_PORT:-8001}"
else
  DIR="$BASE/clef-flash-4bit"; PORT="${CLEF_PORT:-8000}"
fi

if ls "$DIR"/downloading_*.part >/dev/null 2>&1; then
  echo "模型还在下载中：$DIR"; du -sh "$DIR"; exit 1
fi

exec "$PY" "$DIR/clef_mlx.py" serve --port "$PORT"
