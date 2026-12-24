// paper-trade — the only path that moves virtual cash, holdings and trade history.
//
// The app sends WHAT to trade (symbol, side, quantity). This function fetches the
// price itself (Yahoo for stocks, Binance for crypto), computes fees, and calls
// service-role-only database functions that check available cash
// (balance − reserved) and holdings atomically. Client-sent prices are ignored.
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3.23.8";
import { authenticateRequest, fetchWithTimeout } from "../_shared/edgeGuard.ts";
import { corsHeaders } from "../_shared/http/cors.ts";
import { calculateCharges, setExitChargeUsdInr, type ChargeMarket } from "../_shared/tradingCharges.ts";
import { fetchChart } from "../_shared/market/yahoo.ts";
import { featureOn } from "../_shared/featureFlags.ts";
import { decodeSymbol, isQualifiedSymbol, providerRegion, providerSymbol, resolveStockSymbols } from "../_shared/market/symbols.ts";
import { getMarketStatus } from "../_shared/tradingCalendar.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

/** Account peg used for USD-display crypto cash (mirrors VIRTUAL_USD_INR_RATE in the app). */
const VIRTUAL_USD_INR_RATE = 100;
const STOCK_MAX_AGE_MS = 15 * 60_000;
const CRYPTO_MAX_AGE_MS = 60_000;

