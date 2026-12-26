import { describe, expect, it } from 'vitest';
import { atTheMoney, chainExpiry, hitSymbols, matchInstruments, parseFnoQuery, readContract, searchResults, searchTexts, type ChainContract, type SearchHit } from '@/lib/fno/contractSearch';
import { fnoContractCode } from '@/lib/fno/contractCode';
import { activeInstruments, findInstrument } from '../../supabase/functions/_shared/options/instruments';

const all = activeInstruments();
const TODAY = '2026-12-25';
const row = (entityType: string, title: string, symbol: string, exchange: string, upstreamContractId: string): SearchHit => ({ entityType, title, symbol, exchange, upstreamContractId });
// Answers of the search service, read on 25 December 2026.
const NIFTY: SearchHit[] = [
  { entityType: 'Index', title: 'NIFTY 50', symbol: null, exchange: null, nseScriptCode: 'NIFTY', upstreamContractId: 'GIDXNIFTY' },
  { entityType: 'OPTION_CHAIN', title: 'NIFTY option chain', symbol: 'NIFTY', exchange: null, upstreamContractId: null },
  row('Option', 'NIFTY 29 Dec 25500 Call', 'NIFTY', 'NSE', 'NIFTY26DEC25500CE'),
  row('Future', 'NIFTY 25 Jan Fut', 'NIFTY', 'NSE', 'NIFTY27JANFUT'),
  row('Future', 'NIFTY 29 Dec Fut', 'NIFTY', 'NSE', 'NIFTY26DECFUT'),
  row('Future', 'NIFTYNXT50 29 Dec Fut', 'NIFTYNXT50', 'NSE', 'NIFTYNXT5026DECFUT'),
  row('Option', 'NIFTY 29 Dec 25300 Put', 'NIFTY', 'NSE', 'NIFTY26DEC25300PE'),
  row('Option', 'NIFTY 29 Dec 25300 Call', 'NIFTY', 'NSE', 'NIFTY26DEC25300CE'),
  row('Option', 'NIFTY 05 Jan 25300 Call', 'NIFTY', 'NSE', 'NIFTY2710525300CE'),
  row('Option', 'NIFTY 24 Dec 25300 Call', 'NIFTY', 'NSE', 'NIFTY29DEC25300CE'),
];
const GOLD: SearchHit[] = [
  row('Future', 'Gold Mini 5 Jan Fut', 'GOLDM', 'MCX', 'MCX_GOLDM05JAN27FUT'),
  row('Future', 'Gold 5 Feb Fut', 'GOLD', 'MCX', 'MCX_GOLD05FEB27FUT'),
  row('Option', 'Gold 31 Dec 154500 Call', 'GOLD', 'MCX', 'MCX_GOLD31DEC26154500CE'),
];
const search = (text: string, hits: SearchHit[], spot: number | null = 25300, chain: ChainContract[] = []) => {
  const q = parseFnoQuery(text);
  return searchResults(matchInstruments(all, q.text, hitSymbols(hits)), q, hits, chain, spot, TODAY);
};
const codes = (text: string, hits: SearchHit[], spot?: number | null) => search(text, hits, spot).flatMap(i => i.contractId ?? []);
const symbols = (text: string, found?: string[]) => matchInstruments(all, parseFnoQuery(text).text, found).map(i => i.symbol);

