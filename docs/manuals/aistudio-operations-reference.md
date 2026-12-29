# AIStudio 管理员运维参考

> 面向环境管理员、运维人员和讲师预演。本文回答怎样启动、怎样核对、怎样处置故障，不替代学员的页面操作手册。
>
> 事实基线：整体版本 `1.0.39-overlay`，版本事实以 `package.json` 的 version 字段为准；本文内容与引用核实于 2026-12-26（规格 `docs/superpowers/specs/2026-12-26-manuals-sync-and-whitepaper-anchors.md`）。运行基线是 hermes-agent v1.1.1、hermes-studio v0.8.49、Ycode 4.2.0（台账 `vendor/VENDOR.md`）。版本载体见 `package.json` 的 version 字段与 `RELEASE-MANIFEST.json` 的 modules/packaging 节。
>
> **验证声明**：本文是对当前源码、配置和守门文档的静态核对。所有命令都是可执行示例，**不代表本手册编写时已启动服务、访问真实账号、调用模型、运行 worker、连接 Matrix 或验证 Windows 实机**。示例输出只说明判读方法，不是本次采集结果。

## 1. 先读命令属性和证据规则

### 1.1 三类命令属性

- **【只读】**：不发起业务写入。进程查询、版本查询、HTTP GET、dry-run 属于这一类，但其中仍有严格程度差异，见第 13 节。
- **【写】**：会修改源码树、依赖、配置、数据库、Git 仓、账号、会话、任务或本地进程状态。启动服务也属于这一类，因为服务会初始化数据库、写日志并恢复后台任务。后端启动时会初始化全部 Store，见 `vendor/hermes-studio/packages/server/src/bootstrap/http.ts` 里的 `initAllStores()` 调用。
- **【外部写】**：会向 gateway、Synapse、模型服务、远端发布通道或其他外部系统写入。课堂预演必须使用培训专用对象。

受保护 GET 不等于绝对零磁盘写入。Studio 鉴权中间件会刷新 `last_login_at`，首次初始化还会创建签名 token；orchestrator 首次读策略版本也会打开并初始化 SQLite。严格零业务写入的预检只使用第 13.1 节，带 JWT 的探针按第 13.2 节理解。依据：`vendor/hermes-studio/packages/server/src/modules/studio/middleware/auth.ts` 的 `requireUserJwt`（每个通过鉴权的请求都会刷新登录时间）与 `getJwtSecret`（首次取签名密钥时创建 `.token`）、`vendor/hermes-studio/packages/server/src/modules/studio/repositories/users-store.ts` 的 `touchUserLogin`、`custom/server/orchestrator/store.ts` 的 `orchestratorDb`。

### 1.2 路径、占位符和证据

- `<本仓根目录>`、`<培训治理仓绝对路径>`、`<培训 Studio 状态目录>`、`<保留且不存在的路径>` 都是占位符，执行前替换为实际绝对路径，不要输入尖括号。
- 引用格式均为 `仓内相对路径:起止行`。`vendor/` 是钉版基线，每次换血行号都会移动，所以引用 `vendor/` 下的文件时写文件名加函数名、常量名或标题，不写行号。补丁注入后的行为以 `patches/` 与 `zcode-patches/` 为准，不能把未注入的 vendor 文件当成最终产品行为。注入路由和生成过程见 `scripts/inject.mjs:28-52,194-205,703-813`。
- 本文区分三种“默认”：上游代码缺省、仓内 `team/config.yaml` 或 `config/orchestrator.env` 覆盖后的默认、需要管理员显式开启的值。`serve` 会读取仓内编排配置，且 shell 已有环境变量优先，见 `scripts/serve-server.mjs:61-83`。
- 证据存在不等于本机已生效。核对当前进程时，以进程工作目录、实际环境、端口监听、日志和业务探针共同判定。

## 2. 先确定运行拓扑，不要起出第三条派发链

### 2.1 两条既有执行链

**链 A：看板任务链。**

```text
Matrix/API/页面消息
  → 本机 hermes gateway 与团队 orchestrator
  → kanban 任务真值
  → gateway 内嵌 dispatcher
  → worker
  → ACP
  → Ycode 编码引擎与任务工作区
```

团队 orchestrator 负责路由和分解，dispatcher 负责认领，worker 负责执行，ACP 是编码委托通道。`team/README_zh.md:104-127`、`docs/DESIGN.md §3.6、§4.2`。当前团队配置开启 gateway 内 dispatcher，60 秒一拍，总并发 8、单 profile 并发 5，陈超时 14400 秒；这些值以目标 profile 的实际配置为准。`team/config.yaml:429-441`。

**链 B：Studio @mention 链。**

```text
已认证 Studio 请求
  → custom/server/zcode/mention-dispatch
  → Ycode WebSocket :3030
  → 会话与命令投影
```

该链有独立的目标解析、pending 槽、去重和 outcome，不要再写一个 Router 抢占同一工作区。`custom/server/zcode/mention-dispatch.ts:1-20,70-115,133-180`。设计正本明确列出 `mention-dispatch` 与 kanban dispatcher 两条派发链，第三条会互相抢占。`docs/DESIGN.md §3.6`。

派发带一个来源标记，共三种：人在聊天里发的提及记 `human`；看板列派发、看板事件、任务卡、文件路径这类仓内结构化事实记 `internal_task`；自动化规则的 webhook 载荷、git 提交标题这类聊天之外任何人可写的文本记 `external_text`。降档规则只有一条：`external_text` 发起的派发，如果该 Agent 的会话档是 yolo 或没有配置，建会话时降为 guarded，凭据、写 git、破坏性操作、电脑操作和外部 MCP 仍逐次询问。当前已有 yolo 活跃会话时，外部文本不并进去，派发结果返回 `already_active`。降档会记进统一审批账本的 detail（`origin`、`requestedMode`、`effectiveMode`、`downgraded`）。`custom/server/zcode/dispatch-origin.ts:16,35-55`、`custom/server/zcode/mention-dispatch.ts:526-533,627-646`。

轻量直接回复是链 A 的分支，不是第三条链。Ycode 的 `:3030` WebSocket 服务与 ACP stdio `app-server` 是两种接入形态，也不是两个任务真值。Ycode 安装与 ACP 调用形状见 `scripts/zcode-engine.mjs:459-487,526-572,622-676`，Studio WebSocket 握手见 `custom/server/zcode/engine-bridge.ts:157-200`。

### 2.2 新 orchestrator 只做事件、授权和引用

新 `custom/server/orchestrator/` 只处理 Trigger、Thread、Decision、Mandate、Admission、Assignment 和摘要投递，**不是第二个 kanban dispatcher，也不直接驱动 worker**。执行仍归链 A 或链 B。`custom/server/orchestrator/types.ts:1-17`、`custom/server/AGENTS.md:40`。

当前仓内 `config/orchestrator.env` 把轮询间隔设为 60000 毫秒，因此 `npm run serve` 读文件后，**实际默认会开启一分钟编排轮**，不是代码函数的缺省关闭。每轮默认评估 2 条；`ORCHESTRATOR_TICK_INTERVAL_MS=0` 可关闭整个定时轮，`ORCHESTRATOR_EVAL_ON_TICK=0` 只关闭模型评估。`config/orchestrator.env:18-26`、`custom/server/orchestrator/tick.ts:137-150`（间隔与评估开关的解析）、`custom/server/orchestrator/controller.ts:324-331`（定时器默认关，env 设了才开）。

编排轮做“看板桥接→语义评估→汇总→投递”，单步失败会记 `errors` 并继续其他步骤。`custom/server/orchestrator/tick.ts:66-115`。语义评估缺 profile、base URL 或 `API_SERVER_KEY` 时为 `unavailable`，超时和非 completed 不重发，因为接口没有幂等键。`custom/server/orchestrator/evaluator.ts:23-31,116-175`。

准入默认不是自动执行。未配置来源时按 `observe` 处理，名单外发送者默认 `ignore`；只有来源 `mode=auto` 且准入动作非 ignore 才允许接单。`custom/server/orchestrator/admission.ts:21-44,55-80`。看板桥只读上游 SQLite，但会推进自己的游标，所以手动 `POST /api/orchestrator/tick` 是【写】，不是健康检查。`custom/server/orchestrator/kanban-bridge.ts:68-108`、`custom/server/orchestrator/controller.ts:292-308`。

### 2.3 gateway 的部署边界

目标拓扑是每个运行节点一个 gateway 复用多个 profile，不是全网唯一中央网关；多节点通过受控 peer API、Matrix 和 Git 制品协作。`docs/DESIGN.md §4.2`。当前团队配置也开启 `multiplex_profiles`。`team/config.yaml:464-475`。

同一机器只应有一个内嵌 dispatcher 持有单例锁。锁不可用时回到配置控制，因此运维仍须主动避免多个 gateway 同时开启 dispatcher。`runtime/gateway/kanban_watchers_common.py:157-182`。

## 3. 首次安装、启动、注入和重启

### 3.1 先做只读预检

**【只读】版本、 commit 和现有监听：**

```bash
cd <本仓根目录>
node --version
git rev-parse --short=9 HEAD
node -p "require('./package.json').version"
lsof -nP -iTCP:8647 -sTCP:LISTEN
lsof -nP -iTCP:8649 -sTCP:LISTEN
lsof -nP -iTCP:8650 -sTCP:LISTEN
lsof -nP -iTCP:3030 -sTCP:LISTEN
```

Node 必须不低于 23。`package.json:62-64`。Windows 用 `node --version`、`git rev-parse --short=9 HEAD` 和 `netstat -ano | findstr "8647 8649 8650 3030"`；`netstat` 是只读查询，进程终止另属【写】。

### 3.2 首次注入与依赖安装

**【写】以下命令会改 vendor 工作树、生成配置和清单、建立链接，并在检出内的 `.runtime-deploy-shadow/` 同步一份运行时副本（不入库）；默认不写宿主的 `~/.hermes/hermes-agent`。宿主是认证镜像宿主时，部署脚本对它的 `--apply` 一律拒绝（见下文）。依赖安装还会写 node_modules。**

```bash
cd <本仓根目录>
npm run inject
cd vendor/hermes-studio
npm install --no-audit --no-fund --ignore-scripts
mkdir -p dist
cd ../..
```

注入会应用 hermes-studio、hermes-agent 和 Ycode 补丁，生成 `vite.config.overlay.mts` 与 `.overlay-injected.json`。应用补丁之前先干跑一次运行时部署预检，补丁应用之后再执行一次 `deploy-agent-runtime.mjs --apply`，两次默认都落在检出内的影子目录。预检不是 complete 时注入中止，一枚补丁都不应用。`scripts/inject.mjs:290-299,898-911`、`scripts/platform/inject/executor.mjs:54-65,170-179`。补丁失败按目标树各算各的：某一目标树里一枚补丁失败，回滚该目标树本次已改的文件，同一目标树后面的补丁一律跳过，其他目标树照常继续；清单里只要有一枚补丁记失败，整体状态就是 failed、退出码 1，不会打印 `[inject] done`。只有 agent 或 Ycode 目标树整棵缺席才按可接受的 partial 放行，所以看到 `[inject] done` 还要看括号里的状态是不是 complete。`scripts/inject.mjs:912-943`、`scripts/platform/inject/executor.mjs:93-150`、`scripts/platform/inject/manifest.mjs:52-57`。`npm test`、`npm run dev`、`npm run build` 经 `ensure-injected` 也会走到这里。

**【只读】核对运行时差异。不带 `--apply` 时只报告不写入。不带变量时对账的是检出内的影子目录；带 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1` 时改为对账宿主安装树（变量名带 WRITE，但不加 `--apply` 仍不写，认证宿主上也照常放行；在 linked worktree 里还要同时给 `RUNTIME_DEPLOY_ALLOW_WORKTREE=1`）：**

```bash
cd <本仓根目录>
node scripts/deploy-agent-runtime.mjs
RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1 node scripts/deploy-agent-runtime.mjs
```

运行时部署默认不写宿主：没有显式指定目标（`--runtime`、`RUNTIME_DEPLOY_TARGET`、`RUNTIME_DEPLOY_MANIFEST`）也没有放行时，主检出与 linked worktree 一律写 `<检出根>/.runtime-deploy-shadow/`；影子目录里的差异按模板自动收齐，不走保留逻辑，也不生成备份。**宿主安装树 `~/.hermes/hermes-agent` 是认证镜像宿主**：它由宿主的补丁流水线（`~/.hermes/patches/overlay.py` 与 `apply-source-patches.sh`）按认证镜像逐文件维护，看门狗每 5 分钟校验并还原。部署脚本的 `--apply` 只要目的地落在认证宿主上就一律拒绝，判据只看目的地、不看它由哪种方式选中，所以 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1`、`--runtime <目录>`、`RUNTIME_DEPLOY_TARGET` 都绕不过，也没有别的开关；被拒时打印「拒绝直写认证镜像管理的安装树」并以退出码 1 结束。直写进去的文件会被看门狗当外来内容还原并归档，期间启动的进程会导入外来内容。放行变量与显式目标只用于非认证的目的地（例如测试或隔离用的目录），对这些目的地才适用保留逻辑：目标里与模板不同的文件默认保留并报告 `kept`，显式 `--force` 才先备份再覆盖（备份名 `<文件>.bak.<毫秒>`，同一目标只留最近 3 份）；出现 `kept>0` 时要人工比对，决定回灌模板还是保留目标侧修复，不要把 inject 成功等同于运行时已经完全同步。`scripts/deploy-agent-runtime.mjs` 的「认证镜像宿主拒写」一段（常量 `CERTIFIED_MARKERS`）与目标选择段。

对非认证的目的地，加 `--apply` 才复制。复制后的冒烟在 import 可导入之外还逐命令解析网关命令表 handler，缺一项即失败（退出码 1）并列出备份所在的 `.bak.<时间戳>`，回滚要人工做；目标下没有 `.venv/bin/python` 与 `gateway/run.py` 时跳过冒烟。退出码 0 是 complete，2 是 partial（有 `kept` 或覆盖冲突），1 是 failed；末行 `RESULT status=…` 供注入流程消费。`scripts/deploy-agent-runtime.mjs` 主流程末段的部署后导入冒烟与状态面。

**【写】把仓内的 agent 面改动送到宿主，分两步。** 这是正式通道，宿主是认证镜像宿主时也是唯一通道：

```bash
cd <本仓根目录>
node scripts/deploy-agent-runtime.mjs --export-host-patch --write
bash ~/.hermes/patches/apply-source-patches.sh
```

第一条从 git 受控的 `patches/series`、`runtime-manifest.json` 与 `runtime/` 现场生成一枚宿主覆盖补丁：先在临时目录里重放宿主登记表中排在覆盖补丁之前的补丁，再叠加仓内的 agent 补丁、`runtime/` 模板与补丁触碰面，同一个被双方改过的文件做三方合并，冲突即中止；最后做洁净室全量正向重放和反向校验。任一步失败都以退出码 1 结束、末行打印 `RESULT status=failed`，不写目标文件；遇到三方合并冲突时错误行会点名冲突的文件（一次只报第一个，改完重导才看得出有没有下一个），由仓内侧或宿主侧的一方改完再导出。去掉 `--write` 是干跑。产物默认落 `~/.hermes/patches/rederived-20261203/hermes-aistudio-agent-overlay.patch`，约两分钟，依赖 `tar`；宿主仓与登记表的路径可用 `--host-repo`、`--specs` 改指。`scripts/deploy-agent-runtime.mjs` 的 `--export-host-patch` 分支。

第二条让宿主流水线重放登记表。读 `~/.hermes/logs/apply-source-patches.log`，出现 `CONFLICT` 就停下处理，不要当成发布完成。补丁成批重放的入口是宿主机上的 `~/.hermes/patches/apply-source-patches.sh`，以它的登记表为准；`team/patches/` 下的是脱敏副本，登记条目落后，不要拿它当重放入口。之后还要把安装目录镜像进网关正在使用的环境快照并重启网关，原因见下一段。

运行时改动到达安装目录后（经上面的导出补丁由宿主流水线落下），运行中的网关并不从安装目录加载代码。网关从包管理器登记的环境快照加载代码；快照是安装目录工作区的一份拷贝，只在真正做依赖安装、修复或更新收尾时重建。所以只部署再重启网关，运行的仍是旧代码。2026-11-29 的实测：快照自 11-25 建好后没有刷新过；让包管理器修复出来的新一代，源码也是旧代码的副本，有 473 个文件与安装目录不同（`docs/superpowers/specs/2026-11-29-host-closeout-v0235.md`）。仓内没有刷新快照的脚本；那一轮的做法是先让包管理器新建一代环境，再把安装目录镜像进去，最后重启网关。

**【只读】判断网关加载的是不是新代码：**

```bash
lsof -a -p <网关的 python 进程 PID> -Fn | grep environments/
```

列出的路径是网关实际加载代码的环境代际目录。把它和安装目录逐文件比对，不同就说明还在运行旧快照。

**【只读】运行基础 doctor：**

```bash
cd <本仓根目录>
npm run runtime:doctor
npm run runtime:doctor -- --hermes-home <HERMES_HOME 绝对路径>
```

硬检查覆盖 semantica manifest、PUA pin 与技能目录对账三项；任一硬检查失败退出 1。`--hermes-home` 只增加软检查，软检查不影响退出码。`scripts/runtime/runtime-doctor.mjs:1-12,95-161`。它**不是服务存活检查**。原第 4 项「patch 375 与单一事实源一致＋可应用」已随 2026-12-09 补丁 375 退役摘除（2026-12-11 复盘批收口，此前残检使本命令恒红）；retired 补丁与单一事实源的一致性对账由 `custom/server/runtime/__tests__/base-runtimes.test.ts` 对 `.archived-patches/` 存量承担。

### 3.3 共享培训或生产后端的推荐启动形态

**关键决定：显式使用 `NODE_ENV=production`。** `npm run serve` 只设置 `TS_NODE_PROJECT`、`TS_NODE_FILES` 和 `PORT`，不设置 `NODE_ENV`。`scripts/serve-server.mjs:55-57`。非 production 的 Studio 数据库位于 `<vendor/hermes-studio>/packages/server/data/hermes-web-ui.db`，production 才位于 `HERMES_WEB_UI_HOME/hermes-web-ui.db`。`vendor/hermes-studio/packages/server/src/modules/studio/infrastructure/database/index.ts` 的 `isDev` 与 `DB_DIR`。

