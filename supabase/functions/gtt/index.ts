// GTT (good-till-triggered) practice orders. Server-authoritative: every field is
// validated here, the client never sets status, and triggers are evaluated by gtt-eval.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { adminClient, authenticateRequest, rateLimitCheck } from '../_shared/edgeGuard.ts';
import { findInstrument, instrumentForExpiry, isInstrumentActive } from '../_shared/options/instruments.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const Price = z.number().positive().max(10_000_000);
const Leg = z.object({
  instrument: z.string().min(1).max(20),
  expiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(['option', 'future']),
  optionType: z.enum(['CE', 'PE']).optional(),
  strike: z.number().positive().max(1_000_000).optional(),
  side: z.enum(['buy', 'sell']),
  lots: z.number().int().min(1).max(50),
  triggerPrice: Price,
  triggerDir: z.enum(['above', 'below']),
  limitPrice: Price.optional(),
  orderType: z.enum(['limit', 'market']),
  exit: z.boolean().optional(),
});
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), leg: Leg, oco: Leg.optional(), expiresAt: z.string().datetime().optional() }),
  z.object({ action: z.literal('modify'), gttId: z.string().uuid(), patch: z.object({ triggerPrice: Price.optional(), triggerDir: z.enum(['above', 'below']).optional(), limitPrice: Price.optional(), orderType: z.enum(['limit', 'market']).optional(), lots: z.number().int().min(1).max(50).optional(), expiresAt: z.string().datetime().optional() }) }),
  z.object({ action: z.literal('cancel'), gttId: z.string().uuid().optional(), groupId: z.string().uuid().optional() }),
  z.object({ action: z.literal('list') }),
]);

const DEFAULT_EXPIRY_DAYS = 30;

