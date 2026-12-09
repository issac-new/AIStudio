# 2026-12-09 批一·止损与假绿：高风险写面默认拒绝、证据与发布清单不再假绿、干跑与安装不破坏现状

## 背景

全面复盘（2026-12-09，只读审计＋动态探针）对 AIStudio 与 swarm-yuan 的设计与实现定了六项结果契约：授权、证据、发布、任务与规格、生成器生命周期、复杂度。用户批准分三批实施，本规格是批一，只做止损与假绿两类问题，每条都用探针实证过，不是读代码猜的：

- **普通登录用户能触发进程执行、合并推送和任意目录生成**。平台路由政策的默认拒绝只覆盖 6 个受管路由器；orgloop、runtime-verify、skillgov 挂在认证之后却不在受管清单里，任何登录用户都能调 `POST /api/hermes/orgloop/merge-run`（在共享检出里切分支、合并、推送，并同步阻塞服务进程）和 `POST /api/skillgov/generator/run`（对任意绝对路径跑生成器）。
- **矩阵档位凭据可跨档位读取**。`GET /api/matrix/gateway-credentials?profile=<名>` 不检查调用者对该档位的归属，持有自己档位令牌的普通用户可以取到 orchestrator 档位的 Matrix 访问令牌。
- **Outcome 的归属与双签可伪造**。创建合同只证明根任务存在，不证明与创建者有关，且责任人字段可填他人；结算与冻结修订的「验证责任人联签」只比较请求体里的字符串是否等于 `verificationOwnerId`，责任人自己填上即过。
- **「旧成功＋新失败」判成通过**。交付证据先按记录顺序判 `launchOk` 再取最新，最新一次失败被更早的成功盖住，返回 `ok:true`。
- **发布清单错绑而校验全绿**。`RELEASE-MANIFEST.json` 里没有 v1.0.29 条目；现存 `v1.0.30-overlay` 条目的提交与树其实是 v1.0.29 的（`9023b338f`，版本 1.0.29-overlay），真正的 v1.0.30（`c4015d2a3`）没有记录。校验器只查字段在不在、像不像十六进制，照样打印「四模块对账全绿」。
- **治理脚本经符号链接目录调用时静默退出**。13 个脚本的直跑判定是 `process.argv[1] === fileURLToPath(import.meta.url)`；本仓检出路径 `/Users/cuishi/lab/AIStudio` 是指向 `/Volumes/nvme2230/home-lab/AIStudio` 的符号链接，两侧路径不等，主函数不执行、退出码 0、零输出。
- **干跑写项目、安装失败不回滚**。swarm-yuan `--upgrade --dry-run` 承诺项目零写入，非 lite 档仍向项目写 `.swarm-yuan/hooks/`；安装器把旧版移走后，复制失败或源树缺 `SKILL.md` 时直接返回，旧版留在备份目录、原位为空。

## 变更

### 1. 四个高风险域进平台路由政策（未登记写面默认 403）

现状：`vendor/hermes-studio/packages/server/src/bootstrap/routes.ts:458` 的受管清单只有 4 个路由器；orgloop（659）、runtime-verify（661）、skillgov（674、675）挂在认证之后但不在清单里。

改动：新增补丁 `patches/832-studio-platform-route-manage-highrisk.patch`（series 登记在 758 之后），把 `orgloopRouter`、`runtimeVerifyRoutes`、`skillgovGeneratorRoutes`、`skillgovStoreRoutes` 加进受管清单；`registries/server/platform-route-policy.ts` 逐条登记 27 条政策，头注的边界声明同步改写。

| 域 | 限超管的写端点 | 登录即可的端点 |
|---|---|---|
| orgloop | 闸修复登记与迁移、合并执行、清障裁定与豁免、密钥台账整表替换（6 条） | 台账与待办读面（5 条） |
| runtime-verify | 小程序、浏览器、服务冒烟、证据核查四个执行端点 | 健康与校验器读面（4 条） |
| skillgov 生成面 | 生成器执行、任意目录扫描 | 失败归因、最新扫描、生成器状态（3 条） |
| skillgov 存储面 | 角色映射表（它本身是授权表） | 角色映射与经验读面（2 条） |