随机建号 CLI 始终写 `<Studio 状态根>/hermes-web-ui.db`；状态根由 `resolveStudioHome()` 解析：显式 `HERMES_WEB_UI_HOME`（或兼容别名 `HERMES_WEBUI_STATE_DIR`）优先，其次沿用已存在的 `~/.hermes-web-ui`，缺省 `~/.ekko-studio`。`vendor/hermes-studio/bin/hermes-web-ui.mjs` 的 `WEB_UI_HOME`；`vendor/hermes-studio/bin/studio-home.mjs` 的 `resolveStudioHome`。因此，共享培训或生产应让 CLI 与后端都使用 production 数据落点，避免“重置成功但登录仍为空库”。

**【写】创建或重置管理员。仅在首次初始化或明确计划重置时执行：**

```bash
cd <本仓根目录>
HERMES_WEB_UI_HOME=<培训 Studio 状态目录> \
  node vendor/hermes-studio/bin/hermes-web-ui.mjs reset-default-login
```

该命令会把已有 `admin` 重置为 `super_admin` 并生成新的随机密码，也会覆盖 `admin-login.json`。密码只显示一次，文件权限目标为 0600。不要把密码写入手册、聊天记录或命令日志。补丁后的真实行为见 `patches/640-studio-remove-default-login.patch:29-87`。空库不再接受出厂默认口令；隔离开发的 `HERMES_WEB_UI_DEV_BOOTSTRAP=1` 也不用于共享培训。`patches/640-studio-remove-default-login.patch:548-616`。

**【写】启动后端，会初始化数据库、日志和后台任务：**

```bash
cd <本仓根目录>
NODE_ENV=production \
BIND_HOST=127.0.0.1 \
HERMES_WEB_UI_HOME=<培训 Studio 状态目录> \
GOVERNANCE_REPO=<培训治理仓绝对路径> \
OBS_SIM_ROOT=<保留且不存在的路径> \
HERMES_WEB_UI_DISABLE_UPDATE_CHECK=1 \
npm run serve
```

这里的 `OBS_SIM_ROOT` 是生产关闭 SIM 的防自动发现措施：非空值会阻止 `serve-server.mjs` 自动寻找兄弟目录，路径不存在又使 SIM 专用端点按设计 503。不要用空字符串模拟关闭，因为空值会重新进入自动发现。自动发现和治理仓回落见 `scripts/serve-server.mjs:84-119`，SIM 关闭语义见 `custom/server/simcenter/observer-root.ts:25-29`。

预期日志应逐项核对，而不是只看进程仍在：

```text
[serve-server] PORT=8647
[serve-server] GOVERNANCE_REPO=<确实是培训仓>
[serve-server] OBS_SIM_ROOT=<确实是保留的不存在路径>
```

日志字段见 `scripts/serve-server.mjs:134-140`。组织保存会写文件并直接 `git add`、`git commit`，所以 `GOVERNANCE_REPO` 不对时禁止保存。`custom/server/governance/registry-admin.ts:51-61`。

**【写】另一个终端启动前端，predev 可能自动补注入和安装钩子：**

```bash
cd <本仓根目录>
npm run dev
```

`npm run dev` 使用 8649 并代理到 8647；`predev` 先运行 `ensure-injected`。`package.json:14-21`。自动补套补丁会更新 manifest，差量失败不能当成功。`scripts/ensure-injected.mjs:221-227`。

### 3.4 启动 gateway、worker 链和 Ycode

先安装目标 profiles，并在相应 `HERMES_HOME` 准备模型、API_SERVER_KEY 和 Matrix 配置。profile 安装示例见 `team/README_zh.md:135-156`。

**【写+外部写】启动本机 gateway，会恢复平台连接、dispatcher 和会话：**

```bash
hermes gateway run
curl --fail --silent --show-error http://127.0.0.1:8650/health
```

前台 `gateway run` 便于预演观察；`gateway start` 是服务化启动。命令入口见 `vendor/hermes-agent/hermes_cli/gateway.py` 的 `gateway_command`（前台运行走 `run_gateway`）；`gateway start` 按本机服务管理器分派：s6 环境走 `_dispatch_via_service_manager_if_s6`，systemd 环境由 `systemd_start` 启动，macOS 走 `vendor/hermes-agent/hermes_cli/gateway_launchd.py` 的 `launchd_start`。当前团队配置把 API 地址从上游缺省 8642 改为 `127.0.0.1:8650`。`team/config.yaml:521-533`、`vendor/hermes-agent/gateway/platforms/api_server.py` 的常量 `DEFAULT_PORT`。

`API_SERVER_KEY` 缺失、占位、短于 16 字符或强度无法校验时，API server 即使只绑回环也拒绝启动。`vendor/hermes-agent/gateway/platforms/api_server.py` 的 `_api_key_passes_startup_guard`。basic `/health` 只证明 API adapter 可响应，不证明模型、dispatcher 或 worker 已完成任务。同文件的 `_handle_health`。

**【写】安装并启动 Ycode：**

```bash
cd <本仓根目录>
npm run zcode:ensure
node scripts/zcode-engine.mjs install-cli
ZCODE_SERVER_HOST=127.0.0.1 npm run zcode:serve
```

`zcode:ensure` 在依赖缺失、依赖与锁文件不一致（`node_modules` 里记录的锁文件指纹落后于当前 `pnpm-lock.yaml`）、构建产物缺失，或产物与旁边的构建戳记不符时执行 pnpm install/build，属于【写】。构建戳记两行，一行是输入指纹（`vendor/zcode` 基线＋补丁序列＋注入态摘要），一行是产物内容摘要（入口及其引用到的分块，含分块自己再引用的下级分块），任一行与现在不一致就重建，所以产物被别的构建步骤覆盖（例如类型检查把入口盖成转译件）也能认出来。补装失败而依赖目录还在时，带着现有依赖继续，并在日志里说明依赖可能落后于锁文件。`install-cli` 对分叉 CLI 产物走同一判据，覆盖安装到 `~/.hermes/ycode/zcode.cjs`；分叉 CLI 的构建命令只在脚本的 `CLI_BUILD` 一处定义，回归矩阵的 `yc-cli-build` 测试面引用它，由把关测试比对两处。`zcode:ensure` 与 `install-cli` 开头先核对 `vendor/zcode` 处于注入态：注入清单在位且没有失败项、补丁计划与清单逐项一致、补丁改过的文件仍在位，判据与 `ensure-injected` 相同。构建指纹分不出没注入与已注入的树，所以不满足时不装依赖、不构建、不部署，退出并提示先 `npm run inject`。依赖就绪之后还要核对 `pnpm.patchedDependencies` 的依赖补丁完整性：同一份锁文件下原样重装会把同一枚补丁重复打到已打过补丁的文件上（12-08 晚实测：首次安装 1 处、原样再装 2 处），判法按补丁块核对「应用后的样子」出现够次数、「应用前的样子」必须为 0、每段连续新增行不得超出应有次数，不完整退出并给出处置指引。回归矩阵五个引擎面（`yc-typecheck`、`yc-test-eng`、`yc-db-schema`、`yc-lint`、`yc-cli-build`）的准备步 2026-12-08 起统一改走 `node scripts/zcode-engine.mjs deps`：依赖没就绪才装（以锁文件摘要为准），装没装都核对依赖补丁，防止各面自带的无条件 `pnpm install` 在第二个面之后把补丁打成两遍。`scripts/zcode-engine.mjs:72-120,129-168,169-239,240-322,322-348,388-448,513-558,559-589,591-620,622-676`。`zcode:serve` 已监听 3030 时会跳过重复拉起，只以 TCP 在位判断“引擎已在跑”，预演还需做第 13 节的 WS 和业务核验。`scripts/zcode-engine.mjs:591-620`。

引擎以服务端形态启动时（`zcode:serve`），要求凭据加密密钥可用；旧基线 3.18.2 已是如此，不是 4.0 新增的要求。默认读系统钥匙串里与本机 `~/.zcode/v2/credentials.json` 路径对应的条目（桌面版首次运行时创建）；读不到就拒绝启动，报 `CREDENTIAL_SECURE_STORAGE_UNAVAILABLE`。用真实主目录启动不需要额外配置。在隔离目录或没装桌面版的机器上启动，必须显式提供 `ZCODE_CREDENTIAL_SECRET`，或 `ZCODE_CREDENTIAL_SECRET_FILE` 指向一个 32 到 4096 字节的普通文件，两者只配一个。权限 0600 的要求只针对放在配置目录里、由程序自己管理的 `credential-secret` 文件；显式指定的文件不检查权限位。隔离实例应另配全新的 `HOME`、`ZCODE_DATA_BASE_DIR` 与 `PORT`，否则会写进本机真实会话库。`vendor/zcode/packages/shared/src/credential-security/systemCredentialCipher.ts` 的 `createLegacyCredentialCipher`（两个变量的取值与 32 到 4096 字节上限）与 `createServerCredentialCipher`（服务端形态的密钥可用性判定）。

### 3.5 正确的换装与重启顺序

**【只读】先确定目标 PID 与其工作目录：**

```bash
lsof -nP -iTCP:8647 -sTCP:LISTEN
lsof -a -p <PID> -d cwd
```

**【写】只终止已核对的 PID，先发 TERM：**

```bash
kill -TERM <PID>
```

不要把模糊进程名匹配或 `kill -9` 当默认动作。后台脚本的 Ctrl+C 与退出码会透传，见 `scripts/serve-server.mjs:134-156`。

补丁或服务端变更按“停服→clean→inject→serve”执行：

```bash
cd <本仓根目录>
npm run clean
npm run inject
NODE_ENV=production BIND_HOST=127.0.0.1 \
HERMES_WEB_UI_HOME=<培训 Studio 状态目录> \
GOVERNANCE_REPO=<培训治理仓绝对路径> \
OBS_SIM_ROOT=<保留且不存在的路径> \
npm run serve
```

以上全部为【写】。`clean` 会反向补丁、清理链接和部分生成物；检测到 8647 在听会拒绝，但非 8647 的实例也应由管理员主动停止。`scripts/inject.mjs:944-996`。不要把 `OVERLAY_ALLOW_LIVE_CLEAN=1` 当常规绕行，它允许运行树与进程模块缓存分裂。`scripts/inject.mjs:93-117`。

`custom/server`、补丁和 runtime 修改后重启对应后端或 profile gateway；dispatcher 的多数配置在启动时读取。`runtime/gateway/kanban_watchers_dispatcher.py:33-60`。每拍重读的有两组：`kanban.auto_decompose` 开关，以及三个并发上限 `max_spawn`、`max_in_progress`、`max_in_progress_per_profile`（改了配置，下一拍生效，日志记一行 `applies without a restart`；配置读不可信时保持当前值并告警一次）。`runtime/gateway/kanban_watchers_common.py:81-96`、`runtime/gateway/kanban_watchers_dispatcher.py:207-233`、`vendor/hermes-agent/gateway/kanban_watchers.py` 的 `_kanban_dispatcher_watcher`（每拍调用 `refresh_caps`）。

运行时改动到达安装目录后（经 3.2 节的导出补丁由宿主流水线落下），只重启网关不会加载新代码，原因与核对命令见 3.2 节。另外，机器高负载时网关进程内的循环看门狗会延后重启卡死的网关（规则见 16.1 节末），高负载期间“网关卡住却没有被重启”不一定是看门狗失效。

## 4. 端口、绑定地址和访问边界

| 端口 | 当前用途与默认绑定 | 管理员判读 | 证据 |
|---|---|---|---|
| 8647 | `npm run serve` 后端；wrapper 默认 PORT=8647 | Koa 的 `BIND_HOST` 缺省是 `0.0.0.0`，不是回环。单机培训显式设 `127.0.0.1`；需要 LAN 时用受控代理和认证，不要只改前端 | `scripts/serve-server.mjs:18-28`、`vendor/hermes-studio/packages/server/src/modules/studio/public/config.ts` 的 `getListenHost` 与导出的 `config` |
| 8649 | Vite 前端 | `npm run dev` 日常使用；`dev:lan` 加 `--host` 会暴露全网卡。开发空库引导与 LAN 组合尤其危险，不用于共享培训 | `package.json:17-20`、`scripts/inject.mjs:509-518` |
| 8650 | 当前团队 gateway API | 当前 `team/config.yaml` 为 `127.0.0.1:8650`；上游缺省是 8642，所以其他机器必须核对实际 config，不要背端口 | `team/config.yaml:521-533`、`vendor/hermes-agent/gateway/platforms/api_server.py` 的常量 `DEFAULT_PORT` |
| 3030 | Ycode HTTP/WS | `ZCODE_SERVER_HOST` 优先于 `HOST`。未设置时源码不显式传 host，日志显示 localhost 不等于已核验绑定；本机部署显式设 `127.0.0.1`，再用 lsof/netstat 复核 | `vendor/zcode/packages/server/src/entry-http.ts` 里端口与主机的取值、同目录 `http.ts` 的 `serve(...)` 调用 |
| 8748 | Electron 桌面内嵌 Web UI，可选形态 | 桌面默认 8748 并强制 `NODE_ENV=production`，与命令行 8647 是两种启动形态 | `vendor/hermes-studio/packages/desktop/src/main/webui-server.ts` 的常量 `DEFAULT_PORT` 与函数 `startWebUiServer` |
| 15721 | 团队模板中的本机模型代理 cc-switch | 不是 AIStudio 公共 API。离线或培训要确认该代理实际可用，或改目标 profile 的 provider | `team/config.yaml:1-8,563-573` |
| 8008 | Matrix homeserver 的常见本地兜底 | 不由 `npm run serve/dev` 自动启动。真实地址按 `MATRIX_HOMESERVER_URL`、gateway dotenv、兜底顺序解析 | `custom/server/matrix/server-info.ts:8-16,29-57` |
| 8801/8802 | SIM gateway / SIM Studio | 属于独立推演拓扑，不是生产第二实例；用独立 `SIM_ROOT` 与 `HERMES_HOME` | `simharness/README.md:15,22`、`custom/server/simcenter/simcenter-controller.ts:160-163` |

## 5. 三类凭据怎样分开保管和使用

### 5.1 Studio 账号与 Studio JWT

- 账号密码用于登录，登录成功后签发用户 JWT。`/api` 和 `/v1` 默认受保护，认证始终开启。`vendor/hermes-studio/packages/server/src/modules/studio/middleware/auth.ts` 的 `isProtectedHttpPath`、`issueUserJwt` 与 `isAuthEnabled`。
- JWT audience 是 `hermes-studio`，默认有效期 30 天，可用 `HERMES_WEB_UI_AUTH_JWT_EXPIRES_IN` 调整。它不是永久 API key，也不是 gateway 的 `API_SERVER_KEY`。同文件的常量 `JWT_AUDIENCE`、`DEFAULT_EXPIRES_SECONDS` 与 `getUserJwtExpiresSeconds`。
- 签名密钥优先取 `AUTH_JWT_SECRET`，否则使用 `AUTH_TOKEN` 或 `${HERMES_WEB_UI_HOME}/.token` 中的自动生成值。轮换签名密钥会使既有 JWT 失效，预演不要随手删除 `.token`。同文件的 `getJwtSecret`、`vendor/hermes-studio/packages/server/src/modules/studio/services/auth/token-auth.ts` 的 `getToken`。
- 受保护接口用 `Authorization: Bearer <Studio JWT>`。不要把 JWT 放 URL 查询参数、培训文档或截图；中间件虽兼容 `?token=`，这会增加日志泄漏面。同文件的 `requestToken` 与常量 `MEDIA_QUERY_TOKEN_PATHS`（只对少数媒体端点开放查询参数令牌）。
- Matrix 登录与 Studio 账号是相关联但不同的身份面。校验通过的 Matrix access token 会写入 `${HERMES_WEB_UI_HOME}/matrix-session.json`，目标权限 0600、目录 0700。`custom/server/matrix/session-store.ts:1-15,83-105`。

### 5.2 Gateway `API_SERVER_KEY`

- 它保护 gateway API，包括能够发起终端工作的端点；Studio 的 runtime-caps 和 orchestrator 也用同一值访问本机 gateway。`custom/server/runtimecaps/runtime-caps-controller.ts:120-167`、`custom/server/orchestrator/evaluator.ts:23-31,130-137`。
- `serve-server.mjs` 优先使用进程环境中的值，缺省时只从 `${HERMES_HOME:-~/.hermes}/.env` 读取白名单里的 `API_SERVER_KEY` 与 `GRAPH_JUDGE_*` 两组键，不会把密钥写入 `config/orchestrator.env`。`scripts/serve-server.mjs:61-83`。
- 生成和轮换属于【写】。使用至少 16 字符的强随机值，实践上可用 `openssl rand -hex 32` 生成 64 位十六进制串，再通过受控 secret 渠道配置；不要生成后贴进培训群。强度门见 `vendor/hermes-agent/gateway/platforms/api_server.py` 的 `_api_key_passes_startup_guard`。
- 改 key 后要同步 gateway、`~/.hermes/.env`、使用该 key 的 Studio 进程和调用方，并重启相关服务。runtime-caps 对配置有 60 秒缓存，不能仅凭一次 401 判断轮换未完成。`custom/server/runtimecaps/runtime-caps-controller.ts:127-149`。

### 5.3 Synapse 管理员 token 与 Matrix 业务 token

这两个 token 不能混用：

| 凭据 | 用途 | 不应承担的用途 | 证据 |
|---|---|---|---|
| Synapse 管理员 access token | 建号、改密、停用、列用户等 Synapse 管理操作 | 不等于 Studio 超级管理员密码，也不应作为普通 chat bridge 长期身份 | `custom/server/matrix/admin-service.ts:88-183,252-289` |
| Matrix 业务或 bridge access token | `whoami`、同步房间、发送消息、加入房间 | 不应默认拥有 Synapse 管理权限 | `custom/server/matrix/chat-bridge.ts:97-165`、`custom/server/matrix/admin-service.ts:38-55` |
| Matrix `MATRIX_ACCESS_TOKEN` | gateway/Brief/chat bridge 回落凭据，和 `MATRIX_HOMESERVER`、`MATRIX_USER_ID` 三件套缺一不可 | 不用于 Studio JWT 签名 | `custom/server/matrix/gateway-env.ts:1-11,62-107` |

