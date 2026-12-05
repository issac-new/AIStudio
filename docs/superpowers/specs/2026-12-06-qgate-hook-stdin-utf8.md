# 2026-12-06 qgate 钩子 stdin 读取 UTF-8 跨块截断修复

写给谁看：本仓 AI 会话与后续接手者，用来判断三个 qgate PostToolUse 族钩子的 stdin 读取为什么改、改成什么、凭什么这样改，以及守门测试如何钉住这个缺陷。

## 变更

三个 qgate 钩子读 stdin 的 Promise 用 `let data = ""; ... data += c` 逐 chunk 隐式把 Buffer 解码成字符串：

- `custom/qgate/plugin/hooks/post-tool.mjs:10-12`
- `custom/qgate/plugin/hooks/post-tool-read.mjs:27-29`
- `custom/qgate/plugin/hooks/post-tool-use-failure.mjs:10-12`

Node 流的 `data` 事件 chunk 按 pipe 读边界切分，与 UTF-8 字符边界无关。多字节 UTF-8 字符（中文载荷每字 3 字节）跨 chunk 时，前后两半各自被独立解码成 U+FFFD，`JSON.parse` 不会报错，污点静默进入 `input.tool_input.file_path` / `error.message` 等字段，随后原样写进 `.qgate/hooks.log` 与 `.qgate/reads.jsonl` 账本行（后者经 `/api/harness/obs-signals` 的 `contextReads` 面呈现）。缺陷形态与上游 Ponytail #1495（ebd8654c2）同型。

修复：三处统一改为 Buffer 数组累积，`end` 时 `Buffer.concat(chunks).toString("utf8")` 一次性解码：

```js
const chunks = [];
process.stdin.on("data", (c) => chunks.push(c));
process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
```

不改钩子的业务逻辑（归层、账本格式、fail-soft 语义、fire-and-forget 行为均不变），不改 hooks.json 接线。

新增守门测试 `custom/qgate/__tests__/qgate-hook-stdin-utf8.test.ts`：对三个钩子各构造含中文的 JSON 载荷，按字节边界切在一个多字节 UTF-8 字符中间、分两次写入子进程 stdin，断言账本行中文完好且不含 U+FFFD。修复前该测试红，修复后绿。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | Buffer 数组累积 + `Buffer.concat(...).toString("utf8")`，不用 `setEncoding("utf8")` | 两者运行时语义等价（Node 内部对 setEncoding 同样走 StringDecoder 缓冲不完整序列）；Buffer 累积把字节语义写在明面上，读代码即见跨块处理，三处可逐字节一致，且不依赖流解码器的隐式状态 | `setEncoding("utf8")`（否决：修复点不在字面上，靠 Node 文档保证正确性，复盘时不易看出曾经存在过按块解码缺陷） |
| D2 | 测试用真实 spawn 子进程 + 两次定时写入，不抽公共读取函数做单元测 | 任务约束为最小修复、不改钩子结构与业务逻辑；spawn 直测正身，避免「测复制品而非正身」的变异盲区 | 抽 `readStdin()` 共享模块（否决：三文件结构变更超出最小修复面；.mjs 钩子被 hooks.json 按路径引用，结构改动需同步接线验证） |
| D3 | 测试切割点动态取载荷中首个中文 UTF-8 首字节后 2 字节处，两次写入间隔 200 ms | 切割点动态计算使测试对载荷微调鲁棒；间隔取值留足子进程 node 冷启动并读走第一块的时间，保证旧代码确实产生两个独立 `data` 事件（修复前红是本测试的验收前提） | 固定切割下标（否决：载荷一改就失配）；零间隔连续写入（否决：内核管道可能把两次小写入合并成一个读事件，旧代码不触发、测试假绿） |
| D4 | 回归矩阵不加新条目 | 新测试落 `custom/qgate/__tests__/`，被 `vitest` 面 covers 的 `custom/**/*.test.ts` 与 `qgate` 面 paths 的 `custom/qgate/**`（推送前路径触发）双重承接；`discoverUncovered` 实证不报未登记（见「验证」第 4 条），新增条目反而冗余 | 在矩阵新增单文件条目（否决：covers 已覆盖，违反测试面登记的最小性） |

## 验证

1. 守门测试先红后绿（TDD 顺序），本轮实测：修复前 `npx vitest run __tests__/qgate-hook-stdin-utf8.test.ts`（cwd custom/qgate）3/3 红，失败输出即缺陷实证——reads.jsonl 行 `"path":"docs/\uFFFD\uFFFD计/中文路径-架构决策.md"`（「设」字被拆）、hooks.log 行 `"error":"\uFFFD\uFFFD文错误信息…"`（「中」字被拆）；修复后同命令 3/3 绿（`Tests 3 passed (3)`）。
2. 现有 qgate 测试面无回归：`npx vitest run`（cwd custom/qgate，回归矩阵 qgate 面同参数）243/243 全绿。首跑曾 242/243（`qgate-l0-w5.test.ts` 一例 spawn distCli 30s 超时），单跑该文件 7/7 过、全量复跑 243/243，判定为并发偶发，与本修复无因果（该测试不经过本次改动的三个钩子文件）。
3. 三个钩子语法检查：`node --check` 逐一通过（输出 `ALL SYNTAX OK`）。
4. 矩阵登记实证：`discoverUncovered(loadMatrix(ROOT), ['custom/qgate/__tests__/qgate-hook-stdin-utf8.test.ts'])` 返回 `[]`——文件被 `vitest` 面 covers 的 `custom/**/*.test.ts` 承接，commit 后守门测试 `scripts/__tests__/regression-matrix.test.ts`（「仓内每个已跟踪的测试文件都能对应到一个测试面」）不会拦。
5. 时序稳定性：本测试依赖两次写入被子进程读成两个 `data` 事件，属时序敏感夹具（本轮修复前红证明该前提在本机成立）；若 CI 出现偶发假绿，回本规格调 D3 的间隔值，不允许放宽断言。

## 设计文档影响

DESIGN_SYNC: none

理由：已 grep `docs/DESIGN.md`，第 1510-1513 行描述四层上下文计量的行为口径（读取工具在工具边界按路径归层、落 `.qgate/reads.jsonl`、经 obs-signals 的 `contextReads` 面呈现、只用于趋势判断），未描述钩子 stdin 的解码实现。本修复不改任何该段声明的行为——归层逻辑、账本路径与格式、fire-and-forget 语义、趋势用途全部不变，stdin 读取方式属纯内部实现细节，该段无需修订。
