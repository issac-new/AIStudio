# 会话效果摘要（批三，2026-12-02）

> 状态：已实施（2026-12-02；代码、目标测试与全量 vitest 完成）。
> 来源：批一吸收轮 L031（《OC AgentSpace 正式发布！》）的路线图；本批无新材料，不单独入账。
> 吸收总账：不适用（L031 的批三，无新材料；轮次行与裁决在批一规格）
> 上游规格：`docs/superpowers/specs/2026-12-02-agent-scene-takeover.md` 6.3 节
> 写给谁看：实现、审查和验收「这个会话到底改了什么、连了哪些端点、起了哪些子进程」的人。

结论先说：批三回答「效果」而不是「全量审计」。数据只取当前可得的工作区 diff、匹配进程的打开文件/网络连接与进程树；不做内核级 syscall 采集，不引 eBPF（沿用 2026-11-12 裁决）。高风险线索按「工作区外写入、提权命令、敏感路径、异常子进程」四类给可读证据；源缺席标 `available:false`，不猜。

## 一、目标与非目标

**目标**

1. `GET /api/ide/session/:id/effects?workspace=&profile=` 只读返回：git 工作区改动、匹配进程树、网络端点、打开文件与四类风险线索。
2. 界面上在 CUA 现场浮窗内加「效果摘要」折叠段；默认不展开，展开时拉取；不新增顶层导航。
3. 线索带来源与证据（路径/pid/端点），可核对；无源时如实空态。
4. 纯函数解析 git status/diff、ps 行、lsof 行与线索判定，全部可单测。

**非目标**

- 不做 syscall 级采集、不做 eBPF、不做全量文件审计。
- 不做实时流；按需拉取。
- 不把「当前打开的文件」冒充「本会话写过的全部文件」；UI 必须写采样口径。
- 不阻断任何动作；只披露。

## 二、数据源与口径

| 源 | 读取面 | 提供 | 缺席语义 |
|---|---|---|---|
| git | `git -C <workspace> status --porcelain=v1` + `git diff --stat` | 分支、改动文件与状态、diff 统计 | 非 git/命令失败：`available:false`，不猜 |
| 进程 | `ps -axo pid,ppid,pcpu,pmem,command` | 匹配 workspace/profile 的进程与子进程 | ps 失败：`available:false` |
| 网络 | `lsof -n -P -i -a -p <pid>`（每个匹配 pid） | 协议、本地/远端地址、状态 | lsof 失败/无匹配：空表 + note |
| 打开文件 | `lsof -n -P -p <pid>` | 路径与读写模式（`w`/`u`） | 同上 |
| 线索 | 上述四源的纯函数判定 | 工作区外写入、提权命令、敏感路径、异常子进程 | 随源 |

匹配口径：

- 进程匹配：命令行包含 workspace 绝对路径，或包含 `-p/--profile <profile>`；匹配 pid 的子孙进程一并纳入（BFS，上限 50）。
- 打开文件：取 `lsof` 的 `FD` 含 `r`/`w`/`u` 的行；只保留绝对路径；去重。`outside-write` 只看 `w`/`u`，`sensitive-path` 含只读。
- 工作区外写入：路径不在 workspace 前缀下，且不是 `/dev`、`/tmp` 等临时面（临时面单列，不升为线索）。
- 敏感路径：`/etc/`、`~/.ssh/`、其他用户 home、`/root/`；只报路径形态，不读内容。
- 提权命令：命令行含 `sudo`/`su `；只报命令前缀，截断到 200 字符。
- 异常子进程：匹配进程的子孙中，命令行含 `curl|wget|nc|ncat|ssh|scp|rsync` 且 workspace 外目标；标 `network-child`。

## 三、响应形状

```ts
interface SessionEffectsReport {
  ok: true
  available: boolean
  sessionId: string
  workspace: string | null
  generatedAt: number
  sources: Array<{ id: 'git'|'process'|'network'|'files'; available: boolean; note?: string }>
  git: {
    available: boolean
    branch: string | null
    changes: Array<{ path: string; status: string }>
    diffStat: string | null
  }
  processes: Array<{ pid: number; ppid: number; cpuPct: number; memPct: number; command: string }>
  endpoints: Array<{ pid: number; proto: string; local: string; remote: string; state: string }>
  openFiles: Array<{ pid: number; path: string; mode: string }>
  clues: Array<{ kind: 'outside-write'|'sudo'|'sensitive-path'|'network-child'; severity: 'high'|'medium'; summary: string; evidence: string }>
  notes: string[]
}
```

- `available` = git 或 process 至少一源可用；全缺席时 `available:false`、空表。
- `workspace` 为空时不跑 git/进程匹配，返回 `available:false` 与 note。
- 所有数组有上限（进程 50、端点 50、打开文件 100、线索 30），截断写 note。

## 四、纯函数与线索

```ts
export function parseGitStatus(stdout: string): Array<{ path: string; status: string }>
export function parsePsRows(stdout: string): Array<{ pid: number; ppid: number; cpuPct: number; memPct: number; command: string }>
export function parseLsofNetwork(stdout: string, pid: number): Array<{ pid: number; proto: string; local: string; remote: string; state: string }>
export function parseLsofFiles(stdout: string, pid: number): Array<{ pid: number; path: string; mode: string }>
export function deriveClues(input: { workspace: string; processes: ProcessRow[]; openFiles: OpenFileRow[] }): Clue[]
```

线索规则：

- `outside-write`：openFiles 中 `mode` 含 `w|u` 且路径不在 workspace 下、不在临时面；severity high。
- `sudo`：进程命令行命中 `sudo`/`su `；severity high。
- `sensitive-path`：openFiles 路径命中敏感前缀；severity high。
- `network-child`：子孙进程命令行含网络工具；severity medium。
- 每条线索 `evidence` 写路径/pid/命令，截断 200 字符；不落文件内容。

