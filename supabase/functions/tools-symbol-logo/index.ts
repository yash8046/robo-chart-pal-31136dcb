// Logo proxy for heatmap / search tiles. Fetches an instrument logo from the
// upstream CDN server-side so the client never contacts a third-party host.
// GET only, aggressively cached at the edge. Keeps the request path on an
// allow-list so arbitrary upstream URLs cannot be loaded through this
// function.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';

const LOGO_BASE = () => Deno.env.get('SYMBOL_LOGO_BASE')?.trim() || 'https://s3-symbol-logo.tradingview.com';
const PATH_RE = /^[a-z0-9][a-z0-9._/-]{0,96}\.(svg|png|webp)$/i;
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

type CacheEntry = { at: number; bytes: Uint8Array; contentType: string };
const cache = new Map<string, CacheEntry>();
const MEM_TTL = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 512;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  const url = new URL(req.url);
  const path = url.searchParams.get('path')?.trim();
  if (!path || !PATH_RE.test(path)) return new Response('Bad path', { status: 400, headers: corsHeaders });
  const key = path.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < MEM_TTL) return imageResponse(hit.bytes, hit.contentType, 'HIT');
  try {
    const base = LOGO_BASE();
    const res = await fetch(`${base}/${path}`, { headers: { 'User-Agent': BROWSER_UA, Accept: 'image/*', Referer: 'https://www.tradingview.com/' }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) return new Response('Not found', { status: res.status === 404 ? 404 : 502, headers: corsHeaders });
    const contentType = res.headers.get('content-type') ?? 'image/png';
    if (!contentType.startsWith('image/')) return new Response('Bad response', { status: 502, headers: corsHeaders });
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > 256 * 1024) return new Response('Too large', { status: 502, headers: corsHeaders });
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    cache.set(key, { at: Date.now(), bytes, contentType });
    return imageResponse(bytes, contentType, 'MISS');
  } catch {
    return new Response('Upstream unavailable', { status: 502, headers: corsHeaders });
  }
});

function imageResponse(bytes: Uint8Array, contentType: string, cacheStatus: 'HIT' | 'MISS'): Response {
  return new Response(bytes, { status: 200, headers: { ...corsHeaders, 'Content-Type': contentType, 'Cache-Control': 'public, max-age=86400, s-maxage=86400, immutable', 'X-Cache': cacheStatus } });
}
