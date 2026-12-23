// overlay/scripts/__tests__/zcode-engine-ensure.test.ts
// 守门：zcode 引擎依赖就绪判据以锁文件为准（2026-11-24 全面复盘批·Ycode 依赖安全刷新）。
// 背景：ensure 此前只看 node_modules 目录在不在。锁文件变了（zcode-patch 013 把带安全通告的
// 依赖钉到修补版本）已有安装不会跟进，引擎继续带着旧依赖跑——安全修复只对新装生效。
// 这里用假的 pnpm 与临时目录跑真实脚本，锁六件事：①缺目录必装且写指纹；②指纹一致不重装；
// ③锁文件变化重装并更新指纹；④旧安装（有目录无指纹）补装一次后不再重复；⑤补装失败时
// 有目录则带着现有依赖继续、指纹不写以便下次重试；⑥缺目录且装失败必须退出非零。
// 2026-12-08 起脚本在构建与部署之前先判「树是否已注入」（规格 2026-12-08-main-reds-and-stamp-guard）：
// 夹具据此在临时目录里写一份「zcode 通道逐项已应用」的注入清单，既有用例在已注入形态上照常跑；
// 文件末尾另有两组用例守这道拒绝本身。
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { buildOverlayPlan } from '../inject.mjs'
import { applyPlanToManifest, emptyManifest, writeManifestAtomic } from '../platform/inject/manifest.mjs'

const SCRIPT = resolve(__dirname, '../zcode-engine.mjs')
const STAMP = join('node_modules', '.aistudio-lock-sha256')
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

type Manifest = ReturnType<typeof emptyManifest> & { status: string }

// 夹具的「已注入」形态：zcode 通道逐项 applied，其余通道记为缺树跳过（夹具只有 zcode 一棵树）。
// 清单不记上游根与基线树对象（都是 null），对账时这两项不参与比对。
function injectedManifest(mutate?: (m: Manifest) => Manifest): Manifest {
  let m = emptyManifest() as Manifest
  for (const item of buildOverlayPlan()) {
    m = applyPlanToManifest(m, item, item.channel === 'zcode' ? { status: 'applied' } : { status: 'skipped', reason: 'absent-tree' }) as Manifest
  }
  return mutate ? mutate(m) : m
}

function fixture(withNodeModules: boolean, { injected = true } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'zcode-engine-ensure-'))
  const manifest = join(tmp, '.overlay-injected.json')
  const upstream = join(tmp, 'upstream')
  const root = join(upstream, 'zcode')
  const bin = join(tmp, 'bin')
  const log = join(tmp, 'pnpm-calls.log')
  // 「已注入」形态：清单落在 OVERLAY_STATE_OUT 指向的临时目录；夹具树不在 git 仓里，哨兵无从取证，
  // 按注入侧既定口径放行，所以这里考的是清单与计划的对账。
  if (injected) writeManifestAtomic(manifest, injectedManifest())
  // 真 pnpm 重装时会把缺的包装回来（补丁只打一遍）；假 pnpm 照此办理：FAKE_PNPM_RESTORE 指向「一遍态」
  // 的包目录，装的时候缺哪个补哪个。不设就是只建 node_modules 根（2026-12-23 起「包不在」算问题，
  // 依赖这一行为的用例要显式给模板，否则测到的是拒绝）。
  let restore = ''
  mkdirSync(join(root, 'packages/server/dist'), { recursive: true })
  // CLI 产物占位：让 install-cli 跳过构建，只验证依赖判据这一段
  mkdirSync(join(root, 'apps/zcode-cli/packages/cli/dist'), { recursive: true })
  mkdirSync(bin, { recursive: true })
  if (withNodeModules) mkdirSync(join(root, 'node_modules'))
  writeFileSync(join(root, 'packages/server/dist/entry-http.js'), '')
  writeFileSync(join(root, 'apps/zcode-cli/packages/cli/dist/zcode.cjs'), '')
  // 产物旁的构建戳记初值 placeholder：等于「没有可用戳记」，首次 ensure 会重建一次并按当前
  // 指纹与产物内容重写（指纹=基线树对象+zcode 补丁序列；夹具的 zcode 根在仓外→树对象 null，
  // 补丁序列经 AISTUDIO_ZCODE_PATCHES_FOR_TESTS 指向真实仓，与脚本同口径，由脚本自算）。
  // 之后指纹一致就不再重建，各用例数的是依赖安装次数，不受这一笔影响。
  writeFileSync(join(root, 'packages/server/dist/.aistudio-stamp'), 'placeholder\n')
  writeFileSync(join(root, 'apps/zcode-cli/packages/cli/dist/.aistudio-stamp'), 'placeholder\n')
  writeFileSync(join(root, 'pnpm-lock.yaml'), 'lockfile: v1\n')
  writeFileSync(log, '')
  const fakePnpm = join(bin, 'pnpm')
  // 假 pnpm：记录调用，安装成功时像真 pnpm 一样建出 node_modules（指纹文件写在里面）；
  // 构建调用不记日志（install-cli 的安装次数只数安装），但像真构建一样把产物写出来——
  // 产物内容进戳记之后，「重建」必须有可观察的结果。服务端入口引用分块 chunk-AAAA，
  // 后者再引用下级分块 chunk-BBBB，用来验证两级分块都在产物集合里。
  writeFileSync(fakePnpm, '#!/bin/sh\ncase "$*" in *"run build"*) printf \'import("./chunk-AAAA.js");\\n\' > packages/server/dist/entry-http.js; printf \'import("./chunk-BBBB.js");\\n\' > packages/server/dist/chunk-AAAA.js; printf \'export {};\\n\' > packages/server/dist/chunk-BBBB.js ;; *"--filter @zcode/cli build"*) printf \'built-cli\\n\' > apps/zcode-cli/packages/cli/dist/zcode.cjs ;; *) echo "${ELECTRON_SKIP_BINARY_DOWNLOAD}|$*" >> "$FAKE_PNPM_LOG" ;; esac\n[ -n "${FAKE_PNPM_FAIL:-}" ] && exit 7\ncase "$*" in install*) mkdir -p node_modules; if [ -n "${FAKE_PNPM_RESTORE:-}" ]; then for d in "$FAKE_PNPM_RESTORE"/*; do [ -d "$d" ] || continue; [ -d "node_modules/$(basename "$d")" ] || cp -R "$d" node_modules/; done; fi ;; esac\nexit 0\n')
  chmodSync(fakePnpm, 0o755)
  const env = (fail = false) => ({
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    OVERLAY_UPSTREAM_ROOT: upstream,
    OVERLAY_STATE_OUT: tmp,
    AISTUDIO_ZCODE_PATCHES_FOR_TESTS: resolve(__dirname, '../../zcode-patches'),
    // install-cli 会把 CLI 产物装到 $HOME/.hermes/ycode——测试里必须指向临时目录
    HOME: tmp,
    FAKE_PNPM_LOG: log,
    FAKE_PNPM_FAIL: fail ? '1' : '',
    FAKE_PNPM_RESTORE: restore,
  })
  return {
    tmp, root, log, manifest,
    run: (mode = 'ensure', fail = false) => spawnSync(process.execPath, [SCRIPT, mode], { env: env(fail), encoding: 'utf8' }),
    calls: () => readFileSync(log, 'utf8').split('\n').filter(Boolean),
    stamp: () => (existsSync(join(root, STAMP)) ? readFileSync(join(root, STAMP), 'utf8').trim() : null),
    setLock: (text: string) => writeFileSync(join(root, 'pnpm-lock.yaml'), text),
    // 假 pnpm 重装时从哪个目录把缺的包补回来（见 writeDepPatchFixture 的 restore）
    restoreFrom: (dir: string) => { restore = dir },
    // 撤掉「已注入」的凭据：对应 npm run clean 之后清单被删的树
    uninject: () => rmSync(manifest, { force: true }),
    dispose: () => rmSync(tmp, { recursive: true, force: true }),
  }
}

