import BasketSheet from '@/components/fno/BasketSheet';
import { useSubscription } from '@/hooks/useSubscription';
import { useFnoBasket } from '@/lib/fno/basket';
import { basketLegLimit } from '@/lib/fno/basketPolicy';

/** The basket that the B and S buttons of the option chain fill. */
export default function QuickBasketSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { legs, setLegs } = useFnoBasket();
  const { plan } = useSubscription();
  return <BasketSheet open={open} onOpenChange={onOpenChange} title="Quick basket" legs={legs} onLegs={setLegs} maxLegs={basketLegLimit(plan)} emptyHint="Tap B or S on any price in the option chain, or search for a contract." />;
}
