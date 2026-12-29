---
name: rd-analyze
description: 需求分析——知识检索 + 代码 explore，产出模块级需求摘要
version: 1.0.0
platforms: [linux, macos]
metadata:
  hermes:
    unattended: ok
    tags: [rd, analyze, research, knowledge]
    related_skills: [verify-prd, rd-clarify, rd-decompose]
---

# /rd:analyze — 需求分析

> **对应文章命令**：`/rd:analyze`（需求分析，对需求进行分析并产出模块的需求摘要）
> **触发**：clarify 完成后，需要深入分析需求时
> **作用**：把需求拆解到模块级别，产出应用级需求摘要

---

## 一、触发场景

- clarify 完成，无 blocked 项
- 需求涉及多个模块/应用
- 需要评估影响范围和实现路径

---

## 二、工作流

### 2.1 分析步骤

1. **知识检索**：按 `ROUTING.md` 加载相关 KB 入口
2. **代码 explore**：读取相关代码入口，理解现状
3. **影响分析**：列出受影响的接口/消息/状态/字段/规则
4. **模块拆解**：按应用/模块拆解需求

### 2.2 输出

```markdown
# rd-analyze 报告 — <任务标题>

## 需求摘要

<一句话描述需求>

## 影响范围

| 模块 | 影响类型 | 变更内容 | 风险 |
|---|---|---|---|
| <模块1> | 新增/修改/删除 | <具体变更> | <风险评估> |

## 应用级需求摘要

### <应用1>
- **目标**：<本应用的目标>
- **非目标**：<本应用不涉及的场景>
- **影响**：<接口/消息/状态/字段>
- **知识入口**：<applications/<app>.md>
- **代码入口**：<具体路径>

## 建议下一步

- `/rd:decompose` 拆应用级 requirement
```

---

## 三、验证清单

- [ ] 已按 ROUTING.md 加载相关 KB
- [ ] 已读取相关代码入口
- [ ] 每个应用有明确的目标/非目标/影响/入口
- [ ] 风险已评估

---

## 变更历史

| 版本 | 日期 | 变更内容 | 变更人 |
|---|---|---|---|
| 1 | 2026-08-25 | 初版 | orchestrator |
