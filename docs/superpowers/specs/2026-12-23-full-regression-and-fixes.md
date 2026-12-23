# 全功能、非功能与安全回归及修复批

> 吸收总账：不适用（没有外来材料；处置的是本仓回归暴露出的问题）

日期：2026-12-23。触发：用户令「完成 AIStudio（包含但不限于 swarm yuan skill、Ycode 等）的全功能及非功能、安全回归测试（包含前端及后端的功能、界面、服务、数据等），并修复暴露出的所有问题」——本规格覆盖回归矩阵的全量档 26 面、薄版全路由走查，以及它们暴露的问题的修复。回归对象是本地主干 `05ca8f8307`（台账全量刷新、复盘改进批与设计修订合入之后的树）。

写给谁看：本仓 AI 会话与维护者——知道全量回归跑了什么、哪些红是真问题、每条怎么修的、读数在哪里。

## 变更

1. **Ycode 依赖安装补路径参数**（`scripts/zcode-engine.mjs`，测试在 `scripts/__tests__/zcode-engine-ensure.test.ts`）。
   - 现象：合入主干后更新 Ycode 共享依赖实例，`node scripts/zcode-engine.mjs deps` 一执行 pnpm 就中止——`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`。pnpm 认定现有依赖目录要整个清掉重装，没有终端时不询问、直接退出。
   - 根因两处，叠加在同一个实例上。其一，实例里的 `node_modules` 是指向外置盘的符号链接（12-11 把 lab 迁到内置盘时留下的布局）：pnpm 把上一轮记在 `.modules.yaml` 里的相对虚拟仓库目录按符号链接的真实路径还原，本轮却按逻辑路径算，两者不等。其二，实例记着它当初的下载仓库在 `/Volumes/nvme2230/.pnpm-store`，而 pnpm 现在默认用系统盘上的仓库。沙箱复现：只含依赖元数据的副本里，`node_modules` 是真实目录就通过兼容性检查，换成符号链接就要求清目录；再加上仓库位置不一致同理。12-11 之后没有人对这个实例做过增量安装，所以今天才撞上。
   - 修法：安装命令按实例的现状补两个参数。`node_modules` 是符号链接时加 `--virtual-store-dir <真实路径>/.pnpm`；`.modules.yaml` 记着仓库位置且那个目录还在时加 `--store-dir <它去掉版本后缀的目录>`。记着的目录不在了（比如外置盘没挂）就不加，退回 pnpm 的默认仓库。`node_modules` 整个不在时不涉及这两条。
   - 没有做的：实例与仓库位置的迁移。要不要把这个实例迁到系统盘仓库、或把 pnpm 的默认仓库改回外置盘，属用户的机器布局决定，列在交付说明的待裁决项里。

2. **依赖补丁检查不再把「包不在」当通过**（`scripts/zcode-engine.mjs`，测试同上）。
   - 现象：变更 1 之前，脚本的自愈把两个补丁打重了的包（`@ai-sdk/anthropic`、`@ai-sdk/openai-compatible`）从依赖目录删掉、重装；重装被同一个清目录提示挡住，两个包就此缺席。再跑 `deps` 与 `dep-patches`，两者都报「未安装 2，问题 0」，通过。
   - 根因：补丁状态函数对「补丁登记的包没装」一律记进 `skipped`、不计问题（12-08 的设计，为了照顾只有 `package.json` 的夹具树）；deps、ensure、dep-patches 三个模式都用这条判据。既有的两条用例还把它当成通过条件——假 pnpm 不重建被删的包，用例靠「未安装不判」转绿，标题写的「回到一遍态」并没有被断言。
   - 修法：补丁状态函数加一个开关，打开时包不在记 `package-missing` 问题；deps、ensure、dep-patches 三个模式打开它，纯函数的默认值不变（夹具与既有单测照旧）。自愈认这一类：包不在就补装一次，补装后还不在一起拒绝。假 pnpm 补一个「重装时把缺的包装回来」的行为，用例改成断言补丁核对通过一块，另加「补装后包仍不在必须退出非零」的反例。

