"""host-safe-update.sh 的契约：九个阶段的顺序、树写锁与看门狗的交接、失败回滚、退出码。

夹具是临时目录里搭出来的假宿主：HSU_HOME 下一个 git 检出树（发行版标签 v1.0.0，待升级到的
v1.1.0）、假的 overlay.py / apply-source-patches.sh / pre-update-quiesce.sh / 树写锁库，以及 PATH
最前面的假 hermes。假脚本按真脚本的可观测行为来写，依据注在各自的模板里：

- 管线自己取树写锁（被持有就打印 SKIP 并返回 0），尾段把看门狗装回；
- 更新器开跑先停看门狗、退出时装回，树不纯净就按真更新器的口径储藏并恢复；
- ``gateway status`` 在网关没运行时也返回 0；
- ``overlay.py restore`` 自己取树写锁，持有者不是自己就返回 3。

一律在临时 home 里跑，不读写真实的 ~/.hermes；假脚本的调用记录与配置开关放在 HSU_HOME 之外，
这样「预检零写操作」可以直接拿整个 home 的前后快照来对账。夹具根放在 /tmp 下并控制长度：
macOS 的 unix 套接字路径上限是 104 字节，系统默认的临时目录放不下。
"""
from __future__ import annotations

import fcntl
import hashlib
import json
from collections.abc import Iterator
import os
import re
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "team/skills/devops/hermes-gateway-operations/scripts/host-safe-update.sh"
BASH = "/bin/bash"  # macOS 自带的 3.2：用它执行脚本本体，兼容性就是被测行为的一部分

CREATED = "agent/overlay_feature.py"       # 镜像新建的文件（覆盖层）
TRACKED = "agent/core.py"                   # 镜像改写的已跟踪文件
JUNK = "agent/core.py.bak.123"              # 不属于镜像、未被忽略的未跟踪文件
IGNORED_JUNK = "agent/scratch.log"          # 被忽略规则挡住的未跟踪文件

STAGE_NAMES = ["0 预检", "1 停看门狗", "2 取树写锁", "3 记回滚点", "4 还原纯净", "5 ", "5b 再停看门狗",
               "6 管线", "7 验证", "8 重启网关", "9 收尾"]
STAGE_ORDER_SKIP = ["5 更新（已跳过）" if name == "5 " else name for name in STAGE_NAMES]
STAGE_ORDER_FULL = ["5 更新" if name == "5 " else name for name in STAGE_NAMES]

# ── 假脚本的模板 ────────────────────────────────────────────────────────────────
FAKE_GATE = r"""#!/usr/bin/env bash
# 假的树写锁库：协议同宿主 patches/lib/tree_write_gate.sh——mkdir 原子锁、holder 记 pid、
# 只有持有者本人能放锁。差别只在日志落点：记录到 FAKE_RECORD_DIR，不写任何真实日志。
if [ -n "${_FAKE_TREE_WRITE_GATE_LOADED:-}" ]; then
  return 0 2>/dev/null || exit 0
fi
_FAKE_TREE_WRITE_GATE_LOADED=1

gate_take_lock() {
  local tree="$1"
  if mkdir "$tree/.write-lock" 2>/dev/null; then
    echo "pid=$$" > "$tree/.write-lock/holder"
    echo "gate:take:$$" >> "${FAKE_RECORD_DIR:?}/calls.log"
    return 0
  fi
  return 1
}

gate_release_lock() {
  local tree="$1" holder_pid
  holder_pid=$(sed -n 's/^pid=//p' "$tree/.write-lock/holder" 2>/dev/null)
  if [ "$holder_pid" = "$$" ]; then
    rm -f "$tree/.write-lock/holder"
    rmdir "$tree/.write-lock"
    echo "gate:release:$$" >> "${FAKE_RECORD_DIR:?}/calls.log"
  fi
}
"""

FAKE_QUIESCE = r"""#!/usr/bin/env bash
# 假的 pre-update-quiesce.sh：记录 stop/start/status，状态记在 FAKE_RECORD_DIR。
# 开关文件 quiesce-stop-fails / quiesce-start-fails 存在时返回 1——真脚本在仍有作业在载、
# 或没能装上时就是这样。
set -u
REC="${FAKE_RECORD_DIR:?}"
echo "quiesce:$1" >> "$REC/calls.log"
case "${1:-}" in
  stop)
    if [ -e "$REC/quiesce-stop-fails" ]; then echo "PASS=NO still-loaded=1"; exit 1; fi
    echo stopped > "$REC/quiesce.state"; echo "PASS=YES"; exit 0 ;;
  start)
    if [ -e "$REC/quiesce-start-fails" ]; then echo "PASS=NO not-loaded=1"; exit 1; fi
    echo started > "$REC/quiesce.state"; echo "PASS=YES"; exit 0 ;;
  status) cat "$REC/quiesce.state"; exit 0 ;;
esac
exit 2
"""

FAKE_PIPELINE = r"""#!/usr/bin/env bash
# 假的 apply-source-patches.sh：三点行为与真管线一致——自己取树写锁（被持有就 SKIP 并返回 0）；
# 把覆盖层写进树并登记镜像；尾段把看门狗装回。SPECS 清单放在文件末尾，供包装脚本在镜像
# 清单读不到时回退解析。开关（FAKE_RECORD_DIR 下）：pipeline-conflict=有补丁套不上，如实报告
# 部分镜像；pipeline-lies=镜像其实是部分镜像，管线却报告认证成功。
set -u
REC="${FAKE_RECORD_DIR:?}"
HSU_HOME="${HSU_HOME:?}"
TREE="$HSU_HOME/hermes-agent"
STORE="$HSU_HOME/cache/overlay-certified"
TRIGGER="${OVERLAY_TRIGGER:-manual}"
echo "pipeline" >> "$REC/calls.log"

. "$HSU_HOME/patches/lib/tree_write_gate.sh"
if ! gate_take_lock "$TREE"; then
  echo "SKIP run: tree write lock held (pid x) — another pipeline is writing the tree"
  exit 0
fi

mode=certified
[ -e "$REC/pipeline-conflict" ] && mode=conflict
[ -e "$REC/pipeline-lies" ] && mode=lies

apply_overlay() {
  local head id partial
  head=$(git -C "$TREE" rev-parse HEAD)
  id="${head:0:16}"          # 真 overlay.py 的镜像 id 是 16 位十六进制
  partial="[]"
  [ "$1" = certified ] || partial='[["fake.patch", "does not apply"]]'
  mkdir -p "$TREE/agent"
  printf '# overlay feature from pipeline\n' > "$TREE/agent/overlay_feature.py"
  printf '# overlay-marker\n' >> "$TREE/agent/core.py"
  # 开关 pipeline-extra-created：这次管线多新建一个文件（新补丁带来的），登记进镜像清单；
  # 文件内容是它的相对路径，留空则是 agent/new_overlay.py
  files='{"agent/overlay_feature.py": {"kind": "created"}, "agent/core.py": {"kind": "tracked"}}'
  extra=""
  if [ -f "$REC/pipeline-extra-created" ]; then
    extra=$(cat "$REC/pipeline-extra-created")
    [ -n "$extra" ] || extra="agent/new_overlay.py"
    printf '# extra overlay file\n' > "$TREE/$extra"
    files="${files%\}}, \"$extra\": {\"kind\": \"created\"}}"
  fi
  # 变体产物（冲突、谎报、多一个补丁）与默认产物不是同一份输入。真 overlay.py 的镜像 id 由基座提交
  # 与补丁指纹决定，同基座同补丁结果必然相同；这里也按输入区分，否则失败的那次会覆盖掉回滚点镜像
  if [ "$mode" != certified ] || [ -e "$REC/pipeline-extra-created" ]; then
    id=$(printf '%s|%s|%s' "$head" "$mode" "$files" | shasum -a 256 | cut -c1-16)
  fi
  mkdir -p "$STORE/images/$id"
  printf '{"schema": 2, "id": "%s", "base": "%s", "partial": %s, "files": %s}\n' "$id" "$head" "$partial" "$files" > "$STORE/images/$id/manifest.json"
  ln -sfn "images/$id" "$STORE/current"
}
apply_overlay "$mode"
# 开关 pipeline-dirties：管线还在覆盖层之外留下一个已跟踪改动（半途而废的构建或补丁就是这样）
[ -e "$REC/pipeline-dirties" ] && printf 'half-applied\n' >> "$TREE/README.md"
[ "$mode" = certified ] && date +%s > "$TREE/.hermes-code-certified-stamp"
if [ "$mode" = conflict ]; then
  echo "CONFLICT fake.patch — does not apply on this release; SKIPPED in certified image"
fi
bash "$HSU_HOME/bin/pre-update-quiesce.sh" start >/dev/null 2>&1
gate_release_lock "$TREE"
if [ "$mode" = conflict ]; then
  echo "STAMP-SKIPPED (overlay not fully certified) — see OVERLAY/TREE_CONFLICTED lines above"
  echo "=== done: overlay NOT fully certified (trigger=$TRIGGER) — action required ==="
  exit 1
fi
echo "=== done: overlay certified (trigger=$TRIGGER) ==="
exit 0

SPECS=(
  "overlay.patch"
)
"""

