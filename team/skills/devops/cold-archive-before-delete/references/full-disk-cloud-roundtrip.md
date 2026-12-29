# 整盘云备份→格盘→全量恢复（round-trip 配方）

外置盘整盘清空/换文件系统（APFS 化）的全流程。无人值守链纪律（单实例锁、幂等门、阶段门侧日志、重下先删目标、健康轮询）见 skill `longrunning-chain-ops`，本文件不重复；这里只写整盘 round-trip 特有的步骤与判据。

## 0. 全量点名（动手前置门）

对盘上每个顶层目录逐一点名，分类三选一：backup / excluded（可再生）/ covered（已有其他备份）。不许有「既不在备份单也不在排除单」的灰色项。

- 点名靠 marker 不靠实测会漏：目录上「已迁内置」标记是声明不是事实，`ls`+`du` 实测内置目标在位且量级一致才算已迁；marker 在、实物不在 = 事实孤本，进备份清单。
- 容器占用单独枚举：`docker ps -q | xargs docker inspect --format '{{.Name}} {{range .Mounts}}{{.Source}} {{end}}'` grep 盘名，命中的数据卷全部进备份清单。
- 配置类目录（agent、CLI 工具）在外置盘出现的，先 du 判是真数据还是空壳再定性。
- 用户追加追问「确保没漏」= 触发全量重盘点，不是增量补两个目录——第二轮逐项过堂通常还能抓出漏网。

## 1. 打包（frozen source + 先验后传）

- tar 前停写入者（数据栈 `docker compose stop`）；打包机剩余容量必须大于源大小——中途盘满产出静默截断包。
- 大源分卷：`tar -cf - <src> | split -b 6g - <staging>/<name>.tar.part-`。
- **上传前先验包**：`cat <name>.tar.part-* | tar -t >/dev/null` 全量读一遍 + 「卷数×单卷上限 ≈ `du -sb` 源大小」对账。验过才传——先传后验的截断包返工 = 删云端目录整批重传。
- 重打包升级后立即删旧云端目录与旧本地暂存——恢复链按路径取卷，旧代截断包留在云端必被误下、整段白跑。

## 2. 上传（串行单车道 + 台账）

- 逐卷串行上传：单流 5-6 MB/s 稳定、零重试；并行多流易触发限速与失败重传。
- 每卷落云后对哈希/大小，台账一行一卷；续跑按台账判卷，云端 ls 在位即跳过。
- 敏感件剔除清单先行（密码/密钥/token 全拦），其余明文直传用户自己的云账号——用户已裁决为默认口径，不为等加密密码停管线。

## 3. 机械核验门（替代人工放行）

用户预授权格盘后（「传完直接格，别再问」），人工门换成 fail-closed 机械门，全过才动盘：

1. 台账卷序列连续、无缺号；
2. 逐卷云端 ls 在位且大小匹配；
3. 整包抽样回读对哈希。

任一不过：停手、告警、不动盘。

## 4. 格盘与重挂

- 先 `osascript -e 'quit app "Docker Desktop"'`——容器占用卷会拒绝卸载；Docker 被退出后会自动重拉起。
- `diskutil eraseDisk APFS <name> <disk>` 秒级完成；幂等门读 `diskutil info` 的文件系统类型，已是目标类型即跳过。

## 5. 恢复

- 下载暂存放目标盘自身（如 `.restore2/`），下完即解即删；开工前 df 确认放得下最大单档。
- 恢复器纪律照 `longrunning-chain-ops`：单实例锁、重下先删目标、进度条走侧日志、每档 DONE_ITEM 行、全程 FINISH 行带双盘 df。
- 解包用 Python tarfile，不用 bsdtar——macOS bsdtar 读不动 GNU 特殊头的包，Python tarfile 能读全。骨架：

  ```python
  import tarfile
  with tarfile.open(p) as t:
      for m in t.getmembers():
          try:
              t.extract(m, dest, filter='tar')   # filter='tar' 放行符号链接
          except (PermissionError, KeyError):
              # 逐成员容错：chmod 后重试、重复成员跳过——坏件不拖垮整包
              ...
  ```

- 先 `tar -tf <包> | head -1` 看首成员路径再定解包目录（包内 `lab/...` 解在卷根，`./...` 解在暂存目录），防解错层级。
- 数据栈次序：数据卷归位 → compose up → 轮询健康门（HTTP 200）→ `docker ps` 计数与格盘前一致。
- 抽查验收：每档抽 1-2 个子树 ls 在位 + 关键仓 `git log -1` 可读；`ls <staging> | wc -l` 应为 0（暂存清干净）。
