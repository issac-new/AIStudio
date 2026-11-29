# 防御模式判例（Defensive Patterns）

> 定位：跨域通用的防御性纪律判例集；每条带来源锚与本侧同构面，按条追加，不做整包移植。

## 一、会话恢复不得提权（2026-11-29 增；来源：pi v1.7.0，卡 t_ae1b1429 报告 §6 N3，L027 轮）

**上游纪律**（release_v1.7.0.md:16 原话）：「a terminal cannot resume a session with other tools or instructions, possibly more access, than it had」——恢复命令必须原样重复全部限制旗标，终端不能以更多权限恢复会话。配套两条：`--agent-dir` 防配置目录漂移（terminal-setup.md:262-288）；恢复 token 剥除、不传给子进程。

**本侧同构面**：kanban 卡 respawn／续跑时，worker 的 profile、model、权限必须与首跑一致。现有机制已有 model_override 与 claim 锚，但「恢复不得提权」未成文。执行口径：重派／续跑卡面不得趁机升 priority、换更高权限 profile 或追加工具授权；确需变更走新卡显式授权，不在恢复路径里夹带。
