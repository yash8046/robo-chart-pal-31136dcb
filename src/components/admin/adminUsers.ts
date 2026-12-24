// Shapes and small helpers shared by the user list, the user sheet and the
// role overview.
import type { AppRole } from '@/hooks/useAdminRole';
import { adminRpc } from '@/lib/adminRequests';

export interface UserRow {
  id: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
  full_name: string | null;
  is_banned: boolean;
  ban_reason: string | null;
  plan: string;
  plan_expires_at: string | null;
  total_credits: number;
  trade_count: number;
  open_positions: number;
  is_admin_user: boolean;
  signup_platform?: string | null;
}

export type PlanFilter = 'all' | 'paid' | 'starter' | 'starter_plus' | 'trader' | 'pro';

export const ROLE_INFO: { key: AppRole; label: string; description: string }[] = [
  { key: 'super_admin', label: 'Super admin', description: 'Everything, including roles, API keys and deletions' },
  { key: 'admin', label: 'Admin', description: 'Users, plans, flags, pricing and content' },
  { key: 'moderator', label: 'Moderator', description: 'Suspensions and abuse reports' },
  { key: 'support', label: 'Support', description: 'Looks up users, reports and deletions' },
  { key: 'analyst', label: 'Analyst', description: 'Statistics, revenue and AI usage' },
];

const PAID = new Set(['starter_plus', 'trader', 'pro']);
export const isPaid = (plan: string | null | undefined) => PAID.has(plan ?? '');

export async function listUsers(args: { search?: string; limit: number; offset?: number; plan?: PlanFilter }) {
  const data = await adminRpc<{ rows?: UserRow[]; total?: number } | null>('admin_list_users', {
    _search: args.search || null, _limit: args.limit, _offset: args.offset ?? 0, _plan: args.plan ?? 'all',
  });
  return { rows: data?.rows ?? [], total: data?.total ?? 0 };
}

export function planExpiry(iso: string | null | undefined): { label: string; className: string } | null {
  if (!iso) return null;
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);
  if (days < 0) return { label: `Ended ${-days} days ago`, className: 'text-destructive' };
  if (days === 0) return { label: 'Ends today', className: 'text-warning' };
  if (days <= 7) return { label: `${days} days left`, className: 'text-warning' };
  return { label: new Date(iso).toLocaleDateString('en-GB'), className: 'text-muted-foreground' };
}
