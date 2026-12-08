# 2026-12-08 zcode 4.2.0 同步与 tar 通告族修复

> 状态：已随 v1.0.29-overlay 于 2026-12-08 合并、推送并发布（发版分支合并提交 264d0c11a，主干合并提交 dd694124d 与补回提交 6e1400b4d，打包提交 9023b338f）；引擎部署位 `~/.hermes/ycode/zcode.cjs` 已于当日换成经回归验证的构建件，读数见发版规格 `2026-12-08-release-v1.0.29-overlay.md`。实现与验证当时在工作树 `.claude/worktrees/zcode-420-sync`（分支 `feat/zcode-420-sync`）完成。依据用户 2026-12-08 指令「zcode 同步更新升级到 4.2.0，修复 tar 问题」，起因是同日全功能回归的依赖审计面报出两条清单外高危。同型先例：`2026-11-23-zcode-400-upgrade-release.md`、`2026-11-11-zcode-3180-sync-and-qwen-absorb.md`。同日七项裁决的后续处置（遥测钉值、新测试面、构建戳记、推演脚本竞态、合并发版与部署位覆盖）记在规格 `2026-12-08-decisions-execution-zcode-release.md` 与文末补记；本规格正文保留同步批当时的判断与读数。

写给谁看：本仓 AI 会话与后续接手者，用来判断这一批把 zcode 底座换到了哪一提交、tar 的问题是怎么修的、哪条依赖钉值为什么必须抬、哪些事情有意没做。

## 变更

1. **Ycode 源码基线 4.0.0 → 4.2.0**：`vendor/zcode` 由 `a4b44451` 换血至上游 main 头 `82a618d4`（提交说明「chore: sync ZCode source v4.2.0」，2026-12-07T19:13:48+08:00；单 sync 提交 1315 文件 +137,744/−14,719）。根包版本 4.2.0，CLI 包版本 0.18.0→0.18.4。经 `scripts/vendor-sync.sh zcode <上游缓存根>` 整树替换，`VENDOR_SYNC=1` 入库。
2. **在册补丁 17 → 19，零退役**：
   - 002–012、017、018 共 13 枚在新基线上原样可放。
   - 013 改一处钉值并重生成锁文件段：`@ai-sdk/provider-utils@4` 由 4.0.33 抬到 4.0.69（见 D5）；锁文件段 213 个差异块 3180 行。
   - 014、016 的 `package.json` 段原文不变，锁文件段按新基线重新解析（014 为 121 个差异块 2327 行，016 为 25 个差异块 244 行）。
   - 015 重锚：上游在 `createServerHostServices` 新增了 `worktreeActivityReporter` 选项，两个差异块随之重切，语义不变。
   - 新增 **019**（`019-desktop-tar-v8-archive-api.patch`，六文件 514 行）：`packages/desktop` 的直接依赖 `tar` 7.5.13→8.1.5；`src/preinstalled-tools/archive.ts` 迁到 tar 8 的新接口；测试夹具 `test/e2e/helpers/preinstalled-tools-fault-fixture.ts` 里手写越界链接条目的函数改用新接口；新增 `test/preinstalledArchive.test.ts` 并登记进 `scripts/engineering-test-files.json`；锁文件只多出 `tar@8.1.5` 一条（无依赖）。
   - 新增 **020**（`020-desktop-e2e-stub-path-guard.patch`，一文件 15 行）：上游 4.2.0 新增的 `browser-default-browser-setting.test.ts` 在桩里写了系统临时目录下的路径，desktop 包自己的 `e2eRuntimePaths` 守门因此转红；把字符串改到系统临时目录之外。
