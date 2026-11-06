/**
 * Canonical display name for the signed-in user.
 *
 * Priority (single source of truth, used everywhere in the app):
 *   1. The name the user saved themselves (`profiles.full_name`)
 *   2. The OAuth / provider account name (auth metadata)
 *   3. Email prefix
 *   4. "Trader"
 *
 * Once the user edits their name it must NEVER be replaced by the provider
 * name — not on login, restart, token refresh, session restore or profile
 * load. The saved value is cached per user so it is available on the very
 * first paint, before the profile row round-trip completes.
 */

import { useEffect, useSyncExternalStore } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { iosDisplayName, usesLocalIosPreferences } from '@/lib/iosPrivacy';

const cacheKey = (userId: string) => `algoinsight_profile_name:${userId}`;

let savedName: string | null = null;
let loadedForUser: string | null = null;
let loadInFlight: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => {
    try { l(); } catch { /* ignore */ }
  });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

function snapshot() {
  return savedName;
}

function readCache(userId: string): string | null {
  try {
    const v = localStorage.getItem(cacheKey(userId));
    return v && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

function writeCache(userId: string, value: string | null) {
  try {
    if (value && value.trim()) localStorage.setItem(cacheKey(userId), value.trim());
    else localStorage.removeItem(cacheKey(userId));
  } catch { /* ignore */ }
}

/** Name coming from the OAuth/provider account (Google, Apple, email signup). */
export function providerName(user: User | null | undefined): string {
  const meta = (user?.user_metadata ?? {}) as { full_name?: string; name?: string };
  return (meta.full_name || meta.name || '').toString().trim();
}

function emailPrefix(user: User | null | undefined): string {
  return (user?.email?.split('@')[0] || '').trim();
}

/** Resolve the canonical display name from the currently known saved value. */
export function resolveDisplayName(user: User | null | undefined): string {
  if (user && usesLocalIosPreferences()) return iosDisplayName(user.id, providerName(user));
  return (savedName || providerName(user) || emailPrefix(user) || 'Trader').trim();
}

/** First word of a display name — used for greetings and notification text. */
export function firstNameOf(name: string, fallback = 'there'): string {
  const first = (name || '').trim().split(/\s+/)[0];
  return first || fallback;
}

/** Record a name the user just saved. Takes priority from this moment on. */
export function setCanonicalName(userId: string | null | undefined, name: string | null) {
  const next = name && name.trim() ? name.trim() : null;
  if (userId) writeCache(userId, next);
  if (next !== savedName) {
    savedName = next;
    emit();
  }
}

export function clearCanonicalName() {
  savedName = null;
  loadedForUser = null;
  emit();
}

/**
 * Load the saved profile name for this user. Never overwrites a saved name
 * with the provider name; if the profile row has no name yet (legacy account)
 * the provider name is backfilled once so both stay consistent.
 */
export async function loadCanonicalName(user: User | null | undefined) {
  if (!user) {
    clearCanonicalName();
    return;
  }
  if (usesLocalIosPreferences()) {
    setCanonicalName(user.id, iosDisplayName(user.id, providerName(user)));
    loadedForUser = user.id;
    return;
  }
  if (loadedForUser === user.id || loadInFlight === user.id) return;
  loadInFlight = user.id;

  const cached = readCache(user.id);
  if (cached && cached !== savedName) {
    savedName = cached;
    emit();
  }

  try {
    const { data } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle();
    const row = (data as { full_name?: string | null } | null)?.full_name?.trim() || '';
    if (row) {
      setCanonicalName(user.id, row);
    } else if (cached) {
      // Migration: this device knows a manually chosen name that never made it
      // to the profile row. Preserve it instead of falling back to the provider.
      await supabase.from('profiles').update({ full_name: cached }).eq('id', user.id);
      setCanonicalName(user.id, cached);
    } else {
      const provider = providerName(user);
      if (provider) {
        await supabase.from('profiles').update({ full_name: provider }).eq('id', user.id);
        setCanonicalName(user.id, provider);
      } else {
        setCanonicalName(user.id, null);
      }
    }
    loadedForUser = user.id;
  } catch {
    /* keep whatever we have */
  } finally {
    loadInFlight = null;
  }
}

/** Canonical name + first name for any component that shows the user's name. */
export function useDisplayName(user: User | null | undefined) {
  useSyncExternalStore(subscribe, snapshot, snapshot);

  useEffect(() => {
    if (!user) {
      clearCanonicalName();
      return;
    }
    void loadCanonicalName(user);
  }, [user?.id]);

  const displayName = resolveDisplayName(user);
  return { displayName, firstName: firstNameOf(displayName, 'there') };
}
