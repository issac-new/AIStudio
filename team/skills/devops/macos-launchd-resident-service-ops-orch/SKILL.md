---
name: macos-launchd-resident-service-ops-orch
description: Use when 网关会话启停 launchd 服务被守卫拦或恢复被巡检看守的服务：判定粒度与修复件纪律。
tags: [launchd, macos, ops, resident-service, gateway-guard]
metadata:
  hermes:
    unattended: ok
---

# macOS launchd 常驻服务启停 — orchestrator 侧实测增量

> **权威源声明**：停用/恢复正典在 default profile 的 `macos-launchd-resident-service-ops`
> （bootout+disable 防复活、enable+bootstrap 恢复、uninitialized≠disabled≠not running
> 三态判据）。本件只存 orchestrator 亲历实测的增量纪律，禁全文照抄正典；正典后续吸收
> 本件内容后本件可收编退役。

## 一、gateway lifecycle guard 的判定粒度（正典「唯一通道」节细化）

守卫按「命令串引用了内容含守卫动词（bootstrap/submit/网关重启类）的文件」判定，
**不分执行与检查**：写含守卫动词的脚本文件、对它 `bash -n` 语法检查、cron create
扫描 `--script` 内容即拒、osascript 开 Terminal 全部拦。enable/disable/bootout
不在拦截名单，agent 侧可直接做。守卫明文禁止换动词绕行——经子代理/ACP 洗白同理，
别穷举变体浪费轮次。

## 二、修复件纪律（替代正典「备一键修复脚本」旧做法）

- 单步修复交给用户复制粘贴命令块（bootstrap→验证两行），不备脚本。
- 确需多步才备脚本，必须标注「仅限用户 shell 执行」：agent 侧不可执行、不可语法
  检查、不可包装进 cron；日志落持久路径，勿用 /tmp。
- 事后不再需要的修复件改墓碑注释（文件顶部写明作废原因与真实执行通道），不留
  可执行假象误导后续审计。
- 不急立即生效时可只 enable 不 bootstrap：plist 在 ~/Library/LaunchAgents 且
  enabled，下次登录/重启 launchd 自动注册，与手工 bootstrap 等效——合法的零操作收尾。

## 三、被巡检看守的服务：先改巡检再 resume

恢复对象若被巡检/自愈脚本看守（白名单+黑名单机制）：白名单回挂该服务 cron id、
黑名单摘除、`bash -n` 过、人工试跑一次（白名单内且 active → 静默=绿），**然后才**
`hermes cron resume` 目标 job。顺序反了，resume 后第一个巡检 tick 按旧黑名单把刚
复活的 job 报成复活告警。

## Related

- 正典：`macos-launchd-resident-service-ops`（default 所有，写侧拒）。
- `orchestrator-profile-skill-writeback`：本件的创建依据与 -orch 副本纪律。
