// The one approved contract source, shared by the live feed (fno-live, fno-stream) and the MCX
// practice quote, so orders are priced from what the screens show and one switch stops both.
import { disabledSource, type SourceAdapter } from './adapter.ts';
import { createStocksAdapter } from './stocksAdapter.ts';
import { createProxyAdapter, proxyRights } from './proxyAdapter.ts';

// Priority: licensed proxy (FNO_PROXY_URL + rights) > the upstream JSON API > disabled.
// the upstream is the default source — same undocumented public JSON endpoints the upstream.in web client
// uses. Set UPSTREAM_DISABLED=true to force it off (operational kill); the AGENTS.md exception
// documents this as unlicensed public access.
function resolveSource(): SourceAdapter {
  const proxyUrl = Deno.env.get('FNO_PROXY_URL');
  if (proxyUrl) {
    const rights = proxyRights();
    if (rights) return createProxyAdapter(proxyUrl, rights);
  }
  if (Deno.env.get('UPSTREAM_DISABLED') === 'true') return disabledSource;
  return createStocksAdapter();
}
export const source = resolveSource();
