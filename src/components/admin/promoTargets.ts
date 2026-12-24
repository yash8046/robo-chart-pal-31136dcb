import { PLAN_LABELS, type PlanId } from '@/lib/planNames';

export type TargetMode = 'all' | 'plans' | 'users' | 'combined';
export type TargetingValue = { target_mode: TargetMode; target_plans: string[]; target_user_ids: string[] };

export const targetsNobody = (v: TargetingValue) => v.target_mode !== 'all'
  && !(v.target_mode !== 'users' && v.target_plans.length) && !(v.target_mode !== 'plans' && v.target_user_ids.length);

export function targetingSummary(v: TargetingValue): string {
  if (v.target_mode === 'all') return 'Everyone';
  const parts: string[] = [];
  if (v.target_mode !== 'users' && v.target_plans.length) parts.push(`${v.target_plans.map((p) => PLAN_LABELS[p as PlanId] ?? p).join(', ')} plan`);
  if (v.target_mode !== 'plans' && v.target_user_ids.length) parts.push(v.target_user_ids.length === 1 ? '1 person' : `${v.target_user_ids.length} people`);
  return parts.join(' and ') || 'Nobody yet';
}
