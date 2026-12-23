# Ycode 依赖三次刷新：清掉依赖审计面的清单外高危（zcode 补丁 021，2026-12-22）

> 来源：用户 2026-12-22 对 L058 交付待裁决项 1 裁决「选 1A」——另立依赖安全批，升级 ycode 锁定版本并回归引擎测试面。
> 前情：L058 吸收批（OpenViking 团队上下文）合并档回归 16 面 13 通过，`dependency-audit` 面在主干基线上有 1 条清单外高危；当时未改依赖，留作待裁决。

## 变更

### 阻断项与引入路径

- 阻断项是 parse5 的 `GHSA-wp8c-jm64-5g84`（CVE-2026-133245，高危，2026-11-19 发布）：两个连续低位代理项（U+DC00 U+DC00）被当成一对解码，得到越界码点 0x110000，`parse`、`parseFragment` 与流式入口抛未捕获 `RangeError`，进程崩溃。影响范围 `>=7.0.0 <8.1.1`。
- 受影响版本 7.3.0 在锁文件里有两条引入路径：
  - 直接依赖：`packages/design-runtime` 钉 7.3.0。设计运行时用 `parse` 带位置信息解析设计产出的 HTML（`src/sourceEdit.ts:47` 与 `:273`，只用 `parse` 与两个类型），是产品内唯一导入 parse5 的文件。它导出的五个函数经包入口转出口，产品代码里的引用方只有一处：界面包的 React 钩子 `packages/ui/src/browser-use/useBrowserDesignSourceWriter.ts`（浏览器设计模式的属性面板写回源文件，解析对象是模型改写过的页面源码）。引擎服务端打包产物与部署位分叉 CLI 包里既没有 parse5，也没有这段消费方代码；界面那条路径上 parse5 是运行时从 `node_modules` 加载的，修复落到磁盘靠按新锁文件重装依赖（核实读数见「验证」第 19 项）。
  - 传递依赖：cheerio 1.2.0、hast-util-from-html 2.0.3、hast-util-raw 9.1.0 都声明 parse5 ^7。
- cheerio 最新版 1.2.0 仍声明 parse5 ^7.3.0。只把 design-runtime 升到 8.1.1，7.3.0 仍留在依赖图里，通告不会消。

### 做法（zcode-patch 021）

- 新增 `zcode-patches/021-deps-security-overrides-20261222.patch`，登记进 `zcode-patches/series`。它在根 `package.json` 的 `pnpm.overrides` 原位抬 5 条既有钉值、新增 8 条，锁文件随之重新解析（pnpm 10.33.2 `--lockfile-only`）：

| 类别 | 选择器 | 旧值 → 新值 | 清掉的通告 |
|---|---|---|---|
| parse5 族 | `parse5` | 新增，钉 8.1.1 | GHSA-wp8c-jm64-5g84（高危） |
| parse5 族 | `parse5-htmlparser2-tree-adapter@7` | 新增，钉 8.0.2 | 配套适配器 |
| parse5 族 | `parse5-parser-stream@7` | 新增，钉 8.1.1 | 配套流式包 |
| parse5 族 | `hast-util-from-html@2` | 新增，钉 2.1.0 | 2.1.0 起改用 parse5 ^8 |
| parse5 族 | `hast-util-raw@9` | 新增，钉 9.2.2 | 9.2.0 起改用 parse5 ^8 |
| 生产依赖 | `protobufjs@7` | 7.6.5 → 7.6.6 | GHSA-85hq-9rm8-3w8q（低）、GHSA-vr58-973w-rrxh（中） |
| 生产依赖 | `semver@7` | 新增，钉 7.8.6 | GHSA-rfgr-cjwv-66j6（中，7.x 支线） |
| 生产依赖 | `semver@6` | 新增，钉 6.3.2 | GHSA-rfgr-cjwv-66j6（中，6.x 支线） |
| 开发工具链 | `vite@7` | 7.3.7 → 7.3.8 | GHSA-p4f5-76q4-ffq7（严重） |
| 开发工具链 | `vite@8` | 8.1.6 → 8.1.7 | GHSA-p4f5-76q4-ffq7（严重） |
| 开发工具链 | `fast-xml-parser@5` | 5.12.0 → 5.12.1 | GHSA-7cfw-w2rf-f3jc（中） |
| 开发工具链 | `http-cache-semantics@4` | 新增，钉 4.3.0 | GHSA-f27v-pv5m-c5g6（高） |
| 开发工具链 | `tar@7` | 7.5.21 → 7.5.24 | GHSA-ph3c-p786-j4rp（中；另 15 条 tar 通告修复线在 8.x，仍留） |