邀请建号由服务端生成一次性初始密码，密码只在创建响应出现一次，邀请台账不落密码。`custom/server/governance/registry-admin.ts:24-26,329-351`。建号、改密、停用都是【外部写】，课堂只在培训 Synapse 上执行。

`/api/matrix/gateway-credentials` 会向本机浏览器返回 Matrix 凭据三元组，因此有 TCP 回环、转发头、Origin、Host 四道限制；其上还有登录会话软闸：未持有有效 Studio 登录令牌的请求只回元数据（响应带 `limited: true`），不下发凭据——会话过期是常态，按设计不渲染成错误；已登录的调用者按名取他人档位凭据时无归属直接 403（`profile_forbidden`）。LAN 用户应走手动 Matrix 登录，不要为图方便放开该接口。`custom/server/matrix/routes.ts` 的 `guardLoopbackGatewayAccess` 与「登录会话软闸」段。

## 6. 核心环境变量速查

| 变量 | 当前语义与注意事项 | 证据 |
|---|---|---|
| `NODE_ENV` | 共享培训/生产显式 `production`，使 Studio DB 与建号 CLI 同落 `HERMES_WEB_UI_HOME` | `vendor/hermes-studio/packages/server/src/modules/studio/infrastructure/database/index.ts` 的 `isDev` 分支 |
| `PORT` | Studio wrapper 默认 8647；`npm run serve -- --port <端口>` 也可改。Ycode 也读取 PORT，所以不要全局导出 8647 后再起 Ycode；改端口还需同步前端代理与探针 | `scripts/serve-server.mjs:18-28,57-59`、`vendor/zcode/packages/server/src/entry-http.ts` 开头的端口取值 |
| `BIND_HOST` | Koa 缺省 `0.0.0.0`；本机部署显式 `127.0.0.1` | `vendor/hermes-studio/packages/server/src/modules/studio/public/config.ts` 的 `getListenHost` |
| `HERMES_HOME` | hermes 运行根，缺省 `~/.hermes`；SIM 与生产必须分开 | `custom/server/lib/paths.ts:12-16` |
| `HERMES_WEB_UI_HOME` | Studio 状态根。上游 v0.8.39 起缺省 `~/.ekko-studio`（已存在旧目录 `~/.hermes-web-ui` 时优先沿用），而 `custom/server/lib/paths.ts` 的同名 helper 缺省仍是 `~/.hermes-web-ui`——不设主变量时两域缺省会分叉，本文统一使用主变量 | `vendor/hermes-studio/packages/server/src/modules/studio/public/config.ts` 的 `getWebUiHome`、`custom/server/lib/paths.ts:24-28` |
| `HERMES_WEBUI_STATE_DIR` | 上游兼容别名；优先级低于主变量，不作为本文推荐配置点 | `vendor/hermes-studio/packages/server/src/modules/studio/public/config.ts` 的 `getWebUiHome` 内别名分支 |
| `HERMES_KANBAN_HOME` | 看板根目录，缺省与 `HERMES_HOME` 相同。把看板单独放到别处的部署必须设置：结果合同的任务归属校验与跨团队服务链接按它找看板库，只按 `HERMES_HOME` 找会把“读不到”误报成“任务不存在”或“签署过期” | `custom/server/lib/paths.ts:18-22`、`custom/server/outcome/service-link-resolution.ts:70-76`、`custom/server/outcome/kanban-bind.ts:107` |
| `OVERLAY_UPSTREAM_ROOT` | 上游根解析优先级为显式 env、仓内 vendor、旧兄弟 upstream；单仓通常不用设 | `scripts/serve-server.mjs:50-55`、`scripts/inject.mjs:28-41` |
| `GOVERNANCE_REPO` | 组织注册表和审计 Git 仓；生产必须显式指定，防止回落 SIM 中央仓 | `scripts/serve-server.mjs:104-119`、`custom/server/governance/repo-root.ts:11-17` |
| `OBS_SIM_ROOT` | SIM 专用根；不存在时专用端点 503。非空但不存在可阻止自动发现并 fail-closed | `scripts/serve-server.mjs:84-103`、`custom/server/simcenter/observer-root.ts:25-29` |
| `SIM_BRANCHES_REPO` / `SIM_ANCHOR_REPO` | SIM 分支新鲜度和 commit 锚使用的中央仓；缺省会按端点 fail-closed | `scripts/serve-server.mjs:94-103`、`custom/server/simcenter/simcenter-controller.ts:31-34` |
| `SIM_HARNESS_LAUNCH` | 只有 `=1` 才允许受控启动固定推演脚本；默认关闭，仍要求 super_admin 和驱动锁检查 | `custom/server/simcenter/sim-launch.ts:4-15,48-59,73-118` |
| `SIM_SUPERVISOR` | `off` 只关闭监督器，不等同于关闭所有 SIM 端点 | `custom/server/simrun/supervisor.ts:7-8,159-165` |
| `OUTCOME_WORKBENCH` | 只有 `=1` 才开放组织工作台与结果合同的全部接口（含跨团队服务链接）；关闭时一律 404。每请求读，改了不用重启 | `custom/server/outcome/outcome-controller.ts:819-823` |
| `FDE_SELF_ASSESSMENT` | 只有 `=1` 才开放 FDE 内部自评的三个接口；关闭时一律 404，不暴露登录态要求。每请求读 | `custom/server/harness/harness-controller.ts:153-161` |
| `DOMAIN_REGISTRY_PATH` | 域登记表路径，看板板归属与域上下文就绪度共用；没设时用仓内 `team/shared/domain-registry.yaml` | `custom/server/a2a/board-ownership.ts:29-35`、`custom/server/domain-readiness/domain-readiness.ts:59` |
| `ORCHESTRATOR_TICK_INTERVAL_MS` | 代码缺省 0，仓内配置为 60000；低于 10000 或非法值也按 0 | `config/orchestrator.env:18-20`、`custom/server/orchestrator/tick.ts:137-141` |
| `ORCHESTRATOR_EVAL_*` | profile、base URL、timeout、每轮开关和上限；profile 与 base URL 还必须有 API_SERVER_KEY | `config/orchestrator.env:5-12,22-26`、`custom/server/orchestrator/evaluator.ts:23-31` |
| `ORCHESTRATOR_KANBAN_DBS` | 逗号分隔的看板库，支持 `~/`。桥接游标记在编排域库 `kv` 表的 `kanban-bridge:cursor:<库路径>` 键里，第一次接入时是 0，会把历史事件都拉进来；代码不会自动预置游标，配置文件的注释要求接入前先把游标设到当前最大 `task_events.id`（仓内没有现成命令，本文没有演练过这一步） | `config/orchestrator.env:14-16`、`custom/server/orchestrator/kanban-bridge.ts:35-48,57-59,65-67,99-101` |
| `ORCHESTRATOR_GATE_ON_TICK` / `ORCHESTRATOR_GATE_COLUMN` / `ORCHESTRATOR_GATE_COMMANDS` / `ORCHESTRATOR_GATE_TIMEOUT_MS` | 只读质量门禁运行器，默认关闭（`ORCHESTRATOR_GATE_ON_TICK=1` 才开）：编排节拍第五步对评审列里带工作区的任务，在沙箱里跑「已提交、工作树干净」与运维声明的只读命令，结论落按任务的证据台账；不移卡、不阻断、不派智能体会话。命令是逗号分隔的简单命令（无引号、无控制符）；沙箱断网、工作区只许写 `/dev/null`，沙箱不可用就不执行不裸跑。现状用 `GET /api/orchestrator/gate-runner` 看（开关、最近一次推进、沙箱能力） | `custom/server/orchestrator/gate-runner.ts:1-14,46-60`、设计正本 §3.6 |
| `KNOWLEDGE_FACTS_ROOT` / `KNOWLEDGE_FACTS_SKELETON` | 代码知识事实层的扫描根（缺省仓根）与显式专家骨架 JSON（坏档记 problem 回落算法树）；骨架不设时取自根与 `custom/server`、`custom/client` 的 AGENTS.md 域索引，读时抽取 | `custom/server/harness/harness-controller.ts:824-830,852-866` |
| `CONTEXT_SHARE_STORE` | 团队上下文共享数据的存储根；不设时落 `<HERMES_WEB_UI_HOME>/contextshare/`，随 Studio 数据一起备份 | `custom/server/contextshare/store.ts:8-14` |
| `EVAL_JUDGE_ARBITER_MODEL` | 评测终审裁判模型，默认不配置：初始裁判未决（平票、灰区、缺席）的断言只在此配置时交终审判一次；终审与任一初始裁判同名时按未配置处理并在留痕标 `ignored: 'same_as_judge'` | `custom/server/eval/types.ts:799-803`、设计正本 §4.8 |
| `GRAPH_ENGINE` | `legacy`、`shadow`、`on`，未知值回落 legacy；详见第 8 节 | `custom/server/loop/graph/graph-assembly.ts:35-44` |
| `GRAPH_JUDGE_BASE_URL` / `GRAPH_JUDGE_MODEL` / `GRAPH_JUDGE_PROTOCOL` / `GRAPH_JUDGE_API_KEY` | 会话摩擦分析请模型用的通道。生成端读这四个变量（`GRAPH_JUDGE_PROTOCOL` 只有 `anthropic` 走 messages 协议，其余按 openai）；评审端复用评测的 `EVAL_JUDGE_BASE_URL` 与 `EVAL_JUDGE_MODEL`，两端模型身份相同时评审不成立，分析停在草稿。密钥只进请求头，不进存档、日志和错误体。另有 `FRICTION_MAX_INPUT_CHARS`（默认 20000，上限 60000）与 `FRICTION_MODEL_TIMEOUT_MS`（默认 30000，允许 1000 到 120000）；单次分析的会话数与轮数上限（3 个会话、60 轮）不提供环境变量 | `custom/server/friction/config.ts:1-3,33-57`、`custom/server/friction/review.ts:101-103` |
| `CHAT_BRIDGE_*` | chat bridge 开关、Matrix 凭据、| 默认不启用 | `custom/server/matrix/chat-bridge.ts:17-22,534-556` |
| `HERMES_TOOL_ENFORCE` | 默认开：未设或 `=1` 都执法，显式 `=0` 才关闭；托管设置里 `toolEnforceLocked` 锁定后环境变量也改不了。策略文件缺席时回落仓内默认策略包，不是无配置裸放 | `custom/server/toolpipeline/enforce-gate.ts:21-25,290-296` |
| `HERMES_TOOL_ENFORCE_STRICT` | `=1` 时无任何策略配置或裁决面异常都 fail-closed；默认不开启，异常时 fail-open。已生效的声明式策略或身份白名单不算「无策略」 | `custom/server/toolpipeline/enforce-gate.ts:27-32,478-485,930-937` |
| `HERMES_TOOL_ENFORCE_IDENTITY_FAIL_OPEN` | `=1` 时身份台账不可读放行并留痕；默认不开，台账不可读即拒（规则 `identity-ledger-unavailable`）。不可读包括台账文件损坏，也包括台账文件不在而绑定过运行档案（同目录的绑定标记 `profile-binding.ever` 在，或服务端进程读到过绑定运行档案的身份）；登记过身份但从没绑定档案的部署丢了文件不算，按空账处理、不拒只告警。总闸 `HERMES_TOOL_ENFORCE=0` 关闭时整段不判（含这条拒绝），部署侧锁定时环境变量关不掉。只在修复台账期间临时使用，严格模式开启时不生效 | `custom/server/toolpipeline/enforce-gate.ts:676-681,759-802,843-876` |
| `AISTUDIO_LOCAL_OPERATOR` | 没有登录态的单机部署里的操作人名。设了它，需要人署名的写入口（人工审批、电脑操作的接管与交还、场景准入签署、FDE 内部自评等）才认得操作人；不设又没有登录态时这些入口返回 401（`authenticated_actor_required`） | `custom/server/approval-inbox/human-gate.ts:33-56` |
| `IDE_CUA_POLICY_FILE` / `IDE_CUA_CONTROL_FILE` / `IDE_CUA_CONTROL_AUDIT` | 电脑操作的会话开关文件、控制态文件与接管审计文件的路径。默认在仓根 `runtime/` 下的 `ide-cua.json`、`ide-cua-control.json`、`ide-cua-control.jsonl`，三个都不入库；开关文件不存在、读不出或坏掉时按“没有会话开启”处理 | `custom/server/cua/policy.ts:32-48,65-67`、`custom/server/cua/control.ts:65-76` |
| `HUMAN_GATE_DECIDER_ROLES` | 逗号分隔的裁决角色白名单；未配置不校验角色 | `custom/server/approval-inbox/human-gate.ts:354-364` |
| `HUMAN_GATE_REQUIRE_HUMAN_DECIDER` | `=1` 时拒绝同一主体注册并裁决；默认自批记 delegated | `custom/server/approval-inbox/human-gate.ts:356,365-373` |
| `HERMES_EXEC_SANDBOX` | `off` 禁用 OS 沙箱，已接入沙箱的执行会 unavailable 而不是裸跑 | `custom/server/sandbox/exec-sandbox.ts:42-67,106-117` |
| `HERMES_WEB_UI_DISABLE_UPDATE_CHECK` | 离线/隔离环境设 `1`，禁止后端定时访问 npm registry 查版本 | `vendor/hermes-studio/packages/server/src/modules/studio/services/health.ts` 的 `isUpdateCheckDisabled` |
| `ZCODE_SERVER_HOST` / `ZCODE_SERVER_AUTH_TOKEN` | Ycode 绑定与访问 token；跨机或不可信网络不能只靠端口不可见 | `vendor/zcode/packages/server/src/entry-http.ts` 开头的端口、主机与 serverId 取值 |
| `ZCODE_BIN` | ACP 实际引擎 CLI。解析序是显式 `ZCODE_BIN`、官方桌面捆绑（在位时）、分叉部署位 `~/.hermes/ycode/zcode.cjs`、桥自兜底；强制使用 Ycode 分叉时显式指向分叉并核对日志 | `runtime/hermes-skills/coding-delegate/scripts/zcode-acp-delegate.py:200-225` |
| `RUNTIME_DEPLOY_TARGET` / `RUNTIME_DEPLOY_ALLOW_HOST_WRITE` / `RUNTIME_DEPLOY_ALLOW_WORKTREE` | 运行时部署的显式目标目录与两项写放行。都不设时部署默认写检出内 `.runtime-deploy-shadow/`，不碰宿主安装树；显式目标与放行只对非认证目的地生效——目的地是认证镜像宿主时 `--apply` 一律拒绝，没有绕过开关。见 3.2 节 | `scripts/deploy-agent-runtime.mjs` 的目标选择段与「认证镜像宿主拒写」段 |
| `HERMES_BIN` | Studio 调 hermes CLI 的覆盖路径；Windows 离线建议指向 venv 内 `hermes.exe` | `scripts/offline-template/env/env-vars.md:23-28` |

## 7. 数据真值、落点和保留期

### 7.1 不要把投影当正本

| 数据 | 权威落点 | 运维边界 | 证据 |
|---|---|---|---|
| Studio 用户、会话与产品状态 | production：`${HERMES_WEB_UI_HOME}/hermes-web-ui.db`（未设 env 时上游解析为已存在的 `~/.hermes-web-ui`，否则 `~/.ekko-studio`）；非 production：server cwd 下 `packages/server/data/hermes-web-ui.db` | 建号、备份和恢复必须先确认模式与 cwd，不能混拷贝两份库 | `vendor/hermes-studio/packages/server/src/modules/studio/infrastructure/database/index.ts` 的 `isDev` 分支、`vendor/hermes-studio/bin/hermes-web-ui.mjs` 的 `WEB_UI_HOME`、`vendor/hermes-studio/bin/studio-home.mjs` 的 `resolveStudioHome` |
| kanban 任务、尝试和事件 | `${HERMES_KANBAN_HOME}/kanban.db`（没设这个变量时就是 `${HERMES_HOME}/kanban.db`）；命名板在 `<看板根>/kanban/boards/<slug>/kanban.db` | orchestrator 只读事件并保存自己的游标，不能拿 orchestrator DB 当任务正本；备份前先确认看板根到底在哪（见第 6 节 `HERMES_KANBAN_HOME`） | `custom/server/lib/paths.ts:18-22`、`custom/server/orchestrator/kanban-bridge.ts:40-61,68-108` |
| 新 orchestrator | `${HERMES_HOME}/orchestrator/orchestrator.sqlite`，可用 `ORCHESTRATOR_DB` 覆盖 | 单写者是 Studio 进程；保存 Trigger、Decision、Mandate、Assignment 和游标，不复制 kanban 状态机 | `custom/server/orchestrator/store.ts:1-5,22-126` |
| 结果合同与事件账 | `${HERMES_WEB_UI_HOME}/outcome/<结果ID>/`，每个结果一个目录，内含 `contract.json` 与带哈希链的 `events.jsonl`；可用 `OUTCOME_STORE` 改根目录 | 合同、结算与跨团队服务链接（建立、交付评审、业务验收、取消四类事件）都追加在这份事件账里，界面只是投影。备份按目录整体拷贝；`contract.json` 解析失败会被改名成 `.corrupt.<时间戳>` 留档并告警 | `custom/server/outcome/outcome-store.ts:148-152,160-163,171-176`、`custom/server/outcome/outcome-controller.ts:306-311` |
| 人署名判断账 | `${HERMES_WEB_UI_HOME}/agent-identity/judgments.jsonl`，可用 `AGENT_IDENTITY_STORE` 改目录 | 执行单元的每次状态迁移判断与 FDE 内部自评都追加在这一份账里，按 `kind` 区分；只追加，不改旧行。自评提交按 `assessmentId` 去重，重复提交返回原记录 | `custom/server/agentidentity/judgments.ts:95-107`、`custom/server/harness/fde-maturity-store.ts:106-113` |
| 任务证据台账 | `${HERMES_WEB_UI_HOME}/evidence/`，可用 `HERMES_EVIDENCE_DIR` 改根；每任务一份 JSON 追加账 | 只读质量门禁运行器（第 6 节 `ORCHESTRATOR_GATE_*`）的结论也追加在这里；备份按目录整体拷贝 | `custom/server/evidence/evidence-store.ts:107-110` |
| 约束卡库 | `${HERMES_WEB_UI_HOME}/constraints/constraints.json` | 纠偏提取（见 13.3 节）产出的候选约束卡默认停用；删除提取候选会记弃用指纹，之后提取不再重复提出 | `custom/server/constraints/constraint-store.ts:11-20` |
| 团队上下文共享数据 | `${HERMES_WEB_UI_HOME}/contextshare/`，可用 `CONTEXT_SHARE_STORE` 改根：`pool.json` 上下文池、`baselines/` 编译基线、`outputs/` 编译产物 | 个人条目默认私有（对超管也不可见）；知识编译失败自动回滚到跑前状态；备份按目录整体拷贝 | `custom/server/contextshare/store.ts:8-14`、设计正本 §4.7 |
| 会话摩擦存档与知识候选 | 存档 `${HERMES_WEB_UI_HOME}/friction/<分析ID>.json`（另有同名 `.lease.json` 租约）；通过评审的知识候选写到 `~/.hermes/knowledge/candidate/auto/KB-CANDIDATE-FRICTION-<序号>.md` | 存档带会话内容，按会话数据的规矩保管，文件权限 0600；密钥不进存档。知识候选是候选，不等于已入库的知识 | `custom/server/friction/service.ts:238-239`、`custom/server/friction/analysis-store.ts:49-59`、`custom/server/friction/knowledge-store.ts:145-146,209-212` |
| 组织、邀请和治理注册表 | `GOVERNANCE_REPO` 中的 Markdown 与 Git commit | 保存即提交。写错仓时不能用 UI 再改一次掩盖，先停写并核对仓库历史 | `custom/server/governance/registry-admin.ts:16-61` |
| Matrix 账号与消息 | 外部 Synapse 及其房间 | chat bridge state 只保存 since、各房间最后出向投递时间戳、已投递 id 和已见事件 id，不是消息正本 | `custom/server/matrix/chat-bridge.ts:178-213`、`docs/DESIGN.md §3.4` |
| Loop / Graph | `HERMES_LOOP_DIR` 优先，否则可写 cwd 的 `.loop`，不可写时回落 `${HERMES_WEB_UI_HOME}/loop` | Windows 只读安装目录会触发回落；备份前核对日志中的实际路径 | `custom/server/loop/paths.ts:1-10,34-49` |
| Ycode 工作区与证据 | 任务绑定的工作区和 ACP 回执 | `zcode` provider 名称不能证明实际引擎身份；还要核对 `engine_bin` 与版本日志 | `docs/DESIGN.md §4.3` |
| 电脑操作会话开关与控制态 | 仓根 `runtime/ide-cua.json`（会话开关）与 `runtime/ide-cua-control.json`（谁在控制）；接管审计追加在同目录 `ide-cua-control.jsonl`。三个文件都不入库，备份时单独拷 | 开关文件缺失、读不出或坏掉，等于所有会话都关着。控制态文件缺失等于 Agent 控制；读不出时接管与交还一律拒绝（见 11.3 节），不要手改这个文件来“解锁” | `custom/server/cua/policy.ts:43-48,65-67`、`custom/server/cua/control.ts:65-76,89-116` |