3. **依赖豁免清单 37 → 20**：`config/accepted-vulnerabilities.json` 清退 `tar` 族 17 条（N35-10 15 条、N38-1 2 条），守门 `scripts/__tests__/dependency-audit.test.ts` 的条数与 tar 断言同步改写。
4. **机制预算**：`config/mechanism-budget.json` 的 `limits.zcodePatches` 17→19，登记一条变更（配对清退＝豁免清单的 17 条 tar 条目）。
5. **钉基线处改到 `82a618d4`**：`zcode-patches/series` 头、`vendor/VENDOR.md`（基线行＋本批批注）、`RELEASE-MANIFEST.json`（ycode 模块 version／baselineCommit／activePatchCount／notes 与 vendorBaseline）、`custom/server/zcode/vendor/rpc/index.ts` 钉注（上游 `packages/rpc/src` 本批零差量，复制面正文不动）、`custom/server/zcode/session-projection.ts` 契约锚点与纯净树行号、两处守门断言、培训手册三处与它的守门、`docs/windows-x64-setup.md`、`docs/manuals/aistudio-design-document-guide.md`、`AGENTS.md`。
6. **技术组件台账**：`team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md` 新增「二-15」批注与一条变更日志。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 同步到上游 main 头 `82a618d4`，不等版本标签 | 既定口径「同步口径＝上游 main 变更，不看版本 tag」（`vendor/VENDOR.md` 基线行）；该提交的包版本是 4.2.0；上游最新标签仍是 v4.0.0 | 等 v4.2.0 标签（否决：口径不看标签；源码是同一提交） |
| D2 | tar 的修法＝只把 `packages/desktop` 的直接依赖升到 8.1.5，并把调用方迁到新接口 | 工作区里 `tar` 的生产依赖只有这一条；修复线 ≥8.0.2（GHSA-7c32-79xj-j3jp），8.1.5 是当前最新；用户明令修复 | 根 `pnpm.overrides` 强推 8.x（否决：覆盖项会连带换掉打包工具链依赖的 `tar 7`，那些第三方包没有迁到 tar 8 的新接口，会把桌面安装包的构建弄坏）；登记豁免（否决：通告描述的崩溃实测可触发，见验证第 5 条） |
| D3 | 取消安装的语义用一层文件系统代理保住：每个操作前看中止信号，抛 `AbortError`（原因放 `cause`） | tar 8 的命令没有中止选项，也不再是可交给 `stream.pipeline` 的流；直接抛信号的缺省 reason（`DOMException`）时，tar 往上写 `code` 会变成 `TypeError`，盖掉中止本身（实测） | 不处理中止（否决：原实现「取消后不再落文件」的语义会丢，实测原实现在取消后仍会把剩余条目写完） |
| D4 | 守门测试放进上游既有的工程测试清单，归档由测试按 ustar／PAX 手写生成 | 工程测试面是回归门实际跑到的那一面；越界路径、超长链接这类恶意输入在磁盘上造不出来，也不该由被测的 `tar` 库自己产生 | 放在端到端用例里（否决：本机跑不了 Electron 端到端，等于没有守门） |
| D5 | 依赖覆盖项换基线重解析时，钉值不得把任何依赖方降级；`@ai-sdk/provider-utils@4` 由 4.0.33 抬到上游自解析的 4.0.69 | 上游 4.2.0 的 `@ai-sdk/google@3.0.152` 精确声明 4.0.69，并从它导入三个新导出项；钉在 4.0.33 等于降级，分叉 CLI 打包在 esbuild 这一步报 4 个「No matching export」后失败（验证第 9 条）；4.0.69 不低于当初的修补版本，审计读数不变 | 保持 4.0.33（否决：升级后的引擎包造不出来）；把覆盖项收窄成只管出了通告的几个版本（否决：要给 pnpm 写范围选择器，本仓没验证过这种写法） |
| D6 | 上游自带的守门失配用独立小补丁 020 修，改字符串而不加豁免 | 去掉系统临时目录字面量才是把原因修掉；豁免是绕开规则；独立成枚便于上游自己修掉后单独退役 | 并进 019（否决：两件事无关，退役条件不同）；改豁免表（否决：绕规则） |
| D7 | 引擎部署位 `~/.hermes/ycode/zcode.cjs` 本批不覆盖 | 部署位被线上网关与推演占用，换装要另择时机；本批只在工作树内构建并做隔离冒烟 | 构建后立即覆盖（否决：未获指令，且会影响在跑的会话） |
| D8 | 上游新增的 `.log` 测试夹具强制入库 | 对账发现它被仓根 `*.log` 忽略规则挡在库外，不入库则换血后的树与上游不一致 | 改忽略规则（否决：会连带放开 vendor 下其他日志文件） |
| D9 | 宿主侧只改钉注，不扩会话投影的形状 | 上游 4.2.0 的 v4 协议只新增可选字段（`activeInputClientId`、`parked`、`clientId`、`latestFileChanges` 等），向后兼容；投影白名单按设计不透传未知字段 | 透传新字段（否决：没有消费方需要，属功能吸收，另立批次） |
| D10 | 钉值改动落在 013 原位，不另立新补丁 | 013 的锁文件段本批本来就要重新生成，哈希必变；「改 013 会让已注入的树反向应用失败」这个顾虑（补丁 018 当时不改 013 的理由）在本批不成立，换血后每棵树都要 clean 与 inject 全量重放 | 新增 021 后序覆盖（否决：多一枚补丁、预算 19→20，同一个选择器的生效值分散在两处） |
| D11 | `@opentelemetry/core@2` 的钉值 2.8.0 不动 | 同一把尺子量下来只剩一条降级（`@opentelemetry/sdk-trace@2.12.0` 声明 core 2.12.0，实得 2.8.0）；树内 19 处安装位置、14 组依赖方从 core 导入的名字在 2.8.0 里都有；引擎自带的遥测包与已部署的 4.0.0 引擎是同一组合 | 抬到 2.12.0（同步批内否决：引擎自带的 9 个生产遥测包要换成新组合，本机没有遥测路径的动态验证手段；没有观测到故障就不动。同日用户裁决改为抬到 2.12.0，已执行，见文末补记） |

