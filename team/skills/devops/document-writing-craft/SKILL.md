---
name: document-writing-craft
version: 1.0.0
author: hermes-cluster
license: internal
description: "Use when 写党政机关公文/15法定文种/9事务文书、生成或校核GB/T9704国标红头docx、文档去AI味/受控写作/审校校对、或需挂载AI协作输出规范。单技能三层：技艺层(主旨/取舍/STE100受控语言linter)+领域层(文种选择/行文规则/审校清单)+版式层(字体矩阵/OM标签/om2docx转换器)，附AI协作标准手册与语言规范挂载资产，零外部技能依赖。"
tags: [writing, gongwen, documentation, typesetting, controlled-language]
metadata:
  hermes:
    unattended: ok
---

# 公文与受控写作全家桶（document-writing-craft）

单技能整合公文写作三层能力 + AI 协作输出规范。无外部技能依赖，references/ 与 scripts/ 自包含。

## 路由表（先读这行再动手）

| 你要做什么 | 读哪份 |
|---|---|
| 写/改/审党政机关公文（通知/请示/报告/函/纪要等15文种）、事务文书（总结/计划/调研报告/讲话稿等9类）、选文种、过审校 | `references/gongwen-domain.md` |
| 出 GB/T 9704-2012 国标红头 docx、版式校核、OM 标签写法 | `references/gbt9704-layout.md` + `scripts/om2docx.py` |
| 写调研报告/设计文档/交付说明，主旨取舍、去 AI 味、句子受控 | `references/writing-craft.md`；句级机械检查用 `references/ste-zh/` 的 linter |
| 把 AI 协作输出规范挂载到某工具 / system prompt | `references/collab/AI协作标准手册.md`（附录 A 为可直接贴的精简版） |
| 事务文书成稿后量化自检（文种参数/力度词配额/文体族/防偷懒） | `references/gongwen-domain.md` 第九节 + `scripts/gw-qa.py` |
| 写汇报/请示方案/复盘/SOP/README/ADR/CHANGELOG/技术博客（分文体纪律）、排版硬规则、文档即代码 | `references/doc-genres.md` |
| 润色/压缩/改写/换受众——保真契约（六件不可丢/情态阶梯） | `references/writing-craft.md` 十三章 |
| 公文/写作方法论的出处证据档案（gongwen-bifa 收编层） | `references/bifa-archive/` |

**写公文全流程三层全过**：`gongwen-domain.md` 定文种与骨架 → 写作中过 `writing-craft.md` 纪律 → 交付前 `gbt9704-layout.md` 排版出 docx。

## 命令手册（copy-paste 即用）

`<skill-root>` = 本技能安装根目录（Hermes：`~/.hermes/skills/<category>/document-writing-craft`；Claude Code：`~/.claude/skills/document-writing-craft`；其余按实际解包路径替换）。

```bash
# 唯一依赖
pip install python-docx    # 实测版本 1.2.0

# OM 标签 markdown → 国标版式 docx（--check 只打印解析结构不生成文件）
python3 <skill-root>/scripts/om2docx.py 输入.md -o 输出.docx
python3 <skill-root>/scripts/om2docx.py 输入.md --check

# 中文句子受控 linter（stdlib-only；--json 结构化 / --baseline N 存量接入）
python3 <skill-root>/references/ste-zh/scripts/ste-lint-zh.py <文件.md>
python3 <skill-root>/references/ste-zh/scripts/ste-lint-zh.py --selftest   # 自检 20 项

# 纯英文文本才用（中文输入 fail-closed，退出码 2 = 未检查，不当成功）
python3 <skill-root>/references/ste-zh/scripts/ste-lint-en.py <file.md>

# 公文场景体检 linter（gongwen-bifa 收编；18 条规则含公文空话黑名单/充分必要病句/升华句/排比/双否，永不挑情态）
python3 <skill-root>/scripts/gongwen-lint.py <文件.md>            # --json / --baseline N / --disable 规则 / --selftest

# 公文成稿量化自检（stdlib-only；--genre 逐项对照 / --match 猜文体 / --final 清稿终检，rc=1 有硬冲突）
python3 <skill-root>/scripts/gw-qa.py 成稿.md --genre 调研报告
python3 <skill-root>/scripts/gw-qa.py 成稿.md --match
python3 <skill-root>/scripts/gw-qa.py 成稿.md --final
python3 <skill-root>/scripts/gw-qa.py --list

# om2docx 特定格式回归（信函/命令/纪要 + 通用红头，29 项读回断言；需 python-docx 环境）
python3 <skill-root>/scripts/test-om2docx.py
```

## 安装验证（装完跑一遍）

```bash
python3 <skill-root>/scripts/om2docx.py --help          # rc=0
python3 <skill-root>/scripts/gw-qa.py --list                 # rc=0，7 文体
python3 <skill-root>/scripts/gongwen-lint.py --selftest      # rc=0，公文 linter 自检
python3 <skill-root>/references/ste-zh/scripts/ste-lint-zh.py --selftest  # rc=0，20 项
```

## AI 协作规范挂载（references/collab/）

| 场景 | 用法 |
|---|---|
| 单机 AI 工具（Claude Code/Codex/Gemini CLI 等） | 取手册**附录 A** 精简版全文贴进其规则文件（`~/.claude/CLAUDE.md`、`~/.codex/AGENTS.md`、`~/.gemini/GEMINI.md` 等，手册第五部分有完整挂载点表） |
| 多 agent 集群 | 用 `collab/language-standard.md`，各 agent 规则文件加一行引用，禁全文内联（防漂移） |
| system prompt 注入 | `collab/style-charter.md` 为 10 条受控写作条款，按 `<!-- style-charter:v1 -->` marker 整块注入 |

## 红线（全层适用）

- 严禁处理涉密文件（涉密公文不上 AI，线下处理）；政治表述拿不准标「待核」交人工，禁猜。
- 生成的发文字号/机关名/日期占位符（××）显式保留交用户替换，禁编造真实值。
- 信函/命令/纪要三种特定版式毫米级线位（标志 30/20mm、页底线 20mm）由磅值近似，正式发文前 Word 打印预览微调（`/omnimesh-Layout` 声明版式，参数见 gbt9704-layout.md）。
- 公文语体豁免：「一、二、三」金字塔与「一是二是三是」句式属合法公文结构，去 AI 味只清渲染词不清结构。

## 分层依据

文种表源《党政机关公文处理工作条例》（中办发〔2012〕14号）受权发布稿；版式参数源 GB/T 9704-2012；语言/审校口径融合主流公文 AI 产品公开功能对照（新华妙笔/公文精灵/浪潮/方寸）与校对界公开材料。
