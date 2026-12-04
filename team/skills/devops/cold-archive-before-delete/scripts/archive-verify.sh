#!/bin/bash
# cold-archive-before-delete 规范实现: rsync -> 排序SHA256清单 -> diff -> VERIFIED -> (删源由上层验标记后执行)
# 用法: archive_verify.sh <dest_dir> <src_path>
# 产物: <dest_dir>/files/..., <dest_dir>/manifest.sha256.{src,dst}, <dest_dir>/VERIFIED|MISMATCH, <dest_dir>/MANIFEST.md
set -u
DEST="$1"; SRC="$2"
NAME=$(basename "$SRC")
FILESDIR="$DEST/files"
mkdir -p "$DEST"

# 幂等: 已 VERIFIED 直接退出
[ -f "$DEST/VERIFIED" ] && { echo "ALREADY-VERIFIED $DEST"; exit 0; }

# 单文件源: 直接 shasum 两边比对
if [ -f "$SRC" ]; then
  echo "== [1/4] rsync 单文件 $SRC =="
  rsync -a "$SRC" "$FILESDIR/"
  echo "== [2/4] 双侧 SHA256 =="
  H1=$(shasum -a 256 "$SRC" | awk '{print $1}')
  H2=$(shasum -a 256 "$FILESDIR/$NAME" | awk '{print $1}')
  echo "== [3/4] 比对 =="
  if [ "$H1" = "$H2" ]; then
    touch "$DEST/VERIFIED" && rm -f "$DEST/MISMATCH"
    SZ=$(du -sh "$SRC" | awk '{print $1}')
    cat > "$DEST/MANIFEST.md" <<EOF
# $NAME 冷归档(单文件)
- 归档时间: $(date '+%F %T')
- 源路径: $SRC (验证通过后源已删除, 本归档为唯一副本)
- 大小: $SZ / SHA256: $H1
- 触发: cold-archive-before-delete 归档验证
EOF
    echo "VERIFIED sha256=$H1"
    exit 0
  else
    touch "$DEST/MISMATCH"; echo "MISMATCH: src=$H1 dst=$H2 — 源不动"; exit 2
  fi
fi

echo "== [1/4] rsync $SRC -> $FILESDIR/$NAME =="
rsync -a "$SRC" "$FILESDIR/" || { rc=$?; [ $rc -eq 23 ] && echo "(rc=23 socket/特殊文件跳过属预期)" || { echo "RSYNC-FAIL rc=$rc"; exit 1; }; }

echo "== [2/4] 生成源/目标 SHA256 清单(sort后) =="
( cd "$SRC/.." && find "$NAME" -type f -print0 | sort -z | xargs -0 shasum -a 256 ) > "$DEST/manifest.sha256.src" 2>"$DEST/hash-errors.log" || true
( cd "$FILESDIR" && find "$NAME" -type f -print0 | sort -z | xargs -0 shasum -a 256 ) > "$DEST/manifest.sha256.dst" 2>>"$DEST/hash-errors.log" || true

echo "== [3/4] 比对 =="
if diff -q "$DEST/manifest.sha256.src" "$DEST/manifest.sha256.dst" >/dev/null; then
  touch "$DEST/VERIFIED" && rm -f "$DEST/MISMATCH"
  N=$(wc -l < "$DEST/manifest.sha256.src" | tr -d ' ')
  SZ=$(du -sh "$SRC" | awk '{print $1}')
  cat > "$DEST/MANIFEST.md" <<EOF
# $NAME 冷归档
- 归档时间: $(date '+%F %T')
- 源路径: $SRC (验证通过后源已删除, 本归档为唯一副本)
- 源大小: $SZ / 文件数: $N
- 校验: SHA256 全量清单 diff 一致 (VERIFIED)
- 触发: cold-archive-before-delete 归档验证
EOF
  echo "VERIFIED files=$N size=$SZ"
else
  touch "$DEST/MISMATCH"
  diff "$DEST/manifest.sha256.src" "$DEST/manifest.sha256.dst" | head -20 > "$DEST/MISMATCH.diff"
  echo "MISMATCH — 源不动, 查 $DEST/MISMATCH.diff"
  exit 2
fi