class TradeError extends Error {
  constructor(public code: string, message: string, public status = 400, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

// ---------------------------------------------------------------- prices ----

let fxCache: { rate: number; at: number } | null = null;
async function usdToInr(): Promise<number> {
  if (fxCache && Date.now() - fxCache.at < 60_000) return fxCache.rate;
  try {
    const c = await fetchChart({ symbol: "USDINR=X", interval: "1m", range: "1d", timeoutMs: 5000 });
    const p = Number(c.meta.regularMarketPrice);
    if (p > 50 && p < 200) { fxCache = { rate: p, at: Date.now() }; return p; }
  } catch (_) { /* fall back to last stored rate */ }
  const { data } = await admin.from("system_settings").select("value").eq("key", "usd_inr_rate").maybeSingle();
  const stored = Number((data?.value as { rate?: number } | null)?.rate);
  if (stored > 50 && stored < 200) return stored;
  throw new TradeError("fx_unavailable", "Exchange rate unavailable. Please try again shortly.", 503);
}

function zoned(zone: string, ts = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(ts));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { weekday: g("weekday"), dateKey: `${g("year")}-${g("month")}-${g("day")}`, minutes: (Number(g("hour")) % 24) * 60 + Number(g("minute")) };
}

function stockSessionOpen(yahoo: string): boolean {
  const region = providerRegion(yahoo);
  if (!getMarketStatus(Date.now(), region).open) return false;
  const p = zoned(region === "IN" ? "Asia/Kolkata" : "America/New_York");
  return region === "IN" ? p.minutes >= 555 && p.minutes <= 930 : p.minutes >= 570 && p.minutes <= 960;
}

/** Bind a stored stock symbol to its exchange code; never trust a mismatched client code. */
async function canonicalYahoo(symbol: string, clientYahoo?: string | null): Promise<string> {
  const sym = String(symbol || "").trim();
  if (!sym) throw new TradeError("invalid_symbol", "Invalid symbol.");
  const { map } = await resolveStockSymbols(admin, [sym]);
  const resolved = map.get(sym);
  // "IT" is an Indian fund and a US share. When the stock list has no entry and the
  // app means the Indian one, refuse instead of trading at the price of the other.
  if (resolved && clientYahoo && !isQualifiedSymbol(sym) && resolved === sym.toUpperCase()
    && providerRegion(resolved) === "US" && providerRegion(decodeSymbol(clientYahoo)) === "IN") {
    throw new TradeError("unknown_symbol", "This stock can't be traded right now.");
  }
  if (resolved) return resolved;
  if (clientYahoo) {
    const y = decodeSymbol(clientYahoo);
    const base = y.replace(/\.(NS|BO)$/i, "");
    if (base === decodeSymbol(sym) && (isQualifiedSymbol(y) || /^[A-Z.\-]{1,10}$/.test(y))) return providerSymbol(y);
  }
  throw new TradeError("unknown_symbol", "This stock can't be traded right now.");
}

interface StockPrice { yahoo: string; usd: boolean; native: number; inr: number; fx: number }
async function liveStockPrice(yahoo: string): Promise<StockPrice> {
  if (!stockSessionOpen(yahoo)) throw new TradeError("market_closed", "Market is closed.", 409);
  const c = await fetchChart({ symbol: yahoo, interval: "1m", range: "1d", timeoutMs: 6000 })
    .catch(() => { throw new TradeError("price_unavailable", "Live market price unavailable. Please try again.", 503); });
  const price = Number(c.meta.regularMarketPrice);
  const ts = Number(c.meta.regularMarketTime) * 1000;
  if (!(price > 0) || !ts) throw new TradeError("price_unavailable", "Live market price unavailable. Please try again.", 503);
  const zone = providerRegion(yahoo) === "IN" ? "Asia/Kolkata" : "America/New_York";
  if (zoned(zone, ts).dateKey !== zoned(zone).dateKey) throw new TradeError("market_closed", "Market appears closed today.", 409);
  const age = Date.now() - ts;
  if (age < -60_000 || age > STOCK_MAX_AGE_MS) throw new TradeError("stale_price", "Stale market price. Please wait for a fresh tick.", 503);
  const usd = providerRegion(yahoo) === "US";
  const fx = usd ? await usdToInr() : 1;
  return { yahoo, usd, native: price, inr: price * fx, fx };
}

const PAIR_RE = /^[A-Z0-9]{2,20}$/;
async function liveCryptoUsd(pair: string): Promise<number> {
  const p = pair.toUpperCase();
  if (!PAIR_RE.test(p)) throw new TradeError("invalid_symbol", "Invalid pair.");
  for (const base of ["https://api.binance.com", "https://data-api.binance.vision"]) {
    try {
      const r = await fetchWithTimeout(`${base}/api/v3/ticker/24hr?symbol=${p}`, { timeoutMs: 4500 });
      if (r.status === 400) throw new TradeError("unknown_symbol", "This pair can't be traded.");
      if (!r.ok) continue;
      const t = await r.json();
      const price = Number(t?.lastPrice);
      const ts = Number(t?.closeTime);
      if (price > 0 && ts && Date.now() - ts <= CRYPTO_MAX_AGE_MS) return price;
    } catch (e) {
      if (e instanceof TradeError) throw e;
    }
  }
  throw new TradeError("price_unavailable", "Fresh crypto price unavailable. Please try again.", 503);
}

function cryptoAccountPrice(usdPrice: number, currency: "INR" | "USD", fx: number) {
  return currency === "USD" ? usdPrice * VIRTUAL_USD_INR_RATE : usdPrice * fx;
}

function charges(market: ChargeMarket, notional: number, fx: number, opts?: { side?: "buy" | "sell"; product?: "intraday" | "delivery" }) {
  if (fx && fx > 0) setExitChargeUsdInr(fx);
  const c = calculateCharges({ market, notional, mode: "regular", side: opts?.side, product: opts?.product });
  return { total: c.total, breakdown: { brokerage: c.brokerage, exchange: c.exchange, gst: c.gst, slippage: c.slippage } };
}

async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await admin.rpc(name, args);
  if (error) {
    console.error(`[paper-trade] ${name} failed`, error.message);
    throw new TradeError("server_error", "Trade could not be completed. Please try again.", 500);
  }
  return data as Record<string, any>;
}

function ensureSuccess(res: Record<string, any>) {
  if (res?.result === "success" || res?.result === "duplicate") return res;
  const code = String(res?.error || res?.reason || "rejected");
  const messages: Record<string, string> = {
    insufficient_balance: "Insufficient available cash.",
    insufficient_quantity: "You don't hold enough quantity.",
    no_balance_record: "Your paper account isn't set up yet.",
    not_triggered: "Order price not reached yet.",
  };
  throw new TradeError(code, messages[code] ?? code.replace(/_/g, " "), 409, res ?? {});
}

// --------------------------------------------------------------- schemas ----

