import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { anonRateKey, authenticateOptional, priceRateLimit } from '../_shared/edgeGuard.ts';
import { parseRequest, type DataResult, type Instrument } from '../_shared/fno/model.ts';
import { filterContracts, IngestionService } from '../_shared/fno/pipeline.ts';
import { isAnyFnoMarketOpen, isFnoMarketOpen, isMcxMarketOpen } from '../_shared/options/instruments.ts';
import { parseContracts, pickPrices } from '../_shared/fno/prices.ts';
import { createLogger } from '../_shared/telemetry/logger.ts';
import { readInstruments } from './store.ts';
import { policy, source, STORELESS, store } from './config.ts';
import { refreshLimited } from '../_shared/fno/refresh.ts';

const marketOpen = isAnyFnoMarketOpen;
const logger = createLogger('fno-live');
// Storeless mode has an empty in-memory cache on cold start; if we respect the
// "market closed" gate the function returns `no_released_snapshot` forever outside
// session hours because it never runs the first fetch. upstream actually serves the
// last-traded snapshot 24/7, so when storeless we force the gate open.
const marketOpenEffective = STORELESS ? (() => true) : marketOpen;
const service = new IngestionService(source, store, policy, Date.now, marketOpenEffective, false, data => logger.info('ingestion', data));

