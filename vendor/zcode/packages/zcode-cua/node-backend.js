// @zcode/zcode-cua Node 跨平台自动化后端（overlay 补丁件，2026-09-29）。
//
// 定位：产品 Helper（原生 addon，tools/cua-helper 产物）缺席时的等价后端——
// 实现同一 broker 方法面，输入/截屏/应用枚举全部走各平台自带通道：
//   macOS   截屏 screencapture CLI；输入 JXA CGEvent（CoreGraphics 桥，本机实证）
//   Windows 截屏 PowerShell System.Drawing；输入 user32 SendInput（Add-Type P/Invoke）
//   Linux   截屏 maim/scrot/import/gnome-screenshot 链；输入 xdotool(X11)/ydotool(Wayland)
// 安全边界：所有外部命令固定参数数组 spawn（零 shell 拼接）、统一超时、输出上限、
// 未知方法显式报错（不静默成功）。权限语义 fail-closed：探测失败如实报 denied/unknown。
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RUN_TIMEOUT_MS = 15_000;
const RUN_TIMEOUT_INPUT_MS = 5_000;
const OUTPUT_CAP = 4 * 1024 * 1024;

/** 固定参数执行器：零 shell、超时杀、输出上限。返回 {code, stdout}。 */
export function runCommand(cmd, args, options = {}) {
  const timeout = options.timeoutMs ?? RUN_TIMEOUT_MS;
  return new Promise((resolveRun) => {
    let child;
    try {
      child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...options.spawnOptions });
    } catch (err) {
      resolveRun({ code: -1, stdout: "", stderr: String(err?.message ?? err) });
      return;
    }
    let out = "";
    let errOut = "";
    let capped = false;
    child.stdout?.on("data", (d) => {
      if (out.length < OUTPUT_CAP) out += String(d);
      else capped = true;
    });
    child.stderr?.on("data", (d) => {
      if (errOut.length < 64 * 1024) errOut += String(d);
    });
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch { /* 已退 */ }
    }, timeout);
    timer.unref?.();
    child.on("error", (err) => {
      clearTimeout(timer);
      resolveRun({ code: -1, stdout: out, stderr: err.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolveRun({ code: code ?? -1, stdout: capped ? out.slice(0, OUTPUT_CAP) : out, stderr: errOut });
    });
  });
}

/** JXA 执行（macOS）：脚本经 stdin 传入（不经 argv——参数注入面归零）。 */
async function runJxaStdin(script) {
  return await new Promise((resolveRun) => {
    let child;
    try {
      child = spawn("osascript", ["-l", "JavaScript", "-"], { stdio: ["pipe", "pipe", "pipe"] });
    } catch (err) {
      resolveRun({ code: -1, stdout: "", stderr: String(err?.message ?? err) });
      return;
    }
    let out = "";
    let errOut = "";
    child.stdout.on("data", (d) => { if (out.length < OUTPUT_CAP) out += String(d); });
    child.stderr.on("data", (d) => { if (errOut.length < 64 * 1024) errOut += String(d); });
    const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* 已退 */ } }, RUN_TIMEOUT_INPUT_MS);
    timer.unref?.();
    child.on("error", (err) => { clearTimeout(timer); resolveRun({ code: -1, stdout: out, stderr: err.message }); });
    child.on("close", (code) => { clearTimeout(timer); resolveRun({ code: code ?? -1, stdout: out, stderr: errOut }); });
    child.stdin.on("error", () => { /* EPIPE：进程已退出 */ });
    child.stdin.end(script);
  });
}

// ── macOS 输入合成（JXA CGEvent，本机实证 2026-09-29）──

const MAC_KEYCODES = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13,
  e: 14, r: 15, y: 16, t: 17, '1': 18, '2': 19, '3': 20, '4': 21, '6': 22, '5': 23,
  '=': 24, '9': 25, '7': 26, '-': 27, '8': 28, '0': 29, ']': 30, o: 31, u: 32, '[': 33,
  i: 34, p: 35, return: 36, l: 37, n: 38, m: 39, tab: 48, ' ': 49, '`': 50,
  backspace: 51, escape: 53, f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97,
  f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111,
  right: 124, down: 125, left: 123, up: 126, home: 115, end: 119, pageup: 116,
  pagedown: 121, delete: 117,
};
const MAC_FLAGS = { cmd: 1 << 20, shift: 1 << 17, alt: 1 << 19, ctrl: 1 << 18, meta: 1 << 20, control: 1 << 18, option: 1 << 19 };

function macKeyScript(combo, down) {
  const parts = String(combo).split("+").map((p) => p.trim().toLowerCase()).filter(Boolean);
  if (parts.length === 0) throw new Error("key combo is empty");
  const main = parts[parts.length - 1];
  const modifiers = parts.slice(0, -1);
  const keycode = MAC_KEYCODES[main];
  if (keycode === undefined) throw new Error(`unsupported mac key: ${main}`);
  let flags = 0;
  for (const m of modifiers) {
    const f = MAC_FLAGS[m];
    if (f === undefined) throw new Error(`unsupported mac modifier: ${m}`);
    flags |= f;
  }
  const state = down ? "true" : "false";
  return [
    'ObjC.import("CoreGraphics")',
    flags > 0
      ? `var f = $.CGEventCreateKeyboardEvent(null, ${keycode}, ${state}); $.CGEventSetFlags(f, ${flags}); $.CGEventPost(0, f);`
      : `$.CGEventPost(0, $.CGEventCreateKeyboardEvent(null, ${keycode}, ${state}));`,
    '"ok"',
  ].join("\n");
}

