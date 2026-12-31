// SabkaSplit — Cloudflare Worker (API) + Static Assets (frontend in /public).
// Bindings: DB (D1), ASSETS.
// Secrets (Worker secrets, kabhi chat/code me nahi):
//   GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET — Google sign-in ke liye.
//     Dono set hon tabhi Google button active hota hai; warna frontend
//     "Google login jald aa raha hai" dikhata hai, toota error kabhi nahi.
//   TURNSTILE_SITE_KEY + TURNSTILE_SECRET — dono set hon tabhi signup/login/
//     recover/forgot par captcha lazmi; ek akela set ho to captcha inactive.
//   ADMIN_EMAILS — owner-only Admin page ke liye comma-separated login
//     emails. Secret setting me rakho; code/GitHub me kabhi mat likho.
//     Set na ho to Admin kisi ko nahi dikhta aur API 403 deti hai.
//   VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (JWK JSON) + VAPID_SUBJECT —
//     Web Push ke liye. Teeno set hon tabhi phone notification active;
//     private key kabhi code/chat me nahi (scripts/generate-vapid.mjs).
//   BREVO_API_KEY + EMAIL_FROM — zero-cost email verification + password
//     reset (Brevo free 300/day, single verified sender, domain nahi
//     chahiye; free-mail sender ka visible From @brevosend.com ho jata
//     hai). RESEND_API_KEY + RESEND_FROM bhi chalta hai (domain ke baad).
//     Dono me se koi ek jodi set ho tabhi email verification/reset
//     active; warna UI saaf bolta hai ki active nahi, recovery code hai.
import { bad, cleanupInactiveAccounts, currentUser, json } from './core.js';
import { appConfig } from './config.js';
import { ensureUsername } from './users.js';
import { handlePublicAuthRoutes } from './routes-auth.js';
import { handleAccountRoutes } from './routes-account.js';
import { handleSocialRoutes } from './routes-social.js';
import { handleCashbookRoutes } from './routes-cashbook.js';
import { handleListRoutes } from './routes-lists.js';
import { handleImportRoutes } from './routes-import.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Android TWA (Bubblewrap) Digital Asset Links — app aur site ek hi
    // malik ke hain, isiliye app me browser URL bar nahi dikhta.
    if (url.pathname === '/.well-known/assetlinks.json') {
      return json([{
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.travelkhata.app',
          sha256_cert_fingerprints: ['29:FD:A4:84:30:C5:56:1B:1E:45:22:B6:34:04:20:0B:C5:E3:55:D7:C2:D7:A8:40:79:18:10:E0:55:BB:00:A9'],
        },
      }], 200, { 'cache-control': 'public, max-age=3600' });
    }
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url, ctx);
      } catch (err) {
        return json({ error: 'Server error: ' + (err.message || 'unknown') }, 500);
      }
    }
    if (env.ASSETS) {
      const res = await env.ASSETS.fetch(request);
      const h = new Headers(res.headers);
      h.set('x-content-type-options', 'nosniff');
      h.set('x-frame-options', 'DENY');
      h.set('referrer-policy', 'strict-origin-when-cross-origin');
      h.set('permissions-policy', 'camera=(self), microphone=(), geolocation=()');
      h.set('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.jsdelivr.net https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://cdn.jsdelivr.net https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; worker-src 'self' blob: https://cdn.jsdelivr.net; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
      // Update kabhi stale cache me na atke: SW + HTML hamesha revalidate,
      // versioned JS/CSS (?v=ss-...) lambe samay tak cache ho sakte hain.
      if (url.pathname === '/sw.js') {
        h.set('cache-control', 'no-cache, no-store, must-revalidate');
        h.set('service-worker-allowed', '/');
      } else if (url.pathname === '/' || url.pathname.endsWith('.html') || url.pathname === '/manifest.webmanifest') {
        h.set('cache-control', 'no-cache, must-revalidate');
      } else if (url.searchParams.has('v')) {
        h.set('cache-control', 'public, max-age=31536000, immutable');
      }
      return new Response(res.body, { status: res.status, headers: h });
    }
    return new Response('SabkaSplit API is running. Frontend assets binding missing.', { status: 200 });
  },
  // Daily cron (wrangler.toml [triggers]): delete accounts inactive for
  // 2 years. Set INACTIVE_CLEANUP_DRY_RUN=1 to only count candidates.
  async scheduled(event, env, ctx) {
    const job = cleanupInactiveAccounts(env, {
      dryRun: String(env.INACTIVE_CLEANUP_DRY_RUN || '') === '1',
    });
    if (ctx?.waitUntil) ctx.waitUntil(job);
    return job;
  },
};


async function handleApi(request, env, url, ctx) {
  const path = url.pathname;
  const method = request.method;
  const body = ['POST', 'PATCH', 'DELETE'].includes(method) ? await request.json().catch(() => ({})) : {};
  const routeCtx = { request, env, url, ctx, path, method, body, me: null };

  const publicResponse = await handlePublicAuthRoutes(routeCtx);
  if (publicResponse) return publicResponse;

  let me = await currentUser(request, env);
  if (!me) {
    if (path === '/api/bootstrap' && method === 'GET') {
      return json({ error: 'Please log in first', ...appConfig(env) }, 401);
    }
    return bad('Please log in first', 401);
  }
  me = await ensureUsername(env, me);
  routeCtx.me = me;

  for (const handler of [handleAccountRoutes, handleImportRoutes, handleSocialRoutes, handleCashbookRoutes, handleListRoutes]) {
    const response = await handler(routeCtx);
    if (response) return response;
  }
  return bad('Not found', 404);
}
