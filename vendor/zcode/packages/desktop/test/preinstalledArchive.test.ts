import { existsSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PreinstalledToolManifest } from "@zcode/shared/preinstalled-tools";
import { extractPreinstalledArchive } from "../src/preinstalled-tools/archive";

/**
 * 预装工具解包的验收（overlay[019]，随 tar 7→8 升级补入工程套件）。
 * 归档按 ustar／PAX 格式手写生成，不借助被测的 tar 库：越界路径、异常类型、超长链接目标
 * 这些恶意输入在磁盘上造不出来，也不该由被测对象自己产生。
 */
type Entry = { name: string; mode?: number; type?: string; link?: string; body?: string };
type Manifest = PreinstalledToolManifest;
/** 解包只读展开大小上限；清单其余字段与本用例无关，按完整清单类型断言。 */
const sizeLimit = (installedSizeBytes: number): Manifest => ({ installedSizeBytes } as PreinstalledToolManifest);

const octal = (value: number, length: number) => `${value.toString(8).padStart(length - 1, "0")}\0`;
const padToBlock = (buffer: Buffer) =>
  Buffer.concat([buffer, Buffer.alloc((512 - (buffer.length % 512)) % 512)]);

function header(entry: { name: string; mode: number; size: number; type: string; link: string }) {
  const buffer = Buffer.alloc(512);
  const put = (offset: number, length: number, text: string) =>
    buffer.write(text, offset, length, "latin1");
  put(0, 100, entry.name);
  put(100, 8, octal(entry.mode, 8));
  put(108, 8, octal(0, 8));
  put(116, 8, octal(0, 8));
  put(124, 12, octal(entry.size, 12));
  put(136, 12, octal(0, 12));
  put(148, 8, "        ");
  put(156, 1, entry.type);
  put(157, 100, entry.link);
  put(257, 6, "ustar\0");
  put(263, 2, "00");
  put(265, 32, "fixture");
  put(297, 32, "fixture");
  put(329, 8, "0000000\0");
  put(337, 8, "0000000\0");
  let sum = 0;
  for (const byte of buffer) sum += byte;
  put(148, 8, `${sum.toString(8).padStart(6, "0")}\0 `);
  return buffer;
}