- 候选版本全部取源站实测发布满 7 天者（最新的 parse5 8.1.1 发布 44 天、hast-util-raw 9.2.2 发布 16 天、tar 7.5.24 发布 25 天）。
- 既有钉值不改原补丁、由后序补丁覆盖，做法与 016 覆盖 013 相同：已注入的树反向应用要靠原补丁哈希。
- 重解析结果：包条目 2473 → 2472，不同包名数 1994 不变，快照键数 1616 不变；15 个包的版本集合变化（12 个是主动改的，另 3 个是连带：`fast-xml-builder` 1.3.1→1.3.2，`domhandler` 与 `domelementtype` 各新增一个 6.x／3.x 版本给适配器 8 用、旧版保留给 htmlparser2 10），真降级 0，没有包被整个移除。包条目净少 1 条的来历：`parse5` 两条并一条、`entities` 四条并三条、`semver` 四条并三条（各少 1），`domhandler` 与 `domelementtype` 各多 1 条。
- 依赖审计面转绿：生产依赖审计（ycode 面）通告 23 → 18 条，清单外 8 → 3 条，清单外高危 1 → 0；已接受通告清单 19 条无失效条目，条数不变，`config/accepted-vulnerabilities.json` 零改动。

### 强推 cheerio 用 parse5 8 的依据

- 接口面：cheerio 只用 parse5 的公开接口（`parse`、`parseFragment`、`serializeOuter`、适配器的 `adapter`、`ParserStream`），内部接口都封装在两个适配器包里，适配器 8.x 本就为 parse5 8 而写。
- 使用面：全部已入库 zcode 源码对 cheerio 零导入。网页抓取工具自 4.2.0 起用正则把 HTML 转 Markdown（`core/src/tool/handlers/webfetch-content.ts:59`），cheerio 只剩 `core` 与 `adapters` 两个 `package.json` 里的声明，属遗留依赖，运行时不被调用。
- 行为对照（外置盘一次性沙箱，cheerio 1.2.0 配 parse5 7.3.0 对 8.1.1，39 个场景）：35 项逐字节相同（文档与片段解析、往返幂等、选择器、属性与表单取值、增删改节点、遍历、位置信息、解析选项、原生接口、流式解析）；1 项是漏洞修复本身（四个入口由抛 `RangeError` 变为不抛）；3 项同属同一差异——属性值里的尖括号在序列化时转义为 `&lt;` `&gt;`，解析所得属性值逐字相同，重新解析得到同一棵树。该差异对应 parse5 8.1.0 发布说明里「entities 升到 9.0.0，属性值里的 `<` 和 `>` 会被转义」一条，在产品内不可达。
- parse5 8.1.1 的发布说明写明这一版一次修复 19 个安全相关问题，有 CVE 编号的只有两条，其余 17 条没有通告。升级的价值不止于清掉这一条被标记的通告。

### 仍不修的通告与理由

生产依赖审计余下 3 条清单外通告都是 css-what 6.2.2（三条中危，修复线 ≥8.1.0，要 6→8 跨大版本，经 cheerio-select 引入；与 cheerio 同属遗留依赖，产品内不可达），留到基线换血。全部依赖审计里另有几条开发依赖通告同属跨大版本或无修复版：plist（3→5）、deepmerge-ts（7→8）、serialize-javascript（6→7）、esbuild（0.27→0.28）、unzipper（被 exceljs 钉旧版）、extract-zip（无修复版）、glob（需 14.x）。这些只出现在开发依赖面，审计脚本按设计不拦。

### 配套登记