describe('F&O search', () => {
  it('reads name, strike, side, type and expiry in any spelling', () => {
    expect(parseFnoQuery('Bank Nifty 58000ce')).toMatchObject({ text: 'bank nifty', strike: '58000', side: 'CE' });
    expect(parseFnoQuery('nifty 29 dec 25500 put')).toMatchObject({ text: 'nifty', day: 29, month: 12, strike: '25500', side: 'PE' });
    expect(parseFnoQuery('gold feb fut')).toMatchObject({ text: 'gold', month: 2, kind: 'FUT', strike: null });
    expect(parseFnoQuery('m&m fut')).toMatchObject({ text: 'm&m', kind: 'FUT' });
    expect(parseFnoQuery('360one 1200')).toMatchObject({ strike: '1200' });
    // One letter starts a name and is not taken for "put".
    expect(parseFnoQuery('p')).toMatchObject({ text: 'p', side: null });
  });

  it('reads listed contracts of every kind from their own code', () => {
    expect(readContract(row('Option', 'NIFTY 29 Dec 25500 Call', 'NIFTY', 'NSE', 'NIFTY26DEC25500CE'))).toEqual({ symbol: 'NIFTY', type: 'CE', strike: 25500, expiry: '2026-12-29', contractId: 'NIFTY26DEC25500CE' });
    expect(readContract(row('Option', 'NIFTY 05 Jan 25300 Put', 'NIFTY', 'NSE', 'NIFTY2710525300PE'))).toMatchObject({ type: 'PE', strike: 25300, expiry: '2027-01-05' });
    expect(readContract(row('Option', 'SENSEX 29 Jun 82000 Call', 'SENSEX', 'BSE', 'SENSEX28JUN82000CE'))).toMatchObject({ strike: 82000, expiry: '2028-06-29' });
    expect(readContract(row('Future', 'BAJAJ-AUTO 25 Jan Fut', 'BAJAJ-AUTO', 'NSE', 'BAJAJ-AUTO27JANFUT'))).toMatchObject({ type: 'FUT', expiry: '2027-01-25', strike: undefined });
    expect(readContract(row('Future', '360ONE 29 Dec Fut', '360ONE', 'NSE', '360ONE26DECFUT'))).toMatchObject({ type: 'FUT', expiry: '2026-12-29' });
    expect(readContract(row('Option', 'Crude Oil 15 Jan 5500 Call', 'CRUDEOIL', 'MCX', 'MCX_CRUDEOIL15JAN275500CE'))).toMatchObject({ type: 'CE', strike: 5500, expiry: '2027-01-15' });
    // The code the rest of the app builds for the same contract is the listed one.
    expect(fnoContractCode({ symbol: 'NIFTY', type: 'PE', expiry: '2027-01-05', strike: 25300 })).toBe('NIFTY2710525300PE');
  });

  it('leaves out rows that are not a complete contract', () => {
    for (const hit of NIFTY.slice(0, 2)) expect(readContract(hit)).toBeNull();
    expect(readContract(row('Future', 'Crude Oil', 'CRUDEOIL', 'MCX', 'MCX_CRUDEOIL'))).toBeNull();
    expect(readContract(row('Option', 'NIFTY Call', 'NIFTY', 'NSE', 'NIFTY26DEC25500CE'))).toBeNull();
  });

  it('a bare name shows the index, its nearest future and the options around the price', () => {
    const items = search('nifty', NIFTY);
    expect(items[0]).toMatchObject({ type: 'IDX', symbol: 'NIFTY' });
    expect(items.flatMap(i => i.contractId ?? [])).toEqual(['NIFTY26DECFUT', 'NIFTY26DEC25300CE', 'NIFTY26DEC25300PE', 'NIFTY26DEC25500CE', 'NIFTY2710525300CE', 'NIFTY29DEC25300CE']);
  });

  it('strike, side, type and month narrow the listed contracts', () => {
    expect(codes('nifty 25300', NIFTY)).toEqual(['NIFTY26DEC25300CE', 'NIFTY26DEC25300PE', 'NIFTY2710525300CE', 'NIFTY29DEC25300CE']);
    expect(codes('nifty 25300 pe', NIFTY)).toEqual(['NIFTY26DEC25300PE']);
    expect(codes('nifty jan', NIFTY)).toEqual(['NIFTY27JANFUT', 'NIFTY2710525300CE']);
    expect(codes('nifty fut', NIFTY)).toEqual(['NIFTY26DECFUT', 'NIFTY27JANFUT']);
    expect(codes('nifty 255', NIFTY)).toEqual(['NIFTY26DEC25500CE']);
  });

  it('never shows a contract the service did not name', () => {
    expect(codes('nifty 25350', NIFTY)).toEqual([]);
    expect(codes('nifty', [])).toEqual([]);
    expect(search('nifty', [])[0]).toMatchObject({ type: 'IDX', symbol: 'NIFTY' });
  });

  it('keeps to the instrument itself, its own exchange and contracts that have not expired', () => {
    expect(codes('gold', GOLD, 154500)).toEqual(['MCX_GOLD05FEB27FUT', 'MCX_GOLD31DEC26154500CE']);
    expect(codes('crudeoil fut', [row('Future', 'Crude Oil 19 Jan Fut', 'CRUDEOIL', 'NSE', 'NSE_CRUDEOIL27JANFUT')])).toEqual([]);
    expect(codes('nifty fut', [row('Future', 'NIFTY 24 Nov Fut', 'NIFTY', 'NSE', 'NIFTY26NOVFUT')])).toEqual([]);
  });

  it('asks for the name and its futures, or for exactly the strike that was typed', () => {
    expect(searchTexts(parseFnoQuery('nifty'))).toEqual(['nifty', 'nifty fut']);
    expect(searchTexts(parseFnoQuery('nifty 25500CE jan'))).toEqual(['nifty jan 25500 ce']);
  });

  it('takes the options around the price from the listed strikes of the chain, whatever their distance', () => {
    // Strikes as RELIANCE lists them: 10 apart near the price, 20 further away.
    const chain = [1180, 1200, 1210, 1220, 1230, 1240, 1260].flatMap(strike => (['CE', 'PE'] as const).map((optionType): ChainContract => ({ id: `RELIANCE26DEC${strike}${optionType}`, expiry: '2026-12-29', strike, optionType, ltp: 10, changePercent: 1 })));
    expect(atTheMoney(chain, 1228.8).map(c => c.strike)).toEqual([1220, 1220, 1230, 1230, 1240, 1240]);
    const items = search('reliance', [row('Option', 'RELIANCE 29 Dec 1300 Call', 'RELIANCE', 'NSE', 'RELIANCE26DEC1300CE')], 1228.8, atTheMoney(chain, 1228.8));
    expect(items.map(i => i.contractId)).toEqual([undefined, ...[1230, 1220, 1240].flatMap(s => [`RELIANCE26DEC${s}CE`, `RELIANCE26DEC${s}PE`])]);
    expect(items[1]).toMatchObject({ ltp: 10, changePct: 1 });
  });

  it('reads the chain of the nearest expiry, or of the month that was typed', () => {
    const expiries = ['2026-12-29', '2027-01-05', '2027-02-23'];
    expect(['nifty', 'nifty feb call', 'nifty mar', 'nifty fut', 'nifty 25500'].map(t => chainExpiry(parseFnoQuery(t), expiries))).toEqual(['2026-12-29', '2027-02-23', null, null, null]);
  });

  it('finds instruments by symbol, name and spaced spelling, and by names only the service knows', () => {
    expect([symbols('nifty')[0], symbols('bank nifty')[0], symbols('crude oil')[0], symbols('gold')[0], symbols('sbin')[0]]).toEqual(['NIFTY', 'BANKNIFTY', 'CRUDEOIL', 'GOLD', 'SBIN']);
    expect(symbols('zzzz')).toEqual([]);
    expect(symbols('midcap select index', ['NIFTYMIDSELECT', 'NOTLISTED'])).toEqual(['MIDCPNIFTY']);
    expect(findInstrument('NIFTY')).toBeDefined();
  });
});
