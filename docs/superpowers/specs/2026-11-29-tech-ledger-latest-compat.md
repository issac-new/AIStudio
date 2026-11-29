# 2026-11-29 技术组件台账最新版与兼容升级

> 状态：进行中（规格与 pristine 基线先行入库；补丁适配、台账回填与验证结果随实施回填）。依据用户指令「更新台账中的组件版本到最新版」与追加指令「AIStudio 及 swarm-yuan skill 等依赖或调研的第三方组件或技能、工具的版本也同步更新」。未获得范围外动作授权（不推送远端、不构建或发布安装包、不写宿主 `~/.hermes` 热修目录）。

## 变更

1. **技术组件台账按当日实测刷新**：以 `team/skills/devops/tech-component-ledger-refresh-orch/SKILL.md` 为程序正本，覆盖分域总表全部 41 行、RETIRED 线复活检查、三棵 vendor 树与本机常驻工具。每行记录精确版本、提交差量（compare 接口，不写封顶值）、默认分支与集成分支、判级和证据命令。上游有新稳定版但增量未读的线只登记「增量待读」，不在本批吸收上游功能。
2. **Ekko Studio 基线 v0.8.30 → v0.8.32**：从 `8a51d1bcf` 升到 releases/latest 对应的 `f57b784f7`（2026-11-26 发布），谱系前进 13 提交、62 文件、+1070/−569，含 v0.8.31（11-24）全部变更。主题：移除群聊退役公告（上游删 4 文件）、远程设备对话框尺寸与主题、桌面端服务恢复按钮可点击、从智能体列表打开 CLI 安装指引、回合结束后刷新插件智能体会话用量、后台浏览器截图保留可用视口、跨协议保留提示词缓存与缓存用量、提示词里的本地文件链接说明、broker 启动不受继承的 worker 环境影响。依赖零变化（`package.json` 只动版本行，lock 只动版本行），主检出 `node_modules` 免重装。整树替换 pristine 基线后按 `patches/series` 全量重放；与差量有文件交集的 38 枚补丁按实际应用结果逐件处置——上游已吸收的退役归档，本仓语义仍需保留的重锚或重建。
3. **其余 vendor 基线按真实来源处置**：hermes-agent 维持 v0.23.5——上游 v0.23.6 只有 `rc.1-v0.23.6` 与 `abandoned-rc.1-v0.23.6` 两个预发布 tag，没有新的稳定版，main 领先 402 提交属每日 canary 流；zcode 维持 4.0.0（`a4b44451`）——上游 main 与钉版同一提交。
4. **swarm-yuan 运行时注册表刷新轮（R151）**：`skills/swarm-yuan/assets/registry/runtimes.tsv` 22 行逐行对上游核对，基线按各通道纪律进位：npm 与 PyPI 通道跟 latest，git 通道跟最新稳定 tag，物化通道（mattpocock-skills、diagram-design）只在上游有实质差异时重做镜像。探针初判 14 行有新版本、3 行持平、2 行物化与 1 行 git 通道需人工复核。每行的新版本读一遍发布说明，按「必吸收／可选／不吸收」三档给出结论，同步 `upstream-changelog.md` 与渲染产物 `upstream-baseline.md`。
5. **运行时依赖钉版同步**：`runtime/exa` 的 exa-mcp-server 由 3.4.3 升到 npm latest 3.5.1（manifest、注释与配套补丁一起改，启动时实跑核对版本）；`runtime/semantica`（钉 v0.7.0）与 `runtime/pua`（钉 `e6e6cd2`）核对上游最新稳定 tag，有新版则按各自同步 SOP 升级，只有未发版 main 漂移则只记档不升。
6. **版本与设计投影同批更新**：`vendor/VENDOR.md`、`RELEASE-MANIFEST.json`、`RELEASE-NOTES.md`、`README.md`、`AGENTS.md`、`docs/DESIGN.md`、设计总账、现行手册与培训载体的当前值跟随实际基线；驾驶舱按底座换血规则进位为 **0.8.32-studio.1**（扩展序随底座换血归 1），培训手册版本断言随批更新。带日期的历史记录不机械替换；文档索引由仓内生成器重建。`docs/DESIGN.md` 基线表的 hermes-agent 行停在上轮换血前的 v0.23.4，本批按实测订正为 v0.23.5。
7. **明确不做**：不推送远端；不写宿主 `~/.hermes/hermes-agent` 热修目录；不构建或发布安装包；不把新出现的调研线自动转成本仓功能吸收；不批量升级 vendor 三树内的 npm 库依赖（那属于依赖审计关口，另批处理）。本机常驻工具（REA、DSH、Ghidra、claude-code、codex-cli）只做实测记档；有新稳定版且本机无在途进程占用时才升级并回读版本，否则列为待执行项。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | Studio 跟 releases/latest=v0.8.32，不跟 canary 或字面最大的营销 tag | 与既有 vendor 钉版纪律一致；v0.8.32 有明确发布与提交锚，且在 main 祖先链上 | 追 main（否决：引入未发布态）；停在 v0.8.31（否决：v0.8.32 是已发布的后继稳定版） |
| D2 | hermes-agent 维持 v0.23.5 | v0.23.6 只有预发布 tag，其中一支已被上游标记 abandoned；台账口径「未发版的 main/canary 不算稳定升级」 | 升到 rc.1（否决：预发布且被弃用，无稳定锚） |
| D3 | zcode 维持 `a4b44451` | 「跟 main」政策下上游 main 与钉版同一提交 | 无备选 |
| D4 | 台账刷新与功能吸收分离；判级升档只记档交用户裁决 | 台账契约 §一.4：判级即派卡依据，放行前交用户裁决 | 查到什么就吸收什么（否决：范围与回归面不可控） |
| D5 | swarm-yuan 运行时基线按通道纪律进位；跨 major 的行（claude-mem 16→17）读发布说明后再定 | 注册表的通道纪律是既有单一事实源；跨 major 可能有行为变化 | 一律升到 latest 不读说明（否决：可能带入未评估的行为变化） |
| D6 | 运行时钉版只跟稳定 tag；exa-mcp-server 跟 npm latest 并锁版本 | 未发版不算稳定升级；exa 的锁版本理由是供应链面（不锁则启动时执行任意新代码），11-03 批先例 | 跟 main（否决：无稳定锚） |
| D7 | 复用 vendor-sync、inject、release-check、upstream-probe、registry-render 与既有测试链，不新增治理机制 | 本轮是版本与兼容修复，现有机制可承载；避免触发机制预算 | 新增守门脚本（否决：无必要） |
| D8 | 本机工具升级以「有新稳定版且无在途进程占用」为前提 | 升级会替换正在被其他会话调用的可执行文件 | 无条件升级（否决：可能打断在途任务） |