const qty = z.number().finite().positive().max(1e9);
const uuid = z.string().uuid();
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("stock_market"), side: z.enum(["buy", "sell"]), symbol: z.string().min(1).max(40),
    yahoo_symbol: z.string().max(40).optional().nullable(), quantity: qty, position_id: uuid.optional().nullable(),
    trade_id: uuid.optional(), product: z.enum(["intraday", "delivery"]).optional() }),
  z.object({ action: z.literal("stock_close"), position_id: uuid, trade_id: uuid.optional() }),
  z.object({ action: z.literal("stock_fill_order"), order_id: uuid }),
  z.object({ action: z.literal("stock_bracket"), symbol: z.string().min(1).max(40), yahoo_symbol: z.string().max(40).optional().nullable(),
    stock_name: z.string().max(120).optional().nullable(), quantity: qty, stop_loss_price: z.number().positive(), target_price: z.number().positive() }),
  z.object({ action: z.literal("crypto_market"), side: z.enum(["buy", "sell"]), pair: z.string().min(2).max(24), quantity: qty,
    display_currency: z.enum(["INR", "USD"]).optional(), position_id: uuid.optional().nullable(), trade_id: uuid.optional() }),
  z.object({ action: z.literal("crypto_close"), position_id: uuid, trade_id: uuid.optional() }),
  z.object({ action: z.literal("crypto_place_order"), order_id: uuid.optional(), pair: z.string().min(2).max(24),
    side: z.enum(["buy", "sell"]), category: z.enum(["limit", "bracket", "stop_loss", "target"]).default("limit"),
    limit_price_usd: z.number().positive(), quantity: qty, ttl_ms: z.number().int().positive().max(30 * 86400_000).default(7 * 86400_000),
    display_currency: z.enum(["INR", "USD"]).optional(), stop_loss_price_usd: z.number().positive().optional(),
    target_price_usd: z.number().positive().optional(), bracket_group_id: uuid.optional(),
    legacy_locked_amount: z.number().nonnegative().optional() }),
  z.object({ action: z.literal("crypto_fill_order"), order_id: uuid }),
  z.object({ action: z.literal("sip_sell"), holding_id: uuid, quantity: qty }),
]);

// --------------------------------------------------------------- actions ----

async function stockMarket(userId: string, b: z.infer<typeof Body> & { action: "stock_market" }) {
  const tradeId = b.trade_id ?? crypto.randomUUID();
  let symbol = b.symbol.trim();
  if (b.side === "sell" && b.position_id) {
    const { data: pos } = await admin.from("paper_positions").select("symbol").eq("id", b.position_id)
      .eq("user_id", userId).eq("market", "stock").maybeSingle();
    if (!pos) throw new TradeError("position_not_found", "Holding not found.", 404);
    symbol = pos.symbol;
  }
  const yahoo = await canonicalYahoo(symbol, b.yahoo_symbol);
  const px = await liveStockPrice(yahoo);
  const notional = px.inr * b.quantity;
  // Pass side + product so calculateCharges applies the real contract-note
  // formula (STT both sides for delivery vs sell-only for intraday, stamp
  // buy-only, SEBI turnover, GST). pre-product callers (bracket / fill)
  // default to 'delivery' which matches the previous behaviour.
  const product = b.product ?? "delivery";
  const fee = charges(px.usd ? "us_stock" : "in_stock", notional, px.fx, { side: b.side, product });
  // _v2 wrappers set app.tools_order_margin = {stock_leverage:5} for
  // intraday so pt_market_buy blocks 20% notional, and pass through to
  // pt_market_sell (which already handles short-sell when qty > held and
  // no position_id is supplied — intraday short is just qty > held + symbol).
  const res = b.side === "buy"
    ? await rpc("pt_market_buy_v2", { _user_id: userId, _market: "stock", _symbol: symbol, _price: px.inr, _quantity: b.quantity,
        _charges: fee.total, _breakdown: fee.breakdown, _currency: "INR", _trade_id: tradeId, _position_id: crypto.randomUUID(),
        _release_order_amount: 0, _product: product })
    : await rpc("pt_market_sell_v2", { _user_id: userId, _market: "stock", _symbol: symbol, _position_id: b.position_id ?? null,
        _price: px.inr, _quantity: b.quantity, _charges: fee.total, _breakdown: fee.breakdown, _trade_id: tradeId, _product: product });
  return { ...ensureSuccess(res), yahoo_symbol: yahoo };
}

