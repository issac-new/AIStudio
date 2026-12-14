import { describe, expect, it, vi } from "vitest";
import type { InProcessComputerUseBroker } from "@zcode/zcode-cua/broker/in-process";
import { BROKER_SOCKET_ENV, IN_PROCESS_BROKER_SOCKET } from "@zcode/zcode-cua/broker/socketPath";
import {
  ZCODE_CUA_BROKER_SOCKET_ENV_KEY,
  ZCODE_CUA_IN_PROCESS_BROKER_SOCKET,
} from "@zcode/shared/runtime-env";
import {
  captureComputerUseRuntimeFromEnvironment,
  createInProcessComputerUseRuntime,
  findSeededCuaAddon,
} from "../src/server.js";

// overlay 004：记录 createComputerUseRuntime 的入参。两个 fork 运行时与上游进程内
// 运行时的方法名完全相同（execute/closeSession/dispose），无法靠形状区分；而哨兵
// 形态下若把字面量 "in-process" 当 socket 路径传下去，runtime 会去连一个不存在的
// socket——只能靠入参钉住。实现在原样委托给真实 createComputerUseRuntime。
const runtimeOptions = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("@zcode/zcode-cua", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@zcode/zcode-cua")>();
  return {
    ...actual,
    createComputerUseRuntime: (options: Record<string, unknown> = {}) => {
      runtimeOptions.push(options);
      return actual.createComputerUseRuntime(options as never);
    },
  };
});

const CONTEXT = { sessionId: "in-process-test", workspacePath: "/tmp" };

function abortedSignal(): AbortSignal {
  const controller = new AbortController();
  controller.abort();
  return controller.signal;
}

describe("in-process Computer Use runtime", () => {
  it("agrees with the CLI on the sentinel the CLI mints", () => {
    expect(IN_PROCESS_BROKER_SOCKET).toBe(ZCODE_CUA_IN_PROCESS_BROKER_SOCKET);
    expect(BROKER_SOCKET_ENV).toBe(ZCODE_CUA_BROKER_SOCKET_ENV_KEY);
  });

  // overlay 004：上游开源形态下 env 为空不建 runtime、哨兵走依赖原生 addon 的进程内
  // broker（开源构建恒报 not available in this build）。本 fork 的两种「无桌面宿主」
  // 形态都回落自包含 Node 后端 runtime。
  it("overlay 004：无宿主凭据与独立 CLI 哨兵两种形态都回落 fork 自包含 runtime，且不带 socket", () => {
    const before = runtimeOptions.length;
    expect(captureComputerUseRuntimeFromEnvironment({})).toBeDefined();
    expect(
      captureComputerUseRuntimeFromEnvironment({ ZCODE_CUA_PERMISSION_BROKER_SOCKET: "in-process" }),
    ).toBeDefined();
    expect(runtimeOptions).toHaveLength(before + 2);
    for (const options of runtimeOptions.slice(before)) {
      expect(options.brokerSocketPath).toBeUndefined();
      expect(
        (options.env as Record<string, string | undefined>)[ZCODE_CUA_BROKER_SOCKET_ENV_KEY],
      ).toBeUndefined();
    }
  });

  it("overlay 004：真实 socket 仍走外部 Helper（上游原行为不变）", () => {
    const before = runtimeOptions.length;
    expect(
      captureComputerUseRuntimeFromEnvironment({ ZCODE_CUA_PERMISSION_BROKER_SOCKET: "/tmp/real-helper.sock" }),
    ).toBeDefined();
    expect(runtimeOptions).toHaveLength(before + 1);
    expect(runtimeOptions[runtimeOptions.length - 1].brokerSocketPath).toBe("/tmp/real-helper.sock");
  });

  it("overlay 004：ZCODE_CUA_DISABLE=1 保持 fail-closed，两种形态都不建 runtime", () => {
    const before = runtimeOptions.length;
    expect(captureComputerUseRuntimeFromEnvironment({ ZCODE_CUA_DISABLE: "1" })).toBeUndefined();
    expect(
      captureComputerUseRuntimeFromEnvironment({
        ZCODE_CUA_PERMISSION_BROKER_SOCKET: "in-process",
        ZCODE_CUA_DISABLE: "1",
      }),
    ).toBeUndefined();
    expect(runtimeOptions).toHaveLength(before);
  });

  it("starts the broker on the first execute, not on construction or closeSession", async () => {
    const sockets: string[] = [];
    const runtime = createInProcessComputerUseRuntime(
      { ZCODE_CUA_PERMISSION_BROKER_SOCKET: "in-process" },
      async (socketPath, env) => {
        sockets.push(socketPath);
        expect(env.ZCODE_CUA_PERMISSION_BROKER_SOCKET).toBeUndefined();
        throw new Error("CUA native addon (ax_native.node) not found");
      },
    );
    await runtime.closeSession(CONTEXT);
    expect(sockets).toHaveLength(0);

    const call = () =>
      runtime.execute({ toolName: "list_apps", arguments: {}, context: CONTEXT, signal: abortedSignal() });
    await expect(call()).rejects.toThrow("(ax_native.node) not found");
    await expect(call()).rejects.toThrow("(ax_native.node) not found");
    expect(sockets).toHaveLength(2);
    expect(sockets[0]).toBe(sockets[1]);
    expect(sockets[0]).not.toBe("in-process");
    await runtime.dispose();
  });

  it("shares one start across concurrent calls and stops it on dispose", async () => {
    let starts = 0;
    let stops = 0;
    let resolveStart: (broker: InProcessComputerUseBroker) => void = () => undefined;
    const runtime = createInProcessComputerUseRuntime({}, () => {
      starts += 1;
      return new Promise((resolve) => {
        resolveStart = resolve;
      });
    });
    const call = () =>
      runtime
        .execute({ toolName: "list_apps", arguments: {}, context: CONTEXT, signal: abortedSignal() })
        .catch(() => undefined);
    void call();
    void call();
    const disposed = runtime.dispose();
    resolveStart({
      socketPath: "unused",
      stop: async () => {
        stops += 1;
      },
    });
    await disposed;
    expect(starts).toBe(1);
    expect(stops).toBe(1);
  });
});

describe("seeded Computer Use addon lookup", () => {
  it("returns the plugin-root addon only when it exists", async () => {
    const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const root = await mkdtemp(join(tmpdir(), "zcode-cua-seed-"));
    try {
      expect(await findSeededCuaAddon(undefined)).toBeUndefined();
      expect(await findSeededCuaAddon(root)).toBeUndefined();
      await mkdir(join(root, "native"));
      await writeFile(join(root, "native", "ax_native.node"), "addon");
      expect(await findSeededCuaAddon(root)).toBe(join(root, "native", "ax_native.node"));
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
