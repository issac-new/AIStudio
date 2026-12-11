# 2026-12-12 同步升级批：hermes-agent v1.0.1 → v1.0.2 与 ekko-studio v0.8.40 → v0.8.41

> 吸收总账：L047
>
> 上游身份：hermes-agent v1.0.2 = 提交 `750c82d8c6ea29fe0d431cd71d4baef86692eb64`（提交哈希口径 `v1.0.2^{commit}`；tag 对象 `1b2bfa83bc7b66bfeafaacacaf711e560df19ee6`，`git cat-file -t` 分别为 commit / tag）。上游 2026-12-11T08:05:57Z 发布，是 releases 列表的 Latest（非预发布、非草稿）；v1.0.1（`1432f26bd6`）是它的祖先。差量 57 提交 / 106 文件 / +4,562 −633 行（新增 11、修改 95，没有删除和改名）。按顶层目录：apps 77（desktop 74、docs 3）、hermes_cli 14、tests 10、scripts 2、nix 2、contributors 1。Python 版本面不变。
>
> ekko-studio v0.8.41 = 提交 `8e05bf03e063125b6645759ce3f0d1190bf1509c`（轻量标签，标签即提交）。上游 2026-12-11T13:53:48Z 发布，是 Latest（非预发布、非草稿）；v0.8.40（`3dcc06c07f`）是它的祖先。差量 11 提交 / 75 文件 / +2,756 −288 行（新增 8、修改 67）。服务端 36 个文件集中在 Person、App 连接、模型服务与鉴权四处，客户端 18 个。
>
> 一手材料（两份发布说明原文、标签对象、差量清单、重锚工具与读数日志）存档在 `/Users/cuishi/lab-migration-20261211/`。

写给谁看：本仓 AI 会话与维护者，用来判断这一批把两条基线升到了哪一版、补丁链是怎么落到新基线上的、凭什么算完成、哪些口径还要人裁决。

## 变更

1. **两条基线同批换血**：`vendor/hermes-agent` v1.0.1 → v1.0.2，`vendor/hermes-studio` v0.8.40 → v0.8.41，都走整树替换；zcode 维持 4.2.0（上游 main 头与钉版同提交，`git ls-remote` 实测）。入库子树对象等于各自的上游标签树（agent `6ca638b2762dadf480f938edefe6d0333fb472e6`，studio `34c7dee20a28966cc994a5f849c9b2faf7f72c26`）。
2. **studio 面补丁链 393 枚用整条变基重锚**：先把 393 枚按 series 顺序落到 v0.8.40 上，每枚落一个提交，做成一条真实的提交链；再把这条链整条 rebase 到 v0.8.41。两处冲突人工解决（见下表），其余 391 枚自动合并。重生成时各文件正文与原件逐字相同的保留原件，336 枚保留、57 枚重生成。零退役。
3. **agent 面补丁 121 枚全部直接落位**，零重锚。与上游改动相交的只有 753 一枚（`hermes_cli/config.py`、`hermes_cli/config_defaults.py`），上游在这两个文件里改的是另外两段：`get_container_exec_info` 改读 NixOS 模块自己的容器模式文件；`DEFAULT_CONFIG` 新增 CLI 回答换行默认值 `answer_wrap: "word"`。补丁 753 改的是回合上限的默认值与说明，三处互不相邻。
4. **上游新增的三条接口进登记**：公开面 `POST /api/auth/app-token/refresh` 进平台路由政策（公开档）与接口契约登记；Person 的两条写接口 `POST /api/studio/person/projects`、`PUT /api/studio/person/conversations/:id/project` 进接口契约登记（决策 D6）。
5. **载体链进位**：agent teams v1.0.1-team.1 → v1.0.2-team.1，驾驶舱 0.8.40-studio.1 → 0.8.41-studio.1。涉及 `team/VERSION`、`team/version.json`、`RELEASE-MANIFEST.json`、`RELEASE-NOTES.md`、两份团队说明、`vendor/VENDOR.md`、`AGENTS.md`、`README.md`、设计正本、数字总账、技术组件台账、培训手册与白皮书里的版本消费面，逐处清单见「设计文档影响」。
6. **五处版本载体的存量漂移随批订正**（都是「核对段或说明段已更新、表行或说明字段停在旧值」）：
   - 设计正本 §5.4 基线表的 hermes-agent 一行仍写 v1.0.0。上一批（v1.0.1 换血）只改了表上方的说明段，没有改表行。
   - 数字总账 §C 表的 hermes-studio 基线行（仍写 v0.8.39）与驾驶舱行（仍写 0.8.39-studio.1）没有随 2026-12-11 的 studio v0.8.40 换血进位。
   - 数字总账 §C 表的 yuan skill 行（仍写 v2.107.2）与整体源码包行（仍写 1.0.29-overlay）同样停在旧值；载体的真值是 v2.107.4 与 1.0.30-overlay。
   - 团队中文说明的配套句写 yuan v2.107.3，英文说明与载体都是 v2.107.4。
   - 发布清单两处：`vendorBaseline` 仍写「hermes-studio v0.8.36（2026-12-03 升级批）」；驾驶舱模块的说明仍写「现行线为 0.8.35-studio.N」，0.8.36 至 0.8.40 四条底座线都没有续上。
