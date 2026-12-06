# 2026-12-06 宿主认证镜像机制的源头围栏

写给谁看：本仓 AI 会话与后续接手者，用来判断补丁 813 的代码位置为什么改、部署脚本为什么拒绝认证宿主、源码补丁技能文档为什么重写，以及守门测试凭什么钉住这三件事。

## 变更

宿主安装树 `~/.hermes/hermes-agent` 自 2026-12-06 起由宿主 `patches/overlay.py` 按认证镜像逐字节维护：镜像在树外构建，看门狗每 5 分钟把在用树比对并还原成镜像。本仓有三处与它相悖，本批逐一收口。

1. **补丁 813 把会话缓存写在判决之前。** `patches/813-hermes-host-hotfix-port.patch` 的 `approval/gate.py` 段把"守门模型批准后把命令模式写进本会话白名单"的代码块放在 `verdict = _smart_verdict(...)` 之前，被拒绝或转人工的命令模式也会进白名单。宿主侧已用一枚排在清单末尾的补丁纠正；本仓不改的话，下次 `--export-host-patch` 导出的覆盖补丁与宿主那枚纠正重复，而且套不上。本批把 813 的这一段改成缓存块位于 `if verdict == "approve":` 分支内、`_reset_denials(session_key)` 之后，并加一行注释写明它必须留在 APPROVE 分支内。改后这一段的后像与宿主在用的 `approval/gate.py` 逐字节一致（sha256 前 16 位 `7896938a4726ef67`）。813 的其余三段（`gateway/run.py`、`tools/calls.py`、`hermes_cli/followups.py`）不变。

2. **部署脚本仍可直写认证宿主。** `scripts/deploy-agent-runtime.mjs` 此前只拦"默认目的地"，显式目的地（`--runtime`、`RUNTIME_DEPLOY_TARGET`、`RUNTIME_DEPLOY_MANIFEST` 自带 target）与应急放行（`RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1`）都会写进宿主安装树。本批加一道拒写：`--apply` 的目的地落在认证宿主时（从目的地向上最多 3 级，某一级的同级 `patches/` 里同时有 `overlay.py` 与 `apply-source-patches.sh`），退出码 1、末行 `RESULT status=failed`，并指明两条替代通道（`--export-host-patch --write` 发布本仓面改动；宿主 SPECS 尾部登记做应急修复）。不带 `--apply` 的只读盘点不受影响，没有绕过开关。

3. **技能文档教的是相反的流程。** `team/skills/devops/hermes-source-patch-persistence/SKILL.md`（1.2.0）要求"完成即在源码树里 commit"、用 drift-check 脚本在标记缺失时就地重打补丁，与宿主提交围栏、单写者规则相反。本批重写为 2.0.0：按认证镜像流程讲清在哪儿改、怎样登记、验收看什么、功能丢了先查哪一步，并用一张对照表说明八种旧做法现在的对应做法；三处指向不存在文件的参考条目删去。`AGENTS.md` 规则 10 续写一段，写明认证镜像宿主上不得在安装树内改文件、提交、`ruff --fix`，部署脚本的拒绝，以及宿主热修的唯一入口。

`docs/DESIGN.md` 里"运行时部署到宿主有两条约束"一段改为三条：新增的一条写明认证镜像宿主拒绝直写、判据与两条替代通道。

新增守门测试 `scripts/__tests__/agent-patch-approval-smart-cache.test.ts`：把 `patches/series` 里触碰 `approval/gate.py` 的 agent 面补丁按序重放到受控基线（`git show HEAD:vendor/hermes-agent/approval/gate.py`），对拼合结果按缩进结构断言 `approve_session` 调用点落在 APPROVE 分支体内且排在 verdict 赋值之后；另用两段合成源码做变异探针，钉住分析器对"排在判决之前"和"落在分支之外"两种错位确实报错。拒写测试 4 例加在既有的 `scripts/__tests__/deploy-agent-runtime.test.ts`：显式目的地加 `--apply --force` 被拒且不落文件；默认目的地加应急放行被拒；同一清单写到没有登记文件的普通目录照常同步；认证宿主上的只读盘点放行。

同一文件顺带修一处收尾缺陷：`--export-host-patch` 的 `finally` 删除临时目录失败时抛未捕获异常，把结论行变成异常堆栈。现在带退避重试，仍失败只告警并留下路径。