## 验证

以下为实测（2026-12-08，工作树 `.claude/worktrees/zcode-420-sync`）。

1. **来源与基线**：`git fetch` 后上游 main 头 `82a618d43999f50b22115cfba5d602ec2c6b9e8b`，标签列表最新仍是 v4.0.0；`git diff --shortstat a4b44451 82a618d4` 为 1315 文件 +137,744/−14,719；`vendor/zcode/package.json` 版本 4.2.0，`apps/zcode-cli/package.json` 版本 0.18.4。
2. **逐文件对账**：暂存区的 `vendor/zcode` 对上游提交，路径 19,604＝19,604，仅仓内有 0、仅上游有 0，对象号或模式位不同 1（`packages/android/gradlew.bat` 换行归一化，既有偏差）。`sample.log` 夹具经 `git add -f` 入库后「仅上游有」归零。
3. **补丁重放**：新基线首次试放 13 枚直放、4 枚失配；最终 `npm run clean` 反向 532 条零告警（studio 与 agent 513、zcode 19），`npm run inject` 应用 532 条，`RESULT status=complete`；二次注入重放 0 条。依赖类补丁的锁文件段按「净基线 → 013 → 014 → 016 → 019」逐阶段用 pnpm 10.33.2 `--lockfile-only` 解析，注入态锁文件与末阶段快照逐字节相同；`pnpm install --frozen-lockfile --prefer-offline` 通过（首次 1 分 13 秒，依赖仓已热后 11.9 秒）。阶段 1 的中间锁文件在两次运行里有 1 行对等依赖后缀顺序不同，被阶段 2 覆盖，终态相同。换血过程中踩到「在 vendor 子目录里裸跑 `git apply` 会静默跳过并返回 0」，第一次「17 枚全过」是假通过，改用 `--directory=vendor/zcode` 在仓根执行后才是真结果。
4. **依赖审计**：换血前（4.0.0＋补丁）Ycode 面 34 条，其中 `tar` 19 条、含两条清单外高危；上游 4.2.0 净基线 295 条（127 高危、4 严重），`tar` 25 条含 1 条严重；只带既有补丁的重解析结果是同一组 34 条；加上 019 并清退豁免后 `node scripts/dependency-audit.mjs --json` 为 `status=pass`、Ycode 面 15 条全部在清单内，清单元数据 20/20。钉值由 4.0.33 抬到 4.0.69 之后复跑，读数相同。
5. **tar 修复的实测**（仓外脚手架 `/tmp/zcode-420-tools/check-archive.mjs`）：新实现配 tar 8.1.5，15 个场景全过——正常归档的内容、可执行位、目录内相对链接；越界路径、绝对路径、反斜杠、盘符、异常类型、越界链接、绝对链接、空链接、超限各一种全部拒收；非法压缩包报错；深度 20000 的链接目标 7 毫秒内拒收；三种中止场景。对照：原实现配 tar 7.5.21 跑同一份深层链接归档，堆上限 512MB 下约 2 秒 `FATAL ERROR: Reached heap limit`，进程崩溃；原实现在解包中途被取消后仍把剩余条目写完（3826 → 4000）。深度探测：256 层正常解出，512–1023 层被文件系统以 `ENAMETOOLONG` 拒绝，1024 层起由 tar 按深度上限拒收。
6. **守门测试**：`preinstalledArchive.test.ts` 8 例与 `preinstalledToolsFaultServer.test.ts` 10 例在工作区的工程测试工程里通过。变异探针四处全部被抓住：去掉文件系统代理（3 例转红）、去掉链接越界校验、去掉展开大小上限、放行上级目录（各 1 例转红），还原后 8 例复绿。类型检查（tsc 严格模式，对 tar 8.1.5 的类型声明）：解包模块、夹具函数、守门测试三处零错误。夹具函数新旧产出经系统 `tar -tvzf` 列表逐条一致。桌面包自身的端到端类型检查跑不成（项目引用依赖的 `dist` 缺位，既有限制）。
7. **Ycode 四面**（经回归入口，钉值抬过之后复跑）：类型检查 20 秒通过（首轮 135 秒），静态检查与库表契约通过；工程测试面 60 秒通过——182 文件通过、3 跳过，1196 例通过、25 跳过。工程测试面在 020 入册前有 1 例未过（`e2eRuntimePaths`，违规文件正是上游新增的那一个）；把该守门的判定原样搬到上游净基线导出树上，违规 1 个，4.0.0 基线为 0 个。
8. **钉注与载体守门**：`zcode-patches-guard`、`patches-series-guard`、`aistudio-complete-training-manual`、`zcode-engine-bridge`、`zcode-session-projection`、`zcode-patch-manifest`、`dependency-audit`、`verify-release-manifest`、`zcode-engine-ensure`、`merge-invariants`、`regression-matrix` 十一个文件逐个通过（后者在机制预算登记前有 2 例未过，登记后 48 例全过）。`npm run release:check` 通过（四模块对账 ycode=4.2.0，手册投影块与载体一致）；`node scripts/governance-lint.mjs --budget` 0 个问题。
9. **引擎构建与隔离冒烟**：
   - **首次构建失败**：`turbo run build --filter=@zcode/cli...` 在 `@zcode/cli#build` 一步退出 1，esbuild 报 4 个 `No matching export in "@ai-sdk/provider-utils/dist/index.mjs"`，全部来自 `@ai-sdk/google/dist/index.mjs`（第 287、1065、1068、5307 行）。服务端包的构建不报错，把问题掩盖了。
   - **定因**：仓外扫描（`override-downgrade-scan.mjs`，1891 个包清单、294 条可比的依赖声明）查出覆盖项把三个依赖方降了级：`@ai-sdk/google@3.0.152`（声明 4.0.69，实得 4.0.33）、`@ai-sdk/openai-compatible@2.0.60`（声明 4.0.39，实得 4.0.33）、`@opentelemetry/sdk-trace@2.12.0`（声明 core 2.12.0，实得 2.8.0）。抬钉值后复扫只剩最后一条；树内 7 个依赖 `@ai-sdk/provider-utils` 的包从它导入的名字在 4.0.69 里都有（同一脚本的通用形态，只看 CommonJS 产物）。
   - **重建**：`node scripts/zcode-engine.mjs ensure` 退出 0（10 秒，含按新锁文件补装依赖），`packages/server/dist/entry-http.js` 4,439,173 字节；分叉 CLI 退出 0，turbo 11 个任务全过（10 个缓存命中，3.1 秒），`apps/zcode-cli/packages/cli/dist/zcode.cjs` 31,906,356 字节，`--version` 输出 0.18.4（已部署件是 0.18.0）。
   - **ACP 冒烟**（仓外 `acp-smoke.mjs`：隔离 HOME，环境只放行路径与语言项，同一个桥 zcode-acp-server 0.82.1 分别带新旧两份引擎包）：`initialize` 新包 295 毫秒、已部署件 165 毫秒，应答形状一致；`session/new` 两边都返回会话号与五档模式（plan、build、edit、guarded、yolo，当前 yolo）；进程退出码都是 0，错误信号 0 条。
   - **服务端形态起停**（仓外 `server-smoke.mjs`：隔离 HOME、一次性凭据主密钥、空闲端口，不占 3030）：约 0.8 秒监听，`/ws` 握手打开（服务端日志记到 `[rpc:register] channel "marketing-touch"`），未设静态根所以 `GET /` 回 404，错误信号 0 条。这一种形态没有做新旧对照，原因见「未做与未验证」第 2 条。
   - 引擎启动后对外发起两条 HTTPS 连接（`lsof` 实测），去向没有追查。部署位 `~/.hermes/ycode/zcode.cjs` 未被改写（仍是 12-05 09:44 的文件）。
