import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { useTradingStore } from '@/stores/tradingStore';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Zap, X, Clock, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toPlanId, isPaidPlan } from '@/lib/planNames';
import { isTourActive } from '@/lib/tourState';

interface Promo {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  badge: string | null;
  cta_label: string | null;
  cta_url: string | null;
  target_plan: 'all' | 'free' | 'pro';
  target_region: 'all' | 'IN' | 'US';
  target_mode?: 'all' | 'plans' | 'users' | 'combined' | null;
  target_plans?: string[] | null;
  target_user_ids?: string[] | null;
  priority: number;

  starts_at?: string | null;
  ends_at?: string | null;
}

const DISMISS_KEY = 'promo:dismissed';

function loadDismissed(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}'); } catch { return {}; }
}
function saveDismissed(map: Record<string, number>) {
  try { localStorage.setItem(DISMISS_KEY, JSON.stringify(map)); } catch {}
}

function pad(n: number) { return n.toString().padStart(2, '0'); }

function formatCountdown(ms: number) {
  if (ms <= 0) return { label: 'Ending soon', parts: null as null | { d: number; h: number; m: number; s: number } };
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return { label: '', parts: { d, h, m, s: sec } };
}

function useCountdown(endsAt?: string | null) {
  const endMs = useMemo(() => (endsAt ? new Date(endsAt).getTime() : 0), [endsAt]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endMs) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endMs]);
  if (!endMs) return null;
  return formatCountdown(endMs - now);
}

// Parse body for bullet-style feature chips (lines starting with -, •, *)
function parseFeatures(body: string): { chips: string[]; rest: string } {
  const lines = body.split(/\r?\n/);
  const chips: string[] = [];
  const restLines: string[] = [];
  for (const ln of lines) {
    const m = ln.match(/^\s*[-•*]\s+(.+)$/);
    if (m && chips.length < 4) chips.push(m[1].trim());
    else restLines.push(ln);
  }
  return { chips, rest: restLines.join('\n').trim() };
}

