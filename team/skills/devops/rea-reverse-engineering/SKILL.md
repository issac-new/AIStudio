---
name: rea-reverse-engineering
description: "Use when 用 REA 做逆向分析、按 REAP 提示词跑逆向任务、或排查 REA CLI/MCP 故障：免 provider 能力入口+26 提示词包+实测坑。"
version: 1.7.1
metadata:
  author: orchestrator
  license: MIT
  source: "morluto/rea v6.4.0 融合实测（2026-10-11）；JoasASantos/REA-Prompts REAP 融合（2026-10-26）；生态 delta 2026-11-03 两轮（一轮 Kuna/jadx-mcp/apktool/rizin/mitmproxy，二轮 angr/capa/ipsw/webcrack/adb+Clean-Room PoC）；6.9.0 升级+Ghidra 补丁退役+Kuna 1.997（2026-11-13）；6.10.1 升级+Kuna 1.1004+Evidence rev2（2026-11-22）；Kuna 1.1015 换绑（2026-12-06）"
  tags: [devops, security, reverse-engineering, mcp, prompts]
  related_skills: [upstream-agent-skill-fusion, open-source-architecture-research, security-domain-delegation]
---

# REA（Reverse Engineer Anything）集群使用

## When to Use

- 需要对本机 app/包/二进制/网站捕获取证或结构分析时（MCP 工具已在会话内，直接用）。
- REA CLI/MCP 报 provider_unavailable、连接失败、产物解析失败时。

集群已把 morluto/rea 作为逆向执行引擎接入：`hermes mcp add rea --command rea --args mcp`，**263 个 MCP 工具**全启用（orchestrator profile config；6.10.1 实测 inventory 263/263 一致，6.9 时代为 170）。本机 **6.10.1**（2026-11-20 发布，2026-11-22 升级+doctor 复验+kuna 反编译实测；473k★）。调研报告（架构/gap/落地路径）：`~/hermes-docker-sandbox/workspace/research/rea-research-report.md`；生态 delta（2026-11-03）：`~/.hermes/shared/research/rea-ecosystem-delta-20261103/DELTA-REPORT.md`。

**6.10.1 新面（2026-11-22 实测可用）**：①UEFI 固件三工具（volumes/files/AMI NVRAM 离线 CLI+MCP，#12342）；②Android boot image + OTA payload 检查；③包元数据面（Maven/Gradle/NuGet，#9487/#11378/#10674）；④ELF 动态依赖+required symbol versions+独立 debug 文件链接+DWARF CU 离线；⑤cargo-auditable 依赖（WASM）+ Go/Rust 依赖导出 CycloneDX；⑥CPython 3.14/3.15 bytecode；⑦NES 2.0 容器；⑧Ghidra 12.2 lane 扩 DOS COM + RISC-V/MIPS32/PowerPC64 ELF；⑨setup 管理 fx/Junie/Goose/Kilo 注册+MCP catalog profile 显式选择+Hermes/Goose YAML alias 保留修复（#11019）；⑩**Evidence revision 2**（硬切，见下节）。

**Evidence revision 2 迁移注记（6.10 breaking，本机已实测）**：新生成 evidence 一律 `evidence_format: 2`，subject 身份化——`subject.identity` 取代 `subject.digest/format/architecture`（file 身份用 sha256），identity 参与 Evidence ID 计算。**旧 observations/bundles/snapshots 必须用 6.10 重建**（重导出旧 observation 不会更新其身份）；6.7-era artifact summaries 需重建后才能用于 `compare_artifacts`。本机无持久 evidence 依赖（skill/报告零 `ev_` 硬引用），实测 `rea decompile ... --provider kuna` 直出 format 2（ev_a886271b…，subject.identity sha256 在位），无需迁移动作。

## 命令速查