### 7.2 保留期的真实含义

| 数据族 | 当前配置 | 不能怎样误读 | 证据 |
|---|---|---|---|
| hermes 会话 | `retention_days: 90`，但 `auto_prune: false` | 90 天不是当前自动删除承诺；只有开启 auto_prune 才按周期清理，VACUUM 也随该路径执行 | `team/config.yaml:484-489`、`vendor/hermes-agent/hermes_cli/cli_auto_maintenance.py` 的 `_run_state_db_auto_maintenance` |
| checkpoints | 开启，保留 7 天，最多 50 份、总 500MB、单文件 10MB，auto_prune=true | `delete_orphans: true` 不代表无人值守会删孤儿；自动维护强制按 false 处理，孤儿清理由显式 prune 执行 | `team/config.yaml:83-91`、`vendor/hermes-agent/agent/checkpoints/maintenance.py` 的 `auto_prune_from_config` |
| 看板通知订阅 | `done_sub_retention_days` 缺省 30 天，0 禁用 | 清理的是 done/blocked 任务的通知订阅，不是删除看板卡 | `runtime/gateway/kanban_watchers_common.py:99-106`、`vendor/hermes-agent/gateway/kanban_watchers_notifier.py` 的 `_gc_stale_subs` |
| 运行日志 | 常规日志 5MB、3 份；worker 日志 2MiB、1 份 | 这是大小轮转，不是按天保留，也不是审计归档策略 | `team/config.yaml:432-434,452-455` |
| chat bridge 游标 | sent ids 500、seen events 1000、assign handled 1000 | 环形上限只控制游标内存，不是 Matrix 消息保留期 | `custom/server/matrix/chat-bridge.ts:178-194,345-347,366-370,434-436` |
| Studio / orchestrator / Matrix 消息 | 本文未找到一个可统一套用的自动保留天数 | 不要把 hermes 会话 90 天套到 Studio DB、orchestrator DB 或 Synapse；按各自持久数据制定备份和删除流程 | `custom/server/orchestrator/store.ts:22-151`、`custom/server/matrix/chat-bridge.ts:178-213` |

## 8. `GRAPH_ENGINE` 三态怎样选择和验证

| 模式 | 实际行为 | 运维使用建议 | 证据 |
|---|---|---|---|
| `legacy` | 默认。旧调度为主，新图引擎只挂 REST 只读面，spawner 与 shadow 不启动 | 生产默认和故障回退态。没有 shadow 证据时，不为课堂演示直接切 on | `custom/server/loop/graph/graph-assembly.ts:5-9,35-44` |
| `shadow` | legacy 仍为主，ShadowRunner 用 dry-run 双跑到期 loop，事件写 shadow 日志 | 只用于对照。shadow 事件不是生产执行结果，不能据影子成功宣称 on 安全 | `custom/server/loop/graph/graph-assembly.ts:5-9` |
| `on` | RunSpawner 接管调度，REST tick 分流，写回和熔断生效 | 需要单独变更、数据备份、对照证据和回退方案；启用后检查实际 tick 与事件，不只看 env | `custom/server/loop/graph/graph-assembly.ts:5-9,94-110` |

未设置、空值或未知字符串都会落到 legacy，未知值会打印 warning。`custom/server/loop/graph/graph-assembly.ts:41-48`。

`GRAPH_ENGINE=on` 时还要决定 cron 归属，避免 RunSpawner 内部轮询和 gateway cron 双 timer。当前装配提供 cron bridge，不能用“两个都在跑”证明高可用。`custom/server/loop/graph/cron-bridge.ts:1-15`。

**【写】切换模式必须重启后端。** **【只读】判读顺序**：先读进程环境中的 `GRAPH_ENGINE`，再查启动日志的 mode，再查调度事件和 shadow 对比。部分 spec runtime 端点不要求全局 `on`，不能用某个导演端点可用反推全局调度已接管。`custom/server/loop/graph/graph-assembly.ts:401,433-437`。

**新建循环必须声明自检。** `POST /api/loop/loops`（新建）与 `PATCH /api/loop/loops/:id`（修改）都要求 `verificationIntent`：至少一项程序化自检命令（带期望退出码与超时），或一位模型评审（模型、评分标准、最低分）；人工批准（`human`，可选）不能替代自检，缺了返回 400。循环由模板的把关命令派生时，系统会按这些命令生成自检配置。自检配置随任务合同下发给执行者，执行后由验证器重跑；没声明自检的旧循环到验证这一步记 `verification_not_configured`（动作是升级给人），整体验证判失败。验证不过时按阻塞码分三种动作：返工（`repair`，如程序化自检失败、评审不通过、运行证据缺失）、升级（`escalate`，如没执行自检、评审端不可用）、等待（`wait`，需要人工批准）。`custom/server/loop/controllers/loop.ts:123-128,175-176`、`custom/server/loop/engine/verification-policy.ts:8-16,33-59`、`custom/server/loop/engine/verifier.ts:40-54`。

## 9. Matrix chat bridge 与消息边界

chat bridge 默认关闭。启用需要：

```bash
CHAT_BRIDGE_ENABLED=1
CHAT_BRIDGE_MATRIX_HOMESERVER=<Matrix homeserver>
CHAT_BRIDGE_MATRIX_ACCESS_TOKEN=<bridge 专用 token>
CHAT_BRIDGE_MATRIX_USER_ID=<bridge MXID>
CHAT_BRIDGE_ROOMS='!matrix-room:server=<Studio 群聊 roomId>'
```

这些变量交给后端进程属于【写配置】，启动后会有【外部写】：加入房间、发送消息、发送 state 事件。凭据不全或映射为空时 bridge 不启动。`custom/server/matrix/chat-bridge.ts:161-176,534-550`。

桥的工作范围是 Matrix 与本地群聊双向投影：入向只持久化和广播，不触发第二套 agent 编排；出向只发 agent 终态，不发流式片段；assign 回执 `observed` 只表示已投影，不表示 worker 已接单。`custom/server/matrix/chat-bridge.ts:1-22,326-365`。

状态默认写 `${HERMES_HOME}/chat-bridge-state.json`，保存 since token 和去重 id。重置该文件是【写】，会造成重放或重复投递风险，不能当普通缓存清理。`custom/server/matrix/chat-bridge.ts:178-213`。

新 orchestrator 的 Matrix 摘要只投 `platform=matrix` 且有订阅的房间；E2EE 房不在支持范围。`docs/DESIGN.md §3.6`。因此，房间能收发 m.text 不等于全链 E2EE，也不能用聊天回执替代任务状态。

## 10. SIM 与生产怎样隔离

### 10.1 启动前的硬隔离

1. 生产显式设置 `GOVERNANCE_REPO`，否则发现 SIM 中央仓时会自动指向它。`scripts/serve-server.mjs:104-119`。
2. SIM 使用独立 `SIM_ROOT`、独立 `HERMES_HOME` 和独立端口 8801/8802；生产不得复用这些运行库。`simharness/README.md:15`、`docs/superpowers/specs/2026-10-05-mux-v8-fullflow-plan.md:374-409`。
3. 生产若存在可自动发现的兄弟 `ncwk-sim-mux`，用非空且不存在的保留路径覆盖 `OBS_SIM_ROOT`，使 SIM 专用端点 fail-closed；仅设 `SIM_SUPERVISOR=off` 不够。`scripts/serve-server.mjs:84-103`、`custom/server/simrun/supervisor.ts:159-165`。
4. SIM 专用端点缺根是 503；日常观察聚合缺根可以是 HTTP 200 + `available:false`。这两种语义不是矛盾，不能为了“页面好看”把 503 改成假空数据。`custom/server/simcenter/simcenter-controller.ts:136-138`、`custom/server/simcenter/shared.ts:14-17`、`custom/server/simcenter/observer-routes.ts:183-188`。

### 10.2 当前隔离仍有缺口

设计要求 SIM 任务在日常入口只读，但当前只有观察端点和部分前端守卫，批量操作与注意力入口尚未全部排除 SIM 任务。不能宣称已经闭合隔离，也不要在 SIM 中使用真实敏感数据。`docs/DESIGN.md §4.10、§6.4`。

不要在活轮次内注入或换装。部署窗口脚本要求 state.env 里出现 `report_done=` 行（不校验取值；`DEPLOY_PAUSED=1` 可跳过这一判定），并且驱动与监督进程都已退出，才允许动作。`simharness/mux/deploy-window-runbook.sh:48-70`。其中针对独立 product-dist 的 `OVERLAY_ALLOW_LIVE_CLEAN=1` 是特定推演部署例外，不是生产通用做法。

## 11. 默认安全姿态、sandbox 与失败语义

### 11.1 默认不是“全部已治理”

- 后端缺省全网卡绑定，单机必须显式收紧。`vendor/hermes-studio/packages/server/src/modules/studio/public/config.ts` 的 `getListenHost`。
- 团队模板使用本机终端 `terminal.backend: local`，不是 Docker 隔离；`approvals.mode: off`，同时 kanban dispatcher 默认开启。`team/config.yaml:57-61,408-417,429-441`。
- Studio 工具执法默认开：`HERMES_TOOL_ENFORCE` 未设或 `=1` 都执法，`=0` 才关。非 strict 时无任何策略配置则不执法、裁决异常 fail-open；strict 才在无配置或异常时拒绝。`custom/server/toolpipeline/enforce-gate.ts:21-32,311-312,478-485,930-937`。
- HumanGate 的裁决角色白名单与严格异人都要显式配置，默认自批记录为 delegated。`custom/server/approval-inbox/human-gate.ts:354-373`。
- 治理姿态端点读实际值，不猜期望。它把显式 off 标为 bare、未声明或读不出标为 partial；管理员可写 expectations 文件后再比较，但没有 expectations 时不生成“已达标”结论。`custom/server/governance/posture.ts:9-17,60-74,145-233`。
- 服务端写路由默认拒绝：自写域的写面没有在授权清单登记一律 403；登记表把每个写面逐条标为公开、profile 档或 super-admin 档，真实枚举测试守着清单与路由一致。改动写路由必须同步登记，不能靠代码里“加了路由”就生效。`registries/server/platform-route-policy.ts` 的头注与登记条目、`RELEASE-NOTES.md` 的 v1.0.31 节「批判式复盘批二」。

### 11.2 OS sandbox 只覆盖已接入的执行面

macOS 使用 `sandbox-exec`，Linux 使用 `bwrap`，其他平台或探测失败为 unavailable。沙箱禁网、清环境、只放开声明的可写目录；不可用或 `HERMES_EXEC_SANDBOX=off` 时绝不降级裸跑。`custom/server/sandbox/exec-sandbox.ts:1-7,42-117`。

qgate 只有 `executor.sandbox` 为真才进入该路径，结果是 INCONCLUSIVE，不是 pass；未声明 sandbox 的命令仍可直接 spawn。`custom/qgate/src/executors/command.ts:36-70,93-114`。因此不能把“仓里有 OS sandbox”写成“所有 Agent 命令默认隔离”。Windows 不在该后端支持列表中，离线 Windows 的终端能力也不能据此宣称已沙箱化。

### 11.3 fail-soft 与 fail-closed 的判读

- 读模型缺源用 `available:false`、`null` 或明确错误，不造空成功。写操作和命令失败必须非 2xx；读模型降级可以是 200 + `ok:false`。`custom/server/AGENTS.md:11-17`。
- SIM 专用根缺失是 503，日常观察缺源是 `available:false`。`custom/server/simcenter/simcenter-controller.ts:136-138`、`custom/server/simcenter/shared.ts:14-17`、`custom/server/simcenter/observer-routes.ts:183-188`。
- orchestrator 模型评估失败是 `unavailable`，不是 `ignore` 或 `accept`，且不因超时自动重发。`custom/server/orchestrator/evaluator.ts:116-164`。
- 工具执法默认与 strict 的失败语义不同；OS sandbox 则始终不可用不裸跑。不要把所有内部异常都笼统写成 fail-closed。`custom/server/toolpipeline/enforce-gate.ts:930-937`、`custom/server/sandbox/exec-sandbox.ts:106-117`。
- 电脑操作的控制态文件读不出来（存在但不是合法 JSON、形状不对、条目非法）时，接管与交还都拒绝并返回 409 `control-state-unreadable`，不按“没人控制”放行；只有文件不存在才当作“Agent 控制”。`custom/server/cua/control.ts:89-116`、`custom/server/controllers/ide/native-routes.ts:609-615`。

## 12. 离线 Windows 与发布产物

### 12.1 Windows 离线安装不是“零网络、零依赖”

目标形态是 Windows 10/11 x64 Web 模式，预装 Node≥23（Ycode 建议 24）、Python 3.14、Git for Windows；除内部 pip/npm 镜像可达外，其余外网不可达。安装脚本不会改 registry。`scripts/offline-template/install/README-windows.md:1-13`。

**【写+联网镜像】联网开发机生成离线包：**

```bash
cd <本仓根目录>
npm run offline:package
```

产物为 `dist/offline/aistudio-offline-<full版>-win64.zip`。它包含 full 源码、打包机 `~/.hermes/hermes-agent` 工作树快照、脱敏模板和安装链；脱敏扫描命中凭据形态会拒绝打包。`scripts/make-offline-package.mjs:1-5,202-229`。该命令会读取打包机的 hermes 与 `.zcode` 资产，执行前必须确认快照来源与版本，不要把未知本机残留当发布正本。`scripts/make-offline-package.mjs:74-92,229-320`。

**【写+外部写】Windows 目标机安装：**

```powershell
powershell -ExecutionPolicy Bypass -File install\install-windows.ps1
```

脚本会布源码、创建 venv、安装 pip/npm 依赖、安装 profiles/skills、写模板、inject、执行 8647 冒烟并安装 Ycode CLI。它幂等可重入，但 S1 可能备份并替换既有 hermes-agent，S4 会启动再终止冒烟进程，全部按写操作审批。`scripts/offline-template/install/install-windows.ps1:72-113,178-229`。

装完后再填 `API_SERVER_KEY`、模型凭据和实际 provider，设置 `HERMES_BIN` 与 `ZCODE_BIN`，然后启动 gateway 和后端。`scripts/offline-template/install/README-windows.md:34-40`。`setx` 会持久修改用户环境，也是【写】，执行后要重开终端。

**已知限制必须向讲师和运维明示**：当前安装链未在真实 Windows 实机验证；Electron 桌面包不在该离线包内；node-pty 依赖镜像提供 win32 预编译；Ycode 技能中的部分源码工具仍需目标机安装依赖。`scripts/offline-template/install/README-windows.md:53-64`。

### 12.2 当前每版只上传 full 与 yuan everything 两件

现行长期政策：

1. `aistudio-full-<ver>-src.tar.gz`。
2. `swarm-yuan-offline-<ver>-everything.zip`，附配套 SHA256SUMS。

GitHub Release 与 ModelScope 都只发布 full 与 yuan everything 两件主资产及配套 SHA256SUMS；四模块源码包和 DMG/zip 构建物不再上传，旧远端资产默认保留。当前整体版本为 1.0.39-overlay，四个模块分别为 cockpit 0.8.49-studio.1、agent-teams v1.1.2-team.1、Ycode 4.2.0、yuan v2.107.12。agent-teams 是仓头值，已发布的 1.0.32-overlay 资产带 v1.0.4-team.1、1.0.30-overlay 资产带 v1.0.0-team.1。`docs/superpowers/specs/2026-11-03-release-asset-policy-twopackage.md:3-15`、`RELEASE-MANIFEST.json` 的 `modules.*.version` 四行与 `packaging.fullPackage`、`releaseBatches` 两节、`RELEASE-NOTES.md` 顶部当前版本小节与「产物分发口径」「版本」两节（按节与字段指位，不用行号）。

