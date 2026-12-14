import { randomUUID } from "node:crypto";
import { createConnection, createServer as createNetServer } from "node:net";
import { mkdir, chmod, stat, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";

// 公共 Host 通过 broker 入口复用参数契约；占位包仍拒绝真实能力调用。
export { HELPER_GHOST_CURSOR_OVERLAY_ARG } from "./broker-helper-constants.js";

export const BROKER_SOCKET_ENV = "ZCODE_CUA_PERMISSION_BROKER_SOCKET";
export const BROKER_UNAVAILABLE_ENV = "ZCODE_CUA_PERMISSION_BROKER_UNAVAILABLE";

export class BrokerError extends Error {
  constructor(message, options = {}) {
    super(message ?? "Computer Use broker is unavailable.");
    this.name = "BrokerError";
    this.code = options.code ?? "unavailable";
    if (options.details !== undefined) this.details = options.details;
  }
}

export class CuaHelperError extends Error {
  constructor(message, options = {}) {
    super(message ?? "Computer Use Helper is unavailable.");
    this.name = "CuaHelperError";
    this.code = options.code ?? "helper_unavailable";
  }
}

export function isCuaHelperError(value) {
  return value instanceof CuaHelperError;
}

const brokerErrorFactory = (code) => (message, details) =>
  new BrokerError(message ?? code, { code, details });

export const notAuthorized = brokerErrorFactory("not_authorized");
export const notSelectable = brokerErrorFactory("not_selectable");
export const notSettable = brokerErrorFactory("not_settable");
export const elementUnavailable = brokerErrorFactory("element_unavailable");
export const actionUnavailable = brokerErrorFactory("action_unavailable");
export const foregroundRequired = brokerErrorFactory("foreground_required");

// sun_path 限制（macOS 104 字符）：mac 的 os.tmpdir()（/var/folders/...）+ 全长
// uuid 会超限——短文件名（cua-<uuid8>），显式 dir 仍超长时退 /tmp。
export function mintBrokerSocketPath(options = {}) {
  const short = `cua-${randomUUID().slice(0, 8)}.sock`;
  if (process.platform === "win32") {
    return `\\\\.\\pipe\\zcode-cua-${randomUUID().slice(0, 12)}`;
  }
  let dir = typeof options.dir === "string" ? options.dir : tmpdir();
  if (join(dir, short).length > 100) dir = "/tmp";
  return join(dir, short);
}

export function resolveBrokerSocketPath(options = {}) {
  const env = options.env ?? process.env;
  const fromEnv = env[BROKER_SOCKET_ENV];
  if (typeof fromEnv === "string" && fromEnv.trim()) return fromEnv;
  return mintBrokerSocketPath(options);
}


import { NODE_BACKEND_METHODS } from "./node-backend.js";

const READ_ONLY_METHODS = new Set(["health", "permission_status", "list_displays", "list_apps", "list_windows", "get_app_state"]);

export function isBrokerMethod(method) {
  return (NODE_BACKEND_METHODS).includes(method);
}

export function isReadOnlyBrokerMethod(method) {
  return READ_ONLY_METHODS.has(method);
}

export function parseRequestLine(line) {
  const trimmed = String(line ?? "").trim();
  if (!trimmed) return undefined;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== "object" || typeof parsed.method !== "string" || !parsed.method) return undefined;
  return { id: typeof parsed.id === "string" || typeof parsed.id === "number" ? parsed.id : null, method: parsed.method, params: parsed.params };
}

export function okResponse(result) {
  return { ok: true, result };
}

// overlay 006（Cua 完整回路，2026-10-18）：官方 node_repl host（3.15.x）的 broker
// 客户端契约——请求 {id,token,method,input,context}、响应须回显 id 且 result 为
// MCP CallToolResult（content 数组；截图= image+text，其余= 单 text JSON，SDK
// unwrapEnvelope/appStateOf 按该形态解封）。旧客户端（callBrokerMethod）只读
// ok/result，回显 id 与 content 包装对它零影响——双契约同解。
export function callToolResultOf(method, result) {
  // overlay 006c：官方 SDK listApps 语义=裸 JSON 数组（0.6.4 client 注释实锤）——
  // 我们的 {apps:[...]} 包裹在信封层摊平，避免 SDK inventory() 解析成 []。
  if ((method === "list_apps" || method === "list_applications") && result && typeof result === "object" && Array.isArray(result.apps)) {
    return { content: [{ type: "text", text: JSON.stringify(result.apps) }], isError: false };
  }
  if (method === "screenshot" && result && typeof result === "object" && result.data) {
    return {
      content: [
        { type: "image", data: result.data, mimeType: result.mediaType ?? "image/png" },
        { type: "text", text: `Captured ${result.bytes} bytes PNG.` },
      ],
      isError: false,
    };
  }
  return { content: [{ type: "text", text: JSON.stringify(result ?? { ok: true }) }], isError: false };
}

export function errorResponse(message, options = {}) {
  return { ok: false, error: { message, ...(options.code ? { code: options.code } : {}) } };
}

export function errorResponseFromException(error) {
  if (error && typeof error === "object" && error.code && error instanceof Error) {
    return errorResponse(error.message || String(error.code), { code: String(error.code) });
  }
  return errorResponse(error instanceof Error ? error.message : String(error));
}

export function serializeResponse(response) {
  return `${JSON.stringify(response)}\n`;
}

