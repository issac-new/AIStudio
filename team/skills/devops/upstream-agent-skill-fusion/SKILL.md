---
name: upstream-agent-skill-fusion
description: "融合上游 agent 工具/skill 进 Hermes：调研→裁剪安装→hermes 化→Exercised 验收。"
version: 1.3.0
metadata:
  hermes:
    unattended: confirm
    source: archify 融合（2026-09-01）实战蒸馏；REAP 融合补强（fleet 拓扑/Resolver 注册/yaml 对账）
    tags: [devops, skill-fusion, open-source, integration]
    related_skills: [open-source-architecture-research, deep-research-workflow]
---

# 上游 agent 工具/skill 融合落地（upstream-agent-skill-fusion）

首轮实践：tt-a1i/archify v2.16 → `~/.hermes/skills/devops/archify`（2026-09-01，全链 Exercised）。
区别：`open-source-architecture-research` 管**调研**，本 skill 管**调研后的落地改装与验证**。

## Workflow（7 步）

### Step 0: 同域查重——默认合并进既有技能，不建平行技能
调研后、安装前先盘本机同域技能：`grep -rl "<领域关键词>" ~/.hermes/skills/*/*/SKILL.md` + skills_list 扫 description。
- 命中同域技能 → 默认动作是**合并**：上游运行时资产整体降级为既有技能的 `references/<name>/`，上游触发词并入其 frontmatter description，正文加分层/分节索引——不是新建平行技能。
- 「多技能入口+互指分工表」不是融合是散落（用户裁决：合一>散落，「不要搞太多的同类技能」）——N 个同域入口 = N 次加载 + N 处版本漂移。仅当上游能力与既有技能正交（不同任务类）才新建独立技能。
- 合并的具体执行步骤见 `skill-library-maintenance` Mode 5。

### Step 1: 获取源码（tarball 优先）
```bash
# 默认首选 codeload tarball（git clone 即使网页可达也可能协议卡住 exit 124；实测 2026-09-01）
curl -sSL -m 120 -o /tmp/X.tar.gz https://codeload.github.com/<owner>/<repo>/tar.gz/refs/heads/main
tar -xzf /tmp/X.tar.gz && mv <repo>-main /tmp/X-src
```

### Step 2: 调研核心机制
读 SKILL.md / DESIGN.md / references / 主入口源码，产出 6 维报告（架构/能力/工作流/独有特性/技术栈/融合评估）。

### Step 3: 真机验证关键机制（在源仓库目录里先跑）
工具自检（doctor/health）→ guide/最小 case → **用本集群真实素材跑端到端**（不要跑它自带的 hello-world 就当验证了）。

### Step 4: 裁剪安装

**先判上游形态再定落点**（2026-12-01 AboutSecurity 融合增补）：
- **工具型**（带 bin/renderers/运行时代码）→ 按下方裁剪装进 `~/.hermes/skills/<类目>/<name>/`。
- **内容库型**（纯 SKILL.md 集合 + 数据资产如字典/漏洞库/payload，无运行时代码，体量大）→ **不装技能板**（几百个 SKILL.md 会稀释 prompt 索引、干扰 skill 治理）：实体落 `~/.hermes/shared/arsenal/<Name>/`（保留 .git 供 `git pull --ff-only` 增量更新，索引 SKILL.md 记基线锚 commit），建**单个索引技能**（SKILL.md 写定位/纪律/与存量分工表 + references/ 三轴索引 + scripts/ 检索脚本），Resolver 按 `is_broad_knowledge: true` 注册。先例：`anthropic-cybersec-skills-index`（571 英文技能）、`hack-team/aboutsecurity-arsenal`（249 中文技能+664 漏洞+367万行字典）。
- **license 必查**：`gh repo view <o>/<r> --json licenseInfo` 为 null 时，SKILL.md 硬规则写明「仅限本机内部使用，禁入公开仓」。

```bash
# 目标：~/.hermes/skills/<类目>/<name>/
# 先 grep bin/renderers 对要裁目录的引用（path.join(skillRoot,'scripts/…') 模式），精确补齐必需文件
# 保留运行时必需：bin/ renderers/ schemas/ examples/ references/；裁 test/ migrations/ 构建链
```

**落点共享拓扑先查再写**：`readlink ~/.hermes/profiles/<p>/skills/<category>`——多数 category（devops/cybersecurity 等）是各 profile 软链到 `~/.hermes/skills/<category>` 的**单物理副本**，写一处即全 fleet 生效。禁止逐 profile rm+ln「广播」——那是硬链时代的旧方案，会把软链替成分叉副本制造版本漂移；inode 跨 profile 相同≠硬链（软链穿透 stat 同样同 inode），以 readlink 为准。验收三件套：readlink 指向共享区 + 全 profile 路径 md5 `sort -u | wc -l == 1` + `os.path.samefile()` 核对双路径同 inode。例外：个别 profile 是 REAL-DIR 不挂共享，装前先查 readlink。

### Step 5: hermes 化 SKILL.md
- 上游正文原样保留；顶部加「Hermes 使用纪律」段（产物落盘位置/禁联网开关/验收证据进 metadata/修复循环上限）
- frontmatter 加 `metadata.source`（上游+版本+日期）与 `related_skills`

