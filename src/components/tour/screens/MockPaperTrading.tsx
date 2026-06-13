import { TutorialScreen } from '../TutorialScreen';
import { useMockData } from '../TutorialMockDataProvider';

export function MockPaperTrading(_: { highlightId?: string }) {
  const { MOCK_FEATURED } = useMockData();
  return (
    <TutorialScreen title="Paper Trade · RELIANCE">
      <div className="rounded-2xl border bg-card p-3">
        <div className="flex items-center justify-between">
          <div className="text-xs text-muted-foreground">Live Price</div>
          <div className="text-base font-semibold">₹{MOCK_FEATURED.price.toLocaleString('en-IN')}</div>
        </div>
        <div className="text-[11px] text-muted-foreground mt-1">Virtual cash available · ₹5,00,000</div>
      </div>

      <div data-tour-id="trade-form" className="rounded-2xl border bg-card p-3 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-emerald-500/15 text-emerald-500 text-center py-2 text-sm font-semibold">Buy</div>
          <div className="rounded-lg bg-muted text-muted-foreground text-center py-2 text-sm font-semibold">Sell</div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="text-[10px] text-muted-foreground mb-1">Quantity</div>
            <div className="rounded-md border px-2 py-2 text-sm">10</div>
          </div>
          <div>
            <div className="text-[10px] text-muted-foreground mb-1">Price</div>
            <div className="rounded-md border px-2 py-2 text-sm">₹{MOCK_FEATURED.price.toFixed(2)}</div>
          </div>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-muted-foreground">Order value</span>
          <span className="font-medium">₹{(MOCK_FEATURED.price * 10).toLocaleString('en-IN')}</span>
        </div>
        <button
          data-tour-id="place-order"
          className="w-full rounded-xl bg-emerald-500 text-white py-2.5 text-sm font-semibold"
        >
          Place Virtual Buy Order
        </button>
        <div className="text-[10px] text-muted-foreground text-center">
          Practice trading with virtual money — no real capital at risk.
        </div>
      </div>
    </TutorialScreen>
  );
}
