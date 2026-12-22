// Read-only adapters for approved external market-data sources used by the
// Tools tab. Server-side only: the client never calls these upstreams
// directly. Each helper returns a typed unavailable state on outage so
// callers can surface it without masquerading as live delivery.

export type ThirdPartyError = { kind: 'unavailable' | 'restricted' | 'rate_limited'; message: string };

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function fetchJson(url: string, origin: string, timeoutMs = 7000): Promise<unknown> {
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9', Origin: origin, Referer: origin + '/' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 429) throw <ThirdPartyError>{ kind: 'rate_limited', message: 'Source rate limit reached.' };
  if (res.status === 401 || res.status === 403) throw <ThirdPartyError>{ kind: 'restricted', message: 'Source access restricted.' };
  if (!res.ok) throw <ThirdPartyError>{ kind: 'unavailable', message: `Source returned ${res.status}` };
  const ct = res.headers.get('content-type') ?? '';
  if (!ct.includes('json')) throw <ThirdPartyError>{ kind: 'unavailable', message: 'Unexpected source response.' };
  return res.json();
}

// ---------- Kotak Neo: FII/DII net flows ----------
// Cash shape:  { data: { daily: [ {date:"21-DEC-2026", buyFii, sellFii, netFii, buyDii, sellDii, netDii, niftyClosedPrice, niftyChangePercentage}, ... ] } }
// F&O shape:   { data: { daily: [ {date:"21-DEC-2026", netIdxFutures, netIdxOptions, netStockFutures, netStockOptions, fiiFutures, fiiOptions, niftyClosedPrice, niftyChangePercentage, ...}, ... ] } }

export interface CashFlow { date: string; fiiNet: number; diiNet: number; fiiBuy: number; fiiSell: number; diiBuy: number; diiSell: number; niftyClose?: number; niftyChangePct?: number; }
export interface FnoFlow { date: string; fiiFutures: number; fiiOptions: number; netIdxFutures: number; netIdxOptions: number; netStockFutures: number; netStockOptions: number; niftyClose?: number; niftyChangePct?: number; }

const NEO_BASE = () => Deno.env.get('KOTAK_NEO_BASE')?.trim() || 'https://neo.kotaksecurities.com';

export async function fetchFiiDiiCash(): Promise<CashFlow[]> {
  const base = NEO_BASE();
  const raw = await fetchJson(`${base}/api/fii-dii/external/cash`, base) as { data?: { daily?: unknown[] } };
  const rows = raw?.data?.daily ?? [];
  if (!Array.isArray(rows)) return [];
  const out: CashFlow[] = [];
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const date = parseKotakDate(String(r.date ?? ''));
    if (!date) continue;
    out.push({ date, fiiBuy: num(r.buyFii), fiiSell: num(r.sellFii), fiiNet: num(r.netFii), diiBuy: num(r.buyDii), diiSell: num(r.sellDii), diiNet: num(r.netDii), niftyClose: num(r.niftyClosedPrice) || undefined, niftyChangePct: num(r.niftyChangePercentage) || undefined });
  }
  return out.sort((a, b) => a.date < b.date ? 1 : -1);
}

export async function fetchFiiDiiFno(): Promise<FnoFlow[]> {
  const base = NEO_BASE();
  const raw = await fetchJson(`${base}/api/fii-dii/external/fno`, base) as { data?: { daily?: unknown[] } };
  const rows = raw?.data?.daily ?? [];
  if (!Array.isArray(rows)) return [];
  const out: FnoFlow[] = [];
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const date = parseKotakDate(String(r.date ?? ''));
    if (!date) continue;
    out.push({ date, fiiFutures: num(r.fiiFutures), fiiOptions: num(r.fiiOptions), netIdxFutures: num(r.netIdxFutures), netIdxOptions: num(r.netIdxOptions), netStockFutures: num(r.netStockFutures), netStockOptions: num(r.netStockOptions), niftyClose: num(r.niftyClosedPrice) || undefined, niftyChangePct: num(r.niftyChangePercentage) || undefined });
  }
  return out.sort((a, b) => a.date < b.date ? 1 : -1);
}

const MONTH: Record<string, string> = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
function parseKotakDate(s: string): string | null {
  // "21-DEC-2026" -> "2026-12-21"
  const m = s.trim().toUpperCase().match(/^(\d{1,2})-([A-Z]{3})-(\d{4})$/);
  if (!m) return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  const mon = MONTH[m[2]]; if (!mon) return null;
  return `${m[3]}-${mon}-${m[1].padStart(2, '0')}`;
}

// ---------- Moneycontrol: sector / index heat-map ----------
// category-wise-list?ex=N|B returns one row per index/sector with advance/decline counts and change%.
// This is what the ZeroStake "market heatmap" reads.
export interface HeatmapTile { indexId: string; name: string; bridgeSymbol: string; advance: number; decline: number; ltp: number; change: number; changePer: number; lastUpdated: string; }
export interface HeatmapGroup { exchange: 'NSE' | 'BSE'; tiles: HeatmapTile[]; }