// Storeless mode has no catalogue table. A normal deployment can also have an
// empty catalogue after provisioning; in both cases discover from the already
// approved adapter instead of rejecting every otherwise-supported instrument.
// Cache empty and populated discoveries for at least a minute to avoid proxy storms.
let discoveryCache: { at: number; items: Instrument[] } | null = null;
async function listInstruments(): Promise<Instrument[]> {
  if (discoveryCache && Date.now() - discoveryCache.at < Math.max(60_000, policy.refreshSeconds * 1000)) return discoveryCache.items;
  const stored = STORELESS ? [] : await readInstruments(source.id);
  const items = stored.length ? stored : (await source.discover()).filter(item => item.enabled);
  discoveryCache = { at: Date.now(), items };
  return items;
}
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  // fno-live is a data-relay (upstream → UI) with no per-user state, so anonymous
  // callers are allowed — this project may be deployed to a Supabase that is
  // DIFFERENT from where the user signed in. Rate-limit by user id when present,
  // by client IP otherwise.
  const auth = await authenticateOptional(req, corsHeaders);
  if (auth.error) return auth.error;
  try {
    let input: ReturnType<typeof parseRequest>;
    let priced: ReturnType<typeof parseContracts> = [];
    try {
      const body = await req.json().catch(() => null);
      input = parseRequest(body);
      if (input.operation === 'prices') priced = parseContracts((body as Record<string, unknown>).contracts);
    } catch (error) { return respond({ error: error instanceof Error ? error.message : 'Invalid contract request.' }, 400); }
    const rateKey = auth.userId ?? anonRateKey(req);
    // 120 requests / 60 s = 2 req/s per user. Pro cadence (1 s poll on chain,
    // futures, quote) peaks at ~1 req/s per subscribed board → one subscribed
    // instrument comfortably fits, three in parallel still fit under the ceiling.
    // The server's single-flight memory cache (memorySeconds=2) deduplicates
    // concurrent requests for the same instrument so raising this ceiling does
    // NOT raise upstream upstream load — upstream is capped by UPSTREAM_MIN_INTERVAL.
    const limit = await priceRateLimit({ scope: 'fno-live', key: rateKey, max: 120, windowSeconds: 60 });
    // Expected feed throttling is an unavailable data state, not a runtime error.
    // Keep the same protective limit and tell every client when it can retry.
    if (!limit.allowed) return respond(refreshLimited(limit.retryAfterSeconds));
    const instruments = await listInstruments();
    if (input.operation === 'status') return respond({ status: source.id === 'unconfigured' ? 'unavailable' : 'configured', source: source.id, mode: policy.mode, refreshSeconds: policy.refreshSeconds, delaySeconds: policy.delaySeconds, marketOpen: marketOpen(Date.now()), supportedInstruments: instruments.length });
    if (input.operation === 'underlyings') return respond({ status: source.id === 'unconfigured' ? 'unavailable' : 'available', instruments, requestedCoverage: ['NIFTY','HDFCBANK'], message: source.id === 'unconfigured' ? 'An authorized F&O data source is not configured.' : undefined });
    if (source.id === 'unconfigured') return respond({ status: 'unavailable', code: 'not_configured', message: 'An authorized F&O data source is not configured.', retryAfterSeconds: policy.refreshSeconds } satisfies DataResult);
    const instrument = instruments.find(row => row.symbol === input.underlying);
    // Unknown symbol on the approved source is market-data unavailability, not a
    // validation failure (AGENTS.md: typed unavailable state, no HTTP error).
    // A stale installed-app build or a symbol dropped from the upstream catalog
    // between releases used to fire a 400 here and surface as has_blank_screen
    // in the client's runtime-error telemetry.
    if (!instrument) return respond({ status: 'unavailable', code: 'not_configured', message: `Instrument ${input.underlying} is not available on the approved source.`, retryAfterSeconds: policy.refreshSeconds } satisfies DataResult);

    // Exact contracts, across expiries and futures, for positions and order sheets.
    if (input.operation === 'prices') {
      const months = [...new Set(priced.filter(c => c.kind === 'option').map(c => c.expiry))];
      const results = await Promise.all([
        ...months.map(month => service.read(instrument, 'options', undefined, month)),
        ...(priced.some(c => c.kind === 'future') ? [service.read(instrument, 'futures')] : []),
      ]);
      const answered = results.filter(r => r.status !== 'unavailable');
      if (!answered.length) return respond(results[0]);
      const snapshots = answered.map(r => r.snapshot);
      return respond({ status: answered.length < results.length ? 'degraded' : 'available', prices: pickPrices(snapshots, priced), spot: snapshots[0].underlying.lastPrice, exchangeAt: snapshots[0].exchangeAt });
    }

    // Quote operation: minimal underlying+expiries payload shaped like FnoQuote so
    // the UI's useFnoQuote can treat this project as a quote source for MCX/indices
    // without needing Lovable's fno-paper to redeploy. Driven off the chain snapshot.
    if (input.operation === 'quote') {
      const chainResult = await service.read(instrument, 'options');
      if (chainResult.status === 'unavailable') return respond(chainResult);
      const snap = chainResult.snapshot;
      // Options expiries: prefer the chain's full ladder (expiryDetailsDto
      // .expiryDates has every weekly + monthly); fall back to the contract
      // list if the adapter didn't surface it.
      const expiries = snap.allExpiries?.length
        ? [...snap.allExpiries].sort()
        : [...new Set(snap.contracts.map(c => c.expiry))].sort();
      // Futures expiries: fetch separately — they're ALWAYS monthly while
      // index options have weekly too, so a NIFTY futures picker shouldn't
      // show "2 Dec weekly". Degrade silently if the futures call fails.
      let futuresExpiries = expiries;
      try {
        const futResult = await service.read(instrument, 'futures');
        if (futResult.status !== 'unavailable') {
          const futs = [...new Set(futResult.snapshot.contracts.map(c => c.expiry))].sort();
          if (futs.length) futuresExpiries = futs;
        }
      } catch { /* leave futuresExpiries == options list */ }
      const lotByExpiry: Record<string, number> = {};
      for (const c of snap.contracts) {
        const lot = Number(c.lotSize);
        if (Number.isFinite(lot) && lot > 0 && !(c.expiry in lotByExpiry)) lotByExpiry[c.expiry] = lot;
      }
      const defaultLot = expiries[0] ? lotByExpiry[expiries[0]] : null;
      const strikes = [...new Set(snap.contracts.map(c => Number(c.strike)).filter(s => Number.isFinite(s) && s > 0))].sort((a, b) => a - b);
      const strikeStep = strikes.length >= 2 ? strikes[1] - strikes[0] : null;
      const spot = snap.underlying.lastPrice;
      const exchangeAtMs = Date.parse(snap.exchangeAt);
      return respond({
        status: chainResult.status,
        quote: {
          symbol: input.underlying,
          spot,
          prevClose: null,
          iv: null,            // UI falls back to India VIX / fallbackIv when null
          ivSource: 'fallback',
          asOf: Number.isFinite(exchangeAtMs) ? exchangeAtMs : Date.now(),
          pricedAt: Date.now(),
          marketOpen: (instrument.category === 'commodity' ? isMcxMarketOpen : isFnoMarketOpen)(Date.now()),
          expiries,
          futuresExpiries,
          lotSize: defaultLot ?? 0,
          strikeStep,
          lotSizesByExpiry: lotByExpiry,
        },
        source: snap.source,
        freshness: chainResult.freshness,
      });
    }

    const result = await service.read(instrument, input.kind, input.operation === 'replay' && input.at ? Date.parse(input.at) : undefined, input.operation === 'replay' ? undefined : input.expiry);
    if (result.status === 'unavailable') return respond(result);
    const filtered = filterContracts(result.snapshot, input.expiry, Date.now(), input.operation === 'replay');
    if (input.expiry && filtered.code) return respond({ status: 'unavailable', code: filtered.code, message: 'The requested expiry has no available contracts.', retryAfterSeconds: policy.refreshSeconds });
    // Options: prefer the chain's full expiry ladder (upstream returns one
    // expiry's strikes at a time, but expiryDetailsDto.expiryDates has them
    // all — weekly + monthly). Futures already have one bar per expiry so
    // the contract-derived list is correct.
    const expiries = result.snapshot.kind === 'options' && result.snapshot.allExpiries?.length
      ? [...result.snapshot.allExpiries]
      : [...new Set(filtered.contracts.map(row => row.expiry))];
    if (input.operation === 'expiries') return respond({ status: result.status, expiries, exchangeAt: result.snapshot.exchangeAt, ingestedAt: result.snapshot.ingestedAt, freshness: result.freshness });
    // Page by strike so CE and PE cannot split across pages; never fetch per strike.
    const keys = [...new Set(filtered.contracts.map(row => result.snapshot.kind === 'options' ? String(row.strike) : row.id))];
    const page = new Set(keys.slice(input.offset, input.offset + input.limit));
    return respond({ ...result, snapshot: { ...result.snapshot, contracts: filtered.contracts.filter(row => page.has(result.snapshot.kind === 'options' ? String(row.strike) : row.id)) }, expiries,
      pagination: { total: keys.length, offset: input.offset, limit: input.limit, nextOffset: input.offset + input.limit < keys.length ? input.offset + input.limit : null } });
  } catch (error) {
    console.error('[fno-live] Request processing failed', error instanceof Error ? error.message : String(error));
    return respond({ error: 'Could not process this request. Please retry.' }, 500);
  }
});