// Cloud sync layer for custom strategy definitions.
// - Reads merge cloud + local (cloud wins on conflicts by name).
// - Writes go to cloud when logged in; localStorage always mirrors as a fast
//   offline cache so users keep their library if they sign out.
import { supabase } from '@/integrations/supabase/client';
import type { StrategyDefinition } from './strategyEngine';

const LS_KEY = 'saved_strategies';

export function readLocalStrategies(): StrategyDefinition[] {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; }
}

export function writeLocalStrategies(list: StrategyDefinition[]) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list)); } catch { /* ignore quota */ }
}

/** Fetch the user's saved strategies from the cloud. Returns [] when logged out. */
export async function fetchCloudStrategies(): Promise<StrategyDefinition[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data, error } = await supabase
    .from('strategy_definitions')
    .select('name, description, market, definition, updated_at')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });
  if (error) return [];
  return (data || []).map(row => ({
    ...(row.definition as unknown as StrategyDefinition),
    name: row.name,
    description: row.description ?? '',
    market: (row.market as StrategyDefinition['market']) ?? 'stocks',
  }));
}

/** Merge cloud + local lists. Cloud entries take priority on duplicate names. */
export function mergeStrategyLists(cloud: StrategyDefinition[], local: StrategyDefinition[]): StrategyDefinition[] {
  const byName = new Map<string, StrategyDefinition>();
  for (const s of local) byName.set(s.name, s);
  for (const s of cloud) byName.set(s.name, s); // cloud overrides
  return Array.from(byName.values());
}

/** Upsert one strategy to cloud (best-effort). Local mirror is the caller's job. */
export async function upsertCloudStrategy(strategy: StrategyDefinition): Promise<{ ok: boolean; error?: string }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'not_authenticated' };
  const { error } = await supabase
    .from('strategy_definitions')
    .upsert([{
      user_id: user.id,
      name: strategy.name,
      description: strategy.description ?? '',
      market: strategy.market,
      definition: JSON.parse(JSON.stringify(strategy)),
      source: 'manual',
      preset_id: strategy.presetId ?? null,
      preset_version: strategy.presetVersion ?? null,
    }], { onConflict: 'user_id,name' });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Delete a strategy by name from cloud (best-effort). */
export async function deleteCloudStrategy(name: string): Promise<{ ok: boolean; error?: string }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'not_authenticated' };
  const { error } = await supabase
    .from('strategy_definitions')
    .delete()
    .eq('user_id', user.id)
    .eq('name', name);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
