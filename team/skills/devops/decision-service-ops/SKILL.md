---
name: decision-service-ops
description: 查本地决策服务(:8000)引擎身份/变体选型/实例运维时用：本机证据优先于公网检索。
version: 1.0.0
metadata:
  hermes:
    unattended: confirm
    tags: [decision-service, slux, engine-identity, variant-selection, ops]
---

# decision-service-ops — 本地决策服务身份核查与变体运维

## 何时用

- 回答「现在决策用的是哪个模型/变体」类身份问题
- 为 :8000 换权重/变体，或评估要不要加 AutoThink 离线仲裁实例
- 决策服务健康排查、LaunchAgent 常驻运维

问句设计、choice/noul/score 三原语、模板与输出口径不归本 skill——看 default
profile 的 `clef-jev`（本 profile 只读可 skill_view）。

## 铁律：身份问题先查本机，再查公网

内部部署对公网检索不可见。把「公网搜不到」当「不存在」会错判现场。

**bootstrap EIO 5 = label 在 disabled 表**（2026-12-05 实锤）：`launchctl bootstrap` 报
`5: Input/output error` 时先 `launchctl print-disabled gui/501 | grep <label>`——disabled
label 的 bootstrap 必报 EIO，`launchctl enable gui/501/<label>` 翻转后重跑即过。同族服务
（serve/autothink-serve）当年被一起 disable，「launchctl list 无条目 + 端口空」是 disabled
表象，勿据此判僵尸（本机 startlux27-serve 曾被误删后从存档恢复）。plist provenance xattr
是系统级安全属性，新写文件也会带，与 EIO 无关，勿清。
回答引擎身份的证据链，按序取：

1. `curl -s -m 5 http://127.0.0.1:8000/health` — `model`/`kind`/`think_mode` 字段直接给答案
2. `launchctl list | grep -i lux` — 常驻服务与 PID
3. LaunchAgent plist 的 `ProgramArguments` — 权重路径、backend、端口的最终事实
4. hindsight 记忆 + `~/.hermes/logs/startlux27-requests/` 请求记账（可算分歧率的对照臂）

公网只用来补官方基准与文档，不判本机在跑什么。

## 架构现状（以 health 实测为准，勿信本节旧值）

- 在线决策权 = 主 LLM；:8000 只收异步评估请求（fire-and-forget 落账，
  `SLUX_SHADOW_OFF=1` 关闭），不阻塞任何热路径
- 写入时现役：StartLux-Decision v1.1 27B-Instant MLX-4bit，
  LaunchAgent `ai.hermes.startlux27-serve`。权重单份在 nvme（`~/.hermes/models` 是指向
  `/Volumes/YOURVOLUME/hermes-models/` 的 symlink，内置盘并无第二份）；nvme 清理曾连权重
  一起删光（`mdfind -name` 全盘零副本），已 `hf download` 重下恢复——凡「记录说双份/
  已存档」不作数，删除性清理后必须 `mdfind -name '<模型名>'` 实测，零副本直接重下
- 已退役归档：clef-9B / clef-27B / slux-9B（nvme 冷存档区，含 manifest 与评测结果）
- 盘上无 AutoThink 权重（原 lm-studio-model 存放路径已随 nvme 清理消失，要用需
  按「部署三层损坏与恢复」重下）。判定变体看 config.json：无
- 盘上未部署：27B AutoThink MLX-4bit（2026-10-19 下载，
  15GB，17/17 文件与 HF rev 0049c33f 字节级一致）。判定变体看 config.json：无
  `jev_prompt_attention:"bidirectional"` 即 AutoThink（因果注意力）；其
  `decision_config.json` 无 `auto_think` 块属正常（引擎内置默认，serve 选项或
  auto_think 块可覆盖）。启动：`~/.venvs/startlux/bin/startlux-decide serve --model
  <上述路径> --backend mlx --port <非8000> --request-log <目录>`，发布配置 gate 0.9。
- 请求契约 `/v1/systemone`，与上游 jev 逐字兼容

## 「上游发布了新版本」请求的判别（升级前必做）

先判发布物类型，再定本机动作——引擎新版 ≠ 模型新版：

