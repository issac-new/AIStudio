// 全量测试门超时余量绊线（2026-12-23 v1.0.36 发版轮，规格
// docs/superpowers/specs/2026-12-23-release-gate-test-timeout-headroom.md）。
// 背景：套件从 8726 例长到 12921 例，--no-file-parallelism 墙钟从约 11 分钟涨到 17～22 分钟，
// 20 分钟超时把全绿的测试跑杀成 executor-error。v1.0.15 那次只抬了数字、没有绊线，六周后复发。
// 判据：最近一份 junit 的用例总时长超过门超时的一半即红——用例总时长约占墙钟六成，过半即贴线。
// junit 是本机运行态（不入库）：缺席、不完整、超过 48 小时都跳过并写明，不猜数。
// 报告在本轮运行收尾时才写，开头会被截空（2026-12-23 准出链实录：绊线读到被截空的报告，
// 把自己判成「缺 time 属性」的失败）——所以只认尾部带收尾标记的完整报告，且修改时间早于本进程启动。
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const GATE = resolve(root, '.qgate/gates/engineering.basic-check.yaml')
const JUNIT = resolve(root, '.qgate/junit-report.xml')
const MAX_AGE_MS = 48 * 3600 * 1000
const RUN_STARTED_AT = Date.now() - process.uptime() * 1000

function gateTimeoutMs(): number | null {
  const m = /^\s*timeoutMs:\s*(\d+)\s*$/m.exec(readFileSync(GATE, 'utf8'))
  return m ? Number(m[1]) : null
}

/** 报告可用性：缺席／不完整（没有收尾标记）／本轮新写／可用。 */
function junitState(): 'missing' | 'incomplete' | 'fresh-write' | 'ok' {
  if (!existsSync(JUNIT)) return 'missing'
  const st = statSync(JUNIT)
  if (st.mtimeMs >= RUN_STARTED_AT) return 'fresh-write'
  const fd = openSync(JUNIT, 'r')
  try {
    const tail = Buffer.alloc(256)
    const n = readSync(fd, tail, 0, tail.length, Math.max(0, st.size - tail.length))
    return tail.subarray(0, n).toString('utf8').includes('</testsuites>') ? 'ok' : 'incomplete'
  } finally {
    closeSync(fd)
  }
}

/** junit 根节点的 time 属性（秒）：只读文件头，报告有几兆。 */
function junitTotalSeconds(): number | null {
  const fd = openSync(JUNIT, 'r')
  try {
    const head = Buffer.alloc(4000)
    const n = readSync(fd, head, 0, head.length, 0)
    const m = /<testsuites\b[^>]*\btime="([\d.]+)"/.exec(head.subarray(0, n).toString('utf8'))
    return m ? Number(m[1]) : null
  } finally {
    closeSync(fd)
  }
}

describe('全量测试门超时余量绊线', () => {
  it('门定义里的超时不低于 20 分钟（v1.0.15 校准下限）', () => {
    const timeout = gateTimeoutMs()
    expect(timeout, 'engineering.basic-check.yaml 缺 timeoutMs').not.toBeNull()
    expect(timeout!).toBeGreaterThanOrEqual(20 * 60 * 1000)
  })

  it('最近一份 junit 的用例总时长不超过门超时的一半', () => {
    const state = junitState()
    if (state !== 'ok') {
      const why = { missing: '无 junit 报告（本机没跑过全量测试门）', incomplete: '报告不完整（没有收尾标记，可能上轮被中断）', 'fresh-write': '报告是本轮运行新写的，读数留给下一次' }[state]
      console.warn(`[timeout-headroom] ${why}，跳过`)
      return
    }
    const ageMs = Date.now() - statSync(JUNIT).mtimeMs
    if (ageMs > MAX_AGE_MS) {
      console.warn(`[timeout-headroom] junit 已 ${Math.round(ageMs / 3600000)} 小时，跳过`)
      return
    }
    const seconds = junitTotalSeconds()
    expect(seconds, '完整的 junit 根节点缺 time 属性').not.toBeNull()
    const timeout = gateTimeoutMs()!
    expect(
      seconds! * 1000,
      `用例总时长 ${seconds}s 已超过门超时 ${timeout / 60000} 分钟的一半——按双倍裕量校准 timeoutMs（规格 2026-12-23-release-gate-test-timeout-headroom）`,
    ).toBeLessThanOrEqual(timeout / 2)
  })
})
