# 部署冒烟加固：网关命令表悬空探针

## 变更

`scripts/deploy-agent-runtime.mjs` 部署后导入冒烟从「`import gateway.run` 可导入即通过」加固为「命令表逐命令解析 handler：取 `GatewayRunner._PLAIN_COMMANDS`，逐条解析别名与 `_handle_*_command` 属性，缺一即 failed」。探针不适用时（属性缺失，上游重构改名所致）降级放行并打印说明，不因重构误杀合法部署。

## 决策记录

2026-12-03 13:16 的 `--force` 部署把宿主 `run_busy` 命令表写回含 `subgoal` 的旧版，而上游 v0.23.6 已删其 handler——`import gateway.run` 照常通过，网关重启后每条入站回合在 `_command_handler_table` 的 getattr 处 AttributeError，微信回合 100% 失败。根因：导入成功 ≠ 可服务，冒烟须下探一层到 handler 解析。降级放行是防错杀：探针依赖的 `_PLAIN_COMMANDS`/别名属性属上游内部结构，上游重构时不应阻断部署。事故与交接序列见规格 2026-12-03-pending-closeout-batch 事故附记。

## 验证

- `node --check scripts/deploy-agent-runtime.mjs` 语法通过（本批实测）。
- 活体探针在宿主收敛部署（--apply --force）时自动执行：本批合并后部署实测「command table resolves」通过即闭环；若宿主残留悬空命令则部署 failed 并整批回滚（.bak.<stamp>），由预检 kept=0 复跑兜底核验。

## 设计文档影响

DESIGN_SYNC: none——部署脚本冒烟加固，不触及整合正本与数字总账。