验收口径：守门测试与拒写测试先红后绿；813 改后的后像与宿主在用文件逐字节一致；对真实宿主执行 `--apply --force --runtime ~/.hermes/hermes-agent` 被拒且树无变化；从本分支导出宿主覆盖补丁通过洁净室正放与反向校验。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 直接改 813 的这一段，不追加修正补丁 | 813 是 series 里最后一枚触碰 `approval/gate.py` 的补丁；宿主在用文件就是"813 旧段加宿主尾补丁"的结果，改 813 让本仓与宿主收敛成同一份内容 | 追加一枚修正补丁（否决：同一功能两枚补丁，退役要成对处理，且与宿主已有的纠正重复） |
| D2 | 守门测试按缩进结构断言调用点落在哪个分支 | 错位的本质是调用落在判决之前、分支之外；标记块存在与文本先后都表达不了分支归属，缩进分析对注释、空行、日志行的增减不敏感 | 文本断言"标记行号大于 verdict 行号"（否决：缓存块与 `if` 同缩进时文本顺序仍成立，查不出落在分支外） |
| D3 | 被测文件由重放 series 得到，基线取 `git show HEAD:` | 注入态 `vendor/` 是易变工作区，CI 与新 worktree 上不保证已注入；`HEAD:` 取的是受控基线 | 读注入态文件（否决：结果取决于注入时机） |
| D4 | 拒写的判据只看目的地，不留绕过开关 | 认证宿主上直写没有正确用法：写进去的文件 5 分钟内被还原，期间启动的进程会导入外来内容 | 只拦应急放行变量（否决：`--runtime ~/.hermes/hermes-agent` 与 `RUNTIME_DEPLOY_TARGET` 仍能直写） |
| D5 | 判据是两个登记文件同时存在 | `patches/overlay.py` 与 `patches/apply-source-patches.sh` 是宿主管线的两个组成文件；本仓 `patches/` 下没有这两个文件，两个同时存在才算，避免同名目录误判 | 起子进程调用宿主 `overlay.py status`（否决：依赖宿主 Python 与目录布局，测试和 CI 都要另造一套环境） |
| D6 | 只读盘点对认证宿主仍放行 | 只读盘点用来比对模板与宿主的差异，不写文件 | 一律拒绝（否决：失去比对手段） |
| D7 | 导出收尾删除失败只告警，不改导出结论 | 2026-12-06 三次导出（02:43、02:45、17:35）清理临时目录时报 `ENOTEMPTY`，残留在 `<工作目录>/h0/.git/objects/info`；不兜住时结论行变成异常堆栈 | 不改（否决：成功路径上补丁已写出却以异常退出，调用方无法凭退出码判断）。该分支没有自动化测试，要在删除期间并发写入才能构造；人工验证见「验证」第 6 条 |
| D8 | 技能文档整篇重写 | 旧文 333 行里要求 commit 的地方有 21 处、drift-check 3 处、`git apply` 23 处，流程与现行规则相反；旧文在 git 历史里 | 保留旧文、顶部加"以新规则为准"（否决：读者照流程执行时不会回头比对顶部声明） |
| D9 | 不改决策补丁副本与部署包里的三个 drift-check 脚本副本 | `runtime/hermes-records/decisions/`、`team/profiles/*/` 下的同名文件是归档记录与部署包内容，归部署包发版流程处理 | 同批修改（否决：`team/` 包同日有另一会话在途的发版批，改动会与它冲突） |
| D11 | 同批修订 `docs/DESIGN.md` 的运行时部署约束段 | 该段枚举部署脚本的约束；拒写是新增的第三条约束，不同批修订就与脚本行为不符（仓规：改一端必须同步消费者与守门测试） | 声明 `DESIGN_SYNC: none`（否决：设计文档与实现不一致） |
| D12 | 第三轮回归不在高负载下补跑，等负载回落且经用户同意后再以半并行、低优先级跑 | 前两轮的实测：全并行全量测试期间线上网关事件循环停顿超过 10 秒至少 12 次、客户端掉线；高负载下的结果也不可信（11 例超时失败都在本批改动面之外） | 立即重跑到绿（否决：机器上另有一套全量回归在跑，再跑一轮会继续拖垮网关）；不跑直接合并（否决：仓规要求合并前回归通过） |
| D10 | 回归矩阵不新增条目 | 新测试文件落在 `scripts/__tests__/`，由既有测试面的路径规则承接，见「验证」第 7 条 | 新增单文件条目（否决：已被承接时新增属冗余） |

## 验证

