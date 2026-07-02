import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { initPushNotifications } from '@/lib/pushNotifications';

const DISMISS_FOREVER_KEY = 'notif_prompt_dont_remind_v1';
const TOAST_LAST_SHOWN_KEY = 'notif_prompt_last_shown_v1';
const MIN_HOURS_BETWEEN = 12;

function isNativeCapable(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

function currentPermission(): NotificationPermission {
  try { return Notification.permission; } catch { return 'default'; }
}

export default function NotificationPermissionNudge() {
  const [showConfirm, setShowConfirm] = useState(false);

  useEffect(() => {
    if (!isNativeCapable()) return;
    if (localStorage.getItem(DISMISS_FOREVER_KEY) === '1') return;
    if (currentPermission() === 'granted') return;

    let cancelled = false;
    (async () => {
      // Only nudge signed-in users
      const { data } = await supabase.auth.getUser();
      if (cancelled || !data.user) return;

      const last = Number(localStorage.getItem(TOAST_LAST_SHOWN_KEY) || 0);
      if (Date.now() - last < MIN_HOURS_BETWEEN * 3600_000) return;

      // Small delay so it doesn't fight the boot splash
      setTimeout(() => {
        if (cancelled) return;
        localStorage.setItem(TOAST_LAST_SHOWN_KEY, String(Date.now()));
        toast('You may miss important notifications', {
          description: 'Turn on push to get SIP fills, price alerts and market updates.',
          duration: 8000,
          icon: <AlertTriangle className="h-4 w-4 text-warning" />,
          action: {
            label: 'Enable',
            onClick: async () => {
              const { data } = await supabase.auth.getUser();
              if (data.user) initPushNotifications(data.user.id).catch(() => {});
            },
          },
          cancel: {
            label: 'Not now',
            onClick: () => setShowConfirm(true),
          },
        });
      }, 1500);
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <AnimatePresence>
      {showConfirm && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9999] grid place-items-center bg-black/50 px-6"
          onClick={() => setShowConfirm(false)}
        >
          <motion.div
            initial={{ scale: 0.9, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.9, y: 20 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl glass-card-strong border border-border/60 p-5 shadow-2xl"
            style={{ backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)' }}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-warning" />
                <p className="text-[14px] font-bold text-foreground">Don't remind me again?</p>
              </div>
              <button onClick={() => setShowConfirm(false)} className="rounded-full p-1 hover:bg-muted">
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              We won't ask again on this device. You can still enable push anytime from Settings.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setShowConfirm(false)}
                className="flex-1 rounded-full border border-border/60 bg-muted/40 px-4 py-2 text-[12px] font-semibold text-foreground active:scale-95"
              >
                Keep reminding
              </button>
              <button
                onClick={() => {
                  localStorage.setItem(DISMISS_FOREVER_KEY, '1');
                  setShowConfirm(false);
                }}
                className="flex-1 rounded-full bg-primary px-4 py-2 text-[12px] font-semibold text-primary-foreground shadow-lg shadow-primary/25 active:scale-95"
              >
                Don't remind me
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
