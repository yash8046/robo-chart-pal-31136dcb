// Answers of the symbol search services in one form, and the order in which they are asked.
// Free of Deno and network calls, so src/test/searchFallback.test.ts can check it.

export interface StockSearchHit {
  id: string;
  searchId: string;
  title: string;
  entityType: string | null;
  exchange: string | null;
  symbol: string | null;
  nseScriptCode: string | null;
  bseScriptCode: string | null;
  upstreamContractId: string | null;
  /** Futures and options only. */
  expiry?: string | null;
  strike?: number | null;
  optionType?: 'CE' | 'PE' | null;
}

const text = (v: unknown) => (typeof v === 'string' && v ? v : null);

export function readGrowwHits(body: unknown): StockSearchHit[] {
  const rows = (body as { data?: { content?: unknown } } | null)?.data?.content;
  return (Array.isArray(rows) ? rows : []).map((row: Record<string, unknown>) => ({
    id: String(row.id ?? ''),
    searchId: String(row.search_id ?? row.id ?? ''),
    title: String(row.title ?? ''),
    entityType: text(row.entity_type),
    exchange: text(row.exchange),
    symbol: text(row.symbol),
    nseScriptCode: text(row.nse_scrip_code),
    bseScriptCode: text(row.bse_scrip_code),
    upstreamContractId: text(row.groww_contract_id),
    expiry: text(row.expiry),
    optionType: row.option_type === 'CE' || row.option_type === 'PE' ? row.option_type : null,
  }));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SEGMENTS: Record<string, string> = { NSE_FO: 'NSE', BSE_FO: 'BSE', MCX_FO: 'MCX' };

/** Futures and options of the Upstox search. Its shares are left out: they carry no company page id, and
 *  a commodity listed on NSE (NSE_COM) is not the MCX contract this app trades. */
export function readUpstoxHits(body: unknown): StockSearchHit[] {
  const rows = (body as { data?: { searchList?: unknown } } | null)?.data?.searchList;
  return (Array.isArray(rows) ? rows : []).flatMap((row: { attributes?: Record<string, unknown> }) => {
    const a = row?.attributes ?? {};
    const exchange = SEGMENTS[String(a.segment)], symbol = text(a.assetSymbol), type = a.instrumentType;
    const date = /^(\d{1,2}) ([A-Za-z]{3}) (\d{2})$/.exec(String(a.expiry ?? ''));
    const month = date ? MONTHS.indexOf(date[2].toLowerCase()) + 1 : 0;
    if (!exchange || !symbol || !date || !month || (type !== 'FUT' && type !== 'CE' && type !== 'PE')) return [];
    const strike = Number(a.strikePrice);
    if (type !== 'FUT' && !(strike > 0)) return [];
    const day = `${date[1].padStart(2, '0')} ${date[2]}`;
    return [{
      id: String(a.instrumentKey ?? ''), searchId: '', exchange, symbol, nseScriptCode: null, bseScriptCode: null, upstreamContractId: null,
      title: type === 'FUT' ? `${symbol} ${day} Fut` : `${symbol} ${day} ${strike} ${type === 'CE' ? 'Call' : 'Put'}`,
      entityType: type === 'FUT' ? 'Future' : 'Option',
      expiry: `20${date[3]}-${String(month).padStart(2, '0')}-${date[1].padStart(2, '0')}`,
      strike: type === 'FUT' ? null : strike, optionType: type === 'FUT' ? null : type,
    }];
  });
}

/** The first service that finds something. An empty answer or an error asks the next one. Throws only when
 *  none of them answered at all. */
export async function firstHits(sources: (() => Promise<StockSearchHit[]>)[]): Promise<StockSearchHit[]> {
  let answered = false, error: unknown;
  for (const ask of sources) {
    try {
      const hits = await ask();
      if (hits.length) return hits;
      answered = true;
    } catch (e) { error ??= e; }
  }
  if (!answered && error) throw error;
  return [];
}
