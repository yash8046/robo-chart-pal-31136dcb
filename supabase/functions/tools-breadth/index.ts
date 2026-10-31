import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { adminClient, authenticateRequest, enforceLimits } from '../_shared/edgeGuard.ts';
import { getBatchStockQuotes } from '../_shared/market/batchQuotes.ts';
import { getBinanceBase } from '../_shared/apiSettings.ts';
import { getMarketStatus } from '../_shared/tradingCalendar.ts';
import { loadFnoRuntime } from '../_shared/options/runtime.ts';
import { calculateBreadth, type BreadthQuote } from '../_shared/tools/breadth.ts';
import { TRACKED_CRYPTO_SYMBOLS } from '../_shared/tools/cryptoUniverse.ts';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const Body = z.object({ market: z.enum(['stocks','fno','crypto']) });
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({error:'Method not allowed'},405);
  const auth = await authenticateRequest(req, corsHeaders); if (!auth.userId || auth.error) return auth.error ?? json({ error: 'Sign in required' },401);
  if (await enforceLimits([{ scope:'tools-breadth',key:auth.userId,max:30,windowSeconds:60 }])) return json({ error:'Try again shortly' },429);
  const parsed=Body.safeParse(await req.json().catch(()=>null)); if (!parsed.success) return json({ error:'Invalid market' },400);
  const market=parsed.data.market, admin=adminClient(), now=Date.now(), owner=crypto.randomUUID();
  let lastSnapshot: unknown = null;
  try {
    await loadFnoRuntime(admin);
    const latest=await admin.from('market_breadth_snapshots').select('*').eq('market',market).order('bucket_at',{ascending:false}).limit(1).maybeSingle();
    if (latest.error) throw new Error('Breadth storage unavailable');
    lastSnapshot=latest.data;
    const closed=market!=='crypto'&&!getMarketStatus(now,'IN').open;
    const fresh=latest.data&&latest.data.expected>0&&now-Date.parse(latest.data.ingested_at)<180000;
    if ((!fresh && (!closed||!latest.data))) {
      const lease=await admin.rpc('tools_claim_breadth',{_market:market,_owner:owner}); if(lease.error) throw new Error('Breadth refresh unavailable');
      if(lease.data) {
        const column=market==='crypto'?'symbol':market==='fno'?'underlying_yahoo':'yahoo_symbol';
        const table=market==='crypto'?'crypto_pairs':market==='fno'?'fno_instrument_specs':'watchlist_stocks';
        let symbols:string[]=[];
        for(let offset=0;;offset+=1000){
          let query=admin.from(table).select(column).eq('is_active',true).range(offset,offset+999);
          if(market==='stocks')query=query.like('yahoo_symbol','%.NS');
          const rows=await query; if(rows.error)throw new Error('Universe could not be loaded');
          symbols.push(...(rows.data??[]).map((r:Record<string,unknown>)=>String(r[column]))); if((rows.data??[]).length<1000)break;
        }
        if(market==='crypto'&&!symbols.length)symbols=TRACKED_CRYPTO_SYMBOLS.slice();
        symbols=[...new Set(symbols)]; const quotes:BreadthQuote[]=[]; let requests=0;
        if(market==='crypto'){
          const res=await fetch(`${await getBinanceBase()}/api/v3/ticker/24hr`,{signal:AbortSignal.timeout(10000)});requests++;
          if(!res.ok)throw new Error('Crypto breadth source unavailable'); const allowed=new Set(symbols);
          for(const q of await res.json())if(allowed.has(q.symbol))quotes.push({price:Number(q.lastPrice),previousClose:Number(q.prevClosePrice),sourceAt:Number(q.closeTime)});
        }else{
          const batch=await getBatchStockQuotes(symbols,{interval:'5m'});requests=batch.provider_requests;
          for(const q of batch.quotes.values())if(q.sourceAt)quotes.push({price:q.price,previousClose:q.previousClose,sourceAt:q.sourceAt});
        }
        if(!symbols.length)return json({status:'unavailable',message:'No tracked instruments are configured.',snapshot:latest.data});
        const stats=calculateBreadth(symbols.length,quotes,Date.now(),closed?5*86400000:market==='crypto'?60000:20*60000);
        if(stats.expected>0&&stats.missing===stats.expected) return json({status:'unavailable',message:'Source prices with verified timestamps are unavailable.',snapshot:latest.data});
        const session_date=market==='crypto'?new Date(now).toISOString().slice(0,10):new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(now));
        const commit=await admin.rpc('tools_commit_breadth',{_market:market,_owner:owner,_snapshot:{...stats,bucket_at:new Date(Math.floor(now/180000)*180000).toISOString(),session_date,details:{provider:market==='crypto'?'binance':'yahoo_spark',provider_requests:requests,comparison:market==='crypto'?'rolling_24h':'previous_close',market_closed:closed}}});
        if(commit.error || !commit.data)throw new Error('Breadth snapshot could not be saved');
      }
    }
    const history=await admin.from('market_breadth_snapshots').select('*').eq('market',market).order('bucket_at',{ascending:false}).limit(150);
    if(history.error)throw new Error('Breadth could not be loaded');
    return json({status:history.data?.length?'ok':'loading',snapshot:history.data?.[0]??null,history:history.data??[],marketClosed:closed,refreshSeconds:180});
  }catch(e){return json({status:'unavailable',message:e instanceof Error?e.message:'Breadth unavailable',snapshot:lastSnapshot});}
});