FAKE_HERMES = r"""#!/usr/bin/env bash
# 假的 hermes 命令：记录子命令；update / gateway restart / gateway status 按真命令的
# 可观测行为来演。开关（FAKE_RECORD_DIR 下）：
#   update-target=目标标签  update-stay=不移动 HEAD  update-rc=退出码
#   update-hold=先睡几秒  update-stdout=要打印的内容  update-leaves-marker=留下更新标记
#   restart-rc=退出码  restart-noop=返回 0 但进程号不变  gateway-down=网关没在运行
#   restart-lag=N=重启后的前 N 次状态读数仍报旧进程号（真机的重启是异步的）
set -u
REC="${FAKE_RECORD_DIR:?}"
HSU_HOME="${HSU_HOME:?}"
TREE="$HSU_HOME/hermes-agent"
QUIESCE="$HSU_HOME/bin/pre-update-quiesce.sh"
echo "hermes:$*" >> "$REC/calls.log"

case "${1:-}" in
  update)
    bash "$QUIESCE" stop >/dev/null 2>&1
    new="v1.1.0"
    [ -f "$REC/update-target" ] && new=$(cat "$REC/update-target")
    if [ -f "$REC/update-hold" ]; then sleep "$(cat "$REC/update-hold")"; fi
    # 纯净度口径同更新器的 _scan_local_changes：已跟踪有改动，或未跟踪条目与目标树撞路径，才算脏
    dirty=no
    status=$(git -C "$TREE" status --porcelain --untracked-files=normal)
    while IFS= read -r line; do
      [ -n "$line" ] || continue
      case "$line" in
        '?? '*)
          path="${line#\?\? }"; path="${path%/}"
          if git -C "$TREE" cat-file -e "$new^{tree}:$path" 2>/dev/null; then dirty=yes; fi ;;
        *) dirty=yes ;;
      esac
    done <<< "$status"
    echo "$dirty" > "$REC/update-saw-dirty"
    if [ "$dirty" = yes ]; then
      echo "→ Local changes detected — stashing before update..."
      git -C "$TREE" stash push --include-untracked -m hermes-update-autostash-test -- . ':(exclude).write-lock' >/dev/null 2>&1
    fi
    if [ ! -e "$REC/update-stay" ]; then
      git -C "$TREE" checkout -q --detach "$new"
    fi
    if [ "$dirty" = yes ] && [ ! -e "$REC/update-stay" ]; then
      echo "→ Restoring local changes..."
      git -C "$TREE" stash pop >/dev/null 2>&1
      echo "⚠ Local changes were restored on top of the updated codebase."
    fi
    if [ -f "$REC/update-stdout" ]; then cat "$REC/update-stdout"; fi
    if [ -e "$REC/update-leaves-marker" ]; then echo killed > "$HSU_HOME/.hermes-update-in-progress"; fi
    bash "$QUIESCE" start >/dev/null 2>&1
    rc=0
    [ -f "$REC/update-rc" ] && rc=$(cat "$REC/update-rc")
    exit "$rc"
    ;;
  gateway)
    case "${2:-}" in
      restart)
        # 每次重启都换一个新的进程号；带 restart-lag 时新进程号先放在旁边，状态读够次数才生效
        if [ ! -e "$REC/restart-noop" ]; then
          old=111
          [ -f "$REC/gateway-pid" ] && old=$(cat "$REC/gateway-pid")
          echo $(( old + 111 )) > "$REC/gateway-pid.new"
          rm -f "$REC/restart-reads"
          [ ! -f "$REC/restart-lag" ] && mv "$REC/gateway-pid.new" "$REC/gateway-pid"
        fi
        rc=0
        [ -f "$REC/restart-rc" ] && rc=$(cat "$REC/restart-rc")
        echo "✓ Stopped gateway for this profile"
        echo "Starting gateway..."
        exit "$rc"
        ;;
      status)
        if [ -f "$REC/gateway-pid.new" ]; then
          reads=$(( $(cat "$REC/restart-reads" 2>/dev/null || echo 0) + 1 ))
          echo "$reads" > "$REC/restart-reads"
          [ "$reads" -gt "$(cat "$REC/restart-lag")" ] && mv "$REC/gateway-pid.new" "$REC/gateway-pid"
        fi
        if [ -e "$REC/gateway-down" ]; then
          echo "✗ Gateway is not running"
        else
          pid=111
          [ -f "$REC/gateway-pid" ] && pid=$(cat "$REC/gateway-pid")
          echo "✓ Gateway is running (PID: $pid)"
        fi
        exit 0
        ;;
    esac
    ;;
esac
exit 0
"""

