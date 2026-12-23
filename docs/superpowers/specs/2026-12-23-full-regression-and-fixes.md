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

6. **全量档里 Ycode 三面红在环境，不在代码**（没有代码改动，记处置与缺口）。类型检查、工程测试、分叉 CLI 构建三面同一个原因：外置盘临时检出的 `vendor/zcode/node_modules` 是指向共用实例的符号链接，而 pnpm 给工作区各包建的链接（`packages/*/node_modules/@zcode/*`、各包自己的 `.bin`）是每棵树自有的，不随根实例共享。于是满屏「找不到 `@zcode/provider`」「`tsc: command not found`」：类型检查 133 个模块解析错，工程测试 185 个文件里 34 个失败。连续集成是全新安装，没有这个形态。处置：五个引擎面改在合入本批之后的主检出里跑（那里的实例完整），读数见验证节；给临时检出装独立实例的尝试因外置盘掉线作废，经过记在验证节。缺口记档：本仓的开发工作树由 `ensure-injected` 把 `vendor/zcode/node_modules` 链到主检出的实例，在这种工作树里跑引擎面会同样失败，而推送前档按路径会触发引擎面；根实例里的工作区链接指向最后一次安装的那棵树，多棵树共用一个实例时互相牵连。怎么处置（工作树各装各的实例、或引擎面只在主检出跑）属设计决定，列在交付说明的待裁决项里。

7. **Ekko 档位目录校验跟上技能存储合一**（`patches/760-ekko-skill-store-unified-directories.patch` 增一节，改上游 `packages/ekko-agent/src/agent/profile-agent.ts`；行为测试补在 `custom/__tests__/ekko-skill-store-unification.test.ts`）。
   - 现象：薄版全路由走查里 Ekko 四个页面（记忆、技能、MCP、设置）的接口全部 400，页面提示「Ekko profile directory is outside its managed root: <Hermes 档位目录>/skills」。这不是隔离环境特有的：用户本机 Studio 服务端日志 `~/.hermes-web-ui/logs/server.log` 里有同一条报错 47 处，首处在 2026-11-10、末处在 2026-12-02（日志最后写入日）——从技能存储合一那天起，本机的 Ekko 页面一直如此。
   - 根因：补丁 760 把档位技能目录从 Ekko 自己的 `.ekko/skills/<档位>` 挪到 Hermes 档位目录下的 `skills`，但只改了目录推导（`directories.ts`、`setup.ts`），没改上游在档位代理构造时做的目录校验。`profile-agent.ts` 的 `validateProfileAgent` 仍要求技能目录落在 `.ekko/skills` 之内、`.ekko` 根之下，合一之后两个条件都不成立，档位代理一构造就抛错，四个接口把异常包成 400 返回。当时的测试只核对补丁文件在、含关键改造点，没有一条测试真的把档位代理构造出来，所以守门全绿而运行时必败。
   - 修法：补丁 760 增一节改这个校验函数。档位技能目录正是目录推导给出的那个路径时，它的受管根是对应的 Hermes 档位目录——必须严格在该目录之下，也就是它的 `skills` 子目录；目录仍落在 `.ekko` 树里时，沿用原来的 Ekko 技能根与 `.ekko` 根两条断言。日志目录与工作区目录的断言不动。
   - 防复发：测试文件补一组行为级用例，按服务器接线的方式（注入档位目录解析器）在临时目录里真实构造 Ekko 代理，再建出默认档位与一个命名档位的代理。旧补丁下这组用例必红（探针实测，见验证节），修后通过。
   - 连带：补丁系列的文件头段数守门（`custom/server/zcode/__tests__/zcode-patch-manifest.test.ts`）把全部在册补丁的段数写死，增一节后是 995，随批更新。这一条我漏在了第四笔提交之外——合并档在 `d3448bb697` 上跑到根测试面才红，第五笔补上。