describe.skipIf(process.platform === 'win32')('zcode-engine ensure：依赖就绪以锁文件为准', () => {
  it('node_modules 缺失：装依赖、带跳过 electron 二进制的环境变量、写指纹', () => {
    const f = fixture(false)
    try {
      const r = f.run()
      expect(r.status).toBe(0)
      expect(f.calls()).toEqual(['1|install --frozen-lockfile --prefer-offline'])
      expect(f.stamp()).toBe(digest('lockfile: v1\n'))
    } finally { f.dispose() }
  })

  it('指纹与锁文件一致：不重复安装', () => {
    const f = fixture(false)
    try {
      expect(f.run().status).toBe(0)
      expect(f.run().status).toBe(0)
      expect(f.calls()).toHaveLength(1)
    } finally { f.dispose() }
  })

  it('锁文件变化（依赖安全刷新的典型路径）：重装并把指纹更新到新锁文件', () => {
    const f = fixture(false)
    try {
      const first = f.run()
      expect(first.stdout).not.toContain('重启后才会用上新依赖')
      f.setLock('lockfile: v1\n# 013 把带通告的依赖钉到修补版本\n')
      const r = f.run()
      expect(r.status).toBe(0)
      expect(r.stdout).toContain('正在运行的引擎要重启后才会用上新依赖')
      expect(f.calls()).toHaveLength(2) // 依赖判据两轮安装；产物重建调用不记日志（假 pnpm 旁路）
      expect(f.stamp()).toBe(digest('lockfile: v1\n# 013 把带通告的依赖钉到修补版本\n'))
      expect(f.run().status).toBe(0)
      expect(f.calls()).toHaveLength(2)
    } finally { f.dispose() }
  })

  it('旧安装（有 node_modules、无指纹）：补装一次，之后不再重复', () => {
    const f = fixture(true)
    try {
      const r = f.run()
      expect(r.status).toBe(0)
      expect(f.calls()).toHaveLength(1)
      expect(r.stdout).toContain('依赖就绪指纹缺失')
      expect(f.run().status).toBe(0)
      expect(f.calls()).toHaveLength(1)
    } finally { f.dispose() }
  })

  it('锁文件变化而补装失败（离线）：带着现有依赖继续、退出码 0、指纹不更新，下次重试', () => {
    const f = fixture(false)
    try {
      f.run()
      f.setLock('lockfile: v1\n# changed\n')
      const r = f.run('ensure', true)
      expect(r.status).toBe(0)
      expect(r.stdout).toContain('继续使用现有依赖')
      expect(f.stamp()).toBe(digest('lockfile: v1\n'))
      expect(f.run().status).toBe(0)
      expect(f.calls()).toHaveLength(3)
      expect(f.stamp()).toBe(digest('lockfile: v1\n# changed\n'))
    } finally { f.dispose() }
  })

  it('node_modules 缺失且安装失败：退出码非零（与旧行为一致，不得假装就绪）', () => {
    const f = fixture(false)
    try {
      const r = f.run('ensure', true)
      expect(r.status).not.toBe(0)
      expect(f.stamp()).toBeNull()
    } finally { f.dispose() }
  })

  it('锁文件不存在：退回只看目录，安装不带冻结模式', () => {
    const f = fixture(true)
    try {
      rmSync(join(f.root, 'pnpm-lock.yaml'))
      expect(f.calls()).toHaveLength(0)
      expect(f.run().status).toBe(0)
      expect(f.calls()).toHaveLength(0)
      rmSync(join(f.root, 'node_modules'), { recursive: true, force: true })
      expect(f.run().status).toBe(0)
      expect(f.calls()).toEqual(['1|install'])
    } finally { f.dispose() }
  })

  it('install-cli 走同一判据：指纹一致不重装，锁文件变化则重装', () => {
    const f = fixture(false)
    try {
      f.run()
      const r1 = f.run('install-cli')
      expect(r1.status).toBe(0)
      const installs = () => f.calls().filter((line) => line.includes('|install ')).length
      expect(installs()).toBe(1)
      // CLI 装进的是临时 HOME，真实用户目录不被测试触碰
      expect(existsSync(join(f.tmp, '.hermes/ycode/zcode.cjs'))).toBe(true)
      f.setLock('lockfile: v1\n# changed\n')
      expect(f.run('install-cli').status).toBe(0)
      expect(installs()).toBe(2)
    } finally { f.dispose() }
  })
})