async function stockClose(userId: string, positionId: string, tradeId?: string) {
  const { data: pos } = await admin.from("paper_positions").select("symbol, quantity").eq("id", positionId)
    .eq("user_id", userId).eq("market", "stock").maybeSingle();
  if (!pos) throw new TradeError("position_not_found", "Holding not found.", 404);
  return stockMarket(userId, { action: "stock_market", side: "sell", symbol: pos.symbol, quantity: Number(pos.quantity),
    position_id: positionId, trade_id: tradeId });
}

async function stockFillOrder(userId: string, orderId: string) {
  const { data: o } = await admin.from("limit_orders").select("*").eq("id", orderId).eq("user_id", userId).maybeSingle();
  if (!o || !["pending", "open", "triggered"].includes(o.status)) return { result: "already_final_or_not_found" };
  if (o.order_kind === "sip_sell") return { result: "not_triggered", reason: "scheduled_execution" };
  const yahoo = await canonicalYahoo(o.symbol, o.yahoo_symbol);
  const px = await liveStockPrice(yahoo);
  const fx = px.usd ? (o.price_currency === "USD" && Number(o.fx_rate_at_placement) > 0 ? Number(o.fx_rate_at_placement) : px.fx) : 1;
  const priceInr = px.native * fx;
  const limit = Number(o.limit_price);
  const isLeg = o.order_category === "stop_loss" || o.order_category === "target";
  if (isLeg) {
    const hit = o.order_category === "stop_loss" ? priceInr <= limit : priceInr >= limit;
    if (!hit) return { result: "not_triggered", current_price: priceInr };
    const res = await rpc("execute_bracket_leg", { _user_id: userId, _order_id: o.id, _current_price: priceInr,
      _reason: o.order_category === "stop_loss" ? "stop_loss_triggered" : "target_triggered" });
    return { ...res, fill_price: priceInr, category: o.order_category };
  }
  const now = Date.now();
  const triggered = o.side === "sell" ? priceInr >= limit : priceInr <= limit;
  const expired = !!o.expires_at && now >= new Date(o.expires_at).getTime();
  const timedOut = (!!o.timeout_at && now >= new Date(o.timeout_at).getTime()) || (expired && !!o.allow_market_fallback);
  const ioc = o.time_in_force === "IOC";
  const fallback = !triggered && (timedOut || ioc) && !!o.allow_market_fallback;
  if (!triggered && !fallback) return { result: "not_triggered", current_price: priceInr };
  const reason = fallback ? (timedOut ? "timeout_market_fill" : "market_fallback") : "limit_triggered";
  const res = await rpc(o.side === "sell" ? "execute_limit_sell_order" : "execute_limit_buy_order",
    { _user_id: userId, _order_id: o.id, _current_price: priceInr, _reason: reason });
  return { ...res, fill_price: priceInr, reason };
}

async function stockBracket(userId: string, b: z.infer<typeof Body> & { action: "stock_bracket" }) {
  const yahoo = await canonicalYahoo(b.symbol, b.yahoo_symbol);
  const px = await liveStockPrice(yahoo);
  const res = await rpc("place_bracket_order", { _user_id: userId, _symbol: b.symbol, _yahoo_symbol: yahoo,
    _stock_name: b.stock_name || b.symbol, _entry_price: px.inr, _quantity: b.quantity,
    _stop_loss_price: b.stop_loss_price, _target_price: b.target_price, _side: "sell" });
  return { ...ensureSuccess(res), entry_price: px.inr };
}

async function positionCurrency(userId: string, pair: string, positionId?: string | null): Promise<"INR" | "USD" | null> {
  let q = admin.from("paper_positions").select("currency").eq("user_id", userId).eq("market", "crypto");
  q = positionId ? q.eq("id", positionId) : q.ilike("symbol", pair);
  const { data } = await q.order("created_at", { ascending: true }).limit(1);
  const c = data?.[0]?.currency;
  return c === "USD" ? "USD" : c ? "INR" : null;
}

