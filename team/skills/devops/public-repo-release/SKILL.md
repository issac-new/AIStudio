---
name: public-repo-release
description: "Safe public GitHub release of local agent team assets"
version: 1.3.0
metadata:
  hermes:
    unattended: confirm
    tags: [devops, github, publishing, privacy, release]
    related_skills: [shared-workspace-git-commit, github]
---

# 公开仓库发布资产（public-repo-release）

> 触发词：发布到 GitHub / 公开仓库 / push profiles to repo / 同步 SwarmTeam / hermes agent teams 发布。
> 适用：把本机 agent profile / skills / 配置打包发布到公开 git 仓库。
> 与 shared-workspace-git-commit 的区别：那是共享 workspace 内部入库；这里是**对外公开发布**，隐私门禁严格得多。

## 常驻规则（每次发布必过）

1. **扫描打包后的树，不是只扫源目录**——cp/tar/rsync 会把嵌套 `.git`、`.bak`、运行日志重新带进来（references/ 里的嵌套 .git 携带含邮箱的完整历史）。
2. **[已移除] 团队与 hack 团队永不公开**（用户常设裁决：家庭隐私 + 攻击内容）；[已移除] 专属 skill（[已移除]*、[已移除]、[已移除]、family-travel-planner、[已移除]* 等）随团队一并排除。家庭内容还会藏进通用类目 skill（devops/ 下的教案、旅行、家庭消息技能）——用家庭名词全库 grep，专属技能整目录排除，通用技能里的顺带提及泛化改写。**闭源产品取证技能 `closed-webapp-bundle-recon` 同样永不公开**（对第三方闭源产品的发行包做静态取证的程序）——判据是它做的事本身，与内容里有没有内部标识无关；多个档位的技能树里都有它的副本，rsync 解引用复制会一并带进来。
3. push 到公开仓库必须用户明示才执行；leak 修复的 force-push 属历史重写，单独获批。
4. secrets 一律占位符化（`${VAR}`），不删字段——下游 generate-configs.py 依赖 profiles.yaml 的结构。手工半脱敏的 key（值里带省略号）不算脱敏完成：凡非 `${VAR}` 且非空的 key/token 值一律重占位符化，半截 key 仍暴露供应商前缀与可比对片段。**错误日志截断不是脱敏**——`last_error`/`last_delivery_error` 类字段截到 120 字符仍带 room-id/token 前缀，先把 ID 模式替换成占位符再截断。
5. **发布仓的脱敏只存在于发布仓，live 源从未脱敏**——全量重同步会把上一版已脱敏文件覆盖回未脱敏版，每次发布（尤其重同步）整套重跑脱敏，同步→脱敏必须单向流水线（手工修补不持久）。拿不准某 ID 既往怎么处理，以已发布 HEAD 为基线：`git show HEAD:<path>` 看上次发布形态（全形 ID→占位符；省略形文档示例可保留）。

## 工作流（六步）

### ① 圈定发布面（白名单制）

每 profile 只带内容资产：SOUL.md、*_rules.md、config.yaml、profile.yaml、cron/jobs.json、hindsight 部署脚本+config.json、references/、scripts/、plugins/。
排除全部运行态：logs/ cache/ sessions/ state.db* auth.json auth.lock .env gateway* memories/ platforms/（pairing 授权、限流、待审批名单）pairing/ cron/output/（运行日志）cron/.jobs_*.tmp _shared 下的运行态 *.jsonl hindsight 运行数据/。
追加（v3.2 教训）：`assets/`（头像）、`lsp/`、`telemetry/`、`environments/`、`webui_state/`、`tui-widgets/`、`channel_directory.json`、`matrix_threads.json`（房间线程 ID 清单）、`desktop/`（sessions.json 含真实会话标题历史）、`research/`、`patches/`、`context-baseline/`、`efficiency/`、`[已移除]/`、`mem0.json`、各类 `*_cache.json`/`*-stamp.json`/`.tmp`/`.clean_shutdown`/`.bin-manifest`/`catch_up_occurrences`/`usage_audit.jsonl`。**判性基线 = 已发布 HEAD**：`git ls-tree HEAD <path>` 查上次发布形态，HEAD 没有的运行态文件一律不进新提交。排除 glob 用前缀式 `.bak*`、`*.new`——后缀式 `*.bak` 匹配不到 `.bak-<日期>`、`.md.new` 变体。排除清单修订后 rsync 必须清空目标目录重跑（或 --delete）——rsync 不删目标端已有多余文件，第一轮带进来的杂质会一直留在工作树。