1. 模型有无新版：HF org 的 models 页看目标仓 `Updated` 时间戳，与 release 新闻对照
2. 引擎是什么平台：GitHub repo README 的 Installation 表（OS/GPU/驱动栏）

实测判例：StartLux-Prism 是 Linux + NVIDIA GPU（CUDA 12/13，Ampere+）专用推理引擎；
macOS Apple Silicon 只能跑官方 `startlux-decide` 的 MLX 后端。两者 `/v1/systemone`
契约相同，引擎换代不换契约。引擎发布不伴随新模型时，本机动作 = 部署链路健康检查
（下节），不是换模型——向用户汇报时先讲清这个区分再动手。

## 部署三层损坏与恢复（权重/venv/服务独立检查）

三层各自会坏，先分层确诊再动手：

- **权重层**：`ls -laL ~/.hermes/models/` 实测（symlink 断链时裸 `ls -la` 只显示链接
  本身、空输出易误读为空目录）；全盘找副本 `mdfind -name 'StartLux-Decision'`，零副本
  就重下
- **venv 层**：跑 `~/.venvs/startlux/bin/startlux-decide --help`；报 `bad interpreter`
  = shebang 指向已删路径。读 `pyvenv.cfg` 拿 python 版本与创建工具，同位置重建：
  `uv venv ~/.venvs/startlux --python 3.12 --clear` +
  `uv pip install --python ~/.venvs/startlux/bin/python -e '<repo>.[mlx]'`
  ——同位置重建保证 LaunchAgent plist 的 ProgramArguments 引用路径不变，无需改 plist
- **服务层**：launchctl list 无条目 + 端口空 ≠ 僵尸，先查 disabled 表（见铁律节）

恢复顺序（引擎源码 `~/workspace/research/startlux-clef-20261017/Startlux-Decision`，
MLX extra 见其 pyproject）：

1. `git pull --ff-only` 拉引擎最新
2. venv 同位置重建（上法）
3. `hf download startlux-models/<模型repo> --local-dir /Volumes/YOURVOLUME/hermes-models/<模型名>`
   ——下载目标必须 nvme；内置盘剩余空间小，16GB 级权重勿落内置盘
4. 起服务前校验：config.json 的 `jev_prompt_attention` 标志与目标变体一致 +
   `decision_config.json` 在位（缺它 serve 直接报 no decision_config.json 退出）
5. `launchctl enable gui/501/ai.hermes.startlux27-serve` +
   `launchctl bootstrap gui/501 ~/Library/LaunchAgents/ai.hermes.startlux27-serve.plist`
6. health 200 后再发一发 `/v1/systemone` 实测请求，拿到 answers 才算恢复完成

## API 变体行为（易踩）

- Instant 权重对带 `think_mode: auto/always` 的请求回 422；`gate`/`mix`/
  `think_budget` 被接受但无效。要思考能力必须另起 AutoThink 权重的独立实例，
  不能对 Instant 发 think 字段。
- AutoThink 的思考是采样生成（按请求 settings+seed），不可复现；延迟可达百秒级；
  MLX 后端单 call 串行，思考请求会阻塞后续排队 → 永不进同步热路径，只做离线仲裁。

## 变体选型

详见 `references/variant-selection.md`（分数/分域/量化损失/旋钮权衡全表）。
核心规则：要「读」的题（路由/分类/归因预判）用 Instant；要「算」的题（规则核对、
对账复核、排班冲突这类对比对题形）才值得起 AutoThink 离线实例。AutoThink 关掉
思考后的单遍读出比 Instant 更弱——它不是「更好的 Instant」。

## 与 default profile clef-jev 的分工与欠账

- 分工：clef-jev 管怎么问（问句设计/模板/输出口径/安全纪律）；本 skill 管问谁、
  换谁、怎么跑（引擎身份/选型/部署运维）。
- 欠账：clef-jev 的 SKILL.md 仍写「clef-flash-4bit」「替代主 LLM 自评」及
  「决策回执落 clef-decisions.jsonl」，与现状不符——需在 default 前台会话
  （`hermes -p default`）patch 其标题、前置检查与请求契约的 model 字段后，
  同步删本节欠账说明。
