// Resolves the active avatar preset id for a user.
//
// We prefer a localStorage override (`avatar_preset:<userId>`) because
// `supabase.auth.updateUser({ data: { avatar_preset } })` updates server-side
// user_metadata but the cached JWT/session in localStorage still holds the OLD
// metadata until the token actually refreshes. Without the override, every
// component reading `user.user_metadata.avatar_preset` shows the stale value
// after a page reload.
import type { User } from '@supabase/supabase-js';

const KEY = (uid: string) => `avatar_preset:${uid}`;

export function getCurrentAvatarPresetId(user: User | null | undefined): string {
  if (!user) return 'default';
  try {
    const override = localStorage.getItem(KEY(user.id));
    if (override) return override;
  } catch {}
  return (user.user_metadata as { avatar_preset?: string } | null)?.avatar_preset || 'default';
}

export function setCurrentAvatarPresetId(userId: string, presetId: string): void {
  try { localStorage.setItem(KEY(userId), presetId); } catch {}
}

export function clearCurrentAvatarPresetId(userId: string): void {
  try { localStorage.removeItem(KEY(userId)); } catch {}
}
