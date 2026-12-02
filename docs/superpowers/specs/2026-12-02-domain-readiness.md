# 域上下文就绪度：把 Team 全景图从登记变成可读缺口（2026-12-02）

> 状态：已实施（批二，2026-12-02；目标测试、类型检查与真实登记表读数完成）。批一「运行证据闭环」规格见 `2026-12-02-runtime-evidence-loop.md`。
> 来源：批一吸收轮 L032 的路线图（《授人以鱼不如授人以渔：我对企业级 AI 研发提效的思考与实践》，微信公众号「大淘宝技术」，2026-12-02）；本批无新材料，不单独入账。
> 吸收总账：不适用（L032 的批二，无新材料；轮次行与裁决在批一规格）
> 写给谁看：维护 `team/shared/domain-registry.yaml`、决定哪个业务域可以接任务的人，以及后续实现、审查和验收的人。

结论先说：文章说 Team 要有一张「全景导航图」，AIStudio 已经有登记表 `team/shared/domain-registry.yaml`，但 `knowledge` 与 `target_skill` 两栏没有任何消费者——域的知识路径是否存在、技能是否生成、入口是否齐，全靠人记。批二不新建知识库，只把这张表读成一个**按域、按轴、带缺口的只读就绪度视图**，让缺口在治理工作台上直接可见。

## 一、为什么只做读数

### 1. 登记表已经存在，缺的是度量

`team/shared/domain-registry.yaml` 每域登记了 `domain`、`board`、`profiles`、`knowledge`、`target_skill`、`owner_of_domain`。现状：

- 多个域是 `knowledge: []`（第 24、47、70、80、93、112、129 行）或 `target_skill: pending`（第 25、37、48、61、94 行）。
- 消费它的只有看板归属投影（`custom/server/a2a/board-ownership.ts`），只读 `domain/board/profiles/owner` 四栏；`knowledge` 与 `target_skill` 无人读。
- 没有一处告诉维护者「这个域的知识路径还在不在、技能生成了没有」。

### 2. 文章的三层不适合照抄成新表

文章把 Team 内容分三层：团队与研发入口、业务与架构全景、工程规范与实践经验。现有登记表只能提供第一层（入口）和第二、三层的**指针**（knowledge/target_skill），不能证明内容质量。批二只做「指针是否可达」的就绪度，不假装能评内容好坏；内容质量仍由人工 CR 与域负责人判断。

### 3. 只读视图不会改变默认行为

本批不阻断派单、不新增门、不改登记表 schema。它只把已有字段读成 `ready / partial / missing / unverified` 四态，供工作台展示与人工处置。按吸收规程，只读诊断的「默认行为变更」记「无」，成色最高记到「机制」。

## 二、机制裁决

本批只落地批一矩阵里的 M10（收缩吸收）：文章的全景导航图三层与「易粗不易细」纪律，收缩为「对既有 domain-registry 做指针可达性读数」，不新建知识库、不新增字段、不复制一份域清单。完整 20 条裁决与计数见批一规格 §二（1/1/12/5/1）。

## 三、变更

### 1. 读模型

新增 `custom/server/domain-readiness/domain-readiness.ts`：

```ts
export type DomainAxisKey = 'entry' | 'knowledge' | 'skill'
export type AxisStatus = 'ready' | 'partial' | 'missing' | 'unverified'

export interface DomainAxis {
  key: DomainAxisKey
  label: string
  status: AxisStatus
  present: string[]
  gaps: string[]
  evidence: string[]
}

export interface DomainReadiness {
  domain: string
  board: string
  owner: string | null
  profiles: string[]
  axes: DomainAxis[]
  readyAxes: number
  totalAxes: number
  gaps: string[]
}

export interface DomainReadinessReport {
  available: boolean
  source: string
  updated: string | null
  domains: DomainReadiness[]
  summary: { total: number; ready: number; partial: number; missing: number; unverified: number }
  problems: string[]
}
```