3. **失败闸在仓库子目录里被调起时以仓库顶层为准**（`skills/swarm-yuan/assets/hooks/fail-gate-hook.sh`，测试在 `skills/swarm-yuan/tests/test-fail-gate-hook.sh`）。
   - 现象：更新 Ycode 依赖时命令的工作目录落在主检出的 `vendor/zcode/` 里，失败闸（swarm-yuan 的 L1 钩子）把它的审计文件写进了 `vendor/zcode/.swarm-yuan/`，主检出多出一个未跟踪目录（已入废纸篓）。
   - 根因：钩子的「项目侧根」取会话当前目录，旗标、留痕与规格搜索都以它为基。在仓库子目录里，旗标从子目录读、读不到就放行——进一次子目录就绕过拦截；留痕也建在子目录里。
   - 修法：当前目录在 git 工作树的子目录里、且顶层已有 `.swarm-yuan/` 时，项目侧根取顶层。顶层没有这个目录的全新仓库、不在 git 工作树里的目录、技能自测的单目录布局，保持原语义。技能 CHANGELOG 的未发布版本节（v2.107.10）补记一条，连同复盘批对 `tests/test-registry.sh` 的订正。
   - 没有做的：宿主上已安装的技能（`~/.agents/skills/swarm-yuan`）不随本仓改动自动更新，会话里生效的仍是旧钩子，直到技能重新安装；生成过的项目技能实例（`simharness/skills/aipaydev-dev` 里的同名钩子是早一版的快照，与模板本就不同步）不重生成。

4. **技能设计汇编重生成**（`skills/swarm-yuan/docs/design-compendium-full.md`，经 `scripts/build-compendium.sh --regen`）。全量档的技能全量回归报「汇编陈旧」：汇编内嵌的六卷正本快照里，卷一的版本徽章还停在 v2.107.6、卷三的上游基线有四行停在旧版本（claude-mem、ocr、openspec、comet）。R162、R163 两轮刷新改了正本没重灌汇编；合并档与推送前档里没有这一检查（它在技能全量回归的第⑦组与一条锁测试里，只在全量档跑）。重灌后六卷与正本逐字节一致，差异只有这五处。

5. **三处 shell 词法违规改成先读后查**（`skills/swarm-yuan/tests/test-registry.sh` 两处、`skills/swarm-yuan/assets/trace-log.sh` 一处）。技能自带的词法门禁止「内建输出直接接带 `-q` 的 grep」（`grep -q` 一命中就退出，写端在 `pipefail` 下拿到断管道的退出码），指路的写法是 here-string。两处在复盘改进批改 `test-registry.sh` 的变异探针时引入——那一批只单跑了 `test-registry.sh` 本身，没跑技能的词法门，与同一批密钥扫描门的漏法相同；一处在 12-21 的决策账冻结批（`f18db1770a`）引入，`trace-log.sh` 是技能分发面的文件，已随 v1.0.35 发出去。三处都改成 here-string，判定逻辑不变。

6. **全量档里 Ycode 三面红在环境，不在代码**（没有代码改动，记处置与缺口）。类型检查、工程测试、分叉 CLI 构建三面同一个原因：外置盘临时检出的 `vendor/zcode/node_modules` 是指向共用实例的符号链接，而 pnpm 给工作区各包建的链接（`packages/*/node_modules/@zcode/*`、各包自己的 `.bin`）是每棵树自有的，不随根实例共享。于是满屏「找不到 `@zcode/provider`」「`tsc: command not found`」：类型检查 133 个模块解析错，工程测试 185 个文件里 34 个失败。连续集成是全新安装，没有这个形态。处置：给临时检出装一份自己的实例（外置盘同一卷上从既有下载仓库硬链接，不占多少空间），五个引擎面在它上面重跑，读数见验证节。缺口记档：本仓的开发工作树由 `ensure-injected` 把 `vendor/zcode/node_modules` 链到主检出的实例，在这种工作树里跑引擎面会同样失败，而推送前档按路径会触发引擎面；根实例里的工作区链接指向最后一次安装的那棵树，多棵树共用一个实例时互相牵连。怎么处置（工作树各装各的实例、或引擎面只在主检出跑）属设计决定，列在交付说明的待裁决项里。

