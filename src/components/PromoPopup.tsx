import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { useTradingStore } from '@/stores/tradingStore';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { X } from 'lucide-react';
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
}

const DISMISS_KEY = 'promo:dismissed';

function loadDismissed(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}'); } catch { return {}; }
}
function saveDismissed(map: Record<string, number>) {
  try { localStorage.setItem(DISMISS_KEY, JSON.stringify(map)); } catch {}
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
      const match = (data as Promo[]).find((p: any) => {
        if (p.enabled === false) return false;
        if (p.starts_at && new Date(p.starts_at).getTime() > now) return false;
        if (p.ends_at && new Date(p.ends_at).getTime() < now) return false;
        if (p.target_plan !== 'all' && p.target_plan !== userPlan) return false;
        if (p.target_region !== 'all' && p.target_region !== region) return false;
        const last = dismissed[p.id] || 0;
        return last < oneDayAgo;
      });
      if (match) {
        setPromo(match);
        setOpen(true);
      }
    };
    // Defer one tick so dashboards mount first.
    const t = setTimeout(run, 1200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [user?.id, plan, region]);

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
        className="p-0 overflow-hidden border-border bg-card max-w-[92vw] sm:max-w-md rounded-2xl"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <button
          onClick={dismiss}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 rounded-full bg-background/70 backdrop-blur p-1.5 text-foreground hover:bg-background"
        >
          <X className="h-4 w-4" />
        </button>

        {promo.image_url && (
          <div className="relative w-full bg-muted flex items-center justify-center">
            <img src={promo.image_url} alt="" className="w-full h-auto max-h-[60vh] object-contain" />

            {promo.badge && (
              <Badge className="absolute left-3 top-3 bg-primary text-primary-foreground">
                {promo.badge}
              </Badge>
            )}
          </div>
        )}

        <div className="p-5 space-y-3">
          {!promo.image_url && promo.badge && (
            <Badge className="bg-primary text-primary-foreground">{promo.badge}</Badge>
          )}
          <h2 className="text-lg font-semibold text-foreground">{promo.title}</h2>
          <p className="text-sm text-muted-foreground whitespace-pre-wrap">{promo.body}</p>

          <div className="flex gap-2 pt-2">
            {promo.cta_label && (
              <Button onClick={handleCta} className="flex-1">{promo.cta_label}</Button>
            )}
            <Button variant="ghost" onClick={dismiss} className={promo.cta_label ? '' : 'flex-1'}>
              Maybe later
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
