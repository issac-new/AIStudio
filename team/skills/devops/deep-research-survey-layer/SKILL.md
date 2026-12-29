---
name: deep-research-survey-layer
description: Use when 深度调研存量主题。综述定位矩阵是硬验收项，增量层+交叉共识+缺口对照四步。
version: 1.0.0
metadata:
  hermes:
    unattended: ok
    tags: [devops, research, methodology, fusion]
---

# 存量主题深度调研：综述层强制覆盖（deep-research-survey-layer）

> 背景：用户验收口径实证——「广泛深入调研某主题」的交付**必须含综述层全覆盖**；只报技术栈/系统不报综述矩阵会被判「调研不完整/不够」并要求返工（同会话两次连续返工实例）。
> 与 default profile 的 `research-methodology`（通用清单）和 `incremental-repo-research`（仓库级 delta）互补；本 skill 管主题域调研的综述层纪律。

## Procedure（四步，顺序执行）

1. **先查融合史再定增量**：hindsight_recall + search_files 既有调研目录（`~/.hermes/shared/research/`、`~/workspace/research/`）。主题已有本机全景/融合报告时，新报告定位为**增量层**——头部显式声明「只收新证据」+ 指向基线报告路径；禁重复铺陈已收结论。
2. **综述定位矩阵是必交付物**：单独设计综述检索式（"survey X taxonomy arXiv <年>" × 多变体，不能只靠技术栈检索副产品带出），检索该领域近期全部综述（宜 ≥8 篇，含 Preprints/TMLR 非 arXiv 源），列矩阵：规模/组织轴/一句话核心贡献。单列**「矩阵共同盲区」**——综述集体不谈的缺口（典型：成本量化、失败复现、治理度量）是本机报告的差异化价值。
3. **交叉一致结论才算共识**：单综述观点一律标「单源」；≥2 篇独立综述同向的提为交叉共识（编号 C1..Cn 附源号），方案的每个 P0/P1 项至少追溯到一条 C 结论或一处本机实测缺口。
4. **缺口对照表收尾**：综述共识 × 本机现状逐项对照，三判定——真缺口/半缺口/已覆盖；**已覆盖项显式写「维持」**，防后续 session 重复融合（本集群 RSI 主题已四波，无此表必重复）。

## Pitfalls

- **只检索技术栈不检索综述 = 返工**：综述层检索式必须独立设计，不能从技术栈检索副产品里拼。
- **增量层不声明基线会被判重复劳动**：每节新证据显式标注「对 <基线日期> 基线的修正/新增」，否则读者无法区分新旧。
- **多源数字链按时间线校验**：同一指标多源演进（官方博客 80% → S-1 申报 90%+）单调校验后引用，禁拿旧值当现值。

## 已有主题速查（持续积累）

- `references/rsi-survey-landscape.md` — RSI/AI4AI 12 篇综述矩阵 + 五条交叉共识 + hermes 缺口对照（RSI 主题调研先读免重检索）。

## 跨 profile 合并候选（告知 curator）

`harness-fusion-patterns`（default profile）「融合工作流」步 0 与本 skill Procedure 同源——该 skill 本 session 无法经 skill_manage 修改（跨 profile 符号链接拒写），待 curator 侧合并。
