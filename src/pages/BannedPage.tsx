import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ShieldOff, Mail } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

type BanInfo = {
  reason?: string | null;
  banned_at?: string | null;
  expires_at?: string | null;
};

const STORAGE_KEY = 'algo_insight_ban_info';

export function setBanInfo(info: BanInfo) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(info)); } catch {}
}

function readBanInfo(): BanInfo | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export default function BannedPage() {
  const navigate = useNavigate();
  const [info, setInfo] = useState<BanInfo | null>(() => readBanInfo());

  // If they somehow land here while logged in, sign them out.
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) supabase.auth.signOut().catch(() => {});
    });
  }, []);

  const expiresAt = info?.expires_at ? new Date(info.expires_at) : null;
  const expiresStr = expiresAt && !isNaN(expiresAt.getTime())
    ? expiresAt.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : null;

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-md border-destructive/30 bg-card/60 p-6 backdrop-blur">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-destructive/15 text-destructive">
          <ShieldOff className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Account suspended</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your access to Algo Insight has been restricted by an administrator.
        </p>

        {info?.reason && (
          <div className="mt-4 rounded-md border border-destructive/20 bg-destructive/5 p-3">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Reason</div>
            <div className="mt-0.5 text-sm text-foreground">{info.reason}</div>
          </div>
        )}

        {expiresStr && (
          <div className="mt-3 text-xs text-muted-foreground">
            Suspension ends on <span className="font-medium text-foreground">{expiresStr}</span>.
          </div>
        )}

        <div className="mt-6 space-y-2">
          <Button asChild variant="outline" className="w-full">
            <a href="mailto:support@algoinsight.in">
              <Mail className="h-4 w-4" />
              <span className="ml-2">Contact support</span>
            </a>
          </Button>
          <Button
            variant="ghost"
            className="w-full"
            onClick={async () => {
              await supabase.auth.signOut().catch(() => {});
              try { sessionStorage.removeItem(STORAGE_KEY); } catch {}
              setInfo(null);
              navigate('/', { replace: true });
            }}
          >
            Back to sign in
          </Button>
        </div>
      </Card>
    </div>
  );
}
