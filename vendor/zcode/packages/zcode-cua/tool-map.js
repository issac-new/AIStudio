// @zcode/zcode-cua 工具映射（MCP 工具面 → broker 方法；MCP 服务器与 runtime 共用）。
// 工具词表对齐产品 UI 渲染器实证集（get_app_state/type/key/hold_key/left_click/
// right_click/open_application/list_apps/list_windows/request_access/screenshot/
// zoom/wait/submit_result）+ 拖拽/滚动/移动补全。
export const CUA_TOOLS = Object.freeze([
  {
    name: "screenshot",
    description: "Capture a full-screen (or optional region/display) PNG screenshot of the desktop.",
    inputSchema: {
      type: "object",
      properties: {
        displayId: { type: "integer", description: "Display number (macOS screencapture -D), default 1" },
        region: {
          type: "object",
          description: "Optional crop region in screen coordinates",
          properties: { x: { type: "integer" }, y: { type: "integer" }, width: { type: "integer" }, height: { type: "integer" } },
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
    method: "screenshot",
  },
  {
    name: "zoom",
    description: "Capture a cropped screen region (zoom into coordinates).",
    inputSchema: {
      type: "object",
      properties: {
        x: { type: "integer" }, y: { type: "integer" },
        width: { type: "integer", description: "default 512" },
        height: { type: "integer", description: "default 512" },
      },
      additionalProperties: false,
    },
    method: "screenshot",
    transform: (input) => ({ region: { x: input?.x ?? 0, y: input?.y ?? 0, width: input?.width ?? 512, height: input?.height ?? 512 } }),
  },
  {
    name: "get_app_state",
    description: "Get the frontmost application (name/pid/bundleId or window title).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    method: "get_app_state",
  },
  {
    name: "list_apps",
    description: "List running applications with windows.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    method: "list_apps",
  },
  {
    name: "list_windows",
    description: "List windows with frontmost flag.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    method: "list_windows",
  },
  {
    name: "open_application",
    description: "Open an application by name, URL, or file path.",
    inputSchema: {
      type: "object",
      properties: {
        app: { type: "string", description: "application name (macOS: 'Safari'; linux: desktop file basename)" },
        url: { type: "string" },
        path: { type: "string" },
      },
      additionalProperties: false,
    },
    method: "open_application",
  },
  {
    name: "request_access",
    description: "Probe desktop control permissions (accessibility for input, screen recording for capture). Returns granted/denied per capability — call this first; if denied, the user must grant OS permissions to the host app.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    method: "permission_status",
  },
  {
    name: "type",
    description: "Type text into the focused control (unicode-safe).",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", maxLength: 4000 } },
      required: ["text"],
      additionalProperties: false,
    },
    method: "type_text",
  },
  {
    name: "key",
    description: "Press a key combo, e.g. 'enter', 'cmd+c', 'ctrl+shift+t'.",
    inputSchema: {
      type: "object",
      properties: { key: { type: "string", description: "combo: main key with optional modifiers joined by '+'" } },
      required: ["key"],
      additionalProperties: false,
    },
    method: "key",
  },
  {
    name: "hold_key",
    description: "Hold a key combo down for durationMs then release (macOS-only backend).",
    inputSchema: {
      type: "object",
      properties: { key: { type: "string" }, durationMs: { type: "integer", description: "default 500, max 10000" } },
      required: ["key"],
      additionalProperties: false,
    },
    method: "hold_key",
  },
  {
    name: "left_click",
    description: "Left-click at optional (x,y); clicks at current position when omitted.",
    inputSchema: {
      type: "object",
      properties: { x: { type: "integer" }, y: { type: "integer" } },
      additionalProperties: false,
    },
    method: "left_click",
  },
  {
    name: "right_click",
    description: "Right-click at optional (x,y).",
    inputSchema: {
      type: "object",
      properties: { x: { type: "integer" }, y: { type: "integer" } },
      additionalProperties: false,
    },
    method: "right_click",
  },
  {
    name: "double_click",
    description: "Double-click at optional (x,y).",
    inputSchema: {
      type: "object",
      properties: { x: { type: "integer" }, y: { type: "integer" } },
      additionalProperties: false,
    },
    method: "double_click",
  },
  {
    name: "mouse_move",
    description: "Move the mouse cursor to (x,y).",
    inputSchema: {
      type: "object",
      properties: { x: { type: "integer" }, y: { type: "integer" } },
      required: ["x", "y"],
      additionalProperties: false,
    },
    method: "mouse_move",
  },
  {
    name: "drag",
    description: "Drag from one point to another.",
    inputSchema: {
      type: "object",
      properties: {
        fromX: { type: "integer" }, fromY: { type: "integer" },
        toX: { type: "integer" }, toY: { type: "integer" },
      },
      required: ["fromX", "fromY", "toX", "toY"],
      additionalProperties: false,
    },
    method: "drag",
  },
  {
    name: "scroll",
    description: "Scroll by pixel deltas (positive deltaY scrolls up on macOS).",
    inputSchema: {
      type: "object",
      properties: { deltaX: { type: "integer" }, deltaY: { type: "integer" } },
      additionalProperties: false,
    },
    method: "scroll",
  },
  {
    name: "wait",
    description: "Wait for ms (0-10000) — let UI settle before next action.",
    inputSchema: {
      type: "object",
      properties: { ms: { type: "integer", description: "default 500" } },
      additionalProperties: false,
    },
    method: "wait",
    transform: (input) => ({ ms: input?.ms ?? 500 }),
  },
  {
    name: "submit_result",
    description: "Submit the final result summary of a computer-use task (acknowledged by the host).",
    inputSchema: {
      type: "object",
      properties: { summary: { type: "string", maxLength: 8000 } },
      required: ["summary"],
      additionalProperties: false,
    },
    method: null,
  },
  // ── SDK（官方 computer-use 插件 computer-use-client.mjs）方法面别名 ──
  {
    name: "paste",
    description: "Paste clipboard content into the focused control (cmd+v / ctrl+v).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    method: "key",
    transform: () => ({ key: "cmd+v" }),
  },
  {
    name: "set_value",
    description: "Replace the focused control's text (select-all + paste).",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", maxLength: 4000 } },
      required: ["text"],
      additionalProperties: false,
    },
    method: "set_value",
  },
  {
    name: "left_click_drag",
    description: "Drag with the left button from start to end.",
    inputSchema: {
      type: "object",
      properties: {
        start: { type: "object", properties: { x: { type: "integer" }, y: { type: "integer" } }, additionalProperties: false },
        end: { type: "object", properties: { x: { type: "integer" }, y: { type: "integer" } }, additionalProperties: false },
        fromX: { type: "integer" }, fromY: { type: "integer" }, toX: { type: "integer" }, toY: { type: "integer" },
      },
      additionalProperties: false,
    },
    method: "drag",
    transform: (input) => ({
      fromX: input?.start?.x ?? input?.fromX,
      fromY: input?.start?.y ?? input?.fromY,
      toX: input?.end?.x ?? input?.toX,
      toY: input?.end?.y ?? input?.toY,
    }),
  },
  {
    name: "stop_computer_control",
    description: "Acknowledge a stop request. Node backend has no lease to revoke; no-op acknowledgement.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    method: null,
  },
  {
    name: "select_text",
    description: "Not supported by the node backend — use key combos (shift+arrows) or click positions instead.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    method: null,
    unsupported: true,
  },
  {
    name: "perform_action",
    description: "Not supported by the node backend — use left_click/double_click/key instead.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    method: null,
    unsupported: true,
  },
]);

export function findTool(name) {
  return CUA_TOOLS.find((t) => t.name === name) ?? null;
}

/** 工具调用 → broker 方法与参数（method=null 且非 unsupported = 本地应答）。 */
export function planToolCall(name, input) {
  const tool = findTool(name);
  if (!tool) return { error: `unknown tool: ${name}` };
  if (tool.unsupported === true) {
    return { error: `${name} is not supported by the node backend: ${tool.description}` };
  }
  if (tool.method === null) {
    return { local: { acknowledged: true, tool: name } };
  }
  const params = typeof tool.transform === "function" ? tool.transform(input ?? {}) : (input ?? {});
  return { method: tool.method, params };
}
