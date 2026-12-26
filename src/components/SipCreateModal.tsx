import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, Loader2, Lock, Minus, Plus, Repeat, Search } from 'lucide-react';
import CryptoLogo from '@/components/CryptoLogo';
import StockLogo from '@/components/StockLogo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useAuth } from '@/contexts/AuthContext';
import { useCreateSip, useSipPlans } from '@/hooks/useSipData';
import { PLAN_LIMITS, useSubscription } from '@/hooks/useSubscription';
import { useUserRegion } from '@/hooks/useUserRegion';
import { trackActionForAd } from '@/lib/adService';
import { BINANCE_REST } from '@/lib/binanceApi';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { VIRTUAL_USD_INR_RATE, formatCashINR, formatMoneyINR, getUsdToInrRate } from '@/lib/exchangeRate';
import { useTradingHolidays } from '@/lib/fno/config';
import { freeCash } from '@/lib/portfolioMath';
import { computeNextSipExecution, detectSipStockMarket, formatSipExecutionLabel, sipCoin, type SipMarketRegion } from '@/lib/sipSchedule';
import { getSymbolDirectory, knownListing, searchListings } from '@/lib/symbolDirectory';
import { calculateCharges } from '@/lib/tradingCharges';
import { cn } from '@/lib/utils';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { useTradingStore } from '@/stores/tradingStore';
import { sipMayRunNow } from '../../supabase/functions/_shared/market/sipRun';

type AssetType = 'stock' | 'crypto';

interface Props {
  open: boolean;
  onClose: () => void;
  defaultAssetType?: AssetType;
  defaultSymbol?: string;
  /** Name under the symbol, when the screen knows it. */
  name?: string;
  /** Price on the screen in account rupees, only for the estimate. The server buys at its own price. */
  priceInr?: number | null;
  /** The SIP page has no asset yet, so it can be searched here. */
  allowSymbolInput?: boolean;
  defaultMarketRegion?: SipMarketRegion;
}

// Virtual cash is pegged at 1 USD = ₹100, so the dollar steps feel like the rupee ones.
const AMOUNTS = {
  INR: { quick: [1000, 5000, 10000, 25000], step: 500, start: '5000', sign: '₹', locale: 'en-IN' },
  USD: { quick: [10, 50, 100, 250], step: 5, start: '50', sign: '$', locale: 'en-US' },
} as const;

