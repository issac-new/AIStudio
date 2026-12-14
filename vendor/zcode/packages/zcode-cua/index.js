// index 活体（overlay 003）：ComputerUseRuntime 直调 Node 后端（宿主 broker 缺席时
// 的引擎内嵌执行面；宿主注入 socket 时经 broker）。API 与占位一致（d.ts 不变）。
import { callBrokerMethod, BROKER_SOCKET_ENV } from "./broker.js";
import { createNodeAutomationBackend } from "./node-backend.js";
import { planToolCall } from "./tool-map.js";

export function createComputerUseRuntime(options = {}) {
  const socketPath = typeof options?.brokerSocketPath === "string" && options.brokerSocketPath
    ? options.brokerSocketPath
    : (options?.env ?? process.env)[BROKER_SOCKET_ENV]?.trim() || null;
  let embedded = null;
  const backend = () => {
    if (embedded === null) embedded = createNodeAutomationBackend({ env: options?.env });
    return embedded;
  };

  async function runTool(toolName, args) {
    const plan = planToolCall(toolName, args);
    if (plan.error) return { content: [{ type: "text", text: plan.error }], isError: true };
    if (plan.local) return { content: [{ type: "text", text: JSON.stringify(plan.local) }], isError: false };
    const result = socketPath
      ? await callBrokerMethod({ socketPath, method: plan.method, params: plan.params, timeoutMs: 30_000 })
      : await backend()[plan.method](plan.params ?? {});
    if (plan.method === "screenshot" && result && typeof result === "object" && result.data) {
      return {
        content: [
          { type: "image", data: result.data, mimeType: result.mediaType ?? "image/png" },
          { type: "text", text: `Captured ${result.bytes} bytes PNG.` },
        ],
        isError: false,
      };
    }
    return { content: [{ type: "text", text: JSON.stringify(result) }], isError: false };
  }

  return {
    async execute(input) {
      try {
        return await runTool(String(input?.toolName ?? ""), input?.arguments ?? {});
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { content: [{ type: "text", text: message }], isError: true };
      }
    },
    async closeSession() {},
    async dispose() {
      embedded = null;
    },
  };
}
