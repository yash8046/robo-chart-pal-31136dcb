// Cookie / advertising consent notice for the public web surface.
// Renders below the fold content as a fixed bar, records the choice locally,
// and never blocks page content (AdSense reviewers must be able to read the
// page). Not mounted in the native apps — iOS uses the system ATT prompt.

import { useEffect, useState } from "react";

const KEY = "algoinsight_cookie_choice";

export type CookieChoice = "all" | "essential";

export function getCookieChoice(): CookieChoice | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "all" || v === "essential" ? v : null;
  } catch {
    return null;
  }
}

export default function CookieNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!getCookieChoice()) setVisible(true);
  }, []);

  const choose = (choice: CookieChoice) => {
    try {
      localStorage.setItem(KEY, choice);
    } catch {
      /* storage blocked — the banner simply reappears next visit */
    }
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border/60 bg-background/95 backdrop-blur"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 text-xs text-muted-foreground md:flex-row md:items-center md:justify-between">
        <p className="max-w-3xl">
          We use cookies to keep you signed in, to measure anonymous usage, and — with your consent — to show and
          measure advertising, including ads served by Google. You can decline non-essential cookies and still use
          the whole site. See our{" "}
          <a href="/privacy" className="text-primary underline">
            privacy policy
          </a>
          .
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => choose("essential")}
            className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-muted/50"
          >
            Essential only
          </button>
          <button
            type="button"
            onClick={() => choose("all")}
            className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90"
          >
            Accept all
          </button>
        </div>
      </div>
    </div>
  );
}