async function cryptoMarket(userId: string, b: z.infer<typeof Body> & { action: "crypto_market" }) {
  const tradeId = b.trade_id ?? crypto.randomUUID();
  let pair = b.pair.toUpperCase();
  if (b.side === "sell" && b.position_id) {
    const { data: pos } = await admin.from("paper_positions").select("symbol").eq("id", b.position_id)
      .eq("user_id", userId).eq("market", "crypto").maybeSingle();
    if (!pos) throw new TradeError("position_not_found", "Holding not found.", 404);
    pair = String(pos.symbol).toUpperCase();
  }
  const [usd, fx] = await Promise.all([liveCryptoUsd(pair), usdToInr()]);
  // Sells always convert at the currency the holding was bought in.
  const currency = b.side === "sell"
    ? (await positionCurrency(userId, pair, b.position_id)) ?? "INR"
    : (b.display_currency ?? "INR");
  const price = cryptoAccountPrice(usd, currency, fx);
  const fee = charges("crypto", price * b.quantity, fx);
  const res = b.side === "buy"
    ? await rpc("pt_market_buy", { _user_id: userId, _market: "crypto", _symbol: pair, _price: price, _quantity: b.quantity,
        _charges: fee.total, _breakdown: fee.breakdown, _currency: currency, _trade_id: tradeId, _position_id: crypto.randomUUID(),
        _release_order_amount: 0 })
    : await rpc("pt_market_sell", { _user_id: userId, _market: "crypto", _symbol: pair, _position_id: b.position_id ?? null,
        _price: price, _quantity: b.quantity, _charges: fee.total, _breakdown: fee.breakdown, _trade_id: tradeId });
  return { ...ensureSuccess(res), price_usd: usd, currency };
}

async function cryptoClose(userId: string, positionId: string, tradeId?: string) {
  const { data: pos } = await admin.from("paper_positions").select("symbol, quantity").eq("id", positionId)
    .eq("user_id", userId).eq("market", "crypto").maybeSingle();
  if (!pos) throw new TradeError("position_not_found", "Holding not found.", 404);
  return cryptoMarket(userId, { action: "crypto_market", side: "sell", pair: pos.symbol, quantity: Number(pos.quantity),
    position_id: positionId, trade_id: tradeId });
}

async function cryptoPlaceOrder(userId: string, b: z.infer<typeof Body> & { action: "crypto_place_order" }) {
  const pair = b.pair.toUpperCase();
  if (!PAIR_RE.test(pair)) throw new TradeError("invalid_symbol", "Invalid pair.");
  const fx = await usdToInr();
  if (b.legacy_locked_amount && b.legacy_locked_amount > 0) {
    // Device-only order from an older app version: release only reservations the server can't explain.
    await rpc("pt_release_legacy_crypto_lock", { _user_id: userId, _claimed: b.legacy_locked_amount });
  }
  const currency = b.side === "sell"
    ? (await positionCurrency(userId, pair)) ?? (b.display_currency ?? "INR")
    : (b.display_currency ?? "INR");
  const accountPrice = cryptoAccountPrice(b.limit_price_usd, currency, fx);
  const value = accountPrice * b.quantity;
  const lock = b.side === "buy" ? value + charges("crypto", value, fx).total : 0;
  const isBracket = b.category === "bracket";
  const res = await rpc("pt_crypto_place_order", {
    _user_id: userId, _order_id: b.order_id ?? crypto.randomUUID(), _pair: pair, _side: isBracket ? "buy" : b.side,
    _category: b.category, _limit_price_usd: b.limit_price_usd, _account_price_inr: accountPrice, _quantity: b.quantity,
    _lock_amount: lock, _display_currency: currency, _stop_usd: b.stop_loss_price_usd ?? null, _target_usd: b.target_price_usd ?? null,
    _bracket_group_id: b.bracket_group_id ?? (isBracket ? crypto.randomUUID() : null), _parent_order_id: null,
    _expires_at: new Date(Date.now() + b.ttl_ms).toISOString(),
  });
  return ensureSuccess(res);
}