- `zcode-patches/series` 头注写明 021 的背景、依据、做法与退役条件。
- `RELEASE-MANIFEST.json` 的 `modules.ycode.activePatchCount` 19 → 20，`notes` 补 021 一句。
- `config/mechanism-budget.json` 的 `limits.zcodePatches` 19 → 20，`changes` 追加一条记档（补丁随上游重锚日常增减，这一类不贴死、无配对退役）。
- `custom/__tests__/zcode-patches-guard.test.ts`：登记 021；把「去重后的覆盖项数 = 总数 − 2」改为按点名清单计算——被后序依赖类补丁以 `+` 行重写过的选择器共 8 个（dompurify@3、node-forge@1 由 016 覆盖 013；tar@7、protobufjs@7、vite@7、vite@8、fast-xml-parser@5 由 021 抬值；`@ai-sdk/provider-utils@4` 的值未被 021 改动，只因新增行接在它后面、行尾多了逗号而出现在 `+` 行里）。清单与实测不一致即红。
- `vendor/VENDOR.md` 补 021 记档；`docs/DESIGN.md` 的机制预算当前值行订正为 patches 515／515、zcodePatches 20／20（原行写着 514，已滞后于在册的 515），依赖安全刷新决策表补 021 一行。
- 新增守门 `custom/__tests__/ycode-deps-security-021.test.ts`：只读文件、不加载 zcode 源码（根测试面在全新检出与持续集成里没有 zcode 依赖，加载源码的断言会把根测试面绑到「依赖已装」这个前提上）。它对注入态 zcode 树断言 12 条钉值在 `package.json` 与锁文件顶部覆盖项里、锁文件包条目里 parse5 只剩 8.1.1、cheerio 解析到 parse5 8.1.1、重解析后包条目数与降级扫描结果不变；zcode 树缺席时整组跳过并说明原因。漏洞触发输入经 design-runtime 调用路径的动态验证在外置沙箱完成（见「验证」第 1 项）；给 design-runtime 新建测试文件并登记工程测试清单属于另一批的范围，本批不做。

验收口径：`When` 依赖审计面在注入态 zcode 树上执行 `Then` 退出码 0 且清单外高危为 0；`When` 对新锁文件做降级扫描 `Then` 真降级为 0；`When` 守门测试的点名清单少一项 `Then` 该用例失败。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 用根覆盖项整族升 parse5 到 8.1.1，不采用「只升 design-runtime」 | cheerio 最新版仍声明 parse5 ^7，只升直接依赖时 7.3.0 留在依赖图里、通告不消（锁文件 `cheerio@1.2.0 → parse5: 7.3.0`） | 替代做法是把 cheerio 一并升级或移除；cheerio 在源码里零导入，移除声明属于上游代码改动，超出依赖刷新范围 |
| D2 | 强推 cheerio 用 parse5 8 以外置沙箱实测作依据，不只凭接口面推断 | 2026-12-08 的教训：覆盖项会把依赖方降到低于其声明下限，四面全绿而 CLI 构建失败 | 对照只覆盖 cheerio 的公开用法；产品内无调用路径，实际风险为零。沙箱用 pnpm 10.33.2（与仓库钉的版本一致），更新的 pnpm 不再读 `pnpm.overrides` 字段，会造成假对照 |
| D3 | 既有钉值原位改在新补丁里，不改 013／014 | 与 016 覆盖 013 同一做法：已注入的树反向应用要靠原补丁哈希 | 守门的「去重差值」从 2 变 8；守门改为点名清单，漏登记即红 |
| D4 | 同批顺带抬 12 条钉值，不只修阻断的那一条 | 其中两条是严重级（vite），都在开发工具链，审计脚本按设计不拦；同大版本可修、发布满 7 天、重解析代价一次付清 | 每多抬一条就多一分连带变化；降级扫描与引擎五面回归是代价的兜底 |
| D5 | 跨大版本与无修复版的通告不修，留到基线换血 | css-what、plist、deepmerge-ts、serialize-javascript、esbuild 需跨大版本，等于替第三方父包做未验证的兼容承诺；extract-zip 无修复版；unzipper 被 exceljs 钉死 | 开发依赖面的这些通告继续存在于审计输出；上游刷新锁文件后按退役条件收编 |
| D6 | 新增补丁 021 而不是改 016 | 016 的主题与日期已记档（2026-12-04），混入会让台账读不出各批的边界 | `zcodePatches` 上限 19 → 20；该类不贴死，无需配对退役 |
| D7 | `@ai-sdk/provider-utils@4` 留在守门点名清单里 | 它在 021 的 `+` 行里出现一次（行尾逗号变化），按 `+` 行计数它算一次重写；从清单去掉会让断言红 | 注释写明真实原因，避免后来者误以为它的值被改过 |

