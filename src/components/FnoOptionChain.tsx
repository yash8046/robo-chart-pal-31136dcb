import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { useTradingStore } from '@/stores/tradingStore';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { buildNiftyOptionChain, daysToExpiry, OptionContract } from '@/lib/fno';

function fmt(n: number) {
  return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export default function FnoOptionChain() {
  const { selectedOption, setSelectedOption, updateOptionPremiums, updatePrice } = useTradingStore();
  const [spot, setSpot] = useState(24000);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await fetchYahooFinanceData('NIFTY 50', '1D', false, 'IN');
        const price = data.regularMarketPrice || data.candles.at(-1)?.close || spot;
        if (cancelled) return;
        setSpot(price);
        updatePrice('NIFTY 50', price, data.previousClose || price);
      } catch (err) {
        console.warn('Failed to refresh F&O spot:', err);
      }
    };
    load();
    const id = setInterval(load, 60_000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  const chain = useMemo(() => buildNiftyOptionChain(spot), [spot]);

  useEffect(() => {
    updateOptionPremiums(spot, chain);
    if (!selectedOption && chain.length > 0) {
      const atm = chain.find(c => c.type === 'CE' && Math.abs(c.strike - spot) < 80) || chain[0];
      setSelectedOption(atm);
    }
  }, [spot, chain.length]);

  const rows = useMemo(() => {
    const strikes = Array.from(new Set(chain.map(c => c.strike))).sort((a, b) => a - b);
    return strikes.map(strike => ({
      strike,
      ce: chain.find(c => c.strike === strike && c.type === 'CE')!,
      pe: chain.find(c => c.strike === strike && c.type === 'PE')!,
    }));
  }, [chain]);

  const choose = (contract: OptionContract) => setSelectedOption(contract);
  const dte = selectedOption ? daysToExpiry(selectedOption.expiry) : 0;

  return (
    <div className="rounded-3xl glass-card-strong border border-white/[0.06] overflow-hidden">
      <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-4 h-4 text-primary/80 flex-shrink-0" />
          <h2 className="text-[15px] font-bold text-foreground tracking-tight">NIFTY Option Chain</h2>
        </div>
        <div className="text-right">
          <p className="font-mono text-[12px] font-bold text-foreground">{fmt(spot)}</p>
          <p className="text-[9px] text-muted-foreground/45 font-mono">Lot 50 · {dte}D</p>
        </div>
      </div>

      <div className="px-3 pb-3 space-y-2">
        {rows.map(({ strike, ce, pe }) => (
          <div key={strike} className="grid grid-cols-[1fr_70px_1fr] items-center gap-2 rounded-2xl border border-white/[0.06] bg-card/35 px-2 py-2">
            <OptionButton contract={ce} active={selectedOption?.id === ce.id} onClick={() => choose(ce)} />
            <div className="text-center">
              <p className="font-mono text-[12px] font-bold text-foreground/90">{strike}</p>
              <p className="text-[8px] text-muted-foreground/35">Strike</p>
            </div>
            <OptionButton contract={pe} active={selectedOption?.id === pe.id} onClick={() => choose(pe)} />
          </div>
        ))}
      </div>
    </div>
  );
}

function OptionButton({ contract, active, onClick }: { contract: OptionContract; active: boolean; onClick: () => void }) {
  const up = contract.type === 'CE';
  return (
    <button onClick={onClick} className={`min-w-0 rounded-xl px-2 py-2 text-left transition-all active:scale-95 ${active ? 'bg-primary/15 ring-1 ring-primary/30' : 'bg-white/[0.03]'}`}>
      <div className="flex items-center justify-between gap-1">
        <span className={`text-[10px] font-bold ${up ? 'text-gain' : 'text-loss'}`}>{contract.type}</span>
        {up ? <ArrowUpRight className="w-3 h-3 text-gain/70" /> : <ArrowDownRight className="w-3 h-3 text-loss/70" />}
      </div>
      <p className="font-mono text-[12px] font-bold text-foreground mt-0.5">{fmt(contract.premium)}</p>
    </button>
  );
}