1. 守门测试先红后绿。修复前 `npx vitest run scripts/__tests__/agent-patch-approval-smart-cache.test.ts`：4 例里 1 例失败，失败信息是"缓存块必须整体排在 verdict 赋值（第 1167 行）之后：块 第 1152 行–第 1166 行，调用点 第 1163 行"，重放序列是 490 → 763 → 789 → 806 → 813；两个变异探针与正例通过。修复后同命令 4/4 通过。
2. 后像一致。上游基线依次套 490、763、789、806、新 813 的 `approval/gate.py` 段，与宿主在用文件 `cmp` 相同；813 其余三段与改前逐字节相同。
3. 拒写测试先红后绿。实现前 `npx vitest run scripts/__tests__/deploy-agent-runtime.test.ts`：两例拒写失败（脚本退出码 0，照常写入）；实现后全文件 23/23 通过。
4. 真机拒写。在 linked worktree 里执行 `node scripts/deploy-agent-runtime.mjs --apply --force --runtime ~/.hermes/hermes-agent`：退出码 1，末行 `RESULT status=failed`；之后宿主 `overlay.py verify` 仍是 `OVERLAY PASS`。这条命令就是此前强制部署写宿主树用的形式。
5. 导出通道（演练，不落宿主）。
   - 按宿主现有清单导出：失败。洁净室反向校验停在宿主补丁 `hermes-gateway-followup-dreaming-deferred.patch`（`agent/memory_dreaming.py` 与其测试套不上）。原因是这枚宿主补丁的 18 个文件与 series 的 763、786、788、789、791、792、806、813 全部重复承载，而 788、792 自 `ac444fb64` 起改动了 `agent/memory_dreaming.py` 及其测试。这与本批改动无关，但它意味着宿主下次重导出覆盖补丁之前必须先退役那枚宿主补丁。
   - 在临时副本的清单里退役那枚宿主补丁后再导出：H0 套上 39 枚宿主补丁，覆盖层差异 199 个文件（195 个整文件覆盖、4 个三方合并），`clean-room certified: 40/40 FORWARD + REVERSE OK`。候选补丁里 `approval/gate.py` 的后像与宿主在用文件一致；宿主尾补丁 `hermes-smart-approve-cache-after-verdict.patch` 在候选之上不再可套用，符合预期（缓存块已由 813 承载）。
6. 导出收尾。加固后两次导出（一次失败、一次成功）都正常收尾并打印 `RESULT` 行；系统临时目录里 `aistudio-export-patch-*` 残留数保持加固前的 3 个，没有新增。
7. 回归矩阵登记。`discoverUncovered(loadMatrix(ROOT), […git ls-files 的清单, scripts/__tests__/agent-patch-approval-smart-cache.test.ts])` 返回 `[]`，新测试文件由既有测试面的路径规则承接；守门测试 `scripts/__tests__/regression-matrix.test.ts` 27/27 通过。
8. 注入全量重放。补丁内容变化后增量注入被拒（`813-hermes-host-hotfix-port.patch 内容变化（sha256 不符）`），按提示执行 `npm run clean && npm run inject`：`[inject] done（status=complete）`，rc=0；注入态 `vendor/hermes-agent/approval/gate.py` 的缓存块位于判决之后。目标测试合计 66/66 通过（新守门测试 4、部署脚本 23、回归矩阵 27、文档索引 10、技能内容回收 2）。
9. `npm run regress -- --scope merge`，共三轮，如实记录：
   - 第一轮（提交 `afe4bf0c9`，23:51–00:09，起始 1 分钟负载 42）：16 面里 15 面通过。vitest 面 1344 个文件通过、1 例失败：`custom/__tests__/aistudio-technical-whitepaper.test.ts` 报 `docs/DESIGN.md:2097-2138 的起始行是「」`。原因是本批给 `docs/DESIGN.md` 第 5 章加了 5 行，技术白皮书三处证据出处的行号随之偏移。已把白皮书三处引用与该测试的落点表一起顺延（`1932-2090`→`1932-2095`、`2097-2138`→`2102-2143`、`2140-2267`→`2145-2272`），单跑该文件 6/6、使用手册测试 51/51 通过。同一轮另有一条 `Timeout calling "onTaskUpdate"`（测试框架的进程间调用超时）。
   - 第二轮（00:12–00:31，`--axis vitest`）：与另一会话 00:16 起跑的 `--scope full` 回归重叠，1 分钟负载 111 升到 174。9 个文件 11 例失败，报错是 `Test timed out`、`Hook timed out`、`spawnSync /bin/sh ETIMEDOUT`，涉及 secaudit、workbench、r6-heldout、ia2、overlay-pristine-replay，都不在本批改动面上，且第一轮通过；外加同一条框架超时。
   - 第三轮未跑。前两轮都让线上网关受影响（见第 11 条），机器上另有一套全量回归在跑；等负载回落并经用户同意后，以半并行（`VITEST_MAX_FORKS=4`）、低优先级（`nice`）复跑，结果回填到本条。
