import { Button } from '@/components/ui/button';
import { STORE_LINKS } from '@/lib/storeLinks';
import appleBadge from '@/assets/app-store-official.svg.asset.json';
import googleBadge from '@/assets/google-play-official.png.asset.json';

export function StoreLinks() {
  return (
    <div className="website-stores" aria-label="Download AlgoInsight">
      <Button asChild variant="ghost" className="website-store">
        <a href={STORE_LINKS.apple} target="_blank" rel="noopener noreferrer" aria-label="Download AlgoInsight on the App Store">
          <img src={appleBadge.url} alt="Download on the App Store" width="120" height="40" />
        </a>
      </Button>
      <Button asChild variant="ghost" className="website-store website-store-google">
        <a href={STORE_LINKS.google} target="_blank" rel="noopener noreferrer" aria-label="Get AlgoInsight on Google Play">
          <img src={googleBadge.url} alt="Get it on Google Play" width="646" height="250" />
        </a>
      </Button>
    </div>
  );
}