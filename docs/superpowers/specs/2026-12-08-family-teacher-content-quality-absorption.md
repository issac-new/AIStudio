# k12edu 团队内容质量能力吸收（L042）：互动教材设计法 + 插图块 + rules.md 接线修复

> 状态：已实施，实测结果在「验证」。
> 吸收总账：L042（表二新增 P160、P161；原拟 L041，与同日 FDE 批撞号退让改 L042）。
> 来源：`~/.hermes/shared/research/20261208-family-teacher-content-quality-absorption/REPORT.md`；两篇文章全文与一手核验材料见该目录。
> 基线：`origin/main` `41550636a`；本批在 worktree `feat/k12edu-content-quality`。

## 变更

吸收两篇文章（Claude-Code-Game-Studios 工作室编排 + 3D 互动教材设计法）的方法，落到 hermes 智能体团队的 k12edu 家庭教师团队，目标：给孩子和妈妈的材料、游戏、知识科普能输出高质量内容。

### 三个决定性发现

1. **文章的方法值得收，但要按本队屏幕纪律改落地形态。** 第二篇的「3D 互动教材」不能照搬成给孩子独自玩的屏幕内容——本队 context-aware-rules.md 明确：孩子侧屏幕限家长陪同+限时，交互一律优先翻译成实物等价物。故吸收重点是设计方法（先预测再动手、数值用公式算、每课列学习目标、孩子自己读数归纳），不是照搬 3D 形态。
2. **各 profile 的 `rules.md` 此前不进系统提示词。** 实证：上游代理代码无加载逻辑；k12edu-orchestrator / k12-character 真实请求转储里 rules.md 独有片段（如「传递的C」）出现 0 次，而 SOUL.md 独有片段命中。即写在 rules.md 的大量行为纪律模型看不到。本轮修复：七份 SOUL.md 各加一行显式「读取 rules.md」引用（该通道已验证生效——SOUL 经上下文文件加载）。
3. **内容技能的验收缺「存证据」与「数值用公式」两条铁律。** 本队已有「模型自述不算，只信工具输出」（family-ops）与四步验证（custom-learning-apps），但没有「实跑存截图到 evidence/」的机械动作，也没有「数值由公式算、关键时刻取准」的约束——恰是两篇文章各自最硬的验收方法。

### 交付（按裁决矩阵，10 条机制吸收）

| 机制 | 落点 |
|---|---|
| 严谨度三档默认最轻（M5） | `~/.hermes/skills/k12edu/k12-lesson-design/SKILL.md` 新增「严谨度三档」节 |
| 实跑存证据才收（M6） | lesson-design 与 custom-learning-apps 各加「实跑+存证据」铁律，定 evidence/<日期>/ 路径 |
| 先预测再动手对照课本结论（M10/M13） | lesson-design「内容质量四新法」第 1 条 + 探究三步块 |
| 数值用公式算关键时刻取准（M11） | lesson-design 四新法第 2 条 + custom-learning-apps 补数值一致性 |
| 步骤可错错有后果（M12） | lesson-design 四新法第 4 条 |
| 每课列学习目标先问题后概念（M15） | lesson-design 四新法第 3 条 |
| 抽象量配身体/家里量一量挑战（M16） | lesson-design 四新法第 2 条 |
| 家长陪同探究页形态（M14，改场景） | custom-learning-apps 注明产出定位（家长陪同），与 lesson-design 可打印材料分工 |
| 无图形渲染文字可用（M17） | custom-learning-apps 验收第 5 条：关图形渲染读一次文字层 |
| 插图块接 apikey-image-gen（P161 裁决接通） | 渲染器 `k12-renderer` 三处加 image 块（html/docx/documents）+ theme.css + lesson-design 用法节 |

rules.md 存量缺陷修复（发现 2）：七份 SOUL.md 各加一行「读取 rules.md」显式引用（实证可验通道）。

### 明确不做

- 不照搬游戏工作室的 49 角色/74 命令/62 模板/三引擎班组（依附游戏公司语境，与本队七人家庭教师团队不同构）。
- 不搬运任何上游代码、文字、插图、声音或数据；Livebook 教材 PDF 与课本页图（人教社版权）不搬；Every Joule 原仓无 LICENSE 不复用。
- Electronics 101 / Designed to Scale 两站不开源，不吸收其代码或内容。
- 不接 ej-skill 的 PolyForm-NC 引擎（P160 记档待定，2027-01-06 回看）。
- 不改 dispatcher / 模型路由 / 网关；不动 config.yaml（受生成器管辖）。

## 决策记录

