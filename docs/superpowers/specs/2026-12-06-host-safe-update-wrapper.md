# 2026-12-06 hermes 安全更新包装脚本

写给谁看：维护宿主 `~/.hermes` 的人、执行宿主更新的会话、评审本批改动的人。读完你能判断：这个脚本为什么存在、九个阶段各做什么、哪里与原设计不同以及凭什么是这样、怎么验收、什么情况必须人工介入。

主旨：把一次 `hermes update` 关进可回滚的事务。先停看门狗、持树写锁、把检出树还原成发行版纯净态，再更新、重放认证镜像、验证，等回合归零后用官方命令重启网关；任何一步不达标都回到回滚点并留下回执。

## 变更

1. **新增脚本** `team/skills/devops/hermes-gateway-operations/scripts/host-safe-update.sh`。入口默认是预演（只读预检并打印阶段清单），带 `--apply` 才动宿主。路径与命令全部取自环境变量，测试用临时目录替换：

   | 变量 | 默认值 | 用途 |
   |---|---|---|
   | `HSU_HOME` | `$HOME/.hermes` | 其下有检出树 `hermes-agent`、`patches`、`bin`、`logs`、镜像库 `cache/overlay-certified`、控制套接字 `gateway.sock` |
   | `HSU_HERMES` | `hermes` | hermes 命令 |
   | `HSU_PYTHON` | `python3` | 读镜像清单、探测内核锁、读进行中的回合数 |
   | `AISTUDIO_ROOT` | 不设 | 给了就做仓内基线核对 |
   | `HSU_MIN_FREE_GB` | `10` | 检出树所在盘的最小可用空间（GB） |
   | `HSU_LOG_DIR` | `$HSU_HOME/logs/safe-update` | 每次运行落一个 `<时间戳>/` 目录 |
   | `HSU_DRAIN_MAX_WAIT` | `600` | 等进行中的回合归零的上限（秒） |
   | `HSU_DRAIN_POLL` | `5` | 读回合数的间隔（秒） |
   | `HSU_RESTART_WAIT` | `180` | 等 `gateway restart` 命令返回的上限（秒） |
   | `HSU_STATUS_WAIT` | `60` | 重启后确认 `gateway status` 的上限（秒） |

   旗标：`--dry-run`（默认）、`--apply`、`--skip-update`、`--allow-partial`、`--allow-baseline-mismatch`、`--allow-untracked`、`-h`。

   退出码：`0` 成功；`1` 用法错误；`2` 预检拒绝（零写操作）；`3` 执行失败（已回滚，或失败发生在改动之前）；`4` 树已更新并认证，但有一步要人工跟进（网关未重启或未确认、看门狗没能恢复）。

回滚的顺序：树先还原成此刻 HEAD 的纯净态 → 切回回滚点 → 再还原成回滚点发行版的纯净态 → 把镜像库的 `current` 切回回滚点镜像 → `overlay.py restore`。任何一步失败都不再往下做，回执里写明停在哪一步。

   每次执行在一个运行目录里留 `run.log`（阶段日志）、`update.log`、`pipeline.log`、`drain.log`、`restart.log`、`status.log`、`pristine-deleted.txt` 和 `receipt.json`（各阶段结果与耗时、回滚点、新 HEAD、回滚结果）。

2. **新增测试** `team/tests/test_host_safe_update.py`。临时目录搭一套宿主：`HSU_HOME` 下的 git 检出树（一个发行版标签、一个由补丁新建的文件模拟覆盖层）、假的 `overlay.py`（按树的真实状态回答 verify，记录被调用的子命令）、假的 `apply-source-patches.sh`（像真管线一样自己取树写锁、在尾段把看门狗装回去）、假的 `pre-update-quiesce.sh`、PATH 最前面的假 `hermes`（像真更新器一样在退出时把看门狗装回去，像真 `gateway status` 一样在网关没运行时也返回 0）、一个真的 unix 套接字网关应答 `active-work`。假管线的镜像号按输入区分（与真工具同口径：基座提交加补丁指纹），失败的那次产物不会覆盖掉回滚点镜像；假 `gateway status` 在重启后可以指定头几次读数仍报旧进程号，模拟真机的异步重启。