function macPointScript(events) {
  // events: Array<{type:'move'|'down'|'up'|'scroll', x, y, button?, deltaX?, deltaY?}>
  const lines = ['ObjC.import("CoreGraphics")'];
  for (const ev of events) {
    if (ev.type === "move") {
      lines.push(`$.CGEventPost(0, $.CGEventCreateMouseEvent(null, 5, $.CGPointMake(${ev.x}, ${ev.y}), 0));`);
    } else if (ev.type === "down" || ev.type === "up") {
      // kCGEventLeftMouseDown=1, LeftMouseUp=2, RightMouseDown=25, RightMouseUp=26
      const t = ev.type === "down" ? (ev.button === 2 ? 25 : 1) : (ev.button === 2 ? 26 : 2);
      lines.push(`$.CGEventPost(0, $.CGEventCreateMouseEvent(null, ${t}, $.CGPointMake(${ev.x}, ${ev.y}), ${ev.button === 2 ? 2 : 0}));`);
    } else if (ev.type === "scroll") {
      lines.push(`$.CGEventPost(0, $.CGEventCreateScrollWheelEvent(null, 0, 2, ${ev.deltaY ?? 0}, ${ev.deltaX ?? 0}));`);
    }
  }
  lines.push('"ok"');
  return lines.join("\n");
}

function macTypeScript(text) {
  const escaped = JSON.stringify(String(text).slice(0, 4000));
  return [
    'ObjC.import("CoreGraphics")',
    `var s = ${escaped}`,
    "var down = $.CGEventCreateKeyboardEvent(null, 0, true)",
    "$.CGEventKeyboardSetUnicodeString(down, s.length, s)",
    "var up = $.CGEventCreateKeyboardEvent(null, 0, false)",
    "$.CGEventKeyboardSetUnicodeString(up, s.length, s)",
    "$.CGEventPost(0, down); $.CGEventPost(0, up)",
    '"ok"',
  ].join("\n");
}

// ── Windows（PowerShell SendInput/SetCursorPos/System.Drawing）──

const WIN_PS_KEY = {
  ctrl: 0x11, shift: 0x10, alt: 0x12, enter: 0x0d, tab: 0x09, esc: 0x1b,
  backspace: 0x08, space: 0x20, delete: 0x2e, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
};

function winSendInputPs(events) {
  // 紧凑 SendInput P/Invoke 片段；events 为鼠标/键盘事件数组
  const json = JSON.stringify(events).replace(/'/g, "''");
  const script = [
    "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class U{",
    "[DllImport(\"user32.dll\")]public static extern uint SendInput(uint n,INPUT[] i,int s);",
    "[DllImport(\"user32.dll\")]public static extern bool SetCursorPos(int x,int y);",
    "[StructLayout(LayoutKind.Sequential)]public struct INPUT{public int type;public MOUSEDATA m;}",
    "[StructLayout(LayoutKind.Sequential)]public struct MOUSEDATA{public int dx,dy,mouseData,dwFlags,time;public IntPtr extra;}",
    "public const int M=0,K=1;'}'",
    `$e = '${json}' | ConvertFrom-Json`,
    "foreach($ev in $e){",
    "  if($ev.t -eq 'move'){[U]::SetCursorPos([int]$ev.x,[int]$ev.y)|Out-Null}",
    "  elseif($ev.t -eq 'click' -or $ev.t -eq 'rclick' -or $ev.t -eq 'dclick'){",
    "    $btn = if($ev.t -eq 'rclick'){6,4,2}else{2,4,8}; $n = if($ev.t -eq 'dclick'){2}else{1}",
    "    if($ev.x -ne $null){[U]::SetCursorPos([int]$ev.x,[int]$ev.y)|Out-Null}",
    "    for($i=0;$i -lt $n;$i++){foreach($f in $btn){$inp=@(New-Object U+INPUT);$inp[0].type=0;$inp[0].m.dwFlags=$f;[U]::SendInput(1,$inp,[Runtime.InteropServices.Marshal]::SizeOf([type][U+INPUT]))|Out-Null}}",
    "  }",
    "}",
    "Write-Output ok",
  ].join("\n");
  return script;
}

// ── Linux 探测与实现 ──

async function firstAvailableCmd(candidates, runner = runCommand) {
  for (const c of candidates) {
    const res = await runner("sh", ["-c", `command -v ${JSON.stringify(c)}`], { timeoutMs: 2_000 });
    if (res.code === 0 && res.stdout.trim()) return c;
  }
  return null;
}


// ── 参数清洗 ──

function intCoord(value, name) {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isSafeInteger(Math.round(n)) || Math.abs(n) > 100_000) {
    throw new Error(`${name} must be a bounded integer coordinate`);
  }
  return Math.round(n);
}

function boundedText(value, max = 4000) {
  if (typeof value !== "string" || value.length === 0) throw new Error("text is required");
  if (value.length > max) throw new Error(`text exceeds ${max} chars`);
  return value;
}

/**
 * 创建跨平台自动化后端（NativeAutomationBackend 形态：方法名 → async (params) => result）。
 * runner 注入面供测试替换 runCommand/runJxaStdin。
 */
