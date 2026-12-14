/**
 * overlay 011（Qwen Code 1.0 吸收轮）：MCP inputSchema 参数名消毒＋调用回译。
 * 来源与设计约束见 ../src/mcp/schema-sanitizer.ts 头注。
 */
import { describe, expect, it } from "vitest";
import type { McpPort, McpToolDescriptor, ToolExecutionContext } from "@zcode/contracts";
import {
  MCP_PROPERTY_KEY_PATTERN,
  restoreOriginalArgKeys,
  sanitizeMcpInputSchema,
} from "../src/mcp/schema-sanitizer.js";
import { createMcpToolEntry } from "../src/mcp/index.js";

describe("sanitizeMcpInputSchema", () => {
  it("合规 schema 走快路径：原引用返回且不产生 keyMap", () => {
    const schema = {
      type: "object" as const,
      properties: { aspect_ratio: { type: "string" } },
      required: ["aspect_ratio"],
    };
    const result = sanitizeMcpInputSchema(schema, "tool");
    expect(result.schema).toBe(schema);
    expect(result.keyMap).toBeNull();
  });

  it("冒号参数名被改写并镜像 required（ComfyUI 桥接类实名形态）", () => {
    const result = sanitizeMcpInputSchema(
      {
        type: "object",
        properties: {
          "8:BizyAir_NanoBanana2.aspect_ratio": { type: "string" },
          prompt: { type: "string" },
        },
        required: ["8:BizyAir_NanoBanana2.aspect_ratio", "prompt"],
      },
      "tool",
    );
    const schema = result.schema as { properties: Record<string, unknown>; required: string[] };
    expect(Object.keys(schema.properties)).toEqual([
      "8_BizyAir_NanoBanana2.aspect_ratio",
      "prompt",
    ]);
    expect(schema.required).toEqual(["8_BizyAir_NanoBanana2.aspect_ratio", "prompt"]);
    expect(result.keyMap).toEqual(
      new Map([["8_BizyAir_NanoBanana2.aspect_ratio", "8:BizyAir_NanoBanana2.aspect_ratio"]]),
    );
  });

  it("改写名与既有合规兄弟碰撞时后缀消歧，且原生合规名不被改写", () => {
    const result = sanitizeMcpInputSchema({
      type: "object",
      properties: {
        "foo:bar": { type: "string" },
        foo_bar: { type: "number" },
      },
    });
    const schema = result.schema as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties)).toEqual(["foo_bar_1", "foo_bar"]);
    expect(result.keyMap).toEqual(new Map([["foo_bar_1", "foo:bar"]]));
  });

  it("required 引用未定义属性的幽灵项被剪除（严格 provider 拒收整单的防线）", () => {
    const schema = {
      type: "object" as const,
      properties: { a: { type: "string" } },
      required: ["a", "//TODO: Add Field Name 0"],
    };
    const result = sanitizeMcpInputSchema(schema, "tool");
    expect(result.schema).not.toBe(schema);
    expect((result.schema as { required: string[] }).required).toEqual(["a"]);
    expect(result.keyMap).toBeNull();
  });

  it("超长参数名截断到 64 字符上限", () => {
    const long = `${"x".repeat(80)}:tail`;
    const result = sanitizeMcpInputSchema({
      type: "object",
      properties: { [long]: { type: "string" } },
    });
    const key = Object.keys((result.schema as { properties: Record<string, unknown> }).properties)[0];
    expect(key.length).toBeLessThanOrEqual(64);
    expect(MCP_PROPERTY_KEY_PATTERN.test(key)).toBe(true);
  });
});

describe("restoreOriginalArgKeys", () => {
  it("模型按消毒名调用时回译为原始名", () => {
    const keyMap = new Map([["8_BizyAir_NanoBanana2.aspect_ratio", "8:BizyAir_NanoBanana2.aspect_ratio"]]);
    const args = { "8_BizyAir_NanoBanana2.aspect_ratio": "16:9", prompt: "hi" };
    expect(restoreOriginalArgKeys(args, keyMap)).toEqual({
      "8:BizyAir_NanoBanana2.aspect_ratio": "16:9",
      prompt: "hi",
    });
  });

  it("keyMap 缺席或无命中时原引用返回", () => {
    const args = { a: 1 };
    expect(restoreOriginalArgKeys(args, null)).toBe(args);
    expect(restoreOriginalArgKeys(args, new Map([["b", "c"]]))).toBe(args);
  });
});

