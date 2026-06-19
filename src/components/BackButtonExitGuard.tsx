import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { LogOut } from 'lucide-react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

/**
 * Native Android back-button handling:
 * - If WebView has history to go back to, navigate back.
 * - Otherwise (at root), show a confirm dialog: "Exit Algo Insight?".
 * - Confirm → CapApp.exitApp().
 *
 * Web/iOS: no-op.
 */
export default function BackButtonExitGuard() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (Capacitor.getPlatform() !== 'android') return;

    let handle: { remove: () => void } | undefined;
    let mounted = true;

    (async () => {
      try {
        handle = await CapApp.addListener('backButton', ({ canGoBack }) => {
          // If an overlay/dialog is open, let it close itself (Radix listens to Escape, not backButton).
          // We dispatch a synthetic Escape so most popovers/sheets close first.
          const openOverlay = document.querySelector(
            '[data-state="open"][role="dialog"], [data-state="open"][role="alertdialog"], .glass-popup-open'
          );
          if (openOverlay) {
            try {
              document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            } catch {}
            return;
          }

          if (canGoBack && window.history.length > 1) {
            try { window.history.back(); } catch {}
            return;
          }

          if (mounted) setOpen(true);
        });
      } catch {
        /* ignore */
      }
    })();

    return () => {
      mounted = false;
      try { handle?.remove(); } catch {}
    };
  }, []);

  return (
    <ConfirmDialog
      open={open}
      onClose={() => setOpen(false)}
      onConfirm={async () => {
        try { await CapApp.exitApp(); } catch { setOpen(false); }
      }}
      title="Exit Algo Insight?"
      description="Are you sure you want to close the app?"
      confirmLabel="Exit"
      cancelLabel="Stay"
      tone="danger"
      icon={<LogOut className="w-7 h-7" />}
    />
  );
}