## 验证

以下为实测回填（2026-11-29，随实施补齐）：

1. **来源与基线**：v0.8.32 tag 提交 `f57b784f7`、desktop `package.json`=0.8.32；vendor 换树后暂存面与上游 `git diff --shortstat v0.8.30..v0.8.32` 精确吻合（**62 文件 +1070/−569**），逐文件内容标识 58 个相同、4 个为上游删除；暂存前剔除了首轮注入遗留的 15 个补丁产物文件（它们不在上游树内，属未跟踪文件被误扫进暂存区）。pristine 基线以 `VENDOR_SYNC=1` 先行提交后才注入。
2. **真实重放**：待回填。
3. **幂等与 pristine 重放守门**：待回填。
4. **运行时依赖**：待回填。
5. **回归**：待回填。
6. **台账与文档**：待回填。

## 设计文档影响

DESIGN_SYNC: touched —— 本批改变 `vendor/VENDOR.md` 钉版基线、`RELEASE-MANIFEST.json` 的驾驶舱版本与 vendorBaseline、README/AGENTS 当前版本行、`docs/DESIGN.md` §5.4 当前基线表（hermes-studio 行升 v0.8.32，hermes-agent 行订正为 v0.23.5）与设计总账 §C 的 hermes-studio 基线行和驾驶舱模块行；两份设计文档须同批修订。A.1/文档索引随新 spec 登记。本批不新增产品能力域，不改变升级规则。
