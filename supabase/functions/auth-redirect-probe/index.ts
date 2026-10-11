// TEMPORARY diagnostic: reports which redirect URLs the auth server accepts.
// Server-only (cronGuard). Generates links without sending any email.
import { createClient } from "npm:@supabase/supabase-js@2";
import { isTrustedJobCaller } from "../_shared/auth/cronGuard.ts";

Deno.serve(async (req) => {
  if (!(await isTrustedJobCaller(req))) return new Response("Unauthorized", { status: 401 });
  const { email, urls } = await req.json();
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const out: Record<string, string | null> = {};
  for (const u of (urls as string[]).slice(0, 10)) {
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: u } });
    out[u] = error ? `error: ${error.message}` : (data.properties?.redirect_to ?? null);
  }
  return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json" } });
});
