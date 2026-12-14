import { applySupplementalEdits, readSupplementalEdits, supplementalSections } from './supplemental-routing'
import { readConfigYamlForProfile } from '../../public/provider-config'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { chmod } from 'node:fs/promises'
import YAML from 'js-yaml'
import { config } from '../../public/config'
import { safeFileStore } from '../../public/safe-file-store'
import { bindInternalModelSession, internalModelCredential, providerProfileDir, providerSourceDir, providerAccountHome } from './account-store'
import { providerRouteNamespace, qualifyModelRoute, logicalModelSelection } from './model-routes'
import { parseProfileYaml } from './profile-yaml'
// overlay[modelpool]（补丁 812，spec 2026-11-21-model-pool-unification）：统一模式下投影直钉
// cc-switch 上游，api_key=PROXY_MANAGED（真凭据在代理侧），模型名裸透传（namespace 前缀
// 仅服务 studio 网关反解，直钉后无消费者）。
import { UNIFIED_POOL, UNIFIED_PROVIDER, resolveModelUpstream, unifiedModelNames } from '../../../../custom/modelpool/pool'

interface Group { provider: string; models: string[]; base_url?: string }
let modelGroups: ((profile: string) => Promise<Group[]>) | undefined
export const configureProviderProjection = (resolver: NonNullable<typeof modelGroups>) => { modelGroups = resolver }
export const studioModelGatewayUrl = () => `http://127.0.0.1:${config.port}/api/ekko-studio/models/v1`

const projectionDisabled = () => process.env.HERMES_WEB_UI_DISABLE_PROVIDER_PROJECTION === '1'

