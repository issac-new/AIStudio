---
name: hermes-source-patch-persistence
version: 2.0.0
description: "Carry Hermes source changes as host patches through the certified-image pipeline: where to edit, how to register, what to verify, and what to check first when a feature goes missing."
metadata:
  hermes:
    unattended: confirm
---

# Hermes 源码改动怎样才不会被 update 冲掉

写给要改 `~/.hermes/hermes-agent` 运行时行为的 AI 会话和维护者。读完你能判断一处改动该不该动源码、怎样把它做成补丁并登记、上线前验收看什么、有人报"功能没了"时先查哪一步。

先记住三条，下文都围绕它们展开：

1. **源码树只有一个写者。** `~/.hermes/hermes-agent` 由宿主管线按"认证镜像"逐字节写入。任何会话都不在树里改文件，也不在树里提交；改了会在 5 分钟内被还原并归档。
2. **改动的唯一入口是补丁文件加清单登记。** 把改动写成 `~/.hermes/patches/<名字>.patch`，登记到 `apply-source-patches.sh` 末尾的 SPECS 数组，跑一次管线。
3. **树是否可信只认一条命令。** `python3 ~/.hermes/patches/overlay.py verify` 的结论行是 `OVERLAY PASS` 才算数。标记探针、反向校验、定时自愈脚本都不再用来下结论。

## 认证镜像是什么，为什么不能直接改树？

认证镜像是"发行版加上补丁清单"的结果在树外的一份完整构建：管线导出发行版文件，按清单顺序套补丁，把每个被改到的 `.py` 编译一遍，再给每个文件算哈希。在用的源码树只能被写成这份镜像的样子，生产网关直接从这棵树导入代码。

```
补丁清单 SPECS ＋ 发行版提交 ＋ patches/*.patch
        │  在临时目录里构建：套不上或编译不过的补丁被跳过并记录
        ▼
认证镜像  cache/overlay-certified/images/<编号>/   （每个文件的 sha256）
        │  verify：与在用树逐字节比对      restore：只写回有差异的文件，被覆盖的内容先归档
        ▼
在用树    ~/.hermes/hermes-agent   ──►  看门狗每 5 分钟校验一次，有差异就跑管线
```

在树里做下面这些事，结果都是白做，还可能连累别人：

| 动作 | 实际结果 |
|---|---|
| 在树里改文件（手改、`ruff --fix`、脚本就地重写） | 看门狗在 5 分钟内按镜像还原；被覆盖的内容存进 `~/.hermes/cache/overlay-drift-archive/`。同一份内容 24 小时内被还原两次，日志多一行 `RECURRENT-DRIFT` |
| 在树里 `git commit` | 提交围栏当场拒绝，`--no-verify` 也拦。万一已经有了本地提交，下一次修复先把它存成 `backup/auto-local-commits-<时间>` 分支，再把 HEAD 复位到发行版 |
| 新建"标记缺失就重打补丁"的脚本或定时任务 | 不要再建。这类旁路自愈已全部退役，它们是清单之外的第二个写者 |
| 登记了一枚在当前发行版上套不上的补丁 | 管线跳过它并报 `CONFLICT <补丁> — …; SKIPPED`；镜像缺这一块，看门狗每拍报 ERROR，直到补丁重新导出 |

镜像只保证"树等于清单的结果"，不保证清单本身正确。清单有错，镜像会把这个错原样固化，校验照样通过。

典型事例是 `approval/gate.py` 的智能审批会话缓存。补丁清单里这枚补丁把"批准后把命令模式写进本会话白名单"的代码块放在了判决之前，于是被拒绝或转人工的命令模式也进了白名单，同一会话再遇到同一危险命令时会被直接放行。镜像校验通过，标记探针和反向校验也通过，发现问题靠的是仓库测试：`tests/approval` 3201 例里 32 例失败。用一枚排在清单末尾的补丁把代码块挪进 APPROVE 分支之后，失败降到 29 例（3 例由失败转为通过，没有新增失败）。当时这台主机的审批总开关是关闭的，所以错误没有在线上暴露。结论是上线前必须跑行为探针，见"验收要看哪几样"。

## 什么时候不该改源码？

- **配置项、环境变量、SOUL 规则能解决的，不改源码。** 每一枚补丁都是升级时要多核对的一件事。
- **新机制默认不改变既有行为。** 用环境开关控制，默认值取保守的一侧，用户显式开启才生效。
- **每次拦截或改判都要能查到原因。** 打 `logger.debug` 说明原因，并提供总开关和分类开关，误伤时能单独关掉一类。

## 一处改动从动手到上线分几步？

