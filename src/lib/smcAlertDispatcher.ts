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
}

const state: Map<string, State> = new Map();

function getState(scope: string): State {
  let s = state.get(scope);
  if (!s) {
    s = { seen: new Set(), lastAt: 0, scope };
    state.set(scope, s);
  } else if (s.scope !== scope) {
    s.seen.clear(); s.lastAt = 0; s.scope = scope;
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

  const emit = (kind: Kind, id: string, title: string, desc: string, dir: 'bull' | 'bear' | 'high' | 'low') => {
    const sub = cfg[kind];
    if (!sub?.enabled) return;
    if (!directionMatches(dir, sub.direction)) return;
    if (s.seen.has(id)) return;
    if (now - s.lastAt < cooldownMs) { s.seen.add(id); return; }
    s.seen.add(id); s.lastAt = now;
    deliver(method, title, desc);
  };

  // Only fire on the newest event of each type to avoid burst spam on first hydration.
  const latest = <T extends { id: string; time: number }>(arr: T[]) =>
    arr.length ? arr.reduce((a, b) => (b.time > a.time ? b : a)) : null;

  const bos = latest(result.bos);
  if (bos) emit('bos', bos.id, `BOS ${bos.kind}`, 'Break of Structure detected.', bos.kind);

  const ch = latest(result.choch);
  if (ch) emit('choch', ch.id, `CHoCH ${ch.kind}`, 'Change of Character detected.', ch.kind);

  const sw = latest(result.sweep);
  if (sw) emit('sweep', sw.id, `Liquidity Sweep`, `Tier ${sw.tier ?? '?'} sweep near ${sw.price.toFixed(4)}.`, sw.kind);

  const fv = latest(result.fvg);
  if (fv) emit('fvg', fv.id, `FVG ${fv.kind}`, 'New fair value gap.', fv.kind);

  const ob = latest(result.ob);
  if (ob) emit('ob', ob.id, `Order Block ${ob.kind}`, ob.breaker ? 'Breaker block active.' : 'New order block.', ob.kind);
}
