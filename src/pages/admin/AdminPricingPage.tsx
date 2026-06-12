import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Loader2, Save, RefreshCw, AlertTriangle } from 'lucide-react';

interface Tier { code: string; name: string; rank: number; description?: string | null; }
interface CountryRow {
  country_code: string;
  country_name: string;
  currency_code: string;
  currency_symbol: string;
  tier_code: string;
}
interface PriceRow {
  id: string;
  plan_code: 'basic' | 'pro' | 'elite';
  billing_period: 'monthly' | 'yearly';
  country_code: string;
  currency_code: string;
  amount: number;
  active: boolean;
}
interface PurchaseByCountry {
  country: string;
  count: number;
  revenue_inr: number;
}

const PLANS: Array<PriceRow['plan_code']> = ['basic', 'pro', 'elite'];
const PERIODS: Array<PriceRow['billing_period']> = ['monthly', 'yearly'];

export default function AdminPricingPage() {
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [countries, setCountries] = useState<CountryRow[]>([]);
  const [prices, setPrices] = useState<PriceRow[]>([]);
  const [purchases, setPurchases] = useState<PurchaseByCountry[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<string>('IN');
  const [dirty, setDirty] = useState<Record<string, Partial<PriceRow>>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, cRes, pRes] = await Promise.all([
        supabase.from('pricing_tiers').select('*').order('rank'),
        supabase.from('country_pricing_map').select('*').order('country_name'),
        supabase.from('plan_prices').select('*'),
      ]);
      if (tRes.error) throw tRes.error;
      if (cRes.error) throw cRes.error;
      if (pRes.error) throw pRes.error;
      setTiers(tRes.data as Tier[]);
      setCountries(cRes.data as CountryRow[]);
      setPrices(pRes.data as PriceRow[]);

      // Purchases by country (last 90 days) — join via profiles.account_country.
      const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
      const { data: purch } = await supabase
        .from('purchases')
        .select('id, user_id, paid_amount, created_at')
        .gte('created_at', since);
      const userIds = Array.from(new Set((purch || []).map((p: any) => p.user_id).filter(Boolean)));
      let countryByUser = new Map<string, string>();
      if (userIds.length > 0) {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, account_country')
          .in('id', userIds);
        (profs || []).forEach((p: any) => { if (p.account_country) countryByUser.set(p.id, p.account_country); });
      }
      const agg = new Map<string, PurchaseByCountry>();
      (purch || []).forEach((r: any) => {
        const k = countryByUser.get(r.user_id) || 'unknown';
        const cur = agg.get(k) || { country: k, count: 0, revenue_inr: 0 };
        cur.count += 1;
        cur.revenue_inr += Number(r.paid_amount || 0);
        agg.set(k, cur);
      });
      setPurchases(Array.from(agg.values()).sort((a, b) => b.revenue_inr - a.revenue_inr));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load pricing');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const countryPrices = useMemo(
    () => prices.filter((p) => p.country_code === selectedCountry),
    [prices, selectedCountry],
  );

  function priceFor(plan: PriceRow['plan_code'], period: PriceRow['billing_period']) {
    return countryPrices.find((p) => p.plan_code === plan && p.billing_period === period);
  }

  function updateLocal(id: string, patch: Partial<PriceRow>) {
    setDirty((d) => ({ ...d, [id]: { ...(d[id] || {}), ...patch } }));
  }

  async function saveRow(row: PriceRow) {
    const patch = dirty[row.id];
    if (!patch) return;
    setSavingId(row.id);
    const { error } = await supabase.from('plan_prices').update(patch).eq('id', row.id);
    setSavingId(null);
    if (error) { toast.error(error.message); return; }
    toast.success('Saved');
    setPrices((arr) => arr.map((p) => (p.id === row.id ? { ...p, ...patch } as PriceRow : p)));
    setDirty((d) => { const nd = { ...d }; delete nd[row.id]; return nd; });
  }

  async function updateCountryTier(code: string, tier_code: string) {
    const { error } = await supabase.from('country_pricing_map').update({ tier_code }).eq('country_code', code);
    if (error) { toast.error(error.message); return; }
    setCountries((c) => c.map((row) => (row.country_code === code ? { ...row, tier_code } : row)));
    toast.success(`Tier updated for ${code}`);
  }

  if (loading) {
    return <div className="flex items-center justify-center p-12 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading pricing…</div>;
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Regional Pricing</h1>
          <p className="text-sm text-muted-foreground">Server-side source of truth for all subscription plans.</p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-accent">
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {/* Tiers */}
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-base font-semibold text-foreground mb-3">Pricing Tiers</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {tiers.map((t) => (
            <div key={t.code} className="rounded-lg border border-border bg-background p-3">
              <div className="text-xs uppercase text-muted-foreground">Rank {t.rank}</div>
              <div className="text-sm font-bold text-foreground">{t.name}</div>
              <div className="text-[11px] text-muted-foreground mt-1">{t.code}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Country selector + price editor */}
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-foreground">Country Prices</h2>
          <select
            value={selectedCountry}
            onChange={(e) => setSelectedCountry(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm"
          >
            {countries.map((c) => (
              <option key={c.country_code} value={c.country_code}>
                {c.country_name} ({c.country_code}) · {c.currency_code}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 mb-3 text-sm">
          <span className="text-muted-foreground">Tier:</span>
          <select
            value={countries.find((c) => c.country_code === selectedCountry)?.tier_code || ''}
            onChange={(e) => updateCountryTier(selectedCountry, e.target.value)}
            className="rounded-lg border border-border bg-background px-2 py-1 text-sm"
          >
            {tiers.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground border-b border-border">
                <th className="py-2 pr-3">Plan</th>
                <th className="py-2 pr-3">Period</th>
                <th className="py-2 pr-3">Currency</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Active</th>
                <th className="py-2"></th>
              </tr>
            </thead>
            <tbody>
              {PLANS.flatMap((plan) => PERIODS.map((period) => {
                const row = priceFor(plan, period);
                if (!row) {
                  return (
                    <tr key={plan + period} className="border-b border-border/50">
                      <td className="py-2 font-semibold capitalize">{plan}</td>
                      <td className="py-2">{period}</td>
                      <td colSpan={4} className="py-2 text-muted-foreground italic">No row — insert via SQL.</td>
                    </tr>
                  );
                }
                const local = dirty[row.id] || {};
                const merged = { ...row, ...local } as PriceRow;
                const isDirty = !!dirty[row.id];
                return (
                  <tr key={row.id} className="border-b border-border/50">
                    <td className="py-2 font-semibold capitalize">{plan}</td>
                    <td className="py-2">{period}</td>
                    <td className="py-2">
                      <input
                        value={merged.currency_code}
                        onChange={(e) => updateLocal(row.id, { currency_code: e.target.value.toUpperCase() })}
                        className="w-20 rounded border border-border bg-background px-2 py-1"
                      />
                    </td>
                    <td className="py-2">
                      <input
                        type="number"
                        step="0.01"
                        value={merged.amount}
                        onChange={(e) => updateLocal(row.id, { amount: Number(e.target.value) })}
                        className="w-28 rounded border border-border bg-background px-2 py-1"
                      />
                    </td>
                    <td className="py-2">
                      <input
                        type="checkbox"
                        checked={merged.active}
                        onChange={(e) => updateLocal(row.id, { active: e.target.checked })}
                      />
                    </td>
                    <td className="py-2 text-right">
                      <button
                        disabled={!isDirty || savingId === row.id}
                        onClick={() => saveRow(row)}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-xs font-bold text-primary-foreground disabled:opacity-40"
                      >
                        {savingId === row.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />} Save
                      </button>
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Purchases by country */}
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-base font-semibold text-foreground mb-3">Purchases by Country (last 90 days)</h2>
        {purchases.length === 0 ? (
          <div className="text-sm text-muted-foreground flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" /> No purchases yet, or the `purchases` table doesn't track country_code.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-2">Country</th>
                  <th className="py-2">Purchases</th>
                  <th className="py-2">Revenue (INR equivalent)</th>
                </tr>
              </thead>
              <tbody>
                {purchases.map((r) => (
                  <tr key={r.country} className="border-b border-border/50">
                    <td className="py-2 font-semibold">{r.country}</td>
                    <td className="py-2">{r.count}</td>
                    <td className="py-2">₹{r.revenue_inr.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
