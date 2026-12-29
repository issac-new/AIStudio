---
name: hermes-skill-installation
version: 1.3.0
description: Install skills from hub or taps. Use for tap-add issues.
metadata:
  hermes:
    unattended: ok
---

# Hermes Skill Installation (tap → search → install)

Covers the full workflow for adding skills from the Skills Hub (`skills.sh`), custom GitHub "taps", or direct URLs. The single most common confusion is conflating **registering a source** with **installing a skill** — they are two different commands.

## The core distinction (read this first)

| Command | What it does | What it does NOT do |
|---------|--------------|---------------------|
| `hermes skills tap add <owner/repo>` | Registers a GitHub repo as a **skill source** (a "tap"). Its skills become *discoverable* via search/browse. | ❌ Does NOT install any skill. Files are NOT written to disk. |
| `hermes skills search <term>` | Searches across ALL registered sources (hub + every tap). Taps are auto-included once registered. | ❌ There is NO `--tap` flag. Do not pass it — argparse rejects it. |
| `hermes skills install <identifier>` | Actually installs ONE skill to the profile's `skills/` dir and seeds it into SOUL context. | Requires the exact identifier from search results. |
| `hermes skills browse` | Paginated list of all available skills across sources. | |

> **Pitfall #1 — "I ran `tap add` so it's installed"**: NO. `tap add` only registers the source. The user will say "I installed X via `hermes skills tap add owner/repo`" and expect it to work. It won't — no skill is on disk. You must follow with `hermes skills install <identifier>` for each skill you want.

## Verified workflow (2026-08)

```bash
# 1. (Optional) Register a custom GitHub repo as a skill source
hermes skills tap add K-Dense-AI/scientific-agent-skills
hermes skills tap list                     # confirm it's registered

# 2. Discover what's available (taps auto-included, no --tap flag)
hermes skills search "scientific"          # → table with Identifier column
hermes skills browse                       # paginated full list

# 3. Install the specific skill(s) you want
#    Identifier format from search: skills-sh/<owner>/<repo>/<skill-name>
hermes skills install skills-sh/k-dense-ai/scientific-agent-skills/literature-review
hermes skills install skills-sh/k-dense-ai/scientific-agent-skills/scientific-writing -y   # -y skips prompt in TUI

# 4. Verify it actually landed
hermes skills list | grep <skill-name>     # installed skills only
```

## How to verify "is it actually installed?"

Do NOT trust `tap list` as proof of installation. Use this triad:

1. **`hermes skills list`** — lists ONLY installed skills. If the name isn't here, it's not installed.
2. **Filesystem check** — `~/.hermes/profiles/<profile>/skills/<skill-name>/SKILL.md` must exist.
3. **`skill_view(name='<skill-name>')`** from inside a session — if it loads, it's installed and seeded.

`hermes skills inspect <identifier>` previews a skill's content WITHOUT installing — useful for vetting before install. Note: `inspect` needs the full hub path; a bare `owner/repo` will error with "Could not find".

## Trust levels

Search results show a `Trust` column:
- `official` — Hermes-shipped / Anthropic-curated.
- `community` — third-party (e.g. `k-dense-ai/*`, `davila7/*`). Vet SKILL.md before installing; these run with your tool access.

## When the user says "I installed X but it's not working"

Run this diagnostic ladder (do not guess):

```bash
hermes skills tap list                      # is the source registered?
hermes skills list | grep -i <name>         # is the skill actually installed?
ls ~/.hermes/profiles/orchestrator/skills/  # does the dir exist on disk?
```

The most common outcome: `tap list` shows the repo ✓ but `skills list` is empty ✗ → they ran `tap add` and stopped. Tell them: **tap add registers the source; you still need `hermes skills install <identifier>` per skill.**

## Bulk install guidance

Large taps can hold 100+ skills (e.g. `K-Dense-AI/scientific-agent-skills` has 158). Do NOT blindly install all of them — each installed skill seeds into SOUL context and inflates token cost. Instead:
1. Ask the user for their goal (paper writing? genomics? data viz?).
2. Pick the 5-10 most relevant skills from the search results.
3. Install only those.

## engines.hermes 兼容校验（安装前声明门）

第三方 skill 的 frontmatter 可声明 `engines.hermes` 兼容区间（SemVer 子集：
`>= <= > < = ^ ~ *`、空格 AND、`||` OR，如 `>=0.22.0 <0.23.0`）。语义沿用
dsh engines.dsh 规则：

- **已声明且满足**当前 `hermes --version` → 放行安装。
- **已声明且不满足** → 拒绝安装，回复两侧版本号，不要强装。
- **区间语法非法**（如 `workspace:*`）→ 拒绝安装。
- **未声明 engines.hermes** → 警告不拒绝，沿用旧规则继续装（旧 skill
  存量普遍未声明，硬拒会把整个生态挡在门外）。