// ── 产物内容进戳记（2026-12-08，规格 2026-12-08-decisions-execution-zcode-release）──
// 戳记此前只记输入指纹。Ycode 类型检查面（tsc -b … packages/server）往同一 dist 吐与源码
// 同名的转译件，把打包出来的 entry-http.js 盖成薄转译；基线与补丁都没动，旧判定仍是
// 「就绪」，zcode:serve 拉起即模块找不到。守门三件事：①入口被盖→认得出并重建；②只有
// 分块被换→同样重建；③install-cli 对分叉 CLI 产物走同一判据，安装位拿到的是重建件。
describe.skipIf(process.platform === 'win32')('zcode-engine ensure：产物被别的构建步骤覆盖', () => {
  const BUILT = 'import("./chunk-AAAA.js");\n'
  const BUILT_CHUNK = 'export {};\n'
  const serverDist = (f: ReturnType<typeof fixture>) => join(f.root, 'packages/server/dist')
  const cliDist = (f: ReturnType<typeof fixture>) => join(f.root, 'apps/zcode-cli/packages/cli/dist')

  it('入口被盖成转译件（输入没变）：重建，入口回到构建件，之后不再重复', () => {
    const f = fixture(false)
    try {
      // 首跑：占位戳记不是可用戳记，重建一次
      expect(f.run().status).toBe(0)
      const entry = join(serverDist(f), 'entry-http.js')
      expect(readFileSync(entry, 'utf8')).toBe(BUILT)
      expect(f.run().stdout).toContain('已就绪')
      writeFileSync(entry, 'import "@zcode/services/node";\nexport {};\n')
      const r = f.run()
      expect(r.status).toBe(0)
      expect(r.stdout).toContain('内容与戳记不符')
      expect(readFileSync(entry, 'utf8')).toBe(BUILT)
      expect(f.run().stdout).toContain('已就绪')
    } finally { f.dispose() }
  })

  it.each([
    ['直接分块', 'chunk-AAAA.js', `import("./chunk-BBBB.js");\n`, 'export const a = 2;\n'],
    ['分块自己引用的下级分块', 'chunk-BBBB.js', BUILT_CHUNK, 'export const b = 2;\n'],
  ])('只有%s被换：同样判落后并重建分块', (_label, name, built, clobbered) => {
    const f = fixture(false)
    try {
      expect(f.run().status).toBe(0)
      const chunk = join(serverDist(f), name)
      expect(readFileSync(chunk, 'utf8')).toBe(built)
      writeFileSync(chunk, clobbered)
      const r = f.run()
      expect(r.status).toBe(0)
      expect(r.stdout).toContain('内容与戳记不符')
      expect(readFileSync(chunk, 'utf8')).toBe(built)
      expect(f.run().stdout).toContain('已就绪')
    } finally { f.dispose() }
  })

  it('只记输入指纹的旧格式戳记：判断不了产物有没有被动过，重建一次换成两行', () => {
    const f = fixture(false)
    try {
      expect(f.run().status).toBe(0)
      const stampPath = join(serverDist(f), '.aistudio-stamp')
      const [fingerprint, second] = readFileSync(stampPath, 'utf8').split('\n')
      expect(second).toMatch(/^artifacts:[0-9a-f]{64}$/)
      // 产物没被动过，只是戳记退回旧格式（2026-12-08 之前建的树就是这个样子）
      writeFileSync(stampPath, `${fingerprint}\n`)
      const r = f.run()
      expect(r.status).toBe(0)
      expect(r.stdout).toContain('旧格式')
      expect(readFileSync(stampPath, 'utf8').split('\n')[1]).toBe(second)
      expect(f.run().stdout).toContain('已就绪')
    } finally { f.dispose() }
  })

  it('install-cli：分叉 CLI 产物被改写后重建，安装位拿到的是重建件', () => {
    const f = fixture(false)
    try {
      f.run()
      expect(f.run('install-cli').status).toBe(0)
      const deployed = join(f.tmp, '.hermes/ycode/zcode.cjs')
      expect(readFileSync(deployed, 'utf8')).toBe('built-cli\n')
      const entry = join(cliDist(f), 'zcode.cjs')
      writeFileSync(entry, 'thin transpile\n')
      expect(f.run('install-cli').status).toBe(0)
      expect(readFileSync(entry, 'utf8')).toBe('built-cli\n')
      expect(readFileSync(deployed, 'utf8')).toBe('built-cli\n')
    } finally { f.dispose() }
  })
})

// ── 预装文档工具注入面（2026-11-25 P1，spec 2026-11-25-preinstalled-tools-injection）──
// 守门四态：production 命中返回 env（PATH 前缀＋变量）；目录缺失→null；
// bin 为空目录→null（半成品不注入）；身份回退序 production 缺失→preview 命中。
import { artifactsDigest, dependencyInstallPathArgs, dependencyPatchState, describeDependencyPatchState, parseDependencyPatch, preinstalledToolsEnv, sourceFingerprint, stampText, zcodeInjectState, zcodeInjectionDigest } from '../zcode-engine.mjs'

describe('preinstalledToolsEnv：预装文档工具宿主注入（P1）', () => {
  const makeHome = (identities: Array<{ id: string; entries: string[] }>) => {
    const home = mkdtempSync(join(tmpdir(), 'zcode-preinst-'))
    for (const { id, entries } of identities) {
      const bin = join(home, '.zcode', 'preinstalled-tools', id, 'bin')
      mkdirSync(bin, { recursive: true })
      for (const e of entries) writeFileSync(join(bin, e), '#!/bin/sh\n', { mode: 0o755 })
    }
    return home
  }

  it('production bin 就绪 → 返回 binDir（PATH 前缀与变量由引擎 resolveSpawnEnv 下发，宿主只传位置）', () => {
    const home = makeHome([{ id: 'production', entries: ['pdftotext', 'zcode-python'] }])
    const r = preinstalledToolsEnv(home)
    expect(r).not.toBeNull()
    expect(r!.binDir).toBe(join(home, '.zcode', 'preinstalled-tools', 'production', 'bin'))
  })

  it('目录缺失 → null（不注入、无报错）', () => {
    const home = mkdtempSync(join(tmpdir(), 'zcode-preinst-empty-'))
    expect(preinstalledToolsEnv(home)).toBeNull()
  })

  it('bin 为空目录 → null（半成品不注入）', () => {
    const home = makeHome([{ id: 'production', entries: [] }])
    expect(preinstalledToolsEnv(home)).toBeNull()
  })

  it('production 缺失时回退 preview（身份序）', () => {
    const home = makeHome([{ id: 'preview', entries: ['pdftotext'] }])
    const r = preinstalledToolsEnv(home)
    expect(r?.binDir).toBe(join(home, '.zcode', 'preinstalled-tools', 'preview', 'bin'))
  })

  it('production 优先于 preview（身份序不逆）', () => {
    const home = makeHome([
      { id: 'production', entries: ['pdftotext'] },
      { id: 'preview', entries: ['pdftotext'] },
    ])
    expect(preinstalledToolsEnv(home)?.binDir).toContain('production')
  })
})

