# 闸门通知看门狗（gate-watchdog）

长 kanban 卡含人审节点时的微信直推机制。适用：备份/迁移/格盘/发布等多小时任务，关键审批点必须主动触达用户手机，不等用户来问。

## 架构

```
cron(no_agent, */10) → probe 脚本 → 命中闸门 → weixin send → state 文件记账
                            未命中 → 静默退出（stdout 空 = 不发任何消息）
```

- **no_agent 静默看门模式**：cron 配 `deliver=local` + `no_agent=true`，stdout 为空则零打扰；非零退出由 cron 转告警。
- **脚本必须常驻持久树**（`~/.hermes/profiles/<profile>/scripts/`，禁 scratch/bin——cron 按 profile scripts 目录取脚本，放 bin/ 会报 Script not found）。
- **状态文件**放 scratch（`cache/scratch/gate-notify-<task>.state`）：记 `manifest_sent=1` / `erase_sent=1`，只有 `weixin_send` rc=0 才写——发失败下次轮询重试，事件不丢。卡终态（done/blocked）后脚本轮询自然静默，cron 手动回收。

## probe 判据（防误报三件套）

1. **只认 worker 评论**：`SELECT body FROM task_comments WHERE task_id=? AND author='<worker-profile>' ORDER BY created_at DESC`——作者白名单硬编码，orchestrator 自己的指令评论不触发推送；
2. **闸门措辞匹配**：grep 节点特征句（如「清单」「待你过目」/「对账通过」「待批准」），按卡定制；
3. **状态去重**：state 文件已记则跳。

板库只读 URI：`sqlite3 "file:$HOME/.hermes/kanban/boards/<board>/kanban.db?mode=ro"`。**评论表名是 `task_comments` 不是 `comments`**——凭记忆写表名查空集，脚本静默 rc=0 假阴性（配合先跑已知节点冒烟验证：临时造一条命中评论，确认会触发，再删除）。

## 推送

- 推送文案四件套：卡标题 + 节点说明 + 待裁决事项 + **回复口令**（回「准」/回「格」），手机上可一句话完成裁决；
- `weixin_send("<user>", "<msg>")`，rc=0 才记账；推送通道首真触发才算实测，断线时重试机制兜底不丢事件；
- 告知用户推送已挂时，诚实标注「首次真触发才算实测」。

## 脚本骨架

```bash
#!/bin/bash
# 闸门通知看门狗：每 10 分钟探卡，命中人审节点推微信
export PATH="$HOME/.local/bin:$PATH"
unset HTTP_PROXY HTTPS_PROXY http_proxy https_proxy ALL_PROXY all_PROXY
DB="file:$HOME/.hermes/kanban/boards/<board>/kanban.db?mode=ro"
TASK="t_xxxxxxxx"; WORKER="<worker-profile>"
ST="$HOME/.hermes/profiles/<profile>/cache/scratch/gate-notify-$TASK.state"
mkdir -p "$(dirname "$ST")"
[ -f "$ST" ] && . "$ST"

BODY=$(sqlite3 "$DB" "SELECT body FROM task_comments WHERE task_id='$TASK' AND author='$WORKER' ORDER BY created_at DESC LIMIT 5")
[ -z "$BODY" ] && exit 0
STATUS=$(sqlite3 "$DB" "SELECT status FROM tasks WHERE id='$TASK'")
case "$STATUS" in done|blocked|gave_up) exit 0;; esac

if [ -z "${manifest_sent:-}" ] && echo "$BODY" | grep -q '<清单措辞>'; then
  ~/.local/bin/hermes weixin send "<user>" "…回『准』…" && echo "manifest_sent=1" >> "$ST"
fi
if [ -z "${erase_sent:-}" ] && echo "$BODY" | grep -q '<批准措辞>'; then
  ~/.local/bin/hermes weixin send "<user>" "…回『格』…" && echo "erase_sent=1" >> "$ST"
fi
exit 0
```

cron 注册（skill: cron-job-management）：`cronjob_manage(action=create, no_agent=true, deliver=local, schedule="*/10 * * * *", script="gate-notify-<task>.sh")`。

## 排障：bash 报错行号对不上

`bash -n` 报错的行号与实际不符时，先怀疑**脚本里混入了零宽/不可见字符**（编辑器粘贴常见），不是逻辑错：

```bash
# 找出非 ASCII 字符的行
LC_ALL=C grep -nP '[^\x00-\x7F]' <script>
# 清除零宽系列
perl -CSD -i -pe 's/[\x{200B}-\x{200D}\x{FEFF}]//g' <script>
```

read_file 显示时零宽字符会被规整不可见——必须以字节视角查（`sed -n '<行>p' | od -c`）。

## 配套纪律

- 会话内监视器（kanban_progress_monitor.py）与 cron 看门狗是**分层共存**：监视器报状态变化/停滞，看门狗只推人审节点；两者不互替；
- 会话关闭 = 监视器停、cron 看门狗照跑——向用户声明这一边界；
- 长卡派卡时同步预留「断点纪律 + 续跑安全令」（见 SKILL.md 对应节），超时重试不重做已完成段。