3. **技能文档** `team/skills/devops/hermes-gateway-operations/SKILL.md` 新增一节「安全更新（上游发版后）」，frontmatter 版本按既有进位规则升一个 minor：`1.1.0` → `1.2.0`（先例：2026-12-05 新增小节时 `1.0.0` → `1.1.0`）。小节写明预演、演练、真实更新三条命令，逐条列出预检拒绝的原因与处理、退出码 3 与 4 各自的含义、两个时序事实、日志与回执的位置，并写明本脚本尚未在真实宿主上实跑。

4. **宿主侧零改动**。本批对 `~/.hermes` 只读取证，不改、不删、不执行其中任何脚本。

### 九个阶段（`--apply`）

| 阶段 | 做什么 | 不达标时 |
|---|---|---|
| 0 预检（只读） | 四个宿主脚本在位；无在途更新；`overlay.py status` 的 verify 为 PASS；HEAD 在发行版标签上；可用空间达标；基线核对；非镜像未跟踪文件核对 | 退出 `2`，零写操作 |
| 1 停看门狗 | `pre-update-quiesce.sh stop` | 退出 `3` |
| 2 取树写锁 | `gate_take_lock`，退出路径必放锁 | 退出 `3` |
| 3 记回滚点 | 当前 HEAD、`git describe` 读数、镜像 id | 退出 `3` |
| 4 还原纯净 | `git reset --hard <发行版提交>`；只删「镜像清单里 `kind=created`」的文件（清单读不到时改用 SPECS 里各补丁新建的路径）；核对 `git status --porcelain` | 回滚后退出 `3` |
| 5 更新 | `hermes update --yes --no-gateway-restart`，stdin 接 `/dev/null`；日志里出现储藏或中断字样也算失败；更新器退出后**再停一次看门狗** | 回滚后退出 `3` |
| 6 管线 | **先放锁**，再 `OVERLAY_TRIGGER=safe-update bash apply-source-patches.sh`，**返回后取回锁**（自己仍持有也算取到，随后的分类会判出管线没跑） | 回滚后退出 `3` |
| 7 验证 | `overlay.py status` 的 verify 为 PASS（带 `--allow-partial` 时 PARTIAL 也算过）；HEAD 等于新发行版提交；仓内基线等于新版本 | 回滚后退出 `3` |
| 8 重启网关 | 读进行中的回合数并等它归零；`hermes gateway restart`；确认 `gateway status` 在运行且进程号已变（重启是异步的，进程号没变先继续等，到上限才判没有生效） | 不回滚，退出 `4` |
| 9 收尾 | 放锁、`pre-update-quiesce.sh start`、写回执 | 退出 `4` |

### 验收条件