未登记的新写路由在这四个域里启动即抛（已有对账）或请求即 403。客户端不改动：`SkillgovSection.vue` 与 ia2 治理页已有的失败提示会原样显示「需要平台超级管理员权限」。

验收：普通角色调 27 条里的每条超管端点得 403，超管放行；读面未登录 401、登录放行；注册表与路由栈双向一致的既有测试扩到 10 个路由器后仍通过。

### 2. orgloop 合并改在临时工作树里异步执行

现状：`custom/server/orgloop/orgloop-controller.ts:101-129` 在 `ORGLOOP_REPO_ROOT` 指向的共享检出里执行 `checkout -q -B <目标> origin/<目标>`、合并、推送，全程 `execFileSync`，每个 git 调用最长阻塞服务进程 120 秒。

改动：合并改为四步——`git worktree add --detach <临时目录> origin/<目标>`、异步 `execFile` 在临时树里 `merge --no-ff`、从临时树 `push origin HEAD:<目标>`、无论成败用 `git worktree remove --force` 收走临时树（只走 git 通道，不裸删目录）。加三道闸：进行中再调得 409 `merge_in_progress`；总时限默认 300 秒（`ORGLOOP_MERGE_TIMEOUT_MS` 可调），超时终止并收走临时树；失败返回 409 并附冲突文件清单。共享检出的分支、索引、工作区不再被触碰。

验收：临时裸仓夹具里，成功合并后源克隆的 `HEAD`、分支指向与 `git status` 输出同执行前逐字节相同，裸仓目标分支多出合并提交；冲突分支返回 409 且裸仓目标分支未动；进行中的第二次调用返回 409；服务进程在合并期间仍能响应请求。

### 3. skillgov 的目录边界与落点修正

现状：`custom/server/skillgov/skillgov-controller.ts:139-185` 只校验 `projectDir` 以 `/` 开头且存在；把技能目录当「技能根」传给生成器，产物实际落到 `<落点>/<技能名>`（多一层）；`linkEngineSkill`（44-63）遇到指向别的项目的同名链接会直接改指。

改动：
- 新增路径判据 `resolveProjectDir`：解析真实路径后，落在受保护根之内一律 400。受保护根＝`~/.hermes`（含认证宿主安装树）、`~/.zcode`、`~/.agents`、`~/.claude`、本仓 `vendor/`。配置了 `SKILLGOV_PROJECT_ROOTS`（冒号分隔）时还必须落在其一之内。
- 生成器的目标参数改传技能目录的父目录（生成器自己会拼技能名）；生成后校验 `<落点>/SKILL.md` 存在，不在则 502 并报告实际扫描到的落点。
- 指定 `targetDir` 时对它的父目录走同一判据。`POST /scan` 的 `roots` 同样过判据，落在受保护根的条目剔除并在响应里列出。
- `linkEngineSkill` 只在现有链接指向同一项目之内时才改指；指向别处返回 `engine_link_foreign`，不动链接。

验收：`projectDir` 经符号链接指向 `~/.hermes/...` 的请求得 400 且宿主树零变化；默认落点生成后 `<项目>/.claude/skills/<名>/SKILL.md` 在位；指向别的项目的引擎链接保持原样。

### 4. 技能扫描的判级不被截断改写；执行闸门查询失败即拦

现状：`custom/server/skillgov/skill-scan.ts:199-205` 先把发现截到 32 条再判级，第 33 条高危被丢弃后结论可能是「安全」；`skill-guard-hook.ts:99-113` 在开启强制时查不到最新判定就放行。

改动：判级用全部发现，返回的 `findings` 仍截到 32 条并新增 `findingsTruncated` 标记；执行闸门在 `SKILLGOV_ENFORCE=1` 且查询抛错时拦截并给出原因，未开强制时维持放行。

验收：33 条高危（第 33 条是 high、前 32 条是 low）的夹具判 `dangerous`；强制模式下查询抛错时技能调用被拦。

