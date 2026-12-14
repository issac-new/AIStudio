import { resolveModelProviderConfigs } from '../../../ekko-agent/src'
import type { ResolveModelProviderConfigInput } from '../../../ekko-agent/src/model/provider-config'
import { internalModelCredential, importAccountProviders, providerAccountId, withProviderAccount } from '../modules/studio/public/provider-account'
import { studioModelGatewayUrl } from '../modules/studio/public/provider-projection'
// overlay[modelpool]（补丁 812，spec 2026-11-21-model-pool-unification）：统一模式下内嵌
// runtime 的传输层直钉 cc-switch，凭据=PROXY_MANAGED；legacy（env=self）保持原网关路径。
import { UNIFIED_PROVIDER, resolveModelUpstream } from '../custom/modelpool/pool'

export async function resolveAgentGatewayRuntime(input: { profile: string; provider: string; model?: string; apiMode?: string }) {
  const upstream = resolveModelUpstream()
  if (upstream.unified) {
    return { provider: UNIFIED_PROVIDER, baseUrl: upstream.baseUrl, apiKey: 'PROXY_MANAGED', apiMode: 'codex_responses' }
  }
  return withProviderAccount(providerAccountId(input.profile), async () => {
    await importAccountProviders()
    const credential = await internalModelCredential(input.profile)
    return { provider: input.provider, baseUrl: studioModelGatewayUrl(), apiKey: credential.token, apiMode: 'codex_responses' }
  }, input.profile)
}

/** Ekko retains logical model IDs; only its transport targets the gateway. */
export function resolveAgentGatewayModelConfigs(input: ResolveModelProviderConfigInput) {
  const original = resolveModelProviderConfigs({ ...input, apiMode: 'codex_responses' })
  return { ...original, fallbackProviderConfig: undefined,
    providerConfig: { ...original.providerConfig, id: 'ekkostudio', type: 'openai-compatible' as const,
      apiMode: 'codex_responses' as const, requestStyle: 'openai-responses' as const,
      headers: { 'x-studio-provider': encodeURIComponent(input.provider), 'x-studio-provider-encoding': 'uri' } } }
}
