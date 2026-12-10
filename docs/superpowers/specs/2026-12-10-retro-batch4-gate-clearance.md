# 2026-12-10 批四·挂账门定谳与 SCAN_ERROR 根治：十二门逐门台账、枚举器空格路径修复、切换器走查闭环

## 背景

批三把 13 个缺口门实测后仅 security.sast-audit 入发布步序，十二门挂账。本批开工先做定谳：逐门抓取执行器与完整失败输出，把「挂账」收敛成有根因的处置台账。另有两件未闭环项：inventory-verify 的 SCAN_ERROR（批三实施中定谳的既有缺陷）与批一遗留的档位切换器 403 界面走查。

## 变更

### 1. 十二挂账门定谳台账（只读诊断，不改门定义）

逐门以 `qgate run <id> --trigger release --require-pass --no-cache --include-disabled` 复测并读执行器定义，台账如下（处置列=本批结论）：

| 门 | 判定 | 根因 | 处置 |
|---|---|---|---|
| delivery.operational-readiness | CONDITIONAL | 执行器报 `ops-artifacts-present:not-exercised`——门验发布语境工件，非发布期无对象可验 | 语境门：发布期自然转实；不入发布固定步序 |
| delivery.release-evidence | CONDITIONAL | 同上（`release-evidence-present:not-exercised`） | 同上 |
| delivery.runtime-evidence | FAIL | files 执行器要 `docs/evidence/*runtime-proof.json` 且含 `"launchOk": true`——运行期证据由真实运行产出，本仓当前无该产物 | 挂账：由真实推演运行产出证据后自然转实 |
| api.contract-alignment / surface-register / consumer-matrix / contract-breaking | CONDITIONAL×4 | 执行器 error（无信号）——门 diff `.qgate/observations/api-expected.json` 与 `api-observed.json`，两份观察文件的生产管线从未建设 | 挂账=立项：API 面观察管线是独立工程 |
| architecture.fitness | FAIL | 执行器跑 `npm run arch:check`——**脚本在 package.json 不存在**（吸收批登记门时指向未建设的检查器） | 挂账=立项：架构规则检查器建设 |
| schema.migration-safety | FAIL | 执行器跑 `npm run db:migrate:check`——脚本同样不存在 | 挂账=立项：迁移安全检查器建设 |
| data.persistence-integrity | 执行失败 | 需要活体服务（server not ready） | 语境门：需持久层活体 |
| L5.technical-debt | CONDITIONAL | 执行器 error——债务登记簿（debt register）不存在 | 挂账=立项：债务登记簿与登记流程 |
| L0.intent-drift | 语境通过 | 推送实测：任务卡登记后 scope-check 与 intent-drift 双 PASS（pre-push 门集实测） | works-as-designed，非缺陷 |

定谳结论：十二门无一是「检查器坏了」，全部是「检查器依赖的基础设施从未建设」（7 门）或「语境证据未产出」（5 门）。清偿=逐项立项建设基础设施/产出证据，不是一批能「修绿」的对象。本批把台账钉进规格作为排期依据；release profile 的门集不动（吸收批设计如此，门在发布档等待基础设施到位）。

### 2. SCAN_ERROR 根治（inventory-verify 枚举器）

`_enum_count` 的 R118 加固（`printf '%q'` 后插入命令串）在模板自带的双引号内把空格转义成字面反斜杠——`find "${PROJECT_DIR}"` 替换后变成 `"...proj\ dir"`，反斜杠在双引号内是字面量 → find/grep 拿到错误路径 → 全维 SCAN_ERROR。路径含空格的项目（macOS 用户目录惯例）全维不可用。

改动：项目路径改经**环境变量**传递——`export PROJECT_DIR="$PROJ"` 后直接 eval 模板原文，模板内 13 处 `"${PROJECT_DIR}"`（inventory-dimensions.conf 全量核对）由环境展开：值只是数据不是语法，注入防线与 %q 同级且不破坏引号语义。

验证：空格路径夹具全维 rc=0 无 SCAN_ERROR 且枚举计数真实非零（态 24 三断言入 test-inventory-verify.sh）；注入探针（路径含 `$(touch marker)`，无 conf 形态）实测值不成语法（marker 未创建——对照实验证明 conf source 的执行是另一条既有路径，与本枚举器无关）；变异探针改回 %q 插入，态 24 红。

### 3. 档位切换器 403 界面走查（批一遗留闭环）

隔离环境真实浏览器（Edge 无头，9 项全过，74 秒）：普通角色打开 `/matrix`，切换器弹层列出他人档位（夹具配假凭据使列表非空），点击切换 → 界面如实显示「无权切换到档位 b4-foreign（需要对该档位的授权，或由平台超级管理员操作）」；对照接口断言（本人档位 404 归属判定已过、他人 403）；页面无未捕获异常。批一变更 5 的「档位切换器界面走查」遗留项闭环。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 十二门以定谳台账收口，不做假清偿 | 七门的基础设施是独立工程（架构检查器/API 观察管线/债务登记簿/迁移检查器），一批塞进来必然是空壳；台账给排期依据 | 挂账转「已定谳待立项」。备选「挑两个门做个最小实现凑绿」被否：门无消费方时凑绿是假绿 |
| D2 | 枚举器改环境变量传递而不是修 %q 的引号 | 模板引号形态是数据（13 处双引号），修 %q 要按每个模板的引号语境分别转义，环境变量传递一次解决且注入防线同级 | 模板内若出现裸 `${PROJECT_DIR}`（无引号）会坏——conf 全量核对无此形态，测试锚定 |
| D3 | conf source 的执行语义不在本批修 | precheck.conf 被 source 时执行自身内容是既有语义（R118 修的是枚举 eval 插入）；真实场景 conf 是用户自己写的项目配置 | 对照实验已把两条路径分开（无 conf 夹具新代码不执行值）。如要收紧 conf 语法白名单属新立项 |

## 验证

- [x] 变更 1：台账逐门实测读数（见变更 1 表）；真内置门 pin 在本批全程未动（git status 实测）。
- [x] 变更 2：态 24 三断言绿；空格路径夹具 rc=0；注入探针 marker 未创建（无 conf 形态）；变异探针改回 %q，态 24 红。
- [x] 变更 3：隔离走查 9/9（截图 b4-switch-403.png 在仓外 /tmp/retro-b4-walk/out3/）；接口断言 2 项含在内。
- [x] 整机（2026-12-10）：`npm run regress -- --scope merge` 16 面全部通过、0 失败、0 未执行（第一遍 vitest 面红 2 例＝本批与推送卡归还两份规格未进设计索引 902→904——gen-doc-indexes 重生成后全绿；第一遍其余 14 面已全绿）。vitest 面 1377 个文件、11998 例、0 失败。swarm-yuan 0-2 级 119/0。

## 设计文档影响

DESIGN_SYNC: none（枚举器是生成器工具链的缺陷修复；门台账是运行态诊断，设计正本不承载）。

## 任务卡

- 范围：skills/swarm-yuan/scripts/inventory-verify.sh、tests/test-inventory-verify.sh、本规格。
- 验收条目：态 24 三断言；变异探针红；走查 9/9；回归全档绿。
