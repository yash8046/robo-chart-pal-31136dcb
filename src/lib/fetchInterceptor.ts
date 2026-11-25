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
import { needsSyncPolicyHeader, SYNC_POLICY_HEADER, SYNC_POLICY_VALUE } from '@/lib/cloudSyncPolicy';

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
    const isVersionCheck = url.includes('/functions/v1/version-check');

    let nextInit = init;
    if (isVersionCheck) {
      const baseHeaders = appVersionHeaders();
      const headers = new Headers(init.headers || (typeof input !== 'string' && !(input instanceof URL) ? (input as Request).headers : undefined));
      for (const [k, v] of Object.entries(baseHeaders)) headers.set(k, v);
      nextInit = { ...init, headers };
    } else if (needsSyncPolicyHeader(url)) {
      // Database calls accept any header; this marks the local-first version
      // so the database applies the subscription sync rule (older versions don't send it).
      const headers = new Headers(init.headers || (typeof input !== 'string' && !(input instanceof URL) ? (input as Request).headers : undefined));
      headers.set(SYNC_POLICY_HEADER, SYNC_POLICY_VALUE);
      nextInit = { ...init, headers };
    }

    let response: Response;
    try {
      response = await originalFetch(input as any, nextInit);
    } catch (err) {
      throw err;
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
