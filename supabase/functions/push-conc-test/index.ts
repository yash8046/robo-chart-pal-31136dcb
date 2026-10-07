// TEMPORARY test harness — deleted after the concurrency test.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
Deno.serve(async (req) => {
  if (req.headers.get("x-test-token") !== "3848c5d7496364f063c1660438200a47") return new Response("no", { status: 401 });
  const { key } = await req.json();
  const body = { all_users: true, category: "crypto_movers", title: "t", body: "b", test_mode: true, test_page_size: 100, test_fail_page: 2, test_transient_every: 8, data: { dedupe_key: key } };
  const call = async () => { const { data, error } = await admin.functions.invoke("send-push", { body }); if (error) { let t = String(error); try { t = await error.context.text(); } catch {} return { error: t }; } return data; };
  const pick = (d: any) => Object.fromEntries(["status","skipped","error","eligible_users","devices","sent","failed","skipped_already_sent","retried_devices","retryable_failed","pages","attempts"].map((k) => [k, d?.[k]]));
  const out: any = {};
  out.run1 = pick(await call());
  out.run2_3_parallel = (await Promise.all([call(), call()])).map(pick);
  out.run4 = pick(await call());
  out.run5 = pick(await call());
  out.run6_x3_parallel = (await Promise.all([call(), call(), call()])).map(pick);
  return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json" } });
});
