# 2026-12-08 vendor 升级批：hermes-agent v0.23.6 → v1.0.0

> 上游身份：v0.23.6 = `a6d60eda2a` → v1.0.0 = `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`（提交哈希口径 `v1.0.0^{commit}`；tag 对象 `c53eb4ed1981d8343aa7f64dbdf2444b3628a7a1`；树 `92b4218df357eb66aac9c2b5184ef212bf77b39c`，`git cat-file -t` 三者分别为 commit / tag / tree）。上游 2026-12-08T12:23:18Z 发布，是 releases/latest（非预发布、非草稿），与 rc.3-v1.0.0 同一提交。**差量 4716 提交 / 7044 文件 / +615,312 −131,130 行**（新增 2296、删除 321、修改 4411、改名 16），超过本仓历次换血纪录。按顶层目录：apps 3387、tests 1329、plugin-catalog 380、hermes_cli 351、website 252、agent 161、gateway 154、tools 145、persistence 89、optional-mcps 66（整目录删除）。唯一 `!:` 提交 = `a789234d31 refactor!: delete the in-tree MCP catalog`（删 `optional-mcps/` 66 个清单与 `hermes_cli/mcp_catalog.py`、`mcp_picker.py`，提交说明写明运行时已无代码读取该目录）。Python 版本面不变（`.python-version` 3.14、`requires-python >=3.11,<3.15`）。
>
> **上游带豁免发布**：发布说明首段写明两条被豁免的红测试——`Full CI pipeline / Python tests / e2e`（核心 Gemini e2e 期望的 provider 已迁到 google 插件；一次 meta-ai catalog-refresh 出网抖动）与 `Windows signed-package acceptance (x64)`（应用内更新成功并重启后，夹具读到空的旧安装目录；arm64 腿通过），豁免人 teknium1，理由「test-harness reds, product path verified」。本仓拼合树 pytest 另行实跑对账（见「验证」）。

写给谁看：本仓 AI 会话与维护者——判断这轮换血改了什么、凭什么算完成、哪些口径还要人裁决。

## 变更

1. **vendor/hermes-agent 基线换血**：`npm run vendor:sync` 显式通道整树替换（工作树 `chore/vendor-upgrade-agent-v1000`，起点 `origin/main`），`upstream/hermes-agent` 缓存树同批 checkout 到 v1.0.0（保持干净）。暂存面对账上游变更清单；入库树对象应等于 `v1.0.0^{tree}`。
2. **agent 面补丁 122 枚在新基线落位**：105 枚直接落位，17 枚移植（见下表）。路由前缀表不扩（决策 D6）。
3. **runtime 覆盖层逐件判定**（禁整体重镜像）：与 HEAD:runtime、换血前注入态三方比对，分「滞后重镜像 / 载体保持 / 外科合并」三类处置，随后跑 py-runtime 面与关键词扫描。
4. **载体链进位**：`vendor/VENDOR.md`、`AGENTS.md`、`README.md`、`docs/DESIGN.md` 基线行、`team/VERSION`→`v1.0.0-team.1`、`team/version.json`、`team/README.md`、`team/README_zh.md`、`RELEASE-MANIFEST.json`、`team/requirements.txt` 上界、手册与设计导读里的现行版本语句、数字总账基线行。
5. **升级说明逐条对账**（上游「Upgrade notes」十条）：结论见决策 D12。
6. **批内变基**：origin/main 在批内被他会话推进 16 提交（deps 自愈修复批＋复盘订正批＋任务卡归还），本批变基到 `64463b2d9`。冲突 1 处（`.swarm-yuan/spec-receipts.jsonl`，按并集解，逐行 JSON 校验 785 行零坏行）；解冲突后按期望树审计（`merge-tree --write-tree` 树 `029ab29a0` vs HEAD，排除 vendor）除收据文件外零差异、vendor 面零差异，变基无残留。

### 移植的 17 枚补丁