三轴口径：

| 轴 | 判据 | 状态 |
|---|---|---|
| `entry` 团队与研发入口 | `board` 非空、`owner_of_domain` 非空、`profiles` 非空且每个 profile 在 `team/profiles/<name>` 存在 | 全齐 `ready`；部分缺 `partial`；全缺 `missing` |
| `knowledge` 业务与架构全景指针 | `knowledge` 每项若像路径（`~`/`/`/`.` 开头或含 `/`），展开 `~` 后检查存在；纯描述文字记 `unverified` | 有可达项且无缺口 `ready`；有可达也有缺口 `partial`；全缺口 `missing`；只有描述文字 `unverified` |
| `skill` 工程规范与实践经验载体 | `target_skill` 为 `pending`/空 → 缺口；为路径 → 检查存在；为其他文字 → `unverified` | 同上 |

路径展开只支持 `~` 与绝对/相对路径；不解析通配符、不联网、不读环境变量。`exists` 探针可注入，测试不依赖真实 home。

### 2. 读入口

`custom/server/domain-readiness/domain-readiness.ts` 导出 `readDomainReadiness(opts?)`：

- 正本路径复用 `custom/server/a2a/board-ownership.ts` 的 `domainRegistryPath()`（env `DOMAIN_REGISTRY_PATH` ＞ 仓内 `team/shared/domain-registry.yaml`），不另写一套路径解析。
- 注册表缺席或 YAML 坏 → `available:false` + `problems`，不猜、不造空域。
- `homeDir` 默认 `os.homedir()`；`profilesDir` 默认 `team/profiles`；均可注入。

### 3. REST

在已挂载的 `custom/server/harness/harness-controller.ts` 增加：

- `GET /api/harness/domain-readiness` → `{ ok: true, report }`，fail-soft；读模型缺席时 `report.available=false`。
- 只读，不新增写端点、不新增路由挂载补丁。

### 4. 工作台卡片

- `custom/client/governance/api/harness.ts` 增加 DTO 与 `fetchDomainReadiness()`，形状与 server 回包逐字段对齐。
- 新增 `custom/client/governance/components/DomainReadinessSection.vue`：每域一行，三轴徽标（就绪/部分/缺失/未验证），缺口列最多三条，超出折叠；源缺席显示 `available:false` 与原因，不显示零值假象。
- 在 `custom/client/ia2/views/gov/GovHarnessView.vue` 注册该 Section，位置放在能力目录之后、成本账之前（入口/知识是能力面的前置）。
- i18n 跟随 `governance/i18n.ts` 的 zh/en 双语文案，不硬编码中文。

### 5. 测试

- `custom/server/domain-readiness/__tests__/domain-readiness.test.ts`：纯函数与读入口，覆盖三轴四态、`~` 展开、路径缺席、描述文字 `unverified`、坏 YAML、注册表缺席、多域汇总。
- `custom/client/governance/__tests__/harness-sections.test.ts` 增加一条：mock `fetchDomainReadiness` → 组件渲染三轴与缺口；API 抛错 → 显示错误行不编造。
- 新增测试文件由根 vitest 面 `custom/**/*.test.ts` 覆盖，无需改 `config/regression-matrix.json`。

## 决策记录

| 编号 | 决策 | 备选 | 理由 | 类型 | 用户裁定 |
|---|---|---|---|---|---|
| D1 | 只读既有 domain-registry，不新增字段 | 给每域加 architecture/norms 字段 | 新字段没人填就是空壳；先把已有指针点亮 | Mechanical | approved（2026-12-02「方案 C：A+B 全做」） |
| D2 | 三轴用入口/知识/技能作代理 | 照抄文章三层并评分 | 登记表只能证明指针可达，不能证明内容质量；评分会造假 | Mechanical | approved（随 D1） |
| D3 | 只读、warn-only、不改派单 | 缺知识就阻断该域任务 | 读数先暴露缺口，准入规则等有真实数据后再议 | UserChallenge | approved（随 D1） |
| D4 | 路径解析复用 board-ownership 的解析序 | 新写一套 env/相对路径 | 单一事实源；两处解析会在打包态分叉 | Mechanical | approved（随 D1） |
| D5 | 描述文字记 unverified 不记 missing | 一律当缺口 | 无法证明的描述不等于不存在；不造假缺口 | Mechanical | approved（随 D1） |

