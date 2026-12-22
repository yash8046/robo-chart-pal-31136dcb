// FII/DII institutional flow for the Tools tab. Cash + F&O segments return
// different fields (cash: buy/sell/net; F&O: index/stock futures+options
// net), both shapes normalized by _shared/upstream/thirdParty.ts.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { authenticateRequest, enforceLimits } from '../_shared/edgeGuard.ts';
import { fetchFiiDiiCash, fetchFiiDiiFno, type CashFlow, type FnoFlow, type ThirdPartyError } from '../_shared/upstream/thirdParty.ts';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const Body = z.object({ segment: z.enum(['cash', 'fno']) });

type CacheEntry = { at: number; rows: CashFlow[] | FnoFlow[] };
const cache = new Map<'cash' | 'fno', CacheEntry>();
const TTL_MS = 10 * 60 * 1000;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const auth = await authenticateRequest(req, corsHeaders);
  if (!auth.userId || auth.error) return auth.error ?? json({ error: 'Sign in required' }, 401);
  if (await enforceLimits([{ scope: 'tools-dii-fii', key: auth.userId, max: 30, windowSeconds: 60 }])) return json({ error: 'Try again shortly' }, 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'Invalid segment' }, 400);
  const segment = parsed.data.segment;
  const hit = cache.get(segment);
  if (hit && Date.now() - hit.at < TTL_MS) return json({ status: 'ok', segment, rows: hit.rows, sourceAt: new Date(hit.at).toISOString(), cached: true });
  try {
    const rows = segment === 'cash' ? await fetchFiiDiiCash() : await fetchFiiDiiFno();
    if (!rows.length) return json({ status: 'unavailable', segment, message: 'No flow data returned.', rows: hit?.rows ?? [] });
    cache.set(segment, { at: Date.now(), rows });
    return json({ status: 'ok', segment, rows, sourceAt: new Date().toISOString(), cached: false });
  } catch (e) {
    const err = (e && typeof e === 'object' && 'kind' in e) ? e as ThirdPartyError : { kind: 'unavailable' as const, message: e instanceof Error ? e.message : 'Source unavailable.' };
    return json({ status: 'unavailable', segment, message: err.message, rows: hit?.rows ?? [] });
  }
});
