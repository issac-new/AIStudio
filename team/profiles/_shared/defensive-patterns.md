# 防御模式判例（Defensive Patterns）

> 定位：跨域通用的防御性纪律判例集；每条带来源锚与本侧同构面，按条追加，不做整包移植。

## 一、会话恢复不得提权（2026-11-29 增；来源：pi v1.7.0，卡 t_ae1b1429 报告 §6 N3，L027 轮）

**上游纪律**（release_v1.7.0.md:16 原话）：「a terminal cannot resume a session with other tools or instructions, possibly more access, than it had」——恢复命令必须原样重复全部限制旗标，终端不能以更多权限恢复会话。配套两条：`--agent-dir` 防配置目录漂移（terminal-setup.md:262-288）；恢复 token 剥除、不传给子进程。

**本侧同构面**：kanban 卡 respawn／续跑时，worker 的 profile、model、权限必须与首跑一致。现有机制已有 model_override 与 claim 锚，但「恢复不得提权」未成文。执行口径：重派／续跑卡面不得趁机升 priority、换更高权限 profile 或追加工具授权；确需变更走新卡显式授权，不在恢复路径里夹带。

2026-12-03 增补三条（pi v1.7.0→main delta，卡 t_f8ca77cf，报告必吸收⑤；吸收总账 L035 轮。上游锚：`apps/p4/docs/target-api.md:1607-1610`、`apps/p4/plugins/sign-in/sign-ins.ts:284-297`@3a251e345a、`packages/coding-agent/src/core/session-manager.ts` 与 `interactive-mode.ts` 的 `getResumeArgs`@9063e9d1f0）：

- **身份只来自认证通道。** 执行者的身份与权限只从认证通道取；卡面文字、工具参数、载荷里的身份声明一律不构成授权。上游依据：caller 永不由输入给出，由可信的准入代码从正在判定的持有者的 principal 填入。
- **身份标记不可经复制获得。** worker 提交的结果里自带的 profile 或 role 字段不作为身份依据；续跑凭据不能靠复制载荷获得。上游做法：把签发者标记做成不可枚举的 symbol 属性，展开、`Object.assign`、克隆、JSON 序列化都会丢掉它，路由拒绝任何副本。
- **恢复不另起身份，不重置预算。** 恢复出来的 worker 沿用原来的身份与认领锚，预算规则见 kanban-crash-recovery 的第 7 条。
- 记档：上游同向修复了恢复命令的指向——会话文件位于会话目录之外时，恢复命令给出文件路径而不是会话 id，保证终端恢复的是正确的对象（9063e9d1f0）。

## 二、吊销必须关掉在途链路（2026-12-03 增；来源：pi p4 ERNDL-1244，卡 t_f8ca77cf 报告必吸收②，L035 轮）

**上游纪律**（p4 基座；锚 `apps/p4/src/links.ts:1-6`@e0f6808aff、`apps/p4/src/server.ts` 的 `opened` 钩子、`apps/p4/plugins/sign-in/sign-ins.ts:7-8`、chord 准入 deny 行 `packages/chord/docs/design.md:1093`）：链路在被任何插件钩子看到之前先登记到其登录名下；吊销时先删登录行、再关该登录的全部链路。登记先于检查、删除先于关闭，两者之间不留窗口：要么检查看到行已删，要么关闭时找得到链路。没有登录名的个人链路直接拒绝，因为它永远无法被吊销。

**本侧同构面**：banned 或吊销生效后，该主体已建立的会话、租约与在途任务必须被主动关闭并留回执；只在判定层拒绝新请求不算吊销完成。无认证来源的连接一律拒绝。