10. **合并档回归**（`npm run regress -- --scope merge --no-cache`）：首轮在提交前的工作树上跑，16 面 14 通过、2 失败、0 未执行（09:37:48–09:42:59，根 vitest 286 秒）。两个失败面共 9 例，都是文档侧的原因：`merge-invariants` 与根 vitest 里的 7 例是本批漏改（新规格没有登记进设计文档索引；五处「当前值」语句里的 Ycode 版本仍写 4.0.0），已补齐，对应守门文件单跑通过；另 1 例是检查口径造成的假红（设计导读里指向 `vendor/VENDOR.md` 第 87 行的锚点按已提交基线算行数，提交之后才成立）。提交之后在 `3d1a5e2ce` 上重跑：16 面 16 通过、0 失败、0 未执行（09:49:46–09:54:49，带 `--no-cache`）；根 vitest 283 秒，1348 文件通过、6 跳过，11659 例通过、14 跳过；`merge-invariants` 的清单、文档索引、L2 与收据四项都通过。推送前档的 Ycode 四面不在合并档内，读数见第 7 条。
    - 终态提交 `ea5c102a0`（只比 `3d1a5e2ce` 多规格与收据两份文件）上再跑一轮：15 面通过，`sim-gates` 一面未过——`simharness/tests/issue-clearance.test.sh` 第 175 行的 `printf … | grep -q` 在 `pipefail` 下撞上管道竞态（日志 `printf: write error: Broken pipe`），随后第 178 行的失败提示在 bash 3.2 下因 `$RC8）` 的全角括号被吞进变量名而中止脚本。该脚本本批没有改动（`git diff origin/main..HEAD -- simharness` 为空）；单独连跑 30 次 30 通过，经回归入口单独重跑该面 63 秒通过。这一面不改口径记为「间歇红已定因」，不记为通过。