const MC_BASE = () => Deno.env.get('MONEYCONTROL_BASE')?.trim() || 'https://api.moneycontrol.com';

export async function fetchIndexHeatmap(ex: 'N' | 'B'): Promise<HeatmapTile[]> {
  const base = MC_BASE();
  const raw = await fetchJson(`${base}/mcapi/v1/indices/ad-ratio/category-wise-list?ex=${ex}`, 'https://www.moneycontrol.com') as { success?: number; data?: unknown };
  if (raw?.success !== 1 || !Array.isArray(raw.data)) return [];
  const out: HeatmapTile[] = [];
  for (const row of raw.data as unknown[]) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const parseN = (v: unknown) => Number(String(v ?? '').replace(/,/g, '')) || 0;
    out.push({
      indexId: String(r.indexId ?? ''),
      name: String(r.indexName ?? '').trim(),
      bridgeSymbol: String(r.bridgeSymbol ?? ''),
      advance: Number(r.advance ?? 0),
      decline: Number(r.decline ?? 0),
      ltp: parseN(r.ltp),
      change: parseN(r.change),
      changePer: parseN(r.changePer),
      lastUpdated: String(r.lastUpdated ?? ''),
    });
  }
  return out.filter(t => t.name);
}

export async function fetchSectorHeatmap(exchange: 'NSE' | 'BSE' | 'BOTH' = 'NSE'): Promise<HeatmapGroup[]> {
  const groups: HeatmapGroup[] = [];
  if (exchange === 'NSE' || exchange === 'BOTH') groups.push({ exchange: 'NSE', tiles: await fetchIndexHeatmap('N') });
  if (exchange === 'BSE' || exchange === 'BOTH') groups.push({ exchange: 'BSE', tiles: await fetchIndexHeatmap('B') });
  return groups.filter(g => g.tiles.length > 0);
}

// ---------- Groww: instrument search (F&O enabled filter) ----------
// Cross-source fallback for /tools/fno-search when the local
// fno_instrument_specs table has thin coverage. Returns only F&O-eligible
// entries (indices with fo_enabled, stocks with fo_enabled, option-chain
// entries) so results stay on-topic for the F&O tools tab.
export interface GrowwSearchHit { underlying: string; name: string; entityType: 'Index' | 'Stocks' | 'OPTION_CHAIN' | 'Other'; logoUrl: string | null; nse: string | null; bse: string | null; foEnabled: boolean; }

const GROWW_BASE = () => Deno.env.get('GROWW_SEARCH_BASE')?.trim() || 'https://groww.in';
const GROWW_APP_ID = () => Deno.env.get('GROWW_APP_ID')?.trim() || 'growwWeb';

export async function fetchGrowwSearch(query: string, usStocks = false): Promise<GrowwSearchHit[]> {
  if (!query.trim()) return [];
  const base = GROWW_BASE();
  const url = `${base}/v1/api/search/v3/query/global_v2/st_query_global_v3?from=0&is_us_stocks=${usStocks ? 1 : 0}&query=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json', 'Accept-Language': 'en-US,en;q=0.9', Origin: base, Referer: base + '/', 'x-app-id': GROWW_APP_ID() },
    signal: AbortSignal.timeout(7000),
  });
  if (res.status === 429) throw <ThirdPartyError>{ kind: 'rate_limited', message: 'Groww rate limit reached.' };
  if (res.status === 401 || res.status === 403) throw <ThirdPartyError>{ kind: 'restricted', message: 'Groww search restricted.' };
  if (!res.ok) throw <ThirdPartyError>{ kind: 'unavailable', message: `Groww returned ${res.status}` };
  const raw = await res.json() as { data?: { content?: unknown[] } };
  const content = raw?.data?.content ?? [];
  if (!Array.isArray(content)) return [];
  const out: GrowwSearchHit[] = [];
  const seen = new Set<string>();
  for (const row of content) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const entityType = String(r.entity_type ?? '') as GrowwSearchHit['entityType'];
    const foEnabled = r.fo_enabled === 1 || r.fo_enabled === true;
    // Keep only F&O-eligible rows for the F&O search tool.
    if (!(entityType === 'OPTION_CHAIN' || (entityType === 'Stocks' && foEnabled) || (entityType === 'Index' && foEnabled))) continue;
    const nse = r.nse_scrip_code ? String(r.nse_scrip_code) : null;
    const bse = r.bse_scrip_code ? String(r.bse_scrip_code) : null;
    const symbol = r.symbol ? String(r.symbol) : null;
    const underlying = (nse || symbol || String(r.search_id ?? '') || String(r.id ?? '')).toUpperCase();
    if (!underlying) continue;
    const key = `${underlying}|${entityType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      underlying,
      name: String(r.company_short_name ?? r.title ?? underlying),
      entityType: (['Index', 'Stocks', 'OPTION_CHAIN'].includes(entityType) ? entityType : 'Other') as GrowwSearchHit['entityType'],
      logoUrl: r.logo_url ? String(r.logo_url) : null,
      nse, bse, foEnabled,
    });
  }
  return out;
}