8. **薄版全路由走查的读数与逐条定性**（没有产品代码改动，记在验证节）。走查覆盖路由清单的全部页面、重定向与阶段页签，共 289 个访问态，272 个通过、17 条记录待定性；定性之后真问题只有上一条（4 条记录），其余 13 条分三类：设计内的 404（凭据未配置、功能门未开）、走查工具自己的分类与归属（纯跳转的起始页、插件缺失态页、跨页事件流的归属）、把文件名误判成未翻译文案。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 安装命令沿用实例记着的仓库位置，不把实例迁到默认仓库 | 实例 3.1G 在外置盘、下载仓库 2.4G 也在外置盘，是用户「可重建大件留外置盘」的既定布局；迁移要整目录重装并往系统盘再写一份仓库 | pnpm 大版本换仓库版本号时这两个参数不再够用，到时按新版本重判 |
| D2 | 「包不在」在三个模式里都算问题，纯函数默认不算 | 三个模式跑在真实安装之后，依赖目录在而补丁登记的包不在，说明树不完整；夹具树只有清单，不能因缺包报错 | 可选依赖装的补丁包在个别平台缺席会被拦——现在的十枚补丁都是常规依赖，没有这种形态；出现时再按包声明区分 |
| D3 | 假 pnpm 学会重装回包，用例断言落在「核对通过」上 | 原用例靠未安装不判转绿，是测试迁就实现；假 pnpm 不重建包，就测不到自愈后的真实形态 | 夹具多一个「一遍态」模板目录 |
| D4 | 失败闸只在「顶层已有 `.swarm-yuan/`」时上溯到仓库顶层 | 那个目录是「这里已是项目」的凭据；没有它就上溯，技能自测的临时目录与 cwd 一侧才是项目的布局会被改掉语义 | 每次钩子调用多一次 `git rev-parse`（毫秒级）；git 不在或不在工作树里时原样 |
| D5 | 汇编只重灌、不加守门；词法违规只改写法 | 陈旧的来历是两轮刷新没跑全量档，不是检查缺失（全量档里本来就有、这次也报了）；三处改写法不动判定 | 合并档与推送前档仍不查汇编新鲜度，下次刷新再漏要等全量档才报 |
| D6 | Ycode 引擎面在合入本批之后的主检出里重跑，不改矩阵、不改脚本（原定在临时检出里装独立实例，因外置盘掉线作废） | 根因是「根实例可共享、工作区链接不可共享」的环境形态，代码在连续集成与主检出里都对；主检出的实例完整，树又与分支尖相同；在脚本里补「链接缺失就装」会让多棵树争用同一个根实例里的链接，再装一份独立实例则要在外置盘上再写 3GB 并多一次重盘读写 | 共用实例的其他工作树里引擎面照旧跑不起来，待裁决（变更 6） |
| D7 | 目录校验的修正并入补丁 760，不新增补丁；受管根取「目录推导给出的那个路径」 | 校验与目录推导是同一个改动的两半，760 当初只做了推导那一半；并入后读 760 就能看全，补丁在册数与机制预算不动。判「是不是合一后的布局」用目录推导的结果比对，不另设开关，免得接线与校验各持一份布局声明 | 760 的内容变了，已发布版本里的 760 与本版不同——按补丁文件哈希对账旧版会不一致；上游把目录推导改回 Ekko 自有树时，这一节要随 760 一起退役 |
| D8 | 走查工具的三类误报记档、不改产品 | 起始页按设计就是跳转、插件缺失态按设计给「返回插件中心」、事件流在翻页时被浏览器中止；产品行为都对，是工具把跳转当页面等、把文件名当文案键 | 工具的清单与归属规则后续另行修订（仓外工具，不入库） |

决策只记在本节（`.swarm-yuan/decisions.jsonl` 已退役）。

## 验证

读数都是 2026-12-23 取的。

