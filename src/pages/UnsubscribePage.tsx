import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

type State = "loading" | "valid" | "already" | "invalid" | "submitting" | "success" | "error";

export default function UnsubscribePage() {
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState<string>("");
  const params = new URLSearchParams(window.location.hash.split("?")[1] || window.location.search);
  const token = params.get("token");

  useEffect(() => {
    document.title = "Unsubscribe — Algo Insight";
    if (!token) {
      setState("invalid");
      setError("Missing unsubscribe token.");
      return;
    }
    (async () => {
      try {
        const res = await fetch(
          `${SUPABASE_URL}/functions/v1/handle-email-unsubscribe?token=${encodeURIComponent(token)}`,
          { headers: { apikey: SUPABASE_ANON_KEY } },
        );
        const json = await res.json();
        if (json.valid) setState("valid");
        else if (json.reason === "already_unsubscribed") setState("already");
        else { setState("invalid"); setError(json.error || "Invalid token"); }
      } catch (e) {
        setState("invalid");
        setError((e as Error).message);
      }
    })();
  }, [token]);

  const confirm = async () => {
    if (!token) return;
    setState("submitting");
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/handle-email-unsubscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
        body: JSON.stringify({ token }),
      });
      const json = await res.json();
      if (json.success) setState("success");
      else if (json.reason === "already_unsubscribed") setState("already");
      else { setState("error"); setError(json.error || "Could not unsubscribe"); }
    } catch (e) {
      setState("error");
      setError((e as Error).message);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Email preferences</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {state === "loading" && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Checking your unsubscribe link…
            </div>
          )}
          {state === "valid" && (
            <>
              <p className="text-sm text-muted-foreground">
                Are you sure you want to unsubscribe from Algo Insight emails? You won't receive
                SIP confirmations, execution receipts, or other transactional updates.
              </p>
              <Button onClick={confirm} className="w-full">Confirm unsubscribe</Button>
            </>
          )}
          {state === "submitting" && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Processing…
            </div>
          )}
          {state === "success" && (
            <div className="flex items-start gap-2 text-sm">
              <CheckCircle2 className="h-5 w-5 text-primary mt-0.5" />
              <span>You've been unsubscribed. You can still use the app normally.</span>
            </div>
          )}
          {state === "already" && (
            <div className="flex items-start gap-2 text-sm">
              <CheckCircle2 className="h-5 w-5 text-primary mt-0.5" />
              <span>You're already unsubscribed.</span>
            </div>
          )}
          {(state === "invalid" || state === "error") && (
            <div className="flex items-start gap-2 text-sm">
              <AlertCircle className="h-5 w-5 text-destructive mt-0.5" />
              <span>{error || "This unsubscribe link is no longer valid."}</span>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