export default function PromoPopup() {
  const { user } = useAuth();
  const { plan } = useSubscription();
  const region = useTradingStore((s) => s.marketRegion);
  const [promo, setPromo] = useState<Promo | null>(null);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const run = async () => {
      // Legacy `target_plan` is a coarse free/paid switch, so any paid tier counts as 'pro'.
      const userPlan: 'free' | 'pro' = isPaidPlan(plan) ? 'pro' : 'free';
      const nowIso = new Date().toISOString();
      const { data, error } = await (supabase as any)
        .from('promo_campaigns')
        .select('id,title,body,image_url,badge,cta_label,cta_url,target_plan,target_region,target_mode,target_plans,target_user_ids,priority,enabled,starts_at,ends_at')
        .eq('enabled', true)
        .or(`starts_at.is.null,starts_at.lte.${nowIso}`)
        .or(`ends_at.is.null,ends_at.gte.${nowIso}`)
        .order('priority', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(20);
      if (cancelled || error || !data) return;

      const dismissed = loadDismissed();
      const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
      const now = Date.now();
      // Admins can read every promo (admin RLS policy), so targeting must also be
      // enforced client-side or test promos leak to the wrong account.
      const matchesTargeting = (p: any) => {
        const mode = p.target_mode || 'all';
        if (mode === 'all') return true;
        const users: string[] = p.target_user_ids || [];
        const plans: string[] = p.target_plans || [];
        const inUsers = users.includes(user.id);
        const inPlans = plans.length > 0 && plans.includes(toPlanId(plan));
        if (mode === 'users') return inUsers;
        if (mode === 'plans') return inPlans;
        return inUsers || inPlans; // combined (OR)
      };
      const match = (data as any[]).find((p) => {
        if (p.enabled === false) return false;
        if (p.starts_at && new Date(p.starts_at).getTime() > now) return false;
        if (p.ends_at && new Date(p.ends_at).getTime() < now) return false;
        if (!matchesTargeting(p)) return false;
        if (p.target_plan !== 'all' && p.target_plan !== userPlan) return false;
        if (p.target_region !== 'all' && p.target_region !== region) return false;
        const last = dismissed[p.id] || 0;
        return last < oneDayAgo;
      });

      if (match) {
        setPromo(match as Promo);
        setOpen(true);
      }
    };
    // Never pop over the guided tutorial — wait until the tour is finished.
    let t = window.setTimeout(function schedule() {
      if (cancelled) return;
      if (isTourActive()) { t = window.setTimeout(schedule, 1500); return; }
      void run();
    }, 1200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [user?.id, plan, region]);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add('promo-open');
    return () => { document.body.classList.remove('promo-open'); };
  }, [open]);

  const countdown = useCountdown(promo?.ends_at);

  const dismiss = () => {
    if (promo) {
      const map = loadDismissed();
      map[promo.id] = Date.now();
      saveDismissed(map);
    }
    setOpen(false);
  };

  const handleCta = () => {
    if (!promo?.cta_url) return dismiss();
    dismiss();
    if (/^https?:\/\//i.test(promo.cta_url)) {
      window.open(promo.cta_url, '_blank', 'noopener,noreferrer');
    } else {
      navigate(promo.cta_url.startsWith('/') ? promo.cta_url : `/${promo.cta_url}`);
    }
  };

  if (!promo) return null;

  const { chips, rest } = parseFeatures(promo.body || '');

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) dismiss(); }}>
      <DialogContent
        className="p-0 overflow-hidden border-0 max-w-[92vw] sm:max-w-[400px] rounded-3xl z-[200] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 duration-300"
        style={{
          background: 'hsl(var(--card))',
          boxShadow: '0 0 0 1px hsl(var(--border) / 0.6), 0 32px 64px -16px rgba(0,0,0,0.6)',
        }}
        onInteractOutside={(e) => e.preventDefault()}
      >
        {/* Close */}
        <button
          onClick={dismiss}
          aria-label="Close"
          className="absolute right-3 top-3 z-20 h-8 w-8 rounded-full bg-black/40 backdrop-blur-md border border-white/10 flex items-center justify-center text-white/80 hover:text-white hover:bg-black/60 transition active:scale-90"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Hero image */}
        {promo.image_url && (
          <div className="relative w-full aspect-[4/3] overflow-hidden bg-black">
            <img
              src={promo.image_url}
              alt=""
              className="w-full h-full object-cover"
            />
            {/* Bottom vignette into card body */}
            <div className="absolute inset-x-0 bottom-0 h-24 pointer-events-none bg-gradient-to-t from-hsl(var(--card)) to-transparent" />
          </div>
        )}

        <div className="relative px-6 pt-2 pb-6 space-y-4">
          {/* Badge + countdown */}
          {(promo.badge || countdown) && (
            <div className="flex items-center gap-2 flex-wrap">
              {promo.badge && <PremiumBadge text={promo.badge} />}
              {countdown && countdown.parts && (
                <div className="flex items-center gap-1.5 text-[11px] text-foreground/60">
                  <Clock className="h-3 w-3 text-primary" />
                  <span className="uppercase tracking-wider">Ends in</span>
                  <CountdownPills parts={countdown.parts} />
                </div>
              )}
              {countdown && !countdown.parts && (
                <span className="text-[11px] text-primary uppercase tracking-wider font-medium">{countdown.label}</span>
              )}
            </div>
          )}

          {/* Title */}
          <h2 className="text-xl font-semibold tracking-tight text-foreground leading-snug">
            {promo.title}
          </h2>

          {/* Body */}
          {rest && (
            <p className="text-sm text-foreground/70 leading-relaxed whitespace-pre-wrap">
              {rest}
            </p>
          )}

          {/* Feature chips */}
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {chips.map((c, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium text-primary border border-primary/20 bg-primary/10"
                >
                  <Sparkles className="h-3 w-3" />
                  {c}
                </span>
              ))}
            </div>
          )}

          {/* CTAs */}
          <div className="flex flex-col gap-2.5 pt-1">
            {promo.cta_label && (
              <Button
                onClick={handleCta}
                className="h-12 w-full rounded-xl font-semibold text-base btn-gradient-primary text-primary-foreground border-0"
              >
                {promo.cta_label}
              </Button>
            )}
            <button
              onClick={dismiss}
              className="h-9 w-full text-sm text-foreground/40 hover:text-foreground/70 transition-colors"
            >
              Maybe later
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CountdownPills({ parts }: { parts: { d: number; h: number; m: number; s: number } }) {
  const show = parts.d > 0
    ? [{ v: parts.d, l: 'd' }, { v: parts.h, l: 'h' }, { v: parts.m, l: 'm' }]
    : [{ v: parts.h, l: 'h' }, { v: parts.m, l: 'm' }, { v: parts.s, l: 's' }];
  return (
    <div className="flex items-center gap-1">
      {show.map((p, i) => (
        <span
          key={i}
          className="inline-flex items-baseline gap-0.5 px-1.5 py-0.5 rounded-md bg-secondary border border-border text-foreground font-mono text-[11px] tabular-nums"
        >
          {pad(p.v)}<span className="text-foreground/40 text-[9px]">{p.l}</span>
        </span>
      ))}
    </div>
  );
}

function PremiumBadge({ text }: { text: string }) {
  return (
    <div className="relative inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold tracking-wide uppercase overflow-hidden text-primary-foreground bg-primary">
      <Zap className="h-3 w-3 fill-current" />
      <span className="relative z-10">{text}</span>
    </div>
  );
}