```bash
# 声明位置：SKILL.md frontmatter
# engines:
#   hermes: "^0.22"        # 或平铺 engines.hermes: ^0.22

# 机械校验（技能市集索引工具，index 由 build_skill_index.py 生成）：
python3 ~/.hermes/skills/devops/skill-market-index/scripts/query_skill_index.py \
  --index <index.json> --check-engines <skill-name>
# 退出码 0=ok/未声明(打 warning)，1=不兼容或未收录
```

安装 hub/tap 来源的第三方 skill 前，先看 trust 档（official/community）
再做此校验；community 级还需人工过一遍 SKILL.md 内容（见上文 Trust levels）。

## 安装前安全门（trust 档处置 + 安装后核对，v1.2.0 新增）

本节是安装流程的安全执行层，直接消费 `skill-market-index`（技能市集
索引三件套）的既有信任门语义——**不另建索引、不另建信任档**（skill-market-index
是索引层唯一事实源）。命中场景：从 hub/tap/直链 URL 安装任何**第三方** skill
之前，必须先过本门。安装本集群 `~/.hermes/skills` 树内已有的 skill 不走本门。

### 门 1：trust 档三级行置（安装前）

trust 档语义取自 skill-market-index 索引条目 `trust.level` 字段
（L0-Trusted / L1-Reviewed / unclassified）。hub 搜索结果里的
`Trust` 列（official/community）与之映射：official≈L0、community≈L1
下限（第三方可达，但内容责任在作者）。装前按档处置：

| trust 档 | 处置 | 机械动作 |
|---|---|---|
| **L0-Trusted** | 可直接安装 | 跳过人工审，直接进门 2 |
| **L1-Reviewed** | 需 review 后安装 | 人工过一遍 SKILL.md 全文 + 相关脚本（`hermes skills inspect <identifier>` 可免装预览），确认无危险模式（curl\|bash、全权限请求、越界写）再进门 2 |
| **unclassified** | 按 **L2-Sandboxed** 处置 | 不直接装进共享库。沙箱试装：隔离目录（workspace_kind=dir 或 mktemp 派生目录）试跑，人工审核通过后再迁入正式位置；挂载与清理纪律见 platform SOUL「Skill 安全分级制度」L2 行 |

**边界（重要）**：`query_skill_index.py --check-engines <name>` 只能查
**已在本地索引中的 skill**。全新外部 skill 安装前不在索引里，跑
`--check-engines` 会返回 `refuse: not found in index`（exit 1）——这不是
「不兼容」，是「未收录」。对未收录的候选，按 unclassified → L2-Sandboxed
处置，不要把 exit 1 误读成版本冲突。实测锚（本机 v0.22.7，2026-11-06）：

```bash
python3 ~/.hermes/skills/devops/skill-market-index/scripts/query_skill_index.py \
  --index <index.json> --check-engines skill-market-index
# → ok: skill-market-index engines.hermes '^0.22' satisfied by 0.22.7  (exit 0)
python3 .../query_skill_index.py --index <index.json> --check-engines no-such-skill-xyz
# → refuse: skill 'no-such-skill-xyz' not found in index  (exit 1)
```

### 门 2：engines.hermes 兼容校验（安装前，承接上节）

版本兼容语义沿用上节「engines.hermes 兼容校验（安装前声明门）」的
四分支处置（已声明且满足→放行；不满足/语法非法→拒绝并回复两侧版本；
未声明→警告不拒绝）。trust 门与 engines 门是**两道独立的门**：trust 管
「来源可不可信」，engines 管「版本兼不兼容」，两者都要过，缺一不可。

### 门 2.5：扫描器 BLOCKED 的逐条核实（--force 纪律，v1.3.0 新增）

