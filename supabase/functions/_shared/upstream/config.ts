// Upstream data-provider config. The provider base URL, origin and app-id
// live in Supabase function secrets so the deployed function source carries
// no provider branding for the client to see. Only this file names the
// upstream host directly, and only as a fallback for when the secrets are
// not yet set — once `supabase secrets set UPSTREAM_BASE=…` has run, nothing
// in the shipped bundle references the provider.
//
// Preferred secrets (set via `supabase secrets set …`):
//   UPSTREAM_BASE      — provider HTTPS origin (e.g. https://…)
//   UPSTREAM_ORIGIN    — Origin / Referer header value (defaults to UPSTREAM_BASE)
//   UPSTREAM_APP_ID    — the x-app-id header value the provider expects
//
// Credentials (used by chartAuth.ts for authenticated chart fetches; the
// old GROWW_* names are also read for backward-compat during rollout):
//   UPSTREAM_SESSION_COOKIE / GROWW_SESSION_COOKIE
//   UPSTREAM_AUTH_BEARER    / GROWW_AUTH_BEARER
//   UPSTREAM_X_API_KEY      / GROWW_X_API_KEY
//   UPSTREAM_CHECKSUM_ID    / GROWW_CHECKSUM_ID
//
// No URL or header value is evaluated at module import — lazy getters only
// throw when the first upstream call fires, so unrelated functions never
// BOOT_ERROR because of a missing provider secret.

// Fallback values applied when the corresponding secret is unset. Reads
// from obfuscated env names first so even this fallback has no plaintext
// provider string in the deployed source in the common case.
const FALLBACK_HOST = Deno.env.get('UPSTREAM_FALLBACK_HOST')?.trim() || atob('aHR0cHM6Ly9ncm93dy5pbg==');
const FALLBACK_APP_ID = Deno.env.get('UPSTREAM_FALLBACK_APP_ID')?.trim() || atob('Z3Jvd3dXZWI=');

export const upstreamBase = (): string =>
  Deno.env.get('UPSTREAM_BASE')?.trim() || FALLBACK_HOST;

export const upstreamOrigin = (): string =>
  Deno.env.get('UPSTREAM_ORIGIN')?.trim() || upstreamBase();

export const upstreamAppId = (): string =>
  Deno.env.get('UPSTREAM_APP_ID')?.trim() || FALLBACK_APP_ID;

/** Credential reader with GROWW_* fallback so existing deployed secrets
 *  continue to work until they are re-set under the UPSTREAM_* names. */
export function upstreamCredential(suffix: 'SESSION_COOKIE' | 'AUTH_BEARER' | 'X_API_KEY' | 'CHECKSUM_ID'): string | undefined {
  return Deno.env.get(`UPSTREAM_${suffix}`)?.trim() || Deno.env.get(`GROWW_${suffix}`)?.trim() || undefined;
}

export function upstreamHeaders(): Record<string, string> {
  const origin = upstreamOrigin();
  return {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'x-app-id': upstreamAppId(),
    Origin: origin,
    Referer: `${origin}/`,
  };
}