- GIVEN 宿主有更新标记、verify 不是 PASS、或可用空间低于阈值，WHEN 以 `--apply` 运行，THEN 退出码是 `2`，假的看门狗脚本、假 hermes、假管线一次都没被调用，`HSU_HOME` 目录前后逐字节一致，树写锁不存在。
- GIVEN 一切正常，WHEN 不带 `--apply` 运行，THEN 只做预检，看门狗脚本与假 hermes 都没被调用，没取锁，没建日志目录。
- GIVEN 一切正常，WHEN 带 `--apply --skip-update` 或只带 `--apply` 运行，THEN 事件顺序是「停看门狗 → 取锁 → 还原纯净 → 更新（完整路径）→ 再停看门狗 → 放锁 → 管线 → 取锁 → 官方重启 → 放锁 → 装回看门狗」；还原纯净只删覆盖层文件，无关的未跟踪文件还在；假 hermes 看到的树是纯净的（没有触发储藏）；回执是合法 JSON。
- GIVEN 更新器移动 HEAD 后以非零退出，WHEN 运行， THEN 退出码非 0，HEAD 回到回滚点，树上的覆盖层与回滚点镜像一致，锁已放，看门狗已装回。
- GIVEN 管线输出 `CONFLICT`，WHEN 默认运行， THEN 判失败并回滚；WHEN 带 `--allow-partial`，THEN 继续做完重启。
- GIVEN 更新进行中收到 SIGTERM，WHEN 脚本退出， THEN 锁已放、看门狗已装回、退出码非 0。
- GIVEN 更新已把 HEAD 移到新版、管线把覆盖层写回树后报告部分镜像，WHEN 运行， THEN 退出码是 `3`，HEAD 回到回滚点，新版带来的文件不在树上，`current` 指回回滚点镜像，回执的回滚说明里有新旧 HEAD。
- GIVEN 重启后的头一次状态读数仍是旧进程号，WHEN 确认， THEN 继续等到新进程号出现后判成功；进程号一直不变时，到上限才判「重启没有生效」。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 更新命令带 `--no-gateway-restart` | 更新器收尾阶段会在补丁恢复之前自己重启网关，等于把网关重启到一棵没有认证的树上；带此开关只更新代码与依赖，重启欠账标记保留给后续清偿（`hermes_cli/update_cmd.py:1500-1503`、`update_completion.py:455`） | 让更新器自己重启（否决：重启发生在认证镜像恢复之前） |
| D2 | 更新前先把树还原成发行版纯净态 | 树上有本地改动时，更新器执行 `git stash push --include-untracked`，更新后用三方合并恢复，结果与认证镜像不一致；树干净时这一段整个跳过（`hermes_cli/update_cmd_stash.py:148-164`、`212-258`）。只有 verify 为 PASS 才允许还原，因为此时树上全部内容都能由镜像重现 | 带着覆盖层直接更新再修复（否决：恢复结果不可预测，正是要消除的破坏机制） |
| D3 | 用官方 `hermes gateway restart`，不依赖清扫脚本的自动重启 | 清扫脚本用 `launchctl kickstart -k`：不排空、不清偿重启欠账，且 30 分钟限频会让它推迟（`patches/stale-process-sweep.sh:135-144`）。官方命令在无终端时遇到活会话直接拒绝并退出 1，不会打断任何人的回合（`hermes_cli/gateway_lifecycle_guards.py:116-129`） | 等清扫脚本重启（否决：时机与是否发生都不可控） |
| D4 | 不在包装脚本里做载体再导出 | 载体再导出属仓内导出通道（`node scripts/deploy-agent-runtime.mjs --export-host-patch --write`），另批处理；包装脚本只消费宿主已有的补丁清单 | 在脚本里顺手导出（否决：把两条通道耦合成一条，出事时分不清是谁改了宿主） |
| D5 | 调管线前先放锁，返回后取回（修订原设计「全程持锁」） | 管线脚本自己执行 `gate_take_lock`，锁被别人持有时打印 `SKIP run` 并以 0 退出（`patches/apply-source-patches.sh:77`）。全程持锁调管线等于让管线空转，随后验证失败并误回滚 | 传环境变量让管线跳过取锁（否决：管线没有这个开关，改宿主脚本超出本批范围） |
| D6 | 更新步骤结束后再停一次看门狗（原设计没有这一步） | 更新器的本地补丁钩子在开跑时停看门狗、退出时经 atexit 装回（`hermes_cli/update_cmd.py:1861-1867`）；管线尾段也会装回（`apply-source-patches.sh:174-180`）。不停则看门狗与阶段 6 抢树写锁 | 在更新前多停几次（否决：更新器退出时的装回发生在它之后，拦不住） |
| D7 | 纯净判定忽略自己持有的锁目录，并新增 `--allow-untracked`（修订原设计） | 树写锁是检出树内的目录 `<树>/.write-lock/`，宿主忽略规则里没有它（`.gitignore` 无此条、`.git/info/exclude` 只有认证戳），持锁期间它必然出现在 `git status --porcelain` 里。另外本轮只读实测（2026-12-06 15:38）：宿主检出树 `git ls-files --others --exclude-standard` 共 454 个文件，其中 118 个是镜像新建的，**336 个不属于镜像**（238 个是 `.bak.<毫秒>`），还原纯净后它们仍在，`porcelain` 不可能为空。默认保持严格：预检就算出这批文件，有条目即拒绝并列出；带旗标才放行，放行的文件逐个记入回执 | 默认放行未跟踪文件（否决：与原设计的硬条件相反，且更新器是否会储藏它们取决于是否与新版撞路径，包装脚本事前算不出） |
| D8 | 基线等式「仓内版本 == 更新后的宿主版本」在阶段 7 强制；预检只在 `--skip-update` 时强制（修订原设计「预检强制」） | 升级前宿主必然还在旧版本，仓内换血先行意味着仓内基线已经是目标版本，两者本来就不同；按「基线 == 当前版本」预检拒绝会把每一次真实升级都挡下。`--skip-update` 时版本不会变，预检强制与阶段 7 强制等价，所以提前到预检 | 照原设计在预检强制（否决：真实升级必须带放行旗标，检查形同虚设，而真正要防的「仓内没换血就升级」反而拦不住） |
| D9 | 阶段 8 的失败与中断不回滚（修订原设计「任何一步失败都回滚」） | 走到阶段 8 时代码已更新并通过认证；管线尾段的清扫可能已经把网关重启到新代码上，这时把树退回旧版本，会让运行中的网关立刻回到新旧模块混用状态。留在新版本并明确告知「网关待重启」不会制造新的风险类别：从阶段 6 到阶段 8 之间，旧网关配新树本来就是这个流程的固有窗口 | 一律回滚（否决：可能主动制造混用状态，且因为回合繁忙就丢弃一次已认证的更新） |
| D10 | 管线尾段的清扫可能先行重启网关，本批不阻止 | 清扫在树已认证、网关早于代码、无更新标记、距上次自动重启满 30 分钟时执行 `kickstart -k`（`stale-process-sweep.sh:113-151`）。阻止它要给管线传 `DRY=1`，这是通用变量名，会传给管线调起的全部子进程（含 `npm run build`），影响面无法在不动宿主的前提下验证 | 传 `DRY=1`（否决：副作用不明）。首次实跑看 `apply-source-patches.log` 里的 `STALE-SWEEP` 行即可确认是否发生 |
| D11 | 更新日志的失败字样在原清单外补三个、豁免一句 | 原清单 `did NOT restore`、`stashed`、`interrupted` 漏掉了最要紧的一种：本次储藏成功并恢复时，更新器打印的是 `stashing before update`（`update_cmd_stash.py:252`）、`Restoring local changes`（`:694`）、`restored on top of the updated codebase`（`:820`），全程不含 `stashed`。另外 `stashed by earlier updates and never`（`:368`）是历史遗留储藏的提示，与本次无关，豁免并记为告警 | 照原清单（否决：漏判等于让脚本在最该失败时报成功） |
| D12 | `gateway status` 的成功判据看输出，不看退出码 | `_cmd_status` 在「未运行」分支也只打印不退出（`hermes_cli/gateway.py:5474-5540`），退出码恒为 0。运行字样有三种形态（`gateway.py:5496`、`5516`、`5526`，`gateway_launchd.py:1052`、`1060`）。另外前后两次读数里的进程号都有且相同，判为「重启未生效」 | 只看退出码（否决：网关没起来也会被判成功） |
| D13 | 调 `overlay.py` 时带 `--home "$HSU_HOME"` | `overlay.py` 的默认家目录写死，不跟随 `HSU_HOME`（`patches/overlay.py:63`、`871-872`） | 依赖环境变量 `HERMES_OVERLAY_HOME`（否决：多一个必须透传的变量，漏传就查到真实宿主） |
| D14 | 回滚里的 `overlay.py restore` 之前先放锁 | `restore` 自己取树写锁，发现锁的持有者不是自己就返回 3（`overlay.py:551-580`、`924`） | 传 `--no-lock`（否决：那是管线内部的约定，包装脚本不冒充持锁方） |
| D15 | 回滚前先确认更新器已放手 | 更新标记仍在或内核锁仍被持有时，树的状态未知，此时改树可能与更新器的恢复流程互相覆盖。这种情况下只报告「未回滚，人工处理」 | 无条件回滚（否决：两个写手同时改一棵树） |
| D16 | 脚本兼容 macOS 自带 bash 3.2 | 宿主脚本都在 `/bin/bash` 3.2 下运行（本机 `/bin/bash` 为 `3.2.57`），测试直接用 `/bin/bash` 执行脚本本体 | 用 bash 4 以上特性（否决：换机器即坏） |
| D17 | 回滚先还原纯净再切换 HEAD，切回后再还原一次（修订原设计「直接 checkout 回滚点」） | 测试复现：更新已把 HEAD 移到新版、管线又把覆盖层写回树之后，带着这些本地改动 `git checkout` 被 git 拒绝（local changes would be overwritten），HEAD 留在新版上。切换之前还必须删掉新版镜像新建的文件——新版删掉、回滚点发行版又跟踪的路径上若有未跟踪文件，切换同样被拒。切回之后管线留下的覆盖层之外的已跟踪改动也要还原，否则回滚后的树通不过认证 | 直接 checkout（否决：实测失败）；只删镜像新建的文件不还原已跟踪文件（否决：覆盖层之外的改动留在树上） |
| D18 | 取回树写锁时，自己仍持有也算取到 | 管线被锁挡下没跑时锁一直在本脚本手里；这时再去取锁必然失败，等到 60 秒超时报的是「取不回锁」，掩盖了真正的原因（管线没跑）。认下自己持有的锁之后，随后的输出分类如实报「管线没有跑」 | 维持原判（否决：报错指向错误的原因，排障会被带偏） |
| D19 | 重启确认容忍异步换进程号（修订原设计「读到相同进程号立即判失败」） | `hermes gateway restart` 返回时旧进程可能还没被替换；同一次演练里前后两次重启也会读到同一个进程号。改为：在运行但进程号与重启前相同，先按「还没确认」继续等，到 `HSU_STATUS_WAIT` 上限仍是同一个进程号才判「重启没有生效」 | 立即判失败（否决：把正常的异步重启报成失败） |

