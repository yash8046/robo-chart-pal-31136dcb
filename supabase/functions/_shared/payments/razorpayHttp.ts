// Request plumbing shared by the razorpay-* functions the website calls.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { razorpayKeys, type RazorpayKeys } from "./razorpay.ts";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

type Admin = ReturnType<typeof createClient>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- request body, checked by each function
export type CustomerRequest = { user: { id: string }; admin: Admin; keys: RazorpayKeys; body: any };

/**
 * Serves a POST from a signed-in, unsuspended customer. Provider and database
 * errors are logged, never returned: they can contain account details.
 */
export function serveCustomer(name: string, handler: (ctx: CustomerRequest) => Promise<Response>) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
    try {
      const authHeader = req.headers.get("Authorization") ?? "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      if (!token) return json({ error: "Unauthorized" }, 401);
      const url = Deno.env.get("SUPABASE_URL")!;
      const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
      const { data, error } = await userClient.auth.getUser(token);
      if (error || !data?.user) return json({ error: "Unauthorized" }, 401);

      const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: banned } = await admin.rpc("is_user_banned", { _user_id: data.user.id });
      if (banned === true) return json({ error: "Account suspended", code: "account_banned" }, 403);

      const keys = await razorpayKeys();
      if (!keys) return json({ error: "Website payments are not available right now." }, 503);
      return await handler({ user: data.user, admin, keys, body: await req.json().catch(() => ({})) });
    } catch (err) {
      console.error(`${name} failed`, err instanceof Error ? err.message : String(err));
      return json({ error: "Something went wrong with the payment provider. Please try again.", retryable: true }, 502);
    }
  });
}
