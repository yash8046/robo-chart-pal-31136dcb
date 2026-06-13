import { TutorialScreen } from '../TutorialScreen';
import { useMockData } from '../TutorialMockDataProvider';
import { Check, Crown } from 'lucide-react';

export function MockSubscription(_: { highlightId?: string }) {
  const { MOCK_PLANS } = useMockData();
  return (
    <TutorialScreen title="Plans & Pricing">
      <div className="text-center py-2">
        <div className="text-base font-semibold">Unlock more AI power</div>
        <div className="text-[11px] text-muted-foreground">Upgrade anytime · Cancel anytime</div>
      </div>
      <div data-tour-id="plans" className="space-y-2">
        {MOCK_PLANS.map((plan) => (
          <div
            key={plan.name}
            data-tour-id={plan.highlight ? 'pro-plan' : undefined}
            className={`rounded-2xl border p-3 ${plan.highlight ? 'border-primary bg-primary/5' : 'bg-card'}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                {plan.highlight && <Crown size={14} className="text-primary" />}
                <div className="text-sm font-semibold">{plan.name}</div>
              </div>
              <div className="text-right">
                <div className="text-base font-bold">{plan.price}</div>
                <div className="text-[10px] text-muted-foreground">{plan.period}</div>
              </div>
            </div>
            <ul className="mt-2 space-y-1">
              {plan.perks.map((p) => (
                <li key={p} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Check size={12} className="text-emerald-500" /> {p}
                </li>
              ))}
            </ul>
            <button className={`mt-3 w-full rounded-lg py-2 text-xs font-semibold ${plan.highlight ? 'bg-primary text-primary-foreground' : 'border'}`}>
              {plan.cta}
            </button>
          </div>
        ))}
      </div>
    </TutorialScreen>
  );
}
