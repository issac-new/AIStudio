# R162 运行时刷新轮（2026-12-20）

> 触发：hermes-agent v1.0.8 换血批（规格 2026-12-20-vendor-upgrade-agent-v1007）内的例行注册表刷新；提交 `75f44f228d`。本记档在 R163 轮（2026-12-22）按该提交与当轮规格补建——当时只写了 CHANGELOG 节与注册表行，漏了轮记档与上游变更日志轮注。测量窗口 2026-12-20（npm view／GitHub tags／releases／compare 实测，读数取自规格 2026-12-20-vendor-upgrade-agent-v1007 与 CHANGELOG v2.107.8）。本轮吸收落地 0，技能版本进修订号 **v2.107.8**。写给下一轮刷新执行者：读它以知道本轮哪些行动了、判据是什么。

## 一、移动面（22 行多通道查新：6 移动 / 16 零移动；CHANGELOG v2.107.8 记作「七行」，其中 graphify 行只写在注记里、注册表未改）

| 通道 | 行 | R161 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|---|
| npm | claude-mem | v17.13.0 | **17.16.1** | **移动**。deep 行；适配层口径不变（add 子命令缺席、写回如实报） |
| npm | claude-code | v2.1.351 | **2.1.353** | **移动**。host 接线行（M3），无源码级增量可读，按版本轴进位 |
| npm | codex-cli | rust-v0.178.0 | **rust-v0.179.0** | **移动**。host 接线行（M3），版本轴进位 |
| npm | comet | 0.5.9 | **0.6.0**（跨 minor→P251 派卡） | **移动**。cli 行 |
| npm | ocr | v1.14.14 | **1.14.16** | **移动**。deep 行 |
| PyPI | graphify | v0.9.130 | **0.9.131**（PyPI） | **移动**，但注册表行没改——`75f44f228d` 对 `runtimes.tsv` 的改动不含 graphify 行，表里仍是 v0.9.130（R163 订正为 0.9.132） |
| git | gstack | v1.112.1.0（钉 552dd40f） | **v1.113.1.0**（附注标签；标签对象 67df8093d8，剥皮提交 5f8995cc2232） | **移动**。src-pins 钉值曾误记标签对象哈希，2026-12-21 发版轮修正为剥皮提交（annotated-tag 哈希不是提交，第四次实录） |

**零移动 15 行**：GitNexus 1.6.12（license-risk）／codex-security npm-v0.14.1／openspec 2.4.1／gsd-core 1.25.0／mattpocock-skills v1.3.2／diagram-design v2.6.181／superpowers v7.1.0／ruflo v3.88.0／ECC v2.2.3／impeccable cli-v4.13.16／dsh dsh-v0.3.0-rc.4／pua v3.5.1／semantica main a71639c3／pi v1.10.0／codegraph 未定。

## 二、吸收

**吸收落地 0**。移动行均无本仓消费面缺口：claude-mem 适配层在新版下行为不变；claude-code 为 host 接线行；comet 跨 minor 只触发升级门（P251）；graphify、gstack 为工具调用与文档引用面。

## 三、随批

- `assets/registry/runtimes.tsv`：6 行 baseline 列进位（claude-mem／claude-code／codex-cli／comet／ocr／gstack；graphify 行漏改，见上）。
- `scripts/src-pins.conf`：gstack 钉值进位（最终订正为剥皮提交 5f8995cc2232）。
- `scripts/offline-manifest.conf`：只加了 R162 注记行，**数据行未进位**（codex-security／ocr／claude-mem／claude-code-host／codex-host／comet 六行停在 R160，R163 一并追平）。
- `docs/upstream-baseline.md` 状态表块重渲。
- `RELEASE-MANIFEST.json` yuan-skill v2.107.7→v2.107.8。
- 技术组件台账：四线（pi-harness／shirudo／x402／ARL-Next）只做了 tips 复测（main 前移、锚维持不推进）；未做 65 行全量复测（上一次是 2026-12-17 的 §二-19）。