- 变更 4、5 的用例：汇编重灌后 `build-compendium.sh --check` 六卷新鲜；全量档里红的三个锁测试单独复跑全过——`test-shell-lexical-contract` 4 项 4 过、`test-runner-contract` 16 例 16 过、`test-r141-compendium-fullcheck` 全部断言通过；`test-registry` 16 例 16 过（改写法的两行就在它里面）。系统自带的 bash 3.2 实跑。
- 变更 6 的处置改过一次（2026-12-23 12:40）。原打算给外置盘临时检出装一份自己的 Ycode 依赖实例：摘掉指向共用实例的符号链接后执行安装，装到十几秒时外置盘从总线上掉线（`storagekitd` 对 disk4、disk4s1、disk4s2 同时记 Disappear；插着电、没合盖，起因没有采集到）。盘还在、文件系统干净（`fsck status 0`），系统的自动挂载在不可中断的盘读写上卡了约 9 分钟后自己完成，挂载名正常。回来后核对：各检出的提交与注入态完好、没有挂死的进程、没有残留的锁文件；装出来的半截依赖目录（1381MB、959 个顶层项、没有 `.modules.yaml`）移进废纸篓。此后不再装独立实例：五个引擎面改在合入本批之后的主检出里跑——那里的实例完整、工作区链接齐，引擎面的准备步用的正是本批修过的 `deps` 模式，等于一次活体验证；主检出快进合入后的树与分支尖逐字节相同。读数记在本节末尾。
- 修复后的树上的整套回归（读数记在本节末尾）：外置盘临时检出跑合并档与五个不带 Ycode 的全量面（技能自举门、技能全量回归、两个走查面、能力矩阵），主检出跑 Ycode 五个面。

- 变更 3 的用例：`skills/swarm-yuan/tests/test-fail-gate-hook.sh` 新增态 38 至 40（子目录里的写操作按顶层旗标拦下、留痕落顶层且子目录里没有 `.swarm-yuan/`；顶层没有该目录的仓库与不在 git 工作树里的嵌套目录仍落在当前目录），系统自带的 bash 3.2 与 PATH 里的 bash 结果相同，全过。探针：把「项目侧根取顶层」那一行去掉，态 38 的两条断言都转红（子目录里没拦、留痕落错位置），按字节还原后复跑通过。连带 `test-hook-contracts.sh` 34 例、`test-gate-rules.sh`、`test-gate-deny-integration.sh` 6 例通过。

- 全量档起跑前的状态：主检出重新注入后 `RESULT status=complete`；共用依赖按新锁文件重装（`npm install` 15 个包变化，5 秒，注入态的清单与锁文件字节未变），axios 1.20.0→1.22.0、ws 8.21.2→8.23.4 到位。