FAKE_OVERLAY = r'''#!/usr/bin/env python3
"""假的 overlay.py（测试夹具，只在临时 home 里跑）。

按树的真实状态回答 status / verify，restore 按 current 指向的镜像写回。
开关（FAKE_RECORD_DIR 下）：overlay-verify=强制 verify 结果；overlay-no-image=status 不报镜像 id；
manifest-unreadable=只认 current 指向的镜像，不读清单（清单文件由用例另行弄坏）。
"""
import json
import os
import subprocess
import sys

REC = os.environ["FAKE_RECORD_DIR"]


def switch(name):
    return os.path.exists(os.path.join(REC, name))


def record(name):
    with open(os.path.join(REC, "calls.log"), "a", encoding="utf-8") as handle:
        handle.write("overlay:%s\n" % name)


def main():
    args = sys.argv[1:]
    home = os.environ.get("HSU_HOME", "")
    while len(args) >= 2 and args[0] == "--home":
        home, args = args[1], args[2:]
    command = args[0] if args else ""
    record(command)
    tree = os.path.join(home, "hermes-agent")
    store = os.path.join(home, "cache", "overlay-certified")

    def git(*parts):
        return subprocess.run(["git", "-C", tree, *parts], capture_output=True, text=True).stdout.strip()

    def current():
        try:
            return os.path.basename(os.readlink(os.path.join(store, "current")))
        except OSError:
            return ""

    def manifest(image):
        if not image or switch("manifest-unreadable"):
            return None
        try:
            with open(os.path.join(store, "images", image, "manifest.json"), encoding="utf-8") as handle:
                return json.load(handle)
        except (OSError, ValueError):
            return None

    def verify():
        image = current()
        data = manifest(image)
        if switch("manifest-unreadable"):
            return ("PASS", 0) if image else ("FAIL", 1)
        if data is None or data.get("base") != git("rev-parse", "HEAD"):
            return "FAIL", 1
        for rel in (data.get("files") or {}):
            if not os.path.isfile(os.path.join(tree, rel)):
                return "FAIL", 1
        # 同真 overlay.py：覆盖层之外有已跟踪文件被改动，树就不算认证镜像（foreign）
        changed = [line for line in git("diff", "--name-only", "HEAD").splitlines() if line]
        if [rel for rel in changed if rel not in (data.get("files") or {})]:
            return "FAIL", 1
        if data.get("partial"):
            return "PARTIAL", 2
        return "PASS", 0

    if command == "status":
        image = "" if switch("overlay-no-image") else current()
        result, code = verify()
        if switch("overlay-verify"):
            forced = open(os.path.join(REC, "overlay-verify"), encoding="utf-8").read().strip()
            if forced in ("PASS", "FAIL", "PARTIAL"):
                result, code = forced, {"PASS": 0, "FAIL": 1, "PARTIAL": 2}[forced]
        head = git("rev-parse", "HEAD") or "0" * 40
        base = (manifest(current()) or {}).get("base") or head
        print("repo: %s" % tree)
        print("specs: 1 entries from %s" % os.path.join(home, "patches", "apply-source-patches.sh"))
        if image:
            print("image: %s built 2026-12-06T00:00:00+0800 base=%s files=2" % (image, base[:10]))
        else:
            print("image: none")
        print("verify: %s head=%s release=%s tag=%s (no file differences)"
              % (result, head[:10], base[:10], git("describe", "--tags", "--exact-match", "HEAD")))
        print("checkout: free")
        sys.exit(code)

    if command == "restore":
        holder = ""
        try:
            with open(os.path.join(tree, ".write-lock", "holder"), encoding="utf-8") as handle:
                holder = "".join(line[4:] for line in handle if line.startswith("pid=")).strip()
        except OSError:
            pass
        if holder and holder != str(os.getpid()):
            print("ERROR tree write lock held by pid %s — another pipeline is writing the tree" % holder)
            sys.exit(3)
        data = manifest(current())
        if data is None:
            print("ERROR no certified image — run `overlay.py build` first")
            sys.exit(5)
        written = 0
        for rel, meta in sorted((data.get("files") or {}).items()):
            path = os.path.join(tree, rel)
            if meta.get("kind") == "absent":
                if os.path.exists(path):
                    os.remove(path)
            else:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                if meta.get("kind") == "created":
                    text = "# overlay feature from image %s\n" % data["id"]
                else:
                    base_text = subprocess.run(["git", "-C", tree, "show", "%s:%s" % (data["base"], rel)],
                                               capture_output=True, text=True).stdout
                    text = base_text + "# overlay-marker\n"
                with open(path, "w", encoding="utf-8") as handle:
                    handle.write(text)
            written += 1
        result, code = verify()
        print("RESTORED %d file(s); verify %s (no file differences)" % (written, result))
        sys.exit(code)

    print("usage")
    sys.exit(4)


main()
'''

# 一枚真实的 git 补丁：只新建 agent/overlay_feature.py，供 SPECS 回退路径解析
FAKE_PATCH = """diff --git a/agent/overlay_feature.py b/agent/overlay_feature.py
new file mode 100644
index 0000000..e69de29
--- /dev/null
+++ b/agent/overlay_feature.py
@@ -0,0 +1 @@
+# overlay feature
"""

VENDOR_MD = """# vendor/ 上游基线台账

| 树 | commit | 版本 | upstream remote | 提取方式 |
|---|---|---|---|---|
| hermes-studio | `f37a6d94e` | v0.8.39 | https://example.invalid/studio.git | 同上 |
| hermes-agent | `a6d60eda2a` | {baseline} | https://example.invalid/agent.git | 同上 |
"""


# ── 夹具 ────────────────────────────────────────────────────────────────────────
def _git_env() -> dict:
    return {key: value for key, value in os.environ.items() if not key.startswith("GIT_")} | {
        "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}


def _git(cwd: Path, *args: str) -> str:
    return subprocess.run(
        ["git", "-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid",
         "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", "-C", str(cwd), *args],
        check=True, capture_output=True, text=True, env=_git_env()).stdout.strip()


class GatewaySock:
    """真的 unix 套接字网关：一次连接一问一答，线协议同 gateway/control_socket.py。"""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.reads = 0
        self.work: object = []          # 列表（每次都一样）或可调用（按第几次读数变化）
        self._server: socket.socket | None = None
        self._running = False

    def start(self) -> None:
        if self.path.exists():
            self.path.unlink()
        self._server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self._server.bind(str(self.path))
        self._server.listen(8)
        self._server.settimeout(0.2)
        self._running = True
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self) -> None:
        assert self._server is not None
        while self._running:
            try:
                conn, _ = self._server.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            with conn:
                conn.settimeout(2)
                try:
                    conn.recv(65536)
                except OSError:
                    continue
                work = self.work(self.reads) if callable(self.work) else list(self.work)
                self.reads += 1
                reply = {"ok": True, "protocol": 1,
                         "result": {"active_work": work, "active_agents": len(work)}}
                try:
                    conn.sendall((json.dumps(reply) + "\n").encode())
                except OSError:
                    pass

    def stop(self) -> None:
        self._running = False
        if self._server is not None:
            try:
                self._server.close()
            except OSError:
                pass
        if self.path.exists():
            self.path.unlink()


class Host:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.home = root / "home"
        self.tree = self.home / "hermes-agent"
        self.rec = root / "rec"
        self.bin = root / "bin"
        self.calls = self.rec / "calls.log"
        self.logs = self.home / "logs" / "safe-update"
        self.old_head = ""
        self.new_head = ""
        self.gateway: GatewaySock | None = None

    def env(self, **extra: str) -> dict:
        base = _git_env()
        base.update({
            "PATH": f"{self.bin}{os.pathsep}{os.environ.get('PATH', os.defpath)}",
            "HOME": str(self.root / "userhome"),        # 让 $HOME/.hermes 的默认值也落不到真实宿主
            "HSU_HOME": str(self.home),
            "HSU_PYTHON": sys.executable,
            "FAKE_RECORD_DIR": str(self.rec),
            "HSU_DRAIN_MAX_WAIT": "1",
            "HSU_DRAIN_POLL": "1",
            "HSU_RESTART_WAIT": "5",
            "HSU_STATUS_WAIT": "2",
            # 阈值不随真机磁盘余量浮动：夹具的检出树在临时目录里，脚本查的是它所在盘的真实可用空间，
            # 系统盘长期不足 10 GB 时整套用例在预检就被拒（2026-12-19、12-23 两次环境红，44 例）。
            # 测阈值本身的用例自己传值。
            "HSU_MIN_FREE_GB": "0",
        })
        base.update(extra)
        return base

    def run(self, *args: str, timeout: int = 120, **extra: str) -> subprocess.CompletedProcess:
        return subprocess.run([BASH, str(SCRIPT), *args], env=self.env(**extra), capture_output=True,
                              text=True, encoding="utf-8", errors="replace", timeout=timeout)

    def git(self, *args: str) -> str:
        return _git(self.tree, *args)

    def knob(self, name: str, text: str = "") -> None:
        (self.rec / name).write_text(text, encoding="utf-8")

    def serve(self, work: object = ()) -> GatewaySock:
        self.gateway = GatewaySock(self.home / "gateway.sock")
        self.gateway.work = work
        self.gateway.start()
        return self.gateway

    def certify(self) -> None:
        """让宿主回到「认证镜像」状态：跑一次假管线。开关与调用记录在同一个目录，
        管线自己写下的那几行调用记录跑完截掉，不污染本用例的断言。"""
        before = self.calls.read_text(encoding="utf-8") if self.calls.exists() else ""
        subprocess.run([BASH, str(self.home / "patches" / "apply-source-patches.sh")],
                       capture_output=True, text=True, env=self.env())
        self.calls.write_text(before, encoding="utf-8")