**【只读】发布对账和 dry-run：**

```bash
cd <本仓根目录>
npm run release:check
npm run release:packages -- --dry-run
```

`release:check` 对账模块版本、Ycode 活跃补丁、packageIncludes 和整体包三处版本，不执行构建。`scripts/verify-release-manifest.mjs:1-8,188-230`。默认 dry-run 计划只应有 1 个整体包；`--all-modules` 是显式 4+1 逃生通道，不是日常默认。`scripts/make-release-packages.mjs:38-57`。

**【写】真正打 full 包和 yuan everything：**

```bash
cd <本仓根目录>
npm run release:packages
SWARM_YUAN_OFFLINE_VER=1.0.39-overlay \
  bash skills/swarm-yuan/scripts/make-offline-bundle.sh --everything
cd <本仓根目录>/dist
shasum -a 256 \
  release/aistudio-full-1.0.39-overlay-src.tar.gz \
  swarm-yuan-offline-1.0.39-overlay-everything.zip \
  > release/SHA256SUMS-v1.0.39-overlay.txt
```

full 默认只打整体包并生成 `dist/release/SHA256SUMS`。发布主链的顺序是：`npm run release:packages` 先跑 `release:check`（手册投影块对账加四模块版本对账），再由 `scripts/make-release-packages.mjs` 执行三道前置，全过才写包——工作树干净闸（vendor 注入态与准出链自写的两份入库账豁免；有未提交改动直接拒绝）、准出回执校验（`.qgate/release-gate.json` 须为 complete 且 commit 等于当前 HEAD，缺席或过期先跑 `npm run release:gate`）、最后内建再跑一遍 `release:gate`。`release:gate`（`scripts/platform/release/release-gate.mjs`）按固定步序执行：qgate 构建 → 全量测试门（`engineering.basic-check`，JUnit 复析，报告含失败即拦）→ 评测门 → 安全审计门 → qgate 健康体检 → 抽查审计 → 发布证据写入 → 能力矩阵核对 → 启用门池逐门 → 服务端与客户端类型双门 → `build:full` → 严格证据报告 → bundle 身份终检（身份文件缺席、过期或与当前树复算不符都不放行）；任一步非 0 即停，回执如实记 failed。全量测试门的超时是 40 分钟；最近一份 JUnit 的用例总时长超过超时一半时，`scripts/__tests__/release-gate-test-timeout.test.ts` 点名重校（v1.0.36 发版轮实测 17 至 22 分钟撞 20 分钟的线后抬到 40 分钟；规格 `docs/superpowers/specs/2026-12-23-release-gate-test-timeout-headroom.md`）。

发版前须有一次复发读数（7 天内），由发布证据把关：`release:gate` 的「发布证据写入」一步跑 `scripts/release-evidence.mjs`，它检查 `.swarm-yuan/recurrence.jsonl` 的最近读数，缺失、无合法读数或超过 7 天即红，修法是发版前跑 `node scripts/recurrence-report.mjs`，并把账本新增行带进发版回填提交。`release:preflight`（qgate 门集、体检、抽查、证据、能力矩阵，不含全量测试门）不在发布主链上，只服务于 `npm run offline:package` 与 `npm run release:incremental`。

最后一段命令为两件资产生成配套校验文件，文件名和双通道布局遵循 `docs/superpowers/specs/2026-11-03-release-asset-policy-twopackage.md` 的两包口径节。注意 everything 资产名的版本前**没有 `v`**，SUMS 文件名则使用 `SHA256SUMS-v<版本>.txt`。包名覆写值同时写进包内的版本溯源 `swarm-yuan/.bundle-version`（`version=` 行写成 `v` 加覆写值，与标签名同形）：打包时本版标签还没打，不覆写就会按 `git describe` 记成上一版加提交数，离线安装后 `install.sh --version` 报旧版（v1.0.35 发布件实录，规格 `docs/superpowers/specs/2026-12-23-offline-bundle-version-stamp.md`）。yuan 的 everything 当前采用 R134：`--no-vendor + knowledge + docs + github-src`，技能本体随包，**可经 pip/npm 镜像安装的运行时不内嵌**，所以 everything 不等于完全断网自足。`skills/swarm-yuan/scripts/make-offline-bundle.sh:33-47,53-65`、`docs/superpowers/specs/2026-11-07-r143-runtime-refresh-regression-release.md:32-36`、`RELEASE-NOTES.md:48-52`。

**【只读】本地校验示例：**

```bash
cd <本仓根目录>/dist/release
shasum -a 256 -c SHA256SUMS
cd <本仓根目录>/dist
shasum -a 256 -c release/SHA256SUMS-v1.0.39-overlay.txt
```

Windows 用 `Get-FileHash <文件> -Algorithm SHA256` 逐件核对。上传和远端替换属于【外部写】，需要单独发布授权；发布后还要回下载并重新算 hash，不能以本地打包成功代替远端验证。当前发布纪律见 `docs/superpowers/specs/2026-11-08-release-v1.0.14-overlay.md` 的发布纪律节与 `RELEASE-MANIFEST.json` 的 `packaging.note`。

**ModelScope 状态须按版本分别登记，不能写成笼统的“全量回验完成”。**该通道在 v1.0.12 由用户明确恢复，此后各版持续发布 everything 与 SHA256SUMS 两件（口径见 `RELEASE-MANIFEST.json` 的 `artifactDistribution` 与 `releaseBatches` 各条 note）。v1.0.14/v1.0.15 曾存在“SUMS 已回验、大文件完整下载哈希待复验”的中间态；自 v1.0.19 起各版（含 v1.0.21）均为“上传＋远端扫描 ACCEPTED＋下载回验逐字节相同”的完整闭环。运维报告必须按版本写明所处状态，不得把上传成功冒充完整验收。`RELEASE-NOTES.md:3,7,48-52`；`docs/superpowers/specs/2026-11-08-release-v1.0.14-overlay.md:25-32`。

### 12.3 回归入口自带整机约束

`npm run regress` 的 run 子命令先取整机单飞锁（锁文件在系统临时目录的 `aistudio-regress-matrix.lock`，同一时刻整机只跑一套回归，后来者排队），再过负载闸（1 分钟负载超过核数 ×3 就等，上限 10 分钟），测试子进程默认并发 4、谦让度 10。等不到锁或负载不回落时以退出码 2 结束（环境不满足），**不要改走全量 `npm test` 或裸 `npx vitest run` 绕过入口**——本机线上网关与回归同机，两套并行回归曾把网关事件循环饿住到掉线。档位：推送前档 `--scope prepush`（12 面，逐面串行）、合并档 `--scope merge`（16 面）、全量档 `--scope full`（26 面）。直接跑目标测试不受锁约束，但只许单个文件或目录。合并档与全量档的通过结果可按整树指纹复用（`reused` 标记可见；发版前全量回归应带 `--no-cache` 取真实读数，推送前档恒不复用）。数值可调：`AISTUDIO_REGRESS_LOCK_WAIT_MS`、`AISTUDIO_REGRESS_LOAD_WAIT_MS`、`AISTUDIO_REGRESS_LOAD_FACTOR`、`AISTUDIO_REGRESS_MAX_WORKERS`、`AISTUDIO_REGRESS_NICE`，测试隔离用 `AISTUDIO_REGRESS_LOCK_DIR`。守门是 `scripts/__tests__/regression-gate.test.ts`；出处 `scripts/regression-matrix.mjs` 的入口闸段、设计正本 §6.3、`RELEASE-NOTES.md` 的 v1.0.28 节「回归入口整机约束」。

## 13. 只读健康检查命令与判读

### 13.1 严格优先：不携带凭据的基础探针

**【只读】进程、监听、存活和仓库一致性：**

```bash
cd <本仓根目录>
node --version
git rev-parse --short=9 HEAD
lsof -nP -iTCP:8647 -sTCP:LISTEN
lsof -nP -iTCP:8649 -sTCP:LISTEN
lsof -nP -iTCP:8650 -sTCP:LISTEN
lsof -nP -iTCP:3030 -sTCP:LISTEN

curl --fail --silent --show-error http://127.0.0.1:8647/livez
curl --fail --silent --show-error http://127.0.0.1:8647/health/ready
curl --fail --silent --show-error http://127.0.0.1:8647/health
curl --fail --silent --show-error http://127.0.0.1:8650/health

npm run runtime:doctor
npm run release:check
# 不带参数：只写检出内 .runtime-deploy-shadow/，不碰宿主；看 RESULT 行与 kept 数
node scripts/deploy-agent-runtime.mjs
```

判读：

- `/livez` 只返回 `{status:'ok'}`，表示 Koa 路由可响应。`vendor/hermes-studio/packages/server/src/modules/studio/controllers/health.ts` 的 `livenessCheck`。
- `/health/ready` 返回 ready 只表示 HTTP shell、路由和静态资产已就绪；慢速 runtime、socket 和恢复工作仍可能在后台继续。`vendor/hermes-studio/packages/server/src/bootstrap/http.ts` 的 `registerReadinessRoute`。
- `/health` 返回 `status:'ok'`、`gateway:'running'` 不等于 agent bridge、模型、worker、Ycode 全部就绪，还要看 `agent_bridge` 子对象。`vendor/hermes-studio/packages/server/src/modules/studio/services/health.ts` 的 `snapshot()`。
- gateway basic `/health` 只表示 adapter 存活。`vendor/hermes-agent/gateway/platforms/api_server.py` 的 `_handle_health`。
- `runtime:doctor` 与 `release:check` 都是静态一致性检查，不能替代上述 HTTP 探针。`scripts/runtime/runtime-doctor.mjs:1-12`、`scripts/verify-release-manifest.mjs:206-230`。

Windows 用 `netstat -ano | findstr "8647 8649 8650 3030"` 替代 lsof；PowerShell 的 `Invoke-RestMethod <URL>` 替代 curl。判读不变。

### 13.2 业务只读但可能刷新时间或本地状态的探针

先通过安全渠道设置 `STUDIO_JWT`、`GATEWAY_KEY`、`MATRIX_ACCESS_TOKEN`，不要把值写进命令历史。以下均为【业务只读】，但 Studio 请求可能刷新登录时间，首次运行也可能初始化本地状态。

```bash
BASE=http://127.0.0.1:8647

# 无 JWT：401 表示 custom 路由已挂且受保护；404 优先查注入和重启。
curl --silent --output /dev/null --write-out '%{http_code}\n' \
  "$BASE/api/orchestrator/health"

# 有 JWT：只证明编排路由、策略版本和 DB 可读，available:true 不证明定时轮或模型健康。
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${STUDIO_JWT}" \
  "$BASE/api/orchestrator/health"

# Ycode：HTTP 200 也可能 online:false；online:true 只表示 WS open，不是 ACP 任务成功。
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${STUDIO_JWT}" \
  "$BASE/api/zcode-engine/health"

# gateway 详细健康：看 readiness、platforms、active_agents、pid，不只看 HTTP 200。
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${GATEWAY_KEY}" \
  http://127.0.0.1:8650/health/detailed

# Matrix 业务 token：验证 token 对应身份，不输出到培训记录。
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${MATRIX_ACCESS_TOKEN}" \
  "${MATRIX_HOMESERVER}/_matrix/client/v3/account/whoami"

# 摩擦候选发现（人触发形态）：零模型零写盘；available:false 是读模型降级，
# 不伪造空干净候选；分数只置顶不是质量结论。
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${STUDIO_JWT}" \
  "$BASE/api/harness/friction/discover?source=studio"

# 实时会话台账：每次请求现场读会话库并采样进程，不是缓存；某路源缺席写 available:false，
# 不填 0。limit 缺省 50、上限 100。
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${STUDIO_JWT}" \
  "$BASE/api/harness/live-sessions?limit=5"

# 域上下文就绪度：登记表缺席或不是合法 YAML 时 available:false 并列出问题，不造空域。
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${STUDIO_JWT}" \
  "$BASE/api/harness/domain-readiness"

# 能力供需的资产复用证据：单路源不可用写在 report.sources 里，不拿空报告掩盖。
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${STUDIO_JWT}" \
  "$BASE/api/harness/capabilitypool/asset-reuse"

# 运行证据核验的工具探针：只回答浏览器通道、微信开发者工具在不在，不启动任何东西。
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${STUDIO_JWT}" \
  "$BASE/api/hermes/runtime-verify/health"
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${STUDIO_JWT}" \
  "$BASE/api/hermes/runtime-verify/browser/health"
```

orchestrator `/health` 的 `available:true` 是固定响应，不能当 dispatcher 或评估器健康证明。`custom/server/orchestrator/controller.ts:42-48`。Ycode 健康端点 offline 时也返回 HTTP 200 + `ok:false`，online 的判定仅为 WS open。`custom/server/zcode/engine-controller.ts:144-153`、`custom/server/zcode/engine-bridge.ts:269-277`。gateway detailed 的内容见 `vendor/hermes-agent/gateway/platforms/api_server.py` 的 `_handle_health_detailed`。

几个较新的读面怎样判读：`/api/harness/live-sessions` 聚合 hermes 会话、zcode 会话、父子关系、看板阻塞、进程资源、观测信号六路源，`available:false` 表示那一路源缺席，不是没有会话（`custom/server/livesessions/controller.ts:7-13`、`custom/server/livesessions/collect.ts:1-3,207-276`）。`/api/harness/fde-maturity` 在 `FDE_SELF_ASSESSMENT` 未设时返回 404，是关闭不是故障（`custom/server/harness/harness-controller.ts:155-161,169`）。`/api/harness/domain-readiness` 读不到登记表时给 `available:false` 加问题清单（`custom/server/domain-readiness/domain-readiness.ts:309-315`）。

2026-12-18 至 12-22 合入的治理读模型（判官终审、知识事实层、判断权地图、需求自主完成率、团队上下文）也在同一族只读端点上，探针与判读见 13.5 节。

**【只读】worker 停滞信号，不做唤醒：**

```bash
hermes kanban sleeping-workers --idle-sec 1800
hermes kanban diagnostics
```

`sleeping-workers` 只列 running 卡中超过阈值没有真实工作信号的 assignee；空结果也不能单独证明 dispatcher 正常。`runtime/hermes_cli/kanban.py:785-809`、`runtime/hermes_cli/kanban_parser.py:304-307`。dispatcher 活性还要结合 gateway 日志、ready/running 变化和一次受控任务验证。

**【业务只读】Synapse 管理面验证，输出含账号信息，不纳入共享培训材料：**

```bash
curl --fail --silent --show-error \
  -H "Authorization: Bearer ${SYNAPSE_ADMIN_TOKEN}" \
  "${MATRIX_HOMESERVER}/_synapse/admin/v2/users?from=0&limit=1"
```

该端点验证管理员 token 能否读取用户列表；403 是权限不足，404/其他状态要按 Synapse 实际部署排查。实现使用同一路径族，见 `custom/server/matrix/admin-service.ts:88-106`。

### 13.3 这些不是只读健康检查

| 命令或端点 | 实际副作用 | 证据 |
|---|---|---|
| `POST /api/orchestrator/tick` | 推进看板游标，可能建评估会话、写 Decision/Digest 并投 Matrix | `custom/server/orchestrator/controller.ts:292-308`、`custom/server/orchestrator/kanban-bridge.ts:68-108` |
| `POST /api/zcode-engine/projection/watch` | 建立引擎连接和投影订阅，可能写 client id | `custom/server/zcode/engine-controller.ts:155-186`、`custom/server/zcode/engine-bridge.ts:90-111,157-200` |
| `POST /api/zcode-engine/mention` | 创建或合并真实 Ycode run | `custom/server/zcode/engine-controller.ts:200-223` |
| `POST /api/auth/login` | 校验密码、签发 JWT、更新登录状态 | `vendor/hermes-studio/packages/server/src/modules/studio/controllers/auth.ts` 的 `login` |
| `POST /api/harness/sim-launch/start` | 启动真实推演驱动进程；新一轮 start 清空 lastStopAudit | `custom/server/simcenter/sim-launch.ts:110-188` |
| `POST /api/harness/sim-launch/stop` | 终止本进程拉起的驱动；返回只读 audit（停止前后 ps 快照差集报残留子进程，采集失败 available:false 不判干净），终态写 /status 的 lastStopAudit。导演台页面看不到审计结果，要读 `/status` 里的 `lastStopAudit`；`available:false` 表示没采集到，不表示没有残留 | `custom/server/simcenter/sim-launch.ts:189-237`、`custom/server/simcenter/stop-audit.ts:7-39`、`custom/client/ia2/views/sim/DirectorPanel.vue:303-316,516-541` |
| `POST /api/hermes/outcomes/:id/service-links` 及其 `delivery-review`、`business-acceptance`、`cancellation` 三个子接口 | 建立跨团队服务链接、登记专业复核、业务接受与取消，都追加进结果的事件账并推进链接状态。需要登录身份与 `OUTCOME_WORKBENCH=1`。专业复核要主责任人与复核人两个签名，且不能是同一人（409 `not_independent_signer`）；任务没有交付证据不能签（409 `no_delivery_evidence`）；执行单元在评审期间变了要重建链接（422 `unit_changed`）。业务接受要求复核齐备且任务已到终态，否则 409；已接受的链接不能取消（409 `link_accepted`），取消理由至少 10 字；看板库读不到返回 503 `board_unavailable` | `custom/server/outcome/outcome-controller.ts:819-823,1812-1827,1834-1880,1996-2028,2038-2130,2163-2215,2246-2290` |
| `POST /api/harness/fde-maturity/assessments` | 追加一条 FDE 内部自评到人署名判断账，记提交人；按 `assessmentId` 去重，重复提交返回原记录。需要登录身份与 `FDE_SELF_ASSESSMENT=1` | `custom/server/harness/harness-controller.ts:153-161,200`、`custom/server/harness/fde-maturity-store.ts:106-113` |
| `POST /api/harness/friction/analyses` | 把所选会话的内容送给模型做摩擦分析，存档写 `${HERMES_WEB_UI_HOME}/friction/`。请求体只接受固定几个键，多传一个配置键就 400（`client_config_forbidden`）；没带 `confirmModelUse: true` 返回 400 `model_use_not_confirmed`；评审没过返回 422 `review_rejected`（已通过的候选知识可能已写入，错误体里带计数）。单次最多 3 个会话、60 轮 | `custom/server/friction/controller.ts:157-200`、`custom/server/friction/service.ts:228`、`custom/server/friction/config.ts:1-3` |
| `POST /api/ide/cua/session/:id/takeover`、`…/release`，`PUT /api/ide/cua/session/:id` | 接管与交还写控制态文件并追加接管审计；两者在处理函数里要求登录身份（单机部署设 `AISTUDIO_LOCAL_OPERATOR`），否则 401；控制态读不出时返回 409，不改任何文件。`PUT` 改这个会话的电脑操作开关：开启时拉起本会话的 broker 进程并把凭据写进开关文件，关闭时停掉它 | `custom/server/controllers/ide/native-routes.ts:134-139,144-151,506-530,588-615`、`custom/server/cua/control.ts:65-116` |
| `POST /api/hermes/runtime-verify/miniprogram`、`…/browser`、`…/service` | 真跑：拉起微信开发者工具、无头浏览器或调用方给的命令，在 `outDir` 写 `runtime-proof.json`（同名覆盖）与截图、日志。`service` 会按调用方给的命令起进程，权限与命令由调用方负责 | `custom/server/runtime-verify/runtime-verify.ts:160,215-240,242-265,271-295`、`custom/server/runtime-verify/service-smoke.ts:128`、`custom/server/runtime-verify/browser-walkthrough.ts:267` |
| `hermes kanban selfcheck` | 是写路径启动自检，不归入纯只读健康命令；只在培训板按变更流程执行 | `runtime/hermes_cli/kanban.py:812-818` |
| 组织保存、邀请、改密、停用 | 写 Git、Synapse 和账号状态 | `custom/server/governance/registry-admin.ts:51-61`、`custom/server/matrix/admin-service.ts:108-183` |
| `PUT /api/userenv/profiles/:name/env`、`POST …/env/rollback` | 档位环境变量整表写与按备份回滚，写前备份、审计只落键名。整表写可带 `expectedRevision`（`.env` 原始字节的 SHA-256）：表被别人改过返回 409 `stale_revision` 且不写文件；敏感值变更未带确认位返回 409；回滚前把现状另存备份，恢复的是指定 `.env.bak-*` 备份的字节。有实际写入时响应带 `restartHint: true`，要重启该档位网关才生效 | `custom/server/userenv/controller.ts:1-20`、`custom/server/userenv/env-store.ts:13-20` |
| `POST /api/constraints/extract` | 纠偏提取：从人工把关记录里带说明的裁决与需要人输入窗口内人写的评论提取候选约束卡（停用态，落约束卡库，同一说法按指纹只出一张）。仅超管；约束库读坏返回 500 `constraint_extract_failed`，细节只进日志 | `custom/server/constraints/constraint-controller.ts:8,88-100` |
| `POST /api/harness/context-share/compile`、`/conventions/install`、`/conventions/dismiss` | 团队上下文的知识编译写盘（Wiki 与手册；页面人工结论或冲突尾注保护不通过返回 409 `compile_page_rejected`，失败自动回滚）与协作约定候选卡的安装、弃用（后两步须超管）。需要登录身份 | `custom/server/contextshare/context-share-controller.ts` 的 `/compile`、`/conventions/*` |