// ── 树没注入就不构建、不部署（2026-12-08，规格 2026-12-08-main-reds-and-stamp-guard）──
// 构建指纹分不出没注入与已注入的工作区：撤掉注入态之后构建出来的没打补丁产物会被戳记记成
// 「就绪」，之后注入了也不再重建，install-cli 把它原样部署上去（12-08 实录）。守门三件事：
// ①清单缺席时 ensure 与 install-cli 都拒绝，且不装依赖、不构建、不写戳记、不部署；
// ②事故重放：戳记与产物自洽而树未注入，install-cli 拒绝且部署位不变；
// ③判定函数对清单与树的各种不满足形态各给出原因。已注入的树上既有路径行为不变，
// 由上面两组用例在补出「已注入」形态的夹具上继续通过来证明。
describe.skipIf(process.platform === 'win32')('zcode-engine：树没注入就不构建、不部署', () => {
  it('清单缺席：ensure 与 install-cli 都拒绝，不装依赖、不构建、不写戳记、不部署', () => {
    const f = fixture(false, { injected: false })
    try {
      const serverDist = join(f.root, 'packages/server/dist')
      const cliDist = join(f.root, 'apps/zcode-cli/packages/cli/dist')
      const ensure = f.run()
      expect(ensure.status).toBe(1)
      expect(ensure.stderr).toContain('ensure 不构建、不部署')
      expect(ensure.stderr).toContain('注入清单缺席')
      expect(ensure.stderr).toContain('npm run inject')
      const install = f.run('install-cli')
      expect(install.status).toBe(1)
      expect(install.stderr).toContain('install-cli 不构建、不部署')
      expect(f.calls()).toEqual([]) // 没装依赖
      expect(readFileSync(join(serverDist, 'entry-http.js'), 'utf8')).toBe('') // 没构建
      expect(readFileSync(join(cliDist, 'zcode.cjs'), 'utf8')).toBe('')
      expect(readFileSync(join(serverDist, '.aistudio-stamp'), 'utf8')).toBe('placeholder\n') // 没写戳记
      expect(readFileSync(join(cliDist, '.aistudio-stamp'), 'utf8')).toBe('placeholder\n')
      expect(existsSync(join(f.tmp, '.hermes/ycode/zcode.cjs'))).toBe(false) // 没部署
    } finally { f.dispose() }
  })

  it('事故重放：戳记与产物自洽而树未注入，install-cli 拒绝且部署位不变', () => {
    const f = fixture(false)
    try {
      expect(f.run('install-cli').status).toBe(0)
      const deployed = join(f.tmp, '.hermes/ycode/zcode.cjs')
      expect(readFileSync(deployed, 'utf8')).toBe('built-cli\n')
      // 模拟「树被撤掉注入态之后另行构建出的没打补丁产物」，并把戳记写成与它自洽——
      // 只看戳记的话这份产物是「就绪」的
      const cliDist = join(f.root, 'apps/zcode-cli/packages/cli/dist')
      const entry = join(cliDist, 'zcode.cjs')
      const stampPath = join(cliDist, '.aistudio-stamp')
      const [fingerprint] = readFileSync(stampPath, 'utf8').split('\n')
      writeFileSync(entry, 'unpatched upstream build\n')
      writeFileSync(stampPath, stampText(fingerprint, artifactsDigest([entry])))
      f.uninject()
      const r = f.run('install-cli')
      expect(r.status).toBe(1)
      expect(r.stderr).toContain('未处于注入态')
      expect(readFileSync(deployed, 'utf8')).toBe('built-cli\n') // 部署位没被换成没打补丁的产物
      expect(readFileSync(entry, 'utf8')).toBe('unpatched upstream build\n') // 也没替它重建
    } finally { f.dispose() }
  })

  it('指纹层闭环：旧戳记记着缺席指纹，注入态在场时判 source-changed 并重建换新部署', () => {
    const f = fixture(false)
    try {
      expect(f.run('install-cli').status).toBe(0)
      const deployed = join(f.tmp, '.hermes/ycode/zcode.cjs')
      const cliDist = join(f.root, 'apps/zcode-cli/packages/cli/dist')
      const entry = join(cliDist, 'zcode.cjs')
      const stampPath = join(cliDist, '.aistudio-stamp')
      // 重放事故留下的戳记：注入态是 absent（清单被 clean 删掉的树上构建的），产物与戳记自洽
      const absent = sourceFingerprint({ treeOid: null, patches: [], injection: 'absent' })
      writeFileSync(entry, 'unpatched upstream build\n')
      writeFileSync(stampPath, stampText(absent, artifactsDigest([entry])))
      // 树已注入（guard 放行），但戳记指纹与现在的注入态摘要不一致 → 指纹层判落后重建
      const r = f.run('install-cli')
      expect(r.status).toBe(0)
      expect(r.stdout).toContain('落后于当前基线或补丁')
      expect(readFileSync(entry, 'utf8')).toBe('built-cli\n')
      expect(readFileSync(deployed, 'utf8')).toBe('built-cli\n')
      expect(f.run('install-cli').stdout).toContain('已就绪')
    } finally { f.dispose() }
  })

  it('清单重写（generatedAt 变、稳定字段不变）→ 指纹不变，不重建', () => {
    const f = fixture(false)
    try {
      expect(f.run('install-cli').status).toBe(0)
      expect(zcodeInjectionDigest(f.manifest)).not.toBe('absent')
      // 等价重写清单：只换 generatedAt（每次注入都会重写它），摘要不许变、不许重建
      const m = JSON.parse(readFileSync(f.manifest, 'utf8'))
      m.generatedAt = '2099-01-01T00:00:00.000Z'
      writeManifestAtomic(f.manifest, m)
      const r = f.run('install-cli')
      expect(r.status).toBe(0)
      expect(r.stdout).toContain('已就绪')
    } finally { f.dispose() }
  })
})

describe('zcodeInjectState：注入态判定与 ensure-injected 的「无需动作」分支同一条', () => {
  type Plan = { baseline: { upstreamRoot: string | null; treeOids: Record<string, string | null> }, items: ReturnType<typeof buildOverlayPlan> }
  const plan = (): Plan => ({ baseline: { upstreamRoot: null, treeOids: {} }, items: buildOverlayPlan() })
  const lastZcode = (items: Plan['items']) => items.filter((it) => it.channel === 'zcode').at(-1)!.name
  const read = (m: unknown) => () => m
  const okSentinel = () => ({ verdict: 'ok', lanes: {} })

  it('清单在位、计划逐项一致、zcode 通道全部应用、哨兵通过 → null', () => {
    expect(zcodeInjectState({ manifestRead: read(injectedManifest()), plan: plan(), sentinel: okSentinel })).toBeNull()
  })

  it('清单缺席、不是 v2、内容损坏 → 各自点名，损坏的带出重放指引', () => {
    expect(zcodeInjectState({ manifestRead: read(null), plan: plan() })).toContain('注入清单缺席')
    expect(zcodeInjectState({ manifestRead: read({ applied: [] }), plan: plan() })).toBe('注入清单不是 v2')
    const broken = () => { throw new Error('manifest 文件损坏——请 npm run clean && npm run inject 全量重放') }
    expect(zcodeInjectState({ manifestRead: broken, plan: plan() })).toContain('全量重放')
  })

  it('上次注入有失败项 → 拒绝，不拿失败清单当就绪', () => {
    const m = injectedManifest((x) => ({ ...x, status: 'failed', patches: x.patches.map((p, i) => (i === 0 ? { ...p, status: 'failed' } : p)) }))
    expect(zcodeInjectState({ manifestRead: read(m), plan: plan() })).toBe('上次注入有失败项')
  })

  it('series 领先清单（尾部增量）→ 拒绝并点名还没应用的补丁', () => {
    const items = plan().items
    const pending = lastZcode(items)
    const m = injectedManifest((x) => ({ ...x, patches: x.patches.filter((p) => p.name !== pending) }))
    const r = zcodeInjectState({ manifestRead: read(m), plan: { baseline: { upstreamRoot: null, treeOids: {} }, items } })
    expect(r).toContain('未应用的补丁')
    expect(r).toContain(pending)
  })

  it('基线树对象变了 → 带出对账拒绝的原话', () => {
    const m = injectedManifest((x) => ({ ...x, baseline: { upstreamRoot: null, treeOids: { 'hermes-studio': null, 'hermes-agent': null, zcode: 'a'.repeat(40) } } }))
    const r = zcodeInjectState({
      manifestRead: read(m),
      plan: { baseline: { upstreamRoot: null, treeOids: { zcode: 'b'.repeat(40) } }, items: plan().items },
    })
    expect(r).toContain('baseline-change')
  })

  it('zcode 通道有未应用的补丁（记成缺树跳过）→ 拒绝并点名', () => {
    const m = injectedManifest((x) => ({ ...x, patches: x.patches.map((p) => (p.channel === 'zcode' ? { ...p, status: 'skipped', reason: 'absent-tree' } : p)) }))
    const r = zcodeInjectState({ manifestRead: read(m), plan: plan() })
    expect(r).toContain('zcode 通道有未应用的补丁')
    expect(r).toContain('absent-tree')
  })

  it('哨兵报已还原或混合态 → 拒绝并带出通道明细', () => {
    const lane = (state: string, present: number) => ({ verdict: state === 'absent' ? 'reverted' : 'mixed', lanes: { zcode: { state, tracked: 37, present, neutral: 0, missing: ['packages/x.ts'] } } })
    const base = { manifestRead: read(injectedManifest()), plan: plan() }
    expect(zcodeInjectState({ ...base, sentinel: () => lane('absent', 0) })).toContain('树已被还原')
    expect(zcodeInjectState({ ...base, sentinel: () => lane('partial', 3) })).toContain('清单与树不一致')
  })
})

