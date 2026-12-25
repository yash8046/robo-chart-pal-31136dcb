import { useEffect, useMemo, useState } from 'react';
import { UserIcon, Sun, Moon, Smartphone, Check } from 'lucide-react';
import { useTheme } from 'next-themes';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { useAuth } from '@/contexts/AuthContext';
import { setCanonicalName, resolveDisplayName } from '@/lib/displayName';
import { detectUserTimezone, COMMON_TIMEZONES, allTimezones } from '@/lib/marketHours';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';

const COUNTRIES = [
  'India', 'United States', 'United Kingdom', 'Canada', 'Australia',
  'Singapore', 'United Arab Emirates', 'Germany', 'France', 'Japan',
  'Hong Kong', 'New Zealand', 'Other',
];

const GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'prefer_not_to_say', label: 'Prefer Not To Say' },
  { value: 'other', label: 'Other' },
];

type ProfileRow = {
  full_name: string | null;
  age: number | null;
  gender: string | null;
  contact_number: string | null;
  country: string | null;
  notification_timezone: string | null;
  theme_preference: string | null;
};

type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];

const EMPTY: ProfileRow = {
  full_name: '', age: null, gender: '', contact_number: '', country: 'India',
  notification_timezone: detectUserTimezone(), theme_preference: 'system',
};

function isEqual(a: ProfileRow, b: ProfileRow) {
  const strKeys = ['full_name','gender','contact_number','country','notification_timezone'] as const;
  if (!strKeys.every(k => (a[k] || '') === (b[k] || ''))) return false;
  return (a.age ?? null) === (b.age ?? null);
}

