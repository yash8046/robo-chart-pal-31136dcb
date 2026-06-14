import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { useTradingStore } from '@/stores/tradingStore';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Zap, X, Clock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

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

function formatRemaining(ms: number): string {
  if (ms <= 0) return 'Ending soon';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `Ends in ${d}d ${h}h`;
  if (h > 0) return `Ends in ${h}h ${m}m`;
  if (m > 0) return `Ends in ${m}m ${sec}s`;
  return `Ends in ${sec}s`;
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
  return formatRemaining(endMs - now);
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
      const userPlan: 'free' | 'pro' = plan === 'pro' ? 'pro' : 'free';
      const nowIso = new Date().toISOString();
      const { data, error } = await (supabase as any)
        .from('promo_campaigns')
        .select('id,title,body,image_url,badge,cta_label,cta_url,target_plan,target_region,priority,enabled,starts_at,ends_at')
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
      const match = (data as any[]).find((p) => {
        if (p.enabled === false) return false;
        if (p.starts_at && new Date(p.starts_at).getTime() > now) return false;
        if (p.ends_at && new Date(p.ends_at).getTime() < now) return false;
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
    const t = setTimeout(run, 1200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [user?.id, plan, region]);

  // Hide chatbot + other floating UI while modal is open.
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

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) dismiss(); }}>
      <DialogContent
        className="p-0 overflow-hidden border-primary/20 bg-gradient-to-b from-card to-background max-w-[92vw] sm:max-w-md rounded-[28px] shadow-[0_24px_80px_-12px_hsl(var(--primary)/0.45),0_0_0_1px_hsl(var(--primary)/0.15)_inset] z-[200] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 duration-200"
        onInteractOutside={(e) => e.preventDefault()}
      >
        {/* Cyan glow accent */}
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-48 w-48 rounded-full bg-primary/30 blur-3xl" />

        {/* Close */}
        <button
          onClick={dismiss}
          aria-label="Close"
          className="absolute right-3 top-3 z-20 h-8 w-8 rounded-full bg-background/60 backdrop-blur-md border border-border/60 flex items-center justify-center text-foreground/80 hover:text-foreground hover:bg-background/80 transition active:scale-90"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Hero */}
        {promo.image_url && (
          <div className="relative w-full aspect-[16/10] overflow-hidden">
            <img src={promo.image_url} alt="" className="absolute inset-0 w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-card via-card/40 to-transparent" />
            {promo.badge && (
              <div className="absolute left-4 top-4">
                <PremiumBadge text={promo.badge} />
              </div>
            )}
          </div>
        )}

        <div className="relative px-6 pt-5 pb-6 space-y-4">
          {!promo.image_url && promo.badge && (
            <PremiumBadge text={promo.badge} />
          )}

          <div className="space-y-1.5">
            <h2 className="text-2xl font-bold tracking-tight text-foreground leading-tight">
              {promo.title}
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
              {promo.body}
            </p>
          </div>

          {countdown && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-primary text-xs font-medium">
              <Clock className="h-3.5 w-3.5" />
              {countdown}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
            <Button
              variant="ghost"
              onClick={dismiss}
              className="sm:flex-1 text-muted-foreground hover:text-foreground"
            >
              Maybe later
            </Button>
            {promo.cta_label && (
              <Button
                onClick={handleCta}
                className="sm:flex-[1.4] h-11 rounded-xl font-semibold bg-gradient-to-r from-primary to-primary/80 text-primary-foreground shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.6)] hover:shadow-[0_12px_28px_-6px_hsl(var(--primary)/0.75)] hover:brightness-110 transition-all"
              >
                {promo.cta_label}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PremiumBadge({ text }: { text: string }) {
  return (
    <div className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-primary via-primary/90 to-primary/70 text-primary-foreground text-[11px] font-bold tracking-wide uppercase shadow-[0_4px_16px_-2px_hsl(var(--primary)/0.6)] overflow-hidden">
      <Zap className="h-3 w-3 fill-current" />
      <span className="relative z-10">{text}</span>
      {/* Shimmer */}
      <span
        className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/40 to-transparent animate-[shimmer_2.5s_infinite]"
        style={{ animationName: 'promo-shimmer' }}
      />
      <style>{`@keyframes promo-shimmer { 0% { transform: translateX(-100%); } 60%, 100% { transform: translateX(200%); } }`}</style>
    </div>
  );
}