| 补丁 | 处置 | 依据 |
|---|---|---|
| 178、397、417、485、534、586、614、793、798、829 | 三方差分移植；增删行集合与原补丁逐字节相同（417、793 的加法型冲突人工并集） | 上游改了上下文行，补丁自身的增删未变 |
| 741、775、805、807 | 看板任务表「表尾位置」加法型冲突：本仓新增列在前、上游新增列 `scheduled_until` 收尾；建表语句与迁移清单同序 | 既有库迁移按清单顺序追加，新库表结构须与之一致 |
| 753 | 语义适配：公共函数 `resolve_turn_limit` 的默认值被本仓改成 200，上游 1.0.0 新增的子代理取默认路径会连带变成 200；显式保留 v0.23.6 的 250，并同步改上游新增的迁移测试 | 决策 D7 |
| 806 | 上游把两个命令守卫入口的函数体合并为 `_command_guards`；结果合同守卫改插公共函数，位置仍是「底线检查之后、YOLO 与白名单短路之前」 | 守卫自身文档写明的插入约束 |
| 815 | 源码段已被上游原生吸收（`re.split(..., maxsplit=1)` 逐字相同），补丁只剩回归测试段 | 决策 D9 |

## 决策记录

| # | 决策 | 依据 |
|---|---|---|
| D1 | 升级目标 = 正式 tag v1.0.0，不追 canary；带豁免发布一事记入风险，由本仓拼合树 pytest 实跑对账 | 仓规惯例（v0230～v0236 批同口径） |
| D2 | worktree 内迭代；补丁移植在系统临时目录的一次性快照仓里做（旧基线仓＝v0.23.6＋按序补丁，新基线仓＝v1.0.0＋按序补丁），不碰项目仓 | v0233 起先例；vendor 子目录里手工 `git apply` 结果不可信（2026-12-06 记录） |
| D3 | 重锚方法 = 三方差分移植，不手改上下文行。防「盲合」的四道对账：①零冲突合并的，增删行多重集须与原补丁逐字节相同；②有冲突的逐个人工解并记依据；③全部补丁在上游干净树从零串行重放；④静态扫描对比换血前拼合树 | v0235 批 D3「先归因再动手解」仍成立，只是归因手段换成机械对账 |
| D4 | 宿主 `~/.hermes/hermes-agent` 部署面不在本批处置：宿主正由用户经 `hermes update` 升级（2026-12-08 23:00 起进行中），覆盖层与宿主补丁在新基线上的重放走独立的宿主升级批，须用户点头 | v0232～v0235 批 D4 先例；写宿主安装树、重启网关须单独点头 |
| D5 | SIM 重盖章不随批做 | v0233 批 N-2 终态；下次 run 由 mx-setup 重建 |
| D6 | 路由前缀表（`scripts/inject.mjs` 与 `simharness/aipay-agent-sync.sh` 镜像）不扩：122 枚补丁首路径全部命中现有前缀；上游新增顶层条目只有 `.oxfmtrc.json`、`oxlint.config.shared.mts` 两个配置文件，不是补丁目标。`optional-mcps/` 上游已删，但补丁 375、396 仍以它为目标，前缀保留 | 上游新增顶层包/根层文件必须同批扩表的教训（2026-12-02 换血轮）；本轮核实无新增 |
| D7 | 步数上限口径维持本仓现状：父对话默认 200（补丁 753 的既有口径），子代理默认 250（v0.23.6 的既有值，上游 1.0.0 把两者都改成了「不限」）。是否跟进上游的不限口径交用户裁决，届时只动 `agent.subagents.config.SUBAGENT_MAX_ITERATIONS_DEFAULT` 一个常量 | 「修好新不得弄坏旧」；照搬上游会让子代理默认从 250 悄悄变成 200 |
| D8 | 补丁 375、396（往 `optional-mcps/` 放 exa、semantica 的 MCP 目录清单）本批不退役、不改造：两枚仍能落位，只是产出的文件在上游 1.0.0 里没有代码读取。去留交用户裁决 | 退役属于能力面变更，需先定替代路径（直接写 `mcp_servers` 配置或改做插件） |
| D9 | 815 只保留回归测试段 | 上游已原生吸收修复，测试段守住不回退 |
| D10 | merge 时带 `VENDOR_SYNC=1`，推送前用 `git merge-tree --write-tree` 的结果对账合并提交 | v0235 批 D7；2026-12-08 合并提交丢 vendor 内容的事故 |
| D11 | runtime 覆盖层禁整体重镜像，逐件判定 | v0234 批铁律（三件热修承载内容丢失实录） |
| D12 | 升级说明十条的对账结论：①Webhook 旧签名头——本仓零引用；②微信等六个平台移出内核——本仓树内已无对应补丁目标（794 已于 v0.23.6 批退役），团队技能里两处文档与一个巡检脚本引用的旧路径属宿主面与团队包，列为挂账；③`SessionDB`——本仓只在注释与日志文案里出现，无代码依赖；④旧斜杠命令——两个团队技能文档提到 `/reload-mcp`，属文档漂移，列挂账；⑤子代理默认无步数上限——见 D7；⑥`dashboard.sessions`——本仓零引用；⑦新装默认登录自启——本仓不经上游安装器部署，不适用；⑧桌面版不再捆绑 Chromium——不适用；⑨定时任务投递到收件箱——行为变化，交团队包口径复核，列挂账；⑩树内 MCP 目录删除——见 D8 | 逐条 grep 取证（patches、runtime、custom、simharness、team） |

