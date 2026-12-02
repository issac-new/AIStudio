// 正本补丁渲染（Task 6）：把结构化 CanonicalPatch 渲染成 unified 风格文本，供人工审查
// 与未来回灌。纯字符串拼接，不引第三方依赖；补丁只是审查输入，本模块不写任何文件。
import type { CanonicalPatch } from './types'

export function renderCanonicalPatch(patch: CanonicalPatch): string {
  return [
    `--- a/${patch.canonicalPath}`,
    `+++ b/${patch.canonicalPath}`,
    `@@ 追加位置：文件末尾（operation=${patch.operation}，版本=${patch.version}，marker=${patch.marker}，baseDigest=${patch.baseDigest ?? 'null'}）@@`,
    patch.block,
    '',
  ].join('\n')
}