/** 名字或链接目标超过 100 字节时走 PAX 扩展头，由它承载完整取值。 */
function archive(entries: Entry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const body = Buffer.from(entry.body ?? "", "utf8");
    const fields = {
      name: entry.name,
      mode: entry.mode ?? (entry.type === "5" ? 0o755 : 0o644),
      size: body.length,
      type: entry.type ?? "0",
      link: entry.link ?? "",
    };
    const long = [fields.link.length > 100 ? ["linkpath", fields.link] : null,
      fields.name.length > 100 ? ["path", fields.name] : null].filter(
        (record): record is [string, string] => record !== null,
      );
    if (long.length) {
      let data = "";
      for (const [key, value] of long) {
        const rest = `${key}=${value}\n`;
        let length = rest.length + 2;
        while (String(length).length + 1 + rest.length !== length) {
          length = String(length).length + 1 + rest.length;
        }
        data += `${length} ${rest}`;
      }
      const pax = Buffer.from(data, "latin1");
      blocks.push(
        header({ name: `PaxHeaders/0/${fields.name.slice(0, 80)}`, mode: 0o644, size: pax.length, type: "x", link: "" }),
        padToBlock(pax),
      );
      blocks.push(header({ ...fields, name: fields.name.slice(0, 100), link: fields.link.slice(0, 100) }));
    } else blocks.push(header(fields));
    if (body.length) blocks.push(padToBlock(body));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

const normal: Entry[] = [
  { name: "bin/", type: "5", mode: 0o755 },
  { name: "bin/soffice", mode: 0o755, body: "#!/bin/sh\necho fixture\n" },
  { name: "zcode-tool-resource.json", body: '{"schemaVersion":1}\n' },
  { name: "bin/current", type: "2", link: "../share/current", mode: 0o777 },
];
const manifest: Manifest = sizeLimit(1 << 20);
let root = "";

async function unpack(
  entries: Entry[],
  options: { manifest?: Manifest; signal?: AbortSignal } = {},
) {
  const directory = await mkdtemp(join(root, "case-"));
  const file = join(directory, "archive.tgz");
  await writeFile(file, archive(entries));
  const destination = join(directory, "out");
  await mkdir(destination);
  const outcome = extractPreinstalledArchive(
    file,
    destination,
    options.manifest ?? manifest,
    options.signal ?? new AbortController().signal,
  ).then(
    () => ({ resolved: true as const, destination }),
    (error: unknown) => ({
      resolved: false as const,
      destination,
      name: error instanceof Error ? error.name : "",
      message: error instanceof Error ? error.message : String(error),
      cause: error instanceof Error ? error.cause : undefined,
    }),
  );
  return { outcome: await outcome, directory, destination };
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "preinstalled-archive-"));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("预装工具归档解包", () => {
  it("正常归档：内容、可执行位与目录内的相对符号链接原样落盘", async () => {
    const { outcome, destination } = await unpack(normal);
    expect(outcome.resolved).toBe(true);
    expect(readFileSync(join(destination, "bin/soffice"), "utf8")).toBe("#!/bin/sh\necho fixture\n");
    expect(statSync(join(destination, "bin/soffice")).mode & 0o777).toBe(0o755);
    expect(statSync(join(destination, "zcode-tool-resource.json")).mode & 0o777).toBe(0o644);
    expect(readlinkSync(join(destination, "bin/current"))).toBe("../share/current");
  });

  it("越界路径、绝对路径、反斜杠与盘符、异常类型、越界或空的链接目标一律拒收", async () => {
    const refused: [string, Entry[]][] = [
      ["上级目录路径", [...normal, { name: "../escape.txt", body: "evil" }]],
      ["绝对路径", [...normal, { name: "/tmp/evil-absolute.txt", body: "evil" }]],
      ["反斜杠", [{ name: "bin\\soffice", body: "x" }]],
      ["盘符", [{ name: "C:evil", body: "x" }]],
      ["设备文件类型", [{ name: "dev", type: "3" }]],
      ["指向目录外的链接", [...normal, { name: "bin/link", type: "2", link: "../../outside", mode: 0o777 }]],
      ["指向绝对路径的链接", [{ name: "bin/link", type: "2", link: "/etc/passwd", mode: 0o777 }]],
      ["空链接目标", [{ name: "bin/link", type: "2", link: "", mode: 0o777 }]],
    ];
    for (const [label, entries] of refused) {
      const { outcome, destination } = await unpack(entries);
      expect(outcome.resolved, label).toBe(false);
      // 前置检查阶段就该拒收的归档不得落下任何文件。
      expect(existsSync(join(destination, "bin")), label).toBe(false);
      expect(existsSync(join(destination, "zcode-tool-resource.json")), label).toBe(false);
    }
  });

  it("展开大小超过清单上限时拒收", async () => {
    const { outcome } = await unpack(normal, { manifest: sizeLimit(10) });
    expect(outcome.resolved).toBe(false);
    expect(outcome.resolved ? "" : outcome.message).toMatch(/展开大小超限/);
  });

  it("不是合法压缩包的文件报错，不留下半个安装", async () => {
    const directory = await mkdtemp(join(root, "case-"));
    const file = join(directory, "archive.tgz");
    const destination = join(directory, "out");
    await writeFile(file, Buffer.from("invalid gzip content"));
    await mkdir(destination);
    await expect(extractPreinstalledArchive(file, destination, manifest, new AbortController().signal)).rejects.toThrow();
    expect(readdirSyncNames(destination)).toEqual([]);
  });

  // 通告 GHSA-5qxq-cgm8-6j7r、GHSA-343g-5v7x-x325、GHSA-7c32-79xj-j3jp 的触发形态：
  // 很深但不出目录的链接目标。tar 7.5.x 在这类输入上内存耗尽、进程直接崩溃且无法捕获；
  // tar 8 按深度上限拒收。修复后两种结局都算通过：拒收，或在文件系统允许的深度内正常解出。
  it("链接目标极深的归档很快落定，不会把进程拖垮", async () => {
    const depth = 20000;
    const link = `${"a/".repeat(depth)}x`;
    const { outcome, destination } = await unpack([
      ...normal,
      { name: "bin/deep", type: "2", link, mode: 0o777 },
    ]);
    expect(existsSync(join(destination, "bin/deep"))).toBe(false);
    if (outcome.resolved) return;
    expect(outcome.message).toMatch(/linkpath excessively deep|ENAMETOOLONG/);
  });

  it("信号已中止时既不读也不解，以中止错误结束", async () => {
    const controller = new AbortController();
    controller.abort();
    const { outcome, destination } = await unpack(normal, { signal: controller.signal });
    expect(outcome.resolved).toBe(false);
    expect(outcome.resolved ? "" : outcome.name).toBe("AbortError");
    expect(readdirSyncNames(destination)).toEqual([]);
  });

  it("解包途中被中止后不再有任何写入，以中止错误结束", async () => {
    const many: Entry[] = [
      { name: "bin/", type: "5", mode: 0o755 },
      ...Array.from({ length: 4000 }, (_, index) => ({
        name: `bin/f${String(index).padStart(5, "0")}`,
        body: "x".repeat(4096),
      })),
    ];
    const controller = new AbortController();
    const directory = await mkdtemp(join(root, "case-"));
    const file = join(directory, "archive.tgz");
    const destination = join(directory, "out");
    await writeFile(file, archive(many));
    await mkdir(destination);
    // 第一个文件落地即中止：此时解包已经在写。
    const watcher = setInterval(() => {
      if (readdirSyncNames(join(destination, "bin")).length > 0) controller.abort();
    }, 1);
    const outcome = await extractPreinstalledArchive(
      file,
      destination,
      sizeLimit(64 << 20),
      controller.signal,
    ).then(
      () => ({ resolved: true as const, name: "" }),
      (error: unknown) => ({ resolved: false as const, name: error instanceof Error ? error.name : "" }),
    );
    clearInterval(watcher);
    expect(outcome.resolved).toBe(false);
    expect(outcome.name).toBe("AbortError");
    await new Promise((resolve) => setTimeout(resolve, 500));
    const settled = readdirSyncNames(join(destination, "bin")).length;
    expect(settled).toBeGreaterThan(0);
    expect(settled).toBeLessThan(4000);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(readdirSyncNames(join(destination, "bin")).length).toBe(settled);
  }, 30_000);

  it("调用方自定义的中止原因保留在错误的 cause 里", async () => {
    const controller = new AbortController();
    controller.abort(new Error("用户取消安装"));
    const { outcome } = await unpack(normal, { signal: controller.signal });
    expect(outcome.resolved).toBe(false);
    expect(outcome.resolved ? "" : outcome.name).toBe("AbortError");
    expect(outcome.resolved || !(outcome.cause instanceof Error) ? "" : outcome.cause.message).toBe(
      "用户取消安装",
    );
  });
});

/** 目录还不存在时按空目录计：解包开始前与拒收后都是这个状态。 */
function readdirSyncNames(directory: string): string[] {
  try {
    return readdirSync(directory);
  } catch {
    return [];
  }
}
