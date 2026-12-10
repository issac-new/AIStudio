// packages/server/src/custom/matrix/routes.ts
import type Koa from 'koa';
import Router from '@koa/router';
import { isSafeProfileName, listProfileMatrixAccounts, readGatewayMatrixEnv, readProfileMatrixEnv, resolveGatewayProfile } from './gateway-env'
import { loadMatrixSession } from './session-store';
import { elementWebDirExists, getMatrixServerInfo } from './server-info';
import { loadUpstreamModule } from '../lib/upstream';
import { canAccessProfile } from '../platform/authz/policy';
import type { PlatformPrincipal } from '../../platform/contracts/identity';

// 测试接缝（与 zcode/engine-controller 的 setAuthEnabledProbeForTests 同形态）：
// 单测注入会话判定，避免在 vitest 里拉上游鉴权模块与真实用户库。
// 布尔探针只为兼容既有用例：true 视为超管会话（任何档位都可取），false 视为未登录。
// 要构造普通用户对档位的归属，用 setStudioSessionPrincipalForTests。
type SessionResolver = (ctx: Koa.Context) => Promise<PlatformPrincipal | null>;
let studioSessionResolver: SessionResolver | null = null;
export function setStudioSessionProbeForTests(fn: ((ctx: Koa.Context) => Promise<boolean>) | null): void {
  studioSessionResolver = fn
    ? async (ctx) => ((await fn(ctx))
      ? { id: 0, username: 'session-probe', role: 'super_admin', status: 'active', profiles: [] }
      : null)
    : null;
}

/**
 * 登录会话软闸（2026-12-08，规格 2026-12-08-gateway-credentials-auth-gate）：回环四闸只能
 * 证明「请求来自回环」——同机其他 OS 账号的进程同样过得了四闸、却读不到本账号的 .env。
 * 这里再要求请求持有有效 Studio 登录令牌：与 requireUserJwt 同一验签链（verifyUserJwt /
 * getToken / findUserById 三个函数同源加载，不另造验签），加载走 loadUpstreamModule 的
 * env→vendor→upstream 解析（与 zcode/engine-controller 同形态）。链上任一步失败返回
 * false，路由进入 limited 降级形态（只回元数据、不下发凭据）；校验失败不返回 401——
 * 会话过期是常态，渲染成错误弹窗会把常态变故障。
 */
export function setStudioSessionPrincipalForTests(fn: SessionResolver | null): void {
  studioSessionResolver = fn;
}

/** 解析请求持有的 Studio 登录主体；无效或链上任何一步失败返回 null（调用方进入 limited 降级）。
 *  验签与账号判定整个复用上游 authenticateUserToken（与 requireUserJwt 同一函数）：
 *  令牌有效、账号在役、且有档位授权才返回主体，档位清单随主体带回（供按名取档位凭据时判归属）。 */
async function studioSessionPrincipal(ctx: Koa.Context): Promise<PlatformPrincipal | null> {
  if (studioSessionResolver) return studioSessionResolver(ctx);
  try {
    const auth = ctx.headers.authorization || '';
    const token = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token) return null;
    const { authenticateUserToken } = loadUpstreamModule(
      () => require('../../../../upstream/hermes-studio/packages/server/src/modules/studio/middleware/auth'),
      'hermes-studio', 'packages', 'server', 'src', 'modules', 'studio', 'middleware', 'auth',
    ) as { authenticateUserToken: (token: string) => Promise<Omit<PlatformPrincipal, 'status'> | null> };
    const user = await authenticateUserToken(token);
    // 能走到这里账号必是在役；状态字段补上供 canAccessProfile 判档位归属。
    return user ? { ...user, status: 'active' } : null;
  } catch {
    return null;
  }
}

async function hasValidStudioSession(ctx: Koa.Context): Promise<boolean> {
  return (await studioSessionPrincipal(ctx)) !== null;
}

/** TCP 对端是否本机回环（127.0.0.0/8 / ::1 / ::ffff:127.x）。 */
function isLoopbackPeer(addr: string | undefined): boolean {
  if (!addr) return false;
  const lower = addr.trim().toLowerCase();
  if (lower === '::1') return true;
  if (lower.startsWith('127.')) return true;
  // IPv4-mapped IPv6（::ffff:127.0.0.1）
  return /^::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(lower);
}

/** 主机名（Host/Origin 的 hostname，去端口/方括号）是否本机回环名。 */
function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  let h = host.trim().toLowerCase();
  const bracket = /^\[([^\]]+)\]/.exec(h);
  if (bracket) h = bracket[1];
  else if (h !== '::1') h = h.split(':')[0];
  return h === 'localhost' || isLoopbackPeer(h);
}

