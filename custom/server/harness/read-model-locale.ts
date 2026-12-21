// custom/server/harness/read-model-locale.ts
// 治理读模型的文案语言（2026-12-19 L054 后续批，规格 2026-12-19-harness-readmodels-locale.md）。
// 只有中文与英文两种；读模型自己写的文案按它取，数据自带的文字（策略规则名、身份名、责任人等）
// 不翻译，按录入时的语言显示。语言由路由的查询参数显式传：界面语言是用户在应用里选的、
// 存在浏览器本地存储，与请求头 Accept-Language 不一定一致，显式参数才和界面显示对得上。

export type ReadModelLocale = 'zh' | 'en'

/** 路由入参取语言：只认 zh 与 en；缺省、拼写错、别的语言一律按中文。 */
export function readModelLocaleOf(raw: unknown): ReadModelLocale {
  return raw === 'en' ? 'en' : 'zh'
}

/** 英文按数量变形：1 取单数形态，其余取复数形态。名词、be 动词都用它，两个读模型的英文表共用这一处。 */
export function enForm(n: number, singular: string, plural: string): string {
  return n === 1 ? singular : plural
}

/** 英文名词带数量：1 用单数，其余用复数（1 entry、2 entries）。 */
export function enCount(n: number, singular: string, plural: string): string {
  return `${n} ${enForm(n, singular, plural)}`
}