function legRow(userId: string, groupId: string, gttType: 'single' | 'oco', leg: z.infer<typeof Leg>, lotSize: number, expiresAt: string) {
  return {
    user_id: userId, group_id: groupId, gtt_type: gttType,
    instrument: leg.instrument, expiry: leg.expiry, kind: leg.kind,
    option_type: leg.kind === 'option' ? leg.optionType ?? null : null,
    strike: leg.kind === 'option' ? leg.strike ?? null : null,
    side: leg.side, lots: leg.lots, lot_size: lotSize,
    trigger_price: leg.triggerPrice, trigger_dir: leg.triggerDir,
    limit_price: leg.orderType === 'limit' ? leg.limitPrice ?? null : null,
    order_type: leg.orderType, status: 'active', expires_at: expiresAt,
    ...(leg.exit ? { last_reason: null } : {}),
  };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const auth = await authenticateRequest(req, corsHeaders);
  if (auth.error || !auth.userId) return auth.error ?? respond({ error: 'Sign in required.' }, 401);
  const userId = auth.userId;
  try {
    const limit = await rateLimitCheck({ scope: 'gtt', key: userId, max: 60, windowSeconds: 60 });
    if (!limit.allowed) return respond({ error: 'Too many requests. Wait a moment.' }, 429);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return respond({ error: 'Invalid request.', details: parsed.error.flatten().fieldErrors }, 400);
    const body = parsed.data;
    const admin = adminClient();

    if (body.action === 'list') {
      const { data, error } = await admin.from('gtt_orders').select('*').eq('user_id', userId)
        .order('status', { ascending: true }).order('created_at', { ascending: false }).limit(100);
      if (error) throw new Error('GTT orders could not be loaded.');
      const rows = data ?? [];
      rows.sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1));
      return respond({ gtts: rows });
    }

    const flags = await admin.from('feature_flags').select('key,enabled,value').in('key', ['gtt_enabled', 'gtt_trading_kill', 'gtt_max_active_per_user']);
    const byKey = new Map((flags.data ?? []).map((r: { key: string }) => [r.key, r] as const));
    const flagOn = (k: string, fallback: boolean) => (byKey.get(k) as { enabled?: boolean } | undefined)?.enabled ?? fallback;
    if (!flagOn('gtt_enabled', true)) return respond({ error: 'GTT orders are turned off right now.', code: 'gtt_disabled' }, 403);

    if (body.action === 'cancel') {
      if (!body.gttId && !body.groupId) return respond({ error: 'gttId or groupId is required.' }, 400);
      // Cancelling any OCO leg cancels the whole group.
      let q = admin.from('gtt_orders').update({ status: 'cancelled', last_reason: 'user' }).eq('user_id', userId).eq('status', 'active');
      q = body.groupId ? q.eq('group_id', body.groupId) : q.eq('id', body.gttId!);
      const { data, error } = await q.select('id,group_id');
      if (error) throw new Error('GTT could not be cancelled.');
      if (!data?.length) return respond({ error: 'No active GTT found.', code: 'gtt_not_active' }, 409);
      if (!body.groupId && data[0].group_id) {
        await admin.from('gtt_orders').update({ status: 'cancelled', last_reason: 'oco_sibling_cancelled' })
          .eq('user_id', userId).eq('group_id', data[0].group_id).eq('status', 'active');
      }
      return respond({ ok: true });
    }

    if (flagOn('gtt_trading_kill', false)) return respond({ error: 'New GTT orders are paused right now.', code: 'trading_paused' }, 423);

    if (body.action === 'modify') {
      const patch: Record<string, unknown> = {};
      if (body.patch.triggerPrice !== undefined) patch.trigger_price = body.patch.triggerPrice;
      if (body.patch.triggerDir !== undefined) patch.trigger_dir = body.patch.triggerDir;
      if (body.patch.limitPrice !== undefined) patch.limit_price = body.patch.limitPrice;
      if (body.patch.orderType !== undefined) patch.order_type = body.patch.orderType;
      if (body.patch.lots !== undefined) patch.lots = body.patch.lots;
      if (body.patch.expiresAt !== undefined) patch.expires_at = body.patch.expiresAt;
      if (!Object.keys(patch).length) return respond({ error: 'Nothing to change.' }, 400);
      const { data, error } = await admin.from('gtt_orders').update(patch)
        .eq('id', body.gttId).eq('user_id', userId).eq('status', 'active').select('id');
      if (error) return respond({ error: error.message.includes('gtt_') ? 'Invalid GTT values.' : 'GTT could not be updated.' }, 400);
      if (!data?.length) return respond({ error: 'Only active GTTs can be modified.', code: 'gtt_not_active' }, 409);
      return respond({ ok: true });
    }

    // create
    const settings = await loadFnoRuntime(admin, true);
    if (!settings.enabled) return respond({ error: 'F&O practice is turned off right now.', code: 'fno_disabled' }, 403);
    const legs = [body.leg, ...(body.oco ? [body.oco] : [])];
    if (body.oco) {
      const dirs = new Set(legs.map(l => l.triggerDir));
      if (dirs.size !== 2) return respond({ error: 'OCO legs need one Above and one Below trigger.' }, 400);
      const upper = legs.find(l => l.triggerDir === 'above')!, lower = legs.find(l => l.triggerDir === 'below')!;
      if (!(upper.triggerPrice > lower.triggerPrice)) return respond({ error: 'The Above trigger must be higher than the Below trigger.' }, 400);
    }
    const capRaw = Number((byKey.get('gtt_max_active_per_user') as { value?: unknown } | undefined)?.value);
    const cap = Number.isFinite(capRaw) && capRaw > 0 ? Math.min(100, Math.round(capRaw)) : 20;
    const { count, error: countError } = await admin.from('gtt_orders').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'active');
    if (countError) throw new Error('GTT count could not be checked.');
    if ((count ?? 0) + legs.length > cap) return respond({ error: `You can have at most ${cap} active GTT orders.`, code: 'gtt_cap_reached' }, 409);

    const expiresAt = body.expiresAt ?? new Date(Date.now() + DEFAULT_EXPIRY_DAYS * 86_400_000).toISOString();
    if (Date.parse(expiresAt) <= Date.now()) return respond({ error: 'Expiry must be in the future.' }, 400);
    if (Date.parse(expiresAt) > Date.now() + 366 * 86_400_000) return respond({ error: 'GTT expiry can be at most 1 year out.' }, 400);

    const groupId = crypto.randomUUID();
    const rows = [];
    for (const leg of legs) {
      const base = findInstrument(leg.instrument);
      if (!base || !isInstrumentActive(leg.instrument)) return respond({ error: 'This instrument is not open for practice trading.' }, 400);
      let inst;
      try { inst = instrumentForExpiry(base, leg.expiry); } catch { return respond({ error: 'Contract metadata needs review for this expiry.' }, 400); }
      if (leg.kind === 'option' && (!leg.optionType || !leg.strike)) return respond({ error: 'Option GTTs need a strike and CE/PE.' }, 400);
      if (leg.orderType === 'limit' && !(leg.limitPrice! > 0)) return respond({ error: 'Limit GTTs need a limit price above zero.' }, 400);
      rows.push({ ...legRow(userId, groupId, body.oco ? 'oco' : 'single', leg, inst.lotSize, expiresAt), id: crypto.randomUUID() });
    }
    const { error } = await admin.from('gtt_orders').insert(rows);
    if (error) return respond({ error: 'GTT could not be created.', detail: error.message }, 400);
    return respond({ group_id: groupId, gtt_ids: rows.map(r => r.id) });
  } catch (e) {
    console.error('gtt error', e);
    return respond({ error: e instanceof Error ? e.message : 'Unexpected error.' }, 500);
  }
});