// ── 依赖补丁完整性（2026-12-08，规格 2026-12-08-dependency-patch-double-apply-guard）──
// 夹具：package.json 登记一枚补丁，node_modules/fake-pkg/dist/index.js 里按 applied 打了几遍。
const DEP_BLOCK = ['function added() {', '  return "patched-marker-value";', '}']
const DEP_ORIGINAL = ['function head() {', '  return 0;', '}', 'function a() {', '  return 1;', '}', 'function b() {', '  return 2;', '}', '']
const DEP_PATCH = [
  'diff --git a/dist/index.js b/dist/index.js',
  '--- a/dist/index.js',
  '+++ b/dist/index.js',
  '@@ -4,6 +4,9 @@',
  ' function a() {',
  '   return 1;',
  ' }',
  ...DEP_BLOCK.map((line) => `+${line}`),
  ' function b() {',
  '   return 2;',
  ' }',
  '',
].join('\n')
const MODIFY_PATCH = [
  'diff --git a/dist/m.js b/dist/m.js',
  '--- a/dist/m.js',
  '+++ b/dist/m.js',
  '@@ -1,4 +1,4 @@',
  ' head-line',
  '-  return "old-value-long-enough";',
  '+  return "new-value-long-enough";',
  ' tail-line',
  '',
].join('\n')
const SHORT_PATCH = [
  'diff --git a/dist/s.js b/dist/s.js',
  '--- a/dist/s.js',
  '+++ b/dist/s.js',
  '@@ -1,3 +1,5 @@',
  ' x',
  '+}',
  '+{',
  ' y',
  ' z',
  '',
].join('\n')
const DEP_MANIFEST = { name: 'fake-zcode', private: true, pnpm: { patchedDependencies: { 'fake-pkg@1.0.0': 'patches/fake-pkg.patch' } } }
// 每多打一遍，同一段紧挨着再出现一次（2026-12-08 实录形态：原样重装后 @ai-sdk 两个包各 2 段）
const depPatchedText = (applied: number) =>
  DEP_ORIGINAL.slice(0, 6).concat(...Array.from({ length: applied }, () => DEP_BLOCK), DEP_ORIGINAL.slice(6)).join('\n')
const fakePkgFiles = (applied: number) => ({
  'node_modules/fake-pkg/package.json': '{"name":"fake-pkg"}',
  'node_modules/fake-pkg/dist/index.js': depPatchedText(applied),
})

// 写一棵带依赖补丁的夹具树：manifest 是 package.json，patches 是补丁文件，files 是树里其余文件。
function depTree(manifest: unknown, patches: Record<string, string>, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'zcode-engine-deppatch-'))
  writeFileSync(join(root, 'package.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest))
  const all = Object.fromEntries(Object.entries(patches).map(([name, text]) => [`patches/${name}`, text]))
  for (const [rel, text] of Object.entries({ ...all, ...files })) {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), text)
  }
  return { root, dispose: () => rmSync(root, { recursive: true, force: true }) }
}

// 进程级用例用：把带依赖补丁的夹具写进 fixture() 的树。restore 为真时另写一份「补丁打了一遍」的
// 包目录到 .fake-restore/，配 f.restoreFrom 用——模拟真 pnpm 重装把被删的包按一遍态装回来。
function writeDepPatchFixture(root: string, applied: number, { restore = false } = {}) {
  mkdirSync(join(root, 'patches'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify(DEP_MANIFEST))
  writeFileSync(join(root, 'patches/fake-pkg.patch'), DEP_PATCH)
  const files = fakePkgFiles(applied)
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), text)
  }
  if (!restore) return
  for (const [rel, text] of Object.entries(fakePkgFiles(1))) {
    const target = join(root, '.fake-restore', rel.replace(/^node_modules[/\\]/, ''))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, text)
  }
}

describe('parseDependencyPatch：块的范围按 @@ 头里的行数认，pre、post、runs 各就各位', () => {
  it('纯新增块：pre 只有上下文，post 是前文＋新增＋后文，runs 一段', () => {
    const files = parseDependencyPatch(DEP_PATCH)
    expect([...files.keys()]).toEqual(['dist/index.js'])
    const [h] = files.get('dist/index.js')!.hunks
    expect(h.pre).toEqual(['function a() {', '  return 1;', '}', 'function b() {', '  return 2;', '}'])
    expect(h.post).toEqual(['function a() {', '  return 1;', '}', ...DEP_BLOCK, 'function b() {', '  return 2;', '}'])
    expect(h.added).toEqual(DEP_BLOCK)
    expect(h.removed).toEqual([])
    expect(h.runs).toEqual([DEP_BLOCK])
  })

  it('带删除行的块：删除行只进 pre、新增行只进 post；块内以 +++ 开头的新增行不会被当成文件头', () => {
    const patch = [
      'diff --git a/dist/a.js b/dist/a.js',
      '--- a/dist/a.js',
      '+++ b/dist/a.js',
      '@@ -1,4 +1,5 @@',
      ' ctx-before-line',
      '-  return "old-value-long-enough";',
      '+  return "new-value-long-enough";',
      ' ctx-after-line',
      '+++ not a header, added line',
      ' tail',
      '',
    ].join('\n')
    const [h] = parseDependencyPatch(patch).get('dist/a.js')!.hunks
    expect(h.removed).toEqual(['  return "old-value-long-enough";'])
    expect(h.added).toEqual(['  return "new-value-long-enough";', '++ not a header, added line'])
    expect(h.runs).toEqual([['  return "new-value-long-enough";'], ['++ not a header, added line']])
    expect(h.pre).toEqual(['ctx-before-line', '  return "old-value-long-enough";', 'ctx-after-line', 'tail'])
    expect(h.post).toEqual(['ctx-before-line', '  return "new-value-long-enough";', 'ctx-after-line', '++ not a header, added line', 'tail'])
  })

  it('二进制段记 binary；整文件删除（+++ /dev/null）不进结果；「文件末尾无换行」标记不占行数', () => {
    const patch = [
      'diff --git a/x.png b/x.png',
      '--- a/x.png',
      '+++ b/x.png',
      'Binary files a/x.png and b/x.png differ',
      'diff --git a/old.js b/old.js',
      '--- a/old.js',
      '+++ /dev/null',
      '@@ -1,1 +0,0 @@',
      '-gone',
      'diff --git a/new.js b/new.js',
      '--- /dev/null',
      '+++ b/new.js',
      '@@ -0,0 +0,1 @@',
      '+brand new file content',
      '\\ No newline at end of file',
      '',
    ].join('\n')
    const files = parseDependencyPatch(patch)
    expect([...files.keys()]).toEqual(['x.png', 'new.js'])
    expect(files.get('x.png')).toMatchObject({ binary: true, hunks: [] })
    expect(files.get('new.js')!.hunks[0].post).toEqual(['brand new file content'])
  })
})

