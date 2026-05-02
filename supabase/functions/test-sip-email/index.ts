import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const supabase = createClient(supabaseUrl, serviceKey);

    // Call send-sip-execution with service_role auth
    const { data, error } = await supabase.functions.invoke("send-sip-execution", {
      body: {
        userId: "4721380c-54d9-433b-8a5a-1797785abf36",
        symbol: "RELIANCE",
        amount: 5000,
        price: 1430.80,
        quantity: 3.4944,
        nextDate: "2026-05-04T03:45:28.052Z",
      },
    });

    return new Response(JSON.stringify({ data, error: error?.message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