### 5. 矩阵档位凭据按归属下发；切换器带上登录令牌

现状：`custom/server/matrix/routes.ts:148-206` 的 `?profile=` 分支只验档位名合法，不验调用者归属。客户端 `custom/client/matrix-chat/stores/account-switcher.ts:110-146` 两处用裸 `fetch`，不带登录令牌，服务端会话软闸恒判未登录（回 `limited`），所以档位切换现在恒报「档位未配置」——这条链实际是坏的。

改动：
- 服务端：`hasValidStudioSession`（25-51）改为返回登录主体（用户名、角色、状态）或空；`?profile=` 分支要求 `canAccessProfile(主体, 档位)`，不满足返回 403 `profile_forbidden`。无参分支维持现行口径（回环四闸加有效登录会话即下发网关档位凭据，设计正本 4.9 节）。
- 客户端：`fetchProfileCredentials`、`switchActiveProfile` 改走 `authFetch`；`switchActiveProfile` 只有 403 才降级为 `skipped_forbidden`，其他失败抛错、不写本地凭据、不整页刷新；403 映射为「无权切换到档位 X」。`matrix-client.ts:31-45` 的凭据桥接同改 `authFetch`。

验收：普通用户带自己的有效令牌请求他人档位得 403、请求自己同名档位得凭据、超管任意档位得凭据；切换器单测覆盖「带令牌」「档位切换 500 不再被当成权限不足」。

### 6. Outcome 的根任务归属与两段式联签

现状：`outcome-controller.ts:872-935` 创建时只调 `verifyRootTask(rootTaskId)` 证明任务存在（`kanban-resolution.ts:286-290`），`ownerPersonId` 可填任何在册人员；`PUT /:id`（957-1015）与 `POST /:id/settlement`（1482-1643）的联签判据是比较请求体字符串（`settlement.ts:243-258`）。

改动：
- **根任务归属**：`verifyRootTask` 增加发起人参数。非超管发起人必须是根任务的 `created_by` 或 `assignee`，且提交的 `ownerPersonId` 必须等于发起人（替他人建合同只能由超管做）；不满足返回 422 `ownership_unavailable` 并写明原因。看板的 `assignee` 列存的是档位名，所以负责人按发起人的登录名或档位名单认（与看板可见性判据同口径）；板库缺这两列或都对不上，按无关系处理。板库为空（不可证明）时的既有口径不变。
- **两段式联签**（结算与冻结修订共用一套）：责任人发起后，服务端把提案写进追加式事件账（新事件类型 `cosign_proposed`），返回 202 与提案号，合同状态不变；验证责任人用自己的登录身份调新端点 `POST /:id/co-sign { proposalId }`，服务端重跑全部校验后落账，记 `cosign_recorded` 事件，结算正身的 `coSignedBy` 取联签人的服务端身份。请求体里的 `coSign` 字段一律忽略。
- **提案的有效期**：提案记下它所基于的合同版本。联签时合同版本已经前进（责任人改过合同、换过人），或责任人又提交了新提案，旧提案返回 409 `proposal_stale`，须重新提交。同一提案号重复联签返回 200 并带原结果，不重复落账。
- **读面**：新增 `GET /:id/co-sign` 返回当前待联签提案；合同详情（`GET /:id`）附同一份 `pendingCoSign`。提案内容（裁决、理由、修订补丁）只给责任人与验证责任人，其他登录人只见提案号与种类。
- 客户端：`custom/client/kanban/api/outcome.ts` 增联签调用与待联签读取；结算面板在责任人提交后显示「待验证责任人联签」，验证责任人看到提案内容与联签按钮，读不到提案内容时不给按钮（不盲签）。

验收：非责任人建合同得 422；责任人自填 `coSign` 得 202（待联签）而非直接结算；验证责任人联签后状态到 `settled` 且 `coSignedBy` 是联签人；非验证责任人联签得 403；冻结修订同形态四例。

### 7. 交付证据先取最新记录再判

现状：`custom/server/delivery-contract/evidence.ts:66-132` 在取最新记录（119-122）之前就按每条记录判 `launchOk`（106-109）。