describe('dependencyPatchState：依赖补丁完整性', () => {
  it('补丁打了一遍 → ok，核对通过 1 块', () => {
    const t = depTree(DEP_MANIFEST, { 'fake-pkg.patch': DEP_PATCH }, fakePkgFiles(1))
    try {
      expect(dependencyPatchState({ root: t.root })).toMatchObject({ ok: true, patches: 1, hunks: 1, checked: 1, unchecked: [], skipped: [], problems: [] })
    } finally { t.dispose() }
  })

  it('同一枚补丁打了两遍（原样重装后的实录形态）→ 判重复应用：应有 1 处，找到 2 处', () => {
    const t = depTree(DEP_MANIFEST, { 'fake-pkg.patch': DEP_PATCH }, fakePkgFiles(2))
    try {
      const s = dependencyPatchState({ root: t.root })
      expect(s.ok).toBe(false)
      expect(s.problems).toEqual([expect.objectContaining({ patch: 'fake-pkg@1.0.0', file: 'dist/index.js', hunk: 1, kind: 'repeated', expected: 1, found: 2 })])
      expect(describeDependencyPatchState(s).join('\n')).toContain('重复应用：fake-pkg@1.0.0 dist/index.js 第 1 块')
    } finally { t.dispose() }
  })

  it('补丁没打 → 判没应用全', () => {
    const t = depTree(DEP_MANIFEST, { 'fake-pkg.patch': DEP_PATCH }, fakePkgFiles(0))
    try {
      expect(dependencyPatchState({ root: t.root }).problems).toEqual([expect.objectContaining({ kind: 'missing', expected: 1, found: 0 })])
    } finally { t.dispose() }
  })

  it('块带删除行：应用前的样子还在 → 判没应用；换成应用后的样子 → ok', () => {
    const before = depTree(DEP_MANIFEST, { 'fake-pkg.patch': MODIFY_PATCH }, { 'node_modules/fake-pkg/package.json': '{}', 'node_modules/fake-pkg/dist/m.js': 'head-line\n  return "old-value-long-enough";\ntail-line\n' })
    const after = depTree(DEP_MANIFEST, { 'fake-pkg.patch': MODIFY_PATCH }, { 'node_modules/fake-pkg/package.json': '{}', 'node_modules/fake-pkg/dist/m.js': 'head-line\n  return "new-value-long-enough";\ntail-line\n' })
    try {
      expect(dependencyPatchState({ root: before.root }).problems).toEqual([expect.objectContaining({ kind: 'not-applied' })])
      expect(dependencyPatchState({ root: after.root })).toMatchObject({ ok: true, checked: 1 })
    } finally { before.dispose(); after.dispose() }
  })

  it('包没装 → 记未安装、不判；包在而目标文件不在 → 判问题', () => {
    const absent = depTree(DEP_MANIFEST, { 'fake-pkg.patch': DEP_PATCH }, {})
    const noTarget = depTree(DEP_MANIFEST, { 'fake-pkg.patch': DEP_PATCH }, { 'node_modules/fake-pkg/package.json': '{}' })
    try {
      expect(dependencyPatchState({ root: absent.root })).toMatchObject({ ok: true, skipped: ['fake-pkg@1.0.0：未安装'], problems: [] })
      expect(dependencyPatchState({ root: noTarget.root }).problems).toEqual([expect.objectContaining({ kind: 'target-missing', file: 'dist/index.js' })])
    } finally { absent.dispose(); noTarget.dispose() }
  })

  it('包没装而 requireInstalled 打开（deps、ensure、install-cli、dep-patches 四个模式）→ 判 package-missing，不进 skipped', () => {
    const absent = depTree(DEP_MANIFEST, { 'fake-pkg.patch': DEP_PATCH }, {})
    try {
      const s = dependencyPatchState({ root: absent.root, requireInstalled: true })
      expect(s.ok).toBe(false)
      expect(s.skipped).toEqual([])
      expect(s.problems).toEqual([{ patch: 'fake-pkg@1.0.0', file: 'package.json', kind: 'package-missing' }])
      expect(describeDependencyPatchState(s).join('\n')).toContain('包不在：fake-pkg@1.0.0 package.json')
    } finally { absent.dispose() }
  })

  it('package.json 读不到或没登记依赖补丁 → 没有可核对的，ok 且写明 note（既有夹具树、旧布局都是这种形态）', () => {
    const none = depTree({ name: 'fake-zcode', private: true, pnpm: { overrides: {} } }, {}, {})
    const broken = depTree('{ not json', {}, {})
    const empty = mkdtempSync(join(tmpdir(), 'zcode-engine-deppatch-empty-'))
    try {
      expect(dependencyPatchState({ root: none.root })).toMatchObject({ ok: true, patches: 0, note: 'package.json 没有登记 pnpm.patchedDependencies' })
      expect(dependencyPatchState({ root: broken.root }).note).toContain('读不到')
      expect(dependencyPatchState({ root: empty }).note).toContain('读不到')
      expect(dependencyPatchState({ root: empty }).ok).toBe(true)
    } finally { none.dispose(); broken.dispose(); rmSync(empty, { recursive: true, force: true }) }
  })

  it('二进制段、全是短行的块、补丁文件不在：前两者认不出、不判；后者判问题', () => {
    const patches = { 'fake-pkg.patch': SHORT_PATCH, 'gone.patch': 'x' }
    const manifest = { pnpm: { patchedDependencies: { 'fake-pkg@1.0.0': 'patches/fake-pkg.patch', 'other-pkg@1.0.0': 'patches/missing.patch' } } }
    const files = { 'node_modules/fake-pkg/package.json': '{}', 'node_modules/fake-pkg/dist/s.js': 'x\n}\n{\ny\nz\n', 'node_modules/other-pkg/package.json': '{}' }
    const t = depTree(manifest, patches, files)
    try {
      const s = dependencyPatchState({ root: t.root })
      expect(s.unchecked).toEqual(['fake-pkg@1.0.0 dist/s.js 第 1 块：全是短行，认不出'])
      expect(s.problems).toEqual([expect.objectContaining({ patch: 'other-pkg@1.0.0', file: 'patches/missing.patch', kind: 'patch-file-missing' })])
      expect(s.ok).toBe(false)
    } finally { t.dispose() }
  })
})