```bash
# MCP 层（agent 会话内自动可用 263 工具；会话中 /reload mcp 生效，上游 1.0.0 起新拼写）
hermes mcp test rea          # 连接 + 工具发现验证

# CLI 层（一次性分析）
rea capabilities              # 94 个 capability 及副作用声明
rea analyze-javascript-application '/Applications/X.app'   # 免 provider JS/Electron 图谱
rea doctor                    # 环境/注册诊断（provider 状态见下方矩阵）
rea update                    # 官方更新通道（npm 包名=rea-agents；`npm view rea` 是无关同名包）
rea decompile <bin> 0x100001130 --provider kuna   # Kuna 反编译（地址先 nm 取）
rea inspect-apktool-client    # apktool 就绪检查
```

## Provider 矩阵与安装面（2026-11-03 doctor 全绿实测）

| Provider | 本机状态 | 接入方式 |
|---|---|---|
| Ghidra **12.2** | ✅ 6.10.1 **原生放行**（2026-11-22 实测 doctor ghidra-version ok=True；**6.10 门禁升到 `>=12.2`**——12.2 恰为下限，12.1.x 不再接受；11-03 的 6.8.0 回移植补丁留档不再需要；12.2 以 compatible 档运行，verified 锚按上游设计语义） | wrapper 内 GHIDRA_INSTALL_DIR=ghidra_12.2_PUBLIC + JAVA_HOME=jdk-25 |
| Hopper | ✅ 在位 healthy（`/Applications/Hopper Disassembler.app`；旧文档「本机未装」系勘误项） | 自动发现 |
| Kuna 1.1015 | ✅ 2026-12-06 换绑（Noelo-Lab/Kuna v1.1015 tar.gz SHA256 32759d29…0d8e16，与发布页资产 digest 一致，doctor kuna-installation+kuna-version 双 healthy；REA 内嵌验证锚 1.1000，更高版本报 unverified 属版本串注记非故障；沿革 1.997（11-13）→1.1004（11-22，tar.gz SHA256 2aa1c60d…ebf7d5）→1.1014（12-03）→1.1015（12-06），旧目录均保留可回退） | wrapper 内 REA_KUNA_COMMAND=~/lab/tools/kuna-v1.1015/kuna-v1.1015-macos-arm64/kuna；各客户端登记里另存的 REA_KUNA_COMMAND 不随 wrapper 变，重登记后才换 |
| jadx-headless-mcp 0.7.1 | ✅ 2026-11-03 新装（SHA256 锚 6e5eacf5…57ff75） | wrapper 内 REA_JADX_MCP_JAR=~/lab/tools/jadx-headless-mcp-0.7.1-all.jar |
| Apktool 3.0.3 | ✅ 2026-11-03 brew（恰为 REA 验证版） | PATH 自动解析（REA_APKTOOL_COMMAND 可选覆盖） |
| Rizin 0.9.1 / radare2 | ✅ rizin 2026-11-03 brew | PATH（REA caller-supplied offline provider） |
| mitmproxy 12.3.1 | ✅ 2026-11-03 brew | mitmdump 抓非浏览器 app 流量；REA 内置解析 HAR/SAZ |
| Frida 17.23.2 | ✅ 已捆绑在 rea-agents npm 包内（无需独立 frida CLI） | instrument_with_frida 直用 |
| IDA Pro / JEB | ❌ 商业授权红线，有意不装 | REA_IDA_MCP_CONFIG / REA_JEB_MCP_URL |

### 周边工具（2026-11-03 二轮，独立于 REA）