async function cryptoFillOrder(userId: string, orderId: string) {
  const { data: o } = await admin.from("crypto_limit_orders").select("*").eq("id", orderId).eq("user_id", userId).maybeSingle();
  if (!o || o.status !== "pending") return { result: "already_final_or_not_found" };
  if (new Date(o.expires_at).getTime() <= Date.now()) {
    return rpc("pt_crypto_cancel_order", { _user_id: userId, _order_id: o.id, _reason: "expired", _status: "expired" });
  }
  const last = await liveCryptoUsd(o.pair);
  const limit = Number(o.limit_price_usd);
  const hit = o.order_category === "stop_loss" ? last <= limit : o.side === "sell" ? last >= limit : last <= limit;
  if (!hit) return { result: "not_triggered", price_usd: last };
  // Fill at market when it is better than the limit; stop-loss fills at market capped at the trigger.
  const fillUsd = o.order_category === "stop_loss" ? Math.min(limit, last)
    : o.side === "sell" ? Math.max(limit, last) : Math.min(limit, last);
  const accountPrice = Number(o.account_price_inr) * (fillUsd / limit);
  const fx = await usdToInr();
  const fee = charges("crypto", accountPrice * Number(o.quantity), fx);
  return rpc("pt_crypto_fill_order", { _user_id: userId, _order_id: o.id, _fill_price_usd: fillUsd,
    _fill_account_price_inr: accountPrice, _charges: fee.total, _breakdown: fee.breakdown });
}

async function sipSell(userId: string, holdingId: string, quantity: number) {
  const { data: h } = await admin.from("sip_holdings").select("symbol, asset_type").eq("id", holdingId).eq("user_id", userId).maybeSingle();
  if (!h) throw new TradeError("holding_not_found", "Holding not found.", 404);
  let priceInr: number;
  if (h.asset_type === "crypto") {
    const [usd, fx] = await Promise.all([liveCryptoUsd(h.symbol), usdToInr()]);
    priceInr = usd * fx;
  } else {
    priceInr = (await liveStockPrice(await canonicalYahoo(h.symbol))).inr;
  }
  const res = await rpc("sell_sip_units", { _user_id: userId, _holding_id: holdingId, _quantity: quantity, _price: priceInr });
  return ensureSuccess(res);
}

// ----------------------------------------------------------------- serve ----

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await authenticateRequest(req, corsHeaders);
  if (auth.error || !auth.userId) return auth.error ?? json({ error: "Unauthorized" }, 401);
  const userId = auth.userId;

  // Sign-up is not finished until the onboarding wizard is completed. Older
  // app builds never opened the wizard, so enforce it here, not only in the UI.
  const { data: prof, error: profErr } = await admin
    .from("profiles").select("onboarding_completed").eq("id", userId).maybeSingle();
  if (profErr) return json({ error: "server_error", message: "Please try again." }, 503);
  if (!prof?.onboarding_completed) {
    return json({
      error: "onboarding_required",
      message: "Please finish setting up your profile before trading. Update the app if the setup screen does not appear.",
    }, 403);
  }

  let raw: unknown;
  try { raw = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return json({ error: "invalid_request", details: parsed.error.flatten().fieldErrors }, 400);
  const b = parsed.data;

  // The admin pause stops new trades. Closing a holding always stays possible.
  const opens = b.action === "stock_market" || b.action === "stock_bracket" || b.action === "crypto_market" || b.action === "crypto_place_order";
  if (opens && await featureOn("paper_trading_kill", false)) {
    return json({ error: "trading_paused", message: "Paper trading is paused right now. You can still close holdings." }, 423);
  }
  const buysCrypto = (b.action === "crypto_market" && b.side === "buy") || b.action === "crypto_place_order";
  if (buysCrypto && !await featureOn("crypto_enabled", true)) {
    return json({ error: "crypto_unavailable", message: "Crypto trading is turned off right now." }, 423);
  }

  try {
    let out: unknown;
    switch (b.action) {
      case "stock_market": out = await stockMarket(userId, b); break;
      case "stock_close": out = await stockClose(userId, b.position_id, b.trade_id); break;
      case "stock_fill_order": out = await stockFillOrder(userId, b.order_id); break;
      case "stock_bracket": out = await stockBracket(userId, b); break;
      case "crypto_market": out = await cryptoMarket(userId, b); break;
      case "crypto_close": out = await cryptoClose(userId, b.position_id, b.trade_id); break;
      case "crypto_place_order": out = await cryptoPlaceOrder(userId, b); break;
      case "crypto_fill_order": out = await cryptoFillOrder(userId, b.order_id); break;
      case "sip_sell": out = await sipSell(userId, b.holding_id, b.quantity); break;
    }
    return json(out);
  } catch (e) {
    if (e instanceof TradeError) return json({ error: e.code, message: e.message, ...e.extra }, e.status);
    console.error("[paper-trade] unexpected", e);
    return json({ error: "server_error", message: "Trade could not be completed. Please try again." }, 500);
  }
});