### 13.4 运行证据怎样产出与核验

单测全绿不等于能跑起来。交付合同规定哪类交付物要哪种运行证据，这一节说三件事：证据由谁产出、核验认什么、怎样接进循环的自检。

**证据有四种，由三个真跑接口产出。**

| 证据种类 | 什么交付物要它 | 谁产出 |
|---|---|---|
| `devtools-proof` | 小程序、移动应用 | `POST /api/hermes/runtime-verify/miniprogram`：走微信开发者工具的自动化通道，编译、启动、出首帧。移动应用没有专属产出入口，记录要调用方自己提供 |
| `browser-walkthrough` | Web 前端 | `POST /api/hermes/runtime-verify/browser`：无头浏览器按步骤走一遍，截图，收集控制台错误与失败请求 |
| `service-smoke` | 后端服务 | `POST /api/hermes/runtime-verify/service`：按调用方给的命令起服务，查健康地址，留启动日志 |
| `idempotent-exec` | 类库与 SDK | 没有专属接口，靠调用方交来的幂等执行输出件 |

三个 POST 都把结果写进调用方指定的 `outDir`，记录文件固定叫 `runtime-proof.json`，同名覆盖；要留多份就换目录。`service` 会按调用方给的命令起进程，命令与权限由调用方负责。交付形态按改动文件的路径判定（例如有 `index.html` 或 `vite.config.*` 算 Web 前端），一类都不命中就不要求证据。`custom/server/delivery-contract/delivery-contract.ts:20-26,48-122`、`custom/server/runtime-verify/runtime-verify.ts:17-26,160`。

**核验只认四样都对的记录。** `POST /api/hermes/runtime-verify/evidence-check` 传入改动文件清单与证据目录，返回要哪些种类、在档哪些、缺哪些。它是 POST，但只读、不写文件。一条记录算在档，要同时满足四条：`kind` 在词表里、`launchOk` 为 `true`、`checkedAt` 能解析、没过期。默认有效期 168 小时；只扫证据目录一层下的 `.json`，不递归；同一种类有多条时取最新；坏 JSON、未知种类、过期记录都列进 `problems`，不静默跳过；目录不存在同样报问题。证据目录通常在工作区的 `docs/evidence/`。`custom/server/delivery-contract/evidence.ts:24,66-131,138-168`、`custom/server/runtime-verify/runtime-verify.ts:297-310`。

**循环能把它接进自检，但默认不接。** 在循环的 `verificationIntent.runtimeEvidence` 里写 `enforce: true`（可带 `evidenceDir`、`maxAgeHours`），执行后的验证器就会核验：改动文件取未暂存、已暂存、未跟踪三路，再加合并基线以来的已提交改动；工作区不存在、证据目录越出工作区或找不到基线时判“不可用”并升级给人，不静默放行。缺证据的阻塞码是 `runtime_evidence_missing`（动作返工），不可用是 `runtime_evidence_unavailable`（动作升级）。界面的新建循环向导目前不提供这一项，要用只能走接口。`custom/server/loop/engine/verifier.ts:130-133,220-262`。

### 13.5 治理读模型与判官终审怎样核对

2026-12-18 至 12-22 合入的一批只读读模型（吸收总账 L052 至 L058；设计正本 §4.6、§4.7、§4.8）挂在治理姿态页签与同一族端点上。全部只读或手动触发，不改派单、审批与阶梯的行为；核对用带 JWT 的 GET，判读口径如下。

| 能力 | 入口 | 核对与判读 | 故障形态 |
|---|---|---|---|
| 判断权地图 | `GET /api/harness/decision-rights` | 按执法门判定顺序汇成十二节只读地图，每节带 `order`、`available` 与行清单；行取自既有判定函数与配置，不另设判断权配置 | 某节的数据源缺席时该节 `available:false` 并写原因，不显示成空表 |
| 判断负载读数 | `GET /api/harness/approval-oversight?days=<1..90，缺省 7>` | 人审需求、按规则与按会话的集中度、风暴候选、积压时长、人工否决留理由覆盖率；浏览器两个网络名单都未配置时的放行条数汇总在 `unrestrictedBrowser`（大于 0 时界面提示） | 决策账日文件读不到时写进 `sources` 与 `limits`（「本次没有读数」或「条数可能偏少」），不把读不到当 0 |
| 需求自主完成率 | `GET /api/harness/requirement-autonomy?days=<1..90，缺省 30>` | 看板任务与发起会话两种口径并排（`byTask`/`bySession`），不合成一个数；人工介入只数可观测的四个信号；阶段阈值随读数返回（自主完成率严格超过 90% 判全托管、超过 70% 判半托管）；样本不足时比例为 null | 会话库读不到时 `problems` 写「读数偏乐观」——这是口径事实不是故障；三个来源的读取状态在 `sources`（ok/degraded/failed） |
| 代码知识事实层 | `GET /api/harness/knowledge-facts?scope=<目录>`，另有 `/expand`、`/address`、`/rules`、`/runtime`、`/calibration`、`/ai-health` 六个子端点 | 实时确定性扫描（缺省 `custom`）静态拓扑与功能开关映射，配专家骨架树与双轨核验（`verification` 的 verified/stale/unverifiable）；结果缓存 30 秒。`/rules` 给门禁、机制退役条件、回归轴、功能开关四类规则矩阵；`/ai-health` 五维加权对照 80 分基线 | `problems` 列扫描与骨架问题；`available:false` 表示扫描根不可用。不落盘快照，重启即重建 |
| 团队上下文共享 | `/api/harness/context-share/*`：池（`/pool`）、三层视图（`/layers`、`/layers/l2`）、过程投影（`/process-index`）、编译（`/compile`）、约定候选卡（`/conventions/*`）、冷启动盘点预演（`/onboarding/preview`，只读 dry-run） | 个人条目默认私有（对超管也不可见）；共享走 `POST /pool/:id/share`，共享前有密钥拒绝闸与 PII 掩码；编译 `profile` 只接受 project-wiki 或 team-playbook，人工结论页保护不通过返回 409 `compile_page_rejected` 并回滚 | 所有端点要登录身份，未登录 401 `authenticated_actor_required`；写面按路由政策表限超管或登录档 |
| 判官终审与分数波动 | 评测域配置：环境变量 `EVAL_JUDGE_ARBITER_MODEL`（默认不配置） | 配置后，初始裁判未决（平票、灰区、缺席）的断言只交终审判一次，报告断言留痕 `arbitration`（问了几条、判了几条）；终审与任一初始裁判同名时按未配置处理并标 `ignored: 'same_as_judge'`。同输入复测的分数波动（中位/P90/最大偏差）只做读数，不进判词与门禁 | 终审失败或灰区保持 unknown，不猜数 |

## 14. 讲师预演顺序

### 14.1 开课前只读检查

1. 记录 commit、整体版本、Node 版本和各进程 cwd；没有采集的项写“未采集”。版本与启动日志证据见 `package.json:2-6`、`scripts/serve-server.mjs:134-140`。
2. 按第 4 节核对 8647、8649、8650、3030 的实际绑定，区分回环与全网卡；Koa 缺省绑定证据见 `vendor/hermes-studio/packages/server/src/modules/studio/public/config.ts` 的 `getListenHost`。
3. 请求 `/health/ready`，再分别看 `/health` 的 `agent_bridge`、gateway `/health/detailed`、Ycode `online`，不用单一 ready 代替端到端健康。判读依据见 `vendor/hermes-studio/packages/server/src/bootstrap/http.ts` 的 `registerReadinessRoute`、`vendor/hermes-agent/gateway/platforms/api_server.py` 的 `_handle_health_detailed`、`custom/server/zcode/engine-controller.ts:144-153`。
4. 检查 `GOVERNANCE_REPO`、`OBS_SIM_ROOT`、`HERMES_HOME`、`HERMES_WEB_UI_HOME` 是否都属于培训环境；自动回落规则见 `scripts/serve-server.mjs:61-119`。
5. 检查 `HERMES_TOOL_ENFORCE`、strict、HumanGate 两键、`SIM_HARNESS_LAUNCH` 和 chat bridge 开关的实际值，不把配置文件存在当成进程已加载。依据见 `custom/server/toolpipeline/enforce-gate.ts:288-298,478-485,930-937`、`custom/server/approval-inbox/human-gate.ts:317-336`、`custom/server/simcenter/sim-launch.ts:47-59`、`custom/server/matrix/chat-bridge.ts:534-556`。
6. 运行 `runtime:doctor`、runtime dry-run、`release:check`，把 WARN、kept 和覆盖缺口分别记录。runtime dry-run 不带参数时只写检出内影子目录，这时不出现 kept；要看宿主上哪些文件与模板不同，用 3.2 节带 `RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1` 的只读形式。命令语义见 `scripts/runtime/runtime-doctor.mjs:1-12`、`scripts/deploy-agent-runtime.mjs:1-18`、`scripts/verify-release-manifest.mjs:1-8`。
7. 只记录状态码、布尔值、路径和非敏感计数，不记录 token、密码或完整用户清单；身份与审计纪律见 `custom/server/AGENTS.md:18-19`。

这些检查对应第 13 节证据，不发起业务写入。预演记录模板：

```text
检查时间：
commit / 版本：
进程与 cwd：
已验证项：
失败项及原始错误：
未验证项：
开课前必须处置：
负责人和复核人：
```

### 14.2 受控写操作预演

以下全部为【写】或【外部写】，只在隔离培训对象上执行：

1. 初始化或重置培训管理员，使用培训账号完整登录一次。
2. 创建一张只读检查型任务卡，不携带生产命令、密钥或真实仓库写权限。
3. 让 dispatcher 认领该卡，观察 `ready → running → 实际终态`，不要手工改成 running 或 done。
4. 在培训 Matrix 房间发一条测试消息，核对 chat bridge 的 `observed` 与 worker 真实回执不是同一事实。
5. 发起一次低风险 Ycode/ACP 任务，记录 `engine_bin_source`、`engine_bin`、工作区和真实回执；provider 写 zcode 不足以证明用了 Ycode 分叉。`runtime/hermes-skills/coding-delegate/scripts/zcode-acp-delegate.py:318-319,331-333,362`。
6. 预演结束后按培训约定归档测试卡和测试消息，保留必要证据，不批量清空数据库。

任何一步缺依赖，就把该实操标为未验证，不用截图、静态页面或口头说明冒充完成。培训的环境依赖与完成判据见《培训和使用手册》第 18 章各实操小节（`docs/manuals/aistudio-training-and-user-guide.md` 的 §18.1 至 §18.6）。

## 15. 六类故障分类与处置

统一先分六类，机械初筛顺序为 `ENV > TIMEOUT > PRODUCT > SCRIPT > FLOW > UNKNOWN`。同一错误第二次出现时必须改变处置动作，不能只会“再跑一次”。分类正本见 `skills/swarm-yuan/references/failure-taxonomy.md:5-24,36-40`。

| 类别 | 本运维场景的例子 | 处置与回流 | 证据 |
|---|---|---|---|
| `ENV` | 端口占用、未注入、依赖缺、`ECONNREFUSED`、API_SERVER_KEY 缺失、培训仓路径错 | 先修环境并重试一次。回流启动配方、配置和依赖，不急着改产品或断言 | `skills/swarm-yuan/references/failure-taxonomy.md:15` |
| `TIMEOUT` | gateway 评估超时、WS 握手超时、安装等待耗尽 | 一次性调整预算或标跳过，不死磕。orchestrator 评估不能自动重发，因为无幂等键 | `skills/swarm-yuan/references/failure-taxonomy.md:16`、`custom/server/orchestrator/evaluator.ts:159-164` |
| `PRODUCT` | 环境正常后仍稳定 5xx、同一状态错误可重复 | 重试确认稳定复现后登记 defect，保留请求、响应和版本，不修改测试迁就 | `skills/swarm-yuan/references/failure-taxonomy.md:17,22-24` |
| `SCRIPT` | 运维脚本语法、import、类型、路径引用错误 | 修一次后只跑目标验证，不全量盲目重跑；回流脚本本身 | `skills/swarm-yuan/references/failure-taxonomy.md:18` |
| `FLOW` | 前置账号、房间、任务依赖或预演断言设计错误 | 重推 Given/When/Then 与前置条件，不现场改断言。ready 不进入 running 时先查认领条件，不手改状态 | `skills/swarm-yuan/references/failure-taxonomy.md:19` |
| `UNKNOWN` | 证据不足，无法区分模型、gateway、worker、数据或脚本 | 补采集后由 AI 或人复核，记录残留疑点，不强行写 PRODUCT | `skills/swarm-yuan/references/failure-taxonomy.md:20-24` |

`FLAKY` 不占六类中的额外一席，也不能凭一次“偶发”定性；同一命令跨次结果不同才有判据，确认后走隔离和豁免登记。`skills/swarm-yuan/references/failure-taxonomy.md:22-24`。

## 16. 集群的自动动作与不可手改的文件

本章回答四个问题：集群会定时替管理员做哪些动作，哪些文件不可手改，升级和备份的正规入口在哪里，删定时任务之前要先留什么。结论都取自仓内的登记文件和脚本正文；仓内只有转发脚本、正文不在仓里的，当场写明。

先分清两件事。`team/profiles/orchestrator/cron/jobs.json` 是本仓登记的定时任务定义，共 14 项，12 项启用，2 项停用（`微信补投队列tick` 自 2026 年 9 月 21 日、`ccswitch-param-apply` 自 2026 年 10 月 20 日）。它是脱敏后的快照：路径里的用户名已换成 `/Users/YOURNAME`，最近运行时间、连续失败次数这类字段停在 2026 年 10 月 28 日。某台机器上是否真的在跑、跑到哪一步，要按 16.1 末尾的只读命令现场看。回收 git worktree（git 的工作树副本）的自动动作不在这份登记里，见 16.4。

**本章依据的文件**如下。调度入口（orchestrator）的操作类参考在 `team/profiles/orchestrator/references/` 下，它们是从调度入口规则文件里拆出来的小节，文件里的节号（如 0.5.2、3.6）沿用原文件的编号，不是本文的节号。

| 文件 | 讲什么 |
|---|---|
| `team/profiles/orchestrator/references/design-doc/hermes-complete-design-doc.md` | 集群设计正本：组织、调度、技能手册库治理、看门狗、备份与升级的设计依据。它里面的规模数字以它自己给出的安装树复核命令为准 |
| `team/profiles/orchestrator/SOUL.md` | 调度入口的守则：三级路由阈值、定级标记、打回标记、跨板编排 |
| `team/profiles/orchestrator/orchestrator_rules.md` | 调度入口的规则文件。路由阈值以 `SOUL.md` 为准；它的看板路由表仍列着三个已并入顶层调度入口的领域网关（pay、aiteam、data 各自的 orchestrator），读到时以 `SOUL.md` 和 `team/README_zh.md` 的名册为准 |
| `team/profiles/orchestrator/references/matrix-conventions.md` | 在消息平台（Matrix）里怎样发任务请求 |
| `team/profiles/orchestrator/references/notification-format.md` | 任务状态变更时怎样通知、哪些情况自动订阅 |
| `team/profiles/orchestrator/references/board-keywords.md` | 安全类关键词命中哪块看板 |
| `team/profiles/orchestrator/references/topic-tags.md` | 话题标签的定义与用法 |
| `team/profiles/orchestrator/references/routing-examples.md` | 路由判定示例 |
| `team/profiles/orchestrator/references/workspace-packaging.md` | 父任务完成时怎样把工作目录打包给子任务 |
| `team/profiles/orchestrator/references/implementation-examples.md` | 建任务等操作的实现示例 |
| `team/profiles/orchestrator/cron/jobs.json`、`team/profiles/ops-devops/cron/jobs.json` | 定时任务登记，见 16.1 与 16.3 |