7. **runtime 覆盖层零改动**：对账工具 `--check` 提交后首跑即过，读数与上一批收口时相同，`runtime/` 没有文件需要改（上游 v1.0.2 的 106 个改动文件与覆盖层清单没有交集）。
8. **补丁 812 的内容锁与行为测试随合流更新**（`custom/__tests__/model-pool-unify.test.ts`）：原有的内容锁锁的是补丁原文里统一条目那一句，合流后那句多了保留项，锁随新文本更新并新增一条对保留项两行的锁；新增两条行为测试，钉住「统一条目里用户自设的选项在同步后保留、路由与凭据仍由投影改写」与「还没有统一条目时从旧条目带过来」。
9. **一处回归夹具缺陷随批根治**（`scripts/__tests__/inject-check.test.ts`）：有两个用例拿「路径里是否含 `002`」区分两枚假补丁，而钩子收到的是绝对路径；检出目录名带「002」时（本批工作树名 `chore-vendor-agent-v1002`），两枚假补丁被当成同一枚，报出两条假红。改成按文件名精确判，断言不变。合并档回归首跑 16 面 15 通过、1 失败，失败的就是它。

### 两处人工解决的冲突

| 补丁 | 冲突 | 解决 | 依据 |
|---|---|---|---|
| 042 | `packages/desktop/package.json`：补丁 hunk 的上下文行带 `"version": "0.8.40"`，上游改成 `0.8.41` | 版本行取上游的 0.8.41，改名内容（包名、描述、主页、作者）照补丁 | 版本号由上游维护，改名是本仓意图；两件事互不替代 |
| 812 | `services/providers/hermes-projection.ts`：上游为「同步 Hermes 配置时保留用户自设的供应商选项」新增两行，从 `original.providers.ekkostudio` 读上次的条目并先铺进新条目；补丁在统一模式下把供应商条目换成了单一 cc-switch 条目（`UNIFIED_PROVIDER`） | 两个条目都先铺保留项，再盖路由与凭据；保留项从「当前模式对应的条目」读：统一模式读 `UNIFIED_PROVIDER` 条目，还没有统一条目时退回 ekkostudio 旧条目 | 两边意图都要保住。照搬上游那两行，统一模式下读的不是投影自己上次写的条目，用户在统一条目里改的选项每次同步都会丢（决策 D5） |

### 上游发布说明点名功能的逐项取证

取证方法同上一批（规格 `2026-12-11-vendor-upgrade-agent-v1001.md` 决策 D7）：取上游差量文件清单，与本仓补丁目标求交集，再在 `patches/`、`runtime/`、`custom/`、`simharness/`、`team/`、`scripts/` 六面检索关键词。

