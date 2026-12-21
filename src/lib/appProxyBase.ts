// Single source of truth for whether this build should route Supabase edge
// function calls through the Cloudflare Worker at api.algoinsight.in.
//
// When VITE_MARKET_API_BASE is set, the Worker fronts every /functions/v1/*
// call so the installed bundle never names the Supabase subdomain on the
// wire. It costs ~3-4 seconds of cold latency per call (the Worker proxies
// to Supabase; both pay cold-start).
//
// On localhost (vite dev / preview server), we DISABLE the rewrite. On first
// boot ~10 hooks fire fetches in parallel (indices, onboarding, admin role,
// gamification, fno quote, version-check …). Through the Worker they queue
// behind the browser's 6-concurrent-per-origin cap and some time out as
// "Failed to fetch"; direct Supabase is ~1.3 s cold, ~200 ms warm, and the
// Supabase JS client adds no extra hop. Installed/production builds still
// route through the Worker.
const RAW = (import.meta.env.VITE_MARKET_API_BASE as string | undefined)?.replace(/\/$/, '');

const IS_LOCAL_DEV =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === '[::1]' ||
    window.location.hostname.endsWith('.localhost'));

/** Worker base URL to prepend to `/fn/<name>`, `/live`, `/indices`,
 *  `/span-margin`, etc. Empty string on localhost dev so every client talks
 *  direct to Supabase instead of the slow proxy. */
export const APP_PROXY_BASE: string = IS_LOCAL_DEV ? '' : (RAW ?? '');