/** 请求路由：backend[method] 存在且在词表内才执行；异常映射为 errorResponse。 */
export async function dispatchRequest(backend, request) {
  if (!request || typeof request.method !== "string") return errorResponse("invalid request", { code: "invalid_request" });
  if (!isBrokerMethod(request.method)) {
    return errorResponse(`unknown broker method: ${request.method}`, { code: "action_unavailable" });
  }
  const handler = backend?.[request.method];
  if (typeof handler !== "function") {
    return errorResponse(`backend does not implement: ${request.method}`, { code: "action_unavailable" });
  }
  const requestId = request.id ?? null;
  const envelope = (response) => (requestId !== null ? { id: requestId, ...response } : response);
  try {
    // overlay 006：官方 host 用 input（旧客户端用 params）——同参兼容；
    // result 包成 CallToolResult（官方 SDK 契约），旧客户端读 ok/result 不受影响。
    const result = await handler.call(backend, request.input ?? request.params ?? {});
    // overlay 006d：外层信封契约修正——官方 runtime 的 callBroker/toText 在宿主侧
    // 自行包 MCP envelope，broker 必须回**裸载荷**（list_apps 裸数组/截图裸 base64 对象）；
    // CallToolResult 包装会让 toText(JSON) 套娃 → SDK inventory 解析出空列表（E2E 实锤）。
    return envelope({ ok: true, result });
  } catch (error) {
    return envelope(errorResponseFromException(error));
  }
}

export async function handleRequestLine(backend, line) {
  const request = parseRequestLine(line);
  if (!request) return errorResponse("malformed request line", { code: "invalid_request" });
  return await dispatchRequest(backend, request);
}

// ── 客户端（callBrokerMethod / probeHelperHealth）──

function connectOnce(socketPath, timeoutMs) {
  return new Promise((resolveConn, rejectConn) => {
    const socket = createConnection(socketPath);
    const done = (err, s) => {
      socket.removeAllListeners();
      err ? rejectConn(err) : resolveConn(s);
    };
    socket.once("connect", () => done(null, socket));
    socket.once("error", (err) => done(err));
    const timer = setTimeout(() => done(new Error("broker connect timeout")), timeoutMs);
    timer.unref?.();
    socket.once("connect", () => clearTimeout(timer));
    socket.once("error", () => clearTimeout(timer));
  });
}

export async function callBrokerMethod(args) {
  const socketPath = String(args?.socketPath ?? "");
  const method = String(args?.method ?? "");
  const timeoutMs = Number(args?.timeoutMs) > 0 ? Number(args.timeoutMs) : 20_000;
  if (!socketPath || !method) throw new Error("socketPath and method are required");
  let socket;
  try {
    socket = await connectOnce(socketPath, Math.min(timeoutMs, 5_000));
  } catch (error) {
    // overlay 008：连接失败统一收口为 fail-closed 的 unavailable（上游 3.16.1
    // placeholder 测试钉的语义），保留原始 errno 便于诊断。
    throw new BrokerError(`Computer Use broker is unavailable: ${error?.message ?? error}`, {
      code: "unavailable",
      details: { cause: error?.code ?? null },
    });
  }
  try {
    return await new Promise((resolveCall, rejectCall) => {
      let buffer = "";
      const timer = setTimeout(() => {
        cleanup();
        rejectCall(new Error(`broker method ${method} timeout (${timeoutMs}ms)`));
      }, timeoutMs);
      timer.unref?.();
      const onData = (chunk) => {
        buffer += String(chunk);
        const nl = buffer.indexOf("\n");
        if (nl < 0) return;
        const line = buffer.slice(0, nl);
        cleanup();
        try {
          const response = JSON.parse(line);
          if (response && response.ok === true) resolveCall(response.raw !== undefined ? response.raw : response.result);
          else rejectCall(Object.assign(new Error(response?.error?.message ?? `broker error for ${method}`), { code: response?.error?.code }));
        } catch (err) {
          rejectCall(Object.assign(new Error(`broker response parse failed: ${err.message}`), { code: "invalid_response" }));
        }
      };
      const onError = (err) => { cleanup(); rejectCall(err); };
      function cleanup() {
        clearTimeout(timer);
        socket.off("data", onData);
        socket.off("error", onError);
        socket.destroy();
      }
      socket.on("data", onData);
      socket.on("error", onError);
      socket.write(`${JSON.stringify({ id: null, legacy: true, method, params: args?.params ?? {} })}\n`);
    });
  } finally {
    socket.destroy();
  }
}

export async function probeHelperHealth(socketPath, options = {}) {
  const perTryTimeoutMs = Number(options.perTryTimeoutMs) > 0 ? options.perTryTimeoutMs : 1_000;
  const pollIntervalMs = Number(options.pollIntervalMs) > 0 ? options.pollIntervalMs : 200;
  const timeoutMs = Number(options.timeoutMs) > 0 ? options.timeoutMs : 5_000;
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const result = await callBrokerMethod({ socketPath, method: "health", timeoutMs: perTryTimeoutMs });
      if (result && typeof result === "object") {
        return { bundleId: typeof result.bundleId === "string" ? result.bundleId : null, pid: Number.isFinite(result.pid) ? result.pid : null, ...(result.backend ? { backend: result.backend } : {}) };
      }
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }
  throw new Error(`helper health probe failed: ${lastError?.message ?? "timeout"}`);
}