| # | 上游点名项 | 取证 | 裁决 |
|---|---|---|---|
| U1 | hermes-agent：补齐全平台桌面安装包；桌面端四处修复（切换会话不闪、听写文稿、Portal Simple 控件、未登录页签） | 改动都在 `apps/desktop`；本仓的 agent 面补丁目标零命中。本仓不经上游安装包部署 hermes-agent（团队包走 profile 安装，运行时走 `deploy-agent-runtime`） | 不吸收：语境不适用 |
| U2 | hermes-agent：备份与导入（`hermes import`） | 上游改 `hermes_cli` 14 个文件；本仓补丁在该目录的目标只有 753 的两个配置文件。仓内没有调用 `hermes import` 的地方（六面检索只命中 hindsight 插件测试里的 Python `import` 语句） | 不吸收：语境不适用 |
| U3 | hermes-agent：Nix 容器模式 | 本仓不用 NixOS 模块；补丁与 runtime 对 `is_container_in`、`get_container_exec_info` 零引用（`container-mode` 只在 runtime 语言包的一句帮助文案里出现） | 不吸收：语境不适用 |
| U4 | ekko-studio #3998：Person 侧栏按项目分组 Bot，可在新建 Bot 时建项目 | 新增 `person-projects.ts` 与写接口 `POST /api/studio/person/projects` | 吸收：随基线取得，接口进登记 |
| U5 | ekko-studio #4002：空闲 Bot 挪到别的项目或「未归属」 | 新增写接口 `PUT /api/studio/person/conversations/:id/project` | 吸收：随基线取得，接口进登记 |
| U6 | ekko-studio #3994：手机 App 凭证过期后自动续连 | 新增公开接口 `POST /api/auth/app-token/refresh`（验签、只认 app 连接令牌、连接被撤销即拒），本仓补丁 005 在同一文件加了 matrix-login，自动合并 | 吸收：随基线取得；登记为公开面（决策 D6）；凭据有效期语义记档待定 P190 |
| U7 | ekko-studio #4003：直连重试延迟连接、VPN 下优先物理网卡 | 只动 `app-relay` 的 p2p 与 stun，补丁目标零命中 | 吸收：随基线取得 |
| U8 | ekko-studio #3995：桌面端在新窗口打开设备后原窗口工具栏恢复 | 只动 `packages/desktop`。驾驶舱桌面版正是从这个目录构建的，修复进入驾驶舱 | 吸收：随基线取得 |
| U9 | ekko-studio #3989：MiniMax 预设新增 M4 并传递推理强度 | `provider-presets.ts`，品牌补丁 329 在同一文件，自动合并 | 吸收：随基线取得 |
| U10 | ekko-studio #3986：兼容 OpenAI 的客户端可从模型列表读上下文长度 | `model-api/service.ts` 与 `contracts/providers.ts`，补丁目标零命中 | 吸收：随基线取得 |
| U11 | ekko-studio #4001：同步时保留供应商自定义选项 | 与补丁 812 同一处，见上表 | 吸收：随基线取得，并与 812 合流 |
| U12 | 差量里发现、发布说明没点名：CLI 回答换行默认值 `answer_wrap: "word"` | 本仓六面对 `answer_wrap` 零命中，没有覆盖该键 | 吸收：随基线取得，属默认行为变更 |

裁决计数 9/0/0/1/3：吸收 9（ekko-studio 8 项，U4 至 U11；hermes-agent 1 项，U12）、收缩吸收 0、等效印证 0、记档待定 1（P190）、不吸收 3（U1 至 U3）。成色计数 0/9/0：九项吸收都是机制落地，经基线替换、注入重放与回归门取得，没有坏样本证明。默认行为变更记「有」（两条基线分别带入上游 57 个与 11 个提交的默认行为变化）。

## 决策记录

