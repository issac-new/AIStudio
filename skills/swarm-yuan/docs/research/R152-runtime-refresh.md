# R152 运行时刷新轮（2026-12-02）

> 触发：用户指令——更新台账中的所有清单组件到最新版，然后完成全功能回归测试，最后发版及发布。第十二轮同型例行轮（R124/R132/R140/R141/R142/R143/R144/R150/R151 谱系），R151 后 3 天，属点名刷新型。vendor 双底座换血（studio v0.8.35＋hermes-agent v0.23.6）与技术组件台账批见 AIStudio 仓 spec `2026-12-02-tech-ledger-latest-compat.md`，本档只记运行时面。

## 一、移动面（22 行多通道查新，2026-12-02 实测：10 移动 / 11 零移动 / 1 未接线记档）

探针 `scripts/upstream-probe.sh --json` 初判 9 行漂移；人工复核后其中 2 行（openspec、codex-security）是「npm 版本＝基线、探针比对格式假象」的持平，真移动 10 行。npm 与 PyPI 通道的版本都与 GitHub 同名 tag 逐一对上。

| 运行时 | R151 基线 | 远端最新 | 判定与要点 |
|---|---|---|---|
| graphify | v0.9.123 | **v0.9.125** | **移动**。PyPI 0.9.125 上载于 12-02T12:21Z；本机 uv 配置的镜像索引滞后当日新版本（`no version of graphifyy==0.9.125`），经 `--index https://pypi.org/simple` 一次性官方源安装回读 0.9.125；随包技能副本 `graphify install --platform claude` 刷新 |
| claude-mem | v17.0.2 | **v17.2.0** | **移动**。Automatic Review Stack（My Work 内滑阅审阅 agent 产出、已发布交付物与待决请求）；17.1.3 修安装/修复后图片捕获不落（`bun install --omit=optional` 误伤）。插件缓存目录本日再次缺失（11-24 同型故障），按 11-29 配方增量刷新市场副本后更新到 17.2.0；worker 未在真实会话验证（17.0.2 起延续） |
| ocr | v1.14.4 | **v1.14.7** | **移动**。partial clone 惰性取回、review capture 纳入分析尝试、Google Antigravity 集成 |
| comet | 0.5.7 | **0.5.8** | **移动**。项目域 ZCode Hooks 支持、桌面插件与工作流改进；本机升级回读 0.5.8 |
| gsd-core | v1.23.0 | **v1.24.0** | **移动**。release body 只含安装指令，机制面未读出实质变化，按版本号进位 |
| impeccable | cli-v4.12.0 | **cli-v4.13.0** | **移动**。审计/批评报告写入文件不落命令行（页面文本不进 shell 历史）；重复批评显示上次运行以来的变化 |
| gstack | v1.104.2.0 | **v1.106.1.0**（tag 78af2aa2，tip 7be97d1） | **移动**。`/retro` 周度「三变化」摘要进 docs/weekly（社交稿永不自动发布）；docs/ 阅读组索引＋完备性自检；`./setup` 可自动安装钉版校验的 Bun；公开「被纯 prompt 打败而删除的技能」清单；src-pins 随 tag 进位 |
| ruflo | v3.80.12 | **v3.82.0** | **移动**。MCP 工具拒 `..` 路径段（安全修复）；两个技能引用不存在的命令被纠正；关键依赖通告修复；Console 可对共享 Ruflo MCP。本机升级回读 3.82.0 |
| claude-code | v2.1.332 | **v2.1.334** | **移动**。本机自动更新已同版（2.1.334 实测），宿主接线不变 |
| codex-cli | rust-v0.172.0 | **rust-v0.173.0** | **移动**。MCP 连接默认共享＋兼容以 `initialize` 为首请求的旧本地服务；钩子 `onFailure: block` 可拦工具；状态行对齐与终端 Markdown 渲染增强；管理面可禁 daemon 更新。本机升级回读 0.173.0 |

零移动 11 行：GitNexus 1.6.12（license-risk 不追；探针 drift 为格式假象）、openspec 2.2.0（同前）、codex-security npm-v0.11.0（同前）、superpowers v7.0.2、ECC v2.2.3、dsh dsh-v0.2.2-rc.5、pua v3.5.1、semantica main a71639c3（tip 持平；钉 v0.7.0 tag 口径不变）、pi v1.7.0（tag 顶未动；v1.7.0 后 main +1034c 属上游 canary 流，git 通道跟 tag 不进位——技术组件台账同日升🔴候选记档）、mattpocock-skills v1.3.2（tag 顶未动；main 25c 仍按 tag 纪律不刷镜像）、diagram-design v2.6.181（上游 tags 接口当日返回空，物化不动）。未接线 1 行：codegraph 基线仍为「未定」，上游 tag 到 v1.6.7（R151 时 v1.6.5），记档不进位。

本轮主题观察：ruflo 把「MCP 工具输入拒 `..` 路径段」落成硬规则，与本仓 MCP 参数名消毒（zcode-patches 011 的参数名消毒＋调用回译）同向——工具输入面的路径段校验值得在补丁 011 下次适配时对照；impeccable「报告写文件不落命令行」与本仓「审计不落敏感原值」同构，不吸收。

## 二、吸收

**必吸收 0。** 对照本仓现有纪律逐条判断：

- ruflo `..` 路径段拒绝——与本仓 zcode-patches 011 的 MCP 参数消毒同向，属可选对照项（见下），不直接吸收。
- impeccable 报告写文件、claude-mem Review Stack、ocr Antigravity、gstack 周报与文档索引、codex-cli/claude-code 宿主行为——工具内部或宿主面，经适配层隔离，不适用。
- gsd-core 1.24.0 无可读机制面，无从吸收。

**可选 1 项，挂触发条件（未落）：**

1. ruflo 的 MCP 路径段校验——触发条件：zcode-patches 011（MCP inputSchema 参数名消毒）下次适配上游时，对照 `..` 路径段校验是否纳入消毒面。

## 三、随批

- `assets/registry/runtimes.tsv` 10 行进位；`docs/upstream-baseline.md` 重渲；`registry-render.sh --check` 与 `tests/test-registry.sh` 结果见验证段。
- `scripts/src-pins.conf` gstack 随 tag 78af2aa2 进位（aecdaf3 为 annotated tag 对象，剥离后记 commit）；`scripts/offline-manifest.conf` 七行进位并加 R152 记档行。
- 技能版本进位 **v2.105.0**（`CHANGELOG.md`）。