def _build(host: Host) -> None:
    for folder in (host.tree / "agent", host.home / "patches" / "lib", host.home / "bin",
                   host.home / "cache" / "overlay-certified" / "images", host.rec, host.bin,
                   host.root / "userhome"):
        folder.mkdir(parents=True, exist_ok=True)

    # 检出树：两个发行版，宿主停在旧的这个上（游离 HEAD，与真实宿主一致）
    host.git("init", "-q")
    (host.tree / TRACKED).write_text("def core():\n    return 1\n", encoding="utf-8")
    (host.tree / "README.md").write_text("release 1.0.0\n", encoding="utf-8")
    (host.tree / ".gitignore").write_text("*.log\n", encoding="utf-8")
    # v1.0.0 独有的文件：新版删掉它。回滚切回 v1.0.0 时，这个路径上若有未跟踪文件，git 会拒绝覆盖
    (host.tree / "agent" / "legacy.py").write_text("LEGACY = 1\n", encoding="utf-8")
    host.git("add", "-A")
    host.git("commit", "-q", "-m", "v1.0.0")
    host.git("tag", "v1.0.0")
    host.old_head = host.git("rev-parse", "HEAD")
    (host.tree / TRACKED).write_text("def core():\n    return 2\n", encoding="utf-8")
    (host.tree / "agent" / "new_in_1_1.py").write_text("NEW = 1\n", encoding="utf-8")
    (host.tree / "agent" / "legacy.py").unlink()
    host.git("add", "-A")
    host.git("commit", "-q", "-m", "v1.1.0")
    host.git("tag", "v1.1.0")
    host.new_head = host.git("rev-parse", "HEAD")
    host.git("checkout", "-q", "--detach", "v1.0.0")
    exclude = host.tree / ".git" / "info" / "exclude"
    exclude.write_text(exclude.read_text(encoding="utf-8") + "/.hermes-code-certified-stamp\n", encoding="utf-8")

    fakes = {
        host.home / "patches" / "lib" / "tree_write_gate.sh": FAKE_GATE,
        host.home / "bin" / "pre-update-quiesce.sh": FAKE_QUIESCE,
        host.home / "patches" / "apply-source-patches.sh": FAKE_PIPELINE,
        host.bin / "hermes": FAKE_HERMES,
        host.home / "patches" / "overlay.py": FAKE_OVERLAY,
        host.home / "patches" / "overlay.patch": FAKE_PATCH,
    }
    for path, text in fakes.items():
        path.write_text(text, encoding="utf-8")
        path.chmod(0o755)
    (host.rec / "quiesce.state").write_text("started", encoding="utf-8")
    host.calls.write_text("", encoding="utf-8")
    host.certify()

    # 不属于镜像的未跟踪文件：真实宿主上有几百个（.bak.<毫秒> 等），这里放两个
    (host.tree / JUNK).write_text("leftover\n", encoding="utf-8")
    (host.tree / IGNORED_JUNK).write_text("ignored leftover\n", encoding="utf-8")


@pytest.fixture()
def host() -> Iterator[Host]:
    # macOS 的 unix 套接字路径上限 104 字节，系统默认临时目录加 home/gateway.sock 会超
    base = "/tmp" if os.path.isdir("/tmp") else tempfile.gettempdir()
    root = Path(tempfile.mkdtemp(prefix="host-safe-update-", dir=base)).resolve()
    made = Host(root)
    try:
        _build(made)
        yield made
    finally:
        if made.gateway is not None:
            made.gateway.stop()
        shutil.rmtree(root, ignore_errors=True)


# ── 断言用的小工具 ──────────────────────────────────────────────────────────────
def snapshot(host: Host) -> dict:
    """HSU_HOME 下每个普通文件的路径、权限与内容哈希（套接字与脚本自己的日志目录不算）。"""
    seen = {}
    for path in sorted(host.home.rglob("*")):
        info = path.lstat()
        if stat.S_ISREG(info.st_mode) and host.logs not in path.parents:
            seen[str(path.relative_to(host.home))] = (stat.S_IMODE(info.st_mode), hashlib.sha1(path.read_bytes()).hexdigest())
    return seen


def call_lines(host: Host) -> list[str]:
    return host.calls.read_text(encoding="utf-8").splitlines() if host.calls.exists() else []


def names(host: Host) -> list[str]:
    """调用记录的顺序，每个调用记成一个名字：hermes 的子命令连成一个词（hermes:gateway-restart）；
    hermes update 只记子命令（hermes:update），它带的开关由用例对着原始记录另行断言；
    锁事件去掉进程号（gate:take:<pid> → gate:take）。"""
    out = []
    for line in call_lines(host):
        if line.startswith("hermes:update"):
            out.append("hermes:update")
        elif line.startswith("hermes:"):
            out.append(line.replace(" ", "-"))
        else:
            out.append(re.sub(r"^(gate:(?:take|release)):\d+$", r"\1", line))
    return out


def lock_held(host: Host) -> bool:
    return (host.tree / ".write-lock").exists()


def quiesce_state(host: Host) -> str:
    return (host.rec / "quiesce.state").read_text(encoding="utf-8").strip()


def run_dir(host: Host) -> Path:
    return sorted(host.logs.iterdir())[-1]


def receipt(host: Host) -> dict:
    return json.loads((run_dir(host) / "receipt.json").read_text(encoding="utf-8"))


def image(head: str) -> str:
    """假 overlay.py 登记的镜像 id：提交号前 16 位（与真工具同形）。"""
    return head[:16]


def read(host: Host, rel: str) -> str:
    return (host.tree / rel).read_text(encoding="utf-8")


def current_image(host: Host) -> str:
    return os.path.basename(os.readlink(host.home / "cache" / "overlay-certified" / "current"))


def assert_released_and_restored(host: Host) -> None:
    assert not lock_held(host), "树写锁没有放"
    assert quiesce_state(host) == "started", "看门狗没有装回"
    assert names(host)[-2:] == ["gate:release", "quiesce:start"], names(host)


def assert_overlay_restored(host: Host) -> None:
    assert read(host, CREATED) == f"# overlay feature from image {image(host.old_head)}\n"
    assert read(host, TRACKED) == "def core():\n    return 1\n# overlay-marker\n"


SKIP_ORDER = ["overlay:status", "quiesce:stop", "gate:take", "quiesce:stop", "gate:release", "pipeline",
              "gate:take", "quiesce:start", "gate:release", "gate:take", "overlay:status",
              "hermes:gateway-status", "hermes:gateway-restart", "hermes:gateway-status",
              "gate:release", "quiesce:start"]
FULL_ORDER = SKIP_ORDER[:3] + ["hermes:update", "quiesce:stop", "quiesce:start"] + SKIP_ORDER[3:]


def _aistudio(host: Host, baseline: str) -> Path:
    root = host.root / "AIStudio"
    (root / "vendor").mkdir(parents=True)
    (root / "vendor" / "VENDOR.md").write_text(VENDOR_MD.format(baseline=baseline), encoding="utf-8")
    return root


# ── 预检拒绝：零写操作 ──────────────────────────────────────────────────────────
@pytest.mark.parametrize("verify", ["FAIL", "PARTIAL"])
def test_preflight_rejects_tree_that_is_not_certified(host: Host, verify: str) -> None:
    host.knob("overlay-verify", verify)
    before = snapshot(host)
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 2, result.stdout + result.stderr
    assert f"不是认证镜像（verify={verify}" in result.stdout and "先修复再更新" in result.stdout
    assert names(host) == ["overlay:status"], "除了只读的 status，不应调用任何脚本"
    assert snapshot(host) == before, "预检拒绝了却写了东西"
    assert not host.logs.exists() and not lock_held(host)


def test_preflight_rejects_a_real_partial_image(host: Host) -> None:
    host.knob("pipeline-conflict")
    host.certify()
    (host.tree / JUNK).write_text("leftover\n", encoding="utf-8")
    result = host.run("--apply", "--allow-untracked", "--allow-partial")
    assert result.returncode == 2, result.stdout + result.stderr
    assert "verify=PARTIAL" in result.stdout, "树是部分镜像时，--allow-partial 也不能放行预检"


def test_preflight_rejects_update_marker_without_writes(host: Host) -> None:
    (host.home / ".hermes-update-in-progress").write_text("pid=1\n", encoding="utf-8")
    before = snapshot(host)
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 2, result.stdout + result.stderr
    assert "更新正在进行" in result.stdout
    assert names(host) == []
    assert snapshot(host) == before and not lock_held(host)


