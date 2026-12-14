import { CuaHelperError } from "./broker.js";
import { HELPER_APP_NAME } from "./broker-helper-constants.js";

export const HELPER_ADDON_ENV = "ZCODE_CUA_HELPER_ADDON";
export const WINDOWS_DEV_CONTROL_PROTOCOL = "zcode-cua-windows-dev/v1";

const UNAVAILABLE = "Computer Use is not available in this build.";

function unavailableReject() {
  return Promise.reject(new CuaHelperError(UNAVAILABLE));
}

export function buildHelperOpenArgs(_spec, _launcherPid) {
  return [];
}

export async function resolveHelperPermissionSubjectIdentity(_appPath) {
  throw new CuaHelperError(UNAVAILABLE);
}

export function isCuaLocalDevelopmentRuntime(_env, _compiledLocalDevelopmentRuntime) {
  return false;
}

export function createCuaHelperInstaller(_options) {
  return {
    ensureInstalled: unavailableReject,
    verifyInstalled: unavailableReject,
  };
}

export const defaultCuaHelperVerifierDependencies = {
  readExecutableArchs: unavailableReject,
  verifyCodeSignature: unavailableReject,
  verifyTeamIdentifier: unavailableReject,
};

export function cuaBrokerRefreshMarkerPath(_socketPath) {
  return undefined;
}

export async function publishCuaBrokerRefreshMarker(_socketPath, _options) {
  return { path: undefined };
}

export function loadRealNativeAddon(_options) {
  throw new CuaHelperError(UNAVAILABLE);
}

export function resolvePackagedNativeAddonPath(_options) {
  return undefined;
}

export function resolveInTreeAddonPath(_options) {
  return undefined;
}

export function createAxReadOnlyMethods(_source, _registry, _options) {
  return {};
}

export const ROLE_TO_KIND = {};

export function roleToKind(_role) {
  return undefined;
}

export class CuaHelperLifecycleManager {
  #dispose;
  #current;
  #disposed = false;
  constructor(dispose) {
    this.#dispose = dispose;
    this.#current = undefined;
  }
  async acquire(options) {
    if (typeof options?.isAdmitted === "function" && !options.isAdmitted()) {
      return undefined;
    }
    const managed = options?.create?.();
    this.#current = managed;
    return managed;
  }
  peek() {
    return this.#current;
  }
  get disposed() {
    return this.#disposed;
  }
  async dispose(managed) {
    this.#disposed = true;
    await this.#dispose?.(managed ?? this.#current);
  }
}

export class CuaProductHelperWorkspaceRegistry {
  setEnabled(_context, _enabled) {}
}

// ── Node 宿主与 resolver 活体（overlay 003，2026-09-29）──
// 产品 Helper（原生 addon）缺席时的等价宿主：进程内起 broker server（node-backend），
// 满足 CuaHelperHost 契约（start/checkHealth/query*）。权限语义保持 fail-closed：
// queryPermissionStatus 如实映射 OS 探测结果（accessibility/screen_recording）。
import { join } from "node:path";
import { mkdir, chmod, stat, unlink } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { createNodeAutomationBackend } from "./node-backend.js";
import { NODE_BACKEND_METHODS } from "./node-backend.js";
import { callBrokerMethod, mintBrokerSocketPath, probeHelperHealth, errorResponse, handleRequestLine, serializeResponse } from "./broker.js";

const UNAVAILABLE_NOTE = "node-backend host";

/** broker socket 服务器（宿主进程内）。 */
export function startBrokerServer({ socketPath, backend, onRequestLine } = {}) {
  if (!socketPath || typeof socketPath !== "string") throw new Error("socketPath is required");
  if (!backend || typeof backend !== "object") throw new Error("backend is required");

  const server = createNetServer();
  const sockets = new Set();

  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    let buffer = "";
    socket.on("data", async (chunk) => {
      buffer += String(chunk);
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (!line.trim()) continue;
        const response = await handleRequestLine(backend, line);
        onRequestLine?.(line, response);
        socket.write(serializeResponse(response));
      }
      if (buffer.length > 1024 * 1024) {
        socket.write(serializeResponse(errorResponse("request line too large", { code: "invalid_request" })));
        buffer = "";
      }
    });
  });

  return new Promise((resolveStarted, rejectStarted) => {
    server.once("error", rejectStarted);
    server.listen(socketPath, async () => {
      try {
        if (process.platform !== "win32") {
          await mkdir(join(socketPath, ".."), { recursive: true, mode: 0o700 }).catch(() => {});
          await chmod(socketPath, 0o600).catch(() => {});
        }
        resolveStarted({
          socketPath,
          server,
          async stop() {
            for (const s of sockets) s.destroy();
            sockets.clear();
            await new Promise((r) => server.close(r));
            if (process.platform !== "win32") await unlink(socketPath).catch(() => {});
          },
        });
      } catch (err) {
        rejectStarted(err);
      }
    });
  });
}

let sharedNodeHost = null;

