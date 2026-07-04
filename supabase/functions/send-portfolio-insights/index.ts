// One-shot admin utility: computes per-user portfolio insight and pushes each user personally.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  // Auth: admin caller or service role
  let ok = bearer === SERVICE_ROLE;
  if (!ok && bearer) {
    const uc = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: `Bearer ${bearer}` } },
    });
    const { data: u } = await uc.auth.getUser();
    if (u?.user?.id) {
      const { data: isAdmin } = await admin.rpc('is_admin', { _user_id: u.user.id });
      ok = !!isAdmin;
    }
  }
  if (!ok) {
    return new Response(JSON.stringify({ error: 'admin required' }), {
      status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { data: pos, error } = await admin
    .from('paper_positions')
    .select('user_id, symbol, side, quantity, entry_price, current_price')
    .gt('quantity', 0);
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  type Row = { symbol: string; pnl: number; pct: number };
  const byUser = new Map<string, Row[]>();
  for (const p of pos || []) {
    const isShort = ['sell', 'short'].includes(String(p.side).toLowerCase());
    const entry = Number(p.entry_price) || 0;
    const cur = Number(p.current_price ?? entry) || 0;
    const qty = Number(p.quantity) || 0;
    const diff = isShort ? entry - cur : cur - entry;
    const pnl = diff * qty;
    const pct = entry ? (diff / entry) * 100 : 0;
    const arr = byUser.get(p.user_id) || [];
    arr.push({ symbol: p.symbol, pnl, pct });
    byUser.set(p.user_id, arr);
  }

  let sentDevices = 0, failed = 0, users = 0;
  const details: any[] = [];
  const fnUrl = `${SUPABASE_URL}/functions/v1/send-push`;

  const entries = Array.from(byUser.entries());
  users = entries.length;
  const tasks = entries.map(async ([uid, rows]) => {
    const totalPnl = rows.reduce((s, r) => s + r.pnl, 0);
    const sorted = [...rows].sort((a, b) => b.pnl - a.pnl);
    const top = sorted[0];
    const worst = sorted[sorted.length - 1];
    const sign = totalPnl >= 0 ? '+' : '';
    const emoji = totalPnl > 0 ? '🟢' : totalPnl < 0 ? '🔴' : '⚪';
    const inr = Math.round(totalPnl).toLocaleString('en-IN');
    const title = `${emoji} Portfolio P&L: ${sign}₹${inr}`;
    const body = (rows.length === 1 || top.symbol === worst.symbol)
      ? `Your ${top.symbol} position is ${top.pct >= 0 ? '+' : ''}${top.pct.toFixed(2)}%. Tap to review.`
      : `Top: ${top.symbol} ${top.pct >= 0 ? '+' : ''}${top.pct.toFixed(2)}% • Weakest: ${worst.symbol} ${worst.pct >= 0 ? '+' : ''}${worst.pct.toFixed(2)}% across ${rows.length} positions.`;

    try {
      const resp = await fetch(fnUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${SERVICE_ROLE}`,
          'apikey': SERVICE_ROLE,
        },
        body: JSON.stringify({
          user_ids: [uid],
          title, body,
          data: { url: '/portfolio', source: 'personal_portfolio_update', dedupe_key: `portfolio_insight_${uid}_${new Date().toISOString().slice(0,10)}` },
          ignore_daily_cap: true,
        }),
      });
      const j = await resp.json().catch(() => ({}));
      if (resp.ok) sentDevices += Number(j.sent || 0);
      else failed++;
      details.push({ uid: uid.slice(0, 8), status: resp.status, sent: j.sent, err: j.error });
    } catch (e) {
      failed++;
      details.push({ uid: uid.slice(0, 8), error: String(e) });
    }
  });
  await Promise.all(tasks);

  return new Response(JSON.stringify({ users, sentDevices, failed, details }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
