// 由 scripts/build-sandbox-cjs.mjs 从 exec-sandbox.ts 生成，勿手改；改源码后重跑 npm run qgate:build。
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.detectSandboxSupport = detectSandboxSupport;
exports.runSandboxed = runSandboxed;
// overlay/sandbox OS 级执行沙箱决策面（2026-10-21 挂账清偿批次 C）。
// 动机：Cloudflare 安全审计 Skill 的硬要求——执行目标控制的构建/测试/fuzz 必须
// OS 级沙箱（禁外网、净化 env、只写指定目录、限资源）。本模块是该能力的单一决策面：
//   - darwin：sandbox-exec（seatbelt profile）
//   - linux：bwrap（bubblewrap）
//   - 其余/探测失败：unavailable——调用方必须 fail-closed（拒绝执行），绝不降级裸跑。
// 消费方：qgate command executor（sandbox: true 档）等；红队沙箱攻防后续轮接线。
const node_child_process_1 = require("node:child_process");
const node_fs_1 = require("node:fs");
/** 探测本机沙箱能力（每次真探测，不缓存——能力可被系统策略收回，缓存会造假）。
 * HERMES_EXEC_SANDBOX=off：运维/策略显式禁用（unavailable，fail-closed）。 */
function detectSandboxSupport(deps = {}) {
    if (process.env.HERMES_EXEC_SANDBOX === 'off') {
        return { backend: 'none', available: false, detail: 'sandbox disabled by HERMES_EXEC_SANDBOX=off' };
    }
    const probe = deps.probe ?? ((bin) => {
        try {
            const r = (0, node_child_process_1.spawnSync)('/usr/bin/which', [bin], { stdio: 'ignore', timeout: 5000 });
            return r.status === 0;
        }
        catch {
            return false;
        }
    });
    const platform = deps.platform ?? process.platform;
    if (platform === 'darwin') {
        return probe('sandbox-exec')
            ? { backend: 'darwin-sandbox-exec', available: true, detail: 'sandbox-exec (seatbelt) available' }
            : { backend: 'none', available: false, detail: 'sandbox-exec not found on darwin' };
    }
    if (platform === 'linux') {
        return probe('bwrap')
            ? { backend: 'linux-bwrap', available: true, detail: 'bwrap (bubblewrap) available' }
            : { backend: 'none', available: false, detail: 'bwrap not found on linux' };
    }
    return { backend: 'none', available: false, detail: `no OS sandbox backend for platform ${platform}` };
}
/** darwin seatbelt profile：禁网、禁写（白名单目录放行）、其余默认拒绝以外的执行/读放行。
 * 白名单根先 realpath 归一（/tmp 等符号链接下 subpath 按真实路径 /private/... 匹配）。 */
function seatbeltProfile(writableRoots) {
    const normalized = [...new Set(writableRoots.flatMap((root) => {
            try {
                return [root, (0, node_fs_1.realpathSync)(root)];
            }
            catch {
                return [root];
            }
        }))];
    const allowWrites = normalized.map((root) => `(allow file-write* (subpath "${root}"))`).join('\n');
    return `(version 1)
(deny default)
(allow process-exec)
(allow process-fork)
(allow file-read*)
(allow sysctl*)
(deny file-write*)
${allowWrites}
(deny network*)`;
}
/** 设备节点（如 /dev/null）：按 stat 判，不看路径前缀；取不到属性的路径按普通绑定处理。 */
function isDeviceNode(root) {
    try {
        const st = (0, node_fs_1.statSync)(root);
        return st.isCharacterDevice() || st.isBlockDevice();
    }
    catch {
        return false;
    }
}
/** linux bwrap 参数：只挂根只读 + 白名单目录可写、清 env、断网。
 * 白名单里的设备节点必须走 --dev-bind：bwrap 给普通 --bind 的挂载加「禁设备访问」标志，
 * 只读根挂进来时 /dev 下的设备节点同样被禁，git 一启动就打不开 /dev/null（退出 128）。
 * 只对点名的设备放行；不用 --dev /dev，那会连带放开 /dev/zero、/dev/shm。 */
function bwrapArgv(opts, env) {
    const argv = ['--unshare-net', '--die-with-parent', '--ro-bind', '/', '/', '--clearenv'];
    for (const [key, value] of Object.entries(env))
        argv.push('--setenv', key, value);
    for (const root of opts.writableRoots ?? [])
        argv.push(isDeviceNode(root) ? '--dev-bind' : '--bind', root, root);
    argv.push('--chdir', opts.cwd, '--', ...opts.argv);
    return argv;
}
function sanitizedEnv(allowlist) {
    const env = { PATH: '/usr/bin:/bin:/usr/local/bin' };
    if (process.env.LANG)
        env.LANG = process.env.LANG;
    for (const key of allowlist) {
        const value = process.env[key];
        if (value !== undefined)
            env[key] = value;
    }
    return env;
}
/** 在 OS 沙箱内执行固定 argv（无 shell 拼接）。不可用 → unavailable，绝不裸跑。 */
async function runSandboxed(opts, deps = {}) {
    const support = detectSandboxSupport(deps);
    if (!support.available) {
        return {
            status: 'unavailable', stdout: '', stderr: '',
            stdoutTruncated: false, stderrTruncated: false, detail: support.detail,
        };
    }
    const env = sanitizedEnv(opts.envAllowlist ?? []);
    let argv;
    if (support.backend === 'darwin-sandbox-exec') {
        argv = ['/usr/bin/sandbox-exec', '-p', seatbeltProfile(opts.writableRoots ?? []), ...opts.argv];
    }
    else {
        argv = ['bwrap', ...bwrapArgv(opts, env)];
    }
    return await new Promise((resolve) => {
        let child;
        try {
            child = (deps.spawn ?? node_child_process_1.spawn)(argv[0], argv.slice(1), { cwd: opts.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
        }
        catch (e) {
            resolve({
                status: 'error', stdout: '', stderr: '', stdoutTruncated: false, stderrTruncated: false,
                detail: `spawn failed: ${e.message}`,
            });
            return;
        }
        let stdout = '';
        let stderr = '';
        let stdoutTruncated = false;
        let stderrTruncated = false;
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            child.kill('SIGKILL');
        }, opts.timeoutMs ?? 120_000);
        child.stdout?.on('data', (c) => {
            const text = String(c);
            const remaining = 64_000 - stdout.length;
            if (remaining > 0)
                stdout += text.slice(0, remaining);
            if (text.length > remaining)
                stdoutTruncated = true;
        });
        child.stderr?.on('data', (c) => {
            const text = String(c);
            const remaining = 64_000 - stderr.length;
            if (remaining > 0)
                stderr += text.slice(0, remaining);
            if (text.length > remaining)
                stderrTruncated = true;
        });
        child.on('error', (e) => {
            clearTimeout(timer);
            resolve({ status: 'error', stdout, stderr, stdoutTruncated, stderrTruncated, detail: e.message });
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            if (timedOut) {
                resolve({
                    status: 'timeout', stdout, stderr, stdoutTruncated, stderrTruncated,
                    detail: `timed out after ${opts.timeoutMs ?? 120_000}ms`,
                });
            }
            else {
                resolve({ status: 'ok', exitCode: code, stdout, stderr, stdoutTruncated, stderrTruncated });
            }
        });
    });
}