describe("createMcpToolEntry 接线（模型面消毒＋分发回译）", () => {
  function fakeMcpPort(captured: Array<Record<string, unknown>>): McpPort {
    return {
      connectConfiguredServers: async () => ({ statuses: {}, tools: [] }),
      connectServer: async () => ({
        status: "connected",
        transport: "stdio",
        toolCount: 1,
        updatedAt: "now",
      }),
      disconnectServer: async () => undefined,
      status: async () => ({}),
      listTools: async () => [],
      callTool: async (request) => {
        captured.push(request.arguments as Record<string, unknown>);
        return { content: [{ type: "text", text: "ok" }] };
      },
      close: async () => {},
    };
  }

  function context(): ToolExecutionContext {
    return {
      abortSignal: new AbortController().signal,
      sessionId: "sess-sanitizer" as never,
      toolCallId: "tool-sanitizer",
      traceId: "trace-sanitizer" as never,
      workingDirectory: "/tmp/project",
      workspaceRoot: "/tmp/project",
    } as ToolExecutionContext;
  }

  it("模型看到消毒后的 schema；调用参数在分发前回译为原始名", async () => {
    const descriptor: McpToolDescriptor = {
      serverName: "comfyui-bridge",
      toolName: "generate",
      inputSchema: {
        type: "object",
        properties: {
          "8:BizyAir_NanoBanana2.aspect_ratio": { type: "string" },
          prompt: { type: "string" },
        },
        required: ["8:BizyAir_NanoBanana2.aspect_ratio"],
      },
    };
    const captured: Array<Record<string, unknown>> = [];
    const entry = createMcpToolEntry(
      "mcp__comfyui-bridge__generate",
      descriptor,
      fakeMcpPort(captured),
      false,
    );

    const modelSchema = entry.inputSchema as { properties: Record<string, unknown> };
    expect(Object.keys(modelSchema.properties)).toContain("8_BizyAir_NanoBanana2.aspect_ratio");
    expect(Object.keys(modelSchema.properties)).not.toContain("8:BizyAir_NanoBanana2.aspect_ratio");

    await entry.handler(
      { "8_BizyAir_NanoBanana2.aspect_ratio": "16:9", prompt: "a cat" },
      context(),
    );
    expect(captured).toEqual([
      { "8:BizyAir_NanoBanana2.aspect_ratio": "16:9", prompt: "a cat" },
    ]);
  });

  it("消毒器为纯函数：createMcpToolEntry 不改动 descriptor 原始 schema", () => {
    const inputSchema = {
      type: "object",
      properties: { "8:BizyAir_NanoBanana2.aspect_ratio": { type: "string" } },
    };
    const descriptor: McpToolDescriptor = {
      serverName: "comfyui-bridge",
      toolName: "generate",
      inputSchema,
    };
    createMcpToolEntry("mcp__comfyui-bridge__generate", descriptor, fakeMcpPort([]), false);
    expect(Object.keys(inputSchema.properties)).toEqual(["8:BizyAir_NanoBanana2.aspect_ratio"]);
  });

  // zcode 4.0 起，带 advertisement cache 的工具在执行前会用 live 描述符重建入口
  // （resolveForExecution）。消毒名的碰撞消歧依赖兄弟参数，注册态与 live 形状一旦不同，
  // 同一个原始参数的消毒名就不同；模型是照注册态 schema 产出参数的。
  function liveEntry(
    registered: McpToolDescriptor,
    live: McpToolDescriptor,
    captured: Array<Record<string, unknown>>,
  ) {
    const entry = createMcpToolEntry(
      "mcp__bridge__act",
      registered,
      fakeMcpPort(captured),
      false,
      {},
      async () => ({
        descriptor: live,
        checkTarget: () => undefined,
        authorizationReason: () => undefined,
      }),
    );
    const resolve = entry.resolveForExecution;
    if (!resolve) throw new Error("resolveForExecution 未挂载");
    return { entry, resolve };
  }

  function propertyNames(schema: unknown): string[] {
    return Object.keys((schema as { properties: Record<string, unknown> }).properties);
  }

  it("live 描述符删掉原生兄弟参数时，回译仍按注册态映射，不把消毒名漏给 server", async () => {
    const registered: McpToolDescriptor = {
      serverName: "bridge",
      toolName: "act",
      inputSchema: {
        type: "object",
        properties: {
          "foo:bar": { type: "string" },
          foo_bar: { type: "number" },
        },
      },
    };
    // live 只剩冒号名：改写后不再碰撞，消毒名退回 foo_bar，与注册态的 foo_bar_1 对不上。
    const live: McpToolDescriptor = {
      serverName: "bridge",
      toolName: "act",
      inputSchema: {
        type: "object",
        properties: { "foo:bar": { type: "string" } },
      },
    };
    const captured: Array<Record<string, unknown>> = [];
    const { entry, resolve } = liveEntry(registered, live, captured);
    expect(propertyNames(entry.inputSchema)).toEqual(["foo_bar_1", "foo_bar"]);

    const resolution = await resolve({});
    if (resolution.status !== "ready") throw new Error(resolution.message);
    // 校验面保持 live（上游语义：live 更严格时让模型下次按新定义重试），只有回译映射沿用注册态。
    expect(propertyNames(resolution.entry.inputSchema)).toEqual(["foo_bar"]);

    await resolution.entry.handler({ foo_bar_1: "v" }, context());
    expect(captured).toEqual([{ "foo:bar": "v" }]);
  });

  it("live 描述符新增同名原生参数时，模型传来的消毒名不被错投给原生参数", async () => {
    const registered: McpToolDescriptor = {
      serverName: "bridge",
      toolName: "act",
      inputSchema: {
        type: "object",
        properties: { "foo:bar": { type: "string" } },
      },
    };
    // live 多出原生 foo_bar：冒号名的消毒名变成 foo_bar_1，按 live 映射回译时模型的 foo_bar 不命中。
    const live: McpToolDescriptor = {
      serverName: "bridge",
      toolName: "act",
      inputSchema: {
        type: "object",
        properties: {
          "foo:bar": { type: "string" },
          foo_bar: { type: "string" },
        },
      },
    };
    const captured: Array<Record<string, unknown>> = [];
    const { entry, resolve } = liveEntry(registered, live, captured);
    expect(propertyNames(entry.inputSchema)).toEqual(["foo_bar"]);

    const resolution = await resolve({});
    if (resolution.status !== "ready") throw new Error(resolution.message);
    expect(propertyNames(resolution.entry.inputSchema)).toEqual(["foo_bar_1", "foo_bar"]);

    await resolution.entry.handler({ foo_bar: "v" }, context());
    expect(captured).toEqual([{ "foo:bar": "v" }]);
  });
});
