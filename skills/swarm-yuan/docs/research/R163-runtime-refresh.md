# R163 运行时刷新轮（2026-12-22）

> 触发：台账全量刷新批（规格 2026-12-22-tech-ledger-refresh-studio-v0848，用户令「更新台账中的所有清单组件及运行时、skill、上游调研物等到最新版」）内的例行注册表刷新；R162 读数两天后。测量窗口 2026-12-22T23:30–23:55+08:00（正门探针 `upstream-probe.sh --json`＋逐行 npm view／npm registry 时间戳／PyPI json／`git ls-remote`／GitHub compare 实测）。本轮吸收落地 0，技能版本进修订号 **v2.107.10**。写给下一轮刷新执行者：读它以知道本轮哪些行动了、判据是什么。

## 一、移动面（22 行多通道查新：9 移动 / 13 零移动）

| 通道 | 行 | R162 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|---|
| npm | claude-mem | v17.16.1 | **17.18.1**（npm 12-21T22:43Z；v17.16.1…v17.18.1 compare 82 提交/255 文件） | **移动**。deep 行；窗内 17.17.0／17.18.0／17.18.1 三版，主题＝记忆采集可靠性（doctor 区分「主动停用采集」与「观察器登录被拒」、启动跳过冗余探测、鉴权拒绝走冷却）。适配层口径不变（add 子命令缺席、写回如实报） |
| npm | ocr | v1.14.16 | **1.15.0**（npm 12-22T12:31Z；v1.14.16…v1.15.0 compare 11 提交/133 文件） | **移动**。deep 行；跨 minor（1.14→1.15），只做 scan 子进程调用，调用面不变 |
| npm | openspec | v2.4.1 | **2.4.2**（npm 12-21T18:38Z；compare 7 提交/21 文件） | **移动**。cli 行 |
| npm | codex-security | npm-v0.14.1 | **npm-v0.15.1**（npm 12-21T19:15Z；GitHub tag npm-v0.15.0／npm-v0.15.1 双通道同版） | **移动**。cli 行 |
| npm | ruflo | v3.88.0 | **3.88.1**（npm 12-22T07:41Z；compare 1 提交/19 文件） | **移动**。method 行 |
| npm | impeccable | cli-v4.13.16 | **4.13.20**（npm 12-21T13:16Z；窗内 4.13.17–4.13.20 四版，npm dist-tags latest=beta=4.13.20） | **移动**。method 行；基线串保留 cli-v 前缀写法（表里记 cli-v4.13.20） |
| git | pi | v1.10.0 | **v1.11.0**（2026-12-21T22:24Z 发布，正式版；v1.10.0…v1.11.0 compare 3,329 提交，files 封顶 300；tag 直指提交 968e93846b） | **移动**。source 接线行（M0）；**跨 minor 且大增量**——delta 调研见规格 2026-12-22-tech-ledger-refresh-studio-v0848「差量吸收裁决」。窗内要点：models.json 可声明分类器与图像模型、Radius 按账户推荐默认模型并显示计费、`@` 文件补全插入纯路径、长对话与长提示渲染提速、Markdown 文件链接可点 |
| npm | claude-code | v2.1.353 | **2.1.355**（npm 12-22T05:44Z；窗内 2.1.354／2.1.355） | **移动**。host 接线行（M3），无源码级增量可读，按版本轴进位 |
| PyPI | graphify | v0.9.130 | **0.9.132**（PyPI；R162 注记写了 0.9.131 但注册表行没改，本轮追平） | **移动**。deep 行 |

**零移动 13 行**：GitNexus npm 1.6.12（license-risk）／comet 0.6.0／gsd-core v1.25.0／mattpocock-skills v1.3.2／diagram-design v2.6.181／superpowers v7.1.0／gstack v1.113.1.0（剥皮提交仍是 5f8995cc2232，钉值不动）／ECC v2.2.3／dsh dsh-v0.3.0-rc.4（tip 22a53e17f6）／pua v3.5.1／semantica main a71639c3／codegraph 未定（上游 releases/latest 已到 v1.6.7，2026-11-30；watch 行只记读数）／codex-cli rust-v0.179.0。

探针读数里的「漂移 13 行」含 4 行字符串假漂移（GitNexus、gsd-core、codex-cli、codex-security 的基线串带通道前缀；gstack、dsh 基线串带 tip 后缀），逐行 npm view／ls-remote 复核后按上表计。

## 二、吸收

**吸收落地 0**。deep 行 claude-mem、ocr、graphify 在新版下调用面不变；claude-code 为 host 接线行；openspec、codex-security 为 cli 接线行；ruflo、impeccable 为文档引用面。pi 跨 minor 的源码级 delta 调研在本批规格里单独出裁决。

## 三、随批

- `assets/registry/runtimes.tsv`：9 行 baseline 列进位（pi 行加记 tip 968e93846b）。
- `scripts/offline-manifest.conf`：8 行数据行进位——本轮 6 行（claude-mem／ocr／openspec／codex-security／graphify／claude-code-host）＋追平 R161、R162 两轮漏改的 2 行（codex-host rust-v0.179.0、comet 0.6.0）；另加 R163 注记行。此前数据行停在 R160，只有全量档 `yuan-sweep` 的对账测试会报，合并档与准出链都不跑它。
- `docs/upstream-baseline.md` 状态表块经 `registry-render.sh --write-upstream-baseline` 重渲；`assets/facts.generated.conf` 重生成；`registry-render.sh --check` 全绿。
- `docs/research/R162-runtime-refresh.md` 补建（R162 轮漏建）；`docs/research/upstream-changelog.md` 补 R161、R162 两条轮注并追加 R163。
- `README.md` 版本徽章 v2.107.6→v2.107.10（此前三版漏改）。
- `RELEASE-MANIFEST.json` yuan-skill v2.107.9→v2.107.10（与 CHANGELOG 载体同批，release:check 对账）。
