---
name: aistudio-incremental-sync
description: "Use when 判定/执行 hermes 侧变更同步到 AIStudio 公开仓。含覆盖面对照与脱敏口径。"
version: 1.1.0
author: orchestrator
license: MIT
metadata:
  hermes:
    unattended: confirm
    tags: [aistudio, sync, mirror, desensitize, github]
    related_skills: [public-repo-release, fleet-artifact-sync]
tags: [aistudio, sync, mirror, desensitize, github]
---

# AIStudio 增量同步（hermes 侧 → 公开镜像仓）

类：~/.hermes 侧（skills/scripts/profile 配置）发生变更后，判定 AIStudio
（`~/lab/AIStudio`，github issac-new/AIStudio，公开仓）是否需要跟随更新，
以及手工增量同步的执行程序。全量重建/脱敏扫描归用户侧脚本
（`cache/scratch/{sync,rebuild,scrub_<domain>}.py`），本 skill 只管增量。

## When to Use

- 用户问「AIStudio 需要更新么」（对照变更清单判覆盖面）
- hermes 侧改了 skill/脚本后要增量镜像到 AIStudio
- 同步前需要公开仓脱敏口径

## 程序

0. **单向断言（同步前必过）**：本 skill 的方向恒为 live → 镜像。任何 team/ → live 方向的复制（整目录恢复、按名回拷、部署脚本）都会把脱敏占位符（`/Users/YOURNAME`）写进 live 脚本——shim 变死链、cron 看门狗整批静默死、且零告警（看门狗自己也死）。执行反向动作前必须先盘污染面（`rg -l "YOURNAME" --glob '!**/sessions/**' --glob '!**/logs/**' --glob '!**/cache/**' --glob '!**/state/**' --glob '!**/skills-archive/**'`）并按「坑」的反向回流分桶还原。
0b. **vendor/ 脏态=设计内注入态；判「hermes 改动发布没」先读 vendor/VENDOR.md 再看 git status（2026-11-19 实证教训）**：AIStudio 的 vendor 模型是 git 只跟踪 pristine 基线、`npm run inject` 在工作树打补丁——470 文件级脏态+补丁新建的未跟踪文件（如 approval_ledger.py←patch 763）全部是预期注入态，**不是待发布内容**。hermes-agent 改动的发布状态只看两点：`git status patches/` 干净＝补丁已入库已推；VENDOR.md 台账批次行与最新 vendor commit 对齐。vendor/ 永不 git add；把注入态当「未发布改动」会误判发布状态、可能错误提交派生态，还会触发不必要的拼合树验收绕路。

1. **列 hermes 侧变更清单**，逐项判镜像面：`find ~/lab/AIStudio/team -name <文件名>`
   （排除 `.claude/worktrees/`——worktree 里的副本不算镜像）。不在镜像面的
   （如 `~/.hermes/bin/` 全局脚本、<nightly-loop-repo> 管线源码——独立仓）直接免动作。
   profile `config.yaml` 不做整文件增量同步——整文件里混着凭据与密钥形状，行级脱敏
   盖不住整文件面；配置镜像只归全量重建 scrub 口径。增量默认面＝skills/docs/脚本。
2. **对比同工件**：镜像 vs live 的 md5 对比前先确认两边是同一形态——镜像常只存
   shim（193B wrapper）而非真脚本（18KB），拿镜像 shim 对比 live 真脚本必误报「过期」；
   先 `head -3` 两边看是不是同一文件，shim 差异若仅为脱敏口径（YOURNAME vs 真名）
   则镜像是对的，免动作。
3. **同步+脱敏**：live → 镜像 cp 时执行公开仓口径：
   `/Users/<真名>` → `/Users/YOURNAME`；外置盘/冷存档路径盘符泛化；
   邮箱/凭据零容忍；RFC1918 私有网段（192.168.x）沿用镜像历史口径可保留；
   **内部过程标识换占位符**（入库文件的内容与路径一律换，程序生成规则除外）——
   看板卡号（`t_` 加 8 位十六进制）→ `<card-id>`，缺口登记编号（`gap-` 加日期与序号）→ `<gap-id>`，
   夜间循环正本仓的仓名 → `<nightly-loop-repo>`（代码与数据里的路径段 → `YOURWORKBENCH`），微信用户标识的全值与省略形 → `<weixin-user-id>`。
   家庭域整域不随公开包分发（档位、登记表、能力图、决策分层、环境变量示例都不进镜像，文档提法 → `<private-domain>`），
   家庭称呼 → 角色泛称（账户持有人、第二账户持有人、使用者、服务对象）。守门：`team/tests/test_internal_process_ids.py` 零命中。
   守门是 `team/tests/test_internal_process_ids.py`，只清存量不改这一步，下轮同步会回潮。
   同步后 `grep -c /Users/<真名>` 归零才继续。
4. **隔离提交**：AIStudio 工作树常有其他会话的脏态（vendor/ 下游仓文件、trace
   日志、team/ 未提交改动）——只 `git add <自己同步的文件>`，绝不 `git add -A`；
   commit message 按批（docs(skills)/chore(scripts) 前缀 + 一行说明同步内容与脱敏口径）。
   主检出 team/ 面有他会话未提交改动时 pre-push 质量门会转红——标准做法是从
   `origin/main` 建干净 detached worktree 提交推送，全程不碰主检出：

   ```bash
   git -C ~/lab/AIStudio worktree add --detach <scratch路径> origin/main  # 写入脱敏文件后 add+commit
   git -C <worktree> push origin HEAD:main                 # 同分支不能挂两个 worktree，必须 detach + HEAD:main
   git -C ~/lab/AIStudio ls-remote origin refs/heads/main  # 回读比对 sha，不靠 push 输出自证
   git -C ~/lab/AIStudio worktree remove --force <worktree>
   ```
5. **push + 验证**：`git push origin main` 后取远端新 HEAD 对齐；连接类瞬时报错
   （curl 28 / 443 超时）先原样重试 2-3 次（间隔数十秒）再判出口故障；若遇
   non-fast-forward 先 fetch 看远端新提交（AIStudio 有分块推送史），不盲 pull。

## 坑

- **反向回流污染的判别与修复分桶**：指纹=live 文件含字面 `/Users/YOURNAME`、mtime 批量聚集、cron `jobs.json` 的 `last_error` 记 `rc=127 bash: /Users/YOURNAME/...`（作业定义本身干净，shim 修好即自愈，勿动 jobs.json）。修复按桶：①同主份（`~/.hermes/scripts` 同名真件）→ 收敛 shim（bash exec / py `runpy.run_path`），别保留脱敏副本——**脱敏副本可能是落后若干代的旧版本**，先与主份 diff 定新旧再选源；②无主份 → sed 逆向替换（先 grep 确认占位符无变体形态）；③记录类（cron output/历史日志）不动。修复注释里禁写搜索串本身（注释含 YOURNAME 会让复扫永久假阳性）。

- **镜像面 ≠ hermes 全量**：镜像只收 team/（profiles SOUL/config/scripts + skills）；
  判「需要更新么」先查路径在不在镜像，再谈内容新旧。
- **同文件双仓追踪**：若变更文件同时被另一仓追踪（如 tupang 旧链残留），先在另仓
  rm --cached 出库再同步，否则两边 commit 拉锯。
- **退役机制的 skill 留标注不留删除**：机制整体退役时，对应排障 skill 在 live 与镜像
  双侧加「已停用（日期+裁决）」块首标注，判定表知识保留——直接删会丢可复用方法论。
