import { X } from 'lucide-react';
import { PRESET_AVATARS } from '@/lib/gamificationEngine';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { useEffect, useState } from 'react';
import AchievementIcon from '@/components/AchievementIcon';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { toast } from 'sonner';
import { getCurrentAvatarPresetId, setCurrentAvatarPresetId } from '@/lib/currentAvatar';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';

interface Props {
  onClose: () => void;
}

export default function AvatarPicker({ onClose }: Props) {
  const { user } = useAuth();
  const { trackFeatureUse } = useGamificationContext();
  const currentId = getCurrentAvatarPresetId(user);
  const [selected, setSelected] = useState(currentId);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    document.body.classList.add('sheet-open');
    return () => { document.body.classList.remove('sheet-open'); };
  }, []);

  const handleSave = async () => {
    if (!user) { onClose(); return; }
    if (selected === currentId) { onClose(); return; }
    if (usesLocalIosPreferences()) {
      setCurrentAvatarPresetId(user.id, selected);
      toast.success('Avatar updated');
      onClose();
      return;
    }
    setSaving(true);

    // Run BOTH writes and surface failures — previously profiles errors were swallowed
    // and auth.updateUser errors were ignored, so a failed save looked successful.
    const [authRes, profileRes] = await Promise.all([
      supabase.auth.updateUser({ data: { avatar_preset: selected } }),
      supabase.from('profiles').update({ avatar_preset: selected }).eq('id', user.id),
    ]);

    const authErr = (authRes as any)?.error;
    const profErr = (profileRes as any)?.error;
    if (authErr || profErr) {
      console.error('Avatar save failed', { authErr, profErr });
      toast.error(`Couldn't save avatar: ${authErr?.message || profErr?.message || 'unknown error'}`);
      setSaving(false);
      return;
    }

    // Persist locally so EVERY consumer (TopBar, ProfileSidebar, DesktopSidebar,
    // Index, CryptoPage, ProfilePage) shows the new avatar immediately AND after
    // reload — even though the cached JWT in localStorage still holds the OLD
    // user_metadata until the access token actually refreshes.
    setCurrentAvatarPresetId(user.id, selected);

    // Best-effort: refresh the session so user_metadata catches up server-side.
    try { await supabase.auth.refreshSession(); } catch {}

    trackFeatureUse('avatar_changed').catch(() => {});
    toast.success('Avatar updated');
    setSaving(false);
    onClose();
    setTimeout(() => window.location.reload(), 50);
  };

  return (
    <div className="fixed inset-0 z-[250] flex items-end justify-center bg-background/60 backdrop-blur-sm animate-fade-in overflow-hidden" onClick={onClose}>
      <div className="flex max-h-[calc(100dvh-env(safe-area-inset-top,0px)-0.75rem)] w-full max-w-md flex-col overflow-hidden rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]" onClick={e => e.stopPropagation()} style={{
        background: 'linear-gradient(180deg, hsl(var(--card)) 0%, hsl(var(--background)) 100%)',
        border: '1px solid hsl(var(--border) / 0.5)',
      }}>

        <div className="mb-4 flex shrink-0 items-center justify-between">
          <p className="text-sm font-bold text-foreground">Choose Avatar</p>
          <button aria-label="Close" onClick={onClose} className="p-1 text-muted-foreground/40 hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mb-4 grid min-h-0 grid-cols-4 gap-3 overflow-y-auto p-1">
          {PRESET_AVATARS.map(avatar => {
            const isActive = selected === avatar.id;
            return (
              <button
                key={avatar.id}
                onClick={() => setSelected(avatar.id)}
                className={`flex flex-col items-center gap-1.5 p-2 rounded-xl transition-all active:scale-95 ${
                  isActive ? 'ring-2 ring-primary' : ''
                }`}
                style={{
                  background: isActive ? 'hsl(172 66% 50% / 0.08)' : 'hsl(var(--card) / 0.72)',
                  border: `1px solid ${isActive ? 'hsl(172 66% 50% / 0.3)' : 'hsl(var(--border) / 0.42)'}`,
                }}
              >
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary/30 to-primary/10 flex items-center justify-center">
                  <AchievementIcon name={avatar.icon} className="w-5 h-5 text-foreground" />
                </div>
                <span className="text-[10px] text-muted-foreground/60 font-medium">{avatar.label}</span>
              </button>
            );
          })}
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full shrink-0 rounded-xl py-2.5 text-xs font-bold transition-all active:scale-[0.98] disabled:opacity-50"
          style={{
            background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(var(--primary) / 0.8))',
            color: 'hsl(var(--primary-foreground))',
          }}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>
    </div>
  );
}
