import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Bell, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import type { PriceAlert, PriceAlerts } from '@/hooks/usePriceAlerts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { alertLabel } from '@/lib/priceAlerts';
import { signedPct } from '@/lib/change';
import { getNotificationPermissionStatus, requestPushPermission } from '@/lib/pushNotifications';

interface Props {
  alerts: PriceAlerts;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** No own button, because another control opens the dialog. */
  triggerless?: boolean;
}

const STEPS = [-5, -2, 2, 5];
const nameOf = (symbol: string) => displayStockSymbol(symbol).replace(/(USDT|USDC)$/, '');

export default function PriceAlertPanel({ alerts, open: openProp, onOpenChange, triggerless = false }: Props) {
  const [own, setOwn] = useState(false);
  const open = openProp ?? own;
  const setOpen = (next: boolean) => { setOwn(next); onOpenChange?.(next); };
  return (
    <>
      {!triggerless && (
        <button
          type="button" onClick={() => setOpen(true)}
          aria-label={alerts.active.length ? `Price alerts, ${alerts.active.length} active` : 'Price alerts'}
          className="flex min-h-[32px] items-center gap-1 rounded px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Bell className="h-3.5 w-3.5" />
          {alerts.active.length > 0 && <span className="tabular-nums">{alerts.active.length}</span>}
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">{open && <AlertForm alerts={alerts} />}</DialogContent>
      </Dialog>
    </>
  );
}

function AlertForm({ alerts }: { alerts: PriceAlerts }) {
  const { user } = useAuth();
  const { symbol, price: priceNow, rate, currency, active, reached, onServer, failed, add, remove, reload } = alerts;
  const [price, setPrice] = useState(priceNow);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [permission, setPermission] = useState<string | null>(null);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    const timer = setInterval(() => setPrice(priceNow()), 1000);
    return () => clearInterval(timer);
  }, [priceNow]);
  useEffect(() => { getNotificationPermissionStatus().then(setPermission, () => {}); }, []);

  const shown = price * rate;
  const level = Number(text.replace(/,/g, ''));
  const valid = level > 0 && Number.isFinite(level) && price > 0;
  const same = valid && alertLabel(level, currency) === alertLabel(shown, currency);
  const away = valid ? (level / shown - 1) * 100 : 0;
  const here = active.filter((a) => a.symbol === symbol);
  const others = active.filter((a) => a.symbol !== symbol);

  const save = async () => {
    if (!valid || same || saving) return;
    setSaving(true);
    if (await add(level)) setText('');
    setSaving(false);
  };

  return (
    <>
      <DialogHeader className="pr-8 text-left">
        <DialogTitle>Price alert</DialogTitle>
        <DialogDescription>
          {nameOf(symbol)} {price > 0 ? <>is at <span className="font-medium tabular-nums text-foreground">{alertLabel(shown, currency)}</span></> : 'has no price right now'}
        </DialogDescription>
      </DialogHeader>

      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">{currency === 'USD' ? '$' : '₹'}</span>
          <Input
            aria-label="Alert price" inputMode="decimal" autoComplete="off" placeholder="Price" maxLength={14}
            value={text} onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, ''))}
            className="h-12 pl-8 text-lg tabular-nums md:text-lg"
          />
        </div>
        <div className="grid grid-cols-4 gap-2">
          {STEPS.map((step) => (
            <Button key={step} type="button" variant="outline" size="sm" disabled={!(price > 0)} className="h-9 tabular-nums"
              onClick={() => setText(String(Number((shown * (1 + step / 100)).toFixed(shown < 1 ? 8 : 2))))}>
              {step > 0 ? '+' : '−'}{Math.abs(step)}%
            </Button>
          ))}
        </div>
        <p className="min-h-[2.5rem] text-sm text-muted-foreground" aria-live="polite">
          {same ? 'That is the price now. Choose a level above or below it.'
            : valid ? <>You get one message when it {away > 0 ? 'rises' : 'falls'} to {alertLabel(level, currency)} ({signedPct(away)}).</>
              : 'Choose a level, and you get one message when the price reaches it.'}
        </p>
        <Button type="submit" className="w-full" disabled={!valid || same || saving}>{saving ? 'Saving…' : 'Set alert'}</Button>
      </form>

      {!onServer && (
        <p className="text-xs text-muted-foreground">
          {user ? 'Checked only while this chart is open.' : 'Checked only while this chart is open. Sign in to be told when the app is closed.'}
        </p>
      )}
      {user && onServer && permission && permission !== 'granted' && permission !== 'unsupported' && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 p-3 text-xs">
          <span>{permission === 'denied' ? 'Notifications are blocked in your device settings, so alerts only show in the inbox.' : 'Notifications are off on this device.'}</span>
          {permission !== 'denied' && (
            <Button size="sm" variant="outline" className="shrink-0" onClick={async () => { await requestPushPermission(user.id); setPermission(await getNotificationPermissionStatus()); }}>Turn on</Button>
          )}
        </div>
      )}
      {failed && (
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>Your alerts could not be loaded.</span>
          <Button size="sm" variant="outline" onClick={() => void reload()}>Try again</Button>
        </div>
      )}

      <AlertRows title="Active" rows={here} onRemove={(id) => void remove([id])} />
      <AlertRows title="Other alerts" rows={others} showName onRemove={(id) => void remove([id])} />
      <AlertRows title="Reached" rows={reached} showName onRemove={(id) => void remove([id])} onClear={() => void remove(reached.map((a) => a.id))} />
    </>
  );
}

function AlertRows({ title, rows, showName, onRemove, onClear }: { title: string; rows: PriceAlert[]; showName?: boolean; onRemove: (id: string) => void; onClear?: () => void }) {
  if (!rows.length) return null;
  return (
    <section>
      <div className="flex min-h-9 items-center justify-between">
        <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
        {onClear && rows.length > 1 && <button type="button" onClick={onClear} className="min-h-9 px-2 text-xs font-medium text-primary">Clear all</button>}
      </div>
      <ul className="divide-y divide-border/60">
        {rows.map((a) => (
          <li key={a.id} className="flex min-h-11 items-center gap-2 text-sm">
            {a.condition === 'above' ? <ArrowUp className="h-4 w-4 shrink-0 text-gain" aria-label="Rises to" /> : <ArrowDown className="h-4 w-4 shrink-0 text-loss" aria-label="Falls to" />}
            {showName && <span className="min-w-0 truncate font-medium">{nameOf(a.symbol)}</span>}
            <span className="tabular-nums">{a.label}</span>
            <button type="button" onClick={() => onRemove(a.id)} aria-label={`Delete alert ${nameOf(a.symbol)} ${a.label}`} className="-mr-2 ml-auto grid h-11 w-11 shrink-0 place-items-center text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