| # | 决策 | 依据 |
|---|---|---|
| D1 | 升级目标 = 两个正式标签：hermes-agent v1.0.2、ekko-studio v0.8.41，都是 releases 列表的 Latest；不追 canary | 用户 2026-12-12 指令「hermes agent 升级到1.0.2了，完成同步升级（宿主机已完成升级）」；ekko-studio 按既定口径「更新轮默认范围＝全部基线到最新」同批带上 |
| D2 | 升级源用内置盘上的一次性源仓（`~/lab-migration-20261211/upstream-src/`），不往外置盘的升级缓存树写；缓存树本批不推进，记为待办 | 系统 2026-12-12 00:44 判定外置盘 `nvme2230` 文件系统损坏（`The volume nvme2230 was found corrupt and needs to be repaired`），不再往已判损坏的卷上写。源仓只读借用对象库 |
| D3 | studio 补丁链用整条变基重锚，不逐枚做三方合并，不手改上下文行 | 补丁文件 `index` 行里的原像哈希早已过时：005 号记的原像 `ed9d2a1a2` 不是 v0.8.40 的文件（v0.8.40 的文件是 `3b41ad531b`），`git apply --3way` 拿它当祖先，什么也合不出来。变基对每一枚都用「上一枚落完后的状态」做祖先，祖先一定对 |
| D4 | 重生成时保留原件的写法与文件次序，只换实质内容。各文件正文（块长度、增删行、上下文行）逐字相同的保留原件 | 原件已被历次回归验证过。块起始行号平移、有没有 `diff --git` 头、文件先后次序都不影响 `git apply` 的结果，不为这些改文件 |
| D5 | 812 与上游「保留供应商自定义选项」合流的做法见上表；统一条目同样保留用户自设的选项 | 上游的用意是「投影只管路由与凭据，用户自己设的选项要留着」。只在旧条目上实现这个用意，统一模式下等于没有实现 |
| D6 | 新公开路由 `POST /api/auth/app-token/refresh` 按上游归类登记为公开面；Person 两条写接口属上游 vendor 域，不进平台路由政策，只进接口契约登记 | 该刷新路由与登录入口同类：不带会话，自带凭据校验（验签、只认 app 连接令牌、连接撤销即拒）。Person 路由器一直不在平台政策清单内，沿用上游域既有口径。凭据有效期语义记 P190 待裁决 |
| D7 | 宿主安装树不在本批处置：不往宿主写文件，不导出宿主补丁，不重启网关 | 宿主已由用户升到 v1.0.2（只读核对：`git describe` 为 v1.0.2，提交 `750c82d8c6`，覆盖层抽查的五个文件都在）。覆盖层与本仓 `runtime/` 的逐件对账、宿主补丁清单的跟进属宿主升级批，须单独点头（v0232 批以来 D4 先例） |
| D8 | 接口契约登记在分支上按现行枚举器重生成，不手改 | 登记是机器生成面。另一会话的「路径叠写」修复（分支 `fix/api-surface-prefix-doubling`，未合入）落地时会整体重生成登记，这三条随树进入；谁后落地谁重生成 |
| D9 | runtime 覆盖层禁整体重镜像，逐件定性 | v0234 批铁律 |
| D10 | merge 时带 `VENDOR_SYNC=1`，合并提交用 `git merge-tree --write-tree` 的结果对账 | v1000 批 D10；2026-12-08 合并提交丢 vendor 内容的事故 |
| D11 | 提交前先在临时覆盖根上用真实注入脚本做一次全保真演练（`OVERLAY_UPSTREAM_ROOT` 与 `OVERLAY_STATE_OUT` 两个改道口），正式注入在提交之后 | 注入脚本的脏树门要求 vendor 对提交是干净的，带暂存基线的树上跑不了。先演练再提交，注入有问题就不用返工提交 |

## 验证