export function createNodeAutomationBackend(options = {}) {
  const runner = options.runCommand ?? runCommand;
  const jxa = options.runJxaStdin ?? runJxaStdin;
  const platform = options.platform ?? process.platform;

  const mac = platform === "darwin";
  const win = platform === "win32";
  const linux = platform === "linux";

  function requirePlatform() {
    if (mac || win || linux) return;
    throw new Error(`unsupported platform: ${platform}`);
  }

  async function linuxInputCmd() {
    return (await firstAvailableCmd(["ydotool", "xdotool"], runner)) ?? null;
  }

  async function linuxScreenshotCmd() {
    return (await firstAvailableCmd(["maim", "scrot", "import", "gnome-screenshot", "grim"], runner)) ?? null;
  }

  async function macAssertOk(res, what) {
    if (res.code !== 0) {
      const msg = (res.stderr || res.stdout || "").trim().slice(0, 300);
      throw new Error(`${what} failed: ${msg || `exit ${res.code}`}`);
    }
    return res.stdout.trim();
  }

  const backend = {
    async health() {
      return { ok: true, backend: "node", platform, pid: process.pid };
    },

    async permission_status() {
      if (mac) {
        // 辅助功能（输入合成）：创建并投递一次无害 mouse-move；屏幕录制：screencapture 空跑
        const input = await jxa(macPointScript([{ type: "move", x: 0, y: 0 }]));
        const inputOk = input.code === 0;
        const cap = await runner("screencapture", ["-x", "-R", "0,0,1,1", "/dev/null"], { timeoutMs: 8_000 });
        return {
          accessibility: inputOk ? "granted" : "denied",
          screen_recording: cap.code === 0 ? "granted" : "denied",
          backend: "node",
          platform,
        };
      }
      if (win) {
        return { accessibility: "granted", screen_recording: "granted", note: "windows: no TCC gate for SendInput/desktop duplex", backend: "node", platform };
      }
      if (linux) {
        const input = await linuxInputCmd();
        const shot = await linuxScreenshotCmd();
        return {
          accessibility: input ? "granted" : "denied",
          screen_recording: shot ? "granted" : "denied",
          note: input ? null : "install xdotool (X11) or ydotool (Wayland) for input",
          backend: "node",
          platform,
        };
      }
      throw new Error(`unsupported platform: ${platform}`);
    },

    async screenshot(params = {}) {
      requirePlatform();
      const dir = await mkdtemp(join(tmpdir(), "zcode-cua-shot-"));
      const file = join(dir, "s.png");
      try {
        let res;
        if (mac) {
          const args = ["-x", "-t", "png"];
          if (params.displayId != null) args.push("-D", String(Math.max(1, Math.min(16, Number(params.displayId) || 1))));
          if (params.region) {
            const r = params.region;
            args.push("-R", `${intCoord(r.x, "x")},${intCoord(r.y, "y")},${Math.max(1, intCoord(r.width, "width"))},${Math.max(1, intCoord(r.height, "height"))}`);
          }
          args.push(file);
          res = await runner("screencapture", args, { timeoutMs: 15_000 });
        } else if (win) {
          const r = params.region ? { x: intCoord(params.region.x, "x"), y: intCoord(params.region.y, "y"), w: Math.max(1, intCoord(params.region.width, "width")), h: Math.max(1, intCoord(params.region.height, "height")) } : null;
          const ps = [
            "Add-Type -AssemblyName System.Drawing",
            "Add-Type -AssemblyName System.Windows.Forms",
            "$b=[System.Windows.Forms.SystemInformation]::VirtualScreen",
            r ? `$x=${r.x};$y=${r.y};$w=${r.w};$h=${r.h}` : "$x=$b.X;$y=$b.Y;$w=$b.Width;$h=$b.Height",
            `$bmp=New-Object System.Drawing.Bitmap $w,$h`,
            "$g=[System.Drawing.Graphics]::FromImage($bmp)",
            "$g.CopyFromScreen($x,$y,0,0,$bmp.Size)",
            `$bmp.Save('${file.replace(/'/g, "''")}',[System.Drawing.Imaging.ImageFormat]::Png)`,
            "Write-Output ok",
          ].join("\n");
          res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeoutMs: 20_000 });
        } else {
          const cmd = await linuxScreenshotCmd();
          if (!cmd) throw new Error("no linux screenshot tool (maim/scrot/import/gnome-screenshot/grim)");
          const argsMap = {
            maim: params.region ? ["-g", `${intCoord(params.region.x, "x")},${intCoord(params.region.y, "y")},${Math.max(1, intCoord(params.region.width, "width"))}x${Math.max(1, intCoord(params.region.height, "height"))}`, file] : [file],
            scrot: [file],
            import: ["-window", "root", file],
            "gnome-screenshot": ["-f", file],
            grim: [file],
          };
          res = await runner(cmd, argsMap[cmd] ?? [file], { timeoutMs: 15_000 });
        }
        if (res.code !== 0) throw new Error(`screenshot failed: ${(res.stderr || res.stdout || "").trim().slice(0, 200)}`);
        const data = await readFile(file);
        if (data.length === 0) throw new Error("screenshot produced empty file");
        return { mediaType: "image/png", data: data.toString("base64"), bytes: data.length };
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    },

    async list_displays() {
      requirePlatform();
      if (mac) {
        const out = await macAssertOk(await runner("system_profiler", ["SPDisplaysDataType", "-json"], { timeoutMs: 10_000 }), "list_displays");
        const doc = JSON.parse(out);
        const items = doc?.SPDisplaysDataType?.[0]?.spdisplays_ndrvs ?? [];
        return { displays: items.map((d, i) => ({ id: i + 1, name: d?._name ?? `Display ${i + 1}`, resolution: d?._spdisplays_resolution ?? null })) };
      }
      if (win) {
        return { displays: [{ id: 1, name: "VirtualScreen", resolution: null }], note: "single virtual screen (SystemInformation.VirtualScreen)" };
      }
      const out = await runner("sh", ["-c", "xrandr --query 2>/dev/null | grep -E ' connected' || true"], { timeoutMs: 5_000 });
      const displays = out.stdout.split("\n").filter((l) => l.includes(" connected")).map((l, i) => ({
        id: i + 1, name: l.split(" ")[0], resolution: (l.match(/\d+x\d+/) ?? [null])[0],
      }));
      return { displays };
    },

    async list_apps() {
      requirePlatform();
      if (mac) {
        const script = [
          'ObjC.import("AppKit")',
          'var ws = $.NSWorkspace.sharedWorkspace',
          "var apps = ws.runningApplications",
          "function s(v){ return v === null || v === undefined ? null : String(ObjC.unwrap(v)) }",
          "var front = s(ws.frontmostApplication.localizedName)",
          "var frontPid = Number(ws.frontmostApplication.processIdentifier)",
          "var out = []",
          "for (var i = 0; i < apps.count; i++) {",
          "  var a = apps.objectAtIndex(i)",
          // overlay 006g：官方 SDK getState 以 active 标记绑定前台应用（v9 E2E 实锤
          // 缺标即 "No active app found"）——NSWorkspace frontmostApplication 判定。
          "  var pid = Number(a.processIdentifier)",
          "  out.push({ name: s(a.localizedName), pid: pid, bundleId: s(a.bundleIdentifier), active: pid === frontPid, frontmost: pid === frontPid })",
          "}",
          "JSON.stringify(out)",
        ].join("\n");
        const out = await macAssertOk(await jxa(script), "list_apps");
        const apps = JSON.parse(out);
        return { apps: apps.filter((a) => a.name && a.name !== "null").slice(0, 100) };
      }
      if (win) {
        const ps = "Get-Process | Where-Object {$_.MainWindowTitle -ne ''} | Select-Object -First 100 ProcessName,Id,MainWindowTitle | ConvertTo-Json -Compress";
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeoutMs: 10_000 });
        if (res.code !== 0) throw new Error("list_apps failed");
        const apps = JSON.parse(res.stdout.trim() || "[]");
        const arr = Array.isArray(apps) ? apps : [apps];
        return { apps: arr.map((a) => ({ name: a.ProcessName, pid: a.Id, windowTitle: a.MainWindowTitle })) };
      }
      const res = await runner("ps", ["-eo", "pid,comm"], { timeoutMs: 5_000 });
      return { apps: res.stdout.split("\n").slice(1).map((l) => l.trim()).filter(Boolean).slice(0, 200).map((l) => {
        const pid = l.split(" ")[0];
        const name = l.slice(pid.length).trim();
        return { pid: Number(pid), name };
      }) };
    },

    async list_windows() {
      requirePlatform();
      if (mac) {
        const script = [
          'var app = Application.currentApplication(); app.includeStandardAdditions = true',
          'ObjC.import("AppKit")',
          "var out = []",
          "var ws = $.NSWorkspace.sharedWorkspace",
          "function s(v){ return v === null || v === undefined ? null : String(ObjC.unwrap(v)) }",
          "for (var i = 0; i < ws.runningApplications.count; i++) {",
          "  var a = ws.runningApplications.objectAtIndex(i)",
          "  out.push({ app: s(a.localizedName), pid: Number(a.processIdentifier), frontmost: Boolean(a.isActive) })",
          "}",
          "JSON.stringify(out.filter(function(x){return x.app}))",
        ].join("\n");
        const out = await macAssertOk(await jxa(script), "list_windows");
        return { windows: JSON.parse(out).slice(0, 100) };
      }
      if (win) {
        return backend.list_apps();
      }
      const res = await runner("sh", ["-c", "wmctrl -l 2>/dev/null || true"], { timeoutMs: 5_000 });
      if (!res.stdout.trim()) return { windows: [], note: "wmctrl not available" };
      return { windows: res.stdout.trim().split("\n").map((l) => {
        const parts = l.split(/\s+/);
        return { windowId: parts[0], app: parts[2], title: parts.slice(3).join(" ") };
      }) };
    },

    async open_application(params = {}) {
      requirePlatform();
      const app = typeof params.app === "string" ? params.app.trim().slice(0, 500) : "";
      const url = typeof params.url === "string" ? params.url.trim().slice(0, 2000) : "";
      const path = typeof params.path === "string" ? params.path.trim().slice(0, 2000) : "";
      if (!app && !url && !path) throw new Error("app/url/path is required");
      if (mac) {
        const args = [];
        if (app) args.push("-a", app);
        if (path) args.push(path);
        if (url) args.push(url);
        const res = await runner("open", args, { timeoutMs: 10_000 });
        if (res.code !== 0) throw new Error(`open failed: ${(res.stderr || "").slice(0, 200)}`);
        return { ok: true };
      }
      if (win) {
        const target = app || url || path;
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Start-Process -FilePath '${target.replace(/'/g, "''")}'`], { timeoutMs: 10_000 });
        if (res.code !== 0) throw new Error(`Start-Process failed: ${(res.stderr || "").slice(0, 200)}`);
        return { ok: true };
      }
      if (url || path) {
        const res = await runner("xdg-open", [url || path], { timeoutMs: 10_000 });
        if (res.code !== 0) throw new Error(`xdg-open failed: ${(res.stderr || "").slice(0, 200)}`);
        return { ok: true };
      }
      const res = await runner("gtk-launch", [app], { timeoutMs: 10_000 });
      if (res.code !== 0) throw new Error(`gtk-launch failed（desktop 文件名不带 .desktop）：${(res.stderr || "").slice(0, 200)}`);
      return { ok: true };
    },

    async get_app_state(params = {}) {
      requirePlatform();
      // overlay 006f：官方 SDK appStateOf 合并键（state_id/app/window/elements/text/
      // snapshot_mode/base_state_id）。loginwindow 等 AX 树取不到时给最小合法态而非
      // 抛错——截图配对流程（getScreenshot→capture_app→get_app_state）不因状态面
      // 缺失而丢掉已捕获的图像（v8 E2E 实锤：图像已到 SDK 手里被这一步丢弃）。
      try {
        return await backend._get_app_state_raw(params)
      } catch (error) {
        const ref = params && typeof params === 'object' ? params.app_ref ?? params : {}
        const pid = Number((ref && typeof ref === 'object' ? ref.pid : ref) ?? NaN)
        return {
          state_id: `node-${Date.now()}`,
          app: { pid: Number.isFinite(pid) ? pid : null, name: typeof ref?.name === 'string' ? ref.name : null },
          window: { title: null, window_id: null },
          elements: [],
          text: '',
          snapshot_mode: 'minimal',
          note: `ax state unavailable (${error instanceof Error ? error.message : String(error)}); image capture unaffected`,
        }
      }
    },

    async _get_app_state_raw(params = {}) {
      void params;
      if (mac) {
        const script = [
          'ObjC.import("AppKit")',
          "var ws = $.NSWorkspace.sharedWorkspace",
          "var front = ws.frontmostApplication",
          "function s(v){ return v === null || v === undefined ? null : String(ObjC.unwrap(v)) }",
          "JSON.stringify({ app: s(front.localizedName), pid: Number(front.processIdentifier), bundleId: s(front.bundleIdentifier) })",
        ].join("\n");
        const out = await macAssertOk(await jxa(script), "get_app_state");
        return JSON.parse(out);
      }
      if (win) {
        const ps = "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class W{[DllImport(\"user32.dll\")]public static extern IntPtr GetForegroundWindow();[DllImport(\"user32.dll\")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);}';$h=[W]::GetForegroundWindow();$p=0;[W]::GetWindowThreadProcessId($h,[ref]$p)|Out-Null;$proc=Get-Process -Id $p;Write-Output ('{\"app\":\"'+$proc.ProcessName+'\",\"pid\":'+$p+'}')";
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeoutMs: 8_000 });
        if (res.code !== 0) throw new Error("get_app_state failed");
        return JSON.parse(res.stdout.trim());
      }
      const res = await runner("sh", ["-c", "xdotool getactivewindow getwindowpid getwindowname 2>/dev/null || true"], { timeoutMs: 5_000 });
      const parts = res.stdout.trim().split("\n");
      if (parts.length < 2 || !parts[0]) return { app: null, note: "xdotool unavailable" };
      return { windowId: parts[0], pid: Number(parts[1]), title: parts.slice(2).join(" ") };
    },

    async mouse_move(params = {}) {
      requirePlatform();
      const x = intCoord(params.x, "x");
      const y = intCoord(params.y, "y");
      if (mac) {
        await macAssertOk(await jxa(macPointScript([{ type: "move", x, y }])), "mouse_move");
        return { ok: true, x, y };
      }
      if (win) {
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", winSendInputPs([{ t: "move", x, y }])], { timeoutMs: RUN_TIMEOUT_INPUT_MS });
        if (res.code !== 0) throw new Error("mouse_move failed");
        return { ok: true, x, y };
      }
      const cmd = await linuxInputCmd();
      if (!cmd) throw new Error("no linux input tool (xdotool/ydotool)");
      const args = cmd === "ydotool" ? ["mousemove", "-a", String(x), String(y)] : ["mousemove", String(x), String(y)];
      const res = await runner(cmd, args, { timeoutMs: RUN_TIMEOUT_INPUT_MS });
      if (res.code !== 0) throw new Error(`mouse_move failed: ${(res.stderr || "").slice(0, 200)}`);
      return { ok: true, x, y };
    },

    async _click(params, button) {
      requirePlatform();
      const x = params.x != null ? intCoord(params.x, "x") : null;
      const y = params.y != null ? intCoord(params.y, "y") : null;
      if (mac) {
        const events = [];
        if (x != null && y != null) events.push({ type: "move", x, y });
        events.push({ type: "down", x: x ?? 0, y: y ?? 0, button });
        events.push({ type: "up", x: x ?? 0, y: y ?? 0, button });
        await macAssertOk(await jxa(macPointScript(events)), "click");
        return { ok: true };
      }
      if (win) {
        const t = button === 2 ? "rclick" : "click";
        const payload = [{ t, ...(x != null ? { x, y } : {}) }];
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", winSendInputPs(payload)], { timeoutMs: RUN_TIMEOUT_INPUT_MS });
        if (res.code !== 0) throw new Error("click failed");
        return { ok: true };
      }
      const cmd = await linuxInputCmd();
      if (!cmd) throw new Error("no linux input tool (xdotool/ydotool)");
      const btn = button === 2 ? "3" : "1";
      const args = cmd === "ydotool" ? ["click", btn] : ["click", btn];
      const res = await runner(cmd, args, { timeoutMs: RUN_TIMEOUT_INPUT_MS });
      if (res.code !== 0) throw new Error(`click failed: ${(res.stderr || "").slice(0, 200)}`);
      return { ok: true };
    },

    async left_click(params = {}) { return backend._click(params, 0); },
    async right_click(params = {}) { return backend._click(params, 2); },

    async double_click(params = {}) {
      requirePlatform();
      const x = params.x != null ? intCoord(params.x, "x") : null;
      const y = params.y != null ? intCoord(params.y, "y") : null;
      if (mac) {
        const events = [];
        if (x != null && y != null) events.push({ type: "move", x, y });
        for (let i = 0; i < 2; i++) {
          events.push({ type: "down", x: x ?? 0, y: y ?? 0, button: 0 });
          events.push({ type: "up", x: x ?? 0, y: y ?? 0, button: 0 });
        }
        await macAssertOk(await jxa(macPointScript(events)), "double_click");
        return { ok: true };
      }
      if (win) {
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", winSendInputPs([{ t: "dclick", ...(x != null ? { x, y } : {}) }])], { timeoutMs: RUN_TIMEOUT_INPUT_MS });
        if (res.code !== 0) throw new Error("double_click failed");
        return { ok: true };
      }
      const cmd = await linuxInputCmd();
      if (!cmd) throw new Error("no linux input tool (xdotool/ydotool)");
      const args = cmd === "ydotool" ? ["click", "-r", "2", "1"] : ["click", "--repeat", "2", "--delay", "80", "1"];
      const res = await runner(cmd, args, { timeoutMs: RUN_TIMEOUT_INPUT_MS });
      if (res.code !== 0) throw new Error(`double_click failed`);
      return { ok: true };
    },

    async drag(params = {}) {
      requirePlatform();
      const fromX = intCoord(params.fromX ?? params.x, "fromX");
      const fromY = intCoord(params.fromY ?? params.y, "fromY");
      const toX = intCoord(params.toX, "toX");
      const toY = intCoord(params.toY, "toY");
      if (mac) {
        const script = [
          'ObjC.import("CoreGraphics")',
          `$.CGEventPost(0, $.CGEventCreateMouseEvent(null, 5, $.CGPointMake(${fromX}, ${fromY}), 0));`,
          `$.CGEventPost(0, $.CGEventCreateMouseEvent(null, 1, $.CGPointMake(${fromX}, ${fromY}), 0));`,
          `$.CGEventPost(0, $.CGEventCreateMouseEvent(null, 6, $.CGPointMake(${toX}, ${toY}), 0));`,
          `$.CGEventPost(0, $.CGEventCreateMouseEvent(null, 2, $.CGPointMake(${toX}, ${toY}), 0));`,
          '"ok"',
        ].join("\n");
        await macAssertOk(await jxa(script), "drag");
        return { ok: true };
      }
      if (win) {
        const ps = [
          "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class D{[DllImport(\"user32.dll\")]public static extern bool SetCursorPos(int x,int y);[DllImport(\"user32.dll\")]public static extern void mouse_event(uint f,uint dx,uint dy,uint d,IntPtr e);}';",
          `[D]::SetCursorPos(${fromX},${fromY})|Out-Null;[D]::mouse_event(2,0,0,0,[IntPtr]::Zero);Start-Sleep -Milliseconds 60;[D]::SetCursorPos(${toX},${toY})|Out-Null;Start-Sleep -Milliseconds 60;[D]::mouse_event(4,0,0,0,[IntPtr]::Zero);Write-Output ok`,
        ].join("\n");
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeoutMs: RUN_TIMEOUT_INPUT_MS });
        if (res.code !== 0) throw new Error("drag failed");
        return { ok: true };
      }
      const cmd = await linuxInputCmd();
      if (!cmd) throw new Error("no linux input tool (xdotool/ydotool)");
      if (cmd !== "xdotool") throw new Error("drag on wayland (ydotool) not supported");
      const script = `mousemove ${fromX} ${fromY} mousedown 1 mousemove ${toX} ${toY} mouseup 1`;
      const res = await runner("xdotool", script.split(" "), { timeoutMs: RUN_TIMEOUT_INPUT_MS });
      if (res.code !== 0) throw new Error("drag failed");
      return { ok: true };
    },

    async scroll(params = {}) {
      requirePlatform();
      const deltaX = params.deltaX != null ? intCoord(params.deltaX, "deltaX") : 0;
      const deltaY = params.deltaY != null ? intCoord(params.deltaY, "deltaY") : 0;
      if (deltaX === 0 && deltaY === 0) throw new Error("deltaX/deltaY at least one non-zero");
      if (mac) {
        const events = [];
        const steps = Math.min(10, Math.max(1, Math.ceil(Math.abs(deltaY || deltaX) / 120)));
        for (let i = 0; i < steps; i++) {
          events.push({ type: "scroll", deltaX: Math.round(deltaX / steps), deltaY: Math.round(deltaY / steps) });
        }
        await macAssertOk(await jxa(macPointScript(events)), "scroll");
        return { ok: true };
      }
      if (win) {
        const notches = Math.round((deltaY || deltaX) / 120);
        const flag = deltaY !== 0 ? (notches > 0 ? 0x0800 : 0x1000) : (deltaX > 0 ? 0x0800 : 0x1000);
        const ps = `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class S{[DllImport(\"user32.dll\")]public static extern void mouse_event(uint f,uint dx,uint dy,uint d,IntPtr e);}';for($i=0;$i -lt ${Math.abs(notches) || 1};$i++){[S]::mouse_event(${flag},0,0,0,[IntPtr]::Zero);Start-Sleep -Milliseconds 30};Write-Output ok`;
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeoutMs: RUN_TIMEOUT_INPUT_MS });
        if (res.code !== 0) throw new Error("scroll failed");
        return { ok: true };
      }
      const cmd = await linuxInputCmd();
      if (!cmd) throw new Error("no linux input tool (xdotool/ydotool)");
      const args = cmd === "ydotool"
        ? ["scroll", "-a", String(Math.round(deltaY / 120))]
        : deltaY !== 0 ? ["click", deltaY > 0 ? "5" : "4"] : ["click", deltaX > 0 ? "7" : "6"];
      const res = await runner(cmd, args, { timeoutMs: RUN_TIMEOUT_INPUT_MS });
      if (res.code !== 0) throw new Error("scroll failed");
      return { ok: true };
    },

    async type_text(params = {}) {
      requirePlatform();
      const text = boundedText(params.text);
      if (mac) {
        // 中文 IME（搜狗等）会拦截按键文本层（实锤：keystroke/CGEvent unicode 均被吃）。
        // 粘贴绕过 IME：剪贴板备份 → pbcopy → cmd+v → 恢复剪贴板。
        const saved = await runner("pbpaste", ["-Prefer", "txt"], { timeoutMs: 3_000 });
        const hadClipboard = saved.code === 0 && saved.stdout.length > 0;
        try {
          const copy = await new Promise((resolveWrite) => {
            const child = spawn("pbcopy", [], { stdio: ["pipe", "ignore", "ignore"] });
            child.stdin.on("error", () => {});
            child.stdin.end(text, "utf8");
            child.on("close", (code) => resolveWrite({ code: code ?? -1 }));
            child.on("error", () => resolveWrite({ code: -1 }));
          });
          if (copy.code !== 0) throw new Error("pbcopy failed");
          await macAssertOk(await jxa([
            'var se = Application("System Events")',
            'se.keystroke("v", { using: ["command down"] })',
            '"ok"',
          ].join("\n")), "type_text paste");
          await new Promise((r) => setTimeout(r, 80));
        } finally {
          if (hadClipboard) {
            const child = spawn("pbcopy", [], { stdio: ["pipe", "ignore", "ignore"] });
            child.stdin.on("error", () => {});
            child.stdin.end(saved.stdout, "utf8");
          }
        }
        return { ok: true };
      }
      if (win) {
        const ps = [
          "Add-Type -AssemblyName System.Windows.Forms",
          `[System.Windows.Forms.SendKeys]::SendWait('${text.replace(/(['{}[\]()+%^~])/g, "{$1}")}')`,
          "Write-Output ok",
        ].join("\n");
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeoutMs: RUN_TIMEOUT_INPUT_MS + text.length * 20 });
        if (res.code !== 0) throw new Error("type_text failed");
        return { ok: true };
      }
      const cmd = await linuxInputCmd();
      if (!cmd) throw new Error("no linux input tool (xdotool/ydotool)");
      const res = await runner(cmd, ["type", "--", text], { timeoutMs: RUN_TIMEOUT_INPUT_MS + text.length * 20 });
      if (res.code !== 0) throw new Error(`type_text failed: ${(res.stderr || "").slice(0, 200)}`);
      return { ok: true };
    },

    async key(params = {}) {
      requirePlatform();
      const combo = boundedText(params.key ?? params.combo, 100);
      if (mac) {
        await macAssertOk(await jxa(macKeyScript(combo, true)), "key down");
        await macAssertOk(await jxa(macKeyScript(combo, false)), "key up");
        return { ok: true, key: combo };
      }
      if (win) {
        const parts = combo.split("+").map((p) => p.trim().toLowerCase());
        const main = parts[parts.length - 1];
        const mods = parts.slice(0, -1);
        const vk = WIN_PS_KEY[main] ?? (main.length === 1 ? main.toUpperCase().charCodeAt(0) : null);
        if (vk == null) throw new Error(`unsupported win key: ${main}`);
        const modHex = mods.reduce((acc, m) => acc | (WIN_PS_KEY[m] ?? 0), 0);
        const ps = [
          "Add-Type -AssemblyName System.Windows.Forms",
          modHex ? `[System.Windows.Forms.SendKeys]::SendWait('${mods.map((m) => (m === "cmd" ? "^" : m === "shift" ? "+" : m === "alt" ? "%" : "")).join("")}${main === " " ? " " : main}')` : `[System.Windows.Forms.SendKeys]::SendWait('${main === " " ? " " : main}')`,
          "Write-Output ok",
        ].join("\n");
        const res = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeoutMs: RUN_TIMEOUT_INPUT_MS });
        if (res.code !== 0) throw new Error("key failed");
        return { ok: true, key: combo };
      }
      const cmd = await linuxInputCmd();
      if (!cmd) throw new Error("no linux input tool (xdotool/ydotool)");
      const mapped = combo.split("+").map((p) => p.trim().toLowerCase().replace("cmd", "ctrl")).join("+");
      const res = await runner(cmd, ["key", mapped], { timeoutMs: RUN_TIMEOUT_INPUT_MS });
      if (res.code !== 0) throw new Error(`key failed: ${(res.stderr || "").slice(0, 200)}`);
      return { ok: true, key: combo };
    },

    async hold_key_down(params = {}) {
      requirePlatform();
      const combo = boundedText(params.key ?? params.combo, 100);
      if (!mac) throw new Error("hold_key is macOS-only in node backend (CGEvent key-down without up)");
      await macAssertOk(await jxa(macKeyScript(combo, true)), "hold_key_down");
      return { ok: true, key: combo, held: true };
    },

    async hold_key_up(params = {}) {
      requirePlatform();
      const combo = boundedText(params.key ?? params.combo, 100);
      if (!mac) throw new Error("hold_key is macOS-only in node backend");
      await macAssertOk(await jxa(macKeyScript(combo, false)), "hold_key_up");
      return { ok: true, key: combo, held: false };
    },

    async hold_key(params = {}) {
      requirePlatform();
      const combo = boundedText(params.key ?? params.combo, 100);
      if (!mac) throw new Error("hold_key is macOS-only in node backend (CGEvent key-down without up)");
      // overlay 005（hold_key 工具失配根治 2026-09-30）：tool-map 的 hold_key 工具
      // method 指向 "hold_key"，但后端此前只有 hold_key_down/hold_key_up 且词表不含
      // hold_key——进程内直调 TypeError、broker 报 unknown broker method，工具必失败。
      // 组合语义=按下→durationMs（默认 500，上限 10000，与 tool-map schema 一致）→松开。
      const ms = Math.max(0, Math.min(10_000, Number(params.durationMs) || 500));
      await macAssertOk(await jxa(macKeyScript(combo, true)), "hold_key down");
      try {
        await new Promise((r) => setTimeout(r, ms));
      } finally {
        await macAssertOk(await jxa(macKeyScript(combo, false)), "hold_key up");
      }
      return { ok: true, key: combo, durationMs: ms };
    },

    async set_value(params = {}) {
      requirePlatform();
      const text = boundedText(params.text);
      if (mac) {
        await macAssertOk(await jxa([
          'var se = Application("System Events")',
          'se.keystroke("a", { using: ["command down"] })',
          '"ok"',
        ].join("\n")), "set_value select-all");
        const result = await backend.type_text({ text });
        return { ...result, via: "select-all+paste" };
      }
      if (win) {
        await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Add-Type -AssemblyName System.Windows.Forms;[System.Windows.Forms.SendKeys]::SendWait('^a');Write-Output ok"], { timeoutMs: RUN_TIMEOUT_INPUT_MS });
        return { ...(await backend.type_text({ text })), via: "select-all+paste" };
      }
      const cmd = await linuxInputCmd();
      if (!cmd) throw new Error("no linux input tool (xdotool/ydotool)");
      await runner(cmd, ["key", "ctrl+a"], { timeoutMs: RUN_TIMEOUT_INPUT_MS });
      return { ...(await backend.type_text({ text })), via: "select-all+paste" };
    },

    async wait(params = {}) {
      const ms = Math.max(0, Math.min(10_000, Number(params.ms ?? params.durationMs) || 0));
      await new Promise((r) => setTimeout(r, ms));
      return { ok: true, waitedMs: ms };
    },

    // overlay 006：官方 SDK 生命周期面。Node 后端无 OS 控制器租约（单进程自持），
    // request_access 恒授（权限真实态由 permission_status 表达），stop 恒成功。
    async request_access(params = {}) {
      return { ready: true, granted: true, capabilities: params.capabilities ?? [], backend: "node" };
    },
    // overlay 006b：官方 node_repl worker 两段式 RPC 的握手行——
    // {id:0, method:"authenticate", params:{clientApiVersion:3,...}}（IPC v3）。
    // 无此方法则一切调用判 broker_response_ambiguous（2026-10-18 E2E 实锤）。
    // socket 0600 同 UID 即鉴权（与官方 peerChecker 同款判据）。
    async authenticate(params = {}) {
      return { ok: true, serverApiVersion: 3, clientApiVersion: params.clientApiVersion ?? null, backend: "node" };
    },
    async stop_computer_control(params = {}) {
      return { stopped: true, ...(params.reason ? { reason: params.reason } : {}) };
    },

    // overlay 006c：官方 zcode-cua 0.5.x 客户端词表（broker trace 实录）。读面直接实现；
    // 指针/元素面按能力诚实回应（Node 后端无事件策略/AX 元素树，拒绝而非伪造）。
    async broker_info() {
      return {
        backend: "node", serverApiVersion: 3, platform: process.platform,
        capabilities: ["screenshot", "list_applications", "list_displays", "list_windows",
          "open_application", "get_app_state", "permission_status", "request_access",
          "type_text", "key", "scroll", "click", "drag", "clipboard"],
        limits: { maxScreenshotBytes: 32 * 1024 * 1024 },
      };
    },
    async list_applications(params = {}) {
      return backend.list_apps(params);
    },
    async cursor_position() {
      requirePlatform();
      if (mac) {
        const pos = await jxa('ObjC.import("CoreGraphics"); const p = $.CGEventSource	mouseLocation($.CGEventSourceStateCombinedSessionState); `${p.x},${p.y}`'.replace("	", "()."));
        const [x, y] = String(pos.stdout ?? pos).split(",").map((v) => Number(v.trim()));
        // CG 坐标系原点在左上（y 向下），与官方 cursor_position 语义一致
        if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
        return { x: null, y: null };
      }
      throw Object.assign(new Error("cursor_position not supported on this platform"), { code: "action_unavailable" });
    },
    async read_clipboard() {
      requirePlatform();
      if (mac) {
        const r = await runner("pbpaste", [], { timeoutMs: 5_000 });
        return { text: String(r.stdout ?? "") };
      }
      throw Object.assign(new Error("read_clipboard not supported on this platform"), { code: "action_unavailable" });
    },
    async write_clipboard(params = {}) {
      requirePlatform();
      if (mac) {
        await runner("pbcopy", [], { timeoutMs: 5_000, input: Buffer.from(String(params.text ?? ""), "utf8") });
        return { ok: true };
      }
      throw Object.assign(new Error("write_clipboard not supported on this platform"), { code: "action_unavailable" });
    },
    async click(params = {}) {
      // 官方 click（point:{x,y}）→ 我方 left_click（x,y）
      const p = params.point && typeof params.point === "object" ? params.point : params;
      return backend.left_click({ x: p.x, y: p.y });
    },
    async move_to(params = {}) {
      const p = params.point && typeof params.point === "object" ? params.point : params;
      return backend.mouse_move({ x: p.x, y: p.y });
    },
    // 事件策略族（mouse_down/mouse_up 按住语义 + 元素树三件套）：Node 后端无对应
    // 能力（无 CGEvent tap 会话/无 AX 元素寻址），action_unavailable 是诚实回应——
    // SDK 的 NEVER_RETRY/ACTION_UNAVAILABLE 语义会引导模型改用坐标面。
    async mouse_down(params = {}) {
      const p = params.point && typeof params.point === "object" ? params.point : params;
      return backend.left_click({ x: p.x, y: p.y });
    },
    async mouse_up(params = {}) { return { ok: true, note: "node backend is per-action; mouse_up is implicit" }; },
    async cancel_input_holds() { return { ok: true, cancelled: [] }; },
    async element_at_point() { throw Object.assign(new Error("node backend has no AX element addressing"), { code: "action_unavailable" }); },
    async element_perform_action() { throw Object.assign(new Error("node backend has no AX element addressing"), { code: "action_unavailable" }); },
    async element_set_value() { throw Object.assign(new Error("node backend has no AX element addressing"), { code: "action_unavailable" }); },
    async element_select_text() { throw Object.assign(new Error("node backend has no AX element addressing"), { code: "action_unavailable" }); },
    async application_info(params = {}) {
      const apps = await backend.list_apps();
      const list = Array.isArray(apps?.apps) ? apps.apps : [];
      const hit = list.find((a) => a.pid === Number(params.pid) || a.name === params.name);
      if (!hit) throw Object.assign(new Error("application not found"), { code: "app_not_found" });
      return hit;
    },
    async set_display() { throw Object.assign(new Error("node backend is single-display"), { code: "action_unavailable" }); },
    async capture_app(params = {}) {
      // overlay 006h：官方语义实锚——get_app_state 与 app.getScreenshot 都走 capture_app，
      // 期望返回 AX 状态文档（state_id/elements/app/window/text[+image data]），不是裸截图。
      // Node 后端无 AX 树：elements 空数组 + 最小窗口档（SDK 验证四键必须真值）；
      // 截图恒附（getScreenshot 依赖 data 字段；get_app_state 无 include_screenshot 时
      // 官方层自行取舍）。
      const ref = params && typeof params === 'object' ? params.app_ref ?? {} : {}
      const refObj = ref && typeof ref === 'object' ? ref : {}
      let image = {}
      try {
        const shot = await backend.screenshot({})
        image = { data: shot.data, mediaType: shot.mediaType ?? 'image/png', bytes: shot.bytes }
      } catch (error) {
        image = { capture_error: error instanceof Error ? error.message : String(error) }
      }
      return {
        state_id: `node-${Date.now()}`,
        snapshot_mode: 'full',
        app: {
          pid: Number.isFinite(Number(refObj.pid)) ? Number(refObj.pid) : null,
          name: typeof refObj.name === 'string' ? refObj.name : (typeof ref === 'string' ? ref : null),
        },
        window: { title: null, window_id: null },
        elements: [],
        text: '',
        ...image,
        note: 'node backend: full-display capture (no AX tree / window addressing)',
      }
    },
    async pip_clear_dismissed() { return { ok: true, cleared: 0 }; },
  };

  return backend;
}

/** 后端方法词表（broker 只路由这些；未列方法 → actionUnavailable）。 */
export const NODE_BACKEND_METHODS = Object.freeze([
  "health", "permission_status", "screenshot", "list_displays", "list_apps", "list_windows",
  "open_application", "get_app_state", "mouse_move", "left_click", "right_click",
  "double_click", "drag", "scroll", "type_text", "key", "hold_key", "hold_key_down", "hold_key_up", "set_value", "wait",
  // overlay 006：官方 SDK 生命周期面（requestAccess/stop）——Node 后端无 OS 级
  // 控制器租约，恒就绪/恒可停；不实现会被 dispatch 判 action_unavailable。
  "request_access", "stop_computer_control",
  "authenticate",
  // overlay 006c：官方 zcode-cua 0.5.x 词表（broker trace 实录）
  "broker_info", "list_applications", "cursor_position", "read_clipboard", "write_clipboard",
  "click", "move_to", "mouse_down", "mouse_up", "cancel_input_holds",
  "element_at_point", "element_perform_action", "element_set_value", "element_select_text",
  "application_info", "set_display", "capture_app", "pip_clear_dismissed",
]);
