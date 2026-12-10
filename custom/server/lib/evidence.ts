// P174 证据三态判据（2026-12-11 复盘批收口，吸收总账 P174：HelixHarness cd81cf9b+4e25eb37）。
// 三态分列：not_collected（未采集：源缺席/不可读）≠ measured_zero（实测零：采集执行了、结果为 0）
// ≠ collected（有数据）。「未知」不设专门态——采集层不猜测，未知一律按 not_collected 如实呈现。
// reason_code 只收机器码白名单（各面自持闭集并配守卫函数），人话双写 notes；不可用 WARN 放行不伪造结果。
export type EvidenceStatus = 'collected' | 'not_collected' | 'measured_zero'
