# 保密扫描模式清单（公开发布前在打包树上执行）

## 一条龙扫描命令

```bash
cd <打包后的仓库根>

# secrets（命中即处理；排除占位符/示例行后复核）
grep -rEn "api_key: [^P$]|sk-[A-Za-z0-9]{40}|ghp_[A-Za-z0-9]{36}|gho_[A-Za-z0-9]{30}|syt_[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9]|AIzaSy[A-Za-z0-9_-]{33}" --exclude-dir=.git .

# 中国生态 token / 账号 ID（常规清单必漏项）
grep -rEn "WEIXIN_TOKEN: [a-z0-9]|WEIXIN_ACCOUNT_ID: [a-z0-9]|@[a-z]+\.im\.bot|@im\.wechat" --exclude-dir=.git . | grep -v '\${\|<\|your-\|YOUR-'

# 隐私（家人/路径/邮箱——按本机实际身份定制词表）
grep -rln "真实邮箱域名\|家人姓名\|小区/学校名\|出生年月\|/Users/<本机用户名>" --exclude-dir=.git .

# 杂质文件
find . \( -name ".git" -o -name "*.bak*" -o -name "*.rollback*" -o -name "*.log" -o -name "auth.json" -o -name ".env" -o -name "*.db" \) -not -path "./.git/*"

# 档案本体确认（引用名可留，本体必须不存在）
find . \( -name "child-profile.md" -o -name "mom-observations" \) -not -path "./.git/*"

# 不分发技能的本体确认（必须为空）
find . -type d -name "closed-webapp-bundle-recon" -not -path "./.git/*"
```

## Secret 模式表

| 模式 | 正则片段 | 备注 |
|---|---|---|
| Matrix token | `syt_[A-Za-z0-9_-]{16,}` | profiles.yaml env_extra、脚本注释 |
| 微信 bot token | `账号ID@im\.bot:[0-9a-f]{32,}` | WEIXIN_TOKEN 值 |
| 微信 bot 账号 ID | `[0-9a-f]{12}@im\.bot` | WEIXIN_ACCOUNT_ID、skill 文档 |
| 微信真实用户 ID | `…@im\.wechat` | skill 文档示例里最易漏 |
| OpenAI/Anthropic | `sk-[A-Za-z0-9]{40}` / `sk-ant-` | |
| GitHub | `ghp_` / `gho_` + 30-36 位 | |
| Slack | `xox[baprs]-` | |
| Google | `AIzaSy` + 33 位 | |
| 通用赋值 | `WEIXIN_TOKEN: [a-z0-9]`（非 `${`、非空） |
| Matrix 房间 ID | `![A-Za-z0-9_-]{16,}:<homeserver>` → `<matrix-room-id>`（含 SOUL/rules/文档示例里的真实房间 ID） |
| Matrix 事件/会话 ID | `\$[A-Za-z0-9_-]{30,}` → `<event-id>`（30+ 位避开 `${VAR}` 占位符；`matrix_threads.json` 整文件都是，运行态直接排除） |
| 半截 key | `sk-[A-Za-z0-9]{3}\...`（对照表里的省略形）→ `sk-REDACTED` | |

## 隐私模式表

- 真实邮箱（个人 QQ/Gmail 域）→ 替换 `your@example.com`；机器人邮箱（agent.qq.com 类）→ `your-bot@example.com`
- 硬编码用户路径 `/Users/<name>` → `/Users/YOURNAME`（一次性可达上百文件，sed 循环处理 md/yaml/py/sh/json/txt）
- 家人姓名/生日/住址/学校 → 泛化占位符（`your-child`、`CHILD_BIRTH`、`your-neighborhood`）
- SOUL 里的**引用名**（child-profile.md 等）保留——只要本体文件不在树中
- 微信用户标识的全值与省略形（表格里 `…@im.wechat` 这种写法先核是不是真值）→ `<weixin-user-id>`

## 内部过程标识模式表

公开包的读者查不到这些对象，引用它们只暴露内部过程。入库文件的内容与路径一律零命中（守门 `team/tests/test_internal_process_ids.py`）；`t_evals…` 这类程序生成规则不命中。

