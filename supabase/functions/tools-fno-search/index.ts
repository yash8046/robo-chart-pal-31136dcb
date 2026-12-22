// F&O instrument search. Server-side only: searches the authoritative
// fno_instrument_specs table (indices + stock F&O + commodity F&O) first,
// then falls back to Groww's public search for broader coverage. Deep-links
// in /fno?tab=chain&underlying=... use the returned underlying.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { adminClient, authenticateRequest, enforceLimits } from '../_shared/edgeGuard.ts';
import { fetchGrowwSearch, type ThirdPartyError } from '../_shared/upstream/thirdParty.ts';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const Body = z.object({ query: z.string().trim().min(1).max(64), limit: z.number().int().min(1).max(50).optional() });

interface InstrumentRow { underlying: string; display_name?: string | null; segment?: string | null; exchange?: string | null; lot_size?: number | null; underlying_yahoo?: string | null; }
interface SearchHit { underlying: string; name: string; segment: string; exchange: string; lotSize: number | null; yahoo: string | null; logoUrl: string | null; source: 'local' | 'groww'; score: number; }

const LOCAL_SUFFICIENT = 8; // only call upstream if local coverage is thin

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const auth = await authenticateRequest(req, corsHeaders);
  if (!auth.userId || auth.error) return auth.error ?? json({ error: 'Sign in required' }, 401);
  if (await enforceLimits([{ scope: 'tools-fno-search', key: auth.userId, max: 60, windowSeconds: 60 }])) return json({ error: 'Try again shortly' }, 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'Invalid query' }, 400);
  const q = parsed.data.query.toUpperCase();
  const limit = parsed.data.limit ?? 20;

  const local = await searchLocal(q);
  const byUnderlying = new Map<string, SearchHit>();
  for (const h of local) byUnderlying.set(h.underlying, h);

  let upstreamError: string | null = null;
  if (local.length < LOCAL_SUFFICIENT) {
    try {
      const upstream = await fetchGrowwSearch(parsed.data.query);
      for (const g of upstream) {
        const existing = byUnderlying.get(g.underlying);
        if (existing) {
          if (!existing.logoUrl && g.logoUrl) existing.logoUrl = g.logoUrl;
          continue;
        }
        byUnderlying.set(g.underlying, {
          underlying: g.underlying,
          name: g.name,
          segment: g.entityType === 'Index' ? 'INDEX' : g.entityType === 'OPTION_CHAIN' ? 'OPT' : 'EQ',
          exchange: g.nse ? 'NSE' : g.bse ? 'BSE' : 'NSE',
          lotSize: null,
          yahoo: g.nse ? `${g.nse}.NS` : null,
          logoUrl: g.logoUrl,
          source: 'groww',
          score: scoreMatch(q, g.underlying, g.name) - 50,  // nudge below local matches
        });
      }
    } catch (e) {
      upstreamError = (e && typeof e === 'object' && 'kind' in e) ? (e as ThirdPartyError).message : (e instanceof Error ? e.message : 'Upstream unavailable.');
    }
  }

  const hits = [...byUnderlying.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  return json({ status: 'ok', hits, localCount: local.length, usedUpstream: local.length < LOCAL_SUFFICIENT, upstreamError });
});

async function searchLocal(q: string): Promise<SearchHit[]> {
  const admin = adminClient();
  const { data, error } = await admin.from('fno_instrument_specs').select('underlying,display_name,segment,exchange,lot_size,underlying_yahoo').eq('is_active', true).or(`underlying.ilike.%${q}%,display_name.ilike.%${q}%`).limit(200);
  if (error) return [];
  return ((data as InstrumentRow[]) ?? []).map(r => ({
    underlying: r.underlying,
    name: r.display_name ?? r.underlying,
    segment: r.segment ?? 'EQ',
    exchange: r.exchange ?? 'NSE',
    lotSize: r.lot_size ?? null,
    yahoo: r.underlying_yahoo ?? null,
    logoUrl: null,
    source: 'local' as const,
    score: scoreMatch(q, r.underlying, r.display_name ?? ''),
  }));
}

function scoreMatch(q: string, underlying: string, name: string): number {
  const u = underlying.toUpperCase(), n = name.toUpperCase();
  if (u === q) return 1000;
  if (u.startsWith(q)) return 500 - u.length;
  if (n.startsWith(q)) return 400 - n.length;
  if (u.includes(q)) return 300 - u.indexOf(q);
  if (n.includes(q)) return 200 - n.indexOf(q);
  return 0;
}
