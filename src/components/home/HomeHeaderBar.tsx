import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';
import AccountActions from './AccountActions';

/** First row of the Stocks, Crypto and F&O screens on a phone: logo and account buttons. */
export default function HomeHeaderBar() {
  return (
    <div className="mb-2.5 flex items-center justify-between">
      <div className="flex items-center gap-1.5">
        <BrandLogo className="h-7 w-7 rounded-lg" priority />
        <BrandWordmark className="text-base" />
      </div>
      <AccountActions />
    </div>
  );
}