一共四步：取出要改的文件来改，导出补丁，登记到清单末尾，跑管线并验收。

```bash
# 1. 取出要改的文件。a/ 放在用树的现值（也就是前面所有补丁套完的结果），b/ 放来改的副本。
#    只读复制，不碰在用树；新建的文件只在 b/ 里建
W=/tmp/edit-<名字>
P=<仓库相对路径>            # 例如 approval/gate.py
mkdir -p $W/a/$(dirname $P) $W/b/$(dirname $P)
cp ~/.hermes/hermes-agent/$P $W/a/$P && cp $W/a/$P $W/b/$P
#    改 $W/b/$P

# 2. 导出补丁。前像是 a/，后像是 b/；末尾的 sed 把新建文件的段头规范成 a/ b/ 形式
cd $W && { git diff --no-index --binary --full-index --no-prefix a b; true; } \
  | sed -E 's#^diff --git b/(.*) b/(.*)$#diff --git a/\1 b/\2#' > ~/.hermes/patches/<名字>.patch

# 3. 登记：在 ~/.hermes/patches/apply-source-patches.sh 末尾 SPECS 数组的右括号之前追加两行
#    # 一句话：改了什么、为什么
#    "<名字>.patch"

# 4. 跑管线：重建镜像并恢复。IMAGE 行给出镜像编号；结论行 OVERLAY PASS 且 rc=0 表示补丁全部套上
OVERLAY_TRIGGER=manual bash ~/.hermes/patches/apply-source-patches.sh
python3 ~/.hermes/patches/overlay.py verify
```

登记时有四件事要守住：

- **顺序就是套用顺序。** 改同一个文件的补丁必须排在它之前的补丁后面。把补丁插进清单中间，后面的补丁就会套不上。
- **一次改动跨多个文件，可以放一枚补丁；互不相关的改动分开登记。** 分开登记的补丁才能单独退役。
- **改动用成对标记包起来**，便于定位和归属审计：

  ```python
  # >>> swarm:<feature> >>>
  # ... 改动（注释写明为什么、受哪个开关控制）...
  # <<< swarm:<feature> <<<
  ```

- **补丁改的是运行时行为时，登记前跑对应的仓库测试。** 把发行版导出到临时目录，用认证镜像里的文件覆盖，再用网关进程的解释器和依赖路径运行。解释器和依赖路径取自在跑的网关进程（`ps eww -p <网关 pid> -o command= | tr ' ' '\n' | grep ^PYTHONPATH=`），仓库自带的 `venv` 不是网关用的那一套。

## 验收要看哪几样？

| 要确认的事 | 怎么确认 | 通过的样子 |
|---|---|---|
| 树与清单一致 | `python3 ~/.hermes/patches/overlay.py verify` | 结论行 `OVERLAY PASS … (no file differences)`，退出码 0 |
| 行为确实是想要的 | 直接调用被改的函数，或跑对应的仓库测试 | 断言真实输出。标记存在和逐字节一致都证明不了这一点 |
| 运行中的进程已经载入新代码 | 管线收尾的清扫发现"代码比网关新、树已认证"时会重启网关，30 分钟内至多一次；`~/.hermes/logs/apply-source-patches.log` 里有 `STALE-SWEEP … restart stale multiplex gateway`。没有重启就手动执行 `launchctl kickstart -k gui/$(id -u)/ai.hermes.gateway` | `curl -s -m 15 http://127.0.0.1:8650/health` 正常返回，网关进程的启动时间晚于源文件的修改时间 |
| TUI 改动进了构建产物 | 管线在 `ui-tui/src` 比 `dist/entry.js` 新时自动重建 | `grep -c "<新串>" ~/.hermes/hermes-agent/ui-tui/dist/entry.js` 不小于 1，然后重启 TUI |
| 看门狗认可 | `tail -5 ~/.hermes/logs/tui-patch-watchdog.log` | 最新一拍是 `ok: overlay certified` |

## 有人报"X 没了"时先查什么？

第一步永远是 `python3 ~/.hermes/patches/overlay.py status`。它只读，给出镜像编号、校验结论和检出树是否被更新占有，然后按结论走：

