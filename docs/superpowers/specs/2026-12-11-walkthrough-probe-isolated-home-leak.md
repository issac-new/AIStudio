# 走查探针隔离家目录泄漏根治（2026-12-11）

## 变更

**事故**：v1.0.31-overlay 发版回归的全量档里，治理走查面（`governance-rsi-walkthrough`）11 条判定失败（单文件回滚 409、多文件回滚 409、写盘漂移演练失败）。排查发现不是产品缺陷：探针把夹具写进了真实的 orchestrator 档位目录 `~/.hermes/profiles/orchestrator/`，多出 `profiles/p1/SOUL.md` 与 `skills/walk-skill/{SKILL.md,NEW.md}`（一个名为 `old-skill` 的空壳技能）；后端按隔离目录解析目标文件，找不到文件，回滚与写盘全部被拒。

**根因**（两处缺陷叠加，缺一不发生）：

1. 包装器 `scripts/regression/run-ide-smoke-face.mjs` 的 `runProbe` 把调用方环境原样传给探针。本会话环境里 `HERMES_HOME` 指向真实档位，探针因此继承了它。
2. 探针 `scripts/regression/governance-rsi-walkthrough.mjs` 优先采用环境里的 `HERMES_HOME`，没有时才落到「隔离目录/hermes」；而严格隔离模式下后端用的是「隔离目录/hermes」。两边不一致时，探针照环境变量写盘。

**修复**（两边各修一半，单修任一边都留口子）：

- 包装器新增 `isolatedHomeEnv()`：后端 `bootEnv` 与探针环境共用同一个函数取三个 HOME（`HERMES_WEB_UI_HOME`／`HERMES_HOME`／`HERMES_KANBAN_HOME`），探针环境里它排在透传环境之后，调用方环境里的同名变量被盖掉；`--probe-env` 显式给过的仍最后生效。非严格模式三者同为隔离目录根，`--isolated` 再分出 `hermes/` 与 `kanban/`，与原后端取值逐项相等。
- 纯函数层 `scripts/regression/governance-rsi-walkthrough-lib.mjs` 增两个函数：`isInsideDir(base, child)` 按路径分量判界（化成相对路径后排除 `..` 与 `../` 开头），`isolatedHermesHome(isolatedDir, ambient)` 只认隔离目录——环境没给按契约取「隔离目录/hermes」，环境给了但落在隔离目录之外返回 `null`。
- 探针把两道检查（缺隔离目录、家目录在隔离目录之外）提到浏览器加载与任何写入之前；后者退出 2 并点名两个目录。

**守门**：新增 `scripts/regression/walkthrough-isolation.test.ts`（12 用例）：两个纯函数的边界（同前缀兄弟目录、`..` 写法）；真起探针进程验证拒跑且两边目录零写入；从包装器源码取出 `isolatedHomeEnv` 直接执行并断言它在后端与探针两处各用一次、在探针环境里的次序。

**泄漏物处置**：五个路径的创建时间均为 2026-12-11 03:00:06（走查面当次运行时刻），`profiles/` 与 `profiles/p1/` 两个父目录也是当时新建，据此判定没有覆盖任何原有文件。三个文件按原相对位置移入 `~/.backup/walkthrough-leak-20261211/`，附清单与 sha256，真实档位恢复原状。

## 决策记录

- **D1 两边都修，不只修一边**。只修包装器：手动单跑探针时仍会吃到环境里的 `HERMES_HOME`。只修探针：包装器「探针与后端同一个家目录」只靠文档约定，下次改包装器的人不知道有这条约束。包装器由构造保证一致，探针在写盘边界上再做一次确定性检查（三条不变量之三：边界上的确定性检查优先）。
- **D2 并回既有脚本，不新增模块**。机制预算按 `scripts/` 下全部 `.mjs` 递归计数且上限须等于在册数（82）；先例是 2026-12-08 把小函数并回既有脚本、用例加在测试文件。判界函数放在探针既有的纯函数层，包装器内的取值函数不外传。
- **D3 判界是纯字面比较，不解析符号链接**。纯函数层的约定是无 IO。后果：隔离目录与家目录两侧写法不一致（如 `/var/…` 与 `/private/var/…`）会被拒跑——拒跑是安全方向，正常路径由包装器给出同一前缀，不受影响。经符号链接逃出隔离目录的情形不在本函数的判定内，由后端 `resolveManagedTarget` 的真实路径检查承担。
- **D4 非严格模式下探针同样拿到三个 HOME**。默认面探针 `ide-smoke.mjs` 不读任何 HOME 类变量、不起子进程，行为不变；两条走查面因此共享同一条规则，不分模式记忆。
- **D5 泄漏物先存档再移除**。移入备份目录是同卷改名，可按清单原样移回。

