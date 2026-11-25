import { SourceError, type Contract, type ContractKind, type Instrument, type Snapshot, type Underlying } from './model.ts';

interface GrowwLiveData {
  close?: number; ltp?: number; dayChange?: number; dayChangePerc?: number;
  oi?: number; prevOI?: number;
}
interface GrowwGreeks {
  delta?: number; gamma?: number; theta?: number; vega?: number;
  rho?: number; iv?: number; pop?: number;
}
interface GrowwLeg {
  growwContractId?: string; displayName?: string; longDisplayName?: string;
  token?: string; marketLot?: number;
  liveData?: GrowwLiveData; greeks?: GrowwGreeks; markers?: string[];
}
interface GrowwStrike { strikePrice?: number; ce?: GrowwLeg; pe?: GrowwLeg }
interface GrowwAggregated {
  currentExpiry?: string; expiryDates?: string[]; lotSize?: number;
  freezeQty?: number; maxOI?: number;
}
interface GrowwCompany {
  gsin?: string; name?: string; shortName?: string; searchId?: string;
  scripCode?: string; symbol?: string; exchange?: string;
  liveData?: GrowwLiveData;
}
interface GrowwSSRData {
  optionChain?: { optionContracts?: GrowwStrike[]; aggregatedDetails?: GrowwAggregated };
  company?: GrowwCompany;
  optionChainConfig?: Record<string, unknown>;
}

const NEXT_DATA_RE = /<script\s+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/;

export function extractSSRData(html: string): GrowwSSRData {
  const match = NEXT_DATA_RE.exec(html);
  if (!match?.[1]) throw new SourceError('schema_changed', 'SSR data not found in page.');
  try {
    const root = JSON.parse(match[1]);
    const data = root?.props?.pageProps?.data;
    if (!data) throw new SourceError('schema_changed', 'Page data missing from SSR payload.');
    return data as GrowwSSRData;
  } catch (e) {
    if (e instanceof SourceError) throw e;
    throw new SourceError('schema_changed', 'SSR JSON parse failed.');
  }
}

function growwExpiryToIso(expiry: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return expiry;
  return null;
}

function contractFromLeg(
  leg: GrowwLeg, side: 'CE' | 'PE', strikeRupees: number, expiry: string,
  instrument: Instrument, source: string, ingestedAt: string, exchangeAt: string,
): Contract | null {
  if (!leg.growwContractId) return null;
  const live = leg.liveData;
  const oiChange = live?.oi != null && live?.prevOI != null ? live.oi - live.prevOI : null;
  return {
    id: leg.growwContractId,
    underlying: instrument.symbol,
    expiry,
    kind: 'options',
    strike: strikeRupees,
    optionType: side,
    ltp: live?.ltp ?? null,
    previousClose: live?.close ?? null,
    change: live?.dayChange ?? null,
    changePercent: live?.dayChangePerc ?? null,
    bid: null,
    ask: null,
    volume: null,
    oi: live?.oi ?? null,
    oiChange,
    iv: leg.greeks?.iv != null ? leg.greeks.iv / 100 : null,
    lotSize: leg.marketLot ?? null,
    exchangeAt,
    ingestedAt,
    source,
    quality: live?.ltp != null ? 'validated' : 'partial',
  };
}

export function normalizeGrowwOptions(
  data: GrowwSSRData, instrument: Instrument, source: string, ingestedAt: string,
): Snapshot {
  const oc = data.optionChain;
  const strikes = oc?.optionContracts;
  if (!strikes?.length) throw new SourceError('schema_changed', 'No option contracts in Groww response.');

  const agg = oc?.aggregatedDetails;
  const company = data.company;
  const exchangeAt = ingestedAt;

  const contracts: Contract[] = [];
  const ids = new Set<string>();

  for (const row of strikes) {
    if (row.strikePrice == null) continue;
    const strikeRupees = row.strikePrice / 100;

    for (const [side, leg] of [['CE', row.ce], ['PE', row.pe]] as const) {
      if (!leg) continue;
      const contract = contractFromLeg(leg, side, strikeRupees, agg?.currentExpiry ?? '', instrument, source, ingestedAt, exchangeAt);
      if (!contract || ids.has(contract.id)) continue;
      ids.add(contract.id);
      contracts.push(contract);
    }
  }

  if (!contracts.length) throw new SourceError('schema_changed', 'No valid contracts after normalization.');

  contracts.sort((a, b) => a.expiry.localeCompare(b.expiry) || (a.strike ?? 0) - (b.strike ?? 0));

  const underlying: Underlying = {
    exchange: instrument.category === 'commodity' ? 'MCX' : 'NSE',
    symbol: instrument.symbol,
    name: company?.name ?? instrument.name,
    category: instrument.category,
    lastPrice: company?.liveData?.ltp ?? null,
    marketStatus: 'unknown',
    lastSuccessfulUpdate: ingestedAt,
  };

  return {
    source,
    kind: 'options',
    exchangeAt,
    ingestedAt,
    underlying,
    contracts,
    quality: contracts.some(c => c.quality === 'partial') ? 'partial' : 'validated',
    rejectedRows: 0,
  };
}

export function growwExpiries(data: GrowwSSRData): string[] {
  return (data.optionChain?.aggregatedDetails?.expiryDates ?? [])
    .map(growwExpiryToIso)
    .filter((e): e is string => e !== null);
}