改动：按（证据种类、主体键）取最新一条，只对它判成败；主体键取记录的 run 或 task 标识，两者都没有时退回按种类取最新。

验收：「旧成功＋新失败」夹具返回 `ok:false` 且问题指向最新一条；「旧失败＋新成功」返回 `ok:true`；既有 8 例不变。

### 8. 发布清单恢复 v1.0.29、补记 v1.0.30，校验器加结构核验

现状：`RELEASE-MANIFEST.json:241-248` 的错绑条目；`scripts/verify-release-manifest.mjs:209-227` 只查字段在不在。

改动：
- 该条目的 `id`、`tag` 改回 `v1.0.29-overlay`；新增 `v1.0.30-overlay`（提交 `c4015d2a39b76a18c94bb34943319dc5175b60f9`，树 `c383884cded67565795ae0ea6d3e22603c56bb8c`，日期 2026-12-09）。
- 校验器对每条批次加三项核验：`id` 与 `tag` 相同；`id` 形如 `v<语义版本>-overlay`；提交对象在本仓时，该提交 `package.json` 的版本等于 `id` 去掉首字母 `v`，且 `提交^{tree}` 等于 `treeHash`。提交对象不在本仓按失败处理（发布核对时全量历史在场，不在场就是异常）。

验收：把条目临时改回错绑形态时校验器非零退出并点名条目；三条新核验各有一例正例一例反例；修正后的清单校验通过。

### 9. 脚本直跑判定统一比较真实路径

现状：13 个脚本（`governance-lint`、`merge-invariants`、`qgate-health`、`release-evidence`、`gen-doc-indexes`、`recurrence-report`、`mutation-probe`、`test-classify`、`coverage-changed`、`capability-matrix`、`audit-sample`、`maintenance/hrgov-seed`、`make-incremental-package`）的直跑判定在符号链接路径下恒假。

改动：各入口改为比较 `realpathSync` 之后的路径（取不到时按非直跑处理）。不新增共享脚本文件——机制预算的脚本上限须等于在册数——判定写法由守门测试单点定义。

验收：守门测试断言 `scripts/` 下每个带直跑判定的文件都是真实路径写法，并以子进程经符号链接目录调用 `governance-lint.mjs --budget`，输出非空且与真实路径调用的退出码一致。

### 10. 打包脚本不再吞掉清理失败

现状：`scripts/build-dmg.mjs:45-64` 捕获 `inject.mjs --clean` 的非零退出后打印一句就继续，随后无条件还原 `vendor/`。

改动：清理非零即中止并转述 `inject.mjs` 的原因（例如 8647 端口被占），还原 `vendor/` 只在清理成功后执行。

验收：源码断言「清理失败后继续」的分支不存在；既有打包测试不变。

### 11. swarm-yuan 干跑零写入；安装失败回滚

现状：`skills/swarm-yuan/scripts/generate-skill.sh:2244-2256`（`_fg_render_l2_kit`）向项目写 `.swarm-yuan/hooks/`，干跑路径没有守卫；`install.sh:415-423` 两处失败分支不恢复备份；`tests/test-r118-install-hardening.sh:483-500` 的暂存用例排在 `exit` 之后，从未执行。

改动：
- 干跑时跳过 `_fg_render_l2_kit` 与一切对项目目录的写入；新增 `tests/test-upgrade-dryrun-zero-write.sh`，对 standard 与 compliance 两档各做一次「整个项目目录」的前后快照比对（既有用例只比技能目录），登记进 `tests/index.tsv`。
- 安装器两处失败分支先恢复备份再返回；把不可达的暂存用例移到 `exit` 之前，新增「复制失败后旧版仍在原位」用例。

