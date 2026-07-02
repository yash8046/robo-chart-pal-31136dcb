import StockLogo from '@/components/StockLogo';
import CryptoLogo from '@/components/CryptoLogo';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { formatPrice as formatPriceCentral, formatMoneyINR } from '@/lib/exchangeRate';

/**
 * Unified asset row used across Watchlist, Movers and Gainers on both
 * Stock and Crypto pages. Logo left, symbol + name, price + change % right.
 */
export interface AssetRowData {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  currency?: '₹' | '$';
  kind?: 'stock' | 'crypto';
  /** Optional base asset for crypto (e.g. BTC). Falls back to symbol. */
  baseAsset?: string;
}

interface AssetListRowProps {
  asset: AssetRowData;
  onClick: () => void;
  right?: React.ReactNode;
}

const formatPrice = (asset: AssetRowData) => {
  if (asset.kind === 'crypto') return formatMoneyINR(asset.price, { decimals: asset.price >= 1 ? 2 : 4 });
  const source: 'INR' | 'USD' = asset.currency === '$' ? 'USD' : 'INR';
  return formatPriceCentral(asset.price, source, { decimals: source === 'USD' ? 2 : 2 });
};

export default function AssetListRow({ asset, onClick, right }: AssetListRowProps) {
  const isGain = asset.changePercent >= 0;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-3 rounded-2xl glass-surface px-4 py-3 text-left transition-all duration-200 active:scale-[0.98]"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {asset.kind === 'crypto' ? (
          <CryptoLogo baseAsset={asset.baseAsset || asset.symbol.replace(/USDT$/i, '')} size={28} />
        ) : (
          <StockLogo symbol={asset.symbol} name={asset.name} size="sm" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold text-foreground">{displayStockSymbol(asset.symbol)}</p>
          <p className="truncate text-[11px] font-medium text-muted-foreground">{asset.name}</p>
        </div>
      </div>

      {right ?? (
        <div className="text-right">
          <p className="text-[14px] font-bold text-foreground">{formatPrice(asset)}</p>
          <p className={`text-[12px] font-semibold ${isGain ? 'text-gain' : 'text-loss'}`}>
            {isGain ? '+' : ''}{asset.changePercent.toFixed(2)}%
          </p>
        </div>
      )}
    </button>
  );
}