## 五、UI

- 在 `IdeCuaFloat.vue` 的现场与截图证据之后加 `<SessionEffectsSection :session-id="..." :workspace="..." :profile="..." />`。
- 组件默认折叠；展开时拉取一次，提供「刷新」。
- 头部：标题、源 chips（git/process/network/files）、可用性。
- 内容：git 分支+改动列表、进程表、端点表、线索列表（high 红、medium 琥珀）；采样口径 note 常驻。
- 无 workspace 时显示「未绑定工作区」；无源显示「源不可用」；不造假。
- zcode 会话的 workspace 取 `chat.activeSession?.workspace`；为空时只显示提示，不猜。

## 变更

1. 新域 `custom/server/sessioneffects/`：`types.ts`、`parse.ts`、`clues.ts`、`collect.ts`、`controller.ts`。
2. `custom/server/controllers/ide/native-routes.ts`：挂 `GET /api/ide/session/:id/effects`（原生中间件，与 CUA 路由同级）。
3. 客户端：`custom/client/ide/api/effects.ts`、`SessionEffectsSection.vue`、`IdeCuaFloat.vue` 挂载。
4. 测试：`parse.test.ts`、`clues.test.ts`、`collect.test.ts`、`controller.test.ts`、`session-effects-section.test.ts`。
5. 文档：`docs/DESIGN.md` 2.4/4.9 补一段；功能清单补一句；批一规格 6.3 标已实施；L031 成色回填。

## 决策记录

| # | 决策 | 依据 | 否决的备选 |
|---|---|---|---|
| D1 | 只取当前打开文件/连接，不做全量审计 | 不引 eBPF 的既定裁决；当前采样已能回答「它现在在动什么」 | eBPF/EndpointSecurity（否决：平台与权限不可用） |
| D2 | 进程按 workspace/profile 匹配，不按会话精确归属 | 共享引擎进程无法精确拆会话；按会话猜会造伪证 | 按 pid 猜会话（否决：不可靠） |
| D3 | 线索只四类，不扩成通用风控 | 四类能落到可核对证据（路径/pid/命令）；扩类会变成无源判断 | 通用风险评分（否决：无校准） |
| D4 | 只读、不阻断 | 批一已有输入阻断；效果摘要只披露 | 自动 kill/阻止（否决：越权且不可逆） |
| D5 | UI 放现场浮窗折叠段，不新增页签 | 与批一现场同上下文；避免多入口 | 新增侧栏页签（否决：入口裂开） |
| D6 | zcode workspace 为空时只提示 | 不猜工作区，避免把别的仓库改动算到本会话 | 用进程 cwd 猜（否决：可能是共享进程） |

## 验证

实测（2026-12-02）：

- `custom/server/sessioneffects` 4 个文件、13 例全过（parse 4、clues 3、collect 4、controller 2）。
- `custom/client/ide/__tests__/session-effects-section.test.ts` 3 例全过。
- `npm run typecheck:harness` → 0 错误。
- 真实冒烟（ts-node 临时脚本，workspace=本工作树）：git 可用、分支 `feat/agent-scene-takeover`、502 条改动（vendor 注入脏态）；process 2 个；打开文件 5 个；network 源 false（lsof 对该进程无网络套接字/失败）；线索空；未造假 0。
- 真实路由走查（隔离后端，workspace=本工作树）：`/api/ide/session/z1/effects` 返回 git 分支、498 条改动、10 个匹配进程、20 个端点、51 个打开文件、5 条 `outside-write`（高）线索；四个源均 available，证据带真实路径。
- 真实界面走查（2026-12-02 补跑，隔离界面＋种子会话 `walk-effects-1`）：在 CUA 浮窗内展开「效果摘要」，显示 `feat/agent-scene-takeover` 分支与 vendor 注入改动、10 个匹配进程、25 个网络端点、5 条风险线索（首条 `outside-write` 指向 `~/.hermes/installs/...` 的 lease 文件），git/process/network/files 四个源 chip 全部在场；折叠段可展开、可「刷新」，数据来自真实 `/effects` 调用而非夹具。
- 全量 `npx vitest run` → 1299 个文件通过、6 个跳过；10743 例通过、11 例跳过；退出码 0。
- 变异探针：去掉 outside-write 的 workspace 前缀判断、把临时面当线索、lsof 全失败仍标 network available，三条均按预期变红后恢复。
- 合并前回归未复跑；批一实测的三项存量/环境红与本批无关。

1. 单测：parse 四类行、clues 四类规则与边界（workspace 前缀、临时面、敏感前缀、截断）、collect 注入 exec 的降级、controller 形状。
2. 组件：折叠/展开拉取、源 chips、线索颜色、空 workspace/无源空态。
3. 现有回归：`architecture-ratchet`（新代码走 `ok/fail`，不新增字面量）、`raw-hex-budget`（只用 token）。
4. 全量 `npx vitest run`、`npm run typecheck:harness`。
5. 变异探针：把 outside-write 的 workspace 前缀判断去掉 → clues 必红；把临时面当线索 → 必红；把 lsof 失败填空表但 available:true → collect 必红。

## 设计文档影响

DESIGN_SYNC: touched —— 本批已在同一变更集修订：

- `docs/DESIGN.md` 2.4「IDE 工作区」补「效果摘要只读采样口径」；4.9 补「不引 eBPF、线索只披露不阻断」。
- `docs/manuals/aistudio-feature-inventory.md` IDE 章节补一句效果摘要入口。
- 批一规格 6.3 标「已实施」；L031 成色 `3/9/0` → `4/12/0`。