export default function ProfileSettingsSection({
  showProfile = true,
  showAppearance = true,
}: { showProfile?: boolean; showAppearance?: boolean } = {}) {
  const { user } = useAuth();
  const { theme: currentTheme, setTheme } = useTheme();
  const tzList = useMemo(() => allTimezones(), []);
  const [saved, setSaved] = useState<ProfileRow>(EMPTY);
  const [row, setRow] = useState<ProfileRow>(EMPTY);
  const [saving, setSaving] = useState(false);
  // Empty fields are not "no data": saving them would wipe the profile.
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user) return;
    if (usesLocalIosPreferences()) return;
    let left = false;
    setStatus('loading');
    (async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('full_name,age,gender,contact_number,country,notification_timezone,theme_preference')
        .eq('id', user.id).maybeSingle();
      if (left) return;
      setStatus(error ? 'failed' : 'ready');
      if (data) {
        // Name shown across the app comes from the auth profile; if the DB row
        // was never filled (or is stale) fall back to it so Settings never
        // displays an older name than the rest of the app.
        if ((data as any).full_name) {
          setCanonicalName(user.id, (data as any).full_name);
        } else {
          const fallbackName = resolveDisplayName(user);
          if (fallbackName) (data as any).full_name = fallbackName;
        }
        const pref = (data as any).theme_preference;
        const valid = pref === 'system' || pref === 'dark' || pref === 'light';
        // The device choice is authoritative. Previously we pushed a stale DB
        // value into next-themes on mount, which flipped a "system (dark)"
        // device to light the moment Settings opened. Now we only adopt the DB
        // value when this device has never picked a theme; otherwise the local
        // choice is written back to the DB.
        let local: string | null = null;
        try { local = localStorage.getItem('algoinsight-theme'); } catch { /* ignore */ }
        const effective = local || (valid ? pref : 'system');
        const merged = { ...EMPTY, ...data, theme_preference: effective };
        setSaved(merged);
        setRow(merged);
        if (!local && valid && pref !== currentTheme) {
          setTheme(pref);
        } else if (local && local !== pref && user) {
          await supabase.from('profiles').update({ theme_preference: local }).eq('id', user.id);
        }
      }
    })();
    return () => { left = true; };
    // Keyed on the id: a renewed token must not load the form again over what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, attempt]);

  const dirty = !isEqual(row, saved);

  const handleSave = async () => {
    if (usesLocalIosPreferences()) return;
    if (!user || !dirty) return;
    setSaving(true);
    const payload: ProfileUpdate = {
      full_name: row.full_name?.trim() || null,
      age: row.age ?? null,
      gender: row.gender || null,
      contact_number: row.contact_number?.trim() || null,
      country: row.country || null,
      notification_timezone: row.notification_timezone || null,
    };
    const { error } = await supabase.from('profiles').update(payload).eq('id', user.id);
    if (error) {
      setSaving(false);
      toast.error('Could not save changes');
      return;
    }
    // Keep the auth profile in sync — the header, sidebar and greetings read the
    // name from there, so writing only the table left the two out of sync.
    setCanonicalName(user.id, payload.full_name || null);
    try {
      await supabase.auth.updateUser({ data: { full_name: payload.full_name || '' } });
      await supabase.auth.refreshSession();
    } catch { /* non-fatal */ }
    setSaving(false);
    setSaved({ ...row, ...payload });
    setRow(r => ({ ...r, ...payload }));
    toast.success('Profile updated');
  };

  const handleDiscard = () => setRow(saved);

  // Theme is an instant preference — kept separate from the Save flow.
  const setThemePref = async (t: 'system' | 'dark' | 'light') => {
    setTheme(t);
    if (usesLocalIosPreferences()) return;
    if (!user) return;
    await supabase.from('profiles').update({ theme_preference: t }).eq('id', user.id);
    setSaved(s => ({ ...s, theme_preference: t }));
    setRow(r => ({ ...r, theme_preference: t }));
  };

  return (
    <>
      {showProfile && !usesLocalIosPreferences() && (
      <section className="px-4 pt-6">
        <div className="flex items-center gap-2 mb-3">
          <UserIcon className="w-4 h-4 text-primary" />
          <h2 className="text-[11px] font-black uppercase tracking-wider text-foreground">Profile</h2>
        </div>
        {status === 'loading' ? (
          <div className="rounded-2xl p-4 space-y-3 bg-card border border-border" aria-busy="true" aria-label="Loading your profile">
            {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}
          </div>
        ) : status === 'failed' ? (
          <div className="rounded-2xl p-4 bg-card border border-border flex items-center justify-between gap-3">
            <p role="alert" className="text-xs text-muted-foreground">Your profile could not be loaded.</p>
            <button type="button" onClick={() => setAttempt(n => n + 1)} className="min-h-10 rounded-xl border border-border px-4 text-xs font-bold text-foreground active:scale-[0.98]">Try again</button>
          </div>
        ) : (
        <div className="rounded-2xl p-4 space-y-3 bg-card border border-border">

          <Field label="Full name">
            <input className="ps-input" value={row.full_name || ''} maxLength={80}
              onChange={(e) => setRow(r => ({ ...r, full_name: e.target.value }))} />
          </Field>
          <Field label="Age">
            <input className="ps-input" type="number" inputMode="numeric" min={1} max={120}
              value={row.age ?? ''}
              onChange={(e) => {
                const v = e.target.value.replace(/[^\d]/g, '').slice(0, 3);
                const n = v === '' ? null : Math.min(120, Math.max(1, parseInt(v, 10)));
                setRow(r => ({ ...r, age: n }));
              }} />
          </Field>
          <Field label="Gender">
            <select className="ps-input" value={row.gender || ''}
              onChange={(e) => setRow(r => ({ ...r, gender: e.target.value }))}>
              <option value="">—</option>
              {GENDERS.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
          </Field>
          <Field label="Contact number">
            <input className="ps-input" type="tel" inputMode="tel" value={row.contact_number || ''}
              onChange={(e) => setRow(r => ({ ...r, contact_number: e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 20) }))} />
          </Field>
          <Field label="Country">
            <select className="ps-input" value={row.country || 'India'}
              onChange={(e) => setRow(r => ({ ...r, country: e.target.value }))}>
              {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Timezone">
            <select className="ps-input font-mono text-[12px]" value={row.notification_timezone || detectUserTimezone()}
              onChange={(e) => setRow(r => ({ ...r, notification_timezone: e.target.value }))}>
              <optgroup label="Common">{COMMON_TIMEZONES.map(tz => <option key={tz} value={tz}>{tz}</option>)}</optgroup>
              {tzList.length > COMMON_TIMEZONES.length && (
                <optgroup label="All">
                  {tzList.filter(tz => !COMMON_TIMEZONES.includes(tz)).map(tz => <option key={tz} value={tz}>{tz}</option>)}
                </optgroup>
              )}
            </select>
          </Field>

          {dirty && (
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={handleDiscard}
                disabled={saving}
                className="flex-1 py-2.5 rounded-xl bg-card/60 border border-border/40 text-xs font-bold text-foreground active:scale-[0.98] disabled:opacity-40"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="flex-[2] py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold active:scale-[0.98] disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          )}
        </div>
        )}
      </section>
      )}

      {showAppearance && (
      <section className="px-4 pt-6">
        <div className="flex items-center gap-2 mb-3">
          <Sun className="w-4 h-4 text-primary" />
          <h2 className="text-[11px] font-black uppercase tracking-wider text-foreground">Appearance</h2>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { v: 'system' as const, icon: Smartphone, label: 'System' },
            { v: 'dark'   as const, icon: Moon, label: 'Dark' },
            { v: 'light'  as const, icon: Sun, label: 'Light' },
          ].map(opt => {
            const active = (currentTheme || saved.theme_preference) === opt.v;
            return (
              <button key={opt.v} onClick={() => setThemePref(opt.v)}
                className={`p-3 rounded-2xl border-2 flex flex-col items-center gap-1.5 active:scale-[0.98] transition-all ${
                  active ? 'border-primary bg-primary/10' : 'border-border/30 bg-card/40'
                }`}>
                <opt.icon className="w-5 h-5 text-foreground" />
                <span className="text-[11px] font-bold text-foreground">{opt.label}</span>
                {active && <Check className="w-3 h-3 text-primary" strokeWidth={3} />}
              </button>
            );
          })}
        </div>
      </section>
      )}

      <style>{`
        .ps-input {
          width: 100%; height: 40px; padding: 0 12px; border-radius: 10px;
          background: hsl(var(--muted) / 0.5); border: 1px solid hsl(var(--border));
          color: hsl(var(--foreground)); font-size: 12.5px; font-weight: 500; outline: none;
        }
        .ps-input:focus { border-color: hsl(var(--primary) / 0.55); }
        select.ps-input option { background: hsl(var(--card)); color: hsl(var(--foreground)); }
      `}</style>
    </>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="flex items-center justify-between mb-1">
        <span className="text-[10.5px] font-bold uppercase tracking-wider text-foreground/75">{label}</span>
        {hint && <span className="text-[10px] text-muted-foreground/50">{hint}</span>}
      </span>
      {children}
    </label>
  );
}