def test_preflight_rejects_held_checkout_lock_but_accepts_a_stale_lock_file(host: Host) -> None:
    lock = host.tree / ".git" / "hermes-update.lock"
    lock.write_bytes(b"")
    # 文件在、没人持有：不算在途更新
    assert host.run("--allow-untracked").returncode == 0
    host.calls.write_text("", encoding="utf-8")
    fd = os.open(lock, os.O_RDWR)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        before = snapshot(host)
        result = host.run("--apply", "--allow-untracked")
        assert result.returncode == 2, result.stdout + result.stderr
        assert "内核锁持有" in result.stdout
        assert names(host) == [] and snapshot(host) == before and not lock_held(host)
    finally:
        fcntl.flock(fd, fcntl.LOCK_UN)
        os.close(fd)


def test_preflight_rejects_when_free_space_is_below_threshold(host: Host) -> None:
    before = snapshot(host)
    result = host.run("--apply", "--allow-untracked", HSU_MIN_FREE_GB="99999999")
    assert result.returncode == 2, result.stdout + result.stderr
    assert "可用空间不足" in result.stdout
    assert names(host) == ["overlay:status"]
    assert snapshot(host) == before and not lock_held(host)


def test_preflight_rejects_untracked_files_outside_the_image_unless_allowed(host: Host) -> None:
    before = snapshot(host)
    result = host.run("--apply")
    assert result.returncode == 2, result.stdout + result.stderr
    assert "不属于认证镜像的未跟踪文件" in result.stdout and JUNK in result.stdout
    assert "--allow-untracked" in result.stdout
    assert names(host) == ["overlay:status"] and snapshot(host) == before
    # 清掉这些文件之后，默认的严格口径就能过
    (host.tree / JUNK).unlink()
    result = host.run()
    assert result.returncode == 0, result.stdout + result.stderr
    assert "非镜像未跟踪  0 个" in result.stdout


def test_preflight_tolerates_extra_tags_on_the_release_commit(host: Host) -> None:
    # 同一提交挂了别的标签：describe 可能挑中它，脚本要改取同形的发行版标签
    host.git("tag", "nightly-1", "v1.0.0")
    (host.tree / JUNK).unlink()
    result = host.run()
    assert result.returncode == 0, result.stdout + result.stderr
    assert "（v1.0.0）" in result.stdout


def test_preflight_requires_the_host_scripts(host: Host) -> None:
    (host.home / "bin" / "pre-update-quiesce.sh").unlink()
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 2 and "缺少宿主脚本" in result.stdout, result.stdout + result.stderr


def test_usage_errors_exit_one(host: Host) -> None:
    helped = host.run("--help")
    assert helped.returncode == 0 and "用法" in helped.stdout
    assert host.run("--bogus").returncode == 1
    assert host.run("--apply", HSU_MIN_FREE_GB="ten").returncode == 1


# ── 预演与正常执行 ──────────────────────────────────────────────────────────────
def test_dry_run_only_runs_the_preflight(host: Host) -> None:
    before = snapshot(host)
    result = host.run("--allow-untracked")
    assert result.returncode == 0, result.stdout + result.stderr
    assert "=== 预演：预检通过，未做任何改动 ===" in result.stdout
    assert "6 管线" in result.stdout and "hermes gateway restart" in result.stdout
    assert "--apply --allow-untracked" in result.stdout
    assert names(host) == ["overlay:status"], "预演不该停看门狗、取锁或调用 hermes"
    assert not host.logs.exists(), "预演不该建日志目录"
    assert not lock_held(host) and quiesce_state(host) == "started"
    assert snapshot(host) == before


def test_apply_skip_update_follows_stage_order_and_hands_the_lock_to_the_pipeline(host: Host) -> None:
    host.serve()
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 0, result.stdout + result.stderr
    assert names(host) == SKIP_ORDER, "阶段顺序或锁与看门狗的交接不对"

    # 锁的交接：包装脚本取锁 → 放锁 → 管线（另一个进程）自己取锁、自己放锁 → 包装脚本取回 → 放锁
    gates = [line for line in call_lines(host) if line.startswith("gate:")]
    assert [line.split(":")[1] for line in gates] == ["take", "release", "take", "release", "take", "release"]
    wrapper_pid, pipeline_pid = gates[0].split(":")[2], gates[2].split(":")[2]
    assert wrapper_pid != pipeline_pid and gates[4].split(":")[2] == wrapper_pid

    data = receipt(host)
    assert [stage["name"] for stage in data["stages"]] == STAGE_ORDER_SKIP
    results = {stage["name"]: stage["result"] for stage in data["stages"]}
    assert results.pop("5 更新（已跳过）") == "skipped" and results.pop("9 收尾") == "done"
    assert set(results.values()) == {"ok"}, results
    assert data["result"] == "ok" and data["exit_code"] == 0 and data["warnings"] == []
    assert data["update"] == {"ran": False, "exit_code": -1, "bad_tokens": ""}
    assert data["pipeline"]["verdict"] == "certified" and data["rollback"]["attempted"] is False
    assert all(isinstance(stage["seconds"], int) for stage in data["stages"])
    assert_released_and_restored(host)


def test_full_path_hands_over_a_pristine_tree_to_the_updater(host: Host) -> None:
    host.serve()
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 0, result.stdout + result.stderr
    assert names(host) == FULL_ORDER, "阶段顺序不对"

    update_calls = [line for line in call_lines(host) if line.startswith("hermes:update")]
    assert update_calls == ["hermes:update --yes --no-gateway-restart"], "更新命令必须带这两个开关"
    assert (host.rec / "update-saw-dirty").read_text(encoding="utf-8").strip() == "no", "更新器看到的树不是纯净的"
    assert host.git("stash", "list") == "", "纯净态下不该产生储藏"
    assert host.git("rev-parse", "HEAD") == host.new_head
    assert host.git("describe", "--tags", "--exact-match", "HEAD") == "v1.1.0"

    data = receipt(host)
    assert [stage["name"] for stage in data["stages"]] == STAGE_ORDER_FULL
    assert data["rollback_point"] == {"head": host.old_head, "describe": "v1.0.0", "image": image(host.old_head)}
    assert data["new"] == {"head": host.new_head, "tag": "v1.1.0", "image": image(host.new_head)}
    assert data["result"] == "ok" and data["warnings"] == []
    assert (run_dir(host) / "update.log").is_file() and (run_dir(host) / "pipeline.log").is_file()
    assert_released_and_restored(host)


def test_pristine_removes_only_overlay_files_and_leaves_everything_else(host: Host) -> None:
    host.serve()
    assert host.run("--apply", "--skip-update", "--allow-untracked").returncode == 0
    # 只删了镜像新建的那一个文件；无关的未跟踪文件与被忽略的文件都还在
    assert (run_dir(host) / "pristine-deleted.txt").read_text(encoding="utf-8") == CREATED + "\n"
    assert read(host, JUNK) == "leftover\n" and read(host, IGNORED_JUNK) == "ignored leftover\n"
    assert (host.tree / "README.md").exists() and (host.tree / ".gitignore").exists()
    data = receipt(host)
    assert data["pristine"]["deleted"] == [CREATED]
    assert JUNK in data["pristine"]["kept_untracked"] and IGNORED_JUNK not in data["pristine"]["kept_untracked"]
    # 管线随后把覆盖层重新写回：树回到认证镜像
    assert read(host, CREATED) == "# overlay feature from pipeline\n"
    assert read(host, TRACKED) == "def core():\n    return 1\n# overlay-marker\n"


def test_log_dir_that_cannot_be_created_aborts_before_any_change(host: Host) -> None:
    (host.root / "not-a-dir").write_text("file\n", encoding="utf-8")
    before = snapshot(host)
    result = host.run("--apply", "--skip-update", "--allow-untracked",
                      HSU_LOG_DIR=str(host.root / "not-a-dir" / "logs"))
    assert result.returncode == 3, result.stdout + result.stderr
    assert names(host) == ["overlay:status"] and snapshot(host) == before