7. 全量档的读数与两个走查面、薄版全路由走查的结果见验证节。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 安装命令沿用实例记着的仓库位置，不把实例迁到默认仓库 | 实例 3.1G 在外置盘、下载仓库 2.4G 也在外置盘，是用户「可重建大件留外置盘」的既定布局；迁移要整目录重装并往系统盘再写一份仓库 | pnpm 大版本换仓库版本号时这两个参数不再够用，到时按新版本重判 |
| D2 | 「包不在」在三个模式里都算问题，纯函数默认不算 | 三个模式跑在真实安装之后，依赖目录在而补丁登记的包不在，说明树不完整；夹具树只有清单，不能因缺包报错 | 可选依赖装的补丁包在个别平台缺席会被拦——现在的十枚补丁都是常规依赖，没有这种形态；出现时再按包声明区分 |
| D3 | 假 pnpm 学会重装回包，用例断言落在「核对通过」上 | 原用例靠未安装不判转绿，是测试迁就实现；假 pnpm 不重建包，就测不到自愈后的真实形态 | 夹具多一个「一遍态」模板目录 |
| D4 | 失败闸只在「顶层已有 `.swarm-yuan/`」时上溯到仓库顶层 | 那个目录是「这里已是项目」的凭据；没有它就上溯，技能自测的临时目录与 cwd 一侧才是项目的布局会被改掉语义 | 每次钩子调用多一次 `git rev-parse`（毫秒级）；git 不在或不在工作树里时原样 |
| D5 | 汇编只重灌、不加守门；词法违规只改写法 | 陈旧的来历是两轮刷新没跑全量档，不是检查缺失（全量档里本来就有、这次也报了）；三处改写法不动判定 | 合并档与推送前档仍不查汇编新鲜度，下次刷新再漏要等全量档才报 |
| D6 | Ycode 引擎面在临时检出里用独立实例重跑，不改矩阵、不改脚本 | 根因是「根实例可共享、工作区链接不可共享」的环境形态，代码在连续集成与主检出里都对；在脚本里补「链接缺失就装」会让多棵树争用同一个根实例里的链接 | 共用实例的工作树里引擎面照旧跑不起来，待裁决（变更 6） |

决策只记在本节（`.swarm-yuan/decisions.jsonl` 已退役）。

## 验证

读数都是 2026-12-23 取的。

- 变更 4、5 的用例：汇编重灌后 `build-compendium.sh --check` 六卷新鲜；全量档里红的三个锁测试单独复跑全过——`test-shell-lexical-contract` 4 项 4 过、`test-runner-contract` 16 例 16 过、`test-r141-compendium-fullcheck` 全部断言通过；`test-registry` 16 例 16 过（改写法的两行就在它里面）。系统自带的 bash 3.2 实跑。
- 变更 6 的重跑与修复后的树上的整套回归（合并档、技能两个面、Ycode 五个面）：读数在跑完后记在本节末尾。

- 变更 3 的用例：`skills/swarm-yuan/tests/test-fail-gate-hook.sh` 新增态 38 至 40（子目录里的写操作按顶层旗标拦下、留痕落顶层且子目录里没有 `.swarm-yuan/`；顶层没有该目录的仓库与不在 git 工作树里的嵌套目录仍落在当前目录），系统自带的 bash 3.2 与 PATH 里的 bash 结果相同，全过。探针：把「项目侧根取顶层」那一行去掉，态 38 的两条断言都转红（子目录里没拦、留痕落错位置），按字节还原后复跑通过。连带 `test-hook-contracts.sh` 34 例、`test-gate-rules.sh`、`test-gate-deny-integration.sh` 6 例通过。