## 验证

### 1. 用例

1. 入口轴：board/owner/profiles 全齐 `ready`；缺一个 profile `partial`；全缺 `missing`。
2. 知识轴：两个路径都存在 `ready`；一个存在一个缺席 `partial`；全缺席 `missing`；只有描述文字 `unverified`。
3. 技能轴：`pending` → `missing`；路径存在 `ready`；描述文字 `unverified`。
4. `~` 展开：`~/kb` 指向注入的 `homeDir`，存在判 ready。
5. 注册表缺席 / 坏 YAML → `available:false` + `problems`，`domains` 为空。
6. 多域汇总计数与逐域缺口一致。
7. 客户端：mock 回包渲染三轴与缺口；API 抛错显示错误行。

### 2. 目标测试与类型检查

```sh
cd /Users/cuishi/lab/AIStudio/.claude/worktrees/domain-readiness
npx vitest run \
  custom/server/domain-readiness/__tests__/domain-readiness.test.ts \
  custom/client/governance/__tests__/harness-sections.test.ts
npm run typecheck:harness
```

### 3. 实物读数

实现后对仓内真实 `team/shared/domain-registry.yaml` 跑一次读模型，记录：域总数、三态分布、缺口最多的三个域。读数只作现状快照，不据此改登记表；若发现描述文字过多导致 `unverified` 偏高，如实写进交付说明，不擅自补路径。

### 4. 实施后实测（2026-12-02）

目标测试：`domain-readiness.test.ts` 14 例、`harness-sections.test.ts` 13 例全过；`npm run typecheck:harness` 通过；`npm run typecheck:client:ratchet` 通过（17 ≤ 基线 17，基线由 19 下调到 17 属棘轮下降）。

对仓内真实 `team/shared/domain-registry.yaml` 的读数（10 个域）：

| 读数 | 结果 |
|---|---|
| 域级分布 | 就绪 0 / 部分 10 / 缺失 0 / 未验证 0 |
| 入口轴 | 10/10 就绪（看板、负责人、岗位目录都在位） |
| 知识轴 | 2 就绪（swarm、pay 的 `~` 路径存在）、1 未验证（hack 是描述文字）、7 缺失（`knowledge: []`） |
| 技能轴 | 0 就绪、10 缺失（`target_skill` 全部是 `pending` 或空） |

结论：域级 Team 的入口已经齐，但「业务与架构全景」与「工程规范载体」基本没建——不是登记表坏了，是这两栏本来就没填。这正好把文章说的 Team 缺口显性化了；本批不改登记表，读数交给域负责人处置。

未做 / 未验证：

- 未对描述文字做内容核验（无法机械判定；记 unverified）。
- 未把读数接进派单准入（D3，等有真实数据后再议）。
- 独立冷读审查未执行（子代理配额限制至 2026-12-03 11:15）。
- 合并前全量回归在批一回归完成后统一执行。

## 设计文档影响

DESIGN_SYNC: touched

- `docs/DESIGN.md` 新增 3.12「域上下文就绪度」：三轴口径、只读边界、与 `domain-registry.yaml` 的关系。
- `custom/server/AGENTS.md` 关键域索引增加 `domain-readiness/` 一行。
- `team/shared/research/absorption-ledger.md` 在批二收口时登记 L032（来源档为批一规格）与 P089–P093。
- 新规格入库后重跑 `node scripts/maintenance/gen-doc-indexes.mjs --write`。