| 工具 | 入口 | 实测边界 |
|---|---|---|
| angr 9.2.213 | `env -u PYTHONPATH ~/lab/tools/angr-venv/bin/python` | 符号执行；Mach-O arm64 可载入。**安装配方**：venv 内 `pip install angr "bitstring<4" "pycparser==3.0"`（上游没钉版本：bitstring 4/5 删 ConstBitStream，pycparser 2.22 缺 filename 参、3.12 拆 CLexer） |
| capa 10.0.0 | `env -u PYTHONPATH ~/lab/tools/capa-venv/bin/capa -r ~/lab/tools/capa-rules --os linux <sample>` | **ELF/PE only，拒 Mach-O**；规则集 1058 条已 clone（capa 装完不带规则必须 -r） |
| ipsw 3.1.741 | `ipsw macho info <bin>` / dyld cache 子命令 | Mach-O 深析（chained fixups/exports trie/dyld shared cache）——补 REA 未覆盖面 |
| webcrack | `webcrack -o <dir> <bundle.js>` | JS 反混淆+bundle 还原（REAP reap-18 的引擎面） |
| adb | `adb` | Android 设备动态（真机/模拟器接通后与 REA ADB 工具链配合） |
| reverify 0.10.0 [full] | `env -u PYTHONPATH ~/lab/tools/reverify-venv/bin/reverify` | **反幻觉判定器**（模型提主张、确定性工具当法官）：verify 声明级判定（VERIFIED/REFUTED/INCONCLUSIVE+证据与信息量加权防作弊）、behavior_equiv 仿真对拍（带 counterexample）、prove_equiv（Z3 全输入证明）。引擎 capstone/unicorn/lief/z3 已装。**坑**：32 位 x86 档 ret 寄存器在 unicorn 2.1.4 下读 0（bug）——用 x86_64 档；README 的 `equiv` 顶层命令文档超前未实装，走 `verify --claim kind=behavior_equiv`；`candidate_code` 吃 hex 字节不是 C 源 |

Kuna 语义要点：支持 ELF + thin Mach-O（x86-64/AArch64/ARM）；PE 与 universal Mach-O 拒绝（fat 需先 `lipo -thin` 切片，2026-11-22 实测 `/bin/ls` 为 x86_64+arm64e 三切片 fat，`lipo -thin x86_64` 后反编译正常）。单函数反编译与 project export 并行——先返回 single-function 文本（缺全程序原型，limitations 会声明），export 完成后同函数可能返回不同文本。REA 内嵌验证锚是 1.1000，本机现为 1.1015（2026-12-06 换绑；doctor 报 unverified 属版本串比对注记，非故障；11-22 实测 `/tmp/ls_x64` 的 main、12-06 实测 jq `_main` 均反编译出完整伪代码）。

Node 门槛：^22.23.4 || ^24.22.1 || >=26.12.1（23/25 不支持；本机 24.22.1 ✓）。上下文降压备用开关：`REA_MCP_INPUT_SCHEMA_PROFILE=full`（默认已 compact）/ `REA_MCP_OUTPUT_SCHEMA_PROFILE=compact|off`（263 工具 schema 超限时用）。

## Agent Environments（RL/测试环境，按需）

`rea environment-build ./session.har ./my-env` 把录制流量转成 agent 可调用的工具环境（也可从 browser scenario 或 prompt 直建），`agent-env run` 跑（需 AgentEnv+Docker，本机未装）。本集群无 RL 线，仅登记机制与入口。

## Clean-Room 净室重构工作流（2026-11-03 PoC 实证）

文章核心方法论「黑盒→拆解→SPEC→AI 重构→Oracle 校验→循环修正」的操作配方（首证：transform 函数 100,009 用例零不匹配，产物 research/rea-ecosystem-delta-20261103/round2/）：

1. **靶与拆解**：`nm <bin>` 取函数地址 → `rea decompile <bin> 0x<addr> --provider kuna` 出伪代码（带 evidence_id）。
2. **写 SPEC.md**：只凭伪代码写行为规格（签名/输入域/按序步骤/常量/无符号语义/输出域）——反编译器输出的运算符优先级渲染（如 `a + b ^ c`）必须按 C 优先级解读并显式写进 SPEC；原始源码不可见。
3. **重构**：仅凭 SPEC 实现（禁回看伪代码/源码）。
4. **Oracle 对拍**：批量 stdin 模式（两进程跑 10 万随机+边界值，逐行比对）；不一致 → 回 2 修正 SPEC 或实现，循环至零不匹配。
5. 红线不变：净室只提取行为规格，禁复制代码/资产/品牌/授权机制。

### 多 provider 交叉验证（2026-11-03 三路实证）

