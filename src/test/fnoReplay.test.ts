import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyReplayAction, assertReplaySpeed, createReplayLedger, exactReplayBar, rebuildReplayLedger, ReplayClock, replayCapabilities, replayStatistics, replayTimeline, replayUnrealized, validateDataset, visibleReplayBars } from '../../supabase/functions/_shared/replay/engine';
import { sampleReplayDataset } from '../../supabase/functions/_shared/replay/fixtures';
import type { ReplayDataset } from '../../supabase/functions/_shared/replay/types';
const fixture = (): ReplayDataset => {
  const dataset = sampleReplayDataset('2026-10-28');
  dataset.contracts = [{ ...dataset.contracts[0], lotSize: 25, bars: dataset.contracts[0].bars.slice(0, 3).map((bar,index) => ({ ...bar, open: [100,110,90][index], close: [100,110,90][index], high: [101,111,91][index], low: [99,109,89][index] })) }];
  dataset.underlyingReference = dataset.underlyingReference.slice(0,3);
  return validateDataset(dataset);
};
afterEach(() => vi.useRealTimers());
describe('historical F&O replay', () => {
  it('begins at the selected timestamp, pauses, resumes and ends without duplicate timers', () => {
    vi.useFakeTimers(); const dataset=fixture(); const advance=vi.fn(); const clock=new ReplayClock(replayTimeline(dataset),0,advance);
    expect(clock.index).toBe(0); clock.play(1); vi.advanceTimersByTime(1000); expect(clock.index).toBe(1);
    clock.pause(); vi.advanceTimersByTime(5000); expect(clock.index).toBe(1);
    clock.play(1); clock.play(1); expect(vi.getTimerCount()).toBe(1); vi.advanceTimersByTime(1000); expect(clock.index).toBe(2); expect(clock.playing).toBe(false); expect(advance.mock.calls).toEqual([[1],[2]]); clock.dispose(); expect(vi.getTimerCount()).toBe(0);
  });
  it('rewinds to the exact bar and clamps out-of-range seeks (no throw)', () => {
    const clock=new ReplayClock([10,20,30],2,vi.fn()); clock.seek(0); expect(clock.index).toBe(0); expect(()=>clock.seek(3)).not.toThrow(); expect(clock.index).toBe(2); clock.dispose();
  });
  it('caps Free and Basic at 1x, while active Pro and Elite support 12x', () => {
    const now=Date.parse('2026-10-31T00:00:00Z');
    for(const plan of ['starter','starter_plus']) {const caps=replayCapabilities(plan,'2026-11-30T00:00:00Z',now); expect(caps.maxSpeed).toBe(1); expect(()=>assertReplaySpeed(12,caps)).toThrow();}
    for(const plan of ['trader','pro']) expect(replayCapabilities(plan,'2026-11-30T00:00:00Z',now).maxSpeed).toBe(12);
  });
  it('fails closed for expired or unverifiable paid access',()=>{
    expect(replayCapabilities('pro',null,Date.now()).maxSpeed).toBe(1);
    expect(replayCapabilities('trader','2020-01-01T00:00:00Z',Date.now()).maxSpeed).toBe(1);
  });
  it('12x advances cached records without any market-data fetch',()=>{
    vi.useFakeTimers(); const fetchSpy=vi.spyOn(globalThis,'fetch'); const clock=new ReplayClock(Array.from({length:30},(_,i)=>i),0,vi.fn()); clock.play(12); vi.advanceTimersByTime(1000); expect(clock.index).toBe(12); expect(fetchSpy).not.toHaveBeenCalled(); clock.dispose(); fetchSpy.mockRestore();
  });
  it('calculates long P&L with lot quantities and entry/exit fees exactly once',()=>{
    const data=fixture(); const id=data.contracts[0].id; let ledger=createReplayLedger(10000);
    ledger=applyReplayAction(ledger,{id:'entry',type:'open',index:0,contractId:id,side:'buy',lots:2},data);
    expect(ledger.positions[0].quantity).toBe(50); /* margin 12% of 5,000, then the fee */ expect(ledger.cash).toBe(9380); expect(replayUnrealized(ledger.positions[0],data,data.underlyingReference[1].time)).toBe(460);
    ledger=applyReplayAction(ledger,{id:'exit',type:'close',index:1,contractId:id,positionId:'entry'},data);
    expect(ledger.trades[0].grossPnl).toBe(500); expect(ledger.trades[0].netPnl).toBe(460); expect(ledger.cash).toBe(10460);
    const duplicate=applyReplayAction(ledger,{id:'exit',type:'close',index:1,contractId:id,positionId:'entry'},data); expect(duplicate).toBe(ledger);
  });
  it('calculates short losses without masking negative values',()=>{
    const data=fixture();const id=data.contracts[0].id;let ledger=applyReplayAction(createReplayLedger(10000),{id:'s',type:'open',index:0,contractId:id,side:'sell',lots:1},data);
    ledger=applyReplayAction(ledger,{id:'c',type:'close',index:1,contractId:id,positionId:'s'},data);
    expect(ledger.trades[0].netPnl).toBe(-290);expect(replayStatistics(ledger).losses).toBe(1); expect(replayStatistics(ledger).realized).toBe(-290);
  });
  it('reconstructs rewind state and drops abandoned future fills',()=>{
    const data=fixture();const id=data.contracts[0].id;const actions=[{id:'e',type:'open' as const,index:0,contractId:id,side:'buy' as const,lots:1},{id:'x',type:'close' as const,index:2,contractId:id,positionId:'e'}];
    const past=rebuildReplayLedger(10000,actions,data,1);expect(past.positions).toHaveLength(1);expect(past.trades).toHaveLength(0);expect(past.actions).toHaveLength(1);
    const end=rebuildReplayLedger(10000,actions,data,2);expect(end.trades).toHaveLength(1);expect(end.cash).toBe(9710);
  });
  it('does not expose future OHLC or fill missing candles',()=>{
    const data=fixture();const contract=data.contracts[0];const visible=visibleReplayBars(contract,data.underlyingReference[0].time,300,60);expect(visible).toHaveLength(1);expect(visible[0].close).toBe(100);expect(visible[0].high).toBe(101);
    contract.bars=contract.bars.filter((_,index)=>index!==1);expect(exactReplayBar(contract,data.underlyingReference[1].time)).toBeUndefined();expect(()=>applyReplayAction(createReplayLedger(10000),{id:'missing',type:'open',index:1,contractId:contract.id,side:'buy',lots:1},data)).toThrow('No contract candle');
  });
  it('rejects fractional lots, insufficient cash and corrupt datasets',()=>{
    const data=fixture();const id=data.contracts[0].id;expect(()=>applyReplayAction(createReplayLedger(10000),{id:'e',type:'open',index:0,contractId:id,side:'buy',lots:1.5},data)).toThrow();expect(()=>applyReplayAction(createReplayLedger(50),{id:'e',type:'open',index:0,contractId:id,side:'buy',lots:1},data)).toThrow('Insufficient');data.contracts[0].bars[1].time=data.contracts[0].bars[0].time;expect(()=>validateDataset(data)).toThrow();
  });
  it('sample option premiums are contract-specific and never identified as real history',()=>{
    const data=sampleReplayDataset('2026-10-28');expect(data.synthetic).toBe(true);const call=data.contracts.find(c=>c.kind==='options'&&c.optionType==='CE');expect(call?.bars[0].close).not.toBe(data.underlyingReference[0].close);expect(call?.strike).toBeDefined();
  });
});
describe('replay orders match like live practice orders', () => {
  const act = (id: string, index: number, contractId: string, side: 'buy' | 'sell', lots: number) => ({ id, type: 'open' as const, index, contractId, side, lots, match: true });
  const run = (actions: ReturnType<typeof act>[], data: ReplayDataset) => actions.reduce((ledger, action) => applyReplayAction(ledger, action, data), createReplayLedger(100_000));

  it('a full, a partial and an oversized opposite order', () => {
    const data = fixture(), id = data.contracts[0].id;
    const closed = run([act('a', 0, id, 'buy', 2), act('b', 1, id, 'sell', 2)], data);
    expect(closed.positions).toHaveLength(0);
    // Same result as closing the position by hand.
    expect(closed.trades[0]).toMatchObject({ grossPnl: 500, netPnl: 460 });
    expect(closed.cash).toBe(100_460);
    const part = run([act('a', 0, id, 'buy', 3), act('b', 1, id, 'sell', 1)], data);
    expect(part.positions).toMatchObject([{ id: 'a', lots: 2, quantity: 50, entry: 100 }]);
    const flipped = run([act('a', 0, id, 'buy', 2), act('b', 1, id, 'sell', 3)], data);
    expect(flipped.positions).toMatchObject([{ side: 'sell', lots: 1, quantity: 25, entry: 110 }]);
    expect(flipped.trades[0].exitFee + flipped.positions[0].entryFee).toBeCloseTo(data.execution.feePerOrder, 2);
  });

  it('adding averages the price, and the cash adds up once everything is closed', () => {
    const data = fixture(), id = data.contracts[0].id;
    const added = run([act('a', 0, id, 'buy', 1), act('b', 1, id, 'buy', 1)], data);
    expect(added.positions).toMatchObject([{ lots: 2, entry: 105 }]);
    const done = run([act('a', 0, id, 'buy', 1), act('b', 1, id, 'buy', 1), act('c', 2, id, 'sell', 1), act('d', 2, id, 'sell', 1)], data);
    expect(done.positions).toHaveLength(0);
    expect(done.cash - 100_000).toBeCloseTo(replayStatistics(done).realized, 2);
    expect(new Set(done.trades.map(t => t.id)).size).toBe(done.trades.length);
  });

  it('sessions saved before matching replay as they were traded', () => {
    const data = fixture(), id = data.contracts[0].id;
    const old = [act('a', 0, id, 'buy', 1), act('b', 1, id, 'sell', 1)].map(({ match: _match, ...action }) => action);
    expect(rebuildReplayLedger(100_000, old, data, 2).positions).toHaveLength(2);
  });
});
