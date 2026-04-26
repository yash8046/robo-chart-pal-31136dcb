import CryptoLogo from '@/components/CryptoLogo';
import { useCryptoPersonalization } from '@/hooks/useCryptoPersonalization';

export default function CryptoRecommendedForYou({ onSelect }: { onSelect: (symbol: string) => void }) {
  const { recommendations } = useCryptoPersonalization();

  if (recommendations.length === 0) return null;

  const preview = recommendations.slice(0, 4);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div>
          <h2 className="text-[13px] font-semibold text-foreground">Stocks You May Like</h2>
          <p className="text-[10px] font-medium text-muted-foreground">Based on your activity</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {preview.map((crypto) => (
          <button
            key={crypto.symbol}
            type="button"
            onClick={() => onSelect(crypto.symbol)}
            className="min-h-[110px] rounded-3xl glass-surface p-4 text-left shadow-sm transition-all duration-200 hover:scale-[1.02] hover:shadow-md active:scale-[0.98]"
          >
            <div className="mb-2 flex items-start gap-2.5">
              <CryptoLogo baseAsset={crypto.baseAsset} size={28} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-bold text-foreground">{crypto.baseAsset}</p>
                <p className="truncate text-[10px] font-medium text-muted-foreground">{crypto.name}</p>
              </div>
            </div>
            <p className="truncate text-[16px] font-bold text-foreground">
              {crypto.price > 0 ? `₹${crypto.price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : crypto.sector}
            </p>
            <p className={`mt-1 truncate text-[12px] font-semibold ${crypto.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
              {crypto.changePercent >= 0 ? '+' : ''}{crypto.changePercent.toFixed(2)}%
            </p>
          </button>
        ))}
      </div>
    </section>
  );
}