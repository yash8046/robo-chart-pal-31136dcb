// SMC alert dispatcher — observational notifications only.
// Diffs the latest SmcResult against a per-symbol session set, respects each
// signal type's direction filter, and rate-limits via a global cooldown.
// Delivery is via the `sonner` toast system; push delivery falls back to toast
// on the web (native push wiring lives outside this module).

import { toast } from 'sonner';
import type { SmcAdvanced, SmcResult, SmcDirectionFilter } from './smcTypes';

type Kind = 'bos' | 'choch' | 'sweep' | 'fvg' | 'ob';

interface State {
  seen: Set<string>;      // ids we've already alerted on
  lastAt: number;         // last delivery timestamp (ms)
  scope: string;          // symbol|timeframe scope
  hydrated: boolean;      // first detection tick for this scope has completed
}

const state: Map<string, State> = new Map();

function getState(scope: string): State {
  let s = state.get(scope);
  if (!s) {
    s = { seen: new Set(), lastAt: 0, scope, hydrated: false };
    state.set(scope, s);
  } else if (s.scope !== scope) {
    s.seen.clear(); s.lastAt = 0; s.scope = scope; s.hydrated = false;
  }
  return s;
}

export function resetSmcAlerts(scope: string) {
  state.delete(scope);
}

function directionMatches(kind: 'bull' | 'bear' | 'high' | 'low', filter: SmcDirectionFilter): boolean {
  if (filter === 'both') return true;
  const bull = kind === 'bull' || kind === 'low';   // sweep on low = bullish sweep
  return filter === 'bull' ? bull : !bull;
}

function deliver(method: 'inapp' | 'push' | 'both', title: string, description: string) {
  // Both push and inapp fall back to toast in a web context — no silent failures.
  toast(title, { description, duration: 4200 });
  void method;
}

export function dispatchSmcAlerts(scope: string, result: SmcResult, adv: SmcAdvanced) {
  const cfg = adv.alerts;
  if (!cfg) return;
  const cooldownMs = Math.max(0, (cfg.cooldownSec ?? 30) * 1000);
  const method = cfg.method ?? 'inapp';
  const s = getState(scope);
  const now = Date.now();

  // First-hydration guard: on the FIRST detection tick for a scope, seed the
  // `seen` set with every existing signal id and fire nothing. Only genuinely
  // new signals from subsequent live ticks will alert.
  if (!s.hydrated) {
    for (const e of result.bos)   s.seen.add(e.id);
    for (const e of result.choch) s.seen.add(e.id);
    for (const e of result.sweep) s.seen.add(e.id);
    for (const z of result.fvg)   s.seen.add(z.id);
    for (const z of result.ob)    s.seen.add(z.id);
    s.hydrated = true;
    return;
  }

  const emit = (kind: Kind, id: string, title: string, desc: string, dir: 'bull' | 'bear' | 'high' | 'low') => {
    const sub = cfg[kind];
    if (!sub?.enabled) return;
    if (!directionMatches(dir, sub.direction)) return;
    if (s.seen.has(id)) return;
    if (now - s.lastAt < cooldownMs) { s.seen.add(id); return; }
    s.seen.add(id); s.lastAt = now;
    deliver(method, title, desc);
  };

  const latestBy = <T>(arr: T[], getTime: (t: T) => number): T | null =>
    arr.length ? arr.reduce((a, b) => (getTime(b) > getTime(a) ? b : a)) : null;

  const bos = latestBy(result.bos, e => e.time);
  if (bos) emit('bos', bos.id, `BOS ${bos.kind}`, 'Break of Structure detected.', bos.kind);

  const ch = latestBy(result.choch, e => e.time);
  if (ch) emit('choch', ch.id, `CHoCH ${ch.kind}`, 'Change of Character detected.', ch.kind);

  const sw = latestBy(result.sweep, e => e.time);
  if (sw) emit('sweep', sw.id, `Liquidity Sweep`, `Tier ${sw.tier ?? '?'} sweep near ${sw.price.toFixed(4)}.`, sw.kind);

  const fv = latestBy(result.fvg, z => z.startTime);
  if (fv) emit('fvg', fv.id, `FVG ${fv.kind}`, 'New fair value gap.', fv.kind);

  const ob = latestBy(result.ob, z => z.startTime);
  if (ob) emit('ob', ob.id, `Order Block ${ob.kind}`, ob.breaker ? 'Breaker block active.' : 'New order block.', ob.kind);
}