验收：干跑前后项目目录快照零差异；复制失败、缺 `SKILL.md` 两例里旧版 `SKILL.md` 内容原样在位；既有安装加固用例全部仍过。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | Outcome 写面本批不进路由政策 | 政策只有公开、登录、档位、超管四档，表达不了「按合同归属」；登记成登录档等于现状，登记成超管档会把结果责任人全部锁死 | 归属漏洞改在域内授权修（变更 6）。备选「登记为超管」被否；未登记写面默认拒绝的扩展留批二 |
| D2 | orgloop、skillgov、runtime-verify 的写面一律限超管 | 三者都是进程执行、合并推送或授权表改写，已批设计的口径是「默认限超管」；按归属授权需要这三个域先有归属模型，现在没有 | 单超管桌面部署无感；多用户部署里普通角色点这些按钮会看到 403 提示 |
| D3 | 合并用临时工作树而不是 `GIT_WORK_TREE` 环境切换 | 工作树是 git 自己登记的，收走走 `git worktree remove`，符合「清理只走 git 通道」的仓规 | 临时树注册在目标仓的 `.git/worktrees` 下，进程被杀会留残注册；下次执行前先 `git worktree prune`（只清目录已不存在的注册） |
| D4 | 联签提案写进追加式事件账，不给合同加字段 | 事件账本来就是合同的事实记录，带哈希链；「当前待联签提案」取最新一条未被联签的提案 | 读面多一次事件查询；备选「合同加 pendingCoSign 字段」要动合同结构与全部投影，被否 |
| D5 | 档位凭据越权返回 403，未登录仍返回 200 加 `limited` | 会话过期是常态，不该弹错误；越权不是常态，必须让调用方和用户看见 | 客户端要区分两种形态 |
| D6 | 发布批次的提交不在本仓时校验器按失败处理 | 发布核对在完整历史上执行，缺对象说明环境不对 | 浅克隆里跑 `release:check` 会失败——它本就不该在浅克隆里跑 |
| D7 | 直跑判定不抽共享文件，改由守门测试单点定义写法 | 机制预算要求新增脚本配对退役一项，本批没有可退役的脚本 | 13 处同形代码；备选「新增 `scripts/lib/` 文件并抬预算」被否 |
| D8 | 矩阵无参凭据分支维持现行口径 | 设计正本 4.9 节明文规定其信任域是回环四闸加有效登录会话，改它属于设计变更 | 任何登录用户仍可取到网关档位的 Matrix 令牌，是否收紧单列待裁决 |
| D9 | 一批一个规格，批二、批三各自另立规格 | 批次独立验收、独立合并；伞形规格会被三批反复改写 | 无 |
| D10 | 实施由主会话串行完成 | 规格、收据、索引、补丁序号是共享状态，并行子代理会在这些文件上互相覆盖；上一轮子代理已撞过用量上限 | 耗时更长；测试与探针按文件并行跑 |
| D11 | 提案是否过期只看合同版本，不给提案加状态字段 | 提案存在事件账里，账只追加；「基于的版本 ≠ 当前版本」或「不是最新一笔」就是过期，判据可从账上重算，不引入第二份状态 | 责任人改任何一个字段（哪怕与提案无关）都会让待联签提案作废，须重新提交；备选「按提案内容判是否仍适用」要逐字段比对补丁，被否 |
| D12 | 根任务负责人按发起人的登录名或档位名单认 | 看板 `tasks.assignee` 列存的是档位名不是登录名，看板可见性判据（`overview-access.ts`）也是按档位名对 `user_profiles`；只比登录名会让所有普通用户都证明不了关系 | 板库缺创建人与负责人两列时按无关系处理，普通角色建不了合同，只能由超管建 |

## 验证

实施后回填读数；下列每项要么有读数，要么明写未做。

- [ ] 变更 1：`custom/server/platform/__tests__/route-policy.test.ts` 通过数与新增负例数；10 个路由器双向一致
- [ ] 变更 2：orgloop 隔离合并夹具四例读数
- [ ] 变更 3、4：skillgov 测试目录读数；符号链接指向宿主树的负例
- [ ] 变更 5：矩阵路由测试与客户端切换器测试读数；真实浏览器走查档位切换（或明写未做）
- [ ] 变更 6：Outcome 测试目录读数；结算面板真实浏览器走查（或明写未做）
- [ ] 变更 7：证据测试读数，含「旧成功＋新失败」
- [ ] 变更 8：校验器测试读数；变异探针（改回错绑形态必须红）
- [ ] 变更 9：经符号链接目录与真实路径调用 `governance-lint.mjs --budget` 的输出比对；变异探针（撤掉真实路径比较必须红）
- [ ] 变更 10、11：打包脚本源码断言；swarm-yuan 干跑快照零差异；安装回滚两例；`index.tsv` 登记守卫
- [ ] 整机：`npm run regress -- --scope merge` 读数；`npm run typecheck:harness`
- [ ] 工作树基线：注入后 `npm run regress -- --axis vitest` 读数