- 根因定位（变更 1）：沙箱副本 `/Volumes/nvme2230/t-r23/pnpm-probe-094210`（90 份 `package.json` 加实例的两个元数据文件）。`node_modules` 是真实目录、带 `--store-dir`：pnpm 过兼容性检查，进到读补丁文件才因沙箱没有补丁文件退出；换成符号链接：同一命令报 `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`；符号链接加 `--virtual-store-dir <真实路径>/.pnpm`：又过检查。读 pnpm 10.33.2 的打包源码对上：`checkCompatibility` 比三项——布局版本、仓库位置、虚拟仓库目录，任一项不等就要清目录。
- 真实实例上的等价命令：`pnpm install --frozen-lockfile --prefer-offline --store-dir /Volumes/nvme2230/.pnpm-store --virtual-store-dir /Volumes/nvme2230/home-lab/AIStudio/vendor/zcode/node_modules/.pnpm`，57.7 秒完成，axios 1.20.0→1.22.0、es-toolkit 1.46.1→1.54.0、hono 4.13.16→4.13.26、postcss-selector-parser 7.1.6→7.1.8、parse5 →8.1.1、semver →7.8.6。随后脚本自愈删掉两个 `@ai-sdk` 包、重装失败（变更 2 的现象），再跑一次同一命令 10.6 秒补回，两个包里补丁段各 1 处；`deps` 报「依赖已就绪，不重复安装」「31 块：核对通过 25，认不出 6，未安装 0，问题 0」。
- 变更 1、2 的用例：`scripts/__tests__/zcode-engine-ensure.test.ts` 55 例通过（改 2 例、新增 11 例）。改的两例原先靠「未安装不判」转绿，现在断言自愈后补丁核对通过 1 块、文件内容回到一遍态。新增的：路径参数的纯函数 6 例（目录不在、真实目录、符号链接、记着的仓库位置 JSON 与 YAML 两种写法、目录已不在／没记／认不出、两种布局叠加）与进程级 2 例（首装命令带两个参数且指纹写进真实目录；真实目录的既有布局命令不变）；补丁状态 1 例（开关打开时包不在记 `package-missing`）；进程级 2 例（自愈删了包、重装没装回来退出 1；包不在时 deps 补装一次仍不在就拒绝，ensure、install-cli、dep-patches 都退出 1 并点名）。连带三个测试文件通过：引擎指纹 13 例、直跑守卫 7 例、回归矩阵 50 例。白皮书出处 6 例、版本当前值 17 例通过（设计文档只在一行内续写，行数仍 2501）。
- 变更 1、2 的探针（仓外 `retro-20261223/mut-engine-deps.json`，8 个全杀，原树复跑通过，脚本按字节还原）：符号链接不给 `--virtual-store-dir`、不沿用记着的仓库位置、记着的目录已不在仍给 `--store-dir`，各由路径参数的对应用例转红；包不在回到「记未安装不判」、自愈后的判定不带开关、自愈不认 `package-missing`、只补装不删包时自愈放弃、ensure 与 install-cli 的检查不带开关，各由补丁状态的拒绝用例转红。
- 真实树上的等价核对：新函数对着主检出的 `vendor/zcode` 求值，得到 `--virtual-store-dir /Volumes/nvme2230/home-lab/AIStudio/vendor/zcode/node_modules/.pnpm --store-dir /Volumes/nvme2230/.pnpm-store`，与上面手工验证过的那条命令逐字相同；开关打开的补丁检查对同一棵树报「31 块：核对通过 25，认不出 6，未安装 0，问题 0」。
- 全量档 26 面（2026-12-23 09:48 至 10:50，外置盘临时检出 `05ca8f8307`，`--no-cache --jobs 1`，根测试面工作进程 2，带看门狗、未触发）：**22 通过、4 失败、0 未执行**。通过的 22 面：vitest 673 秒（1431 个文件里 1426 个通过、5 个跳过；12907 例里 12894 例通过、13 例跳过）、typecheck-harness 8 秒、typecheck-client 39 秒、build 55 秒、bundle-budget、qgate 21 秒、governance-budget 1 秒、merge-invariants 2 秒、sim-gates 149 秒、py-runtime 28 秒、py-team 151 秒、yuan-registry 17 秒、yuan-self-gates 68 秒、yc-db-schema 6 秒、yc-lint 3 秒、friction-evolution 9 秒、dependency-audit 7 秒、release-check 5 秒、catalog-check 2 秒、ide-smoke-walkthrough 158 秒、governance-rsi-walkthrough 113 秒、capability-matrix。
  - 失败的 4 面逐个定性。yuan-sweep（1949 秒）：七组里两组红——锁测试 143 个里 3 个失败（`test-r141-compendium-fullcheck`、`test-runner-contract`、`test-shell-lexical-contract`），汇编新鲜度检查红；都是真问题，即变更 4、5。yc-typecheck（133 秒）、yc-test-eng（108 秒）、yc-cli-build（4 秒）：环境问题，即变更 6。

