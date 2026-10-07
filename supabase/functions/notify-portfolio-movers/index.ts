// Hourly portfolio movers push notifier.
// For each user with notifications_enabled + portfolio_updates on, looks at
// their holdings (paper_positions + sip_holdings), checks today's % change,
// and pushes for any holding moving >= ±3%. Stocks via yahoo-finance, crypto
// via Binance 24h ticker. Skips notifications when relevant markets are
// closed.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { isTradingDay, type MarketRegion } from "../_shared/tradingCalendar.ts";
import { portfolioCopy } from "../_shared/notificationCopy.ts";
import { startJobRun, invokeSendPush, must } from "../_shared/notifications/jobRun.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";

const MOVE_THRESHOLD = 3.0;
const PER_USER_MAX = 4;

function hourIn(zone: string): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", hour12: false }).format(new Date())) % 24;
}
function minuteIn(zone: string): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, minute: "2-digit" }).format(new Date()));
}
function isMarketOpenNow(region: MarketRegion): boolean {
  const now = Date.now();
  if (!isTradingDay(now, region)) return false;
  if (region === "IN") {
    const mins = hourIn("Asia/Kolkata") * 60 + minuteIn("Asia/Kolkata");
    return mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
  }
  const mins = hourIn("America/New_York") * 60 + minuteIn("America/New_York");
  return mins >= 9 * 60 + 30 && mins <= 16 * 60;
}

// Price-lookup failures for this run; surfaced in the run record, never hidden.
const quoteErrors: string[] = [];

interface Quote { symbol: string; changePct: number; price: number }

async function fetchYahooQuotes(symbols: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  if (!symbols.length) return out;
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/yahoo-finance`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ symbols, action: "quote" }),
    });
    if (!res.ok) {
      quoteErrors.push(`stock quotes HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
      return out;
    }
    const data = await res.json();
    const list = Array.isArray(data) ? data : data?.quotes || data?.results || [];
    for (const q of list) {
      const sym = q.symbol || q.ticker;
      if (!sym) continue;
      const price = Number(q.price ?? q.regularMarketPrice ?? 0);
      const changePct = Number(q.changePercent ?? q.regularMarketChangePercent ?? q.change_percent ?? 0);
      if (!Number.isFinite(changePct) || !Number.isFinite(price) || price <= 0) continue;
      out.set(sym, { symbol: sym, price, changePct });
    }
  } catch (e) {
    console.warn("[portfolio-movers] yahoo fetch failed", e);
    quoteErrors.push(`stock quotes threw: ${String(e)}`);
  }
  return out;
}

async function fetchBinanceQuotes(bases: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  if (!bases.length) return out;
  try {
    const res = await fetch("https://api.binance.com/api/v3/ticker/24hr");
    if (!res.ok) { quoteErrors.push(`crypto quotes HTTP ${res.status}`); return out; }
    const data = await res.json();
    const want = new Set(bases.map((b) => b.toUpperCase()));
    for (const t of data) {
      const sym = String(t.symbol || "");
      if (!sym.endsWith("USDT")) continue;
      const base = sym.slice(0, -4);
      if (!want.has(base)) continue;
      const price = parseFloat(t.lastPrice);
      const change = parseFloat(t.priceChangePercent);
      if (!isFinite(price) || !isFinite(change)) continue;
      out.set(base, { symbol: base, price, changePct: change });
    }
  } catch (e) {
    console.warn("[portfolio-movers] binance fetch failed", e);
    quoteErrors.push(`crypto quotes threw: ${String(e)}`);
  }
  return out;
}

async function sendPush(admin: any, userId: string, title: string, body: string, deepLink: string, dedupeKey: string) {
  // Throws on failure so the run records it instead of a silent success.
  return await invokeSendPush(admin, {
    user_ids: [userId],
    category: "portfolio_update",
    topic: "portfolio_movers",
    topic_key: dedupeKey,
    title,
    body,
    // Portfolio movers are rare + high value: don't let a day of
    // market-session pushes eat the per-user daily cap.
    ignore_daily_cap: true,
    data: { deep_link: deepLink, dedupe_key: dedupeKey },
  });
}

