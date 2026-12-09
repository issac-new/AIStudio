# 基础运行时层(runtime/)

本目录承载两类东西(2026-10-26 九点对账轮勘正——此前本 README 只记第二类,与目录实况不符):

**① hermes-agent 运行时覆盖层(主体)**。`runtime/` 内的 `hermes_cli/`、`gateway/`、
`agent/`、`tools/`、`plugins/`、`hermes-skills/`、`tests/` 等是 hermes-agent 钉版基线
(`vendor/hermes-agent`)之上的部分覆盖:修复与增强先落这里,经
`runtime-manifest.json`(50 条,单一事实源)由 `node scripts/deploy-agent-runtime.mjs
--apply` 部署到 `~/.hermes/hermes-agent/`(默认 dry-run,幂等,覆盖前留 .bak)。
文件族:kanban 域(kanban_db/dispatch/gates/boards 等)、gateway 域(容量排队/出站
守卫/看板 watcher/会话遥测)、agent 守卫(runaway/交接检查点/规则心跳)、
obs_recall 工具族、style-charter 插件、coding-delegate 技能(zcode ACP 驱动)。
纪律:镜像基线=upstream 基线+patches/series 全链应用后的状态,对账方法见 manifest
notes;**源须持续含全部运行时修复,否则同步会覆盖回退**。测试在 `runtime/tests/`
(拼合树跑法:`vendor/hermes-agent` 检出+本层覆盖后 `python3.14 -m pytest`)。

**② 外部运行时受管镜像(两个,按固定版本 pin)**。经源码级调研后选定,分别承载
《AI-Native 研发范式实践手册》(2026-09-19)企业级基础设施框架中的
两大能力位。更新流程见下文 SOP —— 这部分是对上游的**受管镜像**,不是 fork:

| 运行时 | 能力位(手册章节) | 形态 | 接入方式 |
|---|---|---|---|
| **semantica** v0.7.0 | 企业知识库(§3.1.2)+ 工具体系(§3.1.3):Context Graph、知识图谱、实体/关系抽取、RETE/Datalog 推理、PROV-O 决策溯源 | Python 库 + stdio MCP server(14 工具) | `semantica/manifest.yaml` 原 patch 375 接入已于 2026-12-09 退役（上游 v1.0.0 删 `optional-mcps/` 目录）；同源安装改走 config.yaml `mcp_servers`（`hermes mcp add semantica`） MCP 浏览器安装 |
| **pua** @e6e6cd2 | Skill 体系(§3.1.3):调试方法论五步法、抗借口/主动性强制、L0-L4 压力分级、15 味话术库 | 12 个文件系统技能(SKILL.md + references) | `pua/skills/` 经 `skills.external_dirs` 只读挂载(register-runtime.mjs 注册一次,所有会话可见)。实弹装载 12/12 |

## 目录

```
runtime/
├── semantica/
│   └── manifest.yaml      # MCP 目录清单(单一事实源;patch 375 的生成源)
└── pua/
    ├── PIN.yaml           # 上游 repo/ref/commit/技能清单(脚本生成)
    ├── ATTRIBUTION.md     # 来源与许可声明(脚本生成)
    └── skills/<12 个技能>/ # vendored 技能(脚本所有,勿手改)
```

## 更新 SOP(后续持续更新)

semantica 接入现状（2026-12-09 退役，spec `docs/superpowers/specs/2026-12-08-vendor-upgrade-agent-v1000.md` P-1）:

上游 v1.0.0 删除树内 MCP 目录（`optional-mcps/` 整目录，提交 a789234d31），patch 375/396 已退役入
`.archived-patches/2026-12-09-agent-v1000/`，runtime 部署链的对应两条目一并移除。如需再接：
manifest 改写到 profile 的 `config.yaml` `mcp_servers` 段（`hermes mcp add semantica` / `hermes mcp add exa`），
安装仍 clone pinned tag + 独立 venv（pin 纪律不变，`runtime/semantica/manifest.yaml` 保留作参数底稿）。

pua 升版(追上游):

```bash
npm run runtime:vendor-pua -- --ref main        # 从 GitHub 拉最新
# 或本地已有检出:npm run runtime:vendor-pua -- --source /path/to/pua --ref main
npm run runtime:doctor                          # PIN↔skills 对账硬检查
```

同步时会做一类最小规范化:frontmatter 里 YAML 1.1 布尔裸值
(`name: yes` 这类)加引号 —— 否则 hermes(pyyaml)把 name 读成布尔,
技能被静默跳过(2026-09-23 实弹发现,12 技能只装载 11)。规范化过的技能
记录在 PIN.yaml 的 `normalized` 段;上游修复后该段为空即自然撤销。

profile 注册(每个 HERMES_HOME 一次,幂等):

```bash
npm run runtime:register -- --hermes-home ~/.hermes
npm run runtime:doctor   -- --hermes-home ~/.hermes   # 软检查注册/安装状态
```

## 设计决策(为什么这么接)

- **semantica/exa 的 MCP 目录清单接入（已退役 2026-12-09）**:曾经 hermes-agent 的
  `optional-mcps/` 目录遵循 "presence = approval" 语义,studio MCP 浏览器与
  `hermes mcp install` 都消费它。上游 v1.0.0 删除该目录后此通道不存在;现走
  config.yaml `mcp_servers`。安装仍走 git pinned tag + 独立 venv,与 agent 运行环境隔离。
- **pua 走 `skills.external_dirs` 而非复制进 `~/.hermes/skills/`**:外部目录语义是
  只读共享、本地优先 —— 升级只更新本仓 runtime 一处,全部 profile 生效;不存在多 profile
  逐份复制漂移的问题。
- **两侧都 pin 不可变 ref**(tag / 40 位 commit),doctor 硬检查拒绝 `main`/`HEAD`
  浮动 ref:运行时可复现是《手册》"可复现环境"原则在本层的落法。
- **单一事实源**:`runtime/` 内文件是源、部署链条目是派生物,doctor 校验两者逐字节
  一致 —— 改了一边忘另一边会在门禁当场失败。（optional-mcps 两条目已随 P-1 退役移除。）
