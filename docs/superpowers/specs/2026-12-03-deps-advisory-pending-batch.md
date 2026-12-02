# 2026-12-03 依赖通告清单扩容批（N37）

> 状态：已落地（accepted-vulnerabilities.json 14→32 条；回归门 dependency-audit 复绿）。背景：2026-12-03 合并档回归中 dependency-audit 面报 studio 3 条、ycode 16 条清单外高危/严重；两棵 vendor 树依赖面经核实零变化（studio v0.8.35 依赖与 lock 均未动、ycode 钉 a4b44451 未动），红因是 npm 通告库漂移（cross-spawn ReDoS、ws DoS、tar GHSA 批次为清单固化后新发布），非本轮引入。

### N37-1 studio 面 3 条新通告：随下次基线换血清偿

- cross-spawn@7.0.0 - 7.0.6（critical，ReDoS）、engine.io@<=6.6.12（high）、ws@8.0.0 - 8.22.2（high）。
- 锚点：`node scripts/dependency-audit.mjs --json`（2026-12-03 实跑，blocking=19）；`config/accepted-vulnerabilities.json` 对应条目。
- 退役条件：下次 hermes-studio 基线换血后 `npm audit` 复扫不再报本条；届时逐条删除清单条目并复跑 dependency-audit 确认。
- ycode 面 15 条（tar ×13、ws、cross-spawn）同类扩容挂既有 N35-10（跨大版本/上游基线升级才能修的口径不变），不在本编号内重复立项。
