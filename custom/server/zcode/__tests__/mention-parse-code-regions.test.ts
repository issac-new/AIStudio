// 守门：@mention 解析跳过代码块、行内代码与链接地址（2026-12-27 吸收 L063）。
// 坏样本：用户贴一段含 @zcode 的示例代码，此前被当成真派单（起一次引擎运行）。
import { describe, it, expect } from 'vitest'
import { maskNonMentionRegions, parseMentions } from '../mention-dispatch'

const ZCODE = { raw: '@zcode', target: 'zcode', kind: 'agent' } as const

describe('@mention 解析：代码与链接里的 @ 不触发', () => {
  it('围栏代码块里的 mention 不触发，块外的照常', () => {
    const text = [
      '先看示例：',
      '```ts',
      '// 让 @zcode 跑测试',
      'const s = "@squad/core"',
      '```',
      '然后 @zcode 你来',
    ].join('\n')
    expect(parseMentions(text)).toEqual([ZCODE])
  })

  it('波浪号围栏、更长的反引号围栏与带信息串的围栏同样遮掉', () => {
    expect(parseMentions('~~~\n@zcode\n~~~\n')).toEqual([])
    expect(parseMentions('````md\n```\n@zcode\n```\n````\n')).toEqual([])
    expect(parseMentions('```python title="x.py"\n@zcode\n```\n')).toEqual([])
  })

  it('未闭合的围栏遮到文末', () => {
    expect(parseMentions('```\n@zcode')).toEqual([])
  })

  it('行内代码里的 mention 不触发；未闭合的反引号是字面量，不遮后面的 mention', () => {
    expect(parseMentions('运行 `@zcode --dry-run` 之后')).toEqual([])
    expect(parseMentions('一个反引号 ` 然后 @zcode')).toEqual([ZCODE])
    expect(parseMentions('跨行代码 `a\n@zcode\nb` 结束')).toEqual([])
  })

  it('链接地址、图片地址与自动链接里的 @ 不触发；链接文字里的照常', () => {
    expect(parseMentions('见 [文档](@zcode) 和 ![图](https://x.test/@zcode/a.png) 与 <https://x.test/@zcode>')).toEqual([])
    expect(parseMentions('[@zcode](https://x.test) 来看')).toEqual([ZCODE])
    expect(parseMentions('[ref]: https://x.test/@zcode\n看 @zcode')).toEqual([ZCODE])
  })

  it('缩进代码块（空行之后缩进四空格或一个制表符）里的 mention 不触发', () => {
    expect(parseMentions('步骤：\n\n    @zcode 执行\n\n结束 @zcode')).toEqual([ZCODE])
    expect(parseMentions('步骤：\n\n\t@zcode 执行')).toEqual([])
    // 段落内换行后的缩进不是代码块
    expect(parseMentions('第一行\n    @zcode 第二行')).toEqual([ZCODE])
  })

  it('引用块里的 mention 保持可触发（与 Multica 一致）', () => {
    expect(parseMentions('> @zcode 看这里')).toEqual([ZCODE])
  })

  it('URL 与文件路径里的 @ 不当 mention', () => {
    expect(parseMentions('见 https://github.com/@zcode')).toEqual([])
    // 不是网址的路径同样不算：斜杠紧挨着 @
    expect(parseMentions('见 ~/lab/@zcode/config.ts 与 /usr/@zcode/bin 两处')).toEqual([])
  })

  it('真实坏样本：一段含多个 mention 的示例代码不产生任何派单目标', () => {
    const pasted = [
      '部署说明：',
      '```bash',
      '# @zcode 负责构建，@squad/release 负责发布',
      'echo "@zcode done"',
      '```',
      '文档：https://intranet/@squad/release/runbook',
    ].join('\n')
    expect(parseMentions(pasted)).toEqual([])
  })

  it('引用式链接定义只认行首且后面只有地址的行；行中的「错误 [X]: @name」不是定义', () => {
    // 是定义：地址里的 @ 不触发，下一行的照常。地址用相对路径——不是网址也不是自动链接，
    // 只有「引用式定义」这条规则能遮掉它，别的规则替不了
    expect(parseMentions('[ref]: ./@zcode/README.md\n见 @zcode')).toEqual([ZCODE])
    expect(parseMentions('   [ref]: /docs/@zcode/guide "标题"')).toEqual([])
    expect(parseMentions('[ref]: https://x.test/@zcode "标题"\n@zcode')).toEqual([ZCODE])
    // 不是定义——标签不在行首：即使冒号后面只有一个地址也不遮
    expect(parseMentions('责任人 [owner]: @zcode')).toEqual([ZCODE])
    expect(parseMentions('错误 [EACCES]: @zcode 权限不足，请修复')).toEqual([ZCODE])
    expect(parseMentions('任务 [A-1]: @zcode 处理')).toEqual([ZCODE])
    expect(parseMentions('- 字典 key [name]: @zcode 补全')).toEqual([ZCODE])
    // 不是定义——冒号后面除了地址还有正文
    expect(parseMentions('[需求]: @zcode 实现登录页')).toEqual([ZCODE])
  })

  it('列表项里的续行与子项不是缩进代码块；列表项里再缩进四格的才是', () => {
    expect(parseMentions('1. 第一步\n\n    @zcode 做第二步')).toEqual([ZCODE])
    expect(parseMentions('- 父项\n\n  - @zcode 子项')).toEqual([ZCODE])
    expect(parseMentions('-   父项\n\n      @zcode 续行')).toEqual([ZCODE])
    expect(parseMentions('- 父项\n\n        @zcode 真代码块')).toEqual([])
    // 空行之后回到顶格的新段落把列表结束：再空行后缩进四格回到普通代码块，里面的 @ 不触发
    expect(parseMentions('- 项\n\n结束\n\n    @zcode x')).toEqual([])
  })

  it('两个落单的反引号不跨空段配对，中间的 mention 照常触发', () => {
    expect(parseMentions('用 `code\n\n再 @zcode 派单` 收尾')).toEqual([ZCODE])
    // 没隔空段时仍按行内代码处理
    expect(parseMentions('用 `code\n再 @zcode 派单` 收尾')).toEqual([])
  })

  it('裸网址的查询串与网页链接属性里的 @ 不触发', () => {
    expect(parseMentions('见 https://example.com/?to=@zcode 详解')).toEqual([])
    expect(parseMentions('<a href="https://x.test/?u=@zcode">打开</a> 然后 @zcode')).toEqual([ZCODE])
  })

  it('引用块里的围栏代码同样遮掉；引用块里的普通文字仍可触发', () => {
    expect(parseMentions('> ```js\n> @zcode.run()\n> ```\n> @zcode 看看')).toEqual([ZCODE])
    // 引用块内没闭合的围栏遮到文末：比通用标记规范保守（规范里引用块在空行处结束），
    // 宁可少触发一次，不可把代码当成派单
    expect(parseMentions('> ```js\n> @zcode.run()\n\n@zcode')).toEqual([])
  })

  it('遮蔽输出与输入等长且换行位置不变', () => {
    const text = '```md\n@zcode\n```\n`@a` x [b](@c)\n'
    const masked = maskNonMentionRegions(text)
    expect(masked.length).toBe(text.length)
    expect(masked.split('\n').map((l) => l.length)).toEqual(text.split('\n').map((l) => l.length))
  })
})
