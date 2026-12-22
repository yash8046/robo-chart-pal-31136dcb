// Index / sector heat-map tiles (NSE + BSE). Uses Moneycontrol
// category-wise-list, which returns one row per index/sector with advance /
// decline counts and change%, matching what ZeroStake's "market heatmap"
// renders. Returns a typed unavailable state on provider outage.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { authenticateRequest, enforceLimits } from '../_shared/edgeGuard.ts';
import { fetchSectorHeatmap, type HeatmapGroup, type ThirdPartyError } from '../_shared/upstream/thirdParty.ts';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const Body = z.object({ exchange: z.enum(['NSE', 'BSE', 'BOTH']).optional() });

type CacheEntry = { at: number; groups: HeatmapGroup[] };
const cache = new Map<string, CacheEntry>();
const TTL_MS = 90 * 1000;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const auth = await authenticateRequest(req, corsHeaders);
  if (!auth.userId || auth.error) return auth.error ?? json({ error: 'Sign in required' }, 401);
  if (await enforceLimits([{ scope: 'tools-heatmap', key: auth.userId, max: 30, windowSeconds: 60 }])) return json({ error: 'Try again shortly' }, 429);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: 'Invalid exchange' }, 400);
  const exchange = parsed.data.exchange ?? 'NSE';
  const hit = cache.get(exchange);
  if (hit && Date.now() - hit.at < TTL_MS) return json({ status: 'ok', exchange, groups: hit.groups, sourceAt: new Date(hit.at).toISOString(), cached: true });
  try {
    const groups = await fetchSectorHeatmap(exchange);
    if (!groups.length) return json({ status: 'unavailable', exchange, message: 'No heatmap data returned.', groups: hit?.groups ?? [] });
    cache.set(exchange, { at: Date.now(), groups });
    return json({ status: 'ok', exchange, groups, sourceAt: new Date().toISOString(), cached: false });
  } catch (e) {
    const err = (e && typeof e === 'object' && 'kind' in e) ? e as ThirdPartyError : { kind: 'unavailable' as const, message: e instanceof Error ? e.message : 'Source unavailable.' };
    return json({ status: 'unavailable', exchange, message: err.message, groups: hit?.groups ?? [] });
  }
});
