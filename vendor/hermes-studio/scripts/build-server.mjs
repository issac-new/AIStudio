import * as esbuild from 'esbuild'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'node:module'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'fs'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf-8'))
const version = pkg.version
const serverOutDir = resolve(rootDir, 'dist/server')

rmSync(serverOutDir, { recursive: true, force: true })
mkdirSync(serverOutDir, { recursive: true })

// overlay[build-escape]（patch 525）：custom 侧兄弟布局字面量 require
// （'../../../../upstream/hermes-studio/…'，见 custom/server/zcode/projection-socket.ts）
// 假设 overlay 检出在 ncwk/overlay——worktree/沙箱布局下该前缀不可解析、build:full 必炸
// （2026-09-29 v5run4 沙箱实锤）。onResolve 把该前缀重锚到本仓根，两种布局同解。
// 2026-10-18（661）：custom/server/controllers/ide 比 zcode 深一级，字面量是五个 ../；
// 前缀统一按「任意层 ../ + upstream/hermes-studio/」匹配，两种深度同解。
const overlayUpstreamEscapePlugin = {
  name: 'overlay-upstream-escape',
  setup(build) {
    build.onResolve({ filter: /^(\.\.\/)+upstream\/hermes-studio\// }, (args) => {
      const base = resolve(rootDir, args.path.replace(/^(\.\.\/)+upstream\/hermes-studio\//, ''))
      for (const cand of [base + '.ts', base + '.tsx', resolve(base, 'index.ts'), base]) {
        if (existsSync(cand)) return { path: cand }
      }
      return { path: base }
    })
  },
}

await esbuild.build({
  plugins: [overlayUpstreamEscapePlugin],
  entryPoints: [resolve(rootDir, 'packages/server/src/index.ts')],
  bundle: true,
  platform: 'node',
  target: 'node23',
  format: 'cjs',
  outfile: resolve(serverOutDir, 'index.js'),
  // miniprogram-automator（patch 608）：runtime-verify 的可选 SDK，未装时探针降级
  // automatorSdk:false、verify 报 CAPABILITY_ABSENT——bundle 期外置，运行期解析。
  // fsevents（2026-10-31 v0.8.0 升级轮）：macOS 可选原生依赖入锁后被打包，esbuild 无 .node
  // loader——外置由运行期 node_modules 解析（与 node-pty/sharp 同策略）。
  external: ['node-pty', 'node:sqlite', 'sharp', 'socket.io', 'miniprogram-automator', 'fsevents'],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  sourcemap: true,
  minify: true,
  treeShaking: true,
  logLevel: 'info',
})

const bridgeOutDir = resolve(serverOutDir, 'agent-bridge', 'python')
const bridgeSrcDir = resolve(rootDir, 'packages/server/src/modules/hermes/services/bridge/python')
mkdirSync(bridgeOutDir, { recursive: true })
for (const fileName of readdirSync(bridgeSrcDir)) {
  if (fileName.endsWith('.py')) {
    cpSync(resolve(bridgeSrcDir, fileName), resolve(bridgeOutDir, fileName))
  }
}
chmodSync(resolve(bridgeOutDir, 'hermes_bridge.py'), 0o755)

const serverAssetsSrcDir = resolve(rootDir, 'packages/server/src/assets')
if (existsSync(serverAssetsSrcDir)) {
  cpSync(serverAssetsSrcDir, resolve(serverOutDir, 'assets'), { recursive: true })
}

cpSync(
  resolve(rootDir, 'docs/openapi.json'),
  resolve(serverOutDir, 'openapi.json'),
)

const builtinPluginsOutDir = resolve(rootDir, 'dist/plugins/builtin')
rmSync(builtinPluginsOutDir, { recursive: true, force: true })
cpSync(resolve(rootDir, 'plugins/builtin'), builtinPluginsOutDir, { recursive: true })
// Independent plugin repositories are pinned in package-lock.json and shipped
// as ordinary bundled packages; production needs no Git or npm access.
const require = createRequire(import.meta.url)
const builtinPackages = JSON.parse(readFileSync(resolve(rootDir, 'plugins/builtin/packages.json'), 'utf8'))
for (const [id, name] of Object.entries(builtinPackages)) {
  const source = dirname(require.resolve(`${name}/plugin.json`))
  const manifest = JSON.parse(readFileSync(resolve(source, 'plugin.json'), 'utf8'))
  if (manifest.id !== id) throw new Error(`Bundled plugin ${name} declares ${manifest.id}, expected ${id}`)
  cpSync(source, resolve(builtinPluginsOutDir, id), { recursive: true })
}

const skillsOutDir = resolve(rootDir, 'dist/skills')
rmSync(skillsOutDir, { recursive: true, force: true })
cpSync(
  resolve(rootDir, 'packages/skills'),
  skillsOutDir,
  { recursive: true },
)

// Studio Skills shared-root seed origin (spec 2026-11-10-ekko-hermes-skill-store-unification):
// packaged as dist/studio-skills and seeded once into the machine-wide shared
// root at startup — replaces the retired per-profile dist/ekko-skills copies.
const studioSkillsOutDir = resolve(rootDir, 'dist/studio-skills')
rmSync(studioSkillsOutDir, { recursive: true, force: true })
cpSync(
  resolve(rootDir, 'packages/ekko-agent/skills'),
  studioSkillsOutDir,
  { recursive: true },
)

const firmwareOutDir = resolve(rootDir, 'dist/mcu')
const legacyFirmwareOutPath = resolve(firmwareOutDir, 'firmware.bin')
for (const firmwareVersion of ['v1', 'v2']) {
  const firmwareBuildSrc = resolve(rootDir, `packages/mcu/esp32-c3/${firmwareVersion}/.pio/build/esp32-c3-devkitm-1/firmware.bin`)
  const firmwareReleaseSrc = resolve(rootDir, `packages/mcu/esp32-c3/release/${firmwareVersion}/firmware.bin`)
  const firmwareVersionedOutDir = resolve(firmwareOutDir, firmwareVersion)
  const firmwareOutPath = resolve(firmwareVersionedOutDir, 'firmware.bin')
  let firmwareSrc = ''
  let sourceLabel = ''

  if (existsSync(firmwareBuildSrc)) {
    mkdirSync(dirname(firmwareReleaseSrc), { recursive: true })
    cpSync(firmwareBuildSrc, firmwareReleaseSrc)
    firmwareSrc = firmwareBuildSrc
    sourceLabel = 'PlatformIO build output'
  } else if (existsSync(firmwareReleaseSrc)) {
    firmwareSrc = firmwareReleaseSrc
    sourceLabel = 'release artifact'
  }

  if (!firmwareSrc) {
    console.warn(`[build-server] ESP32-C3 ${firmwareVersion} firmware not found, skipped dist/mcu/${firmwareVersion}/firmware.bin`)
    continue
  }

  mkdirSync(firmwareVersionedOutDir, { recursive: true })
  cpSync(firmwareSrc, firmwareOutPath)
  if (firmwareVersion === 'v1') cpSync(firmwareSrc, legacyFirmwareOutPath)
  console.log(`[build-server] ESP32-C3 ${firmwareVersion} firmware copied from ${sourceLabel}`)
}

// Ship the SDK with the CLI so independent projects do not need this checkout.
const pluginSdkOutDir = resolve(rootDir, 'dist/plugin-sdk')
rmSync(pluginSdkOutDir, { recursive: true, force: true })
mkdirSync(pluginSdkOutDir, { recursive: true })
cpSync(resolve(rootDir, 'packages/plugin-sdk/package.json'), resolve(pluginSdkOutDir, 'package.json'))
for (const part of ['LICENSE', 'NOTICE', 'src', 'docs', 'harness', 'template']) cpSync(resolve(rootDir, 'packages/plugin-sdk', part), resolve(pluginSdkOutDir, part), { recursive: true })