- 薄版全路由走查（仓外工具 `tools/walk-routes-thin.mjs`，经仓内包装器 `run-ide-smoke-face.mjs --face walk-routes --isolated` 在隔离环境里自起后端与前端，Edge 通道）。两轮。首轮 10:59 起跑，11:02:44 被看门狗终止：系统盘可用读到 19358MB，低于我给看门狗设的 20000MB 下限。终止前 111 个访问态通过，之后日志里的 114 条「浏览器已关闭」是终止造成的，不是页面问题。本机系统盘可用在 22000MB 与 42000MB 之间摆动，来由在本轮之外（见交付说明）；下限调到 10000MB 后重跑，11:13 至 11:17，286 秒，看门狗未触发，进程树常驻内存峰值 346MB。**289 个访问态，272 个通过、17 条记录**（路由清单的 87 个页面、43 个重定向、37 个阶段页签，加逐页的提示、注册表空态、跨页延迟请求等核对项）。
  - 17 条逐条定性。真问题 4 条，同一个根因：`ekko.memory`、`ekko.skills`、`ekko.mcp`、`ekko.settings` 四页的接口返回 400，页面提示「加载 Ekko 配置失败: … Ekko profile directory is outside its managed root: <隔离家目录>/hermes/skills」，即变更 7。
  - 设计内的 404，7 条。`/api/matrix/gateway-credentials` 在 5 个访问态（`/app/collab/history/session/:sessionId`、`/app/journey`、`ia2.deliveryCases`、`groupChat.link`、阶段页签 `5/cases`）返回 404：本机没有配 Matrix 凭据时它按设计回 404 加 `configured:false`，客户端据此回落手动登录（`custom/server/matrix/routes.ts` 的 `gateway-credentials` 路由）。`/api/harness/fde-maturity` 与 `/assessments` 在 `ia2.govMetrics` 与阶段页签 `6/metrics` 返回 404：内部自评的功能门 `FDE_SELF_ASSESSMENT` 未开时按设计回 404，客户端据此隐藏该节（`custom/server/harness/harness-controller.ts` 的 `fdeSelfAssessmentClosed`）。
  - 走查工具自己的分类与归属，5 条。起始页 `studio.start`（路径 `/home`）在上游路由里就是纯跳转，落地到导航首项（新环境是 `/person`），工具把它当页面等路径不变，超时记 P1。`studio.pluginSettings`、`studio.pluginAgentSettings`、`studio.pluginPage` 三页带着不存在的插件编号访问，页面给出「此页面不可用，请检查插件状态或页面地址」与「返回插件中心」按钮（截图核对），工具按正文字数少于阈值记 P1。`ia2.notFound` 上的 `/api/studio/plugins/events` 是壳层的长轮询事件流，翻页时被浏览器中止；同样的记录在其余 8 个页面上被工具归为「跨页延迟请求、不归入本页」，只有这一页落进了本页窗口。
  - 误判 1 条：阶段页签 `6/posture` 报「未翻译文案键 settings.json」。页面文本里是决策权来源说明里的文件名「managed-settings.json」（`custom/server/harness/decision-rights.ts`），工具把带点的标识当成了文案键。
  - 核对截图时的一处自纠：治理阶段的页签条在缩略图里看着像有两个「审计与变更」，放大裁切后是 15 项，与 `custom/client/ia2/stage-tabs.ts` 的定义逐项一致，没有重复页签。
- 变更 7 的用例（`custom/__tests__/ekko-skill-store-unification.test.ts` ⑥ 组三条）：
  - 未修的树上（本批提交 `f02ce9471b` 的注入态）前两条红，报的正是真实故障那一条，调用链是 `assertManagedDirectory → validateProfileAgent → new EkkoProfileAgent → createProfileAgent → new EkkoAgentSetup`，代理在 `EkkoAgentSetup` 的构造函数里就建不起来；不给 Hermes 根的独立布局同样红（技能目录落在 Ekko 侧车区，也不在 `.ekko/skills` 之下）。
  - 补丁 760 增一节之后 `npm run clean` 与 `npm run inject` 全量重放，`RESULT status=complete`；注入后的 `profile-agent.ts` 与补丁那一节逐行对应（18 行增、3 行删）；该文件 16 例全过（原 13 例加新增 3 例）。
  - 变异探针 3 个全杀（仓外 `retro-20261223/mut-ekko-guard.json`，按字节还原后原树复跑通过）：受管根不看目录推导、一律取技能目录的上一级，拒绝用例转红；受管根一律取 Ekko 技能根（回到修正前），两条建代理用例转红；合一布局也恢复 `.ekko` 根断言，两条建代理用例转红。
  - 探针第一轮抓到用例自己的毛病：拒绝用例的夹具里，工作区目录给成了与工作区根同一个路径，校验先在工作区那条断言上抛出同一条报错，「等于不设防」的变异因此存活。夹具改成其余目录都合规、断言改成核对报错点名的正是那个技能目录之后，3 个全杀。
  - 连带守门：`patches-series-guard` 2 例、白皮书出处 6 例、`aistudio-complete-training-manual` 8 例、`deploy-patch-touched` 14 例、`gen-doc-indexes` 10 例、`inject-clean-v2` 9 例通过；白皮书落点 44 条对本批上一提交无偏移（设计文档 2501 行变 2502 行，新增行在全部落点之后）；设计文档索引由生成器补登本规格（954 份变 955 份）后 `interactive-training-manual` 51 例通过；`docs:check` 通过。
