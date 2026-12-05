// Isolated so Vite emits this + the Play badge asset as a separate chunk
// that the iOS build never pulls (see StoreLinks.tsx: the lazy() reference
// is gated on `!__IOS_BUILD__`). Keeps the Play URL/asset out of the .ipa
// per Apple Guideline 2.3.10.
import { Button } from '@/components/ui/button';
import { GOOGLE_PLAY_URL } from '@/lib/storeLinks';
import googleBadge from '@/assets/google-play-official.png.asset.json';

export default function GooglePlayBadge() {
  return (
    <Button asChild variant="ghost" className="website-store website-store-google">
      <a href={GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer" aria-label="Get AlgoInsight on Google Play">
        <img src={googleBadge.url} alt="Get it on Google Play" width="646" height="250" />
      </a>
    </Button>
  );
}