| 结论行的形态 | 退出码 | 含义 | 下一步 |
|---|---|---|---|
| `OVERLAY PASS` | 0 | 树与清单一致 | 覆盖层没有丢东西。查配置层，或者清单本身有错；**症状是“行为变了”而非“文件没了”时，按换底后语义漂移处理：直接调被改函数断言行为，别只信逐字节一致** |
| `OVERLAY FAIL`，原因行含 `drifted`、`missing`、`foreign`、`head-mismatch` | 1 | 树被别的写手动过 | 看门狗 5 分钟内会还原并复验；到 `~/.hermes/cache/overlay-drift-archive/index.jsonl` 按路径查被覆盖的内容和时间 |
| `OVERLAY PARTIAL`，原因行是 `skipped patch …` | 2 | 有补丁在当前发行版上套不上 | 按"补丁套不上了怎么办"重导出 |
| `SKIP checkout busy` | 3 | 更新正占着检出树 | 等更新结束，窗口内不下结论 |
| `BUILD-FAILED` | 5 | 清单指向的补丁文件不存在，或补丁改出的 `.py` 编译不过 | 补文件、修补丁，再跑管线 |

接着分三件事看：

1. **是配置层还是补丁层。** TUI 状态栏有两条互不相干的路径：`runtime_footer.enabled` 是配置，控制 model、context_pct、cwd 那一行；`tui-ccswitch-statusbar.patch` 是补丁，控制 cc-switch 配额与 IP 那一段。关掉前者不影响后者。
2. **功能属于哪枚补丁。** `grep -l "<符号>" ~/.hermes/patches/*.patch`，再看清单里对应的行有没有退役说明。
3. **看门狗今天做了什么。** `grep "$(date +%F)" ~/.hermes/logs/tui-patch-watchdog.log | tail -20`。出现 `heal suppressed` 表示它连续 3 次治愈失败后已停止动树；人工处理完后执行 `rm ~/.hermes/cache/spe-foreign-guard.fails`，下一拍会重试。

同一个人第二次追问时回到第一步重跑。第一次问的往往是症状，第二次问的是机制，在第一次的结论上继续推理，容易把"配置改了"错判成"补丁丢了"，反过来也一样。

## 补丁套不上了怎么办？

管线输出和看门狗日志里的 `CONFLICT <补丁> — …; SKIPPED` 行就是待办清单，每一行对应一枚要重导出的补丁。

- **升级后的重导出在一次性工作树里做。** `git -C ~/.hermes/hermes-agent worktree add --detach /tmp/wt <新发行版标签>` 建的是干净的发行版。要改的文件如果已被前面的补丁改过，先把认证树里对应文件的现值拷进工作树作为起点，解完冲突再用 `git diff` 导出。不要在在用的树上用 `git apply --3way` 反复尝试：树会被还原，试不出结果。
- **用完的工作树走 git 通道清理**：`git -C ~/.hermes/hermes-agent worktree remove /tmp/wt`。
- **上游把文件挪了位置。** `git -C ~/.hermes/hermes-agent log --all -- <旧路径>` 找到迁移提交，把补丁头改成新路径。
- **上游已经原生实现了这个功能。** 退役补丁：移到 `~/.hermes/patches/retired/<日期>-<主题>/`，在同目录的 README 里记一行（文件、原名、退役原因、回滚办法）。
- **退役前过三道闸。** 确认补丁名义的符号在新树里确实在线；确认它不是某个功能的唯一载体；拿不准就不退役。
- **两枚补丁改了同一文件的同一段。** 把这一段收进一枚补丁，另一枚去掉这段。

## 更新前后要做什么？

- 跑更新用 `hermes update --yes`，输出重定向到文件（`hermes update --yes > /tmp/update.log 2>&1`），不要接管道。外层进程一退出，更新器收到 SIGPIPE 会半途死亡，留下标记和半截状态。交互式运行会停在"是否还原本地改动"的提示上等人回答。
- 验收看回执：`outcome=success`，且 `post_update.sha` 等于目标版本的提交；然后跑一次 `overlay.py verify`。
- **更新可能以保护性回滚收尾，这不是失败。** 更新末段健康检查超时会把本地补丁栈整体 git stash、回退到干净的新底跑（补丁零丢失：源文件在树外独立存活，stash 有暂存副本），此时 fleet 处于“新底无补丁态”、看门狗下一拍会重建认证镜像自愈。判读：回执 outcome 非 success 或 verify 显示新底未认证时，先查 `~/.hermes/logs/update_receipts/` 回执和看门狗日志定性，不要以“补丁丢了”下结论。
- **版本跳跃后重跑门禁类补丁的行为探针。** 补丁在新底上 verify 通过只保证文本贴合；若上游重构过锚点代码，补丁可能开始读不同的键或走不同的分支——典型实害：围栏补丁换底后开始读板配置里的另一个名单键，昨天放行的对象今天被 fail-closed 全量拒。对 fence/审批/写护栏这类门禁补丁，换底后逐个直接调被改函数断言真值，不要凭“昨天还好用”放行。
- **动手重派生补丁前先看门狗是否在自愈。** verify 已认证（或正处 PARTIAL→重建中）且看门狗日志（`~/.hermes/logs/apply-source-patches.log`、`tui-patch-watchdog.log`）最新一拍是 restore/heal 活动时，说明自愈正在进行或刚完成——人工重跑管线或重派生补丁会与看门狗抢写、白费预算。先读看门狗最近活动，确认无在途自愈再动手；急的话也可以等一个看门狗周期（5 分钟）拿认证结论。
- 带版本升级的更新结束时，树先是更新器自己储藏恢复的状态。下一拍看门狗（5 分钟内）才把它换成新发行版的认证镜像，并重启一次网关。这段时间里不要以树为准下结论。
- 判断"是不是真在更新"，看 `~/.hermes/logs/update_receipts/` 里的回执和更新标记里的 pid 字段。不要用 `pgrep -f "hermes update"`：每个 hermes 进程的命令行里都带这串字。

