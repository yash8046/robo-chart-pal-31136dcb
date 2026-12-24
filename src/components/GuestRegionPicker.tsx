import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { isGuestMode, subscribeGuestMode } from '@/lib/guestMode';
import { useTradingStore } from '@/stores/tradingStore';
import { setActiveCurrency } from '@/lib/exchangeRate';

const FLAG_KEY = 'algoinsight_guest_region_chosen';

const REGIONS = [
  {
    code: 'IN' as const,
    flag: '🇮🇳',
    title: 'India',
    desc: 'Start paper trading with a virtual balance of',
    amount: '₹1,00,00,000',
    balance: 10000000,
  },
  {
    code: 'US' as const,
    flag: '🌍',
    title: 'Global',
    desc: 'Start paper trading with a virtual balance of',
    amount: '$100,000',
    // Stored in INR; Global displays it at the fixed $1 = ₹100 cash peg.
    balance: 10000000,
  },
];

const TOUR_KEY = 'tour_completed_v7';

export default function GuestRegionPicker() {
  const [open, setOpen] = useState(false);
  const setMarketRegion = useTradingStore((s) => s.setMarketRegion);

  useEffect(() => {
    // Tour is "blocking" only while it is ACTIVELY running — the body
    // class is set then. Earlier we also gated on `!TOUR_KEY`, which hid
    // the picker indefinitely whenever the tour never ran or was skipped
    // before setting the key; that stranded guests on default INR with
    // no way to pick a region.
    const isTourBlocking = () => {
      try {
        const tourPreview = new URLSearchParams(window.location.search).get('tour') === '1';
        if (tourPreview) return true;
        if (document.body.classList.contains('guided-tour-active')) return true;
      } catch {}
      return false;
    };

    const check = () => {
      try {
        // Also closes a picker left open when guest mode turns off.
        if (!isGuestMode() || isTourBlocking()) {
          setOpen(false);
          return false;
        }
        const chosen = localStorage.getItem(FLAG_KEY);
        if (!chosen) {
          setOpen(true);
          return true;
        }
      } catch {}
      return false;
    };

    check();
    // Re-check whenever the guided-tour body class is toggled — this fires
    // the moment the tour finishes so the dialog appears immediately after.
    const observer = new MutationObserver(check);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    // Light interval as a belt-and-braces for the localStorage flag write
    // (no storage event fires in the same tab).
    const poll = window.setInterval(check, 600);
    const unsub = subscribeGuestMode(check);
    const onFocus = () => check();
    window.addEventListener('focus', onFocus);
    return () => {
      observer.disconnect();
      window.clearInterval(poll);
      unsub();
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Apply previously chosen region on mount so prices stay in the right
  // currency across reloads (active currency lives in module state and is
  // re-initialised every page load). Also force-sync the store's
  // marketRegion so a stale persisted value can't override the user's pick.
  useEffect(() => {
    try {
      const chosen = localStorage.getItem(FLAG_KEY);
      if (chosen === 'US' || chosen === 'IN') {
        setActiveCurrency(chosen === 'US' ? 'USD' : 'INR');
        if (useTradingStore.getState().marketRegion !== chosen) {
          useTradingStore.setState({ marketRegion: chosen });
        }
      }
    } catch {}
  }, []);

  const choose = (region: 'IN' | 'US', balance: number) => {
    try {
      // Set region without auto-converting balance, then force the chosen balance.
      setMarketRegion(region);
      useTradingStore.setState({ balance, initialBalance: balance, marketRegion: region });
      // Drive the global display currency so formatPrice / formatINR everywhere
      // (watchlist, holdings, trade sheets, AI signals, charts) renders the
      // user's chosen native currency instead of always converting to INR.
      setActiveCurrency(region === 'US' ? 'USD' : 'INR');
      localStorage.setItem(FLAG_KEY, region);
    } catch {}
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) return; setOpen(v); }}>
      <DialogContent
        className="sm:max-w-md [&>button.absolute]:hidden"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Choose your market</DialogTitle>
          <DialogDescription>
            This only sets your default currency and starting balance — you can trade in both Indian and US markets from anywhere in the app. Switch any time.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 mt-2">
          {REGIONS.map((r) => (
            <button
              key={r.code}
              type="button"
              onClick={() => choose(r.code, r.balance)}
              className="flex items-center gap-3 p-4 rounded-xl border border-border bg-card hover:bg-accent transition text-left"
            >
              <span className="text-3xl" aria-hidden>{r.flag}</span>
              <span className="flex-1">
                <span className="block font-semibold">{r.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {r.desc} <span className="font-medium text-foreground">{r.amount}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
