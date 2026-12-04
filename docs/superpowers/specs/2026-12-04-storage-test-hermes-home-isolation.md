# 2026-12-04 storage 控制器测试隔离补全：HERMES_HOME 指向临时目录并自检数据根

> 缘起：2026-12-04 从 Hermes 启动的会话里跑本仓 vitest，`custom/server/controllers/system/__tests__/storage.test.ts` 的 clean 用例四次删掉了宿主 orchestrator profile 的 `logs/` 目录（14:53、15:01 两次、17:30），该 profile 当天 14:53 之前的日志历史全部丢失，本机无快照可恢复。根因：测试只改写 `os.homedir()`，而被测控制器经 `custom/server/lib/paths.ts` 的 `underHermes()` 解析数据根，显式环境变量 `HERMES_HOME` 优先于 `homedir()`；Hermes 启动的每个会话都带这个变量，且指向真实 profile。同一文件在带该变量的环境下还会报 4 例假红。

## 变更

1. **测试隔离补全（`custom/server/controllers/system/__tests__/storage.test.ts`）**：
   - 导入控制器之前执行 `vi.stubEnv('HERMES_HOME', <临时目录>/.hermes)`，让它与被改写的 `os.homedir()` 指向同一处；`afterAll` 里 `vi.unstubAllEnvs()` 还原环境。
   - 导入之后加一道自检：`underHermes('logs')` 必须落在临时目录内，否则抛错，使整个测试文件加载失败。自检不过时任何用例都不会执行，clean 用例自然也碰不到真实目录。
2. **不改控制器，也不改 `lib/paths`**：资源管理器的清理功能按设计操作运行时的 `HERMES_HOME`，越界的只是测试没有把自己的数据根钉住。
3. **规格与索引**：本规格，以及重生成的 `docs/manuals/aistudio-design-document-index.md`。机制预算增量为零：不新增脚本、门、钩子或 npm 脚本。

## 决策记录

| # | 决策 | 依据 | 代价 / 备选 |
|---|---|---|---|
| D1 | 在测试里把 `HERMES_HOME` 钉到临时目录，不让控制器忽略环境变量 | 控制器认 `HERMES_HOME` 是运行时契约，`lib/paths` 是它的单一事实源；越界的是测试 | 备选（让控制器拒用未经指定的根）会改变产品行为 |
| D2 | 除了钉住变量，再加导入后自检并让整文件失败 | 只钉变量时，日后有人改动 mock 或 `lib/paths` 的解析顺序，删除会再次静默落到真实目录；有了自检，隔离失效的表现是测试文件挂掉 | 测试文件多 7 行 |
| D3 | 本批只改这一个测试文件，不给其他测试批量加隔离 | 用户 2026-12-04 裁决只做这一项（四项裁决原文「A，不要，不要，不要」）；只读排查也没有找到第二处同类问题：改写 `homedir` 的 16 个测试文件里，12 个在两层导入之内触及 `lib/paths` 的调用方，其中 5 个已自行钉住 `HERMES_HOME`，其余 7 个逐个读过它们导入的模块，数据根走的是 web-ui 根（`HERMES_WEB_UI_HOME`），没有删除路径；只有 `runtimecaps` 会读 `HERMES_HOME` 下的 `.env` 与 `config.yaml`，且只读 | 排查只到两层导入，没有做全量传递闭包；7 个文件没有加同样的自检，日后若改用 `HERMES_HOME` 需各自补上 |

## 验证

- [x] `env -u HERMES_HOME npx vitest run custom/server/controllers/system/__tests__/storage.test.ts`：1 个文件、6/6 通过。
- [x] 同一文件在 `HERMES_HOME=<临时目录>` 下运行，该目录的 `logs/` 里预先放了 2 个标记文件：6/6 通过，2 个标记文件原样保留。修复前用同一做法对照复现过：4 例失败，标记文件被删。
- [x] 变异探针：临时去掉 `vi.stubEnv` 那一行，在同样环境下运行，测试文件加载失败并报「storage 测试的数据根不在临时目录内」，执行的用例数为 0，标记文件保留；还原后文件与本提交逐字节一致。
- [x] 修复后带 `HERMES_HOME` 运行期间，宿主真实 profile 的 `logs/` 目录创建时间保持不变（仍为当天 17:30:00）。
- [x] `env -u HERMES_HOME node scripts/regression-matrix.mjs run --scope merge`：16 面 15 过。vitest 面 1340 个文件、11485 例全部通过（14 例跳过），本文件 6/6 通过，但 vitest 进程以非零码退出：工作进程报了一次未处理错误 `Timeout calling "onTaskUpdate"`。只跑 vitest 面复跑一次，现象相同；把本文件临时换回修改前的内容做对照（同样去掉 `HERMES_HOME`），现象也相同，因此这个超时与本批改动无关。当天的测试整体比下午慢（例如 `overlay-pristine-replay.test.ts` 从 233 秒变成 355 秒），超时出现在这种负载下。
- [x] 回归矩阵的 `merge-invariants` 面在分支上通过；合并后在主干复跑的读数记在合并提交的说明里。

未做与未验证：排查其他测试只到两层导入，没有做全量传递闭包；没有给其他 11 个触及 `lib/paths` 调用方的测试文件加同样的导入后自检。因此「跑 AIStudio 测试前去掉 `HERMES_HOME`」仍作为宿主侧的并行约定保留。vitest 面的非零退出没有解决：没有定位是哪一个测试让工作进程阻塞超过 60 秒，这台机器在同等负载下跑推送前档时仍会遇到。

## 任务卡七项

### 业务完成条件
带 `HERMES_HOME` 的会话运行 `storage.test.ts` 时，不再读写 `HERMES_HOME` 指向的真实目录；该文件在带与不带这个变量的环境下都是 6/6 通过；隔离一旦失效，测试文件在加载阶段失败且不执行任何用例。

### 输入与来源
用户 2026-12-04 裁决（四项裁决「A，不要，不要，不要」：做测试根治，不做全仓 fsck、不做本地 bundle、不排查状态库备份）；根因证据为 `custom/server/lib/paths.ts` 的 `hermesHome()` 与当天的对照复现。

### 工作流边界
只改这一个测试文件、本规格与设计索引；不改控制器和 `lib/paths`；不推送远端；不触碰 `vendor/` 的提交状态和其他会话的 worktree。

### 工具与副作用
写入本仓文件，产生本地提交并合入本地主干；运行测试时只读写临时目录。

### 结果与证据
目标测试在两种环境下各 6/6 通过；变异探针证明自检会拦下整个文件；合并档回归读数见「验证」。

### 异常与恢复
自检失败时测试文件加载失败，用例数为 0；需要回退时对本提交执行 `git revert`，回退后带 `HERMES_HOME` 运行会重新具备删真实 `logs/` 的风险，所以回退前必须先确认所有会话都不带该变量跑测试。

### 验收反例
1. 去掉 `vi.stubEnv` 那一行，在带 `HERMES_HOME` 的环境下运行该文件：测试文件必须加载失败，`HERMES_HOME` 指向目录里的文件数不得减少。
2. 在 `HERMES_HOME=<logs 里有标记文件的目录>` 下运行修复后的文件：6/6 通过，标记文件仍在。

## 设计文档影响

DESIGN_SYNC: none —— 本批只补测试隔离，不改运行时行为、对外契约与数据面；被测控制器与 `lib/paths` 均未改动。