## 验证

- [x] 上游身份核验：`2e0157dd93…` 经 `git cat-file -t` 为 commit；`git rev-parse 'v1.0.0^{commit}'` 与 tag 正文 `commit` 字段一致；v0.23.6 是 v1.0.0 的祖先。
- [x] 交集分析（planner 真实路由）：agent 面 122 枚、已跟踪目标条目 240 个，其中 173 个所在文件上游改过、41 个未变、26 个是链内前序补丁新增的文件；101 枚补丁至少有一个目标文件上游动过。致死交集（上游删除或改名）0；补丁新增文件与上游撞文件 0。
- [x] 首轮跳过式试放（失败即跳过）：93 过 / 29 失配——只作线索，跳过会让后续补丁级联失配。
- [x] 按序真实移植：122 枚全部处理，105 直放 + 17 移植（14 枚零冲突自动合并，4 枚表尾加法型冲突并集解决，806 两处冲突按重构后的结构重锚，753 一处文档冲突＋语义适配）。
- [x] 隔离点全量重放：105 枚原补丁 + 17 枚移植补丁，在上游 v1.0.0 干净树上从零串行应用，**122 应用 / 0 失败**；结果树与移植仓工作树 `diff -rq` **零差异**。
- [x] 静态扫描（ruff 0.17.6，Pyflakes 全规则）：补丁触及的 198 个 Python 文件，未定义名 0 条；与换血前拼合树对比新增 6 条「未使用导入」，全部在上游干净树里已存在（再导出写法），本批未引入任何新条目。阴性对照：植入一个未定义名的文件被同一条命令抓出。
- [x] 基线换血对账：暂存文件面与上游 `git diff --name-status` 双向差集；入库树对象 = `v1.0.0^{tree}`（`92b4218df`，变基后复验仍相等）。
- [x] 工作树干净基线 `clean` + `inject`：全通道 applied（532/532，agent 122），零失败；幂等二连（第二遍 noop）。
- [x] runtime 覆盖层三方比对与 py-runtime 面：72 条目分类（38 三方一致、16 滞后重镜像、4 外科合并、3 载体保持、11 覆盖层独有），py-runtime 290/290。
- [x] 拼合树 pytest：补丁自带测试集 72 文件逐文件隔离跑，与换血前主检出同红集，净红 0（新增 1 红在 `test_kanban_db.py`，已归因于补丁 827 的 `SessionSource` 序列化字段，修复后复跑通过）。
- [x] 载体链一致性：`release:check`、版本字面量残留扫描（守门测试全绿，行号锚点守门按已提交基线判定，提交后变绿）。
- [x] `npm test` 全量：11848 例，11828 过、6 失败、14 跳过。6 失败中 1 例为基线存量（宿主探针超时，宿主 `hermes update` 进行中撞探针），4 例单跑复绿（并发/资源竞争），1 例为补丁 827 修复后期望段数未同步（已修）。
- [x] 变基后守门复跑全绿（132 例：白皮书锚点／交互手册 51／版本当前值 14／SSOT 7／发布清单 17／文档索引 10／培训手册 8／l2-kit 12／zcode-patch-manifest 7）；索引计数按文件系统实测修齐为 895（12 月组 82）。
- [x] 合并档回归首跑 16 面 14 过 2 失败：`typecheck-client`、`py-runtime` 两面排在 vitest 之前、起跑时树未注入（import 错误与 vendor 模块缺补丁导出为未注入典型症状），非代码问题；树注入后两面单跑复绿（棘轮 17≤17；py-runtime 290/290）。
- [x] 合并档回归整轮重跑 **16 面 16 通过，0 失败 0 未执行**（exit=0；缓存落盘 9 面）。
- [x] 独立审查（蓝军自查）：①基线纯净性＝入库 vendor 子树对象 `92b4218df` 与上游 `v1.0.0^{tree}` 全等（换血提交与变基后各验一次）；②补丁面＝隔离点 122/122 重放＋结果树逐字节一致＋17 枚移植增删行集合对账（10 枚逐字节相同、7 枚差异逐条解释并落在对应提交）；③注入面＝clean+inject 532/532＋幂等 noop＋部署对账 217 相同 0 差异；④runtime＝72 条目三方分类与 `runtime-manifest-reconcile --check` 全部已定性对得上（--check 通过 rc=0）；⑤测试面＝逐文件 pytest 净红 −26、npm test 6 失败全归因、守门 132 例、merge 16/16；⑥载体链＝release:check 绿＋当前值守门绿＋残留扫描零命中；⑦安全＝无密钥落盘、无 rm -rf（删除走 rsync --delete 与 git 通道）。零 P0/P1。