**未做与未验证**

- 4.1.x 与 4.2 的新特性对本仓的功能级逐项对照没有做（与 4.0.0 批同挂）。
- 手写越界链接条目的夹具只在 Windows 的端到端故障用例里被调用，本机跑不了 Electron 端到端；该函数已单独实跑。
- 开发期仍由 013 的 `tar@7` 覆盖项约束的几条打包工具链依赖停在 `tar 7.5.21`，不在生产审计范围内，本批不处理。
- 桌面包整体的类型检查在本仓跑不成（既有限制），本批只对改动过的三个文件做了类型检查。
- 模型调用链路没有做真实调用：各 provider 适配器配 `@ai-sdk/provider-utils` 4.0.69 只做了导入名的机械核对，没有用真实凭据发过一次模型请求（新引擎不得对真实 HOME 起，冒烟一律用隔离 HOME，见验证第 9 条）。
- 遥测 core 留有一条降级（见 D11）；要清掉它得把钉值抬到 2.12.0，代价与验证缺口同 D11 所述。同日用户裁决抬到 2.12.0，已执行并补上遥测路径的动态核对，见文末补记。

**同批记下的三项既有隐患（同步批未动；三项同日都已处理，见文末补记）**

1. **回归矩阵里没有一面构建分叉 CLI 包。** Ycode 四面（类型检查、静态检查、库表契约、工程测试）都不构建它，它只在 `scripts/zcode-engine.mjs install-cli`（部署）时才构建，所以依赖覆盖项把它弄坏只能等到部署时暴露。2026-12-05 的补丁 018 就是同一类（013 的 zod 覆盖把打包脚本弄坏，补丁注释写明「此前没人构建所以没暴露」），本批是第二次。实测构建代价：上游包已构建时 3.1 秒，连同上游包首次构建约 25 秒。可行的防复发做法：加一面按路径触发（`zcode-patches/**`、`vendor/zcode/**`）的推送前测试面，只构建不安装；要在矩阵、机制预算与设计文档 §6.3 登记。
2. **Ycode 类型检查面的编译输出会覆盖引擎服务端的打包产物。** `packages/server/tsconfig.json` 的输出目录是 `dist`，类型检查面跑的 `tsc -b … packages/server …` 会往那里输出转译件与声明；tsup 的打包件也写 `dist/entry-http.js`，两者同目录。主检出的证据：`dist` 里 27 个文件同为 12-05 13:26:29 写入（`entry-http.js`、`http.js`、`entry-stdio.js` 等的转译件，连同各自的声明与映射）；入口是 2,501 字节的转译件（保留源码注释，导入 `@zcode/services/node`），而 tsup 配置写明工作区包要打进包（工作树 4.2.0 的产物是 4,439,173 字节）。在隔离 HOME 下直接启动这个入口报 `ERR_MODULE_NOT_FOUND … preinstalled-tools/validation.js`；裸 Node 从源码载入 `@zcode/services/node` 报同一个错，带 tsx 加载器可以载入（222 个导出）。目前它能自己恢复：构建戳记还是 11-24 的旧值，与当前指纹（17 枚补丁算出的 `fc74c5b7…`）不一致，下次经 `zcode:serve` 会先重建再启动。隐患在顺序：输入变了以后先跑 `ensure`、后跑类型检查，就会留下「戳记是新的、产物是坏的」的状态。可行的修法：产物新鲜度改看产物自身内容（戳记里记产物哈希），或让编译输出不落 `dist`。
3. **推演测试脚本里的管道竞态（存量）。** 2026-12-07 发版批把 yuan 脚本里的 `echo … | grep -q` 全部改成了 here-string，当时记下「其他 shell 测试套件没有清点」；本批合并档回归在 `issue-clearance.test.sh:175` 实际撞上一次，机器负载高时窗口更宽。同型写法在 `simharness/tests` 与 `simharness/mux` 的脚本里还有 43 处、分布在 11 个文件。修法同前：改成 here-string；该文件第 178 行 `$RC8）` 这类变量名后紧跟全角括号的写法加花括号，否则失败提示本身在 bash 3.2 下就会中止脚本。

