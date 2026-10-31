export function clampedLeverage(value: number, max = 10): number {
  if (!Number.isFinite(value)) throw new Error('Invalid leverage');
  return Math.max(1, Math.min(max, value));
}
export function borrowedCash(notional: number, leverage: number): number {
  return notional - notional / clampedLeverage(leverage);
}
export function fundingCharge(borrowed: number, annualPct: number, holdingMs: number): number {
  return borrowed * Math.max(0, Math.min(36, annualPct)) / 100 * Math.max(0, holdingMs) / 86400000 / 365;
}
export async function effectiveFnoMargin(admin: any, userId: string, fallback: number): Promise<number> {
  const r = await admin.rpc('tools_effective_margin', { _user_id: userId });
  if (r.error) throw new Error('Margin settings unavailable');
  const value = Number(r.data?.fno_margin_pct);
  return r.data?.fno_margin_pct !== null && Number.isFinite(value) && value >= 0.05 && value <= 1 ? value : fallback;
}