## 设计文档影响

DESIGN_SYNC: touched —— `vendor/VENDOR.md`（台账正本：表行＋新条目）、`AGENTS.md`（vendor 行版本）、`README.md`（组件表版本行）、`docs/DESIGN.md`（基线段与基线表行）、`team/README.md`／`team/README_zh.md`（版本与变化说明）、`team/VERSION`／`team/version.json`、`RELEASE-MANIFEST.json`（agent-teams 版本＋vendorBaseline）、`team/requirements.txt`（版本上界）、`docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md`（数字总账 hermes-agent 基线行）、手册与设计导读中的现行版本语句。

## 挂账（不处置清单）

| # | 项 | 处置建议 |
|---|---|---|
| H-1 | 宿主 `~/.hermes/hermes-agent`：基线已是 v1.0.0（用户经 `hermes update` 升级中），已跟踪文件零改动，本仓宿主补丁与覆盖层尚未在新基线重放 | 仓库这批合入后走独立宿主升级批，须用户点头 |
| P-1 | 补丁 375、396 的去留（决策 D8） | 待用户裁决 |
| P-2 | 步数上限是否跟进上游「不限」口径（决策 D7） | 待用户裁决 |
| P-3 | 团队包文档漂移：两处 `/reload-mcp` 旧写法；`team/profiles/orchestrator/scripts/matrix_antiloop_drift_check.sh` 引用的微信适配器路径在树内已不存在 | 随下一次 team 包版本处理，避免与宿主已装 profile 产生漂移 |
| P-4 | `team/requirements-tools.txt` 的工具钉版是对着 v0.23.6 依赖面实测的 | 下一轮台账刷新批重测 |