## 验证

- `npx vitest run scripts/regression/walkthrough-isolation.test.ts`：12 用例通过（变异探针读数见下）。
- 相邻面：`governance-rsi-walkthrough.test.ts`（纯函数层既有用例）与 `scripts/__tests__/regression-matrix.test.ts`（新测试文件被根 vitest 面自动覆盖，无未登记测试文件）通过。
- 治理走查面在「会话环境 `HERMES_HOME` 指向真实档位」这一事故原条件下复跑的结果，记在发版规格 `2026-12-11-release-v1.0.31-overlay.md`。
- 变异探针（每种改坏后单跑本测试，再还原复跑）：① 拿掉探针的拒跑分支 → 2 用例红；② 拿掉包装器探针环境里的 `isolatedHomeEnv()` → 1 用例红；③ 把判界改成字符串前缀判断 `resolve(child).startsWith(resolve(base))` → 3 用例红。还原后 12 用例通过。三种改坏都被拦下，守门有效。

## 设计文档影响

DESIGN_SYNC: none — 不改设计正本。走查面「只对严格隔离环境运行」的既有口径不变，本批把它在执行层补严；设计文档里没有描述探针与包装器如何取家目录的段落，无需同步。
## 任务卡

### 完成条件

会话环境把 `HERMES_HOME` 指向真实档位时，治理走查面照常通过，且跑前跑后真实档位下 `profiles/`、`skills/walk-skill/` 都不存在；包装器给后端与探针的三个 HOME 取值相同；探针在家目录落在隔离目录之外时，于任何写入之前退出 2。

### 输入与来源

发版回归里治理走查面 11 条失败的原条件；泄漏物五个路径的创建时间（2026-12-11 03:00:06）；包装器 `scripts/regression/run-ide-smoke-face.mjs`、探针 `scripts/regression/governance-rsi-walkthrough.mjs` 与纯函数层 `governance-rsi-walkthrough-lib.mjs` 的源码。

### 工作流边界

只改包装器的环境构造、探针的取值与前置检查、纯函数层的两个函数，并新增一份守门测试。不改走查面的判定内容；不改后端的隔离与目标文件解析；不新增 `.mjs` 模块（机制预算上限须等于在册数，决策 D2）。

### 工具与副作用

`npx vitest run scripts/regression/walkthrough-isolation.test.ts` 与 `npm run regress -- --axis governance-rsi-walkthrough`。守门测试会真起一次探针进程，验证拒跑且两边目录零写入。真实档位里的泄漏物已移入备份目录、没有销毁，可按清单移回。

### 结果与证据

本规格「验证」节：守门测试 12 用例、三种变异探针各自的变红数、相邻面的通过读数。走查面在事故原条件下的复跑结果记在发版规格 `2026-12-11-release-v1.0.31-overlay.md`。

### 异常与恢复

守门测试误红时先看被点名的目录：隔离目录与家目录写法不一致（如 `/var/…` 与 `/private/var/…`）会被判界拒绝，这是安全方向，改调用方让两侧前缀一致，不放宽判界。再次发现真实档位多出文件：先用创建时间判定是否覆盖了原有文件，再按清单移入备份目录。

### 验收反例

探针把夹具写进了隔离目录之外的任何路径 → 红例。后端与探针拿到的 `HERMES_WEB_UI_HOME`、`HERMES_HOME`、`HERMES_KANBAN_HOME` 任一不同 → 红例。判界用字符串前缀比较，把同前缀的兄弟目录当成目录内 → 红例。