## 哪些旧做法不要再做？

| 旧做法 | 现在 |
|---|---|
| 改完在源码树里提交，认为"commit 入仓才算落地" | 禁止。提交被围栏拒绝，本地提交会被复位并留到备份分支。落地指补丁文件加清单登记，并且 `verify` 通过 |
| 用"标记探针加反向校验"判断补丁是否真活 | `overlay.py verify` 逐字节比对。功能是否真活另加行为探针 |
| drift-check 脚本或定时任务发现标记缺失就重打补丁 | 已退役。恢复只从认证镜像写回有差异的文件 |
| 盘点"磁盘补丁、SPECS、探针"三方是否对得上 | `python3 ~/.hermes/patches/overlay.py specs` 列出清单里的补丁。磁盘上有、清单里没有的是孤儿补丁；清单里有、磁盘上没有的会让构建失败（退出码 5） |
| 看门狗日志里的 `PRESENT`、`APPLIED(3way)`、`ACTION REQUIRED` | 现在只有 `ok: overlay certified`、`overlay DRIFT`、`ERROR overlay: …`、`heal suppressed` |
| 手动跑 `apply-tui-patches.sh` 恢复 TUI 改动 | 管线按修改时间自动重建 TUI 构建产物 |
| 被覆盖后先找 `.bak.<时间戳>` 孪生文件 | 认证镜像本身就能恢复；被覆盖的内容在 `cache/overlay-drift-archive/` |
| 在在用树上 `git apply --3way` 重放冲突补丁 | 在一次性工作树里重导出。冲突补丁在管线里被跳过并报告，冲突标记进不了树 |

下面这些教训与机制无关，一直成立：

- **陈旧补丁"套用成功"不等于正确。** 它可能把后来落地的改动盖回去，只有行为探针能发现。
- **要改"已被现有补丁携带"的源码行，改补丁文件。** 直接改树，下一拍就被还原。
- **树里出现不属于任何补丁的改动，就是漂移。** 到归档索引里查是哪个写手；想保留就做成补丁登记。
- **验证命令失败时先做基线归责。** 在没带改动的文件上跑一次同一命令：两次都败是既有问题，一次败一次过才是这次引入的。
- **上游自带 bug 的修复也走补丁**，哪怕只是删一行。验收是直接调用那个会出错的工具。
- **宿主懒加载新模块时，`sys.path` 注入要写在调用点**，放在 import 语句之前。写在新模块内部不起作用，而且只有真实进程收到第一条流量时才暴露。
- **被多处 import 的共享模块，import 语句的位置决定影响面。** 写在 `try` 内，模块缺失时功能降级；写在 `try` 外，这个适配器的出站全部失败，症状是日志里只有入站、没有出站。
- **收端过滤要留两个口子**：机器人自己发的消息先被自发者检测拦下，避免自己拦自己；显式 @ 本机器人的消息放行，否则合法的跨机调用会被当成噪声。
- **上游新增的测试守卫需要适配**：读真实家目录的测试加 `@pytest.mark.allow_real_home_io`；参数契约演进后，旧断言改成新语义；契约数量只断言子集关系，不锁死总数。

## 参考文件

- `~/.hermes/patches/OVERLAY.md`：认证镜像机制正本（设计、调用方、验收数字、未覆盖项）。
- `references/weixin-noisefilter-rebuild.md`：补丁重叠冲突的处置案例。它写于认证镜像机制之前，诊断思路和行为探针仍然适用，往在用树里套补丁的命令不要照抄。
- `scripts/extract-noisefilter-patch.py`：按标记从 diff 里提取单个功能的 hunk，用来给补丁瘦身。
