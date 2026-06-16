// Nightly milestone sweep — fires push + in-app notification when a user
// crosses a realized-profit or portfolio-value threshold for the first time.
// Idempotent via UNIQUE(user_id, milestone_key) on public.user_milestones.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
};

type Threshold = { key: string; inr: number; label: string };

// Realized profit (lifetime sum of paper_trades.realized_pnl, converted to INR).
const PROFIT_THRESHOLDS: Threshold[] = [
  { key: "profit_1k",  inr: 1_000,     label: "₹1,000 in profits" },
  { key: "profit_10k", inr: 10_000,    label: "₹10,000 in profits" },
  { key: "profit_1L",  inr: 1_00_000,  label: "₹1 Lakh in profits" },
  { key: "profit_10L", inr: 10_00_000, label: "₹10 Lakh in profits" },
];

// Portfolio value (cash balance + open-position market value, all in INR).
const PORTFOLIO_THRESHOLDS: Threshold[] = [
  { key: "portfolio_1L",  inr: 1_00_000,    label: "₹1 Lakh portfolio" },
  { key: "portfolio_5L",  inr: 5_00_000,    label: "₹5 Lakh portfolio" },
  { key: "portfolio_10L", inr: 10_00_000,   label: "₹10 Lakh portfolio" },
  { key: "portfolio_50L", inr: 50_00_000,   label: "₹50 Lakh portfolio" },
  { key: "portfolio_1Cr", inr: 1_00_00_000, label: "₹1 Crore portfolio" },
];

async function fetchUsdInr(): Promise<number> {
  try {
    const r = await fetch("https://open.er-api.com/v6/latest/USD");
    if (r.ok) {
      const d = await r.json();
      const rate = Number(d?.rates?.INR);
      if (rate > 50 && rate < 200) return rate;
    }
  } catch (_) { /* ignore */ }
  return 85.5;
}

function toInr(amount: number, currency: string | null | undefined, usdInr: number): number {
  const n = Number(amount) || 0;
  if (!currency) return n;
  const c = String(currency).toUpperCase();
  return c === "USD" ? n * usdInr : n;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);

    const usdInr = await fetchUsdInr();

    // Collect every user that has either trades, a portfolio_balance row, or
    // open positions. We DON'T sweep auth.users — only active accounts.
    const [{ data: balRows }, { data: posRows }, { data: tradeRows }] = await Promise.all([
      supabase.from("portfolio_balance").select("user_id, balance, currency"),
      supabase.from("paper_positions").select("user_id, quantity, current_price, entry_price, currency"),
      supabase.from("paper_trades").select("user_id, realized_pnl, currency"),
    ]);

    const userIds = new Set<string>();
    for (const r of balRows || []) if (r.user_id) userIds.add(r.user_id);
    for (const r of posRows || []) if (r.user_id) userIds.add(r.user_id);
    for (const r of tradeRows || []) if (r.user_id) userIds.add(r.user_id);

    if (!userIds.size) {
      return new Response(JSON.stringify({ users: 0, fired: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Group balances by user (INR).
    const balanceByUser = new Map<string, number>();
    for (const r of balRows || []) {
      if (!r.user_id) continue;
      const inr = toInr(Number(r.balance) || 0, r.currency as any, usdInr);
      balanceByUser.set(r.user_id, (balanceByUser.get(r.user_id) || 0) + inr);
    }

    // Open-position value (qty * current_price), INR.
    const positionValueByUser = new Map<string, number>();
    for (const r of posRows || []) {
      if (!r.user_id) continue;
      const px = Number(r.current_price ?? r.entry_price) || 0;
      const qty = Number(r.quantity) || 0;
      const inr = toInr(px * qty, r.currency as any, usdInr);
      positionValueByUser.set(r.user_id, (positionValueByUser.get(r.user_id) || 0) + inr);
    }

    // Realized profit sum (INR).
    const realizedByUser = new Map<string, number>();
    for (const r of tradeRows || []) {
      if (!r.user_id) continue;
      const inr = toInr(Number(r.realized_pnl) || 0, r.currency as any, usdInr);
      realizedByUser.set(r.user_id, (realizedByUser.get(r.user_id) || 0) + inr);
    }

    // Existing milestones (so we don't re-fire).
    const { data: existingRows } = await supabase
      .from("user_milestones")
      .select("user_id, milestone_key")
      .in("user_id", Array.from(userIds));
    const existing = new Set<string>(
      (existingRows || []).map((r: any) => `${r.user_id}:${r.milestone_key}`),
    );

    let fired = 0;
    for (const uid of userIds) {
      const realized = realizedByUser.get(uid) || 0;
      const portfolioValue = (balanceByUser.get(uid) || 0) + (positionValueByUser.get(uid) || 0);

      const toFire: { t: Threshold; value: number; emoji: string }[] = [];
      for (const t of PROFIT_THRESHOLDS) {
        if (realized >= t.inr && !existing.has(`${uid}:${t.key}`)) {
          toFire.push({ t, value: realized, emoji: "💰" });
        }
      }
      for (const t of PORTFOLIO_THRESHOLDS) {
        if (portfolioValue >= t.inr && !existing.has(`${uid}:${t.key}`)) {
          toFire.push({ t, value: portfolioValue, emoji: "🏆" });
        }
      }
      if (!toFire.length) continue;

      for (const { t, value, emoji } of toFire) {
        // Insert milestone row first — race-safe via UNIQUE constraint. If
        // another worker beats us to it, the conflict means the push was
        // already sent and we skip.
        const { error: insErr } = await supabase
          .from("user_milestones")
          .insert({ user_id: uid, milestone_key: t.key, value_inr: value });
        if (insErr) continue; // unique violation → already fired

        try {
          await supabase.functions.invoke("send-push", {
            body: {
              user_ids: [uid],
              title: `${emoji} Milestone unlocked!`,
              body: `You crossed ${t.label}. Keep going!`,
              category: "announcement",
              ignore_daily_cap: true,
              data: {
                type: "milestone",
                milestone_key: t.key,
                value_inr: String(value),
                dedupe_key: `milestone:${t.key}`,
                url: "/portfolio",
              },
            },
          });
          fired++;
        } catch (e) {
          console.error(`[notify-milestones] push failed for ${uid}/${t.key}`, e);
        }
      }
    }

    console.log(`[notify-milestones] users=${userIds.size} fired=${fired}`);
    return new Response(JSON.stringify({ users: userIds.size, fired }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[notify-milestones]", err);
    return new Response(JSON.stringify({ error: String((err as any)?.message || err) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