## 任务卡七项

### 业务完成条件

- 普通登录用户对变更 1 表里的 27 条超管端点全部得 403，合法超管路径不受影响。
- 「旧成功＋新失败」的证据判定必须失败；发布清单结构校验能抓到当前的错绑形态。
- 干跑对 standard、compliance 两档的整个项目目录快照不变；安装故障注入后旧版可运行且在原位。
- 矩阵档位切换对本人档位与超管恢复可用，对他人档位明确拒绝。

### 输入与来源

- 全面复盘报告与动态探针结论（2026-12-09 会话审计；探针目录在仓外 `/tmp`，不入库）。
- 设计正本 `docs/DESIGN.md` 4.9 节（本机凭据端点信任域）与 6.3 节（路由政策注册表）。
- 既有规格先例：`2026-12-08-gateway-credentials-auth-gate`、`2026-12-08-merge-commit-vendor-guard`。

### 工作流边界

- 只改本仓；上游行为只经 `patches/` 与 series；不碰认证宿主 `~/.hermes/hermes-agent`。
- 工作树 `.claude/worktrees/fix-retro-batch1-stop-loss`，分支 `fix/retro-batch1-stop-loss`，自 `origin/main`（`02bd4cf27`）起。
- 不推送远端；合并到本地主干用 `--no-ff`。

### 工具与副作用

- 读写 `custom/`、`registries/`、`patches/`、`scripts/`、`skills/swarm-yuan/`、`docs/`。
- 动 `vendor/` 只走注入态临时改＋存补丁＋还原＋重放。
- 测试夹具里的 git 仓库全部在系统临时目录，不触碰真实仓库与远端。

### 结果与证据

- 守门测试与目标测试读数回填到「验证」节；每条新增守门带变异探针结论。
- 合并前回归档读数。

### 异常与恢复

- 补丁重放失败：按注入失败逐枚定位，不在 `vendor/` 留脏态。
- 合并冲突在工作树内变基解决；测试红先分存量红与本批引入，存量红单列不掩盖。
- 回滚＝`git reset --keep <合并前主干>`，本批不迁移任何数据。

### 验收反例

- 普通用户带有效令牌请求他人档位凭据：必须 403，不得 200 带 `accessToken`。
- 责任人在请求体里自己填 `coSign=验证责任人`：必须 202 待联签，合同不得变 `settled`。
- 非根任务创建人或负责人创建合同：必须 422。
- 33 条发现里只有第 33 条高危：必须判 `dangerous`。
- 清单条目 `id=v1.0.30` 而提交的版本是 1.0.29：校验器必须非零退出。
- 经符号链接目录调用治理脚本：不得零输出退出 0。
- 非 lite 档干跑：项目目录不得多出 `.swarm-yuan/hooks/`。
- 安装时源树缺 `SKILL.md`：原位旧版必须原样可读。

## 设计文档影响

DESIGN_SYNC: touched（docs/DESIGN.md）

- docs/DESIGN.md 999-1001 行（4.6 节结果合同段）：结算双签与冻结修订联签改为「责任人发起提案、验证责任人以本人身份联签」两段式；根任务归属写明创建人或负责人。
- docs/DESIGN.md 1879-1882 行（4.9 节本机凭据端点段）：补「按档位名取凭据须对该档位有归属」。
- docs/DESIGN.md 2320 行（6.3 节平台身份核心行）：受管路由器 6 个改 10 个，并列出 orgloop、runtime-verify、skillgov。