- 全量档起跑前的状态：主检出重新注入后 `RESULT status=complete`；共用依赖按新锁文件重装（`npm install` 15 个包变化，5 秒，注入态的清单与锁文件字节未变），axios 1.20.0→1.22.0、ws 8.21.2→8.23.4 到位。

- 根因定位（变更 1）：沙箱副本 `/Volumes/nvme2230/t-r23/pnpm-probe-094210`（90 份 `package.json` 加实例的两个元数据文件）。`node_modules` 是真实目录、带 `--store-dir`：pnpm 过兼容性检查，进到读补丁文件才因沙箱没有补丁文件退出；换成符号链接：同一命令报 `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`；符号链接加 `--virtual-store-dir <真实路径>/.pnpm`：又过检查。读 pnpm 10.33.2 的打包源码对上：`checkCompatibility` 比三项——布局版本、仓库位置、虚拟仓库目录，任一项不等就要清目录。
- 真实实例上的等价命令：`pnpm install --frozen-lockfile --prefer-offline --store-dir /Volumes/nvme2230/.pnpm-store --virtual-store-dir /Volumes/nvme2230/home-lab/AIStudio/vendor/zcode/node_modules/.pnpm`，57.7 秒完成，axios 1.20.0→1.22.0、es-toolkit 1.46.1→1.54.0、hono 4.13.16→4.13.26、postcss-selector-parser 7.1.6→7.1.8、parse5 →8.1.1、semver →7.8.6。随后脚本自愈删掉两个 `@ai-sdk` 包、重装失败（变更 2 的现象），再跑一次同一命令 10.6 秒补回，两个包里补丁段各 1 处；`deps` 报「依赖已就绪，不重复安装」「31 块：核对通过 25，认不出 6，未安装 0，问题 0」。
- 变更 1、2 的用例：`scripts/__tests__/zcode-engine-ensure.test.ts` 55 例通过（改 2 例、新增 11 例）。改的两例原先靠「未安装不判」转绿，现在断言自愈后补丁核对通过 1 块、文件内容回到一遍态。新增的：路径参数的纯函数 6 例（目录不在、真实目录、符号链接、记着的仓库位置 JSON 与 YAML 两种写法、目录已不在／没记／认不出、两种布局叠加）与进程级 2 例（首装命令带两个参数且指纹写进真实目录；真实目录的既有布局命令不变）；补丁状态 1 例（开关打开时包不在记 `package-missing`）；进程级 2 例（自愈删了包、重装没装回来退出 1；包不在时 deps 补装一次仍不在就拒绝，ensure、install-cli、dep-patches 都退出 1 并点名）。连带三个测试文件通过：引擎指纹 13 例、直跑守卫 7 例、回归矩阵 50 例。白皮书出处 6 例、版本当前值 17 例通过（设计文档只在一行内续写，行数仍 2501）。
- 变更 1、2 的探针（仓外 `retro-20261223/mut-engine-deps.json`，8 个全杀，原树复跑通过，脚本按字节还原）：符号链接不给 `--virtual-store-dir`、不沿用记着的仓库位置、记着的目录已不在仍给 `--store-dir`，各由路径参数的对应用例转红；包不在回到「记未安装不判」、自愈后的判定不带开关、自愈不认 `package-missing`、只补装不删包时自愈放弃、ensure 与 install-cli 的检查不带开关，各由补丁状态的拒绝用例转红。
- 真实树上的等价核对：新函数对着主检出的 `vendor/zcode` 求值，得到 `--virtual-store-dir /Volumes/nvme2230/home-lab/AIStudio/vendor/zcode/node_modules/.pnpm --store-dir /Volumes/nvme2230/.pnpm-store`，与上面手工验证过的那条命令逐字相同；开关打开的补丁检查对同一棵树报「31 块：核对通过 25，认不出 6，未安装 0，问题 0」。
- 全量档 26 面（2026-12-23 09:48 至 10:50，外置盘临时检出 `05ca8f8307`，`--no-cache --jobs 1`，根测试面工作进程 2，带看门狗、未触发）：**22 通过、4 失败、0 未执行**。通过的 22 面：vitest 673 秒（1431 个文件里 1426 个通过、5 个跳过；12907 例里 12894 例通过、13 例跳过）、typecheck-harness 8 秒、typecheck-client 39 秒、build 55 秒、bundle-budget、qgate 21 秒、governance-budget 1 秒、merge-invariants 2 秒、sim-gates 149 秒、py-runtime 28 秒、py-team 151 秒、yuan-registry 17 秒、yuan-self-gates 68 秒、yc-db-schema 6 秒、yc-lint 3 秒、friction-evolution 9 秒、dependency-audit 7 秒、release-check 5 秒、catalog-check 2 秒、ide-smoke-walkthrough 158 秒、governance-rsi-walkthrough 113 秒、capability-matrix。
  - 失败的 4 面逐个定性。yuan-sweep（1949 秒）：七组里两组红——锁测试 143 个里 3 个失败（`test-r141-compendium-fullcheck`、`test-runner-contract`、`test-shell-lexical-contract`），汇编新鲜度检查红；都是真问题，即变更 4、5。yc-typecheck（133 秒）、yc-test-eng（108 秒）、yc-cli-build（4 秒）：环境问题，即变更 6。

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` 讲 Ycode 构建与部署前两道检查的那一段补一句：依赖安装按实例现状补路径参数（依赖目录是符号链接、下载仓库位置变了两种情形），补丁登记的包不在也算不完整。

## 任务卡

### 完成条件

Ycode 共享依赖实例是「依赖目录为符号链接、仓库位置与默认不同」的形态时，`deps` 模式能完成增量安装且不清目录；补丁登记的包不在时 `deps`、`ensure`、`dep-patches` 都退出非零并点名；自愈重装后包仍不在时退出非零；在仓库子目录里调起失败闸，旗标按顶层读、留痕落顶层、子目录里不建 `.swarm-yuan/`；全量档 26 面在修复后的树上通过，红面逐条有定性。

### 输入与来源

回归矩阵 `config/regression-matrix.json`；`scripts/zcode-engine.mjs`；Ycode 共享依赖实例 `/Volumes/nvme2230/home-lab/AIStudio/vendor/zcode/node_modules` 的 `.modules.yaml`；pnpm 10.33.2 打包源码的兼容性检查；全量档回归日志；swarm-yuan 技能的失败闸钩子与它的测试。

### 工作流边界

改 `scripts/zcode-engine.mjs` 及其测试、失败闸钩子及其测试与技能 CHANGELOG、全量回归暴露问题的对应文件、`docs/DESIGN.md` 的一句。不动宿主安装树与网关；不改用户级 npm 与 pnpm 配置；不迁移依赖实例与下载仓库；不重生成已生成的项目技能实例。

### 工具与副作用

全量档回归在外置盘的临时检出里跑，带看门狗；Ycode 依赖实例的更新在主检出做（共用实例，其他工作树经符号链接共用）。没有新增门、脚本或账本，不触及机制预算。

### 结果与证据

本规格「验证」节的读数；回归日志与看门狗记录存仓外 `/Volumes/nvme2230/home-lab/ledger-refresh-20261222/retro-20261223/`。

### 异常与恢复

回归红：逐条定性，环境红与真红分开写，不改超时或断言来过。回退：修复按变更各一笔提交，按提交整体回退。

### 验收反例

依赖目录是符号链接的实例上 `deps` 模式仍要求清目录 → 红例。`.modules.yaml` 记的仓库目录已不存在却仍把 `--store-dir` 指过去 → 红例。补丁登记的包不在而 `deps` 退出 0 → 红例。自愈把包删了、重装没装回来而 `deps` 退出 0 → 红例。用例靠「未安装不判」转绿 → 红例。在仓库子目录里调起失败闸，顶层旗标在位而写操作被放行 → 红例。子目录里建出 `.swarm-yuan/` → 红例。顶层没有 `.swarm-yuan/` 时留痕却被挪到顶层 → 红例。
