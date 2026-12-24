import { describe, expect, it } from 'vitest';
import { journalStats, validJournalNotes, type JournalTrade } from '@/lib/tools/journal';
import { defaultToolAsset } from '@/lib/tools/markets';
import { calculateBreadth } from '../../supabase/functions/_shared/tools/breadth';
import { borrowedCash, clampedLeverage, fundingCharge, effectiveFnoMargin } from '../../supabase/functions/_shared/tools/margin';
import { findInstrument } from '../../supabase/functions/_shared/options/instruments';
import { createFnoAccount } from '../../supabase/functions/_shared/options/ledger';
import { placeLimitOrder, runOrderBook } from '../../supabase/functions/_shared/options/orders';
const trade=(pnl:number,risk:number|null=null):JournalTrade=>({journal_key:String(pnl),market:'stocks',symbol:'SBIN',realized_pnl:pnl,closed_at:'2026-10-30T10:00:00Z',opened_at:null,entry_price:null,exit_price:null,quantity:1,initial_risk:risk,currency:'INR',details:{}});
describe('journal rules',()=>{
  it('allows 200-character quick notes and rejects 201',()=>{expect(validJournalNotes('a'.repeat(200),'')).toBe(true);expect(validJournalNotes('a'.repeat(201),'')).toBe(false);});
  it('allows 1000-character reflection and rejects 1001',()=>{expect(validJournalNotes('','a'.repeat(1000))).toBe(true);expect(validJournalNotes('','a'.repeat(1001))).toBe(false);});
  it('retains negative P&L and calculates concrete metrics',()=>{const s=journalStats([trade(100,50),trade(-50,25),trade(0)]);expect(s.pnl).toBe(50);expect(s.winRate).toBeCloseTo(100/3);expect(s.profitFactor).toBe(2);expect(s.expectancy).toBeCloseTo(50/3);expect(s.avgR).toBe(0);});
  it('does not fabricate missing risk or infinite profit factor',()=>{expect(journalStats([trade(100)]).avgR).toBeNull();expect(journalStats([trade(100)]).profitFactor).toBeNull();});
});
describe('own-universe breadth',()=>{
  it('counts missing and stale values as unavailable, never unchanged',()=>{const s=calculateBreadth(5,[{price:101,previousClose:100,sourceAt:1000},{price:99,previousClose:100,sourceAt:1000},{price:100,previousClose:100,sourceAt:1000},{price:0,previousClose:100,sourceAt:1000},{price:101,previousClose:100,sourceAt:100}],1500,1000);expect(s.advancers).toBe(1);expect(s.decliners).toBe(1);expect(s.unchanged).toBe(1);expect(s.missing).toBe(2);expect(s.ratio).toBe(1);expect(s.source_at).toBe(new Date(1000).toISOString());});
  it('rejects future-dated source data',()=>{expect(calculateBreadth(1,[{price:100,previousClose:90,sourceAt:62000}],1000,10000).missing).toBe(1);});
});
describe('server margin rules',()=>{
  it('clamps stock leverage to 1x–10x',()=>{expect(clampedLeverage(0)).toBe(1);expect(clampedLeverage(11)).toBe(10);expect(()=>clampedLeverage(NaN)).toThrow();});
  it('separates loan principal and collateral',()=>{expect(borrowedCash(10000,5)).toBe(8000);expect(borrowedCash(10000,1)).toBe(0);});
  it('computes funding only over recorded holding time',()=>{expect(fundingCharge(8000,12,365*86400000)).toBe(960);expect(fundingCharge(8000,12,-1)).toBe(0);});
  it('uses server F&O setting and retains default for null',async()=>{const admin={rpc:async()=>({data:{fno_margin_pct:0.2},error:null})};expect(await effectiveFnoMargin(admin,'u',0.12)).toBe(0.2);expect(await effectiveFnoMargin({rpc:async()=>({data:{fno_margin_pct:null},error:null})},'u',0.12)).toBe(0.12);});
});
it('resolves a valid initial asset in all three tools markets',()=>{expect(defaultToolAsset('stocks')).toBe('NIFTY 50');expect(defaultToolAsset('fno')).toBe('NIFTY');expect(defaultToolAsset('crypto')).toBe('BTCUSDT');});
it('retains the F&O margin snapshot between queued placement and server fill',()=>{
  const inst=findInstrument('NIFTY');if(!inst)throw new Error('NIFTY missing');
  const now=Date.parse('2026-11-03T09:00:00+05:30'),later=Date.parse('2026-11-03T10:00:00+05:30');
  const market={spot:24000,prevClose:null,iv:0.14,nowMs:now};
  const placed=placeLimitOrder(createFnoAccount(1000000),[],{id:crypto.randomUUID(),inst,expiry:'2026-11-17',leg:{kind:'future',side:'buy',lots:1},limitPrice:30000,timeInForce:'DAY',market},{nowMs:now,market:()=>market,marginPct:0.2});
  expect(placed.orders[0].metadata.marginPct).toBe(0.2);
  const filled=runOrderBook(placed.account,placed.orders,{nowMs:later,market:()=>({...market,nowMs:later}),marginPct:0.05});
  expect(filled.orders[0].status).toBe('filled');// The 20% rate from placement (not 5%), on the fill price, with the 0.32% buy-side cushion.
  expect(filled.account.positions[0].margin).toBeCloseTo(filled.orders[0].executed_price!*65*0.2*1.0032,1);
});