## 验证

以下读数均为 2026-12-22 至 12-23 实跑采集。

1. 漏洞触发条件复现（外置沙箱，cheerio 1.2.0 配 parse5 7.3.0）：`load('<p>\uDC00\uDC00</p>').html()` 抛 `RangeError: Invalid code point 1114112`；四个入口（整页、片段、原生 `parse`、原生 `parseFragment`）全部抛错。同一输入在 parse5 8.1.1 上四个入口全部不抛。
2. 行为对照（同上沙箱）：39 个场景，35 项摘要值相同，4 项不同（1 项漏洞修复、3 项属性值尖括号转义）；零探针报错。探针第一版有三处自身问题，订正后才取得本读数：候选沙箱最初只把 parse5 8.1.1 装成顶层依赖、cheerio 仍解析到 7.3.0（假等价）；沙箱 pnpm 版本比仓库的新、忽略了 `pnpm.overrides`；版本读取在隔离布局下读不到（改为从磁盘路径读实际加载的文件）。
3. 冻结模式复解析：注入态锁文件上 `pnpm install --lockfile-only --frozen-lockfile` 退出码 0，`package.json` 与 `pnpm-lock.yaml` 字节未变（sha256 `a458a4cd…` 与 `4b944e55…`）。
4. 重解析：`pnpm install --lockfile-only --ignore-scripts` 退出码 0；`parse5` 在锁文件里只剩 8.1.1 一个版本，`cheerio@1.2.0` 解析到 parse5 8.1.1、适配器 8.0.2、流式包 8.1.1。
5. 降级扫描：独立两法核对。按 `packages:` 段比较，包条目 2473 → 2472、不同包名数 1994 → 1994、快照键数 1616 → 1616，15 个包的版本集合变化，最高版本下降的包 0 个，被整个移除的包 0 个。本项首轮把「不同包名数」误写成「包条目数」（脚本的键切分把同名多版本并成一个键），由新守门的条目数断言抓出后订正。
6. 依赖审计（`node scripts/dependency-audit.mjs --json`，重解析后的工作树）：`status=pass`，退出码 0，`blocking=0`；studio 面共 10（清单内 7、新出现 3、高危 0），ycode 面共 18（清单内 15、新出现 3、高危 0）；失效条目 0，清单元数据完整度 19／19。
7. 守门 `custom/__tests__/zcode-patches-guard.test.ts`：6 例通过。变异探针：从点名清单抽掉三项后该用例失败 1 例，还原后文件 sha256 前缀 `1205ade9748d5fc1` 与原文件一致。
8. 机制预算：`node scripts/governance-lint.mjs --budget` 输出 `0 problem(s), 44 warning(s)`（44 条为已冻结 `decisions.jsonl` 的存量行缺字段告警）。
9. 新守门 `custom/__tests__/ycode-deps-security-021.test.ts`：5 例通过。变异探针三例全部被杀——锁文件换回阶段 0 快照后 3 例失败；`package.json` 里 parse5 钉回 7.3.0 后 1 例失败；补丁文件里删掉 tar@7 抬值行后 1 例失败。还原后三文件 sha256 前缀与变异前一致（锁文件 `85233492378c8352`、`package.json` `ad3e93c754b60a7d`、补丁 `5edc1ea19a82be0e`）。这条守门的条目数断言还抓出了本规格初稿的一处口径错误（见第 5 项）。
10. 净基线注入：工作树先 `npm run clean` 回到净基线（zcode 的 `package.json` 只剩上游自带的 4 条覆盖项，`vendor/` 下零脏文件），再 `npm run inject`：20 枚补丁全部应用、`RESULT status=complete`，注入态 `package.json` 与 `pnpm-lock.yaml` 和补丁生成态逐字节一致（sha256 `ad3e93c7…` 与 `85233492…`）。二次注入命中 noop 哨兵（补丁面无事可做），幂等成立。这一步同时说明 021 在 013／014／016 之后按「后序覆盖前序」正确叠加。
11. 真实安装树上的修复验证（工作树 `vendor/zcode/node_modules`，按新锁文件装入）：adapters、core、design-runtime 三个使用方都解析到 parse5 8.1.1；cheerio 1.2.0 解析到 parse5 8.1.1、适配器 8.0.2、流式包 8.1.1；整个安装树里 parse5 只有 1 份副本。漏洞触发输入在 cheerio 的 `load`、原生 `parse`、原生 `parseFragment` 三个入口全部不抛错。
12. 依赖审计复扫（同上真实注入的工作树，经补丁通道注入后）：退出码 0，`status=pass`，`blocking=0`，读数与第 6 项相同。其间有一次结果文件未落盘，原因是机器负载处于 100 以上的尖峰，重跑后取得本读数。
13. 引擎回归（官方入口 `npm run regress -- --axis <面>`，机器负载 20 至 120 之间波动）：`yc-typecheck` 298 秒通过、`yc-db-schema` 7 秒通过、`yc-lint` 4 秒通过，三面退出码均为 0。
14. `yc-test-eng`：`Test Files 182 passed | 3 skipped (185)`、`Tests 1196 passed | 25 skipped (1221)`，85 秒，退出码 0。该面包含 adapters 包（cheerio 所在的包）的测试与 019 带的 tar 解包守门用例。
15. `yc-cli-build`：依赖补丁完整性核对通过（10 枚、31 块，问题 0）；分叉 CLI 按依赖闭包构建 `Tasks: 11 successful, 11 total`；在一次性 HOME 下装载并执行 `--version`，输出 `0.18.4`；14 秒，退出码 0。2026-12-08 那次「四面全绿而分叉 CLI 在 esbuild 一步失败」由本面拦截，本批同一面通过。
16. 引擎五面（类型检查、工程测试、库表契约、静态检查、分叉 CLI 构建与装载）在同一棵树上逐面全部通过。
17. 合并档回归（`npm run regress -- --scope merge`）：**未执行**。回归入口的负载闸等了 600 秒，1 分钟负载一直在 32 至 202 之间（上限 30；另一会话启动了 Docker 容器栈并在拉镜像），按环境不满足退出码 2。没有改走全量 `npm test` 或直接 `npx vitest run` 绕过入口。
18. 合入前的替代验证（仓规允许的单目录直跑，两路并发）：`custom/__tests__` 47 文件 381 例、`scripts/__tests__` 54 文件 611 例，全部通过。本批不改任何服务端与客户端源码，受影响面就是这两个目录里的治理守门（补丁序列、发布清单、机制预算、文档索引、培训材料）。全量根测试面的其余部分（服务端与客户端单元测试）与构建面在本批合入前没有取得读数；用户知情后裁决合入。合并档回归在机器负载回落后补跑，读数补记在本节。
19. 漏洞代码落点核实（2026-12-23 合入后在主检出只读采集）。取 parse5 分词器的五个错误码字符串作指纹（`control-character-in-input-stream`、`noncharacter-in-input-stream`、`surrogate-in-input-stream`、`unexpected-null-character`、`unknown-named-character-reference`），在 parse5 7.3.0 的发行文件里命中 4 个文件、在 8.1.1 里命中 2 个文件。同一组指纹在部署位分叉 CLI 包 `~/.hermes/ycode/zcode.cjs`（2026-12-09 构建，31.9 MB）、工作树新构建的同名包、主检出 zcode 树八条产物线（design-runtime、formal-proof、provider、server、services、shared、ui、zcode-server-cli）的全部 3297 个构建文件里命中数都是 0。构建文件里与 parse5 有关的只有一处外部导入（`packages/design-runtime/dist/sourceEdit.js` 第 1 行）；含消费方代码的构建文件只有 4 个（design-runtime 的 `index.js` 与 `sourceEdit.js`、ui 的 `browser-use/useBrowserDesignMode.js` 与 `useBrowserDesignSourceWriter.js`），服务端产物与部署位 CLI 包里没有。所以本机现有产物没有执行 parse5 的路径；主检出安装树 `vendor/zcode/node_modules` 里的 parse5 仍是 7.3.0（entities 8.0.0、hast-util-from-html 2.0.3、hast-util-raw 9.1.0），由引擎脚本的 `deps`／`ensure` 按锁文件摘要判定未就绪后重装，回归矩阵引擎面的准备步会走到它。021 抬值的其余包里，部署位 CLI 包含 protobufjs 与 semver 的代码（指纹在包源码里命中 9 与 2 个文件，在部署位包里命中 44 与 3 处），不含 cheerio、tar、fast-xml-parser、http-cache-semantics、vite。本项前两轮读数无效，订正后才取得：`git grep -E` 不支持 `\b` 词边界，首轮「五个函数零引用」是假阴性，以定义文件作阳性对照后查出界面钩子；`grep -r` 与被包装的 `find` 不跟随指向外置盘的 `dist` 符号链接，首轮产物扫描一个文件都没遍历到。
20. 合并档回归补跑（2026-12-23 07:59 至 08:20，主检出，`npm run regress -- --scope merge --jobs 4`，并设 `AISTUDIO_REGRESS_MAX_WORKERS=2`；入口先在负载闸排队，负载回落才开跑）：16 面 15 通过、1 失败、0 未执行。通过的面与耗时：根测试 463 秒（`Test Files 1419 passed | 6 skipped`、`Tests 12845 passed | 15 skipped`）、服务端类型检查 15 秒、qgate 自测 20 秒、会话摩擦演进 8 秒、Python runtime 42 秒、技能注册表 52 秒、客户端类型棘轮 54 秒、治理预算 1 秒、合不变量 5 秒、发布清单 3 秒、引擎目录快照 1 秒、team 部署资产 186 秒、前端构建 64 秒、入口包体积预算、推演 harness 94 秒（31 文件 383 例）。失败的面是 `dependency-audit`（8 秒，退出码 1）：studio 面共 11 条（清单内 7、新出现 4，其中高危 1），ycode 面共 28 条（清单内 15、新出现 13，其中高危 4），阻断 5 条。注入态锁文件与 `package.json` 的哈希仍与第 10 项一致（`85233492…` 与 `ad3e93c7…`），所以这不是本批改动引起的：阻断项是 2026-12-22 新发布的四条高危通告，与本批抬值的包没有交集。
    - ycode，axios：GHSA-6746-99mh-37fc，受影响 `>=1.7.6 <1.21.0`，修复 `>=1.21.0`，现装 1.20.0，`packages/server` 的直接依赖。axios 1.21.1 在源站发布于 2026-11-09。
    - ycode，es-toolkit：GHSA-mc5p-3gj7-h877，受影响 `>=1.26.0 <1.53.1`，修复 `>=1.53.1`，现装 1.46.1，`packages/share-ui` 经 `@streamdown/mermaid` 与 mermaid 引入。es-toolkit 1.53.2 在源站发布于 2026-11-06。
    - ycode，domutils：GHSA-42h4-gpjh-8xhf 与 GHSA-67qx-9g9r-35qr，受影响范围到 4.0.2，修复 `>=4.1.0`，现装 3.2.2，只经 cheerio 引入。domutils 4.1.0 在源站发布于 2026-12-03。**覆盖项修不了它**：修复版属于下一代技术栈（domhandler 6、dom-serializer 3、domelementtype 3），而 cheerio 1.2.0 连同 cheerio-select 2.1.0、css-select 5.2.2、htmlparser2 10.1.0 整条链都声明 domutils ^3、domhandler ^5、domelementtype ^2。2026-12-23 做了沙箱对照：两份沙箱只差 domutils 3.2.2 与 4.1.2，其余逐包相同，跑同一套 39 场景探针；强推后 10 个场景抛 `TypeError: adapter.isTag is not a function`（选择器、属性与表单取值、增删改、属性与文本写入、克隆替换、遍历、位置信息），其余 29 个纯解析与序列化的场景不变。现实选项只有两个：等 cheerio 出基于新一代技术栈的版本，或把这两条通告列进已接受清单（cheerio 在 zcode 源码里零导入、不在任何构建产物里，见第 19 项）；后者是风险接受，须用户裁决。探针与结果在仓外 `/Volumes/nvme2230/lab-scratch/ycode-deps-sec/probe-cheerio-domutils/`。
    - studio，axios：同一条 GHSA-6746-99mh-37fc，现装 1.20.0，经 `@larksuiteoapi/node-sdk` 1.73.0 引入；studio 一侧沿用清单既有的 overrides 机制加一枚补丁，先例是补丁 818。
    这四条通告不在本批范围内，处置另立批次。本项读数取得后没有推送：合并档回归没有全过，是否带着这一面红先推送本批由用户裁决。

