---
name: headless-chrome-macos
description: "Use when shelling out to headless Chrome on macOS."
tags: [chrome, headless, pdf, cdp, macos]
metadata:
  hermes:
    unattended: ok
---

# Headless Chrome on macOS (PDF / CDP invocations)

Class: any script that spawns the Chrome binary with `--headless` (print-to-pdf,
dump-dom, CDP visual check, screenshot). The interactive browser tool is a
different path — this skill governs direct subprocess invocations from
pipelines and cron scripts. Rules: isolated profile per run, hard timeouts,
SingletonLock triage, retry-once for runtime wedges.

## Always-on rules

1. **Fresh isolated profile per invocation.** Always pass
   `--user-data-dir=$(mktemp -d)` (or `tempfile.mkdtemp`) and remove it in a
   `finally`. The default profile is coupled to GUI Chrome via `Singleton*`
   symlinks; a stale lock (crash/force-quit leaves one) makes every
   default-profile headless call hang forever waiting on a ghost instance —
   no error, no output, just a timeout.
2. **Hard timeout on every Chrome subprocess call.** `subprocess.run(...,
   timeout=N)` or an outer alarm. dump-dom / print-to-pdf / screenshot / CDP
   waits are unbounded by default and can hang indefinitely.
3. **Retry once on runtime faults only.** macOS intermittently kills Chrome's
   GPU helper (stderr: `GPU process exited unexpectedly: exit_code=15`),
   wedging startup: CDP `Target.getTargets` timeout or empty output;
   measured ~2-of-3 success rate. Retry once after a short sleep. Never
   retry deterministic failures (composition/readability gate violations) —
   those need a fix, not another roll. Distinguish by diagnostic class: a
   `viewer/*-runtime` fault is retryable; a quality-gate fault is not. No
   parseable output at all also counts as runtime fault for one retry.
4. **Pin the binary path** (`/Applications/Google Chrome.app/Contents/MacOS/
   Google Chrome`) via env var — auto-update windows change behavior under
   an unpinned lookup.
5. **macOS Chrome `--headless=new` FATAL `base/path_service.cc:264 ... path for 1001`（rc=-5）= 确定性故障，重试无用**（本机 2026-12-25 双试同错实测）。此时整组旗标原样切换到 Microsoft Edge 二进制 `/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge`（--headless=new --user-data-dir 隔离 --no-pdf-header-footer --print-to-pdf），实测 rc=0 出片正常。Edge 是本机中文 PDF 渲染的既定回退路径。

## Triage recipe: headless hangs or wedges

Smoke both profiles; the pair localizes the fault layer:

```bash
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
timeout 20 "$CHROME" --headless=new --disable-gpu --dump-dom about:blank                        # default profile
timeout 20 "$CHROME" --headless=new --disable-gpu --user-data-dir="$(mktemp -d)" --dump-dom about:blank
```

- Both hang → environment level: check stderr for GPU-process kills, Chrome
  version/update state, system load.
- Only the default-profile run hangs → profile-level residue. In the profile
  dir, `SingletonLock` / `SingletonSocket` / `SingletonCookie` symlinks
  alongside ZERO live Chrome processes are stale: confirm the SingletonSocket
  target is dead (lsof → no such file), then `rm` the three symlinks. Chrome
  recreates them on next start and removes them on clean exit.
- macOS gotcha: the Chrome user-data dir may itself be a symlink to an
  external volume; volume-sleep windows aggravate stale locks.

## Auditing flag coverage in a scripts tree

subprocess call sites span many lines — per-line `grep -- user-data-dir` misses
flags on adjacent lines. Parse call blocks instead:

```python
import re
for m in re.finditer(r'subprocess\.run\(\[[^\]]{0,600}', src, re.S):
    blk = m.group(0)
    if 'Chrome' in blk and 'print-to-pdf' in blk and 'user-data-dir' not in blk:
        print(f'{path}: naked call block at line {src[:m.start()].count(chr(10))+1}')
```