### Step 5b: 接入派工面（技能要进 hack 团队作业流时必做）
hack 看板派单前跑确定性 Resolver（`_shared/scripts/resolver_cli.py`，读 `skill_routing.json` 词典）——技能不注册=Resolver 路由不到=装了白装。按既有条目 shape（name/phase/target_type/technologies/task_types/aliases/is_broad_knowledge/input_format）加一条，aliases 覆盖中英触发词并含任务描述常用口语。验收入典：`resolver_cli.py "<典型任务描述>" --json` 的 primary 或 supports 命中新条目才算接通。

### Step 6: Exercised 级验收（必做）
新装目录里重跑 Step 3 的端到端（不是源仓库目录！）：工具自检 + 真实素材产物 + 工具自己的 receipt/自检输出当证据，
样例与产物落盘 workspace（`research/<name>-fusion/`）。仅「文件在/能 skill_view」是 Wired 不是 Exercised。

## Pitfalls

### 1. 裁剪目录后必须端到端冒烟——缺依赖会伪装成内容错误
裁 test/scripts 等目录前 grep 运行时被引用的文件精确补齐；装后必跑自检+一例端到端。
实测（archify）：漏掉 `scripts/check-render-output.mjs` 后 validate 报无分类 `artifact/check-failed`，
看似图质量问题实为 checker 缺失。**判据：无分类/无诊断的错误先怀疑基础设施缺失，再怀疑内容。**

### 2. 上游自带联网行为必须先禁
融合前 grep update-check/telemetry 路径，找禁用开关（env 形如 `ARCHIFY_UPDATE_CHECK_DISABLED=1`）
写进纪律第一条，每条命令带 env 前缀示范。渲染期不做网络抓取的 fail-closed 行为保留并注明。

### 3. 产物落盘纪律
工具产物一律写 kanban 任务 workspace 绝对路径（禁 /tmp、禁 scratch——D7 事故纪律）；
交付物进 `kanban_complete(artifacts=[...])`。

### 4. 与既有工具互补不互斥
新工具与集群已有的同类能力（如 mermaid 文本图）写清边界：文本可 diff 的场景保留，
对外交付/高展示走新工具。不重复造同一场景的两条互斥路径。

### 5. PyYAML 整文件重写 profile config 后必做键集对账
融合常需给 profile config.yaml 加段（如 MCP 注册）——`yaml.safe_dump` 整文件重写会静默洗掉注释与非常规字段且不报错。写后用**未触碰的兄弟 profile config** 对比 top-level key 集合，lost/gained 必须为空才放行；不对账发现不了，发现时已是下游故障。

### 6. Python 工具/MCP 包的隔离安装与发布产物同源核验

第三方 Python 工具/MCP server **禁止装进 Hermes 托管 venv 或 Homebrew 全局 Python**（依赖解析会污染主 agent 运行时）：

- **独立 venv**：`uv venv --python /opt/homebrew/bin/python3.12 ~/.hermes/tools/<name>-<ver>/venv`（Homebrew Python 的 `python -m venv` 可能因 ensurepip 退出 1，换 `uv venv` 直接绕过；无需强求重建 `.pth`）。
- **lock 当约束而非全量清单**：上游 lock 若含 torch/docling/CUDA 等重型传递依赖，核心安装用 `uv pip install -c requirements-lock.txt <wheel> pytest pytest-asyncio`，**禁 `-r` 全量安装**；浏览器/解析 extras（如 `[browser-capture]`）按需追加；测试收集若报缺 `setuptools` 等构建期包，从同一 lock 的 pin 版本补装。最后 `uv pip check` 并记录 venv 磁盘占用。
- **浏览器按需最小装**：只需无头渲染时优先 `python -m playwright install chromium-headless-shell`（比完整 Chrome for Testing 省数百 MB）。注意上游 pytest 若用 `Path(pw.chromium.executable_path).exists()` 自检浏览器，查的是完整 Chrome 主二进制——只装 headless shell 时测试会 SKIP 但 `render="always"` 实际能跑通，判浏览器可用性以真跑 `render="always"` 冒烟为准，别为消 skip 盲目下完整 Chrome。
- **发布产物与源码同源核验后再写 file:line**：先从 GitHub Release API 的 asset `digest` 核对 wheel SHA256，再比对 wheel 内 `.py`/数据文件与对应 tag tarball 解压文件的 SHA256（全量或按引用文件逐一 diff）——确认二者同源后，引用 tarball 的行号才代表发布包行为。若 wheel 比 git HEAD 旧，报告头同时写明 tag、commit SHA 与 wheel SHA256。
- **Exercised 验收走干净环境**：每次运行加 `env -u PYTHONPATH -u VIRTUAL_ENV` 并显式指定工具私有状态目录环境变量（指向持久层，不落 `/tmp` 或 scratch）；MCP 验收必须真跑 stdio `initialize` + `list_tools` + 至少一个正反业务 `call_tool`，不能只看 console script 存在或 `--help` 能跑。

## Reference Files

| File | Content |
|------|---------|
| `references/archify-fusion-case.md` | archify 融合实测全记录：语法要点（grid/layout 位置/authored id）、5 轮修复收敛、装后两坑、样例路径 |