## 任务卡七项

### 业务完成条件

依赖审计面在主干基线上退出码 0、清单外高危 0；parse5 7.x 不再出现在注入态锁文件；引擎五面（类型检查、工程测试、库表契约、静态检查、分叉 CLI 构建与装载）在新锁文件的树上通过；守门与发布清单计数对齐 20 条补丁。

### 输入与来源

源站包元数据（2026-12-22 实测取自 registry.npmjs.org 完整元数据文档）、GitHub 通告 GHSA-wp8c-jm64-5g84、parse5 v8.1.1 发布说明、本仓 `zcode-patches/013`／`014`／`016`／`019` 与其 series 头注、规格 `2026-12-04-n38-pending-closeout.md` 与 `2026-12-08-zcode-420-sync-tar-fix.md`。

### 工作流边界

工作树 `.claude/worktrees/ycode-deps-sec-20261222`、分支 `fix/ycode-deps-security-refresh-20261222`（起自 `origin/main` `2738b62847`）。不改 `vendor/` 基线内容（改动全部经补丁在注入态生效），不动 `upstream/` 缓存树，不动宿主安装树与引擎部署位 `~/.hermes/ycode/zcode.cjs`（部署位替换须另行指令）。

### 工具与副作用

pnpm 10.33.2（`--lockfile-only`，只写锁文件）、`node scripts/dependency-audit.mjs`、vitest（单文件直跑）、回归矩阵官方入口（`npm run regress -- --axis <面>`）、外置盘一次性沙箱（`/Volumes/nvme2230/lab-scratch/ycode-deps-sec/`，不入库）。运行时副作用：无（本批不改任何运行时代码）。

