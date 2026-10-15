import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
// Hourly portfolio movers push notifier.
// For each user with notifications_enabled + portfolio_updates on, looks at
// their holdings (paper_positions + sip_holdings), checks today's % change,
// and pushes for any holding moving >= ±3%. Stocks via yahoo-finance, crypto
// via Binance 24h ticker. Skips notifications when relevant markets are
// closed.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { isTradingDay, type MarketRegion } from "../_shared/tradingCalendar.ts";
import { portfolioCopy } from "../_shared/notificationCopy.ts";
import { startJobRun, must, createPushBatcher } from "../_shared/notifications/jobRun.ts";
import { resolveStockSymbols, providerRegion, displaySymbol } from "../_shared/market/symbols.ts";
import { getBatchStockQuotes, quoteStats } from "../_shared/market/batchQuotes.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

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

function pushPayload(userId: string, title: string, body: string, deepLink: string, dedupeKey: string) {
  return {
    user_ids: [userId],
    category: "portfolio_update",
    topic: "portfolio_movers",
    topic_key: dedupeKey,
    title,
    body,
    // Portfolio movers are rare + high value: don't let a day of
    // market-session pushes eat the per-user daily cap.
    ignore_daily_cap: true,
    data: { deep_link: deepLink, url: deepLink, dedupe_key: dedupeKey },
  };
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
  // Scheduler/backend-only job: reject anonymous and ordinary signed-in callers.
  if (req.method !== "OPTIONS") {
    const denied = await rejectUntrustedJobCaller(req, corsHeaders);
    if (denied) return denied;
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  let reqBody: any = {};
  try { reqBody = await req.json(); } catch { /* cron sends {} */ }
  const dryRun = reqBody?.dry_run === true;

  const forceOpen = dryRun && reqBody?.force_open === true;
  const inOpen = forceOpen || isMarketOpenNow("IN");
  const usOpen = forceOpen || isMarketOpenNow("US");
  const threshold = dryRun && Number.isFinite(Number(reqBody?.threshold)) ? Number(reqBody.threshold) : MOVE_THRESHOLD;
  // Crypto trades 24/7 — always considered open.

  quoteErrors.length = 0;
  const run = await startJobRun(admin, "notify-portfolio-movers", { dry_run: dryRun, inOpen, usOpen });
  const c = run.counters;
  const batcher = createPushBatcher(admin, c, "portfolio-movers");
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

    // 2) Canonical stock resolution, then one batched fetch per provider.
    const resolution = await resolveStockSymbols(admin, stockKeys);
    const stockProvider = new Set<string>();
    for (const s of stockKeys) {
      const ys = resolution.map.get(s);
      if (ys && (providerRegion(ys) === "IN" ? inOpen : usOpen)) stockProvider.add(ys);
    }
    const [qr, cryptoQuotes] = await Promise.all([
      getBatchStockQuotes(stockProvider),
      cryptoKeys.size ? fetchBinanceQuotes([...cryptoKeys]) : Promise.resolve(new Map<string, Quote>()),
    ]);
    const stockQuoteMap = qr.quotes;
    const priceLookup = { stocks: { ...quoteStats(qr), unresolved_symbols: resolution.unresolved }, crypto_errors: [...quoteErrors] };
    const stockFailed = qr.all_failed;
    const cryptoFailed = cryptoKeys.size > 0 && quoteErrors.some((e) => e.startsWith("crypto"));
    // Both requested providers failed -> run failed (never "no movers").
    if ((stockFailed || !stockProvider.size) && (cryptoFailed || !cryptoKeys.size) && (stockFailed || cryptoFailed)) {
      await run.fail(new Error("price_lookup_failed"), { price_lookup: priceLookup });
      return json({ status: "price_lookup_failed", price_lookup: priceLookup }, 502);
    }

    // 3) Symbols that can produce a mover.
    const moving = (q?: Quote | { changePct: number }) => !!q && Math.abs(q.changePct) >= threshold;
    const affectedRaw = new Set<string>();
    for (const s of stockKeys) {
      const ys = resolution.map.get(s);
      if (ys && stockProvider.has(ys) && moving(stockQuoteMap.get(ys))) {
        for (const raw of rawByKey.get(`stock:${s}`) || []) affectedRaw.add(raw);
      }
    }
    for (const b of cryptoKeys) {
      if (moving(cryptoQuotes.get(b))) for (const raw of rawByKey.get(`crypto:${b}`) || []) affectedRaw.add(raw);
    }
    if (!affectedRaw.size) {
      await run.complete({ held_symbols: held.length, movers: 0, price_lookup: priceLookup });
      return json({ ok: true, users: 0, held_symbols: held.length, movers: 0, price_lookup: priceLookup });
    }

    // 4) Only holders of an affected symbol, keyset-paged in the database.
    const yyyymmddHH = new Date().toISOString().slice(0, 13);
    let after: string | null = null, pages = 0, skippedNightHours = 0;
    const evaluated: { user_id: string; movers: string[] }[] = [];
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

        type Mover = { display: string; changePct: number; region: "IN" | "US" | "CRYPTO"; link: string };
        const movers: Mover[] = [];
        for (const s of stocks) {
          const ys = resolution.map.get(s);
          if (!ys || !stockProvider.has(ys)) continue;
          const region = providerRegion(ys);
          if (!markets.includes(region)) continue;
          const q = stockQuoteMap.get(ys);
          if (!moving(q)) continue;
          movers.push({ display: displaySymbol(ys), changePct: q!.changePct, region, link: `/stock/${encodeURIComponent(ys)}` });
        }
        if (markets.includes("CRYPTO")) {
          for (const base of crypto) {
            const q = cryptoQuotes.get(base);
            if (!q || !moving(q)) continue;
            movers.push({ display: base, changePct: q.changePct, region: "CRYPTO", link: `/crypto/${encodeURIComponent(`${base}USDT`)}` });
          }
        }
        if (!movers.length) continue;
        c.records_processed++;
        if (dryRun) evaluated.push({ user_id: p.user_id, movers: movers.map((m) => `${m.region}:${m.display}`) });

        movers.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
        const top = movers.slice(0, PER_USER_MAX);
        const { title, body } = portfolioCopy(top.map((m) => ({ display: m.display, changePct: m.changePct })));
        if (dryRun) { c.notifications_queued++; continue; }
        // Tapping opens the biggest mover named in the alert, not just the portfolio list.
        await batcher.add(pushPayload(p.user_id, title, body, top[0].link, `portfolio_movers:${yyyymmddHH}`));
      }
      after = rows[rows.length - 1].user_id;
      if (rows.length < PAGE) break;
    }

    await batcher.flush();
    const extra: Record<string, unknown> = { send_push_calls: batcher.calls, held_symbols: held.length, affected_symbols: affectedRaw.size, affected: [...affectedRaw].slice(0, 100), pages, skipped_night_hours: skippedNightHours, price_lookup: priceLookup, price_lookup_partial: qr.missing.length > 0 };
    if (dryRun) extra.evaluated_users = evaluated.slice(0, 200);
    await run.complete(extra);
    return json({ ok: true, users: c.records_processed, ...c, ...extra, dry_run: dryRun });
  } catch (e) {
    console.error("[portfolio-movers]", String(e));
    // Deliver anything already queued (e.g. inserted milestone rows) before failing the run.
    try { await batcher.flush(); } catch (fe) { console.warn("flush on failure threw", String(fe)); }
    await run.fail(e);
    return json({ status: "failed", error: String((e as any)?.message || e) }, 500);
  }
});
