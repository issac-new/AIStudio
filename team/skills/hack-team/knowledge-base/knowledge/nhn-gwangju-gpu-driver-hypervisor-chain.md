# 情报：NHN Cloud 光州国家 AI 数据中心 GPU 驱动链入侵（容器→hypervisor 越层 + CSP 责任共担单点失效）

- 标签: nhn-cloud / gpu-driver / hypervisor / container-escape / gpu-cloud / csp-responsibility / kisa / ioc
- 概括: 攻击者用 NVIDIA GPU 驱动漏洞（CVE 未公布）打 NHN Cloud 光州国家 AI 数据中心容器，越层到 hypervisor 植入恶意软件——GPU 算力云初始访问面、容器→VMM 越层、CSP 责任共担单点失效三个角度全库零覆盖
- 类型: fact
- 日期: 2026-12-16

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层）

### 来源与交叉核验（六源一致，confidence=observed）

- NHN Cloud 官方公告 2026-12-06（nhncloud.com/cab-api/cab/v4.0/oc/notices/10363）
  ——一手源，EffectStory 引用其原文（未公布 CVE/驱动版本/逃逸机制）。
- FreeBuf 2026-12-07 译稿（本卡证据源 516617）。
- 韩联社 Yonhap AKR20261207016800017（2026-12-07）、Seoul Economic Daily
  en.sedaily.com（2026-12-07）、Digital Daily ddaily.co.kr（2026-12-08，
  责任共担深度分析 + CVE-2026-47501 同类参照）、TechRadar / BleepingComputer
  （2026-12-07）转述要点一致：时间线、双 IP、KISA 报备、个人数据未确认泄露。
- EffectStory（2026-12-09）7 源聚合补充：KISA boho.or.kr NVIDIA 驱动修复
  版本清单（三个驱动 CVE 评 7.8）、NHN Payco 约 570 万个人会员数据泄露
  （affiliates 关联面）、光州市公共区/私有区网络隔离声明、科技部收到
  LG 能源/LG CNS/NHN Cloud 三家事故报告并评估联合公私调查组。

### 事件档案（confidence=observed）

- 时间线：首次入侵尝试 2026-11-29 05:25 KST → 12-05 确认入侵+打补丁 →
  12-06 官网公告 → 12-07 09:00 KST 全区域 API 恢复。
- 攻击链（官方口径）：NVIDIA GPU 驱动漏洞 → 光州 Region 容器未授权访问 →
  部分 hypervisor 发现恶意软件 → 其上运行的部分客户虚拟服务器存在外联痕迹。
  **容器→hypervisor 越层机制官方未公布**——这是本事件最关键的未解技术缺口。
- IOC（外部 IP）：84.32.70.155、66.165.226.43。NHN Cloud 请客户自查通信
  日志并回报。
- 影响面：约 200 家机构/商业客户在光州跑 AI 负载；NHN Cloud 7200+ 国内外
  客户（韩国银行、Coupang、HYBE、多家政府机构）。个人数据泄露截至公告
  未确认（≠未发生）。
- 处置：封攻击路径+双 IP、停被攻陷管理工具 API、下线隔离跳板节点、
  删除判定泄露的权限、全量更换认证凭证、KISA 报备、开通客户赔偿通道。

### 参照 CVE 与归因边界（confidence=inferred，勿混淆）

- CVE-2026-47501：NVIDIA GPU 驱动，2026-09 底补丁，容器内普通用户越权
  至主机 root 的同类漏洞（NVIDIA 当批评 7.8 的三个驱动 CVE 之一）；
  韩媒报道 Naver Cloud/KT Cloud 均称当时已排查打补丁。
- **事件本体所用漏洞未被证实为 CVE-2026-47501**：NHN Cloud 只说
  "部分 NVIDIA GPU 驱动漏洞"，NVIDIA 公告与 KISA 通告均未点名关联
  （EffectStory 编辑分析明确警告勿过早归因三 CVE）。

### 红队视角（验证路径，仅授权 engagement 内使用）

- **GPU 算力云初始访问面**：GPU 驱动 = hypervisor/主机层的直连攻击入口，
  与 NVIDIA Container Toolkit 相互独立（官方安装文档）；资产测绘时
  GPU 节点驱动版本清单是独立攻击面变量（nvidia-smi --query-gpu=
  driver_version 全节点盘点 → 对照 NVIDIA PSIRT 通告矩阵）。
- **容器→hypervisor 越层**：形态上属容器逃逸族（本库已有
  aboutsecurity-arsenal 索引层 docker/k8s 逃逸条目），但 GPU 驱动链
  是新入口——验证路径：容器内 GPU 直通设备（/dev/nvidia*）可达性 →
  驱动 ioctl 攻击面 → 已知驱动 CVE 提权族（CVE-2026-47501 形状）。
- **云租户侧横向**：hypervisor 沦陷后同宿主多租户全暴露（VPC 逻辑隔离
  在其下失效）——红队报告影响评估时区分「单容器/单 VM」与「宿主层」
  两档 blast radius。

### 蓝队/审计视角（防御侧增量）

- GPU 节点纳入驱动补丁基线管理（与 OS 包管理分轨，NVIDIA 官方源跟踪）。
- hypervisor 完整性监控 + 容器→宿主越层检测（本文事件证明该层真实可达）。
- 出口流量 IOC 核查：84.32.70.155 / 66.165.226.43 双 IP 历史日志回溯
  （本事件官方唯一可操作 IOC）。
- CSP 单点失效的客户侧预案：责任共担模型下客户无法自证运营商层安全，
  只能做「事后损害最小化」——凭证全量轮换 + 外联记录留存是本事件
  给出的两个客户侧动作（NHN Cloud 官方指引）。

### 证据要求（对齐 poc-evidence-snapshot）

复跑者留：NVIDIA PSIRT 通告版本矩阵截图/JSON、GPU 节点驱动版本清单
（命令+输出）、双 IP 日志核查结果（正/负均留痕）。引用本条目结论时
注意 limitations：官方未公布 CVE 与逃逸机制，归因类推断必须显式标注
inferred 等级。