同一函数（净室靶 `_transform`）经 Kuna/Ghidra/Hopper 三路独立反编译（evidence ev_b51a1a9d/ev_953b6ac1/ev_0ca0983e）：
- **Kuna ≡ Ghidra**：常量集 7/7 一致、归一化后运算序列逐字符一致（机械脚本比对，产物 round3/）。
- **Hopper 是指令级抽象层**：`%2001` 被降级为魔数乘法（`*0x603538b`）、`>>2/13/15` 变除法、含 64 位符号扩展——**不可与源码级输出直接结构对拍**，须先做常量除法还原。
- 方法论：交叉验证以 Kuna/Ghidra 为同层基准；Hopper 用于指令级取证。常量集+归一化运算骨架的脚本化比对模板见 round3（比对脚本内嵌 delta 报告 §八）。

### 重构质量门（吸收自 Dryxio/reagent 11 条 parity 信号，2026-11-03）

净室重构候选在 Oracle 对拍外再过静态信号门（RED 阻断/YELLOW 警示）：无源体/含桩标记/琐碎桩/大汇编配小源体（RED）；插件调用主导/短于 6 行/调用数远低于反编译被调数/FP 敏感却不带数学 token/调用数失配/NaN 逻辑缺失（YELLOW）；内联转发（INFO）。成事四条件=checker PASS+结构验证+build/test 门+parity 政策（保守验证≠语义等价证明）。自动化选项：reverify `behavior_equiv`（x86_64 档）。

## PYTHONPATH 陷阱（2026-11-03 双工具中招，装 python 工具必读）

hermes 会话导出的 `PYTHONPATH` 指向 py3.14 venv site-packages——**其他 python 的 pip 会把那边的包当「已满足」而跳过安装**，产出静默烂依赖图（angr/capa 同日双中招：protobuf/typing-extensions 缺装、pydantic 停在 1.x）。纪律：在 hermes 会话内装/跑任何 venv 外 python 工具，一律 `env -u PYTHONPATH <python> -m pip install …` 与 `env -u PYTHONPATH <entry>`。anaconda base 还被 nspkg 锁旧 protobuf，独立 venv 是唯一干净通道。

## 实测纪律（macOS，2026-10-11）

1. **provider_unavailable ≠ 能力不可用**：`rea analyze/inspect <.app>` 走深度 provider 路由（显式拒绝不降级）；免 provider 能力（JS/Electron/ASAR/.NET/APK 静态/固件/HAR/进程捕获/PE 资源）走专用子命令或 MCP 对应工具。先 `rea --help` 查子命令再下结论。
2. **产物是 YAML 非 JSON**，progress 行混在 stdout，体积可达 32MB——关键旧行（evidence_id/confidence/authority/limitations）在文件头部正则提取，不要按行 json.loads。
3. **Evidence 三要素是验收标准**：引用 REA 结论必须带 evidence_id（内容寻址 ev_ 前缀）+ confidence/authority + limitations；limitations 明示的覆盖缺口不得当作「无此行为」。
4. **改注册配置走 hermes mcp add**：config.yaml 手改被工具层拒绝（安全敏感）；env 附加用 `--env KEY=VALUE` 重注册。`--args` 是 REMAINDER——`--env` 必须放在 `--args` 之前，否则 env 键值被吞进 server 启动参数：配置看似写入、环境变量实际没配，到 rea doctor 才暴露。server 需要进程级 env（GHIDRA_INSTALL_DIR/JAVA_HOME 类）时用 wrapper 脚本内嵌 env + config env 注入双保险，任一通道失效另一个兜底。**（2026-10-12 判例）**PyYAML 直写 profile config.yaml 的 mcp_servers 段运行时实际有效（worker 会话内 170 工具可用、调用全成功），但 `rea doctor` 会报 registration:hermes state=stale——那是 REA 侧登记簿不认识手写段的 cosmetic 噪音，不阻塞作业；消除噪音走 `hermes mcp add` 正式重注册。
5. **不跑 `rea setup`**：它会探测并写入 Claude Code/Cursor 等其他 agent 配置；集群接入只走 `hermes mcp add`。
6. 本机边界：pwntools/pwndbg 类（ELF 布局/崩溃转储）上游标注 Linux x64，macOS 不可用。angr/capa/ipsw/webcrack/adb 已于 2026-11-03 装齐（见「周边工具」表）；ILSpy/dnSpy（.NET 深调试）需 dotnet SDK，仍按需（delta 报告 §五）。
7. **Ghidra 深度 provider 已全通（2026-10-11）**：Ghidra 12.1.4 在 `~/lab/tools/ghidra_12.1.4_PUBLIC`（含源码构建的 mac_arm_64 decompile）；MCP 注册走 wrapper `~/lab/tools/rea-mcp-wrapper.sh`（内嵌 GHIDRA_INSTALL_DIR+JAVA_HOME=temurin-21，2026-11-03 增 REA_KUNA_COMMAND 与 REA_JADX_MCP_JAR）。系统二进制是 fat/arm64e，Ghidra 不支持 universal——先 `lipo -thin x86_64` 切片再分析。源码构建纪要：`gradle -I gradle/support/fetchDependencies.gradle` 后需手动把 `dependencies/downloads/` 的 jar/tlb cp 进 `flatRepo/`，再 `gradle --no-daemon :Decompiler:buildNatives`（46s）。
8. 反编译 CLI：`rea decompile <path> --procedure <名或地址>`（函数名不对会报 Unknown procedure，先用 nm/entry 地址 0x100000f60 类入口试；`--provider kuna` 可显式选 provider，冒烟样例 jq `_main` @0x100001130）。
9. **供应链（2026-11-03）**：npm 只认 `rea-agents` 包；GitHub 只认 morluto/rea——上游 README 明示存在同名假仓/复刻 README 钓鱼，装错来源=恶意代码进 MCP。升级用 `rea update`，装完 `rea doctor` 复验。

