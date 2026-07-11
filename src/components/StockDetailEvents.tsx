import { useFinnhub } from '@/hooks/useFinnhub';
import { Calendar, TrendingUp, TrendingDown, Users, Scissors, Coins } from 'lucide-react';

interface EarningsItem { date: string; epsActual: number | null; epsEstimate: number | null; revenueActual: number | null; revenueEstimate: number | null; symbol: string; quarter: number; year: number; }
interface InsiderTx { name: string; share: number; change: number; filingDate: string; transactionDate: string; transactionCode: string; transactionPrice: number; }
interface RecTrend { buy: number; hold: number; sell: number; strongBuy: number; strongSell: number; period: string; symbol: string; }
interface Split { date: string; fromFactor: number; toFactor: number; }
interface Dividend { symbol: string; date: string; amount: number; adjustedAmount: number; payDate: string; recordDate: string; declarationDate: string; currency: string; }

function fmtDate(s: string): string {
  try {
    return new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return s; }
}

export function StockDetailEvents({ symbol }: { symbol: string }) {
  const earnings = useFinnhub<{ earningsCalendar?: EarningsItem[] }>('earnings-calendar', symbol);
  const insiders = useFinnhub<{ data?: InsiderTx[] }>('insider-transactions', symbol);
  const recs = useFinnhub<RecTrend[]>('recommendation-trends', symbol);
  const splits = useFinnhub<Split[]>('stock-splits', symbol);
  const dividends = useFinnhub<Dividend[]>('stock-dividends', symbol);

  const loading = earnings.loading || insiders.loading || recs.loading;

  if (loading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map(i => <div key={i} className="rounded-2xl bg-card/40 p-4 h-28 animate-pulse" />)}
      </div>
    );
  }

  const latestRec = recs.data?.[0];
  const totalRec = latestRec ? latestRec.strongBuy + latestRec.buy + latestRec.hold + latestRec.sell + latestRec.strongSell : 0;

  const earningsList = (earnings.data?.earningsCalendar || []).slice(0, 6);
  const insiderList = (insiders.data?.data || []).slice(0, 8);
  const splitList = (splits.data || []).slice(0, 4);
  const divList = (dividends.data || []).slice(0, 6);

  const nothing = !latestRec && !earningsList.length && !insiderList.length && !splitList.length && !divList.length;
  if (nothing) {
    return (
      <div className="rounded-2xl bg-card/40 p-6 text-center">
        <Calendar className="w-8 h-8 mx-auto text-muted-foreground/40 mb-2" />
        <p className="text-xs text-muted-foreground/60">No events found for this stock</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Analyst Recommendations */}
      {latestRec && totalRec > 0 && (
        <section>
          <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Analyst Ratings</p>
          <div className="rounded-2xl bg-card/40 p-4 space-y-3">
            <div className="text-[10px] text-muted-foreground/60">Period: {fmtDate(latestRec.period)}</div>
            <div className="flex h-3 rounded-full overflow-hidden">
              <div className="bg-gain" style={{ width: `${(latestRec.strongBuy / totalRec) * 100}%` }} title={`Strong Buy: ${latestRec.strongBuy}`} />
              <div className="bg-gain/60" style={{ width: `${(latestRec.buy / totalRec) * 100}%` }} title={`Buy: ${latestRec.buy}`} />
              <div className="bg-muted-foreground/40" style={{ width: `${(latestRec.hold / totalRec) * 100}%` }} title={`Hold: ${latestRec.hold}`} />
              <div className="bg-loss/60" style={{ width: `${(latestRec.sell / totalRec) * 100}%` }} title={`Sell: ${latestRec.sell}`} />
              <div className="bg-loss" style={{ width: `${(latestRec.strongSell / totalRec) * 100}%` }} title={`Strong Sell: ${latestRec.strongSell}`} />
            </div>
            <div className="grid grid-cols-5 gap-1 text-center">
              <RecCell label="S.Buy" value={latestRec.strongBuy} color="text-gain" />
              <RecCell label="Buy" value={latestRec.buy} color="text-gain/80" />
              <RecCell label="Hold" value={latestRec.hold} color="text-muted-foreground" />
              <RecCell label="Sell" value={latestRec.sell} color="text-loss/80" />
              <RecCell label="S.Sell" value={latestRec.strongSell} color="text-loss" />
            </div>
          </div>
        </section>
      )}

      {/* Earnings */}
      {earningsList.length > 0 && (
        <section>
          <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Earnings</p>
          <div className="space-y-2">
            {earningsList.map((e, i) => {
              const beat = e.epsActual != null && e.epsEstimate != null && e.epsActual >= e.epsEstimate;
              return (
                <div key={i} className="rounded-2xl bg-card/40 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-3.5 h-3.5 text-primary" />
                      <span className="text-[13px] font-semibold text-foreground">{fmtDate(e.date)}</span>
                      <span className="text-[10px] text-muted-foreground/60">Q{e.quarter} {e.year}</span>
                    </div>
                    {e.epsActual != null && (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${beat ? 'bg-gain/15 text-gain' : 'bg-loss/15 text-loss'}`}>
                        {beat ? 'BEAT' : 'MISS'}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-[11px]">
                    <div>
                      <div className="text-muted-foreground/60 mb-0.5">EPS Est.</div>
                      <div className="font-mono font-semibold text-foreground">{e.epsEstimate?.toFixed(2) ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground/60 mb-0.5">EPS Actual</div>
                      <div className={`font-mono font-semibold ${beat ? 'text-gain' : e.epsActual != null ? 'text-loss' : 'text-foreground'}`}>
                        {e.epsActual?.toFixed(2) ?? '—'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Dividends */}
      {divList.length > 0 && (
        <section>
          <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Dividends</p>
          <div className="rounded-2xl bg-card/40 divide-y divide-border/10">
            {divList.map((d, i) => (
              <div key={i} className="p-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-gain/15 flex items-center justify-center">
                    <Coins className="w-4 h-4 text-gain" />
                  </div>
                  <div>
                    <div className="text-[12px] font-semibold text-foreground">{fmtDate(d.date)}</div>
                    <div className="text-[10px] text-muted-foreground/60">Pay: {fmtDate(d.payDate)}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[13px] font-mono font-bold text-gain">{d.currency || '$'}{d.amount?.toFixed(2)}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Splits */}
      {splitList.length > 0 && (
        <section>
          <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Stock Splits</p>
          <div className="rounded-2xl bg-card/40 divide-y divide-border/10">
            {splitList.map((s, i) => (
              <div key={i} className="p-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-primary/15 flex items-center justify-center">
                    <Scissors className="w-4 h-4 text-primary" />
                  </div>
                  <span className="text-[12px] font-semibold text-foreground">{fmtDate(s.date)}</span>
                </div>
                <span className="text-[13px] font-mono font-bold text-foreground">{s.toFactor} : {s.fromFactor}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Insider Transactions */}
      {insiderList.length > 0 && (
        <section>
          <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Insider Transactions</p>
          <div className="rounded-2xl bg-card/40 divide-y divide-border/10">
            {insiderList.map((t, i) => {
              const buy = t.change > 0;
              return (
                <div key={i} className="p-3.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${buy ? 'bg-gain/15' : 'bg-loss/15'}`}>
                      {buy ? <TrendingUp className="w-4 h-4 text-gain" /> : <TrendingDown className="w-4 h-4 text-loss" />}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-foreground truncate">{t.name}</div>
                      <div className="text-[10px] text-muted-foreground/60">{fmtDate(t.transactionDate)}</div>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className={`text-[12px] font-mono font-bold ${buy ? 'text-gain' : 'text-loss'}`}>
                      {buy ? '+' : ''}{t.change.toLocaleString()}
                    </div>
                    {t.transactionPrice > 0 && (
                      <div className="text-[10px] text-muted-foreground/60">@ ${t.transactionPrice.toFixed(2)}</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function RecCell({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div>
      <div className={`text-sm font-mono font-bold ${color}`}>{value}</div>
      <div className="text-[9px] text-muted-foreground/60 uppercase tracking-wider">{label}</div>
    </div>
  );
}