const ordinal = (n: number) => `${n}${n >= 11 && n <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;

/** Price for the estimate when the screen has none. Null while loading or without an answer. */
function useEstimatePrice(active: boolean, assetType: AssetType, symbol: string, region: SipMarketRegion, given?: number | null) {
  const [fetched, setFetched] = useState<number | null>(null);
  const wanted = active && !!symbol && !(given && given > 0);
  useEffect(() => {
    setFetched(null);
    if (!wanted) return;
    let cancelled = false;
    void (async () => {
      let price = 0;
      if (assetType === 'crypto') {
        const answer = await fetch(`${BINANCE_REST}/ticker/price?symbol=${symbol}`);
        if (answer.ok) price = Number((await answer.json()).price) * (await getUsdToInrRate());
      } else {
        const ticker = knownListing(symbol)?.yahooSymbol ?? (region === 'US' || /[.^]/.test(symbol) ? symbol : `${symbol}.NS`);
        const data = await fetchYahooFinanceData(ticker, '1D', false, region, true, true);
        price = Number(data.regularMarketPrice || data.candles?.[data.candles.length - 1]?.close || 0) * (region === 'US' ? await getUsdToInrRate() : 1);
      }
      if (!cancelled && price > 0) setFetched(price);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [wanted, assetType, symbol, region]);
  return given && given > 0 ? given : fetched;
}

/** The one popup that starts a SIP: stock page, crypto page and SIP page. */
export default function SipCreateModal({ open, onClose, defaultAssetType = 'stock', defaultSymbol = '', name, priceInr, allowSymbolInput = false, defaultMarketRegion }: Props) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const createSip = useCreateSip();
  const { data: sipPlans } = useSipPlans();
  const { plan } = useSubscription();
  const { maxSips } = PLAN_LIMITS[plan];
  const limitReached = !!user && (sipPlans?.filter(s => s.status === 'active').length ?? 0) + (createSip.isPending ? 1 : 0) >= maxSips;
  const cash = useTradingStore(s => freeCash(s.balance, s.lockedBalance));
  // Holidays and special sessions from the admin calendar decide the date below.
  useTradingHolidays();

  const { user_region, display_currency, notification_timezone } = useUserRegion();
  const money = AMOUNTS[display_currency === 'USD' ? 'USD' : 'INR'];
  const userTz = notification_timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;

  const [amount, setAmount] = useState<string>(money.start);
  const [day, setDay] = useState(() => new Date().getDate());
  const [pickDay, setPickDay] = useState(false);
  const [assetType, setAssetType] = useState<AssetType>(defaultAssetType);
  const [symbol, setSymbol] = useState(defaultSymbol);
  const [query, setQuery] = useState('');
  const [listReady, setListReady] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAmount(money.start);
    setDay(new Date().getDate());
    setPickDay(false);
    setAssetType(defaultAssetType);
    setSymbol(defaultSymbol);
    setQuery('');
    if (allowSymbolInput) void getSymbolDirectory().then(() => setListReady(true), () => {});
  }, [open, defaultSymbol, defaultAssetType, money, allowSymbolInput]);

  // The floating assistant hides while a sheet is open.
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('sheet-open');
    return () => { document.body.classList.remove('sheet-open'); };
  }, [open]);

  const crypto = assetType === 'crypto';
  const asset = !symbol ? '' : crypto ? sipCoin(symbol) : symbol.toUpperCase().trim().replace(/\.(NS|BO)$/i, '');
  const coin = asset.replace(/USDT$/, '');
  const title = !asset ? '' : crypto ? coin : displayStockSymbol(asset);
  const subtitle = !asset ? '' : crypto ? `${coin}/USDT` : name ?? knownListing(asset)?.name ?? 'Stock';
  const region = detectSipStockMarket(asset, allowSymbolInput ? undefined : defaultMarketRegion, user_region === 'GLOBAL' ? 'US' : 'IN');

  const results = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!allowSymbolInput || asset || !q) return [];
    if (crypto) return CRYPTO_PAIRS.filter(p => p.symbol.startsWith(q) || p.baseAsset.includes(q)).slice(0, 6).map(p => ({ symbol: p.symbol, title: p.baseAsset, name: p.label }));
    return searchListings(q, 12).filter(s => !/[=^]/.test(s.yahooSymbol)).slice(0, 6).map(s => ({ symbol: s.symbol, title: s.symbol, name: s.name }));
    // `listReady` makes the search run again once the stock list has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, crypto, asset, allowSymbolInput, listReady]);

  const typed = Number(amount) || 0;
  const budget = display_currency === 'USD' ? typed * VIRTUAL_USD_INR_RATE : typed;
  const price = useEstimatePrice(open, assetType, asset, region, allowSymbolInput ? null : priceInr);
  const charges = calculateCharges({ market: crypto ? 'crypto' : region === 'US' ? 'us_stock' : 'in_stock', mode: 'sip', notional: budget });
  const invested = Math.max(0, budget - charges.total);
  const next = computeNextSipExecution({ sipDay: day, assetType, marketRegion: region, userTimeZone: userTz });
  const buysNow = sipMayRunNow({ next_run_at: next.runAt.toISOString() }, Date.now());
  const digits = crypto ? 6 : 4;

  const submit = () => {
    if (!asset || typed <= 0 || limitReached || createSip.isPending) return;
    // Worked out again: the popup may have been open while the market opened or closed.
    const run = computeNextSipExecution({ sipDay: day, assetType, marketRegion: region, userTimeZone: userTz });
    createSip.mutate({
      asset_type: assetType,
      symbol: asset,
      sip_type: 'fixed',
      monthly_budget: budget,
      risk_level: 'medium',
      start_date: run.targetYmd,
      next_run_at: run.runAt.toISOString(),
      next_target_date: run.targetYmd,
      original_sip_day: day,
      // sip-cron reads the exchange, its hours and the ticker from here.
      strategy: crypto ? undefined : `market:${region}`,
    }, { onSuccess: () => { trackActionForAd('sip'); onClose(); } });
  };

  const leave = (path: string) => { onClose(); navigate(path); };

  return (
    <Sheet open={open} onOpenChange={o => { if (!o && !createSip.isPending) onClose(); }}>
      <SheetContent
        side="bottom"
        data-native-ad-blocker
        overlayClassName="z-[205]"
        // The keyboard would cover the summary at once; the amount opens it when it is tapped.
        onOpenAutoFocus={e => e.preventDefault()}
        className="z-[210] mx-auto max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-x border-border/60 bg-card px-5 pb-[calc(var(--app-safe-area-inset-bottom,0px)+20px)] pt-5"
      >
        <SheetHeader className="pr-10 text-left">
          <SheetTitle className="flex items-center gap-2.5 text-base font-bold leading-tight">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10"><Repeat className="h-4 w-4 text-primary" aria-hidden /></span>
            Start a SIP
          </SheetTitle>
          <SheetDescription className="text-xs">Buys for the same amount every month, with practice money.</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          {allowSymbolInput && !asset && (
            <div className="space-y-3">
              <Segmented label="What to buy" compact value={assetType} onChange={type => { setAssetType(type); setQuery(''); }} options={[{ key: 'stock', label: 'Stock' }, { key: 'crypto', label: 'Crypto' }]} />
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input aria-label={crypto ? 'Search a coin' : 'Search a stock'} placeholder={crypto ? 'Search a coin, such as BTC' : 'Search a stock by name or symbol'} value={query} onChange={e => setQuery(e.target.value)} className="h-12 rounded-xl border-border/60 bg-muted/20 pl-10 text-base" />
              </div>
              {results.length > 0 && (
                <ul className="divide-y divide-border/40 overflow-hidden rounded-xl border border-border/60">
                  {results.map(r => (
                    <li key={r.symbol}>
                      <button type="button" onClick={() => setSymbol(r.symbol)} className="flex min-h-14 w-full items-center gap-3 px-3 text-left transition-colors hover:bg-muted/30 active:bg-muted/40">
                        {crypto ? <CryptoLogo baseAsset={r.title} size={32} /> : <StockLogo symbol={r.symbol} name={r.name} size="sm" />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">{r.title}</span>
                          <span className="block truncate text-xs text-muted-foreground">{r.name}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {query.trim() && !results.length && (crypto || listReady) && <p className="text-xs text-muted-foreground">Nothing found for “{query.trim()}”. Check the spelling or try the symbol.</p>}
            </div>
          )}

          {asset && (
            <div className="flex items-center gap-3 rounded-xl bg-muted/20 px-3.5 py-3">
              {crypto ? <CryptoLogo baseAsset={coin} size={36} /> : <StockLogo symbol={asset} name={subtitle} size="md" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-foreground">{title}</p>
                <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
              </div>
              {allowSymbolInput
                ? <Button variant="ghost" size="sm" className="min-h-9 shrink-0 text-primary" onClick={() => { setSymbol(''); setQuery(''); }}>Change</Button>
                : <span className="shrink-0 font-mono text-sm font-bold tabular-nums text-foreground">{price ? formatMoneyINR(price) : '…'}</span>}
            </div>
          )}

          <div className="space-y-3">
            <label htmlFor="sip-amount" className="block text-xs font-semibold text-muted-foreground">Amount every month</label>
            <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/20 p-1.5 focus-within:ring-2 focus-within:ring-primary/30">
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-lg" aria-label="Less" disabled={typed <= money.step} onClick={() => setAmount(String(Math.max(money.step, typed - money.step)))}><Minus /></Button>
              <div className="flex min-w-0 flex-1 items-baseline justify-center gap-1">
                <span className="text-lg font-semibold text-muted-foreground" aria-hidden>{money.sign}</span>
                <input
                  id="sip-amount" type="text" inputMode="numeric" autoComplete="off" placeholder="0"
                  value={typed ? typed.toLocaleString(money.locale) : ''}
                  onChange={e => setAmount(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  style={{ width: `${Math.max(1, typed.toLocaleString(money.locale).length) + 0.5}ch` }}
                  className="min-w-0 bg-transparent text-center font-mono text-2xl font-bold tabular-nums text-foreground outline-none placeholder:text-muted-foreground/50"
                />
              </div>
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-lg" aria-label="More" onClick={() => setAmount(String(typed + money.step))}><Plus /></Button>
            </div>
            <div className="flex gap-2">
              {money.quick.map(q => (
                <button key={q} type="button" aria-pressed={typed === q} onClick={() => setAmount(String(q))}
                  className={cn('min-h-9 flex-1 rounded-lg border text-xs font-semibold transition-colors', typed === q ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border/60 text-muted-foreground hover:bg-muted/20')}>
                  {money.sign}{q >= 1000 ? `${q / 1000}k` : q}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border/60 bg-muted/20">
            <button type="button" aria-expanded={pickDay} onClick={() => setPickDay(v => !v)} className="flex min-h-12 w-full items-center gap-3 px-3.5 text-left transition-colors hover:bg-muted/30">
              <Calendar className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">On the {ordinal(day)} of every month</span>
              <span className="text-xs font-semibold text-primary">{pickDay ? 'Done' : 'Change'}</span>
            </button>
            {pickDay && (
              <div className="border-t border-border/40 p-2.5">
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                    <button key={d} type="button" aria-pressed={d === day} aria-label={`Day ${d}`} onClick={() => setDay(d)}
                      className={cn('h-10 rounded-lg text-xs font-semibold tabular-nums transition-colors', d === day ? 'bg-primary text-primary-foreground' : 'text-foreground/80 hover:bg-muted/40')}>
                      {d}
                    </button>
                  ))}
                </div>
                {day > 28 && <p className="px-1 pt-2 text-xs text-muted-foreground">In shorter months it buys on the last day.</p>}
              </div>
            )}
          </div>

          <dl className="space-y-2 rounded-xl bg-muted/10 p-4 text-xs">
            <Line label="Charges, about" value={typed ? formatCashINR(charges.total) : '—'} />
            <Line label="Invested each time" value={typed ? formatCashINR(invested) : '—'} strong />
            <Line label={crypto ? 'Coins, about' : 'Shares, about'} value={price && typed ? `${(invested / price).toLocaleString(money.locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })}${crypto ? ` ${coin}` : ''}` : '—'} />
            <Line label="First buy" value={!asset ? '—' : buysNow ? 'Now' : formatSipExecutionLabel(next.runAt, crypto ? 'CRYPTO' : region, userTz, { includeUserTime: true })} />
            <Line label="Free practice cash" value={formatCashINR(cash)} />
          </dl>
          {user && asset && typed > 0 && budget > cash && <p className="text-xs text-warning">Your free cash does not cover one instalment. The SIP starts, but skips a month in which the cash is missing.</p>}

          {!user ? (
            <Button className="h-12 w-full rounded-2xl text-sm font-bold" onClick={() => leave('/auth')}>Sign in to start a SIP</Button>
          ) : limitReached ? (
            <div className="space-y-3">
              <p className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-foreground">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                You use all {maxSips} SIPs of your plan. Stop one, or choose a plan with more.
              </p>
              <Button className="h-12 w-full rounded-2xl text-sm font-bold" onClick={() => leave('/credits')}>See the plans</Button>
            </div>
          ) : (
            <Button className="h-12 w-full rounded-2xl text-sm font-bold" disabled={!asset || typed <= 0 || createSip.isPending} onClick={submit}>
              {createSip.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Starting the SIP</> : 'Start SIP'}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className={cn('text-right font-mono tabular-nums', strong ? 'font-bold text-foreground' : 'text-foreground/80')}>{value}</dd>
    </div>
  );
}