## 任务卡七项

### 业务完成条件

上游发版后，维护者能在仓内换血完成的前提下，用一条命令把宿主更新到新版并回到认证状态；更新过程不出储藏、不留冲突标记、不在有回合运行时重启网关；失败时回到回滚点并留下可读回执。

### 输入与来源

- 宿主覆盖层机制与验收文档：`~/.hermes/patches/OVERLAY.md`。
- 更新器、网关生命周期守卫、控制套接字协议：`~/.hermes/hermes-agent/hermes_cli/update_cmd*.py`、`gateway_lifecycle_guards.py`、`gateway/control_socket.py`（只读）。
- 回合数读数命令与判据：`team/skills/devops/hermes-gateway-operations/SKILL.md`「重启前先读进行中的回合数」。
- 仓内基线：`vendor/VENDOR.md` 第 8 行。

### 工作流边界

本批只新增仓内脚本、测试与文档，不修改宿主 `~/.hermes` 下任何文件，不执行任何 `hermes` 命令，不做载体再导出。脚本的真实宿主首跑不在本批。

### 工具与副作用

脚本以 `--apply` 运行时会卸载并装回两个 launchd 看门狗作业、持有并释放树写锁、改写检出树、切换镜像库的 `current` 符号链接、重启网关。预演模式零写操作。

