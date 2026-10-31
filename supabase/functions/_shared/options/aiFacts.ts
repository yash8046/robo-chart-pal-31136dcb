// Server-computed facts for F&O AI Insight plus output guards. The model only describes
// these numbers; it never receives client prices and its text is filtered for directives.
import { analyticalProvider, atmStrike, strikeIv, type MarketInputs } from './chain.ts';
import { expiryMs, type FnoInstrument } from './instruments.ts';
import { priceLeg, requiredMargin } from './ledger.ts';
import { analyzeStrategy, type LegSpec, type PricedLeg } from './strategy.ts';

export type Bias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export interface InsightOutput { bias: Bias; headline: string; observations: string[] }

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface VixContext { current: number | null; avg20: number | null; percentile90d: number | null }

export function vixContext(closes: number[], current: number | null): VixContext {
  const valid = closes.filter(c => c > 0);
  const last20 = valid.slice(-20);
  const avg20 = last20.length >= 10 ? last20.reduce((s, c) => s + c, 0) / last20.length : null;
  const ref = current ?? valid[valid.length - 1] ?? null;
  const percentile = ref !== null && valid.length >= 20 ? valid.filter(c => c <= ref).length / valid.length : null;
  return { current: ref === null ? null : r2(ref), avg20: avg20 === null ? null : r2(avg20), percentile90d: percentile === null ? null : r2(percentile) };
}

export function chainFacts(inst: FnoInstrument, expiry: string, market: MarketInputs, vix: VixContext) {
  const rows = analyticalProvider.computeChain(inst, expiry, market, 6);
  const atm = atmStrike(market.spot, inst.strikeStep);
  const atmRow = rows.find(r => r.strike === atm)!;
  const straddle = atmRow.ce.ltp + atmRow.pe.ltp;
  const daysToExpiry = Math.max(0, (expiryMs(expiry) - market.nowMs) / 86_400_000);
  const otmPut = rows[0], otmCall = rows[rows.length - 1];
  return {
    instrument: inst.symbol, expiry, spot: r2(market.spot), daysToExpiry: r1(daysToExpiry), atmStrike: atm,
    atmCallPremium: atmRow.ce.ltp, atmPutPremium: atmRow.pe.ltp, atmStraddle: r2(straddle),
    impliedMovePct: r2((straddle / market.spot) * 100),
    atmIvPct: r1(strikeIv(atm, market) * 100),
    otmPutIvPct: r1(otmPut.pe.iv * 100), otmCallIvPct: r1(otmCall.ce.iv * 100),
    skewShape: 'symmetric model smile (no exchange quotes connected, so true put/call skew is not observable)',
    putCallRatio: 'not available: no licensed open-interest feed is connected',
    indiaVix: vix,
    dayChangePct: market.prevClose ? r2(((market.spot - market.prevClose) / market.prevClose) * 100) : null,
  };
}

export function strategyFacts(inst: FnoInstrument, expiry: string, legs: LegSpec[], market: MarketInputs, marginPct?: number) {
  const priced: PricedLeg[] = legs.map(l => ({ ...l, entryPrice: priceLeg(l, inst, expiry, market) }));
  const a = analyzeStrategy(priced, inst.lotSize, expiry, market, 60);
  const signs = a.curve.map(p => Math.sign(Math.round(p.expiry)));
  const left = a.curve[0]?.expiry ?? 0, right = a.curve[a.curve.length - 1]?.expiry ?? 0, mid = a.curve[Math.floor(a.curve.length / 2)]?.expiry ?? 0;
  const shape = left > mid && right > mid ? 'gains at both extremes, loses near the centre' : left < mid && right < mid ? 'gains near the centre, loses at both extremes' : right > left ? 'gains as the underlying rises' : left > right ? 'gains as the underlying falls' : 'flat';
  return {
    instrument: inst.symbol, expiry, spot: r2(market.spot), lotSize: inst.lotSize,
    legs: priced.map(l => ({ leg: `${l.side === 'buy' ? 'purchased' : 'written'} ${l.kind === 'future' ? 'future' : `${l.strike} ${l.optionType}`}`, lots: l.lots, modelPremium: l.entryPrice })),
    maxProfit: a.maxProfit === null ? 'unlimited' : r2(a.maxProfit), maxLoss: a.maxLoss === null ? 'unlimited' : r2(a.maxLoss),
    breakevens: a.breakevens.map(b => Math.round(b)), netPremium: r2(a.netPremium),
    netGreeks: { delta: r1(a.greeks.delta), gamma: r2(a.greeks.gamma), thetaPerDay: r1(a.greeks.theta), vega: r1(a.greeks.vega) },
    probabilityOfProfit: a.probabilityOfProfit === null ? null : r2(a.probabilityOfProfit),
    marginEstimate: requiredMargin(priced, inst.lotSize, expiry, market, marginPct),
    payoffShape: shape, signChanges: signs.reduce((n, s, i) => n + (i && s && signs[i - 1] && s !== signs[i - 1] ? 1 : 0), 0),
  };
}

/** Sentences that read as instructions or levels are dropped (observational voice only). */
const DIRECTIVE = /\b(buy|sell|buying|selling|go long|go short|enter|exit|entry point|price target|target price|stop[- ]?loss|you should|we recommend|recommend(ed)?|advis(e|ed)|guarantee[ds]?|sure profit)\b/i;

export function sanitizeInsight(raw: unknown): InsightOutput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const bias = r.bias === 'BULLISH' || r.bias === 'BEARISH' ? r.bias : 'NEUTRAL';
  const clean = (s: unknown) => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 280) : '';
  const observations = (Array.isArray(r.observations) ? r.observations : []).map(clean).filter(s => s && !DIRECTIVE.test(s)).slice(0, 6);
  const headline = clean(r.headline);
  if (!observations.length) return null;
  return { bias, headline: headline && !DIRECTIVE.test(headline) ? headline : 'Structural observations', observations };
}

export interface GeneratedStrategy { name: string; description: string; legs: LegSpec[] }

/** Maps model output (strike offsets in steps from ATM) onto valid legs on the strike grid. */
export function sanitizeGeneratedLegs(raw: unknown, inst: FnoInstrument, spot: number): GeneratedStrategy | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const atm = atmStrike(spot, inst.strikeStep);
  const legs: LegSpec[] = [];
  for (const l of (Array.isArray(r.legs) ? r.legs : []).slice(0, 4)) {
    if (!l || typeof l !== 'object') continue;
    const x = l as Record<string, unknown>;
    const side = x.side === 'sell' ? 'sell' : x.side === 'buy' ? 'buy' : null;
    const lots = Math.min(10, Math.max(1, Math.round(Number(x.lots) || 1)));
    if (!side) continue;
    if (x.type === 'FUT') { legs.push({ kind: 'future', side, lots }); continue; }
    if (x.type !== 'CE' && x.type !== 'PE') continue;
    const offset = Math.max(-15, Math.min(15, Math.round(Number(x.strikeOffset) || 0)));
    const strike = atm + offset * inst.strikeStep;
    if (strike > 0) legs.push({ kind: 'option', optionType: x.type, strike, side, lots });
  }
  if (!legs.length) return null;
  const text = (s: unknown, n: number, fallback: string) => typeof s === 'string' && s.trim() && !DIRECTIVE.test(s) ? s.trim().slice(0, n) : fallback;
  return { name: text(r.name, 40, 'AI starting point'), description: text(r.description, 240, 'Starting-point structure for your review.'), legs };
}