| # | 决策 | 理由 | 类型 |
|---|---|---|---|
| D1 | 屏幕类内容一律转译为「家长陪同+限时」探究页或实物/可打印，不照搬整屏 3D | context-aware-rules.md 屏幕纪律；孩子侧屏幕仅陪同限时 | UserChallenge（用户裁决「家长陪同探究页」） |
| D2 | 行为纪律落到已验证生效的通道（技能本体 / SOUL.md），不靠 rules.md | rules.md 实证不进提示词；技能经 skills_pinned 进 Skills 段、SOUL 经上下文文件加载，均已验证 | Mechanical |
| D3 | 插图块接通 apikey-image-gen | 已挂 7/7 profile、经 Web UI 生图合规、补上教案长期无图的缺口 | UserChallenge（用户裁决「接通生图」） |
| D4 | rules.md 存量缺陷本轮一并修（SOUL 加引用行） | 用户裁决「一并修」；改 SOUL 是唯一实证可验的轻量通道 | UserChallenge（用户裁决） |
| D5 | 严谨度默认取最轻档 | 上游实验：标准档 30 份文档 58 分钟盲评垫底，极简 1 份开工默认最好 | Mechanical |
| D6 | 记档待定 ej-skill 引擎（P160）与插图块升级路径（P161），不本轮做 | 引擎许可 PolyForm-NC 场景待评估；插图块先接通现有生图 | Mechanical |

## 验证

### 验收判据

- 渲染器 image 块：HTML 出 `<figure><img><figcaption>` 且相对 src 解析为绝对路径；docx 打包真实图片媒体；图片缺失时 docx 退化占位文字不崩；未知块类型不崩。
- lesson-design 含四新法、严谨度三档、插图块用法；custom-learning-apps 含实跑存证据与无图形渲染校验两条。
- 七份 SOUL.md 各含「读取 rules.md」引用行，且插入位置在身份靠前（提示性纪律标记后）。
- 宿主 soul_integrity 镜像仓能把 SOUL/rules/技能 md 纳入版本化。

### 实测结果（本批实施后回填）

- **渲染器 image 块端到端**：测试 lesson.json（相对路径 `images/test.png`）经 `render_all.sh` 渲染，HTML 输出 `<figure><img><figcaption>`、`img src` 解析为 `/private/tmp/.../images/test.png`；docx `unzip -l` 见 `word/media/image1.png`（真实 PNG 内嵌）。✓
- **变异探针**：注入未知块类型 `{"type":"totally_unknown"}`，渲染不崩、正常产出 docx+html。✓
- **图片缺失降级**：docx 对缺图退化占位文字（代码路径 fail-soft）。✓
- **七份 SOUL.md**：各含「规则文件」引用行，行号 13/20/22/21/20/20/21（紧跟各份「提示性纪律」标记），markdown 标题结构未破坏。✓
- **守门**：`team/tests/test_internal_process_ids.py` 全过（k12edu/学科名/家庭称呼零命中未破坏）。✓
- **基线回归**（worktree，`npm run regress -- --axis vitest`）：1348 文件 11659 用例全过、0 失败。✓

```bash
# 复跑入口（渲染器测试）
RENDERER=~/.hermes/profiles/k12edu-orchestrator/scripts/k12-renderer
# 用任意含 image 块的 lesson.json：
bash "$RENDERER/render_all.sh" lesson.json out_dir
# 守门与回归
python3 -m pytest team/tests/test_internal_process_ids.py -q
```

### 未覆盖与待裁决

- **效力待实战**：四新法与严谨度三档成色为「语义落地」，待第一份真实内容产出后回填效力（elle 首次实战）。
- **P160**：ej-skill PolyForm-NC 引擎能否在陪同+限时场景下作为「家长陪同探究页」生成器，2027-01-06 回看。
- **P161**：lesson.json 插图块接 apikey-image-gen 的实跑（经 Web UI 生一张图嵌进教案），本批打通了渲染通道，首次真实生图待有内容需求时执行。
- **rules.md 修复为「实证级」**：SOUL 加了一行读取提示，模型是否稳定照做待实战观察；根治（让 rules.md 本身进提示词）需改上游或网关，超出本批范围，已上报。

## 设计文档影响

- DESIGN_SYNC: none
- 理由：本批落在宿主 k12edu 团队的技能与身份文件（`~/.hermes/skills/k12edu/`、`~/.hermes/profiles/<k12>/`），不进 AIStudio 仓 `team/` 公开分发副本（家庭域守门）；未触及整合正本（`docs/DESIGN.md`）与数字总账的任何口径。宿主侧版本化由 soul_integrity 镜像仓承担。