### 结果与证据

交付物见「变更」。验证命令与读数见「验证」。

### 异常与恢复

阶段 4 到 7 失败：回滚到回滚点（HEAD 与镜像），看门狗装回，退出 `3`。阶段 8 失败：不回滚，退出 `4`，人工执行 `hermes gateway restart`。脚本被 SIGKILL 且发生在阶段 6 之前：trap 无法执行，需人工执行 `bash ~/.hermes/bin/pre-update-quiesce.sh start`（阶段 1 的日志行里印有这条命令）。

### 验收反例

- 让包装脚本持着锁调管线：管线空转返回 0，验证失败，用例「阶段顺序」转红。
- 让纯净判定不忽略锁目录：所有执行路径在阶段 4 回滚，用例「正常 apply」转红。
- 让更新日志不扫描 `Restoring local changes`：假更新器储藏并恢复后脚本仍报成功，用例「更新器看到的树是纯净的」转红。
- 让 `gateway status` 只看退出码：网关未运行时判成功，用例「重启后确认」转红。
- 让回滚带着覆盖层直接切换 HEAD：HEAD 留在新版上，用例「真实更新后管线冲突」转红（套件里有一个变异对照用例专门坐实这一点）。
- 让重启确认读到相同进程号就判失败：异步重启被报成失败，用例「等新进程号出现」转红。
- 让回滚不还原已跟踪文件：覆盖层之外的改动留在树上，用例「覆盖层之外的已跟踪改动被还原」转红。

