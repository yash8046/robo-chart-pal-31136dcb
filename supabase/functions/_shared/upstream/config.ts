// Upstream data-provider config. The provider base URL, origin and app-id all
// live in Supabase function secrets so the deployed function source carries
// no provider branding and the names can be changed centrally.
//
// Env vars (set as function secrets):
//   UPSTREAM_BASE      — e.g. https://groww.in
//   UPSTREAM_ORIGIN    — same, used for the Origin / Referer headers
//   UPSTREAM_APP_ID    — the x-app-id header value (e.g. growwWeb)
//
// All three default to the current production values so existing deployments
// keep working when the secrets are unset.

export const UPSTREAM_BASE = Deno.env.get('UPSTREAM_BASE')?.trim() || 'https://groww.in';
export const UPSTREAM_ORIGIN = Deno.env.get('UPSTREAM_ORIGIN')?.trim() || UPSTREAM_BASE;
export const UPSTREAM_APP_ID = Deno.env.get('UPSTREAM_APP_ID')?.trim() || 'growwWeb';

export const UPSTREAM_HEADERS: Readonly<Record<string, string>> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'x-app-id': UPSTREAM_APP_ID,
  Origin: UPSTREAM_ORIGIN,
  Referer: `${UPSTREAM_ORIGIN}/`,
};
