// TEMPORARY audit harness — deleted after the audit. Never sends real pushes.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
Deno.serve(async (req) => {
  if (req.headers.get("x-test-token") !== "bf0348f7c150abc8a7be928554773d23") return new Response("no", { status: 401 });
  const p = await req.json();
  const call = async (body: any) => { const t0 = Date.now(); const { data, error } = await admin.functions.invoke("send-push", { body }); let e: any = null; if (error) { e = String(error?.message ?? error); try { e += " | status " + error.context?.status; } catch {} try { e += " | " + (await error.context?.text?.()); } catch {} } return { ms: Date.now() - t0, data, error: e }; };
  if (p.mode === "sequential_noop") {
    const out = [];
    for (let i = 0; i < p.n; i++) {
      const r = await call({ user_ids: [], title: "t", body: "b" });
      out.push({ i, ms: r.ms, ok: !r.error, err: r.error?.slice(0, 300), skipped: r.data?.skipped });
    }
    return Response.json(out);
  }
  if (p.mode === "sequential_fetch_noop") {
    const out = [];
    for (let i = 0; i < p.n; i++) {
      const t0 = Date.now();
      try {
        const r = await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/send-push", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") }, body: JSON.stringify({ user_ids: [], title: "t", body: "b" }) });
        out.push({ i, ms: Date.now() - t0, ok: r.ok, status: r.status, body: (await r.text()).slice(0, 120) });
      } catch (e) { out.push({ i, ms: Date.now() - t0, ok: false, err: String(e).slice(0, 300) }); }
    }
    return Response.json(out);
  }
  if (p.mode === "batch_noop") {
    // 3 batch calls x 50 items = 150 personal sends, all with empty user lists (no send).
    const out = [];
    for (let i = 0; i < 3; i++) {
      const items = Array.from({ length: 50 }, () => ({ user_ids: [], title: "t", body: "b" }));
      const r = await call({ batch: items });
      out.push({ i, ms: r.ms, err: r.error?.slice(0, 200), n: r.data?.results?.length, skipped: r.data?.results?.[0]?.skipped });
    }
    const over = await call({ batch: Array.from({ length: 51 }, () => ({ user_ids: [], title: "t", body: "b" })) });
    const bad = await call({ batch: [{ all_users: true, title: "t", body: "b" }, { user_ids: [], title: "t", body: "b" }] });
    return Response.json({ out, over51: over.error?.slice(0, 200) ?? over.data, invalid_item: bad.data });
  }
  if (p.mode === "first_send_race") {
    const body = { all_users: true, category: "crypto_movers", title: "t", body: "b", test_mode: true, test_page_size: 100, data: { dedupe_key: p.key } };
    const rs = await Promise.all([call(body), call(body), call(body)]);
    return Response.json(rs.map((r) => ({ ms: r.ms, err: r.error?.slice(0, 200), sent: r.data?.sent, skipped: r.data?.skipped, status: r.data?.status, devices: r.data?.devices })));
  }
  return new Response("bad mode", { status: 400 });
});
