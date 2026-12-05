---
name: orchestrator-dispatch-lessons
description: "Use when T2/T3 授权放行、同秒多卡 spawn 崩溃、中文主体测绘派卡：orch 实测修正。"
version: 1.0.0
metadata:
  hermes:
    tags: [kanban, human-gate, crash, passive-recon, orchestrator]
    related_skills: [kanban-decision-gate-dispatch, kanban-worker-crash-triage-orch, security-domain-delegation, orchestrator-lessons]
---

# Orchestrator 派工运维实测修正（default 母本为准，本件补 delta）

> 三个母本 skill 在 default 库，本 profile 经 symlink 只读：授权登记流程看 `kanban-decision-gate-dispatch`，
> 崩溃定类看 `kanban-worker-crash-triage-orch`，安全派卡看 `security-domain-delegation`——
> 流程以母本为准，本件只存 orchestrator 亲历实测后母本尚缺的修正条目；改母本条目留给前台 default 会话。

## 一、HumanGate 授权登记修正（母本：kanban-decision-gate-dispatch）

- **store 顶层是 entry 列表不是 dict**：登记前先读一条既往成功 entry 照抄字段全集（含 grant 子块）作模板、只换值——按猜的 schema 重造顶层结构必返工。
- **登记后 revision_mismatch 先查卡态再定动作**：mismatch 且卡已 running（事件有 spawned/worker_bound）= 授权已被消费、派发已成功。登记时指纹是 ready 态，派发后行已变（status 在指纹向量里），事后校验必然 mismatch——这是成功噪声：勿重登记、勿误判登记失败。真需 repin 的情形是卡仍在 ready/blocked 而行被 tick 动过。
- **验证必须带网关侧 HERMES_HOME**：不带 env 的验证进程读到 profile 级 store，报 missing_grant 属验证侧假象，不是登记没写进去。

## 二、同秒多卡 spawn 瞬态崩溃家族（母本：kanban-worker-crash-triage-orch）

- **一次 spawn ≥2 张卡、各崩一张且文本互异**（「无法保存此对话…磁盘/数据库占用」＝会话库写锁竞争；「Kanban owner refused: execution unknown; retained by owner」＝归属仲裁竞争）＝spawn 瞬态竞争家族，一次性故障，dispatcher 自动 retry 即自愈。采证排除硬件级（df、state.db quick_check、lsof——持锁者=网关属正常）后等 retry；同因连败 ≥2 才错峰放行，勿首崩就干预。
- **崩溃重派的进度损失按产物时间线判，不按崩溃次数估**：workspace 为持久 dir 时新 run 续写同目录，证据文件 mtime 连续＝进度未断。心跳停更但产物仍在新增＝长工具调用在途非卡死（母本三信号同族，产物面最硬）。

## 三、中文主体测绘派卡锚定纪律（母本：security-domain-delegation）

- **主域锚定走 ICP 备案镜像，不走品牌英译名**：中文主体（尤其金融/持牌机构）的运营主域常与英译名域无关——先备案镜像反查主体全称拿备案号清单（-1/-2 后缀即名下域名），再 whois 注册人全称逐域确权；英译名族无确权一律存疑。归因红线：注册人隐藏＋与已知抢注人相邻秒注册＝不采信，禁按名称相似或注册时序归因。
- **同族不同法人不算复测轮**：子公司/合资公司既往测绘不覆盖母体（独立法人=独立资产面）；复用其证据与配方（scope.yaml/采集脚本/事实锚点），卡按法人主体分立派发并在 body 声明实体边界（覆盖谁/不覆盖谁）。