## 验证

1. 语法：`bash -n team/skills/devops/hermes-gateway-operations/scripts/host-safe-update.sh` 通过；`shellcheck -s bash` 只有两条 SC2329 提示（`on_exit`、`on_signal` 经 trap 间接调用），无告警与错误。
2. 新测试：`python3 -m pytest team/tests/test_host_safe_update.py -q -p no:cacheprovider`，**52 passed**（99 秒，2026-12-06 17:40 本 worktree）。其中两个是变异对照用例：去掉「调管线前放锁」那一行，脚本必须判出管线没跑；去掉「切换 HEAD 之前先还原纯净态」，缺陷重现（HEAD 留在新版上）。
3. 全量：`python3 -m pytest team/tests -q -p no:cacheprovider`，改前基线 76 passed；加入本批测试后的第一次全量 **125 passed**（179.82 秒，含本测试文件当时的 49 例）；定稿后 **128 passed**（125.39 秒，2026-12-06 17:44，含本测试文件 52 例）。
4. 变异探针（一次性脚本，不入库；逐个改坏脚本一处逻辑后跑对应用例，8 个全部转红，恢复后文件按字节一致）：重启确认不容忍异步换进程号、进程号一直相同也判重启成功、重启后完全不比进程号、管线返回后不取回树写锁、回滚第二步不还原纯净、回滚里不删镜像新建文件、回滚切换前不还原此刻 HEAD 的纯净态、切换前不删镜像新建文件。**没有用例守着的一处**：进程号解析支持一次列出多个进程号（多路复用器的状态行），夹具的状态行只有一个进程号，变异探针抓不到。
5. 宿主侧只读取证（2026-12-06 17:20 复核，未写、未执行宿主脚本）：`overlay.py` 的 `status` 输出格式（`overlay.py:850-866`）、镜像清单的 `kind` 取值（`created`/`tracked`/`absent`，`overlay.py:443-447`）、镜像号由基座提交与补丁指纹决定（`overlay.py:392`）、`restore` 只改写与镜像不同的文件（`overlay.py:711-738`）；控制套接字的 `active-work` 动作与应答字段（`gateway/run_active_work_verb.py:51-53`）；树写锁库的 mkdir 原子锁与 holder 记法（`patches/lib/tree_write_gate.sh:44-74`）；`gateway status` 的运行字样与进程号写法（`gateway.py:5496`、`5516`、`5526`，`gateway_launchd.py:1050-1070`）。
5. 宿主侧只读取证（2026-12-06，未写、未执行宿主脚本）：`overlay.py status` 输出格式见 `patches/overlay.py:850-866`；`git describe --tags --exact-match HEAD` 输出 `v0.23.6`；`cache/overlay-certified/current -> images/98c08c95423dc614`，该镜像清单 `created` 118、`tracked` 139；`git stash list` 为空。
6. 未覆盖：`gateway status` 的状态行不暴露进程号时（多路复用器形态）不做「重启是否生效」的进程号比对，只看在运行字样；这一分支有用例之外的代码走查。
7. **本脚本尚未在真实宿主上实跑。** 首次实跑由主会话在宿主管线会话收工后进行，先 `--dry-run`，再 `--apply --skip-update` 演练，最后才带更新。

## 设计文档影响

宿主更新流程属于运行环境的操作规程，记载在团队技能文档 `team/skills/devops/hermes-gateway-operations/SKILL.md`，本批已同步新增一节。仓库 `AGENTS.md` 工作规则第 10 条与整合正本 `docs/DESIGN.md` 第 2083-2090 行描述的部署通道（部署脚本默认写检出内的影子目录，覆盖层经 `--export-host-patch` 导出后由管理员跑宿主登记脚本）在本批没有任何行为变化：包装脚本不导出补丁、不部署运行时，只是把「还原纯净、更新、跑登记脚本、验证、重启」这五个既有动作按固定顺序串起来并加上回滚。

DESIGN_SYNC: none