| 模式 | 正则片段 | 换成 | 备注 |
|---|---|---|---|
| 看板卡号 | `(?<![A-Za-z0-9])t_[0-9a-f]{8}(?![0-9a-f])` | `<card-id>` | 连 `wakeup_t_…` 这类文件名与常量一并命中；shell 里占位符必须落在引号或注释内。本机 `git grep` 不支持 `-P`，用 Python 复算 |
| 缺口登记编号 | `gap-2026\d{4}-\d{3}` | `<gap-id>` | |
| 私有仓名 | 夜间循环正本仓的仓名（字面量见守门 `repo` 项） | 文档换 `<nightly-loop-repo>`；代码与数据里的路径段换 `YOURWORKBENCH` | 路径段沿用 `YOURNAME`/`YOURVOLUME` 体例：不能带尖括号，未加引号的 shell 路径里会被当成重定向 |
| 家庭域 | 域名、六个学科档位名、环境变量前缀（字面量见守门 `family-domain` 项） | 整域不随公开包分发；文档里的提法换 `<private-domain>` | 档位清单、域登记表、能力图、决策分层、环境变量示例一并移除；夜间循环的 K12 雷达步骤不在此列 |
| 家庭称呼 | 字面量见守门 `family-role` 项 | 角色泛称：账户持有人、第二账户持有人、使用者、服务对象 | 通用的心理学、育儿举例（不含这些词）不动；`child-profile.md` 这类引用名按隐私模式表保留 |
| 微信用户标识 | `[A-Za-z0-9_-]{20,}@im\.wechat`，以及 `xxxx...@im\.wechat` 省略形 | `<weixin-user-id>` | 与隐私模式表同一条 |
| 不分发的团队 | eda 团队（字面量与白名单见守门 `tests/test_distribution_exclusions.py`） | 登记表条目与团队文件整删；把它当看板或团队的引用逐处改写 | 行业选题里的提法（情报雷达选题、调研台账、情报数据）逐文件钉进白名单，行数守恒 |

```bash
# 内部过程标识与个人标识：复用守门的模式表（单一事实源），命中即处理
python3 - <<'PY'
import pathlib, sys
sys.path.insert(0, "team/tests")
import test_internal_process_ids as g
guard = pathlib.Path(g.__file__).resolve()
for p in pathlib.Path(".").rglob("*"):
    if p.is_file() and ".git" not in p.parts and p.resolve() != guard and b"\0" not in p.read_bytes()[:8192]:
        for i, line in enumerate(p.read_bytes().decode("utf-8", "replace").split("\n"), 1):
            hit = g.find_hits(line)
            if hit:
                print(f"{p}:{i} {hit}")
PY
```

## 不分发的技能

| 技能 | 理由 | 判法 |
|---|---|---|
| `closed-webapp-bundle-recon` | 对第三方闭源产品的发行包做静态取证；内容干净也不改变它做的事 | 打包树上目录本体必须不存在；引用名可留 |

## jobs.json 私人条目过滤

按关键词剔除 job（连带删 scripts/ 里对应脚本 + 引用闭环复核）：

```
孩子 / 记忆双写 / trip / 旅行 / 中秋 / [已移除] / [已移除]
```

过滤后必须复核：每个保留 job 的 `script` 字段在 scripts/ 里真实存在，缺失的一并移除（引用闭环）。注意绝对路径 `"script": "/Users/.../scripts/xxx.sh"` 在同步后经 `/Users/YOURNAME→/Users/YOURNAME` 替换，按文件名匹配判存在，别按原路径。保留 job 的 `last_error`/`last_delivery_error` 错误日志字段**先占位符化再截断**——直接截到 120 字符仍会带 room-id/token 前缀（v3.2 实证：`matrix:<room-id>:$XRDW…[truncated]` 漏网）。

## 泄露后 read-back 验证（push 后必做）

```bash
TOKEN=$(printf "protocol=https\nhost=github.com\n" | git credential fill | grep ^password= | cut -d= -f2)
# HEAD 确认
curl -s -H "Authorization: token $TOKEN" "https://api.github.com/repos/<owner>/<repo>/commits?per_page=5"
# 重点文件拉回重扫（base64）
curl -s -H "Authorization: token $TOKEN" "https://api.github.com/repos/<owner>/<repo>/contents/<path>" \
  | python3 -c "import json,base64,sys,re; c=base64.b64decode(json.load(sys.stdin)['content']).decode(); print(re.findall(r'<泄露正则>', c) or '干净')"
```

## 占位符替换基线（保持 generate-configs.py 结构兼容）

- `WEIXIN_TOKEN: <真实值>` → `WEIXIN_TOKEN: ${WEIXIN_TOKEN}`
- `MATRIX_ACCESS_TOKEN: syt_…` → `MATRIX_ACCESS_TOKEN: ${MATRIX_ACCESS_TOKEN}`
- `WEIXIN_ACCOUNT_ID: <真实>` → `WEIXIN_ACCOUNT_ID: ${WEIXIN_ACCOUNT_ID}`
- 只换值不删键；替换后 `diff` 确认仅值变化
