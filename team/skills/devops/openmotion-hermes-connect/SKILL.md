---
name: openmotion-hermes-connect
description: "Use when 安装/接入/升级 OpenMotion MCP 到 Hermes profile。"
version: 1.0.0
author: orchestrator
license: MIT
metadata:
  hermes:
    unattended: ok
    tags: [openmotion, mcp, install, hermes-profile]
    related_skills: [hermes-agent, hermes-tool-dependencies]
---

# OpenMotion → Hermes 安装与连接

## When to Use
- 用户要求在本机 Hermes agent 中安装/连接/升级 OpenMotion
- openmotion MCP 工具消失、模板库打不开、需要重连

## 关键事实（先读，别重装）
- 官方安装落点：`~/.local/share/openmotion/`（install.json + run-mcp.mjs + data/ + apps/<ver>-<hash>/）。
- `install.json` 的 `hosts` 映射记录已注册宿主（可能已含 zcode 等）。**只加不改**，禁止覆盖其他宿主注册。
- 若已有安装：复用同一 home/data，直接用 `setup --host hermes` 加注册；**不要**再克隆源码另起实例（文档禁止混用、静默切换）。
- 版本以 `install.json.version` 为准（当前机器 0.1.1，appRoot 含 commit 指纹）。

## 已验证流程
1. 现状核查：
   ```bash
   cat ~/.local/share/openmotion/install.json
   pgrep -fl openmotion   # MCP 可能被别的宿主（如 zcode-cli）拉起，属正常共存
   ```
2. Setup（复用 home/data；技能落 profile skills 根；语言按用户语言，如 zh）：
   ```bash
   OPENMOTION_ONBOARDING_LANGUAGE=zh npx --yes --package @openmotion/app@<VER> openmotion setup \
     --host hermes \
     --home ~/.local/share/openmotion \
     --data-dir ~/.local/share/openmotion/data \
     --skills-dir ~/.hermes/profiles/<profile>/skills \
     > setup-output.json
   ```
   输出 JSON 是唯一事实源：`agentRegistration`（MCP 形状）、`onboarding`（welcomeMarkdown/三张卡/previewUrl/directAccess）。落盘保存。
3. 主技能补装：自定义 `--skills-dir` 时 `publicSkill` 会被 skip（正常，非失败）。用官方 Skills CLI 补：
   ```bash
   npx --yes skills@1.9.0 add nexu-io/openmotion --skill openmotion --global --agent universal --copy --yes
   ln -sfn ~/.agents/skills/openmotion ~/.hermes/profiles/<profile>/skills/openmotion
   ```
4. MCP 登记（**交互坑见下**）：
   ```bash
   printf 'Y\n' | hermes -p <profile> mcp add openmotion \
     --command "$(jq -r .agentRegistration.transport.command setup-output.json)" \
     --args "$(jq -r '.agentRegistration.transport.args[0]' setup-output.json)"
   ```
5. 验证四件套（全部要跑）：
   ```bash
   hermes -p <profile> mcp test openmotion        # 列出全部工具即通
   node <appRoot>/scripts/npm-installer.mjs diagnose --host hermes --home ~/.local/share/openmotion   # 期望 status: passed
   echo '{}' > /tmp/a.json && node <appRoot>/scripts/npm-installer.mjs call openmotion_get_project --args-file /tmp/a.json --home ~/.local/share/openmotion --host hermes   # 真实调用: dataDirectory+projects
   curl -s -o /dev/null -w '%{http_code}' <previewUrl>   # 模板库 200
   ```
6. 会话内激活：`hermes mcp add` 只写 config.yaml；已开会话需 `/reload-mcp` 或新会话才有原生 `openmotion_*` 工具。未加载时用 `directAccess.callArgs`（npm-installer.mjs call）真实调用——文档允许，不等于重连。
7. 呈现（TUI 无卡片面 → 文本回退）：逐字给 `welcomeMarkdown` + 按序三张卡（name+summary+templateId）+ `previewUrl`；用 `open <previewUrl>` 在本机默认浏览器打开；**不得宣称聊天内可见**。`onboardingStatus=awaiting_host_delivery`、`hostSessionVerified=false` 属呈现/自动激活独立赛道，不影响安装与连接结论。

## 生产链实测坑（directAccess 直调，2026-11 实测）
- `openmotion_export_request` 首次常报 `VERSION_CONFLICT`：首次 `open_preview(action:open)` 会做源归一化并推进 revision/versionId，导出前必须**重新** `get_project` 取最新二元组；每次导出前都重读。
- 导出响应小坑：job 在 `structuredContent.job`（id 字段为 `job.id`，非顶层 jobId）；轮询 `get_project {projectId, exportJobId: job.id}`，状态在 `exportJob.state`，完成后 `exportJob.verification.file` 是 MP4 绝对路径。
- lint：`node <appRoot>/scripts/lint-project.mjs <appRoot> <项目副本目录>`，先 scratch 副本跑到 0 error/0 warning 再 `edit_project` 写入受管工程。
- lint 警告 `composition_heavy_overlay_count_high`：≥30 个元素带 radial-gradient/filter:blur/clip-path 会致渲染前段黑屏（场信号实测）；棋子/卡片改 linear-gradient+内阴影可清零。
- 原生动画硬约束：timed 元素 class="clip"+data-start/duration；场景内动画用 `fromTo`，后续时段的 fromTo 必须 `immediateRender:false`（否则 t=0 就应用中间态）；timeline 注册 `window.__timelines[compositionId]`；禁 `.play()`/`repeat:-1`/`Date.now`/`Math.random`。
- 交付态：TUI 无内嵌浏览器面板，previewUrl 用系统默认浏览器打开并如实说明；`open_preview action=complete_generation` 用 begin 返回的 `inlineWork.id` 作 workId。

## 坑（实测）
- `hermes mcp add` 是交互式：会列工具并问 `Enable all N tools? [Y/n/select]`；stdin 为 /dev/null 时**静默 Cancelled**（表现为 list/配置无该条目）。必须 `printf 'Y\n' |` 喂确认。
- `--args` 必须是最后一个选项（help 明示）。
- 登记后 config.yaml 应出现 `mcp_servers.openmotion: {command, args, enabled: true}`；用 `hermes -p <profile> mcp list` 交叉验证。
- 不要给 transport 额外注入 env（文档：launcher 自带 workspace 与原生工具环境）；`MOTION_DATA_DIR` 由 run-mcp.mjs 从 install.json 设置。
- Node 要求 ≥22.18（本机 24.22.1 实测通过）；文档 source 验证版 26.11.1 只是其 CI 口径。
- 升级 = 用新版本号重跑第 2 步（同一 home），再跑第 5 步复验；install.json 显示旧版本时 setup 会打印确切升级命令。