- [x] 上游身份核验：`750c82d8c6…` 经 `git cat-file -t` 为 commit，`v1.0.2` 为 tag；`8e05bf03e…` 为 commit，`v0.8.41` 为轻量标签；两条祖先关系都通过；两条发布记录都是 Latest、非预发布、非草稿。
- [x] 基线换血对账：暂存面 agent 106 个文件（新增 11、修改 95）+4,562/−633，studio 75 个文件（新增 8、修改 67）+2,756/−288，与上游 `git diff --shortstat` / `--name-status` 逐项相同；两棵暂存子树的对象号等于上游标签树（见变更 1）。「仅上游有」一栏为零（子树全等即实证）。
- [x] 交集分析：studio 393 枚里 40 枚至少有一个目标文件被上游改过，相交文件 24 个（热点 `i18n/locales/en.ts` 与 `zh.ts` 各 16 枚、`package.json` 10 枚、`controllers/auth.ts` 6 枚）；目标被上游删除或改名的补丁 0。agent 121 枚里只有 753 一枚，相交文件 2，致死交集 0。
- [x] 旧链建设：393 枚在 v0.8.40 上按 series 顺序逐枚原样贴上，393/393。
- [x] 变基：391 枚自动合并，042 与 812 两处冲突人工解决（见上表）。变基前后逐枚比对提交差异，增删行有变化的只有两枚：757（git 对同一段改动换了等价表达，差异只在 catch 块的括号与 return 的归属行，净效果相同）、812（人工合流）。
- [x] 重生成与从零重放：336 枚保留原件，57 枚重生成。用「v0.8.41 干净树＋这 393 枚」在另一个一次性仓里从零逐枚原样重放，393/393，终态树 `7e186de3b60ff8842bee28e2fd4c38e1ef364936` 与变基链终态树相等。
- [x] 真实注入演练（提交前，临时覆盖根）：`npm run inject` 全通道 **533 applied 零失败**（studio 393＋agent 121＋zcode 19），`RESULT status=complete`；第二次注入命中 noop 哨兵（「manifest v2 与 series 前缀精确一致」）。注入出的 studio 树与变基链终态树 `diff -rq`：内容不同的文件 0 个，只多注入脚本自建的 `node_modules` 与 `packages/server/src/custom` 两个软链。
- [x] 依赖类补丁核对：573 把 `@playwright/test` 从上游的 `^1.60.0` 抬到 `^1.63.0`（上游 v0.8.41 仍是 `^1.60.0`），不构成降级；其余依赖类补丁都是新增条目。
- [x] 品牌词核对：上游新增行里只多了一处裸「Ekko」（v0.8.41 版本更新说明 `new_0_8_41_6`）。主干现状的 `en.ts` 本来就有 32 处裸「Ekko」，属存量债，不在本批扩大范围。
- [x] 工作树正式注入（第一笔提交 `59f1d1676` 之后）：全通道 **533 applied 零失败**（studio 393＋agent 121＋zcode 19），`RESULT status=complete`；二次注入命中 noop 哨兵。运行时部署预检：补丁触碰面 144/144 同步、源缺失 0、差异 0。
- [x] runtime 覆盖层对账（`scripts/maintenance/runtime-manifest-reconcile.mjs --check`）：提交后首跑 exit=0，一致 53、runtime 领先 4、vendor 里没有 11、双向差异 2，与上一批收口读数逐项相同，全部在定性表内；`runtime/` 零改动。
- [x] 静态扫描（ruff 0.17.6，`--select F821`）：补丁触及的 197 个 Python 文件，注入树未定义名 0 条；其中 100 个在上游 v1.0.2 干净树里也有的，干净树 0 条（其余 97 个是补丁新增的文件）；新增 0 条。
- [x] 补丁自带测试集逐文件红集：72 条路径逐文件隔离跑（独立 `HERMES_HOME`，首尾各做一次导入来源断言），70 个测试文件 **970 通过、3 跳过、0 红**；另 2 个是被补丁触及的非测试模块（`tests/home_io_guard.py`、`tests/contracts/_reference/authority/coordination_obligations.py`），收集不到用例、退出码 5，与此前两轮相同。相对上一批收口读数（965 通过、8 跳过、0 红）多出的 5 个通过都在 `tests/tools/test_delegate_strict_output_schema.py`（7 通过 5 跳过 → 12 通过）：那 5 例此前因校验库缺席被跳过，宿主虚拟环境装上 jsonschema 后实际执行并通过；红集逐文件相同，净红 0。
- [x] 接口契约登记：登记前 `observe` 读到挂载点 184（枚举 159＋补充 5＋中间件 20）、端点 1434；`check` 报 5 项差异，恰为三条新增端点、端点总数 1431→1434、挂载点分类签名变化（`authPublicRoutes` 与 `personRoutes` 两个路由器的路由数变了；中间件 20、手写字面量 8 不变）。`write` 后 `check` 通过（端点 1434、挂载点 184）。登记 diff：新增 3 个端点（刷新端点 access=public，两条 Person 写接口 access=null）、`counts.endpoints` 与挂载签名更新。路由政策与契约测试两文件 56 例通过。
- [x] 文档与版本守门：`npm run docs:sync` 在注入态树上重写投影块（routes=130），结果与第一笔提交逐字节相同；`docs:check` 通过；`release:check` 四模块对账全绿（cockpit=0.8.41-studio.1、agent-teams=v1.0.2-team.1、ycode=4.2.0、yuan-skill=v2.107.4）；版本当前值守门 14/14；培训手册守门 8/8、白皮书守门 6/6、吸收总账守门 17/17；文档索引 914 份、0 问题。
- [x] 812 合流的行为锁：`custom/__tests__/model-pool-unify.test.ts` 11/11 通过。变异探针（改注入树里的 `hermes-projection.ts`，跑完逐字节还原）：把保留项改回只读 ekkostudio 旧条目（上游原写法），1 例红；去掉统一条目里的保留项，2 例红；去掉旧条目里的保留项，行为测试不红——旧路径会触真实账号面，按该文件既有做法不做行为调用、只靠内容锁，这一条由新增的内容锁在补丁文本上守住。
- [x] 合并档回归首跑（树 `b050ab094`，2026-12-12 02:45–02:56）：16 面 15 通过、1 失败。失败面 vitest 共 1384 个文件、12143 例，只有 `scripts/__tests__/inject-check.test.ts` 的 2 例红（12127 通过、2 失败、14 跳过）。探针定因：`fileExists` 与 `route` 两个钩子收到的绝对路径都在 `…/chore-vendor-agent-v1002/patches/` 下，全都含子串 `002`，夹具的路径子串判据在这棵工作树里失效。修夹具后该文件 12/12 通过。
- [x] 合并档回归复跑（树 `f260640da`，2026-12-12 02:55–03:01）：**16 面 16 通过，0 失败，0 未执行**。vitest 1384 个文件、12129 例通过、14 跳过；qgate 24 个文件 246 例；sim-gates 383 例；friction-evolution 233 例；py-team、py-runtime、typecheck-client、typecheck-harness、build、release-check、dependency-audit、catalog-check、yuan-registry、governance-budget、merge-invariants、bundle-budget 各面通过。
- [x] 合入主干：合并提交 `1df9700a1`（父提交 `9fd383021`、`f260640da`），合并树与 `git merge-tree --write-tree` 的结果、分支尖端树三者相同（`986c3c8d6141`）；入库子树对象不变（agent `6ca638b2762d`、studio `34c7dee20a28`）；主干 `npm run clean` 后合并、重新注入 533 applied 零失败、二次幂等；`merge-invariants --check` 通过。

