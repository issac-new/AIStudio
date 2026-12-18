# R161 运行时刷新轮（2026-12-17 夜）

> 触发：台账刷新批·二（用户 2026-12-17 夜令「更新台账清单到最新版」）内的例行注册表刷新；R160→R161 间隔不足一天（同日两轮——R160 在本日 00:09 采集窗，本轮在 23:05–23:20 夜查）。测量窗口 2026-12-17T23:05–23:20+08:00（gh api／npm view／PyPI json 逐项独立重试实测）。本轮吸收落地 0，技能版本进修订号 **v2.107.7**。写给下一轮刷新执行者：读它以知道本轮哪些行动了、判据是什么。

## 一、移动面（22 行多通道查新：5 移动 / 17 零移动）

| 通道 | 行 | R160 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|---|
| npm | claude-mem | v17.11.0 | **17.13.0**（v17.11.0…v17.13.0 compare 42 提交/274 文件） | **移动**。deep 行；适配层口径不变（add 子命令缺席、写回如实报），17.12/17.13 无触及本地适配面的变更 |
| npm | claude-code | v2.1.348 | **2.1.351** | **移动**。host 接线行（M3），无源码级增量可读，按版本轴进位 |
| npm | codex-security | npm-v0.13.0 | **npm-v0.14.1**（GitHub tag npm-v0.14.0/npm-v0.14.1 连发） | **移动**。cli 行，npm＋tag 双通道同版 |
| git | dsh | dsh-v0.3.0-rc.3 | **dsh-v0.3.0-rc.4**（tag 直指提交 22a53e17f6；4 提交/文件 300 封顶） | **移动**。rc 即发布通道（R160 rc.1→rc.3 同口径），随 tag 进位 |
| git | gstack | v1.112.0.0（钉 6bcda130） | **v1.112.1.0**（轻标签直指提交 552dd40f，12-17T00:57 发版；11 提交/105 文件；tip d1f628eba4） | **移动**。src-pins 钉值随轻标签进位（6bcda130→552dd40f）；本轮 23:05 实测 main 头 d1f628eba4 已在 tag 之上，不进位只记档 |

**零移动 17 行**：graphify 0.9.130（PyPI）／GitNexus 1.6.12（license-risk）／ocr 1.14.14／openspec 2.4.1／comet 0.5.9／gsd-core 1.25.0／impeccable cli-v4.13.16（npm view 实核持平；探针通道本轮对包名 `@/impeccable` 误报不可用，改 npm view 直核）／ruflo 3.88.0／ECC v2.2.3／pua v3.5.1／superpowers v7.1.0／semantica 停升行（main c7a1d513 前移但升级门维持停）／pi v1.10.0（main 752fc224 又 +484 提交，delta 另行）／codegraph 未定／materialized 两行（mattpocock-skills、diagram-design——本轮未实测，沿用 R160 读数并在下轮补）／claude-code-host／codex-host（=claude-code、codex-cli 两行同读数）。

## 二、吸收（deep/method 移动行过「本仓消费面有无缺口」两问）

**吸收落地 0**。claude-mem（deep）17.13.0 下适配层行为不变；claude-code／codex-security 为 host/cli 接线行按版本轴进位；dsh 为 source 接线行随 rc 通道进位（4 提交，无触及本仓接线面的变更）；gstack（method）为文档引用面。无等效印证、无记档待定新增。

## 三、随批

- `scripts/src-pins.conf`：gstack 钉值 6bcda130→552dd40f（轻标签直指提交，附注标签解引用口径本轮未触发）＋头注更新。
- `scripts/offline-manifest.conf`：R161 注记行（五行进位＋零移动清单）。
- `assets/registry/runtimes.tsv`：5 行 baseline 列进位（gstack 行 tip 记 d1f628eba4；dsh 行 tip 记 22a53e17f6）。
- `docs/upstream-baseline.md` 状态表块经 `registry-render.sh --write-upstream-baseline` 重渲；`registry-render.sh --check` 全绿。
- `RELEASE-MANIFEST.json` yuan-skill v2.107.6→v2.107.7（与 CHANGELOG 载体同批，release:check 对账）。
