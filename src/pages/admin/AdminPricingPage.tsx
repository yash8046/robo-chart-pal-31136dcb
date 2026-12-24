import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/hooks/use-toast';
import { adminRpc, errorMessage, savedRows } from '@/lib/adminRequests';
import { formatLocalPrice } from '@/lib/regionalPricing';

type Tier = { code: string; name: string; rank: number };
type Country = { country_code: string; country_name: string; currency_code: string; currency_symbol: string; tier_code: string };
type Price = { id: string; plan_code: string; billing_period: string; country_code: string; currency_code: string; amount: number; active: boolean };
type Sales = { country: string; count: number; revenue_inr: number };
type Edit = { amount?: string; active?: boolean };

const PRODUCTS: [plan: string, period: string, label: string][] = [
  ['basic', 'monthly', 'Basic, monthly'], ['basic', 'yearly', 'Basic, yearly'],
  ['pro', 'monthly', 'Pro, monthly'], ['pro', 'yearly', 'Pro, yearly'],
  ['elite', 'monthly', 'Elite, monthly'], ['elite', 'yearly', 'Elite, yearly'],
  ['credits_25', 'one_time', '25 credits'], ['credits_60', 'one_time', '60 credits'], ['credits_150', 'one_time', '150 credits'],
];
const selectClass = 'h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground sm:w-auto';

export default function AdminPricingPage() {
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [countries, setCountries] = useState<Country[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState('IN');
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [t, c, p] = await Promise.all([
        supabase.from('pricing_tiers').select('*').order('rank'),
        supabase.from('country_pricing_map').select('*').order('country_name'),
        supabase.from('plan_prices').select('*'),
      ]);
      const failed = t.error ?? c.error ?? p.error;
      if (failed) throw failed;
      setTiers(t.data as Tier[]);
      setCountries(c.data as Country[]);
      setPrices((p.data as Price[]).map((row) => ({ ...row, amount: Number(row.amount) })));
      setEdits({});
      setError(null);
    } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const country = countries.find((c) => c.country_code === selected);
  const edit = (id: string, patch: Edit) => setEdits((all) => ({ ...all, [id]: { ...all[id], ...patch } }));

  const save = async (row: Price, label: string, amount: number, active: boolean) => {
    setBusy(row.id);
    try {
      await savedRows(supabase.from('plan_prices').update({ amount, active }).eq('id', row.id).select('id'));
      setPrices((all) => all.map((p) => (p.id === row.id ? { ...p, amount, active } : p)));
      setEdits((all) => { const rest = { ...all }; delete rest[row.id]; return rest; });
      toast({ title: 'Price saved', description: `${label}, ${country?.country_name}: ${formatLocalPrice(amount, country?.currency_symbol ?? '', row.currency_code)}${active ? '' : ' (hidden)'}` });
    } catch (e) { toast({ title: 'Price not saved', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(null);
  };
  const saveTier = async (tier: string) => {
    setBusy('tier');
    try {
      await savedRows(supabase.from('country_pricing_map').update({ tier_code: tier }).eq('country_code', selected).select('country_code'));
      setCountries((all) => all.map((c) => (c.country_code === selected ? { ...c, tier_code: tier } : c)));
      toast({ title: 'Price group saved', description: country?.country_name });
    } catch (e) { toast({ title: 'Price group not saved', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(null);
  };

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Regional prices" description="The prices the app and website show in each country."><RefreshButton onClick={load} loading={loading} /></AdminPageHeader>
      <AdminError message={error} onRetry={load} />

      <Card className="border-warning/40 bg-warning/5 p-4 text-sm">
        This page changes only what people see. What they pay is set in Google Play Console, App Store Connect and Razorpay. Change it there first, then match it here.
      </Card>

      <Card className="border-border/50 bg-card/40 p-4">
        {loading && !countries.length ? <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading prices" /> : (
          <>
            <div className="mb-4 flex flex-wrap items-end gap-4">
              <div className="w-full space-y-1.5 sm:w-auto">
                <Label htmlFor="price-country">Country</Label>
                <select id="price-country" value={selected} onChange={(e) => { setSelected(e.target.value); setEdits({}); }} className={selectClass}>
                  {countries.map((c) => <option key={c.country_code} value={c.country_code}>{c.country_name} ({c.currency_code})</option>)}
                </select>
              </div>
              <div className="w-full space-y-1.5 sm:w-auto">
                <Label htmlFor="price-tier">Price group</Label>
                <select id="price-tier" value={country?.tier_code ?? ''} disabled={!country || busy !== null} onChange={(e) => saveTier(e.target.value)} className={selectClass}>
                  {tiers.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
                </select>
              </div>
            </div>
            <ul className="divide-y divide-border/50">
              {PRODUCTS.map(([plan, period, label]) => {
                const row = prices.find((p) => p.country_code === selected && p.plan_code === plan && p.billing_period === period);
                if (!row) return <li key={plan + period} className="flex justify-between gap-3 py-3 text-sm"><span>{label}</span><span className="text-muted-foreground">No price stored for this country</span></li>;
                const text = edits[row.id]?.amount ?? String(row.amount);
                const active = edits[row.id]?.active ?? row.active;
                const amount = Number(text);
                const valid = text.trim() !== '' && Number.isFinite(amount) && amount > 0 && amount < 10_000_000;
                const dirty = active !== row.active || amount !== row.amount;
                return (
                  <li key={row.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                    <span className="min-w-[9rem] flex-1 font-medium">{label}</span>
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{row.currency_code}</span>
                      <Input type="number" inputMode="decimal" min={0} step="0.01" value={text} aria-label={`${label} in ${row.currency_code}`} aria-invalid={!valid} onChange={(e) => edit(row.id, { amount: e.target.value })} className="w-28 tabular-nums" />
                    </span>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground"><Switch checked={active} onCheckedChange={(v) => edit(row.id, { active: v })} aria-label={`Show ${label}`} />{active ? 'Shown' : 'Hidden'}</label>
                    <Button size="sm" variant={dirty ? 'default' : 'outline'} disabled={!dirty || !valid || busy !== null} onClick={() => save(row, label, amount, active)}>{busy === row.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save</Button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      <SalesByCountry countries={countries} />
    </div>
  );
}

function SalesByCountry({ countries }: { countries: Country[] }) {
  const [sales, setSales] = useState<Sales[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setSales((await adminRpc<Sales[] | null>('admin_purchases_by_country', { _days: 90 })) ?? []); setError(null); } catch (e) { setError(errorMessage(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const name = (code: string) => countries.find((c) => c.country_code === code)?.country_name ?? code;
  return (
    <Card className="border-border/50 bg-card/40 p-4">
      <h2 className="text-sm font-semibold">Sales by country, last 90 days</h2>
      <p className="mb-3 mt-1 text-xs text-muted-foreground">Real purchases only. Amounts are in rupees.</p>
      <AdminError message={error} onRetry={load} />
      {!error && (sales === null ? <p className="text-sm text-muted-foreground">Loading…</p> : sales.length === 0 ? <p className="text-sm text-muted-foreground">No sales in this period.</p> : (
        <ul className="divide-y divide-border/50 text-sm">
          {sales.map((s) => <li key={s.country} className="flex items-center justify-between gap-3 py-2"><span>{name(s.country)}</span><span className="text-right tabular-nums"><span className="mr-4 text-muted-foreground">{s.count} {s.count === 1 ? 'purchase' : 'purchases'}</span>₹{Number(s.revenue_inr).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span></li>)}
        </ul>
      ))}
    </Card>
  );
}