/** 转发头里的客户端 IP（X-Forwarded-For 链 / RFC 7239 Forwarded 的 for=），无转发头 → 空。 */
function forwardedClients(ctx: { request?: { headers?: Record<string, string | string[] | undefined> } }): string[] {
  const headers = ctx.request?.headers ?? {};
  const out: string[] = [];
  const xff = headers['x-forwarded-for'];
  for (const entry of String(Array.isArray(xff) ? xff.join(',') : xff ?? '').split(',')) {
    if (entry.trim()) out.push(entry.trim());
  }
  const fwd = String(headers['forwarded'] ?? '');
  for (const m of fwd.matchAll(/for=("?\[?)([^\]";,]+)/gi)) {
    out.push(m[2].trim());
  }
  return out;
}

export function registerMatrixAuthRoutes(app: Koa) {
  const router = new Router({ prefix: '/api/matrix' });

  // 回环四闸共用守卫（gateway-credentials 与 profile-accounts 同信任域同闸——
  // spec 2026-11-13 matrix-account-switch 变更 2/3）。不过闸即写 403 响应并返回 false。
  //
  // 来源约束（S1，G3 加固）：此类路由挂在鉴权中间件之前、服务默认绑 0.0.0.0，不设约束则
  // 同网段任意主机都能取走长期 access_token 或档位账号清单。四道闸：
  //   ① TCP 对端 loopback——取 ctx.request.socket.remoteAddress（真实 TCP 对端）而非
  //      ctx.ip（可被 X-Forwarded-For 伪造）；
  //   ② 转发头闸：X-Forwarded-For/Forwarded 任一存在且含非回环客户端即 403——本机代理
  //      （vite dev）转发同机请求时客户端仍是回环（本机代理等价 loopback）；XFF 可被直连
  //      伪造，但直连非回环已被①挡下，本地进程与 gateway 同信任域；
  //   ③ Origin 白名单：带 Origin（浏览器跨源/DNS rebinding fetch）则须 localhost/127.x，
  //      无 Origin（curl/同源 GET）放行；
  //   ④ Host 白名单：Host 须回环名——挡 DNS rebinding 导航（Host=恶意域名但对端回环）。
  // dev:lan 多机取凭据被有意禁止：Host/Origin 非回环即 403，LAN 用户走手动登录。
  // 已知残余：upstream vite.config.ts createProxyConfig（:11-29）无 xfwd 且剥 origin/
  // referer、changeOrigin 改写 Host——经 vite dev 代理的请求与本机直连在后端不可区分，
  // dev:lan 下经 vite 代理路径的多机取凭据端到端禁止需代理侧加 xfwd 配合（上游只读，
  // 不在本仓改动面）。DNS rebinding 残余见③④。
  function guardLoopbackGatewayAccess(ctx: Koa.Context): boolean {
    const headers = ctx.request.headers ?? {};
    if (!isLoopbackPeer(ctx.request.socket?.remoteAddress)) {
      ctx.status = 403;
      ctx.body = { configured: false, reason: 'loopback_only' };
      return false;
    }
    if (forwardedClients(ctx).some((ip) => !isLoopbackHost(ip))) {
      ctx.status = 403;
      ctx.body = { configured: false, reason: 'forwarded_non_loopback' };
      return false;
    }
    const origin = headers['origin'] ? String(headers['origin']) : undefined;
    if (origin !== undefined) {
      let originHost: string | undefined;
      try { originHost = new URL(origin).hostname; } catch { originHost = undefined; }
      if (!isLoopbackHost(originHost)) {
        ctx.status = 403;
        ctx.body = { configured: false, reason: 'origin_not_allowed' };
        return false;
      }
    }
    const host = headers['host'] ? String(headers['host']) : undefined;
    if (host !== undefined && !isLoopbackHost(host)) {
      ctx.status = 403;
      ctx.body = { configured: false, reason: 'host_not_allowed' };
      return false;
    }
    return true;
  }

  // C2 自动登录：返回本机 gateway dotenv 的 Matrix 凭据三元组，供 Studio 免密自动登录。
  // 同一信任域（用户本机 gateway 与 Studio 同身份），brief-matrix-delivery 已服务端消费
  // 同源凭据；此处仅把三元组交客户端走既有 POST /api/auth/matrix-login（本就收 access_token
  // 而非密码）建立会话。无 gateway 凭据时返回 { configured:false }，客户端回落手动登录页。
  //
  // ?profile=<name>（账号切换器，spec 变更 3）：按名直取该档位 .env 三件套，不走
  // matrix-session 回落（session 是「最近登录」非「该档位」）；非法档位名 400（路径穿越
  // 防线），档位未配齐三件套 404。无参行为不变（凭据链：active .env → session 回落）。
  router.get('/gateway-credentials', async (ctx) => {
    if (!guardLoopbackGatewayAccess(ctx)) return;
    // 登录会话软闸：未持有有效 Studio 登录令牌时只回元数据（limited），不下发凭据
    const principal = await studioSessionPrincipal(ctx);
    const authed = principal !== null;

    // ctx.query 防御：真实 koa 恒有 query（querystring 解析产物），此处 ?? {} 兼容
    // 路由单测的裸 fakeCtx（见 routes.test.ts fakeCtx 构造）
    const profileQuery = (ctx.query ?? {} as Record<string, string>).profile;
    if (profileQuery !== undefined) {
      const profile = String(profileQuery);
      if (!isSafeProfileName(profile)) {
        ctx.status = 400;
        ctx.body = { configured: false, reason: 'invalid_profile_name' };
        return;
      }
      // 按名取他人档位的凭据等于拿到那个档位的 Matrix 身份：已登录的调用者须对该档位有归属
      //（超管或本人有授权的档位），越权直接 403 且不透露该档位是否配置。未登录维持软闸口径：
      // 200 只回元数据（会话过期是常态，不渲染成错误）。
      //（规格 2026-12-09-critical-retro-batch1-stop-loss 变更 5：此前只验档位名合法。）
      if (principal && !canAccessProfile(principal, profile)) {
        ctx.status = 403;
        ctx.body = { configured: false, reason: 'profile_forbidden' };
        return;
      }
      const env = readProfileMatrixEnv(profile);
      if (!env) {
        ctx.status = 404;
        ctx.body = { configured: false, reason: 'profile_not_configured' };
        return;
      }
      // 批二 D8 双形态：kind=password 时下发密码（客户端先密码登录换 token），
      // kind=token 时下发 token——均限回环闸内，与 active 链 token 下发同信任域。
      // 软闸未过（limited）时两种形态都不下发密钥材料，只回元数据。
      ctx.body = {
        configured: true,
        kind: env.kind,
        homeserverUrl: env.homeserverUrl,
        userId: env.userId,
        ...(!authed ? { limited: true } : env.kind === 'token' ? { accessToken: env.accessToken } : { password: env.password }),
      };
      return;
    }
    // 批二变更 2（规格 2026-12-10-retro-batch2-default-deny）：无参分支与 ?profile= 同判据——
    // 凭据链的 ① 是网关活动档位（resolveGatewayProfile）的 .env，②是全局单份的最近登录会话；
    // 两级都不是「调用者本人凭证」的证明，已登录调用者须对活动档位有归属，越权 403 且不透露配置形态。
    if (principal && !canAccessProfile(principal, resolveGatewayProfile())) {
      ctx.status = 403;
      ctx.body = { configured: false, reason: 'profile_forbidden' };
      return;
    }
    // 凭据链（run23 复盘根治）：①orchestrator profile .env（桌面单用户形态，
    // 原有语义）→ ②本机最近一次 matrix-login 会话 matrix-session.json（patch 012
    // 在 /api/auth/matrix-login 校验通过即落盘；SIM 多 profile 形态下 orchestrator
    // .env 不存在而会话文件在——交付案例等 matrix-js-sdk 面板此前因此恒空态）。
    // 两级同信任域（本机回环四闸已过），会话文件 0600 权限由 session-store 保证。
    const env = readGatewayMatrixEnv() ?? (() => {
      const sess = loadMatrixSession();
      if (!sess) return null;
      return {
        homeserverUrl: sess.homeserverUrl,
        accessToken: sess.accessToken,
        userId: sess.userId,
      };
    })();
    if (!env) {
      ctx.status = 404;
      ctx.body = { configured: false };
      return;
    }
    ctx.body = {
      configured: true,
      homeserverUrl: env.homeserverUrl,
      userId: env.userId,
      ...(!authed ? { limited: true } : { accessToken: env.accessToken }),
    };
  });

  // GET /api/matrix/profile-accounts（账号切换器，spec 2026-11-13 matrix-account-switch
  // 变更 2）：列出本机全部已配 Matrix 凭据三件套的 multiplex 档位。只回元数据
  // （profile/userId/homeserverUrl）不含 token——token 由切换动作按需经
  // gateway-credentials?profile= 获取（决策 D4）；不做在线 token 校验，失效在切换时
  // 经 matrix-login 暴露。回环四闸与 gateway-credentials 同源（守卫共用）。
  router.get('/profile-accounts', (ctx) => {
    if (!guardLoopbackGatewayAccess(ctx)) return;
    ctx.body = { accounts: listProfileMatrixAccounts() };
  });

  // GET /api/matrix/server-info：Matrix 部署地址单一事实源（spec 2026-10-20）。
  // 登录页预填 / 建号与邀请表单默认值 / element-web 入口共用。只暴露非敏感部署地址
  // （homeserver 本就显示在登录表单里），不涉凭据——故不设 gateway-credentials 的
  // 回环四闸：登录页在鉴权前、LAN 部署的浏览器同样需要它（决策 D4）。
  // elementWebAvailable（九点对账轮 P1-4）：element-web 静态面缺席是常态（参照
  // 实现不入仓），入口 URL 不构成可用承诺，消费方按 available:false fail-soft。
  router.get('/server-info', (ctx) => {
    ctx.body = { ...getMatrixServerInfo(), elementWebAvailable: elementWebDirExists() };
  });

  app.use(router.routes());
  app.use(router.allowedMethods());
}
