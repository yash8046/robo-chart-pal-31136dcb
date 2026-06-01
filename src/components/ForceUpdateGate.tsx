import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { AppUpdate, AppUpdateAvailability, FlexibleUpdateInstallStatus } from '@capawesome/capacitor-app-update';
import { useFeatureFlag } from '@/lib/featureFlags';
import { Button } from '@/components/ui/button';
import { Sparkles, ShieldCheck, Zap, Download } from 'lucide-react';

/**
 * Force Update System (Google Play In-App Updates).
 *
 * Reads two remote feature flags:
 *  • `min_app_version`     → versionCode below this triggers an IMMEDIATE (blocking) update
 *  • `latest_app_version`  → versionCode below this triggers a FLEXIBLE (dismissable) prompt
 *  • `app_update_release_notes` (optional, string) → shown on the update screen
 *
 * Only runs on native Android. Web + iOS are no-ops.
 */
export default function ForceUpdateGate() {
  const minFlag = useFeatureFlag('min_app_version');
  const latestFlag = useFeatureFlag('latest_app_version');
  const notesFlag = useFeatureFlag('app_update_release_notes');

  const [state, setState] = useState<{
    mode: 'immediate' | 'flexible' | null;
    currentVersion: number;
    availableVersion: number;
  }>({ mode: null, currentVersion: 0, availableVersion: 0 });

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;

    let cancelled = false;

    (async () => {
      try {
        const info = await AppUpdate.getAppUpdateInfo();
        if (cancelled) return;

        const current = Number(info.currentVersionCode || 0);
        const available = Number(info.availableVersionCode || current);

        const minRequired = Number(minFlag?.value ?? 0) || 0;
        const latestRequired = Number(latestFlag?.value ?? 0) || 0;

        // 1) Remote-config gated IMMEDIATE update (below min supported version).
        if (minRequired > 0 && current < minRequired) {
          setState({ mode: 'immediate', currentVersion: current, availableVersion: Math.max(available, minRequired) });
          return;
        }

        // 2) Play Store has a newer build available.
        if (info.updateAvailability === AppUpdateAvailability.UPDATE_AVAILABLE) {
          const needsImmediate = latestRequired > 0 && current < latestRequired && minRequired > 0 && current < minRequired;
          setState({
            mode: needsImmediate ? 'immediate' : 'flexible',
            currentVersion: current,
            availableVersion: available,
          });
          return;
        }

        // 3) Remote-config flexible nudge (below latest target version, not yet seen by Play).
        if (latestRequired > 0 && current < latestRequired) {
          setState({ mode: 'flexible', currentVersion: current, availableVersion: latestRequired });
        }
      } catch (e) {
        // Silent — never block the app if the update API is unavailable.
        console.warn('[ForceUpdateGate] getAppUpdateInfo failed', e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [minFlag?.value, latestFlag?.value]);

  if (state.mode === null) return null;

  const isImmediate = state.mode === 'immediate';
  const releaseNotes = typeof notesFlag?.value === 'string' ? notesFlag.value : '';

  const handleUpdate = async () => {
    try {
      if (isImmediate) {
        await AppUpdate.performImmediateUpdate();
      } else {
        await AppUpdate.startFlexibleUpdate();
        // When the user finishes downloading, complete the install.
        AppUpdate.addListener('onFlexibleUpdateStateChange', async (st) => {
          if (st.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) {
            try { await AppUpdate.completeFlexibleUpdate(); } catch {}
          }
        });
        // Dismiss the prompt — flexible update keeps downloading in the background.
        setState((s) => ({ ...s, mode: null }));
      }
    } catch (e) {
      console.warn('[ForceUpdateGate] update launch failed', e);
    }
  };

  const handleLater = () => {
    if (isImmediate) return; // cannot dismiss
    setState((s) => ({ ...s, mode: null }));
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-background/85 backdrop-blur-xl px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-6 animate-in fade-in">
      <div className="w-full max-w-md rounded-3xl border border-border/60 bg-card/95 shadow-2xl overflow-hidden">
        <div className="relative bg-gradient-to-br from-primary/20 via-primary/5 to-transparent px-6 pt-8 pb-6 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/30">
            <Sparkles className="h-8 w-8 text-primary" />
          </div>
          <h2 className="text-xl font-semibold tracking-tight">
            {isImmediate ? 'Update required' : 'A new version is available'}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {isImmediate
              ? 'Your version is no longer supported. Please update to keep using Algo Insight securely.'
              : 'Get the latest features, faster charts and important fixes.'}
          </p>
        </div>

        <div className="px-6 py-5 space-y-3 text-sm">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 text-primary shrink-0" />
            <span className="text-muted-foreground">Latest security and compliance patches</span>
          </div>
          <div className="flex items-start gap-3">
            <Zap className="mt-0.5 h-4 w-4 text-primary shrink-0" />
            <span className="text-muted-foreground">Performance improvements and bug fixes</span>
          </div>
          {releaseNotes && (
            <div className="mt-3 rounded-xl bg-muted/40 border border-border/40 px-3 py-2 text-xs text-muted-foreground whitespace-pre-line">
              {releaseNotes}
            </div>
          )}

          {state.currentVersion > 0 && state.availableVersion > 0 && (
            <p className="pt-1 text-[11px] text-muted-foreground/70 text-center">
              Installed v{state.currentVersion} → New v{state.availableVersion}
            </p>
          )}
        </div>

        <div className="px-6 pb-6 space-y-2">
          <Button onClick={handleUpdate} className="w-full h-12 rounded-xl text-base font-medium" size="lg">
            <Download className="mr-2 h-4 w-4" />
            {isImmediate ? 'Update now' : 'Update'}
          </Button>
          {!isImmediate && (
            <Button onClick={handleLater} variant="ghost" className="w-full h-10 rounded-xl text-sm">
              Maybe later
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
