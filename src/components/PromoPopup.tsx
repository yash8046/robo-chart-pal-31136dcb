import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { useTradingStore } from '@/stores/tradingStore';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Zap, X, Clock, Check, Sparkles } from 'lucide-react';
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
        className="p-0 overflow-hidden border-0 max-w-[92vw] sm:max-w-md rounded-[28px] z-[200] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 duration-300"
        style={{
          background: 'linear-gradient(180deg, #111827 0%, #0B1220 100%)',
          boxShadow: '0 0 0 1px rgba(45,212,191,0.18) inset, 0 24px 80px -12px rgba(45,212,191,0.25), 0 0 60px rgba(45,212,191,0.12)',
        }}
        onInteractOutside={(e) => e.preventDefault()}
      >
        {/* Ambient glow accents */}
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-48 w-48 rounded-full bg-primary/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-12 h-48 w-48 rounded-full bg-primary/20 blur-3xl" />

        {/* Close */}
        <button
          onClick={dismiss}
          aria-label="Close"
          className="absolute right-3 top-3 z-20 h-8 w-8 rounded-full bg-white/5 backdrop-blur-md border border-white/10 flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition active:scale-90"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Hero — full image visible (contain), dark canvas */}
        {promo.image_url && (
          <div
            className="relative w-full aspect-[16/10] flex items-center justify-center overflow-hidden"
            style={{ background: 'radial-gradient(ellipse at center, #0F1A26 0%, #0B0F14 100%)' }}
          >
            <img
              src={promo.image_url}
              alt=""
              className="max-w-full max-h-full object-contain p-3"
            />
            {/* Bottom blend into card */}
            <div
              className="absolute inset-x-0 bottom-0 h-20 pointer-events-none"
              style={{ background: 'linear-gradient(180deg, transparent 0%, rgba(11,18,32,0.95) 100%)' }}
            />
          </div>
        )}

        <div className="relative px-6 pt-5 pb-6 space-y-4">
          {/* Limited offer badge + countdown grouped */}
          {(promo.badge || countdown) && (
            <div className="flex flex-col items-start gap-2">
              {promo.badge && <PremiumBadge text={promo.badge} />}
              {countdown && countdown.parts && (
                <div className="flex items-center gap-2 text-[11px] text-white/60">
                  <Clock className="h-3.5 w-3.5 text-primary" />
                  <span className="uppercase tracking-wider">Ends in</span>
                  <CountdownPills parts={countdown.parts} />
                </div>
              )}
              {countdown && !countdown.parts && (
                <div className="text-[11px] text-primary uppercase tracking-wider">{countdown.label}</div>
              )}
            </div>
          )}

          {/* Title + body */}
          <div className="space-y-2">
            <h2 className="text-2xl font-bold tracking-tight text-white leading-tight">
              {promo.title}
            </h2>
            {rest && (
              <p className="text-sm text-white/65 leading-relaxed whitespace-pre-wrap">
                {rest}
              </p>
            )}
          </div>

          {/* Feature chips */}
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {chips.map((c, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-primary border border-primary/25 bg-primary/10"
                >
                  <Sparkles className="h-3 w-3" />
                  {c}
                </span>
              ))}
            </div>
          )}

          {/* Trust signals */}
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-white/55 pt-1">
            <span className="inline-flex items-center gap-1"><Check className="h-3 w-3 text-primary" /> 10,000+ traders</span>
            <span className="inline-flex items-center gap-1"><Check className="h-3 w-3 text-primary" /> AI powered</span>
            <span className="inline-flex items-center gap-1"><Check className="h-3 w-3 text-primary" /> Cancel anytime</span>
          </div>

          {/* CTAs */}
          <div className="flex flex-col gap-2 pt-1">
            {promo.cta_label && (
              <Button
                onClick={handleCta}
                className="h-12 w-full rounded-xl font-semibold text-base bg-gradient-to-r from-primary to-primary/80 text-primary-foreground hover:brightness-110 transition-all border-0"
                style={{
                  boxShadow: '0 0 24px rgba(45,212,191,0.35), 0 8px 24px -6px rgba(45,212,191,0.5)',
                  animation: 'promo-cta-pulse 2.6s ease-in-out infinite',
                }}
              >
                {promo.cta_label}
              </Button>
            )}
            <Button
              variant="ghost"
              onClick={dismiss}
              className="h-9 w-full text-white/50 hover:text-white/80 hover:bg-white/5 text-sm"
            >
              Maybe later
            </Button>
          </div>
        </div>

        <style>{`
          @keyframes promo-cta-pulse {
            0%, 100% { box-shadow: 0 0 20px rgba(45,212,191,0.25), 0 8px 24px -6px rgba(45,212,191,0.45); }
            50% { box-shadow: 0 0 32px rgba(45,212,191,0.55), 0 8px 28px -4px rgba(45,212,191,0.65); }
          }
        `}</style>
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
          className="inline-flex items-baseline gap-0.5 px-1.5 py-0.5 rounded-md bg-white/5 border border-white/10 text-white font-mono text-[11px] tabular-nums"
        >
          {pad(p.v)}<span className="text-white/40 text-[9px]">{p.l}</span>
        </span>
      ))}
    </div>
  );
}

function PremiumBadge({ text }: { text: string }) {
  return (
    <div className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-primary via-primary/90 to-primary/70 text-primary-foreground text-[11px] font-bold tracking-wide uppercase shadow-[0_4px_16px_-2px_hsl(var(--primary)/0.6)] overflow-hidden">
      <Zap className="h-3 w-3 fill-current" />
      <span className="relative z-10">{text}</span>
      <span
        className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/40 to-transparent"
        style={{ animation: 'promo-shimmer 8s ease-in-out infinite' }}
      />
      <style>{`@keyframes promo-shimmer { 0%, 70% { transform: translateX(-100%); } 85%, 100% { transform: translateX(200%); } }`}</style>
    </div>
  );
}
