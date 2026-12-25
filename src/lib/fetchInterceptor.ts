// Global fetch interceptor — zero-trust update enforcement.
//
// On EVERY outbound request, we inject x-app-version/x-app-build/x-app-platform
// headers so the backend can decide whether to allow or block the call.
//
// If the server responds with HTTP 426 (Upgrade Required), we mark the update
// store as server-blocked. The mandatory UpdateGate will then render and block
// every protected route immediately.
//
// This file is initialised once at boot from `src/main.tsx`.

import { appVersionHeaders } from '@/lib/appVersion';
import { useUpdateStore } from '@/stores/updateStore';
import { trackUpdateEvent } from '@/lib/updateAnalytics';
import { APP_PROXY_BASE } from '@/lib/appProxyBase';
import { isCriticalRequest } from '@/lib/criticalRequests';
import { fetchWithin, requestLimit } from '@/lib/requestLimits';
import { beginCriticalAction, endCriticalAction } from '@/services/adDecisionEngine';

const PROXY_BASE = APP_PROXY_BASE;
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '');

// Rewrites any direct Supabase Edge Function call to go through the Cloudflare
// Worker at api.algoinsight.in. Keeps the installed bundle from ever naming the
// oeizvgtxbhpjleqisiee subdomain on the wire. Only touches `/functions/v1/*` —
// auth, realtime, PostgREST and storage endpoints stay on Supabase because
// they need the project subdomain for session routing, websocket channels and
// RLS. Returns the original URL when rewriting isn't applicable. APP_PROXY_BASE
// is empty on localhost so dev hits Supabase directly — see appProxyBase.ts.
function rewriteToWorker(url: string): string {
  if (!PROXY_BASE || !SUPABASE_URL) return url;
  const functionsPrefix = `${SUPABASE_URL}/functions/v1/`;
  if (url.startsWith(functionsPrefix)) {
    const rest = url.slice(functionsPrefix.length); // "seed-logo?foo=1" or "seed-logo"
    return `${PROXY_BASE}/fn/${rest}`;
  }
  return url;
}

let installed = false;

export function installFetchInterceptor() {
  if (installed) return;
  installed = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    // Only inject our headers on calls that look like Supabase / our backend.
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url;

    // Only inject version headers on calls to OUR version-check endpoint.
    //
    // Why narrow: each Supabase Edge Function hard-codes its
    // `Access-Control-Allow-Headers` list. Adding `x-app-*` to a function
    // that doesn't advertise those headers makes the browser block the
    // request after CORS preflight — which broke market-movers,
    // yahoo-finance and everything else (empty movers, $0 prices). Only
    // version-check is configured to accept these headers. Server-side
    // enforcement still works: version-check returns 426 → UpdateGate
    // blocks the entire UI.
    const isVersionCheck = url.includes('/functions/v1/version-check') || url.includes('/fn/version-check');

    // Route every /functions/v1/<name> call through api.algoinsight.in/fn/<name>
    // so the Supabase subdomain never shows up on the wire. The Worker allows
    // our wider CORS envelope (x-app-* included) so adding version headers to
    // version-check no longer breaks preflight.
    const rewrittenUrl = rewriteToWorker(url);
    const didRewrite = rewrittenUrl !== url;

    let nextInit = init;
    let nextInput: RequestInfo | URL = input;
    if (didRewrite) {
      // For Request objects, construct a new one at the rewritten URL carrying
      // the same body/headers/method; string/URL inputs just swap in-place.
      if (typeof input === 'string' || input instanceof URL) {
        nextInput = rewrittenUrl;
      } else {
        try { nextInput = new Request(rewrittenUrl, input as Request); }
        catch { nextInput = rewrittenUrl; nextInit = { ...init, method: (input as Request).method }; }
      }
    }
    if (isVersionCheck) {
      const baseHeaders = appVersionHeaders();
      const headers = new Headers(nextInit.headers || (typeof nextInput !== 'string' && !(nextInput instanceof URL) ? (nextInput as Request).headers : undefined));
      for (const [k, v] of Object.entries(baseHeaders)) headers.set(k, v);
      nextInit = { ...nextInit, headers };
    }

    const method = init.method ?? (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET');
    const limit = requestLimit(url, method, init.body);
    const critical = isCriticalRequest(url, init.body);
    if (critical) beginCriticalAction();
    let response: Response;
    try {
      response = limit === null
        ? await originalFetch(nextInput as any, nextInit)
        : await fetchWithin(originalFetch, nextInput, nextInit, limit);
    } finally {
      if (critical) endCriticalAction();
    }

    if (response.status === 426) {
      // Read once, then return a clone so the caller can still consume.
      try {
        const cloned = response.clone();
        const data: any = await cloned.json().catch(() => ({}));
        useUpdateStore.getState().markServerBlocked({
          minimum_supported_build: data?.minimum_supported_build,
          build_number: data?.latest_build,
          update_type: data?.update_type || 'mandatory',
          store_url: data?.store_url || '',
          release_notes: data?.release_notes || '',
        } as any);
        trackUpdateEvent('backend_update_rejection', {
          latest_build: data?.latest_build ?? null,
          update_type: data?.update_type ?? 'mandatory',
          metadata: { url },
        });
      } catch { /* swallow */ }
    }

    return response;
  };
}
