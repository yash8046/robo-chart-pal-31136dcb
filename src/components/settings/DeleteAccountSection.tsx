// Account deletion (App Store / Play Store mandatory in-app deletion flow).
// A request starts a 30-day grace window. During that window the user can
// cancel here, and simply signing back in also revokes the request.

import { useCallback, useEffect, useState } from 'react';
import { Trash2, ShieldAlert, Clock, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { isAppleStore, openAppleManageSubscriptions } from '@/lib/appleBillingService';
import { IS_NATIVE } from '@/lib/isNative';

interface PendingRequest {
  id: string;
  requested_at: string;
  scheduled_purge_at: string;
  reason: string | null;
}

const REASONS = [
  'I no longer use the app',
  'I have privacy concerns',
  'Too many notifications',
  'I created a duplicate account',
  'Something else',
];

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function DeleteAccountSection() {
  const { user, signOut } = useAuth();
  const [pending, setPending] = useState<PendingRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>('');
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) { setPending(null); setLoading(false); return; }
    const { data } = await (supabase as any).rpc('my_account_deletion_request');
    const row = Array.isArray(data) ? data[0] : data;
    setPending(row?.id ? row : null);
    setLoading(false);
  }, [user]);

  useEffect(() => { load(); }, [load]);

  const submit = async () => {
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      toast.error('Type DELETE to confirm.');
      return;
    }
    setBusy(true);
    try {
      const { error } = await (supabase as any).rpc('request_account_deletion', {
        _reason: reason || null,
        _platform: IS_NATIVE ? 'app' : 'web',
      });
      if (error) throw error;
      setOpen(false);
      setConfirmText('');
      toast.success('Deletion scheduled. You have 30 days to change your mind.');
      await load();
      // Sign the user out so the account is left dormant during the window.
      setTimeout(() => { signOut(); }, 1200);
    } catch (e) {
      console.warn('[DeleteAccount] request failed', e);
      toast.error('Could not submit your request. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      const { error } = await (supabase as any).rpc('cancel_my_account_deletion');
      if (error) throw error;
      toast.success('Deletion request cancelled. Your account stays active.');
      await load();
    } catch {
      toast.error('Could not cancel the request. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!user || loading) return null;

  return (
    <section className="px-4 pt-6">
      <div className="flex items-center gap-2 mb-3">
        <ShieldAlert className="w-4 h-4 text-loss" />
        <h2 className="text-[11px] font-black uppercase tracking-wider text-foreground">Account & Data</h2>
      </div>

      {pending ? (
        <div className="rounded-2xl border border-loss/30 bg-loss/5 p-4">
          <div className="flex items-start gap-3">
            <div className="shrink-0 grid h-9 w-9 place-items-center rounded-xl bg-loss/15">
              <Clock className="h-4.5 w-4.5 text-loss" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-foreground">Deletion scheduled</p>
              <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                Requested on {formatDate(pending.requested_at)}. Your account and all associated data will be
                permanently deleted on <span className="font-bold text-foreground">{formatDate(pending.scheduled_purge_at)}</span>.
                Signing in again also cancels this request automatically.
              </p>
            </div>
          </div>
          <button
            disabled={busy}
            onClick={cancel}
            className="mt-3 w-full rounded-xl bg-primary py-2.5 text-xs font-bold text-primary-foreground active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? 'Cancelling…' : 'Keep my account'}
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] font-bold text-foreground">Delete account</p>
          <p className="mt-1 text-[10.5px] leading-snug text-muted-foreground">
            Permanently removes your profile, watchlists, simulated portfolio, trade history, credits and
            notification settings. Deletion happens 30 days after you request it, so you can change your mind.
          </p>
          <button
            onClick={() => setOpen(true)}
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-loss/40 bg-loss/10 py-2.5 text-xs font-bold text-loss active:scale-[0.98]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Request account deletion
          </button>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-[400] grid place-items-center bg-black/60 p-4" onClick={() => !busy && setOpen(false)}>
          <div
            className="max-h-[88dvh] w-full max-w-sm overflow-y-auto rounded-3xl border border-border/40 glass-card-strong p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-loss/15">
                  <Trash2 className="h-5 w-5 text-loss" />
                </div>
                <div>
                  <p className="text-sm font-extrabold text-foreground">Delete your account?</p>
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                    We keep your data for 30 days in case you change your mind, then delete it permanently.
                  </p>
                </div>
              </div>
              <button aria-label="Close" onClick={() => !busy && setOpen(false)} className="grid h-8 w-8 place-items-center rounded-lg bg-card/50">
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>

            <ul className="mt-3 space-y-1.5 text-[10.5px] leading-snug text-muted-foreground/90">
              <li className="flex gap-1.5"><span className="text-loss">•</span><span>Profile, watchlists, simulated positions, trade history and credits are erased.</span></li>
              <li className="flex gap-1.5"><span className="text-loss">•</span><span>Any active subscription must be cancelled separately in the {isAppleStore() ? 'App Store' : 'App Store or Play Store'} — deleting the account does not refund or cancel a store subscription.{isAppleStore() && (
                <> <button type="button" className="font-bold text-primary underline" onClick={() => { void openAppleManageSubscriptions(); }}>Manage subscription</button></>
              )}</span></li>
              {!IS_NATIVE && (
                <li className="flex gap-1.5"><span className="text-loss">•</span><span>A plan bought on this website is cancelled when the account is deleted. To stop payments sooner, cancel it on the Credits page first.</span></li>
              )}
              <li className="flex gap-1.5"><span className="text-loss">•</span><span>Signing in during the 30 days cancels the deletion.</span></li>
            </ul>

            <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Reason (optional)</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {REASONS.map((r) => (
                <button
                  key={r}
                  onClick={() => setReason(reason === r ? '' : r)}
                  className={`rounded-full px-2.5 py-1.5 text-[10.5px] font-semibold transition-colors ${
                    reason === r ? 'bg-primary/15 text-primary' : 'bg-card/50 text-muted-foreground'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>

            <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Type DELETE to confirm</p>
            <input aria-label="Type DELETE to confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              autoCapitalize="characters"
              className="mt-2 w-full rounded-xl border border-border/40 bg-card/50 px-3 py-2.5 text-sm font-bold tracking-widest text-foreground outline-none focus:border-loss/60"
            />

            <div className="mt-4 flex gap-2">
              <button
                disabled={busy}
                onClick={() => setOpen(false)}
                className="flex-1 rounded-xl border border-border/30 bg-card/40 py-2.5 text-xs font-bold text-foreground active:scale-[0.98] disabled:opacity-50"
              >
                Keep account
              </button>
              <button
                disabled={busy || confirmText.trim().toUpperCase() !== 'DELETE'}
                onClick={submit}
                className="flex-[2] rounded-xl bg-loss py-2.5 text-xs font-bold text-white active:scale-[0.98] disabled:opacity-40"
              >
                {busy ? 'Submitting…' : 'Delete my account'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