// Local-hour gate: an hourly "your holding moved" push is worthless (and
// disruptive) at 01:00 local. The US-session cron slots run 14:00–20:00 UTC,
// which is 19:30–01:30 IST — those landed while Indian users' phones were in
// Doze/DND, so the row appeared in the in-app inbox but the device banner was
// never seen. Deliver only inside the recipient's waking window.
const DELIVER_FROM_HOUR = 7;   // 07:00 local
const DELIVER_TO_HOUR = 22;    // up to 22:59 local

function localHour(timeZone: string): number {
  try {
    const h = new Intl.DateTimeFormat("en-US", { timeZone: timeZone || "Asia/Kolkata", hour: "numeric", hour12: false })
      .formatToParts(new Date()).find((p) => p.type === "hour")?.value ?? "0";
    const n = parseInt(h, 10) % 24;
    return Number.isFinite(n) ? n : 12;
  } catch {
    return 12;
  }
}

const PAGE = 500;

// Derived holding key, identical to the previous per-user aggregation.
function holdingKey(sym: string, kind: string): { kind: "crypto" | "stock"; key: string } {
  if (kind === "crypto") return { kind: "crypto", key: sym.endsWith("USDT") ? sym.slice(0, -4) : sym.toUpperCase() };
  return { kind: "stock", key: sym };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  let reqBody: any = {};
  try { reqBody = await req.json(); } catch { /* cron sends {} */ }
  const dryRun = reqBody?.dry_run === true;

  const inOpen = isMarketOpenNow("IN");
  const usOpen = isMarketOpenNow("US");
  // Crypto trades 24/7 — always considered open.

  quoteErrors.length = 0;
  const run = await startJobRun(admin, "notify-portfolio-movers", { dry_run: dryRun, inOpen, usOpen });
  const c = run.counters;
  try {
    // 1) Distinct symbols held by eligible users (bounded by symbol universe).
    const held = must("portfolio_alert_symbols", await admin.rpc("portfolio_alert_symbols")) as any[];
    const stockKeys = new Set<string>();
    const cryptoKeys = new Set<string>();
    const rawByKey = new Map<string, Set<string>>(); // "kind:key" -> raw symbols
    for (const r of held) {
      const raw = String(r.symbol || "");
      if (!raw) continue;
      const h = holdingKey(raw, r.kind);
      (h.kind === "crypto" ? cryptoKeys : stockKeys).add(h.key);
      const k = `${h.kind}:${h.key}`;
      if (!rawByKey.has(k)) rawByKey.set(k, new Set());
      rawByKey.get(k)!.add(raw);
    }
    c.records_examined = held.length;

    // 2) One quote fetch per provider for the held universe.
    const stockCandidates: string[] = [];
    for (const s of stockKeys) { stockCandidates.push(s); stockCandidates.push(`${s}.NS`); }
    const [stockQuoteMap, cryptoQuotes] = await Promise.all([
      stockCandidates.length ? fetchYahooQuotes(stockCandidates) : Promise.resolve(new Map<string, Quote>()),
      cryptoKeys.size ? fetchBinanceQuotes([...cryptoKeys]) : Promise.resolve(new Map<string, Quote>()),
    ]);

    const stockFailed = stockCandidates.length > 0 && quoteErrors.some((e) => e.startsWith("stock"));
    const cryptoFailed = cryptoKeys.size > 0 && quoteErrors.some((e) => e.startsWith("crypto"));
    if ((stockFailed || !stockCandidates.length) && (cryptoFailed || !cryptoKeys.size) && (stockFailed || cryptoFailed)) {
      throw new Error(`lookup_failed: quotes: ${quoteErrors.join("; ")}`);
    }

    // 3) Symbols that can produce a mover for at least one market selection.
    const moving = (q?: Quote) => !!q && Math.abs(q.changePct) >= MOVE_THRESHOLD;
    const affectedRaw = new Set<string>();
    for (const s of stockKeys) {
      if ((inOpen && moving(stockQuoteMap.get(`${s}.NS`))) || (usOpen && moving(stockQuoteMap.get(s)))) {
        for (const raw of rawByKey.get(`stock:${s}`) || []) affectedRaw.add(raw);
      }
    }
    for (const b of cryptoKeys) {
      if (moving(cryptoQuotes.get(b))) for (const raw of rawByKey.get(`crypto:${b}`) || []) affectedRaw.add(raw);
    }
    if (!affectedRaw.size) {
      await run.complete({ held_symbols: held.length, movers: 0, quote_errors: [...quoteErrors] });
      return json({ ok: true, users: 0, held_symbols: held.length, movers: 0, quote_errors: quoteErrors });
    }

    // 4) Only holders of an affected symbol, keyset-paged in the database.
    const yyyymmddHH = new Date().toISOString().slice(0, 13);
    let after: string | null = null, pages = 0, skippedNightHours = 0;
    for (;;) {
      const rows = must("portfolio_mover_holders", await admin.rpc("portfolio_mover_holders", {
        p_symbols: [...affectedRaw], p_after: after, p_limit: PAGE,
      })) as any[];
      if (!rows.length) break;
      pages++;
      for (const p of rows) {
        c.recipients_found++;
        const hr = localHour(p.tz || "Asia/Kolkata");
        if (!(hr >= DELIVER_FROM_HOUR && hr <= DELIVER_TO_HOUR)) { skippedNightHours++; c.suppressed++; continue; }
        const markets: string[] = p.markets || ["IN", "US", "CRYPTO"];
        const stocks = new Set<string>();
        const crypto = new Set<string>();
        for (const h of (p.holdings || []) as any[]) {
          const k = holdingKey(String(h.symbol || ""), h.kind);
          if (!h.symbol) continue;
          (k.kind === "crypto" ? crypto : stocks).add(k.key);
        }

        type Mover = { display: string; changePct: number; region: "IN" | "US" | "CRYPTO" };
        const movers: Mover[] = [];
        for (const s of stocks) {
          const us = markets.includes("US") ? stockQuoteMap.get(s) : undefined;
          const inq = markets.includes("IN") ? stockQuoteMap.get(`${s}.NS`) : undefined;
          const pick = (inq && Math.abs(inq.changePct) >= MOVE_THRESHOLD) ? { q: inq, region: "IN" as const }
            : (us && Math.abs(us.changePct) >= MOVE_THRESHOLD) ? { q: us, region: "US" as const }
            : inq ? { q: inq, region: "IN" as const }
            : us ? { q: us, region: "US" as const }
            : null;
          if (!pick) continue;
          if (pick.region === "IN" && !inOpen) continue;
          if (pick.region === "US" && !usOpen) continue;
          if (Math.abs(pick.q.changePct) < MOVE_THRESHOLD) continue;
          movers.push({ display: s, changePct: pick.q.changePct, region: pick.region });
        }
        if (markets.includes("CRYPTO")) {
          for (const base of crypto) {
            const q = cryptoQuotes.get(base);
            if (!q || Math.abs(q.changePct) < MOVE_THRESHOLD) continue;
            movers.push({ display: base, changePct: q.changePct, region: "CRYPTO" });
          }
        }
        if (!movers.length) continue;
        c.records_processed++;

        movers.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
        const top = movers.slice(0, PER_USER_MAX);
        const { title, body } = portfolioCopy(top.map((m) => ({ display: m.display, changePct: m.changePct })));
        if (dryRun) { c.notifications_queued++; continue; }
        try {
          const r = await sendPush(admin, p.user_id, title, body, "/#/portfolio", `portfolio_movers:${yyyymmddHH}`);
          c.notifications_queued++;
          c.sent += r?.sent ?? 0;
          c.failed += r?.failed ?? 0;
          c.devices_found += r?.devices ?? 0;
        } catch (e) {
          c.failed++;
          console.warn("[portfolio-movers] send failed", p.user_id, String(e));
        }
      }
      after = rows[rows.length - 1].user_id;
      if (rows.length < PAGE) break;
    }

    const extra = { held_symbols: held.length, affected_symbols: affectedRaw.size, pages, skipped_night_hours: skippedNightHours, quote_errors: [...quoteErrors] };
    await run.complete(extra);
    return json({ ok: true, users: c.records_processed, ...c, ...extra, dry_run: dryRun });
  } catch (e) {
    console.error("[portfolio-movers]", String(e));
    await run.fail(e);
    return json({ status: "failed", error: String((e as any)?.message || e) }, 500);
  }
});