10. `node scripts/governance-lint.mjs --budget`：`governance-lint: 0 problem(s), 43 warning(s)`，rc=0（告警是 `decisions.jsonl` 存量行缺字段，与本批无关）。`node scripts/merge-invariants.mjs --check`：生成文档索引（`node scripts/maintenance/gen-doc-indexes.mjs --write`，863 份规格）后通过：`merge-invariants: pass`（release-manifest、docs-index、l2-parity、receipts 四项通过；qgate-health 因本 worktree 没有 qgate 构建产物而跳过），rc=0。

11. 运行影响（如实记录）。两轮回归期间，线上网关的日志出现至少 12 次 `ws write slow (loop stalled >10.0s)`，第一次在 23:51:54，即第一轮开始后 23 秒；TUI 客户端多次 `WebSocketDisconnect`，Matrix 适配器 4 次 `sync error`。网关进程没有重启（仍是 14:40 启动的那个），健康接口在负载下要 2 到 16 秒才返回。结论：在这台同时跑线上网关的机器上，全并行的全量测试会把它的事件循环饿住。

未做与未验证：合并到主干、推送到远端、宿主侧重导出覆盖补丁并退役两枚宿主补丁，都不在本批执行，等用户指令；D7 的告警分支没有自动化测试；部署包 `team/patches/apply-source-patches.sh` 仍是旧的就地重放管线，不在本批范围。

## 设计文档影响

DESIGN_SYNC: touched

- `docs/DESIGN.md`：第 5 章里"运行时部署到宿主（`scripts/deploy-agent-runtime.mjs`）"一段，约束由两条改为三条，新增第三条（认证镜像宿主拒绝直写：判据、覆盖的目标选择方式、无绕过开关、只读盘点照常、两条替代通道），并指向本规格。

其余三份设计文档不含部署脚本或宿主安装树的段落（逐个 grep `deploy-agent-runtime|runtime-deploy-shadow|单载体|宿主安装树|ALLOW_HOST_WRITE|export-host-patch`，命中 0），无需修订。

## 任务卡

### 完成条件

补丁 813 的会话缓存块位于 APPROVE 分支内并有守门测试；部署脚本对认证宿主的 `--apply` 一律拒绝并有测试；技能文档与 `AGENTS.md` 规则 10 与宿主现行机制一致；规格四段齐全并通过 L2 钩子。

### 输入与来源

宿主认证镜像机制的设计与验收（宿主 `patches/OVERLAY.md`）；2026-12-06 宿主上"缓存块排在判决之前"的实测（`tests/approval` 3201 例，32 例失败降到 29 例）；AIStudio 会话在宿主树里提交并 `ruff --fix` 的事故记录；本仓规格 2026-12-03-host-single-carrier-overlay-patch（方案 A）。

### 工作流边界

只在分支 `fix/host-certified-image-source-fence` 与它的 worktree 内改动；不改 `vendor/`、不改注入态；不合并主干、不推送；不写宿主安装树；不改 `team/` 部署包内容与决策归档。

### 工具与副作用

`vitest`、`npm run regress -- --scope merge`、`node scripts/deploy-agent-runtime.mjs --export-host-patch`（只导出到临时路径）。副作用限于 worktree 与系统临时目录；对宿主只做只读读取与一次被拒的写入尝试。

### 结果与证据

改动文件：`patches/813-hermes-host-hotfix-port.patch`、`scripts/deploy-agent-runtime.mjs`、`scripts/__tests__/deploy-agent-runtime.test.ts`、`scripts/__tests__/agent-patch-approval-smart-cache.test.ts`、`team/skills/devops/hermes-source-patch-persistence/SKILL.md`、`AGENTS.md`、本规格。证据是「验证」各条列出的命令输出。

### 异常与恢复

回归或守门测试失败时不合并，在本分支修正；需要撤回时按文件回退本批提交即可，宿主侧没有需要回滚的写入。

### 验收反例

把 813 的缓存块放回判决之前，守门测试必须报"缓存块必须整体排在 verdict 赋值之后"；把缓存块挪到与 `if` 同缩进，必须报"必须落在 APPROVE 分支体内"；去掉部署脚本里的拒写，两例拒写测试必须因退出码为 0 而失败。