16.1 起所说的看门狗，指定时巡检、发现异常后按预定规则自动处置的脚本。

### 16.1 看门狗会自动做什么

| 动作或文件 | 它做什么 | 本仓载体 | 人要注意什么 |
|---|---|---|---|
| 卡片的卡死巡检与收回重派（登记名 `kanban卡死巡检推进`） | 每 30 分钟触发一次。登记项指向的仓内脚本只有两行，作用是转发给仓外的同名脚本。它扫哪些卡、按什么阈值判卡死、怎样收回重派，都写在仓外那份脚本里，本文未在仓内核实。 | `team/profiles/orchestrator/cron/jobs.json`、`team/profiles/orchestrator/scripts/kanban_stuck_watchdog.sh` | 仓外脚本不在时，这个任务以退出码 127 失败，登记里留有这样一次失败记录。当前有没有卡停住，用第 13.2 节的 `hermes kanban sleeping-workers` 看。 |
| 被暂停的定时任务自动恢复（登记名 `cron暂停巡检自愈`） | 每天 08:00、14:00、20:00 运行，用 `hermes cron list --all` 取任务状态。白名单只有一项，即夜间Loop存活看门狗；它被暂停时，脚本自动执行 `hermes cron resume` 并输出告警，取不到状态时也输出告警。另有一份已退役任务编号的黑名单，编号一旦重新处于启用状态，脚本只告警，不自动删。 | `team/profiles/orchestrator/scripts/cron_paused_watchdog.sh` | 想长期停掉白名单里的任务，要同时把它从脚本的白名单里去掉，否则最迟到下一次巡检就被恢复。一切正常时脚本不输出，也就不投递消息。 |
| 并发档位的自动改写（登记名 `evo并发熔断看门狗`） | 每 5 分钟运行，只读代理服务的请求日志，把并发分成 L0、L1、L2 三档。近 15 分钟 BigModel 的 429（HTTP 状态码，请求被限速）达到 10 次、503（HTTP 状态码，服务不可用）达到 3 次或已有供应商熔断，判为 L2；429 达到 3 次、出现 503 或有供应商连续失败达到 2 次，判为 L1；其余为 L0。写进主配置的三档上限：L0 是 8 和 5，L1 是 6 和 2，L2 是 2 和 1，前一个数是总并发，后一个数是单个 profile（一个智能体角色的配置目录）的并发。 | `team/profiles/orchestrator/scripts/evo_concurrency_watchdog.py` | 处在 L1 或 L2 时有人把并发数改回去，下一次巡检会改回低档；L0 时脚本不写配置。档位变化不发邮件，只留在定时任务的执行记录里。 |

三类都是启用状态。三行的核实深度不同：并发看门狗和暂停巡检的脚本正文都在仓里，表中数字取自脚本常量；卡死巡检在仓里只有转发脚本。并发看门狗还要知道三点。降到低档立即执行，从 L2 回到 L1 也立即执行，只有回到 L0 才要求近 5 分钟零错误且不少于 5 条真实请求，上一次回升失败后还要等退避时间，退避时长按 10、20、40 分钟递增，40 分钟封顶。降档那一刻，脚本读出配置里的当前值记作基线，回升时写回的是这个基线。文件头、L0 常量与配置模板里的 L0 都是 8 和 5；常量只在配置读不到时兜底，正常运行时脚本在降档那一刻从配置里读出当前值记作基线，回升时写回这个基线。

还有一类看门狗不在定时任务里，在网关进程内，叫循环看门狗：每 30 秒探测一次网关的事件循环，连续 3 次没回应就取证并退出，由监管进程重启。机器 1 分钟负载不低于 CPU 核数的 2 倍时判为高负载：这时延后处置并把连续计数清零，同一段连续失联里最多延后 10 次，有一次正常回应就恢复额度；日志里会出现“deferring watchdog kill N/10”。这样设计是因为重启进同一台过载的机器只会反复重启。两个值在 `config.yaml` 的 `gateway` 段：`loop_watchdog_hostile_load_factor`（倍数，默认 2.0，填 0 关闭）与 `loop_watchdog_hostile_load_deferrals`（默认 10）。`runtime/gateway/shutdown_watchdog.py:41-57,166-186`、`patches/826-agent-loop-watchdog-hostile-load.patch:25-26`，阈值登记在设计总账 §A。

| 登记名 | 周期 | 用途（核实到的一层） | 本仓载体 |
|---|---|---|---|
| `邮箱检查 (bot-mail@example.com)` | 每 30 分钟 | 用邮件命令行工具取未读邮件，有未读才输出摘要，没有就不输出。 | `team/profiles/orchestrator/scripts/check-email.sh` |
| `ccswitch-bgm-watchdog` | 每分钟 | 只在周一到周五 14:00 到 18:00 之间动作：近 5 分钟官方通道的请求达到 2 次，就调用切换脚本把它移出故障转移队列。切换脚本动手前先备份代理数据库。 | `team/profiles/orchestrator/scripts/ccswitch-bgm-watchdog.sh` |
| `worldmonitor-sentinel` | 每小时第 7 分和第 37 分 | 检查一份技能文件在不在。不在就从归档目录拷回并输出告警；拷贝失败也输出告警。 | `team/profiles/orchestrator/scripts/worldmonitor_sentinel.sh` |
| `meta-watchdog: watchdog健康交叉互检` | 每 360 分钟 | 仓内脚本是转发，正文不在仓里。从登记名看，用途是给其他看门狗做交叉检查。 | `team/profiles/orchestrator/scripts/meta_watchdog.sh` |
| `session-wire-drift-watchdog` | 每 60 分钟 | 扫描各 profile 会话库里未结束会话钉住的接口模式，与 profile 配置比对。登记项只写了脚本名；不带参数时只报告，发现不一致以退出码 1 结束。带 `--fix` 才改写，改写前把原记录备份成 JSON。 | `team/profiles/orchestrator/scripts/session_wire_watchdog.py` |
| `capability-gap 看门狗（RSI S2）` | 每 60 分钟 | 仓内脚本是薄包装，正文不在仓里。登记里的一次失败输出显示，它会用看板命令在 platform 板建能力缺口修复卡。 | `team/profiles/orchestrator/scripts/run-capability-gap-watchdog.sh` |
| `夜间Loop存活看门狗` | 每天 06:30 | 仓内脚本是转发。文件头注写明用途：夜间 Loop 的完成标记缺失时告警。 | `team/profiles/orchestrator/scripts/loop_liveness_watchdog.sh` |
| `skill-mining-weekly` | 2 月 29 日 03:07，只有闰年才有 | 智能体任务（要启动模型执行提示词）：从最近完成的看板任务里归纳反复出现的操作模式，评审技能提案。登记备注说排程已改为不触发、由统一夜间 Loop 驱动；但表达式在闰年仍会触发，登记里的下次运行时间是 2028 年 2 月 29 日（修正办法见本节末尾）。 | `team/profiles/orchestrator/cron/jobs.json` 登记项 |
| `ttvv-monthly-report` | 2 月 29 日 03:09，只有闰年才有 | 智能体任务：运行任务用时统计脚本并分析趋势。同样由统一夜间 Loop 驱动，同样在闰年被触发（修正办法见本节末尾）。 | `team/profiles/orchestrator/cron/jobs.json` 登记项 |

这张表是其余 9 项启用中的登记项。登记文件是 2026 年 10 月 28 日的脱敏快照，其中的运行状态字段不代表目标机器的现状，例如快照里 `worldmonitor-sentinel` 的连续失败次数是 187。要看某台机器的真实状态，用下面的只读办法，`HERMES_HOME` 指 Hermes 的运行根目录。第一条列出指定 profile 的定时任务：每个任务带一枚状态标记（active、paused、completed 或 disabled），并列出最近一次运行的时间、结果和连续失败次数；该 profile 没有调度器在服务时，命令会给出提示。第二条让并发看门狗只打印读到的信号和档位，不写任何文件。

```bash
HERMES_HOME=<profile 目录> hermes cron list --all
EVO_CONC_DRYRUN=1 python3 <profile 目录>/scripts/evo_concurrency_watchdog.py
```
`cron list` 不带 `--all` 时只列启用和暂停的任务。它读取时会重新设置 cron 目录的权限，还可能新建输出目录，所以按第 13.2 节的「业务只读」对待，不算第 13.1 节的严格零写入探针。`HERMES_HOME` 要显式指向目标 profile，否则命令只看主 profile 的任务，会把「状态未知」当成故障。

两个由统一夜间 Loop 驱动的任务要改排程。它们的备注写「永不触发」，存下来的表达式却是 2 月 29 日，闰年会被调度器多触发一次（下次是 2028 年 2 月 29 日 03:07 与 03:09，与夜间循环当周的驱动重复）。改法是把排程换成很长的间隔，例如 100 年，在目标机器上执行：

```bash
HERMES_HOME=<profile 目录> hermes cron update skill-mining-weekly --schedule 36500d
HERMES_HOME=<profile 目录> hermes cron update ttvv-monthly-report --schedule 36500d
```

改完用 `hermes cron list --all` 确认这两个任务的下次运行时间落在 2126 年。两点注意。不要用「暂停」来做到不触发：`hermes cron run` 会把任务重新置为启用并恢复原排程，而夜间循环正是用它驱动这两个任务的。也不要用不存在的日期（例如 2 月 31 日）当表达式：校验能过，但调度器计算下次运行时间时报错。仓内的 `jobs.json` 是快照，改它修不到目标机器。

### 16.2 哪些文件由脚本生成、改了会被覆盖

判断一个文件能不能手改，先看谁在写它。下表里的文件都有脚本或调度器在写，手改的内容会在下一次写入时丢失，属于不可手改的文件。要改其中的值，改它的来源。

| 文件或目录 | 由谁按哪份输入生成 | 什么时候会被覆盖 | 人要注意什么 |
|---|---|---|---|
| 各 profile 的 `.env` | `team/shared/generate-configs.py`。输入是 `team/shared/profiles.yaml` 里各 profile 的 `env_extra`，加上共享变量文件 `.env.common`。 | 该脚本不带 `--dry-run` 或 `--diff` 运行时，整体重写。 | 生成的 `.env` 文件头写明不要手工编辑。`.env.common` 不在仓里，仓内只有只列变量名的 `.env.common.example`。 |
| 各 profile 的 `config.yaml` | 同一脚本。输入是 `profiles.yaml` 的 `shared_config` 段和各 profile 自己的段。 | 同上一行。另有两条路也会重新生成：`team/shared/skill-fence.py` 以 `apply --with-configs` 运行时，会重建主模型供应商与 `profiles.yaml` 不一致的 profile；`hermes update` 之后由 git 的 post-merge 钩子（合并完成后自动执行的脚本）调起，钩子文件在宿主上，仓内只有脚本注释为证。 | 生成时只保留原文件里保留名单（生成器的 `PRESERVE_KEYS`）内的自动管理段，其余键全部重写。不在保留名单里的手改字段会丢。 |
| 各 profile 的 `skills/` 挂载目录 | `team/shared/skill-fence.py`。输入是 `profiles.yaml` 的 `skills_enabled`（允许的类目）和 `skills_pinned`（单独点名的技能）。 | `skill-fence.py apply` 运行时，以及上面说的 post-merge 钩子。 | 声明之外的条目，符号链接被删，真实目录被移进 `skills-archive/<profile>/`，不删除，并记入 `MANIFEST.md`。声明了却缺失的条目被补成指向共享层的链接。没有声明 `skills_enabled` 的 profile 不受管理。 |
| 主配置 `config.yaml` 里的 `max_in_progress` 和 `max_in_progress_per_profile` 两行 | `evo_concurrency_watchdog.py`（见 16.1）。 | 并发档位不是 L0 时，每 5 分钟检查一次。 | 只替换这两个数字，保留注释。L0 时不写。改这两个数之前先确认档位，否则会被改回。自上游 v0.23.6 起网关内嵌派单器每拍重读这两个值，不用重启网关（见本节末）。 |
| `cron/jobs.json` 的运行态字段（`next_run_at`、`last_run_at`、`last_status`、`failure_streak` 等），以及 `cron/output/`、锁文件、临时文件 | 调度器。 | 每次调度。 | 任务定义可以改，运行态字段不要改：`next_run_at` 由调度器在发现它与表达式不符时自行重算。改任务定义的做法见 16.5。 |

第二行最容易出事。手改的值当时生效，下一次生成被写回旧值，文件语法仍然合法，启动也不报错。识别办法是看修改时间：多个 profile 的 `config.yaml` 和 `profiles.yaml` 的修改时间落在同一秒，说明生成脚本刚跑过。所以修任何要在全部 profile 生效的字段，改 `profiles.yaml` 这个来源。想先看会改成什么，用 `generate-configs.py --diff`，或者不带参数运行 `skill-fence.py`，两者都只预览、不写文件。

主动建议定时任务的开关 `cron.proactive` 属于第二行说的「来源在脚本里」的字段。上游 v1.1.0 起这个键未设即开（智能体听到行程、截止日、要盯的价格会主动建议定时任务，批准后才保存）。2026-12-25 起生成器给每个 profile 都写出 `cron.proactive: 'off'`，所以要给某个 profile 打开，不要手改 `config.yaml`，在 `profiles.yaml` 该 profile 下声明 `cron: {proactive: 'on'}`。两处守门分别在 `team/tests/test_generate_configs_guards.py`（生成器的产物）与 `team/tests/test_cron_proactive_off.py`（包里现成的配置文件），规格 `docs/superpowers/specs/2026-12-25-team-cron-proactive-off.md`。

并发配置还有两处要留意。第一，仓内 orchestrator 的 `config.yaml` 模板里也有这两个键，值是 8 和 5；派单器实际读主配置还是 profile 自己的配置，取决于网关以哪个运行根目录启动，本文未核实。第二，上游 v0.23.6 起（本仓现行基线），网关内嵌派单器每拍重读 `max_spawn`、`max_in_progress`、`max_in_progress_per_profile` 三个并发上限：配置文件改了，下一拍生效（60 秒一拍），不用重启；派单器的其余配置仍是启动时读取一次。重读到的值不可信（文件读不出、为空、不是数字）时保持当前值并告警一次。`runtime/gateway/kanban_watchers_dispatcher.py:207-233`、`vendor/hermes-agent/gateway/kanban_watchers.py` 的 `_kanban_dispatcher_watcher`（每拍调用 `refresh_caps`）。要确认运行中的网关已经按新值派单，看网关日志里那行 `applies without a restart`。Studio 一侧由 `npm run inject` 生成的文件见第 3.2 节，这里不重复。

### 16.3 升级必须走安全脚本

结论：升级 Hermes Agent 走安全更新，不要直接运行 `hermes update`。安全更新有两层，都在仓内可核实。

**第一层：手动升级的事务包装脚本，正本在仓里。** `team/skills/devops/hermes-gateway-operations/scripts/host-safe-update.sh`（1200 余行，契约测试 `team/tests/test_host_safe_update.py` 在临时目录搭假宿主跑完整流程）把一次 `hermes update` 关进可回滚的事务：停看门狗 → 取树写锁 → 把安装树还原成发行版纯净态 → `hermes update --yes --no-gateway-restart` → 重放认证管线 → 验证 → 等进行中的回合归零后用官方命令重启网关 → 放锁、装回看门狗、写回执。入口默认是预演（只读预检并打印阶段清单；预检拒绝退出码 2、零写操作），带 `--apply` 才动宿主，演练用 `--apply --skip-update`（不跑更新器，只走还原、管线、验证、重启）。常见预检拒绝与处置：树不是认证镜像（先 `python3 ~/.hermes/patches/overlay.py repair`，确认 verify 为 PASS）；树上有不属于认证镜像的未跟踪文件（确认它们不会被新版覆盖后加 `--allow-untracked`，文件逐个记入回执）；仓内基线与宿主版本不一致（先做仓内换血，让 `vendor/hermes-agent` 基线等于目标版本）。退出码：0 成功；1 用法错误；2 预检拒绝；3 执行失败（已回滚，或失败发生在改动之前）；4 树已更新并认证但有一项要人工跟进（网关未重启或没确认，按回执提示处理）。每次运行的日志与回执在 `~/.hermes/logs/safe-update/<时间戳>/`（`run.log`、`update.log`、`pipeline.log`、`restart.log`、`receipt.json`）。路径与各段等待上限可用环境变量替换（`HSU_HOME`、`HSU_MIN_FREE_GB` 等）；检出树所在盘可用空间少于 10 GB 时预检拒绝。分步说明与重启核验见 `team/skills/devops/hermes-gateway-operations/SKILL.md` 的「安全更新（上游发版后）」一节。本脚本尚未在真实宿主上实跑过，首次实跑按「预演 → 演练 → 带更新」的顺序（`RELEASE-NOTES.md` 的 v1.0.27 节「hermes 安全更新包装脚本」）。

**第二层：ops-devops 档位的周检定时任务。** 登记名 `hermes-update-safe-verify`，每周三 03:00 以纯脚本方式运行（`no_agent`，不启动模型），输出投递到微信。仓内只有 6 行转发器 `team/profiles/ops-devops/scripts/hermes-update-safe.sh`，它把调用转给宿主上的 `~/.hermes/bin/hermes-update-safe.sh`；那份宿主正本的检查清单不在仓里。登记里保存的一次失败输出显示：脚本先执行更新，再打印一份「校验汇总」，把问题分成「需人工处理项」和「已知告警（基线内，无新增）」两类；校验不过时以退出码 1 结束，并声明自己「仅告警不自动修复」。那次被列为需人工处理的是三项：微信适配器文件不存在、微信适配器补丁的标记缺失、看板写护栏的注册代码被更新冲掉。升级后要读该登记项的最近一次输出，出现「需人工处理项」就逐条处理，不要把任务跑完当成升级成功。