/** Node 宿主单例（desktop/services 共享；创建后 socket 常驻至进程退出）。 */
export function createProductCuaHelperHost(_options = {}) {
  if (sharedNodeHost) return sharedNodeHost;

  let handle = null;
  let broker = null;
  const backend = createNodeAutomationBackend();

  async function startOnce() {
    if (broker) return handle;
    const socketPath = mintBrokerSocketPath();
    broker = await startBrokerServer({ socketPath, backend });
    handle = {
      socketPath,
      pluginAuthority: "node-backend",
      pid: process.pid,
    };
    return handle;
  }

  sharedNodeHost = {
    get running() {
      return broker !== null;
    },
    get socketPath() {
      return handle?.socketPath ?? null;
    },
    get pluginAuthority() {
      return handle?.pluginAuthority ?? null;
    },
    get reservedTransport() {
      return handle ? { socketPath: handle.socketPath, pluginAuthority: handle.pluginAuthority } : undefined;
    },
    async start() {
      return await startOnce();
    },
    async stop() {
      if (broker) {
        await broker.stop();
        broker = null;
        handle = null;
      }
    },
    async restart() {
      await this.stop();
      return await startOnce();
    },
    async restartAfterCurrentStart() {
      return await this.restart();
    },
    async waitForTransport(_timeoutMs) {
      const h = await startOnce();
      return { socketPath: h.socketPath, pluginAuthority: h.pluginAuthority };
    },
    async checkHealth(_timeoutMs) {
      const h = await startOnce();
      return await probeHelperHealth(h.socketPath);
    },
    async queryScreenCaptureProbe() {
      try {
        const status = await backend.permission_status();
        return { ok: status.screen_recording === "granted", reason: status.screen_recording };
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) };
      }
    },
    async queryScreenRecordingPreflight() {
      try {
        const status = await backend.permission_status();
        return status.screen_recording === "granted" ? "granted" : "denied";
      } catch {
        return "unknown";
      }
    },
    async queryPermissionStatus() {
      try {
        const status = await backend.permission_status();
        return {
          grant_owner: null,
          accessibility: status.accessibility === "granted" ? "granted" : "denied",
          screen_recording: status.screen_recording === "granted" ? "granted" : "denied",
        };
      } catch {
        return { grant_owner: null, accessibility: "unknown", screen_recording: "unknown" };
      }
    },
  };
  return sharedNodeHost;
}

const CUA_DISABLE_ENV = "ZCODE_CUA_DISABLE";
const MCP_SERVER_NAME = "computer-use";

/**
 * resolver 活体：权限门（fail-closed）+ 注入 computer-use MCP 服务器条目。
 * 与产品语义的差异（如实）：产品经 PiP/授权面板按 workspace 启用；overlay 语义=
 * 环境总开关（ZCODE_CUA_DISABLE=1 全关）+ OS 权限探测门（未授权不注册，工具面缺席
 * 而非报错刷屏）。权限授予后下次 resolve（新会话 spawn）自动生效。
 */
export function createCuaProductMcpServerResolver(host, _options = {}) {
  return {
    async resolveMcpServers(servers, _context) {
      if (process.env[CUA_DISABLE_ENV] === "1") return servers;
      if (!host || typeof host.start !== "function") return servers;
      try {
        const status = await host.queryPermissionStatus();
        if (status?.accessibility !== "granted") return servers;
        const handle = await host.start();
        const entry = {
          name: MCP_SERVER_NAME,
          type: "stdio",
          command: process.execPath,
          args: [join(import.meta.dirname ?? ".", "mcp-server.js")],
          env: {
            ELECTRON_RUN_AS_NODE: "1",
            ZCODE_CUA_PERMISSION_BROKER_SOCKET: handle.socketPath,
          },
        };
        if (!Array.isArray(servers)) return [entry];
        const list = servers.map((s) => (s && typeof s === "object" && s.name === MCP_SERVER_NAME) ? entry : s);
        if (!list.some((s) => s?.name === MCP_SERVER_NAME)) list.push(entry);
        return list;
      } catch {
        return servers; // fail-closed：宿主不可用不注册（错误吞在状态面，不阻断会话）
      }
    },
    async restart() {
      await host?.restart?.();
    },
    async restartAfterPermissionGrant(_onboardingSessionId) {
      await host?.restart?.();
    },
  };
}

export function isOfficialCuaPluginEnabledForWorkspace(_options = {}) {
  return process.env[CUA_DISABLE_ENV] !== "1";
}

export async function waitForCuaHelperStartup(startup, _deadlineMs) {
  return await startup;
}

export function isPotentialZCodeCuaAgentMcpServer(_server) {
  return false;
}

export function isScreenCaptureProbeSuccess(_probe) {
  return false;
}

export function markCuaProductHelperAgentEnvUnavailable(_host) {}

export function hasCuaProductHelperAgentEnvUnavailable(_host) {
  return false;
}

export function clearCuaProductHelperAgentEnvUnavailable(_host) {}

export async function reapOrphanedHelpers(_options) {}

export async function requestHelperAccessibilityPermissionViaLaunchServices(_options) {
  return { ok: false, reason: UNAVAILABLE };
}

export async function requestHelperScreenRecordingPermissionViaLaunchServices(_options) {
  return { ok: false, reason: UNAVAILABLE };
}

// 开源构建不携带 Computer Use Helper：没有安装根目录，也没有独立 Helper 候选路径。
export function resolveHelperAppName(_env) {
  return HELPER_APP_NAME;
}

export function resolveCuaHelperInstallRoot(_env) {
  return null;
}

export function standaloneHelperCandidatePaths(_env) {
  return [];
}

// 开源构建不注入 Computer Use broker MCP 服务，原样返回。
export function injectPermissionBrokerAgentMcpServers(servers, _options) {
  return servers;
}