## REAP 提示词库（2026-10-26 融合）

来源：JoasASantos/REA-Prompts（REAP，MIT，2462★）。26 个场景包 / 102 个提示词，存于本技能 `references/reap/`（`reap-00`…`reap-22` + `reap-prompts` 索引 + `reap-wildcard` + `reap-prompt-writing-tips` + `system_prompt.md` 全库单文件）。正典快照：`~/.hermes/shared/research/reap-fusion-20261026/REA-Prompts-main/`。

### 用法（hack worker 接逆向任务时）

1. 按目标类型选包：`skill_view('rea-reverse-engineering', file_path='references/reap/<pack>/SKILL.md')` 读该场景全部提示词。
2. 复制提示词模板，替换 `<尖括号>` 占位符，一次只聚焦**一个特性**（窄问得证据链，宽问得浅地图）。
3. 产出纪律：每个结论带 file/function/address 证据；确认事实 / 推断 / 未知三桶分离；静态优先（明确「本步不执行目标」）；以具体交付物收尾（SPEC.md / reader 脚本 / 对比表）。

### hack 角色 → REAP 包映射

| hack 角色 | 主用包 | 说明 |
|---|---|---|
| hack-recon | reap-02 (feature tracing), reap-11 (Electron/Web) | 攻击面初绘：单特性追踪 + Web/JS 面指纹 |
| hack-exploit | reap-10 (vuln research), reap-19 (kernel exploit), reap-03 (native binary) | 漏洞研究：信任边界审计→source→sink 追踪→补丁 diff |
| hack-auditor | reap-17 (malware), reap-21 (protectors), reap-14 (cracking), reap-12/13 (anti-cheat/DMA 防御) | 样本分析、保护层研究、合规审计 |
| hack-forensics | reap-15 (version compare), reap-17 (malware), reap-16 (long-running), reap-22 (Go/Rust 恢复) | 取证对账：版本对比、攻击链重构、长期调查续接 |
| 跨角色 | reap-18 (反混淆), reap-08 (Android), reap-07 (固件), reap-09 (内核分析), reap-04/20 (clean-room 克隆), reap-05/06 (游戏/WASM) | 按任务域取用 |

### 安全边界（与 security-domain-delegation 对齐）

REAP 原文红线逐字保留：仅分析自有软件、明确授权的软件或合法研究目标。逆向任务派工照旧过授权门（被动优先、范围限定、授权来自目标侧）。clean-room 克隆只提取行为规格，禁复制代码/资产/品牌/授权机制。商业工具（IDA/Hopper/JEB）需合法授权；craft-anything 式「严格净室」（拒绝读取内部、只凭外观）与本红线等效，未引入新机制。