直接运行 `hermes update` 的风险，仓内的技能文件里有记录。

- 它实际是在 Agent 安装目录里执行 `git pull`，官方没有更新后钩子，补丁重放和技能目录整理要靠自建的 git 钩子（`team/skills/devops/update-time-inventory-self-healing/SKILL.md`）。
- 本地打在源码上的改动会被冲掉。看板写护栏的注册代码丢失后，所有新连接的写入都会失败，技能文件记录这个问题已三次复发（`team/skills/devops/hermes-fleet-ops-lessons/SKILL.md`）。
- 更新后的同步可能把技能目录换成空壳，只能靠对比技能数量发现（`team/skills/devops/update-skill-library-repair/SKILL.md`）。
- 无人值守时，更新可能停在「是否恢复本地改动」的交互提示上一直挂着；更新进行中手工补的源码会被反复重置（同 `hermes-fleet-ops-lessons`）。
- 2026-11-29 实测到同一种卡法：安装目录带本地提交时，`hermes update` 认定「本检出更新」而不升级，却会先把带补丁的已跟踪文件自动暂存，再停在“Restore local changes now? [Y/n]”等人按键；停在提问期间，安装目录处于补丁被剥掉的状态。动手前先看安装目录里有没有 `.hermes-update-in-progress` 与 `.git/hermes-update.lock` 两个标记（`docs/superpowers/specs/2026-11-29-host-closeout-v0235.md`、`vendor/hermes-agent/hermes_cli/update_lock.py` 的 `MARKER_NAME` 与 `CHECKOUT_LOCK_NAME`）。
- 更新收尾阶段会给每个档位再建一代环境。2026-11-28 的一次收尾建了 107 代：一代的目录体积约 515 MB、真实占用约 270 MB，盘紧时会把盘写满。旧代由 `hermes pm gc` 按规则回收——不是登记选中的那一代、带租约标记且已满 24 小时、没有进程持有租约，全部满足才收；回收前不要手工删目录（`vendor/hermes-agent/hermes_cli/runtime_state.py` 的 `collect_generations`，同上规格）。

补丁成批重放的入口是宿主上的登记脚本 `~/.hermes/patches/apply-source-patches.sh`（宿主所有，正本不在仓里）：登记表按顺序列补丁文件，每个补丁先查是否已在，不在才应用，冲突时写日志留给人工，日志在 `~/.hermes/logs/apply-source-patches.log`。仓内 `team/patches/apply-source-patches.sh` 是脱敏副本，只带 7 份；宿主登记表 2026-12-03 实读是 41 份（含 `~/.hermes/patches/rederived-20261203/` 目录下的 6 份重导补丁和仓内覆盖层导出的那 1 份）。以宿主登记表为准，不要拿仓内副本的条数当宿主现状。升级后要读该登记项的最近一次输出，出现「需人工处理项」或 `CONFLICT` 就逐条处理，不要把任务跑完当成升级成功。本地源码补丁的留档位置见 16.4。

**手工升级宿主的历史做法。** 现在的推荐入口是上面的 `host-safe-update.sh`——它把下面的停看门狗、还原纯净态、补丁重放、验证、重启各步关进一个事务。下面保留 2026-12-03 把 hermes-agent 从 v0.23.5 升到 v0.23.6 那一轮照做过的顺序作参照，出处是 `docs/superpowers/specs/2026-12-03-host-upgrade-v0236.md`；再做时按当时情况核对，不要照抄版本号。

1. 动手前先看两个标记：安装目录里有 `.hermes-update-in-progress` 或 `.git/hermes-update.lock`，说明更新或它的收尾流程正在跑，停手让位。收尾流程持有检出权期间，不要并行写同一棵树。
2. 先备份：用临时索引把宿主工作区写成一个提交，挂到 `backup/pre-<版本>-tree-<日期>` 分支；本地提交另挂 `backup/pre-<版本>-local-commits-<日期>` 分支。不动工作区和真实索引。
3. 审计宿主独有改动：逐件行级核对它是否已被仓内补丁面或覆盖层覆盖。全部有落点才直接切版本。
4. 补丁先预演：在纯净新标签的隔离树上按登记表顺序累积应用。失败的补丁按情况退役或重导；重导的放 `~/.hermes/patches/rederived-<日期>/`，登记表改指新路径，原件保留。
5. 把检出树切到新标签（`git checkout --detach <标签对应的提交>`），未跟踪文件保留。
6. 实机重放。旧的未跟踪副本会让补丁里“新建文件”的那一段报 already exists；只清掉补丁要新建的那几个旧副本，不跑 `git clean -f`，它会连真内容一起冲掉。
7. 跑登记脚本到零 `CONFLICT`（它会顺带重建 TUI 的 dist、跑依赖检查、落认证戳）。
8. 送仓内覆盖层：先 `node scripts/deploy-agent-runtime.mjs --export-host-patch --write` 导出覆盖补丁，再跑一次登记脚本（做法见 3.2 节）。12-03 那一轮的第 6 步是带 `--force` 直写宿主，当晚随后改成了导出；以后按导出走，直写留下的文件会被宿主的补丁完整性看门狗当外来内容回收。
9. 服务快照与重启由更新收尾流程完成。它可能把更新前的自动暂存弹回来，污染已打过补丁的文件。甄别办法是反向审计：对每份补丁跑 `git apply --reverse --check`，过不了的那份就是被合并态污染的，还原纯净后重贴。
10. 不要为每个档位逐个建环境，原因见上面的写满盘一段。

覆盖层的日常更新（不升版本）只走第 8 步；新代码什么时候对运行中的网关生效，见 3.2 节。

### 16.4 备份与恢复的入口

仓内能核实的备份和留档入口有四处，即下表第 1、4、5、7 行；恢复命令只有一个，即第 3 行。下表逐项说明各备份什么、放在哪里、怎样恢复；恢复步骤不在仓内的，直接写明。

| 入口 | 备份什么，放在哪里 | 怎样恢复 | 人要注意什么 |
|---|---|---|---|
| `team/profiles/platform-skill-miner/scripts/skill-full-backup.sh` | 只备份 orchestrator 一个 profile 的 `skills/` 目录。打包时取符号链接指向的真实内容，排除 `.curator_backups`。产物是 `orch-skills-<UTC时间>.tar.gz` 和一份带 SHA256 的清单文件，放在外置盘 `/Volumes/nvme2230/hermes-backups/skills/`，保留最近 14 份。 | 恢复步骤不在本仓脚本里。 | 外置盘没挂载时，它只写一行 SKIP 日志并以退出码 0 结束，所以退出码 0 不等于备份成功，要看 `logs/skill-backup.log`。触发方式本文未在仓内核实。 |
| 季度恢复演练：登记名 `季度DR恢复演练(dr-drill-quarterly)`，脚本 `team/profiles/ops-devops/scripts/dr_drill_cron.sh` | 不产备份，只验证能不能恢复。每年 1、4、7、10 月的 1 日 04:17 运行演练器，时限 900 秒；三类场景全过时不输出，否则输出摘要并以非 0 退出码结束。 | 不适用。 | 演练器正本 `run_dr_drill.sh` 在仓外。演练失败说明备份不可恢复，比备份任务失败更紧急。 |
| `team/shared/skill-lifecycle.py restore <技能名>` | 对应的留档动作是 `skill-fence.py` 和 `skill-lifecycle.py apply`，它们把技能移进 `skills-archive/`。 | 这是仓内唯一能核实的恢复命令：把归档里的技能目录移回原位，目标位置已有同名目录时拒绝执行。 | 移回之后要重跑 `generate-configs.py` 和 `skill-fence.py apply`，脚本结束时会打印这句提示。 |
| 本地源码补丁的留档：`team/profiles/_shared/decisions/` | 存放打在 Agent 源码上的本地补丁备份，例如看板写护栏注册代码（`kanban-udf-restore-20261009.patch`）、微信适配器噪声过滤（`weixin-adapter-noisefilter.patch`）。 | 重新应用补丁，做法见 `team/skills/devops/hermes-fleet-ops-lessons/SKILL.md` 第一节。 | 该技能文件提醒，旧恢复脚本的锚点会随代码演进失配，失配时要按当时的代码结构手工处理。16.3 的重放脚本只处理补丁目录里固定名单上的补丁，不含这里的留档。微信噪声过滤自 2026-12-03 起改为外置插件，旧补丁留档不再能恢复它，见本节末。 |
| `team/profiles/orchestrator/scripts/worktree-daily-reclaim.sh` 的回收留档 | 回收 worktree 之前，把未合并的提交转存成 `archive/<任务号>` 分支，把主仓没有或内容不同的未追踪文件拷到外置盘目录，保留 30 天后删除。 | 恢复步骤不在本仓脚本里。 | 它不在 `jobs.json` 里；技能文件记载它已并入统一夜间 Loop 的回收步，入口是 launchd（macOS 系统定时服务）。 |
| `team/profiles/_shared/skill-provisioning.json` | 它不备份数据，内容是每个角色应挂载哪些技能的清单，顶层字段是 `roles`，每项含 `match`、`skills`、`note`。 | 不适用。 | 不要把它当恢复来源。 |
| 改动前的就地备份 | 并发看门狗每天第一次写配置前留 `config.yaml.bak-evo-<月日>`；`session_wire_watchdog.py --fix` 改写前把每条原记录存成 JSON；改 `jobs.json` 的约定是先留 `.bak-<月日>`。 | 从对应的 `.bak` 文件或 JSON 取回。 | 这些备份都在原文件所在的目录树下。 |

仓内没有覆盖整个集群的恢复脚本。参照文档第 4.7 节还写了 SOUL 资产的版本化、上下文工件的基线快照与回滚、向远端仓库自动推送几项，它们的脚本都不在本仓，本文未核实，不在这里写恢复步骤。Studio 自身数据的落点和备份注意事项见第 7 节。

**微信消息的噪声过滤换了落点（2026-12-03）。** 上游把微信平台外移成官方插件以后，原来打在适配器上的噪声过滤补丁（仓内 794 号与宿主的 weixin-noise-shared）跟着退役，过滤一度失效。现在它是一个独立的本地插件 `weixin-noise-filter`，正本在仓内 `runtime/host-patches/weixin-noise-filter/`，经网关的入站钩子重建同样的判定（默认开，插件出错时放行不拦）。它装在部署根、orchestrator、k12edu-orchestrator 三个 home 的插件目录里，各加一行配置，原配置留了 `.bak-20261203-noise` 备份。上表第 4 行里的 `weixin-adapter-noisefilter.patch` 只是历史留档，重新应用它恢复不了过滤。规格落笔时写明插件要等网关重启后才生效，重启是否已经做，本文未核实。出处 `docs/superpowers/specs/2026-12-03-pending-closeout-batch.md` 的 P7。

**批量清理宿主残留之前先读这一段。** 2026-12-03 清理宿主安装树的 311 项残留（276 个 `.bak.<毫秒>` 部署备份、35 个界面构建的垃圾目录，共约 175 MB）时出过一次事故：用 Finder 批量移进废纸篓，构造的清单里路径带 `./` 前缀，和实际路径对不上，结果把整棵 `~/.hermes/hermes-agent` 检出树当成一项移进了废纸篓。3 到 6 分钟后原位移回，没有丢数据，但那几分钟里机器负载冲到 161 到 180，别的会话派出的四张卡因此安全停车。据那次事故定下的做法：

1. 先整包归档再删：打包放到外置盘，记下 SHA256，抽样核对哈希对得上。那次 35 个构建垃圾目录事后没有出现在废纸篓里、直接消失了，是先做的归档保住了可回滚。
2. 清单和 `git status` 从同一处取，路径规范化（去掉 `./`、写成绝对路径），每批不超过 40 项，逐项确认文件还在再进清单。
3. 移完立刻核对：废纸篓里新增的项数等于清单数，名字逐一对得上。对不上就是失配，立刻停手。
4. 别的会话还在那棵树上干活时不清理。
5. 怀疑失配时优先整包移到隔离目录，不走 Finder：移动没有删除语义，可以原样移回。

出处 `docs/superpowers/specs/2026-12-03-pending-closeout-batch.md` 的事故附记与 P11 附记。

### 16.5 删除定时任务前先存退役档案

纪律只有一句：删除任何定时任务之前，先把它的完整定义存进退役档案，再从 `jobs.json` 里删。先交代一个事实：退役档案是与 `jobs.json` 同目录的 `retired_jobs.json`，它不入库（`team/.gitignore` 把它列为运行态文件），所以它的字段格式和已有条目本文未在仓内核实。

仓内能核实的是档案该装什么，以及一次有记录的删除。

- 档案里要放三样东西：任务的完整定义、怎样恢复、和现役任务有没有调度冲突的警告。出处是参照文档和 `team/skills/devops/nightly-intel-radar/SKILL.md`。
- 有记录的一例：旧的雷达任务 `fa8b11f3d382` 已从 `jobs.json` 物理删除，定义存进了退役档案；这个编号同时是 `cron_paused_watchdog.sh` 黑名单的第一项，它一旦重新启用，巡检会告警。出处是 `team/skills/devops/nightly-radar-runbook/SKILL.md`。

操作时的六条规矩，出自 `team/skills/devops/cron-job-management/SKILL.md`。

1. 只想暂停的任务用暂停，写 `enabled=false` 和 `paused_reason`，不要删除。
2. 真要删除时三处一起处理：launchd 一侧卸载并删除 plist；cron 一侧先做 `.bak` 备份，再从 `jobs.json` 删条目；最后把任务编号记进看门狗黑名单。
3. 被删的入口任务如果在复活看门狗的白名单里，必须同步从白名单去掉，否则会被自动恢复，和新入口重复运行。
4. 黑名单只收已删除任务的编号，只想暂停的任务不要放进去。巡检脚本只在编号处于启用状态时才告警。
5. 复活一个任务前，先核对它和现役任务的调度冲突。
6. 改 `jobs.json` 用加锁、临时文件整体替换、留 `.bak`、改完重读核对的做法，仓内范例是 `team/profiles/orchestrator/scripts/migrate_night_jobs_noagent.py`。

删除 profile 本身时同样先备份再删，清单在 `team/skills/devops/agent-profile-lifecycle/SKILL.md` 的删除一节。

## 17. 写操作总清单与未验证边界

### 17.1 执行前必须按写操作审批的命令

- `npm install`、`pnpm install`、`npm run inject`、`npm run clean`、`npm run dev`、`npm run serve`。
- `npm run zcode:ensure`、`npm run zcode:serve`、`node scripts/zcode-engine.mjs install-cli`。
- `npm run runtime:register`、`node scripts/deploy-agent-runtime.mjs --apply`，尤其 `--force`。缺省写检出内 `.runtime-deploy-shadow/`；显式目标与放行变量只对非认证目的地生效——目的地是认证镜像宿主时 `--apply` 一律拒绝，送宿主改走 `--export-host-patch --write` 加宿主登记脚本（见 3.2 节），按宿主变更审批。
- `node scripts/deploy-agent-runtime.mjs --export-host-patch --write` 与随后的 `bash ~/.hermes/patches/apply-source-patches.sh`：前者写宿主补丁目录，后者改宿主安装树。
- `hermes profile install`、`hermes gateway run/start/stop/restart`、模型和平台配置变更。
- `reset-default-login`、组织保存、Matrix 邀请/改密/停用、任何 JWT 或 key 轮换。
- `POST /api/orchestrator/tick`、Ycode mention/watch、真实 ACP 任务、SIM start/stop。
- 跨团队服务链接的建立、签署与取消；FDE 内部自评的提交；会话摩擦分析（把所选会话内容送给模型）；电脑操作的接管、交还与会话开关；循环的手动 tick、批准与 webhook。
- 档位环境变量的整表写与按备份回滚（`/api/userenv/*`）；纠偏提取（`POST /api/constraints/extract`）；团队上下文的知识编译与约定候选卡安装、弃用（`/api/harness/context-share/compile|conventions/*`）。见 13.3 与 13.5 节。
- `npm run offline:package`、Windows 安装脚本、`setx`、`kill`、`taskkill`。
- `npm run release:packages`、yuan 离线包构建、任何上传或远端资产替换。

对应证据分别见第 3、5、9、12、13.3 节。 dry-run 只有三个本文明确给出的只读形式：`node scripts/deploy-agent-runtime.mjs`（不带参数，写检出内影子目录、不碰宿主）、`node scripts/deploy-agent-runtime.mjs --export-host-patch`（不带 `--write`，只打印将要导出的结果）、`npm run release:packages -- --dry-run`。去掉 dry-run、加上 `--apply` 或 `--write` 后就是写操作。`scripts/deploy-agent-runtime.mjs:1-18`、`scripts/make-release-packages.mjs:8-17,36-41`。

### 17.2 本文没有宣称完成的验证

- 未启动当前 worktree 的后端、前端、gateway、Matrix、Ycode 或 worker。
- 未使用真实 Studio JWT、API_SERVER_KEY、Synapse token 或模型凭据。
- 未创建账号、任务、Git commit、Matrix 消息、Ycode 会话或发布资产。
- 未执行 clean/inject，避免改变当前工作树和共享 runtime。
- 未做 Windows 实机、完全断网、跨机、高可用或故障切换验证。
- 未上传 full、yuan everything 或任何其他文件。
- 运行快照机制（网关从环境代际加载代码、只重启不生效）、`hermes update` 卡在提问、`hermes pm gc` 的回收规则三项，只核对了规格记录与仓内源码，本轮没有在宿主上重新实测。
- 2026-12-04 刷新补写的几段同样只核对了源码、规格记录与已有测试：运行时部署的影子目录、导出宿主补丁与认证宿主拒写（3.2 节；影子目录写入只在本仓的 linked worktree 预检里发生过，主检出与宿主上的行为没有演练），安全更新包装脚本的预检与退出码（16.3 节，取自脚本正文与契约测试；脚本未在真实宿主实跑），微信噪声过滤插件是否已随网关重启生效（16.4 节），以及 13.2 至 13.5 节新列的接口都没有对运行中的服务发过请求。
- 2026-12-26 补写的段落只核对了源码、吸收总账与发版规格：治理读模型（13.5 节）、发布主链的步序（12.2 节）与回归入口的整机约束（12.3 节）都没有实际执行过。

因此，讲师仍须按第 13、14 节在目标培训环境采集真实结果。静态证据只能证明当前实现与配置口径，不能替代目标环境的运行验收。