## 任务卡七项

### 业务完成条件

`vendor/zcode` 入库子树与上游提交 `82a618d4` 逐文件一致；19 枚补丁在净基线上重放零失败、二次注入幂等；依赖审计面转绿且 `tar` 通告族复扫归零；Ycode 四面通过；版本载体、台账与钉注与真实基线一致；引擎两种形态构建通过并在隔离环境冒烟；合并档回归通过。

### 输入与来源

用户 2026-12-08 指令；上游 `zai-org/zcode` main 当日实测；`vendor/VENDOR.md`、`zcode-patches/series`；tar 8.1.5 的类型声明与迁移说明；两条高危通告 GHSA-5qxq-cgm8-6j7r、GHSA-343g-5v7x-x325。

### 工作流边界

换树只走上游归档整树替换（`vendor-sync.sh`＋`VENDOR_SYNC=1`），只在独立工作树里做，不动主检出的 `vendor/`；依赖解析只在 `vendor/zcode` 内执行；不覆盖引擎部署位；不写宿主；豁免清单只减不增。

### 工具与副作用

git（worktree、`VENDOR_SYNC=1`）、`npm run clean`／`inject`、pnpm 10.33.2、vitest、tsc、turbo、`npm run regress`、`npm run release:check`。副作用：工作树内 `vendor/zcode` 1315 文件换血；`upstream/zcode` 缓存树 HEAD 由 `a4b44451` 移到 `82a618d4`（主检出合并前，读取该缓存树的对照会暂时不一致）；隔离冒烟只在系统临时目录下起过引擎进程，均已退出。