- 修复批在 `d3448bb697` 上的合并档（外置盘临时检出，`--no-cache --jobs 1`，根测试面工作进程 2，带看门狗、未触发；12:38 至 12:53）：**16 面 15 通过、1 失败、0 未执行**。失败的 vitest 面只红一条，即上面那条段数守门（期望 994、实得 995）；其余 1425 个文件通过、5 个跳过，12907 例通过、13 例跳过，面耗时 533 秒。更新后该文件 7 例通过；根测试面在新尖上的复跑读数记在本节末尾。其余 15 面与耗时：typecheck-harness 6 秒、typecheck-client 29 秒、build 35 秒、bundle-budget、qgate 13 秒、governance-budget 1 秒、merge-invariants 1 秒、sim-gates 89 秒、py-runtime 21 秒、py-team 114 秒、yuan-registry 11 秒、friction-evolution 6 秒、dependency-audit 7 秒、release-check 2 秒、catalog-check 1 秒。

**修复后的树上的整套回归（26 面）**。树是分支尖 `bbc56e8cb0`；`d3448bb697` 与它只差一条守门的期望值和这份规格，两棵树上的读数合在一起算。

- 外置盘临时检出（`--no-cache --jobs 1`，根测试面工作进程 2，带看门狗、未触发，临时目录在外置盘）。合并档：`d3448bb697` 上 15 面通过、根测试面红一条（段数守门，已随第五笔更新）；根测试面在 `bbc56e8cb0` 上复跑通过，1426 个文件通过、5 个跳过，12908 例通过、13 例跳过，607 秒（13:25 至 13:35）。全量档独有的五个非引擎面（12:53 至 13:24）：yuan-self-gates 53 秒、yuan-sweep 1587 秒（修复前三处真红）、ide-smoke-walkthrough 111 秒、governance-rsi-walkthrough 82 秒、capability-matrix，5 面 5 过。
- 主检出里的 Ycode 五个面（13:36 起）。修复批不改 `vendor/` 与 `zcode-patches/`（对主干零差异文件），主检出当时的树是 `05ca8f8307`，引擎面读的树与分支尖相同；准备步 `deps` 报「依赖已就绪」与「31 块：核对通过 25，认不出 6，未安装 0，问题 0」。yc-typecheck 10 秒、yc-db-schema 3 秒、yc-lint 2 秒、yc-cli-build 3 秒通过。yc-test-eng 第一轮红一条：`packages/desktop/test/devElectronAppBundle.test.ts` 的「源 Electron 启动器变了要重建」。原因在临时目录——我把它放在外置盘，HFS+ 的修改时间只有秒级精度，而上游按「大小加修改时间」判断源文件变没变（`scripts/devElectronAppBundle.mjs` 的源指纹），同一秒内先后写入同样大小的内容被判成没变。同一个文件把临时目录换到系统盘（APFS）9 例全过；整面在系统盘临时目录下复跑通过，182 个文件通过、3 个跳过，1196 例通过、25 例跳过，91 秒。连续集成与日常的推送前钩子用的都是系统盘临时目录，没有这个形态。
- 合计：26 面在分支尖上都有通过读数。过程中两处红都不是代码问题——共用根实例的临时检出里引擎面跑不起来（变更 6），临时目录在 HFS+ 上时上游一条用例必红（同 zcode-patch 017 修过的那一类，要不要照样打补丁列在待裁决项里）。

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` 讲 Ycode 构建与部署前两道检查的那一段补一句：依赖安装按实例现状补路径参数（依赖目录是符号链接、下载仓库位置变了两种情形），补丁登记的包不在也算不完整。日期变更表补一行「全量回归修复批（2026-12-23）」：记本批三类修正（引擎脚本两处、失败闸在仓库子目录里以顶层为准、Ekko 档位目录校验跟上技能存储合一）、各自的守门，与三件没有做的事。

## 任务卡

### 完成条件

Ycode 共享依赖实例是「依赖目录为符号链接、仓库位置与默认不同」的形态时，`deps` 模式能完成增量安装且不清目录；补丁登记的包不在时 `deps`、`ensure`、`dep-patches` 都退出非零并点名；自愈重装后包仍不在时退出非零；在仓库子目录里调起失败闸，旗标按顶层读、留痕落顶层、子目录里不建 `.swarm-yuan/`；按服务器接线的方式构造 Ekko 代理、档位技能目录在 Hermes 档位目录之下时，默认档位与命名档位的代理都建得起来，目录推导之外的路径仍被拒绝；隔离环境里 Ekko 四个页面的接口不再返回 400；全量档 26 面在修复后的树上通过，红面逐条有定性。

### 输入与来源

回归矩阵 `config/regression-matrix.json`；`scripts/zcode-engine.mjs`；Ycode 共享依赖实例 `/Volumes/nvme2230/home-lab/AIStudio/vendor/zcode/node_modules` 的 `.modules.yaml`；pnpm 10.33.2 打包源码的兼容性检查；全量档回归日志；swarm-yuan 技能的失败闸钩子与它的测试；薄版全路由走查的台账与截图；用户本机 Studio 服务端日志里的 47 处报错；技能存储合一的规格 `2026-11-10-ekko-hermes-skill-store-unification.md` 与补丁 760。

### 工作流边界

改 `scripts/zcode-engine.mjs` 及其测试、失败闸钩子及其测试与技能 CHANGELOG、全量回归暴露问题的对应文件、补丁 760 与它的守门测试、`docs/DESIGN.md` 的两处。不动宿主安装树与网关；不改用户级 npm 与 pnpm 配置；不迁移依赖实例与下载仓库；不重生成已生成的项目技能实例。

### 工具与副作用

全量档回归在外置盘的临时检出里跑，带看门狗；Ycode 依赖实例的更新在主检出做（共用实例，其他工作树经符号链接共用）。没有新增门、脚本或账本，不触及机制预算。

### 结果与证据

本规格「验证」节的读数；回归日志与看门狗记录存仓外 `/Volumes/nvme2230/home-lab/ledger-refresh-20261222/retro-20261223/`。

### 异常与恢复

回归红：逐条定性，环境红与真红分开写，不改超时或断言来过。回退：修复按变更各一笔提交，按提交整体回退。

### 验收反例

依赖目录是符号链接的实例上 `deps` 模式仍要求清目录 → 红例。`.modules.yaml` 记的仓库目录已不存在却仍把 `--store-dir` 指过去 → 红例。补丁登记的包不在而 `deps` 退出 0 → 红例。自愈把包删了、重装没装回来而 `deps` 退出 0 → 红例。用例靠「未安装不判」转绿 → 红例。在仓库子目录里调起失败闸，顶层旗标在位而写操作被放行 → 红例。子目录里建出 `.swarm-yuan/` → 红例。顶层没有 `.swarm-yuan/` 时留痕却被挪到顶层 → 红例。档位技能目录在 Hermes 档位目录之下、构造档位代理却报「outside its managed root」→ 红例。技能目录既不在 Hermes 档位目录之下、也不在 Ekko 技能根之下而校验放行 → 红例。只核对补丁文件在、不构造代理的用例当成这处的守门 → 红例。
