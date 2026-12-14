import { promises as fs } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, posix } from "node:path";
import { list, extract } from "tar";
import type { PreinstalledToolManifest } from "@zcode/shared/preinstalled-tools";

function inside(root: string, target: string): boolean {
  const remainder = relative(root, target);
  return (
    remainder !== ".." &&
    !remainder.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) &&
    !isAbsolute(remainder)
  );
}

/**
 * 中止时抛出的错误：名称与 stream.pipeline 的 signal 一致（AbortError），信号自带的 reason 放在 cause。
 * 不直接抛 signal.reason：缺省 reason 是 DOMException，它的 code 只有取值器，tar 8 把文件系统
 * 错误归入条目错误时要往上写 code，会因此抛出 TypeError，盖掉中止本身。
 */
function abortError(signal: AbortSignal): Error {
  const error = new Error("The operation was aborted", { cause: signal.reason });
  error.name = "AbortError";
  return error;
}

/**
 * tar 8 的命令没有中止选项（tar 7 是流，可以交给 stream.pipeline 的 signal）。取消安装后
 * 不得再落任何文件，所以每个文件系统操作前先看中止信号：已触发就抛出中止错误，命令随即
 * 以该错误结束。overlay[019]：随 tar 7→8 升级引入。
 */
function abortableFs(signal: AbortSignal) {
  return new Proxy(fs, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        if (signal.aborted) throw abortError(signal);
        return value.apply(target, args);
      };
    },
  });
}

/** 解压前先检查所有条目；默认安全解包器另外拒绝经过符号链接写入。 */
export async function extractPreinstalledArchive(
  archive: string,
  destination: string,
  manifest: PreinstalledToolManifest,
  signal: AbortSignal,
): Promise<void> {
  let invalid: Error | undefined;
  let expandedBytes = 0;
  const options = { file: archive, strict: true, fs: abortableFs(signal) };
  await list({
    ...options,
    onEntry(entry) {
      const name = entry.path.replace(/\/$/, "");
      const safePath =
        name !== "" &&
        !/[\\:]/.test(name) &&
        !name.includes("\0") &&
        !name.startsWith("/") &&
        name.split("/").every((part) => part !== ".." && part !== "." && part !== "");
      const allowed = ["File", "OldFile", "Directory", "SymbolicLink", "Link"].includes(
        entry.type,
      );
      const linkpath = entry.linkpath ?? "";
      const link =
        entry.type === "SymbolicLink"
          ? posix.join(posix.dirname(name), linkpath)
          : posix.normalize(linkpath);
      const safeLink =
        !["SymbolicLink", "Link"].includes(entry.type) ||
        (linkpath !== "" &&
          !/[\\:]/.test(linkpath) &&
          !linkpath.includes("\0") &&
          !linkpath.startsWith("/") &&
          link !== ".." &&
          !link.startsWith("../"));
      expandedBytes += entry.size;
      if (!safePath || !allowed || !safeLink || expandedBytes > manifest.installedSizeBytes)
        invalid ??= new Error("归档条目越界、类型不支持或展开大小超限");
    },
  });
  if (invalid) throw invalid;
  await extract({
    ...options,
    cwd: destination,
    preservePaths: false,
    preserveOwner: false,
    chmod: true,
  });
}

export async function validatePreinstalledFiles(
  directory: string,
  manifest: Pick<PreinstalledToolManifest, "requiredFiles">,
): Promise<void> {
  const root = await realpath(directory);
  for (const file of manifest.requiredFiles) {
    const target = await realpath(join(root, file));
    if (!inside(root, target) || !(await stat(target)).isFile())
      throw new Error(`必需文件不可用: ${file}`);
  }
}