## 设计文档影响

DESIGN_SYNC: touched —— `vendor/VENDOR.md`（表行＋新条目）、`docs/DESIGN.md`（§5.4 基线段与基线表，含订正 hermes-agent 表行；模型池统一段补一句「同步 Hermes 配置时保留用户自设的供应商选项」，行数不变 2442）、`docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md`（数字总账 §C 四行进位，另订正 hermes-studio、yuan、整体源码包三行存量滞后，并新增一段核对记录）、`team/shared/research/absorption-ledger.md`（轮次行 L047 与记档待定 P190）、`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md`（新增二-17 批注，只记基线三树）、`AGENTS.md`、`README.md`、`RELEASE-NOTES.md`（「## 版本」节首行新增驾驶舱 0.8.41-studio.1 一行）、`RELEASE-MANIFEST.json`（驾驶舱与 agent-teams 版本、`vendorBaseline`、驾驶舱现行线说明）、`team/VERSION`、`team/version.json`、`team/README.md`、`team/README_zh.md`、`team/requirements.txt`（注释里的基线版本，上界不动）、`team/WINDOWS-OFFLINE-INSTALL.md`、`simharness/README.md`、`docs/windows-x64-setup.md`、`docs/manuals/aistudio-design-document-guide.md`（现行版本表两行、上游基线句、数字总账核对句、台账行号锚加上新条目所在的第 97 行）、`docs/manuals/aistudio-operations-reference.md`、`docs/manuals/aistudio-technical-whitepaper.md`、`docs/manuals/aistudio-training-and-user-guide.md`、`docs/manuals/aistudio-complete-training-manual.html`（四处的版本值）及其守门测试 `custom/__tests__/aistudio-complete-training-manual.test.ts`、`scripts/offline-template/install/README-windows.md`、`docs/manuals/aistudio-design-document-index.md`（重新生成，914 份规格）。`registries/server/api-contract.json` 与 `registries/server/platform-route-policy.ts` 的改动随接口契约登记那一笔提交，读数回填在「验证」。

