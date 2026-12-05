# market-data-proxy (Cloudflare Worker)

A thin proxy that fronts the app's market-data calls so the mobile binary
never contains the Supabase project URL or the data provider's name. Mirrors
ZeroStake's `fx.zerostake.in` approach.

## One-time setup

1. Install wrangler: `npm i -g wrangler`
2. Sign in: `wrangler login` (opens a browser) **or** set `CLOUDFLARE_API_TOKEN`.
3. Set secrets so the Supabase URL and anon key never appear in source:
   ```bash
   cd cloudflare-worker
   wrangler secret put SUPABASE_FUNCTIONS_BASE
   # paste: https://<project-ref>.supabase.co/functions/v1
   wrangler secret put SUPABASE_ANON_KEY
   # paste: <anon jwt>
   ```
4. Deploy: `wrangler deploy`.
5. In Cloudflare dashboard → Workers & Pages → `market-data-proxy` → Settings →
   Triggers → Custom Domains, add `api.<your-domain>`.
6. In the app's `.env` set `VITE_MARKET_API_BASE=https://api.<your-domain>` and
   rebuild.

## Local dev

```bash
cp .dev.vars.example .dev.vars
# fill in SUPABASE_ANON_KEY
wrangler dev --local
```

## What the worker does

The app sends `POST https://api.<your-domain>/market/depth` with
`{ symbol, exchange }`. The worker re-signs the request with its anon key and
forwards to the matching Supabase function (`market-data`), returning the
response verbatim. Neither the Supabase project ref nor the anon key is ever
visible to the device.