### 结果与证据

各项读数见「验证」一节。

### 异常与恢复

补丁失配：逐枚真实应用定位后手工重锚，锁文件段按阶段快照重新生成；改补丁文件的顺序是先 clean、再替换补丁、再 inject，反了会原子失败（本批踩到一次，按提示重放恢复）。分叉 CLI 构建失败：按「覆盖项不得把依赖方降级」定因后抬钉值、重解析、重装依赖、重建。回滚方式：还原对应提交；基线回退同样带 `VENDOR_SYNC=1`。

### 验收反例

- 重放有失败却写「零失败」，或用在子目录里裸跑 `git apply` 的返回码当证据。
- 审计转绿靠的是往豁免清单里加条目，而不是 `tar` 真的升了版本。
- 写「已修复深层链接问题」却给不出原实现崩溃、新实现拒收的对照读数。
- 载体里仍写 4.0.0 或 `a4b44451`，或手册投影块与清单不一致。
- 构建出的引擎没有冒烟就写「引擎已更新」；或只构建了服务端包就写「引擎构建通过」。
- 换基线重解析依赖时，看到锁文件差异段删掉了比钉值更高的版本还写「钉值原样生效」。

## 设计文档影响

DESIGN_SYNC: touched
DESIGN_DOCS: docs/DESIGN.md, docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md

- `docs/DESIGN.md` §5.4 基线核实行与基线表：zcode 行进 4.2.0，核实事由随本批更新（行内改写，文件行数不变）。
- `docs/superpowers/specs/2026-10-23-swarmstudio-design-ledger.md` §C：zcode 基线谱系行进位，补一条本批核对段。
- 无设计语义变更。

## 补记：同日七项裁决后的变化

用户 2026-12-08 对同步批列出的待裁决逐项答复「合并推送并发版，需要，加，按建议，直接完成，抬到 2.12.0，要」。执行与读数在规格 `2026-12-08-decisions-execution-zcode-release.md`；这里只点明本规格哪些说法随之变化。当时清点的「43 处、11 个文件」按词法门同一把尺子重数是 48 处、12 个文件（`tests` 6 个、`mux` 6 个）。

- **D11 被裁决取代**：014 的 `@opentelemetry/core@2` 钉值由 2.8.0 抬到 2.12.0，抬后降级扫描归零；依赖豁免清单再清退 `@opentelemetry/core` 一条（20→19）。验证第 9 条「抬钉值后复扫只剩最后一条」是抬之前的读数。当时记下的验证缺口已补：遥测包 42 例通过，另有一次向本地监听端点的真实上报。
- **三项既有隐患都已处理**：回归矩阵新增 `yc-cli-build`（25→26 面）；构建戳记改成两行（输入指纹＋产物内容摘要），产物被盖能认出来；推演 `tests/` 与 `mux/` 的断言管道与变量花括号已改，并加词法门。
- **D7 与文首状态**：合并、推送、发版与部署位覆盖按裁决执行，终态记在后一份规格与发版规格里。