# ── 更新这一步 ──────────────────────────────────────────────────────────────────
def test_update_failure_that_moved_head_rolls_back_to_the_rollback_point(host: Host) -> None:
    host.knob("update-rc", "1")
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert host.git("rev-parse", "HEAD") == host.old_head, "HEAD 没有回到回滚点"
    assert not (host.tree / "agent" / "new_in_1_1.py").exists(), "新版带来的文件不该留在树上"
    assert current_image(host) == image(host.old_head)
    assert_overlay_restored(host)
    assert_released_and_restored(host)

    order = names(host)
    restore_at = order.index("overlay:restore")
    # restore 之前包装脚本已放锁（真 overlay.py 自己取锁，锁被别人持有会返回 BUSY）
    assert order[restore_at - 1] == "gate:release" and order[restore_at + 1:] == ["overlay:status", "gate:take", "gate:release", "quiesce:start"]
    data = receipt(host)
    assert data["result"] == "failed" and data["exit_code"] == 3
    assert data["failure"]["stage"] == "5 更新" and "退出码 1" in data["failure"]["reason"]
    assert data["rollback"]["attempted"] is True
    assert any("已恢复" in note for note in data["rollback"]["notes"])
    assert any("依赖安装、状态迁移" in note for note in data["rollback"]["notes"]), "更新器收尾不随回滚撤销，要提示人工核对"


def test_update_failure_that_left_head_alone_restores_the_overlay(host: Host) -> None:
    host.knob("update-stay")
    host.knob("update-rc", "1")
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert host.git("rev-parse", "HEAD") == host.old_head
    assert_overlay_restored(host)
    assert_released_and_restored(host)
    assert receipt(host)["failure"]["stage"] == "5 更新"


@pytest.mark.parametrize("line", [
    "→ Local changes detected — stashing before update...",
    "⚠ hermes update stashed 3 local modification(s) and did NOT restore them.",
    "→ Restoring local changes...",
    "⚠ Local changes were restored on top of the updated codebase.",
    '✗ update "interrupted" by a dead writer',
])
def test_update_log_that_mentions_a_stash_fails_even_when_the_exit_code_is_zero(host: Host, line: str) -> None:
    host.knob("update-stay")
    host.knob("update-stdout", "ℹ️  Update finished.\n" + line + "\n")
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert_overlay_restored(host)
    assert_released_and_restored(host)
    data = receipt(host)
    assert data["update"]["exit_code"] == 0 and data["failure"]["stage"] == "5 更新"
    # 证据原样进回执：引号要被转义，回执仍是合法 JSON
    assert line.split(" ", 1)[1][:20] in data["update"]["bad_tokens"]


def test_leftover_stash_notice_from_earlier_updates_is_not_a_failure(host: Host) -> None:
    host.serve()
    host.knob("update-stdout", "⚠ 1 leftover update autostash entries are more than 7 days old:\n"
                              "    stash@{0}  (hermes-update-autostash-20261101000000)\n"
                              "  These hold local changes stashed by earlier updates and never\n"
                              "  restored. Review with: git stash show -p <entry>\n")
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 0, result.stdout + result.stderr
    assert any("历史遗留" in warning for warning in receipt(host)["warnings"])


def test_an_untracked_file_that_the_release_would_overwrite_is_caught_and_rolled_back(host: Host) -> None:
    # --allow-untracked 放行得了「无关的未跟踪文件」，放行不了「与新版撞路径的未跟踪文件」：
    # 更新器只能储藏后者。这一类靠更新日志的字样拦下
    host.git("reset", "-q", "--hard", "HEAD")
    (host.tree / CREATED).unlink()
    host.git("checkout", "-q", "--detach", "v1.1.0")
    (host.tree / "agent" / "clash.txt").write_text("from release\n", encoding="utf-8")
    host.git("add", "-A")
    host.git("commit", "-q", "-m", "v1.2.0")
    host.git("tag", "v1.2.0")
    host.git("checkout", "-q", "--detach", "v1.0.0")
    host.certify()
    (host.tree / "agent" / "clash.txt").write_text("junk\n", encoding="utf-8")
    host.knob("update-target", "v1.2.0")
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert (host.rec / "update-saw-dirty").read_text(encoding="utf-8").strip() == "yes"
    assert host.git("rev-parse", "HEAD") == host.old_head
    assert_overlay_restored(host)
    assert_released_and_restored(host)
    assert receipt(host)["failure"]["stage"] == "5 更新"


