import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { authenticateRequest, rateLimitCheck } from '../_shared/edgeGuard.ts';
import { fetchFnoSnapshot } from './quotes.ts';
import { resolveFnoLive } from './result.ts';

const Body = z.object({ underlying: z.enum(['NIFTY', 'BANKNIFTY']), kind: z.enum(['futures', 'options']) });
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  const auth = await authenticateRequest(req, corsHeaders);
  if (auth.error || !auth.userId) return auth.error ?? respond({ error: 'Sign in required.' }, 401);
  try {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return respond({ error: 'Invalid contract request.' }, 400);
    const limit = await rateLimitCheck({ scope: 'fno-live', key: auth.userId, max: 10, windowSeconds: 60 });
    if (!limit.allowed) return respond({ error: 'Wait a moment before refreshing.' }, 429);
    return respond(await resolveFnoLive(() => fetchFnoSnapshot(parsed.data.underlying, parsed.data.kind)));
  } catch {
    console.error('[fno-live] Request processing failed');
    return respond({ error: 'Could not process this request. Please retry.' }, 500);
  }
});