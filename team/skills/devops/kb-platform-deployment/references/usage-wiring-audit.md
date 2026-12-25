# 知识库使用与接线审计（WeKnora 及同类自建 RAG）

触发：要回答「这个库到底有没有人用 / 书籍资料在不在库 / 增量同步归谁跑」。三个问题各查一面，结论只认实测证据；部署健康 ≠ 有人在用。

## 1. 用量：server 侧两个死路，client 侧正路

- 死路 1：`docker logs <app>` 无 HTTP 请求行——应用不把访问日志写 stdout，容器日志只有启动信息与中间件噪音。
- 死路 2：postgres `audit_logs` 表只记知识生命周期事件（knowledge.created / knowledge.reparse_started），不记 search/query。
- 正路：给 client 检索工具加本地调用计数（如 kb-search.py 每次调用追加一行 jsonl 到 `~/.hermes/logs/`）。计数器没装之前，「用了多少次」无数据源可答——如实说明测不了，勿拿部署健康冒充使用证据。

## 2. 接线面：接线足迹决定实际用量

- 盘点检索入口在 fleet 的接线足迹：`grep -rl 'kb-search' ~/.hermes/profiles/*/SOUL.md ~/.hermes/skills`。
- 判读：能力只写进一个 profile 的 SOUL = 其余 worker 不知道它存在，团队级使用为零；worker 调研默认只搜代码与网页，不会自发发现本机检索服务。
- 扩使用的最小动作：把一行检索命令块写进各 worker SOUL 的命令手册节，或统一挂 kb MCP（token 复用现有）。

## 3. 内容覆盖：按 manifest 批次日/类型分布

- 导入清单（kb-import-manifest.json）比库内计数更适合回答「什么在库」：按文件名内批次日期聚合看同步断档与最新批次，按扩展名聚合看类型构成。
- 「有 PDF」≠「有书」：整本书（epub/mobi/专著扫描件）与研究语料（调研报告/论文/教材项目结构化内容）分开统计；回答「书在不在库」先数 epub/书名模式文件再下结论。

## 4. 同步归属：manifest 新鲜 ≠ 有调度器

- manifest mtime 是结果不是原因。核对三处触发器：夜间 loop 的 run_step 清单、hermes cron（jobs.json 有无任务 + executions 有无执行记录）、`~/Library/LaunchAgents`。
- 三处全查无 → 同步是手动/agent 散跑，属调度盲区漂移；处置=先收编进 loop（加一个 run_step）再谈其他改进。

## 附：实测命令块

```bash
# manifest 批次日分布 + 类型分布
python3 - <<'EOF'
import json, re, collections
m = json.load(open('/Users/YOURNAME/.hermes/shared/kb-import-manifest.json'))
days, types = collections.Counter(), collections.Counter()
for k in m:
    mm = re.search(r'(2026\d{4})', k)
    if mm: days[mm.group(1)] += 1
    types[k.rsplit('.', 1)[-1]] += 1
print('批次日:', sorted(days.items())[-8:])
print('类型:', dict(types))
EOF

# 平台侧事件面（验证只有生命周期事件、无 search；库名大小写敏感是 WeKnora 非小写）
docker exec WeKnora-postgres psql -U postgres -d WeKnora -tc \
  "SELECT action, count(*) FROM audit_logs GROUP BY action ORDER BY 2 DESC LIMIT 10;"

# 接线足迹
grep -rl "kb-search" ~/.hermes/profiles/*/SOUL.md ~/.hermes/skills 2>/dev/null

# 同步触发器三处
grep -n "kb-import" ~/.hermes/scripts/unified_nightly_loop.sh
grep -c "kb" ~/.hermes/cron/jobs.json
ls ~/Library/LaunchAgents | grep -iE "kb|weknora"

# 端点归属（com.docke 持有 = docker 端口映射）
lsof -nP -iTCP:18080 -sTCP:LISTEN
```