// 2026-12-08 起脚本在依赖就绪之后先判「依赖补丁是否完整」（规格 2026-12-08-dependency-patch-double-apply-guard）。
// 上游用 pnpm patchedDependencies 就地打补丁，同一份锁文件下原样重装会把补丁再打一遍（实测首次 1 处、
// 原样再装 2 处）。这里用夹具锁四件事：①重复时 ensure 与 install-cli 都拒绝且不构建、不写戳记、不部署；
// ②产物与戳记自洽也拦（事故重放）；③deps 模式依赖没就绪才装、装没装都核对；④树没注入时 deps 照样拒绝。
describe.skipIf(process.platform === 'win32')('zcode-engine：依赖补丁不完整就不构建、不部署', () => {
  const lockStampReady = (f: ReturnType<typeof fixture>) => writeFileSync(join(f.root, STAMP), `${digest('lockfile: v1\n')}\n`)

  it('同一枚补丁打了两遍：ensure 与 install-cli 都拒绝，不装依赖、不构建、不写戳记、不部署', () => {
    const f = fixture(true)
    try {
      writeDepPatchFixture(f.root, 2)
      lockStampReady(f)
      const serverDist = join(f.root, 'packages/server/dist')
      const cliDist = join(f.root, 'apps/zcode-cli/packages/cli/dist')
      const ensure = f.run()
      expect(ensure.status).toBe(1)
      expect(ensure.stderr).toContain('ensure 不构建、不部署')
      expect(ensure.stderr).toContain('重复应用：fake-pkg@1.0.0 dist/index.js 第 1 块')
      expect(ensure.stderr).toContain('改名移开')
      const install = f.run('install-cli')
      expect(install.status).toBe(1)
      expect(install.stderr).toContain('install-cli 不构建、不部署')
      expect(f.calls()).toEqual([]) // 依赖就绪（指纹一致）：没有原样重装
      expect(readFileSync(join(serverDist, 'entry-http.js'), 'utf8')).toBe('')
      expect(readFileSync(join(cliDist, 'zcode.cjs'), 'utf8')).toBe('')
      expect(readFileSync(join(serverDist, '.aistudio-stamp'), 'utf8')).toBe('placeholder\n')
      expect(readFileSync(join(cliDist, '.aistudio-stamp'), 'utf8')).toBe('placeholder\n')
      expect(existsSync(join(f.tmp, '.hermes/ycode/zcode.cjs'))).toBe(false)
    } finally { f.dispose() }
  })

  it('事故重放：产物与戳记自洽，之后原样重装把补丁打成两遍 → install-cli 仍拒绝，部署位不变', () => {
    const f = fixture(true)
    try {
      writeDepPatchFixture(f.root, 1)
      expect(f.run('install-cli').status).toBe(0)
      const deployed = join(f.tmp, '.hermes/ycode/zcode.cjs')
      expect(readFileSync(deployed, 'utf8')).toBe('built-cli\n')
      writeDepPatchFixture(f.root, 2) // 原样重装之后的样子；产物与戳记都没动，只看戳记是「就绪」
      const r = f.run('install-cli')
      expect(r.status).toBe(1)
      expect(r.stderr).toContain('重复应用')
      expect(readFileSync(deployed, 'utf8')).toBe('built-cli\n')
    } finally { f.dispose() }
  })

  it('deps 模式：重复时先自愈（删包重装一次），重装把包按一遍态装回来；再跑不重复安装、退出 0', () => {
    const f = fixture(true)
    try {
      writeDepPatchFixture(f.root, 2, { restore: true })
      f.restoreFrom(join(f.root, '.fake-restore'))
      const bad = f.run('deps')
      // 重复应用属可自愈：deps 删掉 fake-pkg 重装一次；真 pnpm 重装会把包按一遍态装回来，假 pnpm 从模板补
      expect(bad.status).toBe(0)
      expect(bad.stdout).toContain('可自愈')
      expect(bad.stdout).toContain('已移除 fake-pkg')
      expect(bad.stdout).toContain('核对通过 1，认不出 0，未安装 0，问题 0')
      expect(f.calls()).toEqual(['1|install --frozen-lockfile --prefer-offline', '1|install --frozen-lockfile --prefer-offline']) // 就绪指纹缺失装一次＋自愈重装一次
      expect(readFileSync(join(f.root, 'node_modules/fake-pkg/dist/index.js'), 'utf8')).toBe(depPatchedText(1))
      const good = f.run('deps')
      expect(good.status).toBe(0)
      expect(good.stdout).toContain('不重复安装')
      expect(good.stdout).toContain('核对通过 1')
      expect(f.calls()).toHaveLength(2)
    } finally { f.dispose() }
  })

  it('deps 模式：自愈删了包、重装没把它装回来 → 判「包不在」、退出 1（不再把未安装当通过）', () => {
    const f = fixture(true)
    try {
      lockStampReady(f)
      writeDepPatchFixture(f.root, 2)
      const r = f.run('deps')
      expect(r.status).toBe(1)
      expect(r.stdout).toContain('问题 1')
      expect(r.stderr).toContain('包不在：fake-pkg@1.0.0')
      expect(r.stderr).toContain('deps 不构建、不部署')
      expect(existsSync(join(f.root, 'node_modules/fake-pkg'))).toBe(false)
      expect(f.calls()).toEqual(['1|install --frozen-lockfile --prefer-offline']) // 只有自愈那一次重装
    } finally { f.dispose() }
  })

  it('补丁登记的包不在：deps 补装一次仍不在就拒绝；ensure、install-cli、dep-patches 都退出 1 并点名', () => {
    const f = fixture(true)
    try {
      writeDepPatchFixture(f.root, 1)
      rmSync(join(f.root, 'node_modules/fake-pkg'), { recursive: true, force: true })
      lockStampReady(f)
      const deps = f.run('deps')
      expect(deps.status).toBe(1)
      expect(deps.stdout).toContain('可自愈（包不在）：重装一次')
      expect(deps.stderr).toContain('包不在：fake-pkg@1.0.0')
      expect(f.calls()).toEqual(['1|install --frozen-lockfile --prefer-offline'])
      const ensure = f.run()
      expect(ensure.status).toBe(1)
      expect(ensure.stderr).toContain('包不在：fake-pkg@1.0.0')
      expect(ensure.stderr).toContain('ensure 不构建、不部署')
      const install = f.run('install-cli')
      expect(install.status).toBe(1)
      expect(install.stderr).toContain('install-cli 不构建、不部署')
      expect(existsSync(join(f.tmp, '.hermes/ycode/zcode.cjs'))).toBe(false)
      const only = f.run('dep-patches')
      expect(only.status).toBe(1)
      expect(only.stdout).toContain('包不在：fake-pkg@1.0.0')
      expect(only.stdout).not.toContain('未安装 1')
      expect(f.calls()).toHaveLength(1) // 三个只核对的模式不装依赖
    } finally { f.dispose() }
  })

  it('树没注入时 deps 拒绝；dep-patches 只核对，不装、不建', () => {
    const f = fixture(true, { injected: false })
    try {
      writeDepPatchFixture(f.root, 2)
      const deps = f.run('deps')
      expect(deps.status).toBe(1)
      expect(deps.stderr).toContain('未处于注入态')
      const only = f.run('dep-patches')
      expect(only.status).toBe(1)
      expect(only.stdout).toContain('重复应用：fake-pkg@1.0.0 dist/index.js 第 1 块')
      expect(f.calls()).toEqual([])
      expect(readFileSync(join(f.root, 'apps/zcode-cli/packages/cli/dist/zcode.cjs'), 'utf8')).toBe('')
    } finally { f.dispose() }
  })

  it('deps 模式对可自愈的重复应用先自愈再判定：删掉重复打的包重装一次、回到一遍态通过（持续集成实证路径）', () => {
    const f = fixture(true)
    try {
      lockStampReady(f)
      writeDepPatchFixture(f.root, 2, { restore: true }) // 同锁文件原样重装后的形态：补丁段打了两遍
      f.restoreFrom(join(f.root, '.fake-restore'))
      const r = f.run('deps')
      expect(r.status).toBe(0)
      expect(r.stdout).toContain('可自愈')
      expect(r.stdout).toContain('已移除 fake-pkg')
      expect(r.stdout).toContain('重装一次')
      expect(r.stdout).toContain('核对通过 1，认不出 0，未安装 0，问题 0')
      expect(readFileSync(join(f.root, 'node_modules/fake-pkg/dist/index.js'), 'utf8')).toBe(depPatchedText(1))
    } finally { f.dispose() }
  })
})

