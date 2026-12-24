#!/usr/bin/env python3
"""ontology-cq-regression.py — 兼容 shim（2026-11-22 收敛）

单一真源：~/.hermes/bin/ontology-cq-regression.py（ontology v1.6 / 16 问 / 含 --emit-oel）。

历史：本 profile 副本长期停留在 v1.4 的 15 问实现（缺 CQ16，缺 --emit-oel 参数，
退出码还把 PARTIAL 也算失败），与真源行为不一致。周 cron（ontology_cq_weekly.sh）
本来就直跑真源，本副本无任何调用方，却留着完整旧实现——同一课脚本两份实现分叉，
谁被调起就给出不同答案与不同退出码（本轮 cq-regression 排障即因两份并存多绕一圈）。
故收敛为 shim：路径仍可执行，执行内容恒等于真源。

用法与退出码同真源：
    ontology-cq-regression.py [--json] [--write-ledger] [--emit-oel] [--oel-jsonl PATH] [--days N]
    退出码: 0 = 无 GAP；1 = 存在 GAP。
"""
import os
import runpy
import sys

CANON = os.path.expanduser("~/.hermes/bin/ontology-cq-regression.py")

if not os.path.exists(CANON):
    sys.stderr.write(f"FATAL: 单一真源缺失: {CANON}\n")
    sys.exit(2)

sys.argv[0] = CANON
runpy.run_path(CANON, run_name="__main__")
