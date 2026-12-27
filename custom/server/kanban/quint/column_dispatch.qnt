// L064 A1：同 provider 两步列编排派发的窗口幂等协议模型。
// 对应 runtime/roster/columns.yaml 的 review 列：qa 与 approve 的 provider 均为 zcode。
// 状态口径：
// - windowDone / totalDispatched：当前协议实际派发成功的步骤集合与累计派发步数（回放器比对字段）；
// - specDone / specTotal：规格参考值（窗口内尚未完成的声明步骤在进列时必须全部完成）。
// 注意：quint run 是随机模拟抽样（tested），不是 TLC 穷举证明。
module column_dispatch {
  pure val STEP_LIST = ["qa", "approve"]
  pure val ALL_STEPS = Set("qa", "approve")
  pure val PROVIDER = "zcode"

  // 步骤去重键：步骤级幂等取步骤 id（临时 BUGGY 副本改为 PROVIDER，复现按 provider 合并吞步）
  pure def dedupKey(stepId) = stepId

  pure def applyOne(acc, s) =
    if (acc.seen.contains(dedupKey(s)))
      acc
    else
      { done: acc.done.union(Set(s)), seen: acc.seen.union(Set(dedupKey(s))), total: acc.total + 1 }

  pure def afterEnter(w, t) =
    foldl(STEP_LIST, { done: w, seen: w.map(s => dedupKey(s)), total: t }, (a, s) => applyOne(a, s))

  var windowDone: Set[str]
  var totalDispatched: int
  var specDone: Set[str]
  var specTotal: int
  var call: str
  var arg: str

  action init = all {
    windowDone' = Set(),
    totalDispatched' = 0,
    specDone' = Set(),
    specTotal' = 0,
    call' = "init",
    arg' = "none"
  }

  action enterColumn = all {
    windowDone' = afterEnter(windowDone, totalDispatched).done,
    totalDispatched' = afterEnter(windowDone, totalDispatched).total,
    specDone' = specDone.union(ALL_STEPS),
    specTotal' = specTotal + ALL_STEPS.exclude(specDone).size(),
    call' = "enterColumn",
    arg' = "review"
  }

  action expireWindow = all {
    windowDone' = Set(),
    totalDispatched' = totalDispatched,
    specDone' = Set(),
    specTotal' = specTotal,
    call' = "expireWindow",
    arg' = "none"
  }

  action step = any { enterColumn, expireWindow }

  // 规格不变量：任何可达状态下，实际完成集合与累计派发数必须与规格参考值完全一致
  val SpecNoSwallowed = windowDone == specDone and totalDispatched == specTotal
}
