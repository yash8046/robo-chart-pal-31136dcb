import { describe, expect, it } from 'vitest';
import { realizedVolatility, stockTicks } from '../../supabase/functions/_shared/options/volatility';
import { chainPollSeconds, settingsFromFlags } from '../../supabase/functions/_shared/options/settings';
import { instrumentForExpiry, specRowsToInstruments, listExpiries } from '../../supabase/functions/_shared/options/instruments';
import { importStockCatalogue } from '../../supabase/functions/_shared/options/catalogImport';
import { accessibleReplayDates } from '../../supabase/functions/_shared/replay/access';
import { analyticalProvider } from '../../supabase/functions/_shared/options/chain';
import { priceLeg } from '../../supabase/functions/_shared/options/ledger';

const csv = 'UNDERLYING,SYMBOL,NOV-26,DEC-26,JAN-27\nState Bank,SBIN,750,750,750\nHDFC Bank,HDFCBANK,650,650,750\nReliance,RELIANCE,500,500,500';
const strikes = '30102026\nSymbol,Month type,Symbol Type,Step Value\n' + ['SBIN','HDFCBANK','RELIANCE'].flatMap(s => ['M1','M2','M3'].flatMap((m,i) => [`${s},${m},EQUITY,${i === 2 ? 20 : 10}`,`${s},${m},EQUITY,${i === 2 ? 40 : 20}`])).join('\n');
const rows = importStockCatalogue(csv,strikes,'2026-10-31T21:00:00Z');

describe('stock F&O and plan tiers', () => {
  it('uses separate monthly option/future ticks from the prior month close', () => {
    expect(stockTicks(249)).toEqual({optionTick:0.01,futureTick:0.01});
    expect(stockTicks(250)).toEqual({optionTick:0.05,futureTick:0.05});
    expect(stockTicks(1200)).toEqual({optionTick:0.05,futureTick:0.1});
  });
  it('imports SBIN 750, RELIANCE 500 and HDFCBANK 650 then 750 by month', () => {
    expect(rows.map(r => [r.symbol,r.lot_size])).toEqual([['SBIN',750],['HDFCBANK',650],['RELIANCE',500]]);
    expect(rows[1].contract_months['2027-01'].lot_size).toBe(750);
  });
  it('retains month-specific strike schedules and excludes unverified months', () => {
    const inst = specRowsToInstruments(rows).instruments[1];
    expect(instrumentForExpiry(inst,'2027-01-26').strikeStep).toBe(20);
    expect(instrumentForExpiry(inst,'2026-11-24').strikeStep).toBe(10);
    expect(() => instrumentForExpiry(inst,'2027-02-23')).toThrow();
    expect(listExpiries(inst,Date.parse('2026-11-01T00:00:00Z'))).toEqual(['2026-11-23','2026-12-29','2027-01-25']);
  });
  it('stock chain and server leg compute identical model premium', () => {
    const inst = specRowsToInstruments(rows).instruments[0];
    const market = {spot:800,prevClose:795,iv:0.24,nowMs:Date.parse('2026-11-02T05:00:00Z')};
    const row = analyticalProvider.computeChain(inst,'2026-11-24',market,1)[1];
    expect(priceLeg({kind:'option',optionType:'CE',strike:row.strike,side:'buy',lots:1},instrumentForExpiry(inst,'2026-11-24'),'2026-11-24',market)).toBe(row.ce.ltp);
  });
  it('calculates sample log-return variance annualized over 252 sessions', () => {
    const closes = Array.from({length:31},(_,i) => 100 * Math.exp(i % 2 ? 0.01 : 0));
    expect(realizedVolatility(closes)).toBeCloseTo(0.01 * Math.sqrt(30 / 29 * 252),10);
    expect(realizedVolatility(closes.slice(0,20))).toBeNull();
    expect(realizedVolatility([...closes.slice(1),0])).toBeNull();
  });
  it('Free polls every 30 seconds and Pro/Elite every 5 seconds', () => {
    const s = settingsFromFlags([]);
    expect(chainPollSeconds(s,false)).toBe(30);
    expect(chainPollSeconds(s,true)).toBe(5);
    expect(chainPollSeconds(s,true,false)).toBe(60);
    expect(chainPollSeconds(s,true,true,true)).toBe(60);
  });
  it('honors admin cadence and global safety floor', () => {
    const s = settingsFromFlags([{key:'free_chain_poll_seconds',enabled:true,value:45},{key:'pro_chain_poll_seconds',enabled:true,value:10},{key:'fno_chain_poll_seconds',enabled:true,value:15}]);
    expect(chainPollSeconds(s,false)).toBe(45); expect(chainPollSeconds(s,true)).toBe(15);
  });
  it('Free sees two distinct latest eligible dates, paid all dates', () => {
    const dates = [{id:'a',trading_date:'2026-10-27',min_plan:'free'},{id:'b',trading_date:'2026-10-28',min_plan:'free'},{id:'c',trading_date:'2026-10-29',min_plan:'free'},{id:'d',trading_date:'2026-10-30',min_plan:'pro'}];
    expect(accessibleReplayDates(dates,false,2).map(d=>d.id)).toEqual(['b','c']);
    expect(accessibleReplayDates(dates,true,2)).toEqual(dates);
  });
});