export async function synchronizeHermesProvider(profile: string): Promise<void> {
  if (projectionDisabled()) return
  if (!modelGroups) throw new Error('Provider projection is not configured')
  const dir = providerProfileDir(profile)
  const cfg = await readConfigYamlForProfile(profile)
  const edits = await readSupplementalEdits(profile)
  const credential = await internalModelCredential(profile)
  const catalog = await safeFileStore.readText(join(providerAccountHome(), 'catalog.json')).catch(() => '')
  const upstream = resolveModelUpstream()
  const stamp = createHash('sha256').update(JSON.stringify([cfg, edits, catalog, credential.token, upstream.unified ? upstream.baseUrl : studioModelGatewayUrl()])).digest('hex')
  const marker = join(dir, 'projection.json')
  const sourceConfig = parseProfileYaml(await safeFileStore.readText(join(providerSourceDir(profile), 'config.yaml')).catch(() => ''), 'Hermes')
  if (await safeFileStore.readText(marker).catch(() => '') === stamp
    && (upstream.unified
      ? sourceConfig.providers?.[UNIFIED_PROVIDER]?.api_key === 'PROXY_MANAGED'
      : sourceConfig.providers?.ekkostudio?.api_key === credential.token)) return
  const groups = upstream.unified
    ? [{ provider: UNIFIED_PROVIDER, models: unifiedModelNames(), base_url: upstream.baseUrl }]
    : (await modelGroups(profile)).filter(group => group.provider !== 'moa' && !['ekkostudio', 'custom:ekkostudio'].includes(group.provider))
  const models: string[] = []
  // 统一模式裸名透传（cc-switch 按请求名直路由）；legacy 才做 namespace 限定
  // （前缀供 studio 网关反解）。审查 P1-1 修复：此前统一组也被前缀化。
  for (const group of groups) for (const model of group.models) models.push(upstream.unified ? model : qualifyModelRoute(await providerRouteNamespace(profile, group.provider), model))
  const selection = typeof cfg.model === 'object' && cfg.model ? cfg.model : {}
  const defaultModel = upstream.unified ? UNIFIED_POOL.defaultModel : String(typeof cfg.model === 'string' ? cfg.model : selection.default || '')
  let defaultProvider = upstream.unified ? UNIFIED_PROVIDER : String(selection.provider || '')
  if (!upstream.unified && defaultProvider !== 'moa' && !groups.some(group => group.provider === defaultProvider && group.models.includes(defaultModel))) {
    const found = groups.find(group => group.models.includes(defaultModel) && (!selection.base_url || group.base_url === selection.base_url))
    if (found) defaultProvider = found.provider
  }
  let routedDefault = defaultModel
  if (!upstream.unified && defaultProvider && defaultModel && defaultProvider !== 'moa') routedDefault = qualifyModelRoute(await providerRouteNamespace(profile, defaultProvider), defaultModel)
  const src = providerSourceDir(profile)
  const configPath = join(src, 'config.yaml')
  const envPath = join(src, '.env')
  const authPath = join(src, 'auth.json')
  const anthropicPath = join(src, '.anthropic_oauth.json')
  const projectRoutes = async (value: any): Promise<any> => {
    if (Array.isArray(value)) return Promise.all(value.map(projectRoutes))
    if (!value || typeof value !== 'object') return value
    const projected = Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, entry]) => [key, await projectRoutes(entry)])))
    if (typeof value.model === 'string' && value.model && value.provider !== 'moa' && value.provider !== 'auto') {
      const provider = value.provider && value.provider !== 'auto' ? value.provider : defaultProvider
      if (provider && provider !== 'moa') Object.assign(projected, upstream.unified
        ? { provider: UNIFIED_PROVIDER, model: value.model,
            base_url: upstream.baseUrl, api_key: 'PROXY_MANAGED', api_mode: 'codex_responses' }
        : { provider: 'ekkostudio',
            model: qualifyModelRoute(await providerRouteNamespace(profile, provider), value.model),
            base_url: studioModelGatewayUrl(), api_key: credential.token, api_mode: 'codex_responses' })
    }
    return projected
  }
  const importedEnv = await safeFileStore.readText(join(providerAccountHome(), '.env')).catch(() => '')
  const envKeys = new Set(importedEnv.split(/\r?\n/).filter(Boolean).map(line => line.trim().split('=', 1)[0].trim()))
  await safeFileStore.updateTexts([configPath, envPath, authPath, anthropicPath, marker], async current => {
    const original = parseProfileYaml(current[configPath], 'Hermes')
    for (const section of supplementalSections) {
      const projected = await applySupplementalEdits(original[section], cfg[section], edits[section], projectRoutes)
      if (projected === undefined) delete original[section]
      else original[section] = projected
    }
    // Existing auxiliary routes still need their original provider definitions
    // and credentials. Keep those dependencies until users choose to migrate.
    const keepLegacy = !upstream.unified && (defaultProvider === 'moa' || supplementalSections.some(section => {
      const value = original[section]
      return value && typeof value === 'object' && Object.keys(value).length > 0
    }))
    const previousModel = typeof original.model === 'object' && original.model ? original.model : {}
    const { base_url, api_key, api_mode, ...modelOptions } = { ...previousModel, ...selection }
    // Projection owns routing and credentials; keep user-set provider options such as extra_body.
    // 统一模式（812 号补丁）下投影写的是 UNIFIED_PROVIDER 条目，保留项要从同一条目读；
    // 还没有统一条目时退回 ekkostudio 旧条目，与上游 v0.8.41 的过渡行为一致。
    const projectedProviderId = upstream.unified ? UNIFIED_PROVIDER : 'ekkostudio'
    const previousProvider = original.providers?.[projectedProviderId] ?? original.providers?.ekkostudio
    const retainedProviderOptions = previousProvider && typeof previousProvider === 'object' && !Array.isArray(previousProvider) ? previousProvider : {}
    if (!keepLegacy) delete original.custom_providers
    original.providers = { ...(keepLegacy ? original.providers : {}), ...(upstream.unified
      // 统一模式：单一 cc-switch 条目；session_affinity_header 让 hermes-agent 透传会话 id，
      // cc-switch 按会话粘性分流（宿主 config.yaml 同款先例）。
      ? { [UNIFIED_PROVIDER]: { ...retainedProviderOptions, name: UNIFIED_PROVIDER, base_url: upstream.baseUrl, api_key: 'PROXY_MANAGED',
          api_mode: 'codex_responses', models: [...new Set(models)], session_affinity_header: 'session_id',
          extra_headers: { 'User-Agent': 'hermes-agent', 'x-studio-profile': profile } } }
      : { ekkostudio: { ...retainedProviderOptions, name: 'ekkostudio', base_url: studioModelGatewayUrl(), api_key: credential.token,
          api_mode: 'codex_responses', models: [...new Set(models)], extra_headers: { 'User-Agent': 'hermes-agent', 'x-studio-profile': profile } } }) }
    original.model = { ...modelOptions, provider: defaultProvider === 'moa' ? 'moa' : upstream.unified ? UNIFIED_PROVIDER : 'ekkostudio', default: routedDefault }
    if (keepLegacy) return { files: { [configPath]: YAML.dump(original, { lineWidth: -1, noRefs: true }), [marker]: stamp }, result: undefined }
    const env = String(current[envPath] || '').split(/\r?\n/).filter(line => !envKeys.has(line.trim().split('=', 1)[0].trim())).join('\n')
    const auth = JSON.parse(current[authPath] || '{}')
    delete auth.providers
    delete auth.credential_pool
    delete auth.active_provider
    return { files: { [configPath]: YAML.dump(original, { lineWidth: -1, noRefs: true }), [envPath]: env, [authPath]: JSON.stringify(auth, null, 2), [anthropicPath]: '{}\n', [marker]: stamp }, result: undefined }
  }, { backup: false })
  await Promise.all([configPath, marker].map(path => chmod(path, 0o600)))
}

export async function hermesGatewaySelection(profile: string, provider: string, model: string, sessionId?: string) {
  const selected = logicalModelSelection(profile, provider, model)
  if (projectionDisabled() || selected.provider === 'moa') return { model: selected.model, provider: selected.provider }
  await synchronizeHermesProvider(profile)
  const upstream = resolveModelUpstream()
  if (upstream.unified) {
    return { provider: UNIFIED_PROVIDER, model: selected.model,
      gateway_runtime: { provider: 'custom', api_mode: 'codex_responses', base_url: upstream.baseUrl, api_key: 'PROXY_MANAGED' } }
  }
  const credential = await internalModelCredential(profile)
  const routedModel = qualifyModelRoute(await providerRouteNamespace(profile, selected.provider), selected.model)
  const token = sessionId ? bindInternalModelSession(credential, profile, sessionId) : credential.token
  return { provider: 'ekkostudio', model: routedModel,
    gateway_runtime: { provider: 'custom', api_mode: 'codex_responses', base_url: studioModelGatewayUrl(), api_key: token } }
}