### 结果与证据

「验证」段的复现读数、对照读数、降级扫描读数、审计读数与守门读数；沙箱探针与结果文件在仓外 `/Volumes/nvme2230/lab-scratch/ycode-deps-sec/probe-cheerio-parse5/`。

### 异常与恢复

重解析失败或降级扫描不为 0：丢弃本次重解析结果，从阶段 0 快照（`stage0-pnpm-lock.yaml`、`stage0-package.json`）恢复后收窄钉值重做。引擎任一面失败：按面归因，属本批钉值引起的回退该钉值并记录；属环境抖动的在安静窗口单轴复跑并如实写明两轮读数。补丁在净基线上应用失败：不带着冲突硬合，按 series 头注的退役条件处理。

### 验收反例

依赖审计仍报清单外高危 → 红例。锁文件里仍有 `parse5@7.x` → 红例。降级扫描出现最高版本下降的包 → 红例。守门点名清单与实测多写集合不一致 → 红例。`RELEASE-MANIFEST` 的 `activePatchCount` 与 series 在册数不一致 → 红例。

## 设计文档影响

DESIGN_SYNC: touched——`docs/DESIGN.md` 两处同批修订：机制预算当前值行订正为 patches 515／515、zcodePatches 20／20（原行 514 已滞后于在册数），依赖安全刷新决策表补 021 一行（阻断项、引入路径、做法与强推 cheerio 的实测依据）。