skills/ 目录是指向 default 库的绝对路径 symlink → 必须解引用复制：`rsync -aL`。**不要用 tar 管道**（bsdtar 解包端报 `Option -L is not permitted in mode -x`）；rsync 后检查目录自嵌套环（cognition-lattice 类会 cycle）。

### ② 保密扫描（全模式清单见 references/secret-scan-patterns.md）

在打包树上跑四类扫描。树大（skills 库上万文件）先 `git add -A` 再扫 git index（`git grep -nE -I --cached "<pattern>"`），比全树 grep 快几个量级。**`--cached` 必须写在 pattern 之前**，写在后面被当 pathspec、静默返回空——空结果会被误读成「清洁」。扫描正则的排除行自身也是命中源（README 脱敏说明行含原词），复核时先排除文档自述行。模式新增：Matrix 房间 ID `![A-Za-z0-9_-]{16,}:<homeserver>` → `<matrix-room-id>`；事件/会话 ID `\$[A-Za-z0-9_-]{30,}` → `<event-id>`（30+ 位避开 `${VAR}` 占位符）。四类扫描：
- **secrets**：api_key/sk-/ghp_/syt_(Matrix)/xox/AIza/WEIXIN_TOKEN/`@im.bot` 账号ID+token/`@im.wechat`
- **隐私**：真实邮箱、`/Users/<name>` 硬编码路径、家人姓名/生日/住址/学校词、child-profile/mom-observations 档案本体
- **杂质**：嵌套 `.git`、`*.bak*`、`*.rollback*`、`*.log`、jobs.json 里的私人 cron 条目
- **内部过程标识**：看板卡号、缺口登记编号、私有仓名、微信用户标识——换成 `<card-id>`、`<gap-id>`、`<nightly-loop-repo>`、`<weixin-user-id>`；家庭域整域不随公开包分发（文档里的提法换 `<private-domain>`），家庭称呼换角色泛称（账户持有人、第二账户持有人、使用者、服务对象）。入库文件的内容与路径一律零命中，守门在 `team/tests/test_internal_process_ids.py`（模式与复算命令见 references「内部过程标识模式表」）

判定「引用≠本体」：SOUL 规则里提 child-profile.md 路径可以保留（语义需要），只要 `find` 确认树里无该文件本体。所有命中清零后才进下一步。

不分发的技能按同样判法查本体：`find . -type d -name "closed-webapp-bundle-recon" -not -path "./.git/*"` 必须为空（清单见 references/secret-scan-patterns.md「不分发的技能」）。

### ③ 范围与方式裁决（编号选项问一次）

一次问清：排除哪些团队 / 全量同步还是只新增 / 直接 push main 还是发 PR。用户批准即执行，不二次确认。

### ④ 安装器与文档一致性

- distribution.yaml **每个 profile 必须有**——缺了 `hermes profile install` 逐个静默 SKIP，装 0 个且无报错。
- README / 安装指南 / Windows 指南的 profile 数、团队数、名册表同步更新。**多语言 README（README/README_zh）不保证同代**——逐个核对名册口径与版本号，停更旧代的整体重写，别打增量补丁。
- 死引用清扫：已删除的安装脚本（install-all.sh 类）grep 全部文档清零；文档里的版本史段落也算引用面。

### ⑤ push + 远端验证

push 报 408/连接超时 → `git config http.postBuffer 524288000` 后重试循环，每轮用 `git ls-remote origin main | grep $(git rev-parse HEAD)` 判成功，不看 push 命令退出码。
push 后 API 复核：commits API 确认 HEAD；contents API 拉回脱敏过的重点文件（base64 解码）再跑一遍泄露正则。

### ⑥ 泄露修复（secrets 已进公开历史时）

清洗 → `git commit --amend` 并入发布 commit → `git push --force`（需用户批准）→ API 验证远端 HEAD 不再含旧 commit。
**Force-push ≠ 彻底清除**：GitHub 可能短期服务 dangling commit 缓存 → 必须提示用户轮换已暴露的 token，轮换前不算闭环。

## Pitfalls

1. 扫描模式别只配 api_key——Matrix `syt_` 前缀、微信 `账号@im.bot:hex` token、裸 bot 账号 ID 都不在常规清单里，只扫常规模式必漏。
2. 剔除杂质后复查引用闭环：删了脚本就同步删 jobs.json 里引用它的条目；删了文件本体就确认树里无悬空本体（引用名可留）。
3. 终端跑 python heredoc 可能卡审批超时阻塞——清洗/过滤脚本用 write_file 落盘再 `python3 <file>` 执行。
4. 用户文档口径与安装器行为要对齐：安装器按 distribution.yaml 决定装什么，文档按 README 名册说有什么，两者数字必须来自同一次统计。
