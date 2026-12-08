// zcode 补丁新增文件清单解析（ensure-injected 漂移自愈用）。
//
// 背景：zcode 树被 reset/re-pull 后补丁会丢；旧自愈只在 `git status` 干净时重放。
// 树脏（部分补丁已打）但某个新增文件被外部删除时，旧逻辑完全不检查，测试
// import 直接红（2026-10-19 CUA node-backend.js 实录）。本模块只做纯解析：
// 从 unified diff 里取出「新增文件」路径，交给 ensure-injected 逐个核对。
//
// 文件头解析单一事实源（2026-12-08 批二）：diff --git 头有两种写法——标准
// `a/old b/new` 与去前缀的 `old new`（patches/series 在册 513 枚补丁共 985 段，
// 其中 34 段是后者）。本模块的 diffGitSections 两种都认；注入日志
// （platform/inject/journal.mjs）引用它，不再各写一份正则漂移。

/** 解析补丁的 diff --git 文件头段。两种写法都认：`a/old b/new` 与 `old new`。
 *  返回 [{from, to, block}]（保持声明顺序）；block=该头到下一头之间的文本段
 *  （新增/删除判定用）。认不出的头跳过。 */
export function diffGitSections(patchText) {
  const out = []
  const blocks = String(patchText).split(/^diff --git /m).slice(1)
  for (const block of blocks) {
    const header = block.split('\n')[0] ?? ''
    const m = /^a\/(.+?) b\/(.+)$/.exec(header) ?? /^(\S+) (\S+)$/.exec(header)
    if (!m) continue
    out.push({ from: m[1], to: m[2], block })
  }
  return out
}

/** 从单个 patch 文本解析新增文件相对路径（去重，保持声明顺序）。 */
export function addedFilesFromPatch(patchText) {
  const out = []
  const seen = new Set()
  for (const { to, block } of diffGitSections(patchText)) {
    const isNew = /^new file mode /m.test(block) || /^--- \/dev\/null$/m.test(block)
    if (!isNew || seen.has(to)) continue
    seen.add(to)
    out.push(to)
  }
  return out
}

/**
 * 从单个 patch 文本解析「已跟踪文件」相对路径（前置镜像已存在的文件：修改、删除、
 * 重命名的源；去重，保持声明顺序）。与 addedFilesFromPatch 互为补集——新增文件不计。
 * 消费方：noop 哨兵（lane-touch.mjs）按这些路径核对补丁的已跟踪改动是否还在位。
 */
export function trackedFilesFromPatch(patchText) {
  const out = []
  const seen = new Set()
  for (const { from, block } of diffGitSections(patchText)) {
    const isNew = /^new file mode /m.test(block) || /^--- \/dev\/null$/m.test(block)
    if (isNew || seen.has(from)) continue
    seen.add(from)
    out.push(from)
  }
  return out
}

/** 声明的文件里哪些在工作树缺席。 */
export function missingFiles(declared, exists) {
  return declared.filter((rel) => !exists(rel))
}
