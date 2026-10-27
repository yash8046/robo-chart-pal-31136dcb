import { Apple } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { STORE_LINKS } from '@/lib/storeLinks';

export function StoreLinks() {
  return (
    <div className="flex flex-wrap gap-3" aria-label="Download AlgoInsight">
      <Button asChild variant="outline" className="website-store h-12 w-[174px] justify-start gap-3 rounded-lg px-3">
        <a href={STORE_LINKS.apple} target="_blank" rel="noopener noreferrer" aria-label="Download AlgoInsight on the App Store">
          <Apple className="!h-6 !w-6" aria-hidden="true" />
          <span className="text-left"><span className="block text-[9px] leading-3">Download on the</span><span className="block text-base leading-5 font-semibold">App Store</span></span>
        </a>
      </Button>
      <Button asChild variant="outline" className="website-store h-12 w-[174px] justify-start gap-3 rounded-lg px-3">
        <a href={STORE_LINKS.google} target="_blank" rel="noopener noreferrer" aria-label="Get AlgoInsight on Google Play">
          <svg viewBox="0 0 24 28" className="!h-6 !w-6" aria-hidden="true"><path d="M2 2 15 14 2 26Z" fill="hsl(var(--store-blue))"/><path d="m2 2 17 9-4 3Z" fill="hsl(var(--store-green))"/><path d="m15 14 4-3 4 3-4 3Z" fill="hsl(var(--store-yellow))"/><path d="m2 26 13-12 4 3Z" fill="hsl(var(--store-red))"/></svg>
          <span className="text-left"><span className="block text-[9px] leading-3">GET IT ON</span><span className="block text-base leading-5 font-semibold">Google Play</span></span>
        </a>
      </Button>
    </div>
  );
}