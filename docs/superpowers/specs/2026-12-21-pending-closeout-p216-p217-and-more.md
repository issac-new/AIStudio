# 挂账清偿批：P216／P217／v1.0.32 补登／符号链接／P251／P252（2026-12-21）

## 变更

用户指令「完成挂账」，针对 12-20 交付报告列出的六项逐条处置：

1. **主检出外置盘符号链接移除**（P 处置＝删除重建两可）：`skills/swarm-yuan/tests/e2e/java-demo/target` → 外置盘构建目录的符号链接已删（2026-12-11 迁盘遗留；外置盘构建目录保留为归档，需要时搬回或由测试重建）。主检出跑技能安装类测试的 4 例环境红根源清除。
2. **P216 决策账收口**：`.swarm-yuan/decisions.jsonl` 撤回退役后 7 行续写（12-14 批 4 行、12-16 批 3 行，决策内容已由两批规格的「决策记录」段承载——逐条核对在案），账本**冻结于退役声明行**（167 行）；`trace-log.sh` 写侧加 fail-closed 冻结检查（末行含退役声明即拒绝写入 exit 1，变异探针：冻结探针写入被拒、账本行数不变）。`--verify-chain` 的 167 行断口即冻结边界，语义如实不改。
3. **P217 逃生门文案清除**（shirudo 六轮必吸收③）：L2 钩子五条拒绝提示的「逃生门: git commit --no-verify」子句全部移除（`:107/:140/:154/:172/:194`，篡改类 `:172` 一并），两份副本字节同步（`.swarm-yuan/hooks` ↔ `skills/swarm-yuan/assets/hooks`）；`:194` 的豁免指引「落痕 decisions.jsonl」同步改为「记入本批 spec 决策记录段」（账本冻结联动）；头注改为绕过说明（机械上可跳过、文案不再提示）。守门：`l2-kit-parity.test.ts` 新增「输出行不含 no-verify 绕过提示」用例，变异探针（加回短语必红）已验。预算登记 `l2-escape-hatch-copy-guard`（sunset 2027-03-21，配对降级＝本批五条移除）。
4. **v1.0.32 批次条目补登**：`RELEASE-MANIFEST.json` releaseBatches 补 `v1.0.32-overlay`（commit `8aeb9134b`、树 `ca158bae61`、2026-12-15；12-14 轮漏记）——打包提交 package 版本 1.0.32-overlay 与树哈希经 `git show` 核对，条目插在 v1.0.33 前保持时序，release:check 22 条身份绑定全绿。
5. **P251 comet 差量与升级**：窗口 v0.5.9→v0.6.0（tags 无 v 前缀；11 提交/文件触 300 封顶；docs 7、实质修复 1＝插件宿主仪表盘更新派生＋过期版本横幅 #610、发布准备 2）——本仓消费面＝CLI 子进程调用，无插件仪表盘面，必吸收 0；本机 CLI 备份后升级 0.5.9→**0.6.0**（回滚件＝registry 0.5.9 tarball 13,267,250B sha256 b58f2010…，存 agent-v1007-port/comet-upgrade-backup/；首次目录 tar 备份失败 29 字节已弃用），冒烟 `comet --version`=0.6.0；P251 处置记吸收。
6. **P252 红集复核（已收口）**：前轮「72 文件红集在 v1.0.8 树不可执行」的结论被**隔离家方法推翻**——`HERMES_HOME=$(mktemp -d)` 隔离自举后测试依赖取自 conda py312 环境直跑，不经 hermes pm 的 uv.lock 解析（mautrix 双钉只影响宿主 pm 合成包，不阻塞测试）。首跑暴露 395/397 两补丁三处 v1.0.6 体兼容缺陷（v1.0.8 重构 `_append_skipped_tool_results` 签名与 LSP 方法集）：395 的 `_cascade_skip_remaining` 三处调用改 `emit_cancelled_hook=True`（`hook_error_type` 参数已删）；397 补回 `enabled_for` 与 `_mark_broken_for_file` 两枚 v1.0.6 体垫片（后者是生产缺陷——397 自建 diagnostics 路径在注入树 `manager.py:535` 真实调用已删的同步方法）。链仓 edit 停点 amend＋121 枚变基无冲突，重生成 397 补丁（853→867 行）重新注入后终验全绿（读数见「验证」6）。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | P216 处置＝撤回 7 行＋账本冻结＋写侧 fail-closed | 决策内容已由两批规格承载（逐条核对零信息损失）；冻结边界如实保留（verify-chain 报 167 行断即冻结边界）；12-08 退役声明的「不再写入」首次落到执行层 | 备选「留作退役后例外」——例外无边界，且 trace-log 写侧不挡则第三批还会发生 |
| D2 | P217 处置＝五条全删（含 :172 篡改类），不加替代措辞 | shirudo 判据③「拒绝类报错不指绕过路」无例外子句；规则 14 明令禁用 --no-verify；L3 门禁兜底照旧 | 备选「仅删 :172 篡改类」——门禁类同样属「指绕过路」，半删不合判据 |
| D3 | v1.0.32 条目补登而不改历史 tag | tag 已推 GitHub（12-14 轮），条目是清单登记面的补漏 | 无 |
| D4 | v1.0.8 兼容缺陷修法＝垫片补回 v1.0.6 体方法，不改 397 为 async | 397 是 v1.0.6 体代码块整体移植，async 化要重写自建代码与测试两面且偏离补丁原语义；垫片与 `enabled_for` 同构；v1.0.8 `_detach_broken` docstring 自述「returns the dropped client for the caller to shut down」，垫片的 loop.run shutdown 正是其设想模式 | 备选「397 整体 async 化」——改动面约两倍且测试断言语义要跟着重写 |

## 验证

1. symlink 移除后 `java-demo` 目录无 target 条目；外置盘归档在位。
2. decisions.jsonl 167 行；冻结探针（trace-log --decision 写入）被拒 exit 1、行数不变；verify-chain 报 167 行断＝冻结边界。
3. 钩子两份字节一致（cmp）；`grep -c 逃生门`＝0；l2-kit-parity 13 例全过＋变异探针转红实录。
4. release:check 22 条批次身份绑定全绿；governance-lint 0 problems。
5. P251/P252 读数随轮补记（见下）。
6. **红集终验（隔离家 `/tmp/iso-hermes-v108c.7ITf`）**：72 文件、971 过、0 失败、3 跳过（windows 平台用例）68.1s，退出码 0（日志 `agent-v1007-port/redset-v108-final3.log`）。配套对账：链 tip 与注入树全树 diff 零内容差异（29 行全为运行态缓存/锁文件）；基线终态 `9f8eb160bd` 与上游 `a6a705983d7` 逐文件相等（diff 0，中途对 c639416714 的怀疑系误用中间态提交）；单文件 `test_lsp_tool.py` 24/24；l2-kit-parity 13/13。

## 设计文档影响

DESIGN_SYNC: none——治理记录面与工具文案；无基线或能力对账点。

## 任务卡

### 完成条件

六项全部处置入账；P251/P252 按各自裁决收口或转挂。

### 验收反例

decisions.jsonl 行数 ≠ 167 → 红例。钩子输出行含 no-verify → 红例。releaseBatches 缺 v1.0.32 或与 tag 树不符 → 红例。
