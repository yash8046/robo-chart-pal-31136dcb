// fno-span-margin: public endpoint the client calls to display SPAN+exposure
// on the order ticket. Server-side position opening also uses the same
// methodology via `_shared/options/spanMargin.ts` so the displayed number
// and the actually-blocked amount agree.

import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { marginForBasket } from '../_shared/options/spanMargin.ts';

const LegSchema = z.object({
  exchange: z.enum(['NFO', 'BFO', 'MCX', 'CDS']),
  product: z.enum(['OPT', 'FUT']),
  scrip: z.string().min(1).max(40),
  option_type: z.enum(['CE', 'PE']).optional(),
  strike_price: z.number().positive().max(1_000_000).optional(),
  qty: z.number().int().positive().max(1_000_000),
  trade: z.enum(['buy', 'sell']),
  // Upstox lookup needs the full ISO expiry (day resolution). Legacy
  // scrip encoding only has YY+MON. Optional so pre-redeploy clients
  // still hit cache paths; new clients supply both.
  symbol: z.string().min(1).max(32).optional(),
  expiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const BodySchema = z.object({ legs: z.array(LegSchema).min(1).max(8) });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: z.infer<typeof BodySchema>;
  try { body = BodySchema.parse(await req.json()); }
  catch (e) { return json({ error: 'bad_request', detail: (e as Error).message }, 400); }

  // One basket POST so Zerodha applies spread benefit for defined-risk
  // structures (bear-call, iron condor) — summing per-leg calls would
  // over-state margin for spreads by many multiples.
  const basket = await marginForBasket(body.legs);
  const empty = { span: 0, exposure: 0, spread: 0, total: 0, net_option_value: 0 };
  return json({
    total: basket.result?.total ?? empty,
    per_leg: basket.result?.per_leg ?? body.legs.map(() => null),
    stale: basket.stale,
    as_of: basket.at,
    source: 'upstox_span',
    _v: 'basket-v4',
  });
});