def test_sigterm_during_update_releases_the_lock_and_restores_watchdogs(host: Host) -> None:
    host.knob("update-hold", "4")
    process = subprocess.Popen([BASH, str(SCRIPT), "--apply", "--allow-untracked"], env=host.env(),
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8")
    try:
        deadline = time.time() + 30
        while time.time() < deadline and "hermes:update" not in " ".join(call_lines(host)):
            time.sleep(0.1)
        assert "hermes:update" in " ".join(call_lines(host)), "更新器没有被调用"
        process.send_signal(15)
        out, _err = process.communicate(timeout=90)
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
    assert process.returncode == 3, out
    assert "SIGTERM" in out
    # 更新器没被打断：它跑完后脚本才收尾，并回到回滚点
    assert host.git("rev-parse", "HEAD") == host.old_head
    assert_overlay_restored(host)
    assert_released_and_restored(host)
    data = receipt(host)
    assert data["signal"] == "TERM" and data["result"] == "failed+interrupted"


# ── 管线与验证 ──────────────────────────────────────────────────────────────────
def test_pipeline_conflict_fails_by_default_and_rolls_back(host: Host) -> None:
    host.knob("pipeline-conflict")
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert_released_and_restored(host)
    assert current_image(host) == image(host.old_head), "current 没有切回回滚点镜像"
    assert_overlay_restored(host)
    data = receipt(host)
    assert data["failure"]["stage"] == "6 管线" and "部分镜像" in data["failure"]["reason"]
    assert data["pipeline"]["verdict"] == "partial" and data["pipeline"]["exit_code"] == 1
    assert "CONFLICT fake.patch" in data["pipeline"]["evidence"]
    assert data["stages"][-1]["name"] == "6 管线" and data["stages"][-1]["result"] == "failed"


def test_pipeline_conflict_continues_only_with_allow_partial(host: Host) -> None:
    host.knob("pipeline-conflict")
    host.serve()
    result = host.run("--apply", "--skip-update", "--allow-untracked", "--allow-partial")
    assert result.returncode == 0, result.stdout + result.stderr
    assert "hermes:gateway-restart" in names(host), "放行后应当继续走到重启"
    data = receipt(host)
    assert any("部分镜像" in warning for warning in data["warnings"])
    assert data["result"] == "ok" and data["rollback"]["attempted"] is False
    assert_released_and_restored(host)


def test_pipeline_conflict_after_a_real_update_rolls_back_to_the_rollback_point(host: Host) -> None:
    # 更新已经把 HEAD 移到新版，管线又把覆盖层写回树，然后报告部分镜像。回滚必须先把树还原成
    # 纯净态再切换：带着覆盖层直接 checkout 会被 git 以「本地改动将被覆盖」挡下，HEAD 留在新版上
    host.knob("pipeline-conflict")
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert host.git("rev-parse", "HEAD") == host.old_head, "HEAD 没有回到回滚点"
    assert not (host.tree / "agent" / "new_in_1_1.py").exists(), "新版带来的文件不该留在树上"
    assert current_image(host) == image(host.old_head), "current 没有切回回滚点镜像"
    assert_overlay_restored(host)
    assert_released_and_restored(host)
    data = receipt(host)
    assert data["failure"]["stage"] == "6 管线" and data["rollback"]["attempted"] is True
    assert any(note.startswith(f"HEAD {host.new_head[:10]} → {host.old_head[:10]}") for note in data["rollback"]["notes"]), data["rollback"]
    assert any("依赖安装、状态迁移" in note for note in data["rollback"]["notes"])
    assert (run_dir(host) / "rollback-deleted.txt").read_text(encoding="utf-8") == CREATED + "\n"
    assert data["pristine"]["deleted"] == [CREATED], "回滚删掉的文件不该盖掉阶段 4 的删除清单"


def test_rollback_that_switches_head_with_the_overlay_still_on_the_tree_is_caught(host: Host) -> None:
    # 变异对照：去掉「切换 HEAD 之前先把树还原成纯净态」这一步，上面的回滚用例守的缺陷就会重现
    original = SCRIPT.read_text(encoding="utf-8")
    anchor = '    if ! pristine_tree "$head_now" "$before"; then'
    assert original.count(anchor) == 1, "变异锚点没有命中"
    folder = host.root / "mutant"
    folder.mkdir()
    (folder / "host-safe-update.sh").write_text(original.replace(anchor, '    if ! true; then'), encoding="utf-8")
    host.knob("pipeline-conflict")
    result = subprocess.run([BASH, str(folder / "host-safe-update.sh"), "--apply", "--allow-untracked"],
                            env=host.env(), capture_output=True, text=True, encoding="utf-8",
                            errors="replace", timeout=120)
    assert result.returncode == 3, result.stdout
    assert host.git("rev-parse", "HEAD") == host.new_head, "变异后 HEAD 留在新版上——缺陷没有重现，对照无效"
    assert "git checkout --detach 失败" in result.stdout


def test_rollback_removes_files_that_a_newer_image_created_and_the_rollback_image_lacks(host: Host) -> None:
    # 这次管线多新建的文件不在回滚点镜像里：overlay.py restore 不会碰它，只有回滚里的删除会收掉它
    host.knob("pipeline-conflict")
    host.knob("pipeline-extra-created")
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert not (host.tree / "agent" / "new_overlay.py").exists(), "新版镜像新建的文件留在了树上"
    assert_overlay_restored(host)
    assert_released_and_restored(host)
    deleted = (run_dir(host) / "rollback-deleted.txt").read_text(encoding="utf-8").splitlines()
    assert deleted == ["agent/new_overlay.py", CREATED], deleted


def test_rollback_clears_new_overlay_files_on_paths_the_rollback_release_tracks(host: Host) -> None:
    # 新版删掉、回滚点发行版又跟踪的路径（agent/legacy.py）上，新版镜像新建了文件。不先删掉它，
    # 切换会被 git 挡下（untracked working tree files would be overwritten），HEAD 就留在了新版上
    host.knob("pipeline-conflict")
    host.knob("pipeline-extra-created", "agent/legacy.py")
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert host.git("rev-parse", "HEAD") == host.old_head, "HEAD 没有回到回滚点"
    assert read(host, "agent/legacy.py") == "LEGACY = 1\n"
    assert_overlay_restored(host)
    assert_released_and_restored(host)
    deleted = (run_dir(host) / "rollback-deleted.txt").read_text(encoding="utf-8").splitlines()
    assert deleted == ["agent/legacy.py", CREATED], deleted


def test_a_foreign_tracked_change_left_by_the_pipeline_is_undone_by_the_rollback(host: Host) -> None:
    # 管线报告成功，却在覆盖层之外留下一个已跟踪改动：验证不认（foreign），回滚要把树整体还原成
    # 回滚点发行版的纯净态再恢复覆盖层——只删镜像新建的文件不够，这个改动会被留在树上
    host.knob("pipeline-dirties")
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert receipt(host)["failure"]["stage"] == "7 验证"
    assert read(host, "README.md") == "release 1.0.0\n", "覆盖层之外的已跟踪改动没有被还原"
    assert_overlay_restored(host)
    assert_released_and_restored(host)
    notes = receipt(host)["rollback"]["notes"]
    assert any("已恢复" in note for note in notes) and any("verify=PASS" in note for note in notes), notes


def test_verification_does_not_trust_a_pipeline_that_claims_success(host: Host) -> None:
    host.knob("pipeline-lies")
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert "hermes:gateway-restart" not in names(host)
    assert_released_and_restored(host)
    assert receipt(host)["failure"]["stage"] == "7 验证"
    # 对照：树确实是部分镜像、且带 --allow-partial 时，同一个管线输出可以继续
    (host.rec / "pipeline-lies").unlink()
    host.certify()
    host.serve()
    host.knob("pipeline-lies")
    result = host.run("--apply", "--skip-update", "--allow-untracked", "--allow-partial")
    assert result.returncode == 0, result.stdout + result.stderr


def test_pipeline_that_skipped_because_of_the_lock_is_not_mistaken_for_success(host: Host) -> None:
    # 变异对照：去掉「调管线前放锁」那一行。管线空转并返回 0，脚本必须判它没跑，而不是当成功
    original = SCRIPT.read_text(encoding="utf-8")
    anchor = '  lock_release\n  log "  已放锁；'
    assert original.count(anchor) == 1, "变异锚点没有命中"
    folder = host.root / "mutant"
    folder.mkdir()
    (folder / "host-safe-update.sh").write_text(original.replace(anchor, '  log "  已放锁；'), encoding="utf-8")
    host.serve()
    result = subprocess.run([BASH, str(folder / "host-safe-update.sh"), "--apply", "--skip-update",
                             "--allow-untracked"], env=host.env(), capture_output=True, text=True,
                            encoding="utf-8", errors="replace", timeout=120)
    assert result.returncode == 3, result.stdout
    assert "管线没有跑" in result.stdout


# ── 基线核对 ────────────────────────────────────────────────────────────────────
def test_baseline_that_is_not_the_new_version_fails_verification_and_rolls_back(host: Host) -> None:
    # 仓内没换血（基线还是 v1.0.0）就把宿主升到 v1.1.0：阶段 7 拦下
    root = _aistudio(host, "v1.0.0")
    result = host.run("--apply", "--allow-untracked", AISTUDIO_ROOT=str(root))
    assert result.returncode == 3, result.stdout + result.stderr
    assert host.git("rev-parse", "HEAD") == host.old_head
    assert_overlay_restored(host)
    assert_released_and_restored(host)
    data = receipt(host)
    assert data["failure"]["stage"] == "7 验证" and "仓内基线 v1.0.0" in data["failure"]["reason"]
    assert "hermes:gateway-restart" not in names(host)


def test_baseline_mismatch_can_be_allowed_and_a_matching_baseline_passes_silently(host: Host) -> None:
    host.serve()
    root = _aistudio(host, "v1.0.0")
    result = host.run("--apply", "--allow-untracked", "--allow-baseline-mismatch", AISTUDIO_ROOT=str(root))
    assert result.returncode == 0, result.stdout + result.stderr
    assert any("仓内基线 v1.0.0 与更新后的宿主版本 v1.1.0 不一致" in warning for warning in receipt(host)["warnings"])

    # 把夹具拨回「宿主在旧版、仓内已换血」的正常起点，再跑一次：基线等于目标版本，不该有告警
    host.git("reset", "-q", "--hard", "v1.0.0")
    (host.tree / CREATED).unlink()
    host.certify()
    (root / "vendor" / "VENDOR.md").write_text(VENDOR_MD.format(baseline="v1.1.0"), encoding="utf-8")
    host.calls.unlink()
    result = host.run("--apply", "--allow-untracked", AISTUDIO_ROOT=str(root))
    assert result.returncode == 0, result.stdout + result.stderr
    assert receipt(host)["warnings"] == []


def test_baseline_mismatch_is_refused_at_preflight_for_a_rehearsal(host: Host) -> None:
    root = _aistudio(host, "v1.1.0")       # 宿主在 v1.0.0，演练不会改版本：预检就能核
    before = snapshot(host)
    result = host.run("--apply", "--skip-update", "--allow-untracked", AISTUDIO_ROOT=str(root))
    assert result.returncode == 2, result.stdout + result.stderr
    assert "先做仓内换血" in result.stdout and names(host) == ["overlay:status"] and snapshot(host) == before
    host.serve()
    result = host.run("--apply", "--skip-update", "--allow-untracked", "--allow-baseline-mismatch",
                      AISTUDIO_ROOT=str(root))
    assert result.returncode == 0, result.stdout + result.stderr


def test_baseline_root_without_vendor_table_is_refused(host: Host) -> None:
    root = host.root / "empty"
    root.mkdir()
    result = host.run("--apply", "--skip-update", "--allow-untracked", AISTUDIO_ROOT=str(root))
    assert result.returncode == 2 and "基线版本" in result.stdout, result.stdout + result.stderr


# ── 重启网关 ────────────────────────────────────────────────────────────────────
def test_drain_timeout_skips_the_restart_and_asks_for_followup(host: Host) -> None:
    host.serve(work=[{"kind": "turn", "session": "s1"}])
    result = host.run("--apply", "--skip-update", "--allow-untracked", HSU_DRAIN_MAX_WAIT="2")
    assert result.returncode == 4, result.stdout + result.stderr
    assert "hermes:gateway-restart" not in names(host), "有回合在跑时不许重启"
    assert_released_and_restored(host)
    data = receipt(host)
    assert data["result"] == "certified-needs-followup" and data["exit_code"] == 4
    assert data["failure"]["stage"] == "8 重启网关" and data["rollback"]["attempted"] is False
    assert "进行中的回合：1" in (run_dir(host) / "drain.log").read_text(encoding="utf-8")
    assert read(host, CREATED) == "# overlay feature from pipeline\n", "认证过的树不该被回滚"


def test_no_gateway_answer_counts_as_busy_work(host: Host) -> None:
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 4, result.stdout + result.stderr
    assert "hermes:gateway-restart" not in names(host)
    assert_released_and_restored(host)
    assert "读不到进行中的回合数" in receipt(host)["restart"]["last_reading"]


def test_waits_for_turns_to_finish_then_restarts(host: Host) -> None:
    sock = host.serve(work=lambda read: [{"kind": "turn"}] if read < 2 else [])
    result = host.run("--apply", "--skip-update", "--allow-untracked", HSU_DRAIN_MAX_WAIT="6")
    assert result.returncode == 0, result.stdout + result.stderr
    assert sock.reads >= 3 and "hermes:gateway-restart" in names(host)
    data = receipt(host)
    assert data["restart"]["pids_before"] == "111 " and data["restart"]["pids_after"] == "222 "
    assert_released_and_restored(host)


def test_restart_confirmation_waits_for_the_new_process_to_show_up(host: Host) -> None:
    # 重启是异步的：命令返回后的头一次状态读数还是旧进程号，不能就此判「重启没有生效」
    host.serve()
    host.knob("restart-lag", "1")
    result = host.run("--apply", "--skip-update", "--allow-untracked", HSU_STATUS_WAIT="6")
    assert result.returncode == 0, result.stdout + result.stderr
    data = receipt(host)
    assert data["restart"]["pids_before"] == "111 " and data["restart"]["pids_after"] == "222 "
    assert_released_and_restored(host)


@pytest.mark.parametrize("knob, text", [("restart-rc", "退出码 1"), ("restart-noop", "重启没有生效"),
                                        ("gateway-down", "没有确认网关在运行")])
def test_restart_that_did_not_take_effect_needs_followup(host: Host, knob: str, text: str) -> None:
    host.serve()
    host.knob(knob, "1")
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 4, result.stdout + result.stderr
    assert_released_and_restored(host)
    data = receipt(host)
    assert data["failure"]["stage"] == "8 重启网关" and text in data["failure"]["reason"]
    assert data["result"] == "certified-needs-followup"


def test_watchdogs_that_cannot_be_restored_exit_four(host: Host) -> None:
    host.serve()
    host.knob("quiesce-start-fails")
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 4, result.stdout + result.stderr
    assert not lock_held(host)
    assert any("看门狗没能装回" in warning for warning in receipt(host)["warnings"])


# ── 锁与看门狗的失败出口 ────────────────────────────────────────────────────────
def test_tree_lock_held_by_another_pipeline_aborts_and_restores_watchdogs(host: Host) -> None:
    lock = host.tree / ".write-lock"
    lock.mkdir()
    (lock / "holder").write_text(f"pid={os.getpid()}\n", encoding="utf-8")
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert names(host) == ["overlay:status", "quiesce:stop", "quiesce:start"]
    assert quiesce_state(host) == "started"
    assert read(host, CREATED) == "# overlay feature from pipeline\n", "取不到锁就不该动树"
    data = receipt(host)
    assert data["failure"]["stage"] == "2 取树写锁" and data["rollback"]["attempted"] is False


def test_watchdogs_that_cannot_be_stopped_abort_before_touching_the_tree(host: Host) -> None:
    host.knob("quiesce-stop-fails")
    before = snapshot(host)
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert names(host) == ["overlay:status", "quiesce:stop", "quiesce:start"]
    assert snapshot(host) == before and not lock_held(host)
    assert receipt(host)["failure"]["stage"] == "1 停看门狗"


def test_update_marker_left_behind_by_a_killed_updater_prevents_rollback_writes(host: Host) -> None:
    host.knob("update-leaves-marker")
    host.knob("update-rc", "1")
    result = host.run("--apply", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert host.git("rev-parse", "HEAD") == host.new_head, "更新器仍占着树时不该改树"
    assert not (host.tree / CREATED).exists()
    assert "overlay:restore" not in names(host)
    assert_released_and_restored(host)
    assert any("未回滚" in note for note in receipt(host)["rollback"]["notes"])


# ── 镜像清单的回退与镜像缺失时的回滚 ───────────────────────────────────────────
def test_manifest_fallback_derives_overlay_files_from_specs(host: Host) -> None:
    # 镜像清单读不到：改用 SPECS 里各补丁新建的路径，照样只删覆盖层文件
    host.knob("manifest-unreadable")
    (host.home / "cache" / "overlay-certified" / "images" / image(host.old_head) / "manifest.json").write_text(
        "{not json", encoding="utf-8")
    host.serve()
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 0, result.stdout + result.stderr
    assert (run_dir(host) / "pristine-deleted.txt").read_text(encoding="utf-8") == CREATED + "\n"
    assert (host.tree / JUNK).exists(), "回退清单里不该出现无关文件"


def test_rollback_without_a_usable_image_runs_the_pipeline_once_and_says_so(host: Host) -> None:
    host.knob("overlay-no-image")
    host.knob("pipeline-conflict")
    result = host.run("--apply", "--skip-update", "--allow-untracked")
    assert result.returncode == 3, result.stdout + result.stderr
    assert_released_and_restored(host)
    assert names(host).count("pipeline") == 2, "镜像不可用时应只跑一次管线"
    assert "SKIP run" not in (run_dir(host) / "rollback.log").read_text(encoding="utf-8"), "跑管线时不得持有树写锁"
    assert any("未自动恢复" in note for note in receipt(host)["rollback"]["notes"])


# ── 脚本自身的约束 ──────────────────────────────────────────────────────────────
def test_script_passes_bash_n_and_keeps_its_own_constraints() -> None:
    assert subprocess.run([BASH, "-n", str(SCRIPT)], capture_output=True, text=True).returncode == 0
    text = SCRIPT.read_text(encoding="utf-8")
    code = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
    for construct in ("declare -A", "declare -n", "mapfile", "readarray", "&>>", "|&", ":,,", ":^^"):
        assert construct not in code, f"脚本用到了 bash 4 以上才有的写法或被禁止的写法：{construct}"
    # 只删文件、不无差别清树；不读指代 profile 的 HERMES_HOME
    assert re.search(r"\brm\s+-[a-zA-Z]*r", code) is None, "脚本不得递归删除"
    assert "git clean" not in code and "HERMES_HOME" not in code
    assert text.startswith("#!/usr/bin/env bash\n") and "set -uo pipefail" in code