## 挂账（不处置清单）

| # | 项 | 终态 |
|---|---|---|
| H-1 | 宿主覆盖层与宿主补丁清单的跟进 | 本批不处置（决策 D7）。宿主已是 v1.0.2，上一批挂账的「宿主落后于覆盖层、不得部署」解除；逐件对账与送达须单独点头 |
| H-2 | 外置盘升级缓存树 | 本批没有推进（决策 D2）。盘修好后把 `aistudio-upstream/` 下两棵缓存树 checkout 到新标签，保持与钉版同提交 |
| P-1 | app 连接令牌刷新端点的凭据有效期语义 | 吸收总账 P190，回看日 2027-03-12 |

## 任务卡

### 完成条件

`vendor/hermes-agent` 的入库子树等于上游 `v1.0.2^{tree}`，`vendor/hermes-studio` 的入库子树等于上游 `v0.8.41^{tree}`；514 枚补丁在新基线上零失败、零跳过落位（提交前演练与提交后正式注入各核一次，二次注入幂等）；runtime 覆盖层对账 `--check` 通过且每条差异都在定性表内；三条新增接口进登记；载体链与版本消费面的当前值全部指到 v1.0.2、v1.0.2-team.1、v0.8.41 与 0.8.41-studio.1；合并档回归通过。

### 输入与来源

上游正式标签 hermes-agent v1.0.2（`750c82d8c6`）与 ekko-studio v0.8.41（`8e05bf03e`），都是 releases 列表的 Latest；换血前主干 `9fd383021`；上一批换血规格 `2026-12-11-vendor-upgrade-agent-v1001.md` 的对账方法；用户 2026-12-12 指令「hermes agent 升级到1.0.2了，完成同步升级（宿主机已完成升级）」。

### 工作流边界

只改两条 vendor 基线、`patches/` 里的补丁、`runtime/` 覆盖层里与新基线重放态不一致的文件、路由政策与接口契约登记、载体链与版本消费面文档。不动 zcode 基线；不扩路由前缀表（上游新增条目没有补丁目标）；不动宿主安装树（决策 D7）；不重盖 SIM。

### 工具与副作用

`scripts/vendor-sync.sh` 整树替换，带 `VENDOR_SYNC=1` 的提交是基线替换的唯一通道；`scripts/inject.mjs` 做全量重放（约 20 秒）；补丁链重锚与从零重放在系统临时目录的一次性仓里做（工具 `chain-port.py`、`chain-delta.py`），不碰项目仓；`scripts/maintenance/runtime-manifest-reconcile.mjs` 做覆盖层对账；`scripts/api-contract.mjs` 做接口契约登记。副作用一处：主检出在 `npm run clean` 与重新 `inject` 之间短暂是未注入态。

### 结果与证据

本规格「验证」节的读数：基线换血对账、交集分析、旧链建设、变基、从零重放、真实注入演练、覆盖层对账、静态扫描、测试集红集、接口契约登记、合并档回归。上游一手材料与重锚工具的读数存档在 `/Users/cuishi/lab-migration-20261211/`。

### 异常与恢复

补丁落不上：走整条变基，冲突停下人工解并记入「两处人工解决的冲突」表，不手改上下文行（决策 D3）。覆盖层对账报出未定性差异：逐件三方比对后归入滞后重镜像或外科合并，不整体重镜像（决策 D9）。回退没有做过演练：合并后未推送时，把主干指回合并前的提交再重新注入；已推送时要撤回，须带 `VENDOR_SYNC=1` 并与 `git merge-tree --write-tree` 的结果对账（与决策 D10 同一套核对），动手前先在一次性克隆里演练。

### 验收反例

入库子树对象不等于上游标签树 → 红例。任一枚补丁被跳过，或手改上下文后落位 → 红例。重生成补丁的增删行与原件不同、又不在「两处人工解决的冲突」与 757 的等价表达之内 → 红例。覆盖层对账 `--check` 报出定性表之外的差异 → 红例。版本当前值守门点名任何仍写 v1.0.1、v1.0.1-team.1、v0.8.40 或 0.8.40-studio.1 的当前值语句 → 红例。
