import { formatPrice } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import CryptoLogo from '@/components/CryptoLogo';
import { useCryptoPersonalization } from '@/hooks/useCryptoPersonalization';
import { useLiveCryptoPrices } from '@/hooks/useLivePrice';
import { type RecentlyViewedCrypto } from '@/lib/recentlyViewedCrypto';

// Crypto prices are sourced in USD from Binance — convert to the active currency.
const formatCryptoPrice = (price: number) => price > 0 ? formatPrice(price, 'USD', { decimals: 2 }) : '—';

function RecentlyViewedCryptoItem({ crypto, onClick }: { crypto: RecentlyViewedCrypto; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-[88px] w-[82px] flex-shrink-0 rounded-xl bg-card p-2 text-center transition-transform duration-100 active:scale-95"
    >
      <div className="mx-auto mb-1 flex justify-center">
        <CryptoLogo baseAsset={crypto.baseAsset} size={28} />
      </div>
      <p className="truncate text-[11px] font-semibold text-foreground">{crypto.baseAsset}</p>
      <p className="truncate text-[10px] font-semibold text-foreground">{formatCryptoPrice(crypto.price)}</p>
      {crypto.price > 0 ? (
        <p className={`truncate text-[10px] font-medium ${crypto.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
          {crypto.changePercent >= 0 ? '+' : ''}{crypto.changePercent.toFixed(2)}%
        </p>
      ) : <p className="text-[10px] font-medium text-muted-foreground">—</p>}
    </button>
  );
}

export default function RecentlyViewedCrypto({ onSelect }: { onSelect: (symbol: string) => void }) {
  useActiveCurrency(); // re-render when currency toggles
  const { recentlyViewed: saved } = useCryptoPersonalization();
  // The saved price is the one from the last visit; it only fills the moment until the live one arrives.
  const live = useLiveCryptoPrices(saved.map((crypto) => crypto.symbol));
  const recentlyViewed = saved.map((crypto) => {
    const quote = live[crypto.symbol.toUpperCase()];
    return quote && quote.price > 0 ? { ...crypto, price: quote.price, changePercent: quote.changePct } : crypto;
  });

  if (recentlyViewed.length === 0) return null;

  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-[13px] font-medium text-foreground">Recently Viewed</h2>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
        {recentlyViewed.map((crypto) => (
          <RecentlyViewedCryptoItem key={crypto.symbol} crypto={crypto} onClick={() => onSelect(crypto.symbol)} />
        ))}
      </div>
    </section>
  );
}