// 2026-12-23（规格 2026-12-23-full-regression-and-fixes 变更 1）：pnpm 安装前核对现有依赖目录的布局版本、
// 下载仓库位置与虚拟仓库目录，任一项不等就要求清掉整个目录重装，没有终端时直接中止。依赖目录是符号
// 链接、实例记着别的下载仓库，这两种既有布局都会撞上（实录：lab 迁到内置盘后 Ycode 共享依赖实例的
// node_modules 指向外置盘）。安装命令按实例现状补两个参数，不清目录。
describe('dependencyInstallPathArgs：pnpm 增量安装的路径参数', () => {
  const tree = () => {
    const root = mkdtempSync(join(tmpdir(), 'zcode-engine-pathargs-'))
    return { root, modules: join(root, 'node_modules'), dispose: () => rmSync(root, { recursive: true, force: true }) }
  }

  it('依赖目录不在 → 不加参数', () => {
    const t = tree()
    try { expect(dependencyInstallPathArgs({ root: t.root })).toEqual([]) } finally { t.dispose() }
  })

  it('依赖目录是真实目录、没记仓库位置 → 不加参数（既有安装命令原样）', () => {
    const t = tree()
    try {
      mkdirSync(t.modules)
      expect(dependencyInstallPathArgs({ root: t.root })).toEqual([])
    } finally { t.dispose() }
  })

  it('依赖目录是符号链接 → --virtual-store-dir 指向真实路径下的 .pnpm', () => {
    const t = tree()
    try {
      const real = join(t.root, 'elsewhere', 'nm')
      mkdirSync(real, { recursive: true })
      symlinkSync(real, t.modules)
      expect(dependencyInstallPathArgs({ root: t.root })).toEqual(['--virtual-store-dir', join(realpathSync(real), '.pnpm')])
    } finally { t.dispose() }
  })

  it('.modules.yaml 记着还在的仓库位置（JSON 与 YAML 两种写法）→ --store-dir 去掉版本后缀', () => {
    const t = tree()
    try {
      mkdirSync(t.modules)
      const store = join(t.root, 'store')
      mkdirSync(join(store, 'v10'), { recursive: true })
      writeFileSync(join(t.modules, '.modules.yaml'), JSON.stringify({ layoutVersion: 5, storeDir: join(store, 'v10') }))
      expect(dependencyInstallPathArgs({ root: t.root })).toEqual(['--store-dir', store])
      writeFileSync(join(t.modules, '.modules.yaml'), `layoutVersion: 5\nstoreDir: ${join(store, 'v10')}\n`)
      expect(dependencyInstallPathArgs({ root: t.root })).toEqual(['--store-dir', store])
    } finally { t.dispose() }
  })

  it('记着的仓库目录已不在、没记、或写法认不出 → 不加 --store-dir（退回 pnpm 默认仓库）', () => {
    const t = tree()
    try {
      mkdirSync(t.modules)
      const cases = [
        JSON.stringify({ storeDir: join(t.root, 'gone', 'v10') }), // 目录不在
        JSON.stringify({ layoutVersion: 5 }), // 没记
        '{ not json at all', // 认不出
        '',
      ]
      for (const text of cases) {
        writeFileSync(join(t.modules, '.modules.yaml'), text)
        expect(dependencyInstallPathArgs({ root: t.root }), text).toEqual([])
      }
    } finally { t.dispose() }
  })

  it('两种布局叠加 → 两个参数都在，虚拟仓库目录在前', () => {
    const t = tree()
    try {
      const real = join(t.root, 'elsewhere', 'nm')
      const store = join(t.root, 'store')
      mkdirSync(real, { recursive: true })
      mkdirSync(join(store, 'v10'), { recursive: true })
      symlinkSync(real, t.modules)
      writeFileSync(join(real, '.modules.yaml'), JSON.stringify({ storeDir: join(store, 'v10') }))
      expect(dependencyInstallPathArgs({ root: t.root })).toEqual([
        '--virtual-store-dir', join(realpathSync(real), '.pnpm'), '--store-dir', store,
      ])
    } finally { t.dispose() }
  })
})

describe.skipIf(process.platform === 'win32')('zcode-engine：依赖目录是符号链接、记着别的仓库时，安装命令带路径参数', () => {
  it('首次安装的命令带 --virtual-store-dir 与 --store-dir；日志写明；指纹写进真实目录', () => {
    const f = fixture(true)
    try {
      const real = join(f.tmp, 'nm-real')
      const store = join(f.tmp, 'pnpm-store')
      mkdirSync(real)
      mkdirSync(join(store, 'v10'), { recursive: true })
      rmSync(join(f.root, 'node_modules'), { recursive: true, force: true })
      symlinkSync(real, join(f.root, 'node_modules'))
      writeFileSync(join(real, '.modules.yaml'), JSON.stringify({ storeDir: join(store, 'v10') }))
      const r = f.run()
      expect(r.status).toBe(0)
      expect(f.calls()[0]).toBe(`1|install --frozen-lockfile --prefer-offline --virtual-store-dir ${join(realpathSync(real), '.pnpm')} --store-dir ${store}`)
      expect(r.stdout).toContain('依赖目录现状要求的路径参数')
      expect(f.stamp()).toBe(digest('lockfile: v1\n'))
      expect(existsSync(join(real, '.aistudio-lock-sha256'))).toBe(true)
    } finally { f.dispose() }
  })

  it('真实目录的既有布局：安装命令不变（回归守门，防参数无条件加上）', () => {
    const f = fixture(false)
    try {
      expect(f.run().status).toBe(0)
      expect(f.calls()).toEqual(['1|install --frozen-lockfile --prefer-offline'])
    } finally { f.dispose() }
  })
})