`hermes skills install -y` 对 community 来源可能返回
`Decision: BLOCKED — community source + caution verdict, N findings`，并列出
规则名（`sudo_usage`、`shell_rc_mod`、`python_os_environ`、`python_subprocess`、
`agent_config_ref`、`allowed_tools_field` 等）。这是模式级告警，不是终审裁决：
findings 常命中 reference/*.md 里的文档示例（教用户装系统依赖的提权命令、
提示把目录加进 shell 启动文件的注释、示例代码里的环境变量读取与子进程调用），
并非可执行路径。处置纪律：

1. **逐条核实，禁止盲 --force**。下载源码包并解包，以 findings 输出的规则名
   为清单，逐规则在源码树 grep 其模式字面量并读上下文，每条归类
   「仅文档 / 声明中的功能 / 可执行风险」：

```bash
curl -sSL -o /tmp/skill-src.tar.gz \
  https://codeload.github.com/<owner>/<repo>/tar.gz/refs/heads/<branch>
tar -xzf /tmp/skill-src.tar.gz -C /tmp
# 对 findings 里每个规则名：grep -rn <该规则的模式字面量> <解包的skill目录>
grep -rn <规则名对应的模式字面量> <解包的skill目录>
diff -rq <安装后的skill目录> <解包的skill目录>   # 完整性回验见第 3 条
```

2. 全部命中为「仅文档 / 声明中的功能」→ `--force` 安装，并在给用户的回复里
   逐条给出归类依据（规则 → 命中位置 → 判定）。存在任一「可执行风险」→ 不装，
   把命中原文位置回报用户再定。
3. **完整性回验（force 后必做）**：安装目录与审查用源码目录逐字节 diff——
   hub 实际下发内容必须与人工审查过的一致；不一致 = 审查作废，重审。
4. 通过后走门 3 三件套。

**Pitfall #3 —「BLOCKED ≠ 拒装，force 成功 ≠ 审查过」**：BLOCKED 是守门
暂停不是终态；`--force` 只是绕过扫描器，不产生任何审查结论。缺逐条归类记录
的 force 安装 = 未过门，与「只跑 install 就报完成」同级违规。同类坑：给本
技能写审查模式清单时，裸字面量清单本身会触发本集群 skill_manage 扫描器
（文档教学文本与可执行内容同判，batch 整体回滚）——技能文本只写模式类名与
「按规则名取字面量」的程序，不内嵌裸字面量清单。

**CLI 硬依赖收尾**：包装 CLI 的 skill（本体只是 SKILL.md + scripts，真正干活
的是配套 CLI）装完 ≠ 可用——「安装这个 skill」包含把硬依赖 CLI 装好并验版本。
用 skill 自带 install.sh 非交互安装（`--yes`；优先选内置 SHA256 校验、从官方
CDN 下载的安装器），装完核对 CLI 版本满足 skill 声明的最低版本；当前 shell
需把 `~/.local/bin` 前插进 PATH 后才能调到。官方安装器往 shell 启动文件追加
PATH 导出属预期行为，向用户说明即可，不算篡改。

### 门 3：安装后核对（落盘 + frontmatter 完整性）

安装命令跑完不等于安装成功。沿用「How to verify」三件套，并追加
frontmatter 完整性核对：

```bash
# 1. 落盘核对：skills list 只列已安装的
hermes skills list | grep <skill-name>
# 2. 文件系统核对：SKILL.md 必须真实存在
ls ~/.hermes/profiles/<profile>/skills/<skill-name>/SKILL.md
# 3. frontmatter 完整性：name 与 description 必须在位（缺任一=索引层
#    不可收录、skill_view 不可加载、挂载注入失败——是坏安装不是慢安装）
head -10 ~/.hermes/profiles/<profile>/skills/<skill-name>/SKILL.md
# 4. 会话内加载核对（终验）
skill_view(name='<skill-name>')
```

**Pitfall #2 —「注册过 ≠ 校验过」**（与 Pitfall #1「tap add ≠ 已安装」同款
句式）：`tap add` 注册了源、`install` 写了盘，都不代表安全门走完了。三个
信号齐备才算过完安装前安全门：① trust 档已定且处置已执行（L1 的人工审
记录 / unclassified 的沙箱试装记录）；② engines 校验有结论（0 放行 /
1 已判明原因）；③ 安装后核对三件套全绿（list 可见 + 文件在位 + frontmatter
name/description 齐全）。只跑过 install 命令就报「安装完成」= 未过门。

## 从 zcode 本地插件包移植 skill（用户点名「抄回来」时）

zcode 的插件目录里带 `.skill` 后缀的包（`~/.zcode/skills/<name>.skill/`）是 Hermes 兼容的 skill 包结构（SKILL.md + references/ 等），可直接移植：

```bash
# 1. 先读包内 SKILL.md 判断内容价值与是否需改写（名字/路径/账号等本机锚点）
head -40 ~/.zcode/skills/<name>.skill/SKILL.md
# 2. 拷入本 profile skills 目录（整目录拷，保留引用文件）
cp -R ~/.zcode/skills/<name>.skill ~/.hermes/profiles/<profile>/skills/
# 3. 终验：skill_view 能加载才算移植成功
```

三条红线：
- **只读 skills 子目录**——zcode 目录下的凭据/key 文件禁碰（集群红线），移植动作不得为读取插件目录之外的内容开先例。
- 用户不点名不主动去抄；「zcode 有个 X 插件」类消息先查实再动手。
- 拷贝后若 SKILL.md 里残留 zcode 专属路径/命令，先改写为本机等价物再交付使用，不做无脑搬运。

## Related skills
- `skill-library-maintenance` — audit/dedup/repair an already-installed multi-profile library.
- `hermes-agent-skill-authoring` — author in-repo SKILL.md files (frontmatter + structure).
- `hermes-agent` (bundled) — the authoritative Hermes CLI reference; consult it first for any CLI feature.
