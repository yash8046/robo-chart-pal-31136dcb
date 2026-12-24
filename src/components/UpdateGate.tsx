// Zero-trust Update Gate
//
// Renders one of three UIs depending on store state:
//   - mandatory  → full-screen blocking modal; no skip / no back / no close.
//                  Captures Android hardware back via Capacitor.
//   - recommended → persistent dismissible banner (returns next launch).
//   - optional   → dismissible banner (suppressed per release revision).
//
// Backend is still the source of truth — even if the user defeats the UI,
// `fetchInterceptor.ts` upgrades to mandatory on the first 426.
import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { getReleaseDismissKey, useUpdateStore } from '@/stores/updateStore';
import { APP_VERSION, BUILD_NUMBER, PLATFORM } from '@/lib/appVersion';
import { trackUpdateEvent } from '@/lib/updateAnalytics';
import { useUpdateCheck } from '@/hooks/useUpdateCheck';
import { AlertTriangle, ArrowUpCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { STORE_LINKS } from '@/lib/storeLinks';
import { isTourActive, subscribeTourActive } from '@/lib/tourState';

const DEFAULT_STORE_URLS: Record<string, string> = {
  android: 'https://play.google.com/store/apps/details?id=com.algo.insight',
  ios: STORE_LINKS.apple,
  web: 'https://www.algoinsight.in',
};

// Some legacy release rows in the DB still carry the old/wrong package id
// (`in.algoinsight.app`) which Play Store resolves to "item not found". Rewrite
// to the real package on the fly so a stale row can't break the update CTA.
function normalizeStoreUrl(url: string | undefined): string | undefined {
  if (!url) return url;
  return url.replace('id=in.algoinsight.app', 'id=com.algo.insight');
}

async function openStoreUrl(url: string | undefined) {
  const target = normalizeStoreUrl(url) || DEFAULT_STORE_URLS[PLATFORM] || DEFAULT_STORE_URLS.web;
  // On native Android, prefer the Google Play in-app immediate update flow so
  // the user actually installs the new build instead of just landing on the
  // store page. Falls back to opening the store URL if the API is unavailable.
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      const mod: any = await import('@capawesome/capacitor-app-update');
      const AppUpdate = mod.AppUpdate;
      if (AppUpdate) {
        const info = await AppUpdate.getAppUpdateInfo();
        if (info?.updateAvailability === 2 /* UPDATE_AVAILABLE */) {
          try { await AppUpdate.performImmediateUpdate(); return; }
          catch { /* fall through to store URL */ }
        }
      }
    } catch { /* plugin missing — fall through */ }
  }
  try {
    if (Capacitor.isNativePlatform()) window.open(target, '_system');
    else window.location.href = target;
  } catch {
    window.location.href = target;
  }
}


export default function UpdateGate() {
  useUpdateCheck();
  // Update prompts must never cover the first-run guided tutorial.
  const [tourOn, setTourOn] = useState(() => isTourActive());
  useEffect(() => subscribeTourActive(setTourOn), []);
  const { severity, release, serverBlocked, dismiss, dismissedReleaseKeys } = useUpdateStore();

  // Block Android back button while mandatory is on screen.
  useEffect(() => {
    if (severity !== 'mandatory' && !serverBlocked) return;
    if (!Capacitor.isNativePlatform()) return;
    let listener: any;
    (async () => {
      try {
        listener = await CapApp.addListener('backButton', () => {
          /* swallow — do not allow back navigation */
        });
      } catch { /* ignore */ }
    })();
    return () => { try { listener?.remove(); } catch { /* ignore */ } };
  }, [severity, serverBlocked]);

  // Update prompts are for the native apps only (Android / iOS). The web
  // version is always served fresh from the CDN — there is nothing to "update".
  // NOTE: this guard must come AFTER all hook calls to keep hook order stable.
  if (PLATFORM === 'web') return null;
  if (tourOn) return null;

  // Defensive: if the running build is already at/ahead of the latest release,
  // never show any update UI — even if a stale `serverBlocked` flag or a
  // cached `mandatory` severity slipped through from a previous run.
  if (release && BUILD_NUMBER >= (release.build_number ?? 0)) return null;

  const isMandatory = serverBlocked || severity === 'mandatory';
  const latestBuild = release?.build_number ?? 0;
  const minBuild = release?.minimum_supported_build ?? 0;
  const notes = release?.release_notes || '';
  const storeUrl = release?.store_url;


  if (isMandatory) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        data-native-ad-blocker
        className="fixed inset-0 z-[2147483646] flex items-center justify-center bg-background/95 backdrop-blur-xl px-4"
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl">
          <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-destructive/15 text-destructive">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="text-center text-lg font-semibold text-foreground">Update required</h1>
          <p className="mt-2 text-center text-sm text-muted-foreground">
            This version of Algo Insight is no longer supported. Please install the latest version to continue.
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-muted/40 p-3 text-center text-[11px]">
            <div>
              <div className="font-semibold text-foreground">{APP_VERSION}</div>
              <div className="text-muted-foreground">Your version</div>
            </div>
            <div>
              <div className="font-semibold text-foreground">{BUILD_NUMBER}</div>
              <div className="text-muted-foreground">Your build</div>
            </div>
            <div>
              <div className="font-semibold text-primary">{Math.max(latestBuild, minBuild) || '—'}</div>
              <div className="text-muted-foreground">Required</div>
            </div>
          </div>

          {notes ? (
            <div className="mt-4 max-h-40 overflow-y-auto rounded-xl border border-border/60 bg-background/60 p-3 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap">
              {notes}
            </div>
          ) : null}

          <Button
            className="mt-5 w-full"
            size="lg"
            onClick={() => {
              trackUpdateEvent('update_started', { latest_build: latestBuild, update_type: 'mandatory' });
              openStoreUrl(storeUrl);
            }}
          >
            <ArrowUpCircle className="mr-2 h-4 w-4" />
            Update now
          </Button>

          <p className="mt-3 text-center text-[11px] text-muted-foreground">
            Updates are validated server-side. Skipping is not available.
          </p>
        </div>
      </div>
    );
  }

  if (severity === 'recommended' || (severity === 'optional' && release && !dismissedReleaseKeys.has(getReleaseDismissKey(release)))) {
    const isRec = severity === 'recommended';
    return (
      <div
        className="fixed inset-x-0 z-[200] mx-auto w-full max-w-md px-3"
        style={{
          bottom: 'calc(env(safe-area-inset-bottom) + 70px)', // sit above mobile bottom nav
        }}
      >
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-card/95 px-3 py-2 shadow-lg backdrop-blur">
          <ArrowUpCircle className={isRec ? 'h-5 w-5 text-warning' : 'h-5 w-5 text-primary'} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-medium text-foreground">
              {isRec ? 'Update recommended' : 'New version available'}
            </div>
            <div className="truncate text-[11px] text-muted-foreground">
              v{release?.version} · build {release?.build_number}
            </div>
          </div>
          <Button
            size="sm"
            variant={isRec ? 'default' : 'outline'}
            className="h-8 px-3 text-[12px]"
            onClick={() => {
              trackUpdateEvent('update_started', { latest_build: release?.build_number, update_type: release?.update_type });
              openStoreUrl(release?.store_url);
            }}
          >
            Update
          </Button>
          {!isRec && release && (
            <button
              aria-label="Dismiss"
              className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:text-foreground"
              onClick={() => {
                dismiss(release);
                trackUpdateEvent('update_prompt_dismissed', { latest_build: release.build_number, update_type: 'optional' });
              }}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